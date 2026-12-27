import React, { useEffect, useState } from 'react';
import { SpeedInsights } from '@vercel/speed-insights/react';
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
  const [darkMode, setDarkMode] = useState(false);
  const [booting, setBooting] = useState(true);

  const [user, setUser] = useState<UserProfile | null>(null);
  const [institution, setInstitution] = useState<Institution | null>(null);
  const [memberships, setMemberships] = useState<MembershipSummary[]>([]);
  const [roleName, setRoleName] = useState('Institution Admin');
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
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  const applyAuthBundle = (bundle: AuthBundle, targetRoute?: AppRoute) => {
    setApiAuth(bundle.token, bundle.activeInstitution.id);
    setUser(bundle.user);
    setInstitution(bundle.activeInstitution);
    setMemberships(bundle.memberships);
    setRoleName(bundle.roleName);
    if (targetRoute) {
      navigateTo(targetRoute);
    }
    apiRequest<{ kpis: { newInquiriesCount: number } }>('/overview?days=30')
      .then((res) => setNewInquiriesCount(res.kpis.newInquiriesCount))
      .catch(() => {});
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
        const restoredRoute = autostart === '1' ? 'overview' : getHashRoute() || 'overview';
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
    applyAuthBundle(bundle);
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
    applyAuthBundle(bundle, 'overview');
  };

  const handleSignOut = async () => {
    await apiRequest('/auth/signout', { method: 'POST' }).catch(() => {});
    setApiAuth(null, null);
    setUser(null);
    setInstitution(null);
    setMemberships([]);
    navigateTo('landing');
  };

  if (booting) {
    return (
      <>
        <div className="min-h-screen flex items-center justify-center bg-[#FAFAF8] dark:bg-[#0F100F] text-xs text-[#777B78]">
          Loading CAMPUS AI...
        </div>
        <SpeedInsights />
      </>
    );
  }

  // Public Standalone Widget Route
  if (route === 'public-widget') {
    const targetSlug = widgetSlugOverride || institution?.slug || 'biratnagar-international-college';
    return (
      <>
        <PublicWidgetPage
          slug={targetSlug}
          onNavigate={(r) => {
            setWidgetSlugOverride(null);
            navigateTo(r);
          }}
          isAuthenticated={Boolean(user && institution)}
        />
        <SpeedInsights />
      </>
    );
  }

  // Public Landing Page
  if (route === 'landing') {
    return (
      <>
        <LandingPage
          onNavigate={navigateTo}
          onDemoLogin={handleDemoLogin}
          isAuthenticated={Boolean(user && institution)}
          darkMode={darkMode}
          onToggleDark={() => setDarkMode((p) => !p)}
        />
        <SpeedInsights />
      </>
    );
  }

  // Auth Pages
  if (route === 'signin' || route === 'signup' || route === 'forgot-password') {
    return (
      <>
        <AuthPages
          mode={route}
          initialInviteToken={initialInviteToken || undefined}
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
        <SpeedInsights />
      </>
    );
  }

  // Protected App Shell
  if (!user || !institution) {
    return (
      <>
        <AuthPages
          mode="signin"
          onNavigate={navigateTo}
          onAuthSuccess={(bundle) => applyAuthBundle(bundle as AuthBundle, 'overview')}
          onDemoLogin={handleDemoLogin}
        />
        <SpeedInsights />
      </>
    );
  }

  return (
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
      onToggleDark={() => setDarkMode((p) => !p)}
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
          institution={institution}
          onInstitutionUpdated={(inst) => setInstitution(inst)}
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
      <SpeedInsights />
    </AppShell>
  );
}
