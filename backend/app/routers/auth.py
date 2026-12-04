from datetime import datetime, timedelta, timezone
from typing import Optional
import hmac
import secrets
import string
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.concurrency import run_in_threadpool
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from jose import JWTError, jwt
from passlib.context import CryptContext
from bson import ObjectId
import logging

from RapidDoc.backend.app.config import settings
from RapidDoc.backend.app.database import db_conn
from RapidDoc.backend.app.services.email_service import send_otp_email
from RapidDoc.backend.app.models import (
    UserRegister,
    RegisterVerifyOTPRequest,
    UserLogin,
    UserResponse,
    Token,
    TokenData,
    ForgotPasswordRequest,
    VerifyOTPRequest,
    ResetPasswordRequest,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/auth", tags=["auth"])

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="api/auth/login")

# In-memory OTP cache mirrored to MongoDB `otp_codes` when available.
# Password-reset entries use `email` directly as the key; other purposes
# (such as sign-up verification) are namespaced as `<purpose>:<email>`.
otp_store = {}
_ttl_index_ready = False


def _normalize_email(email: str) -> str:
    return email.lower().strip()


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _otp_store_key(email: str, purpose: str) -> str:
    return email if purpose == "password_reset" else f"{purpose}:{email}"


def _otp_doc_id(email: str, purpose: str) -> str:
    return f"{purpose}:{email}"


def _otp_collection(db):
    global _ttl_index_ready
    col = getattr(db, "otp_codes", None)
    if col is not None and not _ttl_index_ready:
        try:
            col.create_index("expires_at", expireAfterSeconds=0)
        except Exception as exc:  # pragma: no cover - best-effort index setup
            logger.debug("Could not ensure OTP TTL index: %s", exc)
        _ttl_index_ready = True
    return col


def _get_otp_record(db, email: str, purpose: str):
    key = _otp_store_key(email, purpose)
    record = otp_store.get(key)
    if record is not None:
        return record
    col = _otp_collection(db)
    if col is not None:
        doc = col.find_one({"_id": _otp_doc_id(email, purpose)})
        if doc is not None:
            record = {
                "otp": doc["otp"],
                "expires_at": _as_utc(doc["expires_at"]),
                "attempts": doc.get("attempts", 0),
                "verified": doc.get("verified", False),
                "created_at": _as_utc(doc["created_at"]),
            }
            otp_store[key] = record
            return record
    return None


def _save_otp_record(db, email: str, purpose: str, record: dict) -> None:
    key = _otp_store_key(email, purpose)
    otp_store[key] = record
    col = _otp_collection(db)
    if col is not None:
        col.replace_one(
            {"_id": _otp_doc_id(email, purpose)},
            {
                "_id": _otp_doc_id(email, purpose),
                "email": email,
                "purpose": purpose,
                **record,
            },
            upsert=True,
        )


def _delete_otp_record(db, email: str, purpose: str) -> None:
    otp_store.pop(_otp_store_key(email, purpose), None)
    col = _otp_collection(db)
    if col is not None:
        col.delete_one({"_id": _otp_doc_id(email, purpose)})


def _prune_expired_otps() -> None:
    now = datetime.now(timezone.utc)
    for key in [k for k, v in otp_store.items() if now > _as_utc(v["expires_at"])]:
        otp_store.pop(key, None)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    return pwd_context.verify(plain_password, hashed_password)


def get_password_hash(password: str) -> str:
    return pwd_context.hash(password)


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    return encoded_jwt


def _create_user_record(db, user_data: UserRegister, email_verified: bool = False) -> UserResponse:
    email = _normalize_email(user_data.email)
    if db.users.find_one({"email": email}):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email already registered",
        )

    name = user_data.name.strip()
    user_doc = {
        "email": email,
        "name": name,
        "hashed_password": get_password_hash(user_data.password),
        "email_verified": email_verified,
    }
    result = db.users.insert_one(user_doc)
    return UserResponse(id=str(result.inserted_id), email=email, name=name)


async def _issue_otp(db, email: str, purpose: str, name: Optional[str] = None) -> dict:
    _prune_expired_otps()
    now = datetime.now(timezone.utc)

    existing = _get_otp_record(db, email, purpose)
    if existing:
        elapsed = (now - _as_utc(existing["created_at"])).total_seconds()
        remaining = settings.OTP_RESEND_COOLDOWN_SECONDS - int(elapsed)
        if remaining > 0:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Please wait {remaining}s before requesting another OTP.",
            )

    otp = "".join(secrets.choice(string.digits) for _ in range(6))
    expires_at = now + timedelta(minutes=settings.OTP_EXPIRE_MINUTES)
    record = {
        "otp": otp,
        "expires_at": expires_at,
        "attempts": 0,
        "verified": False,
        "created_at": now,
    }
    _save_otp_record(db, email, purpose, record)

    email_sent = await run_in_threadpool(send_otp_email, email, otp, name, purpose)

    # With no working mailer the OTP is surfaced for local/demo use so the
    # flow stays testable. Never expose it once email delivery succeeds.
    expose_otp = settings.OTP_DEV_MODE and not email_sent

    if not email_sent and not settings.OTP_DEV_MODE:
        _delete_otp_record(db, email, purpose)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="We could not send the OTP email. Please try again later.",
        )

    logger.info(
        "OTP generated for %s (purpose=%s, emailed=%s, exposed=%s)",
        email, purpose, email_sent, expose_otp,
    )
    sent_msg = (
        "A verification OTP has been sent to your email address."
        if purpose == "email_verification"
        else "A password reset OTP has been sent to your email address."
    )
    return {
        "message": sent_msg if email_sent else "OTP generated in development mode.",
        "email_sent": email_sent,
        "dev_otp": otp if expose_otp else None,
        "expires_in": settings.OTP_EXPIRE_MINUTES * 60,
    }


def _verify_otp_code(
    db,
    email: str,
    purpose: str,
    otp: str,
    *,
    mark_verified: bool = False,
    consume_on_match: bool = False,
) -> dict:
    stored = _get_otp_record(db, email, purpose)
    if not stored:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired OTP. Please request a new one.",
        )

    if datetime.now(timezone.utc) > _as_utc(stored["expires_at"]):
        _delete_otp_record(db, email, purpose)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="OTP has expired. Please request a new one.",
        )

    if stored["attempts"] >= settings.OTP_MAX_ATTEMPTS:
        _delete_otp_record(db, email, purpose)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Too many failed attempts. Please request a new OTP.",
        )

    if not hmac.compare_digest(stored["otp"], otp):
        stored["attempts"] += 1
        _save_otp_record(db, email, purpose, stored)
        left = settings.OTP_MAX_ATTEMPTS - stored["attempts"]
        if left <= 0:
            _delete_otp_record(db, email, purpose)
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Too many failed attempts. Please request a new OTP.",
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid OTP. {left} attempt(s) remaining.",
        )

    if consume_on_match:
        _delete_otp_record(db, email, purpose)
    elif mark_verified:
        stored["verified"] = True
        stored["attempts"] = 0
        _save_otp_record(db, email, purpose, stored)

    return stored


async def get_current_user(token: str = Depends(oauth2_scheme)) -> dict:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
        email: str = payload.get("sub")
        user_id: str = payload.get("id")
        if email is None or user_id is None:
            raise credentials_exception
        token_data = TokenData(email=email, user_id=user_id)
    except JWTError:
        raise credentials_exception

    try:
        db = db_conn.get_db()
        user = db.users.find_one({"_id": ObjectId(token_data.user_id)})
        if user is None:
            raise credentials_exception
        user["id"] = str(user["_id"])
        return user
    except ConnectionError as e:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(e),
        )
    except Exception as e:
        logger.error("Error in get_current_user: %s", e)
        raise credentials_exception


@router.post("/register", response_model=UserResponse)
async def register(user_data: UserRegister):
    try:
        db = db_conn.get_db()
    except ConnectionError as e:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(e),
        )
    return _create_user_record(db, user_data, email_verified=False)


@router.post("/register/request-otp")
async def register_request_otp(user_data: UserRegister):
    """Send a 6-digit email verification OTP before creating a new account."""
    try:
        db = db_conn.get_db()
    except ConnectionError as e:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(e),
        )

    email = _normalize_email(user_data.email)
    if db.users.find_one({"email": email}):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email already registered",
        )

    return await _issue_otp(
        db,
        email,
        purpose="email_verification",
        name=user_data.name.strip(),
    )


@router.post("/register/verify", response_model=UserResponse)
async def register_verify(request: RegisterVerifyOTPRequest):
    """Verify the sign-up OTP and create the user account."""
    try:
        db = db_conn.get_db()
    except ConnectionError as e:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(e),
        )

    email = _normalize_email(request.email)
    if db.users.find_one({"email": email}):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email already registered",
        )

    _verify_otp_code(
        db,
        email,
        "email_verification",
        request.otp,
        consume_on_match=True,
    )
    return _create_user_record(db, request, email_verified=True)


@router.post("/login", response_model=Token)
async def login(user_data: UserLogin):
    try:
        db = db_conn.get_db()
    except ConnectionError as e:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(e),
        )

    email = _normalize_email(user_data.email)
    user = db.users.find_one({"email": email})
    if not user or not verify_password(user_data.password, user["hashed_password"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    access_token_expires = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    access_token = create_access_token(
        data={"sub": user["email"], "id": str(user["_id"])},
        expires_delta=access_token_expires,
    )

    return Token(access_token=access_token, token_type="bearer")


@router.get("/me", response_model=UserResponse)
async def get_me(current_user: dict = Depends(get_current_user)):
    return UserResponse(
        id=current_user["id"],
        email=current_user["email"],
        name=current_user["name"],
    )


@router.post("/forgot-password")
async def forgot_password(request: ForgotPasswordRequest):
    try:
        db = db_conn.get_db()
    except ConnectionError as e:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(e),
        )

    email = _normalize_email(request.email)

    # Only registered emails can start a reset; the account must exist.
    user = db.users.find_one({"email": email})
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No account found with this email address",
        )

    return await _issue_otp(
        db,
        email,
        purpose="password_reset",
        name=user.get("name"),
    )


@router.post("/verify-otp")
async def verify_otp(request: VerifyOTPRequest):
    try:
        db = db_conn.get_db()
    except ConnectionError as e:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(e),
        )

    email = _normalize_email(request.email)

    user = db.users.find_one({"email": email})
    if not user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid email or OTP",
        )

    _verify_otp_code(
        db,
        email,
        "password_reset",
        request.otp,
        mark_verified=True,
    )

    return {"message": "OTP verified successfully", "verified": True}


@router.post("/reset-password")
async def reset_password(request: ResetPasswordRequest):
    try:
        db = db_conn.get_db()
    except ConnectionError as e:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(e),
        )

    email = _normalize_email(request.email)

    user = db.users.find_one({"email": email})
    if not user:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid password reset request.",
        )

    stored = _get_otp_record(db, email, "password_reset")
    if not stored:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or expired OTP. Please start again.",
        )

    if datetime.now(timezone.utc) > _as_utc(stored["expires_at"]):
        _delete_otp_record(db, email, "password_reset")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="OTP has expired. Please start again.",
        )

    if stored["attempts"] >= settings.OTP_MAX_ATTEMPTS:
        _delete_otp_record(db, email, "password_reset")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Too many failed attempts. Please request a new OTP.",
        )

    if not hmac.compare_digest(stored["otp"], request.otp):
        stored["attempts"] += 1
        _save_otp_record(db, email, "password_reset", stored)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid OTP.",
        )

    # The OTP must have passed /verify-otp first.
    if not stored.get("verified"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please verify the OTP before resetting your password.",
        )

    # Refuse to reuse the current password so a reset is a real change.
    if verify_password(request.new_password, user["hashed_password"]):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Your new password must be different from your current password.",
        )

    hashed_password = get_password_hash(request.new_password)
    db.users.update_one(
        {"email": email},
        {"$set": {"hashed_password": hashed_password}},
    )

    # Single-use: burn the OTP after a successful reset.
    _delete_otp_record(db, email, "password_reset")

    logger.info("Password reset completed for %s", email)
    return {"message": "Password reset successfully. You can now log in."}
