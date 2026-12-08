import React, { useState } from 'react';
import { Lock, ShieldCheck, UserPlus, LogIn } from 'lucide-react';
import type { AuthStatus, AuthUser } from '../types';
import { medSupplyApi } from '../api';
import { MedSupplyLogo } from './MedSupplyLogo';

interface AuthViewProps {
  authStatus: AuthStatus;
  onAuthenticated: (token: string, user: AuthUser) => void;
}

export const AuthView: React.FC<AuthViewProps> = ({ authStatus, onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passcode, setPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      if (!authStatus.hasAdmin) {
        const res = await medSupplyApi.setupAdmin({
          name,
          email,
          password,
          passcode: authStatus.passcodeRequired ? passcode : undefined,
        });
        onAuthenticated(res.token, res.user);
        return;
      }

      if (mode === 'register') {
        const res = await medSupplyApi.register({ name, email, password });
        onAuthenticated(res.token, res.user);
      } else {
        const res = await medSupplyApi.login({ email, password });
        onAuthenticated(res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  const isFirstSetup = !authStatus.hasAdmin;

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-100 via-sky-100 to-blue-200/70 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md bg-white/95 border border-blue-200/90 rounded-2xl shadow-lg overflow-hidden">
        <div className="px-6 py-5 border-b border-blue-200/70 bg-gradient-to-r from-blue-100/80 to-sky-50 flex items-center justify-between gap-4">
          <MedSupplyLogo />
          <ShieldCheck className="w-5 h-5 text-teal-700 shrink-0" />
        </div>

        <div className="p-6 space-y-5">
          {isFirstSetup ? (
            <div className="space-y-1.5">
              <h1 className="text-lg font-semibold text-slate-900">Create Primary Administrator</h1>
              <p className="text-xs text-slate-600 leading-relaxed">
                Set up the first administrator account for your hospital network. You can add Pharmacists and Viewers inside Settings after signing in.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    mode === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                  }}
                  className={`py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    mode === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Create Staff Account
                </button>
              </div>
              <p className="text-xs text-slate-600">
                {mode === 'login'
                  ? 'Sign in with your MedSupply staff account to view hospital stock and supply alerts.'
                  : 'New self-registered staff accounts start with read-only Viewer access. An Admin can upgrade roles anytime.'}
              </p>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            {(isFirstSetup || mode === 'register') && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-semibold text-slate-700 mb-1">
                  Full Name
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Dr. Maya Patel"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-700 mb-1">
                Work Email
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@hospital.org"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700 mb-1">
                Password <span className="font-normal text-slate-400">(min 8 characters)</span>
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
              />
            </div>

            {isFirstSetup && authStatus.passcodeRequired && (
              <div>
                <label htmlFor="auth-passcode" className="block text-xs font-semibold text-slate-700 mb-1">
                  Admin Setup Passcode
                </label>
                <input
                  id="auth-passcode"
                  type="password"
                  required
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Enter configured setup passcode"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-teal-700"
                />
              </div>
            )}

            {error && (
              <div role="alert" className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 text-xs font-semibold bg-teal-700 hover:bg-teal-800 text-white rounded-lg inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isFirstSetup ? (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  {submitting ? 'Creating Admin...' : 'Create Admin Account'}
                </>
              ) : mode === 'register' ? (
                <>
                  <UserPlus className="w-3.5 h-3.5" />
                  {submitting ? 'Creating Account...' : 'Create Viewer Account'}
                </>
              ) : (
                <>
                  <LogIn className="w-3.5 h-3.5" />
                  {submitting ? 'Signing In...' : 'Sign In'}
                </>
              )}
            </button>
          </form>

          <div className="pt-3 border-t border-slate-100 text-[11px] text-slate-500 space-y-1">
            <p>
              <strong className="text-slate-700">Roles:</strong> Admin (full control &amp; users) · Pharmacist (stock, transfers &amp; orders) · Viewer (read-only &amp; AI Q&amp;A)
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
