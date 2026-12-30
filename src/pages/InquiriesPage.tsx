import React, { useEffect, useState } from 'react';
import {
  Plus,
  Search,
  Users,
  MessageSquare,
  TrendingUp,
  CheckCircle2,
  Phone,
  Mail,
  Calendar,
  Sparkles,
  Globe,
  MapPin,
  Copy,
  Pencil,
  Trash2,
} from 'lucide-react';
import { Button, Card, EmptyState, KpiCard, Modal, StatusText } from '../components/ui/Primitives';
import { EditorialImage, PageHeroBanner } from '../components/ui/EditorialImage';
import { apiRequest } from '../services/api';
import type { Inquiry, InquiryNote, Institution } from '../types';
import { formatRelativeTime } from '../utils/format';

const STATUS_TABS = ['All', 'New', 'Contacted', 'Interested', 'Applied', 'Enrolled'] as const;

export function InquiriesPage({
  institution,
  initialInquiryId,
  onCountChange,
}: {
  institution: Institution;
  initialInquiryId?: string | null;
  onCountChange: (newCount: number) => void;
}) {
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({ All: 0, New: 0, Contacted: 0, Interested: 0, Applied: 0, Enrolled: 0 });
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [sourceFilter, setSourceFilter] = useState<string>('All');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(initialInquiryId || null);
  const [detailTab, setDetailTab] = useState<'Details' | 'Activity' | 'Notes'>('Details');
  const [notes, setNotes] = useState<InquiryNote[]>([]);
  const [noteInput, setNoteInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [aiError, setAiError] = useState('');
  const [actionBanner, setActionBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [newModalOpen, setNewModalOpen] = useState(false);
  const [formName, setFormName] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formLocation, setFormLocation] = useState('');
  const [formCourse, setFormCourse] = useState('BSc Computer Science');
  const [formSource, setFormSource] = useState('Website');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editCourse, setEditCourse] = useState('');
  const [editSource, setEditSource] = useState('Website');
  const [editAssignedTo, setEditAssignedTo] = useState('');
  const [editFollowUp, setEditFollowUp] = useState('');
  const [editError, setEditError] = useState('');

  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleDate, setScheduleDate] = useState(() => new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadInquiries = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        status: statusFilter,
        source: sourceFilter,
        search,
      });
      const res = await apiRequest<{ inquiries: Inquiry[]; counts: Record<string, number> }>(`/inquiries?${qs.toString()}`);
      setInquiries(res.inquiries);
      setCounts(res.counts);
      onCountChange(res.counts.New || 0);
      if (res.inquiries.length > 0 && (!selectedId || !res.inquiries.some((i) => i.id === selectedId))) {
        setSelectedId(res.inquiries[0].id);
      }
    } catch (err) {
      setActionBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load inquiries.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialInquiryId) {
      setSelectedId(initialInquiryId);
    }
  }, [initialInquiryId]);

  useEffect(() => {
    loadInquiries();
  }, [institution.id, statusFilter, sourceFilter, search]);

  useEffect(() => {
    if (!selectedId) {
      setNotes([]);
      return;
    }
    apiRequest<{ notes: InquiryNote[] }>(`/inquiries/${selectedId}`)
      .then((res) => setNotes(res.notes))
      .catch(() => setNotes([]));
  }, [selectedId]);

  const selectedInquiry = inquiries.find((i) => i.id === selectedId) || null;

  const flashBanner = (type: 'ok' | 'err', text: string) => {
    setActionBanner({ type, text });
    if (type === 'ok') {
      setTimeout(() => setActionBanner((curr) => (curr?.text === text ? null : curr)), 3200);
    }
  };

  const handleStatusChange = async (id: string, nextStatus: string) => {
    try {
      const res = await apiRequest<{ inquiry: Inquiry }>(`/inquiries/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setInquiries((prev) => prev.map((i) => (i.id === id ? res.inquiry : i)));
      flashBanner('ok', `Status updated to ${nextStatus}.`);
      await loadInquiries();
    } catch (err) {
      flashBanner('err', err instanceof Error ? err.message : 'Unable to update status.');
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInquiry || !noteInput.trim()) return;
    try {
      const res = await apiRequest<{ note: InquiryNote }>(`/inquiries/${selectedInquiry.id}/notes`, {
        method: 'POST',
        body: JSON.stringify({ content: noteInput.trim() }),
      });
      setNotes((prev) => [res.note, ...prev]);
      setNoteInput('');
      flashBanner('ok', 'Note saved.');
    } catch (err) {
      flashBanner('err', err instanceof Error ? err.message : 'Unable to save note.');
    }
  };

  const handleAnalyzeWithAi = async () => {
    if (!selectedInquiry) return;
    setAnalyzing(true);
    setAiError('');
    try {
      const res = await apiRequest<{ inquiry: Inquiry }>(`/inquiries/${selectedInquiry.id}/analyze`, {
        method: 'POST',
      });
      setInquiries((prev) => prev.map((i) => (i.id === res.inquiry.id ? res.inquiry : i)));
      flashBanner('ok', 'AI analysis updated.');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to analyze inquiry.');
    } finally {
      setAnalyzing(false);
    }
  };

  const openEditModal = () => {
    if (!selectedInquiry) return;
    setEditName(selectedInquiry.student_name);
    setEditEmail(selectedInquiry.email);
    setEditPhone(selectedInquiry.phone || '');
    setEditLocation(selectedInquiry.location || '');
    setEditCourse(selectedInquiry.course_interest || '');
    setEditSource(selectedInquiry.source || 'Website');
    setEditAssignedTo(selectedInquiry.assigned_to || '');
    setEditFollowUp(selectedInquiry.follow_up_at || '');
    setEditError('');
    setEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInquiry) return;
    setEditError('');
    setSubmitting(true);
    try {
      const res = await apiRequest<{ inquiry: Inquiry }>(`/inquiries/${selectedInquiry.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          studentName: editName.trim(),
          email: editEmail.trim(),
          phone: editPhone.trim(),
          location: editLocation.trim(),
          courseInterest: editCourse.trim(),
          source: editSource,
          assignedTo: editAssignedTo.trim(),
          followUpAt: editFollowUp.trim(),
        }),
      });
      setInquiries((prev) => prev.map((i) => (i.id === res.inquiry.id ? res.inquiry : i)));
      setEditOpen(false);
      flashBanner('ok', 'Inquiry updated.');
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Unable to save changes.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleScheduleFollowUp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedInquiry || !scheduleDate) return;
    try {
      const res = await apiRequest<{ inquiry: Inquiry }>(`/inquiries/${selectedInquiry.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ followUpAt: scheduleDate }),
      });
      setInquiries((prev) => prev.map((i) => (i.id === res.inquiry.id ? res.inquiry : i)));
      setScheduleOpen(false);
      flashBanner('ok', `Follow-up reminder scheduled for ${scheduleDate}.`);
    } catch (err) {
      flashBanner('err', err instanceof Error ? err.message : 'Unable to schedule follow-up.');
    }
  };

  const handleDeleteInquiry = async () => {
    if (!selectedInquiry) return;
    setDeleting(true);
    try {
      await apiRequest(`/inquiries/${selectedInquiry.id}`, { method: 'DELETE' });
      setDeleteConfirmOpen(false);
      setSelectedId(null);
      flashBanner('ok', 'Inquiry deleted.');
      await loadInquiries();
    } catch (err) {
      flashBanner('err', err instanceof Error ? err.message : 'Unable to delete inquiry.');
    } finally {
      setDeleting(false);
    }
  };

  const copySuggestedReply = async () => {
    if (!selectedInquiry?.ai_suggested_reply) return;
    try {
      await navigator.clipboard.writeText(selectedInquiry.ai_suggested_reply);
      flashBanner('ok', 'Suggested reply copied to clipboard.');
    } catch {
      flashBanner('err', 'Clipboard access was blocked by the browser.');
    }
  };

  const handleCreateInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSubmitting(true);
    try {
      const res = await apiRequest<{ inquiry: Inquiry }>('/inquiries', {
        method: 'POST',
        body: JSON.stringify({
          studentName: formName,
          email: formEmail,
          phone: formPhone,
          location: formLocation,
          courseInterest: formCourse,
          source: formSource,
          status: 'New',
        }),
      });
      setNewModalOpen(false);
      setFormName('');
      setFormEmail('');
      setFormPhone('');
      setFormLocation('');
      setSelectedId(res.inquiry.id);
      await loadInquiries();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create inquiry.');
    } finally {
      setSubmitting(false);
    }
  };

  const enrolledOrApplied = (counts.Applied || 0) + (counts.Enrolled || 0);
  const convRate = counts.All > 0 ? Math.round((enrolledOrApplied / counts.All) * 100) : 0;

  return (
    <div className="space-y-5">
      <PageHeroBanner
        imageSrc="/src/assets/images/student_counseling_session_1798605517052.jpg"
        imageAlt="University admissions counselor meeting with a prospective student"
        imageClassName="object-[50%_32%]"
        breadcrumb="Dashboard / Inquiries"
        title="Student Inquiries"
        subtitle="Manage and track all prospective student inquiries and leads."
        actions={
          <Button variant="lime" size="sm" onClick={() => setNewModalOpen(true)}>
            <Plus className="w-4 h-4" />
            New Inquiry
          </Button>
        }
      />

      {/* 4 KPI Cards */}
      <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard label="Total Inquiries" value={counts.All || 0} delta="Live CRM" icon={<Users className="w-4 h-4" />} />
        <KpiCard
          label="New Awaiting Review"
          value={counts.New || 0}
          delta="Priority"
          icon={<MessageSquare className="w-4 h-4" />}
          iconBg="bg-[#F1EEFE] text-[#6D28D9] dark:bg-[#26213B] dark:text-[#A78BFA]"
          sparkColor="#8B7CF6"
        />
        <KpiCard label="Applied + Enrolled" value={enrolledOrApplied} delta={`${convRate}%`} icon={<TrendingUp className="w-4 h-4" />} />
        <KpiCard
          label="Enrolled Confirmed"
          value={counts.Enrolled || 0}
          delta="2026 Intake"
          icon={<CheckCircle2 className="w-4 h-4" />}
          iconBg="bg-[#F1EEFE] text-[#6D28D9] dark:bg-[#26213B] dark:text-[#A78BFA]"
          sparkColor="#8B7CF6"
        />
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#171817] border border-[#E9EAE6] dark:border-[#2A2C29] overflow-x-auto">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#EEFBD7] dark:bg-[#263315] text-[#171817] dark:text-[#F5F6F3] font-semibold'
                    : 'text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3]'
                }`}
              >
                {tab} ({counts[tab] ?? 0})
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-56">
            <Search className="w-3.5 h-3.5 text-[#777B78] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student or course..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-white dark:bg-[#171817]"
            />
          </div>
          <select
            aria-label="Filter by source"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-white dark:bg-[#171817] cursor-pointer"
          >
            <option value="All">All Sources</option>
            <option value="Website">Website</option>
            <option value="Website Widget">Website Widget</option>
            <option value="Instagram">Instagram</option>
            <option value="Facebook">Facebook</option>
            <option value="Referral">Referral</option>
            <option value="Google">Google</option>
          </select>
        </div>
      </div>

      {/* Master-Detail Workspace */}
      <div className="grid lg:grid-cols-12 gap-4 items-start">
        {/* Table / Mobile Cards */}
        <Card className="lg:col-span-8 overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-xs text-[#777B78]">Loading inquiries...</div>
          ) : inquiries.length === 0 ? (
            <div className="pt-6 px-6">
              <div className="max-w-sm mx-auto">
                <EditorialImage
                  src="/src/assets/images/student_counseling_session_1798605517052.jpg"
                  alt="Admissions counselor guiding a student"
                  className="aspect-[4/3] max-h-[180px] w-full rounded-xl border border-[#E3E6E1] dark:border-[#262A2D]"
                  caption="Illustrative scene"
                />
              </div>
              <EmptyState
                icon={<Users className="w-5 h-5" />}
                title="No inquiries match your filter"
                description="Adjust your search or create a new student inquiry to start tracking admissions."
                action={<Button size="sm" onClick={() => setNewModalOpen(true)}>+ New Inquiry</Button>}
              />
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E9EAE6] dark:border-[#2A2C29] text-[11px] font-semibold text-[#777B78] uppercase tracking-wider">
                      <th className="py-3 px-4">Student</th>
                      <th className="py-3 px-3">Email</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3">Source</th>
                      <th className="py-3 px-4 text-right">Last Activity</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E9EAE6] dark:divide-[#2A2C29] text-xs">
                    {inquiries.map((inq) => {
                      const active = inq.id === selectedInquiry?.id;
                      return (
                        <tr
                          key={inq.id}
                          onClick={() => setSelectedId(inq.id)}
                          className={`cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#EEFBD7]/60 dark:bg-[#263315]/50'
                              : 'hover:bg-[#FAFAF8] dark:hover:bg-[#202220]'
                          }`}
                        >
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-full bg-[#171817] text-[#B7F357] text-[11px] font-bold flex items-center justify-center shrink-0">
                                {inq.student_name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
                              </div>
                              <div>
                                <p className="font-semibold text-[#171817] dark:text-[#F5F6F3]">{inq.student_name}</p>
                                <p className="text-[11px] text-[#777B78] tabular-nums">{inq.phone || inq.course_interest}</p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3 text-[#777B78] dark:text-[#9CA09C]">{inq.email}</td>
                          <td className="py-3 px-3"><StatusText status={inq.status} /></td>
                          <td className="py-3 px-3">
                            <span className="inline-flex items-center gap-1.5 text-[#171817] dark:text-[#F5F6F3]">
                              <Globe className="w-3.5 h-3.5 text-[#777B78]" />
                              {inq.source}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right text-[#777B78] tabular-nums">
                            {formatRelativeTime(inq.updated_at)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card List */}
              <div className="md:hidden divide-y divide-[#E9EAE6] dark:divide-[#2A2C29]">
                {inquiries.map((inq) => (
                  <button
                    key={inq.id}
                    type="button"
                    onClick={() => setSelectedId(inq.id)}
                    className={`w-full p-4 text-left space-y-2 cursor-pointer ${
                      inq.id === selectedInquiry?.id ? 'bg-[#EEFBD7]/50 dark:bg-[#263315]/40' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-sm">{inq.student_name}</p>
                      <StatusText status={inq.status} />
                    </div>
                    <p className="text-xs text-[#777B78]">{inq.course_interest} · {inq.source}</p>
                    <p className="text-xs text-[#777B78]">{inq.email}</p>
                  </button>
                ))}
              </div>
            </>
          )}
        </Card>

        {/* Right Detail Inspector */}
        <Card className="lg:col-span-4 p-5 space-y-4">
          {!selectedInquiry ? (
            <p className="text-xs text-[#777B78] text-center py-10">Select an inquiry to view student details and notes.</p>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <StatusText status={selectedInquiry.status} />
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={openEditModal}
                    aria-label="Edit inquiry"
                    className="p-1.5 rounded-lg text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3] hover:bg-[#F4F5F1] dark:hover:bg-[#202220] cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteConfirmOpen(true)}
                    aria-label="Delete inquiry"
                    className="p-1.5 rounded-lg text-[#777B78] hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full bg-[#171817] text-[#B7F357] font-bold flex items-center justify-center shrink-0">
                  {selectedInquiry.student_name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
                </div>
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold truncate">{selectedInquiry.student_name}</h2>
                  <p className="text-xs text-[#777B78]">Prospective Student</p>
                </div>
              </div>

              <div className="space-y-1.5 text-xs text-[#777B78] dark:text-[#9CA09C]">
                {selectedInquiry.phone && (
                  <p className="flex items-center gap-2 tabular-nums"><Phone className="w-3.5 h-3.5" /> {selectedInquiry.phone}</p>
                )}
                <p className="flex items-center gap-2"><Mail className="w-3.5 h-3.5" /> {selectedInquiry.email}</p>
                {selectedInquiry.location && (
                  <p className="flex items-center gap-2"><MapPin className="w-3.5 h-3.5" /> {selectedInquiry.location}</p>
                )}
              </div>

              {/* Detail Tabs */}
              <div className="flex border-b border-[#E9EAE6] dark:border-[#2A2C29] text-xs font-medium">
                {(['Details', 'Activity', 'Notes'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setDetailTab(t)}
                    className={`px-3 py-2 border-b-2 transition-colors cursor-pointer ${
                      detailTab === t
                        ? 'border-[#171817] dark:border-[#B7F357] text-[#171817] dark:text-[#F5F6F3] font-semibold'
                        : 'border-transparent text-[#777B78]'
                    }`}
                  >
                    {t} {t === 'Notes' ? `(${notes.length})` : ''}
                  </button>
                ))}
              </div>

              {detailTab === 'Details' && (
                <div className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 gap-y-2.5 items-center">
                    <span className="text-[#777B78]">Course Interest</span>
                    <span className="font-medium text-[#6D28D9] dark:text-[#A78BFA] bg-[#F1EEFE] dark:bg-[#26213B] px-2 py-0.5 rounded-md text-right truncate">
                      {selectedInquiry.course_interest}
                    </span>
                    <span className="text-[#777B78]">Source</span>
                    <span className="font-medium text-right">{selectedInquiry.source}</span>
                    <span className="text-[#777B78]">Follow-up</span>
                    <span className="font-medium text-right tabular-nums">{selectedInquiry.follow_up_at || 'Not scheduled'}</span>
                    <span className="text-[#777B78]">Pipeline Status</span>
                    <div className="text-right">
                      <select
                        aria-label="Update inquiry status"
                        value={selectedInquiry.status}
                        onChange={(e) => handleStatusChange(selectedInquiry.id, e.target.value)}
                        className="px-2 py-1 rounded-md border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220] text-xs font-medium cursor-pointer"
                      >
                        {STATUS_TABS.filter((s) => s !== 'All').map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* AI Inquiry Intelligence */}
                  <div className="p-3 rounded-xl bg-[#FAFAF8] dark:bg-[#202220] border border-[#E9EAE6] dark:border-[#2A2C29] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-[#8B7CF6]" />
                        AI Inquiry Intelligence
                      </span>
                      <button
                        type="button"
                        onClick={handleAnalyzeWithAi}
                        disabled={analyzing}
                        className="text-[11px] font-semibold text-[#6D28D9] dark:text-[#A78BFA] hover:underline cursor-pointer disabled:opacity-50"
                      >
                        {analyzing ? 'Analyzing...' : 'Run Gemini Analysis'}
                      </button>
                    </div>
                    {aiError && <p className="text-[11px] text-red-600">{aiError}</p>}
                    {selectedInquiry.ai_summary ? (
                      <div className="space-y-1 text-[11px] text-[#777B78] dark:text-[#9CA09C]">
                        <p><strong className="text-[#171817] dark:text-[#F5F6F3]">Intent:</strong> {selectedInquiry.ai_intent}</p>
                        <p>{selectedInquiry.ai_summary}</p>
                        {selectedInquiry.ai_suggested_reply && (
                          <div className="mt-2 p-2 rounded-lg bg-white dark:bg-[#171817] border border-[#E9EAE6] dark:border-[#2A2C29] space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-medium text-[#171817] dark:text-[#F5F6F3]">Suggested Staff Reply:</p>
                              <button
                                type="button"
                                onClick={copySuggestedReply}
                                className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#6D28D9] dark:text-[#A78BFA] hover:underline cursor-pointer"
                              >
                                <Copy className="w-3 h-3" /> Copy
                              </button>
                            </div>
                            <p>{selectedInquiry.ai_suggested_reply}</p>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-[11px] text-[#777B78]">Click Run Gemini Analysis to classify intent and draft a reviewable reply.</p>
                    )}
                  </div>
                </div>
              )}

              {detailTab === 'Activity' && (
                <div className="space-y-2.5 text-xs max-h-56 overflow-y-auto">
                  <div className="p-2.5 rounded-lg bg-[#FAFAF8] dark:bg-[#202220]">
                    <p className="font-medium">Inquiry submitted via {selectedInquiry.source}</p>
                    <p className="text-[11px] text-[#777B78] mt-0.5">{formatRelativeTime(selectedInquiry.created_at)}</p>
                  </div>
                  <div className="p-2.5 rounded-lg bg-[#FAFAF8] dark:bg-[#202220]">
                    <p className="font-medium">Current stage: {selectedInquiry.status}</p>
                    <p className="text-[11px] text-[#777B78] mt-0.5">
                      Program: {selectedInquiry.course_interest}
                      {selectedInquiry.assigned_to ? ` · Assigned to ${selectedInquiry.assigned_to}` : ''}
                    </p>
                  </div>
                  {selectedInquiry.follow_up_at && (
                    <div className="p-2.5 rounded-lg bg-[#EEFBD7]/60 dark:bg-[#263315]/50">
                      <p className="font-medium">Follow-up scheduled</p>
                      <p className="text-[11px] text-[#3F6212] dark:text-[#B7F357] mt-0.5 tabular-nums">
                        {selectedInquiry.follow_up_at}
                      </p>
                    </div>
                  )}
                  {selectedInquiry.ai_summary && (
                    <div className="p-2.5 rounded-lg bg-[#F1EEFE]/70 dark:bg-[#26213B]/50">
                      <p className="font-medium">AI analysis completed</p>
                      <p className="text-[11px] text-[#6D28D9] dark:text-[#A78BFA] mt-0.5">{selectedInquiry.ai_category || 'Admissions'} · {selectedInquiry.ai_intent}</p>
                    </div>
                  )}
                  {notes.map((n) => (
                    <div key={`act-${n.id}`} className="p-2.5 rounded-lg bg-[#FAFAF8] dark:bg-[#202220]">
                      <p className="font-medium">Note added by {n.author_name}</p>
                      <p className="text-[11px] text-[#777B78] mt-0.5 line-clamp-2">{n.content} · {formatRelativeTime(n.created_at)}</p>
                    </div>
                  ))}
                </div>
              )}

              {detailTab === 'Notes' && (
                <div className="space-y-2.5 max-h-48 overflow-y-auto">
                  {notes.length === 0 ? (
                    <p className="text-xs text-[#777B78] py-3">No staff notes added yet.</p>
                  ) : (
                    notes.map((n) => (
                      <div key={n.id} className="p-2.5 rounded-lg bg-[#FAFAF8] dark:bg-[#202220] text-xs">
                        <div className="flex justify-between text-[11px] text-[#777B78] mb-1">
                          <span className="font-semibold text-[#171817] dark:text-[#F5F6F3]">{n.author_name}</span>
                          <span>{formatRelativeTime(n.created_at)}</span>
                        </div>
                        <p>{n.content}</p>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* Add Note Form */}
              <form onSubmit={handleAddNote} className="flex gap-2">
                <input
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Add a note..."
                  className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                />
                <Button type="submit" size="sm" variant="primary">Add Note</Button>
              </form>

              {actionBanner && (
                <p
                  className={`text-[11px] px-3 py-1.5 rounded-lg ${
                    actionBanner.type === 'err'
                      ? 'text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900'
                      : 'text-[#3F6212] dark:text-[#B7F357] bg-[#EEFBD7] dark:bg-[#263315]'
                  }`}
                >
                  {actionBanner.text}
                </p>
              )}

              {/* Quick Actions */}
              <div className="grid grid-cols-3 gap-2 pt-1">
                <a
                  href={selectedInquiry.phone ? `tel:${selectedInquiry.phone}` : '#'}
                  onClick={(e) => {
                    if (!selectedInquiry.phone) {
                      e.preventDefault();
                      flashBanner('err', 'No phone number on record.');
                    }
                  }}
                  className="flex items-center justify-center gap-1.5 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] text-xs font-medium hover:bg-[#FAFAF8] dark:hover:bg-[#202220]"
                >
                  <Phone className="w-3.5 h-3.5" /> Call
                </a>
                <a
                  href={`mailto:${selectedInquiry.email}?subject=Admissions%20at%20${encodeURIComponent(institution.name)}`}
                  className="flex items-center justify-center gap-1.5 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] text-xs font-medium hover:bg-[#FAFAF8] dark:hover:bg-[#202220]"
                >
                  <Mail className="w-3.5 h-3.5" /> Email
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setScheduleDate(selectedInquiry.follow_up_at || new Date(Date.now() + 86400000).toISOString().slice(0, 10));
                    setScheduleOpen(true);
                  }}
                  className="flex items-center justify-center gap-1.5 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] text-xs font-medium hover:bg-[#FAFAF8] dark:hover:bg-[#202220] cursor-pointer"
                >
                  <Calendar className="w-3.5 h-3.5" /> Schedule
                </button>
              </div>
            </>
          )}
        </Card>
      </div>

      {/* New Inquiry Modal */}
      <Modal
        open={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        title="Log New Student Inquiry"
        subtitle={`Adds student & inquiry record to ${institution.name}`}
      >
        <form onSubmit={handleCreateInquiry} className="space-y-3">
          {formError && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{formError}</div>
          )}
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Student Name *</label>
              <input
                type="text"
                required
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="Aarav Adhikari"
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Email Address *</label>
              <input
                type="email"
                required
                value={formEmail}
                onChange={(e) => setFormEmail(e.target.value)}
                placeholder="aarav@email.com"
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
              />
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Phone Number</label>
              <input
                type="text"
                value={formPhone}
                onChange={(e) => setFormPhone(e.target.value)}
                placeholder="+977-9800000000"
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Location</label>
              <input
                type="text"
                value={formLocation}
                onChange={(e) => setFormLocation(e.target.value)}
                placeholder="Biratnagar, Nepal"
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
              />
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Course Interest</label>
              <input
                type="text"
                value={formCourse}
                onChange={(e) => setFormCourse(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Source Channel</label>
              <select
                value={formSource}
                onChange={(e) => setFormSource(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
              >
                <option>Website</option>
                <option>Instagram</option>
                <option>Facebook</option>
                <option>Referral</option>
                <option>Google</option>
                <option>Direct / Portal</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setNewModalOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Inquiry'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Inquiry Modal */}
      <Modal open={editOpen} onClose={() => setEditOpen(false)} title="Edit Inquiry Details">
        <form onSubmit={handleSaveEdit} className="space-y-3">
          {editError && (
            <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{editError}</div>
          )}
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Student Name *</label>
              <input type="text" required value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Email *</label>
              <input type="email" required value={editEmail} onChange={(e) => setEditEmail(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Phone</label>
              <input type="text" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Location</label>
              <input type="text" value={editLocation} onChange={(e) => setEditLocation(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Course Interest</label>
              <input type="text" value={editCourse} onChange={(e) => setEditCourse(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Source</label>
              <select value={editSource} onChange={(e) => setEditSource(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]">
                <option>Website</option>
                <option>Website Widget</option>
                <option>Instagram</option>
                <option>Facebook</option>
                <option>Referral</option>
                <option>Google</option>
                <option>Direct / Portal</option>
              </select>
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Assigned Staff</label>
              <input type="text" value={editAssignedTo} onChange={(e) => setEditAssignedTo(e.target.value)} placeholder="Admissions officer name" className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Follow-up Date</label>
              <input type="date" value={editFollowUp} onChange={(e) => setEditFollowUp(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Schedule Follow-up Modal */}
      <Modal open={scheduleOpen} onClose={() => setScheduleOpen(false)} title="Schedule Follow-up">
        <form onSubmit={handleScheduleFollowUp} className="space-y-3">
          <p className="text-xs text-[#777B78]">
            Choose a follow-up reminder date for {selectedInquiry?.student_name}.
          </p>
          <input
            type="date"
            required
            value={scheduleDate}
            onChange={(e) => setScheduleDate(e.target.value)}
            className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
          />
          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="secondary" onClick={() => setScheduleOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Save Reminder</Button>
          </div>
        </form>
      </Modal>

      {/* Delete Inquiry Confirmation Modal */}
      <Modal open={deleteConfirmOpen} onClose={() => setDeleteConfirmOpen(false)} title="Delete Inquiry?">
        <div className="space-y-4">
          <p className="text-xs text-[#777B78]">
            This will permanently remove <strong className="text-[#171817] dark:text-[#F5F6F3]">{selectedInquiry?.student_name}</strong>’s inquiry and notes from {institution.name}.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDeleteConfirmOpen(false)}>Cancel</Button>
            <Button type="button" variant="danger" disabled={deleting} onClick={handleDeleteInquiry}>
              {deleting ? 'Deleting...' : 'Delete Inquiry'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
