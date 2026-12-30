import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Building2, KeyRound, Moon, Sparkles, Sun } from 'lucide-react';
import { BrandLogo, Button, Card } from '../components/ui/Primitives';
import { apiRequest } from '../services/api';
import type { AppRoute } from '../types';

const AUTH_CAMPUS_IMAGE = '/src/assets/images/auth_campus_architecture_1798378721655.jpg';

interface AuthPagesProps {
  mode: 'signin' | 'signup' | 'forgot-password';
  initialInviteToken?: string;
  darkMode?: boolean;
  onToggleDark?: () => void;
  onNavigate: (route: AppRoute) => void;
  onAuthSuccess: (bundle: {
    token: string;
    user: unknown;
    activeInstitution: unknown;
    memberships: unknown[];
    roleName: string;
    permissions: string[];
  }) => void;
  onDemoLogin: () => Promise<void>;
}

export function AuthPages({
  mode,
  initialInviteToken,
  darkMode = true,
  onToggleDark,
  onNavigate,
  onAuthSuccess,
  onDemoLogin,
}: AuthPagesProps) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [institutionName, setInstitutionName] = useState('');
  const [institutionType, setInstitutionType] = useState('College / Higher Education Institution');
  const [inviteToken, setInviteToken] = useState(initialInviteToken || '');
  const [useInvite, setUseInvite] = useState(Boolean(initialInviteToken));
  const [resetCode, setResetCode] = useState('');
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);
    try {
      if (mode === 'signin') {
        const res = await apiRequest<Parameters<typeof onAuthSuccess>[0]>('/auth/signin', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
        onAuthSuccess(res);
      } else if (mode === 'signup') {
        const res = await apiRequest<Parameters<typeof onAuthSuccess>[0]>('/auth/signup', {
          method: 'POST',
          body: JSON.stringify({
            fullName,
            email,
            password,
            ...(useInvite && inviteToken.trim()
              ? { inviteToken: inviteToken.trim() }
              : { institutionName, institutionType }),
          }),
        });
        onAuthSuccess(res);
      } else if (mode === 'forgot-password') {
        if (resetStep === 'request') {
          const res = await apiRequest<{ message: string }>('/auth/forgot-password', {
            method: 'POST',
            body: JSON.stringify({ email }),
          });
          setInfo(`${res.message} Note: email delivery requires a configured mail provider in production.`);
          setResetStep('confirm');
        } else {
          const res = await apiRequest<{ message: string }>('/auth/reset-password', {
            method: 'POST',
            body: JSON.stringify({ email, resetCode, newPassword: password }),
          });
          setInfo(res.message);
          setTimeout(() => onNavigate('signin'), 1200);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication error.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8F6] dark:bg-[#0B0C0D] grid lg:grid-cols-12">
      {/* Left Architectural Panel (Desktop) */}
      <div className="hidden lg:flex lg:col-span-5 relative overflow-hidden bg-[#0B0C0D] border-r border-[#262A2D] flex-col justify-between p-10">
        <img
          src={AUTH_CAMPUS_IMAGE}
          alt="Modern university campus atrium at dusk"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-75"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C0D] via-[#0B0C0D]/45 to-[#0B0C0D]/55" />

        <div className="relative z-10 flex items-center justify-between">
          <div className="px-3 py-1.5 rounded-lg bg-[#0B0C0D]/70 border border-white/10 backdrop-blur-xs">
            <BrandLogo />
          </div>
        </div>

        <div className="relative z-10 space-y-4 max-w-md">
          <p className="text-xs font-medium text-[#B7F357]">
            Built for higher education teams
          </p>
          <h2 className="font-display text-3xl font-bold tracking-tight text-white leading-tight">
            One calm workspace for admissions, knowledge, and student answers.
          </h2>
          <p className="text-sm text-[#D1D5D2] leading-relaxed">
            Every institution operates inside an isolated tenant backed by PostgreSQL Row-Level Security and document-grounded AI.
          </p>
          <div className="pt-3 border-t border-white/15 flex items-center gap-4 text-xs text-[#C5C9C6]">
            <span>Tenant-isolated data</span>
            <span aria-hidden="true">·</span>
            <span>Cited AI responses</span>
            <span aria-hidden="true">·</span>
            <span>RBAC ready</span>
          </div>
        </div>
      </div>

      {/* Right Auth Form Column */}
      <div className="lg:col-span-7 flex flex-col justify-between p-5 sm:p-8 lg:p-10">
        <div className="max-w-md w-full mx-auto flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#626764] dark:text-[#98A09C] hover:text-[#141615] dark:hover:text-[#F3F4F2] cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Home
          </button>
          <div className="flex items-center gap-2">
            <div className="lg:hidden">
              <BrandLogo compact />
            </div>
            {onToggleDark && (
              <button
                type="button"
                onClick={onToggleDark}
                aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
                className="p-2 rounded-lg text-[#626764] dark:text-[#98A09C] hover:text-[#141615] dark:hover:text-[#F3F4F2] hover:bg-[#EFF1ED] dark:hover:bg-[#1B1E21] border border-[#E3E6E1] dark:border-[#262A2D] cursor-pointer"
              >
                {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            )}
          </div>
        </div>

        <div className="max-w-md w-full mx-auto my-8">
          <Card className="p-6 sm:p-7">
            <div className="mb-5">
              <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#141615] dark:text-[#F3F4F2]">
                {mode === 'signin' && 'Sign in to CAMPUS AI'}
                {mode === 'signup' && 'Create your institution workspace'}
                {mode === 'forgot-password' && 'Reset your password'}
              </h1>
              <p className="text-xs text-[#626764] dark:text-[#98A09C] mt-1">
                {mode === 'signin' && 'Access your college admissions CRM, knowledge base, and AI assistant.'}
                {mode === 'signup' && 'Set up an isolated workspace for your college or university in seconds.'}
                {mode === 'forgot-password' && 'Enter your institutional email to receive a password reset code.'}
              </p>
            </div>

            {error && (
              <div className="mb-4 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}
            {info && (
              <div className="mb-4 p-3 rounded-lg bg-[#EEFBD7] dark:bg-[#212E14] border border-[#D4F09A] dark:border-[#394D1E] text-xs text-[#3F6212] dark:text-[#B7F357]">
                {info}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {mode === 'signup' && (
                <div>
                  <label htmlFor="auth-name" className="block text-xs font-medium mb-1">Full Name *</label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Dr. Anisha Sharma"
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21] focus:outline-none focus:border-[#9588FA]"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium mb-1">Institutional Email *</label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@institution.edu"
                  className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21] focus:outline-none focus:border-[#9588FA]"
                />
              </div>

              {mode === 'signup' && (
                <>
                  <div className="flex items-center justify-between pt-0.5">
                    <button
                      type="button"
                      onClick={() => setUseInvite((p) => !p)}
                      className="text-xs font-medium text-[#6D28D9] dark:text-[#A78BFA] hover:underline cursor-pointer"
                    >
                      {useInvite ? 'Create a new institution instead' : 'Have a team invitation code?'}
                    </button>
                  </div>

                  {useInvite ? (
                    <div>
                      <label htmlFor="auth-invite" className="block text-xs font-medium mb-1">Invitation Token *</label>
                      <input
                        id="auth-invite"
                        type="text"
                        required
                        value={inviteToken}
                        onChange={(e) => setInviteToken(e.target.value)}
                        placeholder="Paste single-use invitation token"
                        className="w-full px-3 py-2.5 text-sm font-mono rounded-lg border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21] focus:outline-none focus:border-[#9588FA]"
                      />
                    </div>
                  ) : (
                    <>
                      <div>
                        <label htmlFor="auth-inst" className="block text-xs font-medium mb-1">Institution Name *</label>
                        <div className="relative">
                          <Building2 className="w-4 h-4 text-[#626764] dark:text-[#98A09C] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            id="auth-inst"
                            type="text"
                            required
                            value={institutionName}
                            onChange={(e) => setInstitutionName(e.target.value)}
                            placeholder="Pokhara College of Technology"
                            className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21] focus:outline-none focus:border-[#9588FA]"
                          />
                        </div>
                      </div>
                      <div>
                        <label htmlFor="auth-type" className="block text-xs font-medium mb-1">Institution Type</label>
                        <select
                          id="auth-type"
                          value={institutionType}
                          onChange={(e) => setInstitutionType(e.target.value)}
                          className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21] focus:outline-none focus:border-[#9588FA]"
                        >
                          <option>College / Higher Education Institution</option>
                          <option>University / Technical Institute</option>
                          <option>K-12 / High School</option>
                          <option>Vocational & Training Academy</option>
                        </select>
                      </div>
                    </>
                  )}
                </>
              )}

              {mode === 'forgot-password' && resetStep === 'confirm' && (
                <div>
                  <label htmlFor="reset-code" className="block text-xs font-medium mb-1">Reset Code *</label>
                  <input
                    id="reset-code"
                    type="text"
                    required
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    placeholder="Enter code"
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21] focus:outline-none focus:border-[#9588FA]"
                  />
                </div>
              )}

              {(mode === 'signin' || mode === 'signup' || (mode === 'forgot-password' && resetStep === 'confirm')) && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="auth-pass" className="block text-xs font-medium">
                      {mode === 'forgot-password' ? 'New Password *' : 'Password *'}
                    </label>
                    {mode === 'signin' && (
                      <button
                        type="button"
                        onClick={() => onNavigate('forgot-password')}
                        className="text-xs font-medium text-[#626764] dark:text-[#98A09C] hover:text-[#141615] dark:hover:text-[#F3F4F2] cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <input
                    id="auth-pass"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21] focus:outline-none focus:border-[#9588FA]"
                  />
                </div>
              )}

              <Button type="submit" variant="primary" disabled={loading} className="w-full">
                {loading
                  ? 'Please wait...'
                  : mode === 'signin'
                  ? 'Sign In'
                  : mode === 'signup'
                  ? useInvite
                    ? 'Accept Invitation & Join Team'
                    : 'Create Institution Workspace'
                  : resetStep === 'request'
                  ? 'Send Reset Instructions'
                  : 'Update Password'}
                <ArrowRight className="w-4 h-4" />
              </Button>
            </form>

            {mode !== 'forgot-password' && (
              <div className="mt-5 pt-5 border-t border-[#E3E6E1] dark:border-[#262A2D] space-y-2.5">
                <Button
                  type="button"
                  variant="lime"
                  onClick={async () => {
                    setLoading(true);
                    setError('');
                    try {
                      await onDemoLogin();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Unable to launch demo.');
                    } finally {
                      setLoading(false);
                    }
                  }}
                  disabled={loading}
                  className="w-full"
                >
                  <Sparkles className="w-4 h-4" />
                  Launch Demo Institution Workspace
                </Button>
                <p className="text-[11px] text-center text-[#626764] dark:text-[#98A09C]">
                  Explores seeded demo data for Biratnagar International College & Kathmandu School of Technology.
                </p>
              </div>
            )}

            <div className="mt-5 text-center text-xs text-[#626764] dark:text-[#98A09C]">
              {mode === 'signin' ? (
                <>
                  New institution?{' '}
                  <button
                    type="button"
                    onClick={() => onNavigate('signup')}
                    className="font-semibold text-[#141615] dark:text-[#F3F4F2] hover:underline cursor-pointer"
                  >
                    Create workspace
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => onNavigate('signin')}
                    className="font-semibold text-[#141615] dark:text-[#F3F4F2] hover:underline cursor-pointer"
                  >
                    Sign in
                  </button>
                </>
              )}
            </div>
          </Card>
        </div>

        <p className="text-center text-[11px] text-[#626764] dark:text-[#98A09C] flex items-center justify-center gap-1.5">
          <KeyRound className="w-3 h-3" />
          Tenant-isolated authentication · Scrypt password hashing
        </p>
      </div>
    </div>
  );
}
