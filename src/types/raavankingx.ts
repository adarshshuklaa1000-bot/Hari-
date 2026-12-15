export type SiteThemeMode = 'obsidian' | 'white' | 'black' | 'red_white';
export type SiteTextAccent = 'default' | 'orange' | 'red' | 'white';
export type SiteFontFamily = 'modern' | 'editorial' | 'condensed' | 'clean' | 'mono';
export type SiteLoadingAnimation = 'orbit' | 'pulse' | 'flip3d' | 'float' | 'radar' | 'none';

export interface HomeBannerSlide {
  id: string;
  imageUrl: string;
  title?: string;
  subtitle?: string;
  textStyle?: 'white' | 'red_white' | 'orange' | 'gold';
  textPosition?: 'bottom' | 'center';
  linkUrl?: string;
}

export interface SocialGateChannel {
  id: string;
  platform: 'telegram' | 'youtube' | 'instagram' | 'whatsapp' | 'custom';
  title: string;
  description: string;
  buttonText: string;
  url: string;
  enabled: boolean;
}

export interface SiteSettings {
  brandName: string;
  poweredByText: string;
  logoUrl: string;
  loadingLogoUrl: string;
  loadingAnimation?: SiteLoadingAnimation;
  loadingDurationSeconds?: number;
  activationPhotoUrl: string;
  themeMode: SiteThemeMode;
  textAccent: SiteTextAccent;
  fontFamily: SiteFontFamily;
  forceGlobalTheme?: boolean;
  homeBannerUrl: string;
  homeBannerTitle: string;
  homeBanners: HomeBannerSlide[];
  websiteOpen: boolean;
  maintenanceTitle: string;
  maintenanceMessage: string;
  announcementEnabled: boolean;
  announcementTitle: string;
  announcementBody: string;
  announcementImageUrl: string;
  announcementBlink: boolean;
  announcementStyle: 'cyan' | 'urgent' | 'gold';
  announcementPublishedAt?: string;
  liveBannerEnabled?: boolean;
  liveBannerText?: string;
  liveBannerStyle?: 'info' | 'urgent' | 'gold';
  liveBannerUpdatedAt?: string;
  hiddenBookIds?: string[];
  telegramEnabled: boolean;
  telegramGateEnabled: boolean;
  telegramGateSeconds: number;
  telegramChannelName: string;
  telegramUrl: string;
  socialGateMode: 'all_sequence' | 'any_one';
  socialGateChannels: SocialGateChannel[];
  socialSectionEnabled: boolean;
  instagramUrl: string;
  youtubeUrl: string;
  whatsappUrl: string;
  ownerName: string;
  ownerRole: string;
  ownerBio: string;
  ownerPhotoUrl: string;
  updatedAt?: string;
}

export interface KeySettings {
  arolinksEnabled: boolean;
  keyGenerationEnabled: boolean;
  keyVerificationRequired?: boolean;
  botProtectionEnabled?: boolean;
  adPageCount: number;
  defaultDurationDays: number;
  customDurationDays: number;
  singleDeviceBinding: boolean;
  maxActivationsPerKey: number;
}

export interface AroLinksLinkItem {
  id: string;
  label: string;
  destinationUrl: string;
  sequence: number;
  enabled: boolean;
  customAlias?: string;
  apiOptions?: string;
}

export interface IntegrationStatus {
  arolinksApiConfigured: boolean;
  callbackSecretConfigured: boolean;
  completionVerificationMode: 'hmac_callback' | 'signed_redirect_flag' | 'signed_redirect_token' | 'unconfigured';
  missingCapabilities: string[];
}

export interface DeviceActivationInfo {
  activated: boolean;
  blocked?: boolean;
  blockReason?: string;
  activation: {
    accessType: 'key' | 'free_access';
    keyCode: string | null;
    activatedAt: string;
    expiresAt: string | null;
    token: string;
  } | null;
}

export interface SessionStepView {
  stepIndex: number;
  label: string;
  shortUrl: string | null;
  status: 'pending' | 'verified';
  verifiedAt: string | null;
}

export interface KeySessionView {
  sessionId: string;
  deviceId: string;
  status: 'pending' | 'completed' | 'expired';
  requiredSteps: number;
  completedSteps: number;
  issuedKeyCode?: string | null;
  expiresAt: string;
  steps: SessionStepView[];
}

export interface AccessKeyRecord {
  keyCode: string;
  boundDeviceId: string | null;
  durationDays: number;
  isLifetime: boolean;
  maxActivations: number;
  activationCount: number;
  status: 'unused' | 'active' | 'expired' | 'revoked';
  source: 'arolinks' | 'manual' | 'free_access';
  createdAt: string;
  expiresAt: string | null;
  updatedAt: string;
}

export interface KeyActivationRecord {
  id: string;
  deviceId: string;
  keyCode: string | null;
  accessType: 'key' | 'free_access';
  status: 'active' | 'revoked' | 'expired';
  activatedAt: string;
  expiresAt: string | null;
  updatedAt: string;
}

export interface KeyAuditLogRecord {
  id: string;
  action: string;
  actor: string;
  targetId: string;
  detail: string;
  createdAt: string;
}

export interface AdminStats {
  totalGeneratedKeys: number;
  totalActiveKeys: number;
  totalExpiredKeys: number;
  totalUnusedKeys: number;
  totalGenerationSessions: number;
  completedSessions: number;
  incompleteSessions: number;
  blockedBotAttempts?: number;
  liveVisitorCount?: number;
  customBookCount?: number;
  blockedDeviceCount?: number;
}

export interface CustomBookChapter {
  chapterId: string;
  title: string;
  summary: string;
  keyPoints: string[];
  practiceNote: string;
}

export interface CustomBookQuestion {
  id: string;
  chapterId: string;
  question: { en: string; hi: string };
  options: { en: string[]; hi: string[] };
  answer: number;
  explanation: { en: string; hi: string };
}

export interface CustomBookRecord {
  id: string;
  name: string;
  subject: string;
  description: string;
  coverImageUrl: string;
  durationMinutes: number;
  marksPerQuestion: number;
  negativeMark: number;
  enabled: boolean;
  chapters: CustomBookChapter[];
  questions: CustomBookQuestion[];
  hasCustomHtml?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LiveVisitorRecord {
  clientId: string;
  deviceId: string;
  view: string;
  userAgentShort: string;
  connectedAt: string;
  lastSeenAt: string;
  activated: boolean;
  accessType: 'key' | 'free_access' | 'bypassed' | 'locked';
  blocked: boolean;
}

export interface BlockedDeviceRecord {
  deviceId: string;
  reason: string;
  blockedAt: string;
  blockedBy: string;
}

export interface AdminMemberRecord {
  uid: string;
  email: string;
  role: 'admin' | 'super_admin';
  createdAt: string;
}

export interface PortalBroadcastPayload {
  message: string;
  style: 'info' | 'urgent' | 'gold';
  targetDeviceId: string;
  active: boolean;
  publishedAt: string;
}
