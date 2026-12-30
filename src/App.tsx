import React, { useEffect, useState } from 'react';
import { AppShell } from './components/layout/AppShell';
import { LandingPage } from './pages/LandingPage';
import { AuthPages } from './pages/AuthPages';
import { OverviewPage } from './pages/OverviewPage';
import { AiAssistantPage } from './pages/AiAssistantPage';
import { InquiriesPage } from './pages/InquiriesPage';
import { StudentsPage } from './pages/StudentsPage';
import { KnowledgeBasePage } from './pages/KnowledgeBasePage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AutomationsPage } from './pages/AutomationsPage';
import { TeamPage } from './pages/TeamPage';
import { SettingsPage } from './pages/SettingsPage';
import { PublicWidgetPage, WidgetStudioPage } from './pages/WidgetPage';
import { ThemeOnboardingModal } from './components/onboarding/ThemeOnboardingModal';
import { apiRequest, setApiAuth } from './services/api';
import type { AppRoute, Institution, MembershipSummary, UserProfile } from './types';

interface AuthBundle {
  token: string;
  user: UserProfile;
  activeInstitution: Institution;
  memberships: MembershipSummary[];
  roleName: string;
  permissions: string[];
}

const THEME_STORAGE_KEY = 'campus_ai_theme';
const onboardingKeyForUser = (userId: string) => `campus_ai_theme_onboarding_done_${userId}`;

function readInitialDarkMode(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light') return false;
    return true;
  } catch {
    return true;
  }
}

function writeThemeStorage(isDark: boolean) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
  } catch {
    // ignore storage restrictions
  }
}

const WORKSPACE_ROUTES: AppRoute[] = [
  'overview',
  'ai-assistant',
  'inquiries',
  'students',
  'knowledge',
  'analytics',
  'automations',
  'team',
  'settings',
  'widget-studio',
];

function getHashRoute(): AppRoute | null {
  if (typeof window === 'undefined') return null;
  const raw = window.location.hash.replace(/^#/, '') as AppRoute;
  return WORKSPACE_ROUTES.includes(raw) ? raw : null;
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>('landing');
  const [darkMode, setDarkMode] = useState<boolean>(readInitialDarkMode);
  const [booting, setBooting] = useState(true);
  const [showThemeOnboarding, setShowThemeOnboarding] = useState(false);

  const [user, setUser] = useState<UserProfile | null>(null);
  const [institution, setInstitution] = useState<Institution | null>(null);
  const [memberships, setMemberships] = useState<MembershipSummary[]>([]);
  const [roleName, setRoleName] = useState('Institution Admin');
  const [permissions, setPermissions] = useState<string[]>([]);
  const [newInquiriesCount, setNewInquiriesCount] = useState(0);

  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [selectedInquiryId, setSelectedInquiryId] = useState<string | null>(null);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string | null>(null);
  const [inspectDocId, setInspectDocId] = useState<string | null>(null);
  const [widgetSlugOverride, setWidgetSlugOverride] = useState<string | null>(null);
  const [initialInviteToken, setInitialInviteToken] = useState<string | null>(null);

  const navigateTo = (nextRoute: AppRoute) => {
    setRoute(nextRoute);
    if (typeof window !== 'undefined') {
      if (WORKSPACE_ROUTES.includes(nextRoute)) {
        const nextHash = `#${nextRoute}`;
        if (window.location.hash !== nextHash) {
          window.history.pushState(null, '', nextHash);
        }
      } else if (nextRoute === 'landing') {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
  };

  useEffect(() => {
    const onHashChange = () => {
      if (!user) return;
      const hashRoute = getHashRoute();
      if (hashRoute) setRoute(hashRoute);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [user]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    writeThemeStorage(darkMode);
  }, [darkMode]);

  const applyTheme = (theme: 'dark' | 'light', persist = true) => {
    const isDark = theme === 'dark';
    setDarkMode(isDark);
    writeThemeStorage(isDark);
    if (persist && user) {
      setUser((prev) => (prev ? { ...prev, themePreference: theme } : prev));
      apiRequest<{ user: UserProfile }>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ themePreference: theme }),
      })
        .then((res) => setUser(res.user))
        .catch(() => {
          // keep immediate local UI theme even if request fails transiently
        });
    }
  };

  const handleToggleDark = () => {
    applyTheme(darkMode ? 'light' : 'dark', Boolean(user));
  };

  const applyAuthBundle = (
    bundle: AuthBundle,
    targetRoute?: AppRoute,
    options?: { isSwitch?: boolean }
  ) => {
    setApiAuth(bundle.token, bundle.activeInstitution.id);
    setUser(bundle.user);
    setInstitution(bundle.activeInstitution);
    setMemberships(bundle.memberships);
    setRoleName(bundle.roleName);
    setPermissions(Array.isArray(bundle.permissions) ? bundle.permissions : []);

    // Apply persisted user theme preference on initial load / login
    if (!options?.isSwitch && bundle.user.themePreference) {
      const nextDark = bundle.user.themePreference !== 'light';
      setDarkMode(nextDark);
      writeThemeStorage(nextDark);
    }

    // Trigger first-time theme onboarding once per user if not yet completed
    if (!options?.isSwitch) {
      let localDone = false;
      try {
        localDone = window.localStorage.getItem(onboardingKeyForUser(bundle.user.id)) === '1';
      } catch {
        localDone = false;
      }
      if (bundle.user.themeOnboardingCompleted) {
        try {
          window.localStorage.setItem(onboardingKeyForUser(bundle.user.id), '1');
        } catch {
          // ignore
        }
        setShowThemeOnboarding(false);
      } else if (!localDone) {
        setShowThemeOnboarding(true);
      }
    }

    if (targetRoute) {
      const preferredDefault = bundle.user.preferences?.defaultRoute;
      const effectiveRoute =
        targetRoute === 'overview' &&
        !options?.isSwitch &&
        preferredDefault &&
        WORKSPACE_ROUTES.includes(preferredDefault)
          ? preferredDefault
          : targetRoute;
      navigateTo(effectiveRoute);
    }

    apiRequest<{ kpis: { newInquiriesCount: number } }>('/overview?days=30')
      .then((res) => setNewInquiriesCount(res.kpis.newInquiriesCount))
      .catch(() => {});
  };

  const finishThemeOnboarding = async (theme: 'dark' | 'light') => {
    const isDark = theme === 'dark';
    setDarkMode(isDark);
    writeThemeStorage(isDark);
    if (user) {
      try {
        window.localStorage.setItem(onboardingKeyForUser(user.id), '1');
      } catch {
        // ignore
      }
      try {
        const res = await apiRequest<{ user: UserProfile }>('/users/me', {
          method: 'PATCH',
          body: JSON.stringify({ themePreference: theme, themeOnboardingCompleted: true }),
        });
        setUser(res.user);
      } catch {
        setUser((prev) =>
          prev ? { ...prev, themePreference: theme, themeOnboardingCompleted: true } : prev
        );
      }
    }
    setShowThemeOnboarding(false);
  };

  const handleResetThemeOnboarding = async () => {
    if (!user) return;
    try {
      window.localStorage.removeItem(onboardingKeyForUser(user.id));
    } catch {
      // ignore
    }
    try {
      const res = await apiRequest<{ user: UserProfile }>('/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ themeOnboardingCompleted: false }),
      });
      setUser(res.user);
    } catch {
      setUser((prev) => (prev ? { ...prev, themeOnboardingCompleted: false } : prev));
    }
    setShowThemeOnboarding(true);
  };

  const handleDemoLogin = async () => {
    const bundle = await apiRequest<AuthBundle>('/auth/demo', { method: 'POST' });
    applyAuthBundle(bundle, 'overview');
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const widgetParam = params.get('widget');
    const inviteParam = params.get('invite');
    const autostart = params.get('autostart');

    if (widgetParam) {
      setWidgetSlugOverride(widgetParam);
      setRoute('public-widget');
      setBooting(false);
      return;
    }

    if (inviteParam) {
      setInitialInviteToken(inviteParam);
      setRoute('signup');
      setBooting(false);
      return;
    }

    apiRequest<(AuthBundle & { authenticated?: boolean }) | { authenticated: false }>('/auth/me')
      .then(async (res) => {
        if ('authenticated' in res && res.authenticated === false) {
          if (autostart === '1') {
            await handleDemoLogin().catch(() => {});
          }
          return;
        }
        const bundle = res as AuthBundle;
        const hashRoute = getHashRoute();
        const restoredRoute = autostart === '1' ? 'overview' : hashRoute || 'overview';
        applyAuthBundle(bundle, restoredRoute);
      })
      .catch(async () => {
        if (autostart === '1') {
          try {
            await handleDemoLogin();
          } catch {
            // stay on landing
          }
        }
      })
      .finally(() => setBooting(false));
  }, []);

  const handleSwitchInstitution = async (institutionId: string) => {
    const bundle = await apiRequest<AuthBundle>('/institutions/switch', {
      method: 'POST',
      body: JSON.stringify({ institutionId }),
    });
    setSelectedConversationId(null);
    setSelectedInquiryId(null);
    setSelectedWorkflowId(null);
    setInspectDocId(null);
    applyAuthBundle(bundle, undefined, { isSwitch: true });
  };

  const handleCreateInstitution = async (payload: {
    name: string;
    type: string;
    website: string;
    availablePrograms: string;
  }) => {
    const bundle = await apiRequest<AuthBundle>('/institutions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setSelectedConversationId(null);
    setSelectedInquiryId(null);
    setSelectedWorkflowId(null);
    setInspectDocId(null);
    applyAuthBundle(bundle, 'overview', { isSwitch: true });
  };

  const handleSignOut = async () => {
    await apiRequest('/auth/signout', { method: 'POST' }).catch(() => {});
    setApiAuth(null, null);
    setUser(null);
    setInstitution(null);
    setMemberships([]);
    setPermissions([]);
    setShowThemeOnboarding(false);
    navigateTo('landing');
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F7F8F6] dark:bg-[#0B0C0D] text-xs text-[#626764] dark:text-[#98A09C]">
        Loading CAMPUS AI...
      </div>
    );
  }

  // Public Standalone Widget Route
  if (route === 'public-widget') {
    const targetSlug = widgetSlugOverride || institution?.slug || 'biratnagar-international-college';
    return (
      <PublicWidgetPage
        slug={targetSlug}
        onNavigate={(r) => {
          setWidgetSlugOverride(null);
          navigateTo(r);
        }}
        isAuthenticated={Boolean(user && institution)}
      />
    );
  }

  // Public Landing Page
  if (route === 'landing') {
    return (
      <LandingPage
        onNavigate={navigateTo}
        onDemoLogin={handleDemoLogin}
        isAuthenticated={Boolean(user && institution)}
        darkMode={darkMode}
        onToggleDark={handleToggleDark}
      />
    );
  }

  // Auth Pages
  if (route === 'signin' || route === 'signup' || route === 'forgot-password') {
    return (
      <AuthPages
        mode={route}
        initialInviteToken={initialInviteToken || undefined}
        darkMode={darkMode}
        onToggleDark={handleToggleDark}
        onNavigate={(r) => {
          if (r !== 'signup') setInitialInviteToken(null);
          navigateTo(r);
        }}
        onAuthSuccess={(bundle) => {
          setInitialInviteToken(null);
          if (typeof window !== 'undefined' && window.location.search.includes('invite=')) {
            window.history.replaceState(null, '', window.location.pathname + '#overview');
          }
          applyAuthBundle(bundle as AuthBundle, 'overview');
        }}
        onDemoLogin={handleDemoLogin}
      />
    );
  }

  // Protected App Shell
  if (!user || !institution) {
    return (
      <AuthPages
        mode="signin"
        darkMode={darkMode}
        onToggleDark={handleToggleDark}
        onNavigate={navigateTo}
        onAuthSuccess={(bundle) => applyAuthBundle(bundle as AuthBundle, 'overview')}
        onDemoLogin={handleDemoLogin}
      />
    );
  }

  return (
    <>
      <AppShell
        activeRoute={route}
        onNavigate={(r) => {
          if (r !== 'knowledge') setInspectDocId(null);
          if (r !== 'inquiries') setSelectedInquiryId(null);
          if (r !== 'automations') setSelectedWorkflowId(null);
          navigateTo(r);
        }}
        onSelectSearchResult={(type, id) => {
          if (type === 'inquiry') {
            setSelectedInquiryId(id);
            navigateTo('inquiries');
          } else if (type === 'document') {
            setInspectDocId(id);
            navigateTo('knowledge');
          } else if (type === 'workflow') {
            setSelectedWorkflowId(id);
            navigateTo('automations');
          } else if (type === 'conversation') {
            setSelectedConversationId(id);
            navigateTo('ai-assistant');
          }
        }}
        user={user}
        institution={institution}
        memberships={memberships}
        roleName={roleName}
        newInquiriesCount={newInquiriesCount}
        darkMode={darkMode}
        onToggleDark={handleToggleDark}
        sidebarCollapsed={Boolean(user.preferences?.sidebarCollapsed)}
        onSwitchInstitution={handleSwitchInstitution}
        onCreateInstitution={handleCreateInstitution}
        onSignOut={handleSignOut}
      >
        {route === 'overview' && (
          <OverviewPage
            user={user}
            institution={institution}
            onNavigate={navigateTo}
            onSelectConversation={(id) => setSelectedConversationId(id)}
          />
        )}
        {route === 'ai-assistant' && (
          <AiAssistantPage
            institution={institution}
            initialConversationId={selectedConversationId}
            onNavigate={navigateTo}
            onInspectDocument={(docId) => {
              setInspectDocId(docId);
              navigateTo('knowledge');
            }}
          />
        )}
        {route === 'inquiries' && (
          <InquiriesPage
            institution={institution}
            initialInquiryId={selectedInquiryId}
            onCountChange={(n) => setNewInquiriesCount(n)}
          />
        )}
        {route === 'students' && <StudentsPage institution={institution} />}
        {route === 'knowledge' && (
          <KnowledgeBasePage
            institution={institution}
            initialInspectDocId={inspectDocId}
          />
        )}
        {route === 'analytics' && <AnalyticsPage institution={institution} />}
        {route === 'automations' && (
          <AutomationsPage
            institution={institution}
            initialWorkflowId={selectedWorkflowId}
          />
        )}
        {route === 'team' && (
          <TeamPage
            institution={institution}
            onInstitutionUpdated={(inst) => setInstitution(inst)}
          />
        )}
        {route === 'settings' && (
          <SettingsPage
            user={user}
            institution={institution}
            memberships={memberships}
            roleName={roleName}
            permissions={permissions}
            darkMode={darkMode}
            onToggleDark={handleToggleDark}
            onSetTheme={(theme) => applyTheme(theme, true)}
            onUserUpdated={(updated) => setUser(updated)}
            onInstitutionUpdated={(inst) => setInstitution(inst)}
            onResetThemeOnboarding={handleResetThemeOnboarding}
            onSwitchInstitution={handleSwitchInstitution}
            onSignOut={handleSignOut}
            onNavigate={navigateTo}
          />
        )}
        {route === 'widget-studio' && (
          <WidgetStudioPage
            institution={institution}
            onInstitutionUpdated={(inst) => setInstitution(inst)}
            onNavigate={navigateTo}
          />
        )}
      </AppShell>

      <ThemeOnboardingModal
        open={showThemeOnboarding}
        initialTheme={user.themePreference === 'light' ? 'light' : 'dark'}
        onPreviewTheme={(theme) => setDarkMode(theme === 'dark')}
        onComplete={finishThemeOnboarding}
        onSkip={() => finishThemeOnboarding(darkMode ? 'dark' : 'light')}
      />
    </>
  );
}
