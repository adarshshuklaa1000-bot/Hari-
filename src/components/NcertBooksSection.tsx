import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  List,
  Loader2,
  Maximize2,
  Minimize2,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { getAppCheckHeaders } from '../lib/firebase';
import { appendPortalTokenQuery, buildPortalSecurityHeaders } from '../lib/portalHeaders';

interface NcertCatalogBook {
  id: string;
  bookName: string;
  classNum: string;
  subject: string;
  hasCover: boolean;
  coverUrl?: string;
  chaptersCount: number;
}

interface NcertCatalogResponse {
  sourceUrl: string;
  totalBooks: number;
  totalChapters: number;
  totalSubjects?: number;
  classes: string[];
  subjects: string[];
  books: NcertCatalogBook[];
}

interface NcertChapterDetail {
  index: number;
  name: string;
  directUrl: string;
  viewUrl: string;
  downloadUrl: string;
}

interface NcertBookDetail {
  id: string;
  bookName: string;
  classNum: string;
  subject: string;
  hasCover: boolean;
  coverUrl?: string;
  chaptersCount: number;
  chapters: NcertChapterDetail[];
}

function isLikelyMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) || window.innerWidth < 768;
}

function buildPdfFilename(book: NcertBookDetail, chapter: NcertChapterDetail): string {
  const raw = `NCERT_Class${book.classNum}_${book.bookName}_${chapter.name}`
    .replace(/[\r\n\t/\\:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 110);
  return `${raw || 'NCERT_Chapter'}.pdf`;
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 15_000);
}

function BookCoverImage({
  bookId,
  bookName,
  coverUrl,
  deviceId,
  className,
}: {
  bookId: string;
  bookName: string;
  coverUrl?: string;
  deviceId?: string;
  className?: string;
}) {
  const [stage, setStage] = useState<'direct' | 'proxy' | 'fallback'>(
    coverUrl ? 'direct' : 'proxy'
  );

  useEffect(() => {
    setStage(coverUrl ? 'direct' : 'proxy');
  }, [bookId, coverUrl]);

  if (stage === 'fallback') {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-4 text-center bg-gradient-to-br from-[#0700a8]/10 to-[#ff6d00]/10">
        <BookOpen className="h-10 w-10 text-[#0700a8] opacity-60" />
        <span className="text-xs font-bold text-slate-600 line-clamp-2">{bookName}</span>
      </div>
    );
  }

  const src =
    stage === 'direct' && coverUrl
      ? coverUrl
      : appendPortalTokenQuery(
          `/api/ncert/cover?bookId=${encodeURIComponent(bookId)}${deviceId ? `&deviceId=${encodeURIComponent(deviceId)}` : ''}`
        );

  return (
    <img
      src={src}
      alt={`${bookName} cover`}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setStage((prev) => (prev === 'direct' ? 'proxy' : 'fallback'))}
      className={className || 'w-full h-full object-cover'}
    />
  );
}

interface NcertBooksSectionProps {
  deviceId?: string;
  onRequireActivation?: () => void;
}

export default function NcertBooksSection({ deviceId = '', onRequireActivation }: NcertBooksSectionProps) {
  const [catalog, setCatalog] = useState<NcertCatalogResponse | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState('');

  // Cascading Finder State (Class -> Subject -> Book)
  const [selectedClass, setSelectedClass] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('');
  const [selectedBookId, setSelectedBookId] = useState('');
  const [finderHint, setFinderHint] = useState('');

  // Found Book Preview & PDF Reader State
  const [foundBook, setFoundBook] = useState<NcertBookDetail | null>(null);
  const [bookLoading, setBookLoading] = useState(false);
  const [bookError, setBookError] = useState('');

  const [readerOpen, setReaderOpen] = useState(false);
  const [activeChapterIdx, setActiveChapterIdx] = useState(0);
  const [viewerMode, setViewerMode] = useState<'direct' | 'mobile'>(() =>
    isLikelyMobileDevice() ? 'mobile' : 'direct'
  );
  const [iframeLoading, setIframeLoading] = useState(false);
  const [showChapterDrawer, setShowChapterDrawer] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [downloadingChapterIdx, setDownloadingChapterIdx] = useState<number | null>(null);
  const [downloadNotice, setDownloadNotice] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const bookCardRef = useRef<HTMLDivElement | null>(null);
  const readerRef = useRef<HTMLDivElement | null>(null);

  async function handleDownloadChapter(chapter: NcertChapterDetail) {
    if (!foundBook || downloadingChapterIdx !== null) return;
    const filename = buildPdfFilename(foundBook, chapter);
    setDownloadingChapterIdx(chapter.index);
    setDownloadNotice(null);

    try {
      // 1. Try direct browser fetch -> Blob -> same-page download (fastest, avoids server egress limits)
      try {
        const directRes = await fetch(chapter.directUrl, { mode: 'cors' });
        if (directRes.ok) {
          const blob = await directRes.blob();
          if (blob.size > 0) {
            triggerBlobDownload(blob.type.includes('pdf') ? blob : new Blob([blob], { type: 'application/pdf' }), filename);
            setDownloadNotice({ type: 'ok', text: `Downloaded: ${chapter.name}` });
            return;
          }
        }
      } catch {
        // CORS blocked direct blob fetch; fall through to same-origin download endpoint
      }

      // 2. Try same-origin protected attachment stream -> Blob -> same-page download
      const appCheckHeaders = await getAppCheckHeaders();
      const protectedDownloadUrl = appendPortalTokenQuery(
        `${chapter.downloadUrl}${deviceId ? `&deviceId=${encodeURIComponent(deviceId)}` : ''}`
      );
      const proxyRes = await fetch(protectedDownloadUrl, {
        headers: buildPortalSecurityHeaders(deviceId, appCheckHeaders),
      });
      if (proxyRes.status === 403) {
        const errBody = (await proxyRes.json().catch(() => ({}))) as { code?: string };
        if (errBody.code === 'KEY_REQUIRED' || errBody.code === 'DEVICE_BLOCKED') {
          onRequireActivation?.();
          return;
        }
      }
      if (proxyRes.ok) {
        const blob = await proxyRes.blob();
        if (blob.size > 0) {
          triggerBlobDownload(new Blob([blob], { type: 'application/pdf' }), filename);
          setDownloadNotice({ type: 'ok', text: `Downloaded: ${chapter.name}` });
          return;
        }
      }

      // 3. Same-origin hidden download fallback (keeps user on the exact same page)
      const a = document.createElement('a');
      a.href = protectedDownloadUrl;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setDownloadNotice({ type: 'ok', text: `Download started: ${chapter.name}` });
    } catch {
      setDownloadNotice({
        type: 'error',
        text: 'Could not download automatically. Please retry in a moment.',
      });
    } finally {
      setDownloadingChapterIdx(null);
    }
  }

  useEffect(() => {
    let active = true;
    setCatalogLoading(true);
    setCatalogError('');
    void (async () => {
      try {
        const appCheckHeaders = await getAppCheckHeaders();
        const url = `/api/ncert/catalog${deviceId ? `?deviceId=${encodeURIComponent(deviceId)}` : ''}`;
        const res = await fetch(url, {
          headers: buildPortalSecurityHeaders(deviceId, appCheckHeaders),
        });
        if (res.status === 403) {
          const errBody = (await res.json().catch(() => ({}))) as { code?: string };
          if (errBody.code === 'KEY_REQUIRED' || errBody.code === 'DEVICE_BLOCKED') {
            if (active) onRequireActivation?.();
            return;
          }
        }
        if (!res.ok) throw new Error('Unable to load NCERT textbook library.');
        const data = (await res.json()) as NcertCatalogResponse;
        if (active) setCatalog(data);
      } catch (err) {
        if (active) setCatalogError(err instanceof Error ? err.message : 'Failed to load books.');
      } finally {
        if (active) setCatalogLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [deviceId, onRequireActivation]);

  // Subjects available for the selected Class
  const subjectOptions = useMemo(() => {
    if (!catalog || !selectedClass) return [];
    const set = new Set<string>();
    for (const book of catalog.books) {
      if (book.classNum === selectedClass) {
        set.add(book.subject);
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [catalog, selectedClass]);

  // Books available for the selected Class + Subject
  const bookOptions = useMemo(() => {
    if (!catalog || !selectedClass || !selectedSubject) return [];
    return catalog.books
      .filter((b) => b.classNum === selectedClass && b.subject === selectedSubject)
      .sort((a, b) => a.bookName.localeCompare(b.bookName));
  }, [catalog, selectedClass, selectedSubject]);

  // Reset dependent dropdowns on change
  function handleClassChange(nextClass: string) {
    setSelectedClass(nextClass);
    setSelectedSubject('');
    setSelectedBookId('');
    setFinderHint('');
  }

  function handleSubjectChange(nextSubject: string) {
    setSelectedSubject(nextSubject);
    setSelectedBookId('');
    setFinderHint('');
  }

  function handleReset() {
    setSelectedClass('');
    setSelectedSubject('');
    setSelectedBookId('');
    setFinderHint('');
    setFoundBook(null);
    setBookError('');
    setReaderOpen(false);
    setIsFullscreen(false);
    setShowChapterDrawer(false);
  }

  async function handleFindBook(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!selectedClass) {
      setFinderHint('Please select a Class first.');
      return;
    }
    if (!selectedSubject) {
      setFinderHint('Please select a Subject.');
      return;
    }
    if (!selectedBookId) {
      setFinderHint('Please select a Book.');
      return;
    }
    setFinderHint('');
    setBookLoading(true);
    setBookError('');
    setReaderOpen(false);
    setActiveChapterIdx(0);
    try {
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch(
        `/api/ncert/books/${encodeURIComponent(selectedBookId)}${deviceId ? `?deviceId=${encodeURIComponent(deviceId)}` : ''}`,
        {
          headers: buildPortalSecurityHeaders(deviceId, appCheckHeaders),
        }
      );
      if (res.status === 403) {
        const errBody = (await res.json().catch(() => ({}))) as { code?: string };
        if (errBody.code === 'KEY_REQUIRED' || errBody.code === 'DEVICE_BLOCKED') {
          onRequireActivation?.();
          return;
        }
      }
      if (!res.ok) throw new Error('Book chapters could not be loaded.');
      const detail = (await res.json()) as NcertBookDetail;
      setFoundBook(detail);
      setTimeout(() => {
        bookCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } catch (err) {
      setBookError(err instanceof Error ? err.message : 'Unable to load selected book.');
    } finally {
      setBookLoading(false);
    }
  }

  function openChapterReader(chapterIdx: number) {
    setActiveChapterIdx(chapterIdx);
    setReaderOpen(true);
    setShowChapterDrawer(false);
    setIframeLoading(true);
    setTimeout(() => {
      readerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  }

  const activeChapter = foundBook?.chapters[activeChapterIdx] || null;
  const activePdfDirectUrl = activeChapter?.directUrl || '';
  const viewerIframeSrc = useMemo(() => {
    if (!activePdfDirectUrl) return '';
    if (viewerMode === 'mobile') {
      return `https://docs.google.com/gview?embedded=true&url=${encodeURIComponent(activePdfDirectUrl)}`;
    }
    return activePdfDirectUrl;
  }, [activePdfDirectUrl, viewerMode]);

  useEffect(() => {
    if (!readerOpen || !viewerIframeSrc) return;
    setIframeLoading(true);
    const timer = setTimeout(() => setIframeLoading(false), 3500);
    return () => clearTimeout(timer);
  }, [readerOpen, viewerIframeSrc]);

  const totalBooks = catalog?.totalBooks ?? 0;
  const totalPdfs = catalog?.totalChapters ?? 0;
  const totalClasses = catalog?.classes.length ?? 12;
  const totalSubjects = catalog?.totalSubjects ?? catalog?.subjects.length ?? 0;

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      {/* HERO BANNER — Exact Deep Royal Blue Style + Real Live Counts */}
      <div className="rounded-[24px] bg-gradient-to-br from-[#04008c] via-[#0700b0] to-[#0a00c8] text-white px-5 py-7 sm:px-8 sm:py-9 shadow-xl text-center space-y-4">
        <div className="mx-auto h-14 w-14 sm:h-16 sm:w-16 rounded-2xl bg-white/15 border border-white/15 flex items-center justify-center shadow-inner">
          <BookOpen className="h-7 w-7 sm:h-8 sm:w-8 text-white" strokeWidth={2.2} />
        </div>

        <div className="space-y-1.5">
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
            NCERT Digital Library
          </h2>
          <p className="text-sm sm:text-base text-white/85 font-medium">
            Access free NCERT textbooks for Classes 1 &ndash; 12
          </p>
        </div>

        {/* Real Totals Row inside Banner */}
        <div className="pt-2 grid grid-cols-2 sm:grid-cols-4 gap-2.5 max-w-2xl mx-auto">
          <div className="rounded-xl bg-white/12 border border-white/15 px-3 py-2.5">
            <p className="text-lg sm:text-xl font-extrabold font-mono-tabular leading-tight">
              {catalogLoading ? '...' : totalClasses}
            </p>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-white/80">
              Classes
            </p>
          </div>
          <div className="rounded-xl bg-white/12 border border-white/15 px-3 py-2.5">
            <p className="text-lg sm:text-xl font-extrabold font-mono-tabular leading-tight">
              {catalogLoading ? '...' : totalSubjects}
            </p>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-white/80">
              Subjects
            </p>
          </div>
          <div className="rounded-xl bg-white/12 border border-white/15 px-3 py-2.5">
            <p className="text-lg sm:text-xl font-extrabold font-mono-tabular leading-tight">
              {catalogLoading ? '...' : totalBooks.toLocaleString()}
            </p>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-white/80">
              Total Books
            </p>
          </div>
          <div className="rounded-xl bg-white/12 border border-white/15 px-3 py-2.5">
            <p className="text-lg sm:text-xl font-extrabold font-mono-tabular leading-tight">
              {catalogLoading ? '...' : totalPdfs.toLocaleString()}
            </p>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-white/80">
              Total PDFs
            </p>
          </div>
        </div>
      </div>

      {/* FIND YOUR BOOK CARD — Exact Cascading Dropdown Flow */}
      <form
        onSubmit={handleFindBook}
        className="rounded-[24px] bg-white border border-slate-200 shadow-lg p-5 sm:p-7 space-y-5 text-slate-900"
      >
        <div className="space-y-1">
          <h3 className="font-display text-xl sm:text-2xl font-extrabold text-[#0700a8]">
            Find Your Book
          </h3>
          <p className="text-sm text-slate-500">
            Select Class &rarr; Subject &rarr; Book to find your NCERT textbook
          </p>
        </div>

        {catalogError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs sm:text-sm font-semibold text-rose-700">
            {catalogError}
          </div>
        )}

        <div className="space-y-4">
          {/* SELECT CLASS */}
          <div className="space-y-1.5">
            <label
              htmlFor="ncert-class-select"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600"
            >
              Select Class
            </label>
            <div className="relative">
              <select
                id="ncert-class-select"
                value={selectedClass}
                onChange={(e) => handleClassChange(e.target.value)}
                disabled={catalogLoading || !catalog}
                className="w-full appearance-none rounded-xl border border-slate-300 bg-white px-4 py-3.5 pr-10 text-sm sm:text-base font-medium text-slate-900 focus:border-[#0700a8] focus:ring-2 focus:ring-[#0700a8]/15 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400"
              >
                <option value="">Choose Class</option>
                {(catalog?.classes || []).map((cls) => (
                  <option key={cls} value={cls}>
                    Class {cls}
                  </option>
                ))}
              </select>
              <ChevronDown className="h-4 w-4 text-slate-500 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
            </div>
          </div>

          {/* SELECT SUBJECT */}
          <div className="space-y-1.5">
            <label
              htmlFor="ncert-subject-select"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600"
            >
              Select Subject
            </label>
            <div className="relative">
              <select
                id="ncert-subject-select"
                value={selectedSubject}
                onChange={(e) => handleSubjectChange(e.target.value)}
                disabled={!selectedClass || subjectOptions.length === 0}
                className="w-full appearance-none rounded-xl border border-slate-300 bg-white px-4 py-3.5 pr-10 text-sm sm:text-base font-medium text-slate-900 focus:border-[#0700a8] focus:ring-2 focus:ring-[#0700a8]/15 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400 disabled:border-slate-200"
              >
                <option value="">Choose Subject</option>
                {subjectOptions.map((subj) => (
                  <option key={subj} value={subj}>
                    {subj}
                  </option>
                ))}
              </select>
              <ChevronDown className="h-4 w-4 text-slate-400 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
            </div>
          </div>

          {/* SELECT BOOK */}
          <div className="space-y-1.5">
            <label
              htmlFor="ncert-book-select"
              className="block text-xs font-bold uppercase tracking-wider text-slate-600"
            >
              Select Book
            </label>
            <div className="relative">
              <select
                id="ncert-book-select"
                value={selectedBookId}
                onChange={(e) => {
                  setSelectedBookId(e.target.value);
                  setFinderHint('');
                }}
                disabled={!selectedSubject || bookOptions.length === 0}
                className="w-full appearance-none rounded-xl border border-slate-300 bg-white px-4 py-3.5 pr-10 text-sm sm:text-base font-medium text-slate-900 focus:border-[#0700a8] focus:ring-2 focus:ring-[#0700a8]/15 focus:outline-none disabled:bg-slate-100 disabled:text-slate-400 disabled:border-slate-200"
              >
                <option value="">Choose Book</option>
                {bookOptions.map((book) => (
                  <option key={book.id} value={book.id}>
                    {book.bookName} ({book.chaptersCount} PDFs)
                  </option>
                ))}
              </select>
              <ChevronDown className="h-4 w-4 text-slate-400 pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
            </div>
          </div>
        </div>

        {finderHint && (
          <p className="text-xs sm:text-sm font-semibold text-[#d85400]">{finderHint}</p>
        )}

        {/* Find Book + Reset Buttons */}
        <div className="grid grid-cols-2 gap-3 pt-1">
          <button
            type="submit"
            disabled={bookLoading || catalogLoading}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#05009e] hover:bg-[#0800c0] active:scale-[0.99] text-white font-bold text-sm sm:text-base py-3.5 px-4 shadow-md transition-all disabled:opacity-60"
          >
            {bookLoading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Search className="h-4 w-4" />
            )}
            Find Book
          </button>

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#ff6d00] hover:bg-[#e66200] active:scale-[0.99] text-white font-bold text-sm sm:text-base py-3.5 px-4 shadow-md transition-all"
          >
            <RotateCcw className="h-4 w-4" />
            Reset
          </button>
        </div>
      </form>

      {bookError && (
        <div className="rounded-2xl border border-rose-300 bg-rose-50 p-4 text-sm font-semibold text-rose-700">
          {bookError}
        </div>
      )}

      {/* FOUND BOOK DISPLAY (Cover + Chapter PDF List) */}
      {foundBook && !readerOpen && (
        <div
          ref={bookCardRef}
          className="rounded-[24px] bg-white border border-slate-200 shadow-lg overflow-hidden text-slate-900"
        >
          {/* Book Header Banner with Real Cover */}
          <div className="p-5 sm:p-6 bg-gradient-to-r from-[#04008c] to-[#0a00c8] text-white flex flex-col sm:flex-row gap-5 items-center sm:items-start">
            <div className="w-32 sm:w-36 aspect-[3/4] rounded-xl overflow-hidden bg-white shadow-xl border-2 border-white/25 shrink-0">
              <BookCoverImage
                bookId={foundBook.id}
                bookName={foundBook.bookName}
                coverUrl={foundBook.coverUrl}
                deviceId={deviceId}
                className="w-full h-full object-cover"
              />
            </div>

            <div className="flex-1 text-center sm:text-left space-y-2.5">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <span className="rounded-lg bg-white/15 border border-white/20 px-2.5 py-1 text-xs font-bold">
                  Class {foundBook.classNum}
                </span>
                <span className="rounded-lg bg-[#ff6d00] px-2.5 py-1 text-xs font-bold text-white">
                  {foundBook.subject}
                </span>
                <span className="rounded-lg bg-white/15 border border-white/20 px-2.5 py-1 text-xs font-bold font-mono-tabular">
                  {foundBook.chaptersCount} PDFs
                </span>
              </div>

              <h3 className="font-display text-xl sm:text-2xl font-extrabold leading-snug">
                {foundBook.bookName}
              </h3>
              <p className="text-xs sm:text-sm text-white/80">
                Tap any chapter below to read directly inside the app or download the PDF.
              </p>

              <div className="pt-1 flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
                <button
                  type="button"
                  onClick={() => openChapterReader(0)}
                  className="inline-flex items-center gap-2 rounded-xl bg-white text-[#05009e] hover:bg-slate-100 px-4 py-2.5 text-sm font-bold shadow transition-colors"
                >
                  <BookOpen className="h-4 w-4" />
                  Read Chapter 1
                </button>
                {foundBook.chapters[0] && (
                  <button
                    type="button"
                    disabled={downloadingChapterIdx !== null}
                    onClick={() => handleDownloadChapter(foundBook.chapters[0])}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#ff6d00] hover:bg-[#e66200] text-white px-4 py-2.5 text-sm font-bold shadow transition-colors disabled:opacity-70"
                  >
                    {downloadingChapterIdx === 0 ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4" />
                    )}
                    {downloadingChapterIdx === 0 ? 'Downloading...' : 'Download Ch 1'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {downloadNotice && (
            <div
              className={`mx-4 mt-4 sm:mx-6 rounded-xl px-3.5 py-2.5 text-xs font-bold flex items-center justify-between gap-2 ${
                downloadNotice.type === 'ok'
                  ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border border-rose-200 text-rose-700'
              }`}
            >
              <span>{downloadNotice.text}</span>
              <button
                type="button"
                onClick={() => setDownloadNotice(null)}
                className="opacity-70 hover:opacity-100"
                aria-label="Dismiss"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* All Chapters List */}
          <div className="p-4 sm:p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-display text-sm sm:text-base font-extrabold text-[#0700a8] uppercase tracking-wider">
                All Chapters ({foundBook.chaptersCount})
              </h4>
            </div>

            <div className="divide-y divide-slate-200 border border-slate-200 rounded-2xl overflow-hidden">
              {foundBook.chapters.map((ch) => (
                <div
                  key={ch.index}
                  className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-3.5 py-3 bg-white hover:bg-slate-50 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => openChapterReader(ch.index)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left"
                  >
                    <span className="h-8 w-8 rounded-lg bg-[#05009e]/10 text-[#05009e] text-xs font-extrabold flex items-center justify-center shrink-0 font-mono-tabular">
                      {ch.index + 1}
                    </span>
                    <span className="text-sm font-semibold text-slate-800 truncate sm:whitespace-normal">
                      {ch.name}
                    </span>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openChapterReader(ch.index)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#05009e] hover:bg-[#0800c0] text-white px-3 py-1.5 text-xs font-bold transition-colors"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      Read
                    </button>
                    <button
                      type="button"
                      disabled={downloadingChapterIdx !== null}
                      onClick={() => handleDownloadChapter(ch)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#ff6d00] hover:bg-[#e66200] text-white px-3 py-1.5 text-xs font-bold transition-colors disabled:opacity-70"
                      title={`Download ${ch.name}`}
                    >
                      {downloadingChapterIdx === ch.index ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      {downloadingChapterIdx === ch.index ? '...' : 'PDF'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* IN-APP DIRECT PDF VIEWER (Zero 502 — Direct Browser + Mobile Reader) */}
      {foundBook && readerOpen && activeChapter && (
        <div
          ref={readerRef}
          className={
            isFullscreen
              ? 'fixed inset-0 z-50 bg-slate-950 p-2 sm:p-4 flex flex-col gap-2.5 overflow-hidden'
              : 'rounded-[24px] bg-white border border-slate-200 shadow-xl overflow-hidden text-slate-900'
          }
        >
          {/* Reader Top Toolbar */}
          <div className="bg-gradient-to-r from-[#04008c] to-[#0a00c8] text-white px-3 py-3 sm:px-4 flex flex-wrap items-center justify-between gap-2.5 rounded-t-[20px]">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setReaderOpen(false);
                  setIsFullscreen(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 px-3 py-2 text-xs font-bold shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
              <button
                type="button"
                onClick={() => setShowChapterDrawer((v) => !v)}
                className="lg:hidden inline-flex items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 px-3 py-2 text-xs font-bold shrink-0"
              >
                <List className="h-3.5 w-3.5" />
                Chapters
              </button>
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-white/75 truncate">
                  Class {foundBook.classNum} &middot; {foundBook.bookName}
                </p>
                <h4 className="text-xs sm:text-sm font-bold truncate">{activeChapter.name}</h4>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <div className="inline-flex rounded-lg bg-white/15 p-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setViewerMode('direct')}
                  className={`px-2.5 py-1.5 rounded-md transition-colors ${
                    viewerMode === 'direct' ? 'bg-white text-[#05009e]' : 'text-white/85'
                  }`}
                >
                  Direct PDF
                </button>
                <button
                  type="button"
                  onClick={() => setViewerMode('mobile')}
                  className={`px-2.5 py-1.5 rounded-md transition-colors ${
                    viewerMode === 'mobile' ? 'bg-white text-[#05009e]' : 'text-white/85'
                  }`}
                >
                  Mobile View
                </button>
              </div>
              <button
                type="button"
                disabled={downloadingChapterIdx !== null}
                onClick={() => handleDownloadChapter(activeChapter)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#ff6d00] hover:bg-[#e66200] text-white px-3 py-2 text-xs font-bold disabled:opacity-70"
              >
                {downloadingChapterIdx === activeChapter.index ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                {downloadingChapterIdx === activeChapter.index ? 'Downloading...' : 'Download'}
              </button>
              <button
                type="button"
                onClick={() => setIsFullscreen((v) => !v)}
                className="inline-flex items-center justify-center rounded-lg bg-white/15 hover:bg-white/25 p-2 text-white"
                title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
              >
                {isFullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          {/* Body: Chapters Sidebar + Live PDF Iframe */}
          <div className={`grid grid-cols-1 lg:grid-cols-12 ${isFullscreen ? 'flex-1 min-h-0 bg-white rounded-b-[20px] overflow-hidden' : ''}`}>
            <aside
              className={`${
                showChapterDrawer ? 'block' : 'hidden'
              } lg:block lg:col-span-3 border-b lg:border-b-0 lg:border-r border-slate-200 bg-slate-50 p-3 overflow-y-auto ${
                isFullscreen ? 'max-h-full' : 'max-h-60 lg:max-h-[76vh]'
              }`}
            >
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#0700a8]">
                  Chapters ({foundBook.chaptersCount})
                </span>
                <button
                  type="button"
                  onClick={() => setShowChapterDrawer(false)}
                  className="lg:hidden p-1 text-slate-500"
                  aria-label="Close chapters"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-1.5">
                {foundBook.chapters.map((ch) => {
                  const active = ch.index === activeChapterIdx;
                  return (
                    <div
                      key={ch.index}
                      className={`flex items-center gap-1.5 rounded-xl border p-2 transition-colors ${
                        active
                          ? 'bg-[#05009e] text-white border-[#05009e]'
                          : 'bg-white text-slate-800 border-slate-200 hover:border-[#05009e]/40'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveChapterIdx(ch.index);
                          setShowChapterDrawer(false);
                        }}
                        className="flex-1 min-w-0 flex items-center gap-2 text-left"
                      >
                        <span
                          className={`h-6 w-6 rounded-md text-[11px] font-bold flex items-center justify-center shrink-0 font-mono-tabular ${
                            active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {ch.index + 1}
                        </span>
                        <span className="text-xs font-semibold line-clamp-2 leading-snug">
                          {ch.name}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={downloadingChapterIdx !== null}
                        onClick={() => handleDownloadChapter(ch)}
                        className={`p-1.5 rounded-md shrink-0 disabled:opacity-60 ${
                          active ? 'hover:bg-white/20 text-white' : 'hover:bg-orange-50 text-[#ff6d00]'
                        }`}
                        title={`Download ${ch.name}`}
                      >
                        {downloadingChapterIdx === ch.index ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Download className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </aside>

            <div className={`lg:col-span-9 flex flex-col bg-slate-100 relative ${isFullscreen ? 'min-h-0 flex-1' : 'h-[76vh]'}`}>
              {/* Quick Prev/Next Bar */}
              <div className="bg-white border-b border-slate-200 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  disabled={activeChapterIdx <= 0}
                  onClick={() => setActiveChapterIdx((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-bold text-slate-700 disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Prev Ch
                </button>
                <span className="text-[11px] font-bold text-slate-500 font-mono-tabular">
                  Chapter {activeChapterIdx + 1} / {foundBook.chaptersCount}
                </span>
                <button
                  type="button"
                  disabled={activeChapterIdx >= foundBook.chaptersCount - 1}
                  onClick={() =>
                    setActiveChapterIdx((i) => Math.min(foundBook.chaptersCount - 1, i + 1))
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-bold text-slate-700 disabled:opacity-40"
                >
                  Next Ch
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="relative flex-1 min-h-0 bg-white">
                {iframeLoading && (
                  <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-white/90 text-center p-4 pointer-events-none">
                    <Loader2 className="h-7 w-7 animate-spin text-[#05009e]" />
                    <p className="text-sm font-bold text-slate-800">Loading PDF...</p>
                    <p className="text-xs text-slate-500">{activeChapter.name}</p>
                  </div>
                )}
                <iframe
                  key={`${viewerMode}:${activeChapter.directUrl}`}
                  src={viewerIframeSrc}
                  title={`${foundBook.bookName} - ${activeChapter.name}`}
                  onLoad={() => setIframeLoading(false)}
                  allow="fullscreen"
                  className="w-full h-full border-0 bg-white"
                />
              </div>

              {downloadNotice && (
                <div
                  className={`px-3 py-2 text-xs font-bold flex items-center justify-between gap-2 border-t ${
                    downloadNotice.type === 'ok'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-rose-50 border-rose-200 text-rose-700'
                  }`}
                >
                  <span>{downloadNotice.text}</span>
                  <button
                    type="button"
                    onClick={() => setDownloadNotice(null)}
                    className="opacity-70 hover:opacity-100"
                    aria-label="Dismiss"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              <div className="bg-slate-50 border-t border-slate-200 px-3 py-2 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Blank screen on phone? Switch to <strong>Mobile View</strong> or tap <strong>Download</strong>.
                </span>
                <button
                  type="button"
                  disabled={downloadingChapterIdx !== null}
                  onClick={() => handleDownloadChapter(activeChapter)}
                  className="font-bold text-[#05009e] underline disabled:opacity-60"
                >
                  {downloadingChapterIdx === activeChapter.index ? 'Downloading PDF...' : 'Download PDF Here'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
