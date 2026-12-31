import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Ban,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  Download,
  Image,
  ImagePlus,
  Instagram,
  KeyRound,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  Megaphone,
  MessageCircle,
  Palette,
  Plus,
  Power,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Type,
  Upload,
  User as UserIcon,
  UserCheck,
  Users,
  XCircle,
  Youtube,
} from 'lucide-react';
import {
  OperationType,
  db,
  getAppCheckHeaders,
  handleFirestoreError,
  signInAdminWithGoogle,
  signOutAdmin,
} from '../lib/firebase';
import { DEFAULT_LOGO_URL, handleBannerError, handleLogoError } from '../lib/url';
import { mergeExternalLinksWithCatalog } from '../data/verifiedFreeLinks';
import type {
  AccessKeyRecord,
  AdminAnnouncementItem,
  AdminMemberRecord,
  AdminStats,
  AroLinksLinkItem,
  BackgroundVoiceSettings,
  BlockedDeviceRecord,
  CategorySettings,
  CustomBookRecord,
  ExternalMockLinkItem,
  HomeBannerSlide,
  IntegrationStatus,
  KeyActivationRecord,
  KeyAuditLogRecord,
  KeySessionView,
  KeySettings,
  LiveVisitorRecord,
  PortalBroadcastPayload,
  SecurityShieldConfig,
  ShieldTelemetrySnapshot,
  SiteFontFamily,
  SiteLoadingAnimation,
  SiteSettings,
  SiteTextAccent,
  SiteThemeMode,
  SocialGateChannel,
} from '../types/raavankingx';
import { AdminAdsTab } from './AdminAdsTab';
import { AdminAnalyticsTab } from './AdminAnalyticsTab';
import { AdminAnnouncementsTab } from './AdminAnnouncementsTab';
import { AdminBackupTab, type BackupPushStep } from './AdminBackupTab';
import { AdminCategoriesTab, type CategoryCatalogBook } from './AdminCategoriesTab';
import { AdminContentTab, type CatalogBookSummary, type HtmlMockImportPayload } from './AdminContentTab';
import { AdminExternalLinksTab } from './AdminExternalLinksTab';
import { AdminSecurityTab } from './AdminSecurityTab';
import { DEFAULT_AD_PLACEMENTS, DEFAULT_ADSENSE_CLIENT_ID, isValidAdClientId } from './AdSenseSlot';
import { BrandMark } from './BrandMark';
import { TelegramGateModal } from './TelegramGateModal';
import { ThemeSwitcher } from './ThemeSwitcher';

interface AdminPanelProps {
  user: User | null;
  siteSettings: SiteSettings;
  keySettings: KeySettings;
  themeMode: SiteThemeMode;
  textAccent: SiteTextAccent;
  onChangeTheme: (mode: SiteThemeMode) => void;
  onToggleAccent: (accent: SiteTextAccent) => void;
  onConfigUpdated: () => Promise<void>;
  onBackToSite: () => void;
}

type AdminTab =
  | 'overview'
  | 'analytics'
  | 'announcements'
  | 'branding'
  | 'ads'
  | 'keys'
  | 'arolinks'
  | 'free_access'
  | 'content'
  | 'categories'
  | 'free_links'
  | 'security'
  | 'backup'
  | 'history';
type KeyFilter = 'all' | 'active' | 'unused' | 'expired' | 'revoked';

const DURATION_PRESETS = [
  { label: '1 Day', days: 1 },
  { label: '7 Days', days: 7 },
  { label: '15 Days', days: 15 },
  { label: '30 Days', days: 30 },
  { label: '90 Days', days: 90 },
  { label: '180 Days', days: 180 },
  { label: '365 Days', days: 365 },
  { label: 'Lifetime', days: 0 },
];

function hydrateSiteBanners(site: SiteSettings): SiteSettings {
  const existing = Array.isArray(site.homeBanners) ? site.homeBanners.filter((b) => b?.imageUrl) : [];
  if (existing.length === 0 && site.homeBannerUrl) {
    return {
      ...site,
      homeBanners: [
        {
          id: 'banner_1',
          imageUrl: site.homeBannerUrl,
          title: site.homeBannerTitle || '',
          linkUrl: '',
        },
      ],
    };
  }
  return { ...site, homeBanners: existing.slice(0, 7) };
}

const SAFE_URL_RULE_REGEX =
  /^(\/[a-zA-Z0-9_.\-][a-zA-Z0-9_.\-/]*(\?[a-zA-Z0-9_.\-=&%]+)?|[hH][tT][tT][pP][sS]?:\/\/[a-zA-Z0-9._-]+(:[0-9]+)?([/?#][^\s]*)?)$/;

function normalizeAdminExternalUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.replace(/[\r\n\t]+/g, '').trim();
  if (!trimmed) return '';
  if (/^javascript:|^data:|^vbscript:|^\/\//i.test(trimmed)) return '';
  if (trimmed.startsWith('/')) return trimmed.replace(/\s+/g, '');
  if (/^https?:\/\//i.test(trimmed)) return trimmed.replace(/\s+/g, '');
  return `https://${trimmed.replace(/\s+/g, '')}`;
}

function isRuleSafeUrlOrEmpty(val: string, maxLen: number): boolean {
  if (typeof val !== 'string' || val.length > maxLen) return false;
  return val === '' || SAFE_URL_RULE_REGEX.test(val);
}

function normalizeLoadingDurationSec(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(15, Math.floor(n));
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read selected image.'));
    reader.readAsDataURL(blob);
  });
}

async function compressImageForGlobalStore(
  file: Blob,
  kind: 'logo' | 'loading_logo' | 'activation_photo' | 'owner_photo' | 'banner' | 'announcement' | 'asset'
): Promise<string> {
  const mime = (file.type || 'image/png').toLowerCase();
  if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(mime)) {
    throw new Error('Please select a PNG, JPG, WebP, or GIF image.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Each image must be smaller than 10 MB.');
  }

  // Keep already-compact images intact directly (avoids unnecessary canvas re-encoding or black transparency artifacts)
  if (file.size <= 325_000) {
    const direct = await readBlobAsDataUrl(file);
    const b64 = direct.split(',')[1] || '';
    if (b64.length >= 10 && b64.length <= 440_000) {
      return direct;
    }
  }

  const objUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new window.Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Selected file is not a valid image.'));
      el.src = objUrl;
    });
    if (typeof img.decode === 'function') {
      await img.decode().catch(() => undefined);
    }

    const isIconKind = kind === 'logo' || kind === 'loading_logo' || kind === 'owner_photo';
    let maxDim = isIconKind ? 512 : 1280;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas is unavailable for image processing.');
    }

    for (let pass = 0; pass < 4; pass++) {
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
      const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
      canvas.width = w;
      canvas.height = h;

      // Try lossless/alpha-friendly PNG/WebP first on clean transparent canvas
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);

      for (const fmt of ['image/webp', 'image/png'] as const) {
        for (const q of fmt === 'image/png' ? [1] : [0.88, 0.78, 0.66, 0.54]) {
          const out = canvas.toDataURL(fmt, q);
          const match = /^data:image\/(webp|png);base64,([A-Za-z0-9+/=]+)$/.exec(out);
          if (match && match[2].length <= 440_000) {
            return out;
          }
        }
      }

      // When falling back to JPEG, fill a white backing first so transparent PNGs never turn solid black
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      for (const q of [0.86, 0.76, 0.64, 0.52, 0.4]) {
        const out = canvas.toDataURL('image/jpeg', q);
        const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(out);
        if (match && match[1].length <= 440_000) {
          return out;
        }
      }
      maxDim = Math.max(256, Math.round(maxDim * 0.75));
    }

    throw new Error('Image is too complex to compress under the 440 KB cloud sync limit.');
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

export function AdminPanel({
  user,
  siteSettings,
  keySettings,
  themeMode,
  textAccent,
  onChangeTheme,
  onToggleAccent,
  onConfigUpdated,
  onBackToSite,
}: AdminPanelProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const dirtySiteRef = useRef(false);
  const dirtyKeyRef = useRef(false);
  const [localSite, setLocalSiteState] = useState<SiteSettings>(() => hydrateSiteBanners(siteSettings));
  const [localKey, setLocalKeyState] = useState<KeySettings>(keySettings);

  const setLocalSite = useCallback((next: React.SetStateAction<SiteSettings>) => {
    dirtySiteRef.current = true;
    setLocalSiteState(next);
  }, []);

  const setLocalKey = useCallback((next: React.SetStateAction<KeySettings>) => {
    dirtyKeyRef.current = true;
    setLocalKeyState(next);
  }, []);

  const [links, setLinks] = useState<AroLinksLinkItem[]>([]);

  const [stats, setStats] = useState<AdminStats>({
    totalGeneratedKeys: 0,
    totalActiveKeys: 0,
    totalExpiredKeys: 0,
    totalUnusedKeys: 0,
    totalGenerationSessions: 0,
    completedSessions: 0,
    incompleteSessions: 0,
    blockedBotAttempts: 0,
    liveVisitorCount: 0,
    customBookCount: 0,
    blockedDeviceCount: 0,
  });
  const [keys, setKeys] = useState<AccessKeyRecord[]>([]);
  const [sessions, setSessions] = useState<KeySessionView[]>([]);
  const [activations, setActivations] = useState<KeyActivationRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<KeyAuditLogRecord[]>([]);
  const [integration, setIntegration] = useState<IntegrationStatus | null>(null);
  const [liveVisitors, setLiveVisitors] = useState<LiveVisitorRecord[]>([]);
  const [customBooks, setCustomBooks] = useState<CustomBookRecord[]>([]);
  const [catalogBooks, setCatalogBooks] = useState<CatalogBookSummary[]>([]);
  const [blockedDevices, setBlockedDevices] = useState<BlockedDeviceRecord[]>([]);
  const [adminMembers, setAdminMembers] = useState<AdminMemberRecord[]>([]);
  const [bootstrapEmails, setBootstrapEmails] = useState<string[]>(['adarshshuklaa1000@gmail.com']);
  const [shieldData, setShieldData] = useState<ShieldTelemetrySnapshot | null>(null);
  const [liveBroadcast, setLiveBroadcast] = useState<PortalBroadcastPayload | null>(null);
  const [broadcastMsg, setBroadcastMsg] = useState('');
  const [broadcastStyle, setBroadcastStyle] = useState<'info' | 'urgent' | 'gold'>('info');
  const [selectedKeyCodes, setSelectedKeyCodes] = useState<string[]>([]);
  const [loadingBooks, setLoadingBooks] = useState(false);
  const [unauthorizedMsg, setUnauthorizedMsg] = useState<string | null>(null);

  const [loadingData, setLoadingData] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pushProgress, setPushProgress] = useState<BackupPushStep[]>([]);
  const [uploadingKind, setUploadingKind] = useState<
    'logo' | 'loading_logo' | 'activation_photo' | 'owner_photo' | 'banner' | 'announcement' | null
  >(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Hidden file input refs for direct image upload
  const logoFileRef = useRef<HTMLInputElement | null>(null);
  const loadingLogoFileRef = useRef<HTMLInputElement | null>(null);
  const activationPhotoFileRef = useRef<HTMLInputElement | null>(null);
  const ownerPhotoFileRef = useRef<HTMLInputElement | null>(null);
  const bannerFileRef = useRef<HTMLInputElement | null>(null);
  const announcementFileRef = useRef<HTMLInputElement | null>(null);

  // AroLinks API URL + Token (stored on server + admin-only Firestore Cloud Vault)
  const [apiUrlInput, setApiUrlInput] = useState('');
  const [apiTokenInput, setApiTokenInput] = useState('');
  const [hasSavedToken, setHasSavedToken] = useState(false);
  const [tokenPreview, setTokenPreview] = useState('');
  const [vaultStatus, setVaultStatus] = useState<'checking' | 'synced' | 'missing' | 'restoring' | 'error'>('checking');
  const [vaultApiUrl, setVaultApiUrl] = useState('');
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [copiedSecretName, setCopiedSecretName] = useState<string | null>(null);
  const [categorySettings, setCategorySettings] = useState<CategorySettings>({
    gateEnabled: false,
    pickerLayout: 'horizontal',
    defaultExamLayout: 'horizontal',
    categories: [],
    bookMetaOverrides: {},
  });
  const [externalLinks, setExternalLinks] = useState<ExternalMockLinkItem[]>([]);

  // Advanced Key Manager state
  const [manualDays, setManualDays] = useState(7);
  const [manualIsLifetime, setManualIsLifetime] = useState(false);
  const [manualCustomExpiry, setManualCustomExpiry] = useState('');
  const [manualMaxActivations, setManualMaxActivations] = useState(1);
  const [manualDeviceId, setManualDeviceId] = useState('');
  const [bulkCount, setBulkCount] = useState(1);
  const [keyPrefix, setKeyPrefix] = useState('RKX');
  const [customKeyCode, setCustomKeyCode] = useState('');
  const [autoActivateOnCreate, setAutoActivateOnCreate] = useState(true);
  const [lastBatchKeys, setLastBatchKeys] = useState<AccessKeyRecord[]>([]);
  const [keySearch, setKeySearch] = useState('');
  const [keyFilter, setKeyFilter] = useState<KeyFilter>('all');

  // Free Access form
  const [searchDevice, setSearchDevice] = useState('');
  const [freeDeviceId, setFreeDeviceId] = useState('');
  const [freeExpiry, setFreeExpiry] = useState('');

  // Custom Ad Page Count
  const [customPageInput, setCustomPageInput] = useState(keySettings.adPageCount);

  useEffect(() => {
    if (!dirtySiteRef.current) {
      setLocalSiteState(hydrateSiteBanners(siteSettings));
    }
  }, [siteSettings]);

  useEffect(() => {
    if (!dirtyKeyRef.current) {
      setLocalKeyState(keySettings);
      setCustomPageInput(keySettings.adPageCount);
    }
  }, [keySettings]);

  const adminFetch = useCallback(
    async (url: string, options: RequestInit = {}) => {
      if (!user) throw new Error('Sign in required');
      const [token, appCheckHeaders] = await Promise.all([user.getIdToken(), getAppCheckHeaders()]);
      const res = await fetch(url, {
        ...options,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...appCheckHeaders,
          ...(options.headers || {}),
        },
      });
      const raw = await res.text();
      let data: any = {};
      try {
        data = raw ? JSON.parse(raw) : {};
      } catch {
        throw new Error(`Server returned HTTP ${res.status}${raw ? `: ${raw.slice(0, 120)}` : ''}`);
      }
      if (!res.ok) {
        const err = new Error(data.error || `Request failed (${res.status})`) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      return data;
    },
    [user]
  );

  const loadBooksWorkspace = useCallback(async () => {
    if (!user) return;
    setLoadingBooks(true);
    try {
      const res = await adminFetch('/api/admin/books');
      setCustomBooks(res.customBooks || []);
      setCatalogBooks(res.catalogBooks || []);
    } catch {
      // non-fatal catalog error
    } finally {
      setLoadingBooks(false);
    }
  }, [adminFetch, user]);

  const loadAdminWorkspace = useCallback(async () => {
    if (!user) return;
    setLoadingData(true);
    setErrorMsg(null);
    setUnauthorizedMsg(null);
    try {
      let firestoreLinks: AroLinksLinkItem[] = [];
      try {
        const q = query(collection(db, 'arolinksLinks'), orderBy('sequence', 'asc'), limit(50));
        const snap = await getDocs(q);
        firestoreLinks = snap.docs.map((d) => {
          const raw = d.data();
          return {
            id: d.id,
            label: String(raw.label || ''),
            destinationUrl: String(raw.destinationUrl || ''),
            sequence: Number(raw.sequence || 1),
            enabled: Boolean(raw.enabled),
            customAlias: raw.customAlias ? String(raw.customAlias) : '',
            apiOptions: raw.apiOptions ? String(raw.apiOptions) : '',
          };
        });
      } catch {
        // Fallback smoothly to overview.arolinksLinks if Firestore rules restrict list
      }

      const [overview, teamRes, categoriesRes, extLinksRes, vaultSnap, fsCatSnap, fsExtSnap] = await Promise.all([
        adminFetch('/api/admin/overview'),
        adminFetch('/api/admin/team').catch(() => null),
        adminFetch('/api/admin/categories').catch(() => null),
        adminFetch('/api/admin/external-links').catch(() => null),
        getDoc(doc(db, 'arolinksSettings', 'main')).catch(() => null),
        getDoc(doc(db, 'categorySettings', 'main')).catch(() => null),
        getDocs(query(collection(db, 'externalMockLinks'), limit(100))).catch(() => null),
      ]);

      setStats(overview.stats);
      setKeys(overview.keys || []);
      setSessions(overview.sessions || []);
      setActivations(overview.activations || []);
      setAuditLogs(overview.auditLogs || []);
      setIntegration(overview.integration || null);
      setLiveVisitors(overview.liveVisitors || []);
      setCustomBooks(overview.customBooks || []);
      setBlockedDevices(overview.blockedDevices || []);
      setAdminMembers(overview.adminMembers || []);
      if (overview.liveBroadcast) {
        setLiveBroadcast(overview.liveBroadcast);
        if (overview.liveBroadcast.message) {
          setBroadcastMsg((prev) => prev || overview.liveBroadcast.message);
        }
      }
      if (teamRes?.bootstrapEmails) {
        setBootstrapEmails(teamRes.bootstrapEmails);
      }
      const serverLinks: AroLinksLinkItem[] = Array.isArray(overview.arolinksLinks)
        ? overview.arolinksLinks
        : [];
      setLinks(firestoreLinks.length > 0 ? firestoreLinks : serverLinks);

      if (fsCatSnap?.exists()) {
        const fc = fsCatSnap.data();
        setCategorySettings({
          gateEnabled: Boolean(fc.gateEnabled),
          pickerLayout: fc.pickerLayout === 'vertical' ? 'vertical' : 'horizontal',
          defaultExamLayout: fc.defaultExamLayout === 'vertical' ? 'vertical' : 'horizontal',
          categories: Array.isArray(fc.categories) ? fc.categories : [],
          bookMetaOverrides:
            fc.bookMetaOverrides && typeof fc.bookMetaOverrides === 'object' ? fc.bookMetaOverrides : {},
        });
      } else if (categoriesRes?.categorySettings) {
        setCategorySettings(categoriesRes.categorySettings as CategorySettings);
      }

      const serverExtLinks: ExternalMockLinkItem[] = Array.isArray(extLinksRes?.links)
        ? (extLinksRes.links as ExternalMockLinkItem[])
        : [];
      const fsExtLinks: ExternalMockLinkItem[] =
        fsExtSnap && !fsExtSnap.empty
          ? fsExtSnap.docs.map((d) => {
              const raw = d.data();
              return {
                id: d.id,
                title: String(raw.title || 'Free Mock Test'),
                category: String(raw.category || 'General'),
                description: String(raw.description || ''),
                url: String(raw.url || ''),
                logoUrl: String(raw.logoUrl || ''),
                thumbnailUrl: String(raw.thumbnailUrl || ''),
                badgeText: String(raw.badgeText || 'FREE'),
                layoutOrder: Number(raw.layoutOrder || 0),
                enabled: Boolean(raw.enabled),
              };
            })
          : [];
      setExternalLinks(mergeExternalLinksWithCatalog(fsExtLinks, serverExtLinks));

      const serverUrl = overview.arolinksCredentials?.apiUrl || '';
      const serverHasToken = Boolean(overview.arolinksCredentials?.hasToken);
      const serverPreview = overview.arolinksCredentials?.tokenPreview || '';
      const tokenDecryptFailed = Boolean(overview.integration?.tokenDecryptFailed);
      setApiUrlInput(serverUrl);
      setHasSavedToken(serverHasToken);
      setTokenPreview(serverPreview);

      const vaultData = vaultSnap?.exists() ? vaultSnap.data() : null;
      const vUrl = typeof vaultData?.apiUrl === 'string' ? vaultData.apiUrl.trim() : '';
      const vToken = typeof vaultData?.apiToken === 'string' ? vaultData.apiToken.trim() : '';
      setVaultApiUrl(vUrl);
      setVaultError(null);

      if (vUrl && vToken) {
        if (!serverHasToken || !serverUrl || tokenDecryptFailed) {
          setVaultStatus('restoring');
          try {
            const restored = await adminFetch('/api/admin/arolinks/credentials', {
              method: 'POST',
              body: JSON.stringify({ apiUrl: vUrl, apiToken: vToken, autoRestore: true }),
            });
            setApiUrlInput(vUrl);
            setHasSavedToken(Boolean(restored.arolinksCredentials?.hasToken));
            setTokenPreview(restored.arolinksCredentials?.tokenPreview || '');
            setIntegration(restored.integration || overview.integration || null);
            setVaultStatus('synced');
            setNotice('AroLinks API URL & Token auto-restored from Cloud Vault after server restart.');
          } catch (restoreErr) {
            setVaultStatus('error');
            setVaultError(
              restoreErr instanceof Error ? restoreErr.message : 'Auto-restore from Cloud Vault failed.'
            );
          }
        } else {
          setVaultStatus('synced');
        }
      } else if (overview.integration?.arolinksSource === 'env') {
        setVaultStatus('synced');
      } else {
        setVaultStatus('missing');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load admin workspace';
      if ((err as { status?: number })?.status === 403) {
        setUnauthorizedMsg(msg);
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setLoadingData(false);
    }
  }, [user, adminFetch]);

  useEffect(() => {
    if (user) {
      void loadAdminWorkspace();
      void loadBooksWorkspace();
    }
  }, [user, loadAdminWorkspace, loadBooksWorkspace]);

  // Poll real-time connected visitors every 6 seconds while inside Admin Panel
  useEffect(() => {
    if (!user || unauthorizedMsg) return;
    const timer = window.setInterval(() => {
      void adminFetch('/api/admin/live-visitors')
        .then((res) => {
          if (Array.isArray(res.visitors)) {
            setLiveVisitors(res.visitors);
            setStats((prev) => ({ ...prev, liveVisitorCount: res.visitors.length }));
          }
          if (res.liveBroadcast) {
            setLiveBroadcast(res.liveBroadcast);
          }
        })
        .catch(() => undefined);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [adminFetch, unauthorizedMsg, user]);

  function copyText(text: string, id: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  }

  async function syncAllToServer(
    nextSite: SiteSettings,
    nextKey: KeySettings,
    nextLinks: AroLinksLinkItem[]
  ) {
    await adminFetch('/api/admin/sync-config', {
      method: 'POST',
      body: JSON.stringify({
        siteSettings: nextSite,
        keySettings: nextKey,
        arolinksLinks: nextLinks,
      }),
    });
    await onConfigUpdated();
  }

  async function persistImageGlobally(
    dataUrl: string,
    kind: 'logo' | 'loading_logo' | 'activation_photo' | 'owner_photo' | 'banner' | 'announcement' | 'asset'
  ): Promise<string> {
    if (!user) throw new Error('Admin sign-in is required to upload images.');
    const normalizedInput = dataUrl.trim().replace(/^data:image\/jpg;base64,/i, 'data:image/jpeg;base64,');
    const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i.exec(normalizedInput);
    if (!match) {
      throw new Error('Processed image could not be encoded for cloud storage.');
    }
    const mimeType = match[1].toLowerCase();
    const dataBase64 = match[2];
    if (dataBase64.length < 10 || dataBase64.length > 480_000) {
      throw new Error('Processed image exceeds Firestore storage limit (480 KB).');
    }

    const randHex = Math.random().toString(36).slice(2, 10);
    const assetId = `${kind}_${Date.now()}_${randHex}`.replace(/[^a-zA-Z0-9_-]/g, '_');

    let serverMediaUrl = '';
    try {
      const serverRes = await adminFetch('/api/admin/upload-image', {
        method: 'POST',
        body: JSON.stringify({ dataUrl: normalizedInput, kind, assetId }),
      });
      if (typeof serverRes.url === 'string' && serverRes.url) {
        serverMediaUrl = serverRes.url;
      }
    } catch {
      // continue to Firestore upload fallback
    }

    let cloudErr = '';
    try {
      await setDoc(doc(db, 'publicAssets', assetId), {
        kind,
        mimeType,
        dataBase64,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      });
      return `/api/media/${assetId}`;
    } catch (firstErr) {
      try {
        await user.getIdToken(true);
        await setDoc(doc(db, 'publicAssets', assetId), {
          kind,
          mimeType,
          dataBase64,
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        });
        return `/api/media/${assetId}`;
      } catch (retryErr) {
        cloudErr =
          retryErr instanceof Error
            ? retryErr.message
            : firstErr instanceof Error
              ? firstErr.message
              : 'Cloud Firestore write failed';
      }
      if (serverMediaUrl) {
        setErrorMsg(
          `Photo uploaded to server only — Cloud Firestore backup failed (${cloudErr}). It may disappear after restart. Retry or download Photos + AroLinks Pack in Backup & Push All.`
        );
        return serverMediaUrl;
      }
      throw new Error(`Could not upload image to cloud or server storage (${cloudErr}).`);
    }
  }

  async function maybeMigrateLegacyUpload(
    url: string,
    kind: 'logo' | 'loading_logo' | 'activation_photo' | 'owner_photo' | 'banner' | 'announcement'
  ): Promise<string> {
    const trimmed = url.trim();
    if (!trimmed.startsWith('/uploads/')) return trimmed;
    try {
      const res = await fetch(trimmed, { cache: 'no-store' });
      const cc = (res.headers.get('cache-control') || '').toLowerCase();
      if (!res.ok || cc.includes('no-cache')) {
        return trimmed;
      }
      const blob = await res.blob();
      const dataUrl = await compressImageForGlobalStore(blob, kind);
      return await persistImageGlobally(dataUrl, kind);
    } catch {
      return trimmed;
    }
  }

  async function normalizeMediaUrlForSave(
    rawUrl: string,
    kind: 'logo' | 'loading_logo' | 'activation_photo' | 'owner_photo' | 'banner' | 'announcement',
    fallback = ''
  ): Promise<string> {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) return fallback;
    if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) {
      try {
        const res = await fetch(trimmed);
        const blob = await res.blob();
        const compressed = await compressImageForGlobalStore(blob, kind);
        return await persistImageGlobally(compressed, kind);
      } catch {
        return fallback;
      }
    }
    const migrated = await maybeMigrateLegacyUpload(trimmed, kind);
    const normalized = normalizeAdminExternalUrl(migrated);
    if (!normalized || !isRuleSafeUrlOrEmpty(normalized, 500)) {
      return fallback;
    }
    return normalized.slice(0, 500);
  }

  async function handleSaveSiteSettings(overrideSite?: SiteSettings, successText?: string) {
    if (!user) return;
    const target = overrideSite || localSite;
    setSaving(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const gateSeconds = Math.max(1, Math.min(30, Math.floor(Number(target.telegramGateSeconds || 5))));
      const loadingDurationSeconds = normalizeLoadingDurationSec(target.loadingDurationSeconds);

      const migratedLogoUrl = await normalizeMediaUrlForSave(target.logoUrl || DEFAULT_LOGO_URL, 'logo', DEFAULT_LOGO_URL);
      const migratedLoadingLogoUrl = await normalizeMediaUrlForSave(target.loadingLogoUrl || '', 'loading_logo', '');
      const migratedActivationPhotoUrl = await normalizeMediaUrlForSave(target.activationPhotoUrl || '', 'activation_photo', '');
      const migratedOwnerPhotoUrl = await normalizeMediaUrlForSave(target.ownerPhotoUrl || '', 'owner_photo', '');
      const migratedAnnImgUrl = await normalizeMediaUrlForSave(target.announcementImageUrl || '', 'announcement', '');

      const rawBanners = Array.isArray(target.homeBanners) ? target.homeBanners.slice(0, 7) : [];
      const cleanBanners: HomeBannerSlide[] = (
        await Promise.all(
          rawBanners.map(async (b, idx) => {
            const migratedImg = await normalizeMediaUrlForSave(String(b?.imageUrl || ''), 'banner', '');
            return {
              id: String(b?.id || `banner_${idx + 1}`).slice(0, 64),
              imageUrl: migratedImg.slice(0, 500),
              title: String(b?.title || '').trim().slice(0, 140),
              subtitle: String(b?.subtitle || '').trim().slice(0, 200),
              textStyle: (
                b?.textStyle === 'red_white' ||
                b?.textStyle === 'orange' ||
                b?.textStyle === 'gold'
                  ? b.textStyle
                  : 'white'
              ) as HomeBannerSlide['textStyle'],
              textPosition: (b?.textPosition === 'center' ? 'center' : 'bottom') as HomeBannerSlide['textPosition'],
              linkUrl: (() => {
                const n = normalizeAdminExternalUrl(b?.linkUrl || '').slice(0, 300);
                return isRuleSafeUrlOrEmpty(n, 300) ? n : '';
              })(),
            };
          })
        )
      )
        .filter((b) => Boolean(b.imageUrl) && isRuleSafeUrlOrEmpty(b.imageUrl, 500))
        .slice(0, 7);

      const cleanChannels: SocialGateChannel[] = (
        Array.isArray(target.socialGateChannels) ? target.socialGateChannels : []
      )
        .map((c, idx) => ({
          id: String(c?.id || `ch_${idx + 1}`).slice(0, 48),
          platform: (
            c?.platform === 'youtube' ||
            c?.platform === 'instagram' ||
            c?.platform === 'whatsapp' ||
            c?.platform === 'custom'
              ? c.platform
              : 'telegram'
          ) as SocialGateChannel['platform'],
          title: String(c?.title || 'Official Channel').trim().slice(0, 80),
          description: String(c?.description || '').trim().slice(0, 160),
          buttonText: String(c?.buttonText || 'JOIN NOW').trim().slice(0, 40),
          url: normalizeAdminExternalUrl(c?.url || '').slice(0, 300),
          enabled: c?.enabled !== false,
        }))
        .filter((c) => Boolean(c.url) && isRuleSafeUrlOrEmpty(c.url, 300))
        .slice(0, 10);

      const safeTheme: SiteThemeMode =
        target.themeMode === 'white' ||
        target.themeMode === 'black' ||
        target.themeMode === 'red_white'
          ? target.themeMode
          : 'obsidian';
      const safeAccent: SiteTextAccent =
        target.textAccent === 'orange' ||
        target.textAccent === 'red' ||
        target.textAccent === 'white'
          ? target.textAccent
          : 'default';
      const safeFont: SiteFontFamily =
        target.fontFamily === 'editorial' ||
        target.fontFamily === 'condensed' ||
        target.fontFamily === 'clean' ||
        target.fontFamily === 'mono'
          ? target.fontFamily
          : 'modern';

      const safeLoadingAnim: SiteLoadingAnimation =
        target.loadingAnimation === 'pulse' ||
        target.loadingAnimation === 'flip3d' ||
        target.loadingAnimation === 'float' ||
        target.loadingAnimation === 'radar' ||
        target.loadingAnimation === 'none'
          ? target.loadingAnimation
          : 'orbit';

      const cleanSocialUrl = (val: unknown): string => {
        const normalized = normalizeAdminExternalUrl(val).slice(0, 300);
        return isRuleSafeUrlOrEmpty(normalized, 300) ? normalized : '';
      };

      const rawAdClient = typeof target.adsenseClientId === 'string' ? target.adsenseClientId.trim() : DEFAULT_ADSENSE_CLIENT_ID;
      const cleanAdClient = rawAdClient === '' ? '' : isValidAdClientId(rawAdClient) ? rawAdClient : DEFAULT_ADSENSE_CLIENT_ID;
      const cleanAdsTxt = (
        typeof target.adsTxtContent === 'string'
          ? target.adsTxtContent
          : cleanAdClient
            ? `google.com, ${cleanAdClient.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0`
            : ''
      )
        .replace(/[<>]/g, '')
        .slice(0, 2000);
      const rawPlacements = Array.isArray(target.adsPlacements) ? target.adsPlacements : DEFAULT_AD_PLACEMENTS;
      const cleanPlacements = DEFAULT_AD_PLACEMENTS.map((def) => {
        const match = rawPlacements.find((p) => p?.id === def.id);
        const slotNum = (match?.slotId || '').replace(/\D+/g, '').slice(0, 24);
        const fmt =
          match?.format === 'horizontal' || match?.format === 'rectangle' || match?.format === 'fluid'
            ? match.format
            : def.format;
        return {
          id: def.id,
          label: (match?.label || def.label).trim().slice(0, 80) || def.label,
          enabled: match ? Boolean(match.enabled) : def.enabled,
          slotId: /^\d{6,24}$/.test(slotNum) ? slotNum : '',
          format: fmt,
          responsive: match ? match.responsive !== false : true,
        };
      });

      const sanitizedTarget: SiteSettings = {
        ...target,
        brandName: (target.brandName.trim() || 'RaavanKingX').slice(0, 60),
        poweredByText: (target.poweredByText.trim() || 'Powered by RaavanKingX').slice(0, 80),
        logoUrl: (migratedLogoUrl || DEFAULT_LOGO_URL).slice(0, 500),
        loadingLogoUrl: migratedLoadingLogoUrl.slice(0, 500),
        loadingAnimation: safeLoadingAnim,
        loadingDurationSeconds,
        activationPhotoUrl: migratedActivationPhotoUrl.slice(0, 500),
        themeMode: safeTheme,
        textAccent: safeAccent,
        fontFamily: safeFont,
        forceGlobalTheme: Boolean(target.forceGlobalTheme),
        homeBanners: cleanBanners,
        homeBannerUrl: cleanBanners[0]?.imageUrl || '',
        homeBannerTitle: (cleanBanners[0]?.title || target.homeBannerTitle || '').slice(0, 140),
        maintenanceTitle: (target.maintenanceTitle || '').slice(0, 120),
        maintenanceMessage: (target.maintenanceMessage || '').slice(0, 500),
        announcementTitle: (target.announcementTitle || '').slice(0, 120),
        announcementBody: (target.announcementBody || '').slice(0, 600),
        announcementImageUrl: migratedAnnImgUrl.slice(0, 500),
        announcementBlink: Boolean(target.announcementBlink),
        announcementStyle:
          target.announcementStyle === 'urgent' || target.announcementStyle === 'gold'
            ? target.announcementStyle
            : 'cyan',
        announcementPublishedAt: (target.announcementPublishedAt || '').slice(0, 60),
        liveBannerEnabled: Boolean(target.liveBannerEnabled),
        liveBannerText: (target.liveBannerText || '').slice(0, 240),
        liveBannerStyle:
          target.liveBannerStyle === 'urgent' || target.liveBannerStyle === 'gold'
            ? target.liveBannerStyle
            : 'info',
        liveBannerUpdatedAt: (target.liveBannerUpdatedAt || '').slice(0, 60),
        hiddenBookIds: Array.isArray(target.hiddenBookIds) ? target.hiddenBookIds : [],
        telegramEnabled: Boolean(target.telegramEnabled),
        telegramGateEnabled: Boolean(target.telegramGateEnabled),
        telegramGateSeconds: gateSeconds,
        telegramChannelName: (target.telegramChannelName || '').slice(0, 80),
        telegramUrl: cleanSocialUrl(target.telegramUrl),
        socialGateMode: target.socialGateMode === 'any_one' ? 'any_one' : 'all_sequence',
        socialGateChannels: cleanChannels,
        socialSectionEnabled: Boolean(target.socialSectionEnabled),
        instagramUrl: cleanSocialUrl(target.instagramUrl),
        youtubeUrl: cleanSocialUrl(target.youtubeUrl),
        whatsappUrl: cleanSocialUrl(target.whatsappUrl),
        ownerName: (target.ownerName || 'RaavanKingX').trim().slice(0, 80),
        ownerRole: (target.ownerRole || 'Founder & Lead Developer').trim().slice(0, 80),
        ownerBio: (target.ownerBio || '').trim().slice(0, 240),
        ownerPhotoUrl: migratedOwnerPhotoUrl.slice(0, 500),
        adsenseEnabled: target.adsenseEnabled !== false,
        adsenseClientId: cleanAdClient,
        adsAutoAdsEnabled: target.adsAutoAdsEnabled !== false,
        adsTestMode: Boolean(target.adsTestMode),
        adsHideDuringMock: target.adsHideDuringMock !== false,
        adsHideInAdmin: target.adsHideInAdmin !== false,
        adsTxtContent: cleanAdsTxt,
        adsPlacements: cleanPlacements,
      };

      const payload = {
        brandName: sanitizedTarget.brandName,
        poweredByText: sanitizedTarget.poweredByText,
        logoUrl: sanitizedTarget.logoUrl,
        loadingLogoUrl: sanitizedTarget.loadingLogoUrl,
        loadingAnimation: sanitizedTarget.loadingAnimation,
        loadingDurationSeconds: sanitizedTarget.loadingDurationSeconds,
        activationPhotoUrl: sanitizedTarget.activationPhotoUrl,
        themeMode: sanitizedTarget.themeMode,
        textAccent: sanitizedTarget.textAccent,
        fontFamily: sanitizedTarget.fontFamily,
        forceGlobalTheme: Boolean(sanitizedTarget.forceGlobalTheme),
        homeBannerUrl: sanitizedTarget.homeBannerUrl,
        homeBannerTitle: sanitizedTarget.homeBannerTitle,
        homeBanners: sanitizedTarget.homeBanners,
        websiteOpen: Boolean(sanitizedTarget.websiteOpen),
        maintenanceTitle: sanitizedTarget.maintenanceTitle,
        maintenanceMessage: sanitizedTarget.maintenanceMessage,
        announcementEnabled: Boolean(sanitizedTarget.announcementEnabled),
        announcementTitle: sanitizedTarget.announcementTitle,
        announcementBody: sanitizedTarget.announcementBody,
        announcementImageUrl: sanitizedTarget.announcementImageUrl,
        announcementBlink: sanitizedTarget.announcementBlink,
        announcementStyle: sanitizedTarget.announcementStyle,
        announcementPublishedAt: sanitizedTarget.announcementPublishedAt || '',
        liveBannerEnabled: Boolean(sanitizedTarget.liveBannerEnabled),
        liveBannerText: sanitizedTarget.liveBannerText || '',
        liveBannerStyle: sanitizedTarget.liveBannerStyle || 'info',
        liveBannerUpdatedAt: sanitizedTarget.liveBannerUpdatedAt || '',
        hiddenBookIds: sanitizedTarget.hiddenBookIds || [],
        telegramEnabled: sanitizedTarget.telegramEnabled,
        telegramGateEnabled: sanitizedTarget.telegramGateEnabled,
        telegramGateSeconds: sanitizedTarget.telegramGateSeconds,
        telegramChannelName: sanitizedTarget.telegramChannelName,
        telegramUrl: sanitizedTarget.telegramUrl,
        socialGateMode: sanitizedTarget.socialGateMode,
        socialGateChannels: sanitizedTarget.socialGateChannels,
        socialSectionEnabled: sanitizedTarget.socialSectionEnabled,
        instagramUrl: sanitizedTarget.instagramUrl,
        youtubeUrl: sanitizedTarget.youtubeUrl,
        whatsappUrl: sanitizedTarget.whatsappUrl,
        ownerName: sanitizedTarget.ownerName,
        ownerRole: sanitizedTarget.ownerRole,
        ownerBio: sanitizedTarget.ownerBio,
        ownerPhotoUrl: sanitizedTarget.ownerPhotoUrl,
        adsenseEnabled: sanitizedTarget.adsenseEnabled,
        adsenseClientId: sanitizedTarget.adsenseClientId,
        adsAutoAdsEnabled: sanitizedTarget.adsAutoAdsEnabled,
        adsTestMode: sanitizedTarget.adsTestMode,
        adsHideDuringMock: sanitizedTarget.adsHideDuringMock,
        adsHideInAdmin: sanitizedTarget.adsHideInAdmin,
        adsTxtContent: sanitizedTarget.adsTxtContent,
        adsPlacements: sanitizedTarget.adsPlacements,
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      };
      await syncAllToServer(sanitizedTarget, localKey, links);
      const saveResult = await writeSiteSettingsToFirestore(payload, user.uid);
      try {
        localStorage.setItem(
          'rkx_boot_cache_v1',
          JSON.stringify({
            brandName: sanitizedTarget.brandName,
            poweredByText: sanitizedTarget.poweredByText,
            logoUrl: sanitizedTarget.logoUrl,
            loadingLogoUrl: sanitizedTarget.loadingLogoUrl,
            loadingAnimation: sanitizedTarget.loadingAnimation || 'orbit',
            loadingDurationSeconds: sanitizedTarget.loadingDurationSeconds || 1,
          })
        );
      } catch {
        // ignore storage quota errors
      }
      dirtySiteRef.current = false;
      setLocalSiteState(sanitizedTarget);
      if (!saveResult.ok) {
        const cleanWarn = (saveResult.detail || 'Cloud mirror sync failed').replace(/\.+$/, '');
        const emailHint = user.email ? ` (signed in as ${user.email})` : '';
        setNotice(null);
        setErrorMsg(`Saved on server, but Cloud Firestore sync issue: ${cleanWarn}${emailHint}.`);
      } else {
        setNotice(
          successText || 'All settings pushed live across server, Cloud Firestore & all devices!'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save site settings');
    } finally {
      setSaving(false);
    }
  }

  async function handleDirectImageUpload(
    file: File | undefined,
    kind: 'logo' | 'loading_logo' | 'activation_photo' | 'owner_photo' | 'announcement'
  ) {
    if (!file) return;
    setUploadingKind(kind);
    setErrorMsg(null);
    setNotice(null);

    try {
      const dataUrl = await compressImageForGlobalStore(file, kind);
      const uploadedUrl = await persistImageGlobally(dataUrl, kind);

      const updated: SiteSettings = {
        ...localSite,
        ...(kind === 'logo' ? { logoUrl: uploadedUrl } : {}),
        ...(kind === 'loading_logo' ? { loadingLogoUrl: uploadedUrl } : {}),
        ...(kind === 'activation_photo' ? { activationPhotoUrl: uploadedUrl } : {}),
        ...(kind === 'owner_photo' ? { ownerPhotoUrl: uploadedUrl } : {}),
        ...(kind === 'announcement' ? { announcementImageUrl: uploadedUrl } : {}),
      };
      setLocalSite(updated);
      const label =
        kind === 'logo'
          ? 'Brand logo'
          : kind === 'loading_logo'
            ? 'Loading screen logo'
            : kind === 'activation_photo'
              ? 'Key verify screen photo'
              : kind === 'owner_photo'
                ? 'Owner / Developer photo'
                : 'Announcement image';
      await handleSaveSiteSettings(updated, `${label} uploaded to cloud and applied live for all visitors!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Image upload failed');
    } finally {
      setUploadingKind(null);
    }
  }

  async function handleMultiBannerUpload(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const current = Array.isArray(localSite.homeBanners) ? localSite.homeBanners : [];
    const remainingSlots = Math.max(0, 7 - current.length);
    if (remainingSlots === 0) {
      setErrorMsg('Maximum 7 home banners allowed. Remove an existing slide first.');
      return;
    }

    const picked = Array.from(fileList).slice(0, remainingSlots);
    setUploadingKind('banner');
    setErrorMsg(null);
    setNotice(null);

    try {
      const newSlides: HomeBannerSlide[] = [];
      for (let i = 0; i < picked.length; i++) {
        const dataUrl = await compressImageForGlobalStore(picked[i], 'banner');
        const uploadedUrl = await persistImageGlobally(dataUrl, 'banner');
        newSlides.push({
          id: `banner_${Date.now()}_${i}`,
          imageUrl: uploadedUrl,
          title: '',
          subtitle: '',
          textStyle: 'red_white',
          textPosition: 'bottom',
          linkUrl: '',
        });
      }

      const nextBanners = [...current, ...newSlides].slice(0, 7);
      const updated: SiteSettings = {
        ...localSite,
        homeBanners: nextBanners,
        homeBannerUrl: nextBanners[0]?.imageUrl || '',
        homeBannerTitle: nextBanners[0]?.title || '',
      };
      setLocalSite(updated);
      await handleSaveSiteSettings(
        updated,
        `Uploaded ${newSlides.length} banner${newSlides.length > 1 ? 's' : ''} (${nextBanners.length}/7 active globally)!`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Banner upload failed');
    } finally {
      setUploadingKind(null);
    }
  }

  function updateBannerSlide(idx: number, patch: Partial<HomeBannerSlide>) {
    const next = [...localSite.homeBanners];
    if (!next[idx]) return;
    next[idx] = { ...next[idx], ...patch };
    setLocalSite({
      ...localSite,
      homeBanners: next,
      homeBannerUrl: next[0]?.imageUrl || '',
      homeBannerTitle: next[0]?.title || '',
    });
  }

  function moveBannerSlide(idx: number, dir: -1 | 1) {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= localSite.homeBanners.length) return;
    const next = [...localSite.homeBanners];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    setLocalSite({
      ...localSite,
      homeBanners: next,
      homeBannerUrl: next[0]?.imageUrl || '',
      homeBannerTitle: next[0]?.title || '',
    });
  }

  function removeBannerSlide(idx: number) {
    const next = localSite.homeBanners.filter((_, i) => i !== idx);
    setLocalSite({
      ...localSite,
      homeBanners: next,
      homeBannerUrl: next[0]?.imageUrl || '',
      homeBannerTitle: next[0]?.title || '',
    });
  }

  function addSocialGateChannel(platform: SocialGateChannel['platform'] = 'telegram') {
    const current = Array.isArray(localSite.socialGateChannels) ? localSite.socialGateChannels : [];
    if (current.length >= 10) {
      setErrorMsg('Maximum 10 sequential channels allowed.');
      return;
    }
    const defaults: Record<SocialGateChannel['platform'], { title: string; desc: string; btn: string }> = {
      telegram: {
        title: 'TELEGRAM',
        desc: 'Join our Telegram channel for updates & resources!',
        btn: 'JOIN NOW',
      },
      youtube: {
        title: 'Subscribe on YouTube',
        desc: 'Subscribe to our official YouTube channel for lectures!',
        btn: 'Subscribe Now',
      },
      instagram: {
        title: 'Follow on Instagram',
        desc: 'Follow us for daily exam reels & tricks!',
        btn: 'Follow Instagram',
      },
      whatsapp: {
        title: 'Join WhatsApp Community',
        desc: 'Get instant alerts and updates directly on WhatsApp!',
        btn: 'Join Now',
      },
      custom: {
        title: 'Join Official Channel',
        desc: 'Visit our official community page!',
        btn: 'Visit Now',
      },
    };
    const preset = defaults[platform];
    const next: SocialGateChannel[] = [
      ...current,
      {
        id: `ch_${Date.now()}_${current.length + 1}`,
        platform,
        title: preset.title,
        description: preset.desc,
        buttonText: preset.btn,
        url: '',
        enabled: true,
      },
    ];
    setLocalSite({ ...localSite, socialGateChannels: next });
  }

  function updateSocialGateChannel(idx: number, patch: Partial<SocialGateChannel>) {
    const next = [...(localSite.socialGateChannels || [])];
    if (!next[idx]) return;
    next[idx] = { ...next[idx], ...patch };
    setLocalSite({ ...localSite, socialGateChannels: next });
  }

  function moveSocialGateChannel(idx: number, dir: -1 | 1) {
    const current = [...(localSite.socialGateChannels || [])];
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= current.length) return;
    const [moved] = current.splice(idx, 1);
    current.splice(targetIdx, 0, moved);
    setLocalSite({ ...localSite, socialGateChannels: current });
  }

  function removeSocialGateChannel(idx: number) {
    const next = (localSite.socialGateChannels || []).filter((_, i) => i !== idx);
    setLocalSite({ ...localSite, socialGateChannels: next });
  }

  function importSocialUrlsToGate() {
    const items: SocialGateChannel[] = [];
    if (localSite.telegramUrl?.trim()) {
      items.push({
        id: `ch_tg_${Date.now()}`,
        platform: 'telegram',
        title: 'TELEGRAM',
        description: `Join ${localSite.telegramChannelName || localSite.brandName} on Telegram for updates & study resources!`,
        buttonText: 'JOIN NOW',
        url: localSite.telegramUrl.trim(),
        enabled: true,
      });
    }
    if (localSite.youtubeUrl?.trim()) {
      items.push({
        id: `ch_yt_${Date.now() + 1}`,
        platform: 'youtube',
        title: 'Subscribe on YouTube',
        description: 'Subscribe to our official YouTube channel for lectures & tutorials!',
        buttonText: 'Subscribe Now',
        url: localSite.youtubeUrl.trim(),
        enabled: true,
      });
    }
    if (localSite.instagramUrl?.trim()) {
      items.push({
        id: `ch_ig_${Date.now() + 2}`,
        platform: 'instagram',
        title: 'Follow on Instagram',
        description: 'Follow us for daily tricks, announcements, and community posts!',
        buttonText: 'Follow Instagram',
        url: localSite.instagramUrl.trim(),
        enabled: true,
      });
    }
    if (localSite.whatsappUrl?.trim()) {
      items.push({
        id: `ch_wa_${Date.now() + 3}`,
        platform: 'whatsapp',
        title: 'Join WhatsApp Community',
        description: 'Become part of our community to receive instant updates!',
        buttonText: 'Join Now',
        url: localSite.whatsappUrl.trim(),
        enabled: true,
      });
    }
    if (items.length === 0) {
      setErrorMsg('Please enter at least one Social URL above before syncing.');
      return;
    }
    setLocalSite({ ...localSite, socialGateChannels: items });
    setNotice(`Synced ${items.length} social channels into the sequential Join Gate!`);
  }

  async function handlePublishAnnouncementNow() {
    const publishedSite: SiteSettings = {
      ...localSite,
      announcementEnabled: true,
      announcementPublishedAt: new Date().toISOString(),
    };
    setLocalSite(publishedSite);
    await handleSaveSiteSettings(
      publishedSite,
      'Announcement published live! All users opening the Mock Portal will now see the center popup.'
    );
  }

  async function handleSaveKeySettings(overrideKey?: KeySettings) {
    if (!user) return;
    const target = overrideKey || localKey;
    setSaving(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const payload = {
        arolinksEnabled: Boolean(target.arolinksEnabled),
        keyGenerationEnabled: Boolean(target.keyGenerationEnabled),
        keyVerificationRequired: target.keyVerificationRequired !== false,
        botProtectionEnabled: target.botProtectionEnabled !== false,
        adPageCount: Math.max(1, Math.min(15, Math.floor(target.adPageCount))),
        defaultDurationDays: Math.max(0, Math.min(3650, Math.floor(target.defaultDurationDays))),
        customDurationDays: Math.max(0, Math.min(3650, Math.floor(target.customDurationDays))),
        singleDeviceBinding: Boolean(target.singleDeviceBinding),
        maxActivationsPerKey: Math.max(1, Math.min(100, Math.floor(target.maxActivationsPerKey))),
        updatedAt: serverTimestamp(),
        updatedBy: user.uid,
      };
      await syncAllToServer(localSite, target, links);
      let keyFirestoreWarn: string | null = null;
      try {
        await setDoc(doc(db, 'keySettings', 'main'), payload);
      } catch (firstErr) {
        try {
          await user.getIdToken(true);
          await setDoc(doc(db, 'keySettings', 'main'), {
            ...payload,
            updatedAt: serverTimestamp(),
            updatedBy: user.uid,
          });
        } catch (retryErr) {
          keyFirestoreWarn =
            retryErr instanceof Error
              ? retryErr.message
              : firstErr instanceof Error
                ? firstErr.message
                : 'Cloud mirror sync failed';
          console.warn('Firestore keySettings mirror write warning:', keyFirestoreWarn);
        }
      }
      dirtyKeyRef.current = false;
      setLocalKeyState(target);
      if (keyFirestoreWarn) {
        const cleanWarn = keyFirestoreWarn.replace(/\.+$/, '');
        const emailHint = user.email ? ` (signed in as ${user.email})` : '';
        setNotice(null);
        setErrorMsg(
          `Saved on server, but Cloud Firestore sync failed for Key Settings: ${cleanWarn}${emailHint}. Click Retry Save or use Backup & Push All.`
        );
      } else {
        setNotice('Key verification, anti-bot protection & AroLinks configuration pushed live to server & Cloud Firestore.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save key settings');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveAroLinksCredentials(e: React.FormEvent) {
    e.preventDefault();
    let cleanUrl = apiUrlInput.trim().replace(/^["']|["']$/g, '').trim();
    if (cleanUrl && !/^https?:\/\//i.test(cleanUrl)) {
      cleanUrl = `https://${cleanUrl}`;
    }
    const enteredToken = apiTokenInput.trim().replace(/^["']|["']$/g, '').trim();
    if (!cleanUrl) {
      setErrorMsg('AroLinks API URL is required.');
      return;
    }
    if (!enteredToken && !hasSavedToken) {
      setErrorMsg('AroLinks API Token is required.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    setNotice(null);
    setVaultError(null);
    try {
      const res = await adminFetch('/api/admin/arolinks/credentials', {
        method: 'POST',
        body: JSON.stringify({
          apiUrl: cleanUrl,
          apiToken: enteredToken,
        }),
      });
      setApiUrlInput(res.arolinksCredentials?.apiUrl || cleanUrl);
      setApiTokenInput('');
      setHasSavedToken(Boolean(res.arolinksCredentials?.hasToken));
      setTokenPreview(res.arolinksCredentials?.tokenPreview || '');
      setIntegration(res.integration || null);

      // Persist in admin-only Firestore Cloud Vault so admin visits auto-restore after restarts
      let vaultSynced = false;
      if (user) {
        try {
          let tokenForVault = enteredToken;
          if (!tokenForVault) {
            const existingVault = await getDoc(doc(db, 'arolinksSettings', 'main'));
            const prevTok = existingVault.exists() ? String(existingVault.data()?.apiToken || '').trim() : '';
            tokenForVault = prevTok;
          }
          if (tokenForVault) {
            await setDoc(doc(db, 'arolinksSettings', 'main'), {
              apiUrl: res.arolinksCredentials?.apiUrl || cleanUrl,
              apiToken: tokenForVault,
              updatedAt: serverTimestamp(),
              updatedBy: user.uid,
            });
            setVaultApiUrl(res.arolinksCredentials?.apiUrl || cleanUrl);
            setVaultStatus('synced');
            vaultSynced = true;
          }
        } catch (vaultErr) {
          setVaultStatus('error');
          setVaultError(
            vaultErr instanceof Error ? vaultErr.message : 'Cloud Vault write failed.'
          );
        }
      }

      const envLocked = Boolean(res.integration?.hasEnvUrl && res.integration?.hasEnvToken);
      setNotice(
        envLocked
          ? 'AroLinks API URL & Token saved and permanently locked via Environment Secrets.'
          : vaultSynced
            ? 'AroLinks API URL & Token saved on server AND backed up in Cloud Vault. Tip: Also add the 3 Environment Secrets below for 100% zero-restart cold starts even when Admin Panel is closed.'
            : 'AroLinks API URL & Token saved on server. Re-enter the token once to also back it up in Cloud Vault.'
      );
      await onConfigUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save AroLinks credentials');
    } finally {
      setSaving(false);
    }
  }

  async function handleCopySecretName(name: string) {
    try {
      await navigator.clipboard.writeText(name);
      setCopiedSecretName(name);
      window.setTimeout(() => setCopiedSecretName((prev) => (prev === name ? null : prev)), 1800);
    } catch {
      setNotice(`Secret name: ${name}`);
    }
  }

  async function handleRestoreAroLinksFromVault() {
    if (!user) return;
    setVaultStatus('restoring');
    setErrorMsg(null);
    setNotice(null);
    try {
      const snap = await getDoc(doc(db, 'arolinksSettings', 'main'));
      if (!snap.exists()) {
        setVaultStatus('missing');
        setErrorMsg('No AroLinks credentials found in Cloud Vault yet. Save your API URL & Token once to back them up.');
        return;
      }
      const d = snap.data();
      const vUrl = String(d.apiUrl || '').trim();
      const vToken = String(d.apiToken || '').trim();
      if (!vUrl || !vToken) {
        setVaultStatus('missing');
        setErrorMsg('Cloud Vault entry is incomplete. Please save your API URL & Token again.');
        return;
      }
      const res = await adminFetch('/api/admin/arolinks/credentials', {
        method: 'POST',
        body: JSON.stringify({ apiUrl: vUrl, apiToken: vToken, autoRestore: true }),
      });
      setApiUrlInput(vUrl);
      setHasSavedToken(Boolean(res.arolinksCredentials?.hasToken));
      setTokenPreview(res.arolinksCredentials?.tokenPreview || '');
      setIntegration(res.integration || null);
      setVaultApiUrl(vUrl);
      setVaultStatus('synced');
      setNotice('AroLinks API URL & Token restored cleanly from Cloud Vault.');
      await onConfigUpdated();
    } catch (err) {
      setVaultStatus('error');
      setErrorMsg(err instanceof Error ? err.message : 'Failed to restore from Cloud Vault');
    }
  }

  async function handleUploadCategoryAsset(file: File, _role: 'logo' | 'thumbnail'): Promise<string> {
    const compressed = await compressImageForGlobalStore(file, 'asset');
    return persistImageGlobally(compressed, 'asset');
  }

  async function handleSaveCategorySettings(next: CategorySettings) {
    setSaving(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await adminFetch('/api/admin/categories', {
        method: 'POST',
        body: JSON.stringify(next),
      });
      const saved: CategorySettings = res.categorySettings || next;
      setCategorySettings(saved);

      let fsWarn = '';
      if (user) {
        try {
          await setDoc(doc(db, 'categorySettings', 'main'), {
            gateEnabled: Boolean(saved.gateEnabled),
            pickerLayout: saved.pickerLayout === 'vertical' ? 'vertical' : 'horizontal',
            defaultExamLayout: saved.defaultExamLayout === 'vertical' ? 'vertical' : 'horizontal',
            categories: saved.categories || [],
            bookMetaOverrides: saved.bookMetaOverrides || {},
            updatedAt: serverTimestamp(),
            updatedBy: user.uid,
          });
        } catch (fsErr) {
          fsWarn = fsErr instanceof Error ? fsErr.message : 'Firestore sync failed';
        }
      }

      if (fsWarn) {
        setNotice('Categories saved on server (Cloud sync warning — retry in a moment).');
      } else {
        setNotice('Categories, thumbnails, logos & layouts saved and published live!');
      }
      await onConfigUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save category settings');
      throw err;
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveExternalLinks(nextLinks: ExternalMockLinkItem[], deletedIds: string[]) {
    setSaving(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await adminFetch('/api/admin/external-links', {
        method: 'POST',
        body: JSON.stringify({ links: nextLinks }),
      });
      const saved: ExternalMockLinkItem[] = Array.isArray(res.links) ? res.links : nextLinks;
      setExternalLinks(saved);

      if (user) {
        const ops: Array<
          | { kind: 'set'; item: ExternalMockLinkItem; idx: number }
          | { kind: 'delete'; id: string }
        > = [
          ...saved.map((item, idx) => ({ kind: 'set' as const, item, idx })),
          ...deletedIds
            .filter((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id))
            .map((id) => ({ kind: 'delete' as const, id })),
        ];
        const CHUNK_SIZE = 200;
        for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
          const batch = writeBatch(db);
          for (const op of ops.slice(i, i + CHUNK_SIZE)) {
            if (op.kind === 'set') {
              batch.set(doc(db, 'externalMockLinks', op.item.id), {
                id: op.item.id,
                title: op.item.title,
                category: op.item.category,
                description: op.item.description || '',
                url: op.item.url,
                logoUrl: op.item.logoUrl || '',
                thumbnailUrl: op.item.thumbnailUrl || '',
                badgeText: op.item.badgeText || 'FREE',
                layoutOrder: op.idx,
                enabled: Boolean(op.item.enabled),
                updatedAt: serverTimestamp(),
                updatedBy: user.uid,
              });
            } else {
              batch.delete(doc(db, 'externalMockLinks', op.id));
            }
          }
          await batch.commit();
        }
      }

      setNotice(`Saved & published ${saved.length} RaavanKingX free mock links to server & cloud!`);
      await onConfigUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save external mock links');
      throw err;
    } finally {
      setSaving(false);
    }
  }

  async function handleTestAroLinksApi() {
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await adminFetch('/api/admin/arolinks/test-connection', { method: 'POST' });
      setNotice(`AroLinks API check succeeded! Short URL: ${res.testShortUrl}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'AroLinks connection test failed');
    }
  }

  async function handleGenerateManualKey(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setNotice(null);
    try {
      const count = Math.max(1, Math.min(50, Math.floor(bulkCount || 1)));
      const cleanBoundDevice = count === 1 ? manualDeviceId.trim() || null : null;
      const shouldAutoActivate = Boolean(cleanBoundDevice && autoActivateOnCreate);
      const res = await adminFetch('/api/admin/keys/manual', {
        method: 'POST',
        body: JSON.stringify({
          durationDays: manualIsLifetime ? 0 : manualDays,
          isLifetime: manualIsLifetime,
          customExpiresAt: manualCustomExpiry || null,
          maxActivations: manualMaxActivations,
          boundDeviceId: cleanBoundDevice,
          autoActivate: shouldAutoActivate,
          count,
          prefix: keyPrefix.trim() || 'RKX',
          customKeyCode: count === 1 ? customKeyCode.trim() || null : null,
        }),
      });
      const createdList: AccessKeyRecord[] = res.keys || (res.key ? [res.key] : []);
      setLastBatchKeys(createdList);
      setNotice(
        createdList.length > 1
          ? `Generated ${createdList.length} keys successfully!`
          : res.autoActivated
            ? `Key ${createdList[0]?.keyCode} generated & device ${cleanBoundDevice} unlocked immediately!`
            : `Generated Key: ${createdList[0]?.keyCode}`
      );
      setManualDeviceId('');
      setManualCustomExpiry('');
      setCustomKeyCode('');
      await Promise.all([loadAdminWorkspace(), onConfigUpdated()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to generate key(s)');
    }
  }

  async function handleExtendKey(keyCode: string, options: { addDays?: number; setLifetime?: boolean }) {
    setErrorMsg(null);
    setNotice(null);
    try {
      await adminFetch(`/api/admin/keys/${encodeURIComponent(keyCode)}/extend`, {
        method: 'POST',
        body: JSON.stringify(options),
      });
      setNotice(
        options.setLifetime
          ? `Upgraded ${keyCode} to Lifetime validity.`
          : `Extended ${keyCode} by +${options.addDays} days.`
      );
      await loadAdminWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to extend key');
    }
  }

  async function handleRevokeKey(keyCode: string) {
    setErrorMsg(null);
    try {
      await adminFetch(`/api/admin/keys/${encodeURIComponent(keyCode)}/revoke`, { method: 'POST' });
      setNotice(`Revoked key ${keyCode}`);
      await loadAdminWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to revoke key');
    }
  }

  async function handleReactivateKey(keyCode: string) {
    setErrorMsg(null);
    try {
      await adminFetch(`/api/admin/keys/${encodeURIComponent(keyCode)}/reactivate`, { method: 'POST' });
      setNotice(`Restored key ${keyCode}`);
      await loadAdminWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to restore key');
    }
  }

  async function handleDeleteKey(keyCode: string) {
    setErrorMsg(null);
    try {
      await adminFetch(`/api/admin/keys/${encodeURIComponent(keyCode)}`, { method: 'DELETE' });
      setNotice(`Deleted key ${keyCode}`);
      await loadAdminWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete key');
    }
  }

  async function handleResetDevice(params: { keyCode?: string; deviceId?: string }) {
    setErrorMsg(null);
    try {
      await adminFetch('/api/admin/devices/reset', {
        method: 'POST',
        body: JSON.stringify(params),
      });
      setNotice('Device binding reset successfully.');
      await loadAdminWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset device');
    }
  }

  async function handleGrantFreeAccess(e: React.FormEvent) {
    e.preventDefault();
    if (!freeDeviceId.trim()) {
      setErrorMsg('Enter a Device ID to grant free access.');
      return;
    }
    try {
      await adminFetch('/api/admin/free-access/grant', {
        method: 'POST',
        body: JSON.stringify({
          deviceId: freeDeviceId.trim(),
          expiresAt: freeExpiry ? new Date(freeExpiry).toISOString() : null,
        }),
      });
      setNotice(`Granted Free Access to ${freeDeviceId.trim()} — Device will unlock automatically!`);
      setFreeDeviceId('');
      setFreeExpiry('');
      await Promise.all([loadAdminWorkspace(), onConfigUpdated()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to grant free access');
    }
  }

  async function handleRevokeFreeAccess(deviceId: string) {
    try {
      await adminFetch('/api/admin/free-access/revoke', {
        method: 'POST',
        body: JSON.stringify({ deviceId }),
      });
      setNotice(`Revoked Free Access for ${deviceId}`);
      await loadAdminWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to revoke free access');
    }
  }

  async function handleSyncRecordsToFirestore() {
    if (!user) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      for (const k of keys.slice(0, 30)) {
        const ref = doc(db, 'accessKeys', k.keyCode);
        const existing = await getDoc(ref);
        const baseFields = {
          keyCode: k.keyCode,
          boundDeviceId: k.boundDeviceId || '',
          durationDays: k.durationDays,
          isLifetime: k.isLifetime,
          maxActivations: k.maxActivations,
          activationCount: k.activationCount,
          status: k.status,
          source: k.source,
          ...(k.expiresAt ? { expiresAt: Timestamp.fromDate(new Date(k.expiresAt)) } : {}),
          updatedAt: serverTimestamp(),
        };
        if (existing.exists()) {
          await updateDoc(ref, baseFields);
        } else {
          await setDoc(ref, {
            ...baseFields,
            createdAt: k.createdAt ? Timestamp.fromDate(new Date(k.createdAt)) : serverTimestamp(),
          });
        }
      }
      for (const s of sessions.slice(0, 30)) {
        const ref = doc(db, 'keyGenerationSessions', s.sessionId);
        const existing = await getDoc(ref);
        const expDate = s.expiresAt ? new Date(s.expiresAt) : new Date(Date.now() + 30 * 60_000);
        const baseFields = {
          sessionId: s.sessionId,
          deviceId: s.deviceId,
          status: s.status,
          requiredSteps: s.requiredSteps,
          completedSteps: s.completedSteps,
          issuedKeyCode: s.issuedKeyCode || '',
          expiresAt: Timestamp.fromDate(expDate),
          updatedAt: serverTimestamp(),
        };
        if (existing.exists()) {
          await updateDoc(ref, baseFields);
        } else {
          await setDoc(ref, {
            ...baseFields,
            createdAt: serverTimestamp(),
          });
        }
      }
      for (const a of activations.slice(0, 30)) {
        const ref = doc(db, 'keyActivations', a.id);
        const existing = await getDoc(ref);
        const baseFields = {
          deviceId: a.deviceId,
          keyCode: a.keyCode || '',
          accessType: a.accessType,
          status: a.status,
          ...(a.expiresAt ? { expiresAt: Timestamp.fromDate(new Date(a.expiresAt)) } : {}),
          updatedAt: serverTimestamp(),
        };
        if (existing.exists()) {
          await updateDoc(ref, baseFields);
        } else {
          await setDoc(ref, {
            ...baseFields,
            activatedAt: a.activatedAt ? Timestamp.fromDate(new Date(a.activatedAt)) : serverTimestamp(),
          });
        }
      }
      for (const log of auditLogs.slice(0, 20)) {
        const ref = doc(db, 'keyAuditLogs', log.id);
        const existing = await getDoc(ref);
        if (!existing.exists()) {
          await setDoc(ref, {
            action: log.action,
            actor: log.actor,
            targetId: log.targetId,
            detail: log.detail,
            createdAt: log.createdAt ? Timestamp.fromDate(new Date(log.createdAt)) : serverTimestamp(),
          });
        }
      }
      setNotice('Synchronized keys, sessions, activations, and audit logs to Firestore.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Firestore sync failed');
    } finally {
      setSaving(false);
    }
  }

  async function handlePushBroadcast(active: boolean) {
    if (!user) return;
    setSaving(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await adminFetch('/api/admin/broadcast', {
        method: 'POST',
        body: JSON.stringify({
          message: active ? broadcastMsg.trim() : '',
          style: broadcastStyle,
          targetDeviceId: '*',
          active,
        }),
      });
      setLiveBroadcast(res.liveBroadcast || null);
      if (res.siteSettings) {
        dirtySiteRef.current = false;
        setLocalSiteState((prev) => ({ ...prev, ...res.siteSettings }));
      }
      await setDoc(doc(db, 'portalBroadcasts', 'latest'), {
        message: res.liveBroadcast?.message || '',
        style: res.liveBroadcast?.style || 'info',
        targetDeviceId: '*',
        active: Boolean(res.liveBroadcast?.active),
        publishedAt: serverTimestamp(),
        publishedBy: user.uid,
      }).catch(() => undefined);
      const existingSiteSnap = await getDoc(doc(db, 'siteSettings', 'main')).catch(() => null);
      if (existingSiteSnap?.exists()) {
        await updateDoc(doc(db, 'siteSettings', 'main'), {
          liveBannerEnabled: Boolean(res.liveBroadcast?.active),
          liveBannerText: res.liveBroadcast?.message || '',
          liveBannerStyle: res.liveBroadcast?.style || 'info',
          liveBannerUpdatedAt: res.liveBroadcast?.publishedAt || new Date().toISOString(),
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        }).catch(() => undefined);
      }
      setNotice(active ? 'Live banner pushed instantly to all active visitors!' : 'Live banner cleared on all devices.');
      await onConfigUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to push broadcast');
    } finally {
      setSaving(false);
    }
  }

  async function handleForceRefreshAll(hardReload = false, targetDeviceId = '*') {
    setErrorMsg(null);
    try {
      const res = await adminFetch('/api/admin/force-refresh', {
        method: 'POST',
        body: JSON.stringify({ targetDeviceId, hardReload }),
      });
      setNotice(`Pushed live sync to ${res.delivered || 0} connected visitor stream(s).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Force sync failed');
    }
  }

  async function handleBulkKeyAction(
    action: 'revoke' | 'reactivate' | 'extend' | 'delete' | 'purge_expired',
    addDays = 7
  ) {
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await adminFetch('/api/admin/keys/bulk', {
        method: 'POST',
        body: JSON.stringify({
          action,
          keyCodes: action === 'purge_expired' ? [] : selectedKeyCodes,
          addDays,
        }),
      });
      setSelectedKeyCodes([]);
      setNotice(`Bulk action "${action}" applied to ${res.affected || 0} key(s) and pushed live.`);
      await loadAdminWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Bulk key operation failed');
    }
  }

  async function handleSaveAroLinksGateList() {
    if (!user) return;
    setSaving(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const normalizedLinks = links.map((l, idx) => ({
        ...l,
        id: l.id || `gate_${idx + 1}`,
        label: l.label.trim() || `Verification Step ${idx + 1}`,
        destinationUrl: normalizeAdminExternalUrl(l.destinationUrl),
        sequence: idx + 1,
      }));
      setLinks(normalizedLinks);
      await syncAllToServer(localSite, localKey, normalizedLinks);
      const existingSnap = await getDocs(collection(db, 'arolinksLinks')).catch(() => null);
      const keepIds = new Set(normalizedLinks.filter((l) => /^https?:\/\//i.test(l.destinationUrl)).map((l) => l.id));
      if (existingSnap) {
        for (const d of existingSnap.docs) {
          if (!keepIds.has(d.id)) {
            await deleteDoc(doc(db, 'arolinksLinks', d.id)).catch(() => undefined);
          }
        }
      }
      for (const link of normalizedLinks) {
        if (!/^https?:\/\//i.test(link.destinationUrl)) continue;
        const linkRef = doc(db, 'arolinksLinks', link.id);
        const existingLink = await getDoc(linkRef).catch(() => null);
        if (existingLink?.exists()) {
          await updateDoc(linkRef, {
            label: link.label,
            destinationUrl: link.destinationUrl,
            sequence: link.sequence,
            enabled: Boolean(link.enabled),
            customAlias: link.customAlias || '',
            apiOptions: link.apiOptions || '',
            createdAt: existingLink.data()?.createdAt || serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => undefined);
        } else {
          await setDoc(linkRef, {
            label: link.label,
            destinationUrl: link.destinationUrl,
            sequence: link.sequence,
            enabled: Boolean(link.enabled),
            customAlias: link.customAlias || '',
            apiOptions: link.apiOptions || '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => undefined);
        }
      }
      setNotice(`Saved ${normalizedLinks.length} AroLinks verification gate(s) live.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save AroLinks gates');
    } finally {
      setSaving(false);
    }
  }

  async function syncCustomBookToFirestore(saved: CustomBookRecord) {
    if (!user) return;
    const bookRef = doc(db, 'customBooks', saved.id);
    const existingBook = await getDoc(bookRef).catch(() => null);
    const trimmedChapters = Array.isArray(saved.chapters)
      ? saved.chapters.slice(0, 40).map((ch) => ({
          chapterId: String(ch.chapterId || 'ch_1').slice(0, 64),
          title: String(ch.title || 'Chapter').slice(0, 140),
          summary: String(ch.summary || '').slice(0, 1000),
          keyPoints: Array.isArray(ch.keyPoints) ? ch.keyPoints.slice(0, 20) : [],
          practiceNote: String(ch.practiceNote || '').slice(0, 500),
        }))
      : [];
    const trimmedQuestions = Array.isArray(saved.questions) ? saved.questions.slice(0, 150) : [];
    await setDoc(bookRef, {
      id: saved.id,
      name: saved.name.slice(0, 140),
      subject: saved.subject.slice(0, 60),
      description: (saved.description || '').slice(0, 400),
      coverImageUrl: (saved.coverImageUrl || '').slice(0, 500),
      durationMinutes: Number(saved.durationMinutes || 20),
      marksPerQuestion: Number(saved.marksPerQuestion ?? 2),
      negativeMark: Number(saved.negativeMark ?? 0.5),
      enabled: Boolean(saved.enabled),
      chapters: trimmedChapters,
      questions: trimmedQuestions,
      createdAt: existingBook?.exists()
        ? existingBook.data()?.createdAt || serverTimestamp()
        : serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedBy: user.uid,
    }).catch(() => undefined);
  }

  async function handleSaveCustomBook(book: CustomBookRecord) {
    if (!user) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await adminFetch('/api/admin/books', {
        method: 'POST',
        body: JSON.stringify(book),
      });
      const saved: CustomBookRecord = res.book || book;
      await syncCustomBookToFirestore(saved);
      setNotice(`Published custom book "${saved.name}" live across all visitor devices!`);
      await loadBooksWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save custom book');
    } finally {
      setSaving(false);
    }
  }

  async function handleImportHtmlMock(payload: HtmlMockImportPayload) {
    if (!user) {
      throw new Error('Admin authentication required.');
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await adminFetch('/api/admin/books/import-html', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const saved: CustomBookRecord = res.book;
      await syncCustomBookToFirestore(saved);
      setNotice(
        res.mode === 'parsed_mcq'
          ? `Published "${saved.name}" live with ${res.parsedCount} extracted MCQ questions!`
          : `Published "${saved.name}" live as Interactive HTML Mock!`
      );
      await Promise.all([loadBooksWorkspace(), onConfigUpdated()]);
      return res as {
        mode: 'parsed_mcq' | 'standalone_html';
        parsedCount: number;
        book: CustomBookRecord;
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to upload HTML mock test';
      setErrorMsg(msg);
      throw err;
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteCustomBook(bookId: string) {
    setSaving(true);
    setErrorMsg(null);
    try {
      await adminFetch(`/api/admin/books/${encodeURIComponent(bookId)}`, { method: 'DELETE' });
      await deleteDoc(doc(db, 'customBooks', bookId)).catch(() => undefined);
      setNotice('Custom book deleted across all visitor devices.');
      await loadBooksWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete custom book');
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateHiddenBooks(nextHiddenIds: string[]) {
    const nextSite = { ...localSite, hiddenBookIds: nextHiddenIds };
    setLocalSite(nextSite);
    await handleSaveSiteSettings(nextSite, `Updated catalog book visibility (${nextHiddenIds.length} hidden) live!`);
  }

  async function handleBlockDevice(deviceId: string, reason: string) {
    if (!user) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await adminFetch('/api/admin/devices/block', {
        method: 'POST',
        body: JSON.stringify({ deviceId, reason }),
      });
      const devRef = doc(db, 'blockedDevices', deviceId);
      const existingBlock = await getDoc(devRef).catch(() => null);
      await setDoc(devRef, {
        deviceId,
        reason,
        blockedAt: existingBlock?.exists()
          ? existingBlock.data()?.blockedAt || serverTimestamp()
          : serverTimestamp(),
        blockedBy: user.uid,
      }).catch(() => undefined);
      setNotice(`Blocked device ${deviceId} immediately.`);
      await loadAdminWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to block device');
    } finally {
      setSaving(false);
    }
  }

  async function handleUnblockDevice(deviceId: string) {
    setSaving(true);
    setErrorMsg(null);
    try {
      await adminFetch('/api/admin/devices/unblock', {
        method: 'POST',
        body: JSON.stringify({ deviceId }),
      });
      await deleteDoc(doc(db, 'blockedDevices', deviceId)).catch(() => undefined);
      setNotice(`Unblocked device ${deviceId}.`);
      await loadAdminWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to unblock device');
    } finally {
      setSaving(false);
    }
  }

  const loadShieldData = useCallback(async () => {
    if (!user) return;
    try {
      const data = await adminFetch('/api/admin/shield');
      if (data?.ok) {
        setShieldData({
          config: data.config,
          env: data.env,
          stats: data.stats,
          bannedIps: Array.isArray(data.bannedIps) ? data.bannedIps : [],
          recentEvents: Array.isArray(data.recentEvents) ? data.recentEvents : [],
        });
      }
    } catch {
      // Non-blocking telemetry refresh
    }
  }, [adminFetch, user]);

  useEffect(() => {
    if (activeTab === 'security' && user) {
      void loadShieldData();
    }
  }, [activeTab, loadShieldData, user]);

  async function handleSaveShield(config: Partial<SecurityShieldConfig>) {
    setSaving(true);
    setErrorMsg(null);
    try {
      await adminFetch('/api/admin/shield', {
        method: 'POST',
        body: JSON.stringify(config),
      });
      await loadShieldData();
      setNotice('Cloudflare & Edge Shield full protection settings applied live!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save shield settings');
    } finally {
      setSaving(false);
    }
  }

  async function handleUnbanShieldIp(ip: string, clearAll = false) {
    setSaving(true);
    setErrorMsg(null);
    try {
      await adminFetch('/api/admin/shield/unban', {
        method: 'POST',
        body: JSON.stringify({ ip, clearAll }),
      });
      await loadShieldData();
      setNotice(clearAll ? 'Cleared all temporary IP auto-bans.' : `Unbanned IP ${ip}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to unban IP');
    } finally {
      setSaving(false);
    }
  }

  async function handleResetShieldStats() {
    setSaving(true);
    setErrorMsg(null);
    try {
      await adminFetch('/api/admin/shield/reset-stats', { method: 'POST' });
      await loadShieldData();
      setNotice('Security shield counters and event log cleared.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset shield stats');
    } finally {
      setSaving(false);
    }
  }

  async function handleAddAdminMember(email: string, uid: string, role: 'admin' | 'super_admin') {
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await adminFetch('/api/admin/team', {
        method: 'POST',
        body: JSON.stringify({ email, uid, role }),
      });
      if (res.member?.uid) {
        const adminRef = doc(db, 'admins', res.member.uid);
        const existingAdmin = await getDoc(adminRef).catch(() => null);
        await setDoc(adminRef, {
          uid: res.member.uid,
          email: res.member.email,
          role: res.member.role,
          createdAt: existingAdmin?.exists()
            ? existingAdmin.data()?.createdAt || serverTimestamp()
            : serverTimestamp(),
        }).catch(() => undefined);
      }
      setNotice(`Authorized co-admin ${email}.`);
      await loadAdminWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add co-admin');
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveAdminMember(uid: string) {
    setSaving(true);
    setErrorMsg(null);
    try {
      await adminFetch(`/api/admin/team/${encodeURIComponent(uid)}`, { method: 'DELETE' });
      await deleteDoc(doc(db, 'admins', uid)).catch(() => undefined);
      setNotice('Removed co-admin account.');
      await loadAdminWorkspace();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to remove co-admin');
    } finally {
      setSaving(false);
    }
  }

  function buildFirestoreSiteMirrorPayload(raw: SiteSettings, uid: string) {
    const gateSeconds = Math.max(1, Math.min(30, Math.floor(Number(raw.telegramGateSeconds || 5))));
    const loadingDurationSeconds = normalizeLoadingDurationSec(raw.loadingDurationSeconds);
    const safeUrl = (val: unknown, maxLen: number, fallback = '') => {
      const normalized = normalizeAdminExternalUrl(val).slice(0, maxLen);
      return isRuleSafeUrlOrEmpty(normalized, maxLen) ? normalized : fallback;
    };
    const rawBanners = Array.isArray(raw.homeBanners) ? raw.homeBanners.slice(0, 7) : [];
    const cleanBanners: HomeBannerSlide[] = rawBanners
      .map((b, idx) => ({
        id: String(b?.id || `banner_${idx + 1}`).slice(0, 64),
        imageUrl: safeUrl(b?.imageUrl || '', 500),
        title: String(b?.title || '').trim().slice(0, 140),
        subtitle: String(b?.subtitle || '').trim().slice(0, 200),
        textStyle: (
          b?.textStyle === 'red_white' || b?.textStyle === 'orange' || b?.textStyle === 'gold'
            ? b.textStyle
            : 'white'
        ) as HomeBannerSlide['textStyle'],
        textPosition: (b?.textPosition === 'center' ? 'center' : 'bottom') as HomeBannerSlide['textPosition'],
        linkUrl: safeUrl(b?.linkUrl || '', 300),
      }))
      .filter((b) => Boolean(b.imageUrl))
      .slice(0, 7);

    const cleanChannels: SocialGateChannel[] = (Array.isArray(raw.socialGateChannels) ? raw.socialGateChannels : [])
      .map((c, idx) => ({
        id: String(c?.id || `ch_${idx + 1}`).slice(0, 48),
        platform: (
          c?.platform === 'youtube' ||
          c?.platform === 'instagram' ||
          c?.platform === 'whatsapp' ||
          c?.platform === 'custom'
            ? c.platform
            : 'telegram'
        ) as SocialGateChannel['platform'],
        title: String(c?.title || 'Official Channel').trim().slice(0, 80),
        description: String(c?.description || '').trim().slice(0, 160),
        buttonText: String(c?.buttonText || 'JOIN NOW').trim().slice(0, 40),
        url: safeUrl(c?.url || '', 300),
        enabled: c?.enabled !== false,
      }))
      .filter((c) => Boolean(c.url))
      .slice(0, 10);

    const rawAdClient = typeof raw.adsenseClientId === 'string' ? raw.adsenseClientId.trim() : DEFAULT_ADSENSE_CLIENT_ID;
    const cleanAdClient = rawAdClient === '' ? '' : isValidAdClientId(rawAdClient) ? rawAdClient : DEFAULT_ADSENSE_CLIENT_ID;
    const cleanAdsTxt = (
      typeof raw.adsTxtContent === 'string'
        ? raw.adsTxtContent
        : cleanAdClient
          ? `google.com, ${cleanAdClient.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0`
          : ''
    )
      .replace(/[<>]/g, '')
      .slice(0, 2000);
    const rawPlacements = Array.isArray(raw.adsPlacements) ? raw.adsPlacements : DEFAULT_AD_PLACEMENTS;
    const cleanPlacements = DEFAULT_AD_PLACEMENTS.map((def) => {
      const match = rawPlacements.find((p) => p?.id === def.id);
      const slotNum = (match?.slotId || '').replace(/\D+/g, '').slice(0, 24);
      const fmt =
        match?.format === 'horizontal' || match?.format === 'rectangle' || match?.format === 'fluid'
          ? match.format
          : def.format;
      return {
        id: def.id,
        label: (match?.label || def.label).trim().slice(0, 80) || def.label,
        enabled: match ? Boolean(match.enabled) : def.enabled,
        slotId: /^\d{6,24}$/.test(slotNum) ? slotNum : '',
        format: fmt,
        responsive: match ? match.responsive !== false : true,
      };
    });

    const safeTheme: SiteThemeMode =
      raw.themeMode === 'white' || raw.themeMode === 'black' || raw.themeMode === 'red_white'
        ? raw.themeMode
        : 'obsidian';
    const safeAccent: SiteTextAccent =
      raw.textAccent === 'orange' || raw.textAccent === 'red' || raw.textAccent === 'white'
        ? raw.textAccent
        : 'default';
    const safeFont: SiteFontFamily =
      raw.fontFamily === 'editorial' ||
      raw.fontFamily === 'condensed' ||
      raw.fontFamily === 'clean' ||
      raw.fontFamily === 'mono'
        ? raw.fontFamily
        : 'modern';
    const safeLoadingAnim: SiteLoadingAnimation =
      raw.loadingAnimation === 'pulse' ||
      raw.loadingAnimation === 'flip3d' ||
      raw.loadingAnimation === 'float' ||
      raw.loadingAnimation === 'radar' ||
      raw.loadingAnimation === 'none'
        ? raw.loadingAnimation
        : 'orbit';

    return {
      brandName: (String(raw.brandName || 'RaavanKingX').trim() || 'RaavanKingX').slice(0, 60),
      poweredByText: (String(raw.poweredByText || 'Powered by RaavanKingX').trim() || 'Powered by RaavanKingX').slice(0, 80),
      logoUrl: safeUrl(raw.logoUrl || DEFAULT_LOGO_URL, 500, DEFAULT_LOGO_URL) || DEFAULT_LOGO_URL,
      loadingLogoUrl: safeUrl(raw.loadingLogoUrl || '', 500),
      loadingAnimation: safeLoadingAnim,
      loadingDurationSeconds,
      activationPhotoUrl: safeUrl(raw.activationPhotoUrl || '', 500),
      themeMode: safeTheme,
      textAccent: safeAccent,
      fontFamily: safeFont,
      forceGlobalTheme: Boolean(raw.forceGlobalTheme),
      homeBannerUrl: cleanBanners[0]?.imageUrl || '',
      homeBannerTitle: String(cleanBanners[0]?.title || raw.homeBannerTitle || '').slice(0, 140),
      homeBanners: cleanBanners,
      websiteOpen: Boolean(raw.websiteOpen),
      maintenanceTitle: String(raw.maintenanceTitle || '').slice(0, 120),
      maintenanceMessage: String(raw.maintenanceMessage || '').slice(0, 500),
      announcementEnabled: Boolean(raw.announcementEnabled),
      announcementTitle: String(raw.announcementTitle || '').slice(0, 120),
      announcementBody: String(raw.announcementBody || '').slice(0, 600),
      announcementImageUrl: safeUrl(raw.announcementImageUrl || '', 500),
      announcementBlink: Boolean(raw.announcementBlink),
      announcementStyle:
        raw.announcementStyle === 'urgent' || raw.announcementStyle === 'gold' ? raw.announcementStyle : 'cyan',
      announcementPublishedAt: String(raw.announcementPublishedAt || '').slice(0, 60),
      liveBannerEnabled: Boolean(raw.liveBannerEnabled),
      liveBannerText: String(raw.liveBannerText || '').slice(0, 240),
      liveBannerStyle: raw.liveBannerStyle === 'urgent' || raw.liveBannerStyle === 'gold' ? raw.liveBannerStyle : 'info',
      liveBannerUpdatedAt: String(raw.liveBannerUpdatedAt || '').slice(0, 60),
      hiddenBookIds: (Array.isArray(raw.hiddenBookIds) ? raw.hiddenBookIds : [])
        .filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 128)
        .slice(0, 200),
      telegramEnabled: Boolean(raw.telegramEnabled),
      telegramGateEnabled: Boolean(raw.telegramGateEnabled),
      telegramGateSeconds: gateSeconds,
      telegramChannelName: String(raw.telegramChannelName || '').slice(0, 80),
      telegramUrl: safeUrl(raw.telegramUrl || '', 300),
      socialGateMode: raw.socialGateMode === 'any_one' ? 'any_one' : 'all_sequence',
      socialGateChannels: cleanChannels,
      socialSectionEnabled: Boolean(raw.socialSectionEnabled),
      instagramUrl: safeUrl(raw.instagramUrl || '', 300),
      youtubeUrl: safeUrl(raw.youtubeUrl || '', 300),
      whatsappUrl: safeUrl(raw.whatsappUrl || '', 300),
      ownerName: (String(raw.ownerName || 'RaavanKingX').trim() || 'RaavanKingX').slice(0, 80),
      ownerRole: (String(raw.ownerRole || 'Founder & Lead Developer').trim() || 'Founder & Lead Developer').slice(0, 80),
      ownerBio: String(raw.ownerBio || '').trim().slice(0, 240),
      ownerPhotoUrl: safeUrl(raw.ownerPhotoUrl || '', 500),
      adsenseEnabled: raw.adsenseEnabled !== false,
      adsenseClientId: cleanAdClient,
      adsAutoAdsEnabled: raw.adsAutoAdsEnabled !== false,
      adsTestMode: Boolean(raw.adsTestMode),
      adsHideDuringMock: raw.adsHideDuringMock !== false,
      adsHideInAdmin: raw.adsHideInAdmin !== false,
      adsTxtContent: cleanAdsTxt,
      adsPlacements: cleanPlacements,
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    };
  }

  async function writeSiteSettingsToFirestore(
    fullPayload: Record<string, unknown>,
    uid: string
  ): Promise<{ ok: boolean; detail: string }> {
    try {
      await setDoc(doc(db, 'siteSettings', 'main'), fullPayload);
      return { ok: true, detail: 'Branding, banners, ads & social synced' };
    } catch (firstErr) {
      if (user) {
        try {
          await user.getIdToken(true);
          await setDoc(doc(db, 'siteSettings', 'main'), {
            ...fullPayload,
            updatedAt: serverTimestamp(),
            updatedBy: uid,
          });
          return { ok: true, detail: 'Branding, banners, ads & social synced' };
        } catch {
          // proceed to group-by-group merge fallback to pinpoint exact blocked group
        }
      }
      const primaryMsg = firstErr instanceof Error ? firstErr.message : 'Write failed';
      const corePayload = {
        brandName: fullPayload.brandName,
        poweredByText: fullPayload.poweredByText,
        logoUrl: fullPayload.logoUrl,
        websiteOpen: fullPayload.websiteOpen,
        announcementEnabled: fullPayload.announcementEnabled,
        telegramEnabled: fullPayload.telegramEnabled,
        updatedAt: serverTimestamp(),
        updatedBy: uid,
      };
      const groups: Array<{ name: string; fields: Record<string, unknown> }> = [
        {
          name: 'theme',
          fields: {
            loadingLogoUrl: fullPayload.loadingLogoUrl,
            loadingAnimation: fullPayload.loadingAnimation,
            loadingDurationSeconds: fullPayload.loadingDurationSeconds,
            activationPhotoUrl: fullPayload.activationPhotoUrl,
            themeMode: fullPayload.themeMode,
            textAccent: fullPayload.textAccent,
            fontFamily: fullPayload.fontFamily,
            forceGlobalTheme: fullPayload.forceGlobalTheme,
          },
        },
        {
          name: 'banners',
          fields: {
            homeBannerUrl: fullPayload.homeBannerUrl,
            homeBannerTitle: fullPayload.homeBannerTitle,
            homeBanners: fullPayload.homeBanners,
          },
        },
        {
          name: 'maintenance',
          fields: {
            maintenanceTitle: fullPayload.maintenanceTitle,
            maintenanceMessage: fullPayload.maintenanceMessage,
          },
        },
        {
          name: 'announcement',
          fields: {
            announcementTitle: fullPayload.announcementTitle,
            announcementBody: fullPayload.announcementBody,
            announcementImageUrl: fullPayload.announcementImageUrl,
            announcementBlink: fullPayload.announcementBlink,
            announcementStyle: fullPayload.announcementStyle,
            announcementPublishedAt: fullPayload.announcementPublishedAt,
          },
        },
        {
          name: 'liveBanner',
          fields: {
            liveBannerEnabled: fullPayload.liveBannerEnabled,
            liveBannerText: fullPayload.liveBannerText,
            liveBannerStyle: fullPayload.liveBannerStyle,
            liveBannerUpdatedAt: fullPayload.liveBannerUpdatedAt,
          },
        },
        {
          name: 'hiddenBookIds',
          fields: { hiddenBookIds: fullPayload.hiddenBookIds },
        },
        {
          name: 'social',
          fields: {
            telegramGateEnabled: fullPayload.telegramGateEnabled,
            telegramGateSeconds: fullPayload.telegramGateSeconds,
            telegramChannelName: fullPayload.telegramChannelName,
            telegramUrl: fullPayload.telegramUrl,
            socialGateMode: fullPayload.socialGateMode,
            socialGateChannels: fullPayload.socialGateChannels,
            socialSectionEnabled: fullPayload.socialSectionEnabled,
            instagramUrl: fullPayload.instagramUrl,
            youtubeUrl: fullPayload.youtubeUrl,
            whatsappUrl: fullPayload.whatsappUrl,
          },
        },
        {
          name: 'owner',
          fields: {
            ownerName: fullPayload.ownerName,
            ownerRole: fullPayload.ownerRole,
            ownerBio: fullPayload.ownerBio,
            ownerPhotoUrl: fullPayload.ownerPhotoUrl,
          },
        },
        {
          name: 'adsense',
          fields: {
            adsenseEnabled: fullPayload.adsenseEnabled,
            adsenseClientId: fullPayload.adsenseClientId,
            adsAutoAdsEnabled: fullPayload.adsAutoAdsEnabled,
            adsTestMode: fullPayload.adsTestMode,
            adsHideDuringMock: fullPayload.adsHideDuringMock,
            adsHideInAdmin: fullPayload.adsHideInAdmin,
            adsTxtContent: fullPayload.adsTxtContent,
            adsPlacements: fullPayload.adsPlacements,
          },
        },
      ];
      try {
        await setDoc(doc(db, 'siteSettings', 'main'), corePayload, { merge: true });
        const failedGroups: string[] = [];
        const okGroups: string[] = [];
        for (const g of groups) {
          try {
            await setDoc(
              doc(db, 'siteSettings', 'main'),
              { ...g.fields, updatedAt: serverTimestamp(), updatedBy: uid },
              { merge: true }
            );
            okGroups.push(g.name);
          } catch {
            failedGroups.push(g.name);
          }
        }
        if (failedGroups.length > 0) {
          return {
            ok: false,
            detail: `Saved core + [${okGroups.join(', ')}]; blocked group(s): [${failedGroups.join(', ')}]`,
          };
        }
        return { ok: true, detail: 'All site setting groups synced via merge' };
      } catch (coreErr) {
        const coreMsg = coreErr instanceof Error ? coreErr.message : primaryMsg;
        return {
          ok: false,
          detail: `${coreMsg} (core check failed; signed in as ${user?.email || 'unknown'})`,
        };
      }
    }
  }

  async function pushSnapshotToFirestore(
    snapshot: {
      siteSettings?: SiteSettings;
      keySettings?: KeySettings;
      arolinksLinks?: AroLinksLinkItem[];
      customBooks?: CustomBookRecord[];
      blockedDevices?: BlockedDeviceRecord[];
      liveBroadcast?: PortalBroadcastPayload | null;
      announcements?: AdminAnnouncementItem[];
      voiceSettings?: BackgroundVoiceSettings | null;
      mediaAssets?: Array<{ assetId: string; kind: string; mimeType: string; dataBase64: string }>;
      audioAssets?: Array<{ audioId: string; ext: string; mimeType: string; dataBase64: string; sizeBytes?: number }>;
    },
    updateStep: (label: string, status: BackupPushStep['status'], detail?: string) => void
  ): Promise<number> {
    if (!user) throw new Error('Sign in required to push to Cloud Firestore.');
    await user.getIdToken(true).catch(() => undefined);
    let errors = 0;

    // 1. Uploaded Images -> publicAssets
    const mediaList = Array.isArray(snapshot.mediaAssets) ? snapshot.mediaAssets : [];
    updateStep('Logos & Images → Cloud', 'running', `${mediaList.length} image(s) queued`);
    if (mediaList.length === 0) {
      updateStep('Logos & Images → Cloud', 'done', 'No bundled images to mirror');
    } else {
      let okCount = 0;
      let lastErr = '';
      for (const m of mediaList) {
        const assetId = String(m?.assetId || '').trim();
        const mimeType = String(m?.mimeType || '').trim().toLowerCase();
        const dataBase64 = String(m?.dataBase64 || '').trim();
        const kind = ['logo', 'loading_logo', 'activation_photo', 'owner_photo', 'banner', 'announcement', 'asset'].includes(
          String(m?.kind || '')
        )
          ? String(m.kind)
          : 'asset';
        if (
          !/^[a-zA-Z0-9_-]{1,128}$/.test(assetId) ||
          !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mimeType) ||
          dataBase64.length < 10 ||
          dataBase64.length > 480_000
        ) {
          continue;
        }
        try {
          await setDoc(doc(db, 'publicAssets', assetId), {
            kind,
            mimeType,
            dataBase64,
            updatedAt: serverTimestamp(),
            updatedBy: user.uid,
          });
          okCount += 1;
        } catch (err) {
          lastErr = err instanceof Error ? err.message : 'Write failed';
        }
      }
      if (okCount === 0 && lastErr) {
        errors += 1;
        updateStep('Logos & Images → Cloud', 'error', lastErr);
      } else {
        updateStep('Logos & Images → Cloud', 'done', `${okCount}/${mediaList.length} synced`);
      }
    }

    // 2. Site Settings -> siteSettings/main
    updateStep('Site Settings → Cloud', 'running');
    if (snapshot.siteSettings) {
      const fullPayload = buildFirestoreSiteMirrorPayload(snapshot.siteSettings, user.uid);
      const saveResult = await writeSiteSettingsToFirestore(fullPayload, user.uid);
      if (saveResult.ok) {
        updateStep('Site Settings → Cloud', 'done', saveResult.detail);
      } else {
        errors += 1;
        updateStep('Site Settings → Cloud', 'error', saveResult.detail);
      }
    } else {
      updateStep('Site Settings → Cloud', 'done', 'No changes in payload');
    }

    // 3. Key Settings -> keySettings/main
    updateStep('Key Settings → Cloud', 'running');
    if (snapshot.keySettings) {
      try {
        await setDoc(doc(db, 'keySettings', 'main'), {
          arolinksEnabled: Boolean(snapshot.keySettings.arolinksEnabled),
          keyGenerationEnabled: Boolean(snapshot.keySettings.keyGenerationEnabled),
          keyVerificationRequired: snapshot.keySettings.keyVerificationRequired !== false,
          botProtectionEnabled: snapshot.keySettings.botProtectionEnabled !== false,
          adPageCount: Math.max(1, Math.min(15, Math.floor(Number(snapshot.keySettings.adPageCount || 1)))),
          defaultDurationDays: Math.max(0, Math.min(3650, Math.floor(Number(snapshot.keySettings.defaultDurationDays || 0)))),
          customDurationDays: Math.max(0, Math.min(3650, Math.floor(Number(snapshot.keySettings.customDurationDays || 0)))),
          singleDeviceBinding: Boolean(snapshot.keySettings.singleDeviceBinding),
          maxActivationsPerKey: Math.max(1, Math.min(100, Math.floor(Number(snapshot.keySettings.maxActivationsPerKey || 1)))),
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        });
        updateStep('Key Settings → Cloud', 'done', 'Verification & AroLinks rules synced');
      } catch (err) {
        errors += 1;
        updateStep('Key Settings → Cloud', 'error', err instanceof Error ? err.message : 'Write failed');
      }
    } else {
      updateStep('Key Settings → Cloud', 'done', 'No changes in payload');
    }

    // 4. AroLinks Gates -> arolinksLinks/*
    const linkList = Array.isArray(snapshot.arolinksLinks) ? snapshot.arolinksLinks.slice(0, 50) : [];
    updateStep('AroLinks Gates → Cloud', 'running', `${linkList.length} gate(s)`);
    if (linkList.length === 0) {
      updateStep('AroLinks Gates → Cloud', 'done', '0 gates to mirror');
    } else {
      let okLinks = 0;
      let skippedEmpty = 0;
      let lastErr = '';
      for (let i = 0; i < linkList.length; i++) {
        const l = linkList[i];
        const linkId = String(l?.id || `link_${i + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
        const dest = normalizeAdminExternalUrl(l?.destinationUrl || '').slice(0, 500);
        if (!linkId || !/^https?:\/\//i.test(dest)) {
          skippedEmpty += 1;
          continue;
        }
        const fields = {
          label: (String(l?.label || `Gate ${i + 1}`).trim() || `Gate ${i + 1}`).slice(0, 80),
          destinationUrl: dest,
          sequence: Math.max(1, Math.min(100, Math.floor(Number(l?.sequence || i + 1)))),
          enabled: Boolean(l?.enabled),
          customAlias: String(l?.customAlias || '').slice(0, 80),
          apiOptions: String(l?.apiOptions || '').slice(0, 300),
          updatedAt: serverTimestamp(),
        };
        try {
          const ref = doc(db, 'arolinksLinks', linkId);
          const existing = await getDoc(ref);
          if (existing.exists()) {
            await updateDoc(ref, fields);
          } else {
            await setDoc(ref, { ...fields, createdAt: serverTimestamp() });
          }
          okLinks += 1;
        } catch (err) {
          lastErr = err instanceof Error ? err.message : 'Write failed';
        }
      }
      if (okLinks === 0 && lastErr) {
        errors += 1;
        updateStep('AroLinks Gates → Cloud', 'error', lastErr);
      } else if (skippedEmpty > 0) {
        updateStep(
          'AroLinks Gates → Cloud',
          'done',
          `${okLinks}/${linkList.length} synced (${skippedEmpty} skipped — add Destination URL in AroLinks tab)`
        );
      } else {
        updateStep('AroLinks Gates → Cloud', 'done', `${okLinks}/${linkList.length} synced`);
      }
    }

    // 5. Custom Books/Mocks -> customBooks/*
    const bookList = Array.isArray(snapshot.customBooks) ? snapshot.customBooks.slice(0, 40) : [];
    updateStep('Custom Books/Mocks → Cloud', 'running', `${bookList.length} book(s)`);
    if (bookList.length === 0) {
      updateStep('Custom Books/Mocks → Cloud', 'done', '0 custom books to mirror');
    } else {
      let okBooks = 0;
      let lastErr = '';
      for (const b of bookList) {
        const bookId = String(b?.id || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
        if (!bookId) continue;
        const cleanCover = normalizeAdminExternalUrl(b?.coverImageUrl || '').slice(0, 500);
        const safeCover = isRuleSafeUrlOrEmpty(cleanCover, 500) ? cleanCover : '';
        const cleanChapters = (Array.isArray(b?.chapters) ? b.chapters : [])
          .filter((ch): ch is CustomBookRecord['chapters'][number] => Boolean(ch && typeof ch.chapterId === 'string'))
          .slice(0, 40);
        const cleanQuestions = (Array.isArray(b?.questions) ? b.questions : [])
          .filter((q): q is CustomBookRecord['questions'][number] => Boolean(q && typeof q.id === 'string'))
          .slice(0, 150);
        const baseBook = {
          id: bookId,
          name: (String(b?.name || 'Custom Book').trim() || 'Custom Book').slice(0, 140),
          subject: (String(b?.subject || 'General').trim() || 'General').slice(0, 60),
          description: String(b?.description || '').slice(0, 400),
          coverImageUrl: safeCover,
          durationMinutes: Math.max(1, Math.min(300, Number(b?.durationMinutes || 30))),
          marksPerQuestion: Math.max(0, Math.min(10, Number(b?.marksPerQuestion ?? 1))),
          negativeMark: Math.max(0, Math.min(5, Number(b?.negativeMark ?? 0))),
          enabled: b?.enabled !== false,
          chapters: cleanChapters,
          questions: cleanQuestions,
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        };
        try {
          const ref = doc(db, 'customBooks', bookId);
          const existing = await getDoc(ref);
          if (existing.exists()) {
            await updateDoc(ref, baseBook);
          } else {
            await setDoc(ref, { ...baseBook, createdAt: serverTimestamp() });
          }
          okBooks += 1;
        } catch (err) {
          lastErr = err instanceof Error ? err.message : 'Write failed';
        }
      }
      if (okBooks === 0 && lastErr) {
        errors += 1;
        updateStep('Custom Books/Mocks → Cloud', 'error', lastErr);
      } else {
        updateStep('Custom Books/Mocks → Cloud', 'done', `${okBooks}/${bookList.length} mirrored (HTML mocks stay on server)`);
      }
    }

    // 6. Blocked Devices -> blockedDevices/*
    const blockList = Array.isArray(snapshot.blockedDevices) ? snapshot.blockedDevices.slice(0, 50) : [];
    updateStep('Blocked Devices → Cloud', 'running', `${blockList.length} device(s)`);
    if (blockList.length === 0) {
      updateStep('Blocked Devices → Cloud', 'done', '0 blocked devices');
    } else {
      let okBlocks = 0;
      let lastErr = '';
      for (const d of blockList) {
        const devId = String(d?.deviceId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
        if (!devId) continue;
        const reason = String(d?.reason || 'Blocked by admin').slice(0, 240);
        try {
          const ref = doc(db, 'blockedDevices', devId);
          const existing = await getDoc(ref);
          if (existing.exists()) {
            await updateDoc(ref, { reason });
          } else {
            await setDoc(ref, {
              deviceId: devId,
              reason,
              blockedAt: serverTimestamp(),
              blockedBy: user.uid,
            });
          }
          okBlocks += 1;
        } catch (err) {
          lastErr = err instanceof Error ? err.message : 'Write failed';
        }
      }
      if (okBlocks === 0 && lastErr) {
        errors += 1;
        updateStep('Blocked Devices → Cloud', 'error', lastErr);
      } else {
        updateStep('Blocked Devices → Cloud', 'done', `${okBlocks}/${blockList.length} synced`);
      }
    }

    // 7. Live Broadcast -> portalBroadcasts/latest
    updateStep('Live Broadcast → Cloud', 'running');
    if (snapshot.liveBroadcast && snapshot.liveBroadcast.message) {
      try {
        await setDoc(doc(db, 'portalBroadcasts', 'latest'), {
          message: String(snapshot.liveBroadcast.message).slice(0, 240),
          style:
            snapshot.liveBroadcast.style === 'urgent' || snapshot.liveBroadcast.style === 'gold'
              ? snapshot.liveBroadcast.style
              : 'info',
          targetDeviceId: String(snapshot.liveBroadcast.targetDeviceId || '*').slice(0, 128),
          active: Boolean(snapshot.liveBroadcast.active),
          publishedAt: serverTimestamp(),
          publishedBy: user.uid,
        });
        updateStep('Live Broadcast → Cloud', 'done', 'Broadcast banner synced');
      } catch (err) {
        errors += 1;
        updateStep('Live Broadcast → Cloud', 'error', err instanceof Error ? err.message : 'Write failed');
      }
    } else {
      updateStep('Live Broadcast → Cloud', 'done', 'No active broadcast');
    }

    // 8. Chunked Voice Audio Files -> publicAudio/{audioId} + chunks/{i}
    const audioList = Array.isArray(snapshot.audioAssets) ? snapshot.audioAssets.slice(0, 25) : [];
    updateStep('Voice Audio Files → Cloud', 'running', `${audioList.length} audio file(s) queued`);
    if (audioList.length === 0) {
      updateStep('Voice Audio Files → Cloud', 'done', 'No uploaded voice files to mirror');
    } else {
      const CHUNK_SIZE = 640_000;
      let okAudio = 0;
      let lastErr = '';
      for (const a of audioList) {
        const audioId = String(a?.audioId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
        const ext = String(a?.ext || '').trim().toLowerCase();
        const mimeType = String(a?.mimeType || '').trim().toLowerCase();
        const b64 = String(a?.dataBase64 || '').trim();
        if (
          !audioId ||
          !['mp3', 'wav', 'ogg', 'webm', 'm4a'].includes(ext) ||
          !['audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/webm', 'audio/mp4'].includes(mimeType) ||
          !b64
        ) {
          continue;
        }
        const totalChunks = Math.ceil(b64.length / CHUNK_SIZE);
        const sizeBytes = Number(a?.sizeBytes) > 0 ? Math.floor(Number(a.sizeBytes)) : Math.floor((b64.length * 3) / 4);
        if (totalChunks < 1 || totalChunks > 20 || sizeBytes < 1 || sizeBytes > 8_400_000) continue;
        try {
          // Write parent doc FIRST so existsAfter/exists rule succeeds for chunks
          await setDoc(doc(db, 'publicAudio', audioId), {
            audioId,
            ext,
            mimeType,
            totalChunks,
            sizeBytes,
            updatedAt: serverTimestamp(),
            updatedBy: user.uid,
          });
          for (let i = 0; i < totalChunks; i++) {
            const slice = b64.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
            await setDoc(doc(db, 'publicAudio', audioId, 'chunks', String(i)), {
              index: i,
              dataBase64: slice,
              updatedAt: serverTimestamp(),
              updatedBy: user.uid,
            });
          }
          okAudio += 1;
        } catch (err) {
          lastErr = err instanceof Error ? err.message : 'Write failed';
        }
      }
      if (okAudio === 0 && lastErr) {
        errors += 1;
        updateStep('Voice Audio Files → Cloud', 'error', lastErr);
      } else {
        updateStep('Voice Audio Files → Cloud', 'done', `${okAudio}/${audioList.length} voice file(s) synced`);
      }
    }

    // 9. Hidden Background Voice Settings -> voiceSettings/main
    updateStep('Voice Settings → Cloud', 'running');
    if (snapshot.voiceSettings) {
      const cleanSlot = (slot: BackgroundVoiceSettings['loadingVoice']) => ({
        enabled: Boolean(slot?.enabled),
        audioUrl: isRuleSafeUrlOrEmpty(String(slot?.audioUrl || ''), 500) ? String(slot?.audioUrl || '').trim() : '',
        audioMimeType: String(slot?.audioMimeType || '').slice(0, 60),
        audioFileName: String(slot?.audioFileName || '').slice(0, 120),
        audioDurationSec: Math.max(0, Math.min(3600, Math.floor(Number(slot?.audioDurationSec) || 0))),
        volume: Math.max(0, Math.min(100, Math.round(Number(slot?.volume ?? 100)))),
        loop: slot?.playOnceOnly === false ? Boolean(slot?.loop) : false,
        playOnceOnly: slot?.playOnceOnly !== false,
        continueAfterScreen: Boolean(slot?.continueAfterScreen),
        updatedAt: String(slot?.updatedAt || '').slice(0, 60),
      });
      try {
        await setDoc(doc(db, 'voiceSettings', 'main'), {
          loadingVoice: cleanSlot(snapshot.voiceSettings.loadingVoice),
          keyVerifyVoice: cleanSlot(snapshot.voiceSettings.keyVerifyVoice),
          updatedAt: serverTimestamp(),
          updatedBy: user.uid,
        });
        updateStep('Voice Settings → Cloud', 'done', 'Loading & Key Verify voices synced');
      } catch (err) {
        errors += 1;
        updateStep('Voice Settings → Cloud', 'error', err instanceof Error ? err.message : 'Write failed');
      }
    } else {
      updateStep('Voice Settings → Cloud', 'done', 'No voice settings to mirror');
    }

    // 10. Advanced Announcements -> portalAnnouncements/*
    const annList = Array.isArray(snapshot.announcements) ? snapshot.announcements.slice(0, 100) : [];
    updateStep('Announcements → Cloud', 'running', `${annList.length} announcement(s)`);
    if (annList.length === 0) {
      updateStep('Announcements → Cloud', 'done', '0 announcements to mirror');
    } else {
      let okAnn = 0;
      let lastErr = '';
      for (const ann of annList) {
        const annId = String(ann?.id || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
        if (!annId) continue;
        const safeUrl = (v: unknown) => {
          const s = String(v || '').trim().slice(0, 500);
          return isRuleSafeUrlOrEmpty(s, 500) ? s : '';
        };
        const priority =
          ann?.priority === 'urgent' || ann?.priority === 'warning' || ann?.priority === 'success'
            ? ann.priority
            : 'info';
        try {
          await setDoc(doc(db, 'portalAnnouncements', annId), {
            id: annId,
            title: String(ann?.title || '').slice(0, 140),
            message: String(ann?.message || '').slice(0, 2000),
            priority,
            blinkFast: Boolean(ann?.blinkFast),
            autoPopup: ann?.autoPopup !== false,
            dismissible: ann?.dismissible !== false,
            closeDelaySeconds: Math.max(0, Math.min(15, Math.floor(Number(ann?.closeDelaySeconds) || 0))),
            imageUrl: safeUrl(ann?.imageUrl),
            audioUrl: safeUrl(ann?.audioUrl),
            audioMimeType: String(ann?.audioMimeType || '').slice(0, 60),
            audioDurationSec: Math.max(0, Math.min(3600, Math.floor(Number(ann?.audioDurationSec) || 0))),
            audioFileName: String(ann?.audioFileName || '').slice(0, 120),
            autoPlayAudio: ann?.autoPlayAudio !== false,
            ctaLabel: String(ann?.ctaLabel || '').slice(0, 60),
            ctaUrl: safeUrl(ann?.ctaUrl),
            active: ann?.active !== false,
            pinned: Boolean(ann?.pinned),
            expiresAt: String(ann?.expiresAt || '').slice(0, 60),
            likesCount: Math.max(0, Math.floor(Number(ann?.likesCount) || 0)),
            viewsCount: Math.max(0, Math.floor(Number(ann?.viewsCount) || 0)),
            audioPlaysCount: Math.max(0, Math.floor(Number(ann?.audioPlaysCount) || 0)),
            createdAt: String(ann?.createdAt || '').slice(0, 60),
            publishedAt: String(ann?.publishedAt || '').slice(0, 60),
            updatedAt: serverTimestamp(),
            updatedBy: user.uid,
          });
          okAnn += 1;
        } catch (err) {
          lastErr = err instanceof Error ? err.message : 'Write failed';
        }
      }
      if (okAnn === 0 && lastErr) {
        errors += 1;
        updateStep('Announcements → Cloud', 'error', lastErr);
      } else {
        updateStep('Announcements → Cloud', 'done', `${okAnn}/${annList.length} synced`);
      }
    }

    return errors;
  }

  async function handleDownloadBackup(
    includeSecrets = true,
    includeMedia = true,
    scope: 'full' | 'photos_arolinks' = 'full'
  ) {
    setSaving(true);
    setErrorMsg(null);
    setNotice(null);
    try {
      const urlPath = `/api/admin/backup?scope=${scope}&includeSecrets=${includeSecrets ? '1' : '0'}&includeMedia=${includeMedia ? '1' : '0'}`;
      const res = await adminFetch(urlPath);
      const blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const dateStr = new Date().toISOString().slice(0, 10);
      a.download =
        scope === 'photos_arolinks'
          ? `raavankingx-photos-arolinks-${dateStr}.json`
          : `raavankingx-recovery-kit-${dateStr}.json`;
      a.click();
      URL.revokeObjectURL(url);
      const c = res?.counts || {};
      if (scope === 'photos_arolinks') {
        setNotice(
          `Downloaded Photos + AroLinks Pack (${c.mediaAssets ?? 0} images, ${c.photoSlots ?? 0} photo slots, ${c.arolinksLinks ?? 0} AroLinks${c.hasApiToken ? ', API token included' : ''}).`
        );
      } else {
        setNotice(
          `Downloaded Recovery Kit (${c.mediaAssets ?? 0} images, ${c.audioAssets ?? 0} voice files, ${c.announcements ?? 0} announcements, ${c.customBooks ?? 0} books, ${c.accessKeys ?? 0} keys, ${c.arolinksLinks ?? 0} AroLinks${c.hasApiToken ? ', API token included' : ''}).`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to download backup');
    } finally {
      setSaving(false);
    }
  }

  async function handleRestoreBackup(jsonPayload: unknown) {
    setSaving(true);
    setErrorMsg(null);
    setNotice(null);
    const rawObj = jsonPayload && typeof jsonPayload === 'object' ? (jsonPayload as Record<string, unknown>) : null;
    const innerObj =
      rawObj?.backup && typeof rawObj.backup === 'object' ? (rawObj.backup as Record<string, unknown>) : rawObj;
    const isPhotosOnlyGuess = innerObj?.scope === 'photos_arolinks' || rawObj?.scope === 'photos_arolinks';

    const initialSteps: BackupPushStep[] = isPhotosOnlyGuess
      ? [
          { label: 'Server Restore', status: 'running', detail: 'Restoring photos, AroLinks API & Token...' },
          { label: 'Logos & Images → Cloud', status: 'pending' },
          { label: 'Site Settings → Cloud', status: 'pending' },
          { label: 'AroLinks Gates → Cloud', status: 'pending' },
        ]
      : [
          { label: 'Server Restore', status: 'running', detail: 'Restoring server config, voices, announcements, API token, keys & media...' },
          { label: 'Logos & Images → Cloud', status: 'pending' },
          { label: 'Site Settings → Cloud', status: 'pending' },
          { label: 'Key Settings → Cloud', status: 'pending' },
          { label: 'AroLinks Gates → Cloud', status: 'pending' },
          { label: 'Custom Books/Mocks → Cloud', status: 'pending' },
          { label: 'Blocked Devices → Cloud', status: 'pending' },
          { label: 'Live Broadcast → Cloud', status: 'pending' },
          { label: 'Voice Audio Files → Cloud', status: 'pending' },
          { label: 'Voice Settings → Cloud', status: 'pending' },
          { label: 'Announcements → Cloud', status: 'pending' },
        ];
    setPushProgress(initialSteps);

    const updateStep = (label: string, status: BackupPushStep['status'], detail?: string) => {
      setPushProgress((prev) => {
        if (!prev.some((s) => s.label === label)) return prev;
        return prev.map((step) =>
          step.label === label ? { ...step, status, ...(detail !== undefined ? { detail } : {}) } : step
        );
      });
    };

    try {
      const restored = await adminFetch('/api/admin/restore', {
        method: 'POST',
        body: JSON.stringify(jsonPayload),
      });
      const isPhotosOnly = restored?.scope === 'photos_arolinks' || isPhotosOnlyGuess;
      const rc = restored?.restoredCounts || {};
      updateStep(
        'Server Restore',
        'done',
        isPhotosOnly
          ? `${rc.mediaAssets ?? 0} images, ${rc.arolinksLinks ?? 0} AroLinks${rc.hasApiToken ? ', API token restored' : ''}`
          : `${rc.mediaAssets ?? 0} images, ${rc.audioAssets ?? 0} voice files, ${rc.announcements ?? 0} announcements, ${rc.customBooks ?? 0} books, ${rc.accessKeys ?? 0} keys${rc.hasApiToken ? ', API token restored' : ''}`
      );

      const mirrorErrors = await pushSnapshotToFirestore(
        isPhotosOnly
          ? {
              siteSettings: restored.siteSettings,
              arolinksLinks: restored.arolinksLinks,
              mediaAssets: restored.mediaAssets,
            }
          : {
              siteSettings: restored.siteSettings,
              keySettings: restored.keySettings,
              arolinksLinks: restored.arolinksLinks,
              customBooks: restored.customBooks,
              blockedDevices: restored.blockedDevices,
              liveBroadcast: restored.liveBroadcast,
              announcements: restored.announcements,
              voiceSettings: restored.voiceSettings,
              mediaAssets: restored.mediaAssets,
              audioAssets: restored.audioAssets,
            },
        updateStep
      );

      dirtySiteRef.current = false;
      if (!isPhotosOnly) {
        dirtyKeyRef.current = false;
      }
      if (mirrorErrors > 0) {
        setErrorMsg(
          `Server restored completely, but ${mirrorErrors} Cloud Firestore step(s) reported errors. Check the status checklist below.`
        );
      } else if (isPhotosOnly) {
        setNotice(
          'All uploaded photos, logo slots & AroLinks API URL/Token/Gates restored and pushed live to server + Cloud Firestore!'
        );
      } else {
        setNotice(
          'All settings, announcements, loading/key voices, audio files, images, books & keys restored and pushed live to server + Cloud Firestore!'
        );
      }
      await Promise.all([loadAdminWorkspace(), loadBooksWorkspace(), loadShieldData(), onConfigUpdated()]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to restore backup';
      updateStep('Server Restore', 'error', msg);
      setErrorMsg(msg);
    } finally {
      setSaving(false);
    }
  }

  async function handlePushCurrentToCloud() {
    if (!user) return;
    setSaving(true);
    setErrorMsg(null);
    setNotice(null);
    const initialSteps: BackupPushStep[] = [
      { label: 'Logos & Images → Cloud', status: 'pending' },
      { label: 'Site Settings → Cloud', status: 'pending' },
      { label: 'Key Settings → Cloud', status: 'pending' },
      { label: 'AroLinks Gates → Cloud', status: 'pending' },
      { label: 'Custom Books/Mocks → Cloud', status: 'pending' },
      { label: 'Blocked Devices → Cloud', status: 'pending' },
      { label: 'Live Broadcast → Cloud', status: 'pending' },
      { label: 'Voice Audio Files → Cloud', status: 'pending' },
      { label: 'Voice Settings → Cloud', status: 'pending' },
      { label: 'Announcements → Cloud', status: 'pending' },
    ];
    setPushProgress(initialSteps);

    const updateStep = (label: string, status: BackupPushStep['status'], detail?: string) => {
      setPushProgress((prev) =>
        prev.map((step) => (step.label === label ? { ...step, status, ...(detail !== undefined ? { detail } : {}) } : step))
      );
    };

    try {
      let mediaAssets: Array<{ assetId: string; kind: string; mimeType: string; dataBase64: string }> = [];
      let audioAssets: Array<{ audioId: string; ext: string; mimeType: string; dataBase64: string; sizeBytes?: number }> = [];
      let announcements: AdminAnnouncementItem[] = [];
      let voiceSettings: BackgroundVoiceSettings | null = null;
      try {
        const snap = await adminFetch('/api/admin/backup?includeSecrets=0&includeMedia=1');
        const mapObj = snap?.backup?.mediaAssets;
        if (mapObj && typeof mapObj === 'object' && !Array.isArray(mapObj)) {
          mediaAssets = Object.values(mapObj) as Array<{
            assetId: string;
            kind: string;
            mimeType: string;
            dataBase64: string;
          }>;
        }
        const audioObj = snap?.backup?.audioAssets;
        if (audioObj && typeof audioObj === 'object' && !Array.isArray(audioObj)) {
          audioAssets = Object.values(audioObj) as Array<{
            audioId: string;
            ext: string;
            mimeType: string;
            dataBase64: string;
            sizeBytes?: number;
          }>;
        }
        if (Array.isArray(snap?.backup?.announcements)) {
          announcements = snap.backup.announcements as AdminAnnouncementItem[];
        }
        if (snap?.backup?.voiceSettings && typeof snap.backup.voiceSettings === 'object') {
          voiceSettings = snap.backup.voiceSettings as BackgroundVoiceSettings;
        }
      } catch {
        // proceed with mirroring live UI state even if media fetch fails
      }

      const mirrorErrors = await pushSnapshotToFirestore(
        {
          siteSettings: localSite,
          keySettings: localKey,
          arolinksLinks: links,
          customBooks,
          blockedDevices,
          liveBroadcast,
          announcements,
          voiceSettings,
          mediaAssets,
          audioAssets,
        },
        updateStep
      );

      if (mirrorErrors > 0) {
        setErrorMsg(`Cloud push finished with ${mirrorErrors} error(s). Review the checklist below.`);
      } else {
        setNotice('All live Admin data including Announcements, Voices & Audio Files pushed to Cloud Firestore!');
      }
      await onConfigUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to push live data to Cloud Firestore');
    } finally {
      setSaving(false);
    }
  }

  function exportKeysCsv(list: AccessKeyRecord[]) {
    const header = ['KeyCode', 'Status', 'Source', 'BoundDeviceId', 'Uses', 'MaxActivations', 'Expiry', 'CreatedAt'];
    const rows = list.map((k) => [
      k.keyCode,
      k.status,
      k.source,
      k.boundDeviceId || 'Unbound',
      String(k.activationCount),
      String(k.maxActivations),
      k.isLifetime ? 'Lifetime' : k.expiresAt || `${k.durationDays}d`,
      k.createdAt,
    ]);
    const csv = [header, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `raavankingx-keys-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const filteredKeys = useMemo(() => {
    const q = keySearch.trim().toLowerCase();
    const now = Date.now();
    return keys.filter((k) => {
      const isExpired = k.status === 'expired' || (k.expiresAt ? new Date(k.expiresAt).getTime() <= now : false);
      const effectiveStatus = k.status === 'revoked' ? 'revoked' : isExpired ? 'expired' : k.status;
      if (keyFilter !== 'all' && effectiveStatus !== keyFilter) return false;
      if (q) {
        const hay = `${k.keyCode} ${k.boundDeviceId || ''} ${k.source}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [keys, keySearch, keyFilter]);

  if (!user) {
    return (
      <div className="min-h-screen rkx-ambient-bg flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-[28px] border rkx-card p-8 text-center">
          <div className="flex justify-center">
            <BrandMark brandName={siteSettings.brandName} logoUrl={siteSettings.logoUrl} size="lg" shape="square" animated />
          </div>
          <h1 className="mt-5 font-display text-2xl font-bold rkx-text-primary">
            {siteSettings.brandName} Admin Console
          </h1>
          <p className="mt-2 text-sm rkx-text-muted">
            Sign in with your verified administrator Google account to manage themes, uploads, banners, social links, announcements, AroLinks, and keys.
          </p>
          <button
            type="button"
            onClick={() => signInAdminWithGoogle()}
            className="mt-6 w-full inline-flex items-center justify-center gap-2 rounded-2xl rkx-cta-primary px-5 py-3.5 text-sm font-bold shadow-[0_10px_28px_rgba(34,211,238,0.28)] hover:opacity-95 transition-opacity"
          >
            <LogIn className="h-4 w-4" />
            Sign in with Google
          </button>
          <button
            type="button"
            onClick={onBackToSite}
            className="mt-3 w-full inline-flex items-center justify-center gap-2 rounded-2xl border rkx-border rkx-surface-2 px-5 py-2.5 text-xs font-semibold rkx-text-primary"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Portal
          </button>
        </div>
      </div>
    );
  }

  if (unauthorizedMsg) {
    return (
      <div className="min-h-screen rkx-ambient-bg flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-[28px] border border-rose-500/40 rkx-card p-8 text-center space-y-4">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center text-rose-500">
            <Ban className="h-6 w-6" />
          </div>
          <h1 className="font-display text-xl font-bold rkx-text-primary">Admin Account Not Authorized</h1>
          <p className="text-xs rkx-text-muted leading-relaxed">
            Signed in as <strong className="rkx-text-primary">{user.email || user.uid}</strong>. {unauthorizedMsg}
          </p>
          <p className="text-[11px] rkx-text-muted">
            Sign in with the owner Google account (<strong>adarshshuklaa1000@gmail.com</strong>) to unlock the console.
          </p>
          <div className="flex flex-col gap-2.5 pt-2">
            <button
              type="button"
              onClick={async () => {
                await signOutAdmin();
                await signInAdminWithGoogle();
              }}
              className="w-full inline-flex items-center justify-center gap-2 rounded-2xl rkx-cta-primary px-5 py-3 text-xs font-bold"
            >
              <LogIn className="h-4 w-4" />
              Switch Google Account
            </button>
            <button
              type="button"
              onClick={onBackToSite}
              className="w-full inline-flex items-center justify-center gap-2 rounded-2xl border rkx-border rkx-surface-2 px-5 py-2.5 text-xs font-semibold rkx-text-primary"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Portal
            </button>
          </div>
        </div>
      </div>
    );
  }

  const filteredActivations = searchDevice.trim()
    ? activations.filter((a) => a.deviceId.toLowerCase().includes(searchDevice.trim().toLowerCase()))
    : activations;

  return (
    <div className="min-h-screen rkx-ambient-bg flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b rkx-header-bar backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BrandMark brandName={localSite.brandName} logoUrl={localSite.logoUrl} size="sm" shape="square" animated />
            <div className="min-w-0">
              <p className="font-display text-base font-extrabold rkx-text-primary truncate">
                {localSite.brandName} <span className="rkx-text-accent">Admin</span>
              </p>
              <p className="text-[11px] rkx-text-muted truncate">{user.email}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 font-mono-tabular text-xs font-bold text-emerald-600 dark:text-emerald-300 whitespace-nowrap shrink-0">
              <Users className="h-3.5 w-3.5" />
              {liveVisitors.length} Online
            </span>

            <ThemeSwitcher
              themeMode={themeMode}
              textAccent={textAccent}
              onChangeTheme={onChangeTheme}
              onToggleAccent={onToggleAccent}
              compact
            />

            <button
              type="button"
              onClick={() => {
                const toggled = { ...localSite, websiteOpen: !localSite.websiteOpen };
                setLocalSite(toggled);
                void handleSaveSiteSettings(toggled);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                localSite.websiteOpen
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25'
                  : 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25'
              }`}
            >
              <Power className="h-3.5 w-3.5" />
              {localSite.websiteOpen ? 'Site: Open' : 'Site: Closed'}
            </button>

            <button
              type="button"
              onClick={onBackToSite}
              className="rounded-xl border rkx-border rkx-surface-2 px-3.5 py-2 text-xs font-semibold rkx-text-primary hover:border-cyan-500/40 whitespace-nowrap shrink-0"
            >
              View Site
            </button>

            <button
              type="button"
              onClick={() => signOutAdmin()}
              className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface px-3 py-2 text-xs font-semibold rkx-text-muted hover:text-rose-500 whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl w-full mx-auto px-4 sm:px-8 py-6 space-y-5 flex-1">
        {/* Global Live Sync & Instant Broadcast Control Bar */}
        <div className="rounded-2xl border rkx-card p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider rkx-text-accent shrink-0">
              <Radio className="h-4 w-4" />
              Live Banner Push
            </span>
            <input
              type="text"
              value={broadcastMsg}
              onChange={(e) => setBroadcastMsg(e.target.value)}
              placeholder="Send instant top notice to every connected device..."
              className="flex-1 min-w-[200px] rounded-xl border rkx-border rkx-surface px-3.5 py-2 text-xs rkx-text-primary"
            />
            <select
              value={broadcastStyle}
              onChange={(e) =>
                setBroadcastStyle(
                  e.target.value === 'urgent' || e.target.value === 'gold' ? e.target.value : 'info'
                )
              }
              className="rounded-xl border rkx-border rkx-surface px-2.5 py-2 text-xs font-semibold rkx-text-primary"
            >
              <option value="info">Cyan Info</option>
              <option value="urgent">Urgent Red</option>
              <option value="gold">Royal Gold</option>
            </select>
            <button
              type="button"
              disabled={saving || !broadcastMsg.trim()}
              onClick={() => void handlePushBroadcast(true)}
              className="rounded-xl rkx-cta-primary px-3.5 py-2 text-xs font-bold whitespace-nowrap shrink-0 disabled:opacity-45"
            >
              Push Live
            </button>
            {(liveBroadcast?.active || localSite.liveBannerEnabled) && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handlePushBroadcast(false)}
                className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-500 whitespace-nowrap shrink-0"
              >
                Clear Banner
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleForceRefreshAll(false)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-bold rkx-text-accent whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Sync All Visitors
            </button>
            <button
              type="button"
              onClick={() => void handleForceRefreshAll(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-3 py-2 text-xs font-semibold rkx-text-primary whitespace-nowrap shrink-0"
            >
              Reload All Devices
            </button>
          </div>
        </div>

        {/* Sleek Navigation Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl rkx-card border">
          {(
            [
              ['overview', 'Overview & Live'],
              ['analytics', 'Live & Visits Analytics'],
              ['announcements', 'Announcements & Voice'],
              ['branding', 'Themes, 7 Banners & Social'],
              ['ads', 'Ads & AdSense'],
              ['keys', 'Advanced Key Manager'],
              ['arolinks', 'AroLinks Ad Settings'],
              ['free_access', 'Free Device Access'],
              ['categories', 'Categories & Thumbnails'],
              ['free_links', 'Free Mock Links'],
              ['content', 'Books & Mocks'],
              ['security', 'Team, Blocks & Backup'],
              ['backup', 'Backup & Push All'],
              ['history', 'Sessions & Audit Logs'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                activeTab === id
                  ? 'rkx-cta-primary shadow-[0_6px_20px_rgba(34,211,238,0.25)]'
                  : 'rkx-text-muted hover:rkx-text-primary hover:rkx-surface-2'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {notice && (
          <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="text-emerald-700 dark:text-emerald-300 font-semibold underline shrink-0">
              Dismiss
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between gap-3">
            <span>{errorMsg}</span>
            <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-700 dark:text-rose-300 font-semibold underline shrink-0">
              Dismiss
            </button>
          </div>
        )}

        {/* TAB 1: OVERVIEW & STATS */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-bold rkx-text-primary">Portal &amp; Key Overview</h2>
                <p className="text-xs rkx-text-muted">Real-time license counts, verification sessions, and master switches.</p>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={loadAdminWorkspace}
                  disabled={loadingData}
                  className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-3.5 py-2 text-xs font-semibold rkx-text-primary hover:border-cyan-500/40"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={handleSyncRecordsToFirestore}
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-primary px-4 py-2 text-xs font-bold"
                >
                  <Save className="h-3.5 w-3.5" />
                  Sync Records to Firebase
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
              {[
                ['Live Visitors', liveVisitors.length, 'text-emerald-600 dark:text-emerald-400'],
                ['Total Keys', stats.totalGeneratedKeys, 'rkx-text-primary'],
                ['Active Keys', stats.totalActiveKeys, 'text-emerald-600 dark:text-emerald-400'],
                ['Expired Keys', stats.totalExpiredKeys, 'text-rose-600 dark:text-rose-400'],
                ['Unused Keys', stats.totalUnusedKeys, 'rkx-text-brand-accent'],
                ['Total Sessions', stats.totalGenerationSessions, 'rkx-text-accent'],
                ['Completed', stats.completedSessions, 'text-emerald-600 dark:text-emerald-300'],
                ['Incomplete', stats.incompleteSessions, 'rkx-text-muted'],
                ['Blocked Bots', stats.blockedBotAttempts ?? 0, 'text-rose-500'],
                ['Custom Books', customBooks.length, 'rkx-text-accent'],
                ['Blocked Devices', blockedDevices.length, 'text-rose-500'],
                ['Active Grants', activations.filter((a) => a.status === 'active').length, 'text-emerald-500'],
              ].map(([label, val, color]) => (
                <div key={String(label)} className="rounded-2xl border rkx-card p-4">
                  <p className="text-[11px] rkx-text-muted">{label}</p>
                  <p className={`mt-2 font-mono-tabular text-2xl font-extrabold ${color}`}>{val}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="rounded-2xl border rkx-card p-5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold rkx-text-primary">Website Status</p>
                  <p className="text-xs rkx-text-muted">Open or maintenance lock</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = { ...localSite, websiteOpen: !localSite.websiteOpen };
                    setLocalSite(next);
                    handleSaveSiteSettings(next);
                  }}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold ${
                    localSite.websiteOpen
                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {localSite.websiteOpen ? 'Open' : 'Closed'}
                </button>
              </div>

              <div className="rounded-2xl border rkx-card p-5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold rkx-text-primary">Social Join Gate</p>
                  <p className="text-xs rkx-text-muted">Force join + {localSite.telegramGateSeconds || 5}s wait before portal</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = { ...localSite, telegramGateEnabled: !localSite.telegramGateEnabled };
                    setLocalSite(next);
                    handleSaveSiteSettings(next);
                  }}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold ${
                    localSite.telegramGateEnabled
                      ? 'bg-cyan-500/20 rkx-text-accent'
                      : 'rkx-surface-2 rkx-text-muted'
                  }`}
                >
                  {localSite.telegramGateEnabled ? 'Active' : 'Off'}
                </button>
              </div>

              <div className="rounded-2xl border rkx-card p-5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold rkx-text-primary">Key Verification System</p>
                  <p className="text-xs rkx-text-muted">
                    {localKey.keyVerificationRequired !== false
                      ? 'Key page required before Exam Portal'
                      : 'OFF — Users enter Exam Portal directly'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = {
                      ...localKey,
                      keyVerificationRequired: localKey.keyVerificationRequired === false,
                    };
                    setLocalKey(next);
                    handleSaveKeySettings(next);
                  }}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold ${
                    localKey.keyVerificationRequired !== false
                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                      : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {localKey.keyVerificationRequired !== false ? 'Required' : 'Bypassed (OFF)'}
                </button>
              </div>

              <div className="rounded-2xl border rkx-card p-5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold rkx-text-primary">Anti-Bot Key Guard</p>
                  <p className="text-xs rkx-text-muted">Blocks automated bots &amp; instant callback scripts</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = {
                      ...localKey,
                      botProtectionEnabled: localKey.botProtectionEnabled === false,
                    };
                    setLocalKey(next);
                    handleSaveKeySettings(next);
                  }}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold ${
                    localKey.botProtectionEnabled !== false
                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                      : 'rkx-surface-2 rkx-text-muted'
                  }`}
                >
                  {localKey.botProtectionEnabled !== false ? 'Protected' : 'Off'}
                </button>
              </div>

              <div className="rounded-2xl border rkx-card p-5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold rkx-text-primary">AroLinks Integration</p>
                  <p className="text-xs rkx-text-muted">Master toggle for Ad links</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = { ...localKey, arolinksEnabled: !localKey.arolinksEnabled };
                    setLocalKey(next);
                    handleSaveKeySettings(next);
                  }}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold ${
                    localKey.arolinksEnabled
                      ? 'bg-cyan-500/20 rkx-text-accent'
                      : 'rkx-surface-2 rkx-text-muted'
                  }`}
                >
                  {localKey.arolinksEnabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>

              <div className="rounded-2xl border rkx-card p-5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold rkx-text-primary">Key Generation</p>
                  <p className="text-xs rkx-text-muted">Allow users to create keys</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = { ...localKey, keyGenerationEnabled: !localKey.keyGenerationEnabled };
                    setLocalKey(next);
                    handleSaveKeySettings(next);
                  }}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold ${
                    localKey.keyGenerationEnabled
                      ? 'bg-purple-500/20 text-purple-700 dark:text-purple-300'
                      : 'rkx-surface-2 rkx-text-muted'
                  }`}
                >
                  {localKey.keyGenerationEnabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>
            </div>

            {integration && (
              <div className="rounded-2xl border border-amber-500/35 rkx-card p-5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <h3 className="text-sm font-bold rkx-text-brand-accent">Server AroLinks API Health</h3>
                  <button
                    type="button"
                    onClick={handleTestAroLinksApi}
                    className="rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-1.5 text-xs font-semibold rkx-text-accent hover:bg-cyan-500/20"
                  >
                    Test AroLinks API Now
                  </button>
                </div>
                <p className="text-xs rkx-text-muted">
                  API Configured: <strong className="rkx-text-primary">{integration.arolinksApiConfigured ? 'Yes' : 'No'}</strong> · Callback Mode:{' '}
                  <strong className="rkx-text-primary">{integration.completionVerificationMode}</strong>
                </p>
              </div>
            )}

            {/* Real-Time Connected Visitors Control Panel */}
            <div className="rounded-[24px] border rkx-card p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-bold rkx-text-primary flex items-center gap-2">
                    <Users className="h-4 w-4 text-emerald-500" />
                    Live Connected Visitors ({liveVisitors.length})
                  </h3>
                  <p className="text-xs rkx-text-muted">
                    Every connected browser/device in real time — grant free access, revoke, block, or force sync with 1 click.
                  </p>
                </div>
              </div>

              {liveVisitors.length === 0 ? (
                <p className="text-xs rkx-text-muted py-4 text-center">
                  No external visitor streams open right now. Visitors appear automatically when they open the portal.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                  {liveVisitors.map((v) => (
                    <div
                      key={v.clientId}
                      className="rounded-xl border rkx-border rkx-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono-tabular font-bold rkx-text-primary">{v.deviceId}</span>
                          <span className="rounded-md rkx-surface-2 border rkx-border px-2 py-0.5 text-[10px] font-bold uppercase rkx-text-accent">
                            {v.view}
                          </span>
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                              v.blocked
                                ? 'bg-rose-500/20 text-rose-500'
                                : v.activated
                                  ? 'bg-emerald-500/20 text-emerald-500'
                                  : 'bg-amber-500/15 text-amber-500'
                            }`}
                          >
                            {v.blocked ? 'Blocked' : v.accessType}
                          </span>
                        </div>
                        <p className="text-[11px] rkx-text-muted mt-0.5">
                          {v.userAgentShort} · Connected {new Date(v.connectedAt).toLocaleTimeString()}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => copyText(v.deviceId, `vis_${v.clientId}`)}
                          className="rounded-lg border rkx-border rkx-surface-2 px-2 py-1 text-[11px] font-semibold rkx-text-primary inline-flex items-center gap-1"
                        >
                          {copiedId === `vis_${v.clientId}` ? (
                            <Check className="h-3 w-3 text-emerald-500" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          ID
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setBulkCount(1);
                            setManualDeviceId(v.deviceId);
                            setAutoActivateOnCreate(true);
                            setActiveTab('keys');
                          }}
                          className="rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-bold rkx-text-accent"
                        >
                          Issue Key
                        </button>
                        {!v.activated && !v.blocked && (
                          <button
                            type="button"
                            onClick={async () => {
                              await adminFetch('/api/admin/free-access/grant', {
                                method: 'POST',
                                body: JSON.stringify({ deviceId: v.deviceId, expiresAt: null }),
                              });
                              setNotice(`Granted instant free access to ${v.deviceId}`);
                              await Promise.all([loadAdminWorkspace(), onConfigUpdated()]);
                            }}
                            className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-300"
                          >
                            Grant Free
                          </button>
                        )}
                        {v.accessType === 'free_access' && (
                          <button
                            type="button"
                            onClick={() => void handleRevokeFreeAccess(v.deviceId)}
                            className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-amber-500"
                          >
                            Revoke
                          </button>
                        )}
                        {v.blocked ? (
                          <button
                            type="button"
                            onClick={() => void handleUnblockDevice(v.deviceId)}
                            className="rounded-lg border border-emerald-500/40 px-2.5 py-1 text-[11px] font-bold text-emerald-500"
                          >
                            Unblock
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleBlockDevice(v.deviceId, 'Blocked live by administrator.')}
                            className="rounded-lg border border-rose-500/40 px-2.5 py-1 text-[11px] font-bold text-rose-500"
                          >
                            Block
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleForceRefreshAll(false, v.deviceId)}
                          className="rounded-lg border rkx-border rkx-surface-2 px-2.5 py-1 text-[11px] font-semibold rkx-text-accent"
                        >
                          Sync
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: THEMES, LOGOS, KEY PHOTO, OWNER PROFILE, 7-BANNERS, SOCIAL GATE & ANNOUNCEMENT */}
        {activeTab === 'branding' && (
          <div className="space-y-6">
            {/* Global Website Theme, Text Color & Font Family Defaults */}
            <div className="rounded-[24px] border rkx-card p-6 space-y-5">
              <div>
                <h2 className="font-display text-lg sm:text-xl font-bold rkx-text-primary flex items-center gap-2">
                  <Palette className="h-5 w-5 rkx-text-accent" />
                  Default Website Theme, Text Color &amp; Typography
                </h2>
                <p className="text-xs rkx-text-muted mt-0.5">
                  Configure the default appearance (including 2-Color Red &amp; White, Crisp White, Pure Black, Obsidian, Text Color, and Font Family). Visitors can also customize these inside the 3-line Menu Dashboard.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="rounded-2xl border rkx-border rkx-surface p-4 space-y-3">
                  <p className="text-xs font-bold uppercase tracking-wider rkx-text-muted">Background Theme</p>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ['red_white', 'Red & White', 'linear-gradient(135deg,#FFFFFF 50%,#DC2626 50%)'],
                        ['white', 'Crisp White', '#FFFFFF'],
                        ['black', 'Pure Black', '#000000'],
                        ['obsidian', 'Obsidian', '#060A17'],
                      ] as const
                    ).map(([modeId, label, swatch]) => {
                      const active = localSite.themeMode === modeId;
                      return (
                        <button
                          key={modeId}
                          type="button"
                          onClick={() => {
                            setLocalSite({ ...localSite, themeMode: modeId });
                            onChangeTheme(modeId);
                          }}
                          className={`rounded-xl border px-3 py-2.5 text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                            active
                              ? 'border-red-500 bg-red-500/15 rkx-text-primary ring-2 ring-red-500/35'
                              : 'rkx-border rkx-surface-2 rkx-text-muted'
                          }`}
                        >
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-slate-400/50 shrink-0"
                            style={{ background: swatch }}
                          />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-2xl border rkx-border rkx-surface p-4 space-y-3">
                  <p className="text-xs font-bold uppercase tracking-wider rkx-text-muted">Text Color Mode</p>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ['default', 'Auto Default', '#22D3EE'],
                        ['red', 'Crimson Red', '#DC2626'],
                        ['orange', 'Vibrant Orange', '#F97316'],
                        ['white', 'Pure White', '#FFFFFF'],
                      ] as const
                    ).map(([accentId, label, swatch]) => {
                      const active = localSite.textAccent === accentId;
                      return (
                        <button
                          key={accentId}
                          type="button"
                          onClick={() => {
                            setLocalSite({ ...localSite, textAccent: accentId });
                            onToggleAccent(accentId);
                          }}
                          className={`rounded-xl border px-3 py-2.5 text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                            active
                              ? 'border-orange-500 bg-orange-500/15 rkx-text-primary ring-2 ring-orange-500/35'
                              : 'rkx-border rkx-surface-2 rkx-text-muted'
                          }`}
                        >
                          <span
                            className="h-3 w-3 rounded-full border border-slate-400/50 shrink-0"
                            style={{ backgroundColor: swatch }}
                          />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-2xl border rkx-border rkx-surface p-4 space-y-3">
                  <p className="text-xs font-bold uppercase tracking-wider rkx-text-muted flex items-center gap-1.5">
                    <Type className="h-3.5 w-3.5" />
                    Default Font Style
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ['modern', 'Modern (Outfit)'],
                        ['editorial', 'Serif (Playfair)'],
                        ['condensed', 'Bold (Oswald)'],
                        ['clean', 'Clean (DM Sans)'],
                        ['mono', 'Mono (JetBrains)'],
                      ] as const
                    ).map(([fontId, label]) => {
                      const active = (localSite.fontFamily || 'modern') === fontId;
                      return (
                        <button
                          key={fontId}
                          type="button"
                          onClick={() => setLocalSite({ ...localSite, fontFamily: fontId })}
                          className={`rounded-xl border px-2.5 py-2 text-[11px] font-bold transition-all ${
                            active
                              ? 'border-cyan-500 bg-cyan-500/15 rkx-text-primary ring-2 ring-cyan-500/35'
                              : 'rkx-border rkx-surface-2 rkx-text-muted'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <label className="flex items-center justify-between gap-4 rounded-2xl border border-cyan-500/30 bg-cyan-500/5 px-4 py-3.5">
                <div>
                  <span className="block text-xs sm:text-sm font-bold rkx-text-primary">
                    Push Theme &amp; Font Globally to All Visitors (Override User Local Choices)
                  </span>
                  <span className="text-[11px] rkx-text-muted">
                    When enabled, saving above immediately replaces any visitor&rsquo;s saved local theme, text color, or font with yours.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(localSite.forceGlobalTheme)}
                  onChange={(e) => setLocalSite({ ...localSite, forceGlobalTheme: e.target.checked })}
                  className="h-5 w-5 accent-cyan-500 shrink-0"
                />
              </label>
            </div>

            {/* Brand Identity + Direct Header Logo, Loading Logo & Key Verify Photo Upload */}
            <div className="rounded-[24px] border rkx-card p-6 space-y-5">
              <div>
                <h2 className="font-display text-lg sm:text-xl font-bold rkx-text-primary">
                  Brand Identity, Logos &amp; Key Verify Screen Photo
                </h2>
                <p className="text-xs rkx-text-muted">
                  Upload separate images for the Header Logo, Animated Loading Screen Logo, and Key Verification Screen Photo directly from your device.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium rkx-text-muted mb-1.5">Brand Name</label>
                  <input
                    type="text"
                    value={localSite.brandName}
                    onChange={(e) => setLocalSite({ ...localSite, brandName: e.target.value })}
                    className="w-full rounded-xl border rkx-border rkx-surface px-4 py-2.5 text-sm rkx-text-primary focus:border-cyan-500/60 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium rkx-text-muted mb-1.5">Footer Powered By Text</label>
                  <input
                    type="text"
                    value={localSite.poweredByText}
                    onChange={(e) => setLocalSite({ ...localSite, poweredByText: e.target.value })}
                    className="w-full rounded-xl border rkx-border rkx-surface px-4 py-2.5 text-sm rkx-text-primary focus:border-cyan-500/60 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Main Header & Portal Logo Upload Card */}
                <div className="rounded-2xl border rkx-border rkx-surface p-4 space-y-3">
                  <div className="flex items-center gap-3">
                    <BrandMark brandName={localSite.brandName} logoUrl={localSite.logoUrl} size="md" shape="square" animated={false} />
                    <div>
                      <p className="text-xs font-bold rkx-text-primary">Main Brand Logo</p>
                      <p className="text-[11px] rkx-text-muted">Header, Auth &amp; Social Popup</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={logoFileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        void handleDirectImageUpload(file, 'logo');
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingKind === 'logo'}
                      onClick={() => logoFileRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-primary px-3 py-2 text-xs font-bold"
                    >
                      {uploadingKind === 'logo' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                      Upload Logo
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setLocalSite({
                          ...localSite,
                          logoUrl: DEFAULT_LOGO_URL,
                        })
                      }
                      className="rounded-xl border rkx-border rkx-surface-2 px-3 py-2 text-xs rkx-text-muted hover:rkx-text-primary"
                    >
                      Reset
                    </button>
                  </div>
                  <input
                    type="text"
                    value={localSite.logoUrl}
                    onChange={(e) => setLocalSite({ ...localSite, logoUrl: e.target.value })}
                    placeholder="/assets/raavankingx-logo.jpg or https://..."
                    className="w-full rounded-xl border rkx-border rkx-card-flat px-3 py-2 text-xs font-mono-tabular rkx-text-muted focus:outline-none"
                  />
                </div>

                {/* Dedicated Loading Screen Logo & Animation Card */}
                <div className="rounded-2xl border rkx-border rkx-surface p-4 space-y-3">
                  <div className="flex items-center gap-3">
                    <BrandMark
                      brandName={localSite.brandName}
                      logoUrl={localSite.loadingLogoUrl || localSite.logoUrl}
                      size="md"
                      shape="circle"
                      animated={(localSite.loadingAnimation || 'orbit') !== 'none'}
                      animationStyle={localSite.loadingAnimation || 'orbit'}
                    />
                    <div>
                      <p className="text-xs font-bold rkx-text-primary">Loading Screen Logo &amp; Animation</p>
                      <p className="text-[11px] rkx-text-muted">Live preview shown during startup splash</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={loadingLogoFileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        void handleDirectImageUpload(file, 'loading_logo');
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingKind === 'loading_logo'}
                      onClick={() => loadingLogoFileRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-reversed px-3 py-2 text-xs font-bold"
                    >
                      {uploadingKind === 'loading_logo' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      Upload Loading Logo
                    </button>
                    {localSite.loadingLogoUrl && (
                      <button
                        type="button"
                        onClick={() => setLocalSite({ ...localSite, loadingLogoUrl: '' })}
                        className="rounded-xl border rkx-border rkx-surface-2 px-3 py-2 text-xs rkx-text-muted hover:rkx-text-primary"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={localSite.loadingLogoUrl}
                    onChange={(e) => setLocalSite({ ...localSite, loadingLogoUrl: e.target.value })}
                    placeholder="Optional — defaults to Brand Logo"
                    className="w-full rounded-xl border rkx-border rkx-card-flat px-3 py-2 text-xs font-mono-tabular rkx-text-muted focus:outline-none"
                  />
                  <div className="space-y-1.5 pt-1">
                    <label className="block text-[11px] font-bold uppercase tracking-wider rkx-text-muted">
                      Loading Animation Style
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'orbit', label: 'Golden Orbit' },
                          { id: 'pulse', label: 'Neon Pulse' },
                          { id: 'flip3d', label: '3D Coin Spin' },
                          { id: 'float', label: 'Floating Aura' },
                          { id: 'radar', label: 'Radar Wave' },
                          { id: 'none', label: 'Static (None)' },
                        ] as Array<{ id: SiteLoadingAnimation; label: string }>
                      ).map((opt) => {
                        const active = (localSite.loadingAnimation || 'orbit') === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setLocalSite({ ...localSite, loadingAnimation: opt.id })}
                            className={`rounded-xl border px-2.5 py-2 text-[11px] font-bold transition-all ${
                              active
                                ? 'border-amber-400 bg-amber-500/20 text-amber-500 dark:text-amber-300 shadow-sm'
                                : 'rkx-border rkx-card-flat rkx-text-muted hover:rkx-text-primary'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Loading Page Timing (1-15 Seconds) */}
                  <div className="space-y-2 pt-2 border-t rkx-border">
                    <div className="flex items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider rkx-text-muted">
                        <Clock className="h-3.5 w-3.5 rkx-text-accent" />
                        Loading Page Timing
                      </label>
                      <span className="font-mono-tabular text-xs font-extrabold rkx-text-accent">
                        {normalizeLoadingDurationSec(localSite.loadingDurationSeconds)}s
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setLocalSite({
                            ...localSite,
                            loadingDurationSeconds: Math.max(
                              1,
                              normalizeLoadingDurationSec(localSite.loadingDurationSeconds) - 1
                            ),
                          })
                        }
                        className="rounded-lg border rkx-border rkx-card-flat px-2.5 py-1 text-xs font-bold rkx-text-primary hover:border-cyan-500/40"
                      >
                        -1s
                      </button>
                      <input
                        type="range"
                        min={1}
                        max={15}
                        step={1}
                        value={normalizeLoadingDurationSec(localSite.loadingDurationSeconds)}
                        onChange={(e) =>
                          setLocalSite({
                            ...localSite,
                            loadingDurationSeconds: normalizeLoadingDurationSec(e.target.value),
                          })
                        }
                        className="flex-1 accent-cyan-400 cursor-pointer"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setLocalSite({
                            ...localSite,
                            loadingDurationSeconds: Math.min(
                              15,
                              normalizeLoadingDurationSec(localSite.loadingDurationSeconds) + 1
                            ),
                          })
                        }
                        className="rounded-lg border rkx-border rkx-card-flat px-2.5 py-1 text-xs font-bold rkx-text-primary hover:border-cyan-500/40"
                      >
                        +1s
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {[1, 2, 3, 5, 8, 12].map((sec) => {
                        const active = normalizeLoadingDurationSec(localSite.loadingDurationSeconds) === sec;
                        return (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => setLocalSite({ ...localSite, loadingDurationSeconds: sec })}
                            className={`rounded-lg border px-2.5 py-1 font-mono-tabular text-[11px] font-bold transition-colors ${
                              active
                                ? 'border-cyan-400 bg-cyan-500/20 rkx-text-accent'
                                : 'rkx-border rkx-card-flat rkx-text-muted hover:rkx-text-primary'
                            }`}
                          >
                            {sec}s
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Dedicated Key Verify Screen Photo Upload Card */}
                <div className="rounded-2xl border rkx-border rkx-surface p-4 space-y-3">
                  <div className="flex items-center gap-3">
                    {localSite.activationPhotoUrl ? (
                      <img
                        src={localSite.activationPhotoUrl}
                        alt="Key Verify Hero"
                        referrerPolicy="no-referrer"
                        onError={handleBannerError}
                        className="h-12 w-20 rounded-xl object-cover border rkx-border shrink-0"
                      />
                    ) : (
                      <div className="h-12 w-20 rounded-xl border border-dashed rkx-border flex items-center justify-center rkx-text-muted shrink-0">
                        <Image className="h-5 w-5" />
                      </div>
                    )}
                    <div>
                      <p className="text-xs font-bold rkx-text-primary">Key Verify Screen Photo</p>
                      <p className="text-[11px] rkx-text-muted">Displayed on Key Activation card</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={activationPhotoFileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        void handleDirectImageUpload(file, 'activation_photo');
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingKind === 'activation_photo'}
                      onClick={() => activationPhotoFileRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-orange-500/40 bg-orange-500/15 px-3 py-2 text-xs font-bold text-orange-600 dark:text-orange-300"
                    >
                      {uploadingKind === 'activation_photo' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      Upload Key Photo
                    </button>
                    {localSite.activationPhotoUrl && (
                      <button
                        type="button"
                        onClick={() => setLocalSite({ ...localSite, activationPhotoUrl: '' })}
                        className="rounded-xl border rkx-border rkx-surface-2 px-3 py-2 text-xs rkx-text-muted hover:rkx-text-primary"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={localSite.activationPhotoUrl || ''}
                    onChange={(e) => setLocalSite({ ...localSite, activationPhotoUrl: e.target.value })}
                    placeholder="Optional photo URL for Key Verify screen"
                    className="w-full rounded-xl border rkx-border rkx-card-flat px-3 py-2 text-xs font-mono-tabular rkx-text-muted focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Developer / Owner Profile Card (Shown Inside 3-Line Menu Dashboard) */}
            <div className="rounded-[24px] border rkx-card p-6 space-y-5">
              <div>
                <h3 className="font-display text-lg font-bold rkx-text-primary flex items-center gap-2">
                  <Code2 className="h-4 w-4 rkx-text-accent" />
                  Owner / Developer Profile (3-Line Menu Dashboard)
                </h3>
                <p className="text-xs rkx-text-muted">
                  Upload your owner photo, name, role, and bio. Users see this inside the 3-line Hamburger Dashboard Drawer.
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-5 items-start">
                <div className="rounded-2xl border rkx-border rkx-surface p-4 space-y-3 text-center">
                  <div className="mx-auto h-20 w-20 rounded-2xl overflow-hidden border rkx-border bg-slate-900/10 flex items-center justify-center">
                    {localSite.ownerPhotoUrl ? (
                      <img
                        src={localSite.ownerPhotoUrl}
                        alt={localSite.ownerName || 'Owner'}
                        referrerPolicy="no-referrer"
                        onError={handleLogoError}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <UserIcon className="h-8 w-8 rkx-text-muted" />
                    )}
                  </div>
                  <input
                    ref={ownerPhotoFileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      void handleDirectImageUpload(file, 'owner_photo');
                    }}
                  />
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      disabled={uploadingKind === 'owner_photo'}
                      onClick={() => ownerPhotoFileRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-primary px-3 py-2 text-xs font-bold"
                    >
                      {uploadingKind === 'owner_photo' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      Upload Owner Photo
                    </button>
                    {localSite.ownerPhotoUrl && (
                      <button
                        type="button"
                        onClick={() => setLocalSite({ ...localSite, ownerPhotoUrl: '' })}
                        className="rounded-xl border rkx-border rkx-surface-2 px-3 py-2 text-xs rkx-text-muted"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium rkx-text-muted mb-1.5">Owner / Developer Name</label>
                    <input
                      type="text"
                      value={localSite.ownerName || ''}
                      onChange={(e) => setLocalSite({ ...localSite, ownerName: e.target.value })}
                      placeholder="RaavanKingX"
                      className="w-full rounded-xl border rkx-border rkx-surface px-4 py-2.5 text-sm rkx-text-primary focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium rkx-text-muted mb-1.5">Role / Title</label>
                    <input
                      type="text"
                      value={localSite.ownerRole || ''}
                      onChange={(e) => setLocalSite({ ...localSite, ownerRole: e.target.value })}
                      placeholder="Founder & Lead Developer"
                      className="w-full rounded-xl border rkx-border rkx-surface px-4 py-2.5 text-sm rkx-text-primary focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium rkx-text-muted mb-1.5">Developer Bio / About</label>
                    <textarea
                      rows={3}
                      value={localSite.ownerBio || ''}
                      onChange={(e) => setLocalSite({ ...localSite, ownerBio: e.target.value })}
                      placeholder="Building fast mock tests, smart revision mixes, and curated study resources."
                      className="w-full rounded-xl border rkx-border rkx-surface px-4 py-2.5 text-sm rkx-text-primary focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* 7-Banner Multi-Upload, Bigger Carousel & Text Overlay Editor */}
            <div className="rounded-[24px] border rkx-card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-bold rkx-text-primary flex items-center gap-2">
                    <ImagePlus className="h-4 w-4 rkx-text-accent" />
                    Large Home Banners Carousel ({localSite.homeBanners.length} / 7 Slots)
                  </h3>
                  <p className="text-xs rkx-text-muted">
                    Upload up to 7 large banners and write custom Headlines &amp; Subtitles with 2-color Red &amp; White or vibrant text styles directly on each banner.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={bannerFileRef}
                    type="file"
                    multiple
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    onChange={(e) => {
                      const files = e.target.files;
                      void handleMultiBannerUpload(files).finally(() => {
                        if (bannerFileRef.current) bannerFileRef.current.value = '';
                      });
                    }}
                  />
                  <button
                    type="button"
                    disabled={uploadingKind === 'banner' || localSite.homeBanners.length >= 7}
                    onClick={() => bannerFileRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-xl rkx-cta-primary px-4 py-2 text-xs font-bold disabled:opacity-45"
                  >
                    {uploadingKind === 'banner' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    {localSite.homeBanners.length >= 7
                      ? '7 / 7 Limit Reached'
                      : `Upload Banners (${7 - localSite.homeBanners.length} left)`}
                  </button>
                </div>
              </div>

              {localSite.homeBanners.length === 0 ? (
                <div className="rounded-2xl border border-dashed rkx-border rkx-surface p-8 text-center text-xs rkx-text-muted">
                  No home banners uploaded yet. Click &ldquo;Upload Banners&rdquo; above to add up to 7 large promotional slides.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {localSite.homeBanners.map((slide, idx) => (
                    <div
                      key={slide.id}
                      className="rounded-2xl border rkx-border rkx-surface p-4 space-y-3"
                    >
                      <div className="relative overflow-hidden rounded-xl border rkx-border rkx-surface">
                        <img
                          src={slide.imageUrl}
                          alt={slide.title || `Banner ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          onError={handleBannerError}
                          className="w-full h-44 object-cover"
                        />
                        {(slide.title || slide.subtitle) && (
                          <div
                            className={`absolute inset-0 flex flex-col justify-end p-3 bg-gradient-to-t from-slate-950/85 via-slate-950/30 to-transparent ${
                              slide.textPosition === 'center' ? 'justify-center items-center text-center' : ''
                            }`}
                          >
                            {slide.title && (
                              <span
                                className={`text-sm font-black leading-tight ${
                                  slide.textStyle === 'red_white'
                                    ? 'bg-red-600 text-white px-2.5 py-0.5 rounded-lg inline-block'
                                    : slide.textStyle === 'orange'
                                      ? 'text-orange-400'
                                      : slide.textStyle === 'gold'
                                        ? 'text-amber-300'
                                        : 'text-white'
                                }`}
                              >
                                {slide.title}
                              </span>
                            )}
                            {slide.subtitle && (
                              <span className="mt-1 text-[11px] font-medium text-white/90 line-clamp-1">
                                {slide.subtitle}
                              </span>
                            )}
                          </div>
                        )}
                        <span className="absolute top-2 left-2 rounded-lg bg-slate-950/80 px-2.5 py-1 text-[11px] font-bold font-mono-tabular text-white">
                          Slide #{idx + 1}
                        </span>
                        <div className="absolute top-2 right-2 flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveBannerSlide(idx, -1)}
                            className="rounded-lg bg-slate-950/80 p-1.5 text-white disabled:opacity-35 hover:bg-slate-900"
                            title="Move earlier"
                          >
                            <ArrowLeft className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === localSite.homeBanners.length - 1}
                            onClick={() => moveBannerSlide(idx, 1)}
                            className="rounded-lg bg-slate-950/80 p-1.5 text-white disabled:opacity-35 hover:bg-slate-900"
                            title="Move later"
                          >
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeBannerSlide(idx)}
                            className="rounded-lg bg-rose-600/90 p-1.5 text-white hover:bg-rose-600"
                            title="Delete banner"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <input
                          type="text"
                          value={slide.title || ''}
                          onChange={(e) => updateBannerSlide(idx, { title: e.target.value })}
                          placeholder="Headline text to write on banner..."
                          className="w-full rounded-xl border rkx-border rkx-card-flat px-3 py-2 text-xs font-semibold rkx-text-primary focus:outline-none"
                        />
                        <input
                          type="text"
                          value={slide.subtitle || ''}
                          onChange={(e) => updateBannerSlide(idx, { subtitle: e.target.value })}
                          placeholder="Optional subtitle / badge text on banner..."
                          className="w-full rounded-xl border rkx-border rkx-card-flat px-3 py-2 text-xs rkx-text-primary focus:outline-none"
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <select
                            value={slide.textStyle || 'red_white'}
                            onChange={(e) =>
                              updateBannerSlide(idx, {
                                textStyle: e.target.value as HomeBannerSlide['textStyle'],
                              })
                            }
                            className="rounded-xl border rkx-border rkx-card-flat px-2.5 py-2 text-xs font-semibold rkx-text-primary focus:outline-none"
                          >
                            <option value="red_white">Red &amp; White Style</option>
                            <option value="white">Pure White</option>
                            <option value="orange">Vibrant Orange</option>
                            <option value="gold">Royal Gold</option>
                          </select>
                          <select
                            value={slide.textPosition || 'bottom'}
                            onChange={(e) =>
                              updateBannerSlide(idx, {
                                textPosition: e.target.value as HomeBannerSlide['textPosition'],
                              })
                            }
                            className="rounded-xl border rkx-border rkx-card-flat px-2.5 py-2 text-xs font-semibold rkx-text-primary focus:outline-none"
                          >
                            <option value="bottom">Bottom Overlay</option>
                            <option value="center">Center Overlay</option>
                          </select>
                          <input
                            type="url"
                            value={slide.linkUrl || ''}
                            onChange={(e) => updateBannerSlide(idx, { linkUrl: e.target.value })}
                            placeholder="Tap link (https://...)"
                            className="rounded-xl border rkx-border rkx-card-flat px-2.5 py-2 text-xs font-mono-tabular rkx-text-muted focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Social Links Hub (Instagram, YouTube, WhatsApp, Telegram) */}
            <div className="rounded-[24px] border rkx-card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-bold rkx-text-primary flex items-center gap-2">
                    <Share2 className="h-4 w-4 rkx-text-accent" />
                    Social &amp; Community Links Section
                  </h3>
                  <p className="text-xs rkx-text-muted">
                    Add your Instagram, YouTube, WhatsApp, and Telegram links. Shown inside the 3-line Menu Dashboard &amp; Portal Social Bar.
                  </p>
                </div>

                <label className="inline-flex items-center gap-2 rounded-xl border rkx-border rkx-surface px-3.5 py-2 text-xs font-semibold rkx-text-primary">
                  <input
                    type="checkbox"
                    checked={localSite.socialSectionEnabled}
                    onChange={(e) => setLocalSite({ ...localSite, socialSectionEnabled: e.target.checked })}
                    className="h-4 w-4 accent-cyan-500"
                  />
                  Show Social Bar
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold rkx-text-muted mb-1.5">
                    <Instagram className="h-3.5 w-3.5 text-pink-500" />
                    Instagram URL
                  </label>
                  <input
                    type="url"
                    value={localSite.instagramUrl}
                    onChange={(e) => setLocalSite({ ...localSite, instagramUrl: e.target.value })}
                    placeholder="https://instagram.com/yourhandle"
                    className="w-full rounded-xl border rkx-border rkx-surface px-4 py-2.5 text-sm rkx-text-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold rkx-text-muted mb-1.5">
                    <Youtube className="h-3.5 w-3.5 text-red-500" />
                    YouTube Channel URL
                  </label>
                  <input
                    type="url"
                    value={localSite.youtubeUrl}
                    onChange={(e) => setLocalSite({ ...localSite, youtubeUrl: e.target.value })}
                    placeholder="https://youtube.com/@yourchannel"
                    className="w-full rounded-xl border rkx-border rkx-surface px-4 py-2.5 text-sm rkx-text-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold rkx-text-muted mb-1.5">
                    <MessageCircle className="h-3.5 w-3.5 text-emerald-500" />
                    WhatsApp Channel / Group URL
                  </label>
                  <input
                    type="url"
                    value={localSite.whatsappUrl}
                    onChange={(e) => setLocalSite({ ...localSite, whatsappUrl: e.target.value })}
                    placeholder="https://whatsapp.com/channel/... or https://wa.me/..."
                    className="w-full rounded-xl border rkx-border rkx-surface px-4 py-2.5 text-sm rkx-text-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-semibold rkx-text-muted mb-1.5">
                    <Send className="h-3.5 w-3.5 text-sky-500" />
                    Telegram Channel URL
                  </label>
                  <input
                    type="url"
                    value={localSite.telegramUrl}
                    onChange={(e) => setLocalSite({ ...localSite, telegramUrl: e.target.value })}
                    placeholder="https://t.me/raavankingx"
                    className="w-full rounded-xl border rkx-border rkx-surface px-4 py-2.5 text-sm rkx-text-primary focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t rkx-border">
                <p className="text-[11px] rkx-text-muted">
                  Social Bar on Portal &amp; Activation Page is currently:{' '}
                  <strong className={localSite.socialSectionEnabled ? 'text-emerald-500' : 'text-rose-500'}>
                    {localSite.socialSectionEnabled ? 'ACTIVE (Visible)' : 'HIDDEN'}
                  </strong>
                </p>
                <button
                  type="button"
                  onClick={() =>
                    handleSaveSiteSettings(
                      localSite,
                      'Social Links updated live across Portal, Menu & Activation screen!'
                    )
                  }
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-xl rkx-cta-primary px-5 py-2.5 text-xs font-bold"
                >
                  <Save className="h-4 w-4" />
                  {saving ? 'Saving...' : 'Save & Publish Social Links'}
                </button>
              </div>
            </div>

            {/* Sequential Force Social Join Gate + Live Popup Preview */}
            <div className="rounded-[24px] border rkx-card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-bold rkx-text-primary flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 rkx-text-accent" />
                    Join Our Official Channels — Force Sequential Gate &amp; Live Preview
                  </h3>
                  <p className="text-xs rkx-text-muted">
                    When enabled, visitors must visit &amp; verify all channels in sequence (with automatic wait timer) before entering Key Verify or the Exam Portal.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="inline-flex items-center gap-2 rounded-xl border rkx-border rkx-surface px-3.5 py-2 text-xs font-semibold rkx-text-primary">
                    <input
                      type="checkbox"
                      checked={localSite.telegramEnabled}
                      onChange={(e) => setLocalSite({ ...localSite, telegramEnabled: e.target.checked })}
                      className="h-4 w-4 accent-cyan-500"
                    />
                    Telegram Active
                  </label>
                  <label className="inline-flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-xs font-bold text-red-600 dark:text-red-300">
                    <input
                      type="checkbox"
                      checked={localSite.telegramGateEnabled}
                      onChange={(e) => setLocalSite({ ...localSite, telegramGateEnabled: e.target.checked })}
                      className="h-4 w-4 accent-red-600"
                    />
                    Force Join Gate (ON/OFF)
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-[1.2fr_0.9fr] gap-6 items-start">
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs rkx-text-muted mb-1">Gate Sequence Rule</label>
                      <select
                        value={localSite.socialGateMode || 'all_sequence'}
                        onChange={(e) =>
                          setLocalSite({
                            ...localSite,
                            socialGateMode: e.target.value === 'any_one' ? 'any_one' : 'all_sequence',
                          })
                        }
                        className="w-full rounded-xl border rkx-border rkx-surface px-3 py-2.5 text-xs font-bold rkx-text-primary"
                      >
                        <option value="all_sequence">All Channels in Sequence</option>
                        <option value="any_one">Any 1 Channel</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs rkx-text-muted mb-1">Return Wait (Seconds)</label>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={localSite.telegramGateSeconds}
                        onChange={(e) =>
                          setLocalSite({
                            ...localSite,
                            telegramGateSeconds: Math.max(1, Math.min(30, Number(e.target.value) || 5)),
                          })
                        }
                        className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 font-mono-tabular text-xs rkx-text-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-xs rkx-text-muted mb-1">Primary Channel Name</label>
                      <input
                        type="text"
                        value={localSite.telegramChannelName}
                        onChange={(e) => setLocalSite({ ...localSite, telegramChannelName: e.target.value })}
                        className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 text-xs rkx-text-primary"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div>
                      <p className="text-xs font-bold rkx-text-primary">
                        Gate Channels ({(localSite.socialGateChannels || []).filter((c) => c.enabled && c.url.trim()).length} Active / {(localSite.socialGateChannels || []).length} Total)
                      </p>
                      <p className="text-[11px] rkx-text-muted">
                        Only links toggled Active below appear in the visitor Join Gate popup.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const current = Array.isArray(localSite.socialGateChannels) ? localSite.socialGateChannels : [];
                          if (current.length > 0) {
                            const updated = current.map((ch, idx) => ({ ...ch, enabled: idx === 0 }));
                            setLocalSite({ ...localSite, socialGateChannels: updated });
                            setNotice('Only Step #1 is kept Active in the Join Gate. Click Save below to publish.');
                          } else if (localSite.telegramUrl?.trim()) {
                            setLocalSite({
                              ...localSite,
                              socialGateChannels: [
                                {
                                  id: `ch_tg_${Date.now()}`,
                                  platform: 'telegram',
                                  title: 'TELEGRAM',
                                  description: `Join ${localSite.telegramChannelName || localSite.brandName} on Telegram for updates!`,
                                  buttonText: 'JOIN NOW',
                                  url: localSite.telegramUrl.trim(),
                                  enabled: true,
                                },
                              ],
                            });
                            setNotice('Set only 1 Active link (Telegram) in Join Gate. Click Save below to publish.');
                          } else {
                            addSocialGateChannel('telegram');
                          }
                        }}
                        className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-[11px] font-bold rkx-text-brand-accent"
                      >
                        Use 1 Active Link Only
                      </button>
                      <button
                        type="button"
                        onClick={importSocialUrlsToGate}
                        className="rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-[11px] font-bold rkx-text-accent"
                      >
                        Sync Social URLs Above
                      </button>
                      <button
                        type="button"
                        onClick={() => addSocialGateChannel('telegram')}
                        className="inline-flex items-center gap-1 rounded-xl rkx-cta-primary px-3 py-1.5 text-[11px] font-bold"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Channel Step
                      </button>
                    </div>
                  </div>

                  {(!localSite.socialGateChannels || localSite.socialGateChannels.length === 0) ? (
                    <div className="rounded-2xl border border-dashed rkx-border rkx-surface p-5 text-xs rkx-text-muted">
                      No custom gate sequence added yet — the popup automatically builds steps from your Telegram, YouTube, Instagram, and WhatsApp URLs above. Click &ldquo;Sync Social URLs Above&rdquo; or &ldquo;Add Channel Step&rdquo; to customize titles, button labels, and exact order.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {localSite.socialGateChannels.map((ch, idx) => (
                        <div key={ch.id} className="rounded-2xl border rkx-border rkx-surface p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="rounded-lg bg-slate-950/80 text-white px-2 py-0.5 text-[11px] font-bold font-mono-tabular">
                                Step #{idx + 1}
                              </span>
                              <select
                                value={ch.platform}
                                onChange={(e) =>
                                  updateSocialGateChannel(idx, {
                                    platform: e.target.value as SocialGateChannel['platform'],
                                  })
                                }
                                className="rounded-lg border rkx-border rkx-card-flat px-2.5 py-1 text-xs font-semibold rkx-text-primary"
                              >
                                <option value="telegram">Telegram</option>
                                <option value="youtube">YouTube</option>
                                <option value="instagram">Instagram</option>
                                <option value="whatsapp">WhatsApp</option>
                                <option value="custom">Custom Link</option>
                              </select>
                              <label className="inline-flex items-center gap-1.5 text-xs rkx-text-muted">
                                <input
                                  type="checkbox"
                                  checked={ch.enabled}
                                  onChange={(e) => updateSocialGateChannel(idx, { enabled: e.target.checked })}
                                  className="h-3.5 w-3.5 accent-cyan-500"
                                />
                                Active
                              </label>
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveSocialGateChannel(idx, -1)}
                                className="rounded-lg border rkx-border px-2 py-1 text-[11px] rkx-text-muted disabled:opacity-35"
                              >
                                Up
                              </button>
                              <button
                                type="button"
                                disabled={idx === (localSite.socialGateChannels?.length || 0) - 1}
                                onClick={() => moveSocialGateChannel(idx, 1)}
                                className="rounded-lg border rkx-border px-2 py-1 text-[11px] rkx-text-muted disabled:opacity-35"
                              >
                                Down
                              </button>
                              <button
                                type="button"
                                onClick={() => removeSocialGateChannel(idx)}
                                className="rounded-lg bg-rose-600/90 p-1.5 text-white hover:bg-rose-600"
                                title="Remove channel"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={ch.title}
                              onChange={(e) => updateSocialGateChannel(idx, { title: e.target.value })}
                              placeholder="Card Title (e.g. TELEGRAM)"
                              className="rounded-xl border rkx-border rkx-card-flat px-3 py-2 text-xs font-semibold rkx-text-primary"
                            />
                            <input
                              type="text"
                              value={ch.buttonText}
                              onChange={(e) => updateSocialGateChannel(idx, { buttonText: e.target.value })}
                              placeholder="Button Text (e.g. JOIN NOW)"
                              className="rounded-xl border rkx-border rkx-card-flat px-3 py-2 text-xs font-semibold rkx-text-primary"
                            />
                          </div>
                          <input
                            type="text"
                            value={ch.description}
                            onChange={(e) => updateSocialGateChannel(idx, { description: e.target.value })}
                            placeholder="Short description on card..."
                            className="w-full rounded-xl border rkx-border rkx-card-flat px-3 py-2 text-xs rkx-text-primary"
                          />
                          <input
                            type="url"
                            value={ch.url}
                            onChange={(e) => updateSocialGateChannel(idx, { url: e.target.value })}
                            placeholder="https://..."
                            className="w-full rounded-xl border rkx-border rkx-card-flat px-3 py-2 text-xs font-mono-tabular rkx-text-muted"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Live User Popup Preview matching Screenshot */}
                <div className="rounded-2xl border rkx-border bg-slate-950/60 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
                      Live User Gate Preview
                    </span>
                    <span className="text-[11px] font-mono-tabular text-slate-400">
                      {localSite.telegramGateEnabled ? 'LOCKED ON' : 'GATE OFF'}
                    </span>
                  </div>
                  <TelegramGateModal siteSettings={localSite} onVerified={() => {}} previewMode />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t rkx-border">
                <p className="text-[11px] rkx-text-muted">
                  Force Join Gate is{' '}
                  <strong className={localSite.telegramGateEnabled ? 'text-emerald-500' : 'text-amber-500'}>
                    {localSite.telegramGateEnabled ? 'ENABLED (Blocks portal until joined)' : 'OFF'}
                  </strong>
                </p>
                <button
                  type="button"
                  onClick={() =>
                    handleSaveSiteSettings(
                      localSite,
                      localSite.telegramGateEnabled
                        ? 'Force Join Gate is NOW LIVE on the website!'
                        : 'Join Gate settings saved & updated live!'
                    )
                  }
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-xl rkx-cta-primary px-5 py-2.5 text-xs font-bold"
                >
                  <Save className="h-4 w-4" />
                  {saving ? 'Publishing...' : 'Save & Publish Join Gate'}
                </button>
              </div>
            </div>

            {/* Center Announcement Popup + Blink + Image Upload + Publish Now */}
            <div className="rounded-[24px] border rkx-card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-bold rkx-text-primary flex items-center gap-2">
                    <Megaphone className="h-4 w-4 rkx-text-brand-accent" />
                    Center Announcement Popup (Mock Portal)
                  </h3>
                  <p className="text-xs rkx-text-muted">
                    Appears dead-center when the Mock Portal opens. Enable Blink Alert for urgent attention.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="inline-flex items-center gap-2 rounded-xl border rkx-border rkx-surface px-3.5 py-2 text-xs font-semibold rkx-text-primary">
                    <input
                      type="checkbox"
                      checked={localSite.announcementEnabled}
                      onChange={(e) => setLocalSite({ ...localSite, announcementEnabled: e.target.checked })}
                      className="h-4 w-4 accent-cyan-500"
                    />
                    Popup Enabled
                  </label>

                  <label className="inline-flex items-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-700 dark:text-amber-200">
                    <input
                      type="checkbox"
                      checked={localSite.announcementBlink}
                      onChange={(e) => setLocalSite({ ...localSite, announcementBlink: e.target.checked })}
                      className="h-4 w-4 accent-amber-500"
                    />
                    <BellRing className="h-3.5 w-3.5" />
                    Blink Effect
                  </label>
                </div>
              </div>

              {/* Alert Theme Presets */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs rkx-text-muted mr-1">Popup Style:</span>
                {(
                  [
                    ['cyan', 'Cyan Neon'],
                    ['urgent', 'Urgent Red Alert'],
                    ['gold', 'Royal Gold'],
                  ] as const
                ).map(([styleId, label]) => (
                  <button
                    key={styleId}
                    type="button"
                    onClick={() => setLocalSite({ ...localSite, announcementStyle: styleId })}
                    className={`rounded-xl px-3.5 py-1.5 text-xs font-bold border transition-colors ${
                      localSite.announcementStyle === styleId
                        ? 'border-cyan-500 bg-cyan-500/20 rkx-text-primary'
                        : 'rkx-border rkx-surface rkx-text-muted'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Announcement Image Upload */}
              <div className="rounded-2xl border rkx-border rkx-surface p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-semibold rkx-text-primary">Announcement Image (Optional)</span>
                  <div className="flex items-center gap-2">
                    <input
                      ref={announcementFileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        void handleDirectImageUpload(file, 'announcement');
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingKind === 'announcement'}
                      onClick={() => announcementFileRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/15 px-3.5 py-1.5 text-xs font-bold rkx-text-accent"
                    >
                      {uploadingKind === 'announcement' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      Upload Popup Image
                    </button>
                    {localSite.announcementImageUrl && (
                      <button
                        type="button"
                        onClick={() => setLocalSite({ ...localSite, announcementImageUrl: '' })}
                        className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
                {localSite.announcementImageUrl && (
                  <img
                    src={localSite.announcementImageUrl}
                    alt="Announcement preview"
                    referrerPolicy="no-referrer"
                    onError={handleBannerError}
                    className="max-h-44 rounded-xl border rkx-border object-cover"
                  />
                )}
              </div>

              <div className="grid grid-cols-1 gap-4">
                <div>
                  <label className="block text-xs font-medium rkx-text-muted mb-1.5">Announcement Title</label>
                  <input
                    type="text"
                    value={localSite.announcementTitle}
                    onChange={(e) => setLocalSite({ ...localSite, announcementTitle: e.target.value })}
                    className="w-full rounded-xl border rkx-border rkx-surface px-4 py-2.5 text-sm rkx-text-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium rkx-text-muted mb-1.5">Announcement Message</label>
                  <textarea
                    rows={3}
                    value={localSite.announcementBody}
                    onChange={(e) => setLocalSite({ ...localSite, announcementBody: e.target.value })}
                    className="w-full rounded-xl border rkx-border rkx-surface px-4 py-2.5 text-sm rkx-text-primary focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={saving}
                  onClick={handlePublishAnnouncementNow}
                  className="inline-flex items-center gap-2 rounded-xl rkx-cta-reversed px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider shadow-[0_8px_24px_rgba(147,51,234,0.3)]"
                >
                  <Sparkles className="h-4 w-4" />
                  Publish Announcement Now
                </button>
                {localSite.announcementPublishedAt && (
                  <span className="text-[11px] font-mono-tabular rkx-text-muted">
                    Last Published: {new Date(localSite.announcementPublishedAt).toLocaleString()}
                  </span>
                )}
              </div>
            </div>

            {/* Website Shutdown Control */}
            <div className="rounded-[24px] border rkx-card p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-base font-bold rkx-text-primary">Website Shutdown Control</h3>
                  <p className="text-xs rkx-text-muted">Turn off to immediately close the site to visitors.</p>
                </div>
                <input
                  type="checkbox"
                  checked={localSite.websiteOpen}
                  onChange={(e) => setLocalSite({ ...localSite, websiteOpen: e.target.checked })}
                  className="h-5 w-5 accent-cyan-500"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs rkx-text-muted mb-1">Maintenance Title</label>
                  <input
                    type="text"
                    value={localSite.maintenanceTitle}
                    onChange={(e) => setLocalSite({ ...localSite, maintenanceTitle: e.target.value })}
                    className="w-full rounded-xl border rkx-border rkx-surface px-4 py-2.5 text-sm rkx-text-primary"
                  />
                </div>
                <div>
                  <label className="block text-xs rkx-text-muted mb-1">Maintenance Message</label>
                  <input
                    type="text"
                    value={localSite.maintenanceMessage}
                    onChange={(e) => setLocalSite({ ...localSite, maintenanceMessage: e.target.value })}
                    className="w-full rounded-xl border rkx-border rkx-surface px-4 py-2.5 text-sm rkx-text-primary"
                  />
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleSaveSiteSettings()}
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-2xl rkx-cta-primary px-7 py-3.5 text-sm font-extrabold shadow-[0_10px_28px_rgba(34,211,238,0.25)] hover:opacity-95"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving All Settings...' : 'Save Themes, Fonts, Logos, Banners, Social Gate & Profile'}
            </button>
          </div>
        )}

        {/* TAB 3: ADVANCED KEY MANAGEMENT */}
        {activeTab === 'keys' && (
          <div className="space-y-6">
            <form
              onSubmit={handleGenerateManualKey}
              className="rounded-[24px] border rkx-card p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold rkx-text-primary flex items-center gap-2">
                    <KeyRound className="h-4 w-4 rkx-text-brand-accent" />
                    Advanced Key Generator (Single, Custom &amp; Bulk)
                  </h2>
                  <p className="text-xs rkx-text-muted">
                    Create custom-named keys or generate up to 50 keys in one batch with device &amp; expiry controls.
                  </p>
                </div>

                <div className="flex items-center gap-1.5 p-1 rounded-xl rkx-surface border rkx-border">
                  <button
                    type="button"
                    onClick={() => setBulkCount(1)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                      bulkCount === 1 ? 'bg-cyan-500/20 rkx-text-accent' : 'rkx-text-muted'
                    }`}
                  >
                    Single Key
                  </button>
                  <button
                    type="button"
                    onClick={() => setBulkCount(10)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                      bulkCount > 1 ? 'bg-purple-500/20 text-purple-700 dark:text-purple-300' : 'rkx-text-muted'
                    }`}
                  >
                    Bulk Batch
                  </button>
                </div>
              </div>

              {/* Duration Presets */}
              <div className="flex flex-wrap items-center gap-2">
                {DURATION_PRESETS.map((p) => (
                  <button
                    key={p.days}
                    type="button"
                    onClick={() => {
                      if (p.days === 0) {
                        setManualIsLifetime(true);
                        setManualDays(0);
                      } else {
                        setManualIsLifetime(false);
                        setManualDays(p.days);
                      }
                    }}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                      (p.days === 0 && manualIsLifetime) || (!manualIsLifetime && manualDays === p.days)
                        ? 'border-cyan-500 bg-cyan-500/20 rkx-text-primary'
                        : 'rkx-border rkx-surface rkx-text-muted'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                {bulkCount > 1 ? (
                  <div>
                    <label className="block text-xs rkx-text-muted mb-1">Batch Quantity (2–50)</label>
                    <input
                      type="number"
                      min={2}
                      max={50}
                      value={bulkCount}
                      onChange={(e) => setBulkCount(Math.max(2, Math.min(50, Number(e.target.value) || 2)))}
                      className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 font-mono-tabular text-xs rkx-text-primary"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs rkx-text-muted mb-1">Custom Key Code (Optional)</label>
                    <input
                      type="text"
                      placeholder="e.g. RKX-VIP-2026"
                      value={customKeyCode}
                      onChange={(e) => setCustomKeyCode(e.target.value.toUpperCase())}
                      className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 font-mono-tabular text-xs rkx-text-primary"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs rkx-text-muted mb-1">Key Prefix</label>
                  <input
                    type="text"
                    maxLength={8}
                    value={keyPrefix}
                    onChange={(e) => setKeyPrefix(e.target.value.toUpperCase())}
                    placeholder="RKX"
                    className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 font-mono-tabular text-xs rkx-text-primary"
                  />
                </div>

                <div>
                  <label className="block text-xs rkx-text-muted mb-1">Custom Expiry (Optional)</label>
                  <input
                    type="datetime-local"
                    value={manualCustomExpiry}
                    onChange={(e) => setManualCustomExpiry(e.target.value)}
                    className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 text-xs rkx-text-primary"
                  />
                </div>

                <div>
                  <label className="block text-xs rkx-text-muted mb-1">Max Activations</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={manualMaxActivations}
                    onChange={(e) => setManualMaxActivations(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 font-mono-tabular text-xs rkx-text-primary"
                  />
                </div>

                <div>
                  <label className="block text-xs rkx-text-muted mb-1">Bind Device ID (Single)</label>
                  <input
                    type="text"
                    disabled={bulkCount > 1}
                    placeholder={bulkCount > 1 ? 'Unbound in bulk' : 'RKXDEV_...'}
                    value={manualDeviceId}
                    onChange={(e) => setManualDeviceId(e.target.value)}
                    className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 font-mono-tabular text-xs rkx-text-primary disabled:opacity-45"
                  />
                </div>
              </div>

              {bulkCount === 1 && manualDeviceId.trim() && (
                <label className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs">
                  <div>
                    <span className="font-bold text-emerald-700 dark:text-emerald-300">
                      Instant Unlock Bound Device Immediately
                    </span>
                    <p className="text-[11px] rkx-text-muted">
                      Member&apos;s screen opens straight into the Exam Portal without manually typing this key.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={autoActivateOnCreate}
                    onChange={(e) => setAutoActivateOnCreate(e.target.checked)}
                    className="h-4 w-4 accent-emerald-500 shrink-0"
                  />
                </label>
              )}

              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-xl rkx-cta-primary px-5 py-2.5 text-xs font-extrabold"
              >
                <Plus className="h-4 w-4" />
                {bulkCount > 1
                  ? `Generate ${bulkCount} Keys Batch`
                  : manualDeviceId.trim() && autoActivateOnCreate
                    ? 'Create Key & Unlock Device Now'
                    : 'Generate Access Key'}
              </button>

              {lastBatchKeys.length > 0 && (
                <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                      Latest Generated ({lastBatchKeys.length})
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          lastBatchKeys.map((k) => k.keyCode).join('\n'),
                          'bulk_copy'
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-800 dark:text-emerald-200"
                    >
                      {copiedId === 'bulk_copy' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      Copy All Keys
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {lastBatchKeys.map((bk) => (
                      <span
                        key={bk.keyCode}
                        className="rounded-lg border border-emerald-500/35 rkx-surface px-2.5 py-1 font-mono-tabular text-xs font-semibold rkx-text-brand-accent"
                      >
                        {bk.keyCode}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </form>

            {/* Keys Directory + Filters + Bulk Actions + CSV Export */}
            <div className="rounded-[24px] border rkx-card overflow-hidden">
              <div className="p-5 border-b rkx-border space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-bold rkx-text-primary">Issued Access Keys Directory</h3>
                    <p className="text-xs rkx-text-muted">
                      Showing {filteredKeys.length} of {keys.length} keys · Select rows for bulk actions, copy invite links, extend, or revoke.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleBulkKeyAction('purge_expired')}
                      className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-500 whitespace-nowrap shrink-0"
                    >
                      Purge Expired
                    </button>
                    <button
                      type="button"
                      onClick={() => exportKeysCsv(filteredKeys)}
                      className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-3.5 py-2 text-xs font-semibold rkx-text-accent hover:border-cyan-500/40 whitespace-nowrap shrink-0"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Export CSV
                    </button>
                  </div>
                </div>

                {selectedKeyCodes.length > 0 && (
                  <div className="rounded-xl border border-cyan-500/35 bg-cyan-500/10 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-bold rkx-text-accent font-mono-tabular">
                      {selectedKeyCodes.length} selected
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleBulkKeyAction('extend', 7)}
                        className="rounded-lg border rkx-border rkx-surface px-2.5 py-1 font-semibold rkx-text-primary"
                      >
                        +7d Selected
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleBulkKeyAction('reactivate')}
                        className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 font-semibold text-emerald-600 dark:text-emerald-300"
                      >
                        Reactivate
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleBulkKeyAction('revoke')}
                        className="rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 font-semibold text-amber-500"
                      >
                        Revoke
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleBulkKeyAction('delete')}
                        className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 font-semibold text-rose-500"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedKeyCodes([])}
                        className="px-2 py-1 rkx-text-muted underline"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 rounded-xl border rkx-border rkx-surface px-3.5 flex-1">
                    <Search className="h-4 w-4 rkx-text-muted shrink-0" />
                    <input
                      type="text"
                      value={keySearch}
                      onChange={(e) => setKeySearch(e.target.value)}
                      placeholder="Search by Key Code, Device ID, or Source..."
                      className="w-full bg-transparent py-2.5 text-xs rkx-text-primary placeholder:opacity-50 focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {(['all', 'active', 'unused', 'expired', 'revoked'] as const).map((status) => (
                      <button
                        key={status}
                        type="button"
                        onClick={() => setKeyFilter(status)}
                        className={`rounded-xl px-3 py-1.5 text-xs font-bold capitalize transition-colors ${
                          keyFilter === status
                            ? 'rkx-cta-primary'
                            : 'border rkx-border rkx-surface rkx-text-muted hover:rkx-text-primary'
                        }`}
                      >
                        {status}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="rkx-surface rkx-text-muted border-b rkx-border">
                    <tr>
                      <th className="px-3 py-3 w-8">
                        <input
                          type="checkbox"
                          checked={
                            filteredKeys.length > 0 &&
                            filteredKeys.every((k) => selectedKeyCodes.includes(k.keyCode))
                          }
                          onChange={(e) =>
                            setSelectedKeyCodes(
                              e.target.checked ? filteredKeys.map((k) => k.keyCode) : []
                            )
                          }
                          aria-label="Select all visible keys"
                          className="accent-cyan-500"
                        />
                      </th>
                      <th className="px-4 py-3 font-medium">Key Code</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      <th className="px-4 py-3 font-medium">Bound Device</th>
                      <th className="px-4 py-3 font-medium">Uses</th>
                      <th className="px-4 py-3 font-medium">Expiry</th>
                      <th className="px-4 py-3 font-medium text-right">Advanced Controls</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y rkx-border">
                    {filteredKeys.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center rkx-text-muted">
                          No matching access keys found.
                        </td>
                      </tr>
                    ) : (
                      filteredKeys.map((k) => {
                        const isExpired =
                          k.status === 'expired' ||
                          (k.expiresAt ? new Date(k.expiresAt).getTime() <= Date.now() : false);
                        const displayStatus =
                          k.status === 'revoked' ? 'revoked' : isExpired ? 'expired' : k.status;
                        const statusStyle =
                          displayStatus === 'active'
                            ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 border-emerald-500/35'
                            : displayStatus === 'unused'
                              ? 'text-amber-700 dark:text-amber-300 bg-amber-500/15 border-amber-500/35'
                              : displayStatus === 'revoked'
                                ? 'text-rose-700 dark:text-rose-300 bg-rose-500/15 border-rose-500/35'
                                : 'rkx-text-muted rkx-surface-2 rkx-border';
                        const checked = selectedKeyCodes.includes(k.keyCode);

                        return (
                          <tr key={k.keyCode} className="hover:opacity-95">
                            <td className="px-3 py-3">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setSelectedKeyCodes((prev) =>
                                    e.target.checked
                                      ? [...prev, k.keyCode]
                                      : prev.filter((c) => c !== k.keyCode)
                                  )
                                }
                                className="accent-cyan-500"
                              />
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2">
                                <span className="font-mono-tabular font-bold rkx-text-brand-accent">{k.keyCode}</span>
                                <button
                                  type="button"
                                  onClick={() => copyText(k.keyCode, k.keyCode)}
                                  className="rkx-text-muted hover:rkx-text-accent"
                                  title="Copy key"
                                >
                                  {copiedId === k.keyCode ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    copyText(
                                      `${window.location.origin}/?key=${encodeURIComponent(k.keyCode)}`,
                                      `inv_${k.keyCode}`
                                    )
                                  }
                                  className="rkx-text-muted hover:rkx-text-accent"
                                  title="Copy Direct Invite Link"
                                >
                                  {copiedId === `inv_${k.keyCode}` ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                                  ) : (
                                    <Share2 className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </div>
                              <span className="text-[10px] uppercase rkx-text-muted">{k.source}</span>
                            </td>
                            <td className="px-4 py-3">
                              <span className={`inline-block rounded-lg border px-2 py-0.5 text-[11px] font-bold capitalize ${statusStyle}`}>
                                {displayStatus}
                              </span>
                            </td>
                            <td className="px-4 py-3 font-mono-tabular rkx-text-primary">
                              {k.boundDeviceId || 'Unbound'}
                            </td>
                            <td className="px-4 py-3 font-mono-tabular rkx-text-primary">
                              {k.activationCount} / {k.maxActivations}
                            </td>
                            <td className="px-4 py-3 font-mono-tabular rkx-text-primary">
                              {k.isLifetime
                                ? 'Lifetime'
                                : k.expiresAt
                                  ? new Date(k.expiresAt).toLocaleDateString()
                                  : `${k.durationDays}d`}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                {!k.isLifetime && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleExtendKey(k.keyCode, { addDays: 7 })}
                                      className="rounded-lg border rkx-border rkx-surface-2 px-2 py-1 text-[11px] font-semibold rkx-text-accent hover:border-cyan-500"
                                    >
                                      +7d
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleExtendKey(k.keyCode, { addDays: 30 })}
                                      className="rounded-lg border rkx-border rkx-surface-2 px-2 py-1 text-[11px] font-semibold rkx-text-accent hover:border-cyan-500"
                                    >
                                      +30d
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleExtendKey(k.keyCode, { setLifetime: true })}
                                      className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-[11px] font-semibold rkx-text-brand-accent hover:bg-amber-500/20"
                                    >
                                      Lifetime
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleResetDevice({ keyCode: k.keyCode })}
                                  className="inline-flex items-center gap-1 rounded-lg border rkx-border rkx-surface-2 px-2 py-1 text-[11px] font-semibold rkx-text-primary hover:border-cyan-500"
                                  title="Reset Device Binding"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  Reset
                                </button>
                                {k.status === 'revoked' ? (
                                  <button
                                    type="button"
                                    onClick={() => handleReactivateKey(k.keyCode)}
                                    className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
                                  >
                                    Restore
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleRevokeKey(k.keyCode)}
                                    className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-2 py-1 text-[11px] font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-500/15"
                                  >
                                    <XCircle className="h-3 w-3" />
                                    Revoke
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteKey(k.keyCode)}
                                  className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-1.5 text-rose-600 dark:text-rose-300 hover:bg-rose-500/25"
                                  title="Delete Key"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: AROLINKS KEY GENERATION SETTINGS */}
        {activeTab === 'arolinks' && (
          <div className="space-y-6">
            <div className="rounded-[24px] border rkx-card p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-xl font-bold rkx-text-primary">AroLinks Key Generation Settings</h2>
                  <p className="text-xs rkx-text-muted">
                    Control Ad Page Count, link rules, and default key validity.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleTestAroLinksApi}
                  className="rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 text-xs font-semibold rkx-text-accent"
                >
                  Test AroLinks Server API
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="flex items-center justify-between rounded-xl border rkx-border rkx-surface p-4">
                  <div>
                    <span className="block text-sm font-medium rkx-text-primary">Require Access Key Gate (ON/OFF)</span>
                    <span className="text-[11px] rkx-text-muted">Turn OFF to skip Key Verification page completely</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={localKey.keyVerificationRequired !== false}
                    onChange={(e) => setLocalKey({ ...localKey, keyVerificationRequired: e.target.checked })}
                    className="h-5 w-5 accent-emerald-500"
                  />
                </label>

                <label className="flex items-center justify-between rounded-xl border rkx-border rkx-surface p-4">
                  <div>
                    <span className="block text-sm font-medium rkx-text-primary">Anti-Bot Key Verification Guard</span>
                    <span className="text-[11px] rkx-text-muted">Require browser proof-of-work &amp; block key bypass bots</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={localKey.botProtectionEnabled !== false}
                    onChange={(e) => setLocalKey({ ...localKey, botProtectionEnabled: e.target.checked })}
                    className="h-5 w-5 accent-emerald-500"
                  />
                </label>

                <label className="flex items-center justify-between rounded-xl border rkx-border rkx-surface p-4">
                  <span className="text-sm font-medium rkx-text-primary">Enable AroLinks Integration</span>
                  <input
                    type="checkbox"
                    checked={localKey.arolinksEnabled}
                    onChange={(e) => setLocalKey({ ...localKey, arolinksEnabled: e.target.checked })}
                    className="h-5 w-5 accent-cyan-500"
                  />
                </label>

                <label className="flex items-center justify-between rounded-xl border rkx-border rkx-surface p-4">
                  <span className="text-sm font-medium rkx-text-primary">Enable Key Generation</span>
                  <input
                    type="checkbox"
                    checked={localKey.keyGenerationEnabled}
                    onChange={(e) => setLocalKey({ ...localKey, keyGenerationEnabled: e.target.checked })}
                    className="h-5 w-5 accent-cyan-500"
                  />
                </label>
              </div>

              <div className="space-y-2.5">
                <label className="block text-xs font-medium rkx-text-muted">
                  Ad Page Count (1–5 Pages or Custom)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {[1, 2, 3, 4, 5].map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() => {
                        setLocalKey({ ...localKey, adPageCount: count });
                        setCustomPageInput(count);
                      }}
                      className={`px-4 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                        localKey.adPageCount === count
                          ? 'border-cyan-500 bg-cyan-500/20 rkx-text-primary'
                          : 'rkx-border rkx-surface rkx-text-muted'
                      }`}
                    >
                      {count} {count === 1 ? 'Page' : 'Pages'}
                    </button>
                  ))}
                  <div className="flex items-center gap-2 ml-2">
                    <span className="text-xs rkx-text-muted">Custom:</span>
                    <input
                      type="number"
                      min={1}
                      max={15}
                      value={customPageInput}
                      onChange={(e) => {
                        const val = Math.max(1, Math.min(15, Number(e.target.value) || 1));
                        setCustomPageInput(val);
                        setLocalKey({ ...localKey, adPageCount: val });
                      }}
                      className="w-20 rounded-xl border rkx-border rkx-surface px-3 py-1.5 font-mono-tabular text-xs rkx-text-primary"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3 pt-4 border-t rkx-border">
                <label className="block text-xs font-medium rkx-text-muted">
                  Default Generated Key Validity &amp; Binding
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {DURATION_PRESETS.map((preset) => (
                    <button
                      key={preset.days}
                      type="button"
                      onClick={() => setLocalKey({ ...localKey, defaultDurationDays: preset.days })}
                      className={`px-3.5 py-2 rounded-xl text-xs font-semibold border ${
                        localKey.defaultDurationDays === preset.days
                          ? 'border-amber-500 bg-amber-500/20 rkx-text-brand-accent'
                          : 'rkx-border rkx-surface rkx-text-muted'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                  <div className="flex items-center gap-2 ml-2">
                    <span className="text-xs rkx-text-muted">Custom Days:</span>
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      value={localKey.customDurationDays}
                      onChange={(e) => {
                        const val = Math.max(1, Math.min(3650, Number(e.target.value) || 1));
                        setLocalKey({ ...localKey, customDurationDays: val, defaultDurationDays: val });
                      }}
                      className="w-24 rounded-xl border rkx-border rkx-surface px-3 py-1.5 font-mono-tabular text-xs rkx-text-primary"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                  <label className="flex items-center justify-between rounded-xl border rkx-border rkx-surface p-4">
                    <span className="text-xs font-medium rkx-text-primary">Single Device Binding</span>
                    <input
                      type="checkbox"
                      checked={localKey.singleDeviceBinding}
                      onChange={(e) => setLocalKey({ ...localKey, singleDeviceBinding: e.target.checked })}
                      className="h-5 w-5 accent-cyan-500"
                    />
                  </label>
                  <div className="flex items-center justify-between rounded-xl border rkx-border rkx-surface p-4">
                    <span className="text-xs font-medium rkx-text-primary">Max Activations Per Key</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={localKey.maxActivationsPerKey}
                      onChange={(e) =>
                        setLocalKey({
                          ...localKey,
                          maxActivationsPerKey: Math.max(1, Math.min(100, Number(e.target.value) || 1)),
                        })
                      }
                      className="w-20 rounded-xl border rkx-border rkx-card-flat px-3 py-1.5 font-mono-tabular text-xs rkx-text-primary"
                    />
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleSaveKeySettings()}
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl rkx-cta-primary px-5 py-2.5 text-xs font-bold"
              >
                <Save className="h-4 w-4" />
                Save Ad Page &amp; Key Settings
              </button>
            </div>

            <form
              onSubmit={handleSaveAroLinksCredentials}
              className="rounded-[24px] border rkx-card p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-bold rkx-text-primary flex items-center gap-2">
                    <Link2 className="h-4 w-4 rkx-text-accent" />
                    AroLinks API URL &amp; Token
                  </h3>
                  <p className="text-xs rkx-text-muted">
                    Enter your AroLinks API URL and API Token. Saved strictly on the server.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {vaultStatus === 'synced' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 px-3 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Cloud Vault Synced
                    </span>
                  )}
                  {vaultStatus === 'restoring' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-cyan-500/15 border border-cyan-500/35 px-3 py-1 text-[11px] font-bold rkx-text-accent">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Restoring from Vault...
                    </span>
                  )}
                  {vaultStatus === 'missing' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/35 px-3 py-1 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                      Save once to lock in Cloud Vault
                    </span>
                  )}
                  {vaultStatus === 'error' && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 border border-rose-500/35 px-3 py-1 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                      <XCircle className="h-3.5 w-3.5" />
                      Cloud Vault Error
                    </span>
                  )}
                  {hasSavedToken && (
                    <span className="font-mono-tabular text-xs text-emerald-600 dark:text-emerald-300">
                      Saved Token: {tokenPreview}
                    </span>
                  )}
                </div>
              </div>

              {/* Live 3-Layer Persistence Health Monitor */}
              <div className="rounded-2xl border rkx-border rkx-surface p-3.5 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
                  <div className="rounded-xl border rkx-border rkx-card-flat px-3 py-2">
                    <p className="rkx-text-muted uppercase tracking-wider text-[10px] font-bold">Server Runtime</p>
                    <p
                      className={`mt-0.5 font-extrabold ${
                        integration?.arolinksSource === 'env'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : integration?.arolinksSource === 'disk'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {integration?.arolinksSource === 'env'
                        ? 'Permanent (Env Secret)'
                        : integration?.arolinksSource === 'disk'
                          ? 'Temporary (Resets on Restart)'
                          : 'Not Loaded on Server'}
                    </p>
                  </div>
                  <div className="rounded-xl border rkx-border rkx-card-flat px-3 py-2">
                    <p className="rkx-text-muted uppercase tracking-wider text-[10px] font-bold">Cloud Vault Backup</p>
                    <p
                      className={`mt-0.5 font-extrabold ${
                        vaultStatus === 'synced'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : vaultStatus === 'error'
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {vaultStatus === 'synced'
                        ? 'Backed Up (Admin Auto-Restore)'
                        : vaultStatus === 'restoring'
                          ? 'Auto-Restoring...'
                          : vaultStatus === 'error'
                            ? 'Sync Error'
                            : 'Not Saved Yet'}
                    </p>
                  </div>
                  <div className="rounded-xl border rkx-border rkx-card-flat px-3 py-2">
                    <p className="rkx-text-muted uppercase tracking-wider text-[10px] font-bold">Signing Key</p>
                    <p
                      className={`mt-0.5 font-extrabold ${
                        integration?.hasEnvSigningSecret
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {integration?.hasEnvSigningSecret ? 'Permanent (Env Secret)' : 'Auto-Managed (Resets on Restart)'}
                    </p>
                  </div>
                </div>

                {vaultError && (
                  <p className="text-[11px] text-rose-600 dark:text-rose-300 font-semibold">
                    Cloud Vault error: {vaultError}
                  </p>
                )}

                {(!integration?.hasEnvUrl || !integration?.hasEnvToken || !integration?.hasEnvSigningSecret) && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 space-y-2">
                    <p className="text-[11px] rkx-text-primary leading-relaxed">
                      <strong>Why it resets after restarts:</strong> Server disk clears automatically whenever the app sleeps, restarts, or republishes. Cloud Vault auto-restores when <em>you</em> open Admin Panel — to make Key Verification work <strong>forever with zero errors even when Admin Panel is closed</strong>, add these 3 secrets once in <strong>Settings → Secrets</strong>:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          { name: 'AROLINKS_API_BASE_URL', ok: Boolean(integration?.hasEnvUrl) },
                          { name: 'AROLINKS_API_TOKEN', ok: Boolean(integration?.hasEnvToken) },
                          { name: 'KEY_SIGNING_SECRET', ok: Boolean(integration?.hasEnvSigningSecret) },
                        ] as const
                      ).map((sec) => (
                        <button
                          key={sec.name}
                          type="button"
                          onClick={() => void handleCopySecretName(sec.name)}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[10px] font-mono-tabular font-bold transition-colors ${
                            sec.ok
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'border-amber-500/40 bg-black/10 dark:bg-white/5 rkx-text-primary hover:opacity-85'
                          }`}
                        >
                          {sec.ok ? <Check className="h-3 w-3" /> : copiedSecretName === sec.name ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                          {sec.name}
                          {sec.ok ? ' (Set)' : copiedSecretName === sec.name ? ' (Copied)' : ''}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium rkx-text-muted mb-1.5">API URL</label>
                  <input
                    type="url"
                    required
                    placeholder="https://arolinks.com/api"
                    value={apiUrlInput}
                    onChange={(e) => setApiUrlInput(e.target.value)}
                    className="w-full rounded-xl border rkx-border rkx-surface px-4 py-2.5 text-sm rkx-text-primary"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium rkx-text-muted mb-1.5">
                    API Token {hasSavedToken ? '(leave blank to keep existing)' : ''}
                  </label>
                  <input
                    type="password"
                    placeholder={hasSavedToken ? '••••••••••••••••' : 'Paste your AroLinks API token'}
                    value={apiTokenInput}
                    onChange={(e) => setApiTokenInput(e.target.value)}
                    className="w-full rounded-xl border rkx-border rkx-surface px-4 py-2.5 font-mono-tabular text-sm rkx-text-primary"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-xl rkx-cta-primary px-5 py-2.5 text-xs font-bold"
                >
                  <Save className="h-4 w-4" />
                  Save API URL &amp; Token
                </button>
                <button
                  type="button"
                  onClick={handleTestAroLinksApi}
                  className="rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2.5 text-xs font-semibold rkx-text-accent"
                >
                  Test Connection
                </button>
                {(vaultApiUrl || vaultStatus === 'synced') && (
                  <button
                    type="button"
                    onClick={() => void handleRestoreAroLinksFromVault()}
                    disabled={vaultStatus === 'restoring'}
                    className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-4 py-2.5 text-xs font-semibold rkx-text-primary"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Restore from Cloud Vault
                  </button>
                )}
              </div>
            </form>

            {/* AroLinks Verification Gate Sequencer CRUD */}
            <div className="rounded-[24px] border rkx-card p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-bold rkx-text-primary">
                    AroLinks Verification Gate Links ({links.length})
                  </h3>
                  <p className="text-xs rkx-text-muted">
                    Add custom gate labels, aliases, or specific destination URLs used per Ad Page step.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setLinks((prev) => [
                      ...prev,
                      {
                        id: `gate_${Date.now().toString(36)}`,
                        label: `Verification Step ${prev.length + 1}`,
                        destinationUrl: '',
                        sequence: prev.length + 1,
                        enabled: true,
                        customAlias: '',
                        apiOptions: '',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-primary px-3.5 py-2 text-xs font-bold"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Gate Step
                </button>
              </div>

              {links.length === 0 ? (
                <p className="text-xs rkx-text-muted">
                  No custom gates added — default auto-callback URLs are generated for each Ad Page step.
                </p>
              ) : (
                <div className="space-y-3">
                  {links.map((item, idx) => (
                    <div key={item.id} className="rounded-2xl border rkx-border rkx-surface p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="rounded-lg bg-slate-950/80 text-white px-2 py-0.5 font-mono-tabular text-[11px] font-bold">
                            Step #{idx + 1}
                          </span>
                          <label className="inline-flex items-center gap-1.5 text-xs rkx-text-muted">
                            <input
                              type="checkbox"
                              checked={item.enabled}
                              onChange={(e) => {
                                const next = [...links];
                                next[idx] = { ...item, enabled: e.target.checked };
                                setLinks(next);
                              }}
                              className="accent-cyan-500"
                            />
                            Enabled
                          </label>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => {
                              const next = [...links];
                              const [m] = next.splice(idx, 1);
                              next.splice(idx - 1, 0, m);
                              setLinks(next);
                            }}
                            className="rounded-lg border rkx-border px-2 py-1 text-[11px] rkx-text-muted disabled:opacity-35"
                          >
                            Up
                          </button>
                          <button
                            type="button"
                            disabled={idx === links.length - 1}
                            onClick={() => {
                              const next = [...links];
                              const [m] = next.splice(idx, 1);
                              next.splice(idx + 1, 0, m);
                              setLinks(next);
                            }}
                            className="rounded-lg border rkx-border px-2 py-1 text-[11px] rkx-text-muted disabled:opacity-35"
                          >
                            Down
                          </button>
                          <button
                            type="button"
                            onClick={() => setLinks(links.filter((_, i) => i !== idx))}
                            className="rounded-lg bg-rose-500/15 p-1.5 text-rose-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <input
                          type="text"
                          value={item.label}
                          onChange={(e) => {
                            const next = [...links];
                            next[idx] = { ...item, label: e.target.value };
                            setLinks(next);
                          }}
                          placeholder="Gate Label"
                          className="rounded-xl border rkx-border rkx-card-flat px-3 py-2 text-xs rkx-text-primary"
                        />
                        <input
                          type="text"
                          value={item.customAlias || ''}
                          onChange={(e) => {
                            const next = [...links];
                            next[idx] = { ...item, customAlias: e.target.value };
                            setLinks(next);
                          }}
                          placeholder="Custom Alias (Optional)"
                          className="rounded-xl border rkx-border rkx-card-flat px-3 py-2 font-mono-tabular text-xs rkx-text-primary"
                        />
                        <input
                          type="url"
                          value={item.destinationUrl}
                          onChange={(e) => {
                            const next = [...links];
                            next[idx] = { ...item, destinationUrl: e.target.value };
                            setLinks(next);
                          }}
                          placeholder="Optional Destination URL (leave blank for default)"
                          className="rounded-xl border rkx-border rkx-card-flat px-3 py-2 font-mono-tabular text-xs rkx-text-muted"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveAroLinksGateList()}
                className="inline-flex items-center gap-2 rounded-xl rkx-cta-primary px-5 py-2.5 text-xs font-bold"
              >
                <Save className="h-4 w-4" />
                Save Gate Links &amp; Push Live
              </button>
            </div>
          </div>
        )}

        {/* TAB 5: FREE ACCESS MANAGEMENT */}
        {activeTab === 'free_access' && (
          <div className="space-y-6">
            <form
              onSubmit={handleGrantFreeAccess}
              className="rounded-[24px] border rkx-card p-6 space-y-4"
            >
              <h2 className="font-display text-lg font-bold rkx-text-primary flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-emerald-500" />
                Manual Device ID Free Access
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs rkx-text-muted mb-1">Device ID</label>
                  <input
                    type="text"
                    placeholder="RKXDEV_..."
                    value={freeDeviceId}
                    onChange={(e) => setFreeDeviceId(e.target.value)}
                    className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 font-mono-tabular text-xs rkx-text-primary"
                  />
                </div>
                <div>
                  <label className="block text-xs rkx-text-muted mb-1">Expiry Date (Leave empty for Lifetime)</label>
                  <input
                    type="datetime-local"
                    value={freeExpiry}
                    onChange={(e) => setFreeExpiry(e.target.value)}
                    className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 text-xs rkx-text-primary"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    className="w-full rounded-xl rkx-cta-primary px-4 py-2.5 text-xs font-bold"
                  >
                    Grant Free Access
                  </button>
                </div>
              </div>
            </form>

            <div className="rounded-[24px] border rkx-card p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-display text-base font-bold rkx-text-primary">Device Access History</h3>
                <div className="relative">
                  <Search className="h-3.5 w-3.5 rkx-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search Device ID..."
                    value={searchDevice}
                    onChange={(e) => setSearchDevice(e.target.value)}
                    className="rounded-xl border rkx-border rkx-surface pl-8 pr-4 py-2 font-mono-tabular text-xs rkx-text-primary"
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                {filteredActivations.length === 0 ? (
                  <p className="text-xs rkx-text-muted">No matching device access records.</p>
                ) : (
                  filteredActivations.map((act) => (
                    <div
                      key={act.id}
                      className="rounded-xl border rkx-border rkx-surface px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-mono-tabular font-semibold rkx-text-primary">{act.deviceId}</p>
                        <p className="text-[11px] rkx-text-muted">
                          Type: {act.accessType === 'free_access' ? 'Free Access' : `Key (${act.keyCode})`} · Status:{' '}
                          <span className={act.status === 'active' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                            {act.status}
                          </span>{' '}
                          · Expires: {act.expiresAt ? new Date(act.expiresAt).toLocaleString() : 'Lifetime'}
                        </p>
                      </div>
                      {act.status === 'active' && (
                        <div className="flex items-center gap-2">
                          {act.accessType === 'free_access' ? (
                            <button
                              type="button"
                              onClick={() => handleRevokeFreeAccess(act.deviceId)}
                              className="rounded-xl border border-rose-500/40 px-3 py-1.5 text-xs text-rose-600 dark:text-rose-300"
                            >
                              Revoke Free Access
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleResetDevice({ deviceId: act.deviceId })}
                              className="rounded-xl border rkx-border px-3 py-1.5 text-xs rkx-text-accent"
                            >
                              Reset Device
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 6: SESSIONS & AUDIT LOGS */}
        {activeTab === 'history' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-[24px] border rkx-card p-6 space-y-4">
              <h3 className="font-display text-base font-bold rkx-text-primary flex items-center gap-2">
                <Activity className="h-4 w-4 rkx-text-accent" />
                Key Generation Sessions
              </h3>
              <div className="space-y-2.5 max-h-[480px] overflow-y-auto pr-1">
                {sessions.length === 0 ? (
                  <p className="text-xs rkx-text-muted">No generation sessions recorded yet.</p>
                ) : (
                  sessions.map((s) => (
                    <div key={s.sessionId} className="rounded-xl border rkx-border rkx-surface p-3.5 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-mono-tabular rkx-text-brand-accent">{s.sessionId}</span>
                        <span className="inline-flex items-center gap-1 font-semibold rkx-text-accent">
                          <CheckCircle2 className="h-3 w-3" />
                          {s.status} ({s.completedSteps}/{s.requiredSteps})
                        </span>
                      </div>
                      <p className="font-mono-tabular text-[11px] rkx-text-muted">Device: {s.deviceId}</p>
                      {s.issuedKeyCode && (
                        <p className="font-mono-tabular text-[11px] text-emerald-600 dark:text-emerald-300">Issued: {s.issuedKeyCode}</p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-[24px] border rkx-card p-6 space-y-4">
              <h3 className="font-display text-base font-bold rkx-text-primary flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 rkx-text-brand-accent" />
                Audit Logs
              </h3>
              <div className="space-y-2.5 max-h-[480px] overflow-y-auto pr-1">
                {auditLogs.length === 0 ? (
                  <p className="text-xs rkx-text-muted">No audit entries yet.</p>
                ) : (
                  auditLogs.map((log) => (
                    <div key={log.id} className="rounded-xl border rkx-border rkx-surface p-3.5 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold rkx-text-primary">{log.action}</span>
                        <span className="font-mono-tabular text-[11px] rkx-text-muted">
                          {new Date(log.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <p className="text-[11px] rkx-text-muted">{log.detail}</p>
                      <p className="font-mono-tabular text-[11px] rkx-text-muted">
                        Actor: {log.actor} · Target: {log.targetId}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB: CATEGORIES, THUMBNAILS, LOGOS & LAYOUTS */}
        {activeTab === 'categories' && (
          <AdminCategoriesTab
            categorySettings={categorySettings}
            allBooks={[
              ...customBooks.map((cb): CategoryCatalogBook => ({
                id: cb.id,
                name: cb.name,
                subject: cb.subject,
                isMockSeries: true,
                coverImageUrl: cb.coverImageUrl,
              })),
              ...catalogBooks
                .filter((cb) => !customBooks.some((x) => x.id === cb.id))
                .map((cb): CategoryCatalogBook => ({
                  id: cb.id,
                  name: cb.name,
                  subject: cb.subject,
                  chapters: cb.chapters,
                  questions: cb.questions,
                  isMockSeries:
                    cb.id.startsWith('spidy-') ||
                    cb.id.startsWith('boe-') ||
                    cb.id.startsWith('tb-') ||
                    cb.id.startsWith('ankit-') ||
                    Boolean((cb as { isMockSeries?: boolean }).isMockSeries),
                })),
            ]}
            loadingBooks={loadingBooks}
            saving={saving}
            onRefreshBooks={loadBooksWorkspace}
            onSave={handleSaveCategorySettings}
            onUploadAsset={handleUploadCategoryAsset}
          />
        )}

        {/* TAB: EXTERNAL FREE MOCK LINKS (RAUVANKINGX BRANDED HUB) */}
        {activeTab === 'free_links' && (
          <AdminExternalLinksTab
            links={externalLinks}
            brandName={localSite.brandName}
            saving={saving}
            onSave={handleSaveExternalLinks}
            onUploadAsset={handleUploadCategoryAsset}
          />
        )}

        {/* TAB: CUSTOM BOOKS, MOCKS & CATALOG VISIBILITY */}
        {activeTab === 'content' && (
          <AdminContentTab
            customBooks={customBooks}
            catalogBooks={catalogBooks}
            hiddenBookIds={localSite.hiddenBookIds || []}
            loadingBooks={loadingBooks}
            saving={saving}
            onRefreshBooks={loadBooksWorkspace}
            onSaveCustomBook={handleSaveCustomBook}
            onImportHtmlMock={handleImportHtmlMock}
            onDeleteCustomBook={handleDeleteCustomBook}
            onUpdateHiddenBooks={handleUpdateHiddenBooks}
          />
        )}

        {/* TAB: GOOGLE ADSENSE & MONETIZATION STUDIO */}
        {activeTab === 'ads' && (
          <AdminAdsTab
            localSite={localSite}
            setLocalSite={setLocalSite}
            saving={saving}
            onSaveSite={handleSaveSiteSettings}
          />
        )}

        {/* TAB: SECURITY, CLOUDFLARE SHIELD, BLOCKS, TEAM & BACKUP */}
        {activeTab === 'security' && (
          <AdminSecurityTab
            blockedDevices={blockedDevices}
            adminMembers={adminMembers}
            bootstrapEmails={bootstrapEmails}
            shieldData={shieldData}
            saving={saving}
            onRefreshShield={loadShieldData}
            onSaveShield={handleSaveShield}
            onUnbanShieldIp={handleUnbanShieldIp}
            onResetShieldStats={handleResetShieldStats}
            onBlockDevice={handleBlockDevice}
            onUnblockDevice={handleUnblockDevice}
            onAddAdminMember={handleAddAdminMember}
            onRemoveAdminMember={handleRemoveAdminMember}
            onDownloadBackup={() => handleDownloadBackup(true, true)}
            onRestoreBackup={handleRestoreBackup}
            onSyncRecordsToFirestore={handleSyncRecordsToFirestore}
          />
        )}

        {/* TAB: FULL BACKUP & ONE-CLICK PUSH CENTER */}
        {activeTab === 'backup' && (
          <AdminBackupTab
            siteSettings={localSite}
            keySettings={localKey}
            arolinksLinks={links}
            customBooks={customBooks}
            keysCount={keys.length}
            activationsCount={activations.length}
            blockedCount={blockedDevices.length}
            hasApiToken={hasSavedToken}
            saving={saving}
            pushProgress={pushProgress}
            onDownloadBackup={handleDownloadBackup}
            onImportAndPushAll={handleRestoreBackup}
            onPushCurrentToCloud={handlePushCurrentToCloud}
          />
        )}

        {/* TAB: ADVANCED LIVE & VISITS ANALYTICS */}
        {activeTab === 'analytics' && (
          <AdminAnalyticsTab adminFetch={adminFetch} />
        )}

        {/* TAB: ADVANCED ANNOUNCEMENTS & VOICE ALERTS */}
        {activeTab === 'announcements' && (
          <AdminAnnouncementsTab adminFetch={adminFetch} brandName={localSite.brandName} />
        )}
      </div>
    </div>
  );
}
