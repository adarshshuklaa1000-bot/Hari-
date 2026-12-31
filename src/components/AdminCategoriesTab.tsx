import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Columns2,
  Eye,
  EyeOff,
  FolderPlus,
  ImagePlus,
  LayoutGrid,
  Loader2,
  Rows3,
  Save,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  BookMetaOverride,
  CategoryLayoutMode,
  CategorySettings,
  ExamCategoryItem,
} from '../types/raavankingx';

export interface CategoryCatalogBook {
  id: string;
  name: string;
  subject: string;
  chapters?: number;
  questions?: number;
  isMockSeries?: boolean;
  coverImageUrl?: string;
  thumbnailUrl?: string;
  logoUrl?: string;
}

interface AdminCategoriesTabProps {
  categorySettings: CategorySettings;
  allBooks: CategoryCatalogBook[];
  loadingBooks: boolean;
  saving: boolean;
  onRefreshBooks: () => Promise<void>;
  onSave: (next: CategorySettings) => Promise<void>;
  onUploadAsset: (file: File, role: 'logo' | 'thumbnail') => Promise<string>;
}

function makeCategoryId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  const rand = Math.random().toString(36).slice(2, 7);
  return `cat_${slug || 'exam'}_${rand}`;
}

export function AdminCategoriesTab({
  categorySettings,
  allBooks,
  loadingBooks,
  saving,
  onRefreshBooks,
  onSave,
  onUploadAsset,
}: AdminCategoriesTabProps) {
  const [draft, setDraft] = useState<CategorySettings>(() => ({
    gateEnabled: Boolean(categorySettings.gateEnabled),
    pickerLayout: categorySettings.pickerLayout === 'vertical' ? 'vertical' : 'horizontal',
    defaultExamLayout: categorySettings.defaultExamLayout === 'vertical' ? 'vertical' : 'horizontal',
    categories: Array.isArray(categorySettings.categories)
      ? categorySettings.categories.map((c, idx) => ({ ...c, order: idx, bookIds: [...(c.bookIds || [])] }))
      : [],
    bookMetaOverrides: { ...(categorySettings.bookMetaOverrides || {}) },
  }));

  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [newCatLayout, setNewCatLayout] = useState<CategoryLayoutMode>('horizontal');
  const [selectedCatId, setSelectedCatId] = useState<string | null>(
    categorySettings.categories?.[0]?.id || null
  );
  const [catBookSearch, setCatBookSearch] = useState('');
  const [overrideSearch, setOverrideSearch] = useState('');
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadRef = useRef<{
    target: 'category' | 'book';
    id: string;
    field: 'logoUrl' | 'thumbnailUrl';
  } | null>(null);

  useEffect(() => {
    if (!dirty) {
      setDraft({
        gateEnabled: Boolean(categorySettings.gateEnabled),
        pickerLayout: categorySettings.pickerLayout === 'vertical' ? 'vertical' : 'horizontal',
        defaultExamLayout: categorySettings.defaultExamLayout === 'vertical' ? 'vertical' : 'horizontal',
        categories: Array.isArray(categorySettings.categories)
          ? categorySettings.categories.map((c, idx) => ({ ...c, order: idx, bookIds: [...(c.bookIds || [])] }))
          : [],
        bookMetaOverrides: { ...(categorySettings.bookMetaOverrides || {}) },
      });
      setSelectedCatId((prev) => {
        if (prev && categorySettings.categories?.some((c) => c.id === prev)) return prev;
        return categorySettings.categories?.[0]?.id || null;
      });
    }
  }, [categorySettings, dirty]);

  const activeCategory = useMemo(
    () => draft.categories.find((c) => c.id === selectedCatId) || draft.categories[0] || null,
    [draft.categories, selectedCatId]
  );

  const booksById = useMemo(() => {
    const map = new Map<string, CategoryCatalogBook>();
    for (const b of allBooks) map.set(b.id, b);
    return map;
  }, [allBooks]);

  const assignedBooksInActive = useMemo(() => {
    if (!activeCategory) return [];
    return activeCategory.bookIds
      .map((id) => booksById.get(id) || { id, name: id, subject: 'Custom / Unavailable' })
      .filter(Boolean);
  }, [activeCategory, booksById]);

  function getSmartMatchKeywords(categoryName: string): string[] {
    const lower = categoryName.toLowerCase();
    if (/\bssc\b/.test(lower)) {
      return ['ssc', 'cgl', 'chsl', 'mts', 'cpo', 'gd constable', 'steno', 'stenographer', 'selection post', 'pinnacle'];
    }
    if (/rail|rrb|ntpc|group\s*d|alp|rpf/.test(lower)) {
      return ['rrb', 'railway', 'ntpc', 'group d', 'group-d', 'alp', 'technician', 'rpf', 'rrb je', 'je '];
    }
    if (/bank|ibps|sbi|rbi/.test(lower)) {
      return ['bank', 'ibps', 'sbi', 'rbi', 'nabard', 'po ', 'clerk', 'insurance', 'lic'];
    }
    if (/police|defence|defense|army|navy|airforce|cds|nda/.test(lower)) {
      return ['police', 'delhi police', 'up police', 'cds', 'nda', 'afcat', 'crpf', 'bsf', 'cisf', 'army', 'navy', 'airforce', 'defence', 'defense'];
    }
    if (/upsc|psc|state|civil/.test(lower)) {
      return ['upsc', 'pcs', 'psc', 'bpsc', 'uppsc', 'ias', 'civil', 'ncert', 'polity', 'history', 'geography'];
    }
    if (/teach|ctet|tet|dsssb|kvs/.test(lower)) {
      return ['ctet', 'tet', 'kvs', 'dsssb', 'nvs', 'teaching', 'b.ed', 'super tet'];
    }
    return lower
      .replace(/[^a-z0-9\s]+/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2);
  }

  function countSmartMatches(categoryName: string, currentBookIds: string[]): string[] {
    const keys = getSmartMatchKeywords(categoryName);
    if (keys.length === 0) return [];
    const existing = new Set(currentBookIds);
    const matched: string[] = [];
    for (const bk of allBooks) {
      if (existing.has(bk.id)) continue;
      const hay = `${bk.name} ${bk.subject} ${bk.id}`.toLowerCase();
      if (keys.some((kw) => hay.includes(kw))) {
        matched.push(bk.id);
      }
    }
    return matched;
  }

  const filteredBooksForCategory = useMemo(() => {
    const q = catBookSearch.trim().toLowerCase();
    return allBooks.filter((b) => {
      if (!q) return true;
      return `${b.name} ${b.subject} ${b.id}`.toLowerCase().includes(q);
    });
  }, [allBooks, catBookSearch]);

  const filteredBooksForOverrides = useMemo(() => {
    const q = overrideSearch.trim().toLowerCase();
    return allBooks.filter((b) => {
      if (!q) return true;
      return `${b.name} ${b.subject} ${b.id}`.toLowerCase().includes(q);
    });
  }, [allBooks, overrideSearch]);

  function markDirty(next: CategorySettings) {
    setDraft(next);
    setDirty(true);
    setLocalError(null);
  }

  function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    const name = newCatName.trim();
    if (!name) {
      setLocalError('Category name likhein (jaise Railway Exams, SSC, Banking).');
      return;
    }
    const id = makeCategoryId(name);
    const created: ExamCategoryItem = {
      id,
      name,
      description: newCatDesc.trim(),
      logoUrl: '',
      thumbnailUrl: '',
      layout: newCatLayout,
      enabled: true,
      order: draft.categories.length,
      bookIds: [],
    };
    const next: CategorySettings = {
      ...draft,
      categories: [...draft.categories, created],
    };
    markDirty(next);
    setSelectedCatId(id);
    setNewCatName('');
    setNewCatDesc('');
    setNewCatLayout('horizontal');
  }

  function updateCategory(id: string, patch: Partial<ExamCategoryItem>) {
    markDirty({
      ...draft,
      categories: draft.categories.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  }

  function moveCategory(id: string, direction: -1 | 1) {
    const idx = draft.categories.findIndex((c) => c.id === id);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= draft.categories.length) return;
    const copy = [...draft.categories];
    const tmp = copy[idx];
    copy[idx] = copy[swapIdx];
    copy[swapIdx] = tmp;
    markDirty({
      ...draft,
      categories: copy.map((c, i) => ({ ...c, order: i })),
    });
  }

  function removeCategory(id: string) {
    const remaining = draft.categories
      .filter((c) => c.id !== id)
      .map((c, i) => ({ ...c, order: i }));
    markDirty({ ...draft, categories: remaining });
    if (selectedCatId === id) {
      setSelectedCatId(remaining[0]?.id || null);
    }
  }

  function toggleBookInCategory(categoryId: string, bookId: string) {
    const cat = draft.categories.find((c) => c.id === categoryId);
    if (!cat) return;
    const exists = cat.bookIds.includes(bookId);
    const nextBookIds = exists
      ? cat.bookIds.filter((id) => id !== bookId)
      : [...cat.bookIds, bookId];
    updateCategory(categoryId, { bookIds: nextBookIds });
  }

  function moveBookInCategory(categoryId: string, bookId: string, direction: -1 | 1) {
    const cat = draft.categories.find((c) => c.id === categoryId);
    if (!cat) return;
    const idx = cat.bookIds.indexOf(bookId);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= cat.bookIds.length) return;
    const copy = [...cat.bookIds];
    const tmp = copy[idx];
    copy[idx] = copy[swapIdx];
    copy[swapIdx] = tmp;
    updateCategory(categoryId, { bookIds: copy });
  }

  function autoAddMatchingExams(categoryId: string) {
    const cat = draft.categories.find((c) => c.id === categoryId);
    if (!cat) return;
    const toAdd = countSmartMatches(cat.name, cat.bookIds);
    if (toAdd.length === 0) return;
    updateCategory(categoryId, { bookIds: Array.from(new Set([...cat.bookIds, ...toAdd])) });
  }

  function setBookOverride(bookId: string, patch: Partial<BookMetaOverride>) {
    const current = draft.bookMetaOverrides[bookId] || {};
    const updated: BookMetaOverride = { ...current, ...patch };
    const nextOverrides = { ...draft.bookMetaOverrides };
    if (!updated.thumbnailUrl && !updated.logoUrl) {
      delete nextOverrides[bookId];
    } else {
      nextOverrides[bookId] = {
        ...(updated.thumbnailUrl ? { thumbnailUrl: updated.thumbnailUrl } : {}),
        ...(updated.logoUrl ? { logoUrl: updated.logoUrl } : {}),
      };
    }
    markDirty({ ...draft, bookMetaOverrides: nextOverrides });
  }

  function triggerUpload(
    target: 'category' | 'book',
    id: string,
    field: 'logoUrl' | 'thumbnailUrl'
  ) {
    pendingUploadRef.current = { target, id, field };
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    const meta = pendingUploadRef.current;
    pendingUploadRef.current = null;
    if (!file || !meta) return;

    const busyId = `${meta.target}:${meta.id}:${meta.field}`;
    setUploadingKey(busyId);
    setLocalError(null);
    try {
      const url = await onUploadAsset(file, meta.field === 'logoUrl' ? 'logo' : 'thumbnail');
      if (meta.target === 'category') {
        updateCategory(meta.id, { [meta.field]: url });
      } else {
        setBookOverride(meta.id, { [meta.field]: url });
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploadingKey(null);
    }
  }

  async function handleSaveAll() {
    setLocalError(null);
    try {
      const cleaned: CategorySettings = {
        gateEnabled: Boolean(draft.gateEnabled),
        pickerLayout: draft.pickerLayout === 'vertical' ? 'vertical' : 'horizontal',
        defaultExamLayout: draft.defaultExamLayout === 'vertical' ? 'vertical' : 'horizontal',
        categories: draft.categories.map((c, idx) => ({
          ...c,
          name: c.name.trim() || `Category ${idx + 1}`,
          description: c.description.trim(),
          order: idx,
          bookIds: Array.from(new Set(c.bookIds)),
        })),
        bookMetaOverrides: draft.bookMetaOverrides,
      };
      await onSave(cleaned);
      setDraft(cleaned);
      setDirty(false);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not save categories.');
    }
  }

  const overrideCount = Object.keys(draft.bookMetaOverrides).length;

  return (
    <div className="space-y-6">
      {/* Shared hidden file uploader */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={handleFileSelected}
      />

      {/* Header & Global Controls */}
      <div className="rounded-[24px] border rkx-card p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-xl font-bold rkx-text-primary flex items-center gap-2">
              <LayoutGrid className="h-5 w-5 rkx-text-accent" />
              Categories, Thumbnails &amp; Logos
            </h2>
            <p className="text-xs rkx-text-muted max-w-2xl">
              Create your own real exam categories (Railway, SSC, Banking, Defence, etc.), upload custom logos &amp; thumbnails,
              choose horizontal or vertical display, and assign real mocks/books. Zero demo categories are added automatically.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void onRefreshBooks()}
              disabled={loadingBooks}
              className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-3.5 py-2.5 text-xs font-semibold rkx-text-primary"
            >
              {loadingBooks ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 rkx-text-accent" />}
              Refresh Catalog ({allBooks.length})
            </button>
            <button
              type="button"
              onClick={() => void handleSaveAll()}
              disabled={saving || Boolean(uploadingKey)}
              className="inline-flex items-center gap-2 rounded-xl rkx-cta-primary px-5 py-2.5 text-xs font-bold shadow-[0_8px_22px_rgba(34,211,238,0.22)] disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {dirty ? 'Save & Publish Changes *' : 'Save & Publish Categories'}
            </button>
          </div>
        </div>

        {localError && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2">
            <span>{localError}</span>
            <button type="button" onClick={() => setLocalError(null)} className="font-bold underline">
              Close
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t rkx-border">
          {/* Post-key verification gate toggle */}
          <button
            type="button"
            onClick={() => markDirty({ ...draft, gateEnabled: !draft.gateEnabled })}
            className={`text-left rounded-2xl border p-4 transition-all ${
              draft.gateEnabled
                ? 'border-cyan-500/50 bg-cyan-500/10'
                : 'rkx-border rkx-surface hover:border-cyan-500/30'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold rkx-text-primary">Category Select Screen</span>
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                  draft.gateEnabled
                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-500/20 rkx-text-muted'
                }`}
              >
                {draft.gateEnabled ? 'ON' : 'OFF'}
              </span>
            </div>
            <p className="mt-1.5 text-[11px] rkx-text-muted">
              Key verification ke baad Category Select page khulega. Jo select kare wahi category ke exams dikhenge.
            </p>
          </button>

          {/* Picker layout */}
          <div className="rounded-2xl border rkx-border rkx-surface p-4 space-y-2.5">
            <span className="text-xs font-bold rkx-text-primary block">Category Picker Layout</span>
            <div className="grid grid-cols-2 gap-2">
              {(['horizontal', 'vertical'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => markDirty({ ...draft, pickerLayout: mode })}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all ${
                    draft.pickerLayout === mode
                      ? 'rkx-cta-primary'
                      : 'border rkx-border rkx-surface-2 rkx-text-muted'
                  }`}
                >
                  {mode === 'horizontal' ? <Columns2 className="h-3.5 w-3.5" /> : <Rows3 className="h-3.5 w-3.5" />}
                  {mode === 'horizontal' ? 'Horizontal' : 'Vertical'}
                </button>
              ))}
            </div>
          </div>

          {/* Default exam card layout */}
          <div className="rounded-2xl border rkx-border rkx-surface p-4 space-y-2.5">
            <span className="text-xs font-bold rkx-text-primary block">Default Exams / Mocks Layout</span>
            <div className="grid grid-cols-2 gap-2">
              {(['horizontal', 'vertical'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => markDirty({ ...draft, defaultExamLayout: mode })}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition-all ${
                    draft.defaultExamLayout === mode
                      ? 'rkx-cta-primary'
                      : 'border rkx-border rkx-surface-2 rkx-text-muted'
                  }`}
                >
                  {mode === 'horizontal' ? <Columns2 className="h-3.5 w-3.5" /> : <Rows3 className="h-3.5 w-3.5" />}
                  {mode === 'horizontal' ? 'Horizontal' : 'Vertical'}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Add Category Form */}
      <form onSubmit={handleAddCategory} className="rounded-[24px] border rkx-card p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold rkx-text-primary flex items-center gap-2">
            <FolderPlus className="h-4 w-4 rkx-text-accent" />
            Create New Category
          </h3>
          <span className="font-mono-tabular text-[11px] rkx-text-muted">
            {draft.categories.length} / 40 Categories
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold rkx-text-muted mb-1">Category Name</label>
            <input
              type="text"
              maxLength={60}
              placeholder="e.g. Railway Exams, SSC CGL, Banking"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 text-sm rkx-text-primary"
            />
          </div>
          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold rkx-text-muted mb-1">Short Description</label>
            <input
              type="text"
              maxLength={140}
              placeholder="NTPC, Group D, ALP, JE Full Mock Series"
              value={newCatDesc}
              onChange={(e) => setNewCatDesc(e.target.value)}
              className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 text-sm rkx-text-primary"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold rkx-text-muted mb-1">Exams Layout</label>
            <select
              value={newCatLayout}
              onChange={(e) => setNewCatLayout(e.target.value === 'vertical' ? 'vertical' : 'horizontal')}
              className="w-full rounded-xl border rkx-border rkx-surface px-3 py-2.5 text-sm rkx-text-primary"
            >
              <option value="horizontal">Horizontal</option>
              <option value="vertical">Vertical</option>
            </select>
          </div>
          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={draft.categories.length >= 40}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl rkx-cta-primary px-4 py-2.5 text-xs font-bold disabled:opacity-50"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              Add Category
            </button>
          </div>
        </div>
      </form>

      {/* Categories List + Editor */}
      {draft.categories.length === 0 ? (
        <div className="rounded-[24px] border border-dashed rkx-border rkx-surface p-10 text-center space-y-2">
          <LayoutGrid className="h-8 w-8 rkx-text-muted mx-auto opacity-60" />
          <p className="text-sm font-bold rkx-text-primary">No categories created yet</p>
          <p className="text-xs rkx-text-muted max-w-md mx-auto">
            Use the form above to add your real exam categories like Railway, SSC, or Banking, then upload their logo,
            thumbnail, and assign live mock series or books.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left column: ordered category cards */}
          <div className="lg:col-span-5 space-y-3">
            {draft.categories.map((cat, idx) => {
              const isSelected = activeCategory?.id === cat.id;
              return (
                <div
                  key={cat.id}
                  onClick={() => setSelectedCatId(cat.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setSelectedCatId(cat.id);
                  }}
                  className={`rounded-2xl border p-3.5 transition-all cursor-pointer flex items-center gap-3 ${
                    isSelected
                      ? 'border-cyan-500/70 bg-cyan-500/10 shadow-[0_6px_18px_rgba(34,211,238,0.12)]'
                      : 'rkx-card hover:border-cyan-500/35'
                  }`}
                >
                  <div className="h-12 w-12 rounded-xl border rkx-border rkx-surface overflow-hidden shrink-0 flex items-center justify-center">
                    {cat.logoUrl || cat.thumbnailUrl ? (
                      <img
                        src={cat.logoUrl || cat.thumbnailUrl}
                        alt={cat.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="font-display text-sm font-black rkx-text-accent">
                        {cat.name.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-display text-sm font-bold rkx-text-primary truncate">{cat.name}</span>
                      {!cat.enabled && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-300 shrink-0">
                          Hidden
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] rkx-text-muted font-mono-tabular mt-0.5">
                      {cat.bookIds.length} items · {cat.layout === 'vertical' ? 'Vertical' : 'Horizontal'}
                    </p>
                  </div>
                  <div className="flex flex-col gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => moveCategory(cat.id, -1)}
                      disabled={idx === 0}
                      aria-label="Move up"
                      className="rounded-lg border rkx-border rkx-surface p-1 rkx-text-muted hover:rkx-text-primary disabled:opacity-30"
                    >
                      <ArrowUp className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveCategory(cat.id, 1)}
                      disabled={idx === draft.categories.length - 1}
                      aria-label="Move down"
                      className="rounded-lg border rkx-border rkx-surface p-1 rkx-text-muted hover:rkx-text-primary disabled:opacity-30"
                    >
                      <ArrowDown className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right column: selected category editor */}
          {activeCategory && (
            <div className="lg:col-span-7 rounded-[24px] border rkx-card p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-display text-lg font-bold rkx-text-primary">
                  Edit: {activeCategory.name}
                </h3>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => updateCategory(activeCategory.id, { enabled: !activeCategory.enabled })}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold ${
                      activeCategory.enabled
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'rkx-border rkx-surface-2 rkx-text-muted'
                    }`}
                  >
                    {activeCategory.enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                    {activeCategory.enabled ? 'Visible' : 'Hidden'}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeCategory(activeCategory.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-bold text-rose-700 dark:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              </div>

              {/* Name / description / layout */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] font-semibold rkx-text-muted mb-1">Category Name</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={activeCategory.name}
                    onChange={(e) => updateCategory(activeCategory.id, { name: e.target.value })}
                    className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2 text-sm rkx-text-primary"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold rkx-text-muted mb-1">Exams Display Inside Category</label>
                  <div className="grid grid-cols-2 gap-2">
                    {(['horizontal', 'vertical'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => updateCategory(activeCategory.id, { layout: mode })}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${
                          activeCategory.layout === mode
                            ? 'rkx-cta-primary'
                            : 'border rkx-border rkx-surface-2 rkx-text-muted'
                        }`}
                      >
                        {mode === 'horizontal' ? <Columns2 className="h-3.5 w-3.5" /> : <Rows3 className="h-3.5 w-3.5" />}
                        {mode === 'horizontal' ? 'Horizontal' : 'Vertical'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold rkx-text-muted mb-1">Description</label>
                  <input
                    type="text"
                    maxLength={140}
                    value={activeCategory.description}
                    onChange={(e) => updateCategory(activeCategory.id, { description: e.target.value })}
                    placeholder="Short subtitle shown on Category Selector card"
                    className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2 text-sm rkx-text-primary"
                  />
                </div>
              </div>

              {/* Real Logo & Thumbnail Uploads */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-2xl border rkx-border rkx-surface p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold rkx-text-primary">Category Logo</span>
                    {activeCategory.logoUrl && (
                      <button
                        type="button"
                        onClick={() => updateCategory(activeCategory.id, { logoUrl: '' })}
                        className="text-[11px] text-rose-500 hover:underline font-semibold"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="h-20 w-full rounded-xl border rkx-border bg-black/10 dark:bg-black/30 flex items-center justify-center overflow-hidden">
                    {activeCategory.logoUrl ? (
                      <img src={activeCategory.logoUrl} alt="Logo preview" className="h-16 w-16 object-contain rounded-lg" />
                    ) : (
                      <span className="text-[11px] rkx-text-muted">No logo uploaded</span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(uploadingKey)}
                    onClick={() => triggerUpload('category', activeCategory.id, 'logoUrl')}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-bold rkx-text-accent disabled:opacity-50"
                  >
                    {uploadingKey === `category:${activeCategory.id}:logoUrl` ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5" />
                    )}
                    Upload Logo
                  </button>
                </div>

                <div className="rounded-2xl border rkx-border rkx-surface p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold rkx-text-primary">Category Thumbnail Banner</span>
                    {activeCategory.thumbnailUrl && (
                      <button
                        type="button"
                        onClick={() => updateCategory(activeCategory.id, { thumbnailUrl: '' })}
                        className="text-[11px] text-rose-500 hover:underline font-semibold"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="h-20 w-full rounded-xl border rkx-border bg-black/10 dark:bg-black/30 flex items-center justify-center overflow-hidden">
                    {activeCategory.thumbnailUrl ? (
                      <img src={activeCategory.thumbnailUrl} alt="Thumbnail preview" className="h-full w-full object-cover" />
                    ) : (
                      <span className="text-[11px] rkx-text-muted">No thumbnail uploaded</span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(uploadingKey)}
                    onClick={() => triggerUpload('category', activeCategory.id, 'thumbnailUrl')}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-bold rkx-text-accent disabled:opacity-50"
                  >
                    {uploadingKey === `category:${activeCategory.id}:thumbnailUrl` ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5" />
                    )}
                    Upload Thumbnail
                  </button>
                </div>
              </div>

              {/* Assigned Exams Inside Category — Upload Individual Logo & Thumbnail Right Here */}
              <div className="space-y-3 pt-3 border-t rkx-border">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-bold rkx-text-primary block">
                      Exams Inside {activeCategory.name} ({assignedBooksInActive.length})
                    </span>
                    <span className="text-[11px] rkx-text-muted">
                      Har exam ke samne uska real Logo &amp; Thumbnail upload karein aur order set karein.
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(() => {
                      const matches = countSmartMatches(activeCategory.name, activeCategory.bookIds);
                      return matches.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => autoAddMatchingExams(activeCategory.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-[11px] font-bold rkx-text-accent hover:bg-cyan-500/20"
                        >
                          <Wand2 className="h-3.5 w-3.5" />
                          Auto-Add {matches.length} Matching Exams
                        </button>
                      ) : null;
                    })()}
                    {activeCategory.bookIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => updateCategory(activeCategory.id, { bookIds: [] })}
                        className="text-[11px] font-semibold text-rose-500 hover:underline"
                      >
                        Clear all
                      </button>
                    )}
                  </div>
                </div>

                {assignedBooksInActive.length === 0 ? (
                  <div className="rounded-xl border border-dashed rkx-border rkx-surface p-4 text-center text-xs rkx-text-muted">
                    Is category mein abhi koi exam add nahi hai. Neeche search se select karein ya upar &ldquo;Auto-Add Matching Exams&rdquo; click karein.
                  </div>
                ) : (
                  <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
                    {assignedBooksInActive.map((bk, bIdx) => {
                      const ov = draft.bookMetaOverrides[bk.id] || {};
                      const logo = ov.logoUrl || bk.logoUrl || '';
                      const thumb = ov.thumbnailUrl || bk.thumbnailUrl || bk.coverImageUrl || '';
                      return (
                        <div
                          key={bk.id}
                          className="rounded-xl border rkx-border rkx-surface p-2.5 flex flex-col sm:flex-row sm:items-center gap-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className="relative h-11 w-11 rounded-xl border rkx-border bg-black/15 dark:bg-black/35 overflow-hidden shrink-0 flex items-center justify-center">
                              {logo ? (
                                <img src={logo} alt={bk.name} className="h-full w-full object-contain p-0.5" />
                              ) : thumb ? (
                                <img src={thumb} alt={bk.name} className="h-full w-full object-cover" />
                              ) : (
                                <span className="font-display text-xs font-black rkx-text-accent">
                                  {bk.name.slice(0, 2).toUpperCase()}
                                </span>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-bold rkx-text-primary truncate">{bk.name}</p>
                              <p className="text-[10px] rkx-text-muted truncate">
                                {logo ? 'Logo set' : 'No logo'} · {thumb ? 'Thumbnail set' : 'No thumbnail'} · {bk.subject || 'Exam Series'}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={Boolean(uploadingKey)}
                              onClick={() => triggerUpload('book', bk.id, 'logoUrl')}
                              className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-bold rkx-text-accent disabled:opacity-50"
                            >
                              {uploadingKey === `book:${bk.id}:logoUrl` ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <ImagePlus className="h-3 w-3" />
                              )}
                              Logo
                            </button>
                            <button
                              type="button"
                              disabled={Boolean(uploadingKey)}
                              onClick={() => triggerUpload('book', bk.id, 'thumbnailUrl')}
                              className="inline-flex items-center gap-1 rounded-lg border rkx-border rkx-surface-2 px-2.5 py-1.5 text-[11px] font-semibold rkx-text-primary disabled:opacity-50"
                            >
                              {uploadingKey === `book:${bk.id}:thumbnailUrl` ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <ImagePlus className="h-3 w-3" />
                              )}
                              Thumb
                            </button>
                            {(ov.logoUrl || ov.thumbnailUrl) && (
                              <button
                                type="button"
                                onClick={() => setBookOverride(bk.id, { logoUrl: '', thumbnailUrl: '' })}
                                aria-label="Clear exam media"
                                className="rounded-lg border rkx-border rkx-surface-2 p-1.5 text-rose-500 hover:bg-rose-500/10"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => moveBookInCategory(activeCategory.id, bk.id, -1)}
                              disabled={bIdx === 0}
                              aria-label="Move exam up"
                              className="rounded-lg border rkx-border rkx-surface-2 p-1.5 rkx-text-muted disabled:opacity-30"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveBookInCategory(activeCategory.id, bk.id, 1)}
                              disabled={bIdx === assignedBooksInActive.length - 1}
                              aria-label="Move exam down"
                              className="rounded-lg border rkx-border rkx-surface-2 p-1.5 rkx-text-muted disabled:opacity-30"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleBookInCategory(activeCategory.id, bk.id)}
                              aria-label="Remove exam from category"
                              className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-1.5 text-rose-600 dark:text-rose-300"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Add / Toggle Real Books & Mocks */}
              <div className="space-y-3 pt-3 border-t rkx-border">
                <span className="text-xs font-bold rkx-text-primary block">
                  Add or Remove Real Exams &amp; Books
                </span>

                <div className="flex items-center gap-2 rounded-xl border rkx-border rkx-surface px-3">
                  <Search className="h-3.5 w-3.5 rkx-text-muted shrink-0" />
                  <input
                    type="text"
                    value={catBookSearch}
                    onChange={(e) => setCatBookSearch(e.target.value)}
                    placeholder="Search real exams (SSC CGL, CHSL, MTS, Railway NTPC, Group D, IBPS)..."
                    className="w-full bg-transparent py-2 text-xs rkx-text-primary focus:outline-none"
                  />
                </div>

                <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                  {filteredBooksForCategory.length === 0 ? (
                    <p className="text-xs rkx-text-muted py-4 text-center">
                      No matching books or mock series found.
                    </p>
                  ) : (
                    filteredBooksForCategory.map((bk) => {
                      const checked = activeCategory.bookIds.includes(bk.id);
                      const ov = draft.bookMetaOverrides[bk.id] || {};
                      const previewImg = ov.logoUrl || ov.thumbnailUrl || bk.logoUrl || bk.coverImageUrl || '';
                      return (
                        <button
                          key={bk.id}
                          type="button"
                          onClick={() => toggleBookInCategory(activeCategory.id, bk.id)}
                          className={`w-full text-left rounded-xl border px-3 py-2 flex items-center justify-between gap-3 transition-colors ${
                            checked
                              ? 'border-cyan-500/50 bg-cyan-500/10'
                              : 'rkx-border rkx-surface hover:border-cyan-500/30'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="h-8 w-8 rounded-lg border rkx-border bg-black/15 overflow-hidden shrink-0 flex items-center justify-center">
                              {previewImg ? (
                                <img src={previewImg} alt="" className="h-full w-full object-cover" />
                              ) : (
                                <span className="text-[10px] font-black rkx-text-accent">
                                  {bk.name.slice(0, 2).toUpperCase()}
                                </span>
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs font-semibold rkx-text-primary truncate">{bk.name}</p>
                              <p className="text-[10px] rkx-text-muted truncate">
                                {bk.subject || 'Exam Series'} · {bk.isMockSeries ? 'Mock Series' : 'Book'}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`h-5 w-5 rounded-md border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-cyan-500 border-cyan-500 text-slate-950'
                                : 'rkx-border rkx-surface-2'
                            }`}
                          >
                            {checked && <Check className="h-3.5 w-3.5" />}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Per-Mock / Per-Book Thumbnail & Logo Manager */}
      <div className="rounded-[24px] border rkx-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-bold rkx-text-primary flex items-center gap-2">
              <ImagePlus className="h-4 w-4 rkx-text-accent" />
              Mock &amp; Book Thumbnails / Logos ({overrideCount} customized)
            </h3>
            <p className="text-xs rkx-text-muted">
              Upload a custom real thumbnail and logo for any mock series or study book. Displayed directly on student cards.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-xl border rkx-border rkx-surface px-3 w-full sm:w-72">
            <Search className="h-3.5 w-3.5 rkx-text-muted shrink-0" />
            <input
              type="text"
              value={overrideSearch}
              onChange={(e) => setOverrideSearch(e.target.value)}
              placeholder="Search mock or book..."
              className="w-full bg-transparent py-2 text-xs rkx-text-primary focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 max-h-[520px] overflow-y-auto pr-1">
          {filteredBooksForOverrides.map((bk) => {
            const ov = draft.bookMetaOverrides[bk.id] || {};
            const thumb = ov.thumbnailUrl || bk.thumbnailUrl || bk.coverImageUrl || '';
            const logo = ov.logoUrl || bk.logoUrl || '';
            return (
              <div key={bk.id} className="rounded-2xl border rkx-border rkx-surface p-3.5 space-y-3">
                <div className="relative h-24 w-full rounded-xl border rkx-border overflow-hidden bg-black/10 dark:bg-black/30 flex items-center justify-center">
                  {thumb ? (
                    <img src={thumb} alt={bk.name} className="h-full w-full object-cover" />
                  ) : (
                    <span className="text-[11px] rkx-text-muted">No custom thumbnail</span>
                  )}
                  {logo && (
                    <img
                      src={logo}
                      alt={`${bk.name} logo`}
                      className="absolute bottom-2 left-2 h-9 w-9 rounded-lg object-cover border border-white/40 bg-black/50 shadow"
                    />
                  )}
                  {(ov.thumbnailUrl || ov.logoUrl) && (
                    <button
                      type="button"
                      onClick={() => setBookOverride(bk.id, { thumbnailUrl: '', logoUrl: '' })}
                      aria-label="Clear custom media"
                      className="absolute top-2 right-2 h-6 w-6 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-rose-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="min-w-0">
                  <p className="text-xs font-bold rkx-text-primary truncate">{bk.name}</p>
                  <p className="text-[10px] rkx-text-muted truncate">{bk.subject || 'Exam Series'}</p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={Boolean(uploadingKey)}
                    onClick={() => triggerUpload('book', bk.id, 'thumbnailUrl')}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-bold rkx-text-accent disabled:opacity-50"
                  >
                    {uploadingKey === `book:${bk.id}:thumbnailUrl` ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <ImagePlus className="h-3 w-3" />
                    )}
                    Thumbnail
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(uploadingKey)}
                    onClick={() => triggerUpload('book', bk.id, 'logoUrl')}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border rkx-border rkx-surface-2 px-2.5 py-1.5 text-[11px] font-bold rkx-text-primary disabled:opacity-50"
                  >
                    {uploadingKey === `book:${bk.id}:logoUrl` ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <ImagePlus className="h-3 w-3" />
                    )}
                    Logo
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Save Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border rkx-card px-5 py-3.5">
        <span className="text-xs rkx-text-muted">
          {dirty ? 'You have unsaved category or thumbnail changes.' : 'All category changes are synced.'}
        </span>
        <button
          type="button"
          onClick={() => void handleSaveAll()}
          disabled={saving || Boolean(uploadingKey)}
          className="inline-flex items-center gap-2 rounded-xl rkx-cta-primary px-5 py-2.5 text-xs font-bold disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save &amp; Publish Categories
        </button>
      </div>
    </div>
  );
}
