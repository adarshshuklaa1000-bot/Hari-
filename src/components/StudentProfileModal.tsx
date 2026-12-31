import { useEffect, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  BookOpen,
  Clock,
  Flame,
  Loader2,
  Target,
  TrendingUp,
  Trophy,
  X,
} from 'lucide-react';
import { getAppCheckHeaders } from '../lib/firebase';
import { buildPortalSecurityHeaders } from '../lib/portalHeaders';
import type { LeaderboardCategory, LeaderboardPlayerDetailResponse } from '../types/raavankingx';

interface StudentProfileModalProps {
  playerId: string | null;
  deviceId: string;
  onClose: () => void;
  onRequireActivation?: () => void;
}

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

const RANK_LABELS: Array<{ id: LeaderboardCategory; label: string; icon: typeof Trophy }> = [
  { id: 'overall', label: 'Overall', icon: Trophy },
  { id: 'usage', label: 'Usage', icon: Clock },
  { id: 'score', label: 'Score', icon: TrendingUp },
  { id: 'accuracy', label: 'Accuracy', icon: Target },
  { id: 'streak', label: 'Streak', icon: Flame },
];

export function StudentProfileModal({
  playerId,
  deviceId,
  onClose,
  onRequireActivation,
}: StudentProfileModalProps) {
  const [data, setData] = useState<LeaderboardPlayerDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!playerId) {
      setData(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const headers = await getAppCheckHeaders();
        const res = await fetch(
          `/api/portal/leaderboard/player/${encodeURIComponent(playerId)}?deviceId=${encodeURIComponent(deviceId)}`,
          { headers: buildPortalSecurityHeaders(deviceId, headers) }
        );
        const json = (await res.json().catch(() => ({}))) as Partial<LeaderboardPlayerDetailResponse> & {
          error?: string;
          code?: string;
        };
        if (res.status === 403 && (json.code === 'KEY_REQUIRED' || json.code === 'DEVICE_BLOCKED')) {
          onRequireActivation?.();
          onClose();
          return;
        }
        if (!res.ok || !json.ok || !json.player) {
          throw new Error(json.error || 'Could not load student profile.');
        }
        if (!cancelled) setData(json as LeaderboardPlayerDetailResponse);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load profile.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [playerId, deviceId, onClose, onRequireActivation]);

  useEffect(() => {
    if (!playerId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [playerId, onClose]);

  if (!playerId) return null;

  const p = data?.player;
  const me = data?.me && p && data.me.playerId !== p.playerId ? data.me : null;
  const dailyMax = Math.max(60, ...(data?.daily || []).map((d) => d.usageSeconds));

  const compareRows =
    p && me
      ? [
          {
            label: 'Rank Score',
            themVal: p.rankScore,
            meVal: me.rankScore,
            themFmt: p.rankScore.toLocaleString('en-IN'),
            meFmt: me.rankScore.toLocaleString('en-IN'),
          },
          {
            label: 'Study Time',
            themVal: p.totalUsageSeconds,
            meVal: me.totalUsageSeconds,
            themFmt: formatDuration(p.totalUsageSeconds),
            meFmt: formatDuration(me.totalUsageSeconds),
          },
          {
            label: 'Mocks Done',
            themVal: p.totalMocks,
            meVal: me.totalMocks,
            themFmt: String(p.totalMocks),
            meFmt: String(me.totalMocks),
          },
          {
            label: 'Questions',
            themVal: p.totalQuestions,
            meVal: me.totalQuestions,
            themFmt: p.totalQuestions.toLocaleString('en-IN'),
            meFmt: me.totalQuestions.toLocaleString('en-IN'),
          },
          {
            label: 'Accuracy',
            themVal: p.avgAccuracy,
            meVal: me.avgAccuracy,
            themFmt: `${p.avgAccuracy}%`,
            meFmt: `${me.avgAccuracy}%`,
          },
          {
            label: 'Streak',
            themVal: p.currentStreak,
            meVal: me.currentStreak,
            themFmt: `${p.currentStreak}d`,
            meFmt: `${me.currentStreak}d`,
          },
        ]
      : [];

  return (
    <div
      className="fixed inset-0 z-[125] bg-black/78 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Student rank profile"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-[26px] border rkx-border rkx-card overflow-hidden shadow-2xl my-auto max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b rkx-border rkx-surface flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {p ? (
              <div
                className="h-12 w-12 rounded-2xl flex items-center justify-center text-white font-display text-lg font-extrabold shrink-0 shadow-md"
                style={{ backgroundColor: p.avatarColor }}
              >
                {p.initials}
              </div>
            ) : (
              <div className="h-12 w-12 rounded-2xl rkx-surface-2 animate-pulse shrink-0" />
            )}
            <div className="min-w-0">
              <h2 className="font-display text-lg sm:text-xl font-extrabold rkx-text-primary truncate">
                {p ? p.displayName : 'Loading Student...'}
                {p?.isMe && <span className="ml-2 text-xs rkx-text-accent">(You)</span>}
              </h2>
              {p && (
                <p className="text-xs rkx-text-muted flex flex-wrap items-center gap-2">
                  <span className="font-mono tabular-nums">{p.playerTag}</span>
                  <span aria-hidden="true">·</span>
                  <span>{p.tier}</span>
                  <span aria-hidden="true">·</span>
                  <span>Active {formatRelativeTime(p.lastActiveAt)}</span>
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile"
            className="h-9 w-9 rounded-xl border rkx-border rkx-surface-2 flex items-center justify-center rkx-text-muted hover:opacity-85 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 sm:p-6 space-y-6 overflow-y-auto">
          {loading && (
            <div className="py-12 flex flex-col items-center justify-center gap-2 rkx-text-muted">
              <Loader2 className="h-6 w-6 animate-spin rkx-text-accent" />
              <p className="text-xs font-medium">Loading live student analytics...</p>
            </div>
          )}

          {!loading && error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-400">
              {error}
            </div>
          )}

          {!loading && !error && p && data && (
            <>
              {/* Rank across all 5 categories */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold rkx-text-primary">Ranks Across Categories</span>
                  <span className="rkx-text-muted font-mono tabular-nums">
                    Out of {data.totalStudents.toLocaleString('en-IN')} students
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {RANK_LABELS.map(({ id, label, icon: Icon }) => {
                    const r = data.ranks[id];
                    return (
                      <div
                        key={id}
                        className="rounded-xl border rkx-border rkx-surface p-2.5 text-center space-y-1"
                      >
                        <Icon className="h-3.5 w-3.5 rkx-text-accent mx-auto" />
                        <p className="font-mono tabular-nums text-sm sm:text-base font-extrabold rkx-text-primary">
                          {r ? `#${r}` : '—'}
                        </p>
                        <p className="text-[10px] rkx-text-muted">{label}</p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 7-Day Real Usage Activity */}
              <div className="space-y-2.5 pt-1 border-t rkx-border">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold rkx-text-primary">
                    <BarChart3 className="h-4 w-4 text-amber-500" />
                    <span>7-Day Usage Activity</span>
                  </div>
                  <span className="text-xs font-mono tabular-nums rkx-text-muted">
                    Total {formatDuration(p.totalUsageSeconds)} · {p.activeDays} active days
                  </span>
                </div>
                <div className="grid grid-cols-7 gap-2 items-end h-28 pt-2">
                  {data.daily.map((d) => {
                    const pct = d.usageSeconds > 0 ? Math.max(10, Math.round((d.usageSeconds / dailyMax) * 100)) : 4;
                    return (
                      <div key={d.date} className="flex flex-col items-center gap-1.5 h-full justify-end">
                        <span className="text-[10px] font-mono tabular-nums rkx-text-muted">
                          {d.usageSeconds >= 60 ? `${Math.round(d.usageSeconds / 60)}m` : d.mocks > 0 ? `${d.mocks}m` : '0'}
                        </span>
                        <div className="w-full max-w-[32px] h-16 rounded-lg bg-black/15 dark:bg-white/8 flex items-end overflow-hidden">
                          <div
                            className={`w-full rounded-t-lg transition-all duration-300 ${
                              d.usageSeconds > 0 || d.mocks > 0
                                ? 'bg-gradient-to-t from-amber-500 to-sky-400'
                                : 'bg-white/10'
                            }`}
                            style={{ height: `${pct}%` }}
                            title={`${d.label}: ${formatDuration(d.usageSeconds)} · ${d.mocks} mocks · ${d.questions} Qs`}
                          />
                        </div>
                        <span className="text-[10px] rkx-text-muted truncate max-w-full">
                          {d.label.split(' ')[0]}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Head-to-Head Comparison with Caller */}
              {compareRows.length > 0 && me && (
                <div className="space-y-3 pt-1 border-t rkx-border">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold rkx-text-primary">Head-to-Head Compare</span>
                    <span className="rkx-text-muted">
                      <span className="text-amber-400 font-semibold">{p.displayName}</span>
                      {' vs '}
                      <span className="text-cyan-400 font-semibold">You</span>
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {compareRows.map((row) => {
                      const max = Math.max(1, row.themVal, row.meVal);
                      const themPct = Math.round((Math.max(0, row.themVal) / max) * 100);
                      const mePct = Math.round((Math.max(0, row.meVal) / max) * 100);
                      return (
                        <div key={row.label} className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                            <span className="text-amber-400 font-bold">{row.themFmt}</span>
                            <span className="rkx-text-muted font-sans font-medium">{row.label}</span>
                            <span className="text-cyan-400 font-bold">{row.meFmt}</span>
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            <div className="h-2 rounded-full bg-black/15 dark:bg-white/10 overflow-hidden flex justify-end">
                              <div
                                className="h-full rounded-full bg-amber-400"
                                style={{ width: `${themPct}%` }}
                              />
                            </div>
                            <div className="h-2 rounded-full bg-black/15 dark:bg-white/10 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-cyan-400"
                                style={{ width: `${mePct}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Recent Mocks by this student */}
              <div className="space-y-2.5 pt-1 border-t rkx-border">
                <div className="flex items-center gap-2 text-xs font-semibold rkx-text-primary">
                  <Activity className="h-4 w-4 text-emerald-500" />
                  <span>Recent Mock Attempts ({data.attempts.length})</span>
                </div>
                {data.attempts.length === 0 ? (
                  <div className="py-5 text-center text-xs rkx-text-muted flex items-center justify-center gap-2">
                    <BookOpen className="h-4 w-4 opacity-60" />
                    <span>Is student ne abhi tak koi mock submit nahi kiya hai.</span>
                  </div>
                ) : (
                  <div className="divide-y rkx-border border rkx-border rounded-2xl overflow-hidden">
                    {data.attempts.map((a) => (
                      <div
                        key={a.id}
                        className="px-4 py-3 rkx-surface flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold rkx-text-primary truncate">{a.testTitle}</p>
                          <p className="text-[11px] rkx-text-muted mt-0.5">
                            {a.correct}/{a.total} right · {formatDuration(a.durationSec)} ·{' '}
                            {formatRelativeTime(a.submittedAt)}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-mono tabular-nums text-xs font-bold text-emerald-500 inline-flex items-center gap-1">
                            <Award className="h-3 w-3" />
                            {a.accuracy}%
                          </p>
                          <p className="font-mono tabular-nums text-[10px] rkx-text-muted">
                            {a.score}/{a.maxScore}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
