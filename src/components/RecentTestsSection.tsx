import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bookmark,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock,
  Flag,
  FolderOpen,
  Layers,
  Loader2,
  Lock,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import { getAppCheckHeaders } from '../lib/firebase';
import { buildPortalSecurityHeaders } from '../lib/portalHeaders';
import type { LeaderboardAttemptSubmitResult } from '../types/raavankingx';

export interface RecentBatch {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  badge: string;
}

export interface RecentSubject {
  id: string;
  title: string;
  icon: string;
  batch: string;
}

export interface RecentGroup {
  id: string;
  title: string;
  subject: string;
  icon: string;
}

export interface RecentTopic {
  id: string;
  group: string;
  part: string;
  title: string;
  icon: string;
  duration: string;
  timeSeconds: number;
  n: number;
}

interface RecentCatalogResponse {
  ok: boolean;
  totalBatches: number;
  totalSubjects: number;
  totalSets: number;
  totalQuestions: number;
  batches: RecentBatch[];
  subjects: RecentSubject[];
  groups: RecentGroup[];
  topics: RecentTopic[];
}

interface ParsedQuestion {
  id: string;
  qEn: string;
  qHi: string;
  qImages: string[];
  tag: string;
  opts: Array<{ en: string; hi: string }>;
  ans: number;
  solEn: string;
  solHi: string;
}

interface SavedProgressMap {
  [topicId: string]: {
    score: number;
    maxScore: number;
    correct: number;
    wrong: number;
    skipped: number;
    accuracy: number;
    attemptedAt: string;
  };
}

export interface RecentTestsStats {
  totalBatches: number;
  totalSets: number;
  totalQuestions: number;
}

export interface RecentTestAttemptPayload {
  attemptId: string;
  testTitle: string;
  source: 'recent';
  mode: 'exam' | 'practice';
  total: number;
  correct: number;
  wrong: number;
  score: number;
  maxScore: number;
  durationSec: number;
}

interface RecentTestsSectionProps {
  deviceId: string;
  brandName: string;
  onRequireActivation?: () => void;
  onActiveTestChange?: (active: boolean) => void;
  onStatsLoaded?: (stats: RecentTestsStats) => void;
  onEnsureStudentName?: (testTitle: string, proceed: () => void) => boolean;
  onAttemptSubmitted?: (payload: RecentTestAttemptPayload) => Promise<LeaderboardAttemptSubmitResult | null>;
  onOpenLeaderboard?: () => void;
}

const PROGRESS_KEY = 'rkx_recent_tests_progress_v1';
const BOOKMARKS_KEY = 'rkx_recent_tests_bookmarks_v1';
const LABELS = ['A', 'B', 'C', 'D', 'E', 'F'];
const MARK_CORRECT = 2;
const MARK_WRONG = -0.5;

function loadProgressMap(): SavedProgressMap {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    return raw ? (JSON.parse(raw) as SavedProgressMap) : {};
  } catch {
    return {};
  }
}

function saveProgressMap(next: SavedProgressMap) {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

function loadBookmarkIds(): string[] {
  try {
    const raw = localStorage.getItem(BOOKMARKS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveBookmarkIds(ids: string[]) {
  try {
    localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(ids.slice(0, 500)));
  } catch {
    // ignore
  }
}

function formatTimer(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function formatBrandText(raw: string, brand: string): string {
  if (!raw) return '';
  const target = (brand || 'RaavanKingX').trim() || 'RaavanKingX';
  const replaced = raw.replace(
    /pareeksha\s*kendra|\bpareeksha\b|\bankit\s*prep\b|\bankitprep\b|\bsph\b/gi,
    target
  );
  return replaced.replace(new RegExp(`${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s+${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})+`, 'gi'), target);
}

export function RecentTestsSection({
  deviceId,
  brandName,
  onRequireActivation,
  onActiveTestChange,
  onStatsLoaded,
  onEnsureStudentName,
  onAttemptSubmitted,
  onOpenLeaderboard,
}: RecentTestsSectionProps) {
  const onStatsLoadedRef = useRef(onStatsLoaded);
  onStatsLoadedRef.current = onStatsLoaded;
  const brandify = useCallback((text: string) => formatBrandText(text, brandName), [brandName]);
  const [catalog, setCatalog] = useState<RecentCatalogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // Drill-down navigation state
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [expandedAllBatches, setExpandedAllBatches] = useState(false);

  // Mode chooser modal state
  const [pendingTopic, setPendingTopic] = useState<{ topic: RecentTopic; subjectId: string } | null>(null);
  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);

  // Active CBT Runner state
  const [activeSession, setActiveSession] = useState<{
    topic: RecentTopic;
    subjectId: string;
    mode: 'exam' | 'practice';
    questions: ParsedQuestion[];
    answers: Record<number, number>;
    marked: Record<number, boolean>;
    currentIdx: number;
    timeLeft: number;
    startedAtMs: number;
    submitted: boolean;
  } | null>(null);
  const [rankResult, setRankResult] = useState<LeaderboardAttemptSubmitResult | null>(null);
  const submittedAttemptRef = useRef<string | null>(null);
  const [reviewMode, setReviewMode] = useState(false);
  const [reviewFilter, setReviewFilter] = useState<'all' | 'correct' | 'wrong' | 'skip'>('all');
  const [reviewIdx, setReviewIdx] = useState(0);
  const [langMode, setLangMode] = useState<'both' | 'en' | 'hi'>('both');
  const [fontPx, setFontPx] = useState(15);

  const [progressMap, setProgressMap] = useState<SavedProgressMap>(() => loadProgressMap());
  const [bookmarkIds, setBookmarkIds] = useState<string[]>(() => loadBookmarkIds());

  useEffect(() => {
    onActiveTestChange?.(Boolean(activeSession));
  }, [activeSession, onActiveTestChange]);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch(
        `/api/portal/recent-tests/catalog?deviceId=${encodeURIComponent(deviceId)}`,
        { headers: buildPortalSecurityHeaders(deviceId, appCheckHeaders) }
      );
      const data = (await res.json().catch(() => ({}))) as Partial<RecentCatalogResponse> & {
        error?: string;
        code?: string;
      };
      if (res.status === 403 && (data.code === 'KEY_REQUIRED' || data.code === 'DEVICE_BLOCKED')) {
        onRequireActivation?.();
        return;
      }
      if (!res.ok || !Array.isArray(data.batches)) {
        throw new Error(data.error || `Failed to load recent tests (HTTP ${res.status})`);
      }
      const loaded = data as RecentCatalogResponse;
      setCatalog(loaded);
      onStatsLoadedRef.current?.({
        totalBatches: loaded.totalBatches ?? loaded.batches.length,
        totalSets: loaded.totalSets ?? loaded.topics.length,
        totalQuestions: loaded.totalQuestions ?? 0,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load recent test series.');
    } finally {
      setLoading(false);
    }
  }, [deviceId, onRequireActivation]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  // Countdown timer in Exam mode
  useEffect(() => {
    if (!activeSession || activeSession.mode !== 'exam' || activeSession.submitted) return;
    const timer = window.setInterval(() => {
      setActiveSession((prev) => {
        if (!prev || prev.submitted) return prev;
        if (prev.timeLeft <= 1) {
          window.clearInterval(timer);
          return { ...prev, timeLeft: 0, submitted: true };
        }
        return { ...prev, timeLeft: prev.timeLeft - 1 };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeSession?.mode, activeSession?.submitted, activeSession?.topic.id]);

  // Persist result whenever submitted
  useEffect(() => {
    if (!activeSession || !activeSession.submitted) return;
    let correct = 0;
    let wrong = 0;
    let skipped = 0;
    activeSession.questions.forEach((q, idx) => {
      const pick = activeSession.answers[idx];
      if (pick === undefined) skipped += 1;
      else if (pick === q.ans) correct += 1;
      else wrong += 1;
    });
    const score = Number((correct * MARK_CORRECT + wrong * MARK_WRONG).toFixed(2));
    const maxScore = activeSession.questions.length * MARK_CORRECT;
    const attempted = correct + wrong;
    const accuracy = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
    const nextMap: SavedProgressMap = {
      ...progressMap,
      [activeSession.topic.id]: {
        score,
        maxScore,
        correct,
        wrong,
        skipped,
        accuracy,
        attemptedAt: new Date().toISOString(),
      },
    };
    setProgressMap(nextMap);
    saveProgressMap(nextMap);
    const attemptKey = `recent_${activeSession.topic.id}_${activeSession.startedAtMs}`;
    if (submittedAttemptRef.current !== attemptKey && onAttemptSubmitted) {
      submittedAttemptRef.current = attemptKey;
      const durationSec = Math.max(1, Math.round((Date.now() - activeSession.startedAtMs) / 1000));
      void onAttemptSubmitted({
        attemptId: attemptKey,
        testTitle: brandify(activeSession.topic.title),
        source: 'recent',
        mode: activeSession.mode,
        total: activeSession.questions.length,
        correct,
        wrong,
        score,
        maxScore,
        durationSec,
      }).then((res) => {
        if (res) setRankResult(res);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSession?.submitted, activeSession?.topic.id]);

  // Precomputed lookup stats
  const statsByBatch = useMemo(() => {
    const map = new Map<string, { subjectsCount: number; setsCount: number; qCount: number; doneCount: number }>();
    if (!catalog) return map;
    const subjectToBatch = new Map<string, string>();
    for (const s of catalog.subjects) {
      subjectToBatch.set(s.id, s.batch);
      const cur = map.get(s.batch) || { subjectsCount: 0, setsCount: 0, qCount: 0, doneCount: 0 };
      cur.subjectsCount += 1;
      map.set(s.batch, cur);
    }
    const groupToBatch = new Map<string, string>();
    for (const g of catalog.groups) {
      const bid = subjectToBatch.get(g.subject);
      if (bid) groupToBatch.set(g.id, bid);
    }
    for (const t of catalog.topics) {
      const bid = groupToBatch.get(t.group);
      if (!bid) continue;
      const cur = map.get(bid) || { subjectsCount: 0, setsCount: 0, qCount: 0, doneCount: 0 };
      cur.setsCount += 1;
      cur.qCount += t.n || 0;
      if (progressMap[t.id]) cur.doneCount += 1;
      map.set(bid, cur);
    }
    return map;
  }, [catalog, progressMap]);

  const statsBySubject = useMemo(() => {
    const map = new Map<string, { groupsCount: number; setsCount: number; qCount: number }>();
    if (!catalog) return map;
    const groupToSubject = new Map<string, string>();
    for (const g of catalog.groups) {
      groupToSubject.set(g.id, g.subject);
      const cur = map.get(g.subject) || { groupsCount: 0, setsCount: 0, qCount: 0 };
      cur.groupsCount += 1;
      map.set(g.subject, cur);
    }
    for (const t of catalog.topics) {
      const sid = groupToSubject.get(t.group);
      if (!sid) continue;
      const cur = map.get(sid) || { groupsCount: 0, setsCount: 0, qCount: 0 };
      cur.setsCount += 1;
      cur.qCount += t.n || 0;
      map.set(sid, cur);
    }
    return map;
  }, [catalog]);

  const groupToSubjectMap = useMemo(() => {
    const m = new Map<string, string>();
    if (!catalog) return m;
    for (const g of catalog.groups) m.set(g.id, g.subject);
    return m;
  }, [catalog]);

  const selectedBatch = catalog?.batches.find((b) => b.id === selectedBatchId) || null;
  const selectedSubject = catalog?.subjects.find((s) => s.id === selectedSubjectId) || null;
  const selectedGroup = catalog?.groups.find((g) => g.id === selectedGroupId) || null;

  const batchSubjects = useMemo(
    () => (catalog && selectedBatchId ? catalog.subjects.filter((s) => s.batch === selectedBatchId) : []),
    [catalog, selectedBatchId]
  );

  const subjectGroups = useMemo(
    () => (catalog && selectedSubjectId ? catalog.groups.filter((g) => g.subject === selectedSubjectId) : []),
    [catalog, selectedSubjectId]
  );

  const groupTopics = useMemo(
    () => (catalog && selectedGroupId ? catalog.topics.filter((t) => t.group === selectedGroupId) : []),
    [catalog, selectedGroupId]
  );

  const normalizedSearch = search.trim().toLowerCase();

  const filteredBatches = useMemo(() => {
    if (!catalog) return [];
    if (!normalizedSearch) return catalog.batches;
    return catalog.batches.filter(
      (b) =>
        b.title.toLowerCase().includes(normalizedSearch) ||
        b.subtitle.toLowerCase().includes(normalizedSearch) ||
        catalog.subjects.some(
          (s) => s.batch === b.id && s.title.toLowerCase().includes(normalizedSearch)
        )
    );
  }, [catalog, normalizedSearch]);

  const matchingTopicsQuick = useMemo(() => {
    if (!catalog || normalizedSearch.length < 2) return [];
    const results: Array<{ topic: RecentTopic; subjectId: string }> = [];
    for (const t of catalog.topics) {
      if (t.title.toLowerCase().includes(normalizedSearch) || t.part.toLowerCase().includes(normalizedSearch)) {
        const sid = groupToSubjectMap.get(t.group);
        if (sid) results.push({ topic: t, subjectId: sid });
      }
      if (results.length >= 12) break;
    }
    return results;
  }, [catalog, normalizedSearch, groupToSubjectMap]);

  async function launchTestNow(topic: RecentTopic, subjectId: string, mode: 'exam' | 'practice') {
    setLaunching(true);
    setLaunchError(null);
    setRankResult(null);
    try {
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch(
        `/api/portal/recent-tests/questions?subjectId=${encodeURIComponent(subjectId)}&topicId=${encodeURIComponent(
          topic.id
        )}&deviceId=${encodeURIComponent(deviceId)}`,
        { headers: buildPortalSecurityHeaders(deviceId, appCheckHeaders) }
      );
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        questions?: ParsedQuestion[];
        error?: string;
        code?: string;
      };
      if (res.status === 403 && (data.code === 'KEY_REQUIRED' || data.code === 'DEVICE_BLOCKED')) {
        setPendingTopic(null);
        onRequireActivation?.();
        return;
      }
      if (!res.ok || !Array.isArray(data.questions) || data.questions.length === 0) {
        throw new Error(data.error || 'Could not load questions for this test.');
      }
      setPendingTopic(null);
      setReviewMode(false);
      setReviewFilter('all');
      setReviewIdx(0);
      setActiveSession({
        topic,
        subjectId,
        mode,
        questions: data.questions,
        answers: {},
        marked: {},
        currentIdx: 0,
        timeLeft: Math.max(60, topic.timeSeconds || data.questions.length * 36),
        startedAtMs: Date.now(),
        submitted: false,
      });
    } catch (err) {
      setLaunchError(err instanceof Error ? err.message : 'Unable to start test.');
    } finally {
      setLaunching(false);
    }
  }

  function launchTest(topic: RecentTopic, subjectId: string, mode: 'exam' | 'practice') {
    if (onEnsureStudentName) {
      const allowed = onEnsureStudentName(brandify(topic.title), () => {
        void launchTestNow(topic, subjectId, mode);
      });
      if (!allowed) return;
    }
    void launchTestNow(topic, subjectId, mode);
  }

  function toggleBookmark(qid: string) {
    setBookmarkIds((prev) => {
      const next = prev.includes(qid) ? prev.filter((x) => x !== qid) : [qid, ...prev];
      saveBookmarkIds(next);
      return next;
    });
  }

  // =========================================================================
  // ACTIVE TEST RUNNER / RESULT / REVIEW (Matching Portal UI)
  // =========================================================================
  if (activeSession) {
    const total = activeSession.questions.length;
    const stats = (() => {
      let correct = 0;
      let wrong = 0;
      let skipped = 0;
      activeSession.questions.forEach((q, idx) => {
        const pick = activeSession.answers[idx];
        if (pick === undefined) skipped += 1;
        else if (pick === q.ans) correct += 1;
        else wrong += 1;
      });
      const score = Number((correct * MARK_CORRECT + wrong * MARK_WRONG).toFixed(2));
      const attempted = correct + wrong;
      const accuracy = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
      return { correct, wrong, skipped, score, maxScore: total * MARK_CORRECT, accuracy };
    })();

    const renderBilingual = (en: string, hi: string) => {
      const cleanEn = brandify(en);
      const cleanHi = brandify(hi);
      return (
        <>
          {langMode !== 'hi' && cleanEn && <div className="whitespace-pre-line">{cleanEn}</div>}
          {langMode !== 'en' && cleanHi && (
            <div className={`whitespace-pre-line ${langMode === 'both' && cleanEn ? 'mt-2 opacity-90' : ''}`}>
              {cleanHi}
            </div>
          )}
          {!cleanEn && !cleanHi && null}
        </>
      );
    };

    // RESULT SUMMARY
    if (activeSession.submitted && !reviewMode) {
      return (
        <section className="rounded-[24px] border rkx-card p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setActiveSession(null)}
              className="inline-flex items-center gap-2 rounded-xl border rkx-border rkx-surface-2 px-3.5 py-2 text-xs font-semibold rkx-text-primary"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Recent Tests
            </button>
            <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 px-3 py-1 text-xs font-bold text-emerald-500">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Test Submitted
            </span>
          </div>

          <div className="text-center space-y-2 py-2">
            <Trophy className="h-12 w-12 text-amber-400 mx-auto" />
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold rkx-text-primary">
              {brandify(activeSession.topic.title)}
            </h2>
            <p className="text-xs rkx-text-muted">
              {brandName} · Marking +{MARK_CORRECT} / {MARK_WRONG}
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { label: 'Score', value: `${stats.score}/${stats.maxScore}`, color: 'rkx-text-accent' },
              { label: 'Correct', value: String(stats.correct), color: 'text-emerald-500' },
              { label: 'Wrong', value: String(stats.wrong), color: 'text-rose-500' },
              { label: 'Skipped', value: String(stats.skipped), color: 'rkx-text-muted' },
              { label: 'Accuracy', value: `${stats.accuracy}%`, color: 'rkx-text-brand-accent' },
            ].map((box) => (
              <div key={box.label} className="rounded-2xl border rkx-border rkx-surface p-4 text-center">
                <div className={`font-mono-tabular text-xl sm:text-2xl font-black ${box.color}`}>{box.value}</div>
                <div className="text-[11px] font-semibold rkx-text-muted mt-0.5">{box.label}</div>
              </div>
            ))}
          </div>

          {rankResult && (
            <div className="rounded-2xl border border-amber-400/45 bg-gradient-to-r from-amber-500/15 via-cyan-500/10 to-amber-500/15 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-amber-400 text-slate-950 font-mono-tabular font-black text-sm flex items-center justify-center shrink-0">
                  #{rankResult.rank}
                </div>
                <div>
                  <p className="text-xs sm:text-sm font-extrabold rkx-text-primary">
                    Live Rank Updated for {rankResult.profile.displayName}!
                  </p>
                  <p className="text-[11px] rkx-text-muted">
                    +{rankResult.pointsEarned} Rank Pts · Tier: {rankResult.profile.tier}
                    {rankResult.rankDelta > 0 ? ` · Climbed +${rankResult.rankDelta}` : ''}
                  </p>
                </div>
              </div>
              {onOpenLeaderboard && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveSession(null);
                    onOpenLeaderboard();
                  }}
                  className="rounded-xl rkx-cta-primary px-4 py-2 text-xs font-extrabold uppercase tracking-wider"
                >
                  View Ranks
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                setReviewMode(true);
                setReviewFilter('all');
                setReviewIdx(0);
              }}
              className="inline-flex items-center gap-2 rounded-xl rkx-cta-primary px-5 py-3 text-xs font-extrabold uppercase tracking-wider"
            >
              <BookOpen className="h-4 w-4" />
              Review Answers
            </button>
            <button
              type="button"
              onClick={() =>
                setActiveSession({
                  ...activeSession,
                  answers: {},
                  marked: {},
                  currentIdx: 0,
                  timeLeft: Math.max(60, activeSession.topic.timeSeconds || total * 36),
                  submitted: false,
                })
              }
              className="inline-flex items-center gap-2 rounded-xl border rkx-border rkx-surface-2 px-5 py-3 text-xs font-extrabold uppercase tracking-wider rkx-text-primary"
            >
              <RotateCcw className="h-4 w-4" />
              Retake Test
            </button>
          </div>
        </section>
      );
    }

    // REVIEW MODE
    if (activeSession.submitted && reviewMode) {
      const filteredIndexes = activeSession.questions
        .map((q, idx) => ({ q, idx }))
        .filter(({ q, idx }) => {
          const pick = activeSession.answers[idx];
          if (reviewFilter === 'correct') return pick === q.ans;
          if (reviewFilter === 'wrong') return pick !== undefined && pick !== q.ans;
          if (reviewFilter === 'skip') return pick === undefined;
          return true;
        })
        .map((x) => x.idx);
      const safePos = filteredIndexes.length > 0 ? Math.min(reviewIdx, filteredIndexes.length - 1) : 0;
      const qIdx = filteredIndexes[safePos];
      const q = qIdx !== undefined ? activeSession.questions[qIdx] : null;
      const userPick = qIdx !== undefined ? activeSession.answers[qIdx] : undefined;

      return (
        <section className="space-y-4">
          <div className="rounded-2xl border rkx-card p-4 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setReviewMode(false)}
              className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-3 py-2 text-xs font-semibold rkx-text-primary"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Summary
            </button>
            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', 'correct', 'wrong', 'skip'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => {
                    setReviewFilter(f);
                    setReviewIdx(0);
                  }}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold capitalize ${
                    reviewFilter === f ? 'rkx-cta-primary' : 'border rkx-border rkx-surface rkx-text-muted'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {q ? (
            <div className="rounded-[24px] border rkx-card p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-extrabold rkx-text-accent">
                    Q {qIdx + 1} / {total}
                  </span>
                  <span
                    className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${
                      userPick === undefined
                        ? 'bg-slate-500/20 rkx-text-muted'
                        : userPick === q.ans
                          ? 'bg-emerald-500/20 text-emerald-500'
                          : 'bg-rose-500/20 text-rose-500'
                    }`}
                  >
                    {userPick === undefined ? 'Skipped' : userPick === q.ans ? 'Correct' : 'Wrong'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => toggleBookmark(q.id)}
                  className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1 text-xs font-bold ${
                    bookmarkIds.includes(q.id)
                      ? 'border-amber-400 bg-amber-500/15 text-amber-500'
                      : 'rkx-border rkx-surface rkx-text-muted'
                  }`}
                >
                  <Bookmark className="h-3.5 w-3.5" />
                  {bookmarkIds.includes(q.id) ? 'Saved' : 'Save'}
                </button>
              </div>

              <div className="font-medium leading-relaxed rkx-text-primary" style={{ fontSize: `${fontPx}px` }}>
                {renderBilingual(q.qEn, q.qHi)}
              </div>
              {q.qImages.length > 0 && (
                <div className="flex flex-wrap gap-3">
                  {q.qImages.map((src, i) => (
                    <img
                      key={i}
                      src={src}
                      alt={`Question diagram ${i + 1}`}
                      referrerPolicy="no-referrer"
                      className="max-h-56 rounded-xl border rkx-border bg-white p-1"
                    />
                  ))}
                </div>
              )}

              <div className="space-y-2.5">
                {q.opts.map((opt, oi) => {
                  const isCorrect = oi === q.ans;
                  const isPicked = oi === userPick;
                  return (
                    <div
                      key={oi}
                      className={`rounded-2xl border p-3.5 flex items-start gap-3 text-sm ${
                        isCorrect
                          ? 'border-emerald-500 bg-emerald-500/15 rkx-text-primary'
                          : isPicked
                            ? 'border-rose-500 bg-rose-500/15 rkx-text-primary'
                            : 'rkx-border rkx-surface rkx-text-primary'
                      }`}
                    >
                      <span className="h-6 w-6 rounded-lg bg-black/15 dark:bg-white/10 text-xs font-extrabold flex items-center justify-center shrink-0">
                        {LABELS[oi] || oi + 1}
                      </span>
                      <div className="flex-1 min-w-0">{renderBilingual(opt.en, opt.hi)}</div>
                      {isCorrect && <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />}
                      {!isCorrect && isPicked && <XCircle className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />}
                    </div>
                  );
                })}
              </div>

              {(q.solEn || q.solHi) && (
                <div className="rounded-2xl border border-cyan-500/35 bg-cyan-500/10 p-4 text-xs sm:text-sm space-y-1 rkx-text-primary">
                  <div className="font-extrabold uppercase tracking-wider text-[11px] rkx-text-accent">Explanation</div>
                  {renderBilingual(q.solEn, q.solHi)}
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  disabled={safePos <= 0}
                  onClick={() => setReviewIdx((i) => Math.max(0, i - 1))}
                  className="rounded-xl border rkx-border rkx-surface-2 px-4 py-2 text-xs font-bold rkx-text-primary disabled:opacity-40"
                >
                  ← Prev
                </button>
                <span className="text-xs rkx-text-muted font-mono-tabular">
                  {safePos + 1} / {filteredIndexes.length}
                </span>
                <button
                  type="button"
                  disabled={safePos >= filteredIndexes.length - 1}
                  onClick={() => setReviewIdx((i) => Math.min(filteredIndexes.length - 1, i + 1))}
                  className="rounded-xl rkx-cta-primary px-4 py-2 text-xs font-bold disabled:opacity-40"
                >
                  Next →
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border rkx-card p-8 text-center text-sm rkx-text-muted">
              No questions in this filter.
            </div>
          )}
        </section>
      );
    }

    // LIVE TEST (EXAM OR PRACTICE)
    const q = activeSession.questions[activeSession.currentIdx];
    const picked = activeSession.answers[activeSession.currentIdx];
    const isPracticeRevealed = activeSession.mode === 'practice' && picked !== undefined;

    return (
      <section className="space-y-4">
        {/* Top Bar */}
        <div className="rounded-2xl border rkx-card p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setActiveSession(null)}
              className="rounded-xl border rkx-border rkx-surface-2 px-3 py-1.5 text-xs font-semibold rkx-text-primary shrink-0"
            >
              Exit
            </button>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold rkx-text-primary truncate">{brandify(activeSession.topic.title)}</p>
              <p className="text-[10px] rkx-text-muted uppercase tracking-wider">
                {activeSession.mode === 'exam' ? 'Exam Mode (+2 / -0.5)' : 'Practice Mode (Instant Answer)'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl border rkx-border rkx-surface p-0.5 text-[10px] font-bold">
              {(['both', 'en', 'hi'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setLangMode(m)}
                  className={`rounded-lg px-2 py-1 ${
                    langMode === m ? 'rkx-cta-primary' : 'rkx-text-muted'
                  }`}
                >
                  {m === 'both' ? 'EN+HI' : m.toUpperCase()}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setFontPx((f) => Math.max(13, f - 1))}
              className="rounded-lg border rkx-border rkx-surface px-2 py-1 text-[11px] font-bold rkx-text-primary"
            >
              A-
            </button>
            <button
              type="button"
              onClick={() => setFontPx((f) => Math.min(22, f + 1))}
              className="rounded-lg border rkx-border rkx-surface px-2 py-1 text-[11px] font-bold rkx-text-primary"
            >
              A+
            </button>
            {activeSession.mode === 'exam' && (
              <span className="inline-flex items-center gap-1 rounded-xl bg-amber-500/15 border border-amber-500/35 px-3 py-1.5 text-xs font-mono-tabular font-extrabold text-amber-500">
                <Clock className="h-3.5 w-3.5" />
                {formatTimer(activeSession.timeLeft)}
              </span>
            )}
            <button
              type="button"
              onClick={() => setActiveSession({ ...activeSession, submitted: true })}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-1.5 text-xs font-extrabold"
            >
              Submit
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Question Card */}
          <div className="lg:col-span-8 rounded-[24px] border rkx-card p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-extrabold rkx-text-accent">
                  Question {activeSession.currentIdx + 1} / {total}
                </span>
                {q.tag && (
                  <span className="rounded-lg border rkx-border rkx-surface px-2 py-0.5 text-[10px] font-semibold rkx-text-muted">
                    {brandify(q.tag)}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setActiveSession((prev) =>
                      prev
                        ? {
                            ...prev,
                            marked: { ...prev.marked, [prev.currentIdx]: !prev.marked[prev.currentIdx] },
                          }
                        : prev
                    )
                  }
                  className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-bold ${
                    activeSession.marked[activeSession.currentIdx]
                      ? 'border-amber-400 bg-amber-500/20 text-amber-500'
                      : 'rkx-border rkx-surface rkx-text-muted'
                  }`}
                >
                  <Flag className="h-3 w-3" />
                  Mark
                </button>
                <button
                  type="button"
                  onClick={() => toggleBookmark(q.id)}
                  className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-bold ${
                    bookmarkIds.includes(q.id)
                      ? 'border-cyan-400 bg-cyan-500/20 rkx-text-accent'
                      : 'rkx-border rkx-surface rkx-text-muted'
                  }`}
                >
                  <Bookmark className="h-3 w-3" />
                  Save
                </button>
              </div>
            </div>

            <div className="font-medium leading-relaxed rkx-text-primary" style={{ fontSize: `${fontPx}px` }}>
              {renderBilingual(q.qEn, q.qHi)}
            </div>

            {q.qImages.length > 0 && (
              <div className="flex flex-wrap gap-3">
                {q.qImages.map((src, i) => (
                  <img
                    key={i}
                    src={src}
                    alt={`Question figure ${i + 1}`}
                    referrerPolicy="no-referrer"
                    className="max-h-56 rounded-xl border rkx-border bg-white p-1"
                  />
                ))}
              </div>
            )}

            <div className="space-y-2.5">
              {q.opts.map((opt, oi) => {
                const isSelected = picked === oi;
                const isCorrect = oi === q.ans;
                let cls = 'rkx-border rkx-surface hover:border-cyan-500/50 rkx-text-primary';
                if (isPracticeRevealed) {
                  if (isCorrect) cls = 'border-emerald-500 bg-emerald-500/15 rkx-text-primary';
                  else if (isSelected) cls = 'border-rose-500 bg-rose-500/15 rkx-text-primary';
                } else if (isSelected) {
                  cls = 'border-cyan-400 bg-cyan-500/15 rkx-text-primary';
                }
                return (
                  <button
                    key={oi}
                    type="button"
                    disabled={isPracticeRevealed}
                    onClick={() =>
                      setActiveSession((prev) =>
                        prev
                          ? {
                              ...prev,
                              answers: { ...prev.answers, [prev.currentIdx]: oi },
                            }
                          : prev
                      )
                    }
                    className={`w-full text-left rounded-2xl border p-3.5 flex items-start gap-3 text-sm transition-colors ${cls}`}
                  >
                    <span className="h-6 w-6 rounded-lg bg-black/15 dark:bg-white/10 text-xs font-extrabold flex items-center justify-center shrink-0">
                      {LABELS[oi] || oi + 1}
                    </span>
                    <div className="flex-1 min-w-0" style={{ fontSize: `${Math.max(13, fontPx - 1)}px` }}>
                      {renderBilingual(opt.en, opt.hi)}
                    </div>
                  </button>
                );
              })}
            </div>

            {isPracticeRevealed && (q.solEn || q.solHi) && (
              <div className="rounded-2xl border border-cyan-500/35 bg-cyan-500/10 p-4 text-xs sm:text-sm space-y-1 rkx-text-primary">
                <div className="font-extrabold uppercase tracking-wider text-[11px] rkx-text-accent">Explanation</div>
                {renderBilingual(q.solEn, q.solHi)}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t rkx-border">
              <button
                type="button"
                onClick={() =>
                  setActiveSession((prev) => {
                    if (!prev) return prev;
                    const nextAns = { ...prev.answers };
                    delete nextAns[prev.currentIdx];
                    return { ...prev, answers: nextAns };
                  })
                }
                className="rounded-xl border rkx-border rkx-surface px-3.5 py-2 text-xs font-semibold rkx-text-muted"
              >
                Clear
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={activeSession.currentIdx <= 0}
                  onClick={() =>
                    setActiveSession((prev) => (prev ? { ...prev, currentIdx: Math.max(0, prev.currentIdx - 1) } : prev))
                  }
                  className="rounded-xl border rkx-border rkx-surface-2 px-4 py-2 text-xs font-bold rkx-text-primary disabled:opacity-40"
                >
                  ← Prev
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setActiveSession((prev) => {
                      if (!prev) return prev;
                      if (prev.currentIdx >= prev.questions.length - 1) return { ...prev, submitted: true };
                      return { ...prev, currentIdx: prev.currentIdx + 1 };
                    })
                  }
                  className="rounded-xl rkx-cta-primary px-4 py-2 text-xs font-bold"
                >
                  {activeSession.currentIdx >= total - 1 ? 'Finish & Submit' : 'Next →'}
                </button>
              </div>
            </div>
          </div>

          {/* Question Palette */}
          <aside className="lg:col-span-4 rounded-[24px] border rkx-card p-4 sm:p-5 space-y-3 h-fit">
            <div className="flex items-center justify-between text-xs font-bold rkx-text-primary">
              <span>Question Palette</span>
              <span className="font-mono-tabular rkx-text-accent">
                {Object.keys(activeSession.answers).length}/{total} Answered
              </span>
            </div>
            <div className="grid grid-cols-6 sm:grid-cols-8 lg:grid-cols-5 gap-1.5 max-h-72 overflow-y-auto pr-1">
              {activeSession.questions.map((_, idx) => {
                const answered = activeSession.answers[idx] !== undefined;
                const isMarked = Boolean(activeSession.marked[idx]);
                const isCur = idx === activeSession.currentIdx;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActiveSession((prev) => (prev ? { ...prev, currentIdx: idx } : prev))}
                    className={`h-9 rounded-lg text-xs font-bold tabular-nums border transition ${
                      isCur
                        ? 'border-cyan-400 rkx-cta-primary'
                        : isMarked
                          ? 'border-amber-400 bg-amber-500/20 text-amber-500'
                          : answered
                            ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-500'
                            : 'rkx-border rkx-surface rkx-text-muted'
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      </section>
    );
  }

  // =========================================================================
  // UPPER RECENT TESTS SECTION (Catalog + Drill-Down)
  // =========================================================================
  const visibleBatches =
    expandedAllBatches || normalizedSearch ? filteredBatches : filteredBatches.slice(0, 6);

  return (
    <section className="rounded-[26px] border border-cyan-500/30 rkx-card p-5 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/35 px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.12em] rkx-text-accent">
              <Sparkles className="h-3 w-3" />
              Recent Tests Hub
            </span>
            <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/12 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-bold text-emerald-500">
              <Lock className="h-2.5 w-2.5" />
              Protected
            </span>
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-extrabold rkx-text-primary">
            All Complete Mock Test Series
          </h2>
          {catalog && (
            <p className="text-xs rkx-text-muted font-medium">
              <span className="font-mono-tabular font-bold rkx-text-primary">{catalog.totalBatches}</span> Series ·{' '}
              <span className="font-mono-tabular font-bold rkx-text-primary">{catalog.totalSubjects}</span> Subjects ·{' '}
              <span className="font-mono-tabular font-bold rkx-text-primary">
                {catalog.totalSets.toLocaleString('en-IN')}
              </span>{' '}
              Sets ·{' '}
              <span className="font-mono-tabular font-bold rkx-text-accent">
                {catalog.totalQuestions.toLocaleString('en-IN')}+
              </span>{' '}
              Real Questions
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 w-full sm:w-72 rounded-2xl border rkx-border rkx-surface px-3.5 focus-within:border-cyan-500/60">
          <Search className="h-4 w-4 rkx-text-muted shrink-0" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              if (e.target.value.trim()) {
                setSelectedBatchId(null);
                setSelectedSubjectId(null);
                setSelectedGroupId(null);
              }
            }}
            placeholder="Search series, subject or set..."
            className="w-full bg-transparent py-2.5 text-xs sm:text-sm rkx-text-primary placeholder:opacity-55 focus:outline-none"
          />
          {search && (
            <button type="button" onClick={() => setSearch('')} className="rkx-text-muted hover:opacity-80">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Loading / Error */}
      {loading && (
        <div className="py-10 flex items-center justify-center gap-2 text-xs rkx-text-muted">
          <Loader2 className="h-4 w-4 animate-spin rkx-text-accent" />
          Loading all mock test series...
        </div>
      )}

      {!loading && error && (
        <div className="rounded-2xl border border-rose-500/35 bg-rose-500/10 p-4 flex items-center justify-between gap-3 text-xs text-rose-600 dark:text-rose-200">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-rose-500 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadCatalog()}
            className="rounded-xl bg-rose-500/20 px-3 py-1.5 font-bold shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Breadcrumbs when drilling down */}
      {!loading && catalog && (selectedBatch || selectedSubject || selectedGroup) && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setSelectedBatchId(null);
              setSelectedSubjectId(null);
              setSelectedGroupId(null);
            }}
            className="rounded-lg border rkx-border rkx-surface px-2.5 py-1 rkx-text-accent hover:opacity-85"
          >
            All Series
          </button>
          {selectedBatch && (
            <>
              <ChevronRight className="h-3.5 w-3.5 rkx-text-muted" />
              <button
                type="button"
                onClick={() => {
                  setSelectedSubjectId(null);
                  setSelectedGroupId(null);
                }}
                className="rounded-lg border rkx-border rkx-surface px-2.5 py-1 rkx-text-primary hover:opacity-85 truncate max-w-[180px]"
              >
                {brandify(selectedBatch.title)}
              </button>
            </>
          )}
          {selectedSubject && (
            <>
              <ChevronRight className="h-3.5 w-3.5 rkx-text-muted" />
              <button
                type="button"
                onClick={() => setSelectedGroupId(null)}
                className="rounded-lg border rkx-border rkx-surface px-2.5 py-1 rkx-text-primary hover:opacity-85 truncate max-w-[180px]"
              >
                {brandify(selectedSubject.title)}
              </button>
            </>
          )}
          {selectedGroup && (
            <>
              <ChevronRight className="h-3.5 w-3.5 rkx-text-muted" />
              <span className="rounded-lg bg-cyan-500/15 border border-cyan-500/35 px-2.5 py-1 rkx-text-accent truncate max-w-[200px]">
                {brandify(selectedGroup.title)}
              </span>
            </>
          )}
        </div>
      )}

      {/* Quick Test Set Search Results */}
      {!loading && catalog && normalizedSearch.length >= 2 && matchingTopicsQuick.length > 0 && !selectedBatchId && (
        <div className="space-y-2">
          <p className="text-[11px] font-bold uppercase tracking-wider rkx-text-muted">Matching Test Sets</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {matchingTopicsQuick.map(({ topic, subjectId }) => {
              const prev = progressMap[topic.id];
              return (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => {
                    setLaunchError(null);
                    setPendingTopic({ topic, subjectId });
                  }}
                  className="text-left rounded-2xl border rkx-border rkx-surface hover:border-cyan-500/50 p-3.5 flex items-center justify-between gap-2 transition"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold rkx-text-primary truncate">{brandify(topic.title)}</p>
                    <p className="text-[10px] rkx-text-muted mt-0.5">
                      {topic.n} Qs · {topic.duration}
                      {prev ? ` · Best ${prev.accuracy}%` : ''}
                    </p>
                  </div>
                  <Play className="h-4 w-4 rkx-text-accent shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* VIEW 1: BATCHES GRID */}
      {!loading && catalog && !selectedBatchId && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {visibleBatches.map((batch) => {
              const st = statsByBatch.get(batch.id) || { subjectsCount: 0, setsCount: 0, qCount: 0, doneCount: 0 };
              return (
                <button
                  key={batch.id}
                  type="button"
                  onClick={() => {
                    setSelectedBatchId(batch.id);
                    setSelectedSubjectId(null);
                    setSelectedGroupId(null);
                  }}
                  className="group text-left rounded-2xl border rkx-border rkx-surface hover:border-cyan-500/50 p-4 space-y-2.5 transition-all"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="h-10 w-10 rounded-xl bg-cyan-500/12 border border-cyan-500/25 flex items-center justify-center text-lg shrink-0">
                      {batch.icon || '📚'}
                    </span>
                    <span className="rounded-lg rkx-surface-2 border rkx-border px-2 py-0.5 text-[10px] font-bold font-mono-tabular rkx-text-brand-accent shrink-0">
                      {st.setsCount} Sets
                    </span>
                  </div>
                  <div>
                    <h3 className="font-display text-sm sm:text-base font-extrabold rkx-text-primary group-hover:rkx-text-accent transition-colors line-clamp-2">
                      {brandify(batch.title)}
                    </h3>
                    <p className="text-[11px] rkx-text-muted mt-1 line-clamp-1">
                      {st.subjectsCount} Subjects · {st.qCount.toLocaleString('en-IN')} Questions
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-1 border-t rkx-border text-[11px] font-bold">
                    <span className="rkx-text-muted">
                      {st.doneCount > 0 ? `${st.doneCount}/${st.setsCount} attempted` : 'Start series'}
                    </span>
                    <span className="inline-flex items-center gap-0.5 rkx-text-accent">
                      Open <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {!normalizedSearch && filteredBatches.length > 6 && (
            <button
              type="button"
              onClick={() => setExpandedAllBatches((v) => !v)}
              className="w-full rounded-2xl border rkx-border rkx-surface-2 py-2.5 text-xs font-extrabold uppercase tracking-wider rkx-text-accent hover:border-cyan-500/45 transition"
            >
              {expandedAllBatches ? 'Show Top 6 Series' : `View All ${filteredBatches.length} Test Series`}
            </button>
          )}
        </div>
      )}

      {/* VIEW 2: SUBJECTS INSIDE SELECTED BATCH */}
      {!loading && catalog && selectedBatchId && !selectedSubjectId && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {batchSubjects.map((sub) => {
            const st = statsBySubject.get(sub.id) || { groupsCount: 0, setsCount: 0, qCount: 0 };
            return (
              <button
                key={sub.id}
                type="button"
                onClick={() => {
                  setSelectedSubjectId(sub.id);
                  setSelectedGroupId(null);
                }}
                className="text-left rounded-2xl border rkx-border rkx-surface hover:border-cyan-500/50 p-4 flex items-center justify-between gap-3 transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="h-9 w-9 rounded-xl bg-cyan-500/12 border border-cyan-500/25 flex items-center justify-center text-base shrink-0">
                    {sub.icon || '📘'}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold rkx-text-primary truncate">{brandify(sub.title)}</p>
                    <p className="text-[11px] rkx-text-muted">
                      {st.setsCount} sets · {st.qCount.toLocaleString('en-IN')} Qs
                    </p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 rkx-text-muted shrink-0" />
              </button>
            );
          })}
        </div>
      )}

      {/* VIEW 3: GROUPS INSIDE SELECTED SUBJECT */}
      {!loading && catalog && selectedSubjectId && !selectedGroupId && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {subjectGroups.map((grp) => {
            const tCount = catalog.topics.filter((t) => t.group === grp.id).length;
            const qCount = catalog.topics
              .filter((t) => t.group === grp.id)
              .reduce((sum, t) => sum + (t.n || 0), 0);
            return (
              <button
                key={grp.id}
                type="button"
                onClick={() => setSelectedGroupId(grp.id)}
                className="text-left rounded-2xl border rkx-border rkx-surface hover:border-cyan-500/50 p-4 flex items-center justify-between gap-3 transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <FolderOpen className="h-5 w-5 rkx-text-accent shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold rkx-text-primary line-clamp-2">{brandify(grp.title)}</p>
                    <p className="text-[11px] rkx-text-muted mt-0.5">
                      {tCount} sets · {qCount.toLocaleString('en-IN')} Qs
                    </p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 rkx-text-muted shrink-0" />
              </button>
            );
          })}
        </div>
      )}

      {/* VIEW 4: TEST SETS INSIDE SELECTED GROUP */}
      {!loading && catalog && selectedGroupId && selectedSubjectId && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {groupTopics.map((topic) => {
            const prev = progressMap[topic.id];
            return (
              <button
                key={topic.id}
                type="button"
                onClick={() => {
                  setLaunchError(null);
                  setPendingTopic({ topic, subjectId: selectedSubjectId });
                }}
                className="text-left rounded-2xl border rkx-border rkx-surface hover:border-cyan-500/50 p-4 space-y-2.5 transition"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="inline-flex items-center gap-1 rounded-lg bg-cyan-500/12 border border-cyan-500/25 px-2 py-0.5 text-[10px] font-bold rkx-text-accent">
                    <Layers className="h-3 w-3" />
                    {brandify(topic.part || 'Mock Set')}
                  </span>
                  {prev && (
                    <span className="rounded-lg bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[10px] font-bold text-emerald-500">
                      {prev.accuracy}% Acc
                    </span>
                  )}
                </div>
                <h4 className="text-xs sm:text-sm font-bold rkx-text-primary line-clamp-2">{brandify(topic.title)}</h4>
                <div className="flex items-center justify-between text-[11px] rkx-text-muted pt-1 border-t rkx-border">
                  <span>
                    {topic.n} Qs · {topic.duration}
                  </span>
                  <span className="inline-flex items-center gap-1 font-bold rkx-text-accent">
                    <Play className="h-3 w-3" /> Start
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* MODE CHOOSER MODAL */}
      {pendingTopic && (
        <div
          className="fixed inset-0 z-[85] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-[24px] border border-cyan-500/35 rkx-card-flat p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-wider rkx-text-accent">Choose Test Mode</p>
                <h3 className="font-display text-lg font-extrabold rkx-text-primary mt-0.5">
                  {brandify(pendingTopic.topic.title)}
                </h3>
                <p className="text-xs rkx-text-muted mt-0.5">
                  {pendingTopic.topic.n} Questions · {pendingTopic.topic.duration}
                </p>
              </div>
              <button
                type="button"
                disabled={launching}
                onClick={() => setPendingTopic(null)}
                className="rounded-xl border rkx-border rkx-surface p-1.5 rkx-text-muted"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {launchError && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-500">
                {launchError}
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={launching}
                onClick={() => void launchTest(pendingTopic.topic, pendingTopic.subjectId, 'exam')}
                className="w-full text-left rounded-2xl rkx-cta-primary p-4 space-y-0.5 disabled:opacity-50"
              >
                <div className="flex items-center justify-between text-sm font-extrabold">
                  <span className="inline-flex items-center gap-2">
                    <Clock className="h-4 w-4" />
                    Exam Mode (Timed)
                  </span>
                  {launching && <Loader2 className="h-4 w-4 animate-spin" />}
                </div>
                <p className="text-[11px] opacity-90">
                  Real timer · +2 / -0.5 negative marking · Result after submit
                </p>
              </button>

              <button
                type="button"
                disabled={launching}
                onClick={() => void launchTest(pendingTopic.topic, pendingTopic.subjectId, 'practice')}
                className="w-full text-left rounded-2xl border rkx-border rkx-surface hover:border-cyan-500/50 p-4 space-y-0.5 disabled:opacity-50"
              >
                <div className="flex items-center gap-2 text-sm font-extrabold rkx-text-primary">
                  <BookOpen className="h-4 w-4 rkx-text-accent" />
                  Practice Mode (Instant Answer)
                </div>
                <p className="text-[11px] rkx-text-muted">
                  Untimed · Instant right/wrong check &amp; bilingual explanation
                </p>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
