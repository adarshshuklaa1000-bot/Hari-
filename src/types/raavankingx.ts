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

export type AdPlacementId =
  | 'top_banner'
  | 'in_feed'
  | 'notes_reader'
  | 'result_summary'
  | 'footer_banner';

export interface AdPlacementSlot {
  id: AdPlacementId;
  label: string;
  enabled: boolean;
  slotId: string;
  format: 'auto' | 'horizontal' | 'rectangle' | 'fluid';
  responsive: boolean;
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
  adsenseEnabled?: boolean;
  adsenseClientId?: string;
  adsAutoAdsEnabled?: boolean;
  adsTestMode?: boolean;
  adsHideDuringMock?: boolean;
  adsHideInAdmin?: boolean;
  adsTxtContent?: string;
  adsPlacements?: AdPlacementSlot[];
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

export type CategoryLayoutMode = 'horizontal' | 'vertical';

export interface ExamCategoryItem {
  id: string;
  name: string;
  description: string;
  logoUrl: string;
  thumbnailUrl: string;
  layout: CategoryLayoutMode;
  enabled: boolean;
  order: number;
  bookIds: string[];
}

export interface BookMetaOverride {
  thumbnailUrl?: string;
  logoUrl?: string;
}

export interface CategorySettings {
  gateEnabled: boolean;
  pickerLayout: CategoryLayoutMode;
  defaultExamLayout: CategoryLayoutMode;
  categories: ExamCategoryItem[];
  bookMetaOverrides: Record<string, BookMetaOverride>;
  updatedAt?: string;
}

export interface ExternalMockLinkItem {
  id: string;
  title: string;
  category: string;
  description: string;
  url: string;
  logoUrl: string;
  thumbnailUrl: string;
  badgeText: string;
  layoutOrder: number;
  enabled: boolean;
  updatedAt?: string;
}

export interface IntegrationStatus {
  arolinksApiConfigured: boolean;
  callbackSecretConfigured: boolean;
  completionVerificationMode: 'hmac_callback' | 'signed_redirect_flag' | 'signed_redirect_token' | 'unconfigured';
  missingCapabilities: string[];
  arolinksSource?: 'env' | 'disk' | 'none';
  signingKeySource?: 'env' | 'disk' | 'memory';
  hasEnvUrl?: boolean;
  hasEnvToken?: boolean;
  hasEnvSigningSecret?: boolean;
  tokenDecryptFailed?: boolean;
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

export interface SecurityShieldConfig {
  enabled: boolean;
  wafEnabled: boolean;
  badBotBlockEnabled: boolean;
  allowSearchBots: boolean;
  underAttackMode: boolean;
  rateLimitBurstPerMin: number;
  autoBanMinutes: number;
  turnstileEnabled: boolean;
  turnstileSiteKey: string;
  originLockEnabled: boolean;
  antiProxyEnabled: boolean;
  updatedAt: string;
}

export interface PublicSecurityShield {
  enabled: boolean;
  underAttackMode: boolean;
  wafEnabled: boolean;
  turnstileRequired: boolean;
  turnstileSiteKey: string;
}

export interface ShieldThreatEvent {
  id: string;
  ip: string;
  kind: 'WAF' | 'BAD_BOT' | 'SURGE' | 'ORIGIN_LOCK' | 'TURNSTILE' | 'AUTO_BAN' | 'PROXY';
  reason: string;
  path: string;
  createdAt: string;
}

export interface ShieldBannedIpRecord {
  ip: string;
  reason: string;
  hits: number;
  bannedUntil: string;
}

export interface ShieldTelemetrySnapshot {
  config: SecurityShieldConfig;
  env: {
    cloudflareProxyEnabled: boolean;
    originSecretConfigured: boolean;
    turnstileSecretConfigured: boolean;
  };
  stats: {
    totalRequestsInspected: number;
    totalWafBlocked: number;
    totalBotBlocked: number;
    totalRateBlocked: number;
    totalOriginBlocked: number;
    totalProxyBlocked: number;
    totalTurnstilePassed: number;
    totalTurnstileFailed: number;
    activeBannedIps: number;
  };
  bannedIps: ShieldBannedIpRecord[];
  recentEvents: ShieldThreatEvent[];
}

export interface RecentVisitRecord {
  id: string;
  deviceId: string;
  view: string;
  userAgentShort: string;
  deviceType: 'mobile' | 'desktop' | 'tablet';
  browser: string;
  os: string;
  startedAt: string;
  lastSeenAt: string;
  durationSec: number;
  isReturning: boolean;
  activated: boolean;
}

export interface DailyTrafficPoint {
  date: string;
  label: string;
  visits: number;
  uniqueCount: number;
  peakOnline: number;
}

export interface HourlyTrafficPoint {
  hour: string;
  label: string;
  visits: number;
}

export interface VisitorAnalyticsSnapshot {
  onlineNow: number;
  activeConnections: number;
  onlineByView: { portal: number; verify_step: number; admin: number; other: number };
  onlineByAccess: { key: number; free_access: number; bypassed: number; locked: number };
  totalVisits: number;
  totalUniqueVisitors: number;
  todayDate: string;
  todayVisits: number;
  todayUnique: number;
  yesterdayVisits: number;
  growthPct: number;
  last7DaysVisits: number;
  last30DaysVisits: number;
  peakOnline: number;
  peakOnlineAt: string;
  avgSessionSeconds: number;
  returningRatePct: number;
  dailySeries: DailyTrafficPoint[];
  hourlySeries: HourlyTrafficPoint[];
  deviceBreakdown: { mobile: number; desktop: number; tablet: number };
  browserBreakdown: Record<string, number>;
  osBreakdown: Record<string, number>;
  liveVisitors: LiveVisitorRecord[];
  recentVisits: RecentVisitRecord[];
  generatedAt: string;
}

export type AnnouncementPriority = 'urgent' | 'warning' | 'info' | 'success';

export interface PublicAnnouncementItem {
  id: string;
  title: string;
  message: string;
  priority: AnnouncementPriority;
  blinkFast: boolean;
  autoPopup: boolean;
  dismissible: boolean;
  closeDelaySeconds: number;
  imageUrl: string;
  audioUrl: string;
  audioMimeType: string;
  audioDurationSec: number;
  audioFileName: string;
  autoPlayAudio: boolean;
  ctaLabel: string;
  ctaUrl: string;
  active: boolean;
  pinned: boolean;
  expiresAt: string;
  likesCount: number;
  likedByMe: boolean;
  viewsCount: number;
  audioPlaysCount: number;
  createdAt: string;
  updatedAt: string;
  publishedAt: string;
}

export interface AdminAnnouncementItem extends Omit<PublicAnnouncementItem, 'likedByMe'> {
  createdBy: string;
  likedDeviceCount: number;
}

export interface BackgroundVoiceSlot {
  enabled: boolean;
  audioUrl: string;
  audioMimeType: string;
  audioFileName: string;
  audioDurationSec: number;
  volume: number;
  loop: boolean;
  playOnceOnly?: boolean;
  continueAfterScreen?: boolean;
  updatedAt: string;
}

export interface BackgroundVoiceSettings {
  loadingVoice: BackgroundVoiceSlot;
  keyVerifyVoice: BackgroundVoiceSlot;
  updatedAt: string;
}

export type LeaderboardCategory = 'overall' | 'score' | 'usage' | 'accuracy' | 'streak';
export type LeaderboardPeriod = 'all' | 'today' | 'week';

export interface StudentLeaderboardProfile {
  playerId: string;
  playerTag: string;
  displayName: string;
  avatarColor: string;
  totalMocks: number;
  totalQuestions: number;
  totalCorrect: number;
  totalWrong: number;
  totalScore: number;
  bestScore: number;
  avgAccuracy: number;
  totalUsageSeconds: number;
  currentStreak: number;
  longestStreak: number;
  activeDays: number;
  rankScore: number;
  tier: string;
  rank: number | null;
  lastActiveAt: string;
  updatedAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  playerId: string;
  playerTag: string;
  displayName: string;
  initials: string;
  avatarColor: string;
  isMe: boolean;
  totalMocks: number;
  totalQuestions: number;
  totalCorrect: number;
  totalWrong: number;
  totalScore: number;
  bestScore: number;
  avgAccuracy: number;
  totalUsageSeconds: number;
  currentStreak: number;
  longestStreak: number;
  activeDays: number;
  rankScore: number;
  tier: string;
  lastActiveAt: string;
  weeklyUsageSec?: number[];
}

export interface LeaderboardChampions {
  overall: LeaderboardEntry | null;
  usage: LeaderboardEntry | null;
  score: LeaderboardEntry | null;
  accuracy: LeaderboardEntry | null;
  streak: LeaderboardEntry | null;
}

export interface LeaderboardDailyPoint {
  date: string;
  label: string;
  mocks: number;
  questions: number;
  score: number;
  usageSeconds: number;
  accuracy: number;
  activeStudents: number;
}

export interface LeaderboardRecentAttempt {
  id: string;
  playerId: string;
  displayName: string;
  avatarColor: string;
  testTitle: string;
  source: 'book' | 'recent' | 'smart_mix' | 'html_mock';
  mode: string;
  total: number;
  correct: number;
  wrong: number;
  score: number;
  maxScore: number;
  accuracy: number;
  durationSec: number;
  submittedAt: string;
}

export interface LeaderboardSummary {
  totalStudents: number;
  totalMocksAll: number;
  totalQuestionsAll: number;
  totalUsageSecondsAll: number;
  avgAccuracyAll?: number;
  activeTodayCount?: number;
}

export interface LeaderboardResponse {
  ok: boolean;
  category: LeaderboardCategory;
  period: LeaderboardPeriod;
  entries: LeaderboardEntry[];
  myEntry: LeaderboardEntry | null;
  summary: LeaderboardSummary;
  champions?: LeaderboardChampions;
  dailySeries?: LeaderboardDailyPoint[];
  tierCounts?: Record<string, number>;
  recentActivity: LeaderboardRecentAttempt[];
  generatedAt: string;
}

export interface LeaderboardPlayerDetailResponse {
  ok: boolean;
  player: LeaderboardEntry;
  ranks: Record<LeaderboardCategory, number | null>;
  totalStudents: number;
  me: LeaderboardEntry | null;
  daily: LeaderboardDailyPoint[];
  attempts: LeaderboardRecentAttempt[];
  generatedAt: string;
}

export interface LeaderboardAttemptSubmitResult {
  ok: boolean;
  profile: StudentLeaderboardProfile;
  rank: number;
  previousRank: number | null;
  rankDelta: number;
  pointsEarned: number;
  totalStudents: number;
}
