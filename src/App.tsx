import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc, getDocFromServer, onSnapshot } from 'firebase/firestore';
import { Bell, X } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { ActivationPage } from './components/ActivationPage';
import { AdminPanel } from './components/AdminPanel';
import { AnnouncementModal } from './components/AnnouncementModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExamPortal } from './components/ExamPortal';
import { IntermediateVerifyPage } from './components/IntermediateVerifyPage';
import { LoadingScreen } from './components/LoadingScreen';
import { MaintenanceScreen } from './components/MaintenanceScreen';
import type { PortalFontScale } from './components/PortalDrawer';
import { TelegramGateModal, buildEffectiveSocialGateChannels } from './components/TelegramGateModal';
import { getOrCreateDeviceId } from './lib/device';
import { auth, db, getAppCheckHeaders, testFirestoreConnection } from './lib/firebase';
import type {
  DeviceActivationInfo,
  HomeBannerSlide,
  KeySettings,
  PortalBroadcastPayload,
  SiteFontFamily,
  SiteLoadingAnimation,
  SiteSettings,
  SiteTextAccent,
  SiteThemeMode,
  SocialGateChannel,
} from './types/raavankingx';

const SOCIAL_GATE_STORAGE_KEY = 'rkx_social_gate_v2';
const BOOT_CACHE_KEY = 'rkx_boot_cache_v1';
const USER_THEME_KEY = 'rkx_user_theme_mode';
const USER_ACCENT_KEY = 'rkx_user_text_accent';
const USER_FONT_KEY = 'rkx_user_font_family';
const USER_SCALE_KEY = 'rkx_user_font_scale';

function normalizeLoadingAnimation(val: unknown): SiteLoadingAnimation {
  return val === 'pulse' || val === 'flip3d' || val === 'float' || val === 'radar' || val === 'none'
    ? val
    : 'orbit';
}

function normalizeLoadingDuration(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(15, Math.floor(n));
}

const DEFAULT_SITE_SETTINGS: SiteSettings = {
  brandName: 'RaavanKingX',
  poweredByText: 'Powered by RaavanKingX',
  logoUrl: '/assets/raavankingx-logo.jpg',
  loadingLogoUrl: '',
  loadingAnimation: 'orbit',
  loadingDurationSeconds: 1,
  activationPhotoUrl: '',
  themeMode: 'obsidian',
  textAccent: 'default',
  fontFamily: 'modern',
  forceGlobalTheme: false,
  homeBannerUrl: '',
  homeBannerTitle: '',
  homeBanners: [],
  websiteOpen: true,
  maintenanceTitle: 'Portal Temporarily Closed by Administrator',
  maintenanceMessage:
    'RaavanKingX Study & Mock Test Portal is currently paused for maintenance. Join our Telegram channel for updates.',
  announcementEnabled: true,
  announcementTitle: 'SSC & Railway 2026 Full Mock Series Live',
  announcementBody:
    'Chapter-wise PYQ compendiums, Black Book vocabulary decks, and timed CBT mock tests are unlocked upon activation.',
  announcementImageUrl: '',
  announcementBlink: true,
  announcementStyle: 'cyan',
  announcementPublishedAt: '',
  liveBannerEnabled: false,
  liveBannerText: '',
  liveBannerStyle: 'info',
  liveBannerUpdatedAt: '',
  hiddenBookIds: [],
  telegramEnabled: true,
  telegramGateEnabled: true,
  telegramGateSeconds: 5,
  telegramChannelName: 'RaavanKingX Official',
  telegramUrl: 'https://t.me/raavankingx',
  socialGateMode: 'all_sequence',
  socialGateChannels: [],
  socialSectionEnabled: true,
  instagramUrl: '',
  youtubeUrl: '',
  whatsappUrl: '',
  ownerName: 'RaavanKingX',
  ownerRole: 'Founder & Lead Developer',
  ownerBio: 'Building next-gen study compendiums and authentic CBT exam simulators for competitive aspirants.',
  ownerPhotoUrl: '',
};

const DEFAULT_KEY_SETTINGS: KeySettings = {
  arolinksEnabled: true,
  keyGenerationEnabled: true,
  keyVerificationRequired: true,
  botProtectionEnabled: true,
  adPageCount: 2,
  defaultDurationDays: 7,
  customDurationDays: 14,
  singleDeviceBinding: true,
  maxActivationsPerKey: 1,
};

type AppView = 'auto' | 'admin' | 'verify_step';

function resolveViewFromLocation(): AppView {
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const viewParam = (params.get('view') || params.get('page') || '').toLowerCase();

  if (
    path.startsWith('/verify-step') ||
    hash.startsWith('#/verify-step') ||
    hash === '#verify-step' ||
    viewParam === 'verify-step'
  ) {
    return 'verify_step';
  }
  if (
    path.startsWith('/admin') ||
    hash.startsWith('#/admin') ||
    hash === '#admin' ||
    viewParam === 'admin' ||
    params.has('admin')
  ) {
    return 'admin';
  }
  return 'auto';
}

function normalizeBanners(raw: unknown): HomeBannerSlide[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
    .slice(0, 7)
    .map((b, idx): HomeBannerSlide => {
      const styleVal: HomeBannerSlide['textStyle'] =
        b.textStyle === 'red_white' ||
        b.textStyle === 'orange' ||
        b.textStyle === 'gold' ||
        b.textStyle === 'white'
          ? b.textStyle
          : 'white';
      const posVal: HomeBannerSlide['textPosition'] =
        b.textPosition === 'center' ? 'center' : 'bottom';
      return {
        id: typeof b.id === 'string' && b.id ? b.id : `banner_${idx + 1}`,
        imageUrl: typeof b.imageUrl === 'string' ? b.imageUrl : '',
        title: typeof b.title === 'string' ? b.title : '',
        subtitle: typeof b.subtitle === 'string' ? b.subtitle : '',
        textStyle: styleVal,
        textPosition: posVal,
        linkUrl: typeof b.linkUrl === 'string' ? b.linkUrl : '',
      };
    })
    .filter((b) => Boolean(b.imageUrl));
}

function normalizeSocialChannels(raw: unknown): SocialGateChannel[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .slice(0, 10)
    .map((c, idx): SocialGateChannel => {
      const platformVal: SocialGateChannel['platform'] =
        c.platform === 'telegram' ||
        c.platform === 'youtube' ||
        c.platform === 'instagram' ||
        c.platform === 'whatsapp'
          ? c.platform
          : 'custom';
      return {
        id: typeof c.id === 'string' && c.id ? c.id : `social_${idx + 1}`,
        platform: platformVal,
        title: typeof c.title === 'string' ? c.title : `Channel ${idx + 1}`,
        description: typeof c.description === 'string' ? c.description : '',
        buttonText: typeof c.buttonText === 'string' ? c.buttonText : 'Join Now',
        url: typeof c.url === 'string' ? c.url : '',
        enabled: typeof c.enabled === 'boolean' ? c.enabled : true,
      };
    })
    .filter((c) => Boolean(c.url));
}

function computeGateSignature(site: SiteSettings): string {
  const channels = buildEffectiveSocialGateChannels(site);
  const urls = channels.map((c) => c.url.trim()).join('|');
  return `${site.socialGateMode || 'all_sequence'}::${urls}`;
}

function RaavanKingXApp() {
  const [deviceId] = useState(() => getOrCreateDeviceId());
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [siteSettings, setSiteSettings] = useState<SiteSettings>(() => {
    try {
      const raw = localStorage.getItem(BOOT_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SiteSettings>;
        return {
          ...DEFAULT_SITE_SETTINGS,
          ...(typeof parsed.brandName === 'string' && parsed.brandName ? { brandName: parsed.brandName } : {}),
          ...(typeof parsed.poweredByText === 'string' && parsed.poweredByText ? { poweredByText: parsed.poweredByText } : {}),
          ...(typeof parsed.logoUrl === 'string' && parsed.logoUrl ? { logoUrl: parsed.logoUrl } : {}),
          ...(typeof parsed.loadingLogoUrl === 'string' ? { loadingLogoUrl: parsed.loadingLogoUrl } : {}),
          loadingAnimation: normalizeLoadingAnimation(parsed.loadingAnimation),
          loadingDurationSeconds: normalizeLoadingDuration(parsed.loadingDurationSeconds),
        };
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_SITE_SETTINGS;
  });
  const [keySettings, setKeySettings] = useState<KeySettings>(DEFAULT_KEY_SETTINGS);
  const [deviceStatus, setDeviceStatus] = useState<DeviceActivationInfo>({
    activated: false,
    blocked: false,
    activation: null,
  });

  const [bootLoading, setBootLoading] = useState(true);
  const [forceActivationGate, setForceActivationGate] = useState(false);
  const [announcementOpen, setAnnouncementOpen] = useState(false);
  const [booksRefreshVersion, setBooksRefreshVersion] = useState(0);
  const [liveBroadcast, setLiveBroadcast] = useState<PortalBroadcastPayload | null>(null);
  const [dismissedBroadcastAt, setDismissedBroadcastAt] = useState<string>('');

  const [userThemeOverride, setUserThemeOverride] = useState<SiteThemeMode | null>(() => {
    try {
      const saved = localStorage.getItem(USER_THEME_KEY);
      return saved === 'obsidian' || saved === 'white' || saved === 'black' || saved === 'red_white'
        ? saved
        : null;
    } catch {
      return null;
    }
  });
  const [userAccentOverride, setUserAccentOverride] = useState<SiteTextAccent | null>(() => {
    try {
      const saved = localStorage.getItem(USER_ACCENT_KEY);
      return saved === 'default' || saved === 'orange' || saved === 'red' || saved === 'white'
        ? saved
        : null;
    } catch {
      return null;
    }
  });
  const [userFontOverride, setUserFontOverride] = useState<SiteFontFamily | null>(() => {
    try {
      const saved = localStorage.getItem(USER_FONT_KEY);
      return saved === 'modern' ||
        saved === 'editorial' ||
        saved === 'condensed' ||
        saved === 'clean' ||
        saved === 'mono'
        ? saved
        : null;
    } catch {
      return null;
    }
  });
  const [userFontScale, setUserFontScale] = useState<PortalFontScale>(() => {
    try {
      const saved = localStorage.getItem(USER_SCALE_KEY);
      return saved === 'compact' || saved === 'normal' || saved === 'large' ? saved : 'normal';
    } catch {
      return 'normal';
    }
  });

  const [verifiedGateSig, setVerifiedGateSig] = useState<string>(() => {
    try {
      return localStorage.getItem(SOCIAL_GATE_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  const [view, setView] = useState<AppView>(() => resolveViewFromLocation());

  const activeThemeMode: SiteThemeMode = userThemeOverride ?? siteSettings.themeMode ?? 'obsidian';
  const activeTextAccent: SiteTextAccent = userAccentOverride ?? siteSettings.textAccent ?? 'default';
  const activeFontFamily: SiteFontFamily = userFontOverride ?? siteSettings.fontFamily ?? 'modern';

  useEffect(() => {
    document.documentElement.setAttribute('data-rkx-theme', activeThemeMode);
    document.documentElement.setAttribute('data-rkx-accent', activeTextAccent);
    document.documentElement.setAttribute('data-rkx-font', activeFontFamily);
    document.documentElement.setAttribute('data-rkx-scale', userFontScale);
    if (activeThemeMode === 'white' || activeThemeMode === 'red_white') {
      document.documentElement.classList.remove('dark');
    } else {
      document.documentElement.classList.add('dark');
    }
  }, [activeThemeMode, activeTextAccent, activeFontFamily, userFontScale]);

  const handleChangeTheme = useCallback((mode: SiteThemeMode) => {
    setUserThemeOverride(mode);
    try {
      localStorage.setItem(USER_THEME_KEY, mode);
    } catch {
      // ignore
    }
  }, []);

  const handleToggleAccent = useCallback((accent: SiteTextAccent) => {
    setUserAccentOverride(accent);
    try {
      localStorage.setItem(USER_ACCENT_KEY, accent);
    } catch {
      // ignore
    }
  }, []);

  const handleChangeFontFamily = useCallback((font: SiteFontFamily) => {
    setUserFontOverride(font);
    try {
      localStorage.setItem(USER_FONT_KEY, font);
    } catch {
      // ignore
    }
  }, []);

  const handleChangeFontScale = useCallback((scale: PortalFontScale) => {
    setUserFontScale(scale);
    try {
      localStorage.setItem(USER_SCALE_KEY, scale);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const syncView = () => setView(resolveViewFromLocation());
    window.addEventListener('popstate', syncView);
    window.addEventListener('hashchange', syncView);
    return () => {
      window.removeEventListener('popstate', syncView);
      window.removeEventListener('hashchange', syncView);
    };
  }, []);

  const mergeFirestoreSiteSnapshot = useCallback(
    (base: SiteSettings, d: Record<string, unknown>): SiteSettings => {
      const fsBanners = normalizeBanners(d.homeBanners);
      const fsChannels = normalizeSocialChannels(d.socialGateChannels);
      const cleanHiddenIds = Array.isArray(d.hiddenBookIds)
        ? d.hiddenBookIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
        : base.hiddenBookIds || [];
      return {
        ...base,
        brandName: (typeof d.brandName === 'string' && d.brandName) || base.brandName,
        poweredByText: (typeof d.poweredByText === 'string' && d.poweredByText) || base.poweredByText,
        logoUrl: (typeof d.logoUrl === 'string' && d.logoUrl) || base.logoUrl,
        loadingLogoUrl: typeof d.loadingLogoUrl === 'string' ? d.loadingLogoUrl : base.loadingLogoUrl,
        loadingAnimation: d.loadingAnimation
          ? normalizeLoadingAnimation(d.loadingAnimation)
          : normalizeLoadingAnimation(base.loadingAnimation),
        loadingDurationSeconds:
          d.loadingDurationSeconds !== undefined
            ? normalizeLoadingDuration(d.loadingDurationSeconds)
            : normalizeLoadingDuration(base.loadingDurationSeconds),
        activationPhotoUrl:
          typeof d.activationPhotoUrl === 'string' ? d.activationPhotoUrl : base.activationPhotoUrl,
        themeMode:
          d.themeMode === 'white' ||
          d.themeMode === 'black' ||
          d.themeMode === 'obsidian' ||
          d.themeMode === 'red_white'
            ? d.themeMode
            : base.themeMode,
        textAccent:
          d.textAccent === 'orange' ||
          d.textAccent === 'red' ||
          d.textAccent === 'white' ||
          d.textAccent === 'default'
            ? d.textAccent
            : base.textAccent,
        fontFamily:
          d.fontFamily === 'editorial' ||
          d.fontFamily === 'condensed' ||
          d.fontFamily === 'clean' ||
          d.fontFamily === 'mono' ||
          d.fontFamily === 'modern'
            ? d.fontFamily
            : base.fontFamily,
        forceGlobalTheme:
          typeof d.forceGlobalTheme === 'boolean' ? d.forceGlobalTheme : Boolean(base.forceGlobalTheme),
        homeBannerUrl: typeof d.homeBannerUrl === 'string' ? d.homeBannerUrl : base.homeBannerUrl,
        homeBannerTitle: typeof d.homeBannerTitle === 'string' ? d.homeBannerTitle : base.homeBannerTitle,
        homeBanners: Array.isArray(d.homeBanners) ? fsBanners : base.homeBanners,
        websiteOpen: typeof d.websiteOpen === 'boolean' ? d.websiteOpen : base.websiteOpen,
        maintenanceTitle: typeof d.maintenanceTitle === 'string' ? d.maintenanceTitle : base.maintenanceTitle,
        maintenanceMessage:
          typeof d.maintenanceMessage === 'string' ? d.maintenanceMessage : base.maintenanceMessage,
        announcementEnabled:
          typeof d.announcementEnabled === 'boolean' ? d.announcementEnabled : base.announcementEnabled,
        announcementTitle: typeof d.announcementTitle === 'string' ? d.announcementTitle : base.announcementTitle,
        announcementBody: typeof d.announcementBody === 'string' ? d.announcementBody : base.announcementBody,
        announcementImageUrl:
          typeof d.announcementImageUrl === 'string' ? d.announcementImageUrl : base.announcementImageUrl,
        announcementBlink:
          typeof d.announcementBlink === 'boolean' ? d.announcementBlink : base.announcementBlink,
        announcementStyle:
          d.announcementStyle === 'urgent' || d.announcementStyle === 'gold' || d.announcementStyle === 'cyan'
            ? d.announcementStyle
            : base.announcementStyle,
        announcementPublishedAt:
          typeof d.announcementPublishedAt === 'string'
            ? d.announcementPublishedAt
            : base.announcementPublishedAt,
        liveBannerEnabled:
          typeof d.liveBannerEnabled === 'boolean' ? d.liveBannerEnabled : Boolean(base.liveBannerEnabled),
        liveBannerText: typeof d.liveBannerText === 'string' ? d.liveBannerText : base.liveBannerText || '',
        liveBannerStyle:
          d.liveBannerStyle === 'urgent' || d.liveBannerStyle === 'gold' || d.liveBannerStyle === 'info'
            ? d.liveBannerStyle
            : base.liveBannerStyle || 'info',
        liveBannerUpdatedAt:
          typeof d.liveBannerUpdatedAt === 'string' ? d.liveBannerUpdatedAt : base.liveBannerUpdatedAt || '',
        hiddenBookIds: cleanHiddenIds,
        telegramEnabled: typeof d.telegramEnabled === 'boolean' ? d.telegramEnabled : base.telegramEnabled,
        telegramGateEnabled:
          typeof d.telegramGateEnabled === 'boolean' ? d.telegramGateEnabled : base.telegramGateEnabled,
        telegramGateSeconds:
          typeof d.telegramGateSeconds === 'number' ? d.telegramGateSeconds : base.telegramGateSeconds,
        telegramChannelName:
          typeof d.telegramChannelName === 'string' ? d.telegramChannelName : base.telegramChannelName,
        telegramUrl: typeof d.telegramUrl === 'string' ? d.telegramUrl : base.telegramUrl,
        socialGateMode:
          d.socialGateMode === 'any_one' || d.socialGateMode === 'all_sequence'
            ? d.socialGateMode
            : base.socialGateMode,
        socialGateChannels: Array.isArray(d.socialGateChannels) ? fsChannels : base.socialGateChannels,
        socialSectionEnabled:
          typeof d.socialSectionEnabled === 'boolean' ? d.socialSectionEnabled : base.socialSectionEnabled,
        instagramUrl: typeof d.instagramUrl === 'string' ? d.instagramUrl : base.instagramUrl,
        youtubeUrl: typeof d.youtubeUrl === 'string' ? d.youtubeUrl : base.youtubeUrl,
        whatsappUrl: typeof d.whatsappUrl === 'string' ? d.whatsappUrl : base.whatsappUrl,
        ownerName: typeof d.ownerName === 'string' ? d.ownerName : base.ownerName,
        ownerRole: typeof d.ownerRole === 'string' ? d.ownerRole : base.ownerRole,
        ownerBio: typeof d.ownerBio === 'string' ? d.ownerBio : base.ownerBio,
        ownerPhotoUrl: typeof d.ownerPhotoUrl === 'string' ? d.ownerPhotoUrl : base.ownerPhotoUrl,
      };
    },
    []
  );

  const applySiteThemeOverridesIfForced = useCallback((site: SiteSettings) => {
    if (!site.forceGlobalTheme) return;
    setUserThemeOverride(null);
    setUserAccentOverride(null);
    setUserFontOverride(null);
    try {
      localStorage.removeItem(USER_THEME_KEY);
      localStorage.removeItem(USER_ACCENT_KEY);
      localStorage.removeItem(USER_FONT_KEY);
    } catch {
      // ignore storage failures
    }
  }, []);

  const loadConfigAndStatus = useCallback(
    async (fresh = false): Promise<SiteSettings | null> => {
      try {
        const appCheckHeaders = await getAppCheckHeaders();
        const freshParam = fresh ? '&fresh=1' : '';
        const [serverRes, fsSiteSnap, fsKeySnap] = await Promise.all([
          fetch(`/api/public/config?deviceId=${encodeURIComponent(deviceId)}${freshParam}`, {
            headers: appCheckHeaders,
            cache: 'no-store',
          })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
          getDocFromServer(doc(db, 'siteSettings', 'main')).catch(() =>
            getDoc(doc(db, 'siteSettings', 'main')).catch(() => null)
          ),
          getDocFromServer(doc(db, 'keySettings', 'main')).catch(() =>
            getDoc(doc(db, 'keySettings', 'main')).catch(() => null)
          ),
        ]);

        let mergedSite = { ...DEFAULT_SITE_SETTINGS };
        if (serverRes?.siteSettings) {
          mergedSite = {
            ...mergedSite,
            ...serverRes.siteSettings,
            loadingAnimation: normalizeLoadingAnimation(serverRes.siteSettings.loadingAnimation),
            loadingDurationSeconds: normalizeLoadingDuration(serverRes.siteSettings.loadingDurationSeconds),
            homeBanners: normalizeBanners(serverRes.siteSettings.homeBanners),
            socialGateChannels: normalizeSocialChannels(serverRes.siteSettings.socialGateChannels),
          };
        }
        if (fsSiteSnap?.exists()) {
          mergedSite = mergeFirestoreSiteSnapshot(mergedSite, fsSiteSnap.data());
        }
        setSiteSettings(mergedSite);
        applySiteThemeOverridesIfForced(mergedSite);
        try {
          localStorage.setItem(
            BOOT_CACHE_KEY,
            JSON.stringify({
              brandName: mergedSite.brandName,
              poweredByText: mergedSite.poweredByText,
              logoUrl: mergedSite.logoUrl,
              loadingLogoUrl: mergedSite.loadingLogoUrl,
              loadingAnimation: normalizeLoadingAnimation(mergedSite.loadingAnimation),
              loadingDurationSeconds: normalizeLoadingDuration(mergedSite.loadingDurationSeconds),
            })
          );
        } catch {
          // ignore storage errors
        }
        document.title = `${mergedSite.brandName} — Exam Books & Mock Test Portal`;

        let mergedKeys = { ...DEFAULT_KEY_SETTINGS };
        if (serverRes?.keySettings) {
          mergedKeys = { ...mergedKeys, ...serverRes.keySettings };
        }
        if (fsKeySnap?.exists()) {
          const kd = fsKeySnap.data();
          mergedKeys = {
            ...mergedKeys,
            arolinksEnabled:
              typeof kd.arolinksEnabled === 'boolean' ? kd.arolinksEnabled : mergedKeys.arolinksEnabled,
            keyGenerationEnabled:
              typeof kd.keyGenerationEnabled === 'boolean'
                ? kd.keyGenerationEnabled
                : mergedKeys.keyGenerationEnabled,
            keyVerificationRequired:
              typeof kd.keyVerificationRequired === 'boolean'
                ? kd.keyVerificationRequired
                : mergedKeys.keyVerificationRequired,
            botProtectionEnabled:
              typeof kd.botProtectionEnabled === 'boolean'
                ? kd.botProtectionEnabled
                : mergedKeys.botProtectionEnabled,
            adPageCount: typeof kd.adPageCount === 'number' ? kd.adPageCount : mergedKeys.adPageCount,
            defaultDurationDays:
              typeof kd.defaultDurationDays === 'number'
                ? kd.defaultDurationDays
                : mergedKeys.defaultDurationDays,
            customDurationDays:
              typeof kd.customDurationDays === 'number'
                ? kd.customDurationDays
                : mergedKeys.customDurationDays,
            singleDeviceBinding:
              typeof kd.singleDeviceBinding === 'boolean'
                ? kd.singleDeviceBinding
                : mergedKeys.singleDeviceBinding,
            maxActivationsPerKey:
              typeof kd.maxActivationsPerKey === 'number'
                ? kd.maxActivationsPerKey
                : mergedKeys.maxActivationsPerKey,
          };
        }
        setKeySettings(mergedKeys);

        if (serverRes?.deviceStatus) {
          setDeviceStatus(serverRes.deviceStatus);
        }
        if (serverRes?.liveBroadcast) {
          setLiveBroadcast(serverRes.liveBroadcast);
        }
        return mergedSite;
      } catch (err) {
        console.error('Failed loading initial config:', err);
        return null;
      }
    },
    [applySiteThemeOverridesIfForced, deviceId, mergeFirestoreSiteSnapshot]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const startedAt = Date.now();
      const [, loadedSite] = await Promise.all([testFirestoreConnection(), loadConfigAndStatus()]);
      const elapsed = Date.now() - startedAt;
      const targetSec = normalizeLoadingDuration(loadedSite?.loadingDurationSeconds ?? siteSettings.loadingDurationSeconds);
      const postConfigHoldMs = Math.max(450, targetSec * 1000 - elapsed);
      await new Promise((resolve) => setTimeout(resolve, postConfigHoldMs));
      if (active) {
        setBootLoading(false);
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadConfigAndStatus]);

  // Real-time Firestore snapshot listeners + SSE live stream for instant cross-device admin updates
  useEffect(() => {
    const unsubSite = onSnapshot(
      doc(db, 'siteSettings', 'main'),
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        setSiteSettings((prev) => {
          const next = mergeFirestoreSiteSnapshot(prev, d);
          applySiteThemeOverridesIfForced(next);
          if (JSON.stringify(prev.hiddenBookIds || []) !== JSON.stringify(next.hiddenBookIds || [])) {
            setBooksRefreshVersion((v) => v + 1);
          }
          document.title = `${next.brandName} — Exam Books & Mock Test Portal`;
          return next;
        });
      },
      () => undefined
    );

    const unsubKey = onSnapshot(
      doc(db, 'keySettings', 'main'),
      (snap) => {
        if (!snap.exists()) return;
        const kd = snap.data();
        setKeySettings((prev) => ({
          ...prev,
          arolinksEnabled:
            typeof kd.arolinksEnabled === 'boolean' ? kd.arolinksEnabled : prev.arolinksEnabled,
          keyGenerationEnabled:
            typeof kd.keyGenerationEnabled === 'boolean'
              ? kd.keyGenerationEnabled
              : prev.keyGenerationEnabled,
          keyVerificationRequired:
            typeof kd.keyVerificationRequired === 'boolean'
              ? kd.keyVerificationRequired
              : prev.keyVerificationRequired,
          botProtectionEnabled:
            typeof kd.botProtectionEnabled === 'boolean'
              ? kd.botProtectionEnabled
              : prev.botProtectionEnabled,
          adPageCount: typeof kd.adPageCount === 'number' ? kd.adPageCount : prev.adPageCount,
          defaultDurationDays:
            typeof kd.defaultDurationDays === 'number'
              ? kd.defaultDurationDays
              : prev.defaultDurationDays,
          customDurationDays:
            typeof kd.customDurationDays === 'number' ? kd.customDurationDays : prev.customDurationDays,
          singleDeviceBinding:
            typeof kd.singleDeviceBinding === 'boolean'
              ? kd.singleDeviceBinding
              : prev.singleDeviceBinding,
          maxActivationsPerKey:
            typeof kd.maxActivationsPerKey === 'number'
              ? kd.maxActivationsPerKey
              : prev.maxActivationsPerKey,
        }));
      },
      () => undefined
    );

    const unsubBroadcast = onSnapshot(
      doc(db, 'portalBroadcasts', 'latest'),
      (snap) => {
        if (!snap.exists()) return;
        const bd = snap.data();
        const targetId = typeof bd.targetDeviceId === 'string' && bd.targetDeviceId ? bd.targetDeviceId : '*';
        if (targetId !== '*' && targetId !== deviceId) return;
        const pubIso =
          bd.publishedAt && typeof (bd.publishedAt as { toDate?: () => Date }).toDate === 'function'
            ? (bd.publishedAt as { toDate: () => Date }).toDate().toISOString()
            : typeof bd.publishedAt === 'string'
              ? bd.publishedAt
              : new Date().toISOString();
        const nextPayload: PortalBroadcastPayload = {
          message: typeof bd.message === 'string' ? bd.message : '',
          style: bd.style === 'urgent' || bd.style === 'gold' ? bd.style : 'info',
          targetDeviceId: targetId,
          active: Boolean(bd.active),
          publishedAt: pubIso,
        };
        setLiveBroadcast(nextPayload);
        if (nextPayload.active) {
          setDismissedBroadcastAt('');
        }
      },
      () => undefined
    );

    const streamUrl = `/api/public/events?deviceId=${encodeURIComponent(deviceId)}&view=${encodeURIComponent(
      view === 'admin' ? 'admin' : view === 'verify_step' ? 'verify_step' : 'portal'
    )}`;
    const es = new EventSource(streamUrl);

    es.addEventListener('connected', (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as {
          liveBroadcast?: PortalBroadcastPayload;
        };
        if (parsed.liveBroadcast) {
          setLiveBroadcast(parsed.liveBroadcast);
        }
      } catch {
        // ignore malformed event
      }
    });

    es.addEventListener('config_updated', (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as {
          siteSettings?: SiteSettings;
          keySettings?: KeySettings;
          forceGlobalTheme?: boolean;
        };
        if (parsed.siteSettings) {
          setSiteSettings((prev) => {
            const next = {
              ...prev,
              ...parsed.siteSettings!,
              loadingAnimation: normalizeLoadingAnimation(parsed.siteSettings!.loadingAnimation),
              loadingDurationSeconds: normalizeLoadingDuration(parsed.siteSettings!.loadingDurationSeconds),
              homeBanners: normalizeBanners(parsed.siteSettings!.homeBanners),
              socialGateChannels: normalizeSocialChannels(parsed.siteSettings!.socialGateChannels),
            };
            applySiteThemeOverridesIfForced(next);
            document.title = `${next.brandName} — Exam Books & Mock Test Portal`;
            return next;
          });
        }
        if (parsed.keySettings) {
          setKeySettings(parsed.keySettings);
        }
      } catch {
        // fallback to HTTP fetch below
      }
      void loadConfigAndStatus(true);
    });

    es.addEventListener('device_updated', async (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as { targetDeviceId?: string; deviceId?: string };
        const tgt = parsed.targetDeviceId || parsed.deviceId;
        if (tgt && tgt !== '*' && tgt.trim().toLowerCase() !== deviceId.trim().toLowerCase()) return;
      } catch {
        // refresh status anyway
      }
      try {
        const res = await fetch(`/api/keys/status?deviceId=${encodeURIComponent(deviceId)}`, {
          cache: 'no-store',
        });
        if (res.ok) {
          const st = (await res.json()) as DeviceActivationInfo;
          setDeviceStatus(st);
          if (st.activated) {
            setForceActivationGate(false);
          }
        }
      } catch {
        // ignore transient network failure
      }
    });

    es.addEventListener('admin_broadcast', (evt) => {
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as PortalBroadcastPayload;
        setLiveBroadcast(payload);
        if (payload.active) {
          setDismissedBroadcastAt('');
        }
      } catch {
        // ignore malformed payload
      }
    });

    es.addEventListener('books_updated', () => {
      setBooksRefreshVersion((v) => v + 1);
    });

    es.addEventListener('force_refresh', (evt) => {
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as { hardReload?: boolean };
        if (payload.hardReload && view !== 'admin') {
          window.location.reload();
          return;
        }
      } catch {
        // fallback to soft sync
      }
      void loadConfigAndStatus(true);
      setBooksRefreshVersion((v) => v + 1);
    });

    return () => {
      unsubSite();
      unsubKey();
      unsubBroadcast();
      es.close();
    };
  }, [applySiteThemeOverridesIfForced, deviceId, loadConfigAndStatus, mergeFirestoreSiteSnapshot, view]);

  const handleCloseAnnouncement = useCallback(() => {
    const publishStamp = siteSettings.announcementPublishedAt || 'initial';
    try {
      localStorage.setItem(`rkx_seen_ann_${publishStamp}`, '1');
    } catch {
      // ignore storage failures
    }
    setAnnouncementOpen(false);
  }, [siteSettings.announcementPublishedAt]);

  const handleOpenAnnouncement = useCallback(() => {
    setAnnouncementOpen(true);
  }, []);

  async function returnToPortalView() {
    window.history.pushState({}, '', '/');
    setForceActivationGate(false);
    await loadConfigAndStatus(true);
    setView('auto');
  }

  if (bootLoading || !authReady) {
    return (
      <AnimatePresence>
        <LoadingScreen
          brandName={siteSettings.brandName}
          poweredByText={siteSettings.poweredByText}
          logoUrl={siteSettings.logoUrl}
          loadingLogoUrl={siteSettings.loadingLogoUrl}
          loadingAnimation={siteSettings.loadingAnimation || 'orbit'}
        />
      </AnimatePresence>
    );
  }

  if (view === 'admin') {
    return (
      <AdminPanel
        user={user}
        siteSettings={siteSettings}
        keySettings={keySettings}
        themeMode={activeThemeMode}
        textAccent={activeTextAccent}
        onChangeTheme={handleChangeTheme}
        onToggleAccent={handleToggleAccent}
        onConfigUpdated={async () => {
          await loadConfigAndStatus();
        }}
        onBackToSite={returnToPortalView}
      />
    );
  }

  if (view === 'verify_step') {
    return (
      <IntermediateVerifyPage
        deviceId={deviceId}
        siteSettings={siteSettings}
        onReturnToActivation={returnToPortalView}
      />
    );
  }

  if (!siteSettings.websiteOpen) {
    return <MaintenanceScreen siteSettings={siteSettings} />;
  }

  const gateChannels = buildEffectiveSocialGateChannels(siteSettings);
  const currentGateSig = computeGateSignature(siteSettings);
  const requiresSocialGate = Boolean(
    siteSettings.telegramGateEnabled &&
      gateChannels.length > 0 &&
      verifiedGateSig !== currentGateSig
  );

  const activeBroadcast =
    liveBroadcast?.active && liveBroadcast.message
      ? liveBroadcast
      : siteSettings.liveBannerEnabled && siteSettings.liveBannerText
        ? {
            message: siteSettings.liveBannerText,
            style: siteSettings.liveBannerStyle || 'info',
            targetDeviceId: '*',
            active: true,
            publishedAt: siteSettings.liveBannerUpdatedAt || 'site_banner',
          }
        : null;

  const showLiveBanner = Boolean(activeBroadcast && activeBroadcast.publishedAt !== dismissedBroadcastAt);

  return (
    <>
      {showLiveBanner && activeBroadcast && (
        <div
          className={`w-full border-b px-4 py-2 text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 ${
            activeBroadcast.style === 'urgent'
              ? 'bg-rose-600 text-white border-rose-500'
              : activeBroadcast.style === 'gold'
                ? 'bg-amber-500 text-slate-950 border-amber-400'
                : 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-200 border-cyan-500/35'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Bell className="h-4 w-4 shrink-0" />
            <span className="truncate">{activeBroadcast.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setDismissedBroadcastAt(activeBroadcast.publishedAt)}
            aria-label="Dismiss live notice"
            className="rounded-lg p-1 hover:bg-black/15 shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {requiresSocialGate ? (
        <TelegramGateModal
          siteSettings={siteSettings}
          onVerified={() => {
            try {
              localStorage.setItem(SOCIAL_GATE_STORAGE_KEY, currentGateSig);
            } catch {
              // ignore storage failures
            }
            setVerifiedGateSig(currentGateSig);
          }}
        />
      ) : !deviceStatus.blocked &&
        (keySettings.keyVerificationRequired === false || (deviceStatus.activated && !forceActivationGate)) ? (
        <ExamPortal
          deviceId={deviceId}
          siteSettings={siteSettings}
          deviceStatus={deviceStatus}
          themeMode={activeThemeMode}
          textAccent={activeTextAccent}
          fontFamily={activeFontFamily}
          fontScale={userFontScale}
          booksRefreshVersion={booksRefreshVersion}
          onChangeTheme={handleChangeTheme}
          onToggleAccent={handleToggleAccent}
          onChangeFontFamily={handleChangeFontFamily}
          onChangeFontScale={handleChangeFontScale}
          onOpenAnnouncement={handleOpenAnnouncement}
          onDeactivateLocalView={() => setForceActivationGate(true)}
        />
      ) : (
        <ActivationPage
          deviceId={deviceId}
          siteSettings={siteSettings}
          keySettings={keySettings}
          deviceStatus={deviceStatus}
          onActivated={async () => {
            setForceActivationGate(false);
            await loadConfigAndStatus(true);
          }}
          onOpenAnnouncement={handleOpenAnnouncement}
        />
      )}

      <AnnouncementModal
        siteSettings={siteSettings}
        open={announcementOpen}
        onClose={handleCloseAnnouncement}
      />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <RaavanKingXApp />
    </ErrorBoundary>
  );
}
