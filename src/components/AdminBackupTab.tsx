import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudUpload,
  DatabaseBackup,
  Download,
  FileJson,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  ShieldCheck,
  Sparkles,
  Upload,
  XCircle,
} from 'lucide-react';
import type {
  AroLinksLinkItem,
  CustomBookRecord,
  KeySettings,
  SiteSettings,
} from '../types/raavankingx';

export interface BackupPushStep {
  label: string;
  status: 'pending' | 'running' | 'done' | 'error';
  detail?: string;
}

interface AdminBackupTabProps {
  siteSettings: SiteSettings;
  keySettings: KeySettings;
  arolinksLinks: AroLinksLinkItem[];
  customBooks: CustomBookRecord[];
  keysCount: number;
  activationsCount: number;
  blockedCount: number;
  hasApiToken: boolean;
  saving: boolean;
  pushProgress: BackupPushStep[];
  onDownloadBackup: (
    includeSecrets: boolean,
    includeMedia: boolean,
    scope?: 'full' | 'photos_arolinks'
  ) => Promise<void>;
  onImportAndPushAll: (jsonPayload: unknown) => Promise<void>;
  onPushCurrentToCloud: () => Promise<void>;
}

interface ParsedBackupSummary {
  schemaVersion: number;
  scope: 'full' | 'photos_arolinks';
  hasSiteSettings: boolean;
  hasPhotoSlots: boolean;
  photoSlotsCount: number;
  brandName: string;
  hasKeySettings: boolean;
  hasApiUrl: boolean;
  hasApiToken: boolean;
  hasSecurityShield: boolean;
  hasLiveBroadcast: boolean;
  arolinksCount: number;
  customBooksCount: number;
  keysCount: number;
  activationsCount: number;
  blockedCount: number;
  adminMembersCount: number;
  announcementsCount: number;
  audioAssetsCount: number;
  hasVoiceSettings: boolean;
  hasTrafficStats: boolean;
  mediaCount: number;
}

function summarizeBackupPayload(raw: unknown): ParsedBackupSummary | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const root =
    obj.backup && typeof obj.backup === 'object' && !Array.isArray(obj.backup)
      ? (obj.backup as Record<string, unknown>)
      : obj;

  const site =
    root.siteSettings && typeof root.siteSettings === 'object' && !Array.isArray(root.siteSettings)
      ? (root.siteSettings as Record<string, unknown>)
      : null;
  const photoSlots =
    root.photoSlots && typeof root.photoSlots === 'object' && !Array.isArray(root.photoSlots)
      ? (root.photoSlots as Record<string, unknown>)
      : null;
  const arolinksCfg =
    root.arolinksConfig && typeof root.arolinksConfig === 'object' && !Array.isArray(root.arolinksConfig)
      ? (root.arolinksConfig as Record<string, unknown>)
      : null;
  const mediaObj =
    root.mediaAssets && typeof root.mediaAssets === 'object'
      ? (root.mediaAssets as Record<string, unknown> | unknown[])
      : null;

  const mediaCount = Array.isArray(mediaObj)
    ? mediaObj.length
    : mediaObj
      ? Object.keys(mediaObj).length
      : 0;

  const photoSlotsCount = photoSlots
    ? [
        photoSlots.logoUrl,
        photoSlots.loadingLogoUrl,
        photoSlots.activationPhotoUrl,
        photoSlots.ownerPhotoUrl,
        photoSlots.announcementImageUrl,
      ].filter((v) => typeof v === 'string' && v.trim().length > 0).length +
      (Array.isArray(photoSlots.homeBanners) ? photoSlots.homeBanners.length : 0)
    : 0;

  const detectedScope: 'full' | 'photos_arolinks' =
    root.scope === 'photos_arolinks' || obj.scope === 'photos_arolinks'
      ? 'photos_arolinks'
      : 'full';

  const summary: ParsedBackupSummary = {
    schemaVersion: Number(root.schemaVersion || obj.schemaVersion || 1),
    scope: detectedScope,
    hasSiteSettings: Boolean(site),
    hasPhotoSlots: Boolean(photoSlots),
    photoSlotsCount,
    brandName: typeof site?.brandName === 'string' ? site.brandName : '',
    hasKeySettings: Boolean(
      root.keySettings && typeof root.keySettings === 'object' && !Array.isArray(root.keySettings)
    ),
    hasApiUrl: Boolean(typeof arolinksCfg?.apiUrl === 'string' && arolinksCfg.apiUrl.trim()),
    hasApiToken: Boolean(typeof arolinksCfg?.apiToken === 'string' && arolinksCfg.apiToken.trim()),
    hasSecurityShield: Boolean(
      root.securityShield && typeof root.securityShield === 'object' && !Array.isArray(root.securityShield)
    ),
    hasLiveBroadcast: Boolean(
      root.liveBroadcast && typeof root.liveBroadcast === 'object' && !Array.isArray(root.liveBroadcast)
    ),
    arolinksCount: Array.isArray(root.arolinksLinks) ? root.arolinksLinks.length : 0,
    customBooksCount:
      root.customBooks && typeof root.customBooks === 'object' && !Array.isArray(root.customBooks)
        ? Object.keys(root.customBooks as Record<string, unknown>).length
        : 0,
    keysCount:
      root.accessKeys && typeof root.accessKeys === 'object' && !Array.isArray(root.accessKeys)
        ? Object.keys(root.accessKeys as Record<string, unknown>).length
        : 0,
    activationsCount: Array.isArray(root.activations) ? root.activations.length : 0,
    blockedCount:
      root.blockedDevices && typeof root.blockedDevices === 'object' && !Array.isArray(root.blockedDevices)
        ? Object.keys(root.blockedDevices as Record<string, unknown>).length
        : 0,
    adminMembersCount:
      root.adminMembers && typeof root.adminMembers === 'object' && !Array.isArray(root.adminMembers)
        ? Object.keys(root.adminMembers as Record<string, unknown>).length
        : 0,
    announcementsCount: Array.isArray(root.announcements) ? root.announcements.length : 0,
    audioAssetsCount:
      root.audioAssets && typeof root.audioAssets === 'object' && !Array.isArray(root.audioAssets)
        ? Object.keys(root.audioAssets as Record<string, unknown>).length
        : 0,
    hasVoiceSettings: Boolean(
      root.voiceSettings && typeof root.voiceSettings === 'object' && !Array.isArray(root.voiceSettings)
    ),
    hasTrafficStats: Boolean(
      root.trafficStats && typeof root.trafficStats === 'object' && !Array.isArray(root.trafficStats)
    ),
    mediaCount,
  };

  const hasAnySection =
    summary.hasSiteSettings ||
    summary.hasPhotoSlots ||
    summary.hasKeySettings ||
    summary.hasApiUrl ||
    summary.hasApiToken ||
    summary.hasSecurityShield ||
    summary.hasLiveBroadcast ||
    summary.arolinksCount > 0 ||
    summary.customBooksCount > 0 ||
    summary.keysCount > 0 ||
    summary.activationsCount > 0 ||
    summary.blockedCount > 0 ||
    summary.adminMembersCount > 0 ||
    summary.announcementsCount > 0 ||
    summary.audioAssetsCount > 0 ||
    summary.hasVoiceSettings ||
    summary.hasTrafficStats ||
    summary.mediaCount > 0;

  return hasAnySection ? summary : null;
}

export function AdminBackupTab({
  siteSettings,
  keySettings,
  arolinksLinks,
  customBooks,
  keysCount,
  activationsCount,
  blockedCount,
  hasApiToken,
  saving,
  pushProgress,
  onDownloadBackup,
  onImportAndPushAll,
  onPushCurrentToCloud,
}: AdminBackupTabProps) {
  const [includeSecrets, setIncludeSecrets] = useState(true);
  const [includeMedia, setIncludeMedia] = useState(true);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [selectedFileName, setSelectedFileName] = useState('');
  const [parsedPayload, setParsedPayload] = useState<unknown | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const quickPackFileRef = useRef<HTMLInputElement | null>(null);

  const summary = useMemo(() => summarizeBackupPayload(parsedPayload), [parsedPayload]);

  const logoStatus = useMemo(() => {
    const url = (siteSettings.logoUrl || '').trim();
    if (!url) return 'Default';
    if (url.startsWith('/api/media/')) return 'Uploaded Media';
    if (url.startsWith('http://') || url.startsWith('https://')) return 'External URL';
    return 'Active';
  }, [siteSettings.logoUrl]);

  const bannerCount = Array.isArray(siteSettings.homeBanners) ? siteSettings.homeBanners.length : 0;
  const socialCount = Array.isArray(siteSettings.socialGateChannels)
    ? siteSettings.socialGateChannels.filter((c) => c.enabled !== false).length
    : 0;
  const activePhotoSlots = useMemo(() => {
    return (
      [
        siteSettings.logoUrl,
        siteSettings.loadingLogoUrl,
        siteSettings.activationPhotoUrl,
        siteSettings.ownerPhotoUrl,
        siteSettings.announcementImageUrl,
      ].filter((v) => typeof v === 'string' && v.trim().length > 0).length + bannerCount
    );
  }, [siteSettings, bannerCount]);

  function loadJsonText(rawText: string, sourceLabel: string): unknown | null {
    setParseError(null);
    const trimmed = rawText.trim();
    if (!trimmed) {
      setParsedPayload(null);
      setSelectedFileName('');
      return null;
    }
    try {
      const parsed = JSON.parse(trimmed);
      const preview = summarizeBackupPayload(parsed);
      if (!preview) {
        setParsedPayload(null);
        setParseError('This JSON file does not contain any recognizable Admin Panel backup sections.');
        return null;
      }
      setParsedPayload(parsed);
      setSelectedFileName(sourceLabel);
      return parsed;
    } catch {
      setParsedPayload(null);
      setParseError('Invalid JSON format. Please upload or paste a valid Recovery Kit (.json) file.');
      return null;
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      setParseError('Recovery JSON file exceeds the 50 MB limit.');
      setParsedPayload(null);
      return;
    }
    try {
      const text = await file.text();
      setPasteText('');
      loadJsonText(text, file.name);
    } catch {
      setParseError('Could not read the selected file.');
    }
  }

  async function handleQuickPackSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) {
      setParseError('Photos + AroLinks Pack exceeds the 50 MB limit.');
      return;
    }
    try {
      const text = await file.text();
      const parsed = loadJsonText(text, file.name);
      if (!parsed || typeof parsed !== 'object') return;
      const obj = parsed as Record<string, unknown>;
      const wrapped =
        obj.backup && typeof obj.backup === 'object' && !Array.isArray(obj.backup)
          ? { ...obj, scope: 'photos_arolinks', backup: { ...(obj.backup as Record<string, unknown>), scope: 'photos_arolinks' } }
          : { ...obj, scope: 'photos_arolinks' };
      setParsedPayload(wrapped);
      await onImportAndPushAll(wrapped);
    } catch {
      setParseError('Could not read the selected Photos + AroLinks Pack file.');
    }
  }

  async function handlePushClick() {
    if (!parsedPayload || !summary) return;
    await onImportAndPushAll(parsedPayload);
  }

  return (
    <div className="space-y-6">
      {/* Header & Cloud Sync Health Overview */}
      <div className="rounded-3xl border rkx-border rkx-card p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-cyan-400">
              <DatabaseBackup className="w-5 h-5" />
              <h2 className="text-lg font-black tracking-tight rkx-text-primary">
                Photos, AroLinks API &amp; Full Backup Center
              </h2>
            </div>
            <p className="text-xs rkx-text-muted max-w-2xl leading-relaxed">
              Quickly download or push <strong>only your uploaded photos + AroLinks API URL, Token &amp; Gates</strong>{' '}
              without touching anything else — or export a complete portal Recovery Kit. Uploaded photos save directly
              to Cloud Firestore so they survive server restarts, and keeping a small pack file keeps your private
              AroLinks API token one-click restorable.
            </p>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[11px] font-bold uppercase tracking-wider rkx-text-muted">Live Portal</div>
            <div className="text-sm font-black rkx-text-primary">{siteSettings.brandName || 'RaavanKingX'}</div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {[
            { label: 'Photo Slots', value: String(activePhotoSlots), tone: 'text-cyan-400' },
            { label: 'AroLinks Gates', value: String(arolinksLinks.length), tone: 'text-amber-400' },
            {
              label: 'AroLinks Token',
              value: hasApiToken ? 'Saved' : 'Not Saved',
              tone: hasApiToken ? 'text-emerald-400' : 'text-amber-400',
            },
            { label: 'Brand Logo', value: logoStatus, tone: 'text-cyan-400' },
            { label: 'Custom Books', value: String(customBooks.length), tone: 'text-sky-400' },
            { label: 'Access Keys', value: String(keysCount), tone: 'text-emerald-400' },
            { label: 'Blocked Devices', value: String(blockedCount), tone: 'text-rose-400' },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl border rkx-border rkx-surface p-3 flex flex-col justify-between"
            >
              <span className="text-[10px] font-semibold uppercase tracking-wider rkx-text-muted">
                {stat.label}
              </span>
              <span className={`text-sm font-black mt-1 ${stat.tone}`}>{stat.value}</span>
            </div>
          ))}
        </div>

        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 flex items-start gap-3 text-xs text-amber-800 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
          <p className="leading-relaxed">
            <strong>Kya upload karne ke baad hatega?</strong> Uploaded <strong>photos</strong> (logo, banners, owner &amp;
            activation photos) ab retry ke saath seedha Cloud Firestore me save hote hain (fail hone par saaf warning
            dikhegi), isliye cloud sync succeed hone par restart se nahi hatenge. <strong>AroLinks API URL aur Token</strong>{' '}
            security ke liye sirf server par rakhe jaate hain — host container rebuild hone par server storage reset ho
            sakta hai, isliye niche wala <strong>Photos + AroLinks Pack</strong> download karke rakhna best hai.
          </p>
        </div>
      </div>

      {/* Quick Pack: ONLY Uploaded Photos + AroLinks API & Token */}
      <div className="rounded-3xl border border-cyan-500/40 bg-cyan-500/5 p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-cyan-400">
              <ImageIcon className="w-5 h-5" />
              <KeyRound className="w-4 h-4 text-amber-400" />
              <h3 className="text-base font-black rkx-text-primary">
                Quick Pack: Photos + AroLinks API &amp; Token Only
              </h3>
            </div>
            <p className="text-xs rkx-text-muted max-w-2xl">
              Includes <strong>only</strong> your uploaded logo, loading logo, activation photo, owner photo,
              announcement photo, up to 7 home banners, book covers, AroLinks API URL, API Token, and AroLinks gates.
              Pushing this pack will <strong>never</strong> overwrite your themes, ads, social links, books, keys, or
              blocked devices.
            </p>
          </div>
        </div>

        <input
          ref={quickPackFileRef}
          type="file"
          accept="application/json,.json"
          onChange={(e) => void handleQuickPackSelect(e)}
          className="hidden"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            disabled={saving}
            onClick={() => void onDownloadBackup(true, true, 'photos_arolinks')}
            className="w-full py-3.5 px-5 rounded-2xl rkx-cta-primary font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer transition"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            Download Photos + AroLinks Only (.json)
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => quickPackFileRef.current?.click()}
            className="w-full py-3.5 px-5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer transition"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            Upload &amp; Push Photos + AroLinks Only
          </button>
        </div>
      </div>

      {/* Full Recovery Kit Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Card 1: Full Recovery Kit Download */}
        <div className="rounded-3xl border rkx-border rkx-card p-6 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
                <Download className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-black rkx-text-primary">1. Complete Portal Recovery Kit Download</h3>
                <p className="text-[11px] rkx-text-muted">
                  Packages every Admin Panel setting + all uploaded images into a single <code className="font-mono">.json</code> file.
                </p>
              </div>
            </div>

            <div className="rounded-2xl border rkx-border rkx-surface p-4 space-y-2 text-[11px] rkx-text-muted">
              <div className="flex justify-between">
                <span>Branding, Themes, AdSense &amp; Maintenance</span>
                <span className="font-bold rkx-text-primary">Included</span>
              </div>
              <div className="flex justify-between">
                <span>Home Banners &amp; Social Force Join Channels</span>
                <span className="font-bold rkx-text-primary">
                  {bannerCount} banners · {socialCount} active
                </span>
              </div>
              <div className="flex justify-between">
                <span>Key Verification &amp; AroLinks Config</span>
                <span className="font-bold rkx-text-primary">
                  {keySettings.keyVerificationRequired !== false ? 'Verify ON' : 'Verify OFF'} · {arolinksLinks.length} gates
                </span>
              </div>
              <div className="flex justify-between">
                <span>Cloudflare / Anti-Proxy Shield Rules</span>
                <span className="font-bold rkx-text-primary">Included</span>
              </div>
              <div className="flex justify-between">
                <span>Custom Books, HTML Mocks, Keys &amp; Activations</span>
                <span className="font-bold rkx-text-primary">
                  {customBooks.length} books · {keysCount} keys · {activationsCount} act
                </span>
              </div>
              <div className="flex justify-between">
                <span>Announcements, Loading/Key Voices &amp; Audio</span>
                <span className="font-bold text-emerald-500">Included</span>
              </div>
              <div className="flex justify-between">
                <span>Visitor Traffic Analytics &amp; Likes Stats</span>
                <span className="font-bold text-emerald-500">Included</span>
              </div>
            </div>

            <div className="space-y-3">
              <label className="flex items-start gap-3 cursor-pointer rounded-2xl border rkx-border rkx-surface p-3 hover:border-cyan-500/40 transition">
                <input
                  type="checkbox"
                  checked={includeSecrets}
                  onChange={(e) => setIncludeSecrets(e.target.checked)}
                  className="mt-0.5 accent-cyan-500 w-4 h-4 rounded"
                />
                <div className="space-y-0.5">
                  <div className="text-xs font-bold rkx-text-primary flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                    Include AroLinks API Token &amp; Secret Config
                  </div>
                  <p className="text-[11px] rkx-text-muted">
                    Keep this downloaded file private — do not share it publicly because it contains your live API token.
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-3 cursor-pointer rounded-2xl border rkx-border rkx-surface p-3 hover:border-cyan-500/40 transition">
                <input
                  type="checkbox"
                  checked={includeMedia}
                  onChange={(e) => setIncludeMedia(e.target.checked)}
                  className="mt-0.5 accent-cyan-500 w-4 h-4 rounded"
                />
                <div className="space-y-0.5">
                  <div className="text-xs font-bold rkx-text-primary flex items-center gap-1.5">
                    <ImageIcon className="w-3.5 h-3.5 text-cyan-400" />
                    Include Uploaded Photos &amp; Voice Audio Files
                  </div>
                  <p className="text-[11px] rkx-text-muted">
                    Bundles logo, loading logo, activation photo, owner photo, banners, announcement image, and all uploaded voice MP3/WebM files.
                  </p>
                </div>
              </label>
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void onDownloadBackup(includeSecrets, includeMedia, 'full')}
            className="w-full py-3.5 px-5 rounded-2xl border border-cyan-500/40 bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-600 dark:text-cyan-300 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer transition"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            Download Complete Recovery Kit (.json)
          </button>
        </div>

        {/* Card 2: Upload & Preview Any Kit */}
        <div className="rounded-3xl border rkx-border rkx-card p-6 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                <Upload className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-black rkx-text-primary">2. Upload, Preview &amp; Push Any Backup</h3>
                <p className="text-[11px] rkx-text-muted">
                  Auto-detects both <strong>Photos + AroLinks Pack</strong> and <strong>Full Recovery Kit</strong> files.
                </p>
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleFileSelect(e)}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={saving}
              className="w-full rounded-2xl border-2 border-dashed rkx-border hover:border-emerald-500/50 rkx-surface p-5 text-center transition cursor-pointer flex flex-col items-center gap-2"
            >
              <FileJson className="w-7 h-7 text-emerald-400" />
              <div className="text-xs font-bold rkx-text-primary">
                {selectedFileName ? `Selected: ${selectedFileName}` : 'Choose Backup / Pack (.json) File'}
              </div>
              <div className="text-[11px] rkx-text-muted">Supports Photos + AroLinks Pack &amp; Full Recovery Kit (up to 50 MB)</div>
            </button>

            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowPasteBox((v) => !v)}
                className="flex items-center gap-1.5 text-[11px] font-bold text-cyan-400 hover:underline cursor-pointer"
              >
                {showPasteBox ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                {showPasteBox ? 'Hide JSON Paste Area' : 'Or Paste JSON Here'}
              </button>

              {showPasteBox && (
                <textarea
                  value={pasteText}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPasteText(val);
                    loadJsonText(val, 'Pasted JSON');
                  }}
                  rows={5}
                  placeholder='{"schemaVersion": 2, "scope": "photos_arolinks", "backup": { ... }}'
                  className="w-full rounded-2xl border rkx-border rkx-surface p-3 text-[11px] font-mono rkx-text-primary focus:outline-none focus:border-cyan-500/60"
                />
              )}
            </div>

            {parseError && (
              <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-200 flex items-center gap-2">
                <XCircle className="w-4 h-4 shrink-0 text-rose-500" />
                <span>{parseError}</span>
              </div>
            )}

            {summary && (
              <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs font-black text-emerald-700 dark:text-emerald-300">
                  <span>
                    {summary.scope === 'photos_arolinks'
                      ? 'Photos + AroLinks Only Pack'
                      : `Full Recovery Kit (Schema v${summary.schemaVersion})`}
                  </span>
                  {summary.brandName && <span>{summary.brandName}</span>}
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-emerald-900 dark:text-emerald-100">
                  <span>Images / Logos: {summary.mediaCount}</span>
                  <span>Photo Slots: {summary.photoSlotsCount}</span>
                  <span>API Token: {summary.hasApiToken ? 'Included' : 'Not Included'}</span>
                  <span>API URL: {summary.hasApiUrl ? 'Included' : 'Not Included'}</span>
                  <span>AroLinks Gates: {summary.arolinksCount}</span>
                  {summary.scope === 'full' && (
                    <>
                      <span>Site Settings: {summary.hasSiteSettings ? 'Yes' : 'No'}</span>
                      <span>Key Settings: {summary.hasKeySettings ? 'Yes' : 'No'}</span>
                      <span>Custom Books: {summary.customBooksCount}</span>
                      <span>Access Keys: {summary.keysCount}</span>
                      <span>Activations: {summary.activationsCount}</span>
                      <span>Blocked Devices: {summary.blockedCount}</span>
                      <span>Security Shield: {summary.hasSecurityShield ? 'Yes' : 'No'}</span>
                      <span>Announcements: {summary.announcementsCount}</span>
                      <span>Voice Audio Files: {summary.audioAssetsCount}</span>
                      <span>Loading/Key Voices: {summary.hasVoiceSettings ? 'Yes' : 'No'}</span>
                      <span>Visitor Analytics: {summary.hasTrafficStats ? 'Yes' : 'No'}</span>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={saving || !summary}
            onClick={() => void handlePushClick()}
            className="w-full py-3.5 px-5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-40 cursor-pointer transition"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            {summary?.scope === 'photos_arolinks'
              ? 'Push Photos + AroLinks Live'
              : 'One-Click Push All Live'}
          </button>
        </div>
      </div>

      {/* Card 3: Instant Mirror Current Live Data to Cloud Firestore */}
      <div className="rounded-3xl border rkx-border rkx-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <CloudUpload className="w-4 h-4 text-sky-400" />
            <h3 className="text-sm font-black rkx-text-primary">
              3. Push Current Live Data to Cloud (Firestore)
            </h3>
          </div>
          <p className="text-xs rkx-text-muted max-w-2xl">
            Without downloading or re-uploading a file, immediately mirror all live Site Settings, Logos, Key Rules,
            AroLinks Gates, Custom Books, Blocked Devices, Broadcast Banner, <strong>Announcements, Loading/Key Voices &amp;
            Voice Audio Files</strong> directly into Cloud Firestore so they survive server restarts.
          </p>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => void onPushCurrentToCloud()}
          className="px-5 py-3 rounded-2xl border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 text-sky-600 dark:text-sky-300 font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 shrink-0 disabled:opacity-50 cursor-pointer transition"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
          Push Live Data to Cloud
        </button>
      </div>

      {/* Step-by-Step Live Push Status Checklist */}
      {pushProgress.length > 0 && (
        <div className="rounded-3xl border rkx-border rkx-card p-6 space-y-3">
          <h3 className="text-sm font-black rkx-text-primary">Live Push Status Checklist</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {pushProgress.map((step) => (
              <div
                key={step.label}
                className={`rounded-2xl border p-3 flex items-start justify-between gap-3 text-xs ${
                  step.status === 'done'
                    ? 'border-emerald-500/35 bg-emerald-500/10'
                    : step.status === 'error'
                      ? 'border-rose-500/35 bg-rose-500/10'
                      : step.status === 'running'
                        ? 'border-cyan-500/40 bg-cyan-500/10'
                        : 'rkx-border rkx-surface'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  {step.status === 'done' && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  )}
                  {step.status === 'error' && (
                    <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                  )}
                  {step.status === 'running' && (
                    <Loader2 className="w-4 h-4 text-cyan-400 animate-spin shrink-0 mt-0.5" />
                  )}
                  {step.status === 'pending' && (
                    <span className="w-3.5 h-3.5 rounded-full border-2 border-slate-500/50 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className="font-bold rkx-text-primary">{step.label}</div>
                    {step.detail && (
                      <div className="text-[11px] rkx-text-muted break-words mt-0.5">{step.detail}</div>
                    )}
                  </div>
                </div>
                <span className="text-[10px] font-bold uppercase tracking-wider rkx-text-muted shrink-0">
                  {step.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
