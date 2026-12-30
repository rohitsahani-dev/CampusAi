import React, { useEffect, useRef, useState } from 'react';
import {
  User,
  Palette,
  Building2,
  Sparkles,
  GraduationCap,
  Bell,
  Lock,
  Globe,
  LogOut,
  ShieldCheck,
  Upload,
  Trash2,
  Check,
  AlertCircle,
  MessageCircle,
  ExternalLink,
  Moon,
  Sun,
  RotateCcw,
  Image as ImageIcon,
  ZoomIn,
  Laptop,
  ArrowRight,
  Info,
} from 'lucide-react';
import { Button, Card } from '../components/ui/Primitives';
import { InstitutionLogo, UserAvatar } from '../components/ui/InstitutionAvatar';
import { apiRequest } from '../services/api';
import type {
  ActiveSessionSummary,
  AppRoute,
  Institution,
  MembershipSummary,
  UserNotificationPrefs,
  UserPreferences,
  UserProfile,
} from '../types';
import { formatBytes, formatRelativeTime, formatUsdEstimate } from '../utils/format';

type SettingsSection =
  | 'my-profile'
  | 'appearance'
  | 'notifications'
  | 'security'
  | 'language'
  | 'account'
  | 'institution'
  | 'branding-ai'
  | 'academic-usage';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const DEFAULT_NOTIF_PREFS: UserNotificationPrefs = {
  inApp: true,
  email: false,
  announcements: true,
  assignments: true,
  aiSystem: true,
};

const TIMEZONES = [
  'Asia/Kathmandu',
  'UTC',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Europe/London',
  'America/New_York',
  'America/Los_Angeles',
  'Australia/Sydney',
];

const DEFAULT_ROUTES: Array<{ value: AppRoute; label: string }> = [
  { value: 'overview', label: 'Overview Dashboard' },
  { value: 'ai-assistant', label: 'AI Assistant' },
  { value: 'inquiries', label: 'Student Inquiries' },
  { value: 'students', label: 'Students Pipeline' },
  { value: 'knowledge', label: 'Knowledge Base' },
  { value: 'analytics', label: 'Analytics' },
];

const INPUT_CLASS =
  'w-full px-3 py-2 rounded-lg border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21] text-[#141615] dark:text-[#F3F4F2] placeholder:text-[#787F7B] focus:outline-none focus:border-[#9588FA] disabled:opacity-60 disabled:cursor-not-allowed transition-colors';

function ToggleSwitch({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`w-10 h-5 rounded-full p-0.5 shrink-0 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
        checked ? 'bg-[#141615] dark:bg-[#B7F357]' : 'bg-[#D0D4CE] dark:bg-[#32363A]'
      }`}
    >
      <span
        className={`block w-4 h-4 rounded-full bg-white dark:bg-[#0B0C0D] transition-transform ${
          checked ? 'translate-x-5' : ''
        }`}
      />
    </button>
  );
}

function validateClientImage(file: File): string | null {
  if (!ALLOWED_MIME_TYPES.includes(file.type)) {
    return 'Please choose a JPEG, PNG, or WebP image file.';
  }
  if (file.size === 0) {
    return 'The selected image file is empty.';
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return `Image is too large (${formatBytes(file.size)}). Maximum allowed size is 5 MB.`;
  }
  return null;
}

export interface SettingsPageProps {
  user: UserProfile;
  institution: Institution;
  memberships: MembershipSummary[];
  roleName: string;
  permissions: string[];
  darkMode: boolean;
  onToggleDark: () => void;
  onSetTheme: (theme: 'dark' | 'light') => void;
  onUserUpdated: (user: UserProfile) => void;
  onInstitutionUpdated: (inst: Institution) => void;
  onResetThemeOnboarding: () => Promise<void>;
  onSwitchInstitution: (institutionId: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  onNavigate: (route: AppRoute) => void;
}

export function SettingsPage({
  user,
  institution,
  memberships,
  roleName,
  permissions,
  darkMode,
  onSetTheme,
  onUserUpdated,
  onInstitutionUpdated,
  onResetThemeOnboarding,
  onSwitchInstitution,
  onSignOut,
  onNavigate,
}: SettingsPageProps) {
  const canManageInstitution =
    permissions.includes('*') || permissions.includes('settings:write');

  const [section, setSection] = useState<SettingsSection>('my-profile');
  const [form, setForm] = useState<Institution>(institution);
  const [storageConfigured, setStorageConfigured] = useState<boolean | null>(null);
  const [usage, setUsage] = useState({
    total_requests: 0,
    total_tokens: 0,
    estimated_cost_usd: 0,
    storageUsedBytes: 0,
    memberCount: 1,
  });

  // Personal Profile state
  const [fullName, setFullName] = useState(user.fullName);
  const [phone, setPhone] = useState(user.phone || '');
  const [avatarUploading, setAvatarUploading] = useState(false);

  // Personal Preferences state
  const [defaultRoute, setDefaultRoute] = useState<AppRoute>(
    user.preferences?.defaultRoute || 'overview'
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    Boolean(user.preferences?.sidebarCollapsed)
  );
  const [timezone, setTimezone] = useState(user.preferences?.timezone || 'Asia/Kathmandu');
  const [dateFormat, setDateFormat] = useState<'YYYY-MM-DD' | 'DD/MM/YYYY' | 'MM/DD/YYYY'>(
    user.preferences?.dateFormat || 'YYYY-MM-DD'
  );
  const [language, setLanguage] = useState<'en' | 'en-ne' | 'ne'>(
    user.preferences?.language || 'en'
  );
  const [notifPrefs, setNotifPrefs] = useState<UserNotificationPrefs>({
    ...DEFAULT_NOTIF_PREFS,
    ...(user.preferences?.notifications || {}),
  });

  // Security state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [sessions, setSessions] = useState<ActiveSessionSummary[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);

  // Institution Media Uploader state (Logo & Banner)
  const logoInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [pendingLogoFile, setPendingLogoFile] = useState<File | null>(null);
  const [pendingLogoUrl, setPendingLogoUrl] = useState<string>('');
  const [logoZoom, setLogoZoom] = useState(1);
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoExternalUrl, setLogoExternalUrl] = useState(institution.logo_url || '');

  const [pendingBannerFile, setPendingBannerFile] = useState<File | null>(null);
  const [pendingBannerUrl, setPendingBannerUrl] = useState<string>('');
  const [bannerUploading, setBannerUploading] = useState(false);
  const [bannerExternalUrl, setBannerExternalUrl] = useState(institution.banner_url || '');

  const [showUrlInputs, setShowUrlInputs] = useState(false);

  // Feedback banners
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState('');
  const [errorBanner, setErrorBanner] = useState('');

  useEffect(() => {
    setFullName(user.fullName);
    setPhone(user.phone || '');
    setDefaultRoute(user.preferences?.defaultRoute || 'overview');
    setSidebarCollapsed(Boolean(user.preferences?.sidebarCollapsed));
    setTimezone(user.preferences?.timezone || 'Asia/Kathmandu');
    setDateFormat(user.preferences?.dateFormat || 'YYYY-MM-DD');
    setLanguage(user.preferences?.language || 'en');
    setNotifPrefs({
      ...DEFAULT_NOTIF_PREFS,
      ...(user.preferences?.notifications || {}),
    });
  }, [user]);

  useEffect(() => {
    setForm(institution);
    setLogoExternalUrl(institution.logo_url || '');
    setBannerExternalUrl(institution.banner_url || '');
    setErrorBanner('');
    setSavedBanner('');
    apiRequest<{
      institution: Institution;
      storageConfigured?: boolean;
      usage: typeof usage;
    }>('/institutions/current')
      .then((res) => {
        setForm(res.institution);
        setLogoExternalUrl(res.institution.logo_url || '');
        setBannerExternalUrl(res.institution.banner_url || '');
        setStorageConfigured(
          typeof res.storageConfigured === 'boolean' ? res.storageConfigured : null
        );
        setUsage(res.usage);
      })
      .catch((err) => {
        setErrorBanner(
          err instanceof Error ? err.message : 'Unable to load latest institution settings.'
        );
      });
  }, [institution.id]);

  // Clean up object URLs on unmount/replace
  useEffect(() => {
    return () => {
      if (pendingLogoUrl) URL.revokeObjectURL(pendingLogoUrl);
    };
  }, [pendingLogoUrl]);

  useEffect(() => {
    return () => {
      if (pendingBannerUrl) URL.revokeObjectURL(pendingBannerUrl);
    };
  }, [pendingBannerUrl]);

  const loadSessions = () => {
    setSessionsLoading(true);
    apiRequest<{ sessions: ActiveSessionSummary[] }>('/users/me/sessions')
      .then((res) => setSessions(res.sessions))
      .catch(() => {})
      .finally(() => setSessionsLoading(false));
  };

  useEffect(() => {
    if (section === 'security') loadSessions();
  }, [section]);

  const clearFeedback = () => {
    setErrorBanner('');
    setSavedBanner('');
  };

  const updateField = <K extends keyof Institution>(key: K, value: Institution[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrorBanner('');
    setSavedBanner('Unsaved changes');
  };

  const saveUserPreferences = async (patch: {
    fullName?: string;
    phone?: string;
    preferences?: Partial<UserPreferences>;
  }) => {
    setSaving(true);
    clearFeedback();
    try {
      const payload: Record<string, unknown> = {};
      if (patch.fullName !== undefined) payload.fullName = patch.fullName;
      if (patch.phone !== undefined) payload.phone = patch.phone;
      if (patch.preferences) {
        payload.preferences = {
          ...(user.preferences || {}),
          ...patch.preferences,
        };
      }
      const res = await apiRequest<{ user: UserProfile }>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      onUserUpdated(res.user);
      setSavedBanner('Preferences saved');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to save personal settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveInstitution = async () => {
    if (!canManageInstitution) return;
    setSaving(true);
    clearFeedback();
    try {
      const body: Record<string, unknown> = {
        name: form.name,
        type: form.type,
        website: form.website,
        contact_email: form.contact_email,
        phone: form.phone,
        address: form.address,
        description: form.description,
        primary_color: form.primary_color,
        accent_color: form.accent_color,
        secondary_color: form.secondary_color,
        welcome_message: form.welcome_message,
        academic_year: form.academic_year,
        admission_status: form.admission_status,
        available_programs: form.available_programs,
        application_deadline: form.application_deadline,
        assistant_name: form.assistant_name,
        response_tone: form.response_tone,
        llm_model: form.llm_model,
        grounding_strictness: form.grounding_strictness,
        require_grounding: form.require_grounding,
        enable_citations: form.enable_citations,
        human_escalation: form.human_escalation,
        language_preference: form.language_preference,
        two_factor_enforced: form.two_factor_enforced,
        ip_restriction_enabled: form.ip_restriction_enabled,
        session_timeout_days: form.session_timeout_days,
      };
      if (showUrlInputs) {
        body.logo_url = logoExternalUrl.trim();
        body.banner_url = bannerExternalUrl.trim();
      }
      const res = await apiRequest<{ institution: Institution }>('/institutions/current', {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      onInstitutionUpdated(res.institution);
      setForm(res.institution);
      setLogoExternalUrl(res.institution.logo_url || '');
      setBannerExternalUrl(res.institution.banner_url || '');
      setSavedBanner('Institution settings saved');
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Unable to save institution settings.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSelectLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const err = validateClientImage(file);
    if (err) {
      setErrorBanner(err);
      return;
    }
    clearFeedback();
    if (pendingLogoUrl) URL.revokeObjectURL(pendingLogoUrl);
    setPendingLogoFile(file);
    setPendingLogoUrl(URL.createObjectURL(file));
    setLogoZoom(1);
  };

  const handleUploadInstitutionMedia = async (kind: 'logo' | 'banner') => {
    const file = kind === 'logo' ? pendingLogoFile : pendingBannerFile;
    if (!file || !canManageInstitution) return;
    if (kind === 'logo') setLogoUploading(true);
    else setBannerUploading(true);
    clearFeedback();

    try {
      const fd = new FormData();
      fd.append('kind', kind);
      fd.append('file', file);
      const res = await apiRequest<{ institution: Institution; url: string }>(
        '/institutions/current/media',
        {
          method: 'POST',
          body: fd,
        }
      );
      onInstitutionUpdated(res.institution);
      setForm(res.institution);
      if (kind === 'logo') {
        if (pendingLogoUrl) URL.revokeObjectURL(pendingLogoUrl);
        setPendingLogoFile(null);
        setPendingLogoUrl('');
        setLogoExternalUrl(res.institution.logo_url || '');
        setSavedBanner('Institution logo uploaded');
      } else {
        if (pendingBannerUrl) URL.revokeObjectURL(pendingBannerUrl);
        setPendingBannerFile(null);
        setPendingBannerUrl('');
        setBannerExternalUrl(res.institution.banner_url || '');
        setSavedBanner('Institution banner uploaded');
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : `Unable to upload institution ${kind}.`
      );
    } finally {
      if (kind === 'logo') setLogoUploading(false);
      else setBannerUploading(false);
    }
  };

  const handleRemoveInstitutionMedia = async (kind: 'logo' | 'banner') => {
    if (!canManageInstitution) return;
    if (kind === 'logo') setLogoUploading(true);
    else setBannerUploading(true);
    clearFeedback();
    try {
      const res = await apiRequest<{ institution: Institution }>(
        `/institutions/current/media?kind=${kind}`,
        { method: 'DELETE' }
      );
      onInstitutionUpdated(res.institution);
      setForm(res.institution);
      if (kind === 'logo') {
        if (pendingLogoUrl) URL.revokeObjectURL(pendingLogoUrl);
        setPendingLogoFile(null);
        setPendingLogoUrl('');
        setLogoExternalUrl('');
        setSavedBanner('Institution logo removed');
      } else {
        if (pendingBannerUrl) URL.revokeObjectURL(pendingBannerUrl);
        setPendingBannerFile(null);
        setPendingBannerUrl('');
        setBannerExternalUrl('');
        setSavedBanner('Institution banner removed');
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : `Unable to remove institution ${kind}.`
      );
    } finally {
      if (kind === 'logo') setLogoUploading(false);
      else setBannerUploading(false);
    }
  };

  const handleSelectBanner = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const err = validateClientImage(file);
    if (err) {
      setErrorBanner(err);
      return;
    }
    clearFeedback();
    if (pendingBannerUrl) URL.revokeObjectURL(pendingBannerUrl);
    setPendingBannerFile(file);
    setPendingBannerUrl(URL.createObjectURL(file));
  };

  const handleUploadAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const err = validateClientImage(file);
    if (err) {
      setErrorBanner(err);
      return;
    }
    setAvatarUploading(true);
    clearFeedback();
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiRequest<{ avatarUrl: string }>('/users/me/avatar', {
        method: 'POST',
        body: fd,
      });
      onUserUpdated({ ...user, avatarUrl: res.avatarUrl });
      setSavedBanner('Profile picture updated');
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Unable to upload profile picture.'
      );
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setAvatarUploading(true);
    clearFeedback();
    try {
      await apiRequest('/users/me/avatar', { method: 'DELETE' });
      onUserUpdated({ ...user, avatarUrl: '' });
      setSavedBanner('Profile picture removed');
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Unable to remove profile picture.'
      );
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (newPassword.length < 8) {
      setErrorBanner('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorBanner('New password and confirmation do not match.');
      return;
    }
    setPasswordBusy(true);
    try {
      const res = await apiRequest<{ message: string }>('/users/me/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSavedBanner(res.message || 'Password updated');
      loadSessions();
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleRevokeOthers = async () => {
    clearFeedback();
    try {
      const res = await apiRequest<{ revokedCount: number }>(
        '/users/me/sessions/revoke-others',
        { method: 'POST' }
      );
      setSavedBanner(
        res.revokedCount > 0
          ? `Signed out ${res.revokedCount} other session${res.revokedCount === 1 ? '' : 's'}.`
          : 'No other active sessions found.'
      );
      loadSessions();
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Unable to sign out other sessions.'
      );
    }
  };

  const personalNav: Array<{ id: SettingsSection; label: string; icon: React.ReactNode }> = [
    { id: 'my-profile', label: 'My Profile', icon: <User className="w-3.5 h-3.5" /> },
    { id: 'appearance', label: 'Appearance', icon: <Palette className="w-3.5 h-3.5" /> },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="w-3.5 h-3.5" /> },
    { id: 'security', label: 'Security', icon: <Lock className="w-3.5 h-3.5" /> },
    { id: 'language', label: 'Language & Region', icon: <Globe className="w-3.5 h-3.5" /> },
    { id: 'account', label: 'Account', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
  ];

  const institutionNav: Array<{ id: SettingsSection; label: string; icon: React.ReactNode }> = [
    { id: 'institution', label: 'Institution Profile', icon: <Building2 className="w-3.5 h-3.5" /> },
    { id: 'branding-ai', label: 'Branding & AI', icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'academic-usage', label: 'Academic & Usage', icon: <GraduationCap className="w-3.5 h-3.5" /> },
  ];

  const allNav = [...personalNav, ...institutionNav];
  const isInstitutionSection =
    section === 'institution' || section === 'branding-ai' || section === 'academic-usage';

  const storagePct = Math.min(
    100,
    Math.round((usage.storageUsedBytes / Math.max(1, form.storage_limit_bytes)) * 100)
  );
  const queryPct = Math.min(
    100,
    Math.round((usage.total_requests / Math.max(1, form.monthly_query_limit)) * 100)
  );

  return (
    <div className="space-y-5 min-w-0">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-[#626764] dark:text-[#98A09C] mb-0.5">Dashboard / Settings</p>
          <h1 className="font-display text-2xl font-bold tracking-tight">Settings</h1>
          <p className="text-xs text-[#626764] dark:text-[#98A09C] mt-0.5">
            Personal preferences for your account and workspace settings for {form.name}.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0 flex-wrap">
          {savedBanner && (
            <span className="text-xs text-emerald-700 dark:text-[#B7F357] inline-flex items-center gap-1">
              <Check className="w-3.5 h-3.5" /> {savedBanner}
            </span>
          )}
          {isInstitutionSection && canManageInstitution && (
            <Button variant="lime" size="sm" onClick={handleSaveInstitution} disabled={saving}>
              {saving ? 'Saving...' : 'Save Institution'}
            </Button>
          )}
        </div>
      </div>

      {errorBanner && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-900/70 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="break-words">{errorBanner}</span>
          </span>
          <button
            type="button"
            onClick={() => setErrorBanner('')}
            className="font-semibold hover:underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Mobile / Tablet horizontal scrollable tab bar */}
      <div className="lg:hidden -mx-1 px-1 overflow-x-auto pb-1">
        <div className="flex items-center gap-1.5 min-w-max">
          {allNav.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  clearFeedback();
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#EEFBD7] dark:bg-[#212E14] text-[#141615] dark:text-[#B7F357] border border-[#D4F09A] dark:border-[#394D1E]'
                    : 'bg-white dark:bg-[#131517] text-[#626764] dark:text-[#98A09C] border border-[#E3E6E1] dark:border-[#262A2D]'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Desktop Left Sub-Nav */}
        <Card className="hidden lg:block lg:col-span-3 p-3 space-y-4 sticky top-20">
          <div className="space-y-1">
            <p className="px-2.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#626764] dark:text-[#98A09C]">
              Personal
            </p>
            {personalNav.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    clearFeedback();
                  }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#EEFBD7] dark:bg-[#212E14] text-[#141615] dark:text-[#F3F4F2] font-semibold'
                      : 'text-[#626764] dark:text-[#98A09C] hover:text-[#141615] dark:hover:text-[#F3F4F2] hover:bg-[#EFF1ED] dark:hover:bg-[#1B1E21]'
                  }`}
                >
                  <span className={active ? 'text-[#3F6212] dark:text-[#B7F357]' : ''}>
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="pt-3 border-t border-[#E3E6E1] dark:border-[#262A2D] space-y-1">
            <p className="px-2.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#626764] dark:text-[#98A09C] flex items-center justify-between">
              <span>Institution</span>
              {!canManageInstitution && <span className="font-normal normal-case">Read-only</span>}
            </p>
            {institutionNav.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    clearFeedback();
                  }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#EEFBD7] dark:bg-[#212E14] text-[#141615] dark:text-[#F3F4F2] font-semibold'
                      : 'text-[#626764] dark:text-[#98A09C] hover:text-[#141615] dark:hover:text-[#F3F4F2] hover:bg-[#EFF1ED] dark:hover:bg-[#1B1E21]'
                  }`}
                >
                  <span className={active ? 'text-[#3F6212] dark:text-[#B7F357]' : ''}>
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="pt-2 border-t border-[#E3E6E1] dark:border-[#262A2D]">
            <button
              type="button"
              onClick={() => onNavigate('widget-studio')}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold text-[#141615] dark:text-[#B7F357] hover:bg-[#EFF1ED] dark:hover:bg-[#1B1E21] cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <MessageCircle className="w-3.5 h-3.5" /> Widget & Embed
              </span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>
        </Card>

        {/* Main Content Area */}
        <div className="lg:col-span-9 space-y-4 min-w-0">
          {/* RBAC Notice for Institution Sections */}
          {isInstitutionSection && !canManageInstitution && (
            <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
              <Lock className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">View-only access for {roleName}</p>
                <p className="text-[11px] opacity-90 mt-0.5">
                  Editing {institution.name} settings, logos, and AI policies requires an Institution Admin role (settings:write). You can switch institutions or manage your personal preferences anytime.
                </p>
              </div>
            </div>
          )}

          {/* A. MY PROFILE */}
          {section === 'my-profile' && (
            <Card className="p-5 sm:p-6 space-y-5">
              <div>
                <h2 className="font-display text-base font-bold">My Profile</h2>
                <p className="text-xs text-[#626764] dark:text-[#98A09C]">
                  Manage your personal identity inside CAMPUS AI.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center gap-4 pb-5 border-b border-[#E3E6E1] dark:border-[#262A2D]">
                <UserAvatar src={user.avatarUrl} fullName={user.fullName} size="xl" />
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold truncate">{user.fullName}</p>
                    <span className="text-[11px] text-[#626764] dark:text-[#98A09C]">
                      · {roleName}
                    </span>
                  </div>
                  <p className="text-xs text-[#626764] dark:text-[#98A09C]">
                    JPEG, PNG, or WebP · Max 5 MB.
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      ref={avatarInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleUploadAvatar}
                      className="hidden"
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={user.isDemo || avatarUploading}
                      onClick={() => avatarInputRef.current?.click()}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {avatarUploading ? 'Uploading...' : user.avatarUrl ? 'Replace Photo' : 'Upload Photo'}
                    </Button>
                    {user.avatarUrl && !user.isDemo && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={avatarUploading}
                        onClick={handleRemoveAvatar}
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </Button>
                    )}
                    {user.isDemo && (
                      <span className="text-[11px] text-[#626764] dark:text-[#98A09C]">
                        Protected on shared demo account
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block font-medium mb-1">Full Name</label>
                  <input
                    type="text"
                    value={fullName}
                    disabled={user.isDemo}
                    onChange={(e) => setFullName(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Email Address</label>
                  <input
                    type="email"
                    value={user.email}
                    disabled
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Phone Number</label>
                  <input
                    type="text"
                    value={phone}
                    disabled={user.isDemo}
                    placeholder="+977 9800000000"
                    onChange={(e) => setPhone(e.target.value)}
                    className={INPUT_CLASS}
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Account Type</label>
                  <input
                    type="text"
                    value={user.isDemo ? 'Portfolio Demo Account' : 'Standard Workspace Account'}
                    disabled
                    className={INPUT_CLASS}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-[#E3E6E1] dark:border-[#262A2D]">
                <p className="text-[11px] text-[#626764] dark:text-[#98A09C]">
                  {user.isDemo
                    ? 'Demo identity fields are locked. Theme & workspace preferences remain editable.'
                    : 'Your name is shown on audit logs, notes, and team rosters.'}
                </p>
                <Button
                  variant="lime"
                  size="sm"
                  disabled={user.isDemo || saving || fullName.trim().length < 2}
                  onClick={() => saveUserPreferences({ fullName: fullName.trim(), phone: phone.trim() })}
                >
                  {saving ? 'Saving...' : 'Save Profile'}
                </Button>
              </div>
            </Card>
          )}

          {/* B. APPEARANCE */}
          {section === 'appearance' && (
            <Card className="p-5 sm:p-6 space-y-5 text-xs">
              <div>
                <h2 className="font-display text-base font-bold">Appearance</h2>
                <p className="text-xs text-[#626764] dark:text-[#98A09C]">
                  Choose your preferred theme and workspace layout. Saved to your account.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-3.5">
                <button
                  type="button"
                  onClick={() => onSetTheme('dark')}
                  aria-pressed={darkMode}
                  className={`text-left rounded-xl p-3 border transition-all cursor-pointer ${
                    darkMode
                      ? 'border-[#B7F357] bg-[#181C19] ring-1 ring-[#B7F357]/60'
                      : 'border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21] hover:border-[#98A09C]'
                  }`}
                >
                  <div className="rounded-lg overflow-hidden border border-[#262A2D] bg-[#0B0C0D] h-20 flex mb-2.5">
                    <div className="w-10 bg-[#131517] border-r border-[#262A2D] p-1.5 space-y-1">
                      <div className="h-1.5 w-6 rounded-sm bg-[#B7F357]" />
                      <div className="h-1.5 w-full rounded-sm bg-[#262A2D]" />
                      <div className="h-1.5 w-5 rounded-sm bg-[#262A2D]" />
                    </div>
                    <div className="flex-1 p-2 space-y-1.5">
                      <div className="h-2 w-14 rounded-sm bg-[#F3F4F2]/75" />
                      <div className="grid grid-cols-3 gap-1">
                        <div className="h-7 rounded bg-[#131517] border border-[#262A2D]" />
                        <div className="h-7 rounded bg-[#131517] border border-[#262A2D]" />
                        <div className="h-7 rounded bg-[#131517] border border-[#262A2D]" />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className={`inline-flex items-center gap-1.5 font-semibold ${darkMode ? 'text-[#F3F4F2]' : ''}`}>
                      <Moon className="w-3.5 h-3.5" /> Dark Mode
                      <span className="font-normal text-[#4D7C0F] dark:text-[#B7F357]">· Default</span>
                    </span>
                    {darkMode && <Check className="w-4 h-4 text-[#B7F357]" />}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onSetTheme('light')}
                  aria-pressed={!darkMode}
                  className={`text-left rounded-xl p-3 border transition-all cursor-pointer ${
                    !darkMode
                      ? 'border-[#141615] bg-white ring-1 ring-[#141615]/30'
                      : 'border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21] hover:border-[#98A09C]'
                  }`}
                >
                  <div className="rounded-lg overflow-hidden border border-[#E3E6E1] bg-[#F7F8F6] h-20 flex mb-2.5">
                    <div className="w-10 bg-white border-r border-[#E3E6E1] p-1.5 space-y-1">
                      <div className="h-1.5 w-6 rounded-sm bg-[#141615]" />
                      <div className="h-1.5 w-full rounded-sm bg-[#E3E6E1]" />
                      <div className="h-1.5 w-5 rounded-sm bg-[#E3E6E1]" />
                    </div>
                    <div className="flex-1 p-2 space-y-1.5">
                      <div className="h-2 w-14 rounded-sm bg-[#141615]/75" />
                      <div className="grid grid-cols-3 gap-1">
                        <div className="h-7 rounded bg-white border border-[#E3E6E1]" />
                        <div className="h-7 rounded bg-white border border-[#E3E6E1]" />
                        <div className="h-7 rounded bg-white border border-[#E3E6E1]" />
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <Sun className="w-3.5 h-3.5" /> Light Mode
                    </span>
                    {!darkMode && <Check className="w-4 h-4 text-[#141615]" />}
                  </div>
                </button>
              </div>

              <div className="grid sm:grid-cols-2 gap-4 pt-3 border-t border-[#E3E6E1] dark:border-[#262A2D]">
                <div>
                  <label className="block font-medium mb-1">Default Dashboard Page</label>
                  <select
                    value={defaultRoute}
                    onChange={(e) => {
                      const next = e.target.value as AppRoute;
                      setDefaultRoute(next);
                      saveUserPreferences({ preferences: { defaultRoute: next } });
                    }}
                    className={INPUT_CLASS}
                  >
                    {DEFAULT_ROUTES.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21]">
                  <div>
                    <p className="font-semibold">Compact Sidebar</p>
                    <p className="text-[11px] text-[#626764] dark:text-[#98A09C]">
                      Collapse navigation labels to icons on desktop.
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={sidebarCollapsed}
                    label="Toggle compact sidebar"
                    onChange={() => {
                      const next = !sidebarCollapsed;
                      setSidebarCollapsed(next);
                      saveUserPreferences({ preferences: { sidebarCollapsed: next } });
                    }}
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#E3E6E1] dark:border-[#262A2D]">
                <div>
                  <p className="font-semibold">Theme Setup Prompt</p>
                  <p className="text-[11px] text-[#626764] dark:text-[#98A09C]">
                    Reopen the first-time appearance selector modal.
                  </p>
                </div>
                <Button variant="secondary" size="sm" onClick={onResetThemeOnboarding}>
                  <RotateCcw className="w-3.5 h-3.5" /> Reset Theme Setup
                </Button>
              </div>
            </Card>
          )}

          {/* C. INSTITUTION PROFILE & MEDIA */}
          {section === 'institution' && (
            <>
              <Card className="p-5 sm:p-6 space-y-5 text-xs">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div>
                    <h2 className="font-display text-base font-bold">Institution Logo & Cover</h2>
                    <p className="text-xs text-[#626764] dark:text-[#98A09C]">
                      Displayed on your Dashboard, Sidebar, Institution Switcher, and Public Widget.
                    </p>
                  </div>
                  {storageConfigured === false && (
                    <span className="inline-flex items-center gap-1.5 text-[11px] text-amber-700 dark:text-amber-300 shrink-0">
                      <Info className="w-3.5 h-3.5" /> Vercel Blob not connected
                    </span>
                  )}
                </div>

                {storageConfigured === false && (
                  <div className="p-3 rounded-xl border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21] text-[11px] text-[#626764] dark:text-[#98A09C] leading-relaxed">
                    Direct file uploads require connecting <strong className="text-[#141615] dark:text-[#F3F4F2]">Vercel Blob</strong> and setting <code className="font-mono">BLOB_READ_WRITE_TOKEN</code> in Vercel environment variables. No images are stored in temporary disk or PostgreSQL. You can also set a validated HTTPS image URL below.
                  </div>
                )}

                {/* Logo Upload Row */}
                <div className="grid md:grid-cols-12 gap-5 items-start pb-5 border-b border-[#E3E6E1] dark:border-[#262A2D]">
                  <div className="md:col-span-4 flex flex-col items-center sm:items-start gap-2.5">
                    <div className="w-24 h-24 rounded-2xl overflow-hidden border border-[#E3E6E1] dark:border-[#262A2D] bg-[#EFF1ED] dark:bg-[#1B1E21] flex items-center justify-center shrink-0">
                      {pendingLogoUrl ? (
                        <img
                          src={pendingLogoUrl}
                          alt="Pending institution logo preview"
                          style={{ transform: `scale(${logoZoom})` }}
                          className="w-full h-full object-cover transition-transform"
                        />
                      ) : (
                        <InstitutionLogo
                          src={form.logo_url}
                          name={form.name}
                          size="xl"
                          className="w-full h-full border-0 rounded-none"
                        />
                      )}
                    </div>
                    {pendingLogoUrl && (
                      <div className="w-28 flex items-center gap-1.5 text-[11px] text-[#626764] dark:text-[#98A09C]">
                        <ZoomIn className="w-3 h-3 shrink-0" />
                        <input
                          type="range"
                          min="1"
                          max="2.2"
                          step="0.05"
                          aria-label="Preview logo zoom"
                          value={logoZoom}
                          onChange={(e) => setLogoZoom(Number(e.target.value))}
                          className="w-full accent-[#B7F357]"
                        />
                      </div>
                    )}
                  </div>

                  <div className="md:col-span-8 space-y-2.5 min-w-0">
                    <p className="font-semibold text-sm">Institution Logo</p>
                    <p className="text-[11px] text-[#626764] dark:text-[#98A09C]">
                      Square image recommended (at least 256×256 px). Accepts JPEG, PNG, or WebP up to 5 MB. Validated server-side by file signature.
                    </p>
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleSelectLogo}
                      className="hidden"
                    />
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={!canManageInstitution || logoUploading}
                        onClick={() => logoInputRef.current?.click()}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {form.logo_url || pendingLogoFile ? 'Choose New Logo' : 'Upload Logo'}
                      </Button>
                      {pendingLogoFile && (
                        <>
                          <Button
                            variant="lime"
                            size="sm"
                            disabled={!canManageInstitution || logoUploading}
                            onClick={() => handleUploadInstitutionMedia('logo')}
                          >
                            {logoUploading ? 'Uploading...' : 'Save Logo'}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={logoUploading}
                            onClick={() => {
                              URL.revokeObjectURL(pendingLogoUrl);
                              setPendingLogoUrl('');
                              setPendingLogoFile(null);
                            }}
                          >
                            Cancel
                          </Button>
                        </>
                      )}
                      {form.logo_url && !pendingLogoFile && canManageInstitution && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={logoUploading}
                          onClick={() => handleRemoveInstitutionMedia('logo')}
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Remove Logo
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Banner Upload Row */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-sm">Institution Banner / Cover</p>
                      <p className="text-[11px] text-[#626764] dark:text-[#98A09C]">
                        Optional wide header image (16:9 recommended) shown on your Overview dashboard.
                      </p>
                    </div>
                    <input
                      ref={bannerInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleSelectBanner}
                      className="hidden"
                    />
                  </div>

                  <div className="relative h-32 sm:h-40 w-full rounded-xl overflow-hidden border border-[#E3E6E1] dark:border-[#262A2D] bg-[#131517] flex items-center justify-center">
                    {pendingBannerUrl || form.banner_url ? (
                      <img
                        src={pendingBannerUrl || form.banner_url}
                        alt={`${form.name} cover banner`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <>
                        <img
                          src="/src/assets/images/institution_cover_default_1798378722100.jpg"
                          alt="Default illustrative campus cover preview"
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="absolute inset-0 w-full h-full object-cover opacity-35"
                        />
                        <div className="absolute inset-0 bg-[#0B0C0D]/55" aria-hidden="true" />
                        <div className="relative z-10 text-center text-[#E3E6E1] px-4">
                          <ImageIcon className="w-5 h-5 mx-auto mb-1 opacity-85" />
                          <p className="text-[11px] font-medium">Illustrative default campus cover</p>
                          <p className="text-[10.5px] text-[#C5C9C6] mt-0.5">Upload a custom banner to replace it on Overview.</p>
                        </div>
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!canManageInstitution || bannerUploading}
                      onClick={() => bannerInputRef.current?.click()}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {form.banner_url || pendingBannerFile ? 'Replace Banner' : 'Upload Banner'}
                    </Button>
                    {pendingBannerFile && (
                      <>
                        <Button
                          variant="lime"
                          size="sm"
                          disabled={!canManageInstitution || bannerUploading}
                          onClick={() => handleUploadInstitutionMedia('banner')}
                        >
                          {bannerUploading ? 'Uploading...' : 'Save Banner'}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={bannerUploading}
                          onClick={() => {
                            URL.revokeObjectURL(pendingBannerUrl);
                            setPendingBannerUrl('');
                            setPendingBannerFile(null);
                          }}
                        >
                          Cancel
                        </Button>
                      </>
                    )}
                    {form.banner_url && !pendingBannerFile && canManageInstitution && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={bannerUploading}
                        onClick={() => handleRemoveInstitutionMedia('banner')}
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove Banner
                      </Button>
                    )}
                    {canManageInstitution && (
                      <button
                        type="button"
                        onClick={() => setShowUrlInputs((p) => !p)}
                        className="text-[11px] font-medium text-[#626764] dark:text-[#98A09C] hover:text-[#141615] dark:hover:text-[#F3F4F2] ml-auto cursor-pointer underline"
                      >
                        {showUrlInputs ? 'Hide HTTPS URL inputs' : 'Use external HTTPS URL instead'}
                      </button>
                    )}
                  </div>

                  {showUrlInputs && canManageInstitution && (
                    <div className="grid sm:grid-cols-2 gap-3 pt-2 border-t border-[#E3E6E1] dark:border-[#262A2D]">
                      <div>
                        <label className="block font-medium mb-1">Logo HTTPS URL</label>
                        <input
                          type="url"
                          value={logoExternalUrl}
                          placeholder="https://cdn.example.edu/logo.png"
                          onChange={(e) => {
                            setLogoExternalUrl(e.target.value);
                            setSavedBanner('Unsaved changes');
                          }}
                          className={INPUT_CLASS}
                        />
                      </div>
                      <div>
                        <label className="block font-medium mb-1">Banner HTTPS URL</label>
                        <input
                          type="url"
                          value={bannerExternalUrl}
                          placeholder="https://cdn.example.edu/banner.jpg"
                          onChange={(e) => {
                            setBannerExternalUrl(e.target.value);
                            setSavedBanner('Unsaved changes');
                          }}
                          className={INPUT_CLASS}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </Card>

              <Card className="p-5 sm:p-6 space-y-4 text-xs">
                <div>
                  <h2 className="font-display text-base font-bold">Institution Information</h2>
                  <p className="text-xs text-[#626764] dark:text-[#98A09C]">
                    Official identity and contact details used across CAMPUS AI.
                  </p>
                </div>
                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block font-medium mb-1">Institution Name</label>
                    <input
                      type="text"
                      disabled={!canManageInstitution}
                      value={form.name}
                      onChange={(e) => updateField('name', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Institution Type</label>
                    <select
                      disabled={!canManageInstitution}
                      value={form.type}
                      onChange={(e) => updateField('type', e.target.value)}
                      className={INPUT_CLASS}
                    >
                      <option>College / Higher Education Institution</option>
                      <option>University / Technical Institute</option>
                      <option>K-12 / High School</option>
                      <option>Vocational & Training Academy</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Official Website</label>
                    <input
                      type="url"
                      disabled={!canManageInstitution}
                      value={form.website}
                      onChange={(e) => updateField('website', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Contact Email</label>
                    <input
                      type="email"
                      disabled={!canManageInstitution}
                      value={form.contact_email}
                      onChange={(e) => updateField('contact_email', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Phone Number</label>
                    <input
                      type="text"
                      disabled={!canManageInstitution}
                      value={form.phone}
                      onChange={(e) => updateField('phone', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Official Address</label>
                    <input
                      type="text"
                      disabled={!canManageInstitution}
                      value={form.address}
                      onChange={(e) => updateField('address', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-medium mb-1">Institution Description</label>
                    <textarea
                      rows={2}
                      disabled={!canManageInstitution}
                      value={form.description}
                      onChange={(e) => updateField('description', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
              </Card>
            </>
          )}

          {/* BRANDING & AI CONFIG */}
          {section === 'branding-ai' && (
            <>
              <Card className="p-5 sm:p-6">
                <div className="grid md:grid-cols-12 gap-5 items-center">
                  <div className="md:col-span-7 space-y-3.5 text-xs">
                    <h2 className="font-display text-base font-bold">Widget Branding</h2>
                    <div className="grid grid-cols-3 gap-2.5">
                      {(
                        [
                          { key: 'primary_color', label: 'Primary' },
                          { key: 'accent_color', label: 'Accent' },
                          { key: 'secondary_color', label: 'Secondary' },
                        ] as const
                      ).map((c) => (
                        <div key={c.key}>
                          <label className="block font-medium mb-1">{c.label}</label>
                          <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21]">
                            <input
                              type="color"
                              disabled={!canManageInstitution}
                              value={form[c.key]}
                              onChange={(e) => updateField(c.key, e.target.value)}
                              className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent disabled:opacity-50"
                            />
                            <span className="font-mono text-[11px] truncate">{form[c.key]}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Widget Welcome Message</label>
                      <input
                        type="text"
                        disabled={!canManageInstitution}
                        value={form.welcome_message}
                        onChange={(e) => updateField('welcome_message', e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                  </div>

                  <div className="md:col-span-5 rounded-xl overflow-hidden border border-[#E3E6E1] dark:border-[#262A2D] shadow-sm">
                    <div
                      className="px-3.5 py-2.5 text-white flex items-center justify-between text-xs"
                      style={{ backgroundColor: form.primary_color }}
                    >
                      <span className="flex items-center gap-2 font-semibold truncate">
                        <InstitutionLogo src={form.logo_url} name={form.name} size="xs" />
                        <span className="truncate">{form.assistant_name}</span>
                      </span>
                      <span className="text-[10px] shrink-0" style={{ color: form.accent_color }}>
                        Online
                      </span>
                    </div>
                    <div className="p-3 bg-[#F7F8F6] dark:bg-[#1B1E21] space-y-2 text-[11px]">
                      <div className="p-2.5 rounded-lg bg-white dark:bg-[#131517] border border-[#E3E6E1] dark:border-[#262A2D]">
                        {form.welcome_message}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <span className="px-2 py-1 rounded border border-[#E3E6E1] dark:border-[#262A2D] bg-white dark:bg-[#131517] text-[10px]">
                          Admission requirements
                        </span>
                        <span className="px-2 py-1 rounded border border-[#E3E6E1] dark:border-[#262A2D] bg-white dark:bg-[#131517] text-[10px]">
                          Programs
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </Card>

              <Card className="p-5 sm:p-6 space-y-4 text-xs">
                <h2 className="font-display text-base font-bold">AI Assistant & Grounding</h2>
                <div className="grid md:grid-cols-2 gap-5">
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block font-medium mb-1">Assistant Name</label>
                        <input
                          type="text"
                          disabled={!canManageInstitution}
                          value={form.assistant_name}
                          onChange={(e) => updateField('assistant_name', e.target.value)}
                          className={INPUT_CLASS}
                        />
                      </div>
                      <div>
                        <label className="block font-medium mb-1">Response Tone</label>
                        <select
                          disabled={!canManageInstitution}
                          value={form.response_tone}
                          onChange={(e) => updateField('response_tone', e.target.value)}
                          className={INPUT_CLASS}
                        >
                          <option>Professional and Friendly</option>
                          <option>Concise and Academic</option>
                          <option>Warm and Encouraging</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block font-medium mb-1">AI Model</label>
                      <select
                        disabled={!canManageInstitution}
                        value={form.llm_model}
                        onChange={(e) => updateField('llm_model', e.target.value)}
                        className={INPUT_CLASS}
                      >
                        {!['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'].includes(
                          form.llm_model
                        ) && (
                          <option value={form.llm_model}>
                            {form.llm_model} (will route to gemini-helium)
                          </option>
                        )}
                        <option value="gemini-helium">gemini-helium — Fast & Balanced (Recommended)</option>
                        <option value="gemini-4-hydrogen">gemini-4-hydrogen — Deep Reasoning</option>
                        <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite — Ultra-Low Latency</option>
                      </select>
                    </div>
                    <div>
                      <div className="flex justify-between mb-1">
                        <label className="font-medium">Grounding Strictness</label>
                        <span className="font-mono">{form.grounding_strictness}</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.1"
                        disabled={!canManageInstitution}
                        value={form.grounding_strictness}
                        onChange={(e) => updateField('grounding_strictness', Number(e.target.value))}
                        className="w-full accent-[#B7F357]"
                      />
                    </div>
                  </div>

                  <div className="space-y-3">
                    {[
                      {
                        key: 'require_grounding' as const,
                        title: 'Require Knowledge Base Grounding',
                        desc: 'AI only answers from verified institutional documents.',
                      },
                      {
                        key: 'enable_citations' as const,
                        title: 'Enable Source Citations',
                        desc: 'Show document name and page numbers in responses.',
                      },
                      {
                        key: 'human_escalation' as const,
                        title: 'Human Escalation',
                        desc: 'Route unanswered queries to admissions staff.',
                      },
                    ].map((toggle) => {
                      const checked = form[toggle.key] === 1;
                      return (
                        <div key={toggle.key} className="flex items-center justify-between gap-3">
                          <div>
                            <p className="font-medium">{toggle.title}</p>
                            <p className="text-[11px] text-[#626764] dark:text-[#98A09C]">
                              {toggle.desc}
                            </p>
                          </div>
                          <ToggleSwitch
                            checked={checked}
                            disabled={!canManageInstitution}
                            label={toggle.title}
                            onChange={() => updateField(toggle.key, checked ? 0 : 1)}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              </Card>
            </>
          )}

          {/* ACADEMIC & USAGE */}
          {section === 'academic-usage' && (
            <>
              <Card className="p-5 sm:p-6 space-y-3 text-xs">
                <div>
                  <h2 className="font-display text-base font-bold">Academic Information</h2>
                  <p className="text-xs text-[#626764] dark:text-[#98A09C]">
                    Displayed to students inside the public widget and AI context.
                  </p>
                </div>
                <div className="grid sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block font-medium mb-1">Academic Year</label>
                    <input
                      type="text"
                      disabled={!canManageInstitution}
                      value={form.academic_year}
                      onChange={(e) => updateField('academic_year', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Admission Status</label>
                    <input
                      type="text"
                      disabled={!canManageInstitution}
                      value={form.admission_status}
                      onChange={(e) => updateField('admission_status', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Available Programs</label>
                    <input
                      type="text"
                      disabled={!canManageInstitution}
                      value={form.available_programs}
                      onChange={(e) => updateField('available_programs', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Application Deadline</label>
                    <input
                      type="text"
                      disabled={!canManageInstitution}
                      value={form.application_deadline}
                      onChange={(e) => updateField('application_deadline', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>
              </Card>

              <Card className="p-5 sm:p-6 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold">Plan & Usage Summary</h2>
                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-[#B7F357]">
                    {form.plan_tier}
                  </span>
                </div>
                <div className="space-y-2.5 pt-1">
                  <div>
                    <div className="flex justify-between mb-1 tabular-nums">
                      <span>
                        AI Requests ({usage.total_requests} / {form.monthly_query_limit})
                      </span>
                      <span className="font-semibold">{queryPct}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-[#EFF1ED] dark:bg-[#1B1E21] overflow-hidden">
                      <div
                        className="h-full bg-[#141615] dark:bg-[#B7F357]"
                        style={{ width: `${Math.max(4, queryPct)}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between mb-1 tabular-nums">
                      <span>
                        Knowledge Storage ({formatBytes(usage.storageUsedBytes)} /{' '}
                        {formatBytes(form.storage_limit_bytes)})
                      </span>
                      <span className="font-semibold">{storagePct}%</span>
                    </div>
                    <div className="h-2 rounded-full bg-[#EFF1ED] dark:bg-[#1B1E21] overflow-hidden">
                      <div
                        className="h-full bg-[#9588FA]"
                        style={{ width: `${Math.max(4, storagePct)}%` }}
                      />
                    </div>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-[#E3E6E1] dark:border-[#262A2D] tabular-nums">
                    <span className="text-[#626764] dark:text-[#98A09C]">
                      Estimated AI Usage Cost (non-invoice)
                    </span>
                    <span className="font-mono font-semibold">
                      {formatUsdEstimate(usage.estimated_cost_usd)}
                    </span>
                  </div>
                  <div className="flex justify-between tabular-nums">
                    <span className="text-[#626764] dark:text-[#98A09C]">
                      Total Tokens Processed
                    </span>
                    <span className="font-mono font-semibold">
                      {usage.total_tokens.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between tabular-nums">
                    <span className="text-[#626764] dark:text-[#98A09C]">
                      Active & Invited Team Seats
                    </span>
                    <span className="font-mono font-semibold">{usage.memberCount} / 50 seats</span>
                  </div>
                </div>
                <p className="text-[11px] text-[#626764] dark:text-[#98A09C] pt-2 border-t border-[#E3E6E1] dark:border-[#262A2D]">
                  Plan quotas are managed server-side for security.
                </p>
              </Card>
            </>
          )}

          {/* D. NOTIFICATIONS */}
          {section === 'notifications' && (
            <Card className="p-5 sm:p-6 space-y-4 text-xs">
              <div>
                <h2 className="font-display text-base font-bold">Notifications</h2>
                <p className="text-xs text-[#626764] dark:text-[#98A09C]">
                  Personal alert preferences saved to your account. Outbound email delivery requires a connected mail provider.
                </p>
              </div>

              <div className="space-y-2.5">
                {(
                  [
                    {
                      key: 'inApp',
                      title: 'In-App Notifications',
                      desc: 'Show unread alerts in the top bar notification center.',
                    },
                    {
                      key: 'email',
                      title: 'Email Notifications',
                      desc: 'Preference stored now; requires SMTP/email provider to deliver.',
                    },
                    {
                      key: 'announcements',
                      title: 'Academic Announcements',
                      desc: 'Updates about admissions cycles, deadlines, and policy edits.',
                    },
                    {
                      key: 'assignments',
                      title: 'Inquiry Assignments',
                      desc: 'Alerts when new student inquiries or follow-ups are assigned.',
                    },
                    {
                      key: 'aiSystem',
                      title: 'AI & System Updates',
                      desc: 'Alerts for document indexing, workflow runs, and escalations.',
                    },
                  ] as const
                ).map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-4 p-3.5 rounded-xl border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21]"
                  >
                    <div>
                      <p className="font-semibold">{item.title}</p>
                      <p className="text-[11px] text-[#626764] dark:text-[#98A09C]">{item.desc}</p>
                    </div>
                    <ToggleSwitch
                      checked={Boolean(notifPrefs[item.key])}
                      label={`Toggle ${item.title}`}
                      onChange={() => {
                        const updated = { ...notifPrefs, [item.key]: !notifPrefs[item.key] };
                        setNotifPrefs(updated);
                        saveUserPreferences({ preferences: { notifications: updated } });
                      }}
                    />
                  </div>
                ))}
              </div>

              {canManageInstitution && (
                <div className="pt-3 border-t border-[#E3E6E1] dark:border-[#262A2D] space-y-2.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#626764] dark:text-[#98A09C]">
                    Institution Escalation Routing
                  </p>
                  <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21]">
                    <div>
                      <p className="font-semibold">Human Escalation Alerts</p>
                      <p className="text-[11px] text-[#626764] dark:text-[#98A09C]">
                        Allow students to request an admissions counselor inside the public widget.
                      </p>
                    </div>
                    <ToggleSwitch
                      checked={form.human_escalation === 1}
                      label="Toggle human escalation alerts"
                      onChange={() => {
                        const nextVal = form.human_escalation === 1 ? 0 : 1;
                        updateField('human_escalation', nextVal);
                        apiRequest<{ institution: Institution }>('/institutions/current', {
                          method: 'PATCH',
                          body: JSON.stringify({ human_escalation: nextVal }),
                        })
                          .then((res) => {
                            onInstitutionUpdated(res.institution);
                            setForm(res.institution);
                            setSavedBanner('Escalation setting saved');
                          })
                          .catch((err) =>
                            setErrorBanner(
                              err instanceof Error ? err.message : 'Unable to save setting.'
                            )
                          );
                      }}
                    />
                  </div>
                </div>
              )}
            </Card>
          )}

          {/* E. SECURITY */}
          {section === 'security' && (
            <div className="space-y-4 text-xs">
              <Card className="p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="font-display text-base font-bold">Change Password</h2>
                  <p className="text-xs text-[#626764] dark:text-[#98A09C]">
                    Updating your password automatically signs out all other active sessions.
                  </p>
                </div>

                {user.isDemo ? (
                  <p className="p-3 rounded-xl border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21] text-[11px] text-[#626764] dark:text-[#98A09C]">
                    Password changes are disabled on the shared portfolio demo account.
                  </p>
                ) : (
                  <form onSubmit={handleChangePassword} className="grid sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-medium mb-1">Current Password</label>
                      <input
                        type="password"
                        required
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label className="block font-medium mb-1">New Password (8+ chars)</label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Confirm New Password</label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div className="sm:col-span-3 flex justify-end pt-1">
                      <Button type="submit" variant="lime" size="sm" disabled={passwordBusy}>
                        {passwordBusy ? 'Updating...' : 'Update Password'}
                      </Button>
                    </div>
                  </form>
                )}
              </Card>

              <Card className="p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-base font-bold">Active Sessions</h2>
                    <p className="text-xs text-[#626764] dark:text-[#98A09C]">
                      Signed-in sessions currently authorized for your account.
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={sessions.filter((s) => !s.isCurrent).length === 0}
                    onClick={handleRevokeOthers}
                  >
                    Sign Out Other Sessions
                  </Button>
                </div>

                {sessionsLoading ? (
                  <p className="text-[#626764] dark:text-[#98A09C]">Loading active sessions...</p>
                ) : sessions.length === 0 ? (
                  <p className="text-[#626764] dark:text-[#98A09C]">No active sessions returned.</p>
                ) : (
                  <div className="space-y-2">
                    {sessions.map((s) => (
                      <div
                        key={s.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-xl border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21]"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Laptop className="w-4 h-4 text-[#626764] dark:text-[#98A09C] shrink-0" />
                          <div className="min-w-0">
                            <p className="font-semibold truncate">
                              {s.institution_name}
                              {s.isCurrent && (
                                <span className="ml-2 text-[11px] font-medium text-emerald-700 dark:text-[#B7F357]">
                                  · Current session
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-[#626764] dark:text-[#98A09C]">
                              Started {formatRelativeTime(s.created_at)}
                            </p>
                          </div>
                        </div>
                        <span className="text-[11px] text-[#626764] dark:text-[#98A09C] tabular-nums shrink-0">
                          Expires {new Date(s.expires_at).toLocaleDateString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {canManageInstitution && (
                <Card className="p-5 sm:p-6 space-y-3">
                  <div>
                    <h2 className="font-display text-base font-bold">Institution Security Policies</h2>
                    <p className="text-xs text-[#626764] dark:text-[#98A09C]">
                      Admin-level security flags enforced across {institution.name}.
                    </p>
                  </div>
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21]">
                      <div>
                        <p className="font-semibold">Enforce Two-Factor Policy Flag</p>
                        <p className="text-[11px] text-[#626764] dark:text-[#98A09C]">
                          Require 2FA policy compliance for staff accounts.
                        </p>
                      </div>
                      <ToggleSwitch
                        checked={form.two_factor_enforced === 1}
                        label="Toggle two-factor policy"
                        onChange={() => updateField('two_factor_enforced', form.two_factor_enforced === 1 ? 0 : 1)}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21]">
                      <div>
                        <p className="font-semibold">IP Access Restriction Flag</p>
                        <p className="text-[11px] text-[#626764] dark:text-[#98A09C]">
                          Flag admin logins for campus VPN restriction.
                        </p>
                      </div>
                      <ToggleSwitch
                        checked={form.ip_restriction_enabled === 1}
                        label="Toggle IP access restriction"
                        onChange={() => updateField('ip_restriction_enabled', form.ip_restriction_enabled === 1 ? 0 : 1)}
                      />
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21]">
                      <div>
                        <p className="font-semibold">Session Timeout</p>
                        <p className="text-[11px] text-[#626764] dark:text-[#98A09C]">
                          Days before inactive staff sessions expire.
                        </p>
                      </div>
                      <select
                        value={form.session_timeout_days}
                        onChange={(e) => updateField('session_timeout_days', Number(e.target.value))}
                        className="px-3 py-2 rounded-lg border border-[#E3E6E1] dark:border-[#262A2D] bg-white dark:bg-[#131517] font-medium"
                      >
                        <option value={1}>1 day</option>
                        <option value={7}>7 days (Recommended)</option>
                        <option value={14}>14 days</option>
                        <option value={30}>30 days</option>
                        <option value={90}>90 days</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex justify-end pt-1">
                    <Button variant="lime" size="sm" disabled={saving} onClick={handleSaveInstitution}>
                      {saving ? 'Saving...' : 'Save Security Policies'}
                    </Button>
                  </div>
                </Card>
              )}
            </div>
          )}

          {/* F. LANGUAGE & REGION */}
          {section === 'language' && (
            <Card className="p-5 sm:p-6 space-y-4 text-xs">
              <div>
                <h2 className="font-display text-base font-bold">Language & Region</h2>
                <p className="text-xs text-[#626764] dark:text-[#98A09C]">
                  Regional preferences for dates, time zones, and language settings.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-medium mb-1">Interface Language</label>
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as 'en' | 'en-ne' | 'ne')}
                    className={INPUT_CLASS}
                  >
                    <option value="en">English</option>
                    <option value="en-ne">English + Nepali (Bilingual AI preference)</option>
                    <option value="ne">Nepali (Translation catalog coming soon)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Time Zone</label>
                  <select
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className={INPUT_CLASS}
                  >
                    {TIMEZONES.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Date Format</label>
                  <select
                    value={dateFormat}
                    onChange={(e) =>
                      setDateFormat(e.target.value as 'YYYY-MM-DD' | 'DD/MM/YYYY' | 'MM/DD/YYYY')
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="YYYY-MM-DD">YYYY-MM-DD (2026-12-27)</option>
                    <option value="DD/MM/YYYY">DD/MM/YYYY (27/12/2026)</option>
                    <option value="MM/DD/YYYY">MM/DD/YYYY (12/27/2026)</option>
                  </select>
                </div>
                {canManageInstitution && (
                  <div>
                    <label className="block font-medium mb-1">AI Response Language (Institution)</label>
                    <select
                      value={form.language_preference}
                      onChange={(e) => updateField('language_preference', e.target.value)}
                      className={INPUT_CLASS}
                    >
                      <option>English (Primary)</option>
                      <option>English + Nepali Multilingual</option>
                      <option>English + Hindi Multilingual</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="p-3 rounded-xl border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21] text-[11px] text-[#626764] dark:text-[#98A09C]">
                Your language, time zone, and date format preferences are persisted to your account. Full Nepali interface label translations are prepared structurally and not yet translated across every screen.
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-[#E3E6E1] dark:border-[#262A2D]">
                {canManageInstitution && (
                  <Button variant="secondary" size="sm" disabled={saving} onClick={handleSaveInstitution}>
                    Save Institution Language
                  </Button>
                )}
                <Button
                  variant="lime"
                  size="sm"
                  disabled={saving}
                  onClick={() => saveUserPreferences({ preferences: { language, timezone, dateFormat } })}
                >
                  {saving ? 'Saving...' : 'Save Region Settings'}
                </Button>
              </div>
            </Card>
          )}

          {/* G. ACCOUNT MANAGEMENT */}
          {section === 'account' && (
            <div className="space-y-4 text-xs">
              <Card className="p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="font-display text-base font-bold">Account Summary</h2>
                  <p className="text-xs text-[#626764] dark:text-[#98A09C]">
                    Your CAMPUS AI identity and active workspace memberships.
                  </p>
                </div>

                <div className="grid sm:grid-cols-2 gap-3 p-3.5 rounded-xl border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21]">
                  <div>
                    <p className="text-[11px] text-[#626764] dark:text-[#98A09C]">Account Email</p>
                    <p className="font-semibold mt-0.5 truncate">{user.email}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#626764] dark:text-[#98A09C]">Current Role</p>
                    <p className="font-semibold mt-0.5">
                      {roleName} · {institution.name}
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="font-semibold">Workspace Memberships ({memberships.length})</p>
                  {memberships.map((m) => {
                    const isCurrent = m.institution_id === institution.id;
                    return (
                      <div
                        key={m.institution_id}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[#E3E6E1] dark:border-[#262A2D] bg-white dark:bg-[#131517]"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <InstitutionLogo
                            src={m.institution_logo_url}
                            name={m.institution_name}
                            size="md"
                          />
                          <div className="min-w-0">
                            <p className="font-semibold truncate">{m.institution_name}</p>
                            <p className="text-[11px] text-[#626764] dark:text-[#98A09C] truncate">
                              {m.role_name} · {m.institution_type}
                            </p>
                          </div>
                        </div>
                        {isCurrent ? (
                          <span className="text-[11px] font-semibold text-emerald-700 dark:text-[#B7F357] shrink-0">
                            Active
                          </span>
                        ) : (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => onSwitchInstitution(m.institution_id)}
                          >
                            Switch <ArrowRight className="w-3 h-3" />
                          </Button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </Card>

              <Card className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-sm font-bold">Sign Out</h2>
                  <p className="text-[11px] text-[#626764] dark:text-[#98A09C]">
                    End your current session in this browser.
                  </p>
                </div>
                <Button variant="danger" size="sm" onClick={onSignOut}>
                  <LogOut className="w-3.5 h-3.5" /> Sign Out of CAMPUS AI
                </Button>
              </Card>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
