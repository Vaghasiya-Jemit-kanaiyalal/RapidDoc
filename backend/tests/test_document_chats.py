"""Tests for per-document persistent AI chat history storage."""

from bson import ObjectId
from fastapi.testclient import TestClient

from RapidDoc.backend.app.main import app
from RapidDoc.backend.app.routers import documents as docs_router
from RapidDoc.backend.app.routers.auth import get_current_user


class _FakeInsertManyResult:
    def __init__(self, count: int):
        self.inserted_ids = [ObjectId() for _ in range(count)]


class _FakeInsertOneResult:
    def __init__(self, oid: ObjectId):
        self.inserted_id = oid


class _FakeDeleteResult:
    def __init__(self, count: int):
        self.deleted_count = count


class _FakeCursor:
    def __init__(self, items):
        self._items = list(items)

    def sort(self, *_args, **_kwargs):
        return self

    def __iter__(self):
        return iter(self._items)


class _FakeCollection:
    def __init__(self, initial=None):
        self.items = list(initial or [])

    def find_one(self, query):
        for item in self.items:
            if all(item.get(k) == v for k, v in query.items()):
                return item
        return None

    def find(self, query):
        matched = [
            item for item in self.items
            if all(item.get(k) == v for k, v in query.items())
        ]
        return _FakeCursor(matched)

    def insert_one(self, doc):
        copy = dict(doc)
        copy.setdefault("_id", ObjectId())
        self.items.append(copy)
        return _FakeInsertOneResult(copy["_id"])

    def insert_many(self, docs):
        for doc in docs:
            self.insert_one(doc)
        return _FakeInsertManyResult(len(docs))

    def delete_many(self, query):
        before = len(self.items)
        self.items = [
            item for item in self.items
            if not all(item.get(k) == v for k, v in query.items())
        ]
        return _FakeDeleteResult(before - len(self.items))

    def update_one(self, *_args, **_kwargs):
        return None


class _FakeDB:
    def __init__(self, documents=None, chat_messages=None):
        self.documents = _FakeCollection(documents)
        self.chat_messages = _FakeCollection(chat_messages)


def test_chat_history_crud_and_ai_persistence(monkeypatch):
    doc_oid = ObjectId()
    doc_id = str(doc_oid)
    user_id = "user-123"
    fake_db = _FakeDB(
        documents=[{
            "_id": doc_oid,
            "owner_id": user_id,
            "name": "sample.docx",
            "file_type": "docx",
            "storage_path": "sample.docx",
        }]
    )

    monkeypatch.setattr(docs_router.db_conn, "get_db", lambda: fake_db)
    app.dependency_overrides[get_current_user] = lambda: {"id": user_id, "email": "test@example.com"}

    try:
        client = TestClient(app)

        # 1. Initially empty
        res = client.get(f"/api/documents/{doc_id}/chats")
        assert res.status_code == 200
        assert res.json() == {"chats": []}

        # 2. Append a message via POST
        res_post = client.post(
            f"/api/documents/{doc_id}/chats",
            json={
                "role": "user",
                "content": "Summarize this document",
                "selection": {"type": "text", "text": "intro"},
            },
        )
        assert res_post.status_code == 200
        created = res_post.json()
        assert created["role"] == "user"
        assert created["content"] == "Summarize this document"

        # 3. _persist_chat_turn stores user + assistant turn
        docs_router._persist_chat_turn(
            fake_db,
            doc_id,
            user_id,
            "Extract 5 keywords",
            None,
            False,
            {"action": "extract_keywords", "engine": "keyword_extractor", "keywords": ["ai", "docs"], "message": "Done."},
        )

        res_list = client.get(f"/api/documents/{doc_id}/chats")
        assert res_list.status_code == 200
        chats = res_list.json()["chats"]
        assert len(chats) == 3
        assert chats[1]["role"] == "user"
        assert chats[1]["content"] == "Extract 5 keywords"
        assert chats[2]["role"] == "assistant"
        assert chats[2]["payload"]["keywords"] == ["ai", "docs"]

        # 4. Delete clears chat history
        res_del = client.delete(f"/api/documents/{doc_id}/chats")
        assert res_del.status_code == 200
        assert res_del.json()["deleted_count"] == 3

        res_empty = client.get(f"/api/documents/{doc_id}/chats")
        assert res_empty.json() == {"chats": []}
    finally:
        app.dependency_overrides.clear()

