import React, { useEffect, useState } from 'react';
import {
  Building2,
  Palette,
  GraduationCap,
  Sparkles,
  ShieldCheck,
  Languages,
  Bell,
  Lock,
  CreditCard,
  Check,
  MessageCircle,
  ExternalLink,
  AlertCircle,
} from 'lucide-react';
import { Button, Card } from '../components/ui/Primitives';
import { apiRequest } from '../services/api';
import type { AppRoute, Institution } from '../types';
import { formatBytes, formatUsdEstimate } from '../utils/format';

type SettingsSection =
  | 'profile'
  | 'branding'
  | 'academic'
  | 'ai'
  | 'grounding'
  | 'languages'
  | 'notifications'
  | 'security'
  | 'subscription';

export function SettingsPage({
  institution,
  onInstitutionUpdated,
  onNavigate,
}: {
  institution: Institution;
  onInstitutionUpdated: (inst: Institution) => void;
  onNavigate: (route: AppRoute) => void;
}) {
  const [section, setSection] = useState<SettingsSection>('profile');
  const [form, setForm] = useState<Institution>(institution);
  const [usage, setUsage] = useState({
    total_requests: 0,
    total_tokens: 0,
    estimated_cost_usd: 0,
    storageUsedBytes: 0,
    memberCount: 1,
  });
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState('All changes saved');
  const [errorBanner, setErrorBanner] = useState('');

  useEffect(() => {
    setForm(institution);
    setErrorBanner('');
    apiRequest<{ institution: Institution; usage: typeof usage }>('/institutions/current')
      .then((res) => {
        setForm(res.institution);
        setUsage(res.usage);
      })
      .catch((err) => {
        setErrorBanner(err instanceof Error ? err.message : 'Unable to load latest institution settings.');
      });
  }, [institution.id]);

  const updateField = <K extends keyof Institution>(key: K, value: Institution[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setSavedBanner('Unsaved changes');
    setErrorBanner('');
  };

  const handleSave = async () => {
    setSaving(true);
    setErrorBanner('');
    try {
      const res = await apiRequest<{ institution: Institution }>('/institutions/current', {
        method: 'PATCH',
        body: JSON.stringify({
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
        }),
      });
      onInstitutionUpdated(res.institution);
      setForm(res.institution);
      setSavedBanner('All changes saved');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to save institution settings.');
    } finally {
      setSaving(false);
    }
  };

  const subNav: Array<{ group: string; items: Array<{ id: SettingsSection; label: string; icon: React.ReactNode }> }> = [
    {
      group: 'General',
      items: [
        { id: 'profile', label: 'Institution Profile', icon: <Building2 className="w-3.5 h-3.5" /> },
        { id: 'branding', label: 'Branding & Appearance', icon: <Palette className="w-3.5 h-3.5" /> },
        { id: 'academic', label: 'Academic Information', icon: <GraduationCap className="w-3.5 h-3.5" /> },
      ],
    },
    {
      group: 'AI Configuration',
      items: [
        { id: 'ai', label: 'AI Assistant Config', icon: <Sparkles className="w-3.5 h-3.5" /> },
        { id: 'grounding', label: 'Knowledge & Grounding', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
        { id: 'languages', label: 'Languages & Translation', icon: <Languages className="w-3.5 h-3.5" /> },
      ],
    },
    {
      group: 'Platform & Account',
      items: [
        { id: 'notifications', label: 'Notifications', icon: <Bell className="w-3.5 h-3.5" /> },
        { id: 'security', label: 'Security & Privacy', icon: <Lock className="w-3.5 h-3.5" /> },
        { id: 'subscription', label: 'Subscription & Usage', icon: <CreditCard className="w-3.5 h-3.5" /> },
      ],
    },
  ];

  const storagePct = Math.min(100, Math.round((usage.storageUsedBytes / Math.max(1, form.storage_limit_bytes)) * 100));
  const queryPct = Math.min(100, Math.round((usage.total_requests / Math.max(1, form.monthly_query_limit)) * 100));

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs text-[#777B78] mb-0.5">Dashboard / Settings</p>
          <h1 className="font-display text-2xl font-bold tracking-tight">Institution Settings</h1>
          <p className="text-xs text-[#777B78] mt-0.5">
            Configure {form.name}, personalize AI experiences, and manage platform preferences.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs text-[#777B78] inline-flex items-center gap-1">
            <Check className="w-3.5 h-3.5 text-emerald-600" /> {savedBanner}
          </span>
          <Button variant="lime" size="sm" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save Changes'}
          </Button>
        </div>
      </div>

      {errorBanner && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {errorBanner}
          </span>
          <button type="button" onClick={() => setErrorBanner('')} className="font-semibold hover:underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Left Settings Sub-Nav */}
        <Card className="lg:col-span-3 p-3 space-y-4">
          {subNav.map((grp) => (
            <div key={grp.group} className="space-y-1">
              <p className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-[#777B78]">
                {grp.group}
              </p>
              {grp.items.map((item) => {
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSection(item.id)}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#EEFBD7] dark:bg-[#263315] text-[#171817] dark:text-[#F5F6F3] font-semibold'
                        : 'text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3] hover:bg-[#FAFAF8] dark:hover:bg-[#202220]'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
          <div className="pt-2 border-t border-[#E9EAE6] dark:border-[#2A2C29]">
            <button
              type="button"
              onClick={() => onNavigate('widget-studio')}
              className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-semibold text-[#171817] dark:text-[#B7F357] hover:bg-[#FAFAF8] dark:hover:bg-[#202220] cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <MessageCircle className="w-3.5 h-3.5" /> Widget & Embed
              </span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>
        </Card>

        {/* Right Main Settings Panels */}
        <div className="lg:col-span-9 space-y-4">
          {/* Institution Information */}
          {section === 'profile' && (
            <Card className="p-5 space-y-4">
              <div>
                <h2 className="font-display text-base font-bold">Institution Information</h2>
                <p className="text-xs text-[#777B78]">Primary institutional details and official contact information.</p>
              </div>
              <div className="grid sm:grid-cols-2 gap-3.5 text-xs">
                <div>
                  <label className="block font-medium mb-1">Institution Name</label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => updateField('name', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Institution Type</label>
                  <select
                    value={form.type}
                    onChange={(e) => updateField('type', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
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
                    value={form.website}
                    onChange={(e) => updateField('website', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Contact Email</label>
                  <input
                    type="email"
                    value={form.contact_email}
                    onChange={(e) => updateField('contact_email', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Phone Number</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => updateField('phone', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Official Address</label>
                  <input
                    type="text"
                    value={form.address}
                    onChange={(e) => updateField('address', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-medium mb-1">Institution Description</label>
                  <input
                    type="text"
                    value={form.description}
                    onChange={(e) => updateField('description', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                  />
                </div>
              </div>
            </Card>
          )}

          {/* Branding & Widget Appearance */}
          {(section === 'profile' || section === 'branding') && (
            <Card className="p-5">
              <div className="grid md:grid-cols-12 gap-5 items-center">
                <div className="md:col-span-7 space-y-3.5 text-xs">
                  <h2 className="font-display text-base font-bold">Branding & Widget Appearance</h2>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="block font-medium mb-1">Primary Color</label>
                      <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]">
                        <input
                          type="color"
                          value={form.primary_color}
                          onChange={(e) => updateField('primary_color', e.target.value)}
                          className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent"
                        />
                        <span className="font-mono text-[11px]">{form.primary_color}</span>
                      </div>
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Accent Color</label>
                      <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]">
                        <input
                          type="color"
                          value={form.accent_color}
                          onChange={(e) => updateField('accent_color', e.target.value)}
                          className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent"
                        />
                        <span className="font-mono text-[11px]">{form.accent_color}</span>
                      </div>
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Secondary Color</label>
                      <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]">
                        <input
                          type="color"
                          value={form.secondary_color}
                          onChange={(e) => updateField('secondary_color', e.target.value)}
                          className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent"
                        />
                        <span className="font-mono text-[11px]">{form.secondary_color}</span>
                      </div>
                    </div>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Widget Welcome Message</label>
                    <input
                      type="text"
                      value={form.welcome_message}
                      onChange={(e) => updateField('welcome_message', e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                    />
                  </div>
                </div>

                {/* Live Mini Preview */}
                <div className="md:col-span-5 rounded-xl overflow-hidden border border-[#E9EAE6] dark:border-[#2A2C29] shadow-sm">
                  <div className="px-3.5 py-2.5 text-white flex items-center justify-between text-xs" style={{ backgroundColor: form.primary_color }}>
                    <span className="font-semibold">{form.assistant_name}</span>
                    <span className="text-[10px]" style={{ color: form.accent_color }}>Online</span>
                  </div>
                  <div className="p-3 bg-[#FAFAF8] dark:bg-[#202220] space-y-2 text-[11px]">
                    <div className="p-2.5 rounded-lg bg-white dark:bg-[#171817] border border-[#E9EAE6] dark:border-[#2A2C29]">
                      {form.welcome_message}
                    </div>
                    <div className="flex gap-1.5">
                      <span className="px-2 py-1 rounded border border-[#E9EAE6] dark:border-[#2A2C29] bg-white dark:bg-[#171817] text-[10px]">
                        Admission requirements
                      </span>
                      <span className="px-2 py-1 rounded border border-[#E9EAE6] dark:border-[#2A2C29] bg-white dark:bg-[#171817] text-[10px]">
                        Available programs
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </Card>
          )}

          {/* AI Assistant & Knowledge Configuration */}
          {(section === 'profile' || section === 'ai' || section === 'grounding' || section === 'languages') && (
            <Card className="p-5 space-y-4">
              <h2 className="font-display text-base font-bold">AI Assistant & Knowledge Configuration</h2>
              <div className="grid md:grid-cols-2 gap-5 text-xs">
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-medium mb-1">Assistant Name</label>
                      <input
                        type="text"
                        value={form.assistant_name}
                        onChange={(e) => updateField('assistant_name', e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                      />
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Response Tone</label>
                      <select
                        value={form.response_tone}
                        onChange={(e) => updateField('response_tone', e.target.value)}
                        className="w-full px-2.5 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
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
                      value={form.llm_model}
                      onChange={(e) => updateField('llm_model', e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                    >
                      {!['gemini-helium', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'].includes(form.llm_model) && (
                        <option value={form.llm_model}>{form.llm_model} (will route to gemini-helium)</option>
                      )}
                      <option value="gemini-helium">gemini-helium — Fast & Balanced (Recommended)</option>
                      <option value="gemini-4-hydrogen">gemini-4-hydrogen — Deep Reasoning & Policy Accuracy</option>
                      <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite — Ultra-Low Latency</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Primary Language</label>
                    <select
                      value={form.language_preference}
                      onChange={(e) => updateField('language_preference', e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                    >
                      <option>English (Primary)</option>
                      <option>English + Nepali Multilingual</option>
                      <option>English + Hindi Multilingual</option>
                    </select>
                  </div>
                  <div>
                    <div className="flex justify-between mb-1">
                      <label className="font-medium">Response Grounding Strictness</label>
                      <span className="font-mono">{form.grounding_strictness}</span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.1"
                      value={form.grounding_strictness}
                      onChange={(e) => updateField('grounding_strictness', Number(e.target.value))}
                      className="w-full accent-[#84CC16]"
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
                      desc: 'Show document name and page numbers in student responses.',
                    },
                    {
                      key: 'human_escalation' as const,
                      title: 'Human Escalation',
                      desc: 'Route complex or unanswered queries to admissions staff.',
                    },
                  ].map((toggle) => {
                    const checked = form[toggle.key] === 1;
                    return (
                      <div key={toggle.key} className="flex items-center justify-between gap-3">
                        <div>
                          <p className="font-medium">{toggle.title}</p>
                          <p className="text-[11px] text-[#777B78]">{toggle.desc}</p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={checked}
                          onClick={() => updateField(toggle.key, checked ? 0 : 1)}
                          className={`w-10 h-5 rounded-full p-0.5 shrink-0 cursor-pointer transition-colors ${
                            checked ? 'bg-[#171817] dark:bg-[#B7F357]' : 'bg-[#D4D6D2] dark:bg-[#3A3D39]'
                          }`}
                        >
                          <span
                            className={`block w-4 h-4 rounded-full bg-white dark:bg-[#171817] transition-transform ${
                              checked ? 'translate-x-5' : ''
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </Card>
          )}

          {/* Dedicated Academic Information Panel */}
          {(section === 'profile' || section === 'academic') && (
            <Card className="p-5 space-y-3 text-xs">
              <div>
                <h2 className="font-display text-base font-bold">Academic Information</h2>
                <p className="text-xs text-[#777B78]">Shown to students inside the public widget and AI Assistant context.</p>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Academic Year</label>
                  <input
                    type="text"
                    value={form.academic_year}
                    onChange={(e) => updateField('academic_year', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Admission Status</label>
                  <input
                    type="text"
                    value={form.admission_status}
                    onChange={(e) => updateField('admission_status', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Available Programs</label>
                  <input
                    type="text"
                    value={form.available_programs}
                    onChange={(e) => updateField('available_programs', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Application Deadline</label>
                  <input
                    type="text"
                    value={form.application_deadline}
                    onChange={(e) => updateField('application_deadline', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
                  />
                </div>
              </div>
            </Card>
          )}

          {/* Dedicated Notifications Panel */}
          {section === 'notifications' && (
            <Card className="p-5 space-y-4 text-xs">
              <div>
                <h2 className="font-display text-base font-bold">Notifications & Escalation Routing</h2>
                <p className="text-xs text-[#777B78]">
                  In-app notifications are generated automatically from new inquiries, escalations, and workflow runs.
                </p>
              </div>
              <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]">
                <div>
                  <p className="font-semibold">Human Escalation Alerts</p>
                  <p className="text-[11px] text-[#777B78]">
                    Create staff alerts and allow prospective students to request an admissions counselor inside the widget.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={form.human_escalation === 1}
                  aria-label="Toggle human escalation alerts"
                  onClick={() => updateField('human_escalation', form.human_escalation === 1 ? 0 : 1)}
                  className={`w-10 h-5 rounded-full p-0.5 shrink-0 cursor-pointer transition-colors ${
                    form.human_escalation === 1 ? 'bg-[#171817] dark:bg-[#B7F357]' : 'bg-[#D4D6D2] dark:bg-[#3A3D39]'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white dark:bg-[#171817] transition-transform ${
                      form.human_escalation === 1 ? 'translate-x-5' : ''
                    }`}
                  />
                </button>
              </div>
              <p className="text-[11px] text-[#777B78]">
                Click the bell icon in the top bar anytime to review unread institutional alerts and mark them as read. Outbound email delivery requires connecting an external mail provider.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => onNavigate('automations')}>
                  Configure Workflow Triggers →
                </Button>
                <Button variant="secondary" size="sm" onClick={() => onNavigate('team')}>
                  View Team Activity Logs →
                </Button>
              </div>
            </Card>
          )}

          {/* Dedicated Security & Privacy Panel */}
          {section === 'security' && (
            <Card className="p-5 space-y-4 text-xs">
              <div>
                <h2 className="font-display text-base font-bold">Security & Privacy Policies</h2>
                <p className="text-xs text-[#777B78]">
                  Control institution-level access policies enforced across staff accounts and active sessions.
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]">
                  <div>
                    <p className="font-semibold">Enforce Two-Factor Authentication</p>
                    <p className="text-[11px] text-[#777B78]">Require 2FA policy flag for administrators and staff.</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={form.two_factor_enforced === 1}
                    aria-label="Toggle two-factor authentication policy"
                    onClick={() => updateField('two_factor_enforced', form.two_factor_enforced === 1 ? 0 : 1)}
                    className={`w-10 h-5 rounded-full p-0.5 shrink-0 cursor-pointer transition-colors ${
                      form.two_factor_enforced === 1 ? 'bg-[#84CC16]' : 'bg-[#D4D6D2] dark:bg-[#3A3D39]'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                        form.two_factor_enforced === 1 ? 'translate-x-5' : ''
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-4 p-3.5 rounded-xl border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]">
                  <div>
                    <p className="font-semibold">IP Access Restriction</p>
                    <p className="text-[11px] text-[#777B78]">Flag institutional admin logins for campus VPN restriction.</p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={form.ip_restriction_enabled === 1}
                    aria-label="Toggle IP access restriction policy"
                    onClick={() => updateField('ip_restriction_enabled', form.ip_restriction_enabled === 1 ? 0 : 1)}
                    className={`w-10 h-5 rounded-full p-0.5 shrink-0 cursor-pointer transition-colors ${
                      form.ip_restriction_enabled === 1 ? 'bg-[#84CC16]' : 'bg-[#D4D6D2] dark:bg-[#3A3D39]'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                        form.ip_restriction_enabled === 1 ? 'translate-x-5' : ''
                      }`}
                    />
                  </button>
                </div>

                <div className="p-3.5 rounded-xl border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">Session Timeout</p>
                    <p className="text-[11px] text-[#777B78]">Duration before inactive staff sessions require re-authentication.</p>
                  </div>
                  <select
                    aria-label="Session timeout duration"
                    value={form.session_timeout_days}
                    onChange={(e) => updateField('session_timeout_days', Number(e.target.value))}
                    className="px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-white dark:bg-[#171817] font-medium"
                  >
                    <option value={1}>1 day</option>
                    <option value={7}>7 days (Recommended)</option>
                    <option value={14}>14 days</option>
                    <option value={30}>30 days</option>
                    <option value={90}>90 days</option>
                  </select>
                </div>
              </div>

              <div className="pt-2 border-t border-[#E9EAE6] dark:border-[#2A2C29] flex items-center justify-between">
                <span className="text-[#777B78]">Database isolation: PostgreSQL Row-Level Security (RLS) active</span>
                <Button variant="secondary" size="sm" onClick={() => onNavigate('team')}>
                  Manage Roles & Audit Logs →
                </Button>
              </div>
            </Card>
          )}

          {/* Subscription & Usage Summary */}
          {(section === 'profile' || section === 'subscription') && (
            <Card className="p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold">Subscription & Usage Summary</h2>
                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                  {form.plan_tier}
                </span>
              </div>

              <div className="space-y-2.5 pt-1">
                <div>
                  <div className="flex justify-between mb-1 tabular-nums">
                    <span>AI Requests ({usage.total_requests} / {form.monthly_query_limit})</span>
                    <span className="font-semibold">{queryPct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-[#F4F5F1] dark:bg-[#202220] overflow-hidden">
                    <div className="h-full bg-[#171817] dark:bg-[#B7F357]" style={{ width: `${Math.max(4, queryPct)}%` }} />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between mb-1 tabular-nums">
                    <span>Knowledge Storage ({formatBytes(usage.storageUsedBytes)} / {formatBytes(form.storage_limit_bytes)})</span>
                    <span className="font-semibold">{storagePct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-[#F4F5F1] dark:bg-[#202220] overflow-hidden">
                    <div className="h-full bg-[#8B7CF6]" style={{ width: `${Math.max(4, storagePct)}%` }} />
                  </div>
                </div>

                <div className="flex justify-between pt-2 border-t border-[#E9EAE6] dark:border-[#2A2C29] tabular-nums">
                  <span className="text-[#777B78]">Estimated AI Usage Cost (non-invoice)</span>
                  <span className="font-mono font-semibold">{formatUsdEstimate(usage.estimated_cost_usd)}</span>
                </div>
                <div className="flex justify-between tabular-nums">
                  <span className="text-[#777B78]">Total Tokens Processed</span>
                  <span className="font-mono font-semibold">{usage.total_tokens.toLocaleString()}</span>
                </div>
                <div className="flex justify-between tabular-nums">
                  <span className="text-[#777B78]">Active & Invited Team Seats</span>
                  <span className="font-mono font-semibold">{usage.memberCount} / 50 seats</span>
                </div>
              </div>
              <p className="text-[11px] text-[#777B78] pt-2 border-t border-[#E9EAE6] dark:border-[#2A2C29]">
                Plan limits are managed server-side for security. Contact your platform administrator to adjust quotas.
              </p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
