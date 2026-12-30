import React, { useEffect, useState } from 'react';
import {
  Users,
  MessageSquare,
  TrendingUp,
  CheckCircle2,
  Calendar,
  ArrowRight,
  Sparkles,
  FileText,
  Zap,
  MessageCircle,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { Button, Card, KpiCard } from '../components/ui/Primitives';
import { EditorialImage } from '../components/ui/EditorialImage';
import { InstitutionLogo } from '../components/ui/InstitutionAvatar';
import { apiRequest } from '../services/api';
import type { AppRoute, Institution, UserProfile } from '../types';
import { formatRelativeTime } from '../utils/format';

const DEFAULT_INSTITUTION_COVER = '/src/assets/images/institution_cover_default_1798378722100.jpg';

interface OverviewResponse {
  kpis: {
    totalInquiries: number;
    newInquiriesCount: number;
    activeChats: number;
    conversionRate: number;
    aiResolutionRate: number;
    indexedDocs: number;
    hasDemoData: boolean;
  };
  inquirySeries: Array<{ date: string; total: number; aiResolved: number }>;
  funnel: {
    total: number;
    engaged: number;
    applied: number;
    enrolled: number;
    engagementRate: number;
    applicationRate: number;
    enrollmentRate: number;
  };
  aiUsageBreakdown: Array<{ name: string; value: number; color: string }>;
  popularQuestions: Array<{ id: string; title: string; question: string; updated_at: string }>;
  recentActivity: Array<{ id: string; title?: string; action?: string; description?: string; target?: string; created_at: string }>;
}

export function OverviewPage({
  user,
  institution,
  onNavigate,
  onSelectConversation,
  onNewInquiriesCountChange,
}: {
  user: UserProfile;
  institution: Institution;
  onNavigate: (route: AppRoute) => void;
  onSelectConversation: (convId: string) => void;
  onNewInquiriesCountChange?: (count: number) => void;
}) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const loadOverview = () => {
    setLoading(true);
    setLoadError('');
    apiRequest<OverviewResponse>(`/overview?days=${days}`)
      .then((res) => {
        setData(res);
        if (days === 30 && onNewInquiriesCountChange) {
          onNewInquiriesCountChange(res.kpis.newInquiriesCount);
        }
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'Unable to load overview data.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadOverview();
  }, [institution.id, days]);

  const firstName = user.fullName.split(' ')[0] || 'there';
  const hasCustomBanner = Boolean(institution.banner_url);

  return (
    <div className="space-y-5">
      {/* Institution Header Banner */}
      <div className="relative rounded-2xl overflow-hidden border border-[#E3E6E1] dark:border-[#262A2D] bg-[#131517]">
        <img
          src={institution.banner_url || DEFAULT_INSTITUTION_COVER}
          alt={hasCustomBanner ? `${institution.name} banner` : 'Illustrative modern university campus'}
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-50 dark:opacity-45"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#0B0C0D]/92 via-[#0B0C0D]/76 to-[#0B0C0D]/45" />

        <div className="relative z-10 p-4 sm:p-5 lg:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <InstitutionLogo
              src={institution.logo_url}
              name={institution.name}
              size="lg"
              className="border-white/20 bg-[#1B1E21]/90 text-[#F3F4F2]"
            />
            <div className="min-w-0">
              <h1 className="font-display text-xl sm:text-2xl lg:text-[26px] font-bold tracking-tight text-white truncate">
                Good morning, {firstName}!
              </h1>
              <p className="text-xs text-[#C5C9C6] mt-0.5 leading-snug">
                {institution.name}
                {data?.kpis.hasDemoData && (
                  <span className="ml-1.5 text-[#B7F357] font-medium">
                    · Seeded demo records
                  </span>
                )}
              </p>
              {!hasCustomBanner && (
                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  className="text-[10.5px] text-[#98A09C] hover:text-white mt-0.5 cursor-pointer transition-colors"
                >
                  Illustrative campus cover · Upload institution logo & banner in Settings
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-white/15 bg-[#131517]/90 text-white text-xs font-medium">
              <Calendar className="w-3.5 h-3.5 text-[#C5C9C6]" />
              <select
                aria-label="Overview date range"
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
                className="bg-transparent focus:outline-none cursor-pointer [&>option]:bg-[#131517] [&>option]:text-white"
              >
                <option value={7}>Last 7 Days</option>
                <option value={30}>Last 30 Days</option>
                <option value={90}>Last 90 Days</option>
              </select>
            </div>
            <Button variant="lime" size="sm" onClick={() => onNavigate('ai-assistant')}>
              <Sparkles className="w-3.5 h-3.5" />
              Ask AI Assistant
            </Button>
          </div>
        </div>
      </div>

      {/* 4 KPI Cards */}
      {loadError ? (
        <Card className="p-6 text-center space-y-2">
          <p className="text-sm font-semibold text-red-700 dark:text-red-300">Failed to load dashboard overview</p>
          <p className="text-xs text-[#777B78]">{loadError}</p>
          <Button size="sm" variant="secondary" onClick={loadOverview}>Retry</Button>
        </Card>
      ) : loading || !data ? (
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <Card key={i} className="p-4 h-28 animate-pulse bg-[#F4F5F1] dark:bg-[#202220]" ><div /></Card>
          ))}
        </div>
      ) : (
        <>
          {(() => {
            const recent = data.inquirySeries.slice(-7);
            const inqPts = recent.length >= 2 ? recent.map((p) => p.total) : [0, data.kpis.totalInquiries];
            const resPts = recent.length >= 2 ? recent.map((p) => p.aiResolved) : [0, data.kpis.activeChats];
            const ratePts = recent.length >= 2 ? recent.map((p) => Math.max(0, p.total > 0 ? Math.round((p.aiResolved / p.total) * 100) : data.kpis.aiResolutionRate)) : [data.kpis.aiResolutionRate, data.kpis.aiResolutionRate];
            return (
          <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <KpiCard
              label="Total Inquiries"
              value={data.kpis.totalInquiries}
              delta={`${data.kpis.newInquiriesCount} new`}
              icon={<Users className="w-4 h-4" />}
              points={inqPts}
            />
            <KpiCard
              label="Active AI Chats"
              value={data.kpis.activeChats}
              delta={`${data.kpis.indexedDocs} docs`}
              icon={<MessageSquare className="w-4 h-4" />}
              iconBg="bg-[#F1EEFE] text-[#6D28D9] dark:bg-[#26213B] dark:text-[#A78BFA]"
              sparkColor="#8B7CF6"
              points={resPts}
            />
            <KpiCard
              label="Application Rate"
              value={`${data.kpis.conversionRate}%`}
              delta="Pipeline"
              icon={<TrendingUp className="w-4 h-4" />}
              points={[data.funnel.total, data.funnel.engaged, data.funnel.applied, data.funnel.enrolled]}
            />
            <KpiCard
              label="AI Resolution Rate"
              value={`${data.kpis.aiResolutionRate}%`}
              delta="Grounded"
              icon={<CheckCircle2 className="w-4 h-4" />}
              iconBg="bg-[#F1EEFE] text-[#6D28D9] dark:bg-[#26213B] dark:text-[#A78BFA]"
              sparkColor="#8B7CF6"
              points={ratePts}
            />
          </div>
            );
          })()}

          {/* Middle Row: Inquiry Activity + Popular Questions + Recent Activity */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <Card className="lg:col-span-6 p-5 min-w-0">
              <div className="flex items-center justify-between gap-2 mb-4">
                <div className="min-w-0">
                  <h2 className="font-display text-sm font-semibold">Inquiry Activity</h2>
                  <p className="text-xs text-[#777B78]">Inbound inquiries vs AI-resolved sessions</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('analytics')}
                  className="text-xs font-medium text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Full Report →
                </button>
              </div>
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.inquirySeries} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="overviewLime" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#B7F357" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#B7F357" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.16)" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tick={{ fontSize: 11, fill: '#777B78' }}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={24}
                    />
                    <YAxis tick={{ fontSize: 11, fill: '#777B78' }} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#171817',
                        border: 'none',
                        borderRadius: '8px',
                        color: '#FFFFFF',
                        fontSize: '12px',
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="total"
                      name="Total Inquiries"
                      stroke="#84CC16"
                      strokeWidth={2.2}
                      fill="url(#overviewLime)"
                      animationDuration={220}
                    />
                    <Area
                      type="monotone"
                      dataKey="aiResolved"
                      name="AI Resolved"
                      stroke="#8B7CF6"
                      strokeWidth={1.8}
                      fillOpacity={0}
                      animationDuration={220}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="lg:col-span-3 p-5 flex flex-col justify-between min-w-0">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-display text-sm font-semibold">Popular Questions</h2>
                  <button
                    type="button"
                    onClick={() => onNavigate('ai-assistant')}
                    className="text-xs font-medium text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    View all →
                  </button>
                </div>
                {data.popularQuestions.length === 0 ? (
                  <p className="text-xs text-[#777B78] py-6">No student questions asked yet.</p>
                ) : (
                  <div className="space-y-2">
                    {data.popularQuestions.map((q, idx) => (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => {
                          onSelectConversation(q.id);
                          onNavigate('ai-assistant');
                        }}
                        className="w-full flex items-start gap-2.5 p-2 rounded-lg hover:bg-[#FAFAF8] dark:hover:bg-[#202220] text-left transition-colors cursor-pointer"
                      >
                        <span className="w-5 h-5 rounded-full bg-[#F4F5F1] dark:bg-[#202220] text-[11px] font-semibold flex items-center justify-center shrink-0 tabular-nums mt-0.5">
                          {idx + 1}
                        </span>
                        <span className="text-xs font-medium leading-snug line-clamp-2">{q.question}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </Card>

            <Card className="lg:col-span-3 p-5 min-w-0">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display text-sm font-semibold">Recent Activity</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('inquiries')}
                  className="text-xs font-medium text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Inquiries →
                </button>
              </div>
              <div className="space-y-3">
                {data.recentActivity.length === 0 ? (
                  <p className="text-xs text-[#777B78] py-6">No recent activity logged.</p>
                ) : (
                  data.recentActivity.map((act) => (
                    <div key={act.id} className="flex items-start justify-between gap-2 text-xs">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div className="w-6 h-6 rounded-md bg-[#EEFBD7] dark:bg-[#263315] text-[#3F6212] dark:text-[#B7F357] flex items-center justify-center shrink-0 mt-0.5">
                          {act.title?.toLowerCase().includes('document') ? (
                            <FileText className="w-3.5 h-3.5" />
                          ) : act.title?.toLowerCase().includes('automation') ? (
                            <Zap className="w-3.5 h-3.5" />
                          ) : (
                            <MessageCircle className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="font-medium truncate">{act.title || act.action}</p>
                          <p className="text-[11px] text-[#777B78] truncate">{act.description || act.target}</p>
                        </div>
                      </div>
                      <span className="text-[11px] text-[#777B78] shrink-0 tabular-nums">
                        {formatRelativeTime(act.created_at)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>

          {/* Bottom Row: Admission Funnel + AI Usage Overview + Quick Widget Card */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <Card className="lg:col-span-5 p-5 min-w-0">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-sm font-semibold">Admission Funnel</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('students')}
                  className="text-xs font-medium text-[#777B78] hover:text-[#171817] dark:hover:text-[#F5F6F3] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Open Pipeline →
                </button>
              </div>
              <div className="space-y-2.5">
                {[
                  { label: 'Total Inquiries', count: data.funnel.total, width: '100%', bg: 'bg-[#D7F794] text-[#171817]', rate: `${data.funnel.engagementRate}% Engagement` },
                  { label: 'Engaged', count: data.funnel.engaged, width: '82%', bg: 'bg-[#D9D4FC] text-[#171817]', rate: `${data.funnel.applicationRate}% Application` },
                  { label: 'Applied', count: data.funnel.applied, width: '64%', bg: 'bg-[#E9E6FD] text-[#171817]', rate: `${data.funnel.enrollmentRate}% Enrollment` },
                  { label: 'Enrolled', count: data.funnel.enrolled, width: '46%', bg: 'bg-[#EEFBD7] text-[#171817]', rate: 'Confirmed' },
                ].map((stage) => (
                  <div key={stage.label} className="grid grid-cols-12 items-center gap-3">
                    <div className="col-span-8 flex justify-center">
                      <div
                        style={{ width: stage.width }}
                        className={`${stage.bg} rounded-lg py-2 px-3 text-center transition-all`}
                      >
                        <span className="text-xs font-bold tabular-nums">{stage.count}</span>
                        <span className="text-[11px] ml-1.5 opacity-80">{stage.label}</span>
                      </div>
                    </div>
                    <span className="col-span-4 text-[11px] text-[#777B78] tabular-nums">{stage.rate}</span>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="lg:col-span-4 p-5 min-w-0">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display text-sm font-semibold">AI Topic Distribution</h2>
                <span className="text-[11px] text-[#777B78]">Active sessions</span>
              </div>
              <div className="flex items-center gap-4">
                <div className="w-36 h-36 relative shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={data.aiUsageBreakdown}
                        dataKey="value"
                        innerRadius={42}
                        outerRadius={60}
                        paddingAngle={3}
                        stroke="none"
                        animationDuration={220}
                      >
                        {data.aiUsageBreakdown.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="font-display text-lg font-bold tabular-nums">{data.kpis.activeChats}</span>
                    <span className="text-[10px] text-[#777B78]">Chats</span>
                  </div>
                </div>
                <div className="flex-1 space-y-2.5 text-xs">
                  {data.aiUsageBreakdown.map((item) => (
                    <div key={item.name} className="flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                        <span>{item.name}</span>
                      </span>
                      <span className="font-semibold tabular-nums">{item.value}%</span>
                    </div>
                  ))}
                </div>
              </div>
            </Card>

            <div className="lg:col-span-3 min-w-0 rounded-xl bg-[#171817] text-white p-5 flex flex-col justify-between">
              <div className="space-y-2">
                <span className="inline-block px-2 py-0.5 rounded-md bg-[#B7F357] text-[#171817] text-[11px] font-bold">
                  {institution.plan_tier}
                </span>
                <h2 className="font-display text-base font-bold leading-snug">
                  Deploy your Student AI Widget
                </h2>
                <p className="text-xs text-neutral-300 leading-relaxed">
                  Let prospective students ask grounded questions about tuition, deadlines, and scholarships right on your website.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-4">
                <Button variant="lime" size="sm" onClick={() => onNavigate('widget-studio')} className="rounded-full">
                  Configure Widget <ArrowRight className="w-3.5 h-3.5" />
                </Button>
                <button
                  type="button"
                  onClick={() => onNavigate('knowledge')}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#262826] text-white border border-white/15 hover:bg-[#323532] transition-colors cursor-pointer"
                >
                  Upload Docs
                </button>
              </div>
            </div>
          </div>

          {/* Campus Spaces Visual Quick Links */}
          <div className="space-y-2.5 pt-1">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-sm font-semibold">Explore Workspace Spaces</h2>
              <span className="text-[11px] text-[#626764] dark:text-[#98A09C]">
                Illustrative campus scenes
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                {
                  route: 'knowledge' as AppRoute,
                  src: '/src/assets/images/university_library_interior_1798605518639.jpg',
                  alt: 'Modern university library reading room',
                  eyebrow: 'Knowledge Base',
                  title: 'Library & Handbooks',
                  desc: `${data.kpis.indexedDocs} verified sources ready for AI grounding.`,
                },
                {
                  route: 'students' as AppRoute,
                  src: '/src/assets/images/campus_lecture_hall_1798605517424.jpg',
                  alt: 'Modern university lecture hall with daylight windows',
                  eyebrow: 'Student Pipeline',
                  title: 'Applicants & Cohorts',
                  desc: 'Guide prospective students from first inquiry to enrollment.',
                },
                {
                  route: 'analytics' as AppRoute,
                  src: '/src/assets/images/computer_science_lab_1798605517324.jpg',
                  alt: 'Contemporary university computer science lab',
                  eyebrow: 'Institution Insights',
                  title: 'Analytics & AI Impact',
                  desc: `${data.kpis.aiResolutionRate}% grounded resolution across active chats.`,
                },
              ].map((space) => (
                <button
                  key={space.title}
                  type="button"
                  onClick={() => onNavigate(space.route)}
                  className="group relative rounded-2xl overflow-hidden border border-[#E3E6E1] dark:border-[#262A2D] bg-[#131517] text-left h-[148px] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#B7F357]"
                >
                  <EditorialImage
                    src={space.src}
                    alt={space.alt}
                    className="absolute inset-0 w-full h-full"
                    imgClassName="opacity-65 group-hover:scale-[1.04]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C0D]/92 via-[#0B0C0D]/55 to-[#0B0C0D]/20 pointer-events-none" />
                  <div className="relative z-10 h-full flex flex-col justify-end p-4">
                    <p className="text-[10.5px] font-medium text-[#B7F357] tracking-wide">
                      {space.eyebrow}
                    </p>
                    <p className="font-display text-sm font-bold text-white flex items-center justify-between gap-2 mt-0.5">
                      <span>{space.title}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#D4D8D5] transition-transform duration-300 group-hover:translate-x-1" />
                    </p>
                    <p className="text-[11px] text-[#D4D8D5] mt-0.5 line-clamp-1">
                      {space.desc}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
