import React, { useEffect, useState } from 'react';
import {
  Search,
  UserPlus,
  Users,
  CheckCircle2,
  Clock,
  Shield,
  Trash2,
  Copy,
  Check,
  RefreshCw,
  Ban,
  UserCheck,
  Link2,
} from 'lucide-react';
import { Button, Card, KpiCard, Modal, StatusText } from '../components/ui/Primitives';
import { PageHeroBanner } from '../components/ui/EditorialImage';
import { apiRequest } from '../services/api';
import type { AuditLog, Institution, RoleDefinition, TeamMember } from '../types';
import { formatRelativeTime } from '../utils/format';

const ALL_PERMISSIONS = [
  'overview:read',
  'inquiries:read',
  'inquiries:write',
  'students:read',
  'students:write',
  'knowledge:read',
  'knowledge:write',
  'analytics:read',
  'automations:write',
  'team:write',
  'settings:write',
  'ai:chat',
];

export function TeamPage({
  institution,
  onInstitutionUpdated,
}: {
  institution: Institution;
  onInstitutionUpdated: (inst: Institution) => void;
}) {
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [tab, setTab] = useState<'All' | 'Administrators' | 'Admissions Staff' | 'Faculty' | 'Pending'>('All');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionBanner, setActionBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Invite form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('Admissions Manager');
  const [inviteDept, setInviteDept] = useState('Admissions');
  const [inviteNote, setInviteNote] = useState(`Welcome to ${institution.name}'s CAMPUS AI team.`);
  const [inviting, setInviting] = useState(false);
  const [inviteErr, setInviteErr] = useState('');
  const [generatedInvite, setGeneratedInvite] = useState<{
    email: string;
    roleName: string;
    url: string;
    expiresAt: string;
  } | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<TeamMember | null>(null);
  const [removing, setRemoving] = useState(false);

  // Role permissions modal & Audit log modal
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleDefinition | null>(null);
  const [savingRole, setSavingRole] = useState(false);
  const [logsModalOpen, setLogsModalOpen] = useState(false);

  const showBanner = (type: 'ok' | 'err', text: string) => {
    setActionBanner({ type, text });
    if (type === 'ok') {
      setTimeout(() => setActionBanner((curr) => (curr?.text === text ? null : curr)), 3500);
    }
  };

  const buildInviteUrl = (token: string) =>
    `${typeof window !== 'undefined' ? window.location.origin : ''}/?invite=${encodeURIComponent(token)}`;

  const loadTeam = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await apiRequest<{ members: TeamMember[]; roles: RoleDefinition[]; auditLogs: AuditLog[] }>('/team');
      setMembers(res.members);
      setRoles(res.roles);
      setAuditLogs(res.auditLogs);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load team members.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setInviteNote(`Welcome to ${institution.name}'s CAMPUS AI team.`);
    setGeneratedInvite(null);
    loadTeam();
  }, [institution.id]);

  const handleCopyInvite = async () => {
    if (!generatedInvite) return;
    try {
      await navigator.clipboard.writeText(generatedInvite.url);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 1800);
    } catch {
      showBanner('err', 'Could not copy automatically. Please copy the invite link manually.');
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteErr('');
    setInviting(true);
    try {
      const res = await apiRequest<{
        member: TeamMember;
        inviteToken: string;
        expiresAt: string;
      }>('/team/invite', {
        method: 'POST',
        body: JSON.stringify({
          email: inviteEmail,
          roleName: inviteRole,
          department: inviteDept,
        }),
      });
      setMembers((prev) => [...prev, res.member]);
      setGeneratedInvite({
        email: res.member.email,
        roleName: res.member.role_name,
        url: buildInviteUrl(res.inviteToken),
        expiresAt: res.expiresAt,
      });
      setCopiedInvite(false);
      setInviteEmail('');
      loadTeam();
    } catch (err) {
      setInviteErr(err instanceof Error ? err.message : 'Unable to create invitation.');
    } finally {
      setInviting(false);
    }
  };

  const handleResendInvite = async (member: TeamMember) => {
    setResendingId(member.id);
    setInviteErr('');
    try {
      const res = await apiRequest<{
        email: string;
        roleName: string;
        inviteToken: string;
        expiresAt: string;
      }>(`/team/invitations/${member.id}/resend`, { method: 'POST' });
      setGeneratedInvite({
        email: res.email,
        roleName: res.roleName,
        url: buildInviteUrl(res.inviteToken),
        expiresAt: res.expiresAt,
      });
      setCopiedInvite(false);
      showBanner('ok', `Generated a new single-use invite link for ${res.email}.`);
      loadTeam();
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Unable to regenerate invite link.');
    } finally {
      setResendingId(null);
    }
  };

  const handleRoleChange = async (memberId: string, nextRole: string) => {
    try {
      const res = await apiRequest<{ member: TeamMember }>(`/team/members/${memberId}`, {
        method: 'PATCH',
        body: JSON.stringify({ roleName: nextRole }),
      });
      setMembers((prev) => prev.map((m) => (m.id === memberId ? res.member : m)));
      showBanner('ok', `Updated role to ${res.member.role_name}.`);
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Unable to update member role.');
    }
  };

  const handleToggleMemberStatus = async (member: TeamMember) => {
    const nextStatus = member.status === 'Suspended' ? 'Active' : 'Suspended';
    try {
      const res = await apiRequest<{ member: TeamMember }>(`/team/members/${member.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setMembers((prev) => prev.map((m) => (m.id === member.id ? res.member : m)));
      showBanner('ok', `${member.full_name} is now ${res.member.status}.`);
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Unable to update member status.');
    }
  };

  const handleRemoveMemberConfirm = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      await apiRequest(`/team/members/${removeTarget.id}`, { method: 'DELETE' });
      setMembers((prev) => prev.filter((m) => m.id !== removeTarget.id));
      showBanner('ok', `Removed ${removeTarget.full_name} from the team.`);
      setRemoveTarget(null);
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Cannot remove member.');
    } finally {
      setRemoving(false);
    }
  };

  const handleToggleSecurity = async (field: 'two_factor_enforced' | 'ip_restriction_enabled', currentVal: number) => {
    try {
      const res = await apiRequest<{ institution: Institution }>('/institutions/current', {
        method: 'PATCH',
        body: JSON.stringify({ [field]: currentVal === 1 ? 0 : 1 }),
      });
      onInstitutionUpdated(res.institution);
      showBanner('ok', 'Security policy updated.');
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Unable to update security policy.');
    }
  };

  const handleSaveRolePermissions = async () => {
    if (!editingRole) return;
    setSavingRole(true);
    try {
      const res = await apiRequest<{ role: RoleDefinition }>(`/team/roles/${editingRole.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ permissions: editingRole.permissions }),
      });
      setRoles((prev) => prev.map((r) => (r.id === res.role.id ? res.role : r)));
      setRoleModalOpen(false);
      showBanner('ok', `Saved permissions for ${res.role.name}.`);
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Unable to update role permissions.');
    } finally {
      setSavingRole(false);
    }
  };

  const filteredMembers = members.filter((m) => {
    const matchesSearch =
      !search.trim() ||
      m.full_name.toLowerCase().includes(search.toLowerCase()) ||
      m.email.toLowerCase().includes(search.toLowerCase()) ||
      m.role_name.toLowerCase().includes(search.toLowerCase());
    if (!matchesSearch) return false;
    if (tab === 'Administrators') return m.role_name === 'Institution Admin';
    if (tab === 'Admissions Staff') return m.role_name === 'Admissions Manager' || m.role_name === 'Support Agent';
    if (tab === 'Faculty') return m.role_name === 'Faculty';
    if (tab === 'Pending') return m.status === 'Pending';
    return true;
  });

  const activeCount = members.filter((m) => m.status === 'Active').length;
  const pendingCount = members.filter((m) => m.status === 'Pending').length;

  return (
    <div className="space-y-5">
      <PageHeroBanner
        imageSrc="/src/assets/images/faculty_mentoring_students_1798605518245.jpg"
        imageAlt="Faculty professor mentoring graduate students at a seminar table"
        imageClassName="object-[50%_44%]"
        breadcrumb="Dashboard / Team"
        title="Team & Access"
        subtitle={`Manage ${institution.name}’s staff, assign roles, and enforce backend permissions.`}
        actions={
          <>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#98A09C] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search team members..."
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-white/15 bg-[#131517]/90 text-white placeholder:text-[#98A09C] focus:outline-none focus:border-[#B7F357]"
              />
            </div>
            <Button
              variant="lime"
              size="sm"
              onClick={() => document.getElementById('invite-email-input')?.focus()}
            >
              <UserPlus className="w-4 h-4" /> Invite Member
            </Button>
          </>
        }
      />

      {actionBanner && (
        <div
          className={`p-3 rounded-lg border text-xs flex items-center justify-between gap-2 ${
            actionBanner.type === 'ok'
              ? 'bg-[#EEFBD7] dark:bg-[#263315] border-[#D4F09A] dark:border-[#394D1E] text-[#3F6212] dark:text-[#B7F357]'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{actionBanner.text}</span>
          <button type="button" onClick={() => setActionBanner(null)} className="font-semibold hover:underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* KPIs */}
      <div className="grid sm:grid-cols-3 gap-4">
        <KpiCard label="Team Members" value={members.length} delta="Across institution" icon={<Users className="w-4 h-4" />} />
        <KpiCard label="Active Members" value={activeCount} delta="Verified access" icon={<CheckCircle2 className="w-4 h-4" />} />
        <KpiCard
          label="Pending Invitations"
          value={pendingCount}
          delta="Awaiting sign-up"
          icon={<Clock className="w-4 h-4" />}
          iconBg="bg-[#F1EEFE] text-[#6D28D9] dark:bg-[#26213B] dark:text-[#A78BFA]"
          sparkColor="#8B7CF6"
        />
      </div>

      <div className="grid lg:grid-cols-12 gap-4 items-start">
        {/* Left: Team Members Table + Roles & Permissions */}
        <div className="lg:col-span-8 space-y-4">
          <Card className="overflow-hidden">
            <div className="p-4 border-b border-[#E9EAE6] dark:border-[#2A2C29] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold">Team Members</h2>
                <div className="flex gap-1 overflow-x-auto text-xs">
                  {(['All', 'Administrators', 'Admissions Staff', 'Faculty', 'Pending'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTab(t)}
                      className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap cursor-pointer ${
                        tab === t
                          ? 'bg-[#EEFBD7] dark:bg-[#263315] text-[#171817] dark:text-[#F5F6F3] font-semibold'
                          : 'text-[#777B78]'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {loading ? (
              <div className="p-8 text-center text-xs text-[#777B78]">Loading team...</div>
            ) : loadError ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-xs text-red-600 dark:text-red-400">{loadError}</p>
                <Button variant="secondary" size="sm" onClick={loadTeam}>Retry</Button>
              </div>
            ) : filteredMembers.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#777B78]">
                No team members match the current filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E9EAE6] dark:border-[#2A2C29] text-[11px] font-semibold text-[#777B78] uppercase tracking-wider">
                      <th className="py-3 px-4">Member</th>
                      <th className="py-3 px-3">Role</th>
                      <th className="py-3 px-3">Department</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3">Last Active</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E9EAE6] dark:divide-[#2A2C29] text-xs">
                    {filteredMembers.map((m) => (
                      <tr key={m.id} className="hover:bg-[#FAFAF8] dark:hover:bg-[#202220]">
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-full bg-[#171817] text-[#B7F357] text-[11px] font-bold flex items-center justify-center shrink-0">
                              {m.full_name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
                            </div>
                            <div>
                              <p className="font-semibold">{m.full_name}</p>
                              <p className="text-[11px] text-[#777B78]">{m.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <select
                            aria-label={`Change role for ${m.full_name}`}
                            value={m.role_name}
                            onChange={(e) => handleRoleChange(m.id, e.target.value)}
                            className="px-2 py-1 rounded-md border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220] text-xs font-medium cursor-pointer"
                          >
                            {roles.map((r) => (
                              <option key={r.id} value={r.name}>{r.name}</option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 px-3 text-[#777B78]">{m.department}</td>
                        <td className="py-3 px-3"><StatusText status={m.status} /></td>
                        <td className="py-3 px-3 text-[#777B78] tabular-nums">{formatRelativeTime(m.last_active_at)}</td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            {m.status === 'Pending' ? (
                              <button
                                type="button"
                                aria-label={`Regenerate invite link for ${m.email}`}
                                title="Regenerate invite link"
                                disabled={resendingId === m.id}
                                onClick={() => handleResendInvite(m)}
                                className="p-1.5 rounded-md text-[#777B78] hover:text-[#171817] dark:hover:text-[#B7F357] hover:bg-[#EEFBD7]/70 dark:hover:bg-[#263315] cursor-pointer disabled:opacity-50"
                              >
                                <RefreshCw className={`w-3.5 h-3.5 ${resendingId === m.id ? 'animate-spin' : ''}`} />
                              </button>
                            ) : (
                              <button
                                type="button"
                                aria-label={m.status === 'Suspended' ? `Activate ${m.full_name}` : `Suspend ${m.full_name}`}
                                title={m.status === 'Suspended' ? 'Restore Active access' : 'Suspend member'}
                                onClick={() => handleToggleMemberStatus(m)}
                                className="p-1.5 rounded-md text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3] hover:bg-[#F4F5F1] dark:hover:bg-[#2A2C29] cursor-pointer"
                              >
                                {m.status === 'Suspended' ? (
                                  <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Ban className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              aria-label={`Remove ${m.full_name}`}
                              title="Remove member"
                              onClick={() => setRemoveTarget(m)}
                              className="p-1.5 rounded-md text-[#777B78] hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* Roles & Permissions */}
          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold">Roles & Permissions</h2>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  if (roles[0]) {
                    setEditingRole(roles[0]);
                    setRoleModalOpen(true);
                  }
                }}
              >
                Manage Role Permissions →
              </Button>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
              {roles.map((role) => {
                const count = members.filter((m) => m.role_name === role.name).length;
                return (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => {
                      setEditingRole(role);
                      setRoleModalOpen(true);
                    }}
                    className="p-3 rounded-xl border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220] text-left hover:border-[#84CC16] transition-colors space-y-2 cursor-pointer"
                  >
                    <p className="text-xs font-bold">{role.name}</p>
                    <p className="text-[11px] text-[#777B78] line-clamp-2">{role.description}</p>
                    <p className="text-[11px] font-semibold text-[#3F6212] dark:text-[#B7F357] tabular-nums">
                      {count} members · {role.permissions.length} perms
                    </p>
                  </button>
                );
              })}
            </div>
          </Card>
        </div>

        {/* Right Column: Invite Form + Access & Security + Recent Team Activity */}
        <div className="lg:col-span-4 space-y-4">
          <Card className="p-5 space-y-3">
            <h2 className="font-display text-sm font-bold">Invite Team Member</h2>
            {inviteErr && <p className="text-xs text-red-600">{inviteErr}</p>}
            {generatedInvite && (
              <div className="p-3 rounded-xl bg-[#EEFBD7] dark:bg-[#263315] border border-[#D4F09A] dark:border-[#394D1E] space-y-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-[#3F6212] dark:text-[#B7F357]">
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Single-use invite link ready</span>
                </div>
                <p className="text-[11px] text-[#3F6212] dark:text-[#D4F09A]">
                  Share this link directly with <span className="font-semibold">{generatedInvite.email}</span> ({generatedInvite.roleName}). Email delivery requires a configured mail provider.
                </p>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    readOnly
                    value={generatedInvite.url}
                    aria-label="Single-use invitation link"
                    className="flex-1 min-w-0 px-2 py-1.5 rounded bg-white dark:bg-[#171817] border border-[#D4F09A] dark:border-[#394D1E] font-mono text-[10px]"
                  />
                  <Button type="button" variant="primary" size="sm" onClick={handleCopyInvite}>
                    {copiedInvite ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedInvite ? 'Copied' : 'Copy'}
                  </Button>
                </div>
                <p className="text-[10px] text-[#777B78] dark:text-[#9CA09C]">
                  Expires {new Date(generatedInvite.expiresAt).toLocaleDateString()}.
                </p>
              </div>
            )}
            <form onSubmit={handleInvite} className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Email Address *</label>
                <input
                  id="invite-email-input"
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="name@institution.edu"
                  className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-medium mb-1">Role</label>
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                  >
                    {roles.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Department</label>
                  <select
                    value={inviteDept}
                    onChange={(e) => setInviteDept(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                  >
                    <option>Admissions</option>
                    <option>Administration</option>
                    <option>Academics</option>
                    <option>Student Support</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Personal Message (Optional)</label>
                <textarea
                  rows={2}
                  value={inviteNote}
                  onChange={(e) => setInviteNote(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                />
              </div>
              <Button type="submit" variant="primary" disabled={inviting} className="w-full">
                {inviting ? 'Creating Invite Link...' : 'Create Invitation Link'}
              </Button>
            </form>
          </Card>

          <Card className="p-5 space-y-3 text-xs">
            <h2 className="font-display text-sm font-bold flex items-center gap-1.5">
              <Shield className="w-4 h-4 text-[#65A30D]" /> Access & Security
            </h2>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-medium">Enforce Two-Factor Authentication</p>
                <p className="text-[11px] text-[#777B78]">Require 2FA for administrators and staff</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={institution.two_factor_enforced === 1}
                aria-label="Toggle Two-Factor Authentication"
                onClick={() => handleToggleSecurity('two_factor_enforced', institution.two_factor_enforced)}
                className={`w-10 h-5 rounded-full p-0.5 cursor-pointer transition-colors ${
                  institution.two_factor_enforced === 1 ? 'bg-[#84CC16]' : 'bg-[#D4D6D2]'
                }`}
              >
                <span className={`block w-4 h-4 rounded-full bg-white transition-transform ${institution.two_factor_enforced === 1 ? 'translate-x-5' : ''}`} />
              </button>
            </div>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-medium">IP Access Restriction</p>
                <p className="text-[11px] text-[#777B78]">Restrict admin login to campus VPN</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={institution.ip_restriction_enabled === 1}
                aria-label="Toggle IP Access Restriction"
                onClick={() => handleToggleSecurity('ip_restriction_enabled', institution.ip_restriction_enabled)}
                className={`w-10 h-5 rounded-full p-0.5 cursor-pointer transition-colors ${
                  institution.ip_restriction_enabled === 1 ? 'bg-[#84CC16]' : 'bg-[#D4D6D2]'
                }`}
              >
                <span className={`block w-4 h-4 rounded-full bg-white transition-transform ${institution.ip_restriction_enabled === 1 ? 'translate-x-5' : ''}`} />
              </button>
            </div>
            <div className="pt-2 border-t border-[#E9EAE6] dark:border-[#2A2C29] flex items-center justify-between">
              <span className="text-[#777B78]">Audit Log</span>
              <button
                type="button"
                onClick={() => setLogsModalOpen(true)}
                className="font-semibold hover:underline cursor-pointer"
              >
                View Activity Logs →
              </button>
            </div>
          </Card>

          <Card className="p-5 space-y-2.5">
            <h2 className="font-display text-sm font-bold">Recent Team Activity</h2>
            <div className="space-y-2 text-xs">
              {auditLogs.slice(0, 4).map((log) => (
                <div key={log.id} className="flex items-start justify-between gap-2">
                  <p className="text-[#777B78] dark:text-[#9CA09C]">
                    <span className="font-semibold text-[#171817] dark:text-[#F5F6F3]">{log.actor_name}</span>{' '}
                    {log.action.toLowerCase()} {log.target}
                  </p>
                  <span className="text-[11px] text-[#777B78] shrink-0 tabular-nums">
                    {formatRelativeTime(log.created_at)}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      </div>

      {/* Role Permissions Modal */}
      <Modal
        open={roleModalOpen}
        onClose={() => setRoleModalOpen(false)}
        title={`Permissions: ${editingRole?.name || ''}`}
        subtitle="Changes are enforced immediately on all backend API endpoints."
      >
        {editingRole && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 text-xs">
              {ALL_PERMISSIONS.map((perm) => {
                const checked = editingRole.permissions.includes(perm);
                return (
                  <label
                    key={perm}
                    className="flex items-center gap-2 p-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const next = checked
                          ? editingRole.permissions.filter((p) => p !== perm)
                          : [...editingRole.permissions, perm];
                        setEditingRole({ ...editingRole, permissions: next });
                      }}
                    />
                    <span className="font-mono text-[11px]">{perm}</span>
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setRoleModalOpen(false)}>Cancel</Button>
              <Button variant="lime" onClick={handleSaveRolePermissions} disabled={savingRole}>
                {savingRole ? 'Saving...' : 'Save Permissions'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Remove Member Confirmation Modal */}
      <Modal
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        title="Remove Team Member"
      >
        <div className="space-y-4 text-xs">
          <p className="text-[#777B78] leading-relaxed">
            Remove <span className="font-semibold text-[#171817] dark:text-[#F5F6F3]">{removeTarget?.full_name}</span> ({removeTarget?.email}) from {institution.name}? Their access will be revoked immediately.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRemoveTarget(null)}>Cancel</Button>
            <Button type="button" variant="danger" disabled={removing} onClick={handleRemoveMemberConfirm}>
              {removing ? 'Removing...' : 'Remove Member'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Audit Logs Modal */}
      <Modal open={logsModalOpen} onClose={() => setLogsModalOpen(false)} title="Institution Audit Logs">
        <div className="space-y-2 max-h-96 overflow-y-auto text-xs">
          {auditLogs.length === 0 ? (
            <p className="text-center py-6 text-[#777B78]">No audit events logged yet.</p>
          ) : (
            auditLogs.map((log) => (
              <div key={log.id} className="p-2.5 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] flex justify-between gap-3">
                <div>
                  <p className="font-semibold">{log.actor_name} · {log.action}</p>
                  <p className="text-[11px] text-[#777B78]">{log.target}</p>
                </div>
                <span className="text-[11px] text-[#777B78] shrink-0">{formatRelativeTime(log.created_at)}</span>
              </div>
            ))
          )}
        </div>
      </Modal>
    </div>
  );
}
