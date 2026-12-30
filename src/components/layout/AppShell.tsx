import React, { useEffect, useState } from 'react';
import {
  Home,
  Sparkles,
  MessageSquareText,
  Users,
  BookOpen,
  BarChart3,
  Zap,
  ShieldCheck,
  Settings,
  Search,
  Sun,
  Moon,
  Bell,
  ChevronDown,
  Building2,
  Plus,
  LogOut,
  Menu,
  X,
  MessageCircle,
  Check,
} from 'lucide-react';
import { BrandLogo, Button, Modal } from '../ui/Primitives';
import { InstitutionLogo, UserAvatar } from '../ui/InstitutionAvatar';
import { apiRequest } from '../../services/api';
import type { AppRoute, Institution, MembershipSummary, NotificationItem, UserProfile } from '../../types';
import { formatRelativeTime } from '../../utils/format';

interface AppShellProps {
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  onSelectSearchResult?: (type: 'inquiry' | 'document' | 'workflow' | 'conversation', id: string) => void;
  user: UserProfile;
  institution: Institution;
  memberships: MembershipSummary[];
  roleName: string;
  newInquiriesCount: number;
  darkMode: boolean;
  onToggleDark: () => void;
  sidebarCollapsed?: boolean;
  onSwitchInstitution: (institutionId: string) => Promise<void>;
  onCreateInstitution: (payload: { name: string; type: string; website: string; availablePrograms: string }) => Promise<void>;
  onSignOut: () => Promise<void>;
  children: React.ReactNode;
}

export function AppShell({
  activeRoute,
  onNavigate,
  onSelectSearchResult,
  user,
  institution,
  memberships,
  roleName,
  newInquiriesCount,
  darkMode,
  onToggleDark,
  sidebarCollapsed = false,
  onSwitchInstitution,
  onCreateInstitution,
  onSignOut,
  children,
}: AppShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [instMenuOpen, setInstMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{
    inquiries: Array<{ id: string; student_name: string; course_interest: string; status: string }>;
    documents: Array<{ id: string; title: string; category: string }>;
    workflows: Array<{ id: string; name: string; status: string }>;
    conversations: Array<{ id: string; title: string }>;
  }>({ inquiries: [], documents: [], workflows: [], conversations: [] });

  const [newInstModal, setNewInstModal] = useState(false);
  const [newInstName, setNewInstName] = useState('');
  const [newInstType, setNewInstType] = useState('College / Higher Education Institution');
  const [newInstWeb, setNewInstWeb] = useState('');
  const [newInstPrograms, setNewInstPrograms] = useState('');
  const [instSubmitting, setInstSubmitting] = useState(false);
  const [instError, setInstError] = useState('');
  const [shellError, setShellError] = useState('');

  const fetchNotifications = () => {
    apiRequest<{ notifications: NotificationItem[] }>('/notifications')
      .then((res) => setNotifications(res.notifications))
      .catch(() => {});
  };

  useEffect(() => {
    fetchNotifications();
  }, [institution.id]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setInstMenuOpen(false);
        setUserMenuOpen(false);
        setNotifOpen(false);
      }
    };
    const clickAway = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-dropdown-root]')) {
        setInstMenuOpen(false);
        setUserMenuOpen(false);
        setNotifOpen(false);
      }
    };
    window.addEventListener('keydown', handler);
    window.addEventListener('mousedown', clickAway);
    return () => {
      window.removeEventListener('keydown', handler);
      window.removeEventListener('mousedown', clickAway);
    };
  }, []);

  useEffect(() => {
    if (!searchOpen || !searchQuery.trim()) {
      setSearchResults({ inquiries: [], documents: [], workflows: [], conversations: [] });
      return;
    }
    const timer = setTimeout(() => {
      apiRequest<typeof searchResults>(`/search?q=${encodeURIComponent(searchQuery.trim())}`)
        .then(setSearchResults)
        .catch(() => {});
    }, 180);
    return () => clearTimeout(timer);
  }, [searchQuery, searchOpen]);

  const unreadCount = notifications.filter((n) => n.is_read === 0).length;

  const markAllRead = async () => {
    try {
      await apiRequest('/notifications/read-all', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    } catch (err) {
      setShellError(err instanceof Error ? err.message : 'Unable to update notifications.');
    }
  };

  const markOneRead = async (id: string) => {
    try {
      await apiRequest(`/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: 1 } : n)));
    } catch {
      // ignore transient error
    }
  };

  const handleCreateInstSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newInstName.trim()) {
      setInstError('Institution name is required.');
      return;
    }
    setInstSubmitting(true);
    setInstError('');
    try {
      await onCreateInstitution({
        name: newInstName.trim(),
        type: newInstType,
        website: newInstWeb.trim(),
        availablePrograms: newInstPrograms.trim(),
      });
      setNewInstModal(false);
      setNewInstName('');
      setNewInstWeb('');
      setNewInstPrograms('');
    } catch (err) {
      setInstError(err instanceof Error ? err.message : 'Failed to create institution.');
    } finally {
      setInstSubmitting(false);
    }
  };

  const navItems: Array<{ id: AppRoute; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'overview', label: 'Overview', icon: <Home className="w-4 h-4" /> },
    { id: 'ai-assistant', label: 'AI Assistant', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'inquiries', label: 'Inquiries', icon: <MessageSquareText className="w-4 h-4" />, badge: newInquiriesCount || undefined },
    { id: 'students', label: 'Students', icon: <Users className="w-4 h-4" /> },
    { id: 'knowledge', label: 'Knowledge Base', icon: <BookOpen className="w-4 h-4" /> },
    { id: 'analytics', label: 'Analytics', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'automations', label: 'Automations', icon: <Zap className="w-4 h-4" /> },
    { id: 'team', label: 'Team', icon: <ShieldCheck className="w-4 h-4" /> },
    { id: 'settings', label: 'Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  const SidebarContent = ({ compact = false }: { compact?: boolean }) => (
    <div className={`flex flex-col h-full justify-between ${compact ? 'p-2.5' : 'p-3.5'} bg-white dark:bg-[#131517] border-r border-[#E3E6E1] dark:border-[#262A2D] theme-surface`}>
      <div>
        <div className={`flex items-center ${compact ? 'justify-center px-0' : 'justify-between px-1.5'} py-2 mb-3`}>
          <button
            type="button"
            onClick={() => onNavigate('overview')}
            className="text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-[#9588FA] rounded-md"
          >
            <BrandLogo compact={compact} />
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden p-1.5 rounded-lg text-[#777B78] hover:bg-[#F4F5F1] dark:hover:bg-[#202220]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Institution Switcher */}
        <div className="relative mb-4" data-dropdown-root>
          <button
            type="button"
            onClick={() => setInstMenuOpen((p) => !p)}
            aria-expanded={instMenuOpen}
            aria-label="Switch active institution"
            className={`w-full flex items-center ${compact ? 'justify-center px-1.5' : 'justify-between px-2.5'} gap-2 py-2 rounded-xl border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21] hover:border-[#C5C9C6] dark:hover:border-[#363B40] transition-colors text-left cursor-pointer`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <InstitutionLogo src={institution.logo_url} name={institution.name} size="md" />
              {!compact && (
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#141615] dark:text-[#F3F4F2] truncate">
                    {institution.name}
                  </p>
                  <p className="text-[11px] text-[#626764] dark:text-[#98A09C] truncate">
                    {roleName}
                  </p>
                </div>
              )}
            </div>
            {!compact && <ChevronDown className="w-3.5 h-3.5 text-[#626764] dark:text-[#98A09C] shrink-0" />}
          </button>

          {instMenuOpen && (
            <div className={`absolute ${compact ? 'left-0 w-64' : 'left-0 right-0'} mt-1.5 z-40 bg-white dark:bg-[#131517] border border-[#E3E6E1] dark:border-[#262A2D] rounded-xl shadow-2xl p-1.5`}>
              <p className="px-2 py-1 text-[11px] font-medium text-[#626764] dark:text-[#98A09C]">Your Institutions</p>
              {memberships.map((m) => (
                <button
                  key={m.institution_id}
                  type="button"
                  onClick={async () => {
                    setInstMenuOpen(false);
                    if (m.institution_id !== institution.id) {
                      try {
                        setShellError('');
                        await onSwitchInstitution(m.institution_id);
                      } catch (err) {
                        setShellError(err instanceof Error ? err.message : 'Unable to switch institution.');
                      }
                    }
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs text-left transition-colors cursor-pointer ${
                    m.institution_id === institution.id
                      ? 'bg-[#EEFBD7] dark:bg-[#212E14] text-[#141615] dark:text-[#F3F4F2] font-medium'
                      : 'text-[#141615] dark:text-[#F3F4F2] hover:bg-[#EFF1ED] dark:hover:bg-[#1B1E21]'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <InstitutionLogo src={m.institution_logo_url} name={m.institution_name} size="xs" />
                    <span className="truncate">{m.institution_name}</span>
                  </span>
                  {m.institution_id === institution.id && <Check className="w-3.5 h-3.5 text-[#4D7C0F] dark:text-[#B7F357] shrink-0" />}
                </button>
              ))}
              <div className="border-t border-[#E3E6E1] dark:border-[#262A2D] mt-1 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setInstMenuOpen(false);
                    setNewInstModal(true);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[#141615] dark:text-[#F3F4F2] hover:bg-[#EFF1ED] dark:hover:bg-[#1B1E21] cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Institution
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Navigation Links */}
        <nav aria-label="Main navigation" className="space-y-0.5">
          {navItems.map((item) => {
            const active = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={compact ? item.label : undefined}
                onClick={() => {
                  onNavigate(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center ${compact ? 'justify-center px-2' : 'justify-between px-3'} gap-2.5 py-2 rounded-lg text-[13.5px] transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#EEFBD7] dark:bg-[#212E14] text-[#141615] dark:text-[#F3F4F2] font-semibold'
                    : 'text-[#626764] dark:text-[#98A09C] hover:text-[#141615] dark:hover:text-[#F3F4F2] hover:bg-[#EFF1ED] dark:hover:bg-[#1B1E21] font-medium'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <span className={active ? 'text-[#3F6212] dark:text-[#B7F357]' : ''}>{item.icon}</span>
                  {!compact && <span className="truncate">{item.label}</span>}
                </span>
                {!compact && item.badge !== undefined && item.badge > 0 && (
                  <span className="px-1.5 py-0.5 text-[11px] font-semibold rounded-md bg-[#B7F357] text-[#141615] tabular-nums">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom Widget Card & User Profile */}
      <div className="space-y-2.5 pt-3">
        {!compact && (
          <div className="p-3 rounded-xl border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21]">
            <div className="flex items-center gap-2 mb-1">
              <div className="w-6 h-6 rounded-md bg-[#B7F357] text-[#141615] flex items-center justify-center shrink-0">
                <MessageCircle className="w-3.5 h-3.5" />
              </div>
              <p className="text-xs font-semibold text-[#141615] dark:text-[#F3F4F2]">Public Chat Widget</p>
            </div>
            <p className="text-[11px] text-[#626764] dark:text-[#98A09C] leading-relaxed mb-2.5">
              Customize and embed your institution’s live student AI assistant.
            </p>
            <button
              type="button"
              onClick={() => {
                onNavigate('widget-studio');
                setMobileMenuOpen(false);
              }}
              className={`w-full py-1.5 px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeRoute === 'widget-studio'
                  ? 'bg-[#B7F357] text-[#141615]'
                  : 'bg-[#141615] text-white dark:bg-[#F3F4F2] dark:text-[#141615] hover:opacity-90'
              }`}
            >
              Widget & Embed →
            </button>
          </div>
        )}

        {/* User Profile */}
        <div className="relative" data-dropdown-root>
          <button
            type="button"
            onClick={() => setUserMenuOpen((p) => !p)}
            className={`w-full flex items-center ${compact ? 'justify-center px-1.5' : 'justify-between px-2.5'} gap-2 py-2 rounded-xl border border-[#E3E6E1] dark:border-[#262A2D] bg-white dark:bg-[#1B1E21] hover:bg-[#EFF1ED] dark:hover:bg-[#24282C] transition-colors cursor-pointer text-left`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <UserAvatar src={user.avatarUrl} fullName={user.fullName} size="md" />
              {!compact && (
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#141615] dark:text-[#F3F4F2] truncate">{user.fullName}</p>
                  <p className="text-[11px] text-[#626764] dark:text-[#98A09C] truncate">{roleName}</p>
                </div>
              )}
            </div>
            {!compact && <ChevronDown className="w-3.5 h-3.5 text-[#626764] dark:text-[#98A09C] shrink-0" />}
          </button>

          {userMenuOpen && (
            <div className={`absolute bottom-full ${compact ? 'left-0 w-56' : 'left-0 right-0'} mb-1.5 z-40 bg-white dark:bg-[#131517] border border-[#E3E6E1] dark:border-[#262A2D] rounded-xl shadow-2xl p-1.5`}>
              <div className="px-2.5 py-1.5 border-b border-[#E3E6E1] dark:border-[#262A2D] mb-1">
                <p className="text-xs font-medium text-[#141615] dark:text-[#F3F4F2] truncate">{user.email}</p>
                {user.isDemo && <p className="text-[11px] text-[#626764] dark:text-[#98A09C]">Demo Workspace Session</p>}
              </div>
              <button
                type="button"
                onClick={() => {
                  setUserMenuOpen(false);
                  onNavigate('settings');
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-[#141615] dark:text-[#F3F4F2] hover:bg-[#EFF1ED] dark:hover:bg-[#1B1E21] cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" />
                Account & Settings
              </button>
              <button
                type="button"
                onClick={() => {
                  setUserMenuOpen(false);
                  onNavigate('landing');
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-[#141615] dark:text-[#F3F4F2] hover:bg-[#EFF1ED] dark:hover:bg-[#1B1E21] cursor-pointer"
              >
                <Home className="w-3.5 h-3.5" />
                Public Landing Page
              </button>
              <button
                type="button"
                onClick={onSignOut}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F7F8F6] dark:bg-[#0B0C0D] text-[#141615] dark:text-[#F3F4F2] overflow-x-hidden">
      {/* Desktop Sidebar */}
      <aside className={`hidden lg:block ${sidebarCollapsed ? 'w-[72px]' : 'w-[252px]'} shrink-0 sticky top-0 h-screen transition-all duration-150`}>
        <SidebarContent compact={sidebarCollapsed} />
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative w-[264px] max-w-[85vw] h-full z-10">
            <SidebarContent />
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-14 px-3.5 sm:px-4 lg:px-6 bg-[#F7F8F6]/92 dark:bg-[#0B0C0D]/92 backdrop-blur-sm border-b border-[#E3E6E1] dark:border-[#262A2D] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg border border-[#E3E6E1] dark:border-[#262A2D] bg-white dark:bg-[#131517] text-[#141615] dark:text-[#F3F4F2] cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="hidden sm:flex lg:hidden items-center gap-2 min-w-0 shrink-0">
              <InstitutionLogo src={institution.logo_url} name={institution.name} size="sm" />
            </div>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="flex items-center justify-between gap-2 w-full min-w-0 max-w-md px-3 sm:px-3.5 py-2 rounded-full bg-white dark:bg-[#171817] border border-[#E9EAE6] dark:border-[#2A2C29] text-xs text-[#777B78] dark:text-[#9CA09C] hover:border-[#D4D6D2] dark:hover:border-[#3A3D39] transition-colors cursor-pointer overflow-hidden"
            >
              <span className="flex items-center gap-2 min-w-0 flex-1">
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate hidden sm:inline">Search inquiries, documents, workflows... (⌘ + K)</span>
                <span className="truncate sm:hidden">Search campus...</span>
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
              className="p-2 rounded-lg text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3] hover:bg-white dark:hover:bg-[#171817] border border-transparent hover:border-[#E9EAE6] dark:hover:border-[#2A2C29] transition-colors cursor-pointer"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {/* Notifications */}
            <div className="relative" data-dropdown-root>
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((p) => {
                    const next = !p;
                    if (next) fetchNotifications();
                    return next;
                  });
                }}
                aria-label="Open notifications"
                className="relative p-2 rounded-lg text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3] hover:bg-white dark:hover:bg-[#171817] border border-transparent hover:border-[#E9EAE6] dark:hover:border-[#2A2C29] transition-colors cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] z-40 bg-white dark:bg-[#171817] border border-[#E9EAE6] dark:border-[#2A2C29] rounded-xl shadow-lg overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#E9EAE6] dark:border-[#2A2C29]">
                    <span className="text-xs font-semibold">Notifications</span>
                    <button
                      type="button"
                      onClick={markAllRead}
                      className="text-[11px] font-medium text-[#65A30D] dark:text-[#B7F357] hover:underline cursor-pointer"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-[#E9EAE6] dark:divide-[#2A2C29]">
                    {notifications.length === 0 ? (
                      <p className="p-4 text-xs text-[#777B78] text-center">No notifications yet.</p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            if (n.is_read === 0) markOneRead(n.id);
                          }}
                          className={`w-full text-left px-4 py-2.5 text-xs hover:bg-[#F4F5F1] dark:hover:bg-[#202220] transition-colors cursor-pointer ${
                            n.is_read === 0 ? 'bg-[#FAFAF8] dark:bg-[#202220]' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-medium text-[#171817] dark:text-[#F5F6F3] truncate flex items-center gap-1.5">
                              {n.is_read === 0 && <span className="w-1.5 h-1.5 rounded-full bg-[#65A30D] shrink-0" />}
                              <span className="truncate">{n.title}</span>
                            </p>
                            <span className="text-[11px] text-[#777B78] shrink-0">
                              {formatRelativeTime(n.created_at)}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#777B78] mt-0.5 line-clamp-2">{n.description}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => onNavigate('public-widget')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-[#E9EAE6] dark:border-[#2A2C29] bg-white dark:bg-[#171817] hover:bg-[#F4F5F1] dark:hover:bg-[#202220] transition-colors cursor-pointer whitespace-nowrap"
            >
              Live Student Widget
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {shellError && (
            <div className="mb-4 flex items-center justify-between gap-3 p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              <span>{shellError}</span>
              <button type="button" onClick={() => setShellError('')} className="p-0.5 cursor-pointer" aria-label="Dismiss error">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Command Search Modal */}
      <Modal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        title="Quick Search"
        subtitle={`Searching inside ${institution.name}`}
      >
        <div className="space-y-4">
          <div className="relative">
            <Search className="w-4 h-4 text-[#777B78] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Type student name, document title, workflow, or topic..."
              className="w-full pl-9 pr-3 py-2.5 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220] focus:outline-none focus:border-[#8B7CF6]"
            />
          </div>

          {!searchQuery.trim() ? (
            <div className="grid grid-cols-2 gap-2 text-xs">
              {[
                { label: 'Go to Overview', route: 'overview' as AppRoute },
                { label: 'Open AI Assistant', route: 'ai-assistant' as AppRoute },
                { label: 'Student Inquiries', route: 'inquiries' as AppRoute },
                { label: 'Knowledge Base', route: 'knowledge' as AppRoute },
                { label: 'Analytics Report', route: 'analytics' as AppRoute },
                { label: 'Widget Installation', route: 'widget-studio' as AppRoute },
              ].map((shortcut) => (
                <button
                  key={shortcut.route}
                  type="button"
                  onClick={() => {
                    onNavigate(shortcut.route);
                    setSearchOpen(false);
                  }}
                  className="px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] hover:bg-[#F4F5F1] dark:hover:bg-[#202220] text-left font-medium cursor-pointer"
                >
                  {shortcut.label} →
                </button>
              ))}
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              {searchResults.inquiries.length > 0 && (
                <div>
                  <p className="font-semibold text-[#777B78] mb-1">Inquiries</p>
                  {searchResults.inquiries.map((inq) => (
                    <button
                      key={inq.id}
                      type="button"
                      onClick={() => {
                        if (onSelectSearchResult) onSelectSearchResult('inquiry', inq.id);
                        else onNavigate('inquiries');
                        setSearchOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-[#F4F5F1] dark:hover:bg-[#202220] text-left cursor-pointer"
                    >
                      <span className="font-medium">{inq.student_name} · {inq.course_interest}</span>
                      <span className="text-[#777B78]">{inq.status}</span>
                    </button>
                  ))}
                </div>
              )}
              {searchResults.documents.length > 0 && (
                <div>
                  <p className="font-semibold text-[#777B78] mb-1">Knowledge Base</p>
                  {searchResults.documents.map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => {
                        if (onSelectSearchResult) onSelectSearchResult('document', doc.id);
                        else onNavigate('knowledge');
                        setSearchOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-[#F4F5F1] dark:hover:bg-[#202220] text-left cursor-pointer"
                    >
                      <span className="font-medium">{doc.title}</span>
                      <span className="text-[#777B78]">{doc.category}</span>
                    </button>
                  ))}
                </div>
              )}
              {searchResults.workflows.length > 0 && (
                <div>
                  <p className="font-semibold text-[#777B78] mb-1">Automations</p>
                  {searchResults.workflows.map((wf) => (
                    <button
                      key={wf.id}
                      type="button"
                      onClick={() => {
                        if (onSelectSearchResult) onSelectSearchResult('workflow', wf.id);
                        else onNavigate('automations');
                        setSearchOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-[#F4F5F1] dark:hover:bg-[#202220] text-left cursor-pointer"
                    >
                      <span className="font-medium">{wf.name}</span>
                      <span className="text-[#777B78]">{wf.status}</span>
                    </button>
                  ))}
                </div>
              )}
              {searchResults.conversations.length > 0 && (
                <div>
                  <p className="font-semibold text-[#777B78] mb-1">AI Conversations</p>
                  {searchResults.conversations.map((conv) => (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => {
                        if (onSelectSearchResult) onSelectSearchResult('conversation', conv.id);
                        else onNavigate('ai-assistant');
                        setSearchOpen(false);
                      }}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-lg hover:bg-[#F4F5F1] dark:hover:bg-[#202220] text-left cursor-pointer"
                    >
                      <span className="font-medium">{conv.title}</span>
                      <span className="text-[#777B78]">Chat</span>
                    </button>
                  ))}
                </div>
              )}
              {searchResults.inquiries.length === 0 &&
                searchResults.documents.length === 0 &&
                searchResults.workflows.length === 0 &&
                searchResults.conversations.length === 0 && (
                  <p className="text-center text-[#777B78] py-4">No matching records in {institution.name}.</p>
                )}
            </div>
          )}
        </div>
      </Modal>

      {/* New Institution Onboarding Modal */}
      <Modal
        open={newInstModal}
        onClose={() => setNewInstModal(false)}
        title="Onboard New Institution"
        subtitle="Create a completely isolated workspace for another campus or college."
      >
        <form onSubmit={handleCreateInstSubmit} className="space-y-3.5">
          {instError && (
            <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {instError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium mb-1">Institution Name *</label>
            <input
              type="text"
              required
              value={newInstName}
              onChange={(e) => setNewInstName(e.target.value)}
              placeholder="e.g. Pokhara Engineering College"
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Institution Type</label>
            <select
              value={newInstType}
              onChange={(e) => setNewInstType(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
            >
              <option>College / Higher Education Institution</option>
              <option>University / Technical Institute</option>
              <option>K-12 / High School</option>
              <option>Vocational & Training Academy</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Official Website</label>
            <input
              type="url"
              value={newInstWeb}
              onChange={(e) => setNewInstWeb(e.target.value)}
              placeholder="https://example.edu"
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Primary Programs</label>
            <input
              type="text"
              value={newInstPrograms}
              onChange={(e) => setNewInstPrograms(e.target.value)}
              placeholder="BSc CS, BBA, BIT"
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setNewInstModal(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="lime" disabled={instSubmitting}>
              {instSubmitting ? 'Creating...' : 'Create Institution'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
