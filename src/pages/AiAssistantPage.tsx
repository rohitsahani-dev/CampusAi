import React, { useEffect, useRef, useState } from 'react';
import {
  Search,
  Sparkles,
  Send,
  FileText,
  ThumbsUp,
  ThumbsDown,
  UploadCloud,
  Calendar,
  BarChart3,
  Plus,
  AlertCircle,
  ExternalLink,
  MessageCircle,
  CheckCircle2,
  Archive,
  ArchiveRestore,
  Pencil,
  Trash2,
} from 'lucide-react';
import { Button, Card, Modal } from '../components/ui/Primitives';
import { EditorialImage } from '../components/ui/EditorialImage';
import { apiRequest, streamSsePost } from '../services/api';
import type { AppRoute, ChatMessage, Citation, Conversation, Institution } from '../types';
import { formatRelativeTime } from '../utils/format';

export function AiAssistantPage({
  institution,
  initialConversationId,
  onNavigate,
  onInspectDocument,
}: {
  institution: Institution;
  initialConversationId?: string | null;
  onNavigate: (route: AppRoute) => void;
  onInspectDocument: (docId: string) => void;
}) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [statusTab, setStatusTab] = useState<'All' | 'Active' | 'Archived'>('All');
  const [convSearch, setConvSearch] = useState('');
  const [activeConvId, setActiveConvId] = useState<string | null>(initialConversationId || null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [suggestedFollowups, setSuggestedFollowups] = useState<string[]>([
    'Can you tell me about the tuition fee?',
    'What is the application process?',
    'Is hostel facility available?',
  ]);
  const [rightTab, setRightTab] = useState<'Context' | 'Sources'>('Context');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [speedMode, setSpeedMode] = useState<'fast' | 'balanced' | 'deep'>('fast');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [escalateDone, setEscalateDone] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const [renameTarget, setRenameTarget] = useState<Conversation | null>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Conversation | null>(null);
  const [mutatingConv, setMutatingConv] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setNotice({ type, text });
    if (type === 'ok') {
      setTimeout(() => setNotice((curr) => (curr?.text === text ? null : curr)), 3500);
    }
  };

  const loadConversations = async () => {
    try {
      const qs = new URLSearchParams({ status: statusTab, search: convSearch });
      const res = await apiRequest<{ conversations: Conversation[] }>(`/ai/conversations?${qs.toString()}`);
      setConversations(res.conversations);
      if (res.conversations.length > 0 && (!activeConvId || !res.conversations.some((c) => c.id === activeConvId))) {
        setActiveConvId(res.conversations[0].id);
      } else if (res.conversations.length === 0) {
        setActiveConvId(null);
      }
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Unable to load conversations.');
    }
  };

  useEffect(() => {
    loadConversations();
  }, [institution.id, statusTab, convSearch]);

  useEffect(() => {
    if (initialConversationId) {
      setActiveConvId(initialConversationId);
    }
  }, [initialConversationId]);

  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      setEscalateDone(false);
      return;
    }
    setEscalateDone(false);
    apiRequest<{ conversation: Conversation; messages: ChatMessage[] }>(`/ai/conversations/${activeConvId}`)
      .then((res) => {
        setMessages(res.messages);
        if (res.conversation.escalated) setEscalateDone(true);
      })
      .catch((err) => {
        setMessages([]);
        showNotice('err', err instanceof Error ? err.message : 'Unable to load conversation messages.');
      });
  }, [activeConvId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const handleNewChat = async () => {
    setError('');
    try {
      const res = await apiRequest<{ conversation: Conversation }>('/ai/conversations', {
        method: 'POST',
        body: JSON.stringify({ title: 'New Campus Inquiry' }),
      });
      setStatusTab('All');
      setConversations((prev) => [res.conversation, ...prev]);
      setActiveConvId(res.conversation.id);
      setMessages([]);
      setEscalateDone(false);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Unable to create conversation.');
    }
  };

  const sendMessage = async (textToSend?: string) => {
    const clean = (textToSend ?? input).trim();
    if (!clean || sending) return;

    setError('');
    setSending(true);
    if (!textToSend) setInput('');

    const tempUserId = `temp_u_${Date.now()}`;
    const tempBotId = `temp_a_${Date.now()}`;
    const tempUserMsg: ChatMessage = {
      id: tempUserId,
      role: 'user',
      content: clean,
      created_at: new Date().toISOString(),
    };
    const tempBotMsg: ChatMessage = {
      id: tempBotId,
      role: 'assistant',
      content: '',
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUserMsg, tempBotMsg]);

    let receivedAnyDelta = false;
    try {
      const done = await streamSsePost<{
        conversationId: string;
        userMessage: ChatMessage;
        assistantMessage: ChatMessage;
        suggestedFollowups: string[];
        needsHumanEscalation: boolean;
        modelUsed?: string;
        ttftMs?: number;
        latencyMs?: number;
      }>(
        '/ai/chat/stream',
        { conversationId: activeConvId, message: clean, speedMode },
        {
          onMeta: (meta) => {
            if (typeof meta.modelUsed === 'string') {
              setMessages((prev) =>
                prev.map((m) => (m.id === tempBotId ? { ...m, modelUsed: String(meta.modelUsed) } : m))
              );
            }
          },
          onDelta: (delta) => {
            receivedAnyDelta = true;
            setMessages((prev) =>
              prev.map((m) => (m.id === tempBotId ? { ...m, content: m.content + delta } : m))
            );
          },
        }
      );

      setActiveConvId(done.conversationId);
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== tempUserId && m.id !== tempBotId),
        done.userMessage,
        {
          ...done.assistantMessage,
          modelUsed: done.modelUsed ?? done.assistantMessage.modelUsed,
          ttftMs: done.ttftMs ?? done.assistantMessage.ttftMs,
          latencyMs: done.latencyMs ?? done.assistantMessage.latencyMs,
        },
      ]);
      if (done.suggestedFollowups?.length) {
        setSuggestedFollowups(done.suggestedFollowups);
      }
      loadConversations();
    } catch (streamErr) {
      // Fall back to standard JSON endpoint only if the stream failed before any text arrived and wasn't a 429/403
      const status = (streamErr as { status?: number })?.status;
      if (!receivedAnyDelta && status !== 429 && status !== 403 && status !== 400) {
        try {
          const res = await apiRequest<{
            conversationId: string;
            userMessage: ChatMessage;
            assistantMessage: ChatMessage;
            suggestedFollowups: string[];
            needsHumanEscalation: boolean;
            modelUsed?: string;
            latencyMs?: number;
          }>('/ai/chat', {
            method: 'POST',
            body: JSON.stringify({ conversationId: activeConvId, message: clean, speedMode }),
          });
          setActiveConvId(res.conversationId);
          setMessages((prev) => [
            ...prev.filter((m) => m.id !== tempUserId && m.id !== tempBotId),
            res.userMessage,
            { ...res.assistantMessage, modelUsed: res.modelUsed, latencyMs: res.latencyMs },
          ]);
          if (res.suggestedFollowups?.length) {
            setSuggestedFollowups(res.suggestedFollowups);
          }
          loadConversations();
          return;
        } catch (fallbackErr) {
          setMessages((prev) => prev.filter((m) => m.id !== tempUserId && m.id !== tempBotId));
          if (!textToSend) setInput(clean);
          setError(fallbackErr instanceof Error ? fallbackErr.message : 'Unable to reach AI Assistant.');
          return;
        }
      }
      setMessages((prev) => prev.filter((m) => m.id !== tempUserId && m.id !== tempBotId));
      if (!textToSend) setInput(clean);
      setError(streamErr instanceof Error ? streamErr.message : 'Unable to reach AI Assistant.');
    } finally {
      setSending(false);
    }
  };

  const handleFeedback = async (msgId: string, helpful: boolean) => {
    try {
      await apiRequest(`/ai/messages/${msgId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ helpful }),
      });
      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, helpful: helpful ? 1 : 0 } : m)));
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Unable to save feedback.');
    }
  };

  const handleEscalate = async () => {
    if (!activeConvId || escalating) return;
    setEscalating(true);
    try {
      await apiRequest(`/ai/conversations/${activeConvId}/escalate`, { method: 'POST' });
      setEscalateDone(true);
      showNotice('ok', 'Conversation escalated to admissions staff.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Unable to escalate conversation.');
    } finally {
      setEscalating(false);
    }
  };

  const handleToggleArchive = async (conv: Conversation) => {
    const nextStatus = conv.status === 'Archived' ? 'Active' : 'Archived';
    setMutatingConv(true);
    try {
      const res = await apiRequest<{ conversation: Conversation }>(`/ai/conversations/${conv.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      setConversations((prev) => prev.map((c) => (c.id === conv.id ? { ...c, ...res.conversation } : c)));
      showNotice('ok', nextStatus === 'Archived' ? 'Conversation archived.' : 'Conversation restored.');
      loadConversations();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Unable to update conversation status.');
    } finally {
      setMutatingConv(false);
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameTitle.trim()) return;
    setMutatingConv(true);
    try {
      const res = await apiRequest<{ conversation: Conversation }>(`/ai/conversations/${renameTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: renameTitle.trim() }),
      });
      setConversations((prev) =>
        prev.map((c) => (c.id === renameTarget.id ? { ...c, title: res.conversation.title } : c))
      );
      setRenameTarget(null);
      setRenameTitle('');
      showNotice('ok', 'Conversation renamed.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Unable to rename conversation.');
    } finally {
      setMutatingConv(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setMutatingConv(true);
    try {
      await apiRequest(`/ai/conversations/${deleteTarget.id}`, { method: 'DELETE' });
      const deletedId = deleteTarget.id;
      setConversations((prev) => {
        const remaining = prev.filter((c) => c.id !== deletedId);
        if (activeConvId === deletedId) {
          setActiveConvId(remaining[0]?.id || null);
        }
        return remaining;
      });
      setDeleteTarget(null);
      showNotice('ok', 'Conversation deleted.');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Unable to delete conversation.');
    } finally {
      setMutatingConv(false);
    }
  };

  const activeConversation = conversations.find((c) => c.id === activeConvId) || null;

  // Collect unique citations from current conversation
  const allCitations: Citation[] = [];
  const seenSources = new Set<string>();
  for (const m of messages) {
    for (const c of m.citations || []) {
      const sid = c.sourceId || c.source_id || '';
      if (sid && !seenSources.has(sid)) {
        seenSources.add(sid);
        allCitations.push(c);
      }
    }
  }

  return (
    <div className="grid lg:grid-cols-12 gap-4 lg:h-[calc(100vh-110px)] lg:min-h-[600px]">
      {/* Left Pane: Conversations */}
      <Card className="lg:col-span-3 flex flex-col overflow-hidden max-h-[280px] lg:max-h-none">
        <div className="p-4 border-b border-[#E9EAE6] dark:border-[#2A2C29] space-y-3">
          <div className="flex items-center justify-between">
            <h1 className="font-display text-base font-bold">Conversations</h1>
            <button
              type="button"
              onClick={handleNewChat}
              aria-label="Start new conversation"
              className="p-1.5 rounded-lg bg-[#EEFBD7] dark:bg-[#263315] text-[#171817] dark:text-[#B7F357] hover:opacity-90 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#777B78] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={convSearch}
              onChange={(e) => setConvSearch(e.target.value)}
              placeholder="Search conversations..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
            />
          </div>
          <div className="flex gap-1 text-xs">
            {(['All', 'Active', 'Archived'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusTab(tab)}
                className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                  statusTab === tab
                    ? 'bg-[#EEFBD7] dark:bg-[#263315] text-[#171817] dark:text-[#F5F6F3] font-semibold'
                    : 'text-[#777B78]'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {conversations.length === 0 ? (
            <div className="px-3 py-8 text-center space-y-2">
              <p className="text-xs font-medium text-[#777B78]">
                {convSearch.trim()
                  ? 'No conversations match your search.'
                  : statusTab === 'Archived'
                  ? 'No archived conversations yet.'
                  : 'No conversations yet.'}
              </p>
              {statusTab !== 'Archived' && !convSearch.trim() && (
                <Button variant="secondary" size="sm" onClick={handleNewChat}>
                  <Plus className="w-3.5 h-3.5" /> New Conversation
                </Button>
              )}
            </div>
          ) : (
            conversations.map((conv) => {
              const active = conv.id === activeConvId;
              return (
                <div
                  key={conv.id}
                  onClick={() => setActiveConvId(conv.id)}
                  className={`group w-full p-2.5 rounded-xl text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#EEFBD7]/70 dark:bg-[#263315]/70'
                      : 'hover:bg-[#FAFAF8] dark:hover:bg-[#202220]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold truncate">{conv.title}</p>
                    <span className="text-[10px] text-[#777B78] shrink-0 group-hover:hidden">
                      {formatRelativeTime(conv.updated_at)}
                    </span>
                    <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        aria-label={`Rename ${conv.title}`}
                        title="Rename"
                        onClick={(e) => {
                          e.stopPropagation();
                          setRenameTarget(conv);
                          setRenameTitle(conv.title);
                        }}
                        className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3] cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`${conv.status === 'Archived' ? 'Restore' : 'Archive'} ${conv.title}`}
                        title={conv.status === 'Archived' ? 'Restore' : 'Archive'}
                        disabled={mutatingConv}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleArchive(conv);
                        }}
                        className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3] cursor-pointer"
                      >
                        {conv.status === 'Archived' ? (
                          <ArchiveRestore className="w-3 h-3" />
                        ) : (
                          <Archive className="w-3 h-3" />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${conv.title}`}
                        title="Delete"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteTarget(conv);
                        }}
                        className="p-1 rounded hover:bg-red-50 dark:hover:bg-red-950/30 text-[#777B78] hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] text-[#777B78] truncate mt-0.5">
                    {conv.last_message || conv.channel}
                  </p>
                </div>
              );
            })
          )}
        </div>
      </Card>

      {/* Center Pane: Grounded AI Chat */}
      <Card className="lg:col-span-6 flex flex-col overflow-hidden min-h-[480px] lg:min-h-0">
        <div className="px-5 py-3.5 border-b border-[#E9EAE6] dark:border-[#2A2C29] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#B7F357] text-[#171817] flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold truncate">
                {activeConversation ? activeConversation.title : institution.assistant_name}
              </h2>
              <p className="text-[11px] text-[#777B78] truncate">
                Ask anything grounded in {institution.name} documents
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {activeConversation && (
              <>
                <button
                  type="button"
                  aria-label="Rename active conversation"
                  title="Rename conversation"
                  onClick={() => {
                    setRenameTarget(activeConversation);
                    setRenameTitle(activeConversation.title);
                  }}
                  className="p-1.5 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] hover:bg-[#FAFAF8] dark:hover:bg-[#202220] text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3] cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  aria-label={activeConversation.status === 'Archived' ? 'Restore active conversation' : 'Archive active conversation'}
                  title={activeConversation.status === 'Archived' ? 'Restore conversation' : 'Archive conversation'}
                  disabled={mutatingConv}
                  onClick={() => handleToggleArchive(activeConversation)}
                  className="p-1.5 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] hover:bg-[#FAFAF8] dark:hover:bg-[#202220] text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3] cursor-pointer"
                >
                  {activeConversation.status === 'Archived' ? (
                    <ArchiveRestore className="w-3.5 h-3.5" />
                  ) : (
                    <Archive className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  aria-label="Delete active conversation"
                  title="Delete conversation"
                  onClick={() => setDeleteTarget(activeConversation)}
                  className="p-1.5 rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] hover:bg-red-50 dark:hover:bg-red-950/30 text-[#777B78] hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
            <div className="inline-flex items-center p-0.5 rounded-lg bg-[#FAFAF8] dark:bg-[#202220] border border-[#E9EAE6] dark:border-[#2A2C29] text-[10px] font-semibold">
              {([
                { id: 'fast', label: 'Fast' },
                { id: 'balanced', label: 'Balanced' },
                { id: 'deep', label: 'Deep' },
              ] as const).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSpeedMode(m.id)}
                  className={`px-2 py-1 rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    speedMode === m.id
                      ? 'bg-[#EEFBD7] dark:bg-[#263315] text-[#171817] dark:text-[#B7F357]'
                      : 'text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {notice && (
          <div
            className={`px-4 py-2 text-xs flex items-center justify-between gap-2 border-b ${
              notice.type === 'ok'
                ? 'bg-[#EEFBD7] dark:bg-[#263315] border-[#D4F09A] dark:border-[#394D1E] text-[#3F6212] dark:text-[#B7F357]'
                : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
            }`}
          >
            <span>{notice.text}</span>
            <button type="button" onClick={() => setNotice(null)} className="font-semibold hover:underline cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-[#FAFAF8]/60 dark:bg-[#0F100F]/40">
          {messages.length === 0 ? (
            <div className="max-w-lg mx-auto py-4 space-y-4">
              <div className="group relative rounded-2xl overflow-hidden border border-[#E3E6E1] dark:border-[#262A2D] bg-[#131517] h-[180px] flex flex-col justify-end">
                <EditorialImage
                  src="/src/assets/images/landing_library_collaboration_1798378730214.jpg"
                  alt="University students collaborating in a modern campus library"
                  priority
                  className="absolute inset-0 w-full h-full"
                  imgClassName="opacity-60 group-hover:scale-[1.03]"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C0D]/92 via-[#0B0C0D]/55 to-transparent pointer-events-none" />
                <div className="relative z-10 p-5 space-y-1 text-left">
                  <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[#B7F357]">
                    {institution.assistant_name} · Grounded RAG
                  </p>
                  <p className="font-display text-base font-bold text-white">
                    Start a grounded conversation
                  </p>
                  <p className="text-xs text-[#D4D8D5] leading-snug">
                    Answers are generated strictly from {institution.name}’s Knowledge Base with verifiable source citations.
                  </p>
                </div>
              </div>
              <p className="text-[11px] text-center text-[#626764] dark:text-[#98A09C]">
                Choose a suggested prompt below or ask any admissions, program, or policy question.
              </p>
            </div>
          ) : (
            messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex justify-end">
                    <div className="max-w-[80%] px-4 py-2.5 rounded-2xl rounded-tr-sm bg-[#E8FBBF] text-[#171817] text-xs sm:text-sm font-medium">
                      {msg.content}
                    </div>
                  </div>
                );
              }
              return (
                <div key={msg.id} className="flex items-start gap-3">
                  <div className="w-7 h-7 rounded-lg bg-[#171817] text-[#B7F357] flex items-center justify-center shrink-0 mt-0.5 text-xs font-bold">
                    AI
                  </div>
                  <div className="flex-1 space-y-2.5">
                    <div className="p-4 rounded-2xl rounded-tl-sm bg-white dark:bg-[#171817] border border-[#E9EAE6] dark:border-[#2A2C29] text-xs sm:text-[13.5px] leading-relaxed whitespace-pre-wrap">
                      {msg.content || (sending && msg.id.startsWith('temp_a_') ? (
                        <span className="inline-flex items-center gap-2 text-xs text-[#777B78]">
                          <Sparkles className="w-3.5 h-3.5 animate-spin text-[#8B7CF6]" />
                          Searching institutional documents...
                        </span>
                      ) : '')}

                      {msg.citations && msg.citations.length > 0 && (
                        <div className="mt-3 pt-3 border-t border-[#E9EAE6] dark:border-[#2A2C29] space-y-1.5">
                          <p className="text-[11px] font-semibold text-[#777B78]">Verified Sources:</p>
                          <div className="flex flex-wrap gap-2">
                            {msg.citations.map((cit, idx) => {
                              const docId = cit.sourceId || cit.source_id || '';
                              const title = cit.sourceTitle || cit.source_title || 'Document';
                              const page = cit.pageNumber || cit.page_number || 1;
                              return (
                                <button
                                  key={`${docId}_${idx}`}
                                  type="button"
                                  onClick={() => docId && onInspectDocument(docId)}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FAFAF8] dark:bg-[#202220] border border-[#E9EAE6] dark:border-[#2A2C29] text-[11px] font-medium hover:border-[#84CC16] transition-colors cursor-pointer"
                                >
                                  <FileText className="w-3 h-3 text-red-500" />
                                  <span>{title} (Page {page})</span>
                                  <ExternalLink className="w-3 h-3 text-[#777B78]" />
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    {!msg.id.startsWith('temp_') && (
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#777B78] px-1">
                        <span>{formatRelativeTime(msg.created_at)}</span>
                        {typeof msg.latencyMs === 'number' && msg.latencyMs > 0 && (
                          <span className="font-mono text-[10px]">
                            {(msg.latencyMs / 1000).toFixed(1)}s{msg.modelUsed ? ` · ${msg.modelUsed}` : ''}
                          </span>
                        )}
                        <button
                          type="button"
                          aria-label="Mark response helpful"
                          onClick={() => handleFeedback(msg.id, true)}
                          className={`inline-flex items-center gap-1 cursor-pointer hover:text-[#171817] dark:hover:text-[#F5F6F3] ${
                            msg.helpful === 1 ? 'text-emerald-600 font-semibold' : ''
                          }`}
                        >
                          <ThumbsUp className="w-3 h-3" /> Helpful
                        </button>
                        <button
                          type="button"
                          aria-label="Mark response not helpful"
                          onClick={() => handleFeedback(msg.id, false)}
                          className={`inline-flex items-center gap-1 cursor-pointer hover:text-[#171817] dark:hover:text-[#F5F6F3] ${
                            msg.helpful === 0 ? 'text-red-600 font-semibold' : ''
                          }`}
                        >
                          <ThumbsDown className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Suggested Follow-ups + Composer */}
        <div className="p-3.5 border-t border-[#E9EAE6] dark:border-[#2A2C29] space-y-2.5 bg-white dark:bg-[#171817]">
          <div className="flex flex-wrap gap-1.5">
            {suggestedFollowups.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => sendMessage(q)}
                disabled={sending}
                className="px-3 py-1 rounded-full border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220] text-[11px] font-medium hover:border-[#84CC16] whitespace-nowrap shrink-0 cursor-pointer"
              >
                {q}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Type your question..."
              className="flex-1 px-3.5 py-2.5 text-sm rounded-xl border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220] focus:outline-none focus:border-[#8B7CF6]"
            />
            <Button type="submit" variant="lime" disabled={sending || !input.trim()} aria-label="Send message">
              <Send className="w-4 h-4" />
            </Button>
          </form>
          <p className="text-[11px] text-center text-[#777B78] flex items-center justify-center gap-1">
            <CheckCircle2 className="w-3 h-3 text-[#65A30D]" />
            Answers are grounded in {institution.name}’s approved documents
          </p>
        </div>
      </Card>

      {/* Right Pane: Context, Sources & Quick Actions */}
      <Card className="lg:col-span-3 p-4 flex flex-col justify-between space-y-4 overflow-y-auto">
        <div className="space-y-4">
          <div className="flex border-b border-[#E9EAE6] dark:border-[#2A2C29] text-xs font-medium">
            <button
              type="button"
              onClick={() => setRightTab('Context')}
              className={`flex-1 py-2 border-b-2 cursor-pointer ${
                rightTab === 'Context' ? 'border-[#84CC16] font-semibold' : 'border-transparent text-[#777B78]'
              }`}
            >
              Context
            </button>
            <button
              type="button"
              onClick={() => setRightTab('Sources')}
              className={`flex-1 py-2 border-b-2 cursor-pointer ${
                rightTab === 'Sources' ? 'border-[#84CC16] font-semibold' : 'border-transparent text-[#777B78]'
              }`}
            >
              Sources ({allCitations.length})
            </button>
          </div>

          {rightTab === 'Context' ? (
            <>
              {allCitations[0] ? (
                <div className="p-3 rounded-xl border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220] space-y-2">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-red-500 shrink-0" />
                    <p className="text-xs font-semibold truncate">
                      {allCitations[0].sourceTitle || allCitations[0].source_title}
                    </p>
                  </div>
                  <p className="text-[11px] text-[#777B78] line-clamp-3">{allCitations[0].excerpt}</p>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="w-full"
                    onClick={() => {
                      const id = allCitations[0].sourceId || allCitations[0].source_id;
                      if (id) onInspectDocument(id);
                    }}
                  >
                    View Document →
                  </Button>
                </div>
              ) : (
                <div className="rounded-xl overflow-hidden border border-[#E3E6E1] dark:border-[#262A2D] bg-[#F7F8F6] dark:bg-[#1B1E21]">
                  <EditorialImage
                    src="/src/assets/images/onboarding_study_lounge_1798378722887.jpg"
                    alt="Modern campus study lounge"
                    className="aspect-[16/9] w-full"
                    caption="Illustrative scene"
                  />
                  <p className="p-3 text-[11px] text-[#626764] dark:text-[#98A09C] leading-relaxed">
                    Ask a question to inspect retrieved institutional sources and page citations right here.
                  </p>
                </div>
              )}

              <div className="space-y-2">
                <p className="text-xs font-semibold flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#8B7CF6]" /> Related Questions
                </p>
                {suggestedFollowups.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => sendMessage(q)}
                    className="w-full p-2.5 rounded-lg bg-[#EEFBD7]/70 dark:bg-[#263315] text-xs font-medium text-left hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    {q} →
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="space-y-2.5">
              {allCitations.length === 0 ? (
                <p className="text-xs text-[#777B78]">No sources cited in this thread yet.</p>
              ) : (
                allCitations.map((c, idx) => {
                  const id = c.sourceId || c.source_id || '';
                  return (
                    <div key={`${id}_${idx}`} className="p-3 rounded-xl border border-[#E9EAE6] dark:border-[#2A2C29] text-xs space-y-1.5">
                      <p className="font-semibold">{c.sourceTitle || c.source_title}</p>
                      <p className="text-[11px] text-[#777B78]">Page {c.pageNumber || c.page_number || 1}</p>
                      <p className="text-[11px] text-[#777B78] line-clamp-3">{c.excerpt}</p>
                      <button
                        type="button"
                        onClick={() => id && onInspectDocument(id)}
                        className="text-[11px] font-semibold text-[#65A30D] dark:text-[#B7F357] hover:underline cursor-pointer"
                      >
                        Inspect Chunks →
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        <div className="space-y-2 pt-3 border-t border-[#E9EAE6] dark:border-[#2A2C29]">
          <p className="text-xs font-semibold">Quick Actions</p>
          <Button variant="secondary" size="sm" className="w-full justify-start" onClick={() => onNavigate('knowledge')}>
            <UploadCloud className="w-3.5 h-3.5" /> Upload Document
          </Button>
          <Button
            variant="secondary"
            size="sm"
            className="w-full justify-start"
            onClick={handleEscalate}
            disabled={!activeConvId || escalateDone || escalating}
          >
            <Calendar className="w-3.5 h-3.5" />{' '}
            {escalateDone ? 'Escalated to Staff' : escalating ? 'Escalating...' : 'Escalate to Human Staff'}
          </Button>
          <Button variant="secondary" size="sm" className="w-full justify-start" onClick={() => onNavigate('analytics')}>
            <BarChart3 className="w-3.5 h-3.5" /> View Analytics
          </Button>
          <Button variant="secondary" size="sm" className="w-full justify-start" onClick={() => onNavigate('public-widget')}>
            <MessageCircle className="w-3.5 h-3.5" /> Open Public Widget
          </Button>
        </div>
      </Card>

      {/* Rename Conversation Modal */}
      <Modal
        open={Boolean(renameTarget)}
        onClose={() => setRenameTarget(null)}
        title="Rename Conversation"
      >
        <form onSubmit={handleRenameSubmit} className="space-y-3 text-xs">
          <div>
            <label className="block font-medium mb-1">Title *</label>
            <input
              type="text"
              required
              autoFocus
              value={renameTitle}
              onChange={(e) => setRenameTitle(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#E9EAE6] dark:border-[#2A2C29] bg-[#FAFAF8] dark:bg-[#202220]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setRenameTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="lime" disabled={mutatingConv || !renameTitle.trim()}>
              {mutatingConv ? 'Saving...' : 'Save Title'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Conversation Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Conversation"
      >
        <div className="space-y-4 text-xs">
          <p className="text-[#777B78] leading-relaxed">
            Permanently delete <span className="font-semibold text-[#171817] dark:text-[#F5F6F3]">{deleteTarget?.title}</span> and all of its messages? This action cannot be undone.
          </p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={mutatingConv}
              onClick={handleDeleteConfirm}
            >
              {mutatingConv ? 'Deleting...' : 'Delete Conversation'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
