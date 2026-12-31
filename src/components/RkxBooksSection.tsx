import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Flame,
  Layers,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Play,
  PlayCircle,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trophy,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import { getAppCheckHeaders } from '../lib/firebase';
import { appendPortalTokenQuery, buildPortalSecurityHeaders } from '../lib/portalHeaders';
import type { LeaderboardAttemptSubmitResult } from '../types/raavankingx';
import type { RecentTestAttemptPayload } from './RecentTestsSection';

interface RkxBookCatalogItem {
  id: string;
  title: string;
  subtitle: string;
  author: string;
  bookType: 'QUESTION_BANK' | 'TEXTBOOK';
  subject: string;
  classes: string[];
  displayClass: string;
  exams: string[];
  boards: string[];
  edition: string;
  chaptersCount: number;
  coverUrl: string;
  accentDark: string;
  accentLight: string;
  displayOrder: number;
}

interface RkxBooksCatalogResponse {
  brandName: string;
  totalBooks: number;
  questionBankCount: number;
  textbookCount: number;
  classes: string[];
  subjects: string[];
  exams: string[];
  books: RkxBookCatalogItem[];
}

interface RkxPyqGraphPoint {
  label: string;
  value: number;
}

interface RkxPyqGraph {
  exam: string;
  title: string;
  data: RkxPyqGraphPoint[];
}

interface RkxChapterExercise {
  testId: string;
  title: string;
  category: 'pyq' | 'exemplar' | 'mcq' | 'solution' | 'practice';
  questionCount: number;
  available?: boolean;
}

interface RkxChapterItem {
  id: string;
  chapterNumber: number;
  title: string;
  hasReader: boolean;
  readerType?: 'pdf' | 'html' | '';
  readerUrl: string;
  downloadPdfUrl?: string;
  totalPages?: number;
  importanceSummary: string;
  graphs: RkxPyqGraph[];
  totalExerciseQuestions: number;
  exercises: RkxChapterExercise[];
  displayOrder: number;
}

interface RkxExerciseOption {
  id: string;
  text: string;
  imageUrl: string;
}

interface RkxExerciseQuestion {
  id: string;
  number: number;
  section: string;
  type: string;
  isMultiple?: boolean;
  isNumeric?: boolean;
  positiveMarks: number;
  negativeMarks: number;
  difficulty: number;
  topic: string;
  pyqYears: string[];
  questionText: string;
  questionImageUrl: string;
  comprehensionText?: string;
  comprehensionImageUrl?: string;
  options: RkxExerciseOption[];
  correctOptionIds: string[];
  answerText?: string;
  solutionText: string;
  solutionImageUrl: string;
  solutionImageUrls?: string[];
  videoUrl?: string;
}

interface RkxExerciseResponse {
  brandName: string;
  testId: string;
  title: string;
  totalQuestions: number;
  durationMinutes: number;
  questions: RkxExerciseQuestion[];
}

interface RkxBooksSectionProps {
  deviceId: string;
  brandName: string;
  onRequireActivation?: (message?: string) => void;
  onEnsureStudentName?: (pendingTitle: string, onConfirmed: () => void) => boolean;
  onAttemptSubmitted?: (payload: RecentTestAttemptPayload) => Promise<LeaderboardAttemptSubmitResult | null>;
}

function buildProtectedMediaUrl(url: string, deviceId: string): string {
  if (!url) return '';
  const withDevice = deviceId
    ? `${url}${url.includes('?') ? '&' : '?'}deviceId=${encodeURIComponent(deviceId)}`
    : url;
  return appendPortalTokenQuery(withDevice);
}

function formatExamLabel(raw: string): string {
  if (raw === 'SCHOOL_PREPARATION') return 'School Boards';
  if (raw === 'IIT-JEE') return 'JEE';
  return raw;
}

function getExerciseBadgeClass(category: RkxChapterExercise['category']): string {
  switch (category) {
    case 'pyq':
      return 'border-amber-500/40 bg-amber-500/12 text-amber-800 dark:text-amber-200 hover:bg-amber-500/20';
    case 'exemplar':
      return 'border-violet-500/40 bg-violet-500/12 text-violet-800 dark:text-violet-200 hover:bg-violet-500/20';
    case 'mcq':
      return 'border-cyan-500/40 bg-cyan-500/12 text-cyan-800 dark:text-cyan-200 hover:bg-cyan-500/20';
    case 'solution':
      return 'border-emerald-500/40 bg-emerald-500/12 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/20';
    default:
      return 'border-sky-500/40 bg-sky-500/12 text-sky-800 dark:text-sky-200 hover:bg-sky-500/20';
  }
}

function isNumericAnswerMatch(userRaw: string, officialRaw: string): boolean {
  const u = (userRaw || '').trim().toLowerCase();
  const o = (officialRaw || '').trim().toLowerCase();
  if (!u || !o) return false;
  if (u === o) return true;
  const un = Number(u);
  const on = Number(o);
  if (Number.isFinite(un) && Number.isFinite(on)) {
    return Math.abs(un - on) <= 0.01;
  }
  return false;
}

function evaluateQuestionStatus(
  q: RkxExerciseQuestion,
  pickedIds: string[] | undefined,
  numericText: string | undefined
): 'unanswered' | 'correct' | 'wrong' {
  if (q.isNumeric || q.options.length === 0) {
    const typed = (numericText || '').trim();
    if (!typed) return 'unanswered';
    if (!q.answerText) return 'unanswered';
    return isNumericAnswerMatch(typed, q.answerText) ? 'correct' : 'wrong';
  }
  const picked = pickedIds || [];
  if (picked.length === 0) return 'unanswered';
  if (q.correctOptionIds.length === 0) return 'unanswered';
  const correctSet = new Set(q.correctOptionIds);
  if (picked.length !== correctSet.size) return 'wrong';
  return picked.every((id) => correctSet.has(id)) ? 'correct' : 'wrong';
}

function getOfficialAnswerLabel(q: RkxExerciseQuestion): string {
  if (q.isNumeric || q.options.length === 0) {
    return q.answerText || '';
  }
  if (q.correctOptionIds.length > 0) {
    const letters = q.options
      .map((opt, idx) => (q.correctOptionIds.includes(opt.id) ? String.fromCharCode(65 + idx) : ''))
      .filter(Boolean);
    if (letters.length > 0) return letters.join(', ');
  }
  return q.answerText || '';
}

function BookCover({
  title,
  subject,
  coverUrl,
  deviceId,
  bookType,
}: {
  title: string;
  subject: string;
  coverUrl: string;
  deviceId: string;
  bookType: RkxBookCatalogItem['bookType'];
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [coverUrl]);

  const src = useMemo(() => buildProtectedMediaUrl(coverUrl, deviceId), [coverUrl, deviceId]);

  if (!src || failed) {
    return (
      <div
        className={`w-full h-full flex flex-col items-center justify-center gap-2 p-3 text-center ${
          bookType === 'QUESTION_BANK'
            ? 'bg-gradient-to-br from-amber-500/20 via-orange-500/10 to-slate-900/10'
            : 'bg-gradient-to-br from-cyan-500/20 via-sky-500/10 to-indigo-500/15'
        }`}
      >
        {bookType === 'QUESTION_BANK' ? (
          <Flame className="h-9 w-9 text-amber-500 opacity-85" />
        ) : (
          <BookOpen className="h-9 w-9 text-cyan-600 dark:text-cyan-400 opacity-85" />
        )}
        <span className="text-[11px] font-bold uppercase tracking-wider rkx-text-accent">{subject}</span>
        <span className="text-xs font-semibold rkx-text-primary line-clamp-2">{title}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={title}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
    />
  );
}

function ZoomableProtectedImage({
  url,
  deviceId,
  alt,
  maxHeightClass = 'max-h-[460px]',
  onZoom,
}: {
  url: string;
  deviceId: string;
  alt: string;
  maxHeightClass?: string;
  onZoom: (src: string, alt: string) => void;
}) {
  const [failed, setFailed] = useState(false);
  const src = useMemo(() => buildProtectedMediaUrl(url, deviceId), [url, deviceId]);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src) return null;
  if (failed) {
    return (
      <div className="rounded-xl border border-dashed rkx-border rkx-surface px-4 py-5 text-center text-xs rkx-text-muted">
        Image could not load right now — tap Retry below or refresh your key.
      </div>
    );
  }

  return (
    <div className="group relative rounded-xl bg-white border border-slate-200 p-3 flex justify-center overflow-x-auto shadow-sm">
      <img
        src={src}
        alt={alt}
        loading="eager"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        onClick={() => onZoom(src, alt)}
        className={`${maxHeightClass} w-auto max-w-full object-contain cursor-zoom-in`}
      />
      <button
        type="button"
        onClick={() => onZoom(src, alt)}
        className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-lg bg-slate-900/80 text-white px-2 py-1 text-[10px] font-bold opacity-85 hover:opacity-100 transition-opacity"
        title="Zoom image"
      >
        <ZoomIn className="h-3 w-3" />
        Zoom
      </button>
    </div>
  );
}

function MiniPyqGraph({ graph }: { graph: RkxPyqGraph }) {
  const maxVal = Math.max(1, ...graph.data.map((d) => d.value));
  const total = graph.data.reduce((sum, d) => sum + d.value, 0);

  return (
    <div className="rounded-xl border rkx-border rkx-surface p-3 space-y-2">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-bold rkx-text-primary">
          <BarChart3 className="h-3.5 w-3.5 text-cyan-500 shrink-0" />
          {graph.exam} PYQ Trend
        </span>
        <span className="font-mono-tabular font-semibold rkx-text-accent">{total} Qs</span>
      </div>
      <div className="flex items-end gap-1 h-14 pt-1">
        {graph.data.map((pt, idx) => {
          const pct = Math.max(8, Math.round((pt.value / maxVal) * 100));
          return (
            <div key={`${pt.label}-${idx}`} className="flex-1 flex flex-col items-center gap-0.5 min-w-0">
              <span className="text-[9px] font-mono-tabular rkx-text-muted leading-none">
                {pt.value > 0 ? pt.value : ''}
              </span>
              <div
                className="w-full rounded-t bg-gradient-to-t from-cyan-600 to-sky-400 transition-all"
                style={{ height: `${pct}%` }}
                title={`${pt.label}: ${pt.value} PYQs`}
              />
              <span className="text-[9px] font-mono-tabular rkx-text-muted truncate w-full text-center leading-none">
                {pt.label.length === 4 ? pt.label.slice(2) : pt.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function RkxBooksSection({
  deviceId,
  brandName,
  onRequireActivation,
  onEnsureStudentName,
  onAttemptSubmitted,
}: RkxBooksSectionProps) {
  const effectiveBrand = (brandName || 'RaavanKingX').trim() || 'RaavanKingX';

  const [catalog, setCatalog] = useState<RkxBooksCatalogResponse | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [typeFilter, setTypeFilter] = useState<'ALL' | 'QUESTION_BANK' | 'TEXTBOOK'>('ALL');
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');
  const [examFilter, setExamFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(24);

  const [selectedBook, setSelectedBook] = useState<RkxBookCatalogItem | null>(null);
  const [chapters, setChapters] = useState<RkxChapterItem[]>([]);
  const [loadingChapters, setLoadingChapters] = useState(false);
  const [chapterError, setChapterError] = useState<string | null>(null);
  const [chapterSearch, setChapterSearch] = useState('');

  // Sandboxed Chapter Reader & Native PDF Viewer modal state
  const [activeReader, setActiveReader] = useState<{
    title: string;
    url: string;
    downloadUrl?: string;
    type: 'pdf' | 'html';
  } | null>(null);
  const [readerExpanded, setReaderExpanded] = useState(false);

  // Image Zoom Lightbox state
  const [zoomedImage, setZoomedImage] = useState<{ src: string; alt: string } | null>(null);

  // Interactive Exercise / PYQ Runner state
  const [activeExercise, setActiveExercise] = useState<RkxExerciseResponse | null>(null);
  const [activeExerciseMeta, setActiveExerciseMeta] = useState<{
    bookTitle: string;
    chapterTitle: string;
    label: string;
  } | null>(null);
  const [loadingExercise, setLoadingExercise] = useState(false);
  const [exerciseError, setExerciseError] = useState<string | null>(null);
  const [exerciseMode, setExerciseMode] = useState<'practice' | 'exam'>('practice');
  const [qIndex, setQIndex] = useState(0);
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string[]>>({});
  const [numericAnswers, setNumericAnswers] = useState<Record<string, string>>({});
  const [checkedQuestions, setCheckedQuestions] = useState<Record<string, boolean>>({});
  const [revealedSolutions, setRevealedSolutions] = useState<Record<string, boolean>>({});
  const [showVideoMap, setShowVideoMap] = useState<Record<string, boolean>>({});
  const [exerciseSubmitted, setExerciseSubmitted] = useState(false);
  const [leaderboardSyncMsg, setLeaderboardSyncMsg] = useState<string | null>(null);
  const exerciseStartedAtRef = useRef<number>(0);

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    setCatalogError(null);
    try {
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch('/api/rkx-books/catalog', {
        method: 'GET',
        headers: buildPortalSecurityHeaders(deviceId, appCheckHeaders),
      });
      if (res.status === 403) {
        const body = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
        if (body?.code === 'KEY_REQUIRED' || body?.code === 'DEVICE_BLOCKED') {
          onRequireActivation?.(body.error);
          setCatalogError(body.error || 'Access key verification is required to open this library.');
          return;
        }
      }
      if (!res.ok) {
        throw new Error(`Unable to load library (HTTP ${res.status}).`);
      }
      const data = (await res.json()) as RkxBooksCatalogResponse;
      setCatalog(data);
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Failed to load books catalog.');
    } finally {
      setLoadingCatalog(false);
    }
  }, [deviceId, onRequireActivation]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const openBook = useCallback(
    async (book: RkxBookCatalogItem) => {
      setSelectedBook(book);
      setChapters([]);
      setChapterSearch('');
      setChapterError(null);
      setLoadingChapters(true);
      try {
        const appCheckHeaders = await getAppCheckHeaders();
        const res = await fetch(`/api/rkx-books/books/${encodeURIComponent(book.id)}/chapters`, {
          method: 'GET',
          headers: buildPortalSecurityHeaders(deviceId, appCheckHeaders),
        });
        if (res.status === 403) {
          const body = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
          if (body?.code === 'KEY_REQUIRED' || body?.code === 'DEVICE_BLOCKED') {
            onRequireActivation?.(body.error);
            setChapterError(body.error || 'Access key verification required.');
            return;
          }
        }
        if (!res.ok) {
          throw new Error(`Failed to fetch chapters (HTTP ${res.status}).`);
        }
        const data = (await res.json()) as { chapters?: RkxChapterItem[] };
        setChapters(Array.isArray(data.chapters) ? data.chapters : []);
      } catch (err) {
        setChapterError(err instanceof Error ? err.message : 'Could not load chapters.');
      } finally {
        setLoadingChapters(false);
      }
    },
    [deviceId, onRequireActivation]
  );

  const launchExercise = useCallback(
    async (book: RkxBookCatalogItem, chapter: RkxChapterItem, ex: RkxChapterExercise, skipNameCheck = false) => {
      if (
        !skipNameCheck &&
        onEnsureStudentName &&
        !onEnsureStudentName(`${chapter.title} · ${ex.title}`, () => {
          void launchExercise(book, chapter, ex, true);
        })
      ) {
        return;
      }

      setLoadingExercise(true);
      setExerciseError(null);
      setExerciseSubmitted(false);
      setSelectedOptions({});
      setNumericAnswers({});
      setCheckedQuestions({});
      setRevealedSolutions({});
      setShowVideoMap({});
      setQIndex(0);
      setLeaderboardSyncMsg(null);
      setActiveExerciseMeta({
        bookTitle: book.title,
        chapterTitle: chapter.title,
        label: ex.title,
      });

      try {
        const appCheckHeaders = await getAppCheckHeaders();
        const res = await fetch(`/api/rkx-books/exercises/${encodeURIComponent(ex.testId)}`, {
          method: 'GET',
          headers: buildPortalSecurityHeaders(deviceId, appCheckHeaders),
        });
        if (res.status === 403) {
          const body = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
          if (body?.code === 'KEY_REQUIRED' || body?.code === 'DEVICE_BLOCKED') {
            onRequireActivation?.(body.error);
            setExerciseError(body.error || 'Access key verification required.');
            return;
          }
        }
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(body?.error || `Failed to load exercise (HTTP ${res.status}).`);
        }
        const data = (await res.json()) as RkxExerciseResponse;
        if (!data.questions || data.questions.length === 0) {
          throw new Error('No real questions are available in this set yet.');
        }
        setActiveExercise(data);
        exerciseStartedAtRef.current = Date.now();
      } catch (err) {
        setExerciseError(err instanceof Error ? err.message : 'Unable to start exercise.');
      } finally {
        setLoadingExercise(false);
      }
    },
    [deviceId, onEnsureStudentName, onRequireActivation]
  );

  const filteredBooks = useMemo(() => {
    const list = catalog?.books || [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((b) => {
      if (typeFilter !== 'ALL' && b.bookType !== typeFilter) return false;
      if (classFilter !== 'ALL' && !b.classes.includes(classFilter)) return false;
      if (subjectFilter !== 'ALL' && b.subject !== subjectFilter) return false;
      if (examFilter !== 'ALL' && !b.exams.includes(examFilter)) return false;
      if (q) {
        const hay = `${b.title} ${b.subtitle} ${b.subject} ${b.displayClass} ${b.exams.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [catalog, typeFilter, classFilter, subjectFilter, examFilter, searchQuery]);

  const filteredChapters = useMemo(() => {
    const q = chapterSearch.trim().toLowerCase();
    if (!q) return chapters;
    return chapters.filter((ch) => `${ch.chapterNumber} ${ch.title} ${ch.importanceSummary}`.toLowerCase().includes(q));
  }, [chapters, chapterSearch]);

  const currentQ = activeExercise?.questions[qIndex] || null;
  const currentPickedIds = currentQ ? selectedOptions[currentQ.id] || [] : [];
  const currentNumericVal = currentQ ? numericAnswers[currentQ.id] || '' : '';
  const isCurrentChecked = Boolean(
    currentQ && (exerciseSubmitted || checkedQuestions[currentQ.id])
  );
  const currentEval = currentQ
    ? evaluateQuestionStatus(currentQ, currentPickedIds, currentNumericVal)
    : 'unanswered';
  const currentOfficialAnswer = currentQ ? getOfficialAnswerLabel(currentQ) : '';
  const currentSolutionImages = currentQ
    ? currentQ.solutionImageUrls && currentQ.solutionImageUrls.length > 0
      ? currentQ.solutionImageUrls
      : currentQ.solutionImageUrl
      ? [currentQ.solutionImageUrl]
      : []
    : [];

  const computeExerciseStats = useCallback(() => {
    if (!activeExercise) return { correct: 0, wrong: 0, skipped: 0, score: 0, maxScore: 0, accuracy: 0 };
    let correct = 0;
    let wrong = 0;
    let skipped = 0;
    let score = 0;
    let maxScore = 0;
    for (const q of activeExercise.questions) {
      const pos = Number.isFinite(q.positiveMarks) ? q.positiveMarks : 4;
      const neg = Number.isFinite(q.negativeMarks) ? q.negativeMarks : 1;
      maxScore += pos;
      const status = evaluateQuestionStatus(q, selectedOptions[q.id], numericAnswers[q.id]);
      if (status === 'unanswered') {
        skipped += 1;
      } else if (status === 'correct') {
        correct += 1;
        score += pos;
      } else {
        wrong += 1;
        score -= neg;
      }
    }
    const attempted = correct + wrong;
    const accuracy = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
    return { correct, wrong, skipped, score, maxScore, accuracy };
  }, [activeExercise, numericAnswers, selectedOptions]);

  const handleSubmitExercise = useCallback(async () => {
    if (!activeExercise || exerciseSubmitted) return;
    setExerciseSubmitted(true);
    const stats = computeExerciseStats();
    const durationSec = Math.max(1, Math.round((Date.now() - exerciseStartedAtRef.current) / 1000));
    if (onAttemptSubmitted && stats.correct + stats.wrong > 0) {
      const attemptId = `rkxbook-${activeExercise.testId}-${Date.now()}`;
      const res = await onAttemptSubmitted({
        attemptId,
        testTitle: `${effectiveBrand} · ${activeExerciseMeta?.chapterTitle || activeExercise.title} (${activeExerciseMeta?.label || 'PYQ'})`,
        source: 'recent',
        mode: exerciseMode,
        total: activeExercise.questions.length,
        correct: stats.correct,
        wrong: stats.wrong,
        score: stats.score,
        maxScore: Math.max(1, stats.maxScore),
        durationSec,
      });
      if (res?.ok) {
        setLeaderboardSyncMsg(
          res.rank
            ? `Saved to ${effectiveBrand} Leaderboard — Rank #${res.rank}`
            : `Saved to ${effectiveBrand} Leaderboard`
        );
      }
    }
  }, [
    activeExercise,
    activeExerciseMeta,
    computeExerciseStats,
    effectiveBrand,
    exerciseMode,
    exerciseSubmitted,
    onAttemptSubmitted,
  ]);

  const handleOptionToggle = (q: RkxExerciseQuestion, optId: string) => {
    if (exerciseSubmitted) return;
    if (q.isMultiple) {
      setSelectedOptions((prev) => {
        const cur = prev[q.id] || [];
        const next = cur.includes(optId) ? cur.filter((x) => x !== optId) : [...cur, optId];
        return { ...prev, [q.id]: next };
      });
    } else {
      setSelectedOptions((prev) => ({ ...prev, [q.id]: [optId] }));
      if (exerciseMode === 'practice') {
        setCheckedQuestions((prev) => ({ ...prev, [q.id]: true }));
        setRevealedSolutions((prev) => ({ ...prev, [q.id]: true }));
      }
    }
  };

  // -------------------------------------------------------------------------
  // Image Zoom Lightbox Overlay
  // -------------------------------------------------------------------------
  const zoomLightbox = zoomedImage ? (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/90 backdrop-blur-sm p-4"
      onClick={() => setZoomedImage(null)}
    >
      <button
        type="button"
        onClick={() => setZoomedImage(null)}
        className="absolute top-4 right-4 h-10 w-10 rounded-full bg-white/15 hover:bg-white/25 text-white inline-flex items-center justify-center"
        title="Close zoom"
      >
        <X className="h-5 w-5" />
      </button>
      <div
        className="max-h-[92vh] max-w-[96vw] overflow-auto rounded-2xl bg-white p-3 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={zoomedImage.src}
          alt={zoomedImage.alt}
          referrerPolicy="no-referrer"
          className="max-w-none sm:max-w-[88vw] h-auto object-contain"
        />
      </div>
    </div>
  ) : null;

  // -------------------------------------------------------------------------
  // Sandboxed Chapter Reader OR Protected PDF Viewer Modal
  // -------------------------------------------------------------------------
  if (activeReader) {
    const iframeUrl = buildProtectedMediaUrl(activeReader.url, deviceId);
    const downloadHref = activeReader.downloadUrl
      ? buildProtectedMediaUrl(activeReader.downloadUrl, deviceId)
      : '';
    const isPdf = activeReader.type === 'pdf';

    return (
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-2 sm:p-5">
        <div
          className={`relative w-full flex flex-col rounded-2xl border rkx-card overflow-hidden shadow-2xl transition-all ${
            readerExpanded ? 'h-[96vh] max-w-[98vw]' : 'h-[88vh] max-w-5xl'
          }`}
        >
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b rkx-border rkx-surface">
            <div className="min-w-0 flex items-center gap-2.5">
              <span
                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                  isPdf ? 'bg-rose-500/15 text-rose-500' : 'bg-cyan-500/15 text-cyan-500'
                }`}
              >
                {isPdf ? <FileText className="h-4 w-4" /> : <BookOpen className="h-4 w-4" />}
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-widest rkx-text-brand-accent truncate">
                  {effectiveBrand} {isPdf ? 'Protected PDF Viewer' : 'Protected Digital Reader'}
                </p>
                <h3 className="text-sm font-bold rkx-text-primary truncate">{activeReader.title}</h3>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {downloadHref && (
                <a
                  href={downloadHref}
                  download
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/25 px-3 py-1.5 text-xs font-bold"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Download PDF</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => setReaderExpanded((v) => !v)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border rkx-border rkx-surface rkx-text-primary hover:border-cyan-500/50"
                title={readerExpanded ? 'Exit full view' : 'Expand viewer'}
              >
                {readerExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveReader(null);
                  setReaderExpanded(false);
                }}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20"
                title="Close viewer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex-1 bg-white relative">
            <iframe
              key={iframeUrl}
              src={iframeUrl}
              title={activeReader.title}
              {...(isPdf ? {} : { sandbox: '' })}
              referrerPolicy="no-referrer"
              className="w-full h-full border-0"
            />
          </div>
          <div className="px-4 py-2 border-t rkx-border rkx-surface flex items-center justify-between text-[11px] rkx-text-muted">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              {isPdf
                ? `Protected Stream · Signed Access · ${effectiveBrand} Verified`
                : `Sandboxed · Script-Free · ${effectiveBrand} Verified`}
            </span>
            <span className="hidden sm:inline">
              {isPdf ? 'Use Download PDF button to save a copy for offline study' : 'Scroll inside to read the full chapter with diagrams'}
            </span>
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Interactive Exercise / PYQ Runner View
  // -------------------------------------------------------------------------
  if (loadingExercise || exerciseError || activeExercise) {
    const stats = computeExerciseStats();
    return (
      <>
        {zoomLightbox}
        <div className="rounded-[24px] border rkx-card overflow-hidden">
          <div className="px-4 sm:px-6 py-4 border-b rkx-border rkx-surface flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <button
                type="button"
                onClick={() => {
                  setActiveExercise(null);
                  setExerciseError(null);
                  setExerciseSubmitted(false);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold rkx-text-accent mb-1"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Chapters
              </button>
              <h3 className="font-display text-base sm:text-lg font-bold rkx-text-primary truncate">
                {activeExerciseMeta?.chapterTitle || activeExercise?.title || 'Practice Set'}
              </h3>
              <p className="text-xs rkx-text-muted truncate">
                {effectiveBrand} · {activeExerciseMeta?.bookTitle} · {activeExerciseMeta?.label}
              </p>
            </div>
            {activeExercise && !exerciseSubmitted && (
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-xl border rkx-border p-0.5 rkx-surface">
                  <button
                    type="button"
                    onClick={() => setExerciseMode('practice')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                      exerciseMode === 'practice' ? 'bg-cyan-500 text-white' : 'rkx-text-muted'
                    }`}
                  >
                    Practice
                  </button>
                  <button
                    type="button"
                    onClick={() => setExerciseMode('exam')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                      exerciseMode === 'exam' ? 'bg-amber-500 text-white' : 'rkx-text-muted'
                    }`}
                  >
                    Exam Mode
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSubmitExercise()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-1.5 text-xs font-bold"
                >
                  <Trophy className="h-3.5 w-3.5" />
                  Submit
                </button>
              </div>
            )}
          </div>

          {loadingExercise ? (
            <div className="py-16 flex flex-col items-center gap-3 rkx-text-muted">
              <Loader2 className="h-7 w-7 animate-spin text-cyan-500" />
              <p className="text-sm font-medium">Loading real questions, images &amp; answers from {effectiveBrand}...</p>
            </div>
          ) : exerciseError ? (
            <div className="p-8 text-center space-y-3">
              <XCircle className="h-9 w-9 text-rose-500 mx-auto" />
              <p className="text-sm font-semibold rkx-text-primary">{exerciseError}</p>
              <button
                type="button"
                onClick={() => {
                  setActiveExercise(null);
                  setExerciseError(null);
                }}
                className="rounded-xl rkx-cta-primary px-4 py-2 text-xs font-bold"
              >
                Back to Chapters
              </button>
            </div>
          ) : activeExercise && currentQ ? (
            <div className="p-4 sm:p-6 space-y-5">
              {exerciseSubmitted && (
                <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-display text-base sm:text-lg font-extrabold rkx-text-primary inline-flex items-center gap-2">
                      <Trophy className="h-5 w-5 text-amber-500" />
                      Result Summary — {stats.score} / {stats.maxScore} Marks
                    </h4>
                    <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-700 dark:text-emerald-200">
                      {stats.accuracy}% Accuracy
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl rkx-surface border rkx-border py-2">
                      <div className="text-lg font-extrabold text-emerald-500">{stats.correct}</div>
                      <div className="text-[11px] rkx-text-muted">Correct</div>
                    </div>
                    <div className="rounded-xl rkx-surface border rkx-border py-2">
                      <div className="text-lg font-extrabold text-rose-500">{stats.wrong}</div>
                      <div className="text-[11px] rkx-text-muted">Wrong</div>
                    </div>
                    <div className="rounded-xl rkx-surface border rkx-border py-2">
                      <div className="text-lg font-extrabold rkx-text-primary">{stats.skipped}</div>
                      <div className="text-[11px] rkx-text-muted">Skipped</div>
                    </div>
                  </div>
                  {leaderboardSyncMsg && (
                    <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5" />
                      {leaderboardSyncMsg}
                    </p>
                  )}
                </div>
              )}

              {/* Question Palette */}
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {activeExercise.questions.map((q, idx) => {
                  const status = evaluateQuestionStatus(q, selectedOptions[q.id], numericAnswers[q.id]);
                  const hasInput = (selectedOptions[q.id]?.length || 0) > 0 || Boolean((numericAnswers[q.id] || '').trim());
                  const isActive = idx === qIndex;
                  let cls = 'border rkx-border rkx-surface rkx-text-muted';
                  if (isActive) {
                    cls = 'border-cyan-500 bg-cyan-500 text-white shadow';
                  } else if (hasInput) {
                    if (exerciseSubmitted || checkedQuestions[q.id]) {
                      cls =
                        status === 'correct'
                          ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-700 dark:text-emerald-200'
                          : 'border-rose-500/50 bg-rose-500/20 text-rose-700 dark:text-rose-200';
                    } else {
                      cls = 'border-sky-500/50 bg-sky-500/20 text-sky-700 dark:text-sky-200';
                    }
                  }
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setQIndex(idx)}
                      className={`h-8 min-w-8 px-2 rounded-lg text-xs font-bold font-mono-tabular shrink-0 transition-colors ${cls}`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>

              {/* Active Question Card */}
              <div className="rounded-2xl border rkx-border rkx-surface p-4 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-tabular font-extrabold px-2.5 py-1 rounded-lg bg-cyan-500/15 rkx-text-accent">
                      Q{qIndex + 1} / {activeExercise.totalQuestions}
                    </span>
                    <span className="px-2 py-0.5 rounded-md border rkx-border rkx-card font-bold rkx-text-primary">
                      {currentQ.isMultiple ? 'Multiple Correct' : currentQ.isNumeric ? currentQ.type || 'Numeric' : 'Single Choice'}
                    </span>
                    {currentQ.topic && (
                      <span className="px-2 py-0.5 rounded-md border rkx-border rkx-text-muted font-medium">
                        {currentQ.topic}
                      </span>
                    )}
                    {currentQ.pyqYears.length > 0 && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold">
                        {currentQ.pyqYears.join(', ')}
                      </span>
                    )}
                  </div>
                  <span className="font-mono-tabular text-[11px] rkx-text-muted">
                    +{currentQ.positiveMarks} / -{currentQ.negativeMarks}
                  </span>
                </div>

                {/* Optional Comprehension Passage */}
                {(currentQ.comprehensionText || currentQ.comprehensionImageUrl) && (
                  <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/8 p-3.5 space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
                      Comprehension Passage
                    </p>
                    {currentQ.comprehensionImageUrl && (
                      <ZoomableProtectedImage
                        url={currentQ.comprehensionImageUrl}
                        deviceId={deviceId}
                        alt={`Passage ${qIndex + 1}`}
                        maxHeightClass="max-h-[260px]"
                        onZoom={(src, alt) => setZoomedImage({ src, alt })}
                      />
                    )}
                    {currentQ.comprehensionText && (
                      <p className="text-xs sm:text-sm rkx-text-primary whitespace-pre-line leading-relaxed">
                        {currentQ.comprehensionText}
                      </p>
                    )}
                  </div>
                )}

                {currentQ.questionImageUrl && (
                  <ZoomableProtectedImage
                    url={currentQ.questionImageUrl}
                    deviceId={deviceId}
                    alt={`Question ${qIndex + 1}`}
                    onZoom={(src, alt) => setZoomedImage({ src, alt })}
                  />
                )}

                {currentQ.questionText && (
                  <p className="text-sm sm:text-base font-medium rkx-text-primary whitespace-pre-line leading-relaxed">
                    {currentQ.questionText}
                  </p>
                )}

                {/* Answer Input Area: Numeric/Integer OR Single/Multiple MCQ */}
                {currentQ.isNumeric || currentQ.options.length === 0 ? (
                  <div className="rounded-xl border rkx-border rkx-card p-4 space-y-3">
                    <label className="block text-xs font-bold rkx-text-primary">
                      Enter your numeric / short answer:
                    </label>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <input
                        type="text"
                        disabled={exerciseSubmitted}
                        value={currentNumericVal}
                        onChange={(e) =>
                          setNumericAnswers((prev) => ({ ...prev, [currentQ.id]: e.target.value }))
                        }
                        placeholder="Type answer (e.g. 46 or 3.5)..."
                        className="flex-1 min-w-[180px] rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 text-sm font-mono-tabular font-bold rkx-text-primary focus:outline-none focus:border-cyan-500"
                      />
                      {!exerciseSubmitted && (
                        <button
                          type="button"
                          onClick={() => {
                            setCheckedQuestions((prev) => ({ ...prev, [currentQ.id]: true }));
                            setRevealedSolutions((prev) => ({ ...prev, [currentQ.id]: true }));
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-primary px-4 py-2.5 text-xs font-bold"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Check Answer
                        </button>
                      )}
                    </div>
                    {isCurrentChecked && currentOfficialAnswer && (
                      <div
                        className={`rounded-lg px-3 py-2 text-xs font-bold inline-flex items-center gap-2 ${
                          currentEval === 'correct'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'
                            : 'bg-amber-500/15 text-amber-800 dark:text-amber-200'
                        }`}
                      >
                        {currentEval === 'correct' ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                        ) : (
                          <Eye className="h-4 w-4 text-amber-500" />
                        )}
                        Official Answer: <span className="font-mono-tabular text-sm">{currentOfficialAnswer}</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {currentQ.isMultiple && !exerciseSubmitted && (
                      <p className="text-xs font-semibold text-amber-600 dark:text-amber-300">
                        Select all correct options, then tap Check Answer.
                      </p>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {currentQ.options.map((opt, oi) => {
                        const isSelected = currentPickedIds.includes(opt.id);
                        const isCorrect = currentQ.correctOptionIds.includes(opt.id);
                        let cls = 'border rkx-border rkx-card hover:border-cyan-500/50 rkx-text-primary';
                        if (isCurrentChecked) {
                          if (isCorrect) {
                            cls = 'border-emerald-500 bg-emerald-500/15 text-emerald-800 dark:text-emerald-100';
                          } else if (isSelected && !isCorrect) {
                            cls = 'border-rose-500 bg-rose-500/15 text-rose-800 dark:text-rose-100';
                          }
                        } else if (isSelected) {
                          cls = 'border-cyan-500 bg-cyan-500/15 rkx-text-primary ring-1 ring-cyan-500/50';
                        }

                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={exerciseSubmitted}
                            onClick={() => handleOptionToggle(currentQ, opt.id)}
                            className={`text-left rounded-xl p-3 transition-all flex items-start gap-3 ${cls}`}
                          >
                            <span className="h-7 w-7 shrink-0 rounded-lg border border-current/25 inline-flex items-center justify-center text-xs font-extrabold">
                              {String.fromCharCode(65 + oi)}
                            </span>
                            <div className="min-w-0 flex-1 space-y-1.5">
                              {opt.imageUrl ? (
                                <img
                                  src={buildProtectedMediaUrl(opt.imageUrl, deviceId)}
                                  alt={`Option ${String.fromCharCode(65 + oi)}`}
                                  referrerPolicy="no-referrer"
                                  className="max-h-28 rounded bg-white p-1"
                                />
                              ) : (
                                <span className="text-sm font-semibold">{opt.text}</span>
                              )}
                            </div>
                            {isCurrentChecked && isCorrect && (
                              <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-1" />
                            )}
                            {isCurrentChecked && isSelected && !isCorrect && (
                              <XCircle className="h-4 w-4 text-rose-500 shrink-0 mt-1" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                    {currentQ.isMultiple && !exerciseSubmitted && currentPickedIds.length > 0 && !isCurrentChecked && (
                      <button
                        type="button"
                        onClick={() => {
                          setCheckedQuestions((prev) => ({ ...prev, [currentQ.id]: true }));
                          setRevealedSolutions((prev) => ({ ...prev, [currentQ.id]: true }));
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-primary px-4 py-2 text-xs font-bold"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Check Selected Options
                      </button>
                    )}
                  </div>
                )}

                {/* Official Answer + Solution Images + Text + Video Solution Reveal */}
                <div className="pt-2 space-y-2.5">
                  {!revealedSolutions[currentQ.id] && !exerciseSubmitted ? (
                    <button
                      type="button"
                      onClick={() => {
                        setCheckedQuestions((prev) => ({ ...prev, [currentQ.id]: true }));
                        setRevealedSolutions((prev) => ({ ...prev, [currentQ.id]: true }));
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-bold rkx-text-accent hover:underline"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Show Official {effectiveBrand} Answer &amp; Solution
                    </button>
                  ) : (
                    <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/8 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider rkx-text-accent">
                          {effectiveBrand} Official Answer &amp; Detailed Solution
                        </p>
                        {currentOfficialAnswer && (
                          <span className="rounded-md bg-emerald-500/20 text-emerald-700 dark:text-emerald-200 px-2.5 py-0.5 text-xs font-extrabold font-mono-tabular">
                            Answer: {currentOfficialAnswer}
                          </span>
                        )}
                      </div>

                      {currentSolutionImages.map((solImgUrl, si) => (
                        <ZoomableProtectedImage
                          key={`${solImgUrl}-${si}`}
                          url={solImgUrl}
                          deviceId={deviceId}
                          alt={`Solution ${qIndex + 1} step ${si + 1}`}
                          onZoom={(src, alt) => setZoomedImage({ src, alt })}
                        />
                      ))}

                      {currentQ.solutionText && (
                        <p className="text-xs sm:text-sm rkx-text-primary whitespace-pre-line leading-relaxed">
                          {currentQ.solutionText}
                        </p>
                      )}

                      {!currentSolutionImages.length && !currentQ.solutionText && (
                        <p className="text-xs rkx-text-muted">
                          {currentOfficialAnswer
                            ? `Correct answer is ${currentOfficialAnswer}.`
                            : 'Official step-by-step image explanation is not attached for this question.'}
                        </p>
                      )}

                      {currentQ.videoUrl && (
                        <div className="pt-1 space-y-2">
                          {!showVideoMap[currentQ.id] ? (
                            <button
                              type="button"
                              onClick={() => setShowVideoMap((prev) => ({ ...prev, [currentQ.id]: true }))}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/12 text-rose-600 dark:text-rose-300 px-3 py-1.5 text-xs font-bold hover:bg-rose-500/20"
                            >
                              <PlayCircle className="h-4 w-4" />
                              Watch Video Solution
                            </button>
                          ) : (
                            <div className="aspect-video w-full rounded-xl overflow-hidden border rkx-border bg-black">
                              <iframe
                                src={currentQ.videoUrl}
                                title={`Video solution Q${qIndex + 1}`}
                                allow="accelerometer; encrypted-media; gyroscope; picture-in-picture"
                                allowFullScreen
                                referrerPolicy="no-referrer"
                                className="w-full h-full border-0"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Footer Navigation */}
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={qIndex === 0}
                  onClick={() => setQIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface px-4 py-2 text-xs font-bold rkx-text-primary disabled:opacity-40"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Previous
                </button>
                <button
                  type="button"
                  disabled={qIndex >= activeExercise.questions.length - 1}
                  onClick={() => setQIndex((i) => Math.min(activeExercise.questions.length - 1, i + 1))}
                  className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-primary px-4 py-2 text-xs font-bold disabled:opacity-40"
                >
                  Next Question
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </>
    );
  }

  // -------------------------------------------------------------------------
  // Selected Book -> Chapters View
  // -------------------------------------------------------------------------
  if (selectedBook) {
    return (
      <div className="space-y-5">
        <div className="rounded-[24px] border rkx-card p-5 sm:p-6 flex flex-col sm:flex-row gap-5 items-start">
          <div className="w-24 sm:w-28 aspect-[3/4] rounded-xl overflow-hidden border rkx-border shrink-0 group">
            <BookCover
              title={selectedBook.title}
              subject={selectedBook.subject}
              coverUrl={selectedBook.coverUrl}
              deviceId={deviceId}
              bookType={selectedBook.bookType}
            />
          </div>
          <div className="min-w-0 flex-1 space-y-2.5">
            <button
              type="button"
              onClick={() => setSelectedBook(null)}
              className="inline-flex items-center gap-1.5 text-xs font-bold rkx-text-accent hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to {effectiveBrand} Books Library
            </button>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold rkx-text-primary leading-tight">
              {selectedBook.title}
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-0.5 rounded-lg bg-cyan-500/15 rkx-text-accent font-bold">
                {selectedBook.subject}
              </span>
              {selectedBook.displayClass && (
                <span className="px-2.5 py-0.5 rounded-lg border rkx-border rkx-surface rkx-text-primary font-semibold">
                  {selectedBook.displayClass}
                </span>
              )}
              {selectedBook.bookType === 'QUESTION_BANK' && (
                <span className="px-2.5 py-0.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold">
                  PYQ &amp; Question Bank
                </span>
              )}
              <span className="px-2.5 py-0.5 rounded-lg border rkx-border rkx-surface rkx-text-muted font-medium">
                By {selectedBook.author}
              </span>
              {selectedBook.edition && (
                <span className="px-2.5 py-0.5 rounded-lg border rkx-border rkx-surface rkx-text-muted font-medium">
                  {selectedBook.edition}
                </span>
              )}
            </div>
            <div className="pt-1 max-w-md relative">
              <Search className="h-4 w-4 rkx-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={chapterSearch}
                onChange={(e) => setChapterSearch(e.target.value)}
                placeholder="Search chapters or topics..."
                className="w-full rounded-xl border rkx-border rkx-surface pl-9 pr-3 py-2 text-xs rkx-text-primary focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>
        </div>

        {loadingChapters ? (
          <div className="rounded-2xl border rkx-card py-14 flex flex-col items-center gap-3 rkx-text-muted">
            <Loader2 className="h-6 w-6 animate-spin text-cyan-500" />
            <p className="text-sm font-medium">Checking real chapters, PDFs, PYQ trends &amp; exercises...</p>
          </div>
        ) : chapterError ? (
          <div className="rounded-2xl border rkx-card p-8 text-center space-y-3">
            <Lock className="h-8 w-8 text-amber-500 mx-auto" />
            <p className="text-sm font-semibold rkx-text-primary">{chapterError}</p>
            <button
              type="button"
              onClick={() => void openBook(selectedBook)}
              className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-primary px-4 py-2 text-xs font-bold"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        ) : filteredChapters.length === 0 ? (
          <div className="rounded-2xl border rkx-card p-8 text-center text-sm rkx-text-muted">
            No matching chapters found.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {filteredChapters.map((ch) => {
              const isPdfChapter = ch.readerType === 'pdf';
              const pdfDownloadHref = ch.downloadPdfUrl
                ? buildProtectedMediaUrl(ch.downloadPdfUrl, deviceId)
                : '';

              return (
                <div
                  key={ch.id}
                  className="rounded-2xl border rkx-card p-4 sm:p-5 flex flex-col justify-between gap-4 hover:border-cyan-500/40 transition-colors"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <span className="h-8 w-8 shrink-0 rounded-xl bg-cyan-500/15 rkx-text-accent font-mono-tabular text-xs font-extrabold inline-flex items-center justify-center">
                          {ch.chapterNumber}
                        </span>
                        <div className="min-w-0">
                          <h3 className="font-display text-sm sm:text-base font-bold rkx-text-primary leading-snug">
                            {ch.title}
                          </h3>
                          <p className="text-[11px] rkx-text-muted mt-0.5">
                            {ch.totalExerciseQuestions > 0
                              ? `${ch.totalExerciseQuestions} verified live questions`
                              : isPdfChapter
                              ? `Full chapter PDF${ch.totalPages ? ` · ${ch.totalPages} pages` : ''}`
                              : ch.hasReader
                              ? 'Digital interactive chapter'
                              : 'Chapter overview'}
                          </p>
                        </div>
                      </div>

                      {ch.hasReader && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setActiveReader({
                                title: `${ch.chapterNumber}. ${ch.title}`,
                                url: ch.readerUrl,
                                downloadUrl: ch.downloadPdfUrl,
                                type: isPdfChapter ? 'pdf' : 'html',
                              })
                            }
                            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold shrink-0 ${
                              isPdfChapter
                                ? 'bg-rose-600 hover:bg-rose-500 text-white'
                                : 'rkx-cta-primary'
                            }`}
                          >
                            {isPdfChapter ? <FileText className="h-3.5 w-3.5" /> : <BookOpen className="h-3.5 w-3.5" />}
                            {isPdfChapter ? 'Open PDF' : 'Read'}
                          </button>
                          {pdfDownloadHref && (
                            <a
                              href={pdfDownloadHref}
                              download
                              title="Download PDF"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/12 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/20"
                            >
                              <Download className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>
                      )}
                    </div>

                    {ch.importanceSummary && (
                      <p className="text-xs rkx-text-muted leading-relaxed line-clamp-3">
                        {ch.importanceSummary}
                      </p>
                    )}

                    {ch.graphs.length > 0 && (
                      <div className={`grid grid-cols-1 ${ch.graphs.length > 1 ? 'sm:grid-cols-2' : ''} gap-2`}>
                        {ch.graphs.slice(0, 2).map((g, gi) => (
                          <MiniPyqGraph key={`${g.exam}-${gi}`} graph={g} />
                        ))}
                      </div>
                    )}
                  </div>

                  {ch.exercises.length > 0 ? (
                    <div className="pt-2 border-t rkx-border flex flex-wrap gap-2">
                      {ch.exercises.map((ex) => (
                        <button
                          key={ex.testId}
                          type="button"
                          onClick={() => void launchExercise(selectedBook, ch, ex)}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${getExerciseBadgeClass(ex.category)}`}
                        >
                          <Play className="h-3 w-3" />
                          <span>{ex.title}</span>
                          {ex.questionCount > 0 && (
                            <span className="font-mono-tabular opacity-80">({ex.questionCount})</span>
                          )}
                        </button>
                      ))}
                    </div>
                  ) : !ch.hasReader ? (
                    <div className="pt-2 border-t rkx-border text-[11px] rkx-text-muted">
                      Full PDF / test bank for this chapter is not included in the public archive yet.
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Main Catalog View
  // -------------------------------------------------------------------------
  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="rounded-[24px] border rkx-card p-5 sm:p-6 bg-gradient-to-br from-cyan-500/10 via-transparent to-amber-500/10">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] rkx-text-brand-accent">
              <ShieldCheck className="h-4 w-4 text-emerald-500" />
              {effectiveBrand} Protected Digital Library
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-extrabold rkx-text-primary">
              {effectiveBrand} Digital Books, NEET &amp; JEE PYQ Vault
            </h2>
            <p className="text-xs sm:text-sm rkx-text-muted max-w-2xl">
              Class 6–12+ interactive textbooks &amp; PDFs, 39 Years NEET &amp; 48 Years JEE Advanced solved modules, real question/solution images with zoom, Multi-correct &amp; Numeric answers, and year-wise PYQ graphs — 100% protected.
            </p>
          </div>
          {catalog && (
            <div className="grid grid-cols-3 gap-2.5 shrink-0">
              <div className="rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 text-center">
                <div className="font-display text-lg font-extrabold rkx-text-primary font-mono-tabular">
                  {catalog.totalBooks}
                </div>
                <div className="text-[10px] font-bold uppercase tracking-wider rkx-text-muted">Books</div>
              </div>
              <div className="rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 text-center">
                <div className="font-display text-lg font-extrabold text-amber-500 font-mono-tabular">
                  {catalog.questionBankCount}
                </div>
                <div className="text-[10px] font-bold uppercase tracking-wider rkx-text-muted">PYQ Banks</div>
              </div>
              <div className="rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 text-center">
                <div className="font-display text-lg font-extrabold text-cyan-500 font-mono-tabular">
                  {catalog.textbookCount}
                </div>
                <div className="text-[10px] font-bold uppercase tracking-wider rkx-text-muted">Textbooks</div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-2xl border rkx-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl border rkx-border p-1 rkx-surface">
            {(
              [
                { id: 'ALL', label: 'All Library' },
                { id: 'QUESTION_BANK', label: 'PYQ & Question Banks' },
                { id: 'TEXTBOOK', label: 'Digital Textbooks' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setTypeFilter(opt.id);
                  setVisibleCount(24);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  typeFilter === opt.id ? 'bg-cyan-500 text-white shadow-sm' : 'rkx-text-muted hover:rkx-text-primary'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="h-4 w-4 rkx-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleCount(24);
              }}
              placeholder="Search Physics, NEET 39 Yrs, JEE, Solved Papers..."
              className="w-full rounded-xl border rkx-border rkx-surface pl-9 pr-3 py-2 text-xs rkx-text-primary focus:outline-none focus:border-cyan-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value);
              setVisibleCount(24);
            }}
            className="rounded-xl border rkx-border rkx-surface px-3 py-1.5 text-xs font-semibold rkx-text-primary focus:outline-none focus:border-cyan-500"
          >
            <option value="ALL">All Classes</option>
            {(catalog?.classes || []).map((c) => (
              <option key={c} value={c}>
                Class {c}
              </option>
            ))}
          </select>

          <select
            value={subjectFilter}
            onChange={(e) => {
              setSubjectFilter(e.target.value);
              setVisibleCount(24);
            }}
            className="rounded-xl border rkx-border rkx-surface px-3 py-1.5 text-xs font-semibold rkx-text-primary focus:outline-none focus:border-cyan-500"
          >
            <option value="ALL">All Subjects</option>
            {(catalog?.subjects || []).map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={examFilter}
            onChange={(e) => {
              setExamFilter(e.target.value);
              setVisibleCount(24);
            }}
            className="rounded-xl border rkx-border rkx-surface px-3 py-1.5 text-xs font-semibold rkx-text-primary focus:outline-none focus:border-cyan-500"
          >
            <option value="ALL">All Exams</option>
            {(catalog?.exams || []).map((ex) => (
              <option key={ex} value={ex}>
                {formatExamLabel(ex)}
              </option>
            ))}
          </select>

          {(typeFilter !== 'ALL' || classFilter !== 'ALL' || subjectFilter !== 'ALL' || examFilter !== 'ALL' || searchQuery) && (
            <button
              type="button"
              onClick={() => {
                setTypeFilter('ALL');
                setClassFilter('ALL');
                setSubjectFilter('ALL');
                setExamFilter('ALL');
                setSearchQuery('');
                setVisibleCount(24);
              }}
              className="text-xs font-bold text-rose-500 hover:underline px-2"
            >
              Reset
            </button>
          )}

          <span className="ml-auto text-xs font-mono-tabular rkx-text-muted">
            {filteredBooks.length} shown
          </span>
        </div>
      </div>

      {/* Body States */}
      {loadingCatalog ? (
        <div className="rounded-2xl border rkx-card py-16 flex flex-col items-center gap-3 rkx-text-muted">
          <Loader2 className="h-7 w-7 animate-spin text-cyan-500" />
          <p className="text-sm font-medium">Loading {effectiveBrand} Digital Books &amp; PYQ Library...</p>
        </div>
      ) : catalogError ? (
        <div className="rounded-2xl border rkx-card p-8 text-center space-y-3">
          <Lock className="h-9 w-9 text-amber-500 mx-auto" />
          <p className="text-sm font-semibold rkx-text-primary">{catalogError}</p>
          <button
            type="button"
            onClick={() => void loadCatalog()}
            className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-primary px-4 py-2 text-xs font-bold"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      ) : filteredBooks.length === 0 ? (
        <div className="rounded-2xl border rkx-card p-10 text-center space-y-2">
          <Layers className="h-8 w-8 rkx-text-muted mx-auto" />
          <p className="text-sm font-semibold rkx-text-primary">No books match your filters.</p>
          <p className="text-xs rkx-text-muted">Try switching class, subject, or clearing the search box.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5 sm:gap-4">
            {filteredBooks.slice(0, visibleCount).map((book) => (
              <button
                key={book.id}
                type="button"
                onClick={() => void openBook(book)}
                className="group text-left rounded-2xl border rkx-card overflow-hidden flex flex-col hover:border-cyan-500/50 hover:shadow-lg transition-all"
              >
                <div className="relative aspect-[3/4] w-full overflow-hidden border-b rkx-border">
                  <BookCover
                    title={book.title}
                    subject={book.subject}
                    coverUrl={book.coverUrl}
                    deviceId={deviceId}
                    bookType={book.bookType}
                  />
                  {book.bookType === 'QUESTION_BANK' && (
                    <span className="absolute top-2 left-2 rounded-md bg-amber-500 text-slate-950 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider shadow">
                      PYQ Bank
                    </span>
                  )}
                  {book.displayClass && (
                    <span className="absolute bottom-2 right-2 rounded-md bg-slate-950/80 text-white px-2 py-0.5 text-[10px] font-bold backdrop-blur-sm">
                      {book.displayClass}
                    </span>
                  )}
                </div>
                <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider rkx-text-accent">
                      {book.subject}
                    </span>
                    <h3 className="mt-0.5 text-xs sm:text-sm font-bold rkx-text-primary line-clamp-2 leading-snug">
                      {book.title}
                    </h3>
                  </div>
                  <div className="flex items-center justify-between text-[11px] rkx-text-muted pt-1 border-t rkx-border">
                    <span className="truncate">{book.author}</span>
                    <span className="font-mono-tabular shrink-0 ml-1">
                      {book.chaptersCount > 0 ? `${book.chaptersCount} ch` : 'Open'}
                    </span>
                  </div>
                </div>
              </button>
            ))}
          </div>

          {filteredBooks.length > visibleCount && (
            <div className="text-center pt-2">
              <button
                type="button"
                onClick={() => setVisibleCount((n) => n + 24)}
                className="inline-flex items-center gap-2 rounded-xl border rkx-border rkx-card hover:border-cyan-500/50 px-5 py-2.5 text-xs font-bold rkx-text-primary transition-colors"
              >
                Load More Books ({filteredBooks.length - visibleCount} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
