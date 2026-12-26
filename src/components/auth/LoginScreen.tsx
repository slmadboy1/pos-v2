import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { getOrgNameFontCssStyle } from '../../utils/customFontManager';
import {
  Lock,
  User,
  Eye,
  EyeOff,
  ShieldCheck,
  Sparkles,
  AlertCircle,
  Database,
  CheckCircle2,
  ArrowLeft,
  Store,
  Clock,
} from 'lucide-react';
import { checkLoginLockout, recordFailedLogin, recordSuccessfulLogin } from '../../utils/securityUtils';
import { safeImageSrc } from '../../utils/imageUtils';
import { SYSTEM_NAME } from '../../utils/systemBrand';
import { isMySqlActive } from '../../lib/databaseRouter';

interface LoginScreenProps {
  onBackToWebsite?: () => void;
  onLoginSuccess?: () => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onBackToWebsite, onLoginSuccess }) => {
  const { loginWithServerVerification, storeSettings } = useApp();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(() => {
    try {
      const msg = sessionStorage.getItem('textile_session_expired_notice');
      if (msg) {
        sessionStorage.removeItem('textile_session_expired_notice');
        return msg;
      }
    } catch {}
    return null;
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [lockoutSeconds, setLockoutSeconds] = useState(0);

  // Check lockout on username change
  const handleUsernameChange = (newVal: string) => {
    setUsername(newVal);
    const lockout = checkLoginLockout(newVal);
    if (lockout.isLocked) {
      setLockoutSeconds(lockout.remainingSeconds);
      setErrorMessage(`Account temporarily locked due to multiple failed attempts. Please retry in ${lockout.remainingSeconds}s.`);
    } else {
      setLockoutSeconds(0);
      if (errorMessage?.includes('temporarily locked')) {
        setErrorMessage(null);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim()) {
      setErrorMessage('Please enter your username.');
      return;
    }

    const lockout = checkLoginLockout(username);
    if (lockout.isLocked) {
      setLockoutSeconds(lockout.remainingSeconds);
      setErrorMessage(`Account is locked. Please wait ${lockout.remainingSeconds}s before attempting again.`);
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setSessionNotice(null);

    try {
      const result = await loginWithServerVerification(username, password, rememberMe);
      setIsLoading(false);
      if (!result.success) {
        const failedLock = recordFailedLogin(username);
        if (failedLock.isLocked) {
          setLockoutSeconds(failedLock.remainingSeconds);
          setErrorMessage(`Too many failed login attempts. Security lockout active for ${failedLock.remainingSeconds} seconds.`);
        } else {
          setErrorMessage(result.error || 'Authentication failed. Please check credentials.');
        }
      } else {
        recordSuccessfulLogin(username);
        if (onLoginSuccess) {
          onLoginSuccess();
        }
      }
    } catch (err: any) {
      setIsLoading(false);
      setErrorMessage(err?.message || 'Authentication failed. Please try again.');
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 flex flex-col justify-center items-center px-4 py-8 text-slate-100 antialiased relative selection:bg-indigo-500 selection:text-white">
      {/* Subtle background glow */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

      <div className="w-full max-w-md relative z-10">
        {/* Return to Public Website */}
        {onBackToWebsite && (
          <div className="mb-4 flex justify-start">
            <button
              type="button"
              onClick={onBackToWebsite}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white text-xs font-semibold backdrop-blur-xs transition-colors cursor-pointer border border-white/10"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Return to Store Website</span>
            </button>
          </div>
        )}

        {/* Brand Header */}
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-indigo-600 text-white shadow-xl shadow-indigo-600/30 border border-indigo-400/30 mb-3">
            {safeImageSrc(storeSettings.dashboardLogoUrl) ? (
              <img
                src={safeImageSrc(storeSettings.dashboardLogoUrl)}
                alt="Logo"
                className="w-10 h-10 object-contain rounded"
              />
            ) : (
              <Sparkles className="w-7 h-7 text-white" />
            )}
          </div>
          <h1
            className="text-2xl font-bold tracking-tight text-white"
            style={getOrgNameFontCssStyle(storeSettings, { includeSize: false })}
          >
            {storeSettings.businessName || SYSTEM_NAME}
          </h1>
          <p className="text-xs text-indigo-300/80 mt-1">
            <span className="font-bold text-indigo-200 tracking-wide">{SYSTEM_NAME}</span> · Enterprise Textile POS, Barcode Printing & Inventory ERP
          </p>
        </div>

        {/* Login Card */}
        <div className="bg-white/95 backdrop-blur-md rounded-2xl p-6 sm:p-8 shadow-2xl border border-slate-200 text-slate-900">
          <div className="mb-5 pb-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Sign In to Terminal</h2>
              <p className="text-xs text-slate-500">Enter your assigned username & password</p>
            </div>
            <div
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-mono ${
                isMySqlActive()
                  ? 'bg-blue-50 text-blue-700 border border-blue-200'
                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
              }`}
            >
              <Database className="w-3 h-3" />
              <span>{isMySqlActive() ? 'MySQL Active' : 'Firestore Active'}</span>
            </div>
          </div>

          {sessionNotice && !errorMessage && (
            <div className="mb-4 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
              <Clock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong className="font-semibold block">Session Expired</strong>
                <span>{sessionNotice}</span>
              </div>
            </div>
          )}

          {errorMessage && (
            <div className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2 animate-fadeIn">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <strong className="font-semibold block">Authentication Error</strong>
                <span>{errorMessage}</span>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Username */}
            <div>
              <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                Username
              </label>
              <div className="relative">
                <input
                  type="text"
                  required
                  autoFocus
                  value={username}
                  onChange={(e) => handleUsernameChange(e.target.value)}
                  placeholder="Enter username"
                  className="w-full pl-9 pr-3 py-2.5 bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-300 rounded-xl text-sm font-medium text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-all"
                />
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
              </div>
            </div>

            {/* Password */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Password
                </label>
                <span className="text-[11px] text-slate-400">PIN or Password</span>
              </div>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-9 pr-10 py-2.5 bg-slate-50 hover:bg-slate-100/60 focus:bg-white border border-slate-300 rounded-xl text-sm font-mono text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-all"
                />
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none" />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 focus:outline-none p-0.5 cursor-pointer"
                  title={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Remember Me (30 days vs 5-hour idle expiry) */}
            <div className="flex items-start justify-between gap-2 pt-0.5">
              <label className="inline-flex items-start gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
                <span className="text-xs leading-tight">
                  <span className="font-semibold text-slate-800 block">Remember me for 30 days</span>
                  <span className="text-[11px] text-slate-500">
                    {rememberMe
                      ? 'Stay signed in for 30 days on this device.'
                      : 'Session expires after 5 hours of inactivity.'}
                  </span>
                </span>
              </label>
            </div>

            {/* Primary Submit Button */}
            <button
              type="submit"
              disabled={isLoading || lockoutSeconds > 0}
              className="w-full py-3 px-4 bg-indigo-600 hover:bg-indigo-700 active:bg-indigo-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold text-sm rounded-xl shadow-lg shadow-indigo-600/25 hover:shadow-indigo-600/35 transition-all flex items-center justify-center gap-2 cursor-pointer focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2"
            >
              {isLoading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  <span>Signing In...</span>
                </>
              ) : lockoutSeconds > 0 ? (
                <>
                  <Clock className="w-4 h-4" />
                  <span>Account Locked ({lockoutSeconds}s)</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4" />
                  <span>Sign In to Terminal</span>
                </>
              )}
            </button>
          </form>
        </div>

        {/* Security / System Footer */}
        <div className="mt-4 text-center text-slate-400 text-xs flex flex-col sm:flex-row items-center justify-center gap-2 sm:gap-3">
          <span className="flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            Super Admin Branch Control
          </span>
          <span className="hidden sm:inline">•</span>
          <span>Firebase Database</span>
          {onBackToWebsite && (
            <>
              <span className="hidden sm:inline">•</span>
              <button
                type="button"
                onClick={onBackToWebsite}
                className="text-indigo-400 hover:text-indigo-300 underline font-semibold cursor-pointer"
              >
                Storefront Website
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
