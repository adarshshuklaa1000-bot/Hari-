import { useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Eye,
  EyeOff,
  FileCode2,
  FileJson,
  Loader2,
  Plus,
  Save,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  CustomBookChapter,
  CustomBookQuestion,
  CustomBookRecord,
} from '../types/raavankingx';

export interface CatalogBookSummary {
  id: string;
  name: string;
  subject: string;
  chapters: number;
  questions: number;
  isCustom?: boolean;
}

export interface HtmlMockImportPayload {
  bookId?: string;
  name: string;
  subject: string;
  description?: string;
  chapterTitle?: string;
  durationMinutes?: number;
  marksPerQuestion?: number;
  negativeMark?: number;
  enabled?: boolean;
  htmlContent: string;
}

interface AdminContentTabProps {
  customBooks: CustomBookRecord[];
  catalogBooks: CatalogBookSummary[];
  hiddenBookIds: string[];
  loadingBooks: boolean;
  saving: boolean;
  onRefreshBooks: () => Promise<void>;
  onSaveCustomBook: (book: CustomBookRecord) => Promise<void>;
  onImportHtmlMock: (
    payload: HtmlMockImportPayload
  ) => Promise<{ mode: 'parsed_mcq' | 'standalone_html'; parsedCount: number; book: CustomBookRecord }>;
  onDeleteCustomBook: (bookId: string) => Promise<void>;
  onUpdateHiddenBooks: (nextHiddenIds: string[]) => Promise<void>;
}

function emptyChapter(idx: number): CustomBookChapter {
  return {
    chapterId: `ch_${Date.now()}_${idx}`,
    title: `Chapter ${idx}`,
    summary: '',
    keyPoints: [],
    practiceNote: '',
  };
}

function emptyQuestion(chapterId: string, idx: number): CustomBookQuestion {
  return {
    id: `q_${Date.now()}_${idx}`,
    chapterId,
    question: { en: '', hi: '' },
    options: { en: ['', '', '', ''], hi: ['', '', '', ''] },
    answer: 0,
    explanation: { en: '', hi: '' },
  };
}

export function AdminContentTab({
  customBooks,
  catalogBooks,
  hiddenBookIds,
  loadingBooks,
  saving,
  onRefreshBooks,
  onSaveCustomBook,
  onImportHtmlMock,
  onDeleteCustomBook,
  onUpdateHiddenBooks,
}: AdminContentTabProps) {
  const [editingBook, setEditingBook] = useState<CustomBookRecord | null>(null);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [bulkJsonOpen, setBulkJsonOpen] = useState(false);
  const [bulkJsonText, setBulkJsonText] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);

  // HTML Mock File Uploader state
  const htmlFileInputRef = useRef<HTMLInputElement | null>(null);
  const [htmlFileName, setHtmlFileName] = useState('');
  const [htmlFileSize, setHtmlFileSize] = useState(0);
  const [htmlRawContent, setHtmlRawContent] = useState('');
  const [htmlMockName, setHtmlMockName] = useState('');
  const [htmlMockSubject, setHtmlMockSubject] = useState('Full Mock Tests');
  const [htmlTargetBookId, setHtmlTargetBookId] = useState('');
  const [htmlDurationMins, setHtmlDurationMins] = useState(60);
  const [htmlMarks, setHtmlMarks] = useState(2);
  const [htmlNegMark, setHtmlNegMark] = useState(0.5);
  const [htmlEnabled, setHtmlEnabled] = useState(true);
  const [importingHtml, setImportingHtml] = useState(false);

  function startNewBook() {
    const ch = emptyChapter(1);
    setEditingBook({
      id: `book_${Date.now().toString(36)}`,
      name: '',
      subject: 'GK / GS',
      description: '',
      coverImageUrl: '',
      durationMinutes: 20,
      marksPerQuestion: 2,
      negativeMark: 0.5,
      enabled: true,
      chapters: [ch],
      questions: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    setLocalError(null);
    setLocalNotice(null);
  }

  function handleImportBulkJson() {
    if (!editingBook) return;
    setLocalError(null);
    try {
      const parsed = JSON.parse(bulkJsonText) as unknown;
      if (!Array.isArray(parsed) || parsed.length === 0) {
        setLocalError('Paste a valid non-empty JSON array of question objects.');
        return;
      }
      const fallbackChap = editingBook.chapters[0]?.chapterId || 'ch_1';
      const imported: CustomBookQuestion[] = parsed.slice(0, 200).map((item, idx) => {
        const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
        const qText =
          typeof obj.question === 'string'
            ? obj.question
            : typeof (obj.question as { en?: string } | undefined)?.en === 'string'
              ? String((obj.question as { en?: string }).en)
              : `Imported Question ${idx + 1}`;
        const qHi =
          typeof (obj.question as { hi?: string } | undefined)?.hi === 'string'
            ? String((obj.question as { hi?: string }).hi)
            : qText;
        const rawOpts = Array.isArray(obj.options)
          ? obj.options.map((o) => String(o))
          : Array.isArray((obj.options as { en?: unknown[] } | undefined)?.en)
            ? ((obj.options as { en: unknown[] }).en || []).map((o) => String(o))
            : ['Option A', 'Option B', 'Option C', 'Option D'];
        while (rawOpts.length < 4) rawOpts.push(`Option ${rawOpts.length + 1}`);
        const ans = Math.max(0, Math.min(rawOpts.length - 1, Number(obj.answer ?? 0) || 0));
        const expEn =
          typeof obj.explanation === 'string'
            ? obj.explanation
            : typeof (obj.explanation as { en?: string } | undefined)?.en === 'string'
              ? String((obj.explanation as { en?: string }).en)
              : '';
        return {
          id: `imp_${Date.now()}_${idx}`,
          chapterId: typeof obj.chapterId === 'string' && obj.chapterId ? obj.chapterId : fallbackChap,
          question: { en: qText, hi: qHi },
          options: { en: rawOpts.slice(0, 4), hi: rawOpts.slice(0, 4) },
          answer: ans,
          explanation: { en: expEn, hi: expEn },
        };
      });
      setEditingBook({
        ...editingBook,
        questions: [...editingBook.questions, ...imported],
      });
      setBulkJsonText('');
      setBulkJsonOpen(false);
      setLocalNotice(`Imported ${imported.length} questions into "${editingBook.name || 'New Book'}".`);
    } catch {
      setLocalError('Invalid JSON syntax. Expecting an array of question objects.');
    }
  }

  async function handleSelectHtmlFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setLocalError(null);
    if (file.size > 12 * 1024 * 1024) {
      setLocalError('HTML file must be under 12 MB.');
      e.target.value = '';
      return;
    }
    try {
      const text = await file.text();
      if (!text.trim()) {
        setLocalError('Selected HTML file is empty.');
        return;
      }
      setHtmlFileName(file.name);
      setHtmlFileSize(file.size);
      setHtmlRawContent(text);
      if (!htmlMockName.trim()) {
        const cleanTitle = file.name.replace(/\.(html?|txt)$/i, '').replace(/[_-]+/g, ' ').trim();
        setHtmlMockName(cleanTitle);
      }
    } catch {
      setLocalError('Could not read the selected HTML file.');
    }
  }

  async function handleSubmitHtmlMock(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    setLocalNotice(null);
    if (!htmlRawContent.trim()) {
      setLocalError('Please choose an HTML (.html / .htm) mock test file first.');
      return;
    }
    const cleanName = htmlMockName.trim();
    if (!cleanName && !htmlTargetBookId) {
      setLocalError('Please enter a Mock Test Name.');
      return;
    }
    setImportingHtml(true);
    try {
      const selectedTarget = customBooks.find((b) => b.id === htmlTargetBookId);
      const res = await onImportHtmlMock({
        ...(htmlTargetBookId ? { bookId: htmlTargetBookId } : {}),
        name: selectedTarget ? selectedTarget.name : cleanName,
        chapterTitle: cleanName || htmlFileName.replace(/\.(html?|txt)$/i, ''),
        subject: selectedTarget ? selectedTarget.subject : htmlMockSubject,
        durationMinutes: htmlDurationMins,
        marksPerQuestion: htmlMarks,
        negativeMark: htmlNegMark,
        enabled: htmlEnabled,
        htmlContent: htmlRawContent,
      });
      setLocalNotice(
        res.mode === 'parsed_mcq'
          ? `Uploaded & published "${cleanName || res.book.name}" live with ${res.parsedCount} extracted MCQ questions!`
          : `Uploaded & published "${cleanName || res.book.name}" as an Interactive HTML Mock Test!`
      );
      setHtmlFileName('');
      setHtmlFileSize(0);
      setHtmlRawContent('');
      setHtmlMockName('');
      if (htmlFileInputRef.current) htmlFileInputRef.current.value = '';
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to upload HTML mock test.');
    } finally {
      setImportingHtml(false);
    }
  }

  async function handleSaveForm(e: React.FormEvent) {
    e.preventDefault();
    if (!editingBook) return;
    if (!editingBook.name.trim()) {
      setLocalError('Book / Mock Series name is required.');
      return;
    }
    setLocalError(null);
    await onSaveCustomBook({
      ...editingBook,
      updatedAt: new Date().toISOString(),
    });
    setEditingBook(null);
  }

  const hiddenSet = new Set(hiddenBookIds);
  const filteredCatalog = catalogBooks.filter((b) => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return true;
    return `${b.name} ${b.subject} ${b.id}`.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      {localNotice && (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-200 flex items-center justify-between">
          <span>{localNotice}</span>
          <button type="button" onClick={() => setLocalNotice(null)} className="font-bold underline">
            Dismiss
          </button>
        </div>
      )}
      {localError && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between">
          <span>{localError}</span>
          <button type="button" onClick={() => setLocalError(null)} className="font-bold underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Custom Books & Mock Builder */}
      <div className="rounded-[24px] border rkx-card p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg sm:text-xl font-bold rkx-text-primary flex items-center gap-2">
              <BookOpen className="h-5 w-5 rkx-text-accent" />
              Custom Books, Study Notes &amp; Mock Test Builder
            </h2>
            <p className="text-xs rkx-text-muted mt-0.5">
              Publish custom MCQ mock sets and study notes directly to all active visitors in real time.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void onRefreshBooks()}
              disabled={loadingBooks}
              className="rounded-xl border rkx-border rkx-surface-2 px-3.5 py-2 text-xs font-semibold rkx-text-primary whitespace-nowrap shrink-0"
            >
              {loadingBooks ? 'Refreshing...' : 'Refresh Catalog'}
            </button>
            <button
              type="button"
              onClick={startNewBook}
              className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-primary px-4 py-2 text-xs font-bold whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Create Custom Book / Mock
            </button>
          </div>
        </div>

        {/* Upload HTML Mock Test File (.html) with Custom Name */}
        <form
          onSubmit={handleSubmitHtmlMock}
          className="rounded-2xl border border-amber-500/35 bg-amber-500/[0.06] p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold rkx-text-primary flex items-center gap-2">
                <FileCode2 className="h-4 w-4 rkx-text-brand-accent" />
                Upload HTML Mock Test File (.html)
              </h3>
              <p className="text-[11px] rkx-text-muted mt-0.5">
                Pick any .html mock test file, type your Mock Test Name, and publish live instantly to Full Mock Tests.
              </p>
            </div>
            {htmlFileName && (
              <span className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 font-mono-tabular text-[11px] font-bold text-emerald-600 dark:text-emerald-300">
                {htmlFileName} ({(htmlFileSize / 1024).toFixed(1)} KB)
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] rkx-text-muted mb-1">1. Choose HTML File</label>
              <input
                ref={htmlFileInputRef}
                type="file"
                accept=".html,.htm,text/html"
                onChange={handleSelectHtmlFile}
                className="block w-full rounded-xl border rkx-border rkx-card-flat px-3 py-2 text-xs rkx-text-primary file:mr-2.5 file:rounded-lg file:border-0 file:bg-cyan-500/15 file:px-2.5 file:py-1 file:text-[11px] file:font-bold file:text-cyan-600 dark:file:text-cyan-300"
              />
            </div>

            <div>
              <label className="block text-[11px] rkx-text-muted mb-1">
                2. {htmlTargetBookId ? 'Chapter / Paper Name' : 'Mock Test Name (Displayed Live)'}
              </label>
              <input
                type="text"
                value={htmlMockName}
                onChange={(e) => setHtmlMockName(e.target.value)}
                placeholder="e.g. SSC CGL Tier-1 Special Mock 01"
                className="w-full rounded-xl border rkx-border rkx-card-flat px-3.5 py-2.5 text-xs rkx-text-primary"
              />
            </div>

            <div>
              <label className="block text-[11px] rkx-text-muted mb-1">3. Category / Subject</label>
              <select
                value={htmlMockSubject}
                disabled={Boolean(htmlTargetBookId)}
                onChange={(e) => setHtmlMockSubject(e.target.value)}
                className="w-full rounded-xl border rkx-border rkx-card-flat px-3 py-2.5 text-xs rkx-text-primary disabled:opacity-60"
              >
                <option value="Full Mock Tests">Full Mock Tests</option>
                <option value="Maths">Maths</option>
                <option value="Reasoning">Reasoning</option>
                <option value="English & Vocab">English &amp; Vocab</option>
                <option value="GK / GS">GK / GS</option>
                <option value="Science">Science</option>
                <option value="Current Affairs">Current Affairs</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] rkx-text-muted mb-1">Publish Destination</label>
              <select
                value={htmlTargetBookId}
                onChange={(e) => setHtmlTargetBookId(e.target.value)}
                className="w-full rounded-xl border rkx-border rkx-card-flat px-3 py-2.5 text-xs rkx-text-primary"
              >
                <option value="">Create New Mock Test</option>
                {customBooks.map((bk) => (
                  <option key={bk.id} value={bk.id}>
                    Add to: {bk.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="grid grid-cols-3 gap-2.5 max-w-sm">
              <div>
                <label className="block text-[10px] rkx-text-muted mb-1">Timer (Min)</label>
                <input
                  type="number"
                  min={5}
                  max={240}
                  value={htmlDurationMins}
                  onChange={(e) => setHtmlDurationMins(Math.max(5, Number(e.target.value) || 60))}
                  className="w-full rounded-xl border rkx-border rkx-card-flat px-3 py-2 font-mono-tabular text-xs rkx-text-primary"
                />
              </div>
              <div>
                <label className="block text-[10px] rkx-text-muted mb-1">+Marks</label>
                <input
                  type="number"
                  step="0.5"
                  min={0.5}
                  value={htmlMarks}
                  onChange={(e) => setHtmlMarks(Number(e.target.value) || 2)}
                  className="w-full rounded-xl border rkx-border rkx-card-flat px-3 py-2 font-mono-tabular text-xs rkx-text-primary"
                />
              </div>
              <div>
                <label className="block text-[10px] rkx-text-muted mb-1">-Negative</label>
                <input
                  type="number"
                  step="0.25"
                  min={0}
                  value={htmlNegMark}
                  onChange={(e) => setHtmlNegMark(Math.max(0, Number(e.target.value) || 0))}
                  className="w-full rounded-xl border rkx-border rkx-card-flat px-3 py-2 font-mono-tabular text-xs rkx-text-primary"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 rounded-xl border rkx-border rkx-card-flat px-3 py-2 text-xs font-semibold rkx-text-primary">
                <input
                  type="checkbox"
                  checked={htmlEnabled}
                  onChange={(e) => setHtmlEnabled(e.target.checked)}
                  className="h-4 w-4 accent-cyan-500"
                />
                Published Live
              </label>
              <button
                type="submit"
                disabled={importingHtml || saving || !htmlRawContent}
                className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-primary px-4 py-2.5 text-xs font-extrabold disabled:opacity-50"
              >
                {importingHtml ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                {importingHtml ? 'Importing HTML...' : 'Upload & Publish HTML Mock'}
              </button>
            </div>
          </div>
        </form>

        {editingBook && (
          <form onSubmit={handleSaveForm} className="rounded-2xl border border-cyan-500/40 rkx-surface p-5 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-bold rkx-text-accent">
                Configure Custom Book ({editingBook.id})
              </h3>
              <button
                type="button"
                onClick={() => setEditingBook(null)}
                className="rounded-lg border rkx-border px-3 py-1 text-xs rkx-text-muted"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block text-xs rkx-text-muted mb-1">Book / Mock Title</label>
                <input
                  type="text"
                  required
                  value={editingBook.name}
                  onChange={(e) => setEditingBook({ ...editingBook, name: e.target.value })}
                  placeholder="e.g. SSC CGL 2026 Tier-1 Special Mock"
                  className="w-full rounded-xl border rkx-border rkx-card-flat px-3.5 py-2.5 text-xs rkx-text-primary"
                />
              </div>
              <div>
                <label className="block text-xs rkx-text-muted mb-1">Subject Category</label>
                <input
                  type="text"
                  value={editingBook.subject}
                  onChange={(e) => setEditingBook({ ...editingBook, subject: e.target.value })}
                  placeholder="Full Mock Tests / Maths / GK / GS"
                  className="w-full rounded-xl border rkx-border rkx-card-flat px-3.5 py-2.5 text-xs rkx-text-primary"
                />
              </div>
              <div className="flex items-end">
                <label className="w-full flex items-center justify-between rounded-xl border rkx-border rkx-card-flat px-3.5 py-2.5 text-xs font-semibold rkx-text-primary">
                  <span>Published Live</span>
                  <input
                    type="checkbox"
                    checked={editingBook.enabled}
                    onChange={(e) => setEditingBook({ ...editingBook, enabled: e.target.checked })}
                    className="h-4 w-4 accent-cyan-500"
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block text-xs rkx-text-muted mb-1">Description / Subtitle</label>
                <input
                  type="text"
                  value={editingBook.description}
                  onChange={(e) => setEditingBook({ ...editingBook, description: e.target.value })}
                  placeholder="Latest TCS pattern questions with detailed explanations"
                  className="w-full rounded-xl border rkx-border rkx-card-flat px-3.5 py-2.5 text-xs rkx-text-primary"
                />
              </div>
              <div>
                <label className="block text-xs rkx-text-muted mb-1">Timer (Minutes)</label>
                <input
                  type="number"
                  min={1}
                  max={240}
                  value={editingBook.durationMinutes}
                  onChange={(e) =>
                    setEditingBook({ ...editingBook, durationMinutes: Math.max(1, Number(e.target.value) || 15) })
                  }
                  className="w-full rounded-xl border rkx-border rkx-card-flat px-3.5 py-2.5 font-mono-tabular text-xs rkx-text-primary"
                />
              </div>
              <div>
                <label className="block text-xs rkx-text-muted mb-1">Marks / Neg Mark</label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    step="0.5"
                    min={0.5}
                    value={editingBook.marksPerQuestion}
                    onChange={(e) =>
                      setEditingBook({ ...editingBook, marksPerQuestion: Number(e.target.value) || 2 })
                    }
                    className="w-full rounded-xl border rkx-border rkx-card-flat px-2.5 py-2.5 font-mono-tabular text-xs rkx-text-primary"
                  />
                  <input
                    type="number"
                    step="0.25"
                    min={0}
                    value={editingBook.negativeMark}
                    onChange={(e) =>
                      setEditingBook({ ...editingBook, negativeMark: Number(e.target.value) || 0 })
                    }
                    className="w-full rounded-xl border rkx-border rkx-card-flat px-2.5 py-2.5 font-mono-tabular text-xs rkx-text-primary"
                  />
                </div>
              </div>
            </div>

            {/* Chapters / Study Notes Editor */}
            <div className="space-y-2.5 pt-2 border-t rkx-border">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase tracking-wider rkx-text-primary">
                  Chapters &amp; Study Notes ({editingBook.chapters.length})
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setEditingBook({
                      ...editingBook,
                      chapters: [...editingBook.chapters, emptyChapter(editingBook.chapters.length + 1)],
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-lg border rkx-border px-2.5 py-1 text-xs font-semibold rkx-text-accent"
                >
                  <Plus className="h-3 w-3" /> Add Chapter
                </button>
              </div>
              <div className="space-y-2">
                {editingBook.chapters.map((ch, idx) => (
                  <div key={ch.chapterId} className="rounded-xl border rkx-border rkx-card-flat p-3 space-y-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={ch.title}
                        onChange={(e) => {
                          const next = [...editingBook.chapters];
                          next[idx] = { ...ch, title: e.target.value };
                          setEditingBook({ ...editingBook, chapters: next });
                        }}
                        placeholder="Chapter title"
                        className="flex-1 rounded-lg border rkx-border rkx-surface px-3 py-1.5 text-xs font-semibold rkx-text-primary"
                      />
                      {editingBook.chapters.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditingBook({
                              ...editingBook,
                              chapters: editingBook.chapters.filter((_, i) => i !== idx),
                            })
                          }
                          className="rounded-lg bg-rose-500/15 p-1.5 text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={ch.summary}
                      onChange={(e) => {
                        const next = [...editingBook.chapters];
                        next[idx] = { ...ch, summary: e.target.value };
                        setEditingBook({ ...editingBook, chapters: next });
                      }}
                      placeholder="Short study summary (also appears in Notes tab)..."
                      className="w-full rounded-lg border rkx-border rkx-surface px-3 py-1.5 text-xs rkx-text-muted"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* MCQ Questions Editor + Bulk Import */}
            <div className="space-y-3 pt-2 border-t rkx-border">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-wider rkx-text-primary">
                  MCQ Questions ({editingBook.questions.length})
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setBulkJsonOpen((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg border rkx-border px-2.5 py-1 text-xs font-semibold rkx-text-brand-accent"
                  >
                    <FileJson className="h-3.5 w-3.5" /> Bulk JSON Import
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingBook({
                        ...editingBook,
                        questions: [
                          ...editingBook.questions,
                          emptyQuestion(
                            editingBook.chapters[0]?.chapterId || 'ch_1',
                            editingBook.questions.length + 1
                          ),
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg rkx-cta-primary px-3 py-1 text-xs font-bold"
                  >
                    <Plus className="h-3 w-3" /> Add Question
                  </button>
                </div>
              </div>

              {bulkJsonOpen && (
                <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3.5 space-y-2.5">
                  <p className="text-[11px] rkx-text-muted">
                    Paste JSON array: [{`{"question":"...","options":["A","B","C","D"],"answer":0,"explanation":"..."}`}]
                  </p>
                  <textarea
                    rows={4}
                    value={bulkJsonText}
                    onChange={(e) => setBulkJsonText(e.target.value)}
                    className="w-full rounded-xl border rkx-border rkx-card-flat p-3 font-mono-tabular text-xs rkx-text-primary"
                  />
                  <button
                    type="button"
                    onClick={handleImportBulkJson}
                    className="rounded-xl rkx-cta-primary px-4 py-1.5 text-xs font-bold"
                  >
                    Import Questions Now
                  </button>
                </div>
              )}

              <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
                {editingBook.questions.map((q, qIdx) => (
                  <div key={q.id} className="rounded-xl border rkx-border rkx-card-flat p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-tabular text-[11px] font-bold rkx-text-accent">
                        Q#{qIdx + 1}
                      </span>
                      <div className="flex items-center gap-2">
                        <select
                          value={q.chapterId}
                          onChange={(e) => {
                            const next = [...editingBook.questions];
                            next[qIdx] = { ...q, chapterId: e.target.value };
                            setEditingBook({ ...editingBook, questions: next });
                          }}
                          className="rounded-lg border rkx-border rkx-surface px-2 py-1 text-[11px] rkx-text-primary"
                        >
                          {editingBook.chapters.map((ch) => (
                            <option key={ch.chapterId} value={ch.chapterId}>
                              {ch.title}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingBook({
                              ...editingBook,
                              questions: editingBook.questions.filter((_, i) => i !== qIdx),
                            })
                          }
                          className="rounded-lg bg-rose-500/15 p-1 text-rose-500"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <textarea
                      rows={2}
                      value={q.question.en}
                      onChange={(e) => {
                        const next = [...editingBook.questions];
                        next[qIdx] = { ...q, question: { en: e.target.value, hi: e.target.value } };
                        setEditingBook({ ...editingBook, questions: next });
                      }}
                      placeholder="Question text..."
                      className="w-full rounded-lg border rkx-border rkx-surface px-3 py-2 text-xs rkx-text-primary"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {[0, 1, 2, 3].map((optIdx) => (
                        <div key={optIdx} className="flex items-center gap-2">
                          <input
                            type="radio"
                            name={`ans_${q.id}`}
                            checked={q.answer === optIdx}
                            onChange={() => {
                              const next = [...editingBook.questions];
                              next[qIdx] = { ...q, answer: optIdx };
                              setEditingBook({ ...editingBook, questions: next });
                            }}
                            className="accent-emerald-500 shrink-0"
                            title="Mark as correct option"
                          />
                          <input
                            type="text"
                            value={q.options.en[optIdx] || ''}
                            onChange={(e) => {
                              const nextOpts = [...q.options.en];
                              nextOpts[optIdx] = e.target.value;
                              const next = [...editingBook.questions];
                              next[qIdx] = { ...q, options: { en: nextOpts, hi: nextOpts } };
                              setEditingBook({ ...editingBook, questions: next });
                            }}
                            placeholder={`Option ${String.fromCharCode(65 + optIdx)}`}
                            className="flex-1 rounded-lg border rkx-border rkx-surface px-2.5 py-1.5 text-xs rkx-text-primary"
                          />
                        </div>
                      ))}
                    </div>

                    <input
                      type="text"
                      value={q.explanation.en}
                      onChange={(e) => {
                        const next = [...editingBook.questions];
                        next[qIdx] = {
                          ...q,
                          explanation: { en: e.target.value, hi: e.target.value },
                        };
                        setEditingBook({ ...editingBook, questions: next });
                      }}
                      placeholder="Answer explanation (shown in Solutions review)..."
                      className="w-full rounded-lg border rkx-border rkx-surface px-3 py-1.5 text-xs rkx-text-muted"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl rkx-cta-primary px-5 py-2.5 text-xs font-extrabold"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                Save &amp; Push Live to Visitors
              </button>
            </div>
          </form>
        )}

        {/* Existing Custom Books */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {customBooks.length === 0 ? (
            <div className="col-span-full rounded-2xl border border-dashed rkx-border p-8 text-center text-xs rkx-text-muted">
              No custom books published yet. Click &ldquo;Create Custom Book / Mock&rdquo; to publish your own test series or notes.
            </div>
          ) : (
            customBooks.map((bk) => (
              <div key={bk.id} className="rounded-2xl border rkx-border rkx-surface p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold rkx-text-accent uppercase">{bk.subject}</span>
                    <span
                      className={`font-semibold ${
                        bk.enabled ? 'text-emerald-500' : 'rkx-text-muted'
                      }`}
                    >
                      {bk.enabled ? 'Live' : 'Draft'}
                    </span>
                  </div>
                  <h4 className="mt-1 font-display text-sm font-bold rkx-text-primary">{bk.name}</h4>
                  <p className="mt-1 font-mono-tabular text-[11px] rkx-text-muted">
                    {bk.hasCustomHtml && bk.questions.length === 0
                      ? 'Interactive HTML Mock Runner'
                      : `${bk.chapters.length} Chapters · ${bk.questions.length} Questions`}
                  </p>
                </div>
                <div className="flex items-center justify-end gap-2 pt-2 border-t rkx-border">
                  <button
                    type="button"
                    onClick={() => setEditingBook(bk)}
                    className="rounded-lg border rkx-border rkx-surface-2 px-3 py-1 text-xs font-semibold rkx-text-primary"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteCustomBook(bk.id)}
                    className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs font-semibold text-rose-500"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Catalog Book Visibility Controls */}
      <div className="rounded-[24px] border rkx-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base sm:text-lg font-bold rkx-text-primary">
              Catalog Book Visibility ({catalogBooks.length} Upstream Books · {hiddenBookIds.length} Hidden)
            </h3>
            <p className="text-xs rkx-text-muted">
              Hide or restore any upstream book or test series across all visitor devices immediately.
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="h-3.5 w-3.5 rkx-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={catalogSearch}
              onChange={(e) => setCatalogSearch(e.target.value)}
              placeholder="Filter catalog books..."
              className="w-full rounded-xl border rkx-border rkx-surface pl-8 pr-3 py-2 text-xs rkx-text-primary"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[380px] overflow-y-auto pr-1">
          {filteredCatalog.slice(0, 80).map((bk) => {
            const isHidden = hiddenSet.has(bk.id);
            return (
              <div
                key={bk.id}
                className="rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <p className={`font-semibold truncate ${isHidden ? 'line-through rkx-text-muted' : 'rkx-text-primary'}`}>
                    {bk.name}
                  </p>
                  <p className="text-[11px] rkx-text-muted truncate">
                    {bk.subject} · {bk.chapters} Ch · {bk.questions} Qs
                  </p>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    const next = isHidden
                      ? hiddenBookIds.filter((id) => id !== bk.id)
                      : [...hiddenBookIds, bk.id];
                    void onUpdateHiddenBooks(next);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold shrink-0 ${
                    isHidden
                      ? 'border border-amber-500/40 bg-amber-500/15 text-amber-500'
                      : 'border border-emerald-500/35 bg-emerald-500/10 text-emerald-500'
                  }`}
                >
                  {isHidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {isHidden ? 'Hidden' : 'Visible'}
                </button>
              </div>
            );
          })}
          {filteredCatalog.length === 0 && (
            <p className="col-span-full text-xs rkx-text-muted py-4 text-center">
              {loadingBooks ? 'Loading catalog...' : 'No catalog books matched your search.'}
            </p>
          )}
        </div>
        {hiddenBookIds.length > 0 && (
          <button
            type="button"
            onClick={() => void onUpdateHiddenBooks([])}
            className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-3.5 py-2 text-xs font-semibold rkx-text-accent"
          >
            <Check className="h-3.5 w-3.5" /> Unhide All Catalog Books
          </button>
        )}
      </div>
    </div>
  );
}
