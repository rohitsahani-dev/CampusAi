import React, { useEffect, useState } from 'react';
import { Plus, Search, LayoutGrid, List, GraduationCap, Pencil, Trash2 } from 'lucide-react';
import { Button, Card, EmptyState, Modal, StatusText } from '../components/ui/Primitives';
import { EditorialImage, PageHeroBanner } from '../components/ui/EditorialImage';
import { apiRequest } from '../services/api';
import type { Institution, StudentRecord } from '../types';

const STAGES: Array<StudentRecord['stage']> = ['New', 'Contacted', 'Interested', 'Applied', 'Enrolled'];

export function StudentsPage({ institution }: { institution: Institution }) {
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [viewMode, setViewMode] = useState<'pipeline' | 'table'>('pipeline');
  const [stageFilter, setStageFilter] = useState<string>('All');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [location, setLocation] = useState('');
  const [program, setProgram] = useState('BSc Computer Science');
  const [gpa, setGpa] = useState('');
  const [stage, setStage] = useState<StudentRecord['stage']>('New');
  const [err, setErr] = useState('');

  const [editing, setEditing] = useState<StudentRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editProgram, setEditProgram] = useState('');
  const [editGpa, setEditGpa] = useState('');
  const [editIntake, setEditIntake] = useState('');
  const [editStage, setEditStage] = useState<StudentRecord['stage']>('New');
  const [editErr, setEditErr] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  const loadStudents = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ students: StudentRecord[] }>(
        `/students?search=${encodeURIComponent(search)}`
      );
      setStudents(res.students);
    } catch (error) {
      setBanner({ type: 'err', text: error instanceof Error ? error.message : 'Unable to load students.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStudents();
  }, [institution.id, search]);

  const flashBanner = (type: 'ok' | 'err', text: string) => {
    setBanner({ type, text });
    if (type === 'ok') setTimeout(() => setBanner((c) => (c?.text === text ? null : c)), 3000);
  };

  const moveStage = async (studentId: string, nextStage: StudentRecord['stage']) => {
    try {
      const res = await apiRequest<{ student: StudentRecord }>(`/students/${studentId}`, {
        method: 'PATCH',
        body: JSON.stringify({ stage: nextStage }),
      });
      setStudents((prev) => prev.map((s) => (s.id === studentId ? res.student : s)));
      flashBanner('ok', `Moved student to ${nextStage}.`);
    } catch (error) {
      flashBanner('err', error instanceof Error ? error.message : 'Unable to update student stage.');
    }
  };

  const openEdit = (s: StudentRecord) => {
    setEditing(s);
    setEditName(s.full_name);
    setEditEmail(s.email);
    setEditPhone(s.phone || '');
    setEditLocation(s.location || '');
    setEditProgram(s.program_interest || '');
    setEditGpa(s.gpa || '');
    setEditIntake(s.intake_term || '');
    setEditStage(s.stage);
    setEditErr('');
    setConfirmDelete(false);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setEditErr('');
    setSavingEdit(true);
    try {
      const res = await apiRequest<{ student: StudentRecord }>(`/students/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: editName.trim(),
          email: editEmail.trim(),
          phone: editPhone.trim(),
          location: editLocation.trim(),
          programInterest: editProgram.trim(),
          gpa: editGpa.trim(),
          intakeTerm: editIntake.trim(),
          stage: editStage,
        }),
      });
      setStudents((prev) => prev.map((s) => (s.id === editing.id ? res.student : s)));
      setEditing(null);
      flashBanner('ok', 'Student record updated.');
    } catch (error) {
      setEditErr(error instanceof Error ? error.message : 'Unable to update student.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteStudent = async () => {
    if (!editing) return;
    setSavingEdit(true);
    try {
      await apiRequest(`/students/${editing.id}`, { method: 'DELETE' });
      setStudents((prev) => prev.filter((s) => s.id !== editing.id));
      setEditing(null);
      setConfirmDelete(false);
      flashBanner('ok', 'Student record deleted.');
    } catch (error) {
      setEditErr(error instanceof Error ? error.message : 'Unable to delete student.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      const res = await apiRequest<{ student: StudentRecord }>('/students', {
        method: 'POST',
        body: JSON.stringify({ fullName, email, phone, location, programInterest: program, gpa, stage }),
      });
      setStudents((prev) => [res.student, ...prev]);
      setAddOpen(false);
      setFullName('');
      setEmail('');
      setPhone('');
      setLocation('');
      setGpa('');
      flashBanner('ok', 'Student added.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Unable to add student.');
    }
  };

  const visibleStudents = stageFilter === 'All' ? students : students.filter((s) => s.stage === stageFilter);

  return (
    <div className="space-y-5">
      <PageHeroBanner
        imageSrc="/src/assets/images/campus_lecture_hall_1798605517424.jpg"
        imageAlt="Modern university lecture hall with warm oak desks and natural daylight"
        breadcrumb="Dashboard / Students"
        title="Students & Admission Pipeline"
        subtitle={`Track prospective applicants across admission stages at ${institution.name}.`}
        actions={
          <>
            <div className="flex items-center p-1 rounded-lg border border-white/15 bg-[#131517]/90">
              <button
                type="button"
                onClick={() => setViewMode('pipeline')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  viewMode === 'pipeline' ? 'bg-[#B7F357] text-[#141615] font-semibold' : 'text-[#D4D8D5] hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" /> Pipeline
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  viewMode === 'table' ? 'bg-[#B7F357] text-[#141615] font-semibold' : 'text-[#D4D8D5] hover:text-white'
                }`}
              >
                <List className="w-3.5 h-3.5" /> Directory
              </button>
            </div>
            <Button variant="lime" size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="w-4 h-4" /> Add Student
            </Button>
          </>
        }
      />

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-white dark:bg-[#171817] border border-[#E9EAE6] dark:border-[#2A2C29] overflow-x-auto">
          {(['All', ...STAGES] as const).map((tab) => {
            const count = tab === 'All' ? students.length : students.filter((s) => s.stage === tab).length;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStageFilter(tab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer ${
                  stageFilter === tab
                    ? 'bg-[#EEFBD7] dark:bg-[#263315] text-[#171817] dark:text-[#F5F6F3] font-semibold'
                    : 'text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3]'
                }`}
              >
                {tab} ({count})
              </button>
            );
          })}
        </div>
        <div className="relative max-w-sm w-full">
          <Search className="w-3.5 h-3.5 text-[#777B78] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search students by name, email, or program..."
            className="w-full pl-8 pr-3 py-2 text-xs rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-white dark:bg-[#171817]"
          />
        </div>
      </div>

      {banner && (
        <div
          className={`p-3 rounded-lg text-xs border ${
            banner.type === 'err'
              ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
              : 'bg-[#EEFBD7] dark:bg-[#263315] border-[#D4F09A] dark:border-[#394D1E] text-[#3F6212] dark:text-[#B7F357]'
          }`}
        >
          {banner.text}
        </div>
      )}

      {loading ? (
        <div className="p-10 text-center text-xs text-[#777B78]">Loading students...</div>
      ) : visibleStudents.length === 0 ? (
        <Card className="overflow-hidden">
          <div className="max-w-md mx-auto pt-6 px-6">
            <EditorialImage
              src="/src/assets/images/campus_lecture_hall_1798605517424.jpg"
              alt="University students inside a modern lecture hall"
              className="aspect-[16/9] w-full rounded-xl border border-[#E3E6E1] dark:border-[#262A2D]"
              caption="Illustrative scene"
            />
          </div>
          <EmptyState
            icon={<GraduationCap className="w-5 h-5" />}
            title="No students found"
            description="Add a prospective student or adjust your filters to view applicants."
            action={<Button size="sm" onClick={() => setAddOpen(true)}>+ Add Student</Button>}
          />
        </Card>
      ) : viewMode === 'pipeline' ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3.5 items-start">
          {(stageFilter === 'All' ? STAGES : [stageFilter as StudentRecord['stage']]).map((col) => {
            const list = visibleStudents.filter((s) => s.stage === col);
            return (
              <div
                key={col}
                className="rounded-xl border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#F4F5F1]/60 dark:bg-[#171817] p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between px-1">
                  <StatusText status={col} />
                  <span className="text-xs font-semibold text-[#777B78] tabular-nums">{list.length}</span>
                </div>
                <div className="space-y-2">
                  {list.map((s) => (
                    <Card key={s.id} className="p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">{s.full_name}</p>
                          <p className="text-[11px] text-[#777B78] truncate">{s.program_interest}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => openEdit(s)}
                          aria-label={`Edit ${s.full_name}`}
                          className="p-1 rounded-md text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3] hover:bg-[#F4F5F1] dark:hover:bg-[#202220] shrink-0 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[#777B78]">
                        <span className="truncate">{s.location || s.email}</span>
                        {s.gpa && <span className="font-mono font-medium">GPA {s.gpa}</span>}
                      </div>
                      <select
                        aria-label={`Move ${s.full_name} stage`}
                        value={s.stage}
                        onChange={(e) => moveStage(s.id, e.target.value as StudentRecord['stage'])}
                        className="w-full px-2 py-1 text-[11px] rounded-md border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220] cursor-pointer"
                      >
                        {STAGES.map((st) => (
                          <option key={st} value={st}>{st}</option>
                        ))}
                      </select>
                    </Card>
                  ))}
                  {list.length === 0 && (
                    <p className="text-[11px] text-[#777B78] text-center py-4">No applicants</p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E9EAE6] dark:border-[#2A2C29] text-[11px] font-semibold text-[#777B78] uppercase tracking-wider">
                <th className="py-3 px-4">Student</th>
                <th className="py-3 px-3">Email</th>
                <th className="py-3 px-3">Program</th>
                <th className="py-3 px-3">GPA</th>
                <th className="py-3 px-3">Stage</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E9EAE6] dark:divide-[#2A2C29] text-xs">
              {visibleStudents.map((s) => (
                <tr key={s.id} className="hover:bg-[#FAFAF8] dark:hover:bg-[#202220]">
                  <td className="py-3 px-4 font-semibold">{s.full_name}</td>
                  <td className="py-3 px-3 text-[#777B78]">{s.email}</td>
                  <td className="py-3 px-3">{s.program_interest}</td>
                  <td className="py-3 px-3 font-mono tabular-nums">{s.gpa || '—'}</td>
                  <td className="py-3 px-3">
                    <select
                      aria-label={`Change stage for ${s.full_name}`}
                      value={s.stage}
                      onChange={(e) => moveStage(s.id, e.target.value as StudentRecord['stage'])}
                      className="px-2 py-1 rounded-md border border-[#E9EAE6] dark:border-[#2A2C29] bg-white dark:bg-[#171817] text-xs cursor-pointer"
                    >
                      {STAGES.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => openEdit(s)}
                      className="text-xs font-medium text-[#6D28D9] dark:text-[#A78BFA] hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Prospective Student">
        <form onSubmit={handleAddStudent} className="space-y-3">
          {err && <p className="text-xs text-red-600">{err}</p>}
          <div>
            <label className="block text-xs font-medium mb-1">Full Name *</label>
            <input type="text" required value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Email *</label>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Phone</label>
              <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
            </div>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Program Interest</label>
              <input type="text" value={program} onChange={(e) => setProgram(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">GPA</label>
              <input type="text" value={gpa} onChange={(e) => setGpa(e.target.value)} placeholder="3.65" className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Location</label>
              <input type="text" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="City, Country" className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Initial Stage</label>
              <select value={stage} onChange={(e) => setStage(e.target.value as StudentRecord['stage'])} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]">
                {STAGES.map((st) => <option key={st} value={st}>{st}</option>)}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Save Student</Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title="Edit Student Record">
        <form onSubmit={handleSaveEdit} className="space-y-3">
          {editErr && <p className="text-xs text-red-600">{editErr}</p>}
          <div>
            <label className="block text-xs font-medium mb-1">Full Name *</label>
            <input type="text" required value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Email *</label>
              <input type="email" required value={editEmail} onChange={(e) => setEditEmail(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Phone</label>
              <input type="text" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Location</label>
              <input type="text" value={editLocation} onChange={(e) => setEditLocation(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Program Interest</label>
              <input type="text" value={editProgram} onChange={(e) => setEditProgram(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
            </div>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">GPA</label>
              <input type="text" value={editGpa} onChange={(e) => setEditGpa(e.target.value)} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Intake Term</label>
              <input type="text" value={editIntake} onChange={(e) => setEditIntake(e.target.value)} placeholder="Fall 2026" className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Stage</label>
              <select value={editStage} onChange={(e) => setEditStage(e.target.value as StudentRecord['stage'])} className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]">
                {STAGES.map((st) => <option key={st} value={st}>{st}</option>)}
              </select>
            </div>
          </div>
          <div className="flex items-center justify-between pt-2">
            {confirmDelete ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-red-600 font-medium">Confirm delete?</span>
                <Button type="button" variant="danger" size="sm" disabled={savingEdit} onClick={handleDeleteStudent}>
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>Cancel</Button>
              </div>
            ) : (
              <Button type="button" variant="danger" size="sm" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="w-3.5 h-3.5" /> Delete
              </Button>
            )}
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={() => setEditing(null)}>Close</Button>
              <Button type="submit" variant="primary" disabled={savingEdit}>
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </Button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}
