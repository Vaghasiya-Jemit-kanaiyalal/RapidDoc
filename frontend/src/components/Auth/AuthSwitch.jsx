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
  FileText,
  Cpu,
  History,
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

  // Sync mode if initialMode prop updates from external navigation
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

  // Calculate password strength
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

  // Handle Forgot Password - step 1: request OTP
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

  // Step 2: verify the OTP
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

  // Step 3: set the new password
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
      case 3: return 'bg-emerald-500';
      case 4: return 'bg-emerald-600';
      default: return 'bg-slate-200';
    }
  };

  const highlights = [
    {
      icon: FileText,
      title: 'Lossless AST Document Engine',
      desc: 'Edit DOCX tables, headers, and PDF blocks while keeping 100% of original styling intact.',
    },
    {
      icon: Cpu,
      title: 'Hybrid Neural Intelligence',
      desc: 'Private local transformers paired with Gemini AI for summarization, MCQs, and natural commands.',
    },
    {
      icon: History,
      title: 'Persistent Chat & Version Snapshots',
      desc: 'Review full AI conversations per document and restore previous file versions anytime.',
    },
  ];

  return (
    <div className="min-h-screen w-full flex flex-col justify-between py-5 px-4 sm:px-6 lg:px-8 bg-slate-50 relative overflow-x-hidden font-sans text-slate-900">
      {/* Subtle Enterprise Grid Backdrop */}
      <div className="pointer-events-none fixed inset-0 z-0" aria-hidden="true">
        <div
          className="absolute inset-0 opacity-[0.45]"
          style={{
            backgroundImage: 'radial-gradient(#CBD5E1 1px, transparent 1px)',
            backgroundSize: '24px 24px',
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-b from-white/70 via-slate-50/40 to-slate-100/80" />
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
              className="pointer-events-auto w-full p-3.5 bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-xl font-semibold shadow-xl flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 text-amber-600" />
                <span>{notice}</span>
              </div>
              {onNoticeDismiss && (
                <button
                  type="button"
                  onClick={onNoticeDismiss}
                  className="text-amber-600 hover:text-amber-900 p-1 rounded-lg transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Minimal Header */}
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

        <button
          type="button"
          onClick={() => onToggleMode && onToggleMode('landing')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 px-3.5 py-2 rounded-xl shadow-2xs transition cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Home
        </button>
      </header>

      {/* Main Enterprise Two-Column Auth Shell */}
      <main className="w-full flex-grow flex items-center justify-center py-6 z-10 relative">
        <div className="w-full max-w-5xl bg-white rounded-3xl border border-slate-200/90 shadow-[0_24px_64px_-16px_rgba(15,23,42,0.12)] overflow-hidden grid lg:grid-cols-[1fr_1.18fr]">
          {/* Left Branding & Value Panel */}
          <div className="bg-slate-900 text-white p-8 sm:p-10 flex flex-col justify-between relative overflow-hidden">
            {/* Clean subtle gradient accents */}
            <div className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full bg-brand-600/25 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-24 -left-24 w-64 h-64 rounded-full bg-indigo-500/20 blur-3xl" />

            <div className="relative z-10">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-blue-200 text-[11px] font-bold tracking-wide uppercase mb-6">
                <Sparkles className="w-3.5 h-3.5 text-brand-400" />
                Document Intelligence Workspace
              </div>

              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight text-white">
                {isSignUp
                  ? 'Create your workspace account'
                  : 'Welcome back to RapidDoc'}
              </h1>
              <p className="text-sm text-slate-300 mt-3 leading-relaxed">
                {isSignUp
                  ? 'Edit complex Word and PDF reports with AI-assisted precision while preserving every layout detail.'
                  : 'Access your active documents, saved AI chat histories, and lossless export pipelines.'}
              </p>

              <div className="mt-8 space-y-5">
                {highlights.map(({ icon: Icon, title, desc }) => (
                  <div key={title} className="flex items-start gap-3.5">
                    <div className="w-9 h-9 rounded-xl bg-white/10 border border-white/10 flex items-center justify-center shrink-0 text-blue-300">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-white">{title}</p>
                      <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">{desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="relative z-10 mt-10 pt-6 border-t border-white/10 flex items-center justify-between text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-300">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                Encrypted JWT Sessions
              </span>
              <span className="text-[11px] font-semibold text-slate-400">
                DOCX • PDF • AI Agent
              </span>
            </div>
          </div>

          {/* Right Auth Form Column */}
          <div className="p-7 sm:p-10 lg:p-12 flex flex-col justify-center bg-white">
            {/* Segmented Mode Switcher */}
            <div className="flex p-1 rounded-xl bg-slate-100 border border-slate-200/70 mb-8 max-w-sm mx-auto w-full">
              <button
                type="button"
                onClick={() => switchMode(false)}
                className={`flex-1 py-2 px-4 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  !isSignUp
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode(true)}
                className={`flex-1 py-2 px-4 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  isSignUp
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Create Account
              </button>
            </div>

            <AnimatePresence mode="wait">
              {!isSignUp ? (
                <motion.form
                  key="login-form"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2 }}
                  onSubmit={handleLoginSubmit}
                  className="max-w-sm mx-auto w-full space-y-4"
                >
                  <div className="mb-5">
                    <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">
                      Sign in to your account
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Enter your credentials to open your document workspace.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Email address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        placeholder="name@company.com"
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-500/15 outline-none transition"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-bold text-slate-700">
                        Password
                      </label>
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
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type={showLoginPassword ? 'text' : 'password'}
                        placeholder="Enter your password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        className="w-full pl-10 pr-10 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-500/15 outline-none transition"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword(!showLoginPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                      >
                        {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loginLoading}
                    className="w-full py-2.5 px-4 mt-2 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-bold text-sm shadow-sm shadow-brand-600/20 transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {loginLoading ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        <span>Signing in...</span>
                      </>
                    ) : (
                      <>
                        <span>Sign In</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>

                  <p className="text-center text-xs text-slate-500 pt-2">
                    Don&apos;t have an account?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode(true)}
                      className="font-bold text-brand-600 hover:text-brand-700 hover:underline cursor-pointer"
                    >
                      Create one free
                    </button>
                  </p>
                </motion.form>
              ) : (
                <motion.form
                  key="register-form"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.2 }}
                  onSubmit={handleRegisterSubmit}
                  className="max-w-sm mx-auto w-full space-y-3.5"
                >
                  <div className="mb-4">
                    <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">
                      Create your free account
                    </h2>
                    <p className="text-xs text-slate-500 mt-1">
                      Start editing and analyzing documents in seconds.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Full Name
                    </label>
                    <div className="relative">
                      <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        placeholder="Parth Thakkar"
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-500/15 outline-none transition"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Work Email
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        placeholder="name@company.com"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-500/15 outline-none transition"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type={showRegPassword ? 'text' : 'password'}
                        placeholder="Create a password (min 6 chars)"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        className="w-full pl-10 pr-10 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-500/15 outline-none transition"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPassword(!showRegPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                      >
                        {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Confirm Password
                    </label>
                    <div className="relative">
                      <ShieldCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type={showRegConfirmPassword ? 'text' : 'password'}
                        placeholder="Re-enter your password"
                        value={regConfirmPassword}
                        onChange={(e) => setRegConfirmPassword(e.target.value)}
                        className="w-full pl-10 pr-10 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-500/15 outline-none transition"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegConfirmPassword(!showRegConfirmPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
                      >
                        {showRegConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {regPassword && (
                    <div className="pt-0.5">
                      <div className="flex justify-between items-center mb-1">
                        <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">Password strength</span>
                        <span className="text-[11px] font-bold text-slate-600">{getStrengthLabel()}</span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div className={`h-full rounded-full transition-all duration-300 ${passwordStrength >= 1 ? getStrengthColor() : 'bg-transparent'}`} />
                        <div className={`h-full rounded-full transition-all duration-300 ${passwordStrength >= 2 ? getStrengthColor() : 'bg-transparent'}`} />
                        <div className={`h-full rounded-full transition-all duration-300 ${passwordStrength >= 3 ? getStrengthColor() : 'bg-transparent'}`} />
                        <div className={`h-full rounded-full transition-all duration-300 ${passwordStrength >= 4 ? getStrengthColor() : 'bg-transparent'}`} />
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={regLoading}
                    className="w-full py-2.5 px-4 mt-2 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-60 text-white font-bold text-sm shadow-sm shadow-brand-600/20 transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {regLoading ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        <span>Creating Account...</span>
                      </>
                    ) : (
                      <>
                        <span>Get Started Free</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>

                  <p className="text-center text-xs text-slate-500 pt-1">
                    Already have an account?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode(false)}
                      className="font-bold text-brand-600 hover:text-brand-700 hover:underline cursor-pointer"
                    >
                      Sign in instead
                    </button>
                  </p>
                </motion.form>
              )}
            </AnimatePresence>
          </div>
        </div>
      </main>

      {/* Clean Footer */}
      <footer className="max-w-5xl mx-auto w-full flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs text-slate-500 font-medium z-10 relative">
        <span>© {new Date().getFullYear()} RapidDoc AI Technologies</span>
        <div className="flex items-center gap-5">
          <a href="#privacy" className="hover:text-slate-900 transition">Privacy Policy</a>
          <a href="#terms" className="hover:text-slate-900 transition">Terms of Service</a>
          <a href="#cookies" className="hover:text-slate-900 transition">Cookie Policy</a>
          <a href="#help" className="hover:text-slate-900 transition">Help Center</a>
        </div>
      </footer>

      {/* Forgot Password Modal */}
      <AnimatePresence>
        {showForgotModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs">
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
                    <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-xl font-medium">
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
                    <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 text-xs rounded-xl font-medium">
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
                    <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl">
                      <p className="text-[11px] font-semibold text-sky-800 mb-1">Development mode — no email server configured</p>
                      <p className="text-[11px] text-sky-700 leading-relaxed">
                        Your OTP is <span className="font-mono font-bold tracking-widest text-sky-900">{devOtp}</span> (already filled in).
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
                    <div className={`p-3 text-xs rounded-xl font-medium ${forgotStatus.success ? 'bg-emerald-50 border border-emerald-200 text-emerald-700' : 'bg-amber-50 border border-amber-200 text-amber-800'}`}>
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
    </div>
  );
};

export default AuthSwitch;
