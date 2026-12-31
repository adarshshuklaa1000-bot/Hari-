import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  Eye,
  EyeOff,
  ImagePlus,
  Link2,
  Loader2,
  Plus,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { ExternalMockLinkItem } from '../types/raavankingx';
import {
  VERIFIED_FREE_SERIES_PACK_1 as VERIFIED_FREE_SERIES,
  VERIFIED_FREE_SERIES_PACK_2,
} from '../data/verifiedFreeLinks';

interface AdminExternalLinksTabProps {
  links: ExternalMockLinkItem[];
  brandName: string;
  saving: boolean;
  onSave: (nextLinks: ExternalMockLinkItem[], deletedIds: string[]) => Promise<void>;
  onUploadAsset: (file: File, role: 'logo' | 'thumbnail') => Promise<string>;
}

function isValidHttpUrl(val: string): boolean {
  return /^https?:\/\/[^\s]+$/i.test(val.trim());
}

function makeLinkId(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  return `ext_${slug || 'mock'}_${Math.random().toString(36).slice(2, 6)}`;
}

export function AdminExternalLinksTab({
  links,
  brandName,
  saving,
  onSave,
  onUploadAsset,
}: AdminExternalLinksTabProps) {
  const [draft, setDraft] = useState<ExternalMockLinkItem[]>(() =>
    [...links].sort((a, b) => a.layoutOrder - b.layoutOrder)
  );
  const [deletedIds, setDeletedIds] = useState<string[]>([]);
  const [dirty, setDirty] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);

  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('SSC');
  const [newUrl, setNewUrl] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newBadge, setNewBadge] = useState('FREE MOCK');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadRef = useRef<{ id: string; field: 'logoUrl' | 'thumbnailUrl' } | null>(null);

  useEffect(() => {
    if (!dirty) {
      setDraft([...links].sort((a, b) => a.layoutOrder - b.layoutOrder));
      setDeletedIds([]);
    }
  }, [links, dirty]);

  function markDraft(next: ExternalMockLinkItem[]) {
    setDraft(next.map((item, idx) => ({ ...item, layoutOrder: idx })));
    setDirty(true);
    setLocalError(null);
  }

  function handleAddLink(e: React.FormEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    const url = newUrl.trim();
    const category = newCategory.trim() || 'General';
    if (!title) {
      setLocalError('Exam / Test series ka naam likhein.');
      return;
    }
    if (!isValidHttpUrl(url)) {
      setLocalError('Valid https:// ya http:// link paste karein.');
      return;
    }
    if (draft.length >= 100) {
      setLocalError('Maximum 100 links allowed.');
      return;
    }
    const created: ExternalMockLinkItem = {
      id: makeLinkId(title),
      title: title.slice(0, 100),
      category: category.slice(0, 60),
      description: newDesc.trim().slice(0, 240),
      url: url.slice(0, 500),
      logoUrl: '',
      thumbnailUrl: '',
      badgeText: (newBadge.trim() || 'FREE').slice(0, 32),
      layoutOrder: draft.length,
      enabled: true,
    };
    markDraft([...draft, created]);
    setNewTitle('');
    setNewUrl('');
    setNewDesc('');
  }

  function handleLoadVerifiedSeries() {
    const existingUrls = new Set(draft.map((d) => d.url.trim().toLowerCase()));
    const existingIds = new Set(draft.map((d) => d.id));
    const toAdd: ExternalMockLinkItem[] = [];
    for (const s of VERIFIED_FREE_SERIES) {
      if (existingUrls.has(s.url.toLowerCase()) || existingIds.has(s.id)) continue;
      toAdd.push({
        ...s,
        logoUrl: '',
        thumbnailUrl: '',
        layoutOrder: draft.length + toAdd.length,
        enabled: true,
      });
    }
    if (toAdd.length === 0) {
      setLocalError('Sabhi 14 verified free exam links pehle se add hain.');
      return;
    }
    markDraft([...draft, ...toAdd].slice(0, 100));
  }

  function handleLoadVerifiedPack2() {
    const existingUrls = new Set(draft.map((d) => d.url.trim().toLowerCase()));
    const existingIds = new Set(draft.map((d) => d.id));
    const room = Math.max(0, 100 - draft.length);
    if (room === 0) {
      setLocalError('Maximum 100 links limit reach ho chuki hai. Purane unused links hatakar try karein.');
      return;
    }
    const toAdd: ExternalMockLinkItem[] = [];
    for (const s of VERIFIED_FREE_SERIES_PACK_2) {
      if (toAdd.length >= room) break;
      if (existingUrls.has(s.url.toLowerCase()) || existingIds.has(s.id)) continue;
      toAdd.push({
        ...s,
        logoUrl: '',
        thumbnailUrl: '',
        layoutOrder: draft.length + toAdd.length,
        enabled: true,
      });
    }
    if (toAdd.length === 0) {
      setLocalError('Sabhi 76 verified free exam links (Pack 2) pehle se add hain.');
      return;
    }
    markDraft([...draft, ...toAdd]);
  }

  function updateItem(id: string, patch: Partial<ExternalMockLinkItem>) {
    markDraft(draft.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function handleSetAllEnabled(nextEnabled: boolean) {
    if (draft.length === 0) return;
    markDraft(draft.map((item) => ({ ...item, enabled: nextEnabled })));
  }

  function moveItem(id: string, dir: -1 | 1) {
    const idx = draft.findIndex((x) => x.id === id);
    const swap = idx + dir;
    if (idx < 0 || swap < 0 || swap >= draft.length) return;
    const copy = [...draft];
    const tmp = copy[idx];
    copy[idx] = copy[swap];
    copy[swap] = tmp;
    markDraft(copy);
  }

  function removeItem(id: string) {
    setDeletedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    markDraft(draft.filter((item) => item.id !== id));
  }

  function triggerUpload(id: string, field: 'logoUrl' | 'thumbnailUrl') {
    pendingUploadRef.current = { id, field };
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

    setUploadingKey(`${meta.id}:${meta.field}`);
    setLocalError(null);
    try {
      const url = await onUploadAsset(file, meta.field === 'logoUrl' ? 'logo' : 'thumbnail');
      updateItem(meta.id, { [meta.field]: url });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploadingKey(null);
    }
  }

  async function handleSaveAll() {
    setLocalError(null);
    for (const item of draft) {
      if (!isValidHttpUrl(item.url)) {
        setLocalError(`Invalid URL on "${item.title}". Must start with https:// or http://.`);
        return;
      }
    }
    try {
      await onSave(
        draft.map((item, idx) => ({
          ...item,
          title: item.title.trim().slice(0, 100) || 'Free Mock Test',
          category: item.category.trim().slice(0, 60) || 'General',
          description: item.description.trim().slice(0, 240),
          badgeText: (item.badgeText.trim() || 'FREE').slice(0, 32),
          layoutOrder: idx,
        })),
        deletedIds
      );
      setDeletedIds([]);
      setDirty(false);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Failed to save links.');
    }
  }

  return (
    <div className="space-y-6">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={handleFileSelected}
      />

      {/* Header */}
      <div className="rounded-[24px] border rkx-card p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h2 className="font-display text-xl font-bold rkx-text-primary flex items-center gap-2">
              <Link2 className="h-5 w-5 rkx-text-accent" />
              External Free Mock Links ({draft.length})
            </h2>
            <p className="text-xs rkx-text-muted leading-relaxed">
              Students ko aapke <strong className="rkx-text-primary">{brandName}</strong> branded hub, aapke custom exam logos/thumbnails,
              aur aapke <strong className="rkx-text-primary">Telegram Channel button</strong> ke saath direct free practice test links dikhen.
              Har link safe new tab mein official free test page kholta hai.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleLoadVerifiedSeries}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2.5 text-xs font-bold rkx-text-accent hover:bg-cyan-500/20"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Add 14 Verified Links (Pack 1)
            </button>
            <button
              type="button"
              onClick={handleLoadVerifiedPack2}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Add 76 Verified Links (Pack 2)
            </button>
            {draft.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => handleSetAllEnabled(false)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20"
                >
                  <EyeOff className="h-3.5 w-3.5" />
                  Hide All
                </button>
                <button
                  type="button"
                  onClick={() => handleSetAllEnabled(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-3.5 py-2.5 text-xs font-bold rkx-text-primary hover:border-cyan-500/40"
                >
                  <Eye className="h-3.5 w-3.5" />
                  Show All
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void handleSaveAll()}
              disabled={saving || Boolean(uploadingKey)}
              className="inline-flex items-center gap-2 rounded-xl rkx-cta-primary px-5 py-2.5 text-xs font-bold disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {dirty ? 'Save & Publish Links *' : 'Save & Publish Links'}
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
      </div>

      {/* Add new custom external free link */}
      <form onSubmit={handleAddLink} className="rounded-[24px] border rkx-card p-6 space-y-4">
        <h3 className="font-display text-base font-bold rkx-text-primary flex items-center gap-2">
          <Plus className="h-4 w-4 rkx-text-accent" />
          Add New Free Mock Test Link
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold rkx-text-muted mb-1">Exam Title</label>
            <input
              type="text"
              maxLength={100}
              placeholder="e.g. SSC CHSL Free Mock Series"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 text-sm rkx-text-primary"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold rkx-text-muted mb-1">Category</label>
            <input
              type="text"
              maxLength={60}
              placeholder="SSC / Railway"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              className="w-full rounded-xl border rkx-border rkx-surface px-3 py-2.5 text-sm rkx-text-primary"
            />
          </div>
          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold rkx-text-muted mb-1">Official Free Test URL</label>
            <input
              type="url"
              placeholder="https://..."
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 text-sm rkx-text-primary"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold rkx-text-muted mb-1">Badge Text</label>
            <input
              type="text"
              maxLength={32}
              placeholder="FREE MOCK"
              value={newBadge}
              onChange={(e) => setNewBadge(e.target.value)}
              className="w-full rounded-xl border rkx-border rkx-surface px-3 py-2.5 text-sm rkx-text-primary"
            />
          </div>
          <div className="md:col-span-10">
            <label className="block text-[11px] font-semibold rkx-text-muted mb-1">Short Description (Optional)</label>
            <input
              type="text"
              maxLength={240}
              placeholder="Brief info shown below exam title inside your branded card"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 text-sm rkx-text-primary"
            />
          </div>
          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl rkx-cta-primary px-4 py-2.5 text-xs font-bold"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Link
            </button>
          </div>
        </div>
      </form>

      {/* Links List */}
      {draft.length === 0 ? (
        <div className="rounded-[24px] border border-dashed rkx-border rkx-surface p-10 text-center space-y-2">
          <Link2 className="h-8 w-8 rkx-text-muted mx-auto opacity-60" />
          <p className="text-sm font-bold rkx-text-primary">No external free mock links added yet</p>
          <p className="text-xs rkx-text-muted max-w-md mx-auto">
            Click &ldquo;Add 14 Verified Free Links&rdquo; above or add your own custom exam link, upload logos, and hit Save &amp; Publish.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {draft.map((item, idx) => (
            <div
              key={item.id}
              className="rounded-2xl border rkx-card p-4 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="relative h-14 w-14 rounded-xl border rkx-border rkx-surface overflow-hidden shrink-0 flex items-center justify-center">
                    {item.logoUrl ? (
                      <img src={item.logoUrl} alt={item.title} className="h-full w-full object-contain p-1" />
                    ) : item.thumbnailUrl ? (
                      <img src={item.thumbnailUrl} alt={item.title} className="h-full w-full object-cover" />
                    ) : (
                      <span className="font-display text-sm font-black rkx-text-accent">
                        {item.title.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    <input
                      type="text"
                      maxLength={100}
                      value={item.title}
                      onChange={(e) => updateItem(item.id, { title: e.target.value })}
                      aria-label="Exam Title"
                      className="rounded-lg border rkx-border rkx-surface px-2.5 py-1.5 text-xs font-bold rkx-text-primary"
                    />
                    <input
                      type="text"
                      maxLength={60}
                      value={item.category}
                      onChange={(e) => updateItem(item.id, { category: e.target.value })}
                      aria-label="Category"
                      className="rounded-lg border rkx-border rkx-surface px-2.5 py-1.5 text-xs rkx-text-primary"
                    />
                    <input
                      type="url"
                      value={item.url}
                      onChange={(e) => updateItem(item.id, { url: e.target.value })}
                      aria-label="Target URL"
                      className="rounded-lg border rkx-border rkx-surface px-2.5 py-1.5 text-xs font-mono-tabular rkx-text-primary sm:col-span-2"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={Boolean(uploadingKey)}
                    onClick={() => triggerUpload(item.id, 'logoUrl')}
                    className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-bold rkx-text-accent disabled:opacity-50"
                  >
                    {uploadingKey === `${item.id}:logoUrl` ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <ImagePlus className="h-3 w-3" />
                    )}
                    Logo
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(uploadingKey)}
                    onClick={() => triggerUpload(item.id, 'thumbnailUrl')}
                    className="inline-flex items-center gap-1 rounded-lg border rkx-border rkx-surface-2 px-2.5 py-1.5 text-[11px] font-semibold rkx-text-primary disabled:opacity-50"
                  >
                    {uploadingKey === `${item.id}:thumbnailUrl` ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <ImagePlus className="h-3 w-3" />
                    )}
                    Thumb
                  </button>
                  {(item.logoUrl || item.thumbnailUrl) && (
                    <button
                      type="button"
                      onClick={() => updateItem(item.id, { logoUrl: '', thumbnailUrl: '' })}
                      aria-label="Clear images"
                      className="rounded-lg border rkx-border rkx-surface-2 p-1.5 text-rose-500"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => updateItem(item.id, { enabled: !item.enabled })}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold ${
                      item.enabled
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'rkx-border rkx-surface-2 rkx-text-muted'
                    }`}
                  >
                    {item.enabled ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                    {item.enabled ? 'Live' : 'Hidden'}
                  </button>
                  <button
                    type="button"
                    onClick={() => moveItem(item.id, -1)}
                    disabled={idx === 0}
                    aria-label="Move up"
                    className="rounded-lg border rkx-border rkx-surface-2 p-1.5 rkx-text-muted disabled:opacity-30"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveItem(item.id, 1)}
                    disabled={idx === draft.length - 1}
                    aria-label="Move down"
                    className="rounded-lg border rkx-border rkx-surface-2 p-1.5 rkx-text-muted disabled:opacity-30"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  {isValidHttpUrl(item.url) && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Preview link"
                      className="rounded-lg border rkx-border rkx-surface-2 p-1.5 rkx-text-accent"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => removeItem(item.id)}
                    aria-label="Delete link"
                    className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-1.5 text-rose-600 dark:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  maxLength={240}
                  value={item.description}
                  onChange={(e) => updateItem(item.id, { description: e.target.value })}
                  placeholder="Short description shown on card"
                  className="sm:col-span-9 rounded-lg border rkx-border rkx-surface px-2.5 py-1.5 text-xs rkx-text-muted"
                />
                <input
                  type="text"
                  maxLength={32}
                  value={item.badgeText}
                  onChange={(e) => updateItem(item.id, { badgeText: e.target.value })}
                  placeholder="FREE MOCK"
                  className="sm:col-span-3 rounded-lg border rkx-border rkx-surface px-2.5 py-1.5 text-xs font-bold rkx-text-brand-accent"
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
