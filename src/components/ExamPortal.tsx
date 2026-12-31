import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Clock,
  Eraser,
  Flag,
  Flame,
  Globe,
  History,
  Layers,
  LayoutGrid,
  Loader2,
  Megaphone,
  Menu,
  Play,
  RotateCcw,
  Rows3,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Timer,
  Trash2,
  Trophy,
  XCircle,
  Zap,
} from 'lucide-react';
import { collection, onSnapshot } from 'firebase/firestore';
import { type StudyBook } from '../data/examLibrary';
import { db, getAppCheckHeaders } from '../lib/firebase';
import { buildPortalSecurityHeaders } from '../lib/portalHeaders';
import { DEFAULT_LOGO_URL, handleLogoError, safeHref } from '../lib/url';
import type {
  CategorySettings,
  CustomBookRecord,
  DeviceActivationInfo,
  ExternalMockLinkItem,
  LeaderboardAttemptSubmitResult,
  SiteFontFamily,
  SiteSettings,
  SiteTextAccent,
  SiteThemeMode,
  StudentLeaderboardProfile,
} from '../types/raavankingx';
import { AdSenseSlot } from './AdSenseSlot';
import { BannerCarousel } from './BannerCarousel';
import { BrandMark } from './BrandMark';
import { ExternalMockLinksSection } from './ExternalMockLinksSection';
import { LeaderboardSection } from './LeaderboardSection';
import { LiveRankSpotlightBar } from './LiveRankSpotlightBar';
import NcertBooksSection from './NcertBooksSection';
import RkxBooksSection from './RkxBooksSection';
import { PortalDrawer, type PortalFontScale } from './PortalDrawer';
import {
  RecentTestsSection,
  type RecentTestAttemptPayload,
  type RecentTestsStats,
} from './RecentTestsSection';
import { SocialLinksBar } from './SocialLinksBar';
import { StudentNameModal } from './StudentNameModal';

interface ExamPortalProps {
  deviceId: string;
  siteSettings: SiteSettings;
  deviceStatus: DeviceActivationInfo;
  categorySettings?: CategorySettings;
  externalMockLinks?: ExternalMockLinkItem[];
  selectedCategoryId?: string | null;
  onSelectCategory?: (categoryId: string | null) => void;
  onOpenCategoryPicker?: () => void;
  themeMode: SiteThemeMode;
  textAccent: SiteTextAccent;
  fontFamily: SiteFontFamily;
  fontScale: PortalFontScale;
  booksRefreshVersion?: number;
  leaderboardRefreshVersion?: number;
  onChangeTheme: (mode: SiteThemeMode) => void;
  onToggleAccent: (accent: SiteTextAccent) => void;
  onChangeFontFamily: (font: SiteFontFamily) => void;
  onChangeFontScale: (scale: PortalFontScale) => void;
  onOpenAnnouncement: () => void;
  onRequireActivation?: () => void;
  onDeactivateLocalView: () => void;
}

type Lang = 'hi' | 'en';
type PortalTab = 'mocks' | 'library' | 'smart_mix' | 'leaderboard' | 'history' | 'notes' | 'free_links';
type TestMode = 'instant' | 'mock';

interface CatalogBook {
  id: string;
  name: string;
  subject: string;
  chapters: number;
  questions: number;
  autoTranslate?: boolean;
  isMockSeries?: boolean;
  hasCustomHtml?: boolean;
  thumbnailUrl?: string;
  coverImageUrl?: string;
  logoUrl?: string;
}

type BilingualText = string | { en?: string; hi?: string };
type BilingualOptions = string[] | { en?: string[]; hi?: string[] };

interface BookChapterMeta {
  chapterId: string;
  chapterName: BilingualText;
  questionsCount: number;
  globalStart?: number;
}

interface BookDetail {
  bookId: string;
  bookName: string;
  subject: string;
  totalQuestions: number;
  durationMinutes?: number;
  marksPerQuestion?: number;
  negativeMark?: number;
  hasCustomHtml?: boolean;
  autoTranslate?: boolean;
  chapters: BookChapterMeta[];
}

interface PortalQuestion {
  id: string;
  chapterId?: string;
  question: BilingualText;
  options: BilingualOptions;
  img?: string;
  _bookId: string;
  _bookName?: string;
}

interface GradeEntry {
  answer: number;
  ungraded?: boolean;
  explanation?: BilingualText;
}

function isUngradedEntry(g?: GradeEntry): boolean {
  return Boolean(g && (g.ungraded || g.answer < 0));
}

interface AttemptHistoryEntry {
  id: string;
  title: string;
  mode: TestMode;
  correct: number;
  wrong: number;
  unattempted: number;
  total: number;
  score: number;
  accuracy: number;
  timestamp: string;
}

interface ActiveTestSession {
  title: string;
  subtitle: string;
  mode: TestMode;
  questions: PortalQuestion[];
  durationMinutes: number;
  marksPerQuestion: number;
  negativeMark: number;
}

const HISTORY_KEY = 'rkx_mock_history_v1';

function readText(val: BilingualText | undefined, lang: Lang): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (lang === 'hi') return val.hi || val.en || '';
  return val.en || val.hi || '';
}

function readOptions(val: BilingualOptions | undefined, lang: Lang): string[] {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  if (lang === 'hi') return val.hi || val.en || [];
  return val.en || val.hi || [];
}

function renderSplitBrandName(brandName: string) {
  const clean = (brandName || 'RaavanKingX').trim();
  const idx = clean.toLowerCase().indexOf('king');
  if (idx > 0) {
    return (
      <>
        <span className="rkx-text-primary">{clean.slice(0, idx)}</span>
        <span className="rkx-text-brand-accent">{clean.slice(idx)}</span>
      </>
    );
  }
  return <span className="rkx-text-brand-accent">{clean}</span>;
}

function classifySubjectGroup(subject: string, name: string): string {
  const s = `${subject} ${name}`.toUpperCase();
  if (
    s.includes('TEST SERIES') ||
    s.includes('FULL MOCK') ||
    s.includes('SSC OFFICIAL PYQ') ||
    s.includes('SSC CHSL') ||
    s.includes('SSC CGL SPECIAL') ||
    s.includes('BANKING') ||
    s.includes('PREVIOUS YEAR') ||
    s.includes('GENERAL PRACTICE')
  ) {
    return 'Full Mock Tests';
  }
  if (s.includes('MATH') || s.includes('CALCULATION')) return 'Maths';
  if (
    s.includes('VOCAB') ||
    s.includes('ENGLISH') ||
    s.includes('SYNONYM') ||
    s.includes('IDIOM') ||
    s.includes('ERROR') ||
    s.includes('SANJEEV') ||
    s.includes('GRAMMAR')
  ) {
    return 'English & Vocab';
  }
  if (s.includes('REASONING')) return 'Reasoning';
  if (s.includes('SCIENCE')) return 'Science';
  if (s.includes('CURRENT')) return 'Current Affairs';
  if (s.includes('HINDI')) return 'Hindi';
  return 'GK / GS';
}

function isFullMockBook(b: CatalogBook): boolean {
  return Boolean(
    b.isMockSeries ||
      b.hasCustomHtml ||
      b.id.startsWith('spidy-') ||
      b.id.startsWith('ankit-') ||
      b.id.startsWith('boe-') ||
      b.id.startsWith('tb-') ||
      classifySubjectGroup(b.subject, b.name) === 'Full Mock Tests' ||
      b.subject.toLowerCase().includes('mock')
  );
}

function classifyMockExamGroup(book: CatalogBook): string {
  if (book.id.startsWith('custom-')) return 'Admin Custom';
  const s = `${book.subject} ${book.name}`.toUpperCase();
  if (/\bRRB\b|RAILWAY|NTPC|GROUP[\s_-]*D|\bALP\b|\bRPF\b|TECHNICIAN/.test(s)) {
    return 'Railway (RRB)';
  }
  if (/POLICE|CONSTABLE|\bSI\b|DELHI POLICE|UP POLICE|BIHAR|DEFENCE|ARMY|NAVY|AIRFORCE|AGNIVEER|\bNDA\b|\bCDS\b|CAPF/.test(s)) {
    return 'Police & Defence';
  }
  if (/BANK|IBPS|\bSBI\b|\bRBI\b|\bLIC\b|NABARD|\bUIIC\b|CLERK|\bSO\b|INSURANCE|RURAL BANK|ECONOMICS/.test(s)) {
    return 'Banking';
  }
  if (/\bSSC\b|CGL|CHSL|\bMTS\b|\bGD\b|CPO|STENO|SELECTION\s*POST|PYQ/.test(s)) {
    return 'SSC Exams';
  }
  if (/MATH|QUANTITATIVE|CALCULATION|REASONING|MENTAL ABILITY/.test(s)) {
    return 'Maths & Reasoning';
  }
  if (/VOCAB|ENGLISH|GRAMMAR|ERROR\s*PRO|BLACK\s*BOOK|IDIOM|SYNONYM|COMPREHENSION/.test(s)) {
    return 'English & Vocab';
  }
  if (/GK|GS|POLITY|HISTORY|GEOGRAPHY|ECONOMICS|COMPUTER|SCIENCE|CURRENT\s*AFFAIRS|STATIC|FATMAN|PINNACLE|NPTEL/.test(s)) {
    return 'GK / GS & Current Affairs';
  }
  return 'Other Mocks';
}

const TOPIC_CHIPS = [
  { label: 'Percentage', pattern: /Percentage|प्रतिशत/i },
  { label: 'Profit & Loss', pattern: /Profit|Loss|लाभ/i },
  { label: 'Ratio', pattern: /Ratio|अनुपात/i },
  { label: 'Time & Work', pattern: /Time\s*&?\s*Work|Work|कार्य/i },
  { label: 'Interest', pattern: /Interest|ब्याज|\bSI\b|\bCI\b/i },
  { label: 'Algebra', pattern: /Algebra|बीजगणित/i },
  { label: 'Geometry', pattern: /Geometry|ज्यामिति/i },
  { label: 'Trigonometry', pattern: /Trigonometry|त्रिकोणमिति/i },
  { label: 'Number System', pattern: /Number\s*System|संख्या/i },
  { label: 'Polity', pattern: /Polity|Constitution|संविधान|राजव्यवस्था/i },
  { label: 'History', pattern: /History|इतिहास/i },
  { label: 'Geography', pattern: /Geography|भूगोल/i },
  { label: 'Science', pattern: /Science|Physics|Chemistry|Biology|विज्ञान/i },
  { label: 'Vocab / OWS', pattern: /OWS|Synonym|Antonym|Idiom|Error|Vocab/i },
  { label: 'Reasoning', pattern: /Series|Coding|Syllogism|Blood|Reasoning/i },
];

export function ExamPortal({
  deviceId,
  siteSettings,
  deviceStatus: _deviceStatus,
  categorySettings,
  externalMockLinks = [],
  selectedCategoryId = null,
  onSelectCategory,
  onOpenCategoryPicker,
  themeMode,
  textAccent,
  fontFamily,
  fontScale: appFontScale,
  booksRefreshVersion = 0,
  leaderboardRefreshVersion = 0,
  onChangeTheme,
  onToggleAccent,
  onChangeFontFamily,
  onChangeFontScale,
  onOpenAnnouncement,
  onRequireActivation,
  onDeactivateLocalView: _onDeactivateLocalView,
}: ExamPortalProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [lang, setLang] = useState<Lang>('hi');
  const [activeTab, setActiveTab] = useState<PortalTab>('library');
  const [recentTestActive, setRecentTestActive] = useState(false);
  const [recentStats, setRecentStats] = useState<RecentTestsStats>({
    totalBatches: 0,
    totalSets: 0,
    totalQuestions: 0,
  });

  // Leaderboard & Student Name State
  const STUDENT_NAME_CACHE_KEY = 'rkx_student_name_v1';
  const [studentProfile, setStudentProfile] = useState<StudentLeaderboardProfile | null>(null);
  const [cachedStudentName, setCachedStudentName] = useState<string>(() => {
    try {
      return localStorage.getItem(STUDENT_NAME_CACHE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [nameModalOpen, setNameModalOpen] = useState(false);
  const [nameModalMode, setNameModalMode] = useState<'start' | 'edit'>('start');
  const [nameModalTestTitle, setNameModalTestTitle] = useState<string | undefined>(undefined);
  const [nameModalSaving, setNameModalSaving] = useState(false);
  const [nameModalError, setNameModalError] = useState<string | null>(null);
  const pendingAfterNameRef = useRef<(() => void) | null>(null);
  const testStartedAtRef = useRef<number>(Date.now());
  const [lastRankResult, setLastRankResult] = useState<LeaderboardAttemptSubmitResult | null>(null);
  const [localLeaderboardVersion, setLocalLeaderboardVersion] = useState(0);

  // Real Books & Mock Series Catalog State
  const [books, setBooks] = useState<CatalogBook[]>([]);
  const [loadingBooks, setLoadingBooks] = useState(true);
  const [booksError, setBooksError] = useState<string | null>(null);
  const [bookSearch, setBookSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('All');
  const [mockSearch, setMockSearch] = useState('');
  const [mockExamFilter, setMockExamFilter] = useState('All Series');

  // Selected Book & Chapters State
  const [selectedBook, setSelectedBook] = useState<BookDetail | null>(null);
  const [loadingBookDetail, setLoadingBookDetail] = useState(false);
  const [chapterSearch, setChapterSearch] = useState('');
  const [chapterVisibleLimit, setChapterVisibleLimit] = useState(150);
  const [chosenChapter, setChosenChapter] = useState<BookChapterMeta | 'all' | null>(null);
  const [resolvingChapterCount, setResolvingChapterCount] = useState(false);

  // Smart Mix Builder State
  const [smartSubject, setSmartSubject] = useState('All');
  const [smartSelectedBookIds, setSmartSelectedBookIds] = useState<string[]>([]);
  const [smartLoadedChapters, setSmartLoadedChapters] = useState<
    Array<{
      key: string;
      bookId: string;
      bookName: string;
      chapterId: string;
      chapterName: BilingualText;
      count: number;
    }>
  >([]);
  const [smartSelectedChapKeys, setSmartSelectedChapKeys] = useState<string[]>([]);
  const [smartChapSearch, setSmartChapSearch] = useState('');
  const [smartLoadingChaps, setSmartLoadingChaps] = useState(false);
  const [smartError, setSmartError] = useState<string | null>(null);

  // Study Notes State (Admin Custom Study Guides)
  const [customNoteBooks, setCustomNoteBooks] = useState<StudyBook[]>([]);
  const [selectedNoteBook, setSelectedNoteBook] = useState<StudyBook | null>(null);
  const [notesSubTab, setNotesSubTab] = useState<'ncert' | 'rkx_books'>('ncert');
  const [activeNoteChapIdx, setActiveNoteChapIdx] = useState(0);

  // Active Test Runner State
  const [launchingTest, setLaunchingTest] = useState(false);
  const [activeHtmlMock, setActiveHtmlMock] = useState<{ bookId: string; name: string; html: string } | null>(null);
  const [activeTest, setActiveTest] = useState<ActiveTestSession | null>(null);
  const [currentQIdx, setCurrentQIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [marked, setMarked] = useState<Record<string, boolean>>({});
  const [gradeMap, setGradeMap] = useState<Record<string, GradeEntry>>({});
  const [gradingNow, setGradingNow] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [solutionFilter, setSolutionFilter] = useState<'all' | 'wrong' | 'correct' | 'unattempted'>('all');
  const [fontScale, setFontScale] = useState<'md' | 'lg'>('md');
  const [showPaletteMobile, setShowPaletteMobile] = useState(false);

  // History State
  const [history, setHistory] = useState<AttemptHistoryEntry[]>(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      return raw ? (JSON.parse(raw) as AttemptHistoryEntry[]) : [];
    } catch {
      return [];
    }
  });

  const loadBooksCatalog = useCallback(async () => {
    setLoadingBooks(true);
    setBooksError(null);
    try {
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch(`/api/portal/books?deviceId=${encodeURIComponent(deviceId)}`, {
        headers: buildPortalSecurityHeaders(deviceId, appCheckHeaders),
      });
      const text = await res.text();
      let data: { ok?: boolean; books?: CatalogBook[]; error?: string; code?: string } = {};
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(`Invalid server response (HTTP ${res.status})`);
      }
      if (res.status === 403 && (data.code === 'KEY_REQUIRED' || data.code === 'DEVICE_BLOCKED')) {
        onRequireActivation?.();
        return;
      }
      if (!res.ok || !data.books) {
        throw new Error(data.error || `Could not load books (HTTP ${res.status})`);
      }
      setBooks(data.books);
    } catch (err) {
      setBooksError(err instanceof Error ? err.message : 'Unable to fetch book catalog.');
    } finally {
      setLoadingBooks(false);
    }
  }, [deviceId, onRequireActivation]);

  useEffect(() => {
    void loadBooksCatalog();
  }, [loadBooksCatalog, booksRefreshVersion]);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'customBooks'),
      (snap) => {
        const list: StudyBook[] = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data() as Partial<CustomBookRecord>;
          if (data.enabled === false) return;
          const hidden = new Set(siteSettings.hiddenBookIds || []);
          if (hidden.has(`custom-${docSnap.id}`)) return;
          const chaps = Array.isArray(data.chapters) ? data.chapters : [];
          if (chaps.length === 0) return;
          const rawSubject = (data.subject || '').trim();
          const mappedCategory: StudyBook['category'] =
            rawSubject === 'English' ||
            rawSubject === 'General Studies' ||
            rawSubject === 'Quantitative' ||
            rawSubject === 'Reasoning'
              ? rawSubject
              : 'General Studies';
          list.push({
            id: `custom-${docSnap.id}`,
            title: data.name || 'Custom Study Book',
            subtitle: data.description || `${rawSubject || 'General'} · Admin Published Guide`,
            category: mappedCategory,
            examFocus: `${rawSubject || 'Exam Prep'} · ${chaps.length} Chapter(s)`,
            chaptersCount: chaps.length,
            coverImage: data.coverImageUrl || '/assets/raavankingx-hero.jpg',
            chapters: chaps.map((ch, i) => ({
              id: ch.chapterId || `ch_${i + 1}`,
              title: ch.title || `Chapter ${i + 1}`,
              summary: ch.summary || '',
              keyPoints: Array.isArray(ch.keyPoints) ? ch.keyPoints : [],
              practiceNote: ch.practiceNote || '',
            })),
          });
        });
        setCustomNoteBooks(list);
      },
      () => undefined
    );
    return unsub;
  }, [siteSettings.hiddenBookIds]);

  // Auto-open center announcement popup when user enters Mock Portal if published & unseen
  useEffect(() => {
    if (!siteSettings.announcementEnabled) return;
    if (!siteSettings.announcementTitle && !siteSettings.announcementBody && !siteSettings.announcementImageUrl) {
      return;
    }
    const publishStamp = siteSettings.announcementPublishedAt || 'initial';
    const seenKey = `rkx_seen_ann_${publishStamp}`;
    try {
      if (!localStorage.getItem(seenKey)) {
        onOpenAnnouncement();
      }
    } catch {
      onOpenAnnouncement();
    }
  }, [
    siteSettings.announcementEnabled,
    siteSettings.announcementPublishedAt,
    siteSettings.announcementTitle,
    siteSettings.announcementBody,
    siteSettings.announcementImageUrl,
    onOpenAnnouncement,
  ]);

  // Countdown timer for Timed CBT Mock mode
  useEffect(() => {
    if (!activeTest || activeTest.mode !== 'mock' || submitted) return;
    if (secondsLeft <= 0) {
      void finalizeAndGradeTest();
      return;
    }
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTest, submitted, secondsLeft]);

  function saveHistoryEntry(entry: AttemptHistoryEntry) {
    setHistory((prev) => {
      const next = [entry, ...prev].slice(0, 60);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }

  function clearHistory() {
    setHistory([]);
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch {
      // ignore
    }
  }

  async function openBook(bookId: string) {
    setLoadingBookDetail(true);
    setBooksError(null);
    setChosenChapter(null);
    setChapterSearch('');
    setChapterVisibleLimit(150);
    try {
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch(
        `/api/portal/books/${encodeURIComponent(bookId)}?deviceId=${encodeURIComponent(deviceId)}`,
        { headers: buildPortalSecurityHeaders(deviceId, appCheckHeaders) }
      );
      const data = await res.json();
      if (res.status === 403 && (data?.code === 'KEY_REQUIRED' || data?.code === 'DEVICE_BLOCKED')) {
        onRequireActivation?.();
        return;
      }
      if (!res.ok || !data.book) {
        throw new Error(data.error || 'Failed to load book chapters.');
      }
      setSelectedBook(data.book as BookDetail);
    } catch (err) {
      setBooksError(err instanceof Error ? err.message : 'Could not open book.');
    } finally {
      setLoadingBookDetail(false);
    }
  }

  async function gradeQuestionsBatch(questionsList: PortalQuestion[]) {
    const byBook: Record<string, string[]> = {};
    for (const q of questionsList) {
      const bid = q._bookId;
      if (!bid) continue;
      if (!byBook[bid]) byBook[bid] = [];
      if (!gradeMap[q.id]) {
        byBook[bid].push(q.id);
      }
    }
    const entries = Object.entries(byBook).filter(([, ids]) => ids.length > 0);
    if (entries.length === 0) return gradeMap;

    const merged: Record<string, GradeEntry> = { ...gradeMap };
    await Promise.all(
      entries.map(async ([bid, ids]) => {
        for (let i = 0; i < ids.length; i += 80) {
          const chunk = ids.slice(i, i + 80);
          const appCheckHeaders = await getAppCheckHeaders();
          const res = await fetch(
            `/api/portal/books/${encodeURIComponent(bid)}/grade?deviceId=${encodeURIComponent(deviceId)}`,
            {
              method: 'POST',
              headers: buildPortalSecurityHeaders(deviceId, {
                'Content-Type': 'application/json',
                ...appCheckHeaders,
              }),
              body: JSON.stringify({ questionIds: chunk }),
            }
          );
          if (res.ok) {
            const d = await res.json();
            if (d?.key && typeof d.key === 'object') {
              Object.assign(merged, d.key);
            }
          }
        }
      })
    );
    setGradeMap(merged);
    return merged;
  }

  async function handleSelectChapter(ch: BookChapterMeta) {
    setChosenChapter(ch);
    if (!selectedBook || ch.questionsCount > 0) return;
    setResolvingChapterCount(true);
    try {
      const qs = new URLSearchParams({
        deviceId,
        offset: '0',
        limit: '1',
        chapterId: ch.chapterId,
      });
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch(
        `/api/portal/books/${encodeURIComponent(selectedBook.bookId)}/questions?${qs.toString()}`,
        { headers: buildPortalSecurityHeaders(deviceId, appCheckHeaders) }
      );
      if (res.ok) {
        const data = await res.json();
        const total = Number(data?.total || 0);
        if (Number.isFinite(total) && total > 0) {
          const updatedCh: BookChapterMeta = { ...ch, questionsCount: total };
          setChosenChapter((prev) =>
            prev && prev !== 'all' && prev.chapterId === ch.chapterId ? updatedCh : prev
          );
          setSelectedBook((prev) => {
            if (!prev || prev.bookId !== selectedBook.bookId) return prev;
            const nextChapters = prev.chapters.map((item) =>
              item.chapterId === ch.chapterId ? { ...item, questionsCount: total } : item
            );
            return {
              ...prev,
              chapters: nextChapters,
              totalQuestions: nextChapters.reduce((sum, item) => sum + (item.questionsCount || 0), 0),
            };
          });
        }
      }
    } catch {
      // non-fatal count hydration fallback
    } finally {
      setResolvingChapterCount(false);
    }
  }

  // Load saved student leaderboard profile on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const headers = await getAppCheckHeaders();
        const res = await fetch(
          `/api/portal/leaderboard/profile?deviceId=${encodeURIComponent(deviceId)}`,
          { headers: buildPortalSecurityHeaders(deviceId, headers) }
        );
        if (!res.ok) return;
        const json = (await res.json()) as { ok?: boolean; profile?: StudentLeaderboardProfile | null };
        if (cancelled) return;
        if (json?.profile) {
          setStudentProfile(json.profile);
          setCachedStudentName(json.profile.displayName);
          try {
            localStorage.setItem(STUDENT_NAME_CACHE_KEY, json.profile.displayName);
          } catch {
            // ignore
          }
        }
      } catch {
        // non-fatal
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [deviceId]);

  // Real active usage time heartbeat (every 60s strictly when visible)
  useEffect(() => {
    if (!studentProfile) return;
    const timer = window.setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const headers = await getAppCheckHeaders();
        const res = await fetch(`/api/portal/leaderboard/heartbeat?deviceId=${encodeURIComponent(deviceId)}`, {
          method: 'POST',
          headers: buildPortalSecurityHeaders(deviceId, { 'Content-Type': 'application/json', ...headers }),
          body: JSON.stringify({ deviceId, deltaSec: 60 }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { addedSec?: number; totalUsageSeconds?: number };
        if (data.addedSec && data.addedSec > 0 && typeof data.totalUsageSeconds === 'number') {
          setStudentProfile((prev) =>
            prev ? { ...prev, totalUsageSeconds: data.totalUsageSeconds! } : prev
          );
        }
      } catch {
        // silent retry next minute
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [deviceId, studentProfile?.playerId]);

  const ensureStudentName = useCallback(
    (testTitle: string, proceed: () => void): boolean => {
      const hasName = Boolean((studentProfile?.displayName || cachedStudentName).trim().length >= 2);
      if (hasName) return true;
      pendingAfterNameRef.current = proceed;
      setNameModalMode('start');
      setNameModalTestTitle(testTitle);
      setNameModalError(null);
      setNameModalOpen(true);
      return false;
    },
    [studentProfile?.displayName, cachedStudentName]
  );

  const handleSaveStudentName = useCallback(
    async (newName: string) => {
      setNameModalSaving(true);
      setNameModalError(null);
      try {
        const headers = await getAppCheckHeaders();
        const res = await fetch(`/api/portal/leaderboard/profile?deviceId=${encodeURIComponent(deviceId)}`, {
          method: 'POST',
          headers: buildPortalSecurityHeaders(deviceId, { 'Content-Type': 'application/json', ...headers }),
          body: JSON.stringify({ deviceId, displayName: newName }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          profile?: StudentLeaderboardProfile;
          error?: string;
          code?: string;
        };
        if (res.status === 403 && (json.code === 'KEY_REQUIRED' || json.code === 'DEVICE_BLOCKED')) {
          setNameModalOpen(false);
          onRequireActivation?.();
          return;
        }
        if (!res.ok || !json.profile) {
          throw new Error(json.error || 'Could not save your name. Please try again.');
        }
        setStudentProfile(json.profile);
        setCachedStudentName(json.profile.displayName);
        try {
          localStorage.setItem(STUDENT_NAME_CACHE_KEY, json.profile.displayName);
        } catch {
          // ignore
        }
        setLocalLeaderboardVersion((v) => v + 1);
        const cb = pendingAfterNameRef.current;
        pendingAfterNameRef.current = null;
        setNameModalOpen(false);
        setNameModalTestTitle(undefined);
        if (cb) cb();
      } catch (err) {
        setNameModalError(err instanceof Error ? err.message : 'Unable to save name.');
      } finally {
        setNameModalSaving(false);
      }
    },
    [deviceId, onRequireActivation]
  );

  const submitLeaderboardAttempt = useCallback(
    async (payload: {
      attemptId: string;
      testTitle: string;
      source: 'book' | 'recent' | 'smart_mix' | 'html_mock';
      mode: string;
      total: number;
      correct: number;
      wrong: number;
      score: number;
      maxScore: number;
      durationSec: number;
    }): Promise<LeaderboardAttemptSubmitResult | null> => {
      const displayName = (studentProfile?.displayName || cachedStudentName).trim();
      if (displayName.length < 2) return null;
      try {
        const headers = await getAppCheckHeaders();
        const res = await fetch(`/api/portal/leaderboard/attempt?deviceId=${encodeURIComponent(deviceId)}`, {
          method: 'POST',
          headers: buildPortalSecurityHeaders(deviceId, { 'Content-Type': 'application/json', ...headers }),
          body: JSON.stringify({ deviceId, displayName, ...payload }),
        });
        if (!res.ok) return null;
        const json = (await res.json()) as LeaderboardAttemptSubmitResult;
        if (json?.ok && json.profile) {
          setStudentProfile(json.profile);
          setLocalLeaderboardVersion((v) => v + 1);
          return json;
        }
      } catch {
        // non-fatal
      }
      return null;
    },
    [deviceId, studentProfile?.displayName, cachedStudentName]
  );

  async function startBookSetTest(
    book: BookDetail,
    chapter: BookChapterMeta | 'all',
    setIndex: number,
    mode: TestMode,
    customLimit = 25,
    skipNameCheck = false
  ) {
    const label = customLimit > 25 ? `${book.bookName} — Full Paper` : `${book.bookName} — Set ${setIndex + 1}`;
    if (!skipNameCheck && !ensureStudentName(label, () => void startBookSetTest(book, chapter, setIndex, mode, customLimit, true))) {
      return;
    }
    setLaunchingTest(true);
    setBooksError(null);
    setLastRankResult(null);
    try {
      const effectiveLimit = customLimit > 25 ? Math.min(500, Math.floor(customLimit)) : 25;
      const offset = customLimit > 25 ? 0 : setIndex * 25;
      const qs = new URLSearchParams({
        deviceId,
        offset: String(offset),
        limit: String(effectiveLimit),
      });
      if (chapter !== 'all') {
        qs.set('chapterId', chapter.chapterId);
      }
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch(
        `/api/portal/books/${encodeURIComponent(book.bookId)}/questions?${qs.toString()}`,
        { headers: buildPortalSecurityHeaders(deviceId, appCheckHeaders) }
      );
      const data = await res.json();
      if (res.status === 403 && (data?.code === 'KEY_REQUIRED' || data?.code === 'DEVICE_BLOCKED')) {
        onRequireActivation?.();
        return;
      }
      if (!res.ok || !Array.isArray(data.questions) || data.questions.length === 0) {
        throw new Error(data.error || 'No questions available in this set.');
      }

      const loaded: PortalQuestion[] = data.questions.map((q: PortalQuestion) => ({
        ...q,
        _bookId: book.bookId,
        _bookName: book.bookName,
      }));

      const chapTitle = chapter === 'all' ? 'Full Book Mix' : readText(chapter.chapterName, lang);
      const apiDuration = Number(data.durationMinutes);
      const apiTotal = Number(data.total) || loaded.length;
      const durationMinutes =
        book.bookId.startsWith('custom-') && book.durationMinutes && chapter === 'all'
          ? book.durationMinutes
          : Number.isFinite(apiDuration) && apiDuration > 0
            ? loaded.length >= apiTotal
              ? Math.max(5, Math.round(apiDuration))
              : Math.max(5, Math.round((loaded.length / Math.max(1, apiTotal)) * apiDuration))
            : Math.max(10, Math.round(loaded.length * 0.6));
      const marksPerQuestion =
        Number.isFinite(Number(data.marksPerQuestion)) && Number(data.marksPerQuestion) > 0
          ? Number(data.marksPerQuestion)
          : book.marksPerQuestion || 2;
      const negativeMark =
        Number.isFinite(Number(data.negativeMark)) && Number(data.negativeMark) >= 0
          ? Number(data.negativeMark)
          : book.negativeMark ?? 0.5;

      setGradeMap({});
      setAnswers({});
      setMarked({});
      setCurrentQIdx(0);
      setSubmitted(false);
      setSolutionFilter('all');
      setSecondsLeft(durationMinutes * 60);
      testStartedAtRef.current = Date.now();
      setActiveTest({
        title:
          customLimit > 25
            ? `${book.bookName} — Full Paper (${loaded.length} Qs)`
            : `${book.bookName} — Set ${setIndex + 1}`,
        subtitle: `${chapTitle} · ${loaded.length} Real Exam Questions`,
        mode,
        questions: loaded,
        durationMinutes,
        marksPerQuestion,
        negativeMark,
      });
    } catch (err) {
      setBooksError(err instanceof Error ? err.message : 'Unable to start test.');
    } finally {
      setLaunchingTest(false);
    }
  }

  async function launchStandaloneHtmlMock(bookId: string, name: string, skipNameCheck = false) {
    if (!skipNameCheck && !ensureStudentName(name, () => void launchStandaloneHtmlMock(bookId, name, true))) {
      return;
    }
    setLaunchingTest(true);
    setBooksError(null);
    try {
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch(
        `/api/portal/books/${encodeURIComponent(bookId)}/html-mock?deviceId=${encodeURIComponent(deviceId)}`,
        { headers: buildPortalSecurityHeaders(deviceId, appCheckHeaders) }
      );
      const data = await res.json();
      if (res.status === 403 && (data?.code === 'KEY_REQUIRED' || data?.code === 'DEVICE_BLOCKED')) {
        onRequireActivation?.();
        return;
      }
      if (!res.ok || !data.html) {
        throw new Error(data.error || 'Could not load HTML mock test.');
      }
      setActiveHtmlMock({ bookId, name: data.name || name, html: String(data.html) });
    } catch (err) {
      setBooksError(err instanceof Error ? err.message : 'Unable to launch HTML mock test.');
    } finally {
      setLaunchingTest(false);
    }
  }

  async function loadSmartChaptersStep() {
    if (smartSelectedBookIds.length === 0) return;
    setSmartLoadingChaps(true);
    setSmartError(null);
    try {
      const appCheckHeaders = await getAppCheckHeaders();
      const details = await Promise.all(
        smartSelectedBookIds.map(async (bid) => {
          const res = await fetch(
            `/api/portal/books/${encodeURIComponent(bid)}?deviceId=${encodeURIComponent(deviceId)}`,
            { headers: buildPortalSecurityHeaders(deviceId, appCheckHeaders) }
          );
          const d = await res.json();
          return d?.ok ? (d.book as BookDetail) : null;
        })
      );

      const list: Array<{
        key: string;
        bookId: string;
        bookName: string;
        chapterId: string;
        chapterName: BilingualText;
        count: number;
      }> = [];

      for (const bk of details) {
        if (!bk) continue;
        for (const ch of bk.chapters || []) {
          if (
            Number(ch.questionsCount || 0) > 0 ||
            bk.bookId.startsWith('spidy-') ||
            bk.bookId.startsWith('boe-') ||
            bk.bookId.startsWith('tb-')
          ) {
            list.push({
              key: `${bk.bookId}||${ch.chapterId}`,
              bookId: bk.bookId,
              bookName: bk.bookName,
              chapterId: ch.chapterId,
              chapterName: ch.chapterName,
              count: Number(ch.questionsCount || 100),
            });
          }
        }
      }

      if (list.length === 0) {
        setSmartError('No chapters found in the selected books.');
        return;
      }
      setSmartLoadedChapters(list);
      setSmartSelectedChapKeys([]);
    } catch (err) {
      setSmartError(err instanceof Error ? err.message : 'Failed loading chapters.');
    } finally {
      setSmartLoadingChaps(false);
    }
  }

  async function launchSmartMixTest(mode: TestMode, skipNameCheck = false) {
    if (smartSelectedChapKeys.length === 0) return;
    if (!skipNameCheck && !ensureStudentName('Smart Mix Practice', () => void launchSmartMixTest(mode, true))) {
      return;
    }
    setLaunchingTest(true);
    setSmartError(null);
    setLastRankResult(null);
    try {
      const selectedPools = smartLoadedChapters
        .filter((c) => smartSelectedChapKeys.includes(c.key))
        .slice(0, 8);

      const fetchedArrays = await Promise.all(
        selectedPools.map(async (pool) => {
          const maxSet = Math.max(1, Math.ceil(pool.count / 25));
          const offset = Math.floor(Math.random() * maxSet) * 25;
          const qs = new URLSearchParams({
            deviceId,
            offset: String(offset),
            limit: '25',
            chapterId: pool.chapterId,
          });
          const appCheckHeaders = await getAppCheckHeaders();
          const res = await fetch(
            `/api/portal/books/${encodeURIComponent(pool.bookId)}/questions?${qs.toString()}`,
            { headers: buildPortalSecurityHeaders(deviceId, appCheckHeaders) }
          );
          if (!res.ok) return [] as PortalQuestion[];
          const data = await res.json();
          const arr: PortalQuestion[] = (data?.questions || []).map((q: PortalQuestion) => ({
            ...q,
            _bookId: pool.bookId,
            _bookName: pool.bookName,
          }));
          // Shuffle within pool
          for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [arr[i], arr[j]] = [arr[j], arr[i]];
          }
          return arr;
        })
      );

      const mixed: PortalQuestion[] = [];
      let idx = 0;
      while (mixed.length < 25) {
        let added = false;
        for (const arr of fetchedArrays) {
          if (idx < arr.length && mixed.length < 25) {
            mixed.push(arr[idx]);
            added = true;
          }
        }
        if (!added) break;
        idx++;
      }

      if (mixed.length === 0) {
        throw new Error('No questions could be loaded from selected chapters.');
      }

      for (let i = mixed.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
      }

      setGradeMap({});
      setAnswers({});
      setMarked({});
      setCurrentQIdx(0);
      setSubmitted(false);
      setSolutionFilter('all');
      setSecondsLeft(15 * 60);
      testStartedAtRef.current = Date.now();
      setActiveTest({
        title: `Smart Mix Practice (${mixed.length} Qs)`,
        subtitle: `${selectedPools.length} Selected Chapters · Real PYQ Mix`,
        mode,
        questions: mixed,
        durationMinutes: 15,
        marksPerQuestion: 2,
        negativeMark: 0.5,
      });
    } catch (err) {
      setSmartError(err instanceof Error ? err.message : 'Unable to launch Smart Mix test.');
    } finally {
      setLaunchingTest(false);
    }
  }

  async function handleSelectOption(q: PortalQuestion, optIdx: number) {
    if (submitted) return;
    setAnswers((prev) => ({ ...prev, [q.id]: optIdx }));

    if (activeTest?.mode === 'instant' && !gradeMap[q.id]) {
      setGradingNow(true);
      try {
        const sameBookQs = activeTest.questions.filter((x) => x._bookId === q._bookId);
        await gradeQuestionsBatch(sameBookQs.length ? sameBookQs : [q]);
      } finally {
        setGradingNow(false);
      }
    }
  }

  async function finalizeAndGradeTest() {
    if (!activeTest || submitted) return;
    setGradingNow(true);
    try {
      const merged = await gradeQuestionsBatch(activeTest.questions);
      let correct = 0;
      let wrong = 0;
      let unattempted = 0;
      for (const q of activeTest.questions) {
        const chosen = answers[q.id];
        const keyEntry = merged[q.id];
        if (chosen === undefined) {
          unattempted += 1;
        } else if (isUngradedEntry(keyEntry)) {
          // Upstream did not include an answer key for this item; skip negative penalty
        } else if (keyEntry && chosen === keyEntry.answer) {
          correct += 1;
        } else {
          wrong += 1;
        }
      }
      const total = activeTest.questions.length;
      const score = Number(
        (correct * activeTest.marksPerQuestion - wrong * activeTest.negativeMark).toFixed(2)
      );
      const attempted = correct + wrong;
      const accuracy = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;

      const histId = `hist_${Date.now()}`;
      saveHistoryEntry({
        id: histId,
        title: activeTest.title,
        mode: activeTest.mode,
        correct,
        wrong,
        unattempted,
        total,
        score,
        accuracy,
        timestamp: new Date().toISOString(),
      });
      setSubmitted(true);
      const maxScore = Math.max(total, total * activeTest.marksPerQuestion);
      const durationSec = Math.max(1, Math.round((Date.now() - testStartedAtRef.current) / 1000));
      void submitLeaderboardAttempt({
        attemptId: histId,
        testTitle: activeTest.title,
        source: activeTest.title.startsWith('Smart Mix') ? 'smart_mix' : 'book',
        mode: activeTest.mode,
        total,
        correct,
        wrong,
        score,
        maxScore,
        durationSec,
      }).then((res) => {
        if (res) setLastRankResult(res);
      });
    } finally {
      setGradingNow(false);
    }
  }

  function formatTimer(secs: number) {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  const enabledCategories = useMemo(
    () =>
      [...(categorySettings?.categories || [])]
        .filter((c) => c.enabled)
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
    [categorySettings?.categories]
  );

  const activeCategory = useMemo(
    () => enabledCategories.find((c) => c.id === selectedCategoryId) || null,
    [enabledCategories, selectedCategoryId]
  );

  const activeExamLayout: 'horizontal' | 'vertical' =
    activeCategory?.layout || categorySettings?.defaultExamLayout || 'horizontal';

  const getBookVisuals = useCallback(
    (bk: CatalogBook) => {
      const ov = categorySettings?.bookMetaOverrides?.[bk.id];
      return {
        thumb: ov?.thumbnailUrl || bk.thumbnailUrl || bk.coverImageUrl || '',
        logo: ov?.logoUrl || bk.logoUrl || '',
      };
    },
    [categorySettings?.bookMetaOverrides]
  );

  const categoryBookIdSet = useMemo(() => {
    if (!activeCategory) return null;
    return new Set(activeCategory.bookIds || []);
  }, [activeCategory]);

  const activeCategoryOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    if (activeCategory) {
      (activeCategory.bookIds || []).forEach((id, idx) => map.set(id, idx));
    }
    return map;
  }, [activeCategory]);

  const activeCategoryBooks = useMemo(() => {
    if (!activeCategory) return [];
    const byId = new Map<string, CatalogBook>();
    for (const bk of books) byId.set(bk.id, bk);
    const ordered: CatalogBook[] = [];
    for (const id of activeCategory.bookIds || []) {
      const found = byId.get(id);
      if (found) ordered.push(found);
    }
    return ordered;
  }, [activeCategory, books]);

  const filteredActiveCategoryBooks = useMemo(() => {
    const q = (activeTab === 'mocks' ? mockSearch : bookSearch).trim().toLowerCase();
    if (!q) return activeCategoryBooks;
    return activeCategoryBooks.filter((b) => `${b.name} ${b.subject}`.toLowerCase().includes(q));
  }, [activeCategoryBooks, activeTab, mockSearch, bookSearch]);

  const subjectGroups = useMemo(() => {
    const set = new Set<string>(['All']);
    books.forEach((b) => set.add(classifySubjectGroup(b.subject, b.name)));
    return Array.from(set);
  }, [books]);

  const filteredBooks = useMemo(() => {
    const q = bookSearch.trim().toLowerCase();
    const list = books.filter((b) => {
      if (categoryBookIdSet && !categoryBookIdSet.has(b.id)) return false;
      if (subjectFilter !== 'All' && classifySubjectGroup(b.subject, b.name) !== subjectFilter) {
        return false;
      }
      if (q && !`${b.name} ${b.subject}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (activeCategory) {
      return [...list].sort(
        (a, b) => (activeCategoryOrderMap.get(a.id) ?? 9999) - (activeCategoryOrderMap.get(b.id) ?? 9999)
      );
    }
    return list;
  }, [books, bookSearch, subjectFilter, categoryBookIdSet, activeCategory, activeCategoryOrderMap]);

  const totalLibraryQuestions = useMemo(
    () => books.reduce((sum, b) => sum + (b.questions || 0), 0),
    [books]
  );

  const allMockBooks = useMemo(() => books.filter((b) => isFullMockBook(b)), [books]);

  const totalMockPaperCount = useMemo(
    () => allMockBooks.reduce((sum, b) => sum + (b.chapters || 0), 0),
    [allMockBooks]
  );

  const combinedMockPaperCount = totalMockPaperCount + recentStats.totalSets;
  const combinedSeriesCount = books.length + recentStats.totalBatches;
  const combinedTotalQuestions = totalLibraryQuestions + recentStats.totalQuestions;

  const mockExamGroups = useMemo(() => {
    const order = [
      'All Series',
      'Admin Custom',
      'SSC Exams',
      'Railway (RRB)',
      'Police & Defence',
      'Banking',
      'Maths & Reasoning',
      'English & Vocab',
      'GK / GS & Current Affairs',
      'Other Mocks',
    ];
    const present = new Set<string>(['All Series']);
    allMockBooks.forEach((b) => present.add(classifyMockExamGroup(b)));
    return order.filter((grp) => present.has(grp));
  }, [allMockBooks]);

  const filteredMockBooks = useMemo(() => {
    const q = mockSearch.trim().toLowerCase();
    return allMockBooks.filter((b) => {
      if (categoryBookIdSet && !categoryBookIdSet.has(b.id)) return false;
      if (mockExamFilter !== 'All Series' && classifyMockExamGroup(b) !== mockExamFilter) {
        return false;
      }
      if (q && !`${b.name} ${b.subject}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [allMockBooks, mockSearch, mockExamFilter, categoryBookIdSet]);

  const historyStats = useMemo(() => {
    if (history.length === 0) {
      return { totalTests: 0, avgAccuracy: 0, totalSolved: 0 };
    }
    const avgAccuracy = Math.round(
      history.reduce((s, h) => s + h.accuracy, 0) / history.length
    );
    const totalSolved = history.reduce((s, h) => s + h.correct + h.wrong, 0);
    return { totalTests: history.length, avgAccuracy, totalSolved };
  }, [history]);

  // -------------------------------------------------------------------------
  // Active Test / Results Screen (Standalone Sandboxed HTML Mock or CBT Engine)
  // -------------------------------------------------------------------------
  if (activeHtmlMock) {
    return (
      <div className="min-h-screen rkx-ambient-bg flex flex-col">
        <header className="sticky top-0 z-30 border-b rkx-header-bar backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setActiveHtmlMock(null)}
                className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-3 py-1.5 text-xs font-semibold rkx-text-primary hover:border-cyan-400/50 transition-colors shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Exit
              </button>
              <BrandMark
                brandName={siteSettings.brandName}
                logoUrl={siteSettings.logoUrl}
                size="sm"
                shape="square"
              />
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold rkx-text-primary truncate">
                  {activeHtmlMock.name}
                </h2>
                <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] rkx-text-brand-accent truncate">
                  {siteSettings.brandName} · {siteSettings.poweredByText}
                </p>
              </div>
            </div>
          </div>
        </header>
        <iframe
          sandbox="allow-scripts"
          srcDoc={activeHtmlMock.html}
          title={activeHtmlMock.name}
          className="w-full flex-1 min-h-[calc(100vh-64px)] border-0 bg-white"
        />
      </div>
    );
  }

  if (activeTest) {
    const currentQ = activeTest.questions[currentQIdx];
    const currentGrade = currentQ ? gradeMap[currentQ.id] : undefined;
    const chosenIdx = currentQ ? answers[currentQ.id] : undefined;
    const isInstantRevealed = activeTest.mode === 'instant' && chosenIdx !== undefined && Boolean(currentGrade);

    let correctCount = 0;
    let wrongCount = 0;
    let unattemptedCount = 0;
    for (const q of activeTest.questions) {
      const c = answers[q.id];
      const g = gradeMap[q.id];
      if (c === undefined) unattemptedCount += 1;
      else if (isUngradedEntry(g)) continue;
      else if (g && c === g.answer) correctCount += 1;
      else wrongCount += 1;
    }
    const finalScore = Number(
      (correctCount * activeTest.marksPerQuestion - wrongCount * activeTest.negativeMark).toFixed(2)
    );
    const maxMarks = activeTest.questions.length * activeTest.marksPerQuestion;
    const attemptedCount = correctCount + wrongCount;
    const accuracyPct = attemptedCount > 0 ? Math.round((correctCount / attemptedCount) * 100) : 0;

    return (
      <div className="min-h-screen rkx-ambient-bg flex flex-col">
        {/* Top CBT Runner Header */}
        <header className="sticky top-0 z-30 border-b rkx-header-bar backdrop-blur-md">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setActiveTest(null)}
                className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-3 py-1.5 text-xs font-semibold rkx-text-primary hover:border-cyan-400/50 transition-colors shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Exit
              </button>
              <BrandMark
                brandName={siteSettings.brandName}
                logoUrl={siteSettings.logoUrl}
                size="sm"
                shape="square"
              />
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-bold rkx-text-primary truncate">
                  {activeTest.title.replace(/pareeksha\s*kendra|\bpareeksha\b|ankitprep|\bankit\s*prep\b|\bsph\b/gi, siteSettings.brandName || 'RaavanKingX')}
                </h2>
                <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] rkx-text-brand-accent truncate">
                  {siteSettings.brandName} · {siteSettings.poweredByText}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setLang((prev) => (prev === 'hi' ? 'en' : 'hi'))}
                className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-3 py-1.5 text-xs font-semibold rkx-text-accent"
              >
                <Globe className="h-3.5 w-3.5" />
                {lang === 'hi' ? 'हिन्दी' : 'English'}
              </button>

              <button
                type="button"
                onClick={() => setFontScale((prev) => (prev === 'md' ? 'lg' : 'md'))}
                className="hidden sm:inline-flex items-center rounded-xl border rkx-border rkx-surface-2 px-2.5 py-1.5 text-xs font-bold rkx-text-primary"
              >
                {fontScale === 'md' ? 'A+' : 'A-'}
              </button>

              {!submitted && activeTest.mode === 'mock' && (
                <div className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface px-3 py-1.5 font-mono-tabular text-xs sm:text-sm font-bold rkx-text-accent">
                  <Timer className="h-4 w-4" />
                  {formatTimer(secondsLeft)}
                </div>
              )}

              {!submitted && (
                <button
                  type="button"
                  onClick={finalizeAndGradeTest}
                  disabled={gradingNow}
                  className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-primary px-4 py-1.5 text-xs font-bold hover:opacity-95 disabled:opacity-50"
                >
                  {gradingNow ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  Submit
                </button>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6">
          {!submitted ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Main Question Card (Privacy-Protected Study Container) */}
              <div
                onContextMenu={(e) => e.preventDefault()}
                className="lg:col-span-8 rounded-[24px] border rkx-card p-5 sm:p-7 flex flex-col justify-between rkx-protected-content relative overflow-hidden"
              >
                <div>
                  <div className="flex items-center justify-between gap-3 pb-4 border-b rkx-border">
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono-tabular text-xs font-bold rkx-text-accent">
                        Q {currentQIdx + 1} / {activeTest.questions.length}
                      </span>
                      <span className="text-xs rkx-text-muted">
                        {activeTest.mode === 'instant' ? 'Instant Practice' : 'TCS CBT Mock'}
                      </span>
                    </div>
                    <span className="text-xs font-mono-tabular rkx-text-muted">
                      +{activeTest.marksPerQuestion} / -{activeTest.negativeMark}
                    </span>
                  </div>

                  {currentQ._bookName && (
                    <p className="mt-3 text-[11px] font-semibold uppercase tracking-wider rkx-text-brand-accent">
                      {currentQ._bookName}
                    </p>
                  )}

                  <h3
                    className={`mt-3 font-semibold rkx-text-primary leading-relaxed ${
                      fontScale === 'lg' ? 'text-lg sm:text-xl' : 'text-base sm:text-lg'
                    }`}
                  >
                    {readText(currentQ.question, lang)}
                  </h3>

                  {currentQ.img && (
                    <img
                      src={currentQ.img}
                      alt="Question visual"
                      referrerPolicy="no-referrer"
                      className="mt-4 max-h-64 rounded-xl border rkx-border bg-white p-2 object-contain"
                    />
                  )}

                  {/* Options List */}
                  <div className="mt-6 space-y-3">
                    {readOptions(currentQ.options, lang).map((optText, optIdx) => {
                      const isSelected = chosenIdx === optIdx;
                      const isCorrectOption = isInstantRevealed && currentGrade?.answer === optIdx;
                      const isWrongSelected = isInstantRevealed && isSelected && currentGrade?.answer !== optIdx;

                      let optionClasses =
                        'rkx-border rkx-surface rkx-text-primary hover:border-cyan-500/50';
                      if (isCorrectOption) {
                        optionClasses =
                          'border-emerald-500 bg-emerald-500/15 text-emerald-900 dark:text-emerald-100';
                      } else if (isWrongSelected) {
                        optionClasses =
                          'border-rose-500 bg-rose-500/15 text-rose-900 dark:text-rose-100';
                      } else if (isSelected) {
                        optionClasses =
                          'border-cyan-500 bg-cyan-500/15 text-slate-950 dark:text-white';
                      }

                      return (
                        <button
                          key={optIdx}
                          type="button"
                          onClick={() => handleSelectOption(currentQ, optIdx)}
                          className={`w-full text-left rounded-2xl border px-4 py-3.5 text-sm transition-colors flex items-start gap-3 ${optionClasses}`}
                        >
                          <span className="font-mono-tabular text-xs font-bold mt-0.5 rkx-text-accent">
                            {String.fromCharCode(65 + optIdx)}.
                          </span>
                          <span className="flex-1 leading-relaxed">{optText}</span>
                          {isCorrectOption && (
                            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          )}
                          {isWrongSelected && (
                            <XCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Instant Explanation Box */}
                  {activeTest.mode === 'instant' && chosenIdx !== undefined && (
                    <div className="mt-5 rounded-2xl border border-cyan-500/30 rkx-surface p-4">
                      {gradingNow && !currentGrade ? (
                        <div className="flex items-center gap-2 text-xs rkx-text-accent">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Checking official answer key &amp; explanation...
                        </div>
                      ) : currentGrade ? (
                        <div className="space-y-2">
                          <p
                            className={`text-xs font-bold uppercase tracking-wider ${
                              isUngradedEntry(currentGrade)
                                ? 'text-amber-600 dark:text-amber-300'
                                : chosenIdx === currentGrade.answer
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {isUngradedEntry(currentGrade)
                              ? 'Answer key not provided by upstream source'
                              : chosenIdx === currentGrade.answer
                                ? 'Correct Answer!'
                                : `Incorrect · Correct Option: ${String.fromCharCode(65 + currentGrade.answer)}`}
                          </p>
                          {currentGrade.explanation && (
                            <p className="text-xs sm:text-sm rkx-text-muted whitespace-pre-line leading-relaxed">
                              {readText(currentGrade.explanation, lang)}
                            </p>
                          )}
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>

                {/* CBT Footer Controls */}
                <div className="mt-8 pt-4 border-t rkx-border flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setAnswers((prev) => {
                          const next = { ...prev };
                          delete next[currentQ.id];
                          return next;
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-3 py-2 text-xs font-medium rkx-text-muted hover:rkx-text-primary"
                    >
                      <Eraser className="h-3.5 w-3.5" />
                      Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMarked((prev) => ({ ...prev, [currentQ.id]: !prev[currentQ.id] }));
                        if (currentQIdx < activeTest.questions.length - 1) {
                          setCurrentQIdx((i) => i + 1);
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
                        marked[currentQ.id]
                          ? 'border-purple-500 bg-purple-500/20 text-purple-800 dark:text-purple-200'
                          : 'rkx-border rkx-surface-2 rkx-text-primary'
                      }`}
                    >
                      <Flag className="h-3.5 w-3.5" />
                      {marked[currentQ.id] ? 'Unmark' : 'Mark & Next'}
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={currentQIdx === 0}
                      onClick={() => setCurrentQIdx((i) => Math.max(0, i - 1))}
                      className="inline-flex items-center gap-1 rounded-xl border rkx-border rkx-surface-2 px-3.5 py-2 text-xs font-semibold rkx-text-primary disabled:opacity-40"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Prev
                    </button>
                    {currentQIdx < activeTest.questions.length - 1 ? (
                      <button
                        type="button"
                        onClick={() => setCurrentQIdx((i) => i + 1)}
                        className="inline-flex items-center gap-1 rounded-xl rkx-cta-primary px-4 py-2 text-xs font-bold"
                      >
                        Save &amp; Next
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={finalizeAndGradeTest}
                        disabled={gradingNow}
                        className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-reversed px-4 py-2 text-xs font-bold"
                      >
                        Finish Test
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* TCS Question Palette */}
              <div className="lg:col-span-4 rounded-[24px] border rkx-card p-5 space-y-4 h-fit">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold rkx-text-primary">Question Palette</h4>
                  <button
                    type="button"
                    onClick={() => setShowPaletteMobile((s) => !s)}
                    className="lg:hidden text-xs font-semibold rkx-text-accent"
                  >
                    {showPaletteMobile ? 'Hide' : 'Show'}
                  </button>
                </div>

                <div className={`${showPaletteMobile ? 'block' : 'hidden lg:block'} space-y-4`}>
                  <div className="grid grid-cols-5 gap-2">
                    {activeTest.questions.map((q, idx) => {
                      const isCurrent = idx === currentQIdx;
                      const isAnswered = answers[q.id] !== undefined;
                      const isMarked = marked[q.id];
                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => setCurrentQIdx(idx)}
                          className={`h-10 rounded-xl font-mono-tabular text-xs font-bold border transition-all ${
                            isCurrent ? 'ring-2 ring-cyan-500' : ''
                          } ${
                            isMarked
                              ? 'border-purple-500 bg-purple-500/20 text-purple-900 dark:text-purple-100'
                              : isAnswered
                                ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-900 dark:text-emerald-100'
                                : 'rkx-border rkx-surface rkx-text-muted hover:rkx-text-primary'
                          }`}
                        >
                          {idx + 1}
                        </button>
                      );
                    })}
                  </div>

                  <div className="pt-3 border-t rkx-border grid grid-cols-2 gap-2 text-xs rkx-text-muted">
                    <span>Answered: {Object.keys(answers).length}</span>
                    <span>Marked: {Object.values(marked).filter(Boolean).length}</span>
                    <span>Remaining: {activeTest.questions.length - Object.keys(answers).length}</span>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Result Scorecard & Detailed Explanations */
            <div className="space-y-6">
              <div className="rounded-[26px] border rkx-card p-6 sm:p-8">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="h-12 w-12 rounded-2xl bg-amber-500/15 border border-amber-500/35 flex items-center justify-center rkx-text-brand-accent">
                      <Trophy className="h-6 w-6" />
                    </div>
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider rkx-text-accent">
                        Performance Summary
                      </p>
                      <h2 className="font-display text-2xl font-bold rkx-text-primary">{activeTest.title}</h2>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSubmitted(false);
                        setAnswers({});
                        setMarked({});
                        setCurrentQIdx(0);
                        setSecondsLeft(activeTest.durationMinutes * 60);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-4 py-2 text-xs font-semibold rkx-text-primary hover:border-cyan-500/40"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Re-attempt
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTest(null)}
                      className="rounded-xl rkx-cta-primary px-4 py-2 text-xs font-bold"
                    >
                      Back to Portal
                    </button>
                  </div>
                </div>

                <div className="mt-6 grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div className="rounded-2xl border rkx-border rkx-surface p-4">
                    <p className="text-xs rkx-text-muted">Net Score</p>
                    <p className="mt-1 font-mono-tabular text-2xl font-bold rkx-text-brand-accent">
                      {finalScore} <span className="text-xs rkx-text-muted">/ {maxMarks}</span>
                    </p>
                  </div>
                  <div className="rounded-2xl border rkx-border rkx-surface p-4">
                    <p className="text-xs rkx-text-muted">Accuracy</p>
                    <p className="mt-1 font-mono-tabular text-2xl font-bold rkx-text-accent">{accuracyPct}%</p>
                  </div>
                  <div className="rounded-2xl border rkx-border rkx-surface p-4">
                    <p className="text-xs rkx-text-muted">Correct</p>
                    <p className="mt-1 font-mono-tabular text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                      {correctCount}
                    </p>
                  </div>
                  <div className="rounded-2xl border rkx-border rkx-surface p-4">
                    <p className="text-xs rkx-text-muted">Wrong</p>
                    <p className="mt-1 font-mono-tabular text-2xl font-bold text-rose-600 dark:text-rose-400">
                      {wrongCount}
                    </p>
                  </div>
                  <div className="rounded-2xl border rkx-border rkx-surface p-4">
                    <p className="text-xs rkx-text-muted">Skipped</p>
                    <p className="mt-1 font-mono-tabular text-2xl font-bold rkx-text-primary">{unattemptedCount}</p>
                  </div>
                </div>

                {lastRankResult && (
                  <div className="mt-5 rounded-2xl border border-amber-400/45 bg-gradient-to-r from-amber-500/15 via-cyan-500/10 to-amber-500/15 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="h-11 w-11 rounded-xl bg-amber-400 text-slate-950 font-mono-tabular font-black text-base flex items-center justify-center shrink-0">
                        #{lastRankResult.rank}
                      </div>
                      <div>
                        <p className="text-sm font-extrabold rkx-text-primary">
                          Rank Updated for {lastRankResult.profile.displayName}!
                        </p>
                        <p className="text-xs rkx-text-muted">
                          +{lastRankResult.pointsEarned} Rank Pts · Tier: {lastRankResult.profile.tier}
                          {lastRankResult.rankDelta > 0 ? ` · Climbed +${lastRankResult.rankDelta}` : ''}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTest(null);
                        setActiveTab('leaderboard');
                      }}
                      className="rounded-xl rkx-cta-primary px-4 py-2 text-xs font-extrabold uppercase tracking-wider"
                    >
                      View Live Ranks
                    </button>
                  </div>
                )}

                <AdSenseSlot
                  placementId="result_summary"
                  siteSettings={siteSettings}
                  isActiveMock={false}
                  className="mt-5"
                />

                {/* Solution Filter Pills */}
                <div className="mt-6 flex flex-wrap items-center gap-2">
                  {(['all', 'wrong', 'correct', 'unattempted'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setSolutionFilter(f)}
                      className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold capitalize transition-colors ${
                        solutionFilter === f
                          ? 'rkx-cta-primary'
                          : 'rkx-surface-2 rkx-text-muted border rkx-border'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
              </div>

              {/* Detailed Solutions */}
              <div className="space-y-4">
                {activeTest.questions.map((q, idx) => {
                  const chosen = answers[q.id];
                  const keyEntry = gradeMap[q.id];
                  const isUngraded = isUngradedEntry(keyEntry);
                  const isCorrect = !isUngraded && Boolean(keyEntry && chosen === keyEntry.answer);
                  const isUnattempted = chosen === undefined;

                  if (solutionFilter === 'correct' && !isCorrect) return null;
                  if (solutionFilter === 'wrong' && (isCorrect || isUnattempted || isUngraded)) return null;
                  if (solutionFilter === 'unattempted' && !isUnattempted) return null;

                  const opts = readOptions(q.options, lang);
                  return (
                    <div
                      key={q.id}
                      className="rounded-2xl border rkx-card p-5 sm:p-6 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-sm sm:text-base font-semibold rkx-text-primary">
                          <span className="font-mono-tabular rkx-text-accent mr-2">Q{idx + 1}.</span>
                          {readText(q.question, lang)}
                        </p>
                        <span
                          className={`text-xs font-bold shrink-0 ${
                            isCorrect
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : isUnattempted
                                ? 'rkx-text-muted'
                                : isUngraded
                                  ? 'text-amber-600 dark:text-amber-300'
                                  : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {isCorrect
                            ? 'Correct'
                            : isUnattempted
                              ? 'Skipped'
                              : isUngraded
                                ? 'Not Graded (No Key)'
                                : 'Incorrect'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        {opts.map((o, oi) => {
                          const rightOpt = keyEntry?.answer === oi;
                          const pickedOpt = chosen === oi;
                          return (
                            <div
                              key={oi}
                              className={`rounded-xl border px-3 py-2 ${
                                rightOpt
                                  ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-900 dark:text-emerald-100'
                                  : pickedOpt
                                    ? 'border-rose-500/60 bg-rose-500/15 text-rose-900 dark:text-rose-100'
                                    : 'rkx-border rkx-surface rkx-text-muted'
                              }`}
                            >
                              <span className="font-mono-tabular font-bold mr-1.5">
                                {String.fromCharCode(65 + oi)}.
                              </span>
                              {o}
                            </div>
                          );
                        })}
                      </div>

                      {keyEntry?.explanation && (
                        <div className="rounded-xl border rkx-border rkx-surface p-3.5 text-xs rkx-text-muted whitespace-pre-line leading-relaxed">
                          {readText(keyEntry.explanation, lang)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </main>

        <footer className="border-t rkx-header-bar py-4 px-4 sm:px-6 mt-6">
          <div className="max-w-7xl mx-auto flex items-center justify-center gap-2.5 text-center">
            <img
              src={siteSettings.logoUrl || DEFAULT_LOGO_URL}
              alt={siteSettings.brandName}
              referrerPolicy="no-referrer"
              onError={handleLogoError}
              className="h-6 w-6 rounded-lg object-cover border rkx-border shrink-0"
            />
            <p className="font-display text-xs font-extrabold tracking-[0.18em] uppercase rkx-text-brand-accent">
              {siteSettings.poweredByText}
            </p>
          </div>
        </footer>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Main Portal Shell (No Admin Links Anywhere)
  // -------------------------------------------------------------------------
  return (
    <div className="min-h-screen rkx-ambient-bg flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b rkx-header-bar backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open Dashboard Menu"
              className="h-10 w-10 rounded-xl border rkx-border rkx-surface-2 flex items-center justify-center rkx-text-primary hover:opacity-85 shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>

            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                setSelectedBook(null);
                setChosenChapter(null);
                setSelectedNoteBook(null);
                setActiveTab('library');
              }}
              className="flex items-center gap-3 whitespace-nowrap shrink-0"
            >
              <BrandMark
                brandName={siteSettings.brandName}
                logoUrl={siteSettings.logoUrl}
                size="sm"
                shape="square"
                animated
              />
              <div className="min-w-0">
                <span className="block font-display text-lg font-extrabold tracking-tight leading-tight">
                  {renderSplitBrandName(siteSettings.brandName)}
                </span>
                <span className="block text-[10px] font-bold uppercase tracking-[0.14em] rkx-text-brand-accent leading-tight">
                  {siteSettings.poweredByText}
                </span>
              </div>
            </a>
          </div>

          {/* Desktop Navigation (Zero Admin Links) */}
          <nav className="hidden md:flex items-center gap-5 text-sm font-medium rkx-text-muted">
            <button
              type="button"
              onClick={() => {
                setActiveTab('mocks');
                setSelectedBook(null);
                setChosenChapter(null);
              }}
              className={`hover:opacity-100 transition-colors whitespace-nowrap ${
                activeTab === 'mocks' ? 'rkx-text-accent font-bold' : ''
              }`}
            >
              Full Mock Tests
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('library');
                setSelectedBook(null);
                setChosenChapter(null);
              }}
              className={`hover:opacity-100 transition-colors whitespace-nowrap ${
                activeTab === 'library' ? 'rkx-text-accent font-bold' : ''
              }`}
            >
              Book Question Bank
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('smart_mix');
                setSelectedBook(null);
              }}
              className={`hover:opacity-100 transition-colors whitespace-nowrap ${
                activeTab === 'smart_mix' ? 'rkx-text-accent font-bold' : ''
              }`}
            >
              Smart Mix Builder
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('leaderboard');
                setSelectedBook(null);
              }}
              className={`inline-flex items-center gap-1 hover:opacity-100 transition-colors whitespace-nowrap ${
                activeTab === 'leaderboard' ? 'text-amber-500 font-bold' : ''
              }`}
            >
              <Trophy className="h-3.5 w-3.5" />
              Ranks
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`hover:opacity-100 transition-colors whitespace-nowrap ${
                activeTab === 'history' ? 'rkx-text-accent font-bold' : ''
              }`}
            >
              History &amp; Stats
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('notes');
                setSelectedNoteBook(null);
              }}
              className={`hover:opacity-100 transition-colors whitespace-nowrap ${
                activeTab === 'notes' ? 'rkx-text-accent font-bold' : ''
              }`}
            >
              Study Notes
            </button>
            {externalMockLinks.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('free_links');
                  setSelectedBook(null);
                  setSelectedNoteBook(null);
                }}
                className={`hover:opacity-100 transition-colors whitespace-nowrap ${
                  activeTab === 'free_links' ? 'text-emerald-500 font-bold' : ''
                }`}
              >
                Free Links
              </button>
            )}
          </nav>

          {/* Right Controls: Broadcast + Telegram (Language selector appears only when taking a Mock) */}
          <div className="flex items-center gap-2 shrink-0">
            {siteSettings.announcementEnabled && (
              <button
                type="button"
                onClick={onOpenAnnouncement}
                aria-label="Open Announcements"
                className="inline-flex items-center justify-center rounded-xl border rkx-border rkx-surface-2 p-2 rkx-text-brand-accent"
              >
                <Megaphone className="h-4 w-4" />
              </button>
            )}

            {siteSettings.telegramEnabled && safeHref(siteSettings.telegramUrl) && (
              <a
                href={safeHref(siteSettings.telegramUrl)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-primary px-3.5 py-2 text-xs font-bold hover:opacity-95 transition-opacity whitespace-nowrap"
              >
                <Send className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Join Telegram</span>
              </a>
            )}
          </div>
        </div>
      </header>

      <main id="top" className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-8 py-6 space-y-6">
        {/* Mobile Navigation Pills (Color/Font controls live neatly inside the 3-line Menu Drawer) */}
        <div className={`grid ${externalMockLinks.length > 0 ? 'grid-cols-7' : 'grid-cols-6'} md:hidden gap-1 p-1.5 rounded-2xl rkx-card border`}>
          {[
            { id: 'mocks', label: 'Mocks' },
            { id: 'library', label: 'Books' },
            { id: 'smart_mix', label: 'Mix' },
            { id: 'leaderboard', label: 'Ranks' },
            { id: 'history', label: 'Stats' },
            { id: 'notes', label: 'Notes' },
            ...(externalMockLinks.length > 0 ? [{ id: 'free_links', label: 'Free' }] : []),
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setActiveTab(t.id as PortalTab);
                setSelectedBook(null);
              }}
              className={`py-2 text-[10px] sm:text-[11px] font-bold rounded-xl transition-colors ${
                activeTab === t.id ? 'rkx-cta-primary' : 'rkx-text-muted'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* 7-Banner Carousel + Hero + Social Channels */}
        {!recentTestActive && !selectedBook && !selectedNoteBook && (activeTab === 'library' || activeTab === 'mocks') && (
          <section className="space-y-5">
            <BannerCarousel
              slides={siteSettings.homeBanners}
              fallbackUrl={siteSettings.homeBannerUrl}
              fallbackTitle={siteSettings.homeBannerTitle}
              brandName={siteSettings.brandName}
            />

            <div className="rounded-[26px] border rkx-card p-5 sm:p-7 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
              <div className="lg:col-span-8 space-y-3.5">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold rkx-text-accent">
                  <ShieldCheck className="h-4 w-4" />
                  <span>{siteSettings.brandName} · Official TCS CBT Pattern</span>
                </div>

                <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight rkx-text-primary text-balance">
                  Full-Length Mock Tests &amp; Chapter-Wise Question Banks
                </h1>

                <p className="text-sm rkx-text-muted leading-relaxed max-w-2xl">
                  Practice directly from SSC, Railway (RRB), Police, Banking, Black Book Vocabulary, Pinnacle, Lucent, NCERT &amp; Current Affairs in Hindi and English with instant solutions or timed CBT simulation.
                </p>

                <div className="grid grid-cols-3 gap-2 sm:gap-3 max-w-xl pt-1">
                  <button
                    type="button"
                    onClick={() => setActiveTab('mocks')}
                    className="rounded-2xl border rkx-surface p-2.5 sm:p-3 text-center hover:border-cyan-500/50 transition-colors min-w-0"
                  >
                    <p className="font-mono-tabular text-[15px] sm:text-xl lg:text-2xl font-extrabold rkx-text-accent whitespace-nowrap">
                      {loadingBooks && recentStats.totalSets === 0
                        ? '...'
                        : `${combinedMockPaperCount.toLocaleString('en-IN')}+`}
                    </p>
                    <p className="text-[10px] sm:text-[11px] rkx-text-muted">Mock Tests</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('library')}
                    className="rounded-2xl border rkx-surface p-2.5 sm:p-3 text-center hover:border-cyan-500/50 transition-colors min-w-0"
                  >
                    <p className="font-mono-tabular text-[15px] sm:text-xl lg:text-2xl font-extrabold rkx-text-brand-accent whitespace-nowrap">
                      {loadingBooks && recentStats.totalBatches === 0
                        ? '...'
                        : combinedSeriesCount.toLocaleString('en-IN')}
                    </p>
                    <p className="text-[10px] sm:text-[11px] rkx-text-muted">Real Books &amp; Series</p>
                  </button>
                  <div className="rounded-2xl border rkx-surface p-2.5 sm:p-3 text-center min-w-0">
                    <p className="font-mono-tabular text-[13px] sm:text-xl lg:text-2xl font-extrabold rkx-text-primary whitespace-nowrap">
                      {loadingBooks && recentStats.totalQuestions === 0
                        ? '...'
                        : combinedTotalQuestions > 0
                          ? `${combinedTotalQuestions.toLocaleString('en-IN')}+`
                          : historyStats.avgAccuracy + '%'}
                    </p>
                    <p className="text-[10px] sm:text-[11px] rkx-text-muted">
                      {combinedTotalQuestions > 0 ? 'Real Questions' : 'Your Accuracy'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Quick Launch Cards */}
              <div className="lg:col-span-4 rounded-2xl border rkx-surface p-5 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider rkx-text-accent">
                  <Sparkles className="h-4 w-4" />
                  <span>Quick Practice Launch</span>
                </div>
                <p className="text-xs rkx-text-muted leading-relaxed">
                  Browse all {(allMockBooks.length + recentStats.totalBatches) || 'live'} Full Mock Test series or build a custom bilingual Smart Mix across books.
                </p>
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab(activeTab === 'mocks' ? 'library' : 'mocks')}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl rkx-cta-reversed px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider hover:opacity-95"
                  >
                    <Trophy className="h-4 w-4" />
                    {activeTab === 'mocks' ? 'Browse All Books Bank' : 'Open All Full Mock Tests'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('smart_mix')}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl rkx-cta-primary px-4 py-2.5 text-xs font-extrabold uppercase tracking-wider hover:opacity-95"
                  >
                    <Zap className="h-4 w-4" />
                    Open Smart Mix Builder
                  </button>
                </div>
              </div>
            </div>

            <SocialLinksBar siteSettings={siteSettings} />

            <AdSenseSlot
              placementId="top_banner"
              siteSettings={siteSettings}
              isActiveMock={Boolean(activeTest && !submitted) || Boolean(activeHtmlMock)}
            />
          </section>
        )}

        {/* Errors */}
        {booksError && (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-rose-500 shrink-0" />
              <span>{booksError}</span>
            </div>
            <button
              type="button"
              onClick={loadBooksCatalog}
              className="rounded-xl bg-rose-500/20 px-3 py-1.5 font-semibold text-rose-900 dark:text-white shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {/* Live Real #1 Ranker & Highest Usage Spotlight Bar */}
        {!selectedBook && !selectedNoteBook && !recentTestActive && (activeTab === 'library' || activeTab === 'mocks') && (
          <LiveRankSpotlightBar
            deviceId={deviceId}
            studentProfile={studentProfile}
            refreshVersion={leaderboardRefreshVersion + localLeaderboardVersion}
            onOpenLeaderboard={() => {
              setActiveTab('leaderboard');
              setSelectedBook(null);
            }}
            onEnterName={() => {
              pendingAfterNameRef.current = null;
              setNameModalMode(studentProfile ? 'edit' : 'start');
              setNameModalTestTitle(undefined);
              setNameModalError(null);
              setNameModalOpen(true);
            }}
          />
        )}

        {/* UPPER RECENT SECTION: All 14 Real Mock Series (5,623 Sets · 1,77,694+ Qs) — Protected */}
        {!selectedBook && !selectedNoteBook && ((!activeCategory && (activeTab === 'library' || activeTab === 'mocks')) || recentTestActive) && (
          <RecentTestsSection
            deviceId={deviceId}
            brandName={siteSettings.brandName}
            onRequireActivation={onRequireActivation}
            onActiveTestChange={setRecentTestActive}
            onStatsLoaded={setRecentStats}
            onEnsureStudentName={ensureStudentName}
            onAttemptSubmitted={(payload: RecentTestAttemptPayload) => submitLeaderboardAttempt(payload)}
            onOpenLeaderboard={() => setActiveTab('leaderboard')}
          />
        )}

        {/* TAB: LIVE RANK & HIGHEST USAGE LEADERBOARD */}
        {!recentTestActive && activeTab === 'leaderboard' && (
          <LeaderboardSection
            deviceId={deviceId}
            brandName={siteSettings.brandName}
            studentProfile={studentProfile}
            refreshVersion={leaderboardRefreshVersion + localLeaderboardVersion}
            onEditName={() => {
              pendingAfterNameRef.current = null;
              setNameModalMode(studentProfile ? 'edit' : 'start');
              setNameModalTestTitle(undefined);
              setNameModalError(null);
              setNameModalOpen(true);
            }}
            onStartPractice={() => {
              setActiveTab('mocks');
              setSelectedBook(null);
            }}
            onRequireActivation={onRequireActivation}
          />
        )}

        {/* TAB: BRANDED FREE MOCK TEST LINKS */}
        {!recentTestActive && activeTab === 'free_links' && (
          <ExternalMockLinksSection
            links={externalMockLinks}
            siteSettings={siteSettings}
          />
        )}

        {/* TAB 1: FULL MOCK TESTS OR BOOK LIBRARY OR SELECTED BOOK CHAPTERS */}
        {!recentTestActive && (activeTab === 'library' || activeTab === 'mocks') && (
          <section className="space-y-5">
            {!selectedBook ? (
              <>
              {/* Horizontal Admin-Managed Exam Category Bar */}
              {enabledCategories.length > 0 && (
                <div className="rounded-2xl border rkx-card p-3.5 sm:p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <LayoutGrid className="h-4 w-4 rkx-text-accent" />
                      <span className="text-xs font-extrabold uppercase tracking-wider rkx-text-primary">
                        Exam Categories
                      </span>
                      <span className="text-[11px] font-mono-tabular rkx-text-muted">
                        ({activeExamLayout === 'vertical' ? 'Vertical View' : 'Horizontal View'})
                      </span>
                    </div>
                    {onOpenCategoryPicker && (
                      <button
                        type="button"
                        onClick={onOpenCategoryPicker}
                        className="inline-flex items-center gap-1 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3 py-1 text-[11px] font-bold rkx-text-accent shrink-0"
                      >
                        <Rows3 className="h-3 w-3" />
                        Category Page
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                    <button
                      type="button"
                      onClick={() => onSelectCategory?.(null)}
                      className={`shrink-0 inline-flex items-center gap-2 rounded-2xl border px-3.5 py-2 text-xs font-bold transition-all ${
                        !selectedCategoryId
                          ? 'rkx-cta-primary border-transparent shadow-[0_6px_18px_rgba(34,211,238,0.2)]'
                          : 'rkx-border rkx-surface-2 rkx-text-primary hover:border-cyan-500/40'
                      }`}
                    >
                      <LayoutGrid className="h-3.5 w-3.5" />
                      All Exams
                    </button>
                    {enabledCategories.map((cat) => {
                      const active = selectedCategoryId === cat.id;
                      const catThumb = cat.logoUrl || cat.thumbnailUrl;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => onSelectCategory?.(cat.id)}
                          className={`shrink-0 inline-flex items-center gap-2.5 rounded-2xl border pl-2 pr-3.5 py-1.5 text-xs font-bold transition-all ${
                            active
                              ? 'rkx-cta-primary border-transparent shadow-[0_6px_18px_rgba(34,211,238,0.2)]'
                              : 'rkx-border rkx-surface-2 rkx-text-primary hover:border-cyan-500/40'
                          }`}
                        >
                          <div className="h-7 w-7 rounded-lg overflow-hidden bg-black/20 border border-white/20 flex items-center justify-center shrink-0">
                            {catThumb ? (
                              <img src={catThumb} alt={cat.name} className="h-full w-full object-cover" />
                            ) : (
                              <span className="text-[10px] font-black">{cat.name.slice(0, 2).toUpperCase()}</span>
                            )}
                          </div>
                          <span className="whitespace-nowrap">{cat.name}</span>
                          <span className={`font-mono-tabular text-[10px] ${active ? 'opacity-90' : 'rkx-text-muted'}`}>
                            {cat.bookIds.length}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Active Category Hero Banner & Exact Ordered Exams List (with Logos) */}
              {activeCategory && (
                <div className="space-y-4">
                  <div className="relative rounded-[24px] border rkx-card overflow-hidden">
                    {activeCategory.thumbnailUrl && (
                      <img
                        src={activeCategory.thumbnailUrl}
                        alt={activeCategory.name}
                        className="absolute inset-0 h-full w-full object-cover opacity-35"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/75 to-cyan-950/55" />
                    <div className="relative p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-4 min-w-0">
                        <div className="h-16 w-16 sm:h-20 sm:w-20 rounded-2xl border border-white/25 bg-black/50 backdrop-blur-sm overflow-hidden shrink-0 flex items-center justify-center shadow-lg">
                          {activeCategory.logoUrl ? (
                            <img
                              src={activeCategory.logoUrl}
                              alt={`${activeCategory.name} logo`}
                              className="h-full w-full object-contain p-1.5"
                            />
                          ) : (
                            <span className="font-display text-2xl font-black text-cyan-300">
                              {activeCategory.name.slice(0, 2).toUpperCase()}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 space-y-1">
                          <span className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-cyan-300">
                            {activeCategory.layout === 'vertical' ? 'Vertical Exam List' : 'Horizontal Exam Grid'} · {activeCategoryBooks.length} {activeCategoryBooks.length === 1 ? 'Exam' : 'Exams'}
                          </span>
                          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white leading-tight truncate">
                            {activeCategory.name}
                          </h2>
                          {activeCategory.description && (
                            <p className="text-xs sm:text-sm text-slate-200/85 max-w-2xl line-clamp-2">
                              {activeCategory.description}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onSelectCategory?.(null)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 hover:bg-white/20 px-3.5 py-2 text-xs font-bold text-white backdrop-blur-sm"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                          All Exams
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Direct Search inside Active Category */}
                  <div className="rounded-2xl border rkx-card p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 flex-1 rounded-xl border rkx-border rkx-surface px-3.5 focus-within:border-cyan-500/60">
                      <Search className="h-4 w-4 rkx-text-muted shrink-0" />
                      <input
                        type="text"
                        value={activeTab === 'mocks' ? mockSearch : bookSearch}
                        onChange={(e) =>
                          activeTab === 'mocks' ? setMockSearch(e.target.value) : setBookSearch(e.target.value)
                        }
                        placeholder={`Search exams inside ${activeCategory.name}...`}
                        className="w-full bg-transparent py-2.5 text-sm rkx-text-primary placeholder:opacity-50 focus:outline-none"
                      />
                    </div>
                    <span className="text-xs font-mono-tabular font-bold rkx-text-brand-accent shrink-0">
                      {filteredActiveCategoryBooks.length} Exams in {activeCategory.name}
                    </span>
                  </div>

                  {loadingBooks || loadingBookDetail ? (
                    <div className="rounded-[24px] border rkx-card p-12 flex flex-col items-center justify-center gap-3 rkx-text-muted">
                      <Loader2 className="h-7 w-7 animate-spin rkx-text-accent" />
                      <p className="text-sm">Loading {activeCategory.name} exams...</p>
                    </div>
                  ) : filteredActiveCategoryBooks.length === 0 ? (
                    <div className="rounded-[24px] border rkx-card p-10 text-center space-y-2">
                      <p className="text-sm font-semibold rkx-text-primary">
                        No exams matched inside {activeCategory.name}.
                      </p>
                      <p className="text-xs rkx-text-muted">
                        Admin Panel → Categories &amp; Thumbnails se is category mein real exams assign karein.
                      </p>
                    </div>
                  ) : (
                    <div
                      className={
                        activeExamLayout === 'vertical'
                          ? 'flex flex-col gap-3'
                          : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4'
                      }
                    >
                      {filteredActiveCategoryBooks.map((bk) => {
                        const { thumb, logo } = getBookVisuals(bk);
                        const isVert = activeExamLayout === 'vertical';
                        const displayName = bk.name.replace(
                          /pareeksha\s*kendra|\bpareeksha\b|ankitprep|\bankit\s*prep\b|\bsph\b|bookofexams|silentprep|mockers|testbook/gi,
                          siteSettings.brandName || 'RaavanKingX'
                        );
                        return (
                          <button
                            key={bk.id}
                            type="button"
                            onClick={() => openBook(bk.id)}
                            className={`text-left rounded-2xl border rkx-card overflow-hidden hover:border-cyan-500/60 transition-all group ${
                              isVert
                                ? 'flex flex-col sm:flex-row items-stretch'
                                : 'flex flex-col justify-between'
                            }`}
                          >
                            {thumb ? (
                              <div
                                className={`relative overflow-hidden bg-gradient-to-br from-slate-900 to-cyan-950 shrink-0 ${
                                  isVert ? 'h-32 sm:h-auto sm:w-48' : 'h-36 w-full'
                                }`}
                              >
                                <img
                                  src={thumb}
                                  alt={displayName}
                                  className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                                />
                                <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-transparent" />
                                {logo && (
                                  <img
                                    src={logo}
                                    alt={`${displayName} logo`}
                                    className="absolute bottom-2.5 left-2.5 h-11 w-11 rounded-xl object-contain bg-black/60 p-1 border border-white/40 shadow-md"
                                  />
                                )}
                              </div>
                            ) : null}
                            <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-3.5">
                              <div className="flex items-start gap-3.5">
                                {!thumb && (
                                  <div className="h-12 w-12 sm:h-14 sm:w-14 rounded-2xl border rkx-border rkx-surface-2 overflow-hidden shrink-0 flex items-center justify-center shadow-sm">
                                    {logo ? (
                                      <img
                                        src={logo}
                                        alt={`${displayName} logo`}
                                        className="h-full w-full object-contain p-1"
                                      />
                                    ) : (
                                      <span className="font-display text-sm font-black rkx-text-accent">
                                        {displayName.slice(0, 2).toUpperCase()}
                                      </span>
                                    )}
                                  </div>
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-bold uppercase tracking-wider rkx-text-accent truncate">
                                      {bk.subject || activeCategory.name}
                                    </span>
                                    <span className="font-mono-tabular text-[11px] font-bold rkx-text-brand-accent shrink-0">
                                      {bk.chapters} {bk.isMockSeries || bk.id.startsWith('spidy-') || bk.id.startsWith('boe-') || bk.id.startsWith('tb-') ? 'Tests' : 'Ch'}
                                    </span>
                                  </div>
                                  <h3 className="mt-1 font-display text-base font-bold rkx-text-primary group-hover:rkx-text-accent transition-colors leading-snug">
                                    {displayName}
                                  </h3>
                                  <p className="mt-0.5 text-[10px] font-extrabold uppercase tracking-[0.14em] rkx-text-brand-accent">
                                    {siteSettings.poweredByText}
                                  </p>
                                </div>
                              </div>

                              <div className="pt-3 border-t rkx-border flex items-center justify-between text-xs rkx-text-muted">
                                <span className="font-mono-tabular">
                                  {bk.questions > 0
                                    ? `${bk.questions.toLocaleString()} Questions`
                                    : `${bk.chapters} CBT Mock Papers`}
                                </span>
                                <span className="inline-flex items-center gap-1 font-semibold rkx-text-accent">
                                  Open Exam
                                  <ArrowRight className="h-3.5 w-3.5" />
                                </span>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <ExternalMockLinksSection
                    links={externalMockLinks}
                    siteSettings={siteSettings}
                    activeCategoryName={activeCategory.name}
                    compact
                  />
                </div>
              )}

              {!activeCategory && activeTab === 'mocks' ? (
                <>
                  <div className="rounded-2xl border rkx-card p-4 sm:p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 flex-1 rounded-2xl border rkx-border rkx-surface px-3.5 focus-within:border-cyan-500/60">
                        <Search className="h-4 w-4 rkx-text-muted shrink-0" />
                        <input
                          type="text"
                          value={mockSearch}
                          onChange={(e) => setMockSearch(e.target.value)}
                          placeholder="Search full mock series (SSC CGL, CHSL, NTPC, Group D, Delhi Police, IBPS)..."
                          className="w-full bg-transparent py-3 text-sm rkx-text-primary placeholder:opacity-50 focus:outline-none"
                        />
                      </div>
                      <span className="text-xs font-mono-tabular rkx-text-brand-accent font-bold shrink-0">
                        {filteredMockBooks.length} Series · {filteredMockBooks.reduce((s, b) => s + (b.chapters || 0), 0)} Mock Tests
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {mockExamGroups.map((grp) => (
                        <button
                          key={grp}
                          type="button"
                          onClick={() => setMockExamFilter(grp)}
                          className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                            mockExamFilter === grp
                              ? 'rkx-cta-primary'
                              : 'rkx-surface-2 rkx-text-muted border rkx-border hover:border-cyan-500/40'
                          }`}
                        >
                          {grp}
                        </button>
                      ))}
                    </div>
                  </div>

                  {loadingBooks || loadingBookDetail ? (
                    <div className="rounded-[24px] border rkx-card p-12 flex flex-col items-center justify-center gap-3 rkx-text-muted">
                      <Loader2 className="h-7 w-7 animate-spin rkx-text-accent" />
                      <p className="text-sm">
                        {loadingBookDetail ? 'Opening mock test series...' : 'Loading live full mock tests...'}
                      </p>
                    </div>
                  ) : filteredMockBooks.length === 0 ? (
                    <div className="rounded-[24px] border rkx-card p-10 text-center space-y-2">
                      <p className="text-sm font-semibold rkx-text-primary">No matching mock test series found.</p>
                      <p className="text-xs rkx-text-muted">Try clearing your search, choosing &ldquo;All Exams&rdquo;, or selecting &ldquo;All Series&rdquo;.</p>
                    </div>
                  ) : (
                    <div
                      className={
                        activeExamLayout === 'vertical'
                          ? 'flex flex-col gap-3.5'
                          : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4'
                      }
                    >
                      {filteredMockBooks.map((bk) => {
                        const { thumb, logo } = getBookVisuals(bk);
                        const isVert = activeExamLayout === 'vertical';
                        return (
                          <button
                            key={bk.id}
                            type="button"
                            onClick={() => openBook(bk.id)}
                            className={`text-left rounded-2xl border rkx-card overflow-hidden hover:border-cyan-500/50 transition-all group ${
                              isVert ? 'flex flex-col sm:flex-row items-stretch' : 'flex flex-col justify-between'
                            }`}
                          >
                            {(thumb || logo) && (
                              <div
                                className={`relative overflow-hidden bg-gradient-to-br from-slate-900 to-cyan-950 shrink-0 ${
                                  isVert ? 'h-32 sm:h-auto sm:w-44' : 'h-36 w-full'
                                }`}
                              >
                                {thumb ? (
                                  <img
                                    src={thumb}
                                    alt={bk.name}
                                    className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                                  />
                                ) : (
                                  <div className="h-full w-full flex items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-cyan-950" />
                                )}
                                <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                                {logo && (
                                  <img
                                    src={logo}
                                    alt={`${bk.name} logo`}
                                    className="absolute bottom-2.5 left-2.5 h-10 w-10 rounded-xl object-cover border border-white/40 bg-black/50 shadow-md"
                                  />
                                )}
                              </div>
                            )}
                            <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                              <div>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-bold uppercase tracking-wider rkx-text-accent">
                                    {classifyMockExamGroup(bk)}
                                  </span>
                                  <span className="font-mono-tabular text-[11px] font-bold rkx-text-brand-accent">
                                    {bk.chapters} {bk.chapters === 1 ? 'Mock Paper' : 'Mock Tests'}
                                  </span>
                                </div>
                                <h3 className="mt-2 font-display text-base font-bold rkx-text-primary group-hover:rkx-text-accent transition-colors leading-snug">
                                  {bk.name.replace(/pareeksha\s*kendra|\bpareeksha\b|ankitprep|\bankit\s*prep\b|\bsph\b|bookofexams|silentprep|mockers|testbook/gi, siteSettings.brandName || 'RaavanKingX')}
                                </h3>
                                <p className="mt-1 text-[10px] font-extrabold uppercase tracking-[0.14em] rkx-text-brand-accent">
                                  {siteSettings.poweredByText}
                                </p>
                              </div>

                              <div className="pt-3 border-t rkx-border flex items-center justify-between text-xs rkx-text-muted">
                                <span className="font-mono-tabular">
                                  {bk.questions > 0
                                    ? `~${bk.questions.toLocaleString()} Questions`
                                    : `${bk.chapters} Full CBT Tests`}
                                </span>
                                <span className="inline-flex items-center gap-1 font-semibold rkx-text-accent">
                                  Open Series
                                  <ArrowRight className="h-3.5 w-3.5" />
                                </span>
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : !activeCategory ? (
              <>
                <div className="rounded-2xl border rkx-card p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 flex-1 rounded-2xl border rkx-border rkx-surface px-3.5 focus-within:border-cyan-500/60">
                      <Search className="h-4 w-4 rkx-text-muted shrink-0" />
                      <input
                        type="text"
                        value={bookSearch}
                        onChange={(e) => setBookSearch(e.target.value)}
                        placeholder="Search books (Pinnacle, Black Book, Lucent, NCERT, NTPC)..."
                        className="w-full bg-transparent py-3 text-sm rkx-text-primary placeholder:opacity-50 focus:outline-none"
                      />
                    </div>
                    <span className="text-xs font-mono-tabular rkx-text-muted shrink-0">
                      {filteredBooks.length} Books
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {subjectGroups.map((grp) => (
                      <button
                        key={grp}
                        type="button"
                        onClick={() => setSubjectFilter(grp)}
                        className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                          subjectFilter === grp
                            ? 'rkx-cta-primary'
                            : 'rkx-surface-2 rkx-text-muted border rkx-border hover:border-cyan-500/40'
                        }`}
                      >
                        {grp}
                      </button>
                    ))}
                  </div>
                </div>

                {loadingBooks || loadingBookDetail ? (
                  <div className="rounded-[24px] border rkx-card p-12 flex flex-col items-center justify-center gap-3 rkx-text-muted">
                    <Loader2 className="h-7 w-7 animate-spin rkx-text-accent" />
                    <p className="text-sm">
                      {loadingBookDetail ? 'Loading book chapters...' : 'Loading book question bank...'}
                    </p>
                  </div>
                ) : filteredBooks.length === 0 ? (
                  <div className="rounded-[24px] border rkx-card p-10 text-center space-y-2">
                    <p className="text-sm font-semibold rkx-text-primary">No matching books or series in this category.</p>
                    <p className="text-xs rkx-text-muted">Select &ldquo;All Exams&rdquo; above to browse all books.</p>
                  </div>
                ) : (
                  <div
                    className={
                      activeExamLayout === 'vertical'
                        ? 'flex flex-col gap-3.5'
                        : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4'
                    }
                  >
                    {filteredBooks.map((bk) => {
                      const { thumb, logo } = getBookVisuals(bk);
                      const isVert = activeExamLayout === 'vertical';
                      return (
                        <button
                          key={bk.id}
                          type="button"
                          onClick={() => openBook(bk.id)}
                          className={`text-left rounded-2xl border rkx-card overflow-hidden hover:border-cyan-500/50 transition-all group ${
                            isVert ? 'flex flex-col sm:flex-row items-stretch' : 'flex flex-col justify-between'
                          }`}
                        >
                          {(thumb || logo) && (
                            <div
                              className={`relative overflow-hidden bg-gradient-to-br from-slate-900 to-cyan-950 shrink-0 ${
                                isVert ? 'h-32 sm:h-auto sm:w-44' : 'h-36 w-full'
                              }`}
                            >
                              {thumb ? (
                                <img
                                  src={thumb}
                                  alt={bk.name}
                                  className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                                />
                              ) : (
                                <div className="h-full w-full flex items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-cyan-950" />
                              )}
                              <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                              {logo && (
                                <img
                                  src={logo}
                                  alt={`${bk.name} logo`}
                                  className="absolute bottom-2.5 left-2.5 h-10 w-10 rounded-xl object-cover border border-white/40 bg-black/50 shadow-md"
                                />
                              )}
                            </div>
                          )}
                          <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                            <div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold uppercase tracking-wider rkx-text-accent">
                                  {classifySubjectGroup(bk.subject, bk.name)}
                                </span>
                                <span className="font-mono-tabular text-[11px] font-semibold rkx-text-brand-accent">
                                  {bk.chapters} {bk.isMockSeries || bk.id.startsWith('spidy-') || bk.id.startsWith('boe-') || bk.id.startsWith('tb-') ? 'Mocks' : 'Ch'}
                                </span>
                              </div>
                              <h3 className="mt-2 font-display text-base font-bold rkx-text-primary group-hover:rkx-text-accent transition-colors leading-snug">
                                {bk.name.replace(/pareeksha\s*kendra|\bpareeksha\b|ankitprep|\bankit\s*prep\b|\bsph\b|bookofexams|silentprep|mockers|testbook/gi, siteSettings.brandName || 'RaavanKingX')}
                              </h3>
                              <p className="mt-1 text-[10px] font-extrabold uppercase tracking-[0.14em] rkx-text-brand-accent">
                                {siteSettings.poweredByText}
                              </p>
                            </div>

                            <div className="pt-3 border-t rkx-border flex items-center justify-between text-xs rkx-text-muted">
                              <span className="font-mono-tabular">
                                {bk.questions > 0 ? `${bk.questions.toLocaleString()} Questions` : `${bk.chapters} Mock Papers`}
                              </span>
                              <span className="inline-flex items-center gap-1 font-semibold rkx-text-accent">
                                Open {bk.isMockSeries || bk.id.startsWith('spidy-') || bk.id.startsWith('boe-') || bk.id.startsWith('tb-') ? 'Series' : 'Book'}
                                <ArrowRight className="h-3.5 w-3.5" />
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
              ) : null}

              <AdSenseSlot
                placementId="in_feed"
                siteSettings={siteSettings}
                isActiveMock={Boolean(activeTest && !submitted) || Boolean(activeHtmlMock)}
              />
            </>
            ) : (
              /* Chapters & Sets Picker inside Selected Book */
              <div className="space-y-5">
                <div className="rounded-[24px] border rkx-card p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedBook(null);
                        setChosenChapter(null);
                      }}
                      className="inline-flex items-center gap-2 rounded-xl border rkx-border rkx-surface-2 px-3.5 py-2 text-xs font-semibold rkx-text-primary hover:border-cyan-500/40"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      {activeTab === 'mocks' ? 'All Mock Series' : 'All Books'}
                    </button>
                    <span className="text-xs font-mono-tabular rkx-text-brand-accent font-semibold">
                      {selectedBook.chapters.length}{' '}
                      {selectedBook.bookId.startsWith('spidy-') ||
                      selectedBook.bookId.startsWith('boe-') ||
                      selectedBook.bookId.startsWith('tb-') ||
                      selectedBook.bookId.startsWith('ankit-')
                        ? 'Mock Tests'
                        : 'Chapters'}{' '}
                      ·{' '}
                      {selectedBook.totalQuestions > 0
                        ? `${selectedBook.totalQuestions.toLocaleString()} Questions`
                        : 'Select any mock test below'}
                    </span>
                  </div>

                  <h2 className="font-display text-xl sm:text-2xl font-bold rkx-text-primary">
                    {selectedBook.bookName.replace(/pareeksha\s*kendra|\bpareeksha\b|ankitprep|\bankit\s*prep\b|\bsph\b|bookofexams|silentprep|mockers|testbook/gi, siteSettings.brandName || 'RaavanKingX')}
                  </h2>
                  <p className="text-[11px] font-extrabold uppercase tracking-[0.14em] rkx-text-brand-accent -mt-2">
                    {siteSettings.poweredByText}
                  </p>

                  {selectedBook.hasCustomHtml && selectedBook.totalQuestions === 0 && (
                    <button
                      type="button"
                      disabled={launchingTest}
                      onClick={() => launchStandaloneHtmlMock(selectedBook.bookId, selectedBook.bookName)}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-2xl rkx-cta-primary px-5 py-3.5 text-sm font-bold shadow-[0_10px_28px_rgba(34,211,238,0.22)] hover:opacity-95 disabled:opacity-50"
                    >
                      {launchingTest ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
                      Launch Interactive HTML Mock Test
                    </button>
                  )}

                  {!selectedBook.bookId.startsWith('spidy-') &&
                    !selectedBook.bookId.startsWith('ankit-') &&
                    !selectedBook.bookId.startsWith('boe-') &&
                    !selectedBook.bookId.startsWith('tb-') &&
                    selectedBook.totalQuestions > 0 && (
                      <button
                        type="button"
                        onClick={() => setChosenChapter('all')}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-2xl rkx-cta-primary px-5 py-3.5 text-sm font-bold shadow-[0_10px_28px_rgba(34,211,238,0.22)] hover:opacity-95"
                      >
                        <Play className="h-4 w-4" />
                        Full Book Test ({Math.ceil(selectedBook.totalQuestions / 25)} Sets of 25 Qs)
                      </button>
                    )}
                </div>

                {/* Set Picker Modal/Panel when Chapter or Full Book chosen */}
                {chosenChapter && (
                  <div className="rounded-[24px] border border-cyan-500/40 rkx-card-flat p-6 space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wider rkx-text-accent">
                          Choose Question Set &amp; Mode
                        </p>
                        <h3 className="text-base sm:text-lg font-bold rkx-text-primary mt-0.5">
                          {chosenChapter === 'all'
                            ? `Full Book: ${selectedBook.bookName}`
                            : readText(chosenChapter.chapterName, lang)}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => setChosenChapter(null)}
                        className="rounded-xl border rkx-border rkx-surface-2 px-3 py-1.5 text-xs rkx-text-muted"
                      >
                        Close
                      </button>
                    </div>

                    {/* Choose Language before starting Mock / Test */}
                    <div className="rounded-2xl border rkx-border rkx-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold rkx-text-primary">
                        <Globe className="h-3.5 w-3.5 rkx-text-accent" />
                        Mock Language / भाषा चुनें:
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setLang('hi')}
                          className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors ${
                            lang === 'hi'
                              ? 'rkx-cta-primary'
                              : 'border rkx-border rkx-surface-2 rkx-text-muted hover:rkx-text-primary'
                          }`}
                        >
                          हिन्दी (Hindi)
                        </button>
                        <button
                          type="button"
                          onClick={() => setLang('en')}
                          className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors ${
                            lang === 'en'
                              ? 'rkx-cta-primary'
                              : 'border rkx-border rkx-surface-2 rkx-text-muted hover:rkx-text-primary'
                          }`}
                        >
                          English
                        </button>
                      </div>
                    </div>

                    {launchingTest || resolvingChapterCount ? (
                      <div className="py-8 flex items-center justify-center gap-2 text-sm rkx-text-accent">
                        <Loader2 className="h-5 w-5 animate-spin" />
                        {resolvingChapterCount
                          ? 'Fetching live test structure & question count...'
                          : 'Loading questions for test...'}
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {chosenChapter !== 'all' &&
                          chosenChapter.questionsCount > 25 &&
                          chosenChapter.questionsCount <= 500 &&
                          (selectedBook.bookId.startsWith('spidy-') ||
                            selectedBook.bookId.startsWith('ankit-') ||
                            selectedBook.bookId.startsWith('boe-') ||
                            selectedBook.bookId.startsWith('tb-') ||
                            selectedBook.bookId.startsWith('custom-')) && (
                            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div>
                                <p className="text-xs font-extrabold uppercase tracking-wider rkx-text-brand-accent">
                                  Complete Full Mock Paper ({chosenChapter.questionsCount} Qs)
                                </p>
                                <p className="text-[11px] rkx-text-muted mt-0.5">
                                  Attempt all {chosenChapter.questionsCount} questions together in one exam session.
                                </p>
                              </div>
                              <div className="grid grid-cols-2 gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    startBookSetTest(
                                      selectedBook,
                                      chosenChapter,
                                      0,
                                      'instant',
                                      chosenChapter.questionsCount
                                    )
                                  }
                                  className="rounded-xl border border-cyan-500/40 rkx-surface-2 px-3.5 py-2 text-xs font-bold rkx-text-accent"
                                >
                                  ⚡ Full Instant
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    startBookSetTest(
                                      selectedBook,
                                      chosenChapter,
                                      0,
                                      'mock',
                                      chosenChapter.questionsCount
                                    )
                                  }
                                  className="rounded-xl rkx-cta-primary px-3.5 py-2 text-xs font-bold"
                                >
                                  ⏱ Full CBT ({Math.max(10, Math.round(chosenChapter.questionsCount * 0.6))}m)
                                </button>
                              </div>
                            </div>
                          )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-96 overflow-y-auto pr-1">
                          {Array.from({
                            length: Math.max(
                              1,
                              Math.ceil(
                                (chosenChapter === 'all'
                                  ? selectedBook.totalQuestions
                                  : chosenChapter.questionsCount) / 25
                              )
                            ),
                          }).map((_, setIdx) => {
                            const totalQs =
                              chosenChapter === 'all'
                                ? selectedBook.totalQuestions
                                : chosenChapter.questionsCount;
                            const startQ = setIdx * 25 + 1;
                            const endQ = totalQs > 0 ? Math.min(totalQs, (setIdx + 1) * 25) : 25;
                            return (
                              <div
                                key={setIdx}
                                className="rounded-2xl border rkx-border rkx-surface p-4 space-y-3"
                              >
                                <div className="flex items-center justify-between text-xs">
                                  <span className="font-bold rkx-text-primary">Set {setIdx + 1}</span>
                                  <span className="font-mono-tabular rkx-text-muted">
                                    Q {startQ}–{endQ}
                                  </span>
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      startBookSetTest(selectedBook, chosenChapter, setIdx, 'instant')
                                    }
                                    className="rounded-xl rkx-surface-2 border border-cyan-500/30 py-2 text-[11px] font-bold rkx-text-accent"
                                  >
                                    ⚡ Instant
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      startBookSetTest(selectedBook, chosenChapter, setIdx, 'mock')
                                    }
                                    className="rounded-xl rkx-cta-reversed py-2 text-[11px] font-bold"
                                  >
                                    ⏱ CBT Mock
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Chapter Search & List */}
                <div className="rounded-[24px] border rkx-card p-5 sm:p-6 space-y-4">
                  <div className="flex items-center gap-2.5 rounded-2xl border rkx-border rkx-surface px-3.5">
                    <Search className="h-4 w-4 rkx-text-muted" />
                    <input
                      type="text"
                      value={chapterSearch}
                      onChange={(e) => {
                        setChapterSearch(e.target.value);
                        setChapterVisibleLimit(150);
                      }}
                      placeholder="Filter chapters or mock tests..."
                      className="w-full bg-transparent py-3 text-sm rkx-text-primary placeholder:opacity-50 focus:outline-none"
                    />
                  </div>

                  {(() => {
                    const matchedChapters = selectedBook.chapters.filter((c) => {
                      const q = chapterSearch.trim().toLowerCase();
                      if (!q) return true;
                      const both = `${readText(c.chapterName, 'en')} ${readText(c.chapterName, 'hi')}`.toLowerCase();
                      return both.includes(q);
                    });
                    const visibleChapters = matchedChapters.slice(0, chapterVisibleLimit);
                    return (
                      <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                        {visibleChapters.map((ch) => (
                          <button
                            key={ch.chapterId}
                            type="button"
                            onClick={() => void handleSelectChapter(ch)}
                            className="w-full text-left rounded-2xl border rkx-border rkx-surface hover:border-cyan-500/50 px-4 py-3.5 flex items-center justify-between gap-3 transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-semibold rkx-text-primary truncate">
                                {readText(ch.chapterName, lang)}
                              </p>
                              <p className="text-xs rkx-text-muted mt-0.5 font-mono-tabular">
                                {ch.questionsCount > 0
                                  ? `${ch.questionsCount} Questions · ${Math.max(1, Math.ceil(ch.questionsCount / 25))} Sets`
                                  : 'Full Mock Paper · Click to open'}
                              </p>
                            </div>
                            <span className="rounded-xl rkx-surface-2 px-3 py-1.5 text-xs font-bold rkx-text-accent shrink-0">
                              Select →
                            </span>
                          </button>
                        ))}
                        {matchedChapters.length > visibleChapters.length && (
                          <button
                            type="button"
                            onClick={() => setChapterVisibleLimit((v) => v + 200)}
                            className="w-full rounded-2xl border border-cyan-500/40 rkx-surface-2 py-3 text-xs font-bold rkx-text-accent hover:opacity-90"
                          >
                            Load More ({visibleChapters.length} / {matchedChapters.length} shown)
                          </button>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}
          </section>
        )}

        {/* TAB 2: SMART MIX PRACTICE BUILDER */}
        {activeTab === 'smart_mix' && (
          <section className="space-y-5">
            <div className="rounded-[26px] border rkx-card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-bold uppercase tracking-wider rkx-text-accent">
                    ⚡ Smart Mix Practice
                  </span>
                  <h2 className="font-display text-2xl font-bold rkx-text-primary mt-1">
                    Custom Mix Test Builder
                  </h2>
                  <p className="text-xs sm:text-sm rkx-text-muted mt-1">
                    Select language &amp; subject, tick up to 5 books, choose completed chapters, and launch a 25-question mixed mock.
                  </p>
                </div>
                <span className="rounded-xl border border-cyan-500/30 rkx-surface px-3.5 py-2 font-mono-tabular text-xs font-bold rkx-text-accent">
                  {smartSelectedBookIds.length}/5 Books
                </span>
              </div>

              {/* Subject Filter */}
              <div className="flex flex-wrap gap-2">
                {subjectGroups.map((grp) => (
                  <button
                    key={grp}
                    type="button"
                    onClick={() => setSmartSubject(grp)}
                    className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                      smartSubject === grp
                        ? 'rkx-cta-primary'
                        : 'rkx-surface-2 rkx-text-muted border rkx-border'
                    }`}
                  >
                    {grp}
                  </button>
                ))}
              </div>

              {smartError && (
                <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-700 dark:text-rose-200">
                  {smartError}
                </div>
              )}

              {/* Step 3 or Step 4 */}
              {smartLoadedChapters.length === 0 ? (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-80 overflow-y-auto pr-1">
                    {books
                      .filter(
                        (b) =>
                          smartSubject === 'All' ||
                          classifySubjectGroup(b.subject, b.name) === smartSubject
                      )
                      .map((bk) => {
                        const checked = smartSelectedBookIds.includes(bk.id);
                        return (
                          <button
                            key={bk.id}
                            type="button"
                            onClick={() => {
                              setSmartError(null);
                              setSmartSelectedBookIds((prev) => {
                                if (prev.includes(bk.id)) {
                                  return prev.filter((id) => id !== bk.id);
                                }
                                if (prev.length >= 5) {
                                  setSmartError('Maximum 5 books can be combined in one Smart Mix test.');
                                  return prev;
                                }
                                return [...prev, bk.id];
                              });
                            }}
                            className={`text-left rounded-2xl border px-4 py-3 flex items-center justify-between gap-3 transition-colors ${
                              checked
                                ? 'border-cyan-500 bg-cyan-500/15 rkx-text-primary'
                                : 'rkx-border rkx-surface rkx-text-muted hover:border-cyan-500/40'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-semibold rkx-text-primary truncate">{bk.name}</p>
                              <p className="text-[11px] rkx-text-muted font-mono-tabular">
                                {bk.chapters} chapters · {bk.questions} Qs
                              </p>
                            </div>
                            <span
                              className={`h-5 w-5 rounded-md border flex items-center justify-center shrink-0 ${
                                checked
                                  ? 'border-cyan-500 bg-cyan-400 text-slate-950 font-bold'
                                  : 'border-slate-500'
                              }`}
                            >
                              {checked ? '✓' : ''}
                            </span>
                          </button>
                        );
                      })}
                  </div>

                  <button
                    type="button"
                    disabled={smartSelectedBookIds.length === 0 || smartLoadingChaps}
                    onClick={loadSmartChaptersStep}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-2xl rkx-cta-primary py-3.5 text-sm font-bold disabled:opacity-45"
                  >
                    {smartLoadingChaps ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Loading Chapters...
                      </>
                    ) : (
                      <>
                        Next: Select Chapters
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold rkx-text-brand-accent">
                      {smartSelectedChapKeys.length} Chapters Selected
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSmartLoadedChapters([]);
                        setSmartSelectedChapKeys([]);
                      }}
                      className="rounded-xl border rkx-border rkx-surface-2 px-3 py-1.5 text-xs font-semibold rkx-text-primary"
                    >
                      ← Change Books
                    </button>
                  </div>

                  {/* Topic Quick Chips */}
                  <div className="flex flex-wrap gap-1.5">
                    {TOPIC_CHIPS.map((tc) => {
                      const matched = smartLoadedChapters.filter((c) =>
                        tc.pattern.test(
                          `${readText(c.chapterName, 'en')} ${readText(c.chapterName, 'hi')}`
                        )
                      );
                      if (matched.length < 1) return null;
                      return (
                        <button
                          key={tc.label}
                          type="button"
                          onClick={() =>
                            setSmartSelectedChapKeys((prev) =>
                              Array.from(new Set([...prev, ...matched.map((m) => m.key)]))
                            )
                          }
                          className="rounded-xl border border-cyan-500/30 rkx-surface hover:border-cyan-500 px-2.5 py-1 text-[11px] font-semibold rkx-text-accent"
                        >
                          ⚡ {tc.label} ({matched.length})
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-2 rounded-2xl border rkx-border rkx-surface px-3.5">
                    <Search className="h-4 w-4 rkx-text-muted" />
                    <input
                      type="text"
                      value={smartChapSearch}
                      onChange={(e) => setSmartChapSearch(e.target.value)}
                      placeholder="Search chapters across selected books..."
                      className="w-full bg-transparent py-2.5 text-sm rkx-text-primary placeholder:opacity-50 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {smartLoadedChapters
                      .filter((c) => {
                        const q = smartChapSearch.trim().toLowerCase();
                        if (!q) return true;
                        const text = `${readText(c.chapterName, 'en')} ${readText(c.chapterName, 'hi')} ${c.bookName}`.toLowerCase();
                        return text.includes(q);
                      })
                      .map((c) => {
                        const on = smartSelectedChapKeys.includes(c.key);
                        return (
                          <button
                            key={c.key}
                            type="button"
                            onClick={() =>
                              setSmartSelectedChapKeys((prev) =>
                                prev.includes(c.key)
                                  ? prev.filter((k) => k !== c.key)
                                  : [...prev, c.key]
                              )
                            }
                            className={`w-full text-left rounded-2xl border px-4 py-2.5 flex items-center justify-between gap-3 ${
                              on
                                ? 'border-cyan-500 bg-cyan-500/15 rkx-text-primary'
                                : 'rkx-border rkx-surface rkx-text-muted'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-semibold rkx-text-primary truncate">
                                {readText(c.chapterName, lang)}
                              </p>
                              <p className="text-[11px] rkx-text-muted truncate">
                                {c.bookName} · {c.count} Qs
                              </p>
                            </div>
                            <span
                              className={`h-5 w-5 rounded-md border flex items-center justify-center shrink-0 ${
                                on
                                  ? 'border-cyan-500 bg-cyan-400 text-slate-950 font-bold'
                                  : 'border-slate-500'
                              }`}
                            >
                              {on ? '✓' : ''}
                            </span>
                          </button>
                        );
                      })}
                  </div>

                  {/* Choose Language before launching Smart Mix Mock */}
                  <div className="rounded-2xl border rkx-border rkx-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold rkx-text-primary">
                      <Globe className="h-3.5 w-3.5 rkx-text-accent" />
                      Mock Language / भाषा चुनें:
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setLang('hi')}
                        className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors ${
                          lang === 'hi'
                            ? 'rkx-cta-primary'
                            : 'border rkx-border rkx-surface-2 rkx-text-muted hover:rkx-text-primary'
                        }`}
                      >
                        हिन्दी (Hindi)
                      </button>
                      <button
                        type="button"
                        onClick={() => setLang('en')}
                        className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors ${
                          lang === 'en'
                            ? 'rkx-cta-primary'
                            : 'border rkx-border rkx-surface-2 rkx-text-muted hover:rkx-text-primary'
                        }`}
                      >
                        English
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <button
                      type="button"
                      disabled={smartSelectedChapKeys.length === 0 || launchingTest}
                      onClick={() => launchSmartMixTest('instant')}
                      className="rounded-2xl rkx-cta-primary py-3.5 text-sm font-bold disabled:opacity-45"
                    >
                      {launchingTest ? 'Preparing Mix...' : '⚡ Start Instant Practice (25 Q)'}
                    </button>
                    <button
                      type="button"
                      disabled={smartSelectedChapKeys.length === 0 || launchingTest}
                      onClick={() => launchSmartMixTest('mock')}
                      className="rounded-2xl rkx-cta-reversed py-3.5 text-sm font-bold disabled:opacity-45"
                    >
                      {launchingTest ? 'Preparing Mix...' : '⏱ Start CBT Mock (15m)'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* TAB 3: PERFORMANCE HISTORY & STATS */}
        {activeTab === 'history' && (
          <section className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-2xl border rkx-card p-5 flex items-center gap-4">
                <div className="h-11 w-11 rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center rkx-text-accent">
                  <BarChart3 className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs rkx-text-muted">Tests Completed</p>
                  <p className="font-mono-tabular text-2xl font-bold rkx-text-primary">
                    {historyStats.totalTests}
                  </p>
                </div>
              </div>
              <div className="rounded-2xl border rkx-card p-5 flex items-center gap-4">
                <div className="h-11 w-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center rkx-text-brand-accent">
                  <Trophy className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs rkx-text-muted">Average Accuracy</p>
                  <p className="font-mono-tabular text-2xl font-bold rkx-text-brand-accent">
                    {historyStats.avgAccuracy}%
                  </p>
                </div>
              </div>
              <div className="rounded-2xl border rkx-card p-5 flex items-center gap-4">
                <div className="h-11 w-11 rounded-2xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-600 dark:text-purple-400">
                  <Flame className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs rkx-text-muted">Questions Attempted</p>
                  <p className="font-mono-tabular text-2xl font-bold text-purple-700 dark:text-purple-300">
                    {historyStats.totalSolved}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-[26px] border rkx-card p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <History className="h-5 w-5 rkx-text-accent" />
                  <h2 className="font-display text-lg font-bold rkx-text-primary">Recent Mock Attempts</h2>
                </div>
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={clearHistory}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear History
                  </button>
                )}
              </div>

              {history.length === 0 ? (
                <p className="text-sm rkx-text-muted py-8 text-center">
                  No mock tests attempted yet. Start any Book Set or Smart Mix test to track your progress.
                </p>
              ) : (
                <div className="space-y-3">
                  {history.map((h) => (
                    <div
                      key={h.id}
                      className="rounded-2xl border rkx-border rkx-surface p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold rkx-text-primary truncate">{h.title}</p>
                        <p className="text-xs rkx-text-muted mt-0.5">
                          {new Date(h.timestamp).toLocaleString()} ·{' '}
                          {h.mode === 'instant' ? 'Instant Practice' : 'TCS CBT Mock'}
                        </p>
                      </div>
                      <div className="flex items-center gap-4 font-mono-tabular text-xs">
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold">✓ {h.correct}</span>
                        <span className="text-rose-600 dark:text-rose-400 font-bold">✕ {h.wrong}</span>
                        <span className="rkx-text-brand-accent font-bold">{h.score} pts</span>
                        <span className="rounded-lg rkx-surface-2 px-2.5 py-1 rkx-text-accent font-bold">
                          {h.accuracy}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* TAB 4: STUDY NOTES */}
        {activeTab === 'notes' && (
          <section className="space-y-5">
            {/* Two Clearly Separated Library Sections */}
            <div className="rounded-2xl border rkx-card p-2 sm:p-2.5 flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => {
                  setNotesSubTab('ncert');
                }}
                className={`flex-1 rounded-xl px-4 py-3 text-left transition-all border flex items-center gap-3 ${
                  notesSubTab === 'ncert'
                    ? 'border-cyan-500 bg-cyan-500/15 rkx-text-primary shadow-sm'
                    : 'border-transparent rkx-surface rkx-text-muted hover:border-cyan-500/30 hover:rkx-text-primary'
                }`}
              >
                <span
                  className={`h-10 w-10 shrink-0 rounded-xl inline-flex items-center justify-center ${
                    notesSubTab === 'ncert' ? 'bg-cyan-500 text-white' : 'bg-cyan-500/10 text-cyan-500'
                  }`}
                >
                  <BookOpen className="h-5 w-5" />
                </span>
                <span className="min-w-0">
                  <span className="block font-display text-sm font-extrabold leading-tight">
                    Class 1–12 Textbooks
                  </span>
                  <span className="block text-[11px] rkx-text-muted truncate mt-0.5">
                    NCERT PDF Books · Chapter-wise Reader &amp; Download
                  </span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSelectedNoteBook(null);
                  setNotesSubTab('rkx_books');
                }}
                className={`flex-1 rounded-xl px-4 py-3 text-left transition-all border flex items-center gap-3 ${
                  notesSubTab === 'rkx_books'
                    ? 'border-amber-500 bg-amber-500/15 rkx-text-primary shadow-sm'
                    : 'border-transparent rkx-surface rkx-text-muted hover:border-amber-500/30 hover:rkx-text-primary'
                }`}
              >
                <span
                  className={`h-10 w-10 shrink-0 rounded-xl inline-flex items-center justify-center ${
                    notesSubTab === 'rkx_books' ? 'bg-amber-500 text-slate-950' : 'bg-amber-500/15 text-amber-500'
                  }`}
                >
                  <Flame className="h-5 w-5" />
                </span>
                <span className="min-w-0">
                  <span className="block font-display text-sm font-extrabold leading-tight">
                    {siteSettings.brandName || 'RaavanKingX'} Books &amp; PYQs
                  </span>
                  <span className="block text-[11px] rkx-text-muted truncate mt-0.5">
                    200 Digital Books · 39 Yrs NEET · 48 Yrs JEE · Rankers Quizzes
                  </span>
                </span>
              </button>
            </div>

            {selectedNoteBook ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-4 rounded-[24px] border rkx-card p-5 space-y-3 h-fit">
                  <button
                    type="button"
                    onClick={() => setSelectedNoteBook(null)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold rkx-text-accent"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back to Study Notes
                  </button>
                  <h3 className="font-display text-lg font-bold rkx-text-primary">
                    {selectedNoteBook.title}
                  </h3>
                  <div className="space-y-2 pt-2">
                    {selectedNoteBook.chapters.map((ch, idx) => (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => setActiveNoteChapIdx(idx)}
                        className={`w-full text-left rounded-xl px-3.5 py-2.5 text-xs font-semibold border transition-colors ${
                          idx === activeNoteChapIdx
                            ? 'border-cyan-500 bg-cyan-500/15 rkx-text-primary'
                            : 'rkx-border rkx-surface rkx-text-muted'
                        }`}
                      >
                        {ch.title}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-8 rounded-[24px] border rkx-card p-6 sm:p-8 space-y-5">
                  <span className="text-xs font-bold uppercase tracking-wider rkx-text-brand-accent">
                    {selectedNoteBook.examFocus}
                  </span>
                  <h2 className="font-display text-2xl font-bold rkx-text-primary">
                    {selectedNoteBook.chapters[activeNoteChapIdx].title}
                  </h2>
                  <p className="text-sm rkx-text-muted leading-relaxed">
                    {selectedNoteBook.chapters[activeNoteChapIdx].summary}
                  </p>
                  <div className="rounded-2xl border rkx-border rkx-surface p-5 space-y-2.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider rkx-text-accent">
                      Core Formulas &amp; Facts
                    </h4>
                    <ul className="space-y-2 text-sm rkx-text-primary list-disc pl-5">
                      {selectedNoteBook.chapters[activeNoteChapIdx].keyPoints.map((pt, i) => (
                        <li key={i}>{pt}</li>
                      ))}
                    </ul>
                  </div>
                  <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs sm:text-sm text-amber-900 dark:text-amber-100">
                    <strong className="text-amber-700 dark:text-amber-300">Exam Shortcut:</strong>{' '}
                    {selectedNoteBook.chapters[activeNoteChapIdx].practiceNote}
                  </div>
                </div>
              </div>
            ) : notesSubTab === 'rkx_books' ? (
              <RkxBooksSection
                deviceId={deviceId}
                brandName={siteSettings.brandName || 'RaavanKingX'}
                onRequireActivation={onRequireActivation}
                onEnsureStudentName={ensureStudentName}
                onAttemptSubmitted={(payload: RecentTestAttemptPayload) => submitLeaderboardAttempt(payload)}
              />
            ) : (
              <div className="space-y-5">
                {customNoteBooks.length > 0 && (
                  <div className="space-y-3">
                    <p className="text-xs font-bold uppercase tracking-wider rkx-text-brand-accent">
                      Admin Featured Study Guides
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      {customNoteBooks.map((book) => (
                        <div
                          key={book.id}
                          className="rounded-2xl border rkx-card overflow-hidden flex flex-col justify-between hover:border-cyan-500/40 transition-colors"
                        >
                          <div className="p-4">
                            <span className="text-xs font-bold rkx-text-accent">{book.category}</span>
                            <h3 className="mt-1 font-display text-base font-bold rkx-text-primary">
                              {book.title}
                            </h3>
                            <p className="mt-1 text-xs rkx-text-muted line-clamp-2">{book.subtitle}</p>
                          </div>
                          <div className="px-4 pb-4 pt-2 border-t rkx-border flex items-center justify-between">
                            <span className="text-xs rkx-text-muted font-mono-tabular">
                              {book.chaptersCount} Chapters
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedNoteBook(book);
                                setActiveNoteChapIdx(0);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-primary px-3.5 py-1.5 text-xs font-bold"
                            >
                              <BookOpen className="h-3.5 w-3.5" />
                              Read
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <NcertBooksSection
                  deviceId={deviceId}
                  onRequireActivation={onRequireActivation}
                />
              </div>
            )}

            <AdSenseSlot
              placementId="notes_reader"
              siteSettings={siteSettings}
              isActiveMock={Boolean(activeTest && !submitted) || Boolean(activeHtmlMock)}
            />
          </section>
        )}

        <AdSenseSlot
          placementId="footer_banner"
          siteSettings={siteSettings}
          isActiveMock={Boolean(activeTest && !submitted) || Boolean(activeHtmlMock)}
        />
      </main>

      {/* Bold Centered Powered By + Compact Logo Footer */}
      <footer className="border-t rkx-header-bar py-5 px-4 sm:px-8">
        <div className="max-w-7xl mx-auto flex items-center justify-center gap-2.5 text-center">
          <img
            src={siteSettings.logoUrl || DEFAULT_LOGO_URL}
            alt={siteSettings.brandName}
            referrerPolicy="no-referrer"
            onError={handleLogoError}
            className="h-7 w-7 rounded-lg object-cover border rkx-border shrink-0"
          />
          <p className="font-display text-xs sm:text-sm font-extrabold tracking-[0.18em] uppercase rkx-text-brand-accent">
            {siteSettings.poweredByText}
          </p>
        </div>
      </footer>

      <PortalDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        siteSettings={siteSettings}
        themeMode={themeMode}
        textAccent={textAccent}
        fontFamily={fontFamily}
        fontScale={appFontScale}
        onChangeTheme={onChangeTheme}
        onToggleAccent={onToggleAccent}
        onChangeFontFamily={onChangeFontFamily}
        onChangeFontScale={onChangeFontScale}
        onOpenAnnouncement={onOpenAnnouncement}
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          setSelectedBook(null);
          setChosenChapter(null);
        }}
      />

      <StudentNameModal
        open={nameModalOpen}
        mode={nameModalMode}
        initialName={studentProfile?.displayName || cachedStudentName}
        brandName={siteSettings.brandName}
        pendingTestTitle={nameModalTestTitle}
        saving={nameModalSaving}
        error={nameModalError}
        onCancel={() => {
          pendingAfterNameRef.current = null;
          setNameModalOpen(false);
          setNameModalTestTitle(undefined);
        }}
        onSave={handleSaveStudentName}
      />
    </div>
  );
}
