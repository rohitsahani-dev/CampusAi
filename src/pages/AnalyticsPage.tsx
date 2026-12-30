import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Download,
  Sparkles,
  Users,
  MessageSquare,
  CheckCircle2,
  TrendingUp,
  AlertCircle,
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
import { PageHeroBanner } from '../components/ui/EditorialImage';
import { apiRequest, getApiToken } from '../services/api';
import type { Institution } from '../types';
import { formatUsdEstimate } from '../utils/format';

interface AnalyticsPayload {
  kpis: {
    totalInquiries: number;
    aiConversations: number;
    aiResolutionRate: number;
    admissionConversion: number;
    questionsAnswered: number;
    humanEscalations: number;
    avgResponseSeconds: number;
    totalTokens: number;
    estimatedCostUsd: number;
  };
  deltas?: {
    inquiries: string;
    conversations: string;
    currInquiries?: number;
    prevInquiries?: number;
    currConversations?: number;
    prevConversations?: number;
  };
  series: Array<{ date: string; total: number; aiResolved: number; resolutionRate: number }>;
  sources: Array<{ name: string; count: number; percent: number; color: string }>;
  funnel: Array<{ stage: string; count: number; percent: number }>;
  topTopics: Array<{ topic: string; count: number; percent: number }>;
  insights: string[];
}

export function AnalyticsPage({ institution }: { institution: Institution }) {
  const [days, setDays] = useState(30);
  const [comparePrev, setComparePrev] = useState(true);
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [exportError, setExportError] = useState('');
  const [exporting, setExporting] = useState(false);

  const loadAnalytics = async () => {
    setLoading(true);
    setLoadError('');
    try {
      const payload = await apiRequest<AnalyticsPayload>(`/analytics?days=${days}`);
      setData(payload);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnalytics();
  }, [institution.id, days]);

  const handleExportCsv = async () => {
    setExportError('');
    setExporting(true);
    try {
      const token = getApiToken();
      const res = await fetch('/api/analytics/export', {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          'X-Institution-Id': institution.id,
        },
        credentials: 'include',
      });
      if (!res.ok) {
        const text = await res.text();
        let message = 'Failed to export analytics CSV.';
        try {
          const parsed = JSON.parse(text);
          if (parsed?.error) message = parsed.error;
        } catch {
          // keep fallback
        }
        throw new Error(message);
      }
      const csv = await res.text();
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${institution.slug}-analytics.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Unable to export report.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeroBanner
        imageSrc="/src/assets/images/computer_science_lab_1798605517324.jpg"
        imageAlt="Students working in a contemporary university computer science lab"
        breadcrumb="Dashboard / Analytics"
        title="Institution Analytics"
        subtitle={`Understand student engagement, admission performance, and AI impact across ${institution.name}.`}
        actions={
          <>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-white/15 bg-[#131517]/90 text-white text-xs font-medium">
              <Calendar className="w-3.5 h-3.5 text-[#C5C9C6]" />
              <select
                aria-label="Analytics timeframe"
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
                className="bg-transparent focus:outline-none cursor-pointer [&>option]:bg-[#131517] [&>option]:text-white"
              >
                <option value={7}>Last 7 Days</option>
                <option value={30}>Last 30 Days</option>
                <option value={90}>Last 90 Days</option>
              </select>
            </div>
            <Button
              variant={comparePrev ? 'lime' : 'secondary'}
              size="sm"
              onClick={() => setComparePrev((p) => !p)}
            >
              Compare: Prev. {days} Days
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportCsv} disabled={exporting}>
              <Download className="w-3.5 h-3.5" /> {exporting ? 'Exporting...' : 'Export Report'}
            </Button>
          </>
        }
      />

      {exportError && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {exportError}
          </span>
          <button type="button" onClick={() => setExportError('')} className="font-semibold hover:underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {loadError ? (
        <Card className="p-8 text-center space-y-3">
          <p className="text-sm font-semibold text-red-600 dark:text-red-400">{loadError}</p>
          <Button variant="secondary" size="sm" onClick={loadAnalytics}>
            Retry
          </Button>
        </Card>
      ) : loading || !data ? (
        <div className="p-10 text-center text-xs text-[#777B78]">Aggregating institution analytics...</div>
      ) : (
        <>
          <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <KpiCard
              label="Total Inquiries"
              value={data.kpis.totalInquiries}
              delta={comparePrev ? `${data.deltas?.inquiries || '0%'} vs prev ${days}d` : undefined}
              icon={<Users className="w-4 h-4" />}
            />
            <KpiCard
              label="AI Conversations"
              value={data.kpis.aiConversations}
              delta={comparePrev ? `${data.deltas?.conversations || '0%'} vs prev ${days}d` : undefined}
              icon={<MessageSquare className="w-4 h-4" />}
              iconBg="bg-[#F1EEFE] text-[#6D28D9] dark:bg-[#26213B] dark:text-[#A78BFA]"
              sparkColor="#8B7CF6"
            />
            <KpiCard
              label="AI Resolution Rate"
              value={`${data.kpis.aiResolutionRate}%`}
              delta={`${data.kpis.humanEscalations} escalations`}
              icon={<CheckCircle2 className="w-4 h-4" />}
            />
            <KpiCard
              label="Admission Conversion"
              value={`${data.kpis.admissionConversion}%`}
              delta={`${data.kpis.totalTokens.toLocaleString()} tokens`}
              icon={<TrendingUp className="w-4 h-4" />}
              iconBg="bg-[#F1EEFE] text-[#6D28D9] dark:bg-[#26213B] dark:text-[#A78BFA]"
              sparkColor="#8B7CF6"
            />
          </div>

          {/* Middle Row: Dual-series Chart + Sources Donut */}
          <div className="grid lg:grid-cols-12 gap-4">
            <Card className="lg:col-span-8 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="font-display text-sm font-semibold">Inquiry Activity</h2>
                  <p className="text-xs text-[#777B78]">Daily student inquiries vs AI-resolved sessions</p>
                </div>
                <div className="flex items-center gap-4 text-xs">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#8B7CF6]" /> Total Inquiries
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#84CC16]" /> AI-Resolved
                  </span>
                </div>
              </div>
              <div className="h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.series} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="anaViolet" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#8B7CF6" stopOpacity={0.22} />
                        <stop offset="95%" stopColor="#8B7CF6" stopOpacity={0.0} />
                      </linearGradient>
                      <linearGradient id="anaLime" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#B7F357" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#B7F357" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.16)" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#777B78' }} tickLine={false} axisLine={false} minTickGap={22} />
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
                    <Area type="monotone" dataKey="total" name="Total" stroke="#8B7CF6" strokeWidth={2.2} fill="url(#anaViolet)" animationDuration={220} />
                    <Area type="monotone" dataKey="aiResolved" name="AI-Resolved" stroke="#84CC16" strokeWidth={2.2} fill="url(#anaLime)" animationDuration={220} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="lg:col-span-4 p-5">
              <h2 className="font-display text-sm font-semibold">Inquiry Sources</h2>
              <p className="text-xs text-[#777B78] mb-3">Origin of inbound admissions inquiries</p>
              {data.sources.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#777B78]">No inquiry source data yet for this window.</div>
              ) : (
                <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center gap-4">
                  <div className="w-40 h-40 relative shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={data.sources} dataKey="count" innerRadius={46} outerRadius={68} paddingAngle={3} stroke="none" animationDuration={220}>
                          {data.sources.map((s) => (
                            <Cell key={s.name} fill={s.color} />
                          ))}
                        </Pie>
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                      <span className="font-display text-xl font-bold tabular-nums">{data.kpis.totalInquiries}</span>
                      <span className="text-[10px] text-[#777B78]">Inquiries</span>
                    </div>
                  </div>
                  <div className="flex-1 w-full space-y-2 text-xs">
                    {data.sources.map((s) => (
                      <div key={s.name} className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 truncate">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                          <span className="truncate">{s.name}</span>
                        </span>
                        <span className="font-semibold tabular-nums shrink-0">{s.percent}% ({s.count})</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </Card>
          </div>

          {/* Bottom Row: Admission Funnel + AI Performance + Key Insights */}
          <div className="grid lg:grid-cols-12 gap-4">
            <Card className="lg:col-span-4 p-5 space-y-3">
              <div>
                <h2 className="font-display text-sm font-semibold">Admission Funnel</h2>
                <p className="text-xs text-[#777B78]">Pipeline conversion from first touch to enrollment</p>
              </div>
              <div className="space-y-2.5 pt-1">
                {data.funnel.map((f, idx) => {
                  const colors = ['bg-[#4E46B4] text-white', 'bg-[#8B7CF6] text-white', 'bg-[#B3A8FA] text-[#171817]', 'bg-[#D3CCFC] text-[#171817]', 'bg-[#E9E6FD] text-[#171817]'];
                  return (
                    <div key={f.stage} className="grid grid-cols-12 items-center gap-2 text-xs">
                      <span className="col-span-4 text-[#777B78] truncate">{f.stage}</span>
                      <div className="col-span-6">
                        <div
                          style={{ width: `${Math.max(22, f.percent)}%` }}
                          className={`${colors[idx % colors.length]} rounded-md py-1.5 px-2.5 text-center font-bold tabular-nums`}
                        >
                          {f.count}
                        </div>
                      </div>
                      <span className="col-span-2 text-right font-medium tabular-nums">{f.percent}%</span>
                    </div>
                  );
                })}
              </div>
            </Card>

            <Card className="lg:col-span-4 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold">AI Assistant Performance</h2>
                <span className="text-[11px] text-[#777B78] tabular-nums">
                  Est. {formatUsdEstimate(data.kpis.estimatedCostUsd)}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 pb-3 border-b border-[#E9EAE6] dark:border-[#2A2C29]">
                <div>
                  <p className="text-[11px] text-[#777B78]">Answered</p>
                  <p className="font-display text-lg font-bold tabular-nums">{data.kpis.questionsAnswered}</p>
                </div>
                <div>
                  <p className="text-[11px] text-[#777B78]">Escalations</p>
                  <p className="font-display text-lg font-bold tabular-nums">{data.kpis.humanEscalations}</p>
                </div>
                <div>
                  <p className="text-[11px] text-[#777B78]">Avg. Response</p>
                  <p className="font-display text-lg font-bold tabular-nums">{data.kpis.avgResponseSeconds}s</p>
                </div>
              </div>
              <div className="space-y-2.5">
                <p className="text-xs font-semibold">Most Asked Student Topics</p>
                {data.topTopics.length === 0 ? (
                  <p className="text-xs text-[#777B78] py-3">No topic activity recorded yet.</p>
                ) : (
                  data.topTopics.map((t) => (
                    <div key={t.topic} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="truncate pr-2">{t.topic}</span>
                        <span className="font-semibold tabular-nums shrink-0">{t.percent}% ({t.count})</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-[#F4F5F1] dark:bg-[#202220] overflow-hidden">
                        <div className="h-full bg-[#B7F357] rounded-full" style={{ width: `${Math.max(8, t.percent)}%` }} />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>

            <Card className="lg:col-span-4 p-5 space-y-3">
              <div>
                <h2 className="font-display text-sm font-semibold">Key Insights & Recommendations</h2>
                <p className="text-xs text-[#777B78]">Computed from live institutional activity</p>
              </div>
              <div className="space-y-2.5">
                {data.insights.length === 0 ? (
                  <p className="text-xs text-[#777B78]">Add inquiries or conversations to generate insights.</p>
                ) : (
                  data.insights.map((ins) => (
                    <div key={ins} className="flex items-start gap-2.5 text-xs leading-relaxed">
                      <Sparkles className="w-3.5 h-3.5 text-[#8B7CF6] shrink-0 mt-0.5" />
                      <p>{ins}</p>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
