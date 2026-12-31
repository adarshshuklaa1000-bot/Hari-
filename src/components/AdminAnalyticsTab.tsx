import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Clock,
  Eye,
  Globe,
  Loader2,
  Monitor,
  Radio,
  RefreshCw,
  Search,
  Smartphone,
  Tablet,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Users,
  Zap,
} from 'lucide-react';
import type { VisitorAnalyticsSnapshot } from '../types/raavankingx';

interface AdminAnalyticsTabProps {
  adminFetch: (path: string, init?: RequestInit) => Promise<Record<string, unknown>>;
}

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds || 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function formatDateTimeShort(iso: string): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  return new Date(ms).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function formatViewLabel(view: string): string {
  if (view === 'portal') return 'Exam Portal';
  if (view === 'verify_step') return 'Key Verify';
  if (view === 'admin') return 'Admin Panel';
  return view || 'Portal';
}

export function AdminAnalyticsTab({ adminFetch }: AdminAnalyticsTabProps) {
  const [data, setData] = useState<VisitorAnalyticsSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [chartMetric, setChartMetric] = useState<'visits' | 'uniqueCount' | 'peakOnline'>('visits');
  const [searchQuery, setSearchQuery] = useState('');
  const [nowTick, setNowTick] = useState(() => Date.now());

  const loadAnalytics = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError('');
      try {
        const res = (await adminFetch('/api/admin/analytics')) as unknown as VisitorAnalyticsSnapshot & {
          ok?: boolean;
        };
        setData(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load visitor analytics.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [adminFetch]
  );

  useEffect(() => {
    void loadAnalytics(false);
  }, [loadAnalytics]);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      void loadAnalytics(true);
    }, 5000);
    return () => window.clearInterval(id);
  }, [autoRefresh, loadAnalytics]);

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const filteredLive = useMemo(() => {
    const list = data?.liveVisitors || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((v) =>
      `${v.deviceId} ${v.view} ${v.userAgentShort} ${v.accessType}`.toLowerCase().includes(q)
    );
  }, [data?.liveVisitors, searchQuery]);

  const filteredRecent = useMemo(() => {
    const list = data?.recentVisits || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((v) =>
      `${v.deviceId} ${v.view} ${v.browser} ${v.os} ${v.deviceType}`.toLowerCase().includes(q)
    );
  }, [data?.recentVisits, searchQuery]);

  const sortedBrowsers = useMemo(() => {
    const entries = Object.entries(data?.browserBreakdown || {}).sort((a, b) => b[1] - a[1]);
    const total = entries.reduce((s, [, c]) => s + c, 0) || 1;
    return entries.map(([name, count]) => ({ name, count, pct: Math.round((count / total) * 100) }));
  }, [data?.browserBreakdown]);

  const sortedOs = useMemo(() => {
    const entries = Object.entries(data?.osBreakdown || {}).sort((a, b) => b[1] - a[1]);
    const total = entries.reduce((s, [, c]) => s + c, 0) || 1;
    return entries.map(([name, count]) => ({ name, count, pct: Math.round((count / total) * 100) }));
  }, [data?.osBreakdown]);

  const deviceTotal = useMemo(() => {
    const d = data?.deviceBreakdown;
    if (!d) return 1;
    return Math.max(1, d.mobile + d.desktop + d.tablet);
  }, [data?.deviceBreakdown]);

  const dailyMax = useMemo(() => {
    const pts = data?.dailySeries || [];
    return Math.max(1, ...pts.map((p) => p[chartMetric]));
  }, [data?.dailySeries, chartMetric]);

  const hourlyMax = useMemo(() => {
    const pts = data?.hourlySeries || [];
    return Math.max(1, ...pts.map((p) => p.visits));
  }, [data?.hourlySeries]);

  if (loading && !data) {
    return (
      <div className="rounded-3xl border rkx-card p-12 flex flex-col items-center justify-center gap-3 text-center">
        <Loader2 className="h-8 w-8 animate-spin rkx-text-accent" />
        <p className="text-sm font-semibold rkx-text-primary">Loading live visitor analytics...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Live Hero Control Bar */}
      <div className="rounded-3xl border border-emerald-500/35 bg-gradient-to-br from-emerald-500/12 via-cyan-500/8 to-transparent p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="h-14 w-14 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center shrink-0">
            <Radio className="h-7 w-7 text-emerald-400 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
              </span>
              <span className="text-[11px] font-extrabold uppercase tracking-widest text-emerald-500 dark:text-emerald-300">
                Real-Time Traffic Monitor
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
              <span className="font-display text-3xl sm:text-4xl font-extrabold font-mono-tabular rkx-text-primary">
                {(data?.onlineNow ?? 0).toLocaleString()}
              </span>
              <span className="text-sm font-bold text-emerald-600 dark:text-emerald-300">
                Users Online Right Now
              </span>
              <span className="text-xs rkx-text-muted font-mono-tabular">
                ({data?.activeConnections ?? 0} open tabs)
              </span>
            </div>
            <p className="text-[11px] rkx-text-muted mt-0.5">
              Last updated: {formatDateTimeShort(data?.generatedAt || '')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
              autoRefresh
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                : 'rkx-border rkx-surface-2 rkx-text-muted'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            Auto Live: {autoRefresh ? 'ON (5s)' : 'OFF'}
          </button>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadAnalytics(true)}
            className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-primary px-3.5 py-2 text-xs font-bold disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh Now
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      {/* 6 Advanced KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
        <div className="rounded-2xl border rkx-card p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold rkx-text-muted">
            <span>Total Site Visits</span>
            <Eye className="h-4 w-4 text-cyan-500" />
          </div>
          <p className="font-display text-2xl sm:text-3xl font-extrabold font-mono-tabular rkx-text-primary">
            {(data?.totalVisits ?? 0).toLocaleString()}
          </p>
          <p className="text-[11px] rkx-text-muted">All-time deduplicated sessions</p>
        </div>

        <div className="rounded-2xl border rkx-card p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold rkx-text-muted">
            <span>Unique Visitors</span>
            <Users className="h-4 w-4 text-indigo-500" />
          </div>
          <p className="font-display text-2xl sm:text-3xl font-extrabold font-mono-tabular rkx-text-primary">
            {(data?.totalUniqueVisitors ?? 0).toLocaleString()}
          </p>
          <p className="text-[11px] rkx-text-muted">
            Today unique: <strong className="rkx-text-primary">{data?.todayUnique ?? 0}</strong>
          </p>
        </div>

        <div className="rounded-2xl border rkx-card p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold rkx-text-muted">
            <span>Today&rsquo;s Visits</span>
            {(data?.growthPct ?? 0) >= 0 ? (
              <TrendingUp className="h-4 w-4 text-emerald-500" />
            ) : (
              <TrendingDown className="h-4 w-4 text-rose-500" />
            )}
          </div>
          <div className="flex items-baseline gap-2">
            <p className="font-display text-2xl sm:text-3xl font-extrabold font-mono-tabular rkx-text-primary">
              {(data?.todayVisits ?? 0).toLocaleString()}
            </p>
            <span
              className={`text-[11px] font-bold font-mono-tabular ${
                (data?.growthPct ?? 0) >= 0 ? 'text-emerald-500' : 'text-rose-500'
              }`}
            >
              {(data?.growthPct ?? 0) >= 0 ? '+' : ''}
              {data?.growthPct ?? 0}%
            </span>
          </div>
          <p className="text-[11px] rkx-text-muted">
            Yesterday: <strong className="rkx-text-primary">{data?.yesterdayVisits ?? 0}</strong>
          </p>
        </div>

        <div className="rounded-2xl border rkx-card p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold rkx-text-muted">
            <span>Peak Online Record</span>
            <Activity className="h-4 w-4 text-amber-500" />
          </div>
          <p className="font-display text-2xl sm:text-3xl font-extrabold font-mono-tabular text-amber-500">
            {(data?.peakOnline ?? 0).toLocaleString()}
          </p>
          <p className="text-[11px] rkx-text-muted truncate">
            {data?.peakOnlineAt ? formatDateTimeShort(data.peakOnlineAt) : 'Waiting for peak'}
          </p>
        </div>

        <div className="rounded-2xl border rkx-card p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold rkx-text-muted">
            <span>7-Day / 30-Day Visits</span>
            <BarChart3 className="h-4 w-4 text-sky-500" />
          </div>
          <p className="font-display text-2xl sm:text-3xl font-extrabold font-mono-tabular rkx-text-primary">
            {(data?.last7DaysVisits ?? 0).toLocaleString()}
          </p>
          <p className="text-[11px] rkx-text-muted">
            Last 30 days: <strong className="rkx-text-primary">{(data?.last30DaysVisits ?? 0).toLocaleString()}</strong>
          </p>
        </div>

        <div className="rounded-2xl border rkx-card p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold rkx-text-muted">
            <span>Avg Session &amp; Return</span>
            <Clock className="h-4 w-4 text-violet-500" />
          </div>
          <p className="font-display text-2xl sm:text-3xl font-extrabold font-mono-tabular rkx-text-primary">
            {formatDuration(data?.avgSessionSeconds ?? 0)}
          </p>
          <p className="text-[11px] rkx-text-muted">
            Returning visitors: <strong className="rkx-text-primary">{data?.returningRatePct ?? 0}%</strong>
          </p>
        </div>
      </div>

      {/* Live Breakdown by View & Access */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-2xl border rkx-card p-4 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider rkx-text-accent">
            Online Now by Screen
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
            <div className="rounded-xl border rkx-border rkx-surface p-2.5">
              <p className="text-lg font-extrabold font-mono-tabular rkx-text-primary">
                {data?.onlineByView.portal ?? 0}
              </p>
              <p className="text-[11px] rkx-text-muted">Portal</p>
            </div>
            <div className="rounded-xl border rkx-border rkx-surface p-2.5">
              <p className="text-lg font-extrabold font-mono-tabular rkx-text-primary">
                {data?.onlineByView.verify_step ?? 0}
              </p>
              <p className="text-[11px] rkx-text-muted">Key Verify</p>
            </div>
            <div className="rounded-xl border rkx-border rkx-surface p-2.5">
              <p className="text-lg font-extrabold font-mono-tabular rkx-text-primary">
                {data?.onlineByView.admin ?? 0}
              </p>
              <p className="text-[11px] rkx-text-muted">Admin</p>
            </div>
            <div className="rounded-xl border rkx-border rkx-surface p-2.5">
              <p className="text-lg font-extrabold font-mono-tabular rkx-text-primary">
                {data?.onlineByView.other ?? 0}
              </p>
              <p className="text-[11px] rkx-text-muted">Other</p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border rkx-card p-4 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider rkx-text-accent">
            Online Now by Access Type
          </h4>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5">
              <p className="text-lg font-extrabold font-mono-tabular text-emerald-500">
                {data?.onlineByAccess.key ?? 0}
              </p>
              <p className="text-[11px] rkx-text-muted">Key Active</p>
            </div>
            <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-2.5">
              <p className="text-lg font-extrabold font-mono-tabular text-cyan-500">
                {data?.onlineByAccess.free_access ?? 0}
              </p>
              <p className="text-[11px] rkx-text-muted">Free Grant</p>
            </div>
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5">
              <p className="text-lg font-extrabold font-mono-tabular text-amber-500">
                {data?.onlineByAccess.bypassed ?? 0}
              </p>
              <p className="text-[11px] rkx-text-muted">Open Access</p>
            </div>
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5">
              <p className="text-lg font-extrabold font-mono-tabular text-rose-500">
                {data?.onlineByAccess.locked ?? 0}
              </p>
              <p className="text-[11px] rkx-text-muted">Locked</p>
            </div>
          </div>
        </div>
      </div>

      {/* Charts: 14-Day Trend + Today's 24-Hour IST Traffic */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-7 rounded-2xl border rkx-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-display text-sm sm:text-base font-bold rkx-text-primary">
                Last 14 Days Traffic Trend
              </h4>
              <p className="text-[11px] rkx-text-muted">Daily IST totals persisted on server</p>
            </div>
            <div className="inline-flex rounded-xl border rkx-border rkx-surface p-0.5 text-[11px] font-bold">
              {(
                [
                  ['visits', 'Visits'],
                  ['uniqueCount', 'Unique'],
                  ['peakOnline', 'Peak Online'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setChartMetric(k)}
                  className={`px-2.5 py-1 rounded-lg transition-colors ${
                    chartMetric === k ? 'rkx-cta-primary' : 'rkx-text-muted'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="h-44 flex items-end gap-1.5 sm:gap-2 pt-4">
            {(data?.dailySeries || []).map((pt) => {
              const val = pt[chartMetric];
              const pct = Math.max(val > 0 ? 8 : 2, Math.round((val / dailyMax) * 100));
              return (
                <div
                  key={pt.date}
                  className="flex-1 flex flex-col items-center justify-end gap-1.5 h-full group min-w-0"
                  title={`${pt.label}: ${val} ${chartMetric}`}
                >
                  <span className="text-[10px] font-bold font-mono-tabular rkx-text-muted group-hover:rkx-text-primary">
                    {val > 0 ? val : ''}
                  </span>
                  <div className="w-full flex-1 flex items-end">
                    <div
                      className={`w-full rounded-t-md transition-all ${
                        chartMetric === 'visits'
                          ? 'bg-gradient-to-t from-cyan-600 to-cyan-400'
                          : chartMetric === 'uniqueCount'
                            ? 'bg-gradient-to-t from-indigo-600 to-indigo-400'
                            : 'bg-gradient-to-t from-emerald-600 to-emerald-400'
                      } ${val === 0 ? 'opacity-20' : 'opacity-90 group-hover:opacity-100'}`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <span className="text-[9px] font-semibold rkx-text-muted truncate w-full text-center">
                    {pt.label.split(' ')[0]}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="xl:col-span-5 rounded-2xl border rkx-card p-5 space-y-4">
          <div>
            <h4 className="font-display text-sm sm:text-base font-bold rkx-text-primary">
              Today&rsquo;s 24-Hour Activity (IST)
            </h4>
            <p className="text-[11px] rkx-text-muted">Hourly visit bursts for {data?.todayDate || 'today'}</p>
          </div>

          <div className="h-44 flex items-end gap-[3px] pt-4">
            {(data?.hourlySeries || []).map((pt) => {
              const pct = Math.max(pt.visits > 0 ? 10 : 2, Math.round((pt.visits / hourlyMax) * 100));
              return (
                <div
                  key={pt.hour}
                  className="flex-1 flex flex-col items-center justify-end gap-1 h-full group min-w-0"
                  title={`${pt.hour}:00 IST — ${pt.visits} visit(s)`}
                >
                  <div className="w-full flex-1 flex items-end">
                    <div
                      className={`w-full rounded-t-sm transition-all bg-gradient-to-t from-amber-600 to-amber-400 ${
                        pt.visits === 0 ? 'opacity-15' : 'opacity-90 group-hover:opacity-100'
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <span className="text-[8px] font-semibold rkx-text-muted">
                    {Number(pt.hour) % 4 === 0 ? pt.label : ''}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Audience Breakdown: Devices, Browsers, OS */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border rkx-card p-4 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider rkx-text-accent">
            Device Type
          </h4>
          {(
            [
              ['Mobile', data?.deviceBreakdown.mobile ?? 0, Smartphone, 'bg-cyan-500'],
              ['Desktop', data?.deviceBreakdown.desktop ?? 0, Monitor, 'bg-indigo-500'],
              ['Tablet', data?.deviceBreakdown.tablet ?? 0, Tablet, 'bg-amber-500'],
            ] as const
          ).map(([label, count, Icon, barColor]) => {
            const pct = Math.round((count / deviceTotal) * 100);
            return (
              <div key={label} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold rkx-text-primary">
                    <Icon className="h-3.5 w-3.5 rkx-text-muted" />
                    {label}
                  </span>
                  <span className="font-mono-tabular rkx-text-muted">
                    {count} ({pct}%)
                  </span>
                </div>
                <div className="h-2 rounded-full rkx-surface overflow-hidden">
                  <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>

        <div className="rounded-2xl border rkx-card p-4 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider rkx-text-accent inline-flex items-center gap-1.5">
            <Globe className="h-3.5 w-3.5" />
            Browsers
          </h4>
          {sortedBrowsers.length === 0 ? (
            <p className="text-xs rkx-text-muted">No browser data yet.</p>
          ) : (
            sortedBrowsers.slice(0, 5).map((item) => (
              <div key={item.name} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold rkx-text-primary">{item.name}</span>
                  <span className="font-mono-tabular rkx-text-muted">
                    {item.count} ({item.pct}%)
                  </span>
                </div>
                <div className="h-2 rounded-full rkx-surface overflow-hidden">
                  <div className="h-full rounded-full bg-emerald-500" style={{ width: `${item.pct}%` }} />
                </div>
              </div>
            ))
          )}
        </div>

        <div className="rounded-2xl border rkx-card p-4 space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider rkx-text-accent">
            Operating Systems
          </h4>
          {sortedOs.length === 0 ? (
            <p className="text-xs rkx-text-muted">No OS data yet.</p>
          ) : (
            sortedOs.slice(0, 5).map((item) => (
              <div key={item.name} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold rkx-text-primary">{item.name}</span>
                  <span className="font-mono-tabular rkx-text-muted">
                    {item.count} ({item.pct}%)
                  </span>
                </div>
                <div className="h-2 rounded-full rkx-surface overflow-hidden">
                  <div className="h-full rounded-full bg-violet-500" style={{ width: `${item.pct}%` }} />
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Search Bar for Tables */}
      <div className="relative max-w-md">
        <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 rkx-text-muted pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Filter by device ID, browser, OS, or screen..."
          className="w-full rounded-xl border rkx-border rkx-surface pl-9 pr-4 py-2 text-xs rkx-text-primary focus:outline-none focus:border-cyan-500"
        />
      </div>

      {/* Active Online Users Table */}
      <div className="rounded-2xl border rkx-card overflow-hidden">
        <div className="px-4 py-3 border-b rkx-border flex items-center justify-between">
          <h4 className="text-xs font-bold uppercase tracking-wider rkx-text-accent inline-flex items-center gap-1.5">
            <UserCheck className="h-3.5 w-3.5 text-emerald-500" />
            Currently Online Devices ({filteredLive.length})
          </h4>
        </div>
        {filteredLive.length === 0 ? (
          <p className="p-6 text-xs rkx-text-muted text-center">No active visitor streams right now.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="rkx-surface rkx-text-muted uppercase text-[10px]">
                <tr>
                  <th className="px-4 py-2.5">Device ID</th>
                  <th className="px-4 py-2.5">Screen</th>
                  <th className="px-4 py-2.5">Device / Browser</th>
                  <th className="px-4 py-2.5">Access</th>
                  <th className="px-4 py-2.5">Live Time</th>
                </tr>
              </thead>
              <tbody className="divide-y rkx-border">
                {filteredLive.map((v) => {
                  const liveSec = Math.max(0, Math.round((nowTick - Date.parse(v.connectedAt)) / 1000));
                  return (
                    <tr key={v.clientId} className="hover:rkx-surface/60">
                      <td className="px-4 py-2.5 font-mono-tabular font-semibold rkx-text-primary whitespace-nowrap">
                        {v.deviceId.slice(0, 18)}
                      </td>
                      <td className="px-4 py-2.5 rkx-text-primary whitespace-nowrap">
                        {formatViewLabel(v.view)}
                      </td>
                      <td className="px-4 py-2.5 rkx-text-muted whitespace-nowrap">{v.userAgentShort}</td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                            v.blocked
                              ? 'bg-rose-500/20 text-rose-500'
                              : v.activated
                                ? 'bg-emerald-500/20 text-emerald-500'
                                : 'bg-amber-500/20 text-amber-500'
                          }`}
                        >
                          {v.blocked ? 'Blocked' : v.accessType.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono-tabular text-emerald-500 font-bold whitespace-nowrap">
                        {formatDuration(liveSec)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Recent Visit History Log */}
      <div className="rounded-2xl border rkx-card overflow-hidden">
        <div className="px-4 py-3 border-b rkx-border flex items-center justify-between">
          <h4 className="text-xs font-bold uppercase tracking-wider rkx-text-accent">
            Recent Visit History (Last {filteredRecent.length})
          </h4>
        </div>
        {filteredRecent.length === 0 ? (
          <p className="p-6 text-xs rkx-text-muted text-center">No visits logged yet.</p>
        ) : (
          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="rkx-surface rkx-text-muted uppercase text-[10px] sticky top-0">
                <tr>
                  <th className="px-4 py-2.5">Time</th>
                  <th className="px-4 py-2.5">Visitor</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Screen</th>
                  <th className="px-4 py-2.5">Device / OS / Browser</th>
                  <th className="px-4 py-2.5">Duration</th>
                </tr>
              </thead>
              <tbody className="divide-y rkx-border">
                {filteredRecent.map((v) => (
                  <tr key={v.id} className="hover:rkx-surface/60">
                    <td className="px-4 py-2.5 whitespace-nowrap rkx-text-muted font-mono-tabular">
                      {formatDateTimeShort(v.startedAt)}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap font-mono-tabular font-semibold rkx-text-primary">
                      {v.deviceId.slice(0, 16)}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                          v.isReturning
                            ? 'bg-indigo-500/15 text-indigo-500'
                            : 'bg-cyan-500/15 text-cyan-500'
                        }`}
                      >
                        {v.isReturning ? 'Returning' : 'New'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap rkx-text-primary">
                      {formatViewLabel(v.view)}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap rkx-text-muted">
                      {v.deviceType} · {v.os} · {v.browser}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap font-mono-tabular rkx-text-primary">
                      {formatDuration(v.durationSec)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
