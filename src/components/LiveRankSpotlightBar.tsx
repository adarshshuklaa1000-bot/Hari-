import { useEffect, useState } from 'react';
import { ChevronRight, Clock, Crown, Trophy, UserPlus } from 'lucide-react';
import { getAppCheckHeaders } from '../lib/firebase';
import { buildPortalSecurityHeaders } from '../lib/portalHeaders';
import type { LeaderboardResponse, StudentLeaderboardProfile } from '../types/raavankingx';

interface LiveRankSpotlightBarProps {
  deviceId: string;
  studentProfile: StudentLeaderboardProfile | null;
  refreshVersion: number;
  onOpenLeaderboard: () => void;
  onEnterName: () => void;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  return `${m}m`;
}

export function LiveRankSpotlightBar({
  deviceId,
  studentProfile,
  refreshVersion,
  onOpenLeaderboard,
  onEnterName,
}: LiveRankSpotlightBarProps) {
  const [data, setData] = useState<LeaderboardResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const headers = await getAppCheckHeaders();
        const res = await fetch(
          `/api/portal/leaderboard?deviceId=${encodeURIComponent(deviceId)}&category=overall&period=all`,
          { headers: buildPortalSecurityHeaders(deviceId, headers) }
        );
        if (!res.ok) return;
        const json = (await res.json()) as LeaderboardResponse;
        if (!cancelled && json?.ok) setData(json);
      } catch {
        // silent fail for spotlight bar
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [deviceId, refreshVersion]);

  const topOverall = data?.champions?.overall ?? data?.entries?.[0] ?? null;
  const topUsage = data?.champions?.usage ?? null;
  const myEntry = data?.myEntry ?? null;
  const totalStudents = data?.summary?.totalStudents ?? 0;

  if (!data) return null;

  return (
    <div className="rounded-2xl border rkx-border rkx-card p-3.5 sm:px-5 sm:py-4">
      {totalStudents === 0 ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
              <Trophy className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold rkx-text-primary truncate">
                Live Rankings &amp; Highest Usage Board Ready
              </p>
              <p className="text-[11px] rkx-text-muted truncate">
                Zero demo data — apna naam save karein aur real #1 rank hasil karein.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!studentProfile && (
              <button
                type="button"
                onClick={onEnterName}
                className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-primary px-3.5 py-2 text-xs font-bold hover:opacity-95"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Join Ranks
              </button>
            )}
            <button
              type="button"
              onClick={onOpenLeaderboard}
              className="inline-flex items-center gap-1 rounded-xl border rkx-border rkx-surface-2 px-3 py-2 text-xs font-semibold rkx-text-primary hover:border-amber-500/45"
            >
              View Board
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 min-w-0">
            {topOverall && (
              <button
                type="button"
                onClick={onOpenLeaderboard}
                className="flex items-center gap-3 text-left min-w-0 group"
              >
                <div
                  className="h-9 w-9 rounded-xl flex items-center justify-center text-white text-xs font-extrabold shrink-0"
                  style={{ backgroundColor: topOverall.avatarColor }}
                >
                  {topOverall.initials}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] text-amber-500 font-semibold flex items-center gap-1">
                    <Crown className="h-3 w-3 shrink-0" />
                    <span>#1 Overall Ranker</span>
                  </p>
                  <p className="text-xs sm:text-sm font-bold rkx-text-primary truncate group-hover:text-amber-500 transition-colors">
                    {topOverall.displayName}{' '}
                    <span className="font-mono tabular-nums text-[11px] font-medium rkx-text-muted">
                      · {topOverall.rankScore.toLocaleString('en-IN')} pts
                    </span>
                  </p>
                </div>
              </button>
            )}

            {topUsage && (
              <button
                type="button"
                onClick={onOpenLeaderboard}
                className="flex items-center gap-3 text-left min-w-0 group sm:border-l rkx-border sm:pl-3.5"
              >
                <div
                  className="h-9 w-9 rounded-xl flex items-center justify-center text-white text-xs font-extrabold shrink-0"
                  style={{ backgroundColor: topUsage.avatarColor }}
                >
                  {topUsage.initials}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] text-sky-400 font-semibold flex items-center gap-1">
                    <Clock className="h-3 w-3 shrink-0" />
                    <span>Highest Usage Leader</span>
                  </p>
                  <p className="text-xs sm:text-sm font-bold rkx-text-primary truncate group-hover:text-sky-400 transition-colors">
                    {topUsage.displayName}{' '}
                    <span className="font-mono tabular-nums text-[11px] font-medium rkx-text-muted">
                      · {formatDuration(topUsage.totalUsageSeconds)}
                    </span>
                  </p>
                </div>
              </button>
            )}
          </div>

          <div className="flex items-center justify-between lg:justify-end gap-3 pt-2.5 lg:pt-0 border-t lg:border-t-0 rkx-border shrink-0">
            {studentProfile ? (
              <div className="text-left lg:text-right">
                <p className="text-[11px] rkx-text-muted truncate max-w-[140px]">
                  Your Rank ({studentProfile.displayName})
                </p>
                <p className="font-mono tabular-nums text-xs sm:text-sm font-extrabold rkx-text-accent">
                  {myEntry ? `#${myEntry.rank} of ${totalStudents}` : `Unranked · ${totalStudents} total`}
                </p>
              </div>
            ) : (
              <button
                type="button"
                onClick={onEnterName}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-500 hover:bg-amber-500/20"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Save Name
              </button>
            )}

            <button
              type="button"
              onClick={onOpenLeaderboard}
              className="inline-flex items-center gap-1 rounded-xl rkx-cta-primary px-3.5 py-2 text-xs font-bold hover:opacity-95 whitespace-nowrap"
            >
              <Trophy className="h-3.5 w-3.5" />
              All Ranks
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
