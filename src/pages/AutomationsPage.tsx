import React, { useEffect, useState } from 'react';
import {
  Zap,
  Plus,
  Play,
  Sparkles,
  CheckCircle2,
  GitBranch,
  Mail,
  Clock,
  Search,
  Trash2,
} from 'lucide-react';
import { Button, Card, KpiCard, Modal, StatusText } from '../components/ui/Primitives';
import { PageHeroBanner } from '../components/ui/EditorialImage';
import { apiRequest } from '../services/api';
import type { Institution, Workflow, WorkflowExecution } from '../types';
import { formatRelativeTime } from '../utils/format';

export function AutomationsPage({
  institution,
  initialWorkflowId,
}: {
  institution: Institution;
  initialWorkflowId?: string | null;
}) {
  const [workflows, setWorkflows] = useState<Workflow[]>([]);
  const [executions, setExecutions] = useState<WorkflowExecution[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialWorkflowId || null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Workflow | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Editable fields for selected workflow
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editTrigger, setEditTrigger] = useState('');
  const [editCondition, setEditCondition] = useState('');
  const [editAction, setEditAction] = useState('');
  const [editPrompt, setEditPrompt] = useState('');
  const [editMapping, setEditMapping] = useState('course_category');

  // Create workflow modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newTrigger, setNewTrigger] = useState('New Inquiry Received');
  const [newCondition, setNewCondition] = useState('Course interest is specified');
  const [newAction, setNewAction] = useState('AI Classify & Personalized Response');
  const [newPrompt, setNewPrompt] = useState('Analyze the student inquiry, identify program intent and urgency, and draft a helpful reply.');

  const showBanner = (type: 'ok' | 'err', text: string) => {
    setBanner({ type, text });
    if (type === 'ok') {
      setTimeout(() => setBanner((curr) => (curr?.text === text ? null : curr)), 3500);
    }
  };

  const loadAutomations = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ workflows: Workflow[]; executions: WorkflowExecution[] }>('/automations');
      setWorkflows(res.workflows);
      setExecutions(res.executions);
      if (initialWorkflowId && res.workflows.some((w) => w.id === initialWorkflowId)) {
        setSelectedId(initialWorkflowId);
      } else if (res.workflows.length > 0 && (!selectedId || !res.workflows.some((w) => w.id === selectedId))) {
        setSelectedId(res.workflows[0].id);
      } else if (res.workflows.length === 0) {
        setSelectedId(null);
      }
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Unable to load automations.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAutomations();
  }, [institution.id]);

  useEffect(() => {
    if (initialWorkflowId) {
      setSelectedId(initialWorkflowId);
    }
  }, [initialWorkflowId]);

  const selectedWorkflow = workflows.find((w) => w.id === selectedId) || null;

  useEffect(() => {
    if (selectedWorkflow) {
      setEditName(selectedWorkflow.name);
      setEditDescription(selectedWorkflow.description || '');
      setEditTrigger(selectedWorkflow.trigger_type);
      setEditCondition(selectedWorkflow.condition_expr);
      setEditAction(selectedWorkflow.action_type);
      setEditPrompt(selectedWorkflow.prompt_instructions);
      setEditMapping(selectedWorkflow.output_mapping);
    }
  }, [selectedWorkflow?.id]);

  const handleToggleStatus = async (wf: Workflow) => {
    const nextStatus = wf.status === 'Active' ? 'Paused' : 'Active';
    try {
      const res = await apiRequest<{ workflow: Workflow }>(`/automations/${wf.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setWorkflows((prev) => prev.map((w) => (w.id === wf.id ? res.workflow : w)));
      showBanner('ok', `"${wf.name}" is now ${nextStatus}.`);
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Unable to toggle workflow status.');
    }
  };

  const handleSaveSettings = async () => {
    if (!selectedWorkflow) return;
    if (!editName.trim()) {
      showBanner('err', 'Workflow name cannot be empty.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiRequest<{ workflow: Workflow }>(`/automations/${selectedWorkflow.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: editName.trim(),
          description: editDescription.trim(),
          trigger_type: editTrigger,
          condition_expr: editCondition,
          action_type: editAction,
          prompt_instructions: editPrompt,
          output_mapping: editMapping,
        }),
      });
      setWorkflows((prev) => prev.map((w) => (w.id === res.workflow.id ? res.workflow : w)));
      showBanner('ok', 'Workflow configuration saved.');
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Unable to save workflow changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleRunTest = async () => {
    if (!selectedWorkflow) return;
    setRunning(true);
    try {
      const res = await apiRequest<{ execution: WorkflowExecution }>(`/automations/${selectedWorkflow.id}/run`, {
        method: 'POST',
      });
      setExecutions((prev) => [res.execution, ...prev]);
      await loadAutomations();
      showBanner('ok', `Executed "${selectedWorkflow.name}": ${res.execution.output_summary}`);
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Unable to execute workflow.');
    } finally {
      setRunning(false);
    }
  };

  const handleCreateWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const res = await apiRequest<{ workflow: Workflow }>('/automations', {
        method: 'POST',
        body: JSON.stringify({
          name: newName.trim(),
          description: newDesc.trim(),
          triggerType: newTrigger,
          conditionExpr: newCondition,
          actionType: newAction,
          promptInstructions: newPrompt,
        }),
      });
      setWorkflows((prev) => [res.workflow, ...prev]);
      setSelectedId(res.workflow.id);
      setCreateOpen(false);
      setNewName('');
      setNewDesc('');
      showBanner('ok', `Created workflow "${res.workflow.name}".`);
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Unable to create workflow.');
    }
  };

  const handleDeleteWorkflow = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/automations/${deleteTarget.id}`, { method: 'DELETE' });
      const deletedId = deleteTarget.id;
      setWorkflows((prev) => {
        const remaining = prev.filter((w) => w.id !== deletedId);
        if (selectedId === deletedId) setSelectedId(remaining[0]?.id || null);
        return remaining;
      });
      setDeleteTarget(null);
      showBanner('ok', `Deleted workflow "${deleteTarget.name}".`);
    } catch (err) {
      showBanner('err', err instanceof Error ? err.message : 'Unable to delete workflow.');
    } finally {
      setDeleting(false);
    }
  };

  const filteredWorkflows = workflows.filter((w) =>
    w.name.toLowerCase().includes(search.trim().toLowerCase())
  );
  const activeCount = workflows.filter((w) => w.status === 'Active').length;
  const totalRuns = workflows.reduce((acc, w) => acc + (w.run_count || 0), 0);
  const successRate =
    executions.length > 0
      ? ((executions.filter((e) => e.status === 'Completed').length / executions.length) * 100).toFixed(1)
      : '100.0';

  return (
    <div className="space-y-5">
      <PageHeroBanner
        imageSrc="/src/assets/images/auth_campus_architecture_1798378721655.jpg"
        imageAlt="Modern international university campus architecture"
        imageClassName="object-[50%_38%]"
        breadcrumb="Dashboard / Automations"
        title="Workflow Automations"
        subtitle="Automate repetitive admissions tasks and trigger AI-powered inquiry follow-ups."
        actions={
          <>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#98A09C] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search workflows..."
                className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-white/15 bg-[#131517]/90 text-white placeholder:text-[#98A09C] focus:outline-none focus:border-[#B7F357]"
              />
            </div>
            <Button variant="lime" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4" /> Create Workflow
            </Button>
          </>
        }
      />

      {banner && (
        <div
          className={`p-3 rounded-lg border text-xs flex items-center justify-between gap-2 ${
            banner.type === 'ok'
              ? 'bg-[#EEFBD7] dark:bg-[#263315] border-[#D4F09A] dark:border-[#394D1E] text-[#3F6212] dark:text-[#B7F357]'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="font-semibold hover:underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* 3 KPI Cards */}
      <div className="grid sm:grid-cols-3 gap-4">
        <KpiCard label="Active Workflows" value={activeCount} delta={`${workflows.length} total`} icon={<Zap className="w-4 h-4" />} />
        <KpiCard
          label="Total Executions"
          value={totalRuns}
          delta="Verified runs"
          icon={<Play className="w-4 h-4" />}
          iconBg="bg-[#F1EEFE] text-[#6D28D9] dark:bg-[#26213B] dark:text-[#A78BFA]"
          sparkColor="#8B7CF6"
        />
        <KpiCard label="Success Rate" value={`${successRate}%`} delta="Last 30 days" icon={<CheckCircle2 className="w-4 h-4" />} />
      </div>

      {/* Main Split: Pipeline + List/History on Left, Node Settings on Right */}
      <div className="grid lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-8 space-y-4">
          {/* Functional Workflow Pipeline Diagram */}
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <h2 className="font-display text-sm font-bold">
                  {selectedWorkflow?.name || 'Select a workflow'}
                </h2>
                {selectedWorkflow && <StatusText status={selectedWorkflow.status} />}
              </div>
              {selectedWorkflow && (
                <div className="flex items-center gap-2">
                  <Button variant="secondary" size="sm" onClick={handleRunTest} disabled={running}>
                    <Play className="w-3.5 h-3.5" /> {running ? 'Running...' : 'Test Workflow'}
                  </Button>
                  <Button variant="primary" size="sm" onClick={handleSaveSettings} disabled={saving}>
                    {saving ? 'Saving...' : 'Save Changes'}
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label="Delete selected workflow"
                    onClick={() => setDeleteTarget(selectedWorkflow)}
                  >
                    <Trash2 className="w-3.5 h-3.5 text-red-600" />
                  </Button>
                </div>
              )}
            </div>

            {selectedWorkflow && (
              <div
                className="p-4 rounded-xl border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220] overflow-x-auto"
                style={{ backgroundImage: 'radial-gradient(rgba(119,123,120,0.18) 1px, transparent 1px)', backgroundSize: '16px 16px' }}
              >
                <div className="flex items-center gap-3 min-w-[660px]">
                  <div className="flex-1 p-3 rounded-xl bg-white dark:bg-[#171817] border border-[#E9EAE6] dark:border-[#2A2C29] space-y-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                      <Zap className="w-3 h-3" /> Trigger
                    </span>
                    <p className="text-xs font-semibold">{editTrigger}</p>
                    <p className="text-[11px] text-[#777B78]">Fires automatically on CRM event</p>
                  </div>

                  <span className="text-[#777B78] text-xs font-bold">→</span>

                  <div className="flex-1 p-3 rounded-xl bg-white dark:bg-[#171817] border border-[#E9EAE6] dark:border-[#2A2C29] space-y-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#777B78] flex items-center gap-1">
                      <GitBranch className="w-3 h-3" /> Condition
                    </span>
                    <p className="text-xs font-semibold">Rule Check</p>
                    <p className="text-[11px] text-[#777B78] truncate">{editCondition || 'Always run'}</p>
                  </div>

                  <span className="text-[#777B78] text-xs font-bold">→</span>

                  <div className="flex-1 p-3 rounded-xl bg-[#F1EEFE] dark:bg-[#26213B] border border-[#8B7CF6] space-y-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6D28D9] dark:text-[#A78BFA] flex items-center gap-1">
                      <Sparkles className="w-3 h-3" /> AI Action
                    </span>
                    <p className="text-xs font-semibold">{editAction}</p>
                    <p className="text-[11px] text-[#777B78] dark:text-[#9CA09C]">Maps → {editMapping}</p>
                  </div>

                  <span className="text-[#777B78] text-xs font-bold">→</span>

                  <div className="flex-1 p-3 rounded-xl bg-white dark:bg-[#171817] border border-[#E9EAE6] dark:border-[#2A2C29] space-y-1">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#777B78] flex items-center gap-1">
                      <Mail className="w-3 h-3" /> Completion
                    </span>
                    <p className="text-xs font-semibold">Log & Notify Staff</p>
                    <p className="text-[11px] text-[#777B78]">Updates CRM & execution log</p>
                  </div>
                </div>
              </div>
            )}
          </Card>

          {/* Bottom Split: Your Workflows + Execution History */}
          <div className="grid md:grid-cols-2 gap-4">
            <Card className="p-4 space-y-3">
              <h3 className="font-display text-sm font-semibold">Your Workflows</h3>
              {loading ? (
                <p className="text-xs text-[#777B78] py-4">Loading workflows...</p>
              ) : filteredWorkflows.length === 0 ? (
                <p className="text-xs text-[#777B78] py-6 text-center">
                  {search.trim() ? 'No workflows match your search.' : 'No workflows created yet.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {filteredWorkflows.map((wf) => {
                    const active = wf.id === selectedWorkflow?.id;
                    return (
                      <div
                        key={wf.id}
                        onClick={() => setSelectedId(wf.id)}
                        className={`p-3 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                          active
                            ? 'border-[#84CC16] bg-[#EEFBD7]/50 dark:bg-[#263315]/40'
                            : 'border-[#E9EAE6] dark:border-[#2A2C29] hover:bg-[#FAFAF8] dark:hover:bg-[#202220]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-xs font-semibold truncate">{wf.name}</p>
                            <StatusText status={wf.status} />
                          </div>
                          <p className="text-[11px] text-[#777B78] mt-0.5 tabular-nums">
                            {wf.trigger_type} · {wf.run_count} runs
                          </p>
                        </div>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={wf.status === 'Active'}
                          aria-label={`Toggle ${wf.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleStatus(wf);
                          }}
                          className={`w-10 h-5 rounded-full transition-colors p-0.5 shrink-0 cursor-pointer ${
                            wf.status === 'Active' ? 'bg-[#84CC16]' : 'bg-[#D4D6D2] dark:bg-[#3A3D39]'
                          }`}
                        >
                          <span
                            className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                              wf.status === 'Active' ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            <Card className="p-4 space-y-3">
              <h3 className="font-display text-sm font-semibold">Execution History</h3>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {executions.length === 0 ? (
                  <p className="text-xs text-[#777B78] py-6 text-center">No workflow executions recorded yet.</p>
                ) : (
                  executions.map((ex) => (
                    <div
                      key={ex.id}
                      className="p-2.5 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220] text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold truncate">{ex.workflow_name}</span>
                        <StatusText status={ex.status} />
                      </div>
                      <p className="text-[11px] text-[#777B78] truncate">{ex.output_summary}</p>
                      <div className="flex items-center justify-between text-[10px] text-[#777B78] tabular-nums">
                        <span>{ex.trigger_event}</span>
                        <span className="flex items-center gap-1">
                          <Clock className="w-3 h-3" /> {(ex.duration_ms / 1000).toFixed(1)}s · {formatRelativeTime(ex.executed_at)}
                        </span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>
        </div>

        {/* Right: Node Settings Editor */}
        <Card className="lg:col-span-4 p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#F1EEFE] dark:bg-[#26213B] text-[#6D28D9] dark:text-[#A78BFA] flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-display text-sm font-bold">Workflow & Node Settings</h3>
              <p className="text-[11px] text-[#777B78]">AI Agent (Grounded)</p>
            </div>
          </div>

          {selectedWorkflow ? (
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium mb-1">Workflow Name</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Description</label>
                <input
                  type="text"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  placeholder="Optional summary of what this workflow does"
                  className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Trigger Event</label>
                <select
                  value={editTrigger}
                  onChange={(e) => setEditTrigger(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                >
                  <option>New Inquiry Received</option>
                  <option>Document Status Changed</option>
                  <option>SLA Exceeded (&gt;24h)</option>
                  <option>Public Widget Escalation</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Condition Expression</label>
                <input
                  type="text"
                  value={editCondition}
                  onChange={(e) => setEditCondition(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Action Type</label>
                <select
                  value={editAction}
                  onChange={(e) => setEditAction(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                >
                  <option>AI Classify & Personalized Response</option>
                  <option>Send Clarification Request</option>
                  <option>Assign to Admissions Manager</option>
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Prompt Instructions</label>
                <textarea
                  rows={4}
                  value={editPrompt}
                  onChange={(e) => setEditPrompt(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Output Mapping</label>
                <select
                  value={editMapping}
                  onChange={(e) => setEditMapping(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                >
                  <option value="course_category">course_category → CRM Field</option>
                  <option value="follow_up_note">follow_up_note → Inquiry Note</option>
                  <option value="escalation_priority">escalation_priority → Staff Alert</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2">
                <Button variant="secondary" size="sm" onClick={handleRunTest} disabled={running}>
                  {running ? 'Running...' : 'Test Node'}
                </Button>
                <Button variant="primary" size="sm" onClick={handleSaveSettings} disabled={saving}>
                  {saving ? 'Saving...' : 'Save Changes'}
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#777B78]">Select a workflow to edit its triggers and actions.</p>
          )}
        </Card>
      </div>

      {/* Create Workflow Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create New Automation Workflow">
        <form onSubmit={handleCreateWorkflow} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium mb-1">Workflow Name *</label>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Scholarship Eligibility Check"
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Description</label>
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Briefly describe what this automation does"
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1">Trigger</label>
              <select value={newTrigger} onChange={(e) => setNewTrigger(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]">
                <option>New Inquiry Received</option>
                <option>Document Status Changed</option>
                <option>Public Widget Escalation</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Action</label>
              <select value={newAction} onChange={(e) => setNewAction(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]">
                <option>AI Classify & Personalized Response</option>
                <option>Send Clarification Request</option>
                <option>Assign to Admissions Manager</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block font-medium mb-1">Condition</label>
            <input type="text" value={newCondition} onChange={(e) => setNewCondition(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
          </div>
          <div>
            <label className="block font-medium mb-1">AI Prompt Instructions</label>
            <textarea rows={3} value={newPrompt} onChange={(e) => setNewPrompt(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]" />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" variant="lime">Create & Activate</Button>
          </div>
        </form>
      </Modal>

      {/* Delete Workflow Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Workflow"
      >
        <div className="space-y-4 text-xs">
          <p className="text-[#777B78] leading-relaxed">
            Permanently delete <span className="font-semibold text-[#171817] dark:text-[#F5F6F3]">{deleteTarget?.name}</span> and its execution history? This action cannot be undone.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button type="button" variant="danger" disabled={deleting} onClick={handleDeleteWorkflow}>
              {deleting ? 'Deleting...' : 'Delete Workflow'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
