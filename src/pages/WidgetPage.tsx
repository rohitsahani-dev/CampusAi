import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Check,
  Send,
  FileText,
  ThumbsUp,
  ThumbsDown,
  Share2,
  ExternalLink,
  ShieldCheck,
  ArrowLeft,
  Monitor,
  Smartphone,
  UserCheck,
} from 'lucide-react';
import { BrandLogo, Button, Card, Modal } from '../components/ui/Primitives';
import { EditorialImage, PageHeroBanner } from '../components/ui/EditorialImage';
import { InstitutionLogo } from '../components/ui/InstitutionAvatar';
import { apiRequest, streamSsePost } from '../services/api';
import type { AppRoute, Citation, Institution } from '../types';

interface PublicWidgetConfig {
  institutionName: string;
  slug: string;
  website: string;
  logoUrl?: string;
  assistantName: string;
  welcomeMessage: string;
  primaryColor: string;
  accentColor: string;
  secondaryColor: string;
  humanEscalation: boolean;
  enableCitations: boolean;
  position: string;
  suggestedQuestions: string[];
  academicYear: string;
  admissionStatus: string;
}

interface WidgetMessage {
  id: string;
  serverId?: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: Citation[];
  helpful?: boolean | null;
}

export function EmbeddedStudentWidget({
  slug,
  compactMobile = false,
}: {
  slug: string;
  compactMobile?: boolean;
}) {
  const [config, setConfig] = useState<PublicWidgetConfig | null>(null);
  const [messages, setMessages] = useState<WidgetMessage[]>([]);
  const [suggested, setSuggested] = useState<string[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [escalateOpen, setEscalateOpen] = useState(false);
  const [escName, setEscName] = useState('');
  const [escEmail, setEscEmail] = useState('');
  const [escPhone, setEscPhone] = useState('');
  const [escCourse, setEscCourse] = useState('BSc Computer Science');
  const [escDone, setEscDone] = useState('');
  const [escError, setEscError] = useState('');
  const [escSubmitting, setEscSubmitting] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setConfig(null);
    setMessages([]);
    setConversationId(null);
    setError('');
    apiRequest<{ widget: PublicWidgetConfig }>(`/public/widget/${encodeURIComponent(slug)}`)
      .then((res) => {
        setConfig(res.widget);
        setSuggested(res.widget.suggestedQuestions || []);
      })
      .catch(() => setError('Unable to load institution widget configuration.'));
  }, [slug]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const sendQuestion = async (textOverride?: string) => {
    const q = (textOverride ?? input).trim();
    if (!q || sending) return;
    setError('');
    setSending(true);
    if (!textOverride) setInput('');

    const userId = `u_${Date.now()}`;
    const botTempId = `a_tmp_${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      { id: userId, role: 'user', content: q },
      { id: botTempId, role: 'assistant', content: '' },
    ]);

    let receivedDelta = false;
    try {
      const res = await streamSsePost<{
        conversationId: string;
        assistantMessageId?: string;
        answer: string;
        citations: Citation[];
        suggestedFollowups: string[];
        needsHumanEscalation: boolean;
      }>(
        `/public/widget/${encodeURIComponent(slug)}/chat/stream`,
        { message: q, conversationId },
        {
          onDelta: (delta) => {
            receivedDelta = true;
            setMessages((prev) =>
              prev.map((m) => (m.id === botTempId ? { ...m, content: m.content + delta } : m))
            );
          },
        }
      );

      setConversationId(res.conversationId);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === botTempId
            ? {
                id: res.assistantMessageId || `a_${Date.now()}`,
                serverId: res.assistantMessageId,
                role: 'assistant',
                content: res.answer,
                citations: res.citations,
                helpful: null,
              }
            : m
        )
      );
      if (res.suggestedFollowups?.length) {
        setSuggested(res.suggestedFollowups);
      }
    } catch (streamErr) {
      const status = (streamErr as { status?: number })?.status;
      if (!receivedDelta && status !== 429 && status !== 403 && status !== 400) {
        try {
          const res = await apiRequest<{
            conversationId: string;
            assistantMessageId?: string;
            answer: string;
            citations: Citation[];
            suggestedFollowups: string[];
            needsHumanEscalation: boolean;
          }>(`/public/widget/${encodeURIComponent(slug)}/chat`, {
            method: 'POST',
            body: JSON.stringify({ message: q, conversationId }),
          });

          setConversationId(res.conversationId);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === botTempId
                ? {
                    id: res.assistantMessageId || `a_${Date.now()}`,
                    serverId: res.assistantMessageId,
                    role: 'assistant',
                    content: res.answer,
                    citations: res.citations,
                    helpful: null,
                  }
                : m
            )
          );
          if (res.suggestedFollowups?.length) {
            setSuggested(res.suggestedFollowups);
          }
          return;
        } catch (fallbackErr) {
          setMessages((prev) => prev.filter((m) => m.id !== userId && m.id !== botTempId));
          if (!textOverride) setInput(q);
          setError(fallbackErr instanceof Error ? fallbackErr.message : 'Unable to get an answer right now.');
          return;
        }
      }
      setMessages((prev) => prev.filter((m) => m.id !== userId && m.id !== botTempId));
      if (!textOverride) setInput(q);
      setError(streamErr instanceof Error ? streamErr.message : 'Unable to get an answer right now.');
    } finally {
      setSending(false);
    }
  };

  const handleWidgetFeedback = async (msg: WidgetMessage, helpful: boolean) => {
    const prevVal = msg.helpful ?? null;
    setMessages((prev) => prev.map((x) => (x.id === msg.id ? { ...x, helpful } : x)));
    if (!msg.serverId) return;
    try {
      await apiRequest(`/public/widget/${encodeURIComponent(slug)}/messages/${encodeURIComponent(msg.serverId)}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ helpful }),
      });
    } catch {
      setMessages((prev) => prev.map((x) => (x.id === msg.id ? { ...x, helpful: prevVal } : x)));
      setError('Unable to save feedback right now.');
    }
  };

  const handleEscalateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEscError('');
    setEscSubmitting(true);
    try {
      const lastQuestion = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
      const res = await apiRequest<{ message: string }>(`/public/widget/${encodeURIComponent(slug)}/escalate`, {
        method: 'POST',
        body: JSON.stringify({
          studentName: escName,
          email: escEmail,
          phone: escPhone,
          courseInterest: escCourse,
          question: lastQuestion,
          conversationId,
        }),
      });
      setEscDone(res.message);
      setEscName('');
      setEscEmail('');
      setEscPhone('');
    } catch (err) {
      setEscError(err instanceof Error ? err.message : 'Unable to submit your request. Please try again.');
    } finally {
      setEscSubmitting(false);
    }
  };

  if (!config) {
    return (
      <div className="p-6 text-center text-xs text-[#777B78]">
        {error || 'Loading Campus Assistant...'}
      </div>
    );
  }

  return (
    <div
      className={`bg-white dark:bg-[#131517] border border-[#E3E6E1] dark:border-[#262A2D] rounded-2xl shadow-xl overflow-hidden flex flex-col ${
        compactMobile ? 'w-[340px] max-w-full h-[540px]' : 'w-full max-w-[440px] h-[560px]'
      }`}
    >
      {/* Widget Header */}
      <div className="px-4 py-3 border-b border-[#E3E6E1] dark:border-[#262A2D] flex items-center justify-between gap-2 bg-white dark:bg-[#131517]">
        <div className="flex items-center gap-2.5 min-w-0">
          {config.logoUrl ? (
            <InstitutionLogo src={config.logoUrl} name={config.institutionName} size="md" />
          ) : (
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center text-xs font-bold shrink-0"
              style={{ backgroundColor: config.primaryColor, color: config.accentColor }}
            >
              {config.institutionName.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#141615] dark:text-[#F3F4F2] truncate">{config.assistantName}</p>
            <p className="text-[11px] text-emerald-700 dark:text-emerald-400 truncate">
              Online · Answers from college documents
            </p>
          </div>
        </div>
        {config.humanEscalation && (
          <button
            type="button"
            onClick={() => {
              setEscDone('');
              setEscalateOpen(true);
            }}
            className="px-2.5 py-1 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] text-[11px] font-medium hover:bg-[#FAFAF8] dark:hover:bg-[#202220] whitespace-nowrap cursor-pointer"
          >
            Talk to Staff
          </button>
        )}
      </div>

      {/* Chat Stream */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#FAFAF8] dark:bg-[#0F100F]">
        <div className="p-3 rounded-xl bg-white dark:bg-[#171817] border border-[#E9EAE6] dark:border-[#2A2C29] text-xs leading-relaxed">
          <p>{config.welcomeMessage}</p>
          <p className="text-[11px] text-[#777B78] mt-1.5">
            AI-powered assistance · Verified institutional documents ({config.academicYear})
          </p>
        </div>

        {messages.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="flex justify-end">
              <div
                className="max-w-[82%] px-3.5 py-2 rounded-2xl rounded-tr-sm text-xs font-medium text-white"
                style={{ backgroundColor: config.primaryColor }}
              >
                {m.content}
              </div>
            </div>
          ) : (
            <div key={m.id} className="space-y-1.5">
              <div className="p-3.5 rounded-2xl rounded-tl-sm bg-white dark:bg-[#171817] border border-[#E9EAE6] dark:border-[#2A2C29] text-xs leading-relaxed whitespace-pre-wrap space-y-2">
                {m.content ? (
                  <p>{m.content}</p>
                ) : (
                  <p className="text-[11px] text-[#777B78]">Searching {config.institutionName} documents...</p>
                )}
                {config.enableCitations && m.citations && m.citations.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-2 border-t border-[#E9EAE6] dark:border-[#2A2C29]">
                    {m.citations.map((c, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FAFAF8] dark:bg-[#202220] border border-[#E9EAE6] dark:border-[#2A2C29] text-[10px] font-medium"
                      >
                        <FileText className="w-2.5 h-2.5 text-red-500" />
                        {c.sourceTitle || c.source_title} (Page {c.pageNumber || c.page_number || 1})
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between px-1 text-[11px] text-[#777B78]">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(m.content)
                        .then(() => {
                          setCopiedId(m.id);
                          setTimeout(() => setCopiedId(null), 1500);
                        })
                        .catch(() => setError('Unable to copy text from browser.'));
                    }}
                    className="inline-flex items-center gap-1 hover:text-[#171817] cursor-pointer"
                  >
                    {copiedId === m.id ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    {copiedId === m.id ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEscDone('');
                      setEscError('');
                      setEscalateOpen(true);
                    }}
                    className="inline-flex items-center gap-1 hover:text-[#171817] cursor-pointer"
                  >
                    <Share2 className="w-3 h-3" /> Advisor
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <span>Helpful?</span>
                  <button
                    type="button"
                    aria-label="Yes helpful"
                    onClick={() => handleWidgetFeedback(m, true)}
                    className={`cursor-pointer ${m.helpful === true ? 'text-emerald-600 font-semibold' : ''}`}
                  >
                    <ThumbsUp className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    aria-label="Not helpful"
                    onClick={() => handleWidgetFeedback(m, false)}
                    className={`cursor-pointer ${m.helpful === false ? 'text-red-600 font-semibold' : ''}`}
                  >
                    <ThumbsDown className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>
          )
        )}

        <div />
        {error && (
          <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-[11px] text-red-700">
            {error}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Suggested Questions + Composer */}
      <div className="p-3 border-t border-[#E9EAE6] dark:border-[#2A2C29] bg-white dark:bg-[#171817] space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {suggested.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => sendQuestion(q)}
              disabled={sending}
              className="px-2.5 py-1 rounded-full border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220] text-[11px] whitespace-nowrap shrink-0 hover:border-[#84CC16] cursor-pointer"
            >
              {q}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuestion();
          }}
          className="flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask anything about the college..."
            className="flex-1 px-3 py-2 text-xs rounded-xl border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Send student question"
            style={{ backgroundColor: config.accentColor }}
            className="p-2 rounded-xl text-[#171817] disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
        <p className="text-[10px] text-center text-[#777B78]">
          {config.assistantName} cites verified documents. Confirm deadlines with Admissions.
        </p>
      </div>

      {/* Human Escalation Modal */}
      <Modal
        open={escalateOpen}
        onClose={() => setEscalateOpen(false)}
        title={`Connect with ${config.institutionName} Admissions`}
      >
        {escDone ? (
          <div className="space-y-3 text-xs">
            <p className="p-3 rounded-lg bg-[#EEFBD7] text-[#3F6212] font-medium">{escDone}</p>
            <Button variant="primary" onClick={() => setEscalateOpen(false)} className="w-full">
              Back to Chat
            </Button>
          </div>
        ) : (
          <form onSubmit={handleEscalateSubmit} className="space-y-3 text-xs">
            {escError && (
              <p className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700">{escError}</p>
            )}
            <div>
              <label className="block font-medium mb-1">Your Name *</label>
              <input type="text" required value={escName} onChange={(e) => setEscName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29]" />
            </div>
            <div>
              <label className="block font-medium mb-1">Email Address *</label>
              <input type="email" required value={escEmail} onChange={(e) => setEscEmail(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29]" />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-medium mb-1">Phone</label>
                <input type="text" value={escPhone} onChange={(e) => setEscPhone(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29]" />
              </div>
              <div>
                <label className="block font-medium mb-1">Program of Interest</label>
                <input type="text" value={escCourse} onChange={(e) => setEscCourse(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29]" />
              </div>
            </div>
            <Button type="submit" variant="lime" className="w-full" disabled={escSubmitting}>
              <UserCheck className="w-4 h-4" /> {escSubmitting ? 'Submitting...' : 'Request Admissions Follow-Up'}
            </Button>
          </form>
        )}
      </Modal>
    </div>
  );
}

export function WidgetStudioPage({
  institution,
  onInstitutionUpdated,
  onNavigate,
}: {
  institution: Institution;
  onInstitutionUpdated: (inst: Institution) => void;
  onNavigate: (route: AppRoute) => void;
}) {
  const [allowedDomains, setAllowedDomains] = useState(() => {
    try {
      return (JSON.parse(institution.allowed_domains || '["localhost"]') as string[]).join(', ');
    } catch {
      return 'localhost';
    }
  });
  const [position, setPosition] = useState(institution.widget_position || 'bottom-right');
  const [suggestedText, setSuggestedText] = useState(() => {
    try {
      return (JSON.parse(institution.widget_suggested_questions || '[]') as string[]).join('\n');
    } catch {
      return 'What courses are available?\nHow much are tuition fees?\nAre scholarships available?';
    }
  });
  const [previewMode, setPreviewMode] = useState<'desktop' | 'mobile'>('desktop');
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState('');
  const [verifyTone, setVerifyTone] = useState<'ok' | 'err'>('ok');

  useEffect(() => {
    try {
      setAllowedDomains((JSON.parse(institution.allowed_domains || '["localhost"]') as string[]).join(', '));
    } catch {
      setAllowedDomains('localhost');
    }
    setPosition(institution.widget_position || 'bottom-right');
    try {
      setSuggestedText((JSON.parse(institution.widget_suggested_questions || '[]') as string[]).join('\n'));
    } catch {
      setSuggestedText('What courses are available?\nHow much are tuition fees?\nAre scholarships available?');
    }
    setVerifyResult('');
  }, [institution.id]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://your-campus-ai-app.run.app';
  const embedSnippet = `<script src="${origin}/widget-embed.js" data-institution="${institution.slug}" data-position="${position}" async></script>\n<!-- Or iframe embed -->\n<iframe src="${origin}/?widget=${institution.slug}" style="position:fixed;bottom:20px;right:20px;width:400px;height:580px;border:0;z-index:9999;" title="${institution.assistant_name}"></iframe>`;

  const handleSaveWidgetConfig = async () => {
    setSaving(true);
    setVerifyResult('');
    try {
      const domainArr = allowedDomains
        .split(',')
        .map((d) => d.trim())
        .filter(Boolean);
      const qArr = suggestedText
        .split('\n')
        .map((q) => q.trim())
        .filter(Boolean);
      const res = await apiRequest<{ institution: Institution }>('/institutions/current', {
        method: 'PATCH',
        body: JSON.stringify({
          allowed_domains: domainArr,
          widget_position: position,
          widget_suggested_questions: qArr,
        }),
      });
      onInstitutionUpdated(res.institution);
      setVerifyTone('ok');
      setVerifyResult('Widget settings saved.');
    } catch (err) {
      setVerifyTone('err');
      setVerifyResult(err instanceof Error ? err.message : 'Unable to save widget configuration.');
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyInstallation = async () => {
    setVerifying(true);
    setVerifyResult('');
    try {
      const res = await apiRequest<{ verified: boolean; domainAllowed: boolean; publicEndpoint: string }>(
        `/public/widget/${encodeURIComponent(institution.slug)}/verify`,
        {
          method: 'POST',
          body: JSON.stringify({ domain: window.location.hostname }),
        }
      );
      setVerifyTone(res.domainAllowed ? 'ok' : 'err');
      setVerifyResult(
        res.domainAllowed
          ? `Verified active on ${window.location.hostname} (${res.publicEndpoint}).`
          : `Widget reachable, but ${window.location.hostname} is not yet in Allowed Domains.`
      );
    } catch (err) {
      setVerifyTone('err');
      setVerifyResult(err instanceof Error ? err.message : 'Unable to verify widget installation.');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeroBanner
        imageSrc="/src/assets/images/student_counseling_session_1798605517052.jpg"
        imageAlt="Admissions advisor guiding a prospective university student"
        imageClassName="object-[50%_35%]"
        breadcrumb="Dashboard / Public Widget & Installation"
        title="Widget Installation & Preview"
        subtitle={`Customize your public student assistant, verify allowed domains, and embed it on ${institution.name}’s site.`}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => onNavigate('public-widget')}>
              <ExternalLink className="w-3.5 h-3.5" /> Open Full Campus Preview
            </Button>
            <Button variant="lime" size="sm" onClick={handleSaveWidgetConfig} disabled={saving}>
              {saving ? 'Saving...' : 'Save Widget Config'}
            </Button>
          </>
        }
      />

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Left: Configuration & Snippet */}
        <div className="lg:col-span-6 space-y-4">
          <Card className="p-5 space-y-3.5 text-xs">
            <h2 className="font-display text-sm font-bold">Behavior & Domain Security</h2>
            <div>
              <label className="block font-medium mb-1">Allowed Domains (comma-separated)</label>
              <input
                type="text"
                value={allowedDomains}
                onChange={(e) => setAllowedDomains(e.target.value)}
                placeholder="bic.edu.np, localhost"
                className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Launcher Position</label>
              <select
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
              >
                <option value="bottom-right">Bottom Right (Recommended)</option>
                <option value="bottom-left">Bottom Left</option>
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Suggested Student Prompts (one per line)</label>
              <textarea
                rows={4}
                value={suggestedText}
                onChange={(e) => setSuggestedText(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
              />
            </div>
          </Card>

          <Card className="p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold">Installation Snippet</h2>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  navigator.clipboard?.writeText(embedSnippet)
                    .then(() => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1800);
                    })
                    .catch(() => {
                      setVerifyTone('err');
                      setVerifyResult('Could not copy snippet automatically. Select and copy it manually.');
                    });
                }}
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy Snippet'}
              </Button>
            </div>
            <pre className="p-3 rounded-xl bg-[#171817] text-[#B7F357] font-mono text-[11px] overflow-x-auto leading-relaxed">
              {embedSnippet}
            </pre>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <Button variant="primary" size="sm" onClick={handleVerifyInstallation} disabled={verifying}>
                <ShieldCheck className="w-3.5 h-3.5" /> {verifying ? 'Verifying...' : 'Verify Installation'}
              </Button>
              {verifyResult && (
                <span className={`text-[11px] ${verifyTone === 'ok' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
                  {verifyResult}
                </span>
              )}
            </div>
          </Card>
        </div>

        {/* Right: Interactive Live Widget Preview */}
        <Card className="lg:col-span-6 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold">Interactive Live Widget Preview</h2>
            <div className="flex gap-1 p-1 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]">
              <button
                type="button"
                onClick={() => setPreviewMode('desktop')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs cursor-pointer ${
                  previewMode === 'desktop' ? 'bg-white dark:bg-[#171817] font-semibold shadow-xs' : 'text-[#777B78]'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" /> Desktop
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('mobile')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs cursor-pointer ${
                  previewMode === 'mobile' ? 'bg-white dark:bg-[#171817] font-semibold shadow-xs' : 'text-[#777B78]'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" /> Mobile
              </button>
            </div>
          </div>

          <div className="flex justify-center py-2">
            <EmbeddedStudentWidget slug={institution.slug} compactMobile={previewMode === 'mobile'} />
          </div>
        </Card>
      </div>
    </div>
  );
}

export function PublicWidgetPage({
  slug,
  onNavigate,
  isAuthenticated,
}: {
  slug: string;
  onNavigate: (route: AppRoute) => void;
  isAuthenticated: boolean;
}) {
  const [info, setInfo] = useState<PublicWidgetConfig | null>(null);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    setInfo(null);
    setLoadError('');
    apiRequest<{ widget: PublicWidgetConfig }>(`/public/widget/${encodeURIComponent(slug)}`)
      .then((res) => setInfo(res.widget))
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'Institution widget not found.'));
  }, [slug]);

  return (
    <div className="min-h-screen bg-[#F7F8F6] dark:bg-[#0B0C0D] text-[#141615] dark:text-[#F3F4F2]">
      <header className="border-b border-[#E3E6E1] dark:border-[#262A2D] bg-white dark:bg-[#131517]">
        <div className="max-w-[1200px] mx-auto px-5 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onNavigate(isAuthenticated ? 'widget-studio' : 'landing')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#626764] dark:text-[#98A09C] hover:text-[#141615] dark:hover:text-[#F3F4F2] cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {isAuthenticated ? 'Back to Studio' : 'CAMPUS AI Home'}
            </button>
            <span className="text-[#E3E6E1] dark:text-[#262A2D]">|</span>
            <div className="flex items-center gap-2 min-w-0">
              {info?.logoUrl && (
                <InstitutionLogo src={info.logoUrl} name={info.institutionName} size="xs" />
              )}
              <span className="font-display text-sm font-bold truncate">{info?.institutionName || 'Institution Portal'}</span>
            </div>
          </div>
          <BrandLogo compact />
        </div>
      </header>

      {loadError ? (
        <main className="max-w-lg mx-auto px-5 py-20 text-center space-y-4">
          <Card className="p-8 space-y-4">
            <h1 className="font-display text-xl font-bold">Widget Not Found</h1>
            <p className="text-sm text-[#777B78]">{loadError}</p>
            <Button variant="lime" onClick={() => onNavigate(isAuthenticated ? 'widget-studio' : 'landing')}>
              {isAuthenticated ? 'Return to Widget Studio' : 'Back to Home'}
            </Button>
          </Card>
        </main>
      ) : (
        <main className="max-w-[1200px] mx-auto px-5 py-10 grid lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-6 space-y-5">
            <div className="space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#4D7C0F] dark:text-[#B7F357]">
                {info?.admissionStatus || 'Admissions Open'} · {info?.academicYear || '2026 / 2027'}
              </p>
              <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight leading-[1.08] text-balance">
                Your Future Starts Here.
              </h1>
              <p className="text-sm sm:text-base text-[#626764] dark:text-[#98A09C] max-w-lg leading-relaxed">
                Explore accredited technology and business programs at {info?.institutionName || 'our college'}. Ask our Campus Assistant for instant answers from verified admissions documents.
              </p>
            </div>

            <div className="group rounded-2xl overflow-hidden border border-[#E3E6E1] dark:border-[#262A2D] bg-[#131517]">
              <EditorialImage
                src="/src/assets/images/campus_courtyard_life_1798605519617.jpg"
                alt="Illustrative university campus courtyard with students walking together"
                priority
                className="aspect-[16/9] w-full"
                imgClassName="group-hover:scale-[1.02]"
                caption="Illustrative campus scene"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <Card className="p-4">
                <p className="font-semibold mb-1">Verified Institutional Answers</p>
                <p className="text-[#626764] dark:text-[#98A09C]">Every response links directly to official admission and fee documents.</p>
              </Card>
              <Card className="p-4">
                <p className="font-semibold mb-1">Direct Advisor Escalation</p>
                <p className="text-[#626764] dark:text-[#98A09C]">Need personal guidance? Connect with an admissions counselor anytime.</p>
              </Card>
            </div>
          </div>

          <div className="lg:col-span-6 flex justify-center lg:justify-end">
            <EmbeddedStudentWidget slug={slug} />
          </div>
        </main>
      )}
    </div>
  );
}
