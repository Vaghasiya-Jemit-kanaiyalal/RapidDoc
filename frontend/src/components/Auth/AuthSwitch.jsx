import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import {
  Mail,
  Lock,
  User,
  Eye,
  EyeOff,
  ArrowRight,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  X,
  KeyRound,
  ArrowLeft,
  ShieldCheck,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import logo from '../../assets/logo.png';
import { API_URL, safeFetchJson } from '../../utils/api';

export const AuthSwitch = ({
  initialMode = 'login',
  onToggleMode,
  onSuccess,
  notice = '',
  onNoticeDismiss,
}) => {
  const [isSignUp, setIsSignUp] = useState(initialMode === 'register');

  useEffect(() => {
    setIsSignUp(initialMode === 'register');
  }, [initialMode]);

  const { login, requestRegisterOtp, verifyRegisterOtp } = useAuth();

  // Sign In Form State
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Sign Up Form State
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirmPassword, setShowRegConfirmPassword] = useState(false);
  const [regLoading, setRegLoading] = useState(false);
  const [regError, setRegError] = useState('');
  const [passwordStrength, setPasswordStrength] = useState(0);

  // Sign Up Email OTP Verification Modal State
  const [showRegOtpModal, setShowRegOtpModal] = useState(false);
  const [regOtp, setRegOtp] = useState('');
  const [regDevOtp, setRegDevOtp] = useState('');
  const [regResendIn, setRegResendIn] = useState(0);
  const [regOtpStatus, setRegOtpStatus] = useState({ loading: false, msg: '' });

  // Forgot Password Modal State
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotStatus, setForgotStatus] = useState({ loading: false, success: false, msg: '' });
  const [forgotStep, setForgotStep] = useState(1); // 1: email, 2: otp, 3: reset password
  const [forgotOtp, setForgotOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmNewPassword, setShowConfirmNewPassword] = useState(false);
  const [devOtp, setDevOtp] = useState('');
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    let score = 0;
    if (!regPassword) {
      setPasswordStrength(0);
      return;
    }
    if (regPassword.length >= 6) score += 1;
    if (/[A-Z]/.test(regPassword)) score += 1;
    if (/[0-9]/.test(regPassword)) score += 1;
    if (/[^A-Za-z0-9]/.test(regPassword)) score += 1;
    setPasswordStrength(score);
  }, [regPassword]);

  const switchMode = (signUp) => {
    setIsSignUp(signUp);
    setLoginError('');
    setRegError('');
  };

  // Handle Login Submit
  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setLoginError('');

    if (!loginEmail || !loginPassword) {
      setLoginError('Please enter both your email and password.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(loginEmail)) {
      setLoginError('Please enter a valid email address.');
      return;
    }

    setLoginLoading(true);
    try {
      await login(loginEmail.trim(), loginPassword);
      if (onNoticeDismiss) onNoticeDismiss();
      if (onSuccess) onSuccess(false);
    } catch (err) {
      setLoginError(err.message || 'Invalid email or password. Please try again.');
    } finally {
      setLoginLoading(false);
    }
  };

  const sendSignupOtp = async () => {
    const email = regEmail.trim().toLowerCase();
    setRegDevOtp('');
    const data = await requestRegisterOtp(regName.trim(), email, regPassword);
    if (data.dev_otp) {
      setRegDevOtp(data.dev_otp);
      setRegOtp(data.dev_otp);
      setRegOtpStatus({
        loading: false,
        msg: 'Email delivery is not configured on this server, so your OTP is shown below. In production it is sent to your inbox.',
      });
    } else {
      setRegOtp('');
      setRegOtpStatus({
        loading: false,
        msg: `A 6-digit verification OTP has been emailed to ${email}. It expires in ${Math.round((data.expires_in || 600) / 60)} minutes.`,
      });
    }
    setRegResendIn(45);
    setShowRegOtpModal(true);
  };

  // Handle Sign Up Submit — sends email verification OTP first
  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setRegError('');

    if (!regName || !regEmail || !regPassword || !regConfirmPassword) {
      setRegError('Please complete all required fields.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(regEmail)) {
      setRegError('Please enter a valid email address.');
      return;
    }

    if (regName.trim().length < 2) {
      setRegError('Name must contain at least 2 characters.');
      return;
    }

    if (regPassword.length < 6) {
      setRegError('Password must contain at least 6 characters.');
      return;
    }

    if (regPassword !== regConfirmPassword) {
      setRegError('Passwords do not match.');
      return;
    }

    setRegLoading(true);
    try {
      await sendSignupOtp();
    } catch (err) {
      setRegError(err.message || 'Could not send verification OTP. Please try again.');
    } finally {
      setRegLoading(false);
    }
  };

  const handleVerifyRegisterOtp = async (e) => {
    e.preventDefault();
    if (!regOtp || regOtp.length !== 6) {
      setRegOtpStatus({ loading: false, msg: 'Please enter a valid 6-digit OTP.' });
      return;
    }

    setRegOtpStatus({ loading: true, msg: '' });
    try {
      await verifyRegisterOtp(regName.trim(), regEmail.trim().toLowerCase(), regPassword, regOtp);
      setShowRegOtpModal(false);
      setRegOtp('');
      setRegDevOtp('');
      setRegResendIn(0);
      setRegOtpStatus({ loading: false, msg: '' });
      if (onNoticeDismiss) onNoticeDismiss();
      if (onSuccess) onSuccess(true);
      else if (onToggleMode) onToggleMode('dashboard');
    } catch (err) {
      setRegOtpStatus({
        loading: false,
        msg: err.message || 'Invalid or expired OTP. Please try again.',
      });
    }
  };

  const handleResendRegisterOtp = async (e) => {
    e.preventDefault();
    if (regResendIn > 0) return;
    setRegOtpStatus({ loading: true, msg: '' });
    try {
      await sendSignupOtp();
    } catch (err) {
      setRegOtpStatus({
        loading: false,
        msg: err.message || 'Failed to resend OTP. Please try again.',
      });
    }
  };

  // Countdown for the Sign Up "Resend OTP" cooldown
  useEffect(() => {
    if (regResendIn <= 0) return undefined;
    const timer = setTimeout(() => setRegResendIn((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(timer);
  }, [regResendIn]);

  // Countdown for the "Resend OTP" cooldown
  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const timer = setTimeout(() => setResendIn((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  // Shared by "Send OTP" and "Resend OTP"
  const requestOtp = async () => {
    const email = forgotEmail.trim().toLowerCase();
    setForgotStatus({ loading: true, success: false, msg: '' });
    setDevOtp('');

    try {
      const data = await safeFetchJson(`${API_URL}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });

      if (data.dev_otp) {
        setDevOtp(data.dev_otp);
        setForgotOtp(data.dev_otp);
        setForgotStatus({
          loading: false,
          success: false,
          msg: 'Email delivery is not configured on this server, so your OTP is shown below. In production it is sent to your inbox.',
        });
      } else {
        setForgotOtp('');
        setForgotStatus({
          loading: false,
          success: false,
          msg: `A 6-digit OTP has been emailed to ${email}. It expires in ${Math.round((data.expires_in || 600) / 60)} minutes.`,
        });
      }

      setResendIn(45);
      setForgotStep(2);
    } catch (err) {
      setForgotStatus({
        loading: false,
        success: false,
        msg: err.message || 'Failed to send OTP. Please try again.',
      });
    }
  };

  const handleForgotSubmit = async (e) => {
    e.preventDefault();
    if (!forgotEmail) {
      setForgotStatus({ loading: false, success: false, msg: 'Please enter your registered email address.' });
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(forgotEmail)) {
      setForgotStatus({ loading: false, success: false, msg: 'Please enter a valid email address.' });
      return;
    }

    await requestOtp();
  };

  const handleResendOtp = async (e) => {
    e.preventDefault();
    if (resendIn > 0) return;
    await requestOtp();
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    if (!forgotOtp || forgotOtp.length !== 6) {
      setForgotStatus({ loading: false, success: false, msg: 'Please enter a valid 6-digit OTP.' });
      return;
    }

    setForgotStatus({ loading: true, success: false, msg: '' });
    try {
      await safeFetchJson(`${API_URL}/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: forgotEmail.trim().toLowerCase(), otp: forgotOtp }),
      });
      setForgotStatus({
        loading: false,
        success: false,
        msg: 'OTP verified. Choose your new password below.',
      });
      setForgotStep(3);
    } catch (err) {
      setForgotStatus({
        loading: false,
        success: false,
        msg: err.message || 'Invalid or expired OTP.',
      });
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!newPassword || !confirmNewPassword) {
      setForgotStatus({ loading: false, success: false, msg: 'Please enter and confirm your new password.' });
      return;
    }
    if (newPassword.length < 6) {
      setForgotStatus({ loading: false, success: false, msg: 'Password must be at least 6 characters.' });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setForgotStatus({ loading: false, success: false, msg: 'Passwords do not match.' });
      return;
    }

    setForgotStatus({ loading: true, success: false, msg: '' });
    try {
      await safeFetchJson(`${API_URL}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: forgotEmail.trim().toLowerCase(),
          otp: forgotOtp,
          new_password: newPassword,
        }),
      });

      setForgotStatus({
        loading: false,
        success: true,
        msg: 'Password reset successful! You can now sign in with your new password.',
      });

      const resetEmail = forgotEmail.trim().toLowerCase();
      setTimeout(() => {
        setShowForgotModal(false);
        setForgotStep(1);
        setForgotEmail('');
        setForgotOtp('');
        setDevOtp('');
        setNewPassword('');
        setConfirmNewPassword('');
        setResendIn(0);
        setForgotStatus({ loading: false, success: false, msg: '' });
        setIsSignUp(false);
        setLoginEmail(resetEmail);
        setLoginPassword('');
        setLoginError('');
      }, 1800);
    } catch (err) {
      setForgotStatus({
        loading: false,
        success: false,
        msg: err.message || 'Failed to reset password.',
      });
    }
  };

  const getStrengthLabel = () => {
    switch (passwordStrength) {
      case 0: return 'Too Weak';
      case 1: return 'Weak';
      case 2: return 'Medium';
      case 3: return 'Strong';
      case 4: return 'Very Strong';
      default: return 'Weak';
    }
  };

  const getStrengthColor = () => {
    switch (passwordStrength) {
      case 0: return 'bg-slate-200';
      case 1: return 'bg-red-500';
      case 2: return 'bg-amber-500';
      case 3: return 'bg-brand-500';
      case 4: return 'bg-emerald-600';
      default: return 'bg-slate-200';
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col justify-between py-5 px-4 sm:px-6 lg:px-8 bg-white relative overflow-x-hidden font-sans text-slate-900">
      {/* Unified White & Soft Blue Backdrop matching Landing Page */}
      <div className="pointer-events-none fixed inset-0 z-0" aria-hidden="true">
        <div
          className="absolute inset-0 opacity-[0.45]"
          style={{
            backgroundImage:
              'radial-gradient(at 15% 15%, rgba(54, 92, 255, 0.12) 0px, transparent 50%), radial-gradient(at 85% 85%, rgba(79, 107, 255, 0.12) 0px, transparent 50%)',
          }}
        />
        <div
          className="absolute inset-0 opacity-[0.35]"
          style={{
            backgroundImage: 'radial-gradient(#CBD5E1 1px, transparent 1px)',
            backgroundSize: '26px 26px',
          }}
        />
      </div>

      {/* Top Center Floating Alert Toast */}
      <div className="fixed top-6 left-1/2 -translate-x-1/2 z-50 w-full max-w-md px-4 pointer-events-none flex flex-col items-center gap-2">
        <AnimatePresence>
          {(loginError || regError) && (
            <motion.div
              initial={{ opacity: 0, y: -16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -16, scale: 0.96 }}
              transition={{ duration: 0.2 }}
              className="pointer-events-auto w-full p-3.5 bg-white border border-red-200 text-red-700 text-xs rounded-xl font-semibold shadow-xl flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                <span>{loginError || regError}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setLoginError('');
                  setRegError('');
                }}
                className="text-slate-400 hover:text-slate-700 p-1 rounded-lg transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </motion.div>
          )}

          {notice && (
            <motion.div
              initial={{ opacity: 0, y: -16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -16, scale: 0.96 }}
              transition={{ duration: 0.2 }}
              className="pointer-events-auto w-full p-3.5 bg-brand-50 border border-brand-200 text-brand-900 text-xs rounded-xl font-semibold shadow-xl flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 text-brand-600" />
                <span>{notice}</span>
              </div>
              {onNoticeDismiss && (
                <button
                  type="button"
                  onClick={onNoticeDismiss}
                  className="text-brand-600 hover:text-brand-900 p-1 rounded-lg transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Top Navigation Bar */}
      <header className="max-w-5xl mx-auto w-full flex justify-between items-center z-10 relative">
        <button
          type="button"
          onClick={() => onToggleMode && onToggleMode('landing')}
          title="Return to Home"
          className="cursor-pointer flex items-center gap-2.5 group"
        >
          <img src={logo} alt="RapidDoc Logo" className="w-9 h-9 object-contain" />
          <span className="font-black text-slate-900 text-lg tracking-tight">
            Rapid<span className="text-brand-600">Doc</span>
          </span>
        </button>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => switchMode(!isSignUp)}
            className="hidden sm:inline-flex items-center gap-1.5 text-xs font-bold text-brand-700 bg-brand-50 hover:bg-brand-100 border border-brand-200/80 px-3.5 py-2 rounded-xl transition cursor-pointer"
          >
            {isSignUp ? 'Switch to Sign In' : 'Switch to Create Account'}
          </button>

          <button
            type="button"
            onClick={() => onToggleMode && onToggleMode('landing')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-brand-600 bg-white hover:bg-slate-50 border border-slate-200 px-3.5 py-2 rounded-xl shadow-2xs transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Home
          </button>
        </div>
      </header>

      {/* Main Sliding Auth Card */}
      <main className="w-full flex-grow flex items-center justify-center py-4 z-10 relative">
        <div className="relative w-full max-w-[960px] flex items-center justify-center">
          {/* Soft Blue Ambient Halo matching Landing Page */}
          <div
            className="absolute -inset-6 sm:-inset-8 pointer-events-none -z-10 rounded-[48px] opacity-65 blur-[48px]"
            style={{
              background:
                'radial-gradient(circle at 30% 40%, rgba(54, 92, 255, 0.22), transparent 60%), radial-gradient(circle at 75% 65%, rgba(79, 107, 255, 0.18), transparent 60%)',
            }}
          />

          <div className={`rd-auth-container ${isSignUp ? 'sign-up-mode' : ''}`}>
            {/* Forms Layer */}
            <div className="rd-forms-container">
              <div className="rd-signin-signup">
                {/* ── Sign In Form ── */}
                <form className="rd-form rd-sign-in-form" onSubmit={handleLoginSubmit}>
                  <div className="text-center mb-5">
                    <div className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-brand-50 border border-brand-100 text-brand-600 mb-2.5 shadow-2xs">
                      <Lock className="w-5 h-5 stroke-[2.2]" />
                    </div>
                    <h2 className="text-2xl sm:text-[26px] font-extrabold text-slate-900 tracking-tight">
                      Sign in to RapidDoc
                    </h2>
                    <p className="text-xs text-slate-500 font-medium mt-1">
                      Welcome back! Enter your credentials to open your workspace.
                    </p>
                  </div>

                  {/* Email Input */}
                  <div className="rd-input-field">
                    <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type="email"
                      placeholder="name@work-email.com"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      required
                    />
                  </div>

                  {/* Password Input */}
                  <div className="rd-input-field">
                    <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type={showLoginPassword ? 'text' : 'password'}
                      placeholder="Enter your password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword(!showLoginPassword)}
                      className="text-slate-400 hover:text-slate-600 focus:outline-none p-1 cursor-pointer"
                    >
                      {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {/* Forgot Password Link */}
                  <div className="w-full max-w-[360px] flex justify-end mt-1 mb-3">
                    <button
                      type="button"
                      onClick={() => {
                        setForgotStatus({ loading: false, success: false, msg: '' });
                        setForgotEmail(loginEmail);
                        setShowForgotModal(true);
                      }}
                      className="text-xs font-semibold text-brand-600 hover:text-brand-700 hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>

                  {/* Submit Button */}
                  <button
                    type="submit"
                    disabled={loginLoading}
                    className="rd-btn rd-btn-solid"
                  >
                    {loginLoading ? (
                      <div className="flex items-center justify-center gap-2">
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        <span>Signing in...</span>
                      </div>
                    ) : (
                      <div className="flex items-center justify-center gap-1.5">
                        <span>Sign In</span>
                        <ArrowRight className="w-4 h-4" />
                      </div>
                    )}
                  </button>

                  <p className="text-center text-xs text-slate-500 mt-5">
                    New to RapidDoc?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode(true)}
                      className="font-bold text-brand-600 hover:text-brand-700 hover:underline cursor-pointer"
                    >
                      Create an account
                    </button>
                  </p>
                </form>

                {/* ── Sign Up Form ── */}
                <form className="rd-form rd-sign-up-form" onSubmit={handleRegisterSubmit}>
                  <div className="text-center mb-4">
                    <div className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-brand-50 border border-brand-100 text-brand-600 mb-2 shadow-2xs">
                      <Sparkles className="w-5 h-5 stroke-[2.2]" />
                    </div>
                    <h2 className="text-2xl sm:text-[25px] font-extrabold text-slate-900 tracking-tight">
                      Create your account
                    </h2>
                    <p className="text-xs text-slate-500 font-medium mt-0.5">
                      Start editing DOCX &amp; PDF reports with zero format loss.
                    </p>
                  </div>

                  {/* Full Name Input */}
                  <div className="rd-input-field">
                    <User className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type="text"
                      placeholder="Full Name"
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      required
                    />
                  </div>

                  {/* Email Input */}
                  <div className="rd-input-field">
                    <Mail className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type="email"
                      placeholder="Work email address"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      required
                    />
                  </div>

                  {/* Password Input */}
                  <div className="rd-input-field">
                    <Lock className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type={showRegPassword ? 'text' : 'password'}
                      placeholder="Create password (min 6 chars)"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegPassword(!showRegPassword)}
                      className="text-slate-400 hover:text-slate-600 focus:outline-none p-1 cursor-pointer"
                    >
                      {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {/* Confirm Password Input */}
                  <div className="rd-input-field">
                    <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0" />
                    <input
                      type={showRegConfirmPassword ? 'text' : 'password'}
                      placeholder="Confirm password"
                      value={regConfirmPassword}
                      onChange={(e) => setRegConfirmPassword(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowRegConfirmPassword(!showRegConfirmPassword)}
                      className="text-slate-400 hover:text-slate-600 focus:outline-none p-1 cursor-pointer"
                    >
                      {showRegConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {/* Password Strength Indicator */}
                  {regPassword && (
                    <div className="w-full max-w-[360px] mt-1 mb-2">
                      <div className="flex justify-between items-center mb-1">
                        <span className="text-[10px] text-slate-400 font-semibold uppercase">Strength</span>
                        <span className="text-[11px] font-bold text-slate-600">{getStrengthLabel()}</span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden p-0.5">
                        <div className={`h-full rounded-full transition-all duration-300 ${passwordStrength >= 1 ? getStrengthColor() : 'bg-transparent'}`} />
                        <div className={`h-full rounded-full transition-all duration-300 ${passwordStrength >= 2 ? getStrengthColor() : 'bg-transparent'}`} />
                        <div className={`h-full rounded-full transition-all duration-300 ${passwordStrength >= 3 ? getStrengthColor() : 'bg-transparent'}`} />
                        <div className={`h-full rounded-full transition-all duration-300 ${passwordStrength >= 4 ? getStrengthColor() : 'bg-transparent'}`} />
                      </div>
                    </div>
                  )}

                  {/* Submit Button */}
                  <button
                    type="submit"
                    disabled={regLoading}
                    className="rd-btn rd-btn-solid mt-2"
                  >
                    {regLoading ? (
                      <div className="flex items-center justify-center gap-2">
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        <span>Creating Account...</span>
                      </div>
                    ) : (
                      <div className="flex items-center justify-center gap-1.5">
                        <span>Get Started Free</span>
                        <ArrowRight className="w-4 h-4" />
                      </div>
                    )}
                  </button>

                  <p className="text-center text-xs text-slate-500 mt-4">
                    Already have an account?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode(false)}
                      className="font-bold text-brand-600 hover:text-brand-700 hover:underline cursor-pointer"
                    >
                      Sign in instead
                    </button>
                  </p>
                </form>
              </div>
            </div>

            {/* Sliding Blue Overlay Panels */}
            <div className="rd-panels-container">
              {/* Left Overlay Panel (Visible in Sign In mode) */}
              <div className="rd-panel rd-left-panel">
                <div className="rd-panel-content">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 border border-white/25 text-white text-[11px] font-bold uppercase tracking-wider mb-3">
                    <Sparkles className="w-3.5 h-3.5" />
                    RapidDoc AI Studio
                  </div>
                  <h3>New to RapidDoc?</h3>
                  <p>
                    Create a free workspace to edit Word &amp; PDF reports, run AI summaries, and save document chat histories.
                  </p>
                  <button
                    type="button"
                    className="rd-btn rd-btn-transparent"
                    onClick={() => switchMode(true)}
                  >
                    Create Account
                  </button>
                </div>
              </div>

              {/* Right Overlay Panel (Visible in Sign Up mode) */}
              <div className="rd-panel rd-right-panel">
                <div className="rd-panel-content">
                  <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 border border-white/25 text-white text-[11px] font-bold uppercase tracking-wider mb-3">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Encrypted Workspace
                  </div>
                  <h3>Already a Member?</h3>
                  <p>
                    Sign back in to pick up where you left off with your active documents, saved chats, and lossless exports.
                  </p>
                  <button
                    type="button"
                    className="rd-btn rd-btn-transparent"
                    onClick={() => switchMode(false)}
                  >
                    Sign In
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="max-w-5xl mx-auto w-full flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs text-slate-500 font-medium z-10 relative">
        <span>© {new Date().getFullYear()} RapidDoc AI Technologies</span>
        <div className="flex items-center gap-5">
          <a href="#privacy" className="hover:text-brand-600 transition">Privacy Policy</a>
          <a href="#terms" className="hover:text-brand-600 transition">Terms of Service</a>
          <a href="#cookies" className="hover:text-brand-600 transition">Cookie Policy</a>
          <a href="#help" className="hover:text-brand-600 transition">Help Center</a>
        </div>
      </footer>

      {/* Forgot Password Modal */}
      <AnimatePresence>
        {showForgotModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              className="w-full max-w-md bg-white rounded-2xl p-6 shadow-2xl border border-slate-200 text-left relative"
            >
              <button
                onClick={() => {
                  setShowForgotModal(false);
                  setForgotStep(1);
                  setForgotEmail('');
                  setForgotOtp('');
                  setDevOtp('');
                  setResendIn(0);
                  setNewPassword('');
                  setConfirmNewPassword('');
                  setForgotStatus({ loading: false, success: false, msg: '' });
                }}
                className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl bg-brand-50 border border-brand-100 text-brand-600 flex items-center justify-center">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {forgotStep === 1 && 'Reset Password'}
                    {forgotStep === 2 && 'Verify OTP'}
                    {forgotStep === 3 && 'Set New Password'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {forgotStep === 1 && 'Enter your registered email to receive an OTP'}
                    {forgotStep === 2 && 'Enter the 6-digit code sent to your email'}
                    {forgotStep === 3 && 'Create your new password'}
                  </p>
                </div>
              </div>

              {forgotStatus.success ? (
                <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs rounded-xl font-medium mb-2 flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold mb-1">Success</p>
                    <p className="text-emerald-800">{forgotStatus.msg}</p>
                  </div>
                </div>
              ) : forgotStep === 1 ? (
                <form onSubmit={handleForgotSubmit} className="space-y-4">
                  {forgotStatus.msg && (
                    <div className="p-3 bg-brand-50 border border-brand-200 text-brand-800 text-xs rounded-xl font-medium">
                      {forgotStatus.msg}
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">Registered Email</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        placeholder="you@company.com"
                        value={forgotEmail}
                        onChange={(e) => setForgotEmail(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-500/15 outline-none transition"
                        required
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowForgotModal(false);
                        setForgotStep(1);
                        setForgotEmail('');
                        setForgotStatus({ loading: false, success: false, msg: '' });
                      }}
                      className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={forgotStatus.loading}
                      className="px-5 py-2 text-xs font-bold text-white bg-brand-600 hover:bg-brand-700 rounded-xl shadow-xs transition cursor-pointer disabled:opacity-60"
                    >
                      {forgotStatus.loading ? 'Sending...' : 'Send OTP'}
                    </button>
                  </div>
                </form>
              ) : forgotStep === 2 ? (
                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  {forgotStatus.msg && (
                    <div className="p-3 bg-brand-50 border border-brand-200 text-brand-800 text-xs rounded-xl font-medium">
                      {forgotStatus.msg}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">Enter 6-Digit OTP</label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        placeholder="123456"
                        maxLength={6}
                        value={forgotOtp}
                        onChange={(e) => setForgotOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-500/15 outline-none transition tracking-widest text-center font-mono text-base"
                        required
                      />
                    </div>
                  </div>

                  {devOtp && (
                    <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl">
                      <p className="text-[11px] font-semibold text-blue-900 mb-1">Development mode — no email server configured</p>
                      <p className="text-[11px] text-blue-700 leading-relaxed">
                        Your OTP is <span className="font-mono font-bold tracking-widest text-blue-900">{devOtp}</span> (already filled in).
                        Configure SMTP in <span className="font-mono">backend/.env</span> to send it by email instead.
                      </p>
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setForgotStep(1);
                        setForgotOtp('');
                        setDevOtp('');
                        setForgotStatus({ loading: false, success: false, msg: '' });
                      }}
                      className="px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                    >
                      Back
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleResendOtp}
                        disabled={forgotStatus.loading || resendIn > 0}
                        className="px-3 py-2 text-xs font-semibold text-brand-700 hover:bg-brand-50 rounded-xl transition cursor-pointer disabled:opacity-50"
                      >
                        {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend OTP'}
                      </button>
                      <button
                        type="submit"
                        disabled={forgotStatus.loading}
                        className="px-5 py-2 text-xs font-bold text-white bg-brand-600 hover:bg-brand-700 rounded-xl shadow-xs transition cursor-pointer disabled:opacity-60"
                      >
                        {forgotStatus.loading ? 'Verifying...' : 'Verify OTP'}
                      </button>
                    </div>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleResetPassword} className="space-y-4">
                  {forgotStatus.msg && (
                    <div className={`p-3 text-xs rounded-xl font-medium ${forgotStatus.success ? 'bg-emerald-50 border border-emerald-200 text-emerald-700' : 'bg-brand-50 border border-brand-200 text-brand-800'}`}>
                      {forgotStatus.msg}
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">New Password</label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        placeholder="Enter new password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className="w-full pl-10 pr-10 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-500/15 outline-none transition"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword(!showNewPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">Confirm New Password</label>
                    <div className="relative">
                      <ShieldCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type={showConfirmNewPassword ? 'text' : 'password'}
                        placeholder="Confirm new password"
                        value={confirmNewPassword}
                        onChange={(e) => setConfirmNewPassword(e.target.value)}
                        className="w-full pl-10 pr-10 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-500/15 outline-none transition"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmNewPassword(!showConfirmNewPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showConfirmNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setForgotStep(2);
                        setNewPassword('');
                        setConfirmNewPassword('');
                        setForgotStatus({ loading: false, success: false, msg: '' });
                      }}
                      className="px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={forgotStatus.loading || forgotStatus.success}
                      className="px-5 py-2 text-xs font-bold text-white bg-brand-600 hover:bg-brand-700 rounded-xl shadow-xs transition cursor-pointer disabled:opacity-60"
                    >
                      {forgotStatus.loading ? 'Resetting...' : forgotStatus.success ? 'Done' : 'Reset Password'}
                    </button>
                  </div>
                </form>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Sign Up Email OTP Verification Modal */}
      <AnimatePresence>
        {showRegOtpModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              className="w-full max-w-md bg-white rounded-2xl p-6 shadow-2xl border border-slate-200 text-left relative"
            >
              <button
                type="button"
                onClick={() => {
                  setShowRegOtpModal(false);
                  setRegOtp('');
                  setRegDevOtp('');
                  setRegResendIn(0);
                  setRegOtpStatus({ loading: false, msg: '' });
                }}
                className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl bg-brand-50 border border-brand-100 text-brand-600 flex items-center justify-center">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">Verify Your Email</h3>
                  <p className="text-xs text-slate-500">
                    Enter the 6-digit code sent to {regEmail.trim().toLowerCase()}
                  </p>
                </div>
              </div>

              <form onSubmit={handleVerifyRegisterOtp} className="space-y-4">
                {regOtpStatus.msg && (
                  <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-xl font-medium">
                    {regOtpStatus.msg}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">Enter 6-Digit OTP</label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="123456"
                      maxLength={6}
                      value={regOtp}
                      onChange={(e) => setRegOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className="w-full pl-10 pr-4 py-2.5 text-base bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-500/15 outline-none transition tracking-widest text-center font-mono"
                      required
                    />
                  </div>
                </div>

                {regDevOtp && (
                  <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl">
                    <p className="text-[11px] font-semibold text-sky-800 mb-1">Development mode — no email server configured</p>
                    <p className="text-[11px] text-sky-700 leading-relaxed">
                      Your OTP is <span className="font-mono font-bold tracking-widest text-sky-900">{regDevOtp}</span> (already filled in).
                      Configure SMTP in <span className="font-mono">backend/.env</span> to send it by email instead.
                    </p>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowRegOtpModal(false);
                      setRegOtp('');
                      setRegDevOtp('');
                      setRegOtpStatus({ loading: false, msg: '' });
                    }}
                    className="px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                  >
                    Back
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleResendRegisterOtp}
                      disabled={regOtpStatus.loading || regResendIn > 0}
                      className="px-3 py-2 text-xs font-semibold text-brand-700 hover:bg-brand-50 rounded-xl transition cursor-pointer disabled:opacity-50"
                    >
                      {regResendIn > 0 ? `Resend in ${regResendIn}s` : 'Resend OTP'}
                    </button>
                    <button
                      type="submit"
                      disabled={regOtpStatus.loading}
                      className="px-5 py-2 text-xs font-bold text-white bg-brand-600 hover:bg-brand-700 rounded-xl shadow-xs transition cursor-pointer disabled:opacity-60"
                    >
                      {regOtpStatus.loading ? 'Verifying...' : 'Verify & Create Account'}
                    </button>
                  </div>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Sliding Auth Container Styles (Pure White & Brand Blue) */}
      <style>{`
        .rd-auth-container {
          position: relative;
          width: 100%;
          max-width: 960px;
          height: 620px;
          background: #FFFFFF;
          border-radius: 32px;
          box-shadow: 0 25px 60px -15px rgba(54, 92, 255, 0.16), 0 8px 24px rgba(15, 23, 42, 0.05);
          border: 1px solid rgba(226, 232, 240, 0.95);
          overflow: hidden;
        }

        .rd-forms-container {
          position: absolute;
          width: 100%;
          height: 100%;
          top: 0;
          left: 0;
        }

        .rd-signin-signup {
          position: absolute;
          top: 50%;
          transform: translate(-50%, -50%);
          left: 75%;
          width: 50%;
          transition: left 1.1s cubic-bezier(0.77, 0, 0.175, 1);
          display: grid;
          grid-template-columns: 1fr;
          z-index: 5;
        }

        .rd-auth-container.sign-up-mode .rd-signin-signup {
          left: 25%;
        }

        .rd-form {
          display: flex;
          align-items: center;
          justify-content: center;
          flex-direction: column;
          padding: 0 3.25rem;
          transition: opacity 0.5s ease-in-out, transform 0.6s cubic-bezier(0.77, 0, 0.175, 1);
          overflow: hidden;
          grid-column: 1 / 2;
          grid-row: 1 / 2;
          width: 100%;
        }

        .rd-form.rd-sign-in-form {
          opacity: 1;
          z-index: 2;
          pointer-events: all;
          transform: scale(1);
        }

        .rd-form.rd-sign-up-form {
          opacity: 0;
          z-index: 1;
          pointer-events: none;
          transform: scale(0.96);
        }

        .rd-auth-container.sign-up-mode .rd-form.rd-sign-in-form {
          opacity: 0;
          z-index: 1;
          pointer-events: none;
          transform: scale(0.96);
        }

        .rd-auth-container.sign-up-mode .rd-form.rd-sign-up-form {
          opacity: 1;
          z-index: 2;
          pointer-events: all;
          transform: scale(1);
        }

        .rd-input-field {
          max-width: 360px;
          width: 100%;
          background-color: #F8FAFC;
          margin: 5px 0;
          height: 46px;
          border-radius: 14px;
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 0 14px;
          position: relative;
          border: 1px solid #E2E8F0;
          transition: all 0.25s ease;
        }

        .rd-input-field:focus-within {
          background-color: #FFFFFF;
          border-color: #365CFF;
          box-shadow: 0 0 0 3px rgba(54, 92, 255, 0.12);
        }

        .rd-input-field input {
          background: none;
          outline: none;
          border: none;
          line-height: 1;
          font-weight: 500;
          font-size: 0.875rem;
          color: #0F172A;
          width: 100%;
        }

        .rd-input-field input::placeholder {
          color: #94A3B8;
          font-weight: 400;
        }

        .rd-btn {
          width: 100%;
          max-width: 360px;
          height: 46px;
          border-radius: 14px;
          font-weight: 700;
          font-size: 0.875rem;
          cursor: pointer;
          transition: all 0.25s ease;
          display: flex;
          align-items: center;
          justify-content: center;
          border: none;
          outline: none;
        }

        .rd-btn-solid {
          background: linear-gradient(135deg, #365CFF 0%, #4F6BFF 100%);
          color: #FFFFFF;
          box-shadow: 0 8px 20px -4px rgba(54, 92, 255, 0.35);
        }

        .rd-btn-solid:hover:not(:disabled) {
          background: linear-gradient(135deg, #2E4CFF 0%, #365CFF 100%);
          transform: translateY(-1.5px);
          box-shadow: 0 12px 25px -4px rgba(54, 92, 255, 0.45);
        }

        .rd-btn-solid:disabled {
          opacity: 0.65;
          cursor: wait;
        }

        .rd-panels-container {
          position: absolute;
          height: 100%;
          width: 100%;
          top: 0;
          left: 0;
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          pointer-events: none;
        }

        .rd-panel {
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          justify-content: center;
          text-align: center;
          z-index: 7;
        }

        .rd-left-panel {
          padding: 3rem 16% 2rem 10%;
        }

        .rd-right-panel {
          padding: 3rem 10% 2rem 16%;
        }

        .rd-panel-content {
          color: #FFFFFF;
          display: flex;
          flex-direction: column;
          align-items: center;
          transition: transform 1.1s cubic-bezier(0.77, 0, 0.175, 1), opacity 0.6s ease;
        }

        .rd-left-panel .rd-panel-content {
          transform: translateX(0);
          opacity: 1;
          pointer-events: all;
        }

        .rd-right-panel .rd-panel-content {
          transform: translateX(700px);
          opacity: 0;
          pointer-events: none;
        }

        .rd-auth-container.sign-up-mode .rd-left-panel .rd-panel-content {
          transform: translateX(-700px);
          opacity: 0;
          pointer-events: none;
        }

        .rd-auth-container.sign-up-mode .rd-right-panel .rd-panel-content {
          transform: translateX(0);
          opacity: 1;
          pointer-events: all;
        }

        .rd-panel h3 {
          font-weight: 800;
          line-height: 1.15;
          font-size: 1.75rem;
          margin-bottom: 10px;
          letter-spacing: -0.02em;
          color: #FFFFFF;
        }

        .rd-panel p {
          font-size: 0.875rem;
          padding: 0.4rem 0 1.4rem 0;
          line-height: 1.6;
          color: rgba(255, 255, 255, 0.92);
          max-width: 290px;
        }

        .rd-btn-transparent {
          background: rgba(255, 255, 255, 0.16);
          backdrop-filter: blur(10px);
          border: 1.5px solid rgba(255, 255, 255, 0.72);
          color: #FFFFFF;
          max-width: 175px;
          height: 42px;
          border-radius: 12px;
          font-size: 0.825rem;
          font-weight: 700;
          cursor: pointer;
        }

        .rd-btn-transparent:hover {
          background: #FFFFFF;
          color: #365CFF;
          border-color: #FFFFFF;
          transform: translateY(-2px);
        }

        /* Dynamic Moving Brand Blue Curve */
        .rd-auth-container:before {
          content: "";
          position: absolute;
          height: 2000px;
          width: 2000px;
          top: -10%;
          right: 48%;
          transform: translateY(-50%);
          background: linear-gradient(-45deg, #2563EB 0%, #365CFF 45%, #4F6BFF 78%, #2E4CFF 100%);
          transition: transform 1.1s cubic-bezier(0.77, 0, 0.175, 1);
          border-radius: 50%;
          z-index: 6;
          box-shadow: 0 0 80px rgba(54, 92, 255, 0.35);
        }

        .rd-auth-container.sign-up-mode:before {
          transform: translate(100%, -50%);
        }

        @media (max-width: 870px) {
          .rd-auth-container {
            min-height: 820px;
            height: auto;
          }
          .rd-signin-signup {
            width: 100%;
            top: 95%;
            transform: translate(-50%, -100%);
            left: 50% !important;
            transition: 1.1s cubic-bezier(0.77, 0, 0.175, 1);
          }
          .rd-panels-container {
            grid-template-columns: 1fr;
            grid-template-rows: 1fr 2fr 1fr;
          }
          .rd-panel {
            flex-direction: row;
            justify-content: space-around;
            align-items: center;
            padding: 1.75rem 8%;
            grid-column: 1 / 2;
          }
          .rd-right-panel {
            grid-row: 3 / 4;
          }
          .rd-left-panel {
            grid-row: 1 / 2;
          }
          .rd-panel-content {
            padding-right: 6%;
          }
          .rd-panel h3 {
            font-size: 1.3rem;
          }
          .rd-panel p {
            font-size: 0.75rem;
            padding: 0.3rem 0 0.75rem 0;
          }
          .rd-btn-transparent {
            width: 136px;
            height: 38px;
            font-size: 0.75rem;
          }
          .rd-auth-container:before {
            width: 1500px;
            height: 1500px;
            transform: translateX(-50%);
            left: 30%;
            bottom: 68%;
            right: initial;
            top: initial;
            transition: 1.2s cubic-bezier(0.77, 0, 0.175, 1);
          }
          .rd-auth-container.sign-up-mode:before {
            transform: translate(-50%, 100%);
            bottom: 32%;
            right: initial;
          }
          .rd-auth-container.sign-up-mode .rd-left-panel .rd-panel-content {
            transform: translateY(-300px);
          }
          .rd-auth-container.sign-up-mode .rd-right-panel .rd-panel-content {
            transform: translateY(0px);
          }
          .rd-right-panel .rd-panel-content {
            transform: translateY(300px);
          }
          .rd-auth-container.sign-up-mode .rd-signin-signup {
            top: 5%;
            transform: translate(-50%, 0);
          }
        }

        @media (max-width: 570px) {
          .rd-form {
            padding: 0 1.25rem;
          }
          .rd-panel-content {
            padding: 0.5rem 1rem;
          }
        }
      `}</style>
    </div>
  );
};

export default AuthSwitch;
