import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { collection, doc, getDoc, getDocs, limit, onSnapshot, query, where } from 'firebase/firestore';
import { Bell, X } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { ActivationPage } from './components/ActivationPage';
import { AdminPanel } from './components/AdminPanel';
import { DEFAULT_AD_PLACEMENTS, DEFAULT_ADSENSE_CLIENT_ID, useAdSenseHeadSync } from './components/AdSenseSlot';
import { AnnouncementModal } from './components/AnnouncementModal';
import { CategorySelectorScreen } from './components/CategorySelectorScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExamPortal } from './components/ExamPortal';
import { HiddenBackgroundVoice } from './components/HiddenBackgroundVoice';
import { IntermediateVerifyPage } from './components/IntermediateVerifyPage';
import { LiveOnlineBadge } from './components/LiveOnlineBadge';
import { LoadingScreen } from './components/LoadingScreen';
import { MaintenanceScreen } from './components/MaintenanceScreen';
import type { PortalFontScale } from './components/PortalDrawer';
import { TelegramGateModal, buildEffectiveSocialGateChannels } from './components/TelegramGateModal';
import { TurnstileGate } from './components/TurnstileWidget';
import { UrgentAnnouncementPopup } from './components/UrgentAnnouncementPopup';
import { installAntiScrapeGuard } from './lib/antiScrape';
import { getOrCreateDeviceId } from './lib/device';
import { auth, db, getAppCheckHeaders, testFirestoreConnection } from './lib/firebase';
import { setPortalActivationToken } from './lib/portalHeaders';
import { setActiveShieldToken } from './lib/shield';
import { mergeExternalLinksWithCatalog } from './data/verifiedFreeLinks';
import type {
  AdPlacementId,
  AdPlacementSlot,
  BackgroundVoiceSettings,
  CategorySettings,
  DeviceActivationInfo,
  ExternalMockLinkItem,
  HomeBannerSlide,
  KeySettings,
  PortalBroadcastPayload,
  PublicAnnouncementItem,
  PublicSecurityShield,
  SiteFontFamily,
  SiteLoadingAnimation,
  SiteSettings,
  SiteTextAccent,
  SiteThemeMode,
  SocialGateChannel,
} from './types/raavankingx';

const BOOT_CACHE_KEY = 'rkx_boot_cache_v1';
const USER_THEME_KEY = 'rkx_user_theme_mode';
const USER_ACCENT_KEY = 'rkx_user_text_accent';
const USER_FONT_KEY = 'rkx_user_font_family';
const USER_SCALE_KEY = 'rkx_user_font_scale';
const SOCIAL_GATE_SESSION_KEY = 'rkx_social_gate_passed_v1';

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
  announcementTitle: 'SSC, Railway, Banking & Testbook Mock Series Live',
  announcementBody:
    'All chapter-wise PYQ compendiums, Black Book vocabulary decks, BookOfExams mocks, and Testbook MCQ banks are 100% free with direct access.',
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
  telegramGateEnabled: false,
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
  adsenseEnabled: true,
  adsenseClientId: DEFAULT_ADSENSE_CLIENT_ID,
  adsAutoAdsEnabled: true,
  adsTestMode: false,
  adsHideDuringMock: true,
  adsHideInAdmin: true,
  adsTxtContent: `google.com, ${DEFAULT_ADSENSE_CLIENT_ID.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0`,
  adsPlacements: DEFAULT_AD_PLACEMENTS,
};

const DEFAULT_KEY_SETTINGS: KeySettings = {
  arolinksEnabled: false,
  keyGenerationEnabled: false,
  keyVerificationRequired: false,
  botProtectionEnabled: false,
  adPageCount: 2,
  defaultDurationDays: 7,
  customDurationDays: 14,
  singleDeviceBinding: true,
  maxActivationsPerKey: 1,
};

const DEFAULT_CATEGORY_SETTINGS: CategorySettings = {
  gateEnabled: false,
  pickerLayout: 'horizontal',
  defaultExamLayout: 'horizontal',
  categories: [],
  bookMetaOverrides: {},
};

function normalizeCategorySettings(raw: unknown): CategorySettings {
  if (!raw || typeof raw !== 'object') return DEFAULT_CATEGORY_SETTINGS;
  const obj = raw as Record<string, unknown>;
  const categories = Array.isArray(obj.categories)
    ? obj.categories
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .slice(0, 40)
        .map((c, idx) => ({
          id: typeof c.id === 'string' && c.id ? c.id : `cat_${idx + 1}`,
          name: typeof c.name === 'string' && c.name.trim() ? c.name.trim().slice(0, 60) : `Category ${idx + 1}`,
          description: typeof c.description === 'string' ? c.description.trim().slice(0, 140) : '',
          logoUrl: typeof c.logoUrl === 'string' ? c.logoUrl.trim() : '',
          thumbnailUrl: typeof c.thumbnailUrl === 'string' ? c.thumbnailUrl.trim() : '',
          layout: (c.layout === 'vertical' ? 'vertical' : 'horizontal') as 'horizontal' | 'vertical',
          enabled: typeof c.enabled === 'boolean' ? c.enabled : true,
          order: typeof c.order === 'number' ? c.order : idx,
          bookIds: Array.isArray(c.bookIds)
            ? c.bookIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0).slice(0, 200)
            : [],
        }))
        .sort((a, b) => a.order - b.order)
    : [];
  const bookMetaOverrides: CategorySettings['bookMetaOverrides'] = {};
  if (obj.bookMetaOverrides && typeof obj.bookMetaOverrides === 'object' && !Array.isArray(obj.bookMetaOverrides)) {
    for (const [bookId, val] of Object.entries(obj.bookMetaOverrides as Record<string, unknown>).slice(0, 250)) {
      if (!bookId || !val || typeof val !== 'object') continue;
      const v = val as Record<string, unknown>;
      const thumb = typeof v.thumbnailUrl === 'string' ? v.thumbnailUrl.trim() : '';
      const logo = typeof v.logoUrl === 'string' ? v.logoUrl.trim() : '';
      if (thumb || logo) {
        bookMetaOverrides[bookId] = {
          ...(thumb ? { thumbnailUrl: thumb } : {}),
          ...(logo ? { logoUrl: logo } : {}),
        };
      }
    }
  }
  return {
    gateEnabled: Boolean(obj.gateEnabled),
    pickerLayout: obj.pickerLayout === 'vertical' ? 'vertical' : 'horizontal',
    defaultExamLayout: obj.defaultExamLayout === 'vertical' ? 'vertical' : 'horizontal',
    categories,
    bookMetaOverrides,
  };
}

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

function normalizeAdPlacements(raw: unknown): AdPlacementSlot[] {
  if (!Array.isArray(raw)) return DEFAULT_AD_PLACEMENTS;
  const byId = new Map<AdPlacementId, AdPlacementSlot>();
  for (const def of DEFAULT_AD_PLACEMENTS) {
    byId.set(def.id, { ...def });
  }
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' && byId.has(obj.id as AdPlacementId)
      ? (obj.id as AdPlacementId)
      : null;
    if (!id) continue;
    const def = byId.get(id)!;
    const fmt =
      obj.format === 'horizontal' || obj.format === 'rectangle' || obj.format === 'fluid'
        ? obj.format
        : 'auto';
    byId.set(id, {
      id,
      label: typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim().slice(0, 80) : def.label,
      enabled: typeof obj.enabled === 'boolean' ? obj.enabled : def.enabled,
      slotId: typeof obj.slotId === 'string' ? obj.slotId.replace(/\D+/g, '').slice(0, 24) : '',
      format: fmt,
      responsive: typeof obj.responsive === 'boolean' ? obj.responsive : true,
    });
  }
  return DEFAULT_AD_PLACEMENTS.map((d) => byId.get(d.id)!);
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
  const [categorySettings, setCategorySettings] = useState<CategorySettings>(DEFAULT_CATEGORY_SETTINGS);
  const [externalMockLinks, setExternalMockLinks] = useState<ExternalMockLinkItem[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [categoryChosen, setCategoryChosen] = useState(false);
  const [deviceStatus, setDeviceStatus] = useState<DeviceActivationInfo>({
    activated: false,
    blocked: false,
    activation: null,
  });
  const [arolinksConfigured, setArolinksConfigured] = useState<boolean | null>(null);
  const vaultRestoreAttemptedRef = useRef<boolean>(false);

  useEffect(() => {
    setPortalActivationToken(deviceStatus.activation?.token || '');
  }, [deviceStatus.activation?.token]);

  const [bootLoading, setBootLoading] = useState(true);
  const [forceActivationGate, setForceActivationGate] = useState(false);
  const [passedGateFingerprint, setPassedGateFingerprint] = useState<string>(() => {
    try {
      return sessionStorage.getItem(SOCIAL_GATE_SESSION_KEY) || '';
    } catch {
      return '';
    }
  });
  const [announcementOpen, setAnnouncementOpen] = useState(false);
  const [booksRefreshVersion, setBooksRefreshVersion] = useState(0);
  const [leaderboardRefreshVersion, setLeaderboardRefreshVersion] = useState(0);
  const [liveBroadcast, setLiveBroadcast] = useState<PortalBroadcastPayload | null>(null);
  const [dismissedBroadcastAt, setDismissedBroadcastAt] = useState<string>('');
  const [onlineCount, setOnlineCount] = useState<number>(1);
  const [liveAnnouncements, setLiveAnnouncements] = useState<PublicAnnouncementItem[]>([]);
  const [liveAnnPopupOpen, setLiveAnnPopupOpen] = useState(false);
  const [voiceSettings, setVoiceSettings] = useState<BackgroundVoiceSettings | null>(() => {
    try {
      const raw = localStorage.getItem('rkx_cached_voice_settings');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as BackgroundVoiceSettings;
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  });
  const applyVoiceSettings = useCallback((next: BackgroundVoiceSettings | undefined | null) => {
    if (!next || typeof next !== 'object') return;
    setVoiceSettings(next);
    try {
      localStorage.setItem('rkx_cached_voice_settings', JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }, []);
  const [securityShield, setSecurityShield] = useState<PublicSecurityShield>({
    enabled: true,
    underAttackMode: false,
    wafEnabled: true,
    turnstileRequired: false,
    turnstileSiteKey: '',
  });
  const [shieldVerified, setShieldVerified] = useState(false);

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

  useAdSenseHeadSync(siteSettings);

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

  useEffect(() => {
    return installAntiScrapeGuard(view === 'admin');
  }, [view]);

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
        adsenseEnabled:
          typeof d.adsenseEnabled === 'boolean' ? d.adsenseEnabled : base.adsenseEnabled !== false,
        adsenseClientId:
          typeof d.adsenseClientId === 'string' && /^ca-pub-\d{10,22}$/.test(d.adsenseClientId.trim())
            ? d.adsenseClientId.trim()
            : typeof d.adsenseClientId === 'string' && d.adsenseClientId.trim() === ''
              ? ''
              : base.adsenseClientId || DEFAULT_ADSENSE_CLIENT_ID,
        adsAutoAdsEnabled:
          typeof d.adsAutoAdsEnabled === 'boolean' ? d.adsAutoAdsEnabled : base.adsAutoAdsEnabled !== false,
        adsTestMode: typeof d.adsTestMode === 'boolean' ? d.adsTestMode : Boolean(base.adsTestMode),
        adsHideDuringMock:
          typeof d.adsHideDuringMock === 'boolean' ? d.adsHideDuringMock : base.adsHideDuringMock !== false,
        adsHideInAdmin:
          typeof d.adsHideInAdmin === 'boolean' ? d.adsHideInAdmin : base.adsHideInAdmin !== false,
        adsTxtContent: typeof d.adsTxtContent === 'string' ? d.adsTxtContent : base.adsTxtContent,
        adsPlacements: Array.isArray(d.adsPlacements)
          ? normalizeAdPlacements(d.adsPlacements)
          : base.adsPlacements || DEFAULT_AD_PLACEMENTS,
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
        const [serverRes, fsSiteSnap, fsKeySnap, fsCatSnap] = await Promise.all([
          fetch(`/api/public/config?deviceId=${encodeURIComponent(deviceId)}${freshParam}`, {
            headers: appCheckHeaders,
            cache: 'no-store',
          })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null),
          getDoc(doc(db, 'siteSettings', 'main')).catch(() => null),
          getDoc(doc(db, 'keySettings', 'main')).catch(() => null),
          getDoc(doc(db, 'categorySettings', 'main')).catch(() => null),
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
        if (serverRes?.securityShield && typeof serverRes.securityShield === 'object') {
          setSecurityShield(serverRes.securityShield as PublicSecurityShield);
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

        if (fsCatSnap?.exists()) {
          setCategorySettings(normalizeCategorySettings(fsCatSnap.data()));
        } else if (serverRes?.categorySettings) {
          setCategorySettings(normalizeCategorySettings(serverRes.categorySettings));
        }

        if (serverRes?.deviceStatus) {
          setDeviceStatus(serverRes.deviceStatus);
        }
        if (serverRes?.liveBroadcast) {
          setLiveBroadcast(serverRes.liveBroadcast);
        }
        if (typeof serverRes?.integration?.arolinksApiConfigured === 'boolean') {
          setArolinksConfigured(serverRes.integration.arolinksApiConfigured);
          if (serverRes.integration.arolinksApiConfigured) {
            vaultRestoreAttemptedRef.current = false;
          }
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

  // Silent background Cloud Vault restore whenever a signed-in Admin visits ANY page after a server restart
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) return;
    if (arolinksConfigured !== false) return;
    if (vaultRestoreAttemptedRef.current) return;
    vaultRestoreAttemptedRef.current = true;
    let cancelled = false;
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'arolinksSettings', 'main'));
        if (!snap.exists() || cancelled) return;
        const d = snap.data();
        const vUrl = typeof d.apiUrl === 'string' ? d.apiUrl.trim() : '';
        const vToken = typeof d.apiToken === 'string' ? d.apiToken.trim() : '';
        if (!vUrl || !vToken) return;
        const [idToken, appCheckHeaders] = await Promise.all([
          user.getIdToken(),
          getAppCheckHeaders(),
        ]);
        const res = await fetch('/api/admin/arolinks/credentials', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
            ...appCheckHeaders,
          },
          body: JSON.stringify({ apiUrl: vUrl, apiToken: vToken, autoRestore: true }),
        });
        if (res.ok && !cancelled) {
          const data = (await res.json().catch(() => null)) as {
            integration?: { arolinksApiConfigured?: boolean };
          } | null;
          if (data?.integration?.arolinksApiConfigured) {
            setArolinksConfigured(true);
          }
        }
      } catch {
        // Non-admin or transient error — ignore silently
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [arolinksConfigured, authReady, user]);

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
        let turnedOnVerification = false;
        setKeySettings((prev) => {
          const nextReq =
            typeof kd.keyVerificationRequired === 'boolean'
              ? kd.keyVerificationRequired
              : prev.keyVerificationRequired;
          if (!prev.keyVerificationRequired && nextReq) {
            turnedOnVerification = true;
          }
          return {
            ...prev,
            arolinksEnabled:
              typeof kd.arolinksEnabled === 'boolean' ? kd.arolinksEnabled : prev.arolinksEnabled,
            keyGenerationEnabled:
              typeof kd.keyGenerationEnabled === 'boolean'
                ? kd.keyGenerationEnabled
                : prev.keyGenerationEnabled,
            keyVerificationRequired: nextReq,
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
          };
        });
        if (turnedOnVerification) {
          void loadConfigAndStatus(true);
        }
      },
      () => undefined
    );

    const unsubCategories = onSnapshot(
      doc(db, 'categorySettings', 'main'),
      (snap) => {
        if (!snap.exists()) return;
        setCategorySettings(normalizeCategorySettings(snap.data()));
        setBooksRefreshVersion((v) => v + 1);
      },
      () => undefined
    );

    const loadExternalLinks = () => {
      void Promise.all([
        fetch('/api/public/external-links', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        getDocs(query(collection(db, 'externalMockLinks'), where('enabled', '==', true), limit(100))).catch(() => null),
      ]).then(([apiRes, fsSnap]) => {
        const apiLinks: ExternalMockLinkItem[] = Array.isArray(apiRes?.links)
          ? (apiRes.links as ExternalMockLinkItem[])
          : [];
        const fsItems: ExternalMockLinkItem[] =
          fsSnap && !fsSnap.empty
            ? fsSnap.docs.map((d) => {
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
        setExternalMockLinks(mergeExternalLinksWithCatalog(fsItems, apiLinks));
      });
    };
    loadExternalLinks();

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

    void fetch('/api/public/presence')
      .then(async (r) => (r.ok ? ((await r.json()) as { onlineCount?: number }) : null))
      .then((res) => {
        if (!res) return;
        if (typeof res.onlineCount === 'number' && res.onlineCount >= 0) setOnlineCount(res.onlineCount);
      })
      .catch(() => undefined);

    const hasSeenLiveAnn = (a: PublicAnnouncementItem) => {
      try {
        return localStorage.getItem(`rkx_seen_live_ann_${a.id}:${a.publishedAt}`) === '1';
      } catch {
        return false;
      }
    };

    const sortPublicAnns = (list: PublicAnnouncementItem[]) => {
      const rank = (p: PublicAnnouncementItem['priority']) =>
        p === 'urgent' ? 0 : p === 'warning' ? 1 : p === 'info' ? 2 : 3;
      return [...list].sort((a, b) => {
        if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
        if (rank(a.priority) !== rank(b.priority)) return rank(a.priority) - rank(b.priority);
        return (Date.parse(b.publishedAt || b.createdAt) || 0) - (Date.parse(a.publishedAt || a.createdAt) || 0);
      });
    };

    void fetch(`/api/public/announcements?deviceId=${encodeURIComponent(deviceId)}`, { cache: 'no-store' })
      .then(async (r) => (r.ok ? ((await r.json()) as { announcements?: PublicAnnouncementItem[] }) : null))
      .then((res) => {
        if (!res || !Array.isArray(res.announcements)) return;
        setLiveAnnouncements(res.announcements);
        if (res.announcements.some((a) => a.autoPopup && !hasSeenLiveAnn(a))) {
          setLiveAnnPopupOpen(true);
        }
      })
      .catch(() => undefined);

    void fetch('/api/public/voice-settings', { cache: 'no-store' })
      .then(async (r) => (r.ok ? ((await r.json()) as { voiceSettings?: BackgroundVoiceSettings }) : null))
      .then((res) => {
        if (res?.voiceSettings) {
          applyVoiceSettings(res.voiceSettings);
        }
      })
      .catch(() => undefined);

    const streamUrl = `/api/public/events?deviceId=${encodeURIComponent(deviceId)}&view=${encodeURIComponent(
      view === 'admin' ? 'admin' : view === 'verify_step' ? 'verify_step' : 'portal'
    )}`;
    const es = new EventSource(streamUrl);
    let consecutiveSseErrors = 0;

    es.addEventListener('open', () => {
      consecutiveSseErrors = 0;
    });

    es.onerror = () => {
      consecutiveSseErrors += 1;
      if (consecutiveSseErrors >= 4) {
        es.close();
      }
    };

    es.addEventListener('connected', (evt) => {
      consecutiveSseErrors = 0;
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as {
          liveBroadcast?: PortalBroadcastPayload;
          onlineCount?: number;
          activeAnnouncements?: PublicAnnouncementItem[];
          voiceSettings?: BackgroundVoiceSettings;
        };
        if (parsed.liveBroadcast) {
          setLiveBroadcast(parsed.liveBroadcast);
        }
        if (typeof parsed.onlineCount === 'number' && parsed.onlineCount >= 0) {
          setOnlineCount(parsed.onlineCount);
        }
        if (parsed.voiceSettings) {
          applyVoiceSettings(parsed.voiceSettings);
        }
        if (Array.isArray(parsed.activeAnnouncements)) {
          setLiveAnnouncements((prev) => {
            const likedMap = new Map(prev.map((p) => [p.id, p.likedByMe]));
            const merged = parsed.activeAnnouncements!.map((a) => ({
              ...a,
              likedByMe: likedMap.has(a.id) ? Boolean(likedMap.get(a.id)) : Boolean(a.likedByMe),
            }));
            if (merged.some((a) => a.autoPopup && !hasSeenLiveAnn(a))) {
              setLiveAnnPopupOpen(true);
            }
            return merged;
          });
        }
      } catch {
        // ignore malformed event
      }
    });

    es.addEventListener('voice_settings_updated', (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as {
          voiceSettings?: BackgroundVoiceSettings;
        };
        if (parsed.voiceSettings) {
          applyVoiceSettings(parsed.voiceSettings);
        }
      } catch {
        // ignore malformed event
      }
    });

    es.addEventListener('announcement_updated', (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as {
          announcement?: PublicAnnouncementItem;
          forcePopup?: boolean;
        };
        const incoming = parsed.announcement;
        if (!incoming || !incoming.id) return;
        setLiveAnnouncements((prev) => {
          const existing = prev.find((p) => p.id === incoming.id);
          const nextItem: PublicAnnouncementItem = {
            ...incoming,
            likedByMe: existing ? existing.likedByMe : Boolean(incoming.likedByMe),
          };
          const filtered = prev.filter((p) => p.id !== incoming.id);
          return sortPublicAnns([nextItem, ...filtered]);
        });
        if (parsed.forcePopup) {
          try {
            localStorage.removeItem(`rkx_seen_live_ann_${incoming.id}:${incoming.publishedAt}`);
          } catch {
            // ignore
          }
          setLiveAnnPopupOpen(true);
        } else if (incoming.autoPopup && !hasSeenLiveAnn(incoming)) {
          setLiveAnnPopupOpen(true);
        }
      } catch {
        // ignore malformed event
      }
    });

    es.addEventListener('announcement_deleted', (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as { id?: string };
        if (!parsed.id) return;
        setLiveAnnouncements((prev) => {
          const next = prev.filter((p) => p.id !== parsed.id);
          if (next.length === 0) setLiveAnnPopupOpen(false);
          return next;
        });
      } catch {
        // ignore
      }
    });

    es.addEventListener('announcement_stats', (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as {
          id?: string;
          likesCount?: number;
          viewsCount?: number;
          audioPlaysCount?: number;
        };
        if (!parsed.id) return;
        setLiveAnnouncements((prev) =>
          prev.map((a) =>
            a.id === parsed.id
              ? {
                  ...a,
                  ...(typeof parsed.likesCount === 'number' ? { likesCount: parsed.likesCount } : {}),
                  ...(typeof parsed.viewsCount === 'number' ? { viewsCount: parsed.viewsCount } : {}),
                  ...(typeof parsed.audioPlaysCount === 'number'
                    ? { audioPlaysCount: parsed.audioPlaysCount }
                    : {}),
                }
              : a
          )
        );
      } catch {
        // ignore
      }
    });

    es.addEventListener('presence_update', (evt) => {
      try {
        const parsed = JSON.parse((evt as MessageEvent).data) as {
          onlineCount?: number;
        };
        if (typeof parsed.onlineCount === 'number' && parsed.onlineCount >= 0) {
          setOnlineCount(parsed.onlineCount);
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
        const maybeCat = (parsed as { categorySettings?: unknown }).categorySettings;
        if (maybeCat && typeof maybeCat === 'object') {
          setCategorySettings(normalizeCategorySettings(maybeCat));
        }
        const maybeShield = (parsed as { securityShield?: PublicSecurityShield }).securityShield;
        if (maybeShield && typeof maybeShield === 'object') {
          setSecurityShield(maybeShield);
        }
        const maybeIntegration = (parsed as { integration?: { arolinksApiConfigured?: boolean } }).integration;
        if (typeof maybeIntegration?.arolinksApiConfigured === 'boolean') {
          setArolinksConfigured(maybeIntegration.arolinksApiConfigured);
          if (maybeIntegration.arolinksApiConfigured) {
            vaultRestoreAttemptedRef.current = false;
          }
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

    es.addEventListener('external_links_updated', () => {
      loadExternalLinks();
    });

    es.addEventListener('leaderboard_updated', () => {
      setLeaderboardRefreshVersion((v) => v + 1);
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
      unsubCategories();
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
    if (liveAnnouncements.length > 0) {
      setLiveAnnPopupOpen(true);
      return;
    }
    setAnnouncementOpen(true);
  }, [liveAnnouncements.length]);

  const handleCloseLiveAnnouncements = useCallback((seenKeys: string[]) => {
    for (const k of seenKeys) {
      try {
        localStorage.setItem(`rkx_seen_live_ann_${k}`, '1');
      } catch {
        // ignore storage errors
      }
    }
    setLiveAnnPopupOpen(false);
  }, []);

  const handleToggleAnnouncementLike = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(`/api/public/announcements/${encodeURIComponent(id)}/like`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceId }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { id?: string; likesCount?: number; likedByMe?: boolean };
        setLiveAnnouncements((prev) =>
          prev.map((a) =>
            a.id === id
              ? {
                  ...a,
                  likesCount: typeof data.likesCount === 'number' ? data.likesCount : a.likesCount,
                  likedByMe: typeof data.likedByMe === 'boolean' ? data.likedByMe : a.likedByMe,
                }
              : a
          )
        );
      } catch {
        // ignore transient errors
      }
    },
    [deviceId]
  );

  const handleEngageAnnouncement = useCallback((id: string, action: 'view' | 'audio_play') => {
    void fetch(`/api/public/announcements/${encodeURIComponent(id)}/engage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    }).catch(() => undefined);
  }, []);

  async function returnToPortalView() {
    window.history.pushState({}, '', '/');
    setForceActivationGate(false);
    await loadConfigAndStatus(true);
    setView('auto');
  }

  const effectiveGateChannels = useMemo(
    () => buildEffectiveSocialGateChannels(siteSettings),
    [siteSettings]
  );

  const gateFingerprint = useMemo(
    () =>
      `${siteSettings.socialGateMode || 'all_sequence'}:${effectiveGateChannels
        .map((c) => `${c.id}|${c.url.trim()}`)
        .join(',')}`,
    [effectiveGateChannels, siteSettings.socialGateMode]
  );

  const handleSocialGateVerified = useCallback(() => {
    setPassedGateFingerprint(gateFingerprint);
    try {
      sessionStorage.setItem(SOCIAL_GATE_SESSION_KEY, gateFingerprint);
    } catch {
      // ignore storage errors
    }
  }, [gateFingerprint]);

  const handleTurnstileVerified = useCallback((token: string) => {
    setActiveShieldToken(token);
    setShieldVerified(true);
    void loadConfigAndStatus(true);
  }, [loadConfigAndStatus]);

  const isLoadingPhase = bootLoading || !authReady;
  const needsSocialJoinGate =
    Boolean(siteSettings.telegramGateEnabled) &&
    effectiveGateChannels.length > 0 &&
    passedGateFingerprint !== gateFingerprint;

  const needsKeyActivation =
    Boolean(deviceStatus.blocked) ||
    (Boolean(keySettings.keyVerificationRequired) && !deviceStatus.activated) ||
    forceActivationGate;

  const enabledCategoryCount = useMemo(
    () => (categorySettings.categories || []).filter((c) => c.enabled).length,
    [categorySettings.categories]
  );

  const needsCategorySelector =
    Boolean(categorySettings.gateEnabled) && enabledCategoryCount > 0 && !categoryChosen;

  const isLoadingVoiceActive = isLoadingPhase && view !== 'admin';
  const isVerifyVoiceActive =
    !isLoadingPhase &&
    (view === 'verify_step' ||
      (view !== 'admin' &&
        siteSettings.websiteOpen &&
        !(securityShield.turnstileRequired && securityShield.turnstileSiteKey && !shieldVerified) &&
        !needsSocialJoinGate &&
        needsKeyActivation));

  let mainContent: React.ReactNode;

  if (isLoadingPhase) {
    mainContent = (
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
  } else if (view === 'admin') {
    mainContent = (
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
  } else if (view === 'verify_step') {
    mainContent = (
      <IntermediateVerifyPage
        deviceId={deviceId}
        siteSettings={siteSettings}
        onReturnToActivation={returnToPortalView}
      />
    );
  } else if (!siteSettings.websiteOpen) {
    mainContent = <MaintenanceScreen siteSettings={siteSettings} />;
  } else if (securityShield.turnstileRequired && securityShield.turnstileSiteKey && !shieldVerified) {
    mainContent = (
      <TurnstileGate
        siteSettings={siteSettings}
        siteKey={securityShield.turnstileSiteKey}
        underAttackMode={securityShield.underAttackMode}
        onVerified={handleTurnstileVerified}
      />
    );
  } else {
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

    mainContent = (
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

        {needsSocialJoinGate ? (
          <TelegramGateModal
            siteSettings={siteSettings}
            onVerified={handleSocialGateVerified}
          />
        ) : needsKeyActivation ? (
          <ActivationPage
            deviceId={deviceId}
            siteSettings={siteSettings}
            keySettings={keySettings}
            deviceStatus={deviceStatus}
            arolinksConfigured={arolinksConfigured}
            onRefreshConfig={() => loadConfigAndStatus(true)}
            onActivated={async () => {
              setForceActivationGate(false);
              setCategoryChosen(false);
              await loadConfigAndStatus(true);
            }}
            onOpenAnnouncement={handleOpenAnnouncement}
          />
        ) : needsCategorySelector ? (
          <CategorySelectorScreen
            siteSettings={siteSettings}
            categorySettings={categorySettings}
            onSelectCategory={(catId) => {
              setSelectedCategoryId(catId);
              setCategoryChosen(true);
            }}
            onOpenAnnouncement={handleOpenAnnouncement}
          />
        ) : (
          <ExamPortal
            deviceId={deviceId}
            siteSettings={siteSettings}
            deviceStatus={deviceStatus}
            categorySettings={categorySettings}
            externalMockLinks={externalMockLinks}
            selectedCategoryId={selectedCategoryId}
            onSelectCategory={setSelectedCategoryId}
            onOpenCategoryPicker={
              enabledCategoryCount > 0 ? () => setCategoryChosen(false) : undefined
            }
            themeMode={activeThemeMode}
            textAccent={activeTextAccent}
            fontFamily={activeFontFamily}
            fontScale={userFontScale}
            booksRefreshVersion={booksRefreshVersion}
            leaderboardRefreshVersion={leaderboardRefreshVersion}
            onChangeTheme={handleChangeTheme}
            onToggleAccent={handleToggleAccent}
            onChangeFontFamily={handleChangeFontFamily}
            onChangeFontScale={handleChangeFontScale}
            onOpenAnnouncement={handleOpenAnnouncement}
            onRequireActivation={() => {
              setForceActivationGate(true);
              void loadConfigAndStatus(true);
            }}
            onDeactivateLocalView={() => setForceActivationGate(false)}
          />
        )}

        <AnnouncementModal
          siteSettings={siteSettings}
          open={announcementOpen && !liveAnnPopupOpen}
          onClose={handleCloseAnnouncement}
        />

        <UrgentAnnouncementPopup
          announcements={liveAnnouncements}
          open={liveAnnPopupOpen && liveAnnouncements.length > 0}
          brandName={siteSettings.brandName}
          onClose={handleCloseLiveAnnouncements}
          onToggleLike={handleToggleAnnouncementLike}
          onEngage={handleEngageAnnouncement}
        />

        <LiveOnlineBadge onlineCount={onlineCount} />
      </>
    );
  }

  return (
    <>
      {mainContent}
      <HiddenBackgroundVoice
        slotKey="loading"
        active={isLoadingVoiceActive}
        slot={voiceSettings?.loadingVoice}
      />
      <HiddenBackgroundVoice
        slotKey="key_verify"
        active={isVerifyVoiceActive}
        slot={voiceSettings?.keyVerifyVoice}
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
