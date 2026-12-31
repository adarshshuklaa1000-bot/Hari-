import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  BookOpen,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Crown,
  Download,
  Edit3,
  Flame,
  Info,
  Loader2,
  Medal,
  RefreshCw,
  Search,
  Target,
  TrendingUp,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { getAppCheckHeaders } from '../lib/firebase';
import { buildPortalSecurityHeaders } from '../lib/portalHeaders';
import type {
  LeaderboardCategory,
  LeaderboardEntry,
  LeaderboardPeriod,
  LeaderboardResponse,
  StudentLeaderboardProfile,
} from '../types/raavankingx';
import { StudentProfileModal } from './StudentProfileModal';

interface LeaderboardSectionProps {
  deviceId: string;
  brandName: string;
  studentProfile: StudentLeaderboardProfile | null;
  refreshVersion: number;
  onEditName: () => void;
  onStartPractice: () => void;
  onRequireActivation?: () => void;
}

const CATEGORIES: Array<{ id: LeaderboardCategory; label: string; short: string; icon: typeof Trophy }> = [
  { id: 'overall', label: 'Overall Rank', short: 'Overall', icon: Trophy },
  { id: 'usage', label: 'Highest Usage', short: 'Top Users', icon: Clock },
  { id: 'score', label: 'Highest Score', short: 'Top Score', icon: TrendingUp },
  { id: 'accuracy', label: 'Accuracy', short: 'Accuracy', icon: Target },
  { id: 'streak', label: 'Streak', short: 'Streak', icon: Flame },
];

const PERIODS: Array<{ id: LeaderboardPeriod; label: string }> = [
  { id: 'all', label: 'All Time' },
  { id: 'week', label: '7 Days' },
  { id: 'today', label: 'Today' },
];

const TIER_FILTERS = ['All', 'Legend', 'Grandmaster', 'Pro Scholar', 'Fighter', 'Rising Star', 'Aspirant'];

const NEXT_TIER_THRESHOLDS = [
  { min: 0, label: 'Aspirant', next: 100, nextLabel: 'Rising Star' },
  { min: 100, label: 'Rising Star', next: 500, nextLabel: 'Fighter' },
  { min: 500, label: 'Fighter', next: 1500, nextLabel: 'Pro Scholar' },
  { min: 1500, label: 'Pro Scholar', next: 4000, nextLabel: 'Grandmaster' },
  { min: 4000, label: 'Grandmaster', next: 10000, nextLabel: 'Legend' },
  { min: 10000, label: 'Legend', next: 10000, nextLabel: 'Max Tier' },
];

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

function formatRelativeTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  return days === 1 ? '1d ago' : `${days}d ago`;
}

function getTierTextClass(tier: string): string {
  switch (tier) {
    case 'Legend':
      return 'text-amber-400';
    case 'Grandmaster':
      return 'text-purple-400';
    case 'Pro Scholar':
      return 'text-cyan-400';
    case 'Fighter':
      return 'text-emerald-400';
    case 'Rising Star':
      return 'text-sky-400';
    default:
      return 'rkx-text-muted';
  }
}

function getTierProgress(score: number) {
  let current = NEXT_TIER_THRESHOLDS[0];
  for (const t of NEXT_TIER_THRESHOLDS) {
    if (score >= t.min) current = t;
  }
  if (current.label === 'Legend') return { pct: 100, needed: 0, nextLabel: 'Max Tier' };
  const span = Math.max(1, current.next - current.min);
  const pct = Math.max(4, Math.min(100, Math.round(((score - current.min) / span) * 100)));
  return { pct, needed: Math.max(0, current.next - score), nextLabel: current.nextLabel };
}

function metricForCategory(
  entry: LeaderboardEntry,
  category: LeaderboardCategory
): { primary: string; numeric: number; sub: string } {
  switch (category) {
    case 'usage':
      return {
        primary: formatDuration(entry.totalUsageSeconds),
        numeric: entry.totalUsageSeconds,
        sub: `${entry.totalMocks} mocks · ${entry.totalQuestions.toLocaleString('en-IN')} Qs`,
      };
    case 'score':
      return {
        primary: `${entry.totalScore.toLocaleString('en-IN')} pts`,
        numeric: Math.max(0, entry.totalScore),
        sub: `Best ${entry.bestScore} · ${entry.avgAccuracy}% acc`,
      };
    case 'accuracy':
      return {
        primary: `${entry.avgAccuracy}%`,
        numeric: entry.avgAccuracy,
        sub: `${entry.totalCorrect}/${entry.totalCorrect + entry.totalWrong} right`,
      };
    case 'streak':
      return {
        primary: `${entry.currentStreak}d`,
        numeric: entry.currentStreak,
        sub: `Best ${entry.longestStreak}d · ${entry.activeDays} active days`,
      };
    case 'overall':
    default:
      return {
        primary: entry.rankScore.toLocaleString('en-IN'),
        numeric: entry.rankScore,
        sub: `${formatDuration(entry.totalUsageSeconds)} · ${entry.totalMocks} mocks`,
      };
  }
}

function MiniWeekSpark({ values }: { values?: number[] }) {
  if (!values || values.length === 0) return null;
  const max = Math.max(60, ...values);
  return (
    <div
      className="hidden sm:flex items-end gap-[3px] h-5 shrink-0"
      title="Last 7 days usage activity"
      aria-label="Last 7 days usage activity"
    >
      {values.map((v, i) => {
        const pct = v > 0 ? Math.max(20, Math.round((v / max) * 100)) : 12;
        return (
          <span
            key={i}
            className={`w-[5px] rounded-t-sm transition-all ${
              v > 0 ? 'bg-amber-400/90' : 'bg-black/15 dark:bg-white/12'
            }`}
            style={{ height: `${pct}%` }}
          />
        );
      })}
    </div>
  );
}

export function LeaderboardSection({
  deviceId,
  brandName,
  studentProfile,
  refreshVersion,
  onEditName,
  onStartPractice,
  onRequireActivation,
}: LeaderboardSectionProps) {
  const [category, setCategory] = useState<LeaderboardCategory>('overall');
  const [period, setPeriod] = useState<LeaderboardPeriod>('all');
  const [tierFilter, setTierFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showFormula, setShowFormula] = useState(false);
  const [showAnalytics, setShowAnalytics] = useState(true);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [copiedRank, setCopiedRank] = useState(false);
  const [visibleCount, setVisibleCount] = useState(25);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => window.clearTimeout(t);
  }, [search]);

  const fetchLeaderboard = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const headers = await getAppCheckHeaders();
        const qs = new URLSearchParams({
          deviceId,
          category,
          period,
          ...(debouncedSearch ? { search: debouncedSearch } : {}),
          ...(tierFilter !== 'All' ? { tier: tierFilter } : {}),
        });
        const res = await fetch(`/api/portal/leaderboard?${qs.toString()}`, {
          headers: buildPortalSecurityHeaders(deviceId, headers),
        });
        const json = (await res.json().catch(() => ({}))) as Partial<LeaderboardResponse> & {
          error?: string;
          code?: string;
        };
        if (res.status === 403 && (json.code === 'KEY_REQUIRED' || json.code === 'DEVICE_BLOCKED')) {
          onRequireActivation?.();
          return;
        }
        if (!res.ok || !json.ok || !Array.isArray(json.entries)) {
          throw new Error(json.error || `Failed to load rankings (HTTP ${res.status})`);
        }
        setData(json as LeaderboardResponse);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load leaderboard.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [deviceId, category, period, tierFilter, debouncedSearch, onRequireActivation]
  );

  useEffect(() => {
    void fetchLeaderboard(Boolean(data));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, period, tierFilter, debouncedSearch, refreshVersion]);

  const entries = data?.entries || [];
  const hasNarrowFilter = Boolean(debouncedSearch || tierFilter !== 'All');

  const topThree = useMemo(() => {
    if (hasNarrowFilter) return [];
    return entries.slice(0, 3);
  }, [entries, hasNarrowFilter]);

  const leaderMaxNumeric = useMemo(() => {
    if (entries.length === 0) return 1;
    return Math.max(1, ...entries.map((e) => metricForCategory(e, category).numeric));
  }, [entries, category]);

  const listEntries = useMemo(() => {
    const rest = hasNarrowFilter ? entries : entries.slice(3);
    return rest.slice(0, visibleCount);
  }, [entries, hasNarrowFilter, visibleCount]);

  const remainingCount = useMemo(() => {
    const total = hasNarrowFilter ? entries.length : Math.max(0, entries.length - 3);
    return Math.max(0, total - visibleCount);
  }, [entries.length, hasNarrowFilter, visibleCount]);

  const myEntry = data?.myEntry || null;
  const activeScoreForTier = myEntry?.rankScore ?? studentProfile?.rankScore ?? 0;
  const tierProg = getTierProgress(activeScoreForTier);
  const champions = data?.champions;
  const dailySeries = data?.dailySeries || [];
  const dailyMaxUsage = Math.max(60, ...dailySeries.map((d) => d.usageSeconds));
  const brandLabel = (brandName || 'RaavanKingX').trim() || 'RaavanKingX';

  const handleCopyMyRank = async () => {
    const name = myEntry?.displayName || studentProfile?.displayName;
    if (!name) return;
    const rankNum = myEntry?.rank ?? studentProfile?.rank;
    const text = [
      `${brandLabel} Live Rank Card`,
      `Name: ${name}`,
      rankNum ? `Rank: #${rankNum} (${CATEGORIES.find((c) => c.id === category)?.label})` : 'Rank: Unranked',
      `Score Points: ${(myEntry?.rankScore ?? studentProfile?.rankScore ?? 0).toLocaleString('en-IN')}`,
      `Study Time: ${formatDuration(myEntry?.totalUsageSeconds ?? studentProfile?.totalUsageSeconds ?? 0)}`,
      `Mocks: ${myEntry?.totalMocks ?? studentProfile?.totalMocks ?? 0} · Accuracy: ${myEntry?.avgAccuracy ?? studentProfile?.avgAccuracy ?? 0}%`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedRank(true);
      window.setTimeout(() => setCopiedRank(false), 2000);
    } catch {
      // clipboard blocked
    }
  };

  const handleExportCsv = () => {
    if (entries.length === 0) return;
    const header = ['Rank', 'Name', 'Tag', 'Tier', 'RankScore', 'UsageSeconds', 'Mocks', 'Questions', 'AccuracyPct', 'StreakDays'];
    const escape = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const rows = entries.map((e) =>
      [e.rank, e.displayName, e.playerTag, e.tier, e.rankScore, e.totalUsageSeconds, e.totalMocks, e.totalQuestions, e.avgAccuracy, e.currentStreak]
        .map(escape)
        .join(',')
    );
    const blob = new Blob([[header.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `raavankingx-ranks-${category}-${period}.csv`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const championCards: Array<{
    key: LeaderboardCategory;
    title: string;
    entry: LeaderboardEntry | null | undefined;
    value: string;
    accent: string;
    icon: typeof Crown;
  }> = [
    {
      key: 'overall',
      title: 'Top Ranker',
      entry: champions?.overall,
      value: champions?.overall ? `${champions.overall.rankScore.toLocaleString('en-IN')} pts` : '—',
      accent: 'text-amber-400',
      icon: Crown,
    },
    {
      key: 'usage',
      title: 'Highest Usage',
      entry: champions?.usage,
      value: champions?.usage ? formatDuration(champions.usage.totalUsageSeconds) : '—',
      accent: 'text-sky-400',
      icon: Clock,
    },
    {
      key: 'score',
      title: 'Top Score',
      entry: champions?.score,
      value: champions?.score ? `${champions.score.totalScore.toLocaleString('en-IN')} marks` : '—',
      accent: 'text-emerald-400',
      icon: TrendingUp,
    },
    {
      key: 'accuracy',
      title: 'Best Accuracy',
      entry: champions?.accuracy,
      value: champions?.accuracy ? `${champions.accuracy.avgAccuracy}%` : '—',
      accent: 'text-cyan-400',
      icon: Target,
    },
    {
      key: 'streak',
      title: 'Longest Streak',
      entry: champions?.streak,
      value: champions?.streak ? `${champions.streak.currentStreak} days` : '—',
      accent: 'text-orange-400',
      icon: Flame,
    },
  ];

  return (
    <section className="space-y-5">
      {/* Header & Real-Time Community Overview */}
      <div className="rounded-[24px] border rkx-border rkx-card p-5 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-amber-500">
              {brandLabel} · Live Rank &amp; Usage Board
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight rkx-text-primary leading-tight">
              Real Rankings &amp; Highest Usage Leaders
            </h1>
            <p className="text-xs sm:text-sm rkx-text-muted max-w-2xl leading-relaxed">
              Every rank comes from real mock attempts, questions solved, accuracy, daily streaks, and active study time. Click any student to inspect their 7-day activity and compare head-to-head.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowAnalytics((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-3 py-2 text-xs font-semibold rkx-text-primary hover:border-amber-500/45 transition-colors"
            >
              <BarChart3 className="h-3.5 w-3.5 text-amber-500" />
              {showAnalytics ? 'Hide Chart' : 'Activity Chart'}
            </button>
            <button
              type="button"
              onClick={() => setShowFormula((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-3 py-2 text-xs font-semibold rkx-text-primary hover:border-cyan-500/45 transition-colors"
            >
              <Info className="h-3.5 w-3.5 rkx-text-accent" />
              Formula
            </button>
            {entries.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-3 py-2 text-xs font-semibold rkx-text-primary hover:border-emerald-500/45 transition-colors"
              >
                <Download className="h-3.5 w-3.5 text-emerald-500" />
                CSV
              </button>
            )}
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void fetchLeaderboard(true)}
              className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-primary px-3.5 py-2 text-xs font-bold hover:opacity-95 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {showFormula && (
          <div className="border-t border-b rkx-border py-3.5 text-xs rkx-text-muted leading-relaxed">
            <span className="font-semibold rkx-text-primary">Overall Rank Score: </span>
            Exact mock marks + 1.5 pts per active study minute + 0.5 pts per question solved + 10 pts per completed mock + accuracy bonus + 15 pts per daily streak. Server-side anti-cheat caps verify every submission and active minute.
          </div>
        )}

        {/* KPI Metrics Strip */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 pt-1">
          {[
            { label: 'Ranked Students', val: (data?.summary.totalStudents ?? 0).toLocaleString('en-IN'), icon: Users, color: 'text-cyan-400' },
            { label: 'Active Today', val: (data?.summary.activeTodayCount ?? 0).toLocaleString('en-IN'), icon: Activity, color: 'text-emerald-400' },
            { label: 'Mocks Completed', val: (data?.summary.totalMocksAll ?? 0).toLocaleString('en-IN'), icon: Trophy, color: 'text-amber-400' },
            { label: 'Questions Solved', val: (data?.summary.totalQuestionsAll ?? 0).toLocaleString('en-IN'), icon: BookOpen, color: 'text-sky-400' },
            { label: 'Total Study Time', val: formatDuration(data?.summary.totalUsageSecondsAll ?? 0), icon: Clock, color: 'text-orange-400' },
            { label: 'Avg Accuracy', val: `${data?.summary.avgAccuracyAll ?? 0}%`, icon: Target, color: 'text-purple-400' },
          ].map((stat) => {
            const Icon = stat.icon;
            return (
              <div key={stat.label} className="rounded-2xl border rkx-border rkx-surface p-3.5 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] rkx-text-muted">{stat.label}</span>
                  <Icon className={`h-3.5 w-3.5 ${stat.color} opacity-85`} />
                </div>
                <p className="font-mono tabular-nums text-lg sm:text-xl font-extrabold rkx-text-primary">
                  {stat.val}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Real Champions Spotlight (5 Category #1 Leaders) */}
      {(champions?.overall || champions?.usage) && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {championCards.map(({ key, title, entry, value, accent, icon: Icon }) => {
            if (!entry) return null;
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setCategory(key);
                  setSelectedPlayerId(entry.playerId);
                }}
                className="text-left rounded-2xl border rkx-border rkx-card p-4 space-y-3 hover:border-amber-400/55 transition-colors group"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className={`font-semibold ${accent}`}>{title}</span>
                  <Icon className={`h-4 w-4 ${accent}`} />
                </div>
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="h-9 w-9 rounded-xl flex items-center justify-center text-white text-xs font-extrabold shrink-0"
                    style={{ backgroundColor: entry.avatarColor }}
                  >
                    {entry.initials}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs sm:text-sm font-bold rkx-text-primary truncate group-hover:text-amber-400 transition-colors">
                      {entry.displayName}
                    </p>
                    <p className="font-mono tabular-nums text-[11px] rkx-text-muted truncate">{value}</p>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* 7-Day Real Activity Chart (Who is using the platform & how much) */}
      {showAnalytics && dailySeries.length > 0 && (
        <div className="rounded-[24px] border rkx-border rkx-card p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-extrabold rkx-text-primary">
                7-Day Platform Usage Trend
              </h2>
              <p className="text-xs rkx-text-muted">
                Real combined study minutes, mocks completed, and active students each day.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums rkx-text-muted">
              Last 7 days (IST)
            </span>
          </div>
          <div className="grid grid-cols-7 gap-2 sm:gap-4 items-end h-36 pt-2">
            {dailySeries.map((d) => {
              const pct = d.usageSeconds > 0 ? Math.max(10, Math.round((d.usageSeconds / dailyMaxUsage) * 100)) : 5;
              const isToday = d.label === 'Today';
              return (
                <div key={d.date} className="flex flex-col items-center gap-1.5 h-full justify-end">
                  <span className="text-[10px] font-mono tabular-nums rkx-text-muted">
                    {d.usageSeconds >= 60 ? `${Math.round(d.usageSeconds / 60)}m` : d.mocks > 0 ? `${d.mocks} mock` : '0m'}
                  </span>
                  <div className="w-full max-w-[44px] h-20 rounded-xl bg-black/10 dark:bg-white/6 flex items-end overflow-hidden">
                    <div
                      className={`w-full rounded-t-xl transition-all duration-300 ${
                        d.usageSeconds > 0 || d.mocks > 0
                          ? isToday
                            ? 'bg-gradient-to-t from-amber-500 to-orange-400'
                            : 'bg-gradient-to-t from-sky-600 to-cyan-400'
                          : 'bg-black/10 dark:bg-white/8'
                      }`}
                      style={{ height: `${pct}%` }}
                      title={`${d.label}: ${formatDuration(d.usageSeconds)} · ${d.activeStudents} active · ${d.mocks} mocks`}
                    />
                  </div>
                  <div className="text-center leading-tight">
                    <p className={`text-[11px] font-semibold ${isToday ? 'text-amber-400' : 'rkx-text-primary'}`}>
                      {d.label.split(' ')[0]}
                    </p>
                    <p className="text-[10px] font-mono tabular-nums rkx-text-muted">
                      {d.activeStudents} usr
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Personal My Rank Hero Card */}
      <div className="rounded-[24px] border border-amber-500/35 rkx-card p-5 sm:p-6">
        {studentProfile || myEntry ? (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <div
                  className="h-14 w-14 rounded-2xl flex items-center justify-center text-white font-display text-xl font-extrabold shrink-0 shadow-lg"
                  style={{ backgroundColor: myEntry?.avatarColor || studentProfile?.avatarColor || '#D97706' }}
                >
                  {(myEntry?.initials || (studentProfile?.displayName || 'RX').slice(0, 2)).toUpperCase()}
                </div>
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-lg sm:text-xl font-extrabold rkx-text-primary truncate">
                      {myEntry?.displayName || studentProfile?.displayName}
                    </h2>
                    <span className="text-xs font-semibold rkx-text-accent">You</span>
                    <span aria-hidden="true" className="rkx-text-muted">·</span>
                    <span className={`text-xs font-semibold ${getTierTextClass(myEntry?.tier || studentProfile?.tier || 'Aspirant')}`}>
                      {myEntry?.tier || studentProfile?.tier || 'Aspirant'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs rkx-text-muted">
                    <span className="font-mono tabular-nums">{myEntry?.playerTag || studentProfile?.playerTag}</span>
                    <button
                      type="button"
                      onClick={onEditName}
                      className="inline-flex items-center gap-1 font-semibold rkx-text-accent hover:underline"
                    >
                      <Edit3 className="h-3 w-3" />
                      Edit Name
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopyMyRank()}
                      className="inline-flex items-center gap-1 font-semibold rkx-text-primary hover:underline"
                    >
                      {copiedRank ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                      {copiedRank ? 'Copied' : 'Copy Rank'}
                    </button>
                    {(myEntry?.playerId || studentProfile?.playerId) && (
                      <button
                        type="button"
                        onClick={() => setSelectedPlayerId(myEntry?.playerId || studentProfile?.playerId || null)}
                        className="inline-flex items-center gap-1 font-semibold text-amber-500 hover:underline"
                      >
                        Full Stats
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-4 shrink-0">
                <div className="text-right">
                  <p className="text-[11px] rkx-text-muted">
                    {CATEGORIES.find((c) => c.id === category)?.label}
                  </p>
                  <p className="font-mono tabular-nums text-3xl sm:text-4xl font-extrabold text-amber-500 leading-none mt-1">
                    {myEntry ? `#${myEntry.rank}` : '—'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onStartPractice}
                  className="rounded-2xl rkx-cta-primary px-4 py-3 text-xs font-extrabold hover:opacity-95 whitespace-nowrap"
                >
                  Take Mock
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {[
                { label: 'Rank Points', val: (myEntry?.rankScore ?? studentProfile?.rankScore ?? 0).toLocaleString('en-IN') },
                { label: 'Study Time', val: formatDuration(myEntry?.totalUsageSeconds ?? studentProfile?.totalUsageSeconds ?? 0) },
                { label: 'Mocks Done', val: String(myEntry?.totalMocks ?? studentProfile?.totalMocks ?? 0) },
                { label: 'Accuracy', val: `${myEntry?.avgAccuracy ?? studentProfile?.avgAccuracy ?? 0}%` },
                { label: 'Daily Streak', val: `${myEntry?.currentStreak ?? studentProfile?.currentStreak ?? 0}d` },
              ].map((item) => (
                <div key={item.label} className="rounded-xl border rkx-border rkx-surface px-3 py-2 text-center">
                  <p className="font-mono tabular-nums text-sm sm:text-base font-extrabold rkx-text-primary">{item.val}</p>
                  <p className="text-[11px] rkx-text-muted">{item.label}</p>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="rkx-text-muted">Tier Progress</span>
                <span className="font-semibold text-amber-500">
                  {tierProg.needed > 0
                    ? `${tierProg.needed.toLocaleString('en-IN')} pts to ${tierProg.nextLabel}`
                    : 'Legend Tier Reached'}
                </span>
              </div>
              <div className="h-2 rounded-full bg-black/15 dark:bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-500 to-cyan-400 transition-all duration-500"
                  style={{ width: `${tierProg.pct}%` }}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-amber-500">Join {brandLabel} Rankings</p>
              <h2 className="font-display text-lg font-extrabold rkx-text-primary">
                Save your name to unlock automatic rank &amp; highest usage tracking
              </h2>
              <p className="text-xs rkx-text-muted">
                Every completed mock test and active study minute updates your live position automatically.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onEditName}
                className="rounded-2xl rkx-cta-primary px-5 py-3 text-xs font-extrabold hover:opacity-95"
              >
                Enter My Name
              </button>
              <button
                type="button"
                onClick={onStartPractice}
                className="rounded-2xl border rkx-border rkx-surface-2 px-4 py-3 text-xs font-semibold rkx-text-primary hover:border-amber-500/45"
              >
                Browse Mocks
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Main Ranking Table & Controls */}
      <div className="rounded-[24px] border rkx-border rkx-card p-4 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Interactive Category Segmented Tabs */}
          <div className="flex flex-wrap gap-1.5">
            {CATEGORIES.map((c) => {
              const Icon = c.icon;
              const active = category === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setCategory(c.id);
                    setVisibleCount(25);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all ${
                    active
                      ? 'rkx-cta-primary shadow-sm'
                      : 'rkx-surface-2 border rkx-border rkx-text-muted hover:border-amber-500/40'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{c.label}</span>
                  <span className="sm:hidden">{c.short}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Period Filter */}
            <div className="flex rounded-xl border rkx-border rkx-surface p-0.5 text-xs font-semibold">
              {PERIODS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setPeriod(p.id);
                    setVisibleCount(25);
                  }}
                  className={`rounded-lg px-3 py-1.5 transition-colors ${
                    period === p.id ? 'rkx-cta-primary' : 'rkx-text-muted'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Search */}
            <div className="flex items-center gap-2 rounded-xl border rkx-border rkx-surface px-3 focus-within:border-amber-500/60 min-w-[180px] flex-1 sm:flex-initial">
              <Search className="h-3.5 w-3.5 rkx-text-muted shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setVisibleCount(25);
                }}
                placeholder="Search student or tag..."
                className="w-full bg-transparent py-2 text-xs rkx-text-primary placeholder:opacity-50 focus:outline-none"
              />
              {search && (
                <button type="button" onClick={() => setSearch('')} aria-label="Clear search" className="rkx-text-muted">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Tier Filter Bar */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t rkx-border">
          <span className="text-[11px] rkx-text-muted mr-1">Filter tier:</span>
          {TIER_FILTERS.map((tier) => {
            const count = tier === 'All' ? data?.summary.totalStudents ?? 0 : data?.tierCounts?.[tier] ?? 0;
            const active = tierFilter === tier;
            return (
              <button
                key={tier}
                type="button"
                onClick={() => {
                  setTierFilter(tier);
                  setVisibleCount(25);
                }}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  active
                    ? 'bg-amber-500/20 text-amber-400 font-semibold'
                    : 'rkx-text-muted hover:rkx-text-primary'
                }`}
              >
                {tier}
                {data && <span className="ml-1 opacity-70 font-mono tabular-nums">{count}</span>}
              </button>
            );
          })}
        </div>

        {/* Loading / Error */}
        {loading && (
          <div className="py-14 flex flex-col items-center justify-center gap-2.5 rkx-text-muted">
            <Loader2 className="h-6 w-6 animate-spin rkx-text-accent" />
            <p className="text-xs font-medium">Loading live rankings...</p>
          </div>
        )}

        {!loading && error && (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 flex items-center justify-between gap-3 text-xs text-rose-500">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void fetchLeaderboard(false)}
              className="rounded-xl bg-rose-500/20 px-3 py-1.5 font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {/* Authentic Empty State (Zero Demo Data) */}
        {!loading && !error && entries.length === 0 && (
          <div className="py-14 text-center space-y-3">
            <div className="h-14 w-14 rounded-2xl bg-amber-500/15 text-amber-400 flex items-center justify-center mx-auto">
              <Trophy className="h-7 w-7" />
            </div>
            <h3 className="font-display text-lg font-extrabold rkx-text-primary">
              {hasNarrowFilter
                ? 'No students match your current filter'
                : period === 'all'
                  ? 'Be the Real #1 Ranker Today'
                  : `No activity recorded for ${period === 'today' ? 'today' : 'the last 7 days'} yet`}
            </h3>
            <p className="text-xs rkx-text-muted max-w-md mx-auto">
              {hasNarrowFilter
                ? 'Clear your search or tier filter to see the complete live leaderboard.'
                : 'Zero demo profiles are shown here. Enter your name and submit your first mock test to take the real #1 spot.'}
            </p>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
              {hasNarrowFilter ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setTierFilter('All');
                  }}
                  className="rounded-xl border rkx-border rkx-surface-2 px-5 py-2.5 text-xs font-semibold rkx-text-primary"
                >
                  Clear Filters
                </button>
              ) : (
                <>
                  {!studentProfile && (
                    <button
                      type="button"
                      onClick={onEditName}
                      className="rounded-xl rkx-cta-primary px-5 py-2.5 text-xs font-extrabold"
                    >
                      Enter Name &amp; Join
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onStartPractice}
                    className="rounded-xl border rkx-border rkx-surface-2 px-5 py-2.5 text-xs font-semibold rkx-text-primary"
                  >
                    Start First Mock Test
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Top 3 Champions Podium */}
        {!loading && !error && topThree.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
            {[
              topThree[1] ? { entry: topThree[1], pos: 2, orderCls: 'md:order-1 md:mt-5' } : null,
              { entry: topThree[0], pos: 1, orderCls: 'md:order-2' },
              topThree[2] ? { entry: topThree[2], pos: 3, orderCls: 'md:order-3 md:mt-7' } : null,
            ]
              .filter((x): x is { entry: LeaderboardEntry; pos: number; orderCls: string } => Boolean(x))
              .map(({ entry, pos, orderCls }) => {
                const metric = metricForCategory(entry, category);
                const isGold = pos === 1;
                const isSilver = pos === 2;
                const frameCls = isGold
                  ? 'border-amber-400/60 bg-gradient-to-b from-amber-500/18 via-amber-500/5 to-transparent shadow-lg'
                  : isSilver
                    ? 'border-slate-300/45 bg-gradient-to-b from-slate-300/12 to-transparent'
                    : 'border-orange-500/45 bg-gradient-to-b from-orange-500/12 to-transparent';
                return (
                  <button
                    key={entry.playerId}
                    type="button"
                    onClick={() => setSelectedPlayerId(entry.playerId)}
                    className={`w-full text-center rounded-2xl border p-5 space-y-3 transition-transform hover:-translate-y-0.5 ${frameCls} ${orderCls} ${
                      entry.isMe ? 'ring-2 ring-cyan-400/70' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span
                        className={`inline-flex items-center gap-1 font-extrabold ${
                          isGold ? 'text-amber-400' : isSilver ? 'text-slate-300' : 'text-orange-400'
                        }`}
                      >
                        {isGold ? <Crown className="h-3.5 w-3.5" /> : <Medal className="h-3.5 w-3.5" />}
                        Rank #{pos}
                      </span>
                      <span className={`text-[11px] font-semibold ${getTierTextClass(entry.tier)}`}>
                        {entry.tier}
                      </span>
                    </div>

                    <div
                      className={`mx-auto rounded-2xl flex items-center justify-center text-white font-display font-extrabold shadow-lg ${
                        isGold ? 'h-16 w-16 text-2xl' : 'h-14 w-14 text-lg'
                      }`}
                      style={{ backgroundColor: entry.avatarColor }}
                    >
                      {entry.initials}
                    </div>

                    <div>
                      <h3 className="font-display text-base font-extrabold rkx-text-primary truncate">
                        {entry.displayName} {entry.isMe && <span className="text-xs rkx-text-accent">(You)</span>}
                      </h3>
                      <p className="text-[11px] font-mono tabular-nums rkx-text-muted">{entry.playerTag}</p>
                    </div>

                    <div className="border-t border-b rkx-border py-2.5">
                      <p className={`font-mono tabular-nums font-extrabold ${isGold ? 'text-2xl text-amber-400' : 'text-xl rkx-text-primary'}`}>
                        {metric.primary}
                      </p>
                      <p className="text-[11px] rkx-text-muted mt-0.5">{metric.sub}</p>
                    </div>

                    <div className="flex items-center justify-between text-[11px] rkx-text-muted">
                      <span>{entry.totalMocks} mocks · {entry.avgAccuracy}% acc</span>
                      <span className="text-amber-500 font-semibold">View profile</span>
                    </div>
                  </button>
                );
              })}
          </div>
        )}

        {/* Ranked List (Clickable Rows with 7-Day Activity Sparkbar) */}
        {!loading && !error && listEntries.length > 0 && (
          <div className="divide-y rkx-border border rkx-border rounded-2xl overflow-hidden">
            {listEntries.map((entry) => {
              const metric = metricForCategory(entry, category);
              const barPct = Math.max(4, Math.min(100, Math.round((metric.numeric / leaderMaxNumeric) * 100)));
              return (
                <button
                  key={entry.playerId}
                  type="button"
                  onClick={() => setSelectedPlayerId(entry.playerId)}
                  className={`w-full text-left px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    entry.isMe
                      ? 'bg-cyan-500/10 hover:bg-cyan-500/15'
                      : 'rkx-surface hover:rkx-surface-2'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-8 text-center font-mono tabular-nums text-sm font-extrabold rkx-text-muted shrink-0">
                      #{entry.rank}
                    </div>
                    <div
                      className="h-10 w-10 rounded-xl flex items-center justify-center text-white text-xs font-extrabold shrink-0"
                      style={{ backgroundColor: entry.avatarColor }}
                    >
                      {entry.initials}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-bold rkx-text-primary truncate">{entry.displayName}</p>
                        {entry.isMe && <span className="text-[11px] font-bold rkx-text-accent">You</span>}
                        <span className={`text-[11px] font-medium ${getTierTextClass(entry.tier)}`}>
                          {entry.tier}
                        </span>
                      </div>
                      <div className="h-1.5 w-full max-w-[240px] rounded-full bg-black/15 dark:bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-amber-500 to-cyan-400"
                          style={{ width: `${barPct}%` }}
                        />
                      </div>
                      <p className="text-[11px] rkx-text-muted truncate">
                        {entry.totalMocks} mocks · {entry.totalQuestions.toLocaleString('en-IN')} Qs · {entry.avgAccuracy}% acc · Active {formatRelativeTime(entry.lastActiveAt)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4 pl-11 sm:pl-0 shrink-0">
                    <MiniWeekSpark values={entry.weeklyUsageSec} />
                    <div className="text-left sm:text-right min-w-[92px]">
                      <p className="font-mono tabular-nums text-base font-extrabold rkx-text-primary">{metric.primary}</p>
                      <p className="text-[10px] rkx-text-muted">{metric.sub}</p>
                    </div>
                    <ChevronRight className="h-4 w-4 rkx-text-muted hidden sm:block" />
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {!loading && !error && remainingCount > 0 && (
          <div className="text-center pt-1">
            <button
              type="button"
              onClick={() => setVisibleCount((n) => n + 25)}
              className="rounded-xl border rkx-border rkx-surface-2 px-5 py-2.5 text-xs font-semibold rkx-text-primary hover:border-amber-500/45"
            >
              Show More Students ({remainingCount} remaining)
            </button>
          </div>
        )}
      </div>

      {/* Live Recent Mock Submissions Feed */}
      <div className="rounded-[24px] border rkx-border rkx-card p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-500" />
            <h3 className="font-display text-base font-extrabold rkx-text-primary">
              Recent Mock Submissions
            </h3>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-500">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
            Live
          </span>
        </div>

        {!data || data.recentActivity.length === 0 ? (
          <p className="text-xs rkx-text-muted py-4 text-center">
            Real completed mock test submissions from students will appear here automatically.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {data.recentActivity.map((act) => (
              <button
                key={act.id}
                type="button"
                onClick={() => setSelectedPlayerId(act.playerId)}
                className="w-full text-left rounded-2xl border rkx-border rkx-surface p-3.5 flex items-center justify-between gap-3 hover:border-amber-500/45 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="h-9 w-9 rounded-xl flex items-center justify-center text-white text-xs font-extrabold shrink-0"
                    style={{ backgroundColor: act.avatarColor }}
                  >
                    {act.displayName.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold rkx-text-primary truncate">{act.displayName}</p>
                    <p className="text-[11px] rkx-text-muted truncate">{act.testTitle}</p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono tabular-nums text-xs font-bold text-emerald-500 inline-flex items-center justify-end gap-1">
                    <Award className="h-3 w-3" />
                    {act.accuracy}%
                  </p>
                  <p className="text-[11px] rkx-text-muted">
                    {act.score}/{act.maxScore} · {formatRelativeTime(act.submittedAt)}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Student Profile & Head-to-Head Compare Modal */}
      <StudentProfileModal
        playerId={selectedPlayerId}
        deviceId={deviceId}
        onClose={() => setSelectedPlayerId(null)}
        onRequireActivation={onRequireActivation}
      />
    </section>
  );
}
