import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Building2, KeyRound, Sparkles } from 'lucide-react';
import { BrandLogo, Button, Card } from '../components/ui/Primitives';
import { apiRequest } from '../services/api';
import type { AppRoute } from '../types';

interface AuthPagesProps {
  mode: 'signin' | 'signup' | 'forgot-password';
  initialInviteToken?: string;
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

export function AuthPages({ mode, initialInviteToken, onNavigate, onAuthSuccess, onDemoLogin }: AuthPagesProps) {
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
    <div className="min-h-screen bg-[#FAFAF8] dark:bg-[#0F100F] flex flex-col justify-between p-5 lg:p-8">
      <div className="max-w-md w-full mx-auto flex items-center justify-between">
        <button
          type="button"
          onClick={() => onNavigate('landing')}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Home
        </button>
        <BrandLogo />
      </div>

      <div className="max-w-md w-full mx-auto my-8">
        <Card className="p-6 lg:p-7 shadow-sm">
          <div className="mb-5">
            <h1 className="font-display text-xl font-bold tracking-tight">
              {mode === 'signin' && 'Sign in to CAMPUS AI'}
              {mode === 'signup' && 'Create your institution workspace'}
              {mode === 'forgot-password' && 'Reset your password'}
            </h1>
            <p className="text-xs text-[#777B78] dark:text-[#9CA09C] mt-1">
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
            <div className="mb-4 p-3 rounded-lg bg-[#EEFBD7] dark:bg-[#263315] border border-[#D4F09A] dark:border-[#394D1E] text-xs text-[#3F6212] dark:text-[#B7F357]">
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
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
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
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
              />
            </div>

            {mode === 'signup' && (
              <>
                <div className="flex items-center justify-between pt-0.5">
                  <button
                    type="button"
                    onClick={() => setUseInvite((p) => !p)}
                    className="text-[11px] font-medium text-[#6D28D9] dark:text-[#A78BFA] hover:underline cursor-pointer"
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
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                    />
                  </div>
                ) : (
                  <>
                    <div>
                      <label htmlFor="auth-inst" className="block text-xs font-medium mb-1">Institution Name *</label>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-[#777B78] absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          id="auth-inst"
                          type="text"
                          required
                          value={institutionName}
                          onChange={(e) => setInstitutionName(e.target.value)}
                          placeholder="Pokhara College of Technology"
                          className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                        />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="auth-type" className="block text-xs font-medium mb-1">Institution Type</label>
                      <select
                        id="auth-type"
                        value={institutionType}
                        onChange={(e) => setInstitutionType(e.target.value)}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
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
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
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
                      className="text-[11px] font-medium text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3] cursor-pointer"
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
                  className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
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
            <div className="mt-5 pt-5 border-t border-[#E9EAE6] dark:border-[#2A2C29] space-y-3">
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
              <p className="text-[11px] text-center text-[#777B78]">
                Explores seeded demo data for Biratnagar International College & Kathmandu School of Technology.
              </p>
            </div>
          )}

          <div className="mt-5 text-center text-xs text-[#777B78]">
            {mode === 'signin' ? (
              <>
                New institution?{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('signup')}
                  className="font-semibold text-[#171817] dark:text-[#F5F6F3] hover:underline cursor-pointer"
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
                  className="font-semibold text-[#171817] dark:text-[#F5F6F3] hover:underline cursor-pointer"
                >
                  Sign in
                </button>
              </>
            )}
          </div>
        </Card>
      </div>

      <p className="text-center text-[11px] text-[#777B78] flex items-center justify-center gap-1.5">
        <KeyRound className="w-3 h-3" />
        Tenant-isolated authentication · Scrypt password hashing
      </p>
    </div>
  );
}
