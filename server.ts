import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import vm from 'node:vm';
import express, { type NextFunction, type Request, type Response } from 'express';
import dotenv from 'dotenv';
import { getApp, getApps, initializeApp, type App as FirebaseAdminApp } from 'firebase-admin/app';
import { getAppCheck } from 'firebase-admin/app-check';
import { getAuth } from 'firebase-admin/auth';
import JSZip from 'jszip';
import { createServer as createViteServer } from 'vite';
import { buildDefaultVerifiedFreeLinks } from './src/data/verifiedFreeLinks';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'adarshshuklaa1000@gmail.com').trim().toLowerCase();
const BOOTSTRAP_ADMIN_EMAILS = new Set(
  [
    'adarshshuklaa1000@gmail.com',
    'h71515899@gmail.com',
    ADMIN_EMAIL,
    ...(process.env.ADMIN_EMAILS || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  ].filter(Boolean)
);
const RAW_SIGNING_SECRET = (process.env.KEY_SIGNING_SECRET || '').trim();
const SIGNING_KEY_FILE = path.resolve(process.cwd(), '.data', 'raavankingx-signing.key');

function loadOrCreateServerSigningKey(): { secret: string; persistent: boolean; source: 'env' | 'disk' | 'memory' } {
  if (RAW_SIGNING_SECRET.length >= 32) {
    return { secret: RAW_SIGNING_SECRET, persistent: true, source: 'env' };
  }
  try {
    const dataDir = path.dirname(SIGNING_KEY_FILE);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    }
    if (fs.existsSync(SIGNING_KEY_FILE)) {
      const existing = fs.readFileSync(SIGNING_KEY_FILE, 'utf8').trim();
      if (existing.length >= 32) {
        return { secret: existing, persistent: true, source: 'disk' };
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SIGNING_KEY_FILE, generated, { encoding: 'utf8', mode: 0o600 });
    try {
      fs.chmodSync(SIGNING_KEY_FILE, 0o600);
    } catch {
      // ignore if chmod not supported
    }
    return { secret: generated, persistent: true, source: 'disk' };
  } catch {
    return { secret: crypto.randomBytes(32).toString('hex'), persistent: false, source: 'memory' };
  }
}

const SIGNING_KEY_STATE = loadOrCreateServerSigningKey();
const HAS_PERSISTENT_SIGNING_SECRET = SIGNING_KEY_STATE.persistent;
const ACTIVE_SIGNING_SECRET = SIGNING_KEY_STATE.secret;

function securityLog(
  level: 'INFO' | 'WARN' | 'ERROR',
  event: string,
  detail: Record<string, unknown> = {}
) {
  const safeEntry = {
    severity: level,
    event,
    timestamp: new Date().toISOString(),
    ...detail,
  };
  const line = JSON.stringify(safeEntry);
  if (level === 'ERROR') {
    console.error(line);
  } else if (level === 'WARN') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

if (SIGNING_KEY_STATE.source !== 'env') {
  securityLog('INFO', 'SIGNING_SECRET_AUTO_MANAGED', {
    source: SIGNING_KEY_STATE.source,
    message: 'Using auto-managed server-only signing key without external cloud environment variables.',
  });
}

const firebaseConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
let firebaseProjectId = process.env.GOOGLE_CLOUD_PROJECT || '';
let firestoreDatabaseId = process.env.FIRESTORE_DATABASE_ID || '(default)';
if (fs.existsSync(firebaseConfigPath)) {
  try {
    const parsed = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));
    if (parsed?.projectId && parsed.projectId !== 'remixed-project-id') {
      firebaseProjectId = parsed.projectId;
    }
    if (typeof parsed?.firestoreDatabaseId === 'string' && parsed.firestoreDatabaseId.trim()) {
      firestoreDatabaseId = parsed.firestoreDatabaseId.trim();
    }
  } catch {
    securityLog('ERROR', 'FIREBASE_CONFIG_READ_ERROR', { message: 'Failed to parse firebase-applet-config.json' });
  }
}

let firebaseAdminApp: FirebaseAdminApp | null = null;
if (firebaseProjectId) {
  firebaseAdminApp = getApps().length ? getApp() : initializeApp({ projectId: firebaseProjectId });
  getAuth(firebaseAdminApp);
}

// ---------------------------------------------------------------------------
// Types & Persistent Atomic Server Store
// ---------------------------------------------------------------------------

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

export interface SiteConfig {
  brandName: string;
  poweredByText: string;
  logoUrl: string;
  loadingLogoUrl: string;
  loadingAnimation: 'orbit' | 'pulse' | 'flip3d' | 'float' | 'radar' | 'none';
  loadingDurationSeconds: number;
  activationPhotoUrl: string;
  themeMode: 'obsidian' | 'white' | 'black' | 'red_white';
  textAccent: 'default' | 'orange' | 'red' | 'white';
  fontFamily: 'modern' | 'editorial' | 'condensed' | 'clean' | 'mono';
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
  updatedAt: string;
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

const DEFAULT_AD_CLIENT_ID = 'ca-pub-1452811566711738';

const DEFAULT_AD_PLACEMENTS: AdPlacementSlot[] = [
  {
    id: 'top_banner',
    label: 'Top Portal Leaderboard',
    enabled: true,
    slotId: '',
    format: 'horizontal',
    responsive: true,
  },
  {
    id: 'in_feed',
    label: 'In-Feed Catalog Banner',
    enabled: true,
    slotId: '',
    format: 'fluid',
    responsive: true,
  },
  {
    id: 'notes_reader',
    label: 'Study Notes & PDF Reader Ad',
    enabled: true,
    slotId: '',
    format: 'auto',
    responsive: true,
  },
  {
    id: 'result_summary',
    label: 'Post-Test Score & Solutions Ad',
    enabled: true,
    slotId: '',
    format: 'rectangle',
    responsive: true,
  },
  {
    id: 'footer_banner',
    label: 'Portal Footer Banner',
    enabled: true,
    slotId: '',
    format: 'horizontal',
    responsive: true,
  },
];

function sanitizeAdClientId(val: unknown, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  const cleaned = val.trim().slice(0, 40);
  if (!cleaned) return '';
  return /^ca-pub-\d{10,22}$/.test(cleaned) ? cleaned : fallback;
}

function sanitizeAdsTxt(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  return val
    .replace(/[<>]/g, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .slice(0, 40)
    .join('\n')
    .slice(0, 2000);
}

function sanitizeAdPlacements(raw: unknown, fallback: AdPlacementSlot[]): AdPlacementSlot[] {
  if (!Array.isArray(raw)) return fallback;
  const allowedIds = new Set<AdPlacementId>([
    'top_banner',
    'in_feed',
    'notes_reader',
    'result_summary',
    'footer_banner',
  ]);
  const byId = new Map<AdPlacementId, AdPlacementSlot>();
  for (const def of DEFAULT_AD_PLACEMENTS) {
    byId.set(def.id, { ...def });
  }
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === 'string' && allowedIds.has(obj.id as AdPlacementId)
      ? (obj.id as AdPlacementId)
      : null;
    if (!id) continue;
    const def = byId.get(id)!;
    const rawSlot = typeof obj.slotId === 'string' ? obj.slotId.replace(/\D+/g, '').slice(0, 24) : def.slotId;
    const fmt =
      obj.format === 'horizontal' || obj.format === 'rectangle' || obj.format === 'fluid'
        ? obj.format
        : 'auto';
    byId.set(id, {
      id,
      label: typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim().slice(0, 80) : def.label,
      enabled: typeof obj.enabled === 'boolean' ? obj.enabled : def.enabled,
      slotId: /^\d{6,24}$/.test(rawSlot) ? rawSlot : '',
      format: fmt,
      responsive: typeof obj.responsive === 'boolean' ? obj.responsive : true,
    });
  }
  return DEFAULT_AD_PLACEMENTS.map((d) => byId.get(d.id) || { ...d });
}

function injectAdSenseIntoHead(html: string, site: SiteConfig): string {
  // Strip any existing adsbygoogle verification scripts first to guarantee zero duplicates
  const withoutExisting = html.replace(
    /\s*<script\b[^>]*src=["']https:\/\/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js[^"']*["'][^>]*>\s*<\/script>/gi,
    ''
  );
  const enabled = site.adsenseEnabled !== false;
  const clientId = sanitizeAdClientId(site.adsenseClientId, DEFAULT_AD_CLIENT_ID);
  if (!enabled || !clientId) {
    return withoutExisting;
  }
  const tag = `\n    <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${clientId}" crossorigin="anonymous"></script>\n  </head>`;
  return withoutExisting.replace(/<\/head>/i, tag);
}

function injectAntiProxyGuardIntoHtml(html: string, brandName: string, allowedHosts: string[]): string {
  const safeBrand = JSON.stringify(String(brandName || 'RaavanKingX').slice(0, 80)).replace(/</g, '\\u003c');
  const safeHosts = JSON.stringify(allowedHosts.slice(0, 16)).replace(/</g, '\\u003c');
  const guardScript = `\n    <script>(function(){try{var h=(window.location.hostname||'').toLowerCase(),p=window.location.protocol,allowed=${safeHosts},b=${safeBrand};window.__RKX_ALLOWED_HOSTS__=allowed;function okHost(x){if(!x)return false;if(allowed.indexOf(x)!==-1)return true;return x==='localhost'||x==='127.0.0.1'||x==='0.0.0.0'||/\\.(run\\.app|ai\\.studio|googleusercontent\\.com)$/.test(x);}function block(msg){try{document.documentElement.innerHTML='<head><meta charset="utf-8"><title>Blocked</title></head><body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#060914;color:#f8fafc;font-family:system-ui,sans-serif;text-align:center;padding:24px;"><div><h1 style="font-size:22px;margin:0 0 10px;color:#f87171;">Unauthorized Proxy / Mirror Blocked</h1><p id="rkx-blk-msg" style="font-size:14px;color:#94a3b8;max-width:420px;margin:0 auto;"></p></div></body>';var el=document.getElementById('rkx-blk-msg');if(el)el.textContent=msg;}catch(e){}}if(p==='file:'||p==='data:'||p==='blob:'||!okHost(h)){block('This copy of '+b+' is running on an unauthorized domain or proxy.');return;}if(window.top!==window.self){var okParent=false,anc=window.location.ancestorOrigins;if(anc&&anc.length>0){try{var topAnc=new URL(anc[anc.length-1]).hostname.toLowerCase();okParent=okHost(topAnc)||topAnc==='aistudio.google.com'||/\\.(google\\.com|googleusercontent\\.com)$/.test(topAnc);}catch(e){}}else if(document.referrer){try{var rh=new URL(document.referrer).hostname.toLowerCase();okParent=okHost(rh)||rh==='aistudio.google.com'||/\\.(google\\.com|googleusercontent\\.com)$/.test(rh);}catch(e){}}else{okParent=true;}if(!okParent){try{window.top.location.replace(window.location.href);}catch(e){block('Embedding '+b+' inside an external frame or proxy is blocked.');}}}}catch(e){}})();</script>\n  </head>`;
  return html.replace(/<\/head>/i, guardScript);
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

export interface KeyConfig {
  arolinksEnabled: boolean;
  keyGenerationEnabled: boolean;
  keyVerificationRequired: boolean;
  botProtectionEnabled: boolean;
  adPageCount: number;
  defaultDurationDays: number;
  customDurationDays: number;
  singleDeviceBinding: boolean;
  maxActivationsPerKey: number;
}

export interface SessionStep {
  stepIndex: number;
  label: string;
  linkId: string;
  destinationUrl: string;
  shortUrl: string | null;
  nonce: string;
  status: 'pending' | 'verified';
  verifiedAt: string | null;
}

export interface KeyGenerationSessionRecord {
  sessionId: string;
  deviceId: string;
  status: 'pending' | 'completed' | 'expired';
  requiredSteps: number;
  completedSteps: number;
  steps: SessionStep[];
  issuedKeyCode: string | null;
  createdAt: string;
  expiresAt: string;
  updatedAt: string;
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

export interface CustomBookChapterRecord {
  chapterId: string;
  title: string;
  summary: string;
  keyPoints: string[];
  practiceNote: string;
}

export interface CustomBookQuestionRecord {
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
  chapters: CustomBookChapterRecord[];
  questions: CustomBookQuestionRecord[];
  customHtmlContent?: string;
  createdAt: string;
  updatedAt: string;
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

export interface LiveBroadcastState {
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

export interface ShieldThreatEvent {
  id: string;
  ip: string;
  kind: 'WAF' | 'BAD_BOT' | 'SURGE' | 'ORIGIN_LOCK' | 'TURNSTILE' | 'AUTO_BAN' | 'PROXY';
  reason: string;
  path: string;
  createdAt: string;
}

interface ServerStore {
  siteSettings: SiteConfig;
  keySettings: KeyConfig;
  arolinksConfig: {
    apiUrl: string;
    apiToken: string;
    apiTokenEncrypted?: string;
  };
  arolinksLinks: AroLinksLinkItem[];
  sessions: Record<string, KeyGenerationSessionRecord>;
  accessKeys: Record<string, AccessKeyRecord>;
  activations: KeyActivationRecord[];
  auditLogs: KeyAuditLogRecord[];
  usedNonces: string[];
  blockedBotAttempts: number;
  customBooks: Record<string, CustomBookRecord>;
  blockedDevices: Record<string, BlockedDeviceRecord>;
  adminMembers: Record<string, AdminMemberRecord>;
  liveBroadcast: LiveBroadcastState;
  securityShield: SecurityShieldConfig;
  trafficStats?: TrafficStatsState;
  announcements?: AnnouncementRecord[];
  voiceSettings?: BackgroundVoiceSettingsRecord;
  leaderboardProfiles?: Record<string, LeaderboardProfileRecord>;
  leaderboardAttempts?: LeaderboardAttemptRecord[];
  categorySettings?: CategorySettingsRecord;
  externalMockLinks?: ExternalMockLinkRecord[];
  externalMockLinksCustomized?: boolean;
}

export interface ExamCategoryRecord {
  id: string;
  name: string;
  description: string;
  logoUrl: string;
  thumbnailUrl: string;
  layout: 'horizontal' | 'vertical';
  enabled: boolean;
  order: number;
  bookIds: string[];
}

export interface BookMetaOverrideRecord {
  thumbnailUrl?: string;
  logoUrl?: string;
}

export interface CategorySettingsRecord {
  gateEnabled: boolean;
  pickerLayout: 'horizontal' | 'vertical';
  defaultExamLayout: 'horizontal' | 'vertical';
  categories: ExamCategoryRecord[];
  bookMetaOverrides: Record<string, BookMetaOverrideRecord>;
  updatedAt: string;
}

function defaultCategorySettings(): CategorySettingsRecord {
  return {
    gateEnabled: false,
    pickerLayout: 'horizontal',
    defaultExamLayout: 'horizontal',
    categories: [],
    bookMetaOverrides: {},
    updatedAt: '1970-01-01T00:00:00.000Z',
  };
}

export interface ExternalMockLinkRecord {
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
  updatedAt: string;
}

function sanitizeSafeHttpOnlyUrl(raw: unknown, maxLen = 500): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.replace(/[\r\n\t]+/g, '').trim().slice(0, maxLen);
  if (!/^https?:\/\/[^\s]+$/i.test(trimmed)) return '';
  if (/^javascript:|^data:|^vbscript:/i.test(trimmed)) return '';
  return trimmed;
}

function sanitizeSafeMediaOrEmpty(raw: unknown, maxLen = 500): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.replace(/[\r\n\t]+/g, '').trim().slice(0, maxLen);
  if (!trimmed) return '';
  if (/^\/([^/\s]\S*)?$|^https?:\/\/\S+$/i.test(trimmed)) return trimmed;
  return '';
}

function sanitizeExternalMockLinks(raw: unknown): ExternalMockLinkRecord[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ExternalMockLinkRecord[] = [];
  for (let i = 0; i < raw.length && out.length < 100; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const url = sanitizeSafeHttpOnlyUrl(obj.url, 500);
    if (!url) continue;
    const rawId = typeof obj.id === 'string' ? obj.id.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) : '';
    const id = rawId && !seen.has(rawId) ? rawId : `ext_${Date.now().toString(36)}_${i}`;
    seen.add(id);
    const title = typeof obj.title === 'string' && obj.title.trim() ? obj.title.trim().slice(0, 100) : 'Free Mock Test';
    const category = typeof obj.category === 'string' && obj.category.trim() ? obj.category.trim().slice(0, 60) : 'General';
    out.push({
      id,
      title,
      category,
      description: typeof obj.description === 'string' ? obj.description.trim().slice(0, 240) : '',
      url,
      logoUrl: sanitizeSafeMediaOrEmpty(obj.logoUrl, 500),
      thumbnailUrl: sanitizeSafeMediaOrEmpty(obj.thumbnailUrl, 500),
      badgeText: typeof obj.badgeText === 'string' ? obj.badgeText.trim().slice(0, 32) : 'FREE',
      layoutOrder: Math.max(0, Math.min(1000, Math.floor(Number(obj.layoutOrder ?? i) || i))),
      enabled: typeof obj.enabled === 'boolean' ? obj.enabled : true,
      updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : new Date().toISOString(),
    });
  }
  return out.sort((a, b) => a.layoutOrder - b.layoutOrder);
}

interface LeaderboardDailyBucket {
  mocks: number;
  questions: number;
  correct: number;
  wrong: number;
  score: number;
  usageSeconds: number;
}

interface LeaderboardProfileRecord {
  playerId: string;
  playerTag: string;
  deviceIdHash: string;
  displayName: string;
  avatarColor: string;
  isPublic: boolean;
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
  lastActiveDateIst: string;
  dailyBuckets: Record<string, LeaderboardDailyBucket>;
  rankScore: number;
  lastActiveAt: string;
  lastHeartbeatMs?: number;
  lastAttemptMs?: number;
  createdAt: string;
  updatedAt: string;
}

interface LeaderboardAttemptRecord {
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
  skipped: number;
  score: number;
  maxScore: number;
  accuracy: number;
  durationSec: number;
  submittedAt: string;
}

interface BackgroundVoiceSlotRecord {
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

interface BackgroundVoiceSettingsRecord {
  loadingVoice: BackgroundVoiceSlotRecord;
  keyVerifyVoice: BackgroundVoiceSlotRecord;
  updatedAt: string;
}

function defaultVoiceSlot(): BackgroundVoiceSlotRecord {
  return {
    enabled: false,
    audioUrl: '',
    audioMimeType: '',
    audioFileName: '',
    audioDurationSec: 0,
    volume: 100,
    loop: false,
    playOnceOnly: true,
    continueAfterScreen: true,
    updatedAt: '',
  };
}

function defaultVoiceSettings(): BackgroundVoiceSettingsRecord {
  return {
    loadingVoice: { ...defaultVoiceSlot(), loop: false, playOnceOnly: true, continueAfterScreen: true },
    keyVerifyVoice: { ...defaultVoiceSlot(), loop: false, playOnceOnly: true, continueAfterScreen: false },
    updatedAt: '',
  };
}

function sanitizeVoiceSlot(raw: unknown, fallback: BackgroundVoiceSlotRecord): BackgroundVoiceSlotRecord {
  if (!raw || typeof raw !== 'object') return { ...fallback };
  const o = raw as Record<string, unknown>;
  const audioUrlRaw = typeof o.audioUrl === 'string' ? o.audioUrl.trim() : fallback.audioUrl;
  const audioUrl = audioUrlRaw && isSafeStoredUrl(audioUrlRaw, true) ? audioUrlRaw.slice(0, 500) : '';
  const volRaw = Number(o.volume);
  const volume = Number.isFinite(volRaw) ? Math.max(0, Math.min(100, Math.round(volRaw))) : fallback.volume;
  const playOnceOnly =
    typeof o.playOnceOnly === 'boolean' ? o.playOnceOnly : fallback.playOnceOnly !== false;
  const loop = playOnceOnly ? false : typeof o.loop === 'boolean' ? o.loop : fallback.loop;
  return {
    enabled: typeof o.enabled === 'boolean' ? o.enabled : fallback.enabled,
    audioUrl,
    audioMimeType: typeof o.audioMimeType === 'string' ? o.audioMimeType.trim().slice(0, 60) : fallback.audioMimeType,
    audioFileName: typeof o.audioFileName === 'string' ? o.audioFileName.trim().slice(0, 120) : fallback.audioFileName,
    audioDurationSec:
      o.audioDurationSec !== undefined
        ? Math.max(0, Math.min(3600, Math.floor(Number(o.audioDurationSec) || 0)))
        : fallback.audioDurationSec,
    volume,
    loop,
    playOnceOnly,
    continueAfterScreen:
      typeof o.continueAfterScreen === 'boolean' ? o.continueAfterScreen : fallback.continueAfterScreen,
    updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt.slice(0, 60) : fallback.updatedAt,
  };
}

type AnnouncementPriority = 'urgent' | 'warning' | 'info' | 'success';

interface AnnouncementRecord {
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
  likedDeviceIds: string[];
  viewsCount: number;
  audioPlaysCount: number;
  createdAt: string;
  updatedAt: string;
  publishedAt: string;
  createdBy: string;
}

interface TrafficVisitLog {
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

interface TrafficDailyBucket {
  visits: number;
  uniqueCount: number;
  peakOnline: number;
}

interface TrafficStatsState {
  totalVisits: number;
  totalUniqueVisitors: number;
  knownDeviceIds: string[];
  todayDate: string;
  todayUniqueDeviceIds: string[];
  hourlyToday: Record<string, number>;
  dailyBuckets: Record<string, TrafficDailyBucket>;
  peakOnline: number;
  peakOnlineAt: string;
  deviceBreakdown: { mobile: number; desktop: number; tablet: number };
  browserBreakdown: Record<string, number>;
  osBreakdown: Record<string, number>;
  recentVisits: TrafficVisitLog[];
}

function getIstDateKey(ms = Date.now()): string {
  return new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10);
}

function getIstHourKey(ms = Date.now()): string {
  return new Date(ms + 5.5 * 3600_000).toISOString().slice(11, 13);
}

function defaultTrafficStats(): TrafficStatsState {
  return {
    totalVisits: 0,
    totalUniqueVisitors: 0,
    knownDeviceIds: [],
    todayDate: getIstDateKey(),
    todayUniqueDeviceIds: [],
    hourlyToday: {},
    dailyBuckets: {},
    peakOnline: 0,
    peakOnlineAt: '',
    deviceBreakdown: { mobile: 0, desktop: 0, tablet: 0 },
    browserBreakdown: {},
    osBreakdown: {},
    recentVisits: [],
  };
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_FILE = path.join(DATA_DIR, 'raavankingx-store.json');

const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const AUDIO_DIR = path.join(DATA_DIR, 'audio');

function defaultStore(): ServerStore {
  const now = new Date().toISOString();
  return {
    siteSettings: {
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
        'RaavanKingX Study & Mock Test Portal is currently undergoing scheduled maintenance. Please check back shortly or join our Telegram channel for live updates.',
      announcementEnabled: true,
      announcementTitle: 'SSC, Railway, Banking & Topic Mock Series Live',
      announcementBody:
        'All chapter-wise PYQ compendiums, Black Book vocabulary decks, BookOfExams mocks, and Testbook MCQ banks are 100% free with direct access.',
      announcementImageUrl: '',
      announcementBlink: false,
      announcementStyle: 'cyan',
      announcementPublishedAt: now,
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
      liveBannerEnabled: false,
      liveBannerText: '',
      liveBannerStyle: 'info',
      liveBannerUpdatedAt: '',
      hiddenBookIds: [],
      ownerName: 'RaavanKingX',
      ownerRole: 'Founder & Lead Developer',
      ownerBio: 'Building next-gen study compendiums and authentic CBT exam simulators for competitive aspirants.',
      ownerPhotoUrl: '',
      adsenseEnabled: true,
      adsenseClientId: DEFAULT_AD_CLIENT_ID,
      adsAutoAdsEnabled: true,
      adsTestMode: false,
      adsHideDuringMock: true,
      adsHideInAdmin: true,
      adsTxtContent: `google.com, ${DEFAULT_AD_CLIENT_ID.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0`,
      adsPlacements: DEFAULT_AD_PLACEMENTS.map((p) => ({ ...p })),
      updatedAt: '1970-01-01T00:00:00.000Z',
    },
    keySettings: {
      arolinksEnabled: false,
      keyGenerationEnabled: false,
      keyVerificationRequired: false,
      botProtectionEnabled: false,
      adPageCount: 2,
      defaultDurationDays: 7,
      customDurationDays: 14,
      singleDeviceBinding: true,
      maxActivationsPerKey: 1,
    },
    arolinksConfig: {
      apiUrl: (process.env.AROLINKS_API_BASE_URL || '').trim(),
      apiToken: (process.env.AROLINKS_API_TOKEN || '').trim(),
    },
    arolinksLinks: [
      {
        id: 'arolink_step_1',
        label: 'AroLinks Verification Gate 1',
        destinationUrl: '',
        sequence: 1,
        enabled: true,
        customAlias: '',
        apiOptions: '',
      },
      {
        id: 'arolink_step_2',
        label: 'AroLinks Verification Gate 2',
        destinationUrl: '',
        sequence: 2,
        enabled: true,
        customAlias: '',
        apiOptions: '',
      },
    ],
    sessions: {},
    accessKeys: {},
    activations: [],
    auditLogs: [],
    usedNonces: [],
    blockedBotAttempts: 0,
    customBooks: {},
    blockedDevices: {},
    adminMembers: {},
    liveBroadcast: {
      message: '',
      style: 'info',
      targetDeviceId: '*',
      active: false,
      publishedAt: now,
    },
    securityShield: {
      enabled: true,
      wafEnabled: true,
      badBotBlockEnabled: true,
      allowSearchBots: true,
      underAttackMode: false,
      rateLimitBurstPerMin: 240,
      autoBanMinutes: 15,
      turnstileEnabled: false,
      turnstileSiteKey: '',
      originLockEnabled: false,
      antiProxyEnabled: true,
      updatedAt: now,
    },
    trafficStats: defaultTrafficStats(),
    announcements: [],
    voiceSettings: defaultVoiceSettings(),
    leaderboardProfiles: {},
    leaderboardAttempts: [],
    categorySettings: defaultCategorySettings(),
    externalMockLinks: buildDefaultVerifiedFreeLinks().map((item) => ({
      ...item,
      updatedAt: now,
    })),
    externalMockLinksCustomized: false,
  };
}

function deriveEncryptionKey(): Buffer | null {
  if (!HAS_PERSISTENT_SIGNING_SECRET || !ACTIVE_SIGNING_SECRET) return null;
  return crypto.createHash('sha256').update(`rkx-at-rest:${ACTIVE_SIGNING_SECRET}`).digest();
}

function encryptSecret(plaintext: string): string {
  const key = deriveEncryptionKey();
  if (!key || !plaintext) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

function decryptSecret(blob: string | undefined): string {
  if (!blob || typeof blob !== 'string') return '';
  const key = deriveEncryptionKey();
  if (!key) return '';
  const parts = blob.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') return '';
  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const tag = Buffer.from(parts[2], 'base64url');
    const encrypted = Buffer.from(parts[3], 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

let arolinksTokenDecryptFailed = false;

function normalizeAroLinksSecret(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let cleaned = raw.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  return cleaned.replace(/[\r\n\t]+/g, '').slice(0, 500);
}

function normalizeAroLinksUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let cleaned = raw.trim();
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  cleaned = cleaned.replace(/[\r\n\t]+/g, '');
  if (!cleaned) return '';
  if (!/^https?:\/\//i.test(cleaned)) {
    cleaned = `https://${cleaned}`;
  }
  return cleaned.slice(0, 500);
}

function loadStore(): ServerStore {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<ServerStore>;
      const base = defaultStore();
      const decryptedToken = decryptSecret(parsed.arolinksConfig?.apiTokenEncrypted);
      const decryptFailed = Boolean(
        !decryptedToken && parsed.arolinksConfig?.apiTokenEncrypted && !parsed.arolinksConfig?.apiToken
      );
      if (decryptFailed) {
        arolinksTokenDecryptFailed = true;
        securityLog('WARN', 'AROLINKS_TOKEN_DECRYPT_FAILED', {
          message: 'Saved encrypted AroLinks token could not be decrypted (signing key changed after restart). Admin Cloud Vault auto-restore will recover it.',
        });
      }
      const loadedToken = normalizeAroLinksSecret(decryptedToken || parsed.arolinksConfig?.apiToken || '');
      const loadedUrl = normalizeAroLinksUrl(parsed.arolinksConfig?.apiUrl || '');
      return {
        siteSettings: { ...base.siteSettings, ...parsed.siteSettings },
        keySettings: { ...base.keySettings, ...parsed.keySettings },
        arolinksConfig: {
          apiUrl: loadedUrl,
          apiToken: loadedToken,
          apiTokenEncrypted: decryptFailed ? '' : (parsed.arolinksConfig?.apiTokenEncrypted || ''),
        },
        arolinksLinks: Array.isArray(parsed.arolinksLinks) ? parsed.arolinksLinks : base.arolinksLinks,
        sessions: parsed.sessions || {},
        accessKeys: parsed.accessKeys || {},
        activations: Array.isArray(parsed.activations) ? parsed.activations : [],
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
        usedNonces: Array.isArray(parsed.usedNonces) ? parsed.usedNonces.slice(-5000) : [],
        blockedBotAttempts: typeof parsed.blockedBotAttempts === 'number' ? parsed.blockedBotAttempts : 0,
        customBooks: parsed.customBooks && typeof parsed.customBooks === 'object' ? parsed.customBooks : {},
        blockedDevices: parsed.blockedDevices && typeof parsed.blockedDevices === 'object' ? parsed.blockedDevices : {},
        adminMembers: parsed.adminMembers && typeof parsed.adminMembers === 'object' ? parsed.adminMembers : {},
        liveBroadcast:
          parsed.liveBroadcast && typeof parsed.liveBroadcast === 'object'
            ? {
                message: typeof parsed.liveBroadcast.message === 'string' ? parsed.liveBroadcast.message : '',
                style:
                  parsed.liveBroadcast.style === 'urgent' || parsed.liveBroadcast.style === 'gold'
                    ? parsed.liveBroadcast.style
                    : 'info',
                targetDeviceId:
                  typeof parsed.liveBroadcast.targetDeviceId === 'string' && parsed.liveBroadcast.targetDeviceId
                    ? parsed.liveBroadcast.targetDeviceId
                    : '*',
                active: Boolean(parsed.liveBroadcast.active),
                publishedAt:
                  typeof parsed.liveBroadcast.publishedAt === 'string'
                    ? parsed.liveBroadcast.publishedAt
                    : base.liveBroadcast.publishedAt,
              }
            : base.liveBroadcast,
        securityShield: {
          ...base.securityShield,
          ...(parsed.securityShield && typeof parsed.securityShield === 'object'
            ? {
                enabled:
                  typeof parsed.securityShield.enabled === 'boolean'
                    ? parsed.securityShield.enabled
                    : base.securityShield.enabled,
                wafEnabled:
                  typeof parsed.securityShield.wafEnabled === 'boolean'
                    ? parsed.securityShield.wafEnabled
                    : base.securityShield.wafEnabled,
                badBotBlockEnabled:
                  typeof parsed.securityShield.badBotBlockEnabled === 'boolean'
                    ? parsed.securityShield.badBotBlockEnabled
                    : base.securityShield.badBotBlockEnabled,
                allowSearchBots:
                  typeof parsed.securityShield.allowSearchBots === 'boolean'
                    ? parsed.securityShield.allowSearchBots
                    : base.securityShield.allowSearchBots,
                underAttackMode:
                  typeof parsed.securityShield.underAttackMode === 'boolean'
                    ? parsed.securityShield.underAttackMode
                    : base.securityShield.underAttackMode,
                rateLimitBurstPerMin:
                  typeof parsed.securityShield.rateLimitBurstPerMin === 'number' &&
                  parsed.securityShield.rateLimitBurstPerMin >= 20 &&
                  parsed.securityShield.rateLimitBurstPerMin <= 2000
                    ? Math.floor(parsed.securityShield.rateLimitBurstPerMin)
                    : base.securityShield.rateLimitBurstPerMin,
                autoBanMinutes:
                  typeof parsed.securityShield.autoBanMinutes === 'number' &&
                  parsed.securityShield.autoBanMinutes >= 1 &&
                  parsed.securityShield.autoBanMinutes <= 1440
                    ? Math.floor(parsed.securityShield.autoBanMinutes)
                    : base.securityShield.autoBanMinutes,
                turnstileEnabled:
                  typeof parsed.securityShield.turnstileEnabled === 'boolean'
                    ? parsed.securityShield.turnstileEnabled
                    : base.securityShield.turnstileEnabled,
                turnstileSiteKey:
                  typeof parsed.securityShield.turnstileSiteKey === 'string'
                    ? parsed.securityShield.turnstileSiteKey.trim().slice(0, 120)
                    : base.securityShield.turnstileSiteKey,
                originLockEnabled:
                  typeof parsed.securityShield.originLockEnabled === 'boolean'
                    ? parsed.securityShield.originLockEnabled
                    : base.securityShield.originLockEnabled,
                antiProxyEnabled:
                  typeof parsed.securityShield.antiProxyEnabled === 'boolean'
                    ? parsed.securityShield.antiProxyEnabled
                    : base.securityShield.antiProxyEnabled,
                updatedAt:
                  typeof parsed.securityShield.updatedAt === 'string'
                    ? parsed.securityShield.updatedAt
                    : base.securityShield.updatedAt,
              }
            : {}),
        },
        trafficStats:
          parsed.trafficStats && typeof parsed.trafficStats === 'object'
            ? {
                ...defaultTrafficStats(),
                totalVisits:
                  typeof parsed.trafficStats.totalVisits === 'number' && parsed.trafficStats.totalVisits >= 0
                    ? Math.floor(parsed.trafficStats.totalVisits)
                    : 0,
                totalUniqueVisitors:
                  typeof parsed.trafficStats.totalUniqueVisitors === 'number' &&
                  parsed.trafficStats.totalUniqueVisitors >= 0
                    ? Math.floor(parsed.trafficStats.totalUniqueVisitors)
                    : 0,
                knownDeviceIds: Array.isArray(parsed.trafficStats.knownDeviceIds)
                  ? parsed.trafficStats.knownDeviceIds.filter((s): s is string => typeof s === 'string').slice(-5000)
                  : [],
                todayDate:
                  typeof parsed.trafficStats.todayDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.trafficStats.todayDate)
                    ? parsed.trafficStats.todayDate
                    : getIstDateKey(),
                todayUniqueDeviceIds: Array.isArray(parsed.trafficStats.todayUniqueDeviceIds)
                  ? parsed.trafficStats.todayUniqueDeviceIds.filter((s): s is string => typeof s === 'string').slice(-5000)
                  : [],
                hourlyToday:
                  parsed.trafficStats.hourlyToday && typeof parsed.trafficStats.hourlyToday === 'object'
                    ? parsed.trafficStats.hourlyToday
                    : {},
                dailyBuckets:
                  parsed.trafficStats.dailyBuckets && typeof parsed.trafficStats.dailyBuckets === 'object'
                    ? parsed.trafficStats.dailyBuckets
                    : {},
                peakOnline:
                  typeof parsed.trafficStats.peakOnline === 'number' && parsed.trafficStats.peakOnline >= 0
                    ? Math.floor(parsed.trafficStats.peakOnline)
                    : 0,
                peakOnlineAt:
                  typeof parsed.trafficStats.peakOnlineAt === 'string' ? parsed.trafficStats.peakOnlineAt : '',
                deviceBreakdown:
                  parsed.trafficStats.deviceBreakdown && typeof parsed.trafficStats.deviceBreakdown === 'object'
                    ? {
                        mobile: Math.max(0, Math.floor(Number(parsed.trafficStats.deviceBreakdown.mobile) || 0)),
                        desktop: Math.max(0, Math.floor(Number(parsed.trafficStats.deviceBreakdown.desktop) || 0)),
                        tablet: Math.max(0, Math.floor(Number(parsed.trafficStats.deviceBreakdown.tablet) || 0)),
                      }
                    : { mobile: 0, desktop: 0, tablet: 0 },
                browserBreakdown:
                  parsed.trafficStats.browserBreakdown && typeof parsed.trafficStats.browserBreakdown === 'object'
                    ? parsed.trafficStats.browserBreakdown
                    : {},
                osBreakdown:
                  parsed.trafficStats.osBreakdown && typeof parsed.trafficStats.osBreakdown === 'object'
                    ? parsed.trafficStats.osBreakdown
                    : {},
                recentVisits: Array.isArray(parsed.trafficStats.recentVisits)
                  ? parsed.trafficStats.recentVisits.slice(0, 60)
                  : [],
              }
            : defaultTrafficStats(),
        announcements: Array.isArray(parsed.announcements)
          ? parsed.announcements
              .filter((a): a is AnnouncementRecord => Boolean(a && typeof a === 'object' && typeof a.id === 'string'))
              .slice(0, 100)
          : [],
        voiceSettings: (() => {
          const def = defaultVoiceSettings();
          const vs = (parsed as { voiceSettings?: Record<string, unknown> }).voiceSettings;
          if (!vs || typeof vs !== 'object') return def;
          return {
            loadingVoice: sanitizeVoiceSlot(vs.loadingVoice, def.loadingVoice),
            keyVerifyVoice: sanitizeVoiceSlot(vs.keyVerifyVoice, def.keyVerifyVoice),
            updatedAt: typeof vs.updatedAt === 'string' ? vs.updatedAt : '',
          };
        })(),
        leaderboardProfiles: (() => {
          const raw = (parsed as { leaderboardProfiles?: unknown }).leaderboardProfiles;
          if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
          const out: Record<string, LeaderboardProfileRecord> = {};
          const entries = Object.entries(raw as Record<string, unknown>).slice(0, 5000);
          for (const [k, v] of entries) {
            if (!v || typeof v !== 'object') continue;
            const rec = v as Partial<LeaderboardProfileRecord>;
            if (typeof rec.playerId !== 'string' || !/^[a-zA-Z0-9_-]{4,128}$/.test(rec.playerId)) continue;
            if (typeof rec.displayName !== 'string' || rec.displayName.trim().length < 2) continue;
            out[k] = {
              playerId: rec.playerId,
              playerTag: typeof rec.playerTag === 'string' ? rec.playerTag.slice(0, 32) : `RKX-${rec.playerId.slice(-4).toUpperCase()}`,
              deviceIdHash: typeof rec.deviceIdHash === 'string' ? rec.deviceIdHash : '',
              displayName: rec.displayName.trim().slice(0, 40),
              avatarColor: typeof rec.avatarColor === 'string' ? rec.avatarColor.slice(0, 24) : '#06b6d4',
              isPublic: rec.isPublic !== false,
              totalMocks: Math.max(0, Math.floor(Number(rec.totalMocks) || 0)),
              totalQuestions: Math.max(0, Math.floor(Number(rec.totalQuestions) || 0)),
              totalCorrect: Math.max(0, Math.floor(Number(rec.totalCorrect) || 0)),
              totalWrong: Math.max(0, Math.floor(Number(rec.totalWrong) || 0)),
              totalScore: Number.isFinite(Number(rec.totalScore)) ? Number(rec.totalScore) : 0,
              bestScore: Number.isFinite(Number(rec.bestScore)) ? Number(rec.bestScore) : 0,
              avgAccuracy: Math.max(0, Math.min(100, Math.round(Number(rec.avgAccuracy) || 0))),
              totalUsageSeconds: Math.max(0, Math.floor(Number(rec.totalUsageSeconds) || 0)),
              currentStreak: Math.max(0, Math.floor(Number(rec.currentStreak) || 0)),
              longestStreak: Math.max(0, Math.floor(Number(rec.longestStreak) || 0)),
              activeDays: Math.max(0, Math.floor(Number(rec.activeDays) || 0)),
              lastActiveDateIst: typeof rec.lastActiveDateIst === 'string' ? rec.lastActiveDateIst.slice(0, 16) : '',
              dailyBuckets: rec.dailyBuckets && typeof rec.dailyBuckets === 'object' && !Array.isArray(rec.dailyBuckets) ? rec.dailyBuckets : {},
              rankScore: Math.max(0, Math.round(Number(rec.rankScore) || 0)),
              lastActiveAt: typeof rec.lastActiveAt === 'string' ? rec.lastActiveAt : new Date().toISOString(),
              createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : new Date().toISOString(),
              updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
            };
          }
          return out;
        })(),
        leaderboardAttempts: Array.isArray((parsed as { leaderboardAttempts?: unknown }).leaderboardAttempts)
          ? ((parsed as { leaderboardAttempts: LeaderboardAttemptRecord[] }).leaderboardAttempts)
              .filter((a) => Boolean(a && typeof a === 'object' && typeof a.id === 'string' && typeof a.playerId === 'string'))
              .slice(0, 400)
          : [],
        categorySettings: sanitizeCategorySettings((parsed as { categorySettings?: unknown }).categorySettings),
        ...(() => {
          const customized = Boolean((parsed as { externalMockLinksCustomized?: unknown }).externalMockLinksCustomized);
          const loaded = sanitizeExternalMockLinks((parsed as { externalMockLinks?: unknown }).externalMockLinks);
          if (!customized) {
            const nowIso = new Date().toISOString();
            return {
              externalMockLinks: buildDefaultVerifiedFreeLinks().map((item) => ({
                ...item,
                updatedAt: nowIso,
              })),
              externalMockLinksCustomized: false,
            };
          }
          return {
            externalMockLinks: loaded,
            externalMockLinksCustomized: customized,
          };
        })(),
      };
    }
  } catch {
    securityLog('ERROR', 'STORE_LOAD_FAILED', { message: 'Error loading server store; falling back to defaults.' });
  }
  return defaultStore();
}

let storeState: ServerStore = loadStore();
let txQueue: Promise<unknown> = Promise.resolve();

function persistStore(next: ServerStore) {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  const toPersist = structuredClone(next);
  const tokenToProtect = (toPersist.arolinksConfig.apiToken || '').trim();
  if (HAS_PERSISTENT_SIGNING_SECRET && tokenToProtect) {
    toPersist.arolinksConfig.apiTokenEncrypted = encryptSecret(tokenToProtect);
    toPersist.arolinksConfig.apiToken = '';
  } else if (process.env.AROLINKS_API_TOKEN && process.env.AROLINKS_API_TOKEN.trim() === tokenToProtect) {
    // Do not mirror env-injected credentials back to disk
    toPersist.arolinksConfig.apiToken = '';
  }

  const tmpFile = `${STORE_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(toPersist, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpFile, STORE_FILE);
  try {
    fs.chmodSync(STORE_FILE, 0o600);
  } catch {
    // ignore on platforms without POSIX chmod
  }
}

function withTransaction<T>(fn: (draft: ServerStore) => Promise<T> | T): Promise<T> {
  const run = txQueue.then(async () => {
    const draft = structuredClone(storeState);
    const result = await fn(draft);
    storeState = draft;
    persistStore(draft);
    return result;
  });
  txQueue = run.catch(() => undefined);
  return run;
}

// ---------------------------------------------------------------------------
// Security Helpers: Validation, SSRF Guard, Rate Limiter, App Check, Auth
// ---------------------------------------------------------------------------

function sanitizeCategorySettings(raw: unknown): CategorySettingsRecord {
  const base = defaultCategorySettings();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const obj = raw as Record<string, unknown>;
  const safeAssetUrl = (val: unknown): string => {
    if (typeof val !== 'string') return '';
    const trimmed = val.trim().slice(0, 500);
    if (!trimmed) return '';
    if (/^\/(api\/media|uploads|assets)\/[a-zA-Z0-9._/-]+$/.test(trimmed)) return trimmed;
    if (/^https?:\/\/\S+$/i.test(trimmed)) return trimmed;
    return '';
  };
  const categories: ExamCategoryRecord[] = Array.isArray(obj.categories)
    ? obj.categories
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object' && !Array.isArray(c)))
        .slice(0, 40)
        .map((c, idx): ExamCategoryRecord => ({
          id: sanitizeId(c.id, 80) || `cat_${idx + 1}`,
          name: typeof c.name === 'string' ? c.name.trim().slice(0, 60) : `Category ${idx + 1}`,
          description: typeof c.description === 'string' ? c.description.trim().slice(0, 180) : '',
          logoUrl: safeAssetUrl(c.logoUrl),
          thumbnailUrl: safeAssetUrl(c.thumbnailUrl),
          layout: c.layout === 'vertical' ? 'vertical' : 'horizontal',
          enabled: typeof c.enabled === 'boolean' ? c.enabled : true,
          order: typeof c.order === 'number' && Number.isFinite(c.order) ? Math.floor(c.order) : idx,
          bookIds: Array.isArray(c.bookIds)
            ? Array.from(
                new Set(
                  c.bookIds
                    .map((id) => sanitizeId(id, 128))
                    .filter((id): id is string => Boolean(id))
                )
              ).slice(0, 200)
            : [],
        }))
        .filter((c) => c.name.length > 0)
        .sort((a, b) => a.order - b.order)
    : [];

  const bookMetaOverrides: Record<string, BookMetaOverrideRecord> = {};
  if (obj.bookMetaOverrides && typeof obj.bookMetaOverrides === 'object' && !Array.isArray(obj.bookMetaOverrides)) {
    const entries = Object.entries(obj.bookMetaOverrides as Record<string, unknown>).slice(0, 250);
    for (const [rawBookId, rawMeta] of entries) {
      const bookId = sanitizeId(rawBookId, 128);
      if (!bookId || !rawMeta || typeof rawMeta !== 'object' || Array.isArray(rawMeta)) continue;
      const meta = rawMeta as Record<string, unknown>;
      const thumbnailUrl = safeAssetUrl(meta.thumbnailUrl);
      const logoUrl = safeAssetUrl(meta.logoUrl);
      if (thumbnailUrl || logoUrl) {
        bookMetaOverrides[bookId] = {
          ...(thumbnailUrl ? { thumbnailUrl } : {}),
          ...(logoUrl ? { logoUrl } : {}),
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
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt.slice(0, 60) : base.updatedAt,
  };
}

function sanitizeId(value: unknown, maxLen = 128): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLen) return null;
  if (!/^[a-zA-Z0-9_-]+$/.test(trimmed)) return null;
  return trimmed;
}

function sameId(a: string | null | undefined, b: string | null | undefined): boolean {
  return Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase());
}

function findBlockedDeviceRecord(
  blockedDevices: Record<string, BlockedDeviceRecord>,
  deviceId: string
): BlockedDeviceRecord | undefined {
  if (blockedDevices[deviceId]) return blockedDevices[deviceId];
  const lower = deviceId.toLowerCase();
  for (const [k, rec] of Object.entries(blockedDevices)) {
    if (k.toLowerCase() === lower || rec.deviceId.toLowerCase() === lower) {
      return rec;
    }
  }
  return undefined;
}

function findAccessKeyEntry(
  accessKeys: Record<string, AccessKeyRecord>,
  rawKeyCode: string
): { canonicalKeyCode: string; record: AccessKeyRecord } | null {
  const cleaned = rawKeyCode.trim().replace(/\s+/g, '');
  if (!cleaned) return null;
  if (accessKeys[cleaned]) {
    return { canonicalKeyCode: cleaned, record: accessKeys[cleaned] };
  }
  const upper = cleaned.toUpperCase();
  if (accessKeys[upper]) {
    return { canonicalKeyCode: upper, record: accessKeys[upper] };
  }
  const lower = cleaned.toLowerCase();
  for (const [k, rec] of Object.entries(accessKeys)) {
    if (k.toLowerCase() === lower) {
      return { canonicalKeyCode: k, record: rec };
    }
  }
  return null;
}

function assertAllowedKeys(
  body: unknown,
  allowedKeys: readonly string[]
): { ok: true; obj: Record<string, unknown> } | { ok: false; error: string } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: 'Request body must be a JSON object.' };
  }
  const obj = body as Record<string, unknown>;
  const allowed = new Set(allowedKeys);
  const unexpected = Object.keys(obj).filter((k) => !allowed.has(k));
  if (unexpected.length > 0) {
    return { ok: false, error: `Unexpected fields in request body: ${unexpected.slice(0, 5).join(', ')}` };
  }
  return { ok: true, obj };
}

function isPrivateIpAddress(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase();
  if (!cleaned) return true;
  if (cleaned.startsWith('::ffff:')) {
    return isPrivateIpAddress(cleaned.slice('::ffff:'.length));
  }
  const ipVersion = net.isIP(cleaned);
  if (ipVersion === 4) {
    const parts = cleaned.split('.').map((n) => Number.parseInt(n, 10));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (ipVersion === 6) {
    if (cleaned === '::' || cleaned === '::1') return true;
    if (cleaned.startsWith('fc') || cleaned.startsWith('fd')) return true; // fc00::/7 ULA
    if (cleaned.startsWith('fe8') || cleaned.startsWith('fe9') || cleaned.startsWith('fea') || cleaned.startsWith('feb')) {
      return true; // fe80::/10 link-local
    }
    if (cleaned.startsWith('ff')) return true; // multicast
    return false;
  }
  return false;
}

function isSafeExternalUrl(rawUrl: string, requireHttps = false): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.username || parsed.password) return false;
    if (requireHttps) {
      if (parsed.protocol !== 'https:') return false;
    } else if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      host === 'localhost' ||
      host === 'metadata.google.internal' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.localhost')
    ) {
      return false;
    }
    if (net.isIP(host) !== 0 && isPrivateIpAddress(host)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function validateOutboundDestination(rawUrl: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!isSafeExternalUrl(rawUrl, true)) {
    return { ok: false, reason: 'Outbound destination must be a valid public HTTPS URL.' };
  }
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (net.isIP(host) !== 0) {
      return isPrivateIpAddress(host)
        ? { ok: false, reason: 'Private or reserved IP destinations are not permitted.' }
        : { ok: true };
    }
    const records = await dns.lookup(host, { all: true });
    if (!records.length) {
      return { ok: false, reason: 'Hostname could not be resolved.' };
    }
    for (const rec of records) {
      if (isPrivateIpAddress(rec.address)) {
        return { ok: false, reason: 'Destination resolves to a private or reserved network address.' };
      }
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: 'Failed to validate outbound destination hostname.' };
  }
}

function isSafeStoredUrl(rawUrl: string, allowRelative = true): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  if (/[\x00-\x1f\x7f]/.test(trimmed)) return false;
  if (allowRelative && trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return /^\/(api\/media|api\/audio|uploads|assets|src\/assets)\/[a-zA-Z0-9_./-]+$/.test(trimmed);
  }
  return isSafeExternalUrl(trimmed, false);
}

function verifyImageMagicBytes(buffer: Buffer, ext: string): boolean {
  if (buffer.length < 12) return false;
  if (ext === 'png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    );
  }
  if (ext === 'jpg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (ext === 'gif') {
    const hdr = buffer.subarray(0, 6).toString('ascii');
    return hdr === 'GIF87a' || hdr === 'GIF89a';
  }
  if (ext === 'webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

function verifyAudioMagicBytes(buffer: Buffer, ext: string): boolean {
  if (buffer.length < 16) return false;
  if (ext === 'mp3') {
    if (buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33) return true; // ID3
    if (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) return true; // MPEG sync
    return false;
  }
  if (ext === 'wav') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WAVE'
    );
  }
  if (ext === 'ogg') {
    return buffer.subarray(0, 4).toString('ascii') === 'OggS';
  }
  if (ext === 'webm') {
    return (
      buffer[0] === 0x1a &&
      buffer[1] === 0x45 &&
      buffer[2] === 0xdf &&
      buffer[3] === 0xa3
    );
  }
  if (ext === 'm4a') {
    return buffer.subarray(4, 8).toString('ascii') === 'ftyp';
  }
  return false;
}

function audioMimeForExt(ext: string): string {
  if (ext === 'mp3') return 'audio/mpeg';
  if (ext === 'wav') return 'audio/wav';
  if (ext === 'ogg') return 'audio/ogg';
  if (ext === 'webm') return 'audio/webm';
  if (ext === 'm4a') return 'audio/mp4';
  return 'application/octet-stream';
}

function isAnnouncementExpired(rec: AnnouncementRecord, nowMs = Date.now()): boolean {
  if (!rec.expiresAt) return false;
  const expMs = Date.parse(rec.expiresAt);
  return Number.isFinite(expMs) && expMs <= nowMs;
}

function sanitizePriority(val: unknown): AnnouncementPriority {
  return val === 'urgent' || val === 'warning' || val === 'success' ? val : 'info';
}

function toPublicAnnouncement(rec: AnnouncementRecord, deviceId: string) {
  const cleanId = deviceId.trim().toLowerCase();
  const likedByMe = cleanId
    ? Array.isArray(rec.likedDeviceIds) && rec.likedDeviceIds.some((d) => d.trim().toLowerCase() === cleanId)
    : false;
  return {
    id: rec.id,
    title: rec.title,
    message: rec.message,
    priority: rec.priority,
    blinkFast: Boolean(rec.blinkFast),
    autoPopup: Boolean(rec.autoPopup),
    dismissible: rec.dismissible !== false,
    closeDelaySeconds: Math.max(0, Math.min(15, Math.floor(rec.closeDelaySeconds || 0))),
    imageUrl: rec.imageUrl || '',
    audioUrl: rec.audioUrl || '',
    audioMimeType: rec.audioMimeType || '',
    audioDurationSec: Math.max(0, Math.floor(rec.audioDurationSec || 0)),
    audioFileName: rec.audioFileName || '',
    autoPlayAudio: Boolean(rec.autoPlayAudio),
    ctaLabel: rec.ctaLabel || '',
    ctaUrl: rec.ctaUrl || '',
    active: Boolean(rec.active),
    pinned: Boolean(rec.pinned),
    expiresAt: rec.expiresAt || '',
    likesCount: Math.max(0, Math.floor(rec.likesCount || 0)),
    likedByMe,
    viewsCount: Math.max(0, Math.floor(rec.viewsCount || 0)),
    audioPlaysCount: Math.max(0, Math.floor(rec.audioPlaysCount || 0)),
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
    publishedAt: rec.publishedAt,
  };
}

function toAdminAnnouncement(rec: AnnouncementRecord) {
  const pub = toPublicAnnouncement(rec, '');
  const { likedByMe: _ignored, ...rest } = pub;
  return {
    ...rest,
    createdBy: rec.createdBy || 'admin',
    likedDeviceCount: Array.isArray(rec.likedDeviceIds) ? rec.likedDeviceIds.length : 0,
  };
}

function sortAnnouncements(list: AnnouncementRecord[]): AnnouncementRecord[] {
  const rank = (p: AnnouncementPriority) => (p === 'urgent' ? 0 : p === 'warning' ? 1 : p === 'info' ? 2 : 3);
  return [...list].sort((a, b) => {
    if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
    if (rank(a.priority) !== rank(b.priority)) return rank(a.priority) - rank(b.priority);
    return (Date.parse(b.publishedAt || b.createdAt) || 0) - (Date.parse(a.publishedAt || a.createdAt) || 0);
  });
}

function getActivePublicAnnouncements(deviceId: string) {
  const nowMs = Date.now();
  const list = Array.isArray(storeState.announcements) ? storeState.announcements : [];
  const active = list.filter((a) => a.active && !isAnnouncementExpired(a, nowMs));
  return sortAnnouncements(active).map((a) => toPublicAnnouncement(a, deviceId));
}

function deleteUnusedAudioFile(audioUrl: string, allAnnouncements: AnnouncementRecord[]) {
  if (!audioUrl || !audioUrl.startsWith('/api/audio/')) return;
  const stillInAnn = allAnnouncements.some((a) => a.audioUrl === audioUrl);
  const vs = storeState.voiceSettings;
  const stillInVoice =
    vs?.loadingVoice?.audioUrl === audioUrl || vs?.keyVerifyVoice?.audioUrl === audioUrl;
  if (stillInAnn || stillInVoice) return;
  const rawId = sanitizeId(audioUrl.slice('/api/audio/'.length), 128);
  if (!rawId) return;
  const resolvedDir = path.resolve(AUDIO_DIR);
  for (const ext of ['mp3', 'wav', 'ogg', 'webm', 'm4a']) {
    const candidate = path.resolve(resolvedDir, `${rawId}.${ext}`);
    if (candidate.startsWith(resolvedDir + path.sep) && fs.existsSync(candidate)) {
      try {
        fs.unlinkSync(candidate);
      } catch {
        // ignore cleanup error
      }
    }
  }
}

interface StepTokenPayload {
  sid: string;
  step: number;
  did: string;
  nonce: string;
  exp: number;
}

function signPayload(payload: object): string | null {
  if (!ACTIVE_SIGNING_SECRET) return null;
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', ACTIVE_SIGNING_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySignedPayload<T>(token: string): T | null {
  if (!ACTIVE_SIGNING_SECRET) return null;
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', ACTIVE_SIGNING_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
  } catch {
    return null;
  }
}

function verifyAroLinksCallbackSignature(rawData: string, providedSig: string): boolean {
  const secret = process.env.AROLINKS_CALLBACK_SECRET?.trim();
  if (!secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawData).digest('hex');
  const a = Buffer.from(providedSig.trim().toLowerCase());
  const b = Buffer.from(expected.toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Multi-instance ready Rate Limiter: optional free-tier Upstash Redis REST + bounded in-memory sliding window
const rateBuckets = new Map<string, number[]>();
const failedActivationBuckets = new Map<string, number[]>();

function pruneRateMap(map: Map<string, number[]>, maxAgeMs: number, maxEntries = 5000) {
  const now = Date.now();
  for (const [k, list] of map.entries()) {
    const fresh = list.filter((ts) => now - ts < maxAgeMs);
    if (fresh.length === 0) {
      map.delete(k);
    } else {
      map.set(k, fresh);
    }
  }
  while (map.size > maxEntries) {
    const oldestKey = map.keys().next().value;
    if (!oldestKey) break;
    map.delete(oldestKey);
  }
}

async function checkDistributedRateLimit(
  redisKey: string,
  maxRequests: number,
  windowMs: number
): Promise<{ usedDistributed: boolean; allowed: boolean; remaining: number }> {
  const redisUrl = (process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const redisToken = (process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  if (!redisUrl || !redisToken || !isSafeExternalUrl(redisUrl, true)) {
    return { usedDistributed: false, allowed: true, remaining: maxRequests };
  }
  try {
    const res = await fetch(`${redisUrl}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${redisToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify([
        ['INCR', redisKey],
        ['PEXPIRE', redisKey, windowMs, 'NX'],
      ]),
      redirect: 'error',
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) {
      return { usedDistributed: false, allowed: true, remaining: maxRequests };
    }
    const data = (await res.json()) as Array<{ result?: number }>;
    const count = Number(data?.[0]?.result ?? 1);
    return {
      usedDistributed: true,
      allowed: count <= maxRequests,
      remaining: Math.max(0, maxRequests - count),
    };
  } catch {
    return { usedDistributed: false, allowed: true, remaining: maxRequests };
  }
}

function timingSafeMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isCloudflareProxyTrusted(): boolean {
  return (process.env.CLOUDFLARE_PROXY_ENABLED || '').trim().toLowerCase() === 'true';
}

function hasValidOriginVerifySecret(req: Request): boolean {
  const configured = (process.env.CLOUDFLARE_ORIGIN_SECRET || '').trim();
  if (!configured) return false;
  const provided = (req.get('x-origin-verify') || '').trim();
  return timingSafeMatch(provided, configured);
}

function getClientIp(req: Request): string {
  // Trust CF-Connecting-IP only when Cloudflare proxy trust or Origin Verify Secret is explicitly confirmed
  if (isCloudflareProxyTrusted() || hasValidOriginVerifySecret(req)) {
    const cfIp = (req.get('cf-connecting-ip') || '').trim();
    if (cfIp && /^[0-9a-fA-F:.]{3,45}$/.test(cfIp)) {
      return cfIp;
    }
  }
  // Fallback securely to Express req.ip (derived from trust proxy=1)
  return (req.ip || req.socket?.remoteAddress || 'unknown').trim();
}

// ---------------------------------------------------------------------------
// Cloudflare-Style Edge Shield, WAF, Bad Bot Guard, Auto-Ban & Turnstile State
// ---------------------------------------------------------------------------
const SHIELD_SEARCH_BOT_REGEX =
  /(googlebot|mediapartners-google|adsbot-google|bingbot|duckduckbot|slurp|yandexbot|baiduspider|facebookexternalhit|twitterbot|whatsapp|telegrambot)/i;
const SHIELD_SCANNER_UA_REGEX =
  /(sqlmap|nikto|nmap|masscan|zgrab|nuclei|acunetix|nessus|openvas|gobuster|dirbuster|ffuf|wfuzz|havij|hydra|metasploit|burpsuite|wpscan|shodan|censys|libwww-perl|lwp-trivial|scrapy|httrack|webcopier|sitesucker|cyotek|teleport\s*pro|offline\s*explorer|webzip|webstripper|blackwidow|python-requests|python-urllib|aiohttp|httpx|pycurl|mechanize|beautifulsoup|go-http-client|okhttp|guzzle|curl\/|wget\/|httpie|postmanruntime|insomnia|node-fetch|undici|axios\/|superagent|cheerio|jsdom|puppeteer|playwright|headlesschrome|phantomjs|selenium|webdriver|cypress|gptbot|ccbot|bytespider|claudebot|anthropic-ai|perplexitybot|petalbot|semrushbot|ahrefsbot|mj12bot|dotbot|screaming\s*frog|dataforseobot|amazonbot|meta-externalagent|applebot-extended|diffbot|omgili|cohere-ai|yandeximages)/i;
const SHIELD_EXPLOIT_PATH_REGEX =
  /(\.\.[/\\]|%2e%2e|%00|\0|\/\.env|\/\.git(?:\/|$)|\/\.htaccess|\/wp-admin|\/wp-login\.php|\/xmlrpc\.php|\/phpmyadmin|\/etc\/passwd|\/proc\/self|\/actuator\/|\/cgi-bin\/|\/boaform|\/vendor\/phpunit|\/eval-stdin\.php)/i;
const SHIELD_QUERY_ATTACK_REGEX =
  /(<script\b|javascript:|vbscript:|onerror\s*=|onload\s*=|union\s+(?:all\s+)?select\b|drop\s+table\b|information_schema|sleep\s*\(\s*\d|benchmark\s*\(|base64_decode\s*\(|\.\.[/\\]|%2e%2e|\$\{jndi:|;\s*(?:cat|ls|whoami|wget|curl)\s)/i;

const shieldBurstBuckets = new Map<string, number[]>();
const shieldStrikeBuckets = new Map<string, number[]>();
const shieldBannedIps = new Map<string, { reason: string; hits: number; bannedUntil: number }>();
const shieldRecentEvents: ShieldThreatEvent[] = [];
const shieldStats = {
  totalRequestsInspected: 0,
  totalWafBlocked: 0,
  totalBotBlocked: 0,
  totalRateBlocked: 0,
  totalOriginBlocked: 0,
  totalProxyBlocked: 0,
  totalTurnstilePassed: 0,
  totalTurnstileFailed: 0,
};

function normalizeHostname(rawHost: string): string {
  const first = rawHost.split(',')[0]?.trim().toLowerCase() || '';
  if (!first) return '';
  if (first.startsWith('[')) {
    const end = first.indexOf(']');
    return end > 0 ? first.slice(0, end + 1) : first;
  }
  return first.replace(/:\d+$/, '');
}

function getAllowedHostnames(allowedOrigins: Set<string>): Set<string> {
  const hosts = new Set<string>(['localhost', '127.0.0.1', '0.0.0.0']);
  for (const origin of allowedOrigins) {
    try {
      hosts.add(normalizeHostname(new URL(origin).host));
    } catch {
      // ignore invalid origin
    }
  }
  return hosts;
}

function isAllowedRequestHost(hostname: string, allowedHostnames: Set<string>): boolean {
  if (!hostname) return false;
  if (allowedHostnames.has(hostname)) return true;
  if (
    hostname.endsWith('.run.app') ||
    hostname.endsWith('.ai.studio') ||
    hostname.endsWith('.googleusercontent.com')
  ) {
    return true;
  }
  return false;
}

const SHIELD_PROXY_VIA_REGEX =
  /(privoxy|tinyproxy|glype|phproxy|croxyproxy|hidemyass|webproxy|3proxy|mitmproxy|burpsuite|charlesproxy|fiddler|proxyman|squid\/)/i;

function isLocalLoopbackIp(ip: string): boolean {
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function recordShieldEvent(
  ip: string,
  kind: ShieldThreatEvent['kind'],
  reason: string,
  pathStr: string,
  strikeCount = 1,
  autoBanMinutes = 15
) {
  const now = Date.now();
  shieldRecentEvents.unshift({
    id: `sh_${now}_${crypto.randomBytes(3).toString('hex')}`,
    ip,
    kind,
    reason: reason.slice(0, 140),
    path: pathStr.slice(0, 120),
    createdAt: new Date(now).toISOString(),
  });
  if (shieldRecentEvents.length > 80) {
    shieldRecentEvents.length = 80;
  }

  if (strikeCount <= 0 || isLocalLoopbackIp(ip)) return;
  if (shieldStrikeBuckets.size > 4000) {
    pruneRateMap(shieldStrikeBuckets, 10 * 60_000);
  }
  const strikes = (shieldStrikeBuckets.get(ip) || []).filter((ts) => now - ts < 10 * 60_000);
  for (let i = 0; i < strikeCount; i += 1) strikes.push(now);
  shieldStrikeBuckets.set(ip, strikes);

  if (strikes.length >= 6) {
    const mins = Math.max(1, Math.min(1440, autoBanMinutes || 15));
    const prev = shieldBannedIps.get(ip);
    shieldBannedIps.set(ip, {
      reason: `${kind}: ${reason}`.slice(0, 120),
      hits: (prev?.hits || 0) + strikes.length,
      bannedUntil: now + mins * 60_000,
    });
    shieldStrikeBuckets.delete(ip);
    securityLog('WARN', 'SHIELD_IP_AUTO_BANNED', { ip, kind, reason, minutes: mins });
    shieldRecentEvents.unshift({
      id: `ban_${now}_${crypto.randomBytes(3).toString('hex')}`,
      ip,
      kind: 'AUTO_BAN',
      reason: `Auto-banned for ${mins} min (${reason})`.slice(0, 140),
      path: pathStr.slice(0, 120),
      createdAt: new Date(now).toISOString(),
    });
    if (shieldRecentEvents.length > 80) {
      shieldRecentEvents.length = 80;
    }
  }
}

function getActiveShieldBannedIps() {
  const now = Date.now();
  const list: Array<{ ip: string; reason: string; hits: number; bannedUntil: string }> = [];
  for (const [ip, rec] of shieldBannedIps.entries()) {
    if (now >= rec.bannedUntil) {
      shieldBannedIps.delete(ip);
      continue;
    }
    list.push({
      ip,
      reason: rec.reason,
      hits: rec.hits,
      bannedUntil: new Date(rec.bannedUntil).toISOString(),
    });
  }
  return list.sort((a, b) => Date.parse(b.bannedUntil) - Date.parse(a.bannedUntil));
}

function isTurnstileConfiguredAndActive(): boolean {
  const secret = (process.env.TURNSTILE_SECRET_KEY || '').trim();
  const cfg = storeState.securityShield;
  return Boolean(cfg?.enabled && cfg.turnstileEnabled && cfg.turnstileSiteKey.trim() && secret);
}

function getPublicSecurityShieldSummary() {
  const cfg = storeState.securityShield;
  return {
    enabled: Boolean(cfg?.enabled),
    underAttackMode: Boolean(cfg?.enabled && cfg.underAttackMode),
    wafEnabled: Boolean(cfg?.enabled && cfg.wafEnabled),
    turnstileRequired: isTurnstileConfiguredAndActive(),
    turnstileSiteKey: isTurnstileConfiguredAndActive() ? cfg.turnstileSiteKey.trim() : '',
  };
}

function createRateLimiter(bucketPrefix: string, maxRequests: number, windowMs: number) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const ip = getClientIp(req);
    const bodyDeviceId = sanitizeId(req.body?.deviceId) || '';
    const key = `rkx_rl:${bucketPrefix}:${ip}:${bodyDeviceId}`;

    const distributed = await checkDistributedRateLimit(key, maxRequests, windowMs);
    if (distributed.usedDistributed) {
      res.setHeader('X-RateLimit-Limit', String(maxRequests));
      res.setHeader('X-RateLimit-Remaining', String(distributed.remaining));
      if (!distributed.allowed) {
        res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
        securityLog('WARN', 'RATE_LIMIT_TRIGGERED', { bucket: bucketPrefix, ip, path: req.path, mode: 'distributed' });
        res.status(429).json({
          error: 'Too many requests. Please wait before trying again.',
          code: 'RATE_LIMITED',
        });
        return;
      }
      next();
      return;
    }

    if (rateBuckets.size > 4000) {
      pruneRateMap(rateBuckets, windowMs);
    }
    const now = Date.now();
    const history = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    const remaining = Math.max(0, maxRequests - history.length - 1);
    res.setHeader('X-RateLimit-Limit', String(maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(history.length >= maxRequests ? 0 : remaining));

    if (history.length >= maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
      securityLog('WARN', 'RATE_LIMIT_TRIGGERED', { bucket: bucketPrefix, ip, path: req.path, mode: 'memory' });
      res.status(429).json({
        error: 'Too many requests. Please wait before trying again.',
        code: 'RATE_LIMITED',
      });
      return;
    }
    history.push(now);
    rateBuckets.set(key, history);
    next();
  };
}

function checkActivationAbuseLockout(ip: string, deviceId: string): boolean {
  const windowMs = 10 * 60_000;
  const now = Date.now();
  const key = `fail_act:${ip}:${deviceId}`;
  const history = (failedActivationBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
  failedActivationBuckets.set(key, history);
  return history.length >= 8;
}

function recordFailedActivation(ip: string, deviceId: string) {
  if (failedActivationBuckets.size > 4000) {
    pruneRateMap(failedActivationBuckets, 10 * 60_000);
  }
  const key = `fail_act:${ip}:${deviceId}`;
  const now = Date.now();
  const history = (failedActivationBuckets.get(key) || []).filter((ts) => now - ts < 10 * 60_000);
  history.push(now);
  failedActivationBuckets.set(key, history);
}

// Anti-Bot Key Verification Guard (Bot UA detection, PoW token, Honeypot, Quarantine & Dwell Check)
const usedChallengeNonces = new Set<string>();
const botStrikeBuckets = new Map<string, number[]>();
const botQuarantineUntil = new Map<string, number>();

interface KeyChallengePayload {
  did: string;
  ip: string;
  nonce: string;
  iat: number;
  exp: number;
}

const BOT_UA_REGEX =
  /(curl|wget|python|urllib|httpx|aiohttp|requests\/|node-fetch|undici|axios|go-http-client|headlesschrome|puppeteer|playwright|selenium|webdriver|phantomjs|telegrambot|discordbot|postmanruntime|insomnia|httpie|bypasser|bypass\.city|adlinkbypass|linkvertise-bypass)/i;

function detectAutomatedClient(req: Request): { isBot: boolean; reason: string } {
  const ua = (req.get('user-agent') || '').trim();
  if (!ua || ua.length < 8) {
    return { isBot: true, reason: 'MISSING_OR_INVALID_USER_AGENT' };
  }
  if (BOT_UA_REGEX.test(ua)) {
    return { isBot: true, reason: 'AUTOMATED_BOT_USER_AGENT' };
  }
  return { isBot: false, reason: '' };
}

function isBotQuarantined(ip: string, deviceId: string): boolean {
  const now = Date.now();
  const didLower = deviceId.trim().toLowerCase();
  for (const k of [`ip:${ip}`, `did:${deviceId}`, `did:${didLower}`]) {
    const until = botQuarantineUntil.get(k);
    if (until) {
      if (now < until) return true;
      botQuarantineUntil.delete(k);
    }
  }
  return false;
}

function clearDeviceSecurityLocks(deviceId: string, ip?: string) {
  const trimmed = deviceId.trim();
  const lower = trimmed.toLowerCase();
  for (const k of [`did:${trimmed}`, `did:${lower}`]) {
    botQuarantineUntil.delete(k);
    botStrikeBuckets.delete(k);
  }
  for (const key of Array.from(failedActivationBuckets.keys())) {
    if (key.toLowerCase().endsWith(`:${lower}`)) {
      failedActivationBuckets.delete(key);
    }
  }
  if (ip) {
    botQuarantineUntil.delete(`ip:${ip}`);
    botStrikeBuckets.delete(`ip:${ip}`);
  }
}

async function recordBotBlock(ip: string, deviceId: string, reason: string, targetId: string, countStrike = true) {
  securityLog('WARN', 'BOT_VERIFICATION_BLOCKED', { ip, deviceId, reason, targetId });
  const now = Date.now();
  if (botStrikeBuckets.size > 4000) {
    pruneRateMap(botStrikeBuckets, 15 * 60_000);
  }
  if (countStrike) {
    const didLower = deviceId.trim().toLowerCase();
    if (didLower) {
      const k = `did:${didLower}`;
      const strikes = (botStrikeBuckets.get(k) || []).filter((ts) => now - ts < 10 * 60_000);
      strikes.push(now);
      botStrikeBuckets.set(k, strikes);
      if (strikes.length >= 6) {
        botQuarantineUntil.set(k, now + 5 * 60_000);
      }
    }
    if (ip) {
      const k = `ip:${ip}`;
      const strikes = (botStrikeBuckets.get(k) || []).filter((ts) => now - ts < 10 * 60_000);
      strikes.push(now);
      botStrikeBuckets.set(k, strikes);
      if (strikes.length >= 20) {
        botQuarantineUntil.set(k, now + 5 * 60_000);
      }
    }
  }
  await withTransaction((draft) => {
    draft.blockedBotAttempts = (draft.blockedBotAttempts || 0) + 1;
    addAuditLog(
      draft,
      'BOT_BLOCKED',
      deviceId || ip,
      targetId || 'bot_guard',
      `Blocked automated verification (${reason}) from IP ${ip}`
    );
  }).catch(() => undefined);
}

async function verifyKeyBotGuard(
  req: Request,
  deviceId: string,
  challengeTokenRaw: unknown,
  challengeNonceRaw: unknown,
  botTrapRaw: unknown
): Promise<{ ok: true } | { ok: false; status: number; code: string; error: string }> {
  const ip = getClientIp(req);
  const trap = typeof botTrapRaw === 'string' ? botTrapRaw.trim() : '';
  if (trap) {
    await recordBotBlock(ip, deviceId, 'HONEYPOT_FILLED', 'key_guard', true);
    return {
      ok: false,
      status: 403,
      code: 'BOT_BLOCKED',
      error: 'Automated bot submission detected and blocked.',
    };
  }

  if (storeState.keySettings.botProtectionEnabled === false) {
    return { ok: true };
  }

  if (isBotQuarantined(ip, deviceId)) {
    return {
      ok: false,
      status: 403,
      code: 'BOT_QUARANTINED',
      error: 'Too many security retries. Please wait 5 minutes and try again.',
    };
  }

  const uaCheck = detectAutomatedClient(req);
  if (uaCheck.isBot) {
    await recordBotBlock(ip, deviceId, uaCheck.reason, 'key_guard', true);
    return {
      ok: false,
      status: 403,
      code: 'BOT_BLOCKED',
      error: 'Automated scripts & bots are blocked. Please verify from a real browser.',
    };
  }

  const challengeToken = typeof challengeTokenRaw === 'string' ? challengeTokenRaw.trim() : '';
  const challengeNonce = typeof challengeNonceRaw === 'string' ? challengeNonceRaw.trim() : '';
  if (!challengeToken || !challengeNonce || challengeNonce.length > 64) {
    await recordBotBlock(ip, deviceId, 'MISSING_POW_CHALLENGE', 'key_guard', false);
    return {
      ok: false,
      status: 403,
      code: 'BOT_CHALLENGE_REQUIRED',
      error: 'Browser security check is required. Please tap Verify again.',
    };
  }

  const payload = verifySignedPayload<KeyChallengePayload>(challengeToken);
  if (!payload || !sameId(payload.did, deviceId) || Date.now() > payload.exp) {
    return {
      ok: false,
      status: 403,
      code: 'BOT_CHALLENGE_EXPIRED',
      error: 'Security check timed out. Please tap Verify once more.',
    };
  }

  if (usedChallengeNonces.has(payload.nonce)) {
    return {
      ok: false,
      status: 403,
      code: 'BOT_CHALLENGE_REUSED',
      error: 'Verification check already used. Please tap Verify once more.',
    };
  }

  const digest = crypto.createHash('sha256').update(`${challengeToken}:${challengeNonce}`).digest('hex');
  if (!digest.startsWith('000')) {
    await recordBotBlock(ip, deviceId, 'INVALID_POW_PROOF', 'key_guard', true);
    return {
      ok: false,
      status: 403,
      code: 'BOT_POW_INVALID',
      error: 'Browser verification check failed. Please retry from a real browser.',
    };
  }

  usedChallengeNonces.add(payload.nonce);
  if (usedChallengeNonces.size > 5000) {
    const oldest = usedChallengeNonces.values().next().value;
    if (oldest) usedChallengeNonces.delete(oldest);
  }

  return { ok: true };
}

// Firebase App Check Verification Middleware (APP_CHECK_MODE: off | monitor | enforce)
async function verifyAppCheckMiddleware(req: Request, res: Response, next: NextFunction) {
  const modeRaw = (process.env.APP_CHECK_MODE || 'monitor').trim().toLowerCase();
  const mode = modeRaw === 'enforce' || modeRaw === 'off' ? modeRaw : 'monitor';
  if (mode === 'off') {
    next();
    return;
  }

  const appCheckToken =
    (typeof req.headers['x-firebase-appcheck'] === 'string' && req.headers['x-firebase-appcheck'].trim()) || '';

  if (!appCheckToken) {
    if (mode === 'enforce') {
      securityLog('WARN', 'APP_CHECK_MISSING_BLOCKED', { ip: getClientIp(req), path: req.path });
      res.status(401).json({ error: 'App verification required.', code: 'APP_CHECK_REQUIRED' });
      return;
    }
    next();
    return;
  }

  if (!firebaseAdminApp) {
    if (mode === 'enforce') {
      res.status(503).json({ error: 'App verification unavailable on server.' });
      return;
    }
    next();
    return;
  }

  try {
    await getAppCheck(firebaseAdminApp).verifyToken(appCheckToken);
    next();
  } catch {
    securityLog('WARN', 'APP_CHECK_INVALID', { ip: getClientIp(req), path: req.path, mode });
    if (mode === 'enforce') {
      res.status(401).json({ error: 'Invalid App Check token.', code: 'APP_CHECK_INVALID' });
      return;
    }
    next();
  }
}

interface AuthenticatedAdminRequest extends Request {
  adminUser?: {
    uid: string;
    email: string;
    hasCustomClaim: boolean;
  };
}

async function requireAdmin(req: AuthenticatedAdminRequest, res: Response, next: NextFunction) {
  const ip = getClientIp(req);
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    securityLog('WARN', 'ADMIN_AUTH_MISSING', { ip, path: req.path });
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (!firebaseProjectId || !firebaseAdminApp) {
    res.status(503).json({ error: 'Authentication service is not configured.' });
    return;
  }
  try {
    const decoded = await getAuth(firebaseAdminApp).verifyIdToken(idToken);
    const email = (decoded.email || '').toLowerCase();
    const hasCustomClaim = decoded.admin === true || decoded.role === 'admin' || decoded.role === 'super_admin';
    const isBootstrapAdmin = decoded.email_verified === true && BOOTSTRAP_ADMIN_EMAILS.has(email);
    const memberByUid = storeState.adminMembers[decoded.uid];
    const memberByEmail = email
      ? Object.values(storeState.adminMembers).find((m) => m.email.toLowerCase() === email)
      : undefined;
    const isTeamAdmin = decoded.email_verified === true && Boolean(memberByUid || memberByEmail);

    if (!decoded.email_verified || (!hasCustomClaim && !isBootstrapAdmin && !isTeamAdmin)) {
      securityLog('WARN', 'ADMIN_FORBIDDEN', { ip, path: req.path, uid: decoded.uid, email });
      res.status(403).json({
        error: `Forbidden: account ${email || decoded.uid} is not authorized as an administrator.`,
      });
      return;
    }

    req.adminUser = {
      uid: decoded.uid,
      email,
      hasCustomClaim: Boolean(hasCustomClaim || isBootstrapAdmin || isTeamAdmin),
    };
    next();
  } catch {
    securityLog('WARN', 'ADMIN_TOKEN_INVALID', { ip, path: req.path });
    res.status(401).json({ error: 'Invalid or expired authentication token.' });
  }
}

// ---------------------------------------------------------------------------
// AroLinks Existing API Integration Helper (No Fake/Mock Endpoints)
// ---------------------------------------------------------------------------

interface AroLinksIntegrationStatus {
  arolinksApiConfigured: boolean;
  callbackSecretConfigured: boolean;
  completionVerificationMode: 'hmac_callback' | 'signed_redirect_token';
  missingCapabilities: string[];
  arolinksSource: 'env' | 'disk' | 'none';
  signingKeySource: 'env' | 'disk' | 'memory';
  hasEnvUrl: boolean;
  hasEnvToken: boolean;
  hasEnvSigningSecret: boolean;
  tokenDecryptFailed: boolean;
}

function getEffectiveAroLinksCredentials() {
  const envUrl = normalizeAroLinksUrl(process.env.AROLINKS_API_BASE_URL || '');
  const envToken = normalizeAroLinksSecret(process.env.AROLINKS_API_TOKEN || '');
  const diskUrl = normalizeAroLinksUrl(storeState.arolinksConfig?.apiUrl || '');
  const diskToken = normalizeAroLinksSecret(storeState.arolinksConfig?.apiToken || '');
  const apiUrl = envUrl || diskUrl;
  const apiToken = envToken || diskToken;
  const source: 'env' | 'disk' | 'none' =
    envUrl && envToken ? 'env' : apiUrl && apiToken ? 'disk' : 'none';
  return {
    apiUrl,
    apiToken,
    source,
    hasEnvUrl: Boolean(envUrl),
    hasEnvToken: Boolean(envToken),
  };
}

function getAroLinksIntegrationStatus(): AroLinksIntegrationStatus {
  const { apiUrl, apiToken, source, hasEnvUrl, hasEnvToken } = getEffectiveAroLinksCredentials();
  const callbackSecret = (process.env.AROLINKS_CALLBACK_SECRET || '').trim();

  const arolinksApiConfigured = Boolean(apiUrl && apiToken && isSafeExternalUrl(apiUrl, true));
  const callbackSecretConfigured = Boolean(callbackSecret);

  const missingCapabilities: string[] = [];
  if (!apiUrl) missingCapabilities.push('AroLinks API URL is not set in Admin Panel or Environment Secrets');
  else if (!isSafeExternalUrl(apiUrl, true)) missingCapabilities.push('AroLinks API URL must be a valid public HTTPS URL');
  if (!apiToken) missingCapabilities.push('AroLinks API Token is not set in Admin Panel or Environment Secrets');
  if (arolinksTokenDecryptFailed && !apiToken) {
    missingCapabilities.push('Previous encrypted token could not be decrypted after restart — restore from Cloud Vault or set Environment Secrets');
  }

  return {
    arolinksApiConfigured,
    callbackSecretConfigured,
    completionVerificationMode: callbackSecretConfigured ? 'hmac_callback' : 'signed_redirect_token',
    missingCapabilities,
    arolinksSource: source,
    signingKeySource: SIGNING_KEY_STATE.source,
    hasEnvUrl,
    hasEnvToken,
    hasEnvSigningSecret: SIGNING_KEY_STATE.source === 'env',
    tokenDecryptFailed: arolinksTokenDecryptFailed,
  };
}

async function generateAroLinksShortUrl(params: {
  destinationUrl: string;
  alias?: string;
  apiOptions?: string;
}): Promise<{ ok: true; shortUrl: string } | { ok: false; error: string }> {
  const { apiUrl: rawBase, apiToken: token } = getEffectiveAroLinksCredentials();
  const baseUrl = rawBase.replace(/\/+$/, '');
  const endpointPath = (process.env.AROLINKS_API_ENDPOINT || '').trim();
  const explicitAuthMode = (process.env.AROLINKS_AUTH_MODE || '').trim().toLowerCase();
  const authHeader = (process.env.AROLINKS_AUTH_HEADER || 'Authorization').trim();

  if (!baseUrl || !token) {
    return {
      ok: false,
      error: 'AroLinks API URL and Token must be configured in the Admin Panel or server environment.',
    };
  }

  const targetEndpoint = endpointPath
    ? endpointPath.startsWith('http')
      ? endpointPath
      : `${baseUrl}/${endpointPath.replace(/^\/+/, '')}`
    : baseUrl;

  const endpointCheck = await validateOutboundDestination(targetEndpoint);
  if (!endpointCheck.ok) {
    securityLog('WARN', 'SSRF_BLOCKED_OUTBOUND', { reason: endpointCheck.reason });
    return { ok: false, error: 'Configured AroLinks API URL failed security validation.' };
  }

  const extractShortUrl = (json: Record<string, unknown> | null): string | null => {
    if (!json) return null;
    const nestedData =
      json.data && typeof json.data === 'object' ? (json.data as Record<string, unknown>) : null;
    const rawCandidate =
      (typeof json.shortenedUrl === 'string' && json.shortenedUrl) ||
      (typeof json.shortUrl === 'string' && json.shortUrl) ||
      (typeof json.short_url === 'string' && json.short_url) ||
      (typeof json.shortlink === 'string' && json.shortlink) ||
      (typeof json.short === 'string' && json.short) ||
      (typeof json.link === 'string' && json.link) ||
      (typeof json.url === 'string' && json.url) ||
      (nestedData && typeof nestedData.shortenedUrl === 'string' && nestedData.shortenedUrl) ||
      (nestedData && typeof nestedData.shortUrl === 'string' && nestedData.shortUrl) ||
      (nestedData && typeof nestedData.short_url === 'string' && nestedData.short_url) ||
      (nestedData && typeof nestedData.short === 'string' && nestedData.short) ||
      (nestedData && typeof nestedData.link === 'string' && nestedData.link) ||
      (nestedData && typeof nestedData.url === 'string' && nestedData.url) ||
      null;
    if (!rawCandidate) return null;
    const trimmed = rawCandidate.trim();
    const resolved = trimmed.startsWith('/') ? new URL(trimmed, targetEndpoint).toString() : trimmed;
    return isSafeExternalUrl(resolved, true) ? resolved : null;
  };

  const tryGetQueryApi = async () => {
    const urlObj = new URL(targetEndpoint);
    urlObj.searchParams.set('api', token);
    urlObj.searchParams.set('url', params.destinationUrl);
    if (params.alias) {
      urlObj.searchParams.set('alias', params.alias);
    } else {
      urlObj.searchParams.delete('alias');
    }
    const res = await fetch(urlObj.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
    const text = await res.text();
    let json: Record<string, unknown> | null = null;
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return { res, json: null, text };
    }
    return { res, json, text };
  };

  const tryPostApi = async () => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (explicitAuthMode === 'header') {
      headers[authHeader] = token;
    } else {
      headers[authHeader] = `Bearer ${token}`;
    }
    const res = await fetch(targetEndpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        url: params.destinationUrl,
        api: token,
        ...(params.alias ? { alias: params.alias } : {}),
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
    const text = await res.text();
    let json: Record<string, unknown> | null = null;
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return { res, json: null, text };
    }
    return { res, json, text };
  };

  try {
    let attempt =
      explicitAuthMode === 'bearer' || explicitAuthMode === 'header'
        ? await tryPostApi()
        : await tryGetQueryApi();

    if (
      !explicitAuthMode &&
      (!attempt.res.ok || !extractShortUrl(attempt.json)) &&
      (attempt.res.status === 404 || attempt.res.status === 405)
    ) {
      attempt = await tryPostApi();
    }

    if (!attempt.json) {
      return {
        ok: false,
        error: `AroLinks API returned non-JSON response (HTTP ${attempt.res.status}).`,
      };
    }

    if (!attempt.res.ok) {
      return { ok: false, error: `AroLinks API returned HTTP ${attempt.res.status}.` };
    }

    const shortUrlCandidate = extractShortUrl(attempt.json);
    if (!shortUrlCandidate) {
      return {
        ok: false,
        error: 'AroLinks API response did not include a valid HTTPS shortened URL.',
      };
    }

    return { ok: true, shortUrl: shortUrlCandidate };
  } catch {
    return {
      ok: false,
      error: 'Failed to reach AroLinks service.',
    };
  }
}

function generateKeyCode(): string {
  const seg1 = crypto.randomBytes(3).toString('hex').toUpperCase();
  const seg2 = crypto.randomBytes(3).toString('hex').toUpperCase();
  const seg3 = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `RKX-${seg1}-${seg2}-${seg3}`;
}

function addAuditLog(draft: ServerStore, action: string, actor: string, targetId: string, detail: string) {
  draft.auditLogs.unshift({
    id: `log_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
    action,
    actor,
    targetId,
    detail: detail.slice(0, 500),
    createdAt: new Date().toISOString(),
  });
  if (draft.auditLogs.length > 500) {
    draft.auditLogs = draft.auditLogs.slice(0, 500);
  }
}

function getDeviceActivationStatus(store: ServerStore, deviceId: string) {
  const blocked = findBlockedDeviceRecord(store.blockedDevices, deviceId);
  if (blocked) {
    return {
      activated: false as const,
      blocked: true as const,
      blockReason: blocked.reason || 'Blocked by administrator',
      activation: null,
    };
  }
  const now = Date.now();
  const activeRecords = store.activations.filter((act) => {
    if (!sameId(act.deviceId, deviceId)) return false;
    if (act.status !== 'active') return false;
    if (act.expiresAt && new Date(act.expiresAt).getTime() <= now) return false;
    return true;
  });

  if (activeRecords.length === 0) {
    return { activated: false as const, blocked: false as const, activation: null };
  }
  const latest = activeRecords[0];
  const token = signPayload({
    did: deviceId,
    type: latest.accessType,
    exp: latest.expiresAt ? new Date(latest.expiresAt).getTime() : now + 3650 * 86400000,
  });
  const maskedKey =
    typeof latest.keyCode === 'string' && latest.keyCode.length > 6
      ? `${latest.keyCode.slice(0, 4)}****-${latest.keyCode.slice(-4)}`
      : null;
  return {
    activated: true as const,
    blocked: false as const,
    activation: {
      accessType: latest.accessType,
      keyCode: maskedKey,
      activatedAt: latest.activatedAt,
      expiresAt: latest.expiresAt,
      token: token || '',
    },
  };
}

function getPublicBaseUrl(req: Request): string {
  const configuredAppUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configuredAppUrl && isSafeExternalUrl(configuredAppUrl, IS_PRODUCTION)) {
    return configuredAppUrl;
  }
  const rawHost = (req.get('host') || '').trim();
  const validHost = /^[a-zA-Z0-9.-]+(:[0-9]{1,5})?$/.test(rawHost) ? rawHost : '';
  const proto = IS_PRODUCTION ? 'https' : req.protocol === 'https' ? 'https' : 'http';
  if (validHost) {
    return `${proto}://${validHost}`;
  }
  return `http://localhost:${PORT}`;
}

function computeAllowedOrigins(): Set<string> {
  const set = new Set<string>([
    'https://raavankingx-mockhub.ai.studio',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ]);
  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (appUrl && isSafeExternalUrl(appUrl, false)) {
    try {
      set.add(new URL(appUrl).origin);
    } catch {
      // ignore invalid APP_URL
    }
  }
  const extra = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const item of extra) {
    try {
      set.add(new URL(item).origin);
    } catch {
      // ignore invalid origin
    }
  }
  return set;
}

// ---------------------------------------------------------------------------
// Express App & API Routes
// ---------------------------------------------------------------------------

export async function createApp() {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true, mode: 0o700 });
  }
  if (!fs.existsSync(AUDIO_DIR)) {
    fs.mkdirSync(AUDIO_DIR, { recursive: true, mode: 0o700 });
  }
  // Re-persist store on startup so plaintext secrets are encrypted/migrated when KEY_SIGNING_SECRET or env token is configured
  try {
    persistStore(storeState);
  } catch {
    securityLog('WARN', 'STORE_MIGRATION_SKIPPED', { message: 'Could not migrate store file permissions/encryption' });
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  const allowedOrigins = computeAllowedOrigins();
  const frameAncestorsDirective = (process.env.ALLOWED_FRAME_ANCESTORS || "'self'").trim() || "'self'";

  // HTTPS redirect & Security Headers Middleware
  app.use((req, res, next) => {
    const xfProto = req.headers['x-forwarded-proto']?.toString().split(',')[0]?.trim().toLowerCase();
    const hostHeader = req.get('host') || '';
    const isLocalHost =
      hostHeader.startsWith('localhost') || hostHeader.startsWith('127.0.0.1') || hostHeader.startsWith('0.0.0.0');

    if (IS_PRODUCTION && xfProto === 'http' && !isLocalHost && req.path !== '/api/health') {
      const targetUrl = getPublicBaseUrl(req) + req.originalUrl;
      res.redirect(301, targetUrl);
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=(), payment=(), usb=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    if (req.path.startsWith('/api/media/') || req.path.startsWith('/api/audio/')) {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    } else if (req.path.startsWith('/api/')) {
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    }
    if (IS_PRODUCTION || req.secure || xfProto === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (frameAncestorsDirective === "'self'") {
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    }

    const adsScriptHosts =
      'https://pagead2.googlesyndication.com https://*.googlesyndication.com https://partner.googleadservices.com https://www.googletagservices.com https://ep1.adtrafficquality.google https://ep2.adtrafficquality.google https://*.adtrafficquality.google https://adservice.google.com https://www.googletagmanager.com https://www.google-analytics.com https://*.doubleclick.net';
    const turnstileHosts = 'https://challenges.cloudflare.com';
    const scriptSrc = `'self' 'unsafe-inline' https://www.google.com https://www.gstatic.com https://apis.google.com ${turnstileHosts} ${adsScriptHosts}`;

    const csp = [
      "default-src 'self'",
      `script-src ${scriptSrc}`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https:",
      "media-src 'self' blob: data: https:",
      `connect-src 'self' ${turnstileHosts} https://competishun.com https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firebaseappcheck.googleapis.com https://content-firebaseappcheck.googleapis.com https://www.google.com https://pagead2.googlesyndication.com https://*.googlesyndication.com https://*.doubleclick.net https://googleads.g.doubleclick.net https://ep1.adtrafficquality.google https://ep2.adtrafficquality.google https://*.adtrafficquality.google https://*.google-analytics.com https://*.analytics.google.com https://csi.gstatic.com`,
      `frame-src 'self' ${turnstileHosts} https://competishun.com https://docs.google.com https://www.youtube-nocookie.com https://*.firebaseapp.com https://accounts.google.com https://www.google.com https://recaptcha.google.com https://googleads.g.doubleclick.net https://*.doubleclick.net https://tpc.googlesyndication.com https://pagead2.googlesyndication.com https://*.googlesyndication.com https://ep1.adtrafficquality.google https://ep2.adtrafficquality.google https://*.adtrafficquality.google`,
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      `frame-ancestors ${frameAncestorsDirective}`,
    ].join('; ');
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('X-RKX-Shield', storeState.securityShield?.enabled ? (storeState.securityShield.underAttackMode ? 'under-attack' : 'active') : 'off');
    if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
      res.setHeader('X-Robots-Tag', 'noindex, noarchive, nosnippet, noimageindex');
    }
    next();
  });

  const allowedHostnames = getAllowedHostnames(allowedOrigins);

  // Global Cloudflare-Style Edge Shield, Anti-Proxy, WAF, Bad Bot Guard & Surge Auto-Ban Middleware
  app.use((req, res, next) => {
    const reqPath = req.path || '/';
    // Block proxy/tunnel HTTP methods globally
    if (req.method === 'TRACE' || req.method === 'TRACK' || req.method === 'CONNECT' || req.method === 'PROPFIND') {
      shieldStats.totalProxyBlocked += 1;
      recordShieldEvent(getClientIp(req), 'PROXY', `Blocked HTTP method ${req.method}`, reqPath, 3, storeState.securityShield?.autoBanMinutes || 15);
      res.status(405).json({ error: 'Method blocked by security shield.', code: 'PROXY_BLOCKED' });
      return;
    }

    // Never block health checks, ads.txt, or robots.txt
    if (reqPath === '/api/health' || reqPath === '/ads.txt' || reqPath === '/robots.txt') {
      next();
      return;
    }

    const shield = storeState.securityShield;
    if (!shield || !shield.enabled) {
      next();
      return;
    }

    const ip = getClientIp(req);
    const ua = (req.get('user-agent') || '').trim();
    const isAdminRoute = reqPath.startsWith('/api/admin');
    shieldStats.totalRequestsInspected += 1;

    // 0. Anti-Proxy / Anti-Mirror Guard (blocks unauthorized Host, Cloudflare Workers, MITM/proxy headers, smuggling, cross-site Sec-Fetch-Site, Origin & hotlinking)
    if (shield.antiProxyEnabled !== false) {
      const reqHostname = normalizeHostname(req.get('host') || '');

      // Block reverse-proxy clones that rewrite Host to an unknown domain (e.g. proxy_set_header Host evil.com)
      if (!isAllowedRequestHost(reqHostname, allowedHostnames)) {
        shieldStats.totalProxyBlocked += 1;
        recordShieldEvent(ip, 'PROXY', `Blocked unauthorized Host header (${reqHostname || 'empty'})`, reqPath, 3, shield.autoBanMinutes);
        res.status(403).json({ error: 'Unauthorized proxy or mirror domain blocked.', code: 'PROXY_BLOCKED' });
        return;
      }

      // Block reverse-proxy path rewrite, Cloudflare Worker mirror, MITM & smuggling headers
      const blockedSmugglingHeaders = [
        'x-original-url',
        'x-rewrite-url',
        'x-original-uri',
        'x-rewrite-uri',
        'x-envoy-original-path',
        'x-forwarded-prefix',
        'x-forwarded-server',
        'x-original-forwarded-for',
        'x-real-host',
        'x-custom-host',
        'x-http-method-override',
        'x-method-override',
        'x-proxy-id',
        'x-proxy-user',
        'proxy-connection',
        'proxy-authorization',
        'cf-worker',
      ] as const;
      for (const hName of blockedSmugglingHeaders) {
        if (req.headers[hName]) {
          shieldStats.totalProxyBlocked += 1;
          recordShieldEvent(ip, 'PROXY', `Blocked proxy/mirror header (${hName})`, reqPath, 3, shield.autoBanMinutes);
          res.status(403).json({ error: 'Proxy or worker header blocked.', code: 'PROXY_BLOCKED' });
          return;
        }
      }

      // Block known web-proxy / MITM interceptors in Via header
      const viaHdr = typeof req.headers.via === 'string' ? req.headers.via.trim() : '';
      if (viaHdr && SHIELD_PROXY_VIA_REGEX.test(viaHdr)) {
        shieldStats.totalProxyBlocked += 1;
        recordShieldEvent(ip, 'PROXY', `Blocked anonymizing/MITM Via proxy (${viaHdr.slice(0, 40)})`, reqPath, 3, shield.autoBanMinutes);
        res.status(403).json({ error: 'Anonymizing proxy or interceptor blocked.', code: 'PROXY_BLOCKED' });
        return;
      }

      // Block suspicious multi-hop proxy relay chains (more than 5 X-Forwarded-For hops on non-loopback)
      const xffHdr = typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'] : '';
      if (!isLocalLoopbackIp(ip) && xffHdr) {
        const hopCount = xffHdr.split(',').map((s) => s.trim()).filter(Boolean).length;
        if (hopCount > 5) {
          shieldStats.totalProxyBlocked += 1;
          recordShieldEvent(ip, 'PROXY', `Blocked deep proxy relay chain (${hopCount} hops)`, reqPath, 2, shield.autoBanMinutes);
          res.status(403).json({ error: 'Multi-hop proxy relay blocked.', code: 'PROXY_BLOCKED' });
          return;
        }
      }

      // Block mismatched reverse-proxy host forwarding (e.g. fake-clone.com proxying our site)
      for (const hdr of ['x-forwarded-host', 'x-original-host', 'x-host'] as const) {
        const rawVal = req.headers[hdr];
        if (typeof rawVal === 'string' && rawVal.trim()) {
          const fwdHost = normalizeHostname(rawVal);
          if (fwdHost && fwdHost !== reqHostname && !allowedHostnames.has(fwdHost)) {
            shieldStats.totalProxyBlocked += 1;
            recordShieldEvent(ip, 'PROXY', `Blocked reverse-proxy host mismatch (${hdr}: ${fwdHost})`, reqPath, 3, shield.autoBanMinutes);
            res.status(403).json({ error: 'Unauthorized reverse-proxy access blocked.', code: 'PROXY_BLOCKED' });
            return;
          }
        }
      }

      // Block RFC 7239 Forwarded: host=... mismatching our host
      const forwardedHdr = typeof req.headers.forwarded === 'string' ? req.headers.forwarded : '';
      if (forwardedHdr) {
        const hostMatch = /host="?([^;,"\s]+)"?/i.exec(forwardedHdr);
        if (hostMatch?.[1]) {
          const fwdHost = normalizeHostname(hostMatch[1]);
          if (fwdHost && fwdHost !== reqHostname && !allowedHostnames.has(fwdHost)) {
            shieldStats.totalProxyBlocked += 1;
            recordShieldEvent(ip, 'PROXY', `Blocked Forwarded host proxy (${fwdHost})`, reqPath, 3, shield.autoBanMinutes);
            res.status(403).json({ error: 'Unauthorized proxy forwarding blocked.', code: 'PROXY_BLOCKED' });
            return;
          }
        }
      }

      // Protected API & media paths for cross-site / hotlink / referer checks
      const isProtectedApiPath =
        reqPath.startsWith('/api/portal/') ||
        reqPath.startsWith('/api/keys/') ||
        reqPath.startsWith('/api/key-sessions/') ||
        reqPath.startsWith('/api/ncert/') ||
        reqPath.startsWith('/api/rkx-books/') ||
        reqPath.startsWith('/api/admin/') ||
        reqPath.startsWith('/api/public/');
      const isProtectedMediaPath =
        reqPath.startsWith('/api/media/') ||
        reqPath.startsWith('/api/audio/') ||
        reqPath.startsWith('/uploads/');

      // Block browser cross-site API & media requests even when Referer/Origin are stripped
      const secFetchSite = (req.get('sec-fetch-site') || '').trim().toLowerCase();
      if (secFetchSite === 'cross-site' && (isProtectedApiPath || isProtectedMediaPath)) {
        shieldStats.totalProxyBlocked += 1;
        recordShieldEvent(ip, 'PROXY', `Blocked cross-site Sec-Fetch-Site request`, reqPath, 2, shield.autoBanMinutes);
        res.status(403).json({ error: 'Cross-site proxy or hotlink request blocked.', code: 'PROXY_BLOCKED' });
        return;
      }

      // Block unauthorized third-party Origin on protected APIs & media (prevents CORS-proxy & media hotlink theft)
      const originHdr = (req.get('origin') || '').trim();
      if ((isProtectedApiPath || isProtectedMediaPath) && originHdr && originHdr !== 'null') {
        try {
          const origHost = normalizeHostname(new URL(originHdr).host);
          if (origHost && origHost !== reqHostname && !allowedHostnames.has(origHost)) {
            shieldStats.totalProxyBlocked += 1;
            recordShieldEvent(ip, 'PROXY', `Blocked unauthorized Origin (${origHost})`, reqPath, 2, shield.autoBanMinutes);
            res.status(403).json({ error: 'Unauthorized cross-origin proxy blocked.', code: 'PROXY_BLOCKED' });
            return;
          }
        } catch {
          shieldStats.totalProxyBlocked += 1;
          recordShieldEvent(ip, 'PROXY', 'Blocked malformed Origin header', reqPath, 2, shield.autoBanMinutes);
          res.status(403).json({ error: 'Invalid origin header blocked.', code: 'PROXY_BLOCKED' });
          return;
        }
      } else if ((isProtectedApiPath || isProtectedMediaPath) && originHdr === 'null') {
        shieldStats.totalProxyBlocked += 1;
        recordShieldEvent(ip, 'PROXY', 'Blocked sandboxed null Origin proxy attempt', reqPath, 2, shield.autoBanMinutes);
        res.status(403).json({ error: 'Sandboxed proxy request blocked.', code: 'PROXY_BLOCKED' });
        return;
      }

      // Block unauthorized third-party Referer scraping / hotlinking on protected APIs & media
      const referer = (req.get('referer') || '').trim();
      if ((isProtectedApiPath || isProtectedMediaPath) && referer) {
        try {
          const refHost = normalizeHostname(new URL(referer).host);
          if (refHost && refHost !== reqHostname && !allowedHostnames.has(refHost)) {
            shieldStats.totalProxyBlocked += 1;
            recordShieldEvent(ip, 'PROXY', `Blocked third-party proxy/hotlink referer (${refHost})`, reqPath, 2, shield.autoBanMinutes);
            res.status(403).json({ error: 'External site proxying or hotlinking blocked.', code: 'PROXY_BLOCKED' });
            return;
          }
        } catch {
          // ignore malformed referer
        }
      }
    }

    // Bypass heavy WAF/bot checks on static public assets & media (after anti-proxy checks above)
    if (
      reqPath.startsWith('/assets/') ||
      reqPath.startsWith('/favicon') ||
      reqPath.startsWith('/api/media/') ||
      reqPath.startsWith('/api/audio/')
    ) {
      next();
      return;
    }

    // 1. Optional Cloudflare Origin Lock (requires CLOUDFLARE_ORIGIN_SECRET env var + X-Origin-Verify header)
    if (
      shield.originLockEnabled &&
      Boolean((process.env.CLOUDFLARE_ORIGIN_SECRET || '').trim()) &&
      !isLocalLoopbackIp(ip) &&
      reqPath.startsWith('/api/')
    ) {
      if (!hasValidOriginVerifySecret(req)) {
        shieldStats.totalOriginBlocked += 1;
        recordShieldEvent(ip, 'ORIGIN_LOCK', 'Direct origin bypass blocked (missing X-Origin-Verify)', reqPath, 2, shield.autoBanMinutes);
        res.status(403).json({ error: 'Direct origin access blocked by edge shield.', code: 'ORIGIN_LOCKED' });
        return;
      }
    }

    // 2. Active Auto-Ban Check (never lock out signed-in admin recovery endpoints on loopback)
    const ban = shieldBannedIps.get(ip);
    if (ban && !isLocalLoopbackIp(ip)) {
      if (Date.now() < ban.bannedUntil) {
        const retrySec = Math.max(10, Math.ceil((ban.bannedUntil - Date.now()) / 1000));
        res.setHeader('Retry-After', String(retrySec));
        res.status(403).json({
          error: 'Your IP is temporarily blocked due to suspicious activity. Please try again later.',
          code: 'SHIELD_IP_BANNED',
        });
        return;
      }
      shieldBannedIps.delete(ip);
    }

    // 3. Allow legitimate search & AdSense crawlers on non-admin routes when enabled
    const isSearchBot = Boolean(shield.allowSearchBots && SHIELD_SEARCH_BOT_REGEX.test(ua));
    if (isSearchBot && !isAdminRoute && !reqPath.startsWith('/api/')) {
      next();
      return;
    }

    // 4. WAF Exploit Path & Query Injection Filter (inspects URL path + query only, never admin HTML upload body)
    if (shield.wafEnabled) {
      let decodedUrl = req.originalUrl || reqPath;
      try {
        decodedUrl = decodeURIComponent(decodedUrl);
      } catch {
        // Keep raw string if malformed percent-encoding (itself suspicious)
        if (/%[0-9a-fA-F]?$/.test(req.originalUrl || '')) {
          shieldStats.totalWafBlocked += 1;
          recordShieldEvent(ip, 'WAF', 'Malformed URL encoding probe', reqPath, 2, shield.autoBanMinutes);
          res.status(400).json({ error: 'Malformed request blocked by firewall.', code: 'WAF_BLOCKED' });
          return;
        }
      }

      if (SHIELD_EXPLOIT_PATH_REGEX.test(reqPath) || SHIELD_EXPLOIT_PATH_REGEX.test(decodedUrl)) {
        shieldStats.totalWafBlocked += 1;
        recordShieldEvent(ip, 'WAF', 'Blocked exploit / sensitive file probe', reqPath, 3, shield.autoBanMinutes);
        res.status(403).json({ error: 'Request blocked by security firewall.', code: 'WAF_BLOCKED' });
        return;
      }

      const queryPart = decodedUrl.includes('?') ? decodedUrl.slice(decodedUrl.indexOf('?') + 1) : '';
      if (queryPart && SHIELD_QUERY_ATTACK_REGEX.test(queryPart)) {
        shieldStats.totalWafBlocked += 1;
        recordShieldEvent(ip, 'WAF', 'Blocked SQLi/XSS query attack signature', reqPath, 3, shield.autoBanMinutes);
        res.status(403).json({ error: 'Suspicious query blocked by security firewall.', code: 'WAF_BLOCKED' });
        return;
      }
    }

    // 5. Known Vulnerability Scanner, Scraper, CLI & AI Bot UA Blocker
    if (shield.badBotBlockEnabled && ua && SHIELD_SCANNER_UA_REGEX.test(ua)) {
      shieldStats.totalBotBlocked += 1;
      recordShieldEvent(ip, 'BAD_BOT', `Blocked scanner/scraper UA: ${ua.slice(0, 40)}`, reqPath, 3, shield.autoBanMinutes);
      res.status(403).json({ error: 'Automated scraper or bot blocked by security shield.', code: 'BAD_BOT_BLOCKED' });
      return;
    }

    // 5b. Block empty User-Agent & direct JSON dumping on protected API routes (non-loopback only)
    const isProtectedJsonDataPath =
      reqPath.startsWith('/api/portal/') ||
      reqPath === '/api/ncert/catalog' ||
      reqPath.startsWith('/api/ncert/books/') ||
      reqPath === '/api/rkx-books/catalog' ||
      reqPath.startsWith('/api/rkx-books/books/') ||
      reqPath.startsWith('/api/rkx-books/exercises/');
    const isAnyProtectedScrapePath =
      isProtectedJsonDataPath ||
      reqPath.startsWith('/api/ncert/') ||
      reqPath.startsWith('/api/rkx-books/') ||
      reqPath.startsWith('/api/public/') ||
      reqPath.startsWith('/api/keys/') ||
      reqPath.startsWith('/api/key-sessions/');
    if (!isLocalLoopbackIp(ip) && shield.badBotBlockEnabled && !ua && isAnyProtectedScrapePath) {
      shieldStats.totalBotBlocked += 1;
      recordShieldEvent(ip, 'BAD_BOT', 'Blocked empty User-Agent scraper request', reqPath, 2, shield.autoBanMinutes);
      res.status(403).json({ error: 'Automated request blocked by security shield.', code: 'BAD_BOT_BLOCKED' });
      return;
    }
    if (
      !isLocalLoopbackIp(ip) &&
      req.method !== 'OPTIONS' &&
      shield.antiProxyEnabled !== false &&
      isProtectedJsonDataPath &&
      req.get('x-requested-with') !== 'RKX-Portal'
    ) {
      shieldStats.totalProxyBlocked += 1;
      recordShieldEvent(ip, 'PROXY', 'Blocked direct JSON scrape (missing X-Requested-With)', reqPath, 2, shield.autoBanMinutes);
      res.status(403).json({ error: 'Direct API scraping blocked.', code: 'PROXY_BLOCKED' });
      return;
    }

    // 6. Surge / DDoS Burst Limiter (strictly throttled in Under Attack Mode; exempt loopback & authenticated admin)
    if (reqPath.startsWith('/api/') && !isAdminRoute && !isLocalLoopbackIp(ip)) {
      const limitPerMin = shield.underAttackMode
        ? Math.max(20, Math.min(80, Math.floor(shield.rateLimitBurstPerMin / 4)))
        : Math.max(40, Math.min(2000, shield.rateLimitBurstPerMin || 240));
      const now = Date.now();
      if (shieldBurstBuckets.size > 4000) {
        pruneRateMap(shieldBurstBuckets, 60_000);
      }
      const hits = (shieldBurstBuckets.get(ip) || []).filter((ts) => now - ts < 60_000);
      if (hits.length >= limitPerMin) {
        shieldStats.totalRateBlocked += 1;
        recordShieldEvent(
          ip,
          'SURGE',
          `Exceeded ${limitPerMin} req/min burst shield${shield.underAttackMode ? ' (Under Attack)' : ''}`,
          reqPath,
          2,
          shield.autoBanMinutes
        );
        res.setHeader('Retry-After', '60');
        res.status(429).json({
          error: 'Traffic shield active. Too many requests — please wait a minute.',
          code: 'SHIELD_RATE_LIMIT',
        });
        return;
      }
      hits.push(now);
      shieldBurstBuckets.set(ip, hits);
    }

    // 7. Enforce Cloudflare Turnstile shield token on public API routes ONLY when enabled & keys configured
    const needsTurnstileToken =
      isTurnstileConfiguredAndActive() &&
      !isLocalLoopbackIp(ip) &&
      (reqPath.startsWith('/api/portal/') ||
        reqPath === '/api/ncert/catalog' ||
        reqPath.startsWith('/api/ncert/books/') ||
        reqPath === '/api/rkx-books/catalog' ||
        reqPath.startsWith('/api/rkx-books/books/') ||
        reqPath.startsWith('/api/rkx-books/exercises/') ||
        reqPath.startsWith('/api/key-sessions/') ||
        reqPath === '/api/keys/activate');
    if (needsTurnstileToken) {
      const shieldToken = (req.get('x-shield-token') || '').trim();
      const verified = shieldToken ? verifySignedPayload<{ ip: string; exp: number; kind: string }>(shieldToken) : null;
      if (!verified || verified.kind !== 'turnstile' || Date.now() > verified.exp) {
        res.status(403).json({
          error: 'Please complete the human verification check to continue.',
          code: 'TURNSTILE_REQUIRED',
        });
        return;
      }
    }

    next();
  });

  // Prevent caching/indexing on verification return routes
  app.use('/verify-step', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
  });

  // Strict CORS, Privacy Cache-Control & Unexpected HTTP Method Protection on /api/*
  app.use('/api', (req, res, next) => {
    const allowedMethods = new Set(['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']);
    if (!allowedMethods.has(req.method)) {
      res.status(405).json({ error: 'Method not allowed.' });
      return;
    }

    const isSensitiveApi =
      req.path.startsWith('/portal') ||
      req.path.startsWith('/key-sessions') ||
      req.path.startsWith('/keys') ||
      req.path.startsWith('/admin');

    if (isSensitiveApi) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    }

    const origin = req.headers.origin;
    if (origin) {
      const requestHost = (req.get('host') || '').trim();
      const sameOriginHttps = requestHost ? `https://${requestHost}` : '';
      const sameOriginHttp = !IS_PRODUCTION && requestHost ? `http://${requestHost}` : '';
      const isAllowed =
        allowedOrigins.has(origin) ||
        origin === sameOriginHttps ||
        (Boolean(sameOriginHttp) && origin === sameOriginHttp);

      if (!isAllowed) {
        securityLog('WARN', 'CORS_REJECTED', { origin, path: req.path, ip: getClientIp(req) });
        res.status(403).json({ error: 'Cross-origin request denied.' });
        return;
      }
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Device-Id, X-Activation-Token, X-Requested-With, X-Firebase-AppCheck, X-Shield-Token');
    }

    // Require matching Origin, Referer, or X-Requested-With on state-changing browser API calls
    const isMutating = req.method === 'POST' || req.method === 'PUT' || req.method === 'DELETE';
    const isWebhookPath = req.path === '/arolinks/webhook';
    if (isMutating && isSensitiveApi && !isWebhookPath && !req.path.startsWith('/admin')) {
      const reqHost = normalizeHostname(req.get('host') || '');
      const hasSameOriginHeader = Boolean(origin); // already validated above
      let hasSameReferer = false;
      const refHeader = (req.get('referer') || '').trim();
      if (refHeader) {
        try {
          const rh = normalizeHostname(new URL(refHeader).host);
          hasSameReferer = Boolean(rh && (rh === reqHost || allowedHostnames.has(rh)));
        } catch {
          hasSameReferer = false;
        }
      }
      const hasCustomHeader = (req.get('x-requested-with') || '').trim() === 'RKX-Portal';
      if (!hasSameOriginHeader && !hasSameReferer && !hasCustomHeader && !isLocalLoopbackIp(getClientIp(req))) {
        shieldStats.totalProxyBlocked += 1;
        recordShieldEvent(getClientIp(req), 'PROXY', 'Blocked unverified cross-site/proxy mutation', req.originalUrl || req.path, 2, storeState.securityShield?.autoBanMinutes || 15);
        res.status(403).json({ error: 'Request origin verification failed.', code: 'PROXY_BLOCKED' });
        return;
      }
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Scoped JSON body size limits: 50mb for full backup restore (includes voice audio files), 15mb for custom/HTML mock imports, 6mb for images, 64kb for others
  const uploadJsonParser = express.json({ limit: '6mb' });
  const audioJsonParser = express.json({ limit: '13mb' });
  const contentJsonParser = express.json({ limit: '15mb' });
  const restoreJsonParser = express.json({ limit: '50mb' });
  const standardJsonParser = express.json({ limit: '64kb' });
  app.use((req, res, next) => {
    if (req.path === '/api/admin/upload-image') {
      uploadJsonParser(req, res, next);
    } else if (req.path === '/api/admin/upload-audio') {
      audioJsonParser(req, res, next);
    } else if (req.path === '/api/admin/restore') {
      restoreJsonParser(req, res, next);
    } else if (
      req.path === '/api/admin/books' ||
      req.path === '/api/admin/books/import-html'
    ) {
      contentJsonParser(req, res, next);
    } else {
      standardJsonParser(req, res, next);
    }
  });

  // Prototype-pollution & operator key guard for all API payloads & queries
  const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const hasDangerousKey = (val: unknown, depth = 0): boolean => {
    if (!val || typeof val !== 'object' || depth > 6) return false;
    if (Array.isArray(val)) return val.some((item) => hasDangerousKey(item, depth + 1));
    for (const k of Object.keys(val as Record<string, unknown>)) {
      if (DANGEROUS_KEYS.has(k) || k.startsWith('$')) return true;
      if (hasDangerousKey((val as Record<string, unknown>)[k], depth + 1)) return true;
    }
    return false;
  };
  app.use('/api', (req, res, next) => {
    if (hasDangerousKey(req.query) || (req.body && hasDangerousKey(req.body))) {
      shieldStats.totalWafBlocked += 1;
      recordShieldEvent(getClientIp(req), 'WAF', 'Blocked dangerous payload key', req.path, 3, storeState.securityShield?.autoBanMinutes || 15);
      res.status(400).json({ error: 'Invalid request payload.', code: 'WAF_BLOCKED' });
      return;
    }
    next();
  });

  // Global cross-container media store (/api/media/:assetId -> local cache or publicAssets in Firestore)
  const mediaMemoryCache = new Map<string, { mimeType: string; buf: Buffer; expiresAt: number }>();

  function mimeToExt(mimeType: string): 'png' | 'jpg' | 'webp' | 'gif' | null {
    const m = mimeType.toLowerCase();
    if (m === 'image/png') return 'png';
    if (m === 'image/jpeg' || m === 'image/jpg') return 'jpg';
    if (m === 'image/webp') return 'webp';
    if (m === 'image/gif') return 'gif';
    return null;
  }

  function decodeFirestoreValue(v: unknown): unknown {
    if (!v || typeof v !== 'object') return undefined;
    const obj = v as Record<string, unknown>;
    if ('stringValue' in obj) return obj.stringValue;
    if ('booleanValue' in obj) return obj.booleanValue;
    if ('integerValue' in obj) return Number(obj.integerValue);
    if ('doubleValue' in obj) return Number(obj.doubleValue);
    if ('nullValue' in obj) return null;
    if ('timestampValue' in obj) return obj.timestampValue;
    if ('arrayValue' in obj) {
      const av = obj.arrayValue as { values?: unknown[] };
      return Array.isArray(av?.values) ? av.values.map(decodeFirestoreValue) : [];
    }
    if ('mapValue' in obj) {
      const mv = obj.mapValue as { fields?: Record<string, unknown> };
      const out: Record<string, unknown> = {};
      if (mv?.fields) {
        for (const [k, fv] of Object.entries(mv.fields)) {
          out[k] = decodeFirestoreValue(fv);
        }
      }
      return out;
    }
    return undefined;
  }

  function decodeFirestoreFields(docJson: unknown): Record<string, unknown> | null {
    if (!docJson || typeof docJson !== 'object') return null;
    const fields = (docJson as { fields?: Record<string, unknown> }).fields;
    if (!fields || typeof fields !== 'object') return null;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }

  const firestoreMissingDocCache = new Map<string, number>();

  async function fetchPublicFirestoreDoc(
    collectionPath: string,
    docId: string,
    bypassNegativeCache = false
  ): Promise<Record<string, unknown> | null> {
    if (!firebaseProjectId) return null;
    const cacheKey = `${collectionPath}/${docId}`;
    const missingUntil = firestoreMissingDocCache.get(cacheKey);
    if (!bypassNegativeCache && missingUntil && Date.now() < missingUntil) {
      return null;
    }

    const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/${collectionPath}/${encodeURIComponent(docId)}`;
    try {
      const r = await fetch(endpoint, {
        headers: { Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      if (r.status === 404) {
        firestoreMissingDocCache.set(cacheKey, Date.now() + 300_000);
        return null;
      }
      if (!r.ok) return null;
      firestoreMissingDocCache.delete(cacheKey);
      const json = await r.json();
      return decodeFirestoreFields(json);
    } catch {
      return null;
    }
  }

  async function listPublicFirestoreCollection(
    collectionPath: string,
    pageSize = 50
  ): Promise<Array<{ id: string; fields: Record<string, unknown> }>> {
    if (!firebaseProjectId) return [];
    // Firestore rules allow listing customBooks (enabled == true), portalAnnouncements (active == true), and leaderboardProfiles (isPublic == true)
    if (collectionPath === 'customBooks' || collectionPath === 'portalAnnouncements' || collectionPath === 'leaderboardProfiles') {
      const filterField =
        collectionPath === 'customBooks'
          ? 'enabled'
          : collectionPath === 'portalAnnouncements'
            ? 'active'
            : 'isPublic';
      const queryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents:runQuery`;
      try {
        const r = await fetch(queryUrl, {
          method: 'POST',
          headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId: collectionPath }],
              where: {
                fieldFilter: {
                  field: { fieldPath: filterField },
                  op: 'EQUAL',
                  value: { booleanValue: true },
                },
              },
              limit: Math.max(1, Math.min(200, pageSize)),
            },
          }),
          redirect: 'error',
          signal: AbortSignal.timeout(6000),
        });
        if (!r.ok) return [];
        const rows = (await r.json()) as Array<{ document?: { name?: string; fields?: Record<string, unknown> } }>;
        if (!Array.isArray(rows)) return [];
        return rows
          .map((row) => {
            const docItem = row?.document;
            if (!docItem) return null;
            const id = typeof docItem.name === 'string' ? docItem.name.split('/').pop() || '' : '';
            const fields = decodeFirestoreFields(docItem);
            return id && fields ? { id, fields } : null;
          })
          .filter((x): x is { id: string; fields: Record<string, unknown> } => Boolean(x));
      } catch {
        return [];
      }
    }

    const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/${collectionPath}?pageSize=${pageSize}`;
    try {
      const r = await fetch(endpoint, {
        headers: { Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      if (!r.ok) return [];
      const json = (await r.json()) as { documents?: Array<{ name?: string; fields?: Record<string, unknown> }> };
      if (!Array.isArray(json.documents)) return [];
      return json.documents
        .map((docItem) => {
          const id = typeof docItem.name === 'string' ? docItem.name.split('/').pop() || '' : '';
          const fields = decodeFirestoreFields(docItem);
          return id && fields ? { id, fields } : null;
        })
        .filter((x): x is { id: string; fields: Record<string, unknown> } => Boolean(x));
    } catch {
      return [];
    }
  }

  function sanitizeCustomBookFromUnknown(
    rawId: string,
    raw: Record<string, unknown>,
    existingCreatedAt?: string
  ): CustomBookRecord | null {
    const cleanId = sanitizeId(rawId, 64);
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 140) : '';
    if (!cleanId || !name) return null;
    const nowIso = new Date().toISOString();

    const chapters: CustomBookChapterRecord[] = Array.isArray(raw.chapters)
      ? raw.chapters
          .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
          .slice(0, 150)
          .map((c, idx) => ({
            chapterId: sanitizeId(c.chapterId, 64) || `ch_${idx + 1}`,
            title: (typeof c.title === 'string' ? c.title.trim() : `Chapter ${idx + 1}`).slice(0, 140),
            summary: typeof c.summary === 'string' ? c.summary.trim().slice(0, 2000) : '',
            keyPoints: Array.isArray(c.keyPoints)
              ? c.keyPoints
                  .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
                  .slice(0, 30)
                  .map((p) => p.trim().slice(0, 300))
              : [],
            practiceNote: typeof c.practiceNote === 'string' ? c.practiceNote.trim().slice(0, 800) : '',
          }))
      : [];

    const questions: CustomBookQuestionRecord[] = Array.isArray(raw.questions)
      ? raw.questions
          .filter((q): q is Record<string, unknown> => Boolean(q && typeof q === 'object'))
          .slice(0, 1500)
          .map((q, idx) => {
            const qObj =
              q.question && typeof q.question === 'object' ? (q.question as Record<string, unknown>) : null;
            const enQ =
              typeof q.question === 'string'
                ? q.question.trim()
                : typeof qObj?.en === 'string'
                  ? qObj.en.trim()
                  : '';
            const hiQ = typeof qObj?.hi === 'string' ? qObj.hi.trim() : enQ;
            const optsObj =
              q.options && typeof q.options === 'object' && !Array.isArray(q.options)
                ? (q.options as Record<string, unknown>)
                : null;
            const rawOptsEn = Array.isArray(q.options)
              ? q.options
              : Array.isArray(optsObj?.en)
                ? optsObj.en
                : ['Option A', 'Option B', 'Option C', 'Option D'];
            const optsEn = rawOptsEn
              .slice(0, 5)
              .map((o, oi) => (typeof o === 'string' && o.trim() ? o.trim().slice(0, 400) : `Option ${oi + 1}`));
            while (optsEn.length < 2) optsEn.push(`Option ${optsEn.length + 1}`);
            const rawOptsHi = Array.isArray(optsObj?.hi) ? optsObj.hi : optsEn;
            const optsHi = optsEn.map((enOpt, oi) =>
              typeof rawOptsHi[oi] === 'string' && String(rawOptsHi[oi]).trim()
                ? String(rawOptsHi[oi]).trim().slice(0, 400)
                : enOpt
            );
            const expObj =
              q.explanation && typeof q.explanation === 'object' ? (q.explanation as Record<string, unknown>) : null;
            const enExp =
              typeof q.explanation === 'string'
                ? q.explanation.trim()
                : typeof expObj?.en === 'string'
                  ? expObj.en.trim()
                  : '';
            const hiExp = typeof expObj?.hi === 'string' ? expObj.hi.trim() : enExp;
            const rawAns = Number(q.answer ?? 0);
            const answer = Number.isInteger(rawAns) && rawAns >= 0 && rawAns < optsEn.length ? rawAns : 0;

            return {
              id: sanitizeId(q.id, 64) || `q_${idx + 1}`,
              chapterId: sanitizeId(q.chapterId, 64) || chapters[0]?.chapterId || 'ch_1',
              question: { en: (enQ || hiQ || `Question ${idx + 1}`).slice(0, 1600), hi: (hiQ || enQ || `Question ${idx + 1}`).slice(0, 1600) },
              options: { en: optsEn, hi: optsHi },
              answer,
              explanation: { en: enExp.slice(0, 1600), hi: hiExp.slice(0, 1600) },
            };
          })
      : [];

    const rawCover = typeof raw.coverImageUrl === 'string' ? raw.coverImageUrl.trim().slice(0, 500) : '';
    const coverImageUrl = isSafeStoredUrl(rawCover, true) ? rawCover : '';
    const rawHtml =
      typeof raw.customHtmlContent === 'string' && raw.customHtmlContent.trim().length > 0
        ? raw.customHtmlContent.slice(0, 6 * 1024 * 1024)
        : undefined;

    return {
      id: cleanId,
      name,
      subject: (typeof raw.subject === 'string' && raw.subject.trim() ? raw.subject.trim() : 'Full Mock Tests').slice(0, 60),
      description: (typeof raw.description === 'string' ? raw.description.trim() : '').slice(0, 500),
      coverImageUrl,
      durationMinutes: Math.max(5, Math.min(240, Math.floor(Number(raw.durationMinutes ?? 15)) || 15)),
      marksPerQuestion: Math.max(0.5, Math.min(10, Number(raw.marksPerQuestion ?? 2) || 2)),
      negativeMark: Math.max(0, Math.min(5, Number(raw.negativeMark ?? 0.5) || 0)),
      enabled: raw.enabled !== false,
      chapters:
        chapters.length > 0
          ? chapters
          : [{ chapterId: 'ch_1', title: 'Mock Practice Set', summary: '', keyPoints: [], practiceNote: '' }],
      questions,
      ...(rawHtml ? { customHtmlContent: rawHtml } : {}),
      createdAt:
        typeof raw.createdAt === 'string' && raw.createdAt
          ? raw.createdAt
          : existingCreatedAt || nowIso,
      updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : nowIso,
    };
  }

  function toPublicAdminCustomBook(book: CustomBookRecord) {
    const { customHtmlContent, ...rest } = book;
    return {
      ...rest,
      hasCustomHtml: Boolean(customHtmlContent && customHtmlContent.trim().length > 0),
    };
  }

  let lastFirestoreHydrateAt = 0;
  let lastKeyFirestoreUpdatedMs = 0;
  async function hydrateStoreFromPublicFirestore(force = false): Promise<void> {
    if (!firebaseProjectId) return;
    const now = Date.now();
    if (!force && now - lastFirestoreHydrateAt < 60_000) return;
    lastFirestoreHydrateAt = now;

    const [fsSite, fsKey, fsCustomBooks, fsBroadcast, fsVoice, fsAnnouncements, fsLeaderboard, fsCategories] = await Promise.all([
      fetchPublicFirestoreDoc('siteSettings', 'main', force),
      fetchPublicFirestoreDoc('keySettings', 'main', force),
      listPublicFirestoreCollection('customBooks', 50),
      fetchPublicFirestoreDoc('portalBroadcasts', 'latest', force),
      fetchPublicFirestoreDoc('voiceSettings', 'main', force),
      listPublicFirestoreCollection('portalAnnouncements', 50),
      listPublicFirestoreCollection('leaderboardProfiles', 200),
      fetchPublicFirestoreDoc('categorySettings', 'main', force),
    ]);

    if (!fsSite && !fsKey && fsCustomBooks.length === 0 && !fsBroadcast && !fsVoice && fsAnnouncements.length === 0 && fsLeaderboard.length === 0 && !fsCategories) return;

    await withTransaction((draft) => {
      if (fsSite) {
        const fsUpdatedMs = typeof fsSite.updatedAt === 'string' ? Date.parse(fsSite.updatedAt) : 0;
        const localUpdatedMs = typeof draft.siteSettings.updatedAt === 'string' ? Date.parse(draft.siteSettings.updatedAt) : 0;
        // Apply if Firestore copy is newer or if local store only has default values
        if (fsUpdatedMs >= localUpdatedMs || localUpdatedMs === 0) {
          const safeAsset = (v: unknown, fb: string) =>
            typeof v === 'string' && isSafeStoredUrl(v, true) ? v.trim().slice(0, 500) : fb;
          const safeExt = (v: unknown, fb: string) =>
            typeof v === 'string' && (!v.trim() || isSafeExternalUrl(v, false)) ? v.trim().slice(0, 300) : fb;

          const cleanBanners: HomeBannerSlide[] = Array.isArray(fsSite.homeBanners)
            ? fsSite.homeBanners
                .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
                .slice(0, 7)
                .map((b, idx): HomeBannerSlide => ({
                  id: sanitizeId(b.id) || `banner_${idx + 1}`,
                  imageUrl: safeAsset(b.imageUrl, ''),
                  title: typeof b.title === 'string' ? b.title.slice(0, 140) : '',
                  subtitle: typeof b.subtitle === 'string' ? b.subtitle.slice(0, 200) : '',
                  textStyle:
                    b.textStyle === 'red_white' || b.textStyle === 'orange' || b.textStyle === 'gold' || b.textStyle === 'white'
                      ? b.textStyle
                      : 'white',
                  textPosition: b.textPosition === 'center' ? 'center' : 'bottom',
                  linkUrl: safeExt(b.linkUrl, ''),
                }))
                .filter((b) => Boolean(b.imageUrl))
            : draft.siteSettings.homeBanners;

          const cleanChannels: SocialGateChannel[] = Array.isArray(fsSite.socialGateChannels)
            ? fsSite.socialGateChannels
                .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
                .slice(0, 10)
                .map((c, idx): SocialGateChannel => ({
                  id: sanitizeId(c.id) || `social_${idx + 1}`,
                  platform:
                    c.platform === 'telegram' || c.platform === 'youtube' || c.platform === 'instagram' || c.platform === 'whatsapp'
                      ? c.platform
                      : 'custom',
                  title: typeof c.title === 'string' ? c.title.slice(0, 80) : `Channel ${idx + 1}`,
                  description: typeof c.description === 'string' ? c.description.slice(0, 160) : '',
                  buttonText: typeof c.buttonText === 'string' ? c.buttonText.slice(0, 40) : 'Join Now',
                  url: safeExt(c.url, ''),
                  enabled: typeof c.enabled === 'boolean' ? c.enabled : true,
                }))
                .filter((c) => Boolean(c.url))
            : draft.siteSettings.socialGateChannels;

          const cleanHiddenIds = Array.isArray(fsSite.hiddenBookIds)
            ? fsSite.hiddenBookIds
                .filter((id): id is string => typeof id === 'string' && Boolean(sanitizeId(id, 80)))
                .slice(0, 200)
            : draft.siteSettings.hiddenBookIds || [];

          draft.siteSettings = {
            ...draft.siteSettings,
            brandName: typeof fsSite.brandName === 'string' && fsSite.brandName.trim() ? fsSite.brandName.trim().slice(0, 60) : draft.siteSettings.brandName,
            poweredByText:
              typeof fsSite.poweredByText === 'string' && fsSite.poweredByText.trim()
                ? fsSite.poweredByText.trim().slice(0, 80)
                : draft.siteSettings.poweredByText,
            logoUrl: typeof fsSite.logoUrl === 'string' && fsSite.logoUrl.trim() && isSafeStoredUrl(fsSite.logoUrl, true) ? fsSite.logoUrl.trim().slice(0, 500) : draft.siteSettings.logoUrl,
            loadingLogoUrl: safeAsset(fsSite.loadingLogoUrl, draft.siteSettings.loadingLogoUrl),
            loadingAnimation:
              fsSite.loadingAnimation === 'pulse' ||
              fsSite.loadingAnimation === 'flip3d' ||
              fsSite.loadingAnimation === 'float' ||
              fsSite.loadingAnimation === 'radar' ||
              fsSite.loadingAnimation === 'none' ||
              fsSite.loadingAnimation === 'orbit'
                ? fsSite.loadingAnimation
                : draft.siteSettings.loadingAnimation,
            loadingDurationSeconds:
              typeof fsSite.loadingDurationSeconds === 'number' && fsSite.loadingDurationSeconds >= 1 && fsSite.loadingDurationSeconds <= 15
                ? Math.floor(fsSite.loadingDurationSeconds)
                : draft.siteSettings.loadingDurationSeconds,
            activationPhotoUrl: safeAsset(fsSite.activationPhotoUrl, draft.siteSettings.activationPhotoUrl),
            themeMode:
              fsSite.themeMode === 'white' || fsSite.themeMode === 'black' || fsSite.themeMode === 'obsidian' || fsSite.themeMode === 'red_white'
                ? fsSite.themeMode
                : draft.siteSettings.themeMode,
            textAccent:
              fsSite.textAccent === 'orange' || fsSite.textAccent === 'red' || fsSite.textAccent === 'white' || fsSite.textAccent === 'default'
                ? fsSite.textAccent
                : draft.siteSettings.textAccent,
            fontFamily:
              fsSite.fontFamily === 'editorial' || fsSite.fontFamily === 'condensed' || fsSite.fontFamily === 'clean' || fsSite.fontFamily === 'mono' || fsSite.fontFamily === 'modern'
                ? fsSite.fontFamily
                : draft.siteSettings.fontFamily,
            forceGlobalTheme:
              typeof fsSite.forceGlobalTheme === 'boolean'
                ? fsSite.forceGlobalTheme
                : Boolean(draft.siteSettings.forceGlobalTheme),
            homeBanners: cleanBanners,
            homeBannerUrl: cleanBanners[0]?.imageUrl || safeAsset(fsSite.homeBannerUrl, draft.siteSettings.homeBannerUrl),
            homeBannerTitle: cleanBanners[0]?.title || (typeof fsSite.homeBannerTitle === 'string' ? fsSite.homeBannerTitle.slice(0, 140) : draft.siteSettings.homeBannerTitle),
            websiteOpen: typeof fsSite.websiteOpen === 'boolean' ? fsSite.websiteOpen : draft.siteSettings.websiteOpen,
            maintenanceTitle: typeof fsSite.maintenanceTitle === 'string' ? fsSite.maintenanceTitle.slice(0, 120) : draft.siteSettings.maintenanceTitle,
            maintenanceMessage: typeof fsSite.maintenanceMessage === 'string' ? fsSite.maintenanceMessage.slice(0, 500) : draft.siteSettings.maintenanceMessage,
            announcementEnabled: typeof fsSite.announcementEnabled === 'boolean' ? fsSite.announcementEnabled : draft.siteSettings.announcementEnabled,
            announcementTitle: typeof fsSite.announcementTitle === 'string' ? fsSite.announcementTitle.slice(0, 120) : draft.siteSettings.announcementTitle,
            announcementBody: typeof fsSite.announcementBody === 'string' ? fsSite.announcementBody.slice(0, 600) : draft.siteSettings.announcementBody,
            announcementImageUrl: safeAsset(fsSite.announcementImageUrl, draft.siteSettings.announcementImageUrl),
            announcementBlink: typeof fsSite.announcementBlink === 'boolean' ? fsSite.announcementBlink : draft.siteSettings.announcementBlink,
            announcementStyle:
              fsSite.announcementStyle === 'urgent' || fsSite.announcementStyle === 'gold' || fsSite.announcementStyle === 'cyan'
                ? fsSite.announcementStyle
                : draft.siteSettings.announcementStyle,
            announcementPublishedAt:
              typeof fsSite.announcementPublishedAt === 'string' ? fsSite.announcementPublishedAt.slice(0, 60) : draft.siteSettings.announcementPublishedAt,
            liveBannerEnabled:
              typeof fsSite.liveBannerEnabled === 'boolean'
                ? fsSite.liveBannerEnabled
                : Boolean(draft.siteSettings.liveBannerEnabled),
            liveBannerText:
              typeof fsSite.liveBannerText === 'string'
                ? fsSite.liveBannerText.slice(0, 300)
                : draft.siteSettings.liveBannerText || '',
            liveBannerStyle:
              fsSite.liveBannerStyle === 'urgent' || fsSite.liveBannerStyle === 'gold' || fsSite.liveBannerStyle === 'info'
                ? fsSite.liveBannerStyle
                : draft.siteSettings.liveBannerStyle || 'info',
            liveBannerUpdatedAt:
              typeof fsSite.liveBannerUpdatedAt === 'string'
                ? fsSite.liveBannerUpdatedAt.slice(0, 60)
                : draft.siteSettings.liveBannerUpdatedAt || '',
            hiddenBookIds: cleanHiddenIds,
            telegramEnabled: typeof fsSite.telegramEnabled === 'boolean' ? fsSite.telegramEnabled : draft.siteSettings.telegramEnabled,
            telegramGateEnabled: typeof fsSite.telegramGateEnabled === 'boolean' ? fsSite.telegramGateEnabled : draft.siteSettings.telegramGateEnabled,
            telegramGateSeconds:
              typeof fsSite.telegramGateSeconds === 'number' && fsSite.telegramGateSeconds >= 1 && fsSite.telegramGateSeconds <= 30
                ? Math.floor(fsSite.telegramGateSeconds)
                : draft.siteSettings.telegramGateSeconds,
            telegramChannelName: typeof fsSite.telegramChannelName === 'string' ? fsSite.telegramChannelName.slice(0, 80) : draft.siteSettings.telegramChannelName,
            telegramUrl: safeExt(fsSite.telegramUrl, draft.siteSettings.telegramUrl),
            socialGateMode: fsSite.socialGateMode === 'any_one' ? 'any_one' : 'all_sequence',
            socialGateChannels: cleanChannels,
            socialSectionEnabled: typeof fsSite.socialSectionEnabled === 'boolean' ? fsSite.socialSectionEnabled : draft.siteSettings.socialSectionEnabled,
            instagramUrl: safeExt(fsSite.instagramUrl, draft.siteSettings.instagramUrl),
            youtubeUrl: safeExt(fsSite.youtubeUrl, draft.siteSettings.youtubeUrl),
            whatsappUrl: safeExt(fsSite.whatsappUrl, draft.siteSettings.whatsappUrl),
            ownerName: typeof fsSite.ownerName === 'string' ? fsSite.ownerName.slice(0, 80) : draft.siteSettings.ownerName,
            ownerRole: typeof fsSite.ownerRole === 'string' ? fsSite.ownerRole.slice(0, 80) : draft.siteSettings.ownerRole,
            ownerBio: typeof fsSite.ownerBio === 'string' ? fsSite.ownerBio.slice(0, 240) : draft.siteSettings.ownerBio,
            ownerPhotoUrl: safeAsset(fsSite.ownerPhotoUrl, draft.siteSettings.ownerPhotoUrl),
            adsenseEnabled:
              typeof fsSite.adsenseEnabled === 'boolean'
                ? fsSite.adsenseEnabled
                : draft.siteSettings.adsenseEnabled !== false,
            adsenseClientId: sanitizeAdClientId(
              fsSite.adsenseClientId,
              draft.siteSettings.adsenseClientId || DEFAULT_AD_CLIENT_ID
            ),
            adsAutoAdsEnabled:
              typeof fsSite.adsAutoAdsEnabled === 'boolean'
                ? fsSite.adsAutoAdsEnabled
                : draft.siteSettings.adsAutoAdsEnabled !== false,
            adsTestMode:
              typeof fsSite.adsTestMode === 'boolean'
                ? fsSite.adsTestMode
                : Boolean(draft.siteSettings.adsTestMode),
            adsHideDuringMock:
              typeof fsSite.adsHideDuringMock === 'boolean'
                ? fsSite.adsHideDuringMock
                : draft.siteSettings.adsHideDuringMock !== false,
            adsHideInAdmin:
              typeof fsSite.adsHideInAdmin === 'boolean'
                ? fsSite.adsHideInAdmin
                : draft.siteSettings.adsHideInAdmin !== false,
            adsTxtContent: sanitizeAdsTxt(
              fsSite.adsTxtContent,
              draft.siteSettings.adsTxtContent || ''
            ),
            adsPlacements: sanitizeAdPlacements(
              fsSite.adsPlacements,
              draft.siteSettings.adsPlacements || DEFAULT_AD_PLACEMENTS
            ),
            updatedAt: typeof fsSite.updatedAt === 'string' ? fsSite.updatedAt : draft.siteSettings.updatedAt,
          };
        }
      }
      if (fsKey) {
        const fsKeyMs = typeof fsKey.updatedAt === 'string' ? Date.parse(fsKey.updatedAt) || 0 : 0;
        if (fsKeyMs >= lastKeyFirestoreUpdatedMs || lastKeyFirestoreUpdatedMs === 0) {
          if (fsKeyMs > 0) lastKeyFirestoreUpdatedMs = fsKeyMs;
          draft.keySettings = {
            arolinksEnabled: typeof fsKey.arolinksEnabled === 'boolean' ? fsKey.arolinksEnabled : draft.keySettings.arolinksEnabled,
            keyGenerationEnabled: typeof fsKey.keyGenerationEnabled === 'boolean' ? fsKey.keyGenerationEnabled : draft.keySettings.keyGenerationEnabled,
            keyVerificationRequired:
              typeof fsKey.keyVerificationRequired === 'boolean'
                ? fsKey.keyVerificationRequired
                : draft.keySettings.keyVerificationRequired,
            botProtectionEnabled:
              typeof fsKey.botProtectionEnabled === 'boolean'
                ? fsKey.botProtectionEnabled
                : draft.keySettings.botProtectionEnabled,
            adPageCount:
              typeof fsKey.adPageCount === 'number' && fsKey.adPageCount >= 1 && fsKey.adPageCount <= 15
                ? Math.floor(fsKey.adPageCount)
                : draft.keySettings.adPageCount,
            defaultDurationDays:
              typeof fsKey.defaultDurationDays === 'number' && fsKey.defaultDurationDays >= 0 && fsKey.defaultDurationDays <= 3650
                ? Math.floor(fsKey.defaultDurationDays)
                : draft.keySettings.defaultDurationDays,
            customDurationDays:
              typeof fsKey.customDurationDays === 'number' && fsKey.customDurationDays >= 0 && fsKey.customDurationDays <= 3650
                ? Math.floor(fsKey.customDurationDays)
                : draft.keySettings.customDurationDays,
            singleDeviceBinding:
              typeof fsKey.singleDeviceBinding === 'boolean' ? fsKey.singleDeviceBinding : draft.keySettings.singleDeviceBinding,
            maxActivationsPerKey:
              typeof fsKey.maxActivationsPerKey === 'number' && fsKey.maxActivationsPerKey >= 1 && fsKey.maxActivationsPerKey <= 100
                ? Math.floor(fsKey.maxActivationsPerKey)
                : draft.keySettings.maxActivationsPerKey,
          };
        }
      }
      for (const item of fsCustomBooks) {
        const sanitized = sanitizeCustomBookFromUnknown(item.id, item.fields, draft.customBooks[item.id]?.createdAt);
        if (sanitized) {
          const existing = draft.customBooks[sanitized.id];
          const fsMs = Date.parse(sanitized.updatedAt) || 0;
          const localMs = existing ? Date.parse(existing.updatedAt) || 0 : 0;
          if (!existing || fsMs >= localMs) {
            // Firestore copy is capped at 150 Qs / 40 chapters & omits customHtmlContent;
            // preserve full server copy when Firestore was only a trimmed mirror.
            const keepFullQuestions =
              Boolean(existing) &&
              existing!.questions.length > sanitized.questions.length &&
              sanitized.questions.length >= 150 &&
              fsMs - localMs < 60_000;
            const keepHtml =
              Boolean(existing?.customHtmlContent) &&
              !sanitized.customHtmlContent &&
              sanitized.questions.length === 0;
            draft.customBooks[sanitized.id] = {
              ...sanitized,
              ...(keepFullQuestions
                ? { chapters: existing!.chapters, questions: existing!.questions }
                : {}),
              ...(keepHtml ? { customHtmlContent: existing!.customHtmlContent } : {}),
            };
          }
        }
      }
      if (fsBroadcast) {
        const fsPub = typeof fsBroadcast.publishedAt === 'string' ? fsBroadcast.publishedAt : '';
        const fsPubMs = fsPub ? Date.parse(fsPub) || 0 : 0;
        const localPubMs = draft.liveBroadcast?.publishedAt ? Date.parse(draft.liveBroadcast.publishedAt) || 0 : 0;
        if (fsPubMs >= localPubMs) {
          draft.liveBroadcast = {
            message: typeof fsBroadcast.message === 'string' ? fsBroadcast.message.slice(0, 240) : '',
            style:
              fsBroadcast.style === 'urgent' || fsBroadcast.style === 'gold' || fsBroadcast.style === 'info'
                ? fsBroadcast.style
                : 'info',
            targetDeviceId:
              typeof fsBroadcast.targetDeviceId === 'string' && fsBroadcast.targetDeviceId
                ? fsBroadcast.targetDeviceId
                : '*',
            active: Boolean(fsBroadcast.active),
            publishedAt: fsPub || new Date().toISOString(),
          };
        }
      }
      if (fsVoice) {
        const fsVoiceMs = typeof fsVoice.updatedAt === 'string' ? Date.parse(fsVoice.updatedAt) || 0 : 0;
        const localVoiceMs = draft.voiceSettings?.updatedAt ? Date.parse(draft.voiceSettings.updatedAt) || 0 : 0;
        if (!draft.voiceSettings || fsVoiceMs >= localVoiceMs || localVoiceMs === 0) {
          const base = draft.voiceSettings || defaultVoiceSettings();
          draft.voiceSettings = {
            loadingVoice: sanitizeVoiceSlot(fsVoice.loadingVoice, base.loadingVoice),
            keyVerifyVoice: sanitizeVoiceSlot(fsVoice.keyVerifyVoice, base.keyVerifyVoice),
            updatedAt: typeof fsVoice.updatedAt === 'string' ? fsVoice.updatedAt : base.updatedAt || new Date().toISOString(),
          };
        }
      }
      if (fsAnnouncements.length > 0) {
        const currentList = Array.isArray(draft.announcements) ? [...draft.announcements] : [];
        const byId = new Map<string, AnnouncementRecord>();
        for (const existingAnn of currentList) {
          byId.set(existingAnn.id, existingAnn);
        }
        for (const item of fsAnnouncements) {
          const id = sanitizeId(item.id, 80);
          const f = item.fields;
          if (!id || !f) continue;
          const existing = byId.get(id);
          const fsMs = typeof f.updatedAt === 'string' ? Date.parse(f.updatedAt) || 0 : 0;
          const localMs = existing?.updatedAt ? Date.parse(existing.updatedAt) || 0 : 0;
          if (!existing || fsMs >= localMs) {
            const safeUrl = (v: unknown) =>
              typeof v === 'string' && v.trim() && isSafeStoredUrl(v.trim(), true) ? v.trim().slice(0, 500) : '';
            byId.set(id, {
              id,
              title: typeof f.title === 'string' ? f.title.slice(0, 140) : existing?.title || '',
              message: typeof f.message === 'string' ? f.message.slice(0, 2000) : existing?.message || '',
              priority: sanitizePriority(f.priority ?? existing?.priority),
              blinkFast: typeof f.blinkFast === 'boolean' ? f.blinkFast : Boolean(existing?.blinkFast),
              autoPopup: typeof f.autoPopup === 'boolean' ? f.autoPopup : existing?.autoPopup !== false,
              dismissible: typeof f.dismissible === 'boolean' ? f.dismissible : existing?.dismissible !== false,
              closeDelaySeconds:
                typeof f.closeDelaySeconds === 'number' && Number.isFinite(f.closeDelaySeconds)
                  ? Math.max(0, Math.min(15, Math.floor(f.closeDelaySeconds)))
                  : existing?.closeDelaySeconds || 0,
              imageUrl: safeUrl(f.imageUrl),
              audioUrl: safeUrl(f.audioUrl),
              audioMimeType: typeof f.audioMimeType === 'string' ? f.audioMimeType.slice(0, 60) : existing?.audioMimeType || '',
              audioDurationSec:
                typeof f.audioDurationSec === 'number' && Number.isFinite(f.audioDurationSec)
                  ? Math.max(0, Math.min(3600, Math.floor(f.audioDurationSec)))
                  : existing?.audioDurationSec || 0,
              audioFileName: typeof f.audioFileName === 'string' ? f.audioFileName.slice(0, 120) : existing?.audioFileName || '',
              autoPlayAudio: typeof f.autoPlayAudio === 'boolean' ? f.autoPlayAudio : existing?.autoPlayAudio !== false,
              ctaLabel: typeof f.ctaLabel === 'string' ? f.ctaLabel.slice(0, 60) : existing?.ctaLabel || '',
              ctaUrl: safeUrl(f.ctaUrl),
              active: typeof f.active === 'boolean' ? f.active : true,
              pinned: typeof f.pinned === 'boolean' ? f.pinned : Boolean(existing?.pinned),
              expiresAt: typeof f.expiresAt === 'string' ? f.expiresAt.slice(0, 60) : existing?.expiresAt || '',
              likesCount: Math.max(
                existing?.likesCount || 0,
                typeof f.likesCount === 'number' && Number.isFinite(f.likesCount) ? Math.max(0, Math.floor(f.likesCount)) : 0
              ),
              likedDeviceIds: Array.isArray(existing?.likedDeviceIds) ? existing!.likedDeviceIds : [],
              viewsCount: Math.max(
                existing?.viewsCount || 0,
                typeof f.viewsCount === 'number' && Number.isFinite(f.viewsCount) ? Math.max(0, Math.floor(f.viewsCount)) : 0
              ),
              audioPlaysCount: Math.max(
                existing?.audioPlaysCount || 0,
                typeof f.audioPlaysCount === 'number' && Number.isFinite(f.audioPlaysCount)
                  ? Math.max(0, Math.floor(f.audioPlaysCount))
                  : 0
              ),
              createdAt: typeof f.createdAt === 'string' && f.createdAt ? f.createdAt.slice(0, 60) : existing?.createdAt || new Date().toISOString(),
              updatedAt: typeof f.updatedAt === 'string' && f.updatedAt ? f.updatedAt.slice(0, 60) : existing?.updatedAt || new Date().toISOString(),
              publishedAt: typeof f.publishedAt === 'string' && f.publishedAt ? f.publishedAt.slice(0, 60) : existing?.publishedAt || new Date().toISOString(),
              createdBy: existing?.createdBy || 'cloud',
            });
          }
        }
        draft.announcements = Array.from(byId.values()).slice(0, 100);
      }
      if (fsLeaderboard.length > 0) {
        if (!draft.leaderboardProfiles) draft.leaderboardProfiles = {};
        for (const item of fsLeaderboard) {
          const playerId = sanitizeId(item.id, 128);
          const f = item.fields;
          if (!playerId || !f) continue;
          const displayName = typeof f.displayName === 'string' ? f.displayName.trim().slice(0, 40) : '';
          if (displayName.length < 2) continue;
          const existing = draft.leaderboardProfiles[playerId];
          const fsMs = typeof f.updatedAt === 'string' ? Date.parse(f.updatedAt) || 0 : 0;
          const localMs = existing?.updatedAt ? Date.parse(existing.updatedAt) || 0 : 0;
          if (!existing || fsMs > localMs) {
            draft.leaderboardProfiles[playerId] = {
              playerId,
              playerTag: typeof f.playerTag === 'string' ? f.playerTag.slice(0, 32) : existing?.playerTag || `RKX-${playerId.slice(-4).toUpperCase()}`,
              deviceIdHash: existing?.deviceIdHash || '',
              displayName,
              avatarColor: typeof f.avatarColor === 'string' ? f.avatarColor.slice(0, 24) : existing?.avatarColor || '#06b6d4',
              isPublic: f.isPublic !== false,
              totalMocks: Math.max(existing?.totalMocks || 0, Math.floor(Number(f.totalMocks) || 0)),
              totalQuestions: Math.max(existing?.totalQuestions || 0, Math.floor(Number(f.totalQuestions) || 0)),
              totalCorrect: Math.max(existing?.totalCorrect || 0, Math.floor(Number(f.totalCorrect) || 0)),
              totalWrong: Math.max(existing?.totalWrong || 0, Math.floor(Number(f.totalWrong) || 0)),
              totalScore: Math.max(existing?.totalScore || 0, Number(f.totalScore) || 0),
              bestScore: Math.max(existing?.bestScore || 0, Number(f.bestScore) || 0),
              avgAccuracy: Math.max(0, Math.min(100, Math.round(Number(f.avgAccuracy) || existing?.avgAccuracy || 0))),
              totalUsageSeconds: Math.max(existing?.totalUsageSeconds || 0, Math.floor(Number(f.totalUsageSeconds) || 0)),
              currentStreak: Math.max(existing?.currentStreak || 0, Math.floor(Number(f.currentStreak) || 0)),
              longestStreak: Math.max(existing?.longestStreak || 0, Math.floor(Number(f.longestStreak) || 0)),
              activeDays: Math.max(existing?.activeDays || 0, Math.floor(Number(f.activeDays) || 0)),
              lastActiveDateIst: existing?.lastActiveDateIst || '',
              dailyBuckets: existing?.dailyBuckets || {},
              rankScore: Math.max(existing?.rankScore || 0, Math.round(Number(f.rankScore) || 0)),
              lastActiveAt: typeof f.lastActiveAt === 'string' && f.lastActiveAt ? f.lastActiveAt.slice(0, 60) : existing?.lastActiveAt || new Date().toISOString(),
              createdAt: existing?.createdAt || new Date().toISOString(),
              updatedAt: typeof f.updatedAt === 'string' && f.updatedAt ? f.updatedAt.slice(0, 60) : new Date().toISOString(),
            };
          }
        }
      }

      if (fsCategories) {
        const fsCatMs = typeof fsCategories.updatedAt === 'string' ? Date.parse(fsCategories.updatedAt) || 0 : 0;
        const localCatMs = draft.categorySettings?.updatedAt ? Date.parse(draft.categorySettings.updatedAt) || 0 : 0;
        if (fsCatMs >= localCatMs || localCatMs === 0) {
          draft.categorySettings = sanitizeCategorySettings(fsCategories);
        }
      }
    }).catch(() => {
      // ignore hydration race
    });
  }

  void hydrateStoreFromPublicFirestore(true);

  // ---------------------------------------------------------------------------
  // Real-Time Visitor & Device Sync Engine (SSE)
  // ---------------------------------------------------------------------------

  interface LiveVisitorClient {
    clientId: string;
    deviceId: string;
    view: string;
    userAgentShort: string;
    connectedAt: string;
    lastSeenAt: string;
    res: Response;
  }

  const liveVisitorClients = new Map<string, LiveVisitorClient>();

  function parseUaDetails(ua: string): {
    deviceType: 'mobile' | 'desktop' | 'tablet';
    browser: string;
    os: string;
    short: string;
  } {
    const clean = (ua || '').trim();
    if (!clean) return { deviceType: 'desktop', browser: 'Other', os: 'Other', short: 'Unknown Browser' };
    let deviceType: 'mobile' | 'desktop' | 'tablet' = 'desktop';
    if (/ipad|tablet|(android(?!.*mobile))/i.test(clean)) deviceType = 'tablet';
    else if (/mobi|iphone|ipod|android|opera mini|iemobile/i.test(clean)) deviceType = 'mobile';

    let os = 'Other';
    if (/android/i.test(clean)) os = 'Android';
    else if (/iphone|ipad|ipod/i.test(clean)) os = 'iOS';
    else if (/windows/i.test(clean)) os = 'Windows';
    else if (/mac os x|macintosh/i.test(clean)) os = 'macOS';
    else if (/linux/i.test(clean)) os = 'Linux';

    let browser = 'Other';
    if (/edg\//i.test(clean)) browser = 'Edge';
    else if (/opr\/|opera/i.test(clean)) browser = 'Opera';
    else if (/chrome|crios/i.test(clean)) browser = 'Chrome';
    else if (/firefox|fxios/i.test(clean)) browser = 'Firefox';
    else if (/safari/i.test(clean)) browser = 'Safari';

    return {
      deviceType,
      browser,
      os,
      short: `${browser === 'Other' ? 'Browser' : browser} · ${os === 'Other' ? 'Desktop' : os}`,
    };
  }

  function ensureTrafficStats(): TrafficStatsState {
    if (!storeState.trafficStats) {
      storeState.trafficStats = defaultTrafficStats();
    }
    const ts = storeState.trafficStats;
    const today = getIstDateKey();
    if (ts.todayDate !== today) {
      ts.todayDate = today;
      ts.todayUniqueDeviceIds = [];
      ts.hourlyToday = {};
    }
    return ts;
  }

  let trafficSaveTimer: ReturnType<typeof setTimeout> | null = null;
  function scheduleTrafficPersist() {
    if (trafficSaveTimer) return;
    trafficSaveTimer = setTimeout(() => {
      trafficSaveTimer = null;
      try {
        persistStore(storeState);
      } catch {
        // ignore transient write errors
      }
    }, 8_000);
    trafficSaveTimer.unref?.();
  }

  const lastVisitSessionByDevice = new Map<string, { visitId: string; startedAtMs: number; lastSeenMs: number }>();
  const VISIT_SESSION_WINDOW_MS = 30 * 60_000;

  function recordTrafficVisit(deviceId: string, view: string, ua: string, activated: boolean): string {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const ts = ensureTrafficStats();
    const parsedUa = parseUaDetails(ua);
    const todayKey = getIstDateKey(nowMs);
    const hourKey = getIstHourKey(nowMs);

    const prevSession = lastVisitSessionByDevice.get(deviceId);
    const isSameRecentSession = Boolean(prevSession && nowMs - prevSession.lastSeenMs < VISIT_SESSION_WINDOW_MS);

    let bucket = ts.dailyBuckets[todayKey];
    if (!bucket) {
      bucket = { visits: 0, uniqueCount: 0, peakOnline: 0 };
      ts.dailyBuckets[todayKey] = bucket;
      // Keep last 35 days only
      const sortedKeys = Object.keys(ts.dailyBuckets).sort();
      while (sortedKeys.length > 35) {
        const dropKey = sortedKeys.shift();
        if (dropKey) delete ts.dailyBuckets[dropKey];
      }
    }

    if (isSameRecentSession && prevSession) {
      prevSession.lastSeenMs = nowMs;
      const existingLog = ts.recentVisits.find((v) => v.id === prevSession.visitId);
      if (existingLog) {
        existingLog.lastSeenAt = nowIso;
        existingLog.durationSec = Math.max(existingLog.durationSec, Math.round((nowMs - Date.parse(existingLog.startedAt)) / 1000));
        existingLog.view = view;
        existingLog.activated = activated;
      }
      scheduleTrafficPersist();
      return prevSession.visitId;
    }

    const isReturning = ts.knownDeviceIds.includes(deviceId);
    if (!isReturning) {
      ts.totalUniqueVisitors += 1;
      ts.knownDeviceIds.push(deviceId);
      if (ts.knownDeviceIds.length > 5000) {
        ts.knownDeviceIds.splice(0, ts.knownDeviceIds.length - 5000);
      }
    }
    if (!ts.todayUniqueDeviceIds.includes(deviceId)) {
      ts.todayUniqueDeviceIds.push(deviceId);
      if (ts.todayUniqueDeviceIds.length > 5000) {
        ts.todayUniqueDeviceIds.splice(0, ts.todayUniqueDeviceIds.length - 5000);
      }
      bucket.uniqueCount = ts.todayUniqueDeviceIds.length;
    }

    ts.totalVisits += 1;
    bucket.visits += 1;
    ts.hourlyToday[hourKey] = (ts.hourlyToday[hourKey] || 0) + 1;
    ts.deviceBreakdown[parsedUa.deviceType] = (ts.deviceBreakdown[parsedUa.deviceType] || 0) + 1;
    ts.browserBreakdown[parsedUa.browser] = (ts.browserBreakdown[parsedUa.browser] || 0) + 1;
    ts.osBreakdown[parsedUa.os] = (ts.osBreakdown[parsedUa.os] || 0) + 1;

    const visitId = `vst_${crypto.randomBytes(6).toString('hex')}`;
    ts.recentVisits.unshift({
      id: visitId,
      deviceId,
      view,
      userAgentShort: parsedUa.short,
      deviceType: parsedUa.deviceType,
      browser: parsedUa.browser,
      os: parsedUa.os,
      startedAt: nowIso,
      lastSeenAt: nowIso,
      durationSec: 0,
      isReturning,
      activated,
    });
    if (ts.recentVisits.length > 60) {
      ts.recentVisits.length = 60;
    }

    lastVisitSessionByDevice.set(deviceId, { visitId, startedAtMs: nowMs, lastSeenMs: nowMs });
    if (lastVisitSessionByDevice.size > 5000) {
      const oldestKey = lastVisitSessionByDevice.keys().next().value;
      if (oldestKey) lastVisitSessionByDevice.delete(oldestKey);
    }

    scheduleTrafficPersist();
    return visitId;
  }

  function updateOnlinePeaksAndCounts(onlineCount: number) {
    const ts = ensureTrafficStats();
    const todayKey = getIstDateKey();
    if (!ts.dailyBuckets[todayKey]) {
      ts.dailyBuckets[todayKey] = { visits: 0, uniqueCount: ts.todayUniqueDeviceIds.length, peakOnline: 0 };
    }
    let changed = false;
    if (onlineCount > ts.peakOnline) {
      ts.peakOnline = onlineCount;
      ts.peakOnlineAt = new Date().toISOString();
      changed = true;
    }
    if (onlineCount > ts.dailyBuckets[todayKey].peakOnline) {
      ts.dailyBuckets[todayKey].peakOnline = onlineCount;
      changed = true;
    }
    if (changed) scheduleTrafficPersist();
  }

  function getUniqueOnlineCount(): number {
    const unique = new Set<string>();
    for (const c of liveVisitorClients.values()) {
      unique.add(c.deviceId);
    }
    return unique.size;
  }

  let presenceBroadcastTimer: ReturnType<typeof setTimeout> | null = null;
  function broadcastPresenceUpdate() {
    if (presenceBroadcastTimer) return;
    presenceBroadcastTimer = setTimeout(() => {
      presenceBroadcastTimer = null;
      const onlineCount = getUniqueOnlineCount();
      broadcastVisitorEvent('presence_update', {
        onlineCount,
      });
    }, 600);
    presenceBroadcastTimer.unref?.();
  }

  function formatUaShort(ua: string): string {
    return parseUaDetails(ua).short;
  }

  function broadcastVisitorEvent(
    eventName: string,
    payload: Record<string, unknown>,
    targetDeviceId = '*'
  ) {
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const [cid, client] of liveVisitorClients.entries()) {
      if (targetDeviceId !== '*' && !sameId(client.deviceId, targetDeviceId)) continue;
      try {
        client.res.write(frame);
        client.lastSeenAt = new Date().toISOString();
      } catch {
        liveVisitorClients.delete(cid);
      }
    }
  }

  function getLiveVisitorsSnapshot() {
    const byKey = new Map<
      string,
      {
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
    >();
    const bypassKeys = storeState.keySettings.keyVerificationRequired === false;
    for (const client of liveVisitorClients.values()) {
      const st = getDeviceActivationStatus(storeState, client.deviceId);
      const accessType: 'key' | 'free_access' | 'bypassed' | 'locked' = st.blocked
        ? 'locked'
        : st.activated
          ? st.activation?.accessType || 'key'
          : bypassKeys
            ? 'bypassed'
            : 'locked';
      const existing = byKey.get(client.deviceId);
      if (!existing || Date.parse(client.connectedAt) > Date.parse(existing.connectedAt)) {
        byKey.set(client.deviceId, {
          clientId: client.clientId,
          deviceId: client.deviceId,
          view: client.view,
          userAgentShort: client.userAgentShort,
          connectedAt: client.connectedAt,
          lastSeenAt: client.lastSeenAt,
          activated: Boolean(st.activated || (bypassKeys && !st.blocked)),
          accessType,
          blocked: Boolean(st.blocked),
        });
      }
    }
    return Array.from(byKey.values()).sort(
      (a, b) => Date.parse(b.connectedAt) - Date.parse(a.connectedAt)
    );
  }

  setInterval(() => {
    const nowIso = new Date().toISOString();
    for (const [cid, client] of liveVisitorClients.entries()) {
      try {
        client.res.write(`: keepalive ${nowIso}\n\n`);
      } catch {
        liveVisitorClients.delete(cid);
      }
    }
  }, 25_000).unref();

  const presenceStreamLimiter = createRateLimiter('presence', 120, 60_000);

  app.get('/api/public/presence', presenceStreamLimiter, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      onlineCount: getUniqueOnlineCount(),
    });
  });

  const sseIpCounts = new Map<string, number>();

  app.get('/api/public/events', presenceStreamLimiter, (req, res) => {
    // Cap concurrent SSE streams per IP to prevent connection exhaustion
    const connIp = getClientIp(req);
    const shouldTrackIp = !isLocalLoopbackIp(connIp);
    if (shouldTrackIp) {
      const activeCount = sseIpCounts.get(connIp) || 0;
      if (activeCount >= 10) {
        res.status(429).json({ error: 'Too many live connections from this network.' });
        return;
      }
      sseIpCounts.set(connIp, activeCount + 1);
    }
    const rawDid = sanitizeId(req.query.deviceId) || `guest_${crypto.randomBytes(4).toString('hex')}`;
    const viewRaw = typeof req.query.view === 'string' ? req.query.view.trim().slice(0, 32) : 'portal';
    const uaRaw = req.get('user-agent') || '';
    const clientId = `cli_${crypto.randomBytes(8).toString('hex')}`;
    const nowIso = new Date().toISOString();
    const safeView = viewRaw || 'portal';

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const client: LiveVisitorClient = {
      clientId,
      deviceId: rawDid,
      view: safeView,
      userAgentShort: formatUaShort(uaRaw),
      connectedAt: nowIso,
      lastSeenAt: nowIso,
      res,
    };
    liveVisitorClients.set(clientId, client);

    const bypassKeys = storeState.keySettings.keyVerificationRequired === false;
    const actSt = getDeviceActivationStatus(storeState, rawDid);
    const isActivated = Boolean(actSt.activated || (bypassKeys && !actSt.blocked));
    const visitId = recordTrafficVisit(rawDid, safeView, uaRaw, isActivated);
    const onlineCount = getUniqueOnlineCount();
    updateOnlinePeaksAndCounts(onlineCount);

    res.write(
      `event: connected\ndata: ${JSON.stringify({
        clientId,
        deviceId: rawDid,
        serverTime: nowIso,
        onlineCount,
        liveBroadcast: storeState.liveBroadcast,
        activeAnnouncements: getActivePublicAnnouncements(rawDid),
        voiceSettings: storeState.voiceSettings || defaultVoiceSettings(),
      })}\n\n`
    );
    broadcastPresenceUpdate();

    req.on('close', () => {
      liveVisitorClients.delete(clientId);
      if (shouldTrackIp) {
        const nextCount = (sseIpCounts.get(connIp) || 1) - 1;
        if (nextCount <= 0) sseIpCounts.delete(connIp);
        else sseIpCounts.set(connIp, nextCount);
      }
      const disconnectMs = Date.now();
      const visitEntry = ensureTrafficStats().recentVisits.find((v) => v.id === visitId);
      if (visitEntry) {
        visitEntry.lastSeenAt = new Date(disconnectMs).toISOString();
        visitEntry.durationSec = Math.max(
          visitEntry.durationSec,
          Math.round((disconnectMs - Date.parse(visitEntry.startedAt)) / 1000)
        );
        scheduleTrafficPersist();
      }
      const sess = lastVisitSessionByDevice.get(rawDid);
      if (sess) sess.lastSeenMs = disconnectMs;
      broadcastPresenceUpdate();
    });
  });

  app.get('/api/media/:assetId', async (req, res) => {
    const assetId = sanitizeId(req.params.assetId, 128);
    if (!assetId) {
      res.status(400).json({ error: 'Invalid asset ID' });
      return;
    }

    const sendImageBytes = (mimeType: string, buf: Buffer) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', 'sandbox');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.type(mimeType).send(buf);
    };

    const cached = mediaMemoryCache.get(assetId);
    if (cached && Date.now() < cached.expiresAt) {
      sendImageBytes(cached.mimeType, cached.buf);
      return;
    }

    // Check disk cache
    for (const [ext, mime] of [
      ['webp', 'image/webp'],
      ['jpg', 'image/jpeg'],
      ['png', 'image/png'],
      ['gif', 'image/gif'],
    ] as const) {
      const candidate = path.resolve(UPLOADS_DIR, `${assetId}.${ext}`);
      if (candidate.startsWith(path.resolve(UPLOADS_DIR) + path.sep) && fs.existsSync(candidate)) {
        try {
          const buf = fs.readFileSync(candidate);
          if (verifyImageMagicBytes(buf, ext)) {
            mediaMemoryCache.set(assetId, { mimeType: mime, buf, expiresAt: Date.now() + 30 * 60_000 });
            sendImageBytes(mime, buf);
            return;
          }
        } catch {
          // continue to Firestore lookup
        }
      }
    }

    // Fetch from persistent Firestore publicAssets/{assetId}
    const docFields = await fetchPublicFirestoreDoc('publicAssets', assetId);
    const mimeType = typeof docFields?.mimeType === 'string' ? docFields.mimeType : '';
    const dataBase64 = typeof docFields?.dataBase64 === 'string' ? docFields.dataBase64 : '';
    const ext = mimeToExt(mimeType);
    if (ext && dataBase64) {
      const buf = Buffer.from(dataBase64, 'base64');
      if (buf.length > 0 && buf.length <= 480_000 && verifyImageMagicBytes(buf, ext)) {
        if (mediaMemoryCache.size > 60) {
          const oldest = mediaMemoryCache.keys().next().value;
          if (oldest) mediaMemoryCache.delete(oldest);
        }
        mediaMemoryCache.set(assetId, { mimeType, buf, expiresAt: Date.now() + 30 * 60_000 });
        try {
          if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true, mode: 0o700 });
          fs.writeFileSync(path.resolve(UPLOADS_DIR, `${assetId}.${ext}`), buf, { mode: 0o600 });
        } catch {
          // non-fatal disk cache failure
        }
        sendImageBytes(mimeType, buf);
        return;
      }
    }

    res.status(404).json({ error: 'Media asset not found.' });
  });

  // Serve uploaded assets with sandbox + nosniff headers, plus safe default fallback if ephemeral disk was reset
  app.use(
    '/uploads',
    (_req, res, next) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', 'sandbox');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
      res.setHeader('X-Robots-Tag', 'noindex, noarchive, nosnippet, noimageindex');
      next();
    },
    express.static(UPLOADS_DIR, { maxAge: '7d', dotfiles: 'deny' }),
    (req, res) => {
      const requested = path.basename(req.path || '');
      const fallbackLogoPath = path.resolve(process.cwd(), 'public', 'assets', 'raavankingx-logo.jpg');
      const fallbackHeroPath = path.resolve(process.cwd(), 'public', 'assets', 'raavankingx-hero.jpg');
      if (/^(logo|loading_logo|owner_photo)_/i.test(requested) && fs.existsSync(fallbackLogoPath)) {
        res.setHeader('Cache-Control', 'no-cache');
        res.type('image/jpeg').sendFile(fallbackLogoPath);
        return;
      }
      if (/^(banner|activation_photo|announcement)_/i.test(requested) && fs.existsSync(fallbackHeroPath)) {
        res.setHeader('Cache-Control', 'no-cache');
        res.type('image/jpeg').sendFile(fallbackHeroPath);
        return;
      }
      res.status(404).json({ error: 'Uploaded asset not found.' });
    }
  );

  const publicApiLimiter = createRateLimiter('public', 240, 60_000);
  const statusPollLimiter = createRateLimiter('status_poll', 300, 60_000);
  const sessionStartLimiter = createRateLimiter('session_start', 20, 10 * 60_000);
  const activateLimiter = createRateLimiter('activate', 30, 5 * 60_000);
  const adminLimiter = createRateLimiter('admin', 240, 60_000);

  const contentScrapeBuckets = new Map<string, number[]>();
  const contentScrapeLimiter: express.RequestHandler = (req, res, next) => {
    const ip = getClientIp(req);
    if (isLocalLoopbackIp(ip)) {
      next();
      return;
    }
    const maxPerMin = storeState.securityShield?.underAttackMode ? 18 : 45;
    const now = Date.now();
    if (contentScrapeBuckets.size > 4000) {
      pruneRateMap(contentScrapeBuckets, 60_000);
    }
    const hits = (contentScrapeBuckets.get(ip) || []).filter((ts) => now - ts < 60_000);
    if (hits.length >= maxPerMin) {
      shieldStats.totalRateBlocked += 1;
      recordShieldEvent(
        ip,
        'SURGE',
        `Bulk content scrape limit exceeded (${maxPerMin}/min)`,
        req.path || '/api/',
        2,
        storeState.securityShield?.autoBanMinutes || 15
      );
      res.setHeader('Retry-After', '60');
      res.status(429).json({
        error: 'Rate limit exceeded. Automated bulk downloading is blocked.',
        code: 'SCRAPE_RATE_LIMIT',
      });
      return;
    }
    hits.push(now);
    contentScrapeBuckets.set(ip, hits);
    next();
  };

  // Real NCERT Textbook PDF Catalog & Streaming Proxy (strictly allowlisted by server-side bookId/chapter)
  interface NcertChapterEntry {
    index: number;
    name: string;
    pdf: string;
  }
  interface NcertBookEntry {
    id: string;
    bookName: string;
    classNum: string;
    subject: string;
    image: string;
    chapters: NcertChapterEntry[];
  }
  interface NcertCatalogFile {
    sourceUrl: string;
    extractedAt: string;
    totalBooks: number;
    totalChapters: number;
    books: NcertBookEntry[];
  }

  let ncertCache: {
    sourceUrl: string;
    totalBooks: number;
    totalChapters: number;
    classes: string[];
    subjects: string[];
    booksMap: Map<string, NcertBookEntry>;
    summaryList: Array<{
      id: string;
      bookName: string;
      classNum: string;
      subject: string;
      hasCover: boolean;
      coverUrl: string;
      chaptersCount: number;
    }>;
  } | null = null;

  function isAllowedCompetishunAssetUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      return (
        parsed.protocol === 'https:' &&
        parsed.hostname === 'competishun.com' &&
        parsed.pathname.startsWith('/wp-content/uploads/') &&
        !parsed.pathname.includes('..')
      );
    } catch {
      return false;
    }
  }

  function loadNcertCatalog() {
    if (ncertCache) return ncertCache;
    const catalogPath = path.resolve(process.cwd(), 'data', 'ncert-books.json');
    if (!fs.existsSync(catalogPath)) {
      return null;
    }
    const parsed = JSON.parse(fs.readFileSync(catalogPath, 'utf8')) as NcertCatalogFile;
    const booksMap = new Map<string, NcertBookEntry>();
    const classSet = new Set<string>();
    const subjectSet = new Set<string>();
    const summaryList: Array<{
      id: string;
      bookName: string;
      classNum: string;
      subject: string;
      hasCover: boolean;
      coverUrl: string;
      chaptersCount: number;
    }> = [];
    let totalChapters = 0;

    for (const book of Array.isArray(parsed.books) ? parsed.books : []) {
      const id = String(book?.id || '').trim();
      if (!/^\d{1,12}$/.test(id)) continue;
      const validChapters = (Array.isArray(book?.chapters) ? book.chapters : [])
        .filter((ch) => ch && typeof ch.pdf === 'string' && isAllowedCompetishunAssetUrl(ch.pdf) && ch.pdf.toLowerCase().endsWith('.pdf'))
        .map((ch, idx) => ({
          index: idx,
          name: String(ch.name || `Chapter ${idx + 1}`).trim() || `Chapter ${idx + 1}`,
          pdf: ch.pdf.trim(),
        }));
      if (validChapters.length === 0) continue;
      const image = typeof book?.image === 'string' && isAllowedCompetishunAssetUrl(book.image) ? book.image.trim() : '';
      const entry: NcertBookEntry = {
        id,
        bookName: String(book?.bookName || 'NCERT Book').trim(),
        classNum: String(book?.classNum || '').trim(),
        subject: String(book?.subject || 'General').trim(),
        image,
        chapters: validChapters,
      };
      booksMap.set(id, entry);
      if (entry.classNum) classSet.add(entry.classNum);
      if (entry.subject) subjectSet.add(entry.subject);
      totalChapters += validChapters.length;
      summaryList.push({
        id: entry.id,
        bookName: entry.bookName,
        classNum: entry.classNum,
        subject: entry.subject,
        hasCover: Boolean(entry.image),
        coverUrl: entry.image,
        chaptersCount: validChapters.length,
      });
    }

    ncertCache = {
      sourceUrl: parsed.sourceUrl || 'https://competishun.com/ncert-textbook-pdf/',
      totalBooks: summaryList.length,
      totalChapters,
      classes: [...classSet].sort((a, b) => Number(b) - Number(a)),
      subjects: [...subjectSet].sort((a, b) => a.localeCompare(b)),
      booksMap,
      summaryList,
    };
    return ncertCache;
  }

  function makeSafePdfDownloadFilename(bookName: string, classNum: string, chapterName: string): { ascii: string; utf8: string } {
    const cleanBase = `NCERT_Class${classNum || 'X'}_${bookName}_${chapterName}`
      .replace(/[\r\n\t/\\:*?"<>|]+/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 120);
    const asciiBase = cleanBase.replace(/[^\x20-\x7E]+/g, '').replace(/_+/g, '_').replace(/^_|_$/g, '') || 'NCERT_Chapter';
    const utf8 = `${cleanBase || 'NCERT_Chapter'}.pdf`;
    const ascii = `${asciiBase.slice(0, 100)}.pdf`;
    return { ascii, utf8 };
  }

  app.get('/api/ncert/catalog', publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, (_req, res) => {
    try {
      const cat = loadNcertCatalog();
      if (!cat) {
        res.status(503).json({ error: 'NCERT catalog is not available on the server.' });
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.json({
        sourceUrl: cat.sourceUrl,
        totalBooks: cat.totalBooks,
        totalChapters: cat.totalChapters,
        totalSubjects: cat.subjects.length,
        classes: cat.classes,
        subjects: cat.subjects,
        books: cat.summaryList,
      });
    } catch {
      res.status(500).json({ error: 'Failed to load NCERT catalog.' });
    }
  });

  app.get('/api/ncert/books/:bookId', publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, (req, res) => {
    try {
      const bookId = String(req.params.bookId || '').trim();
      if (!/^\d{1,12}$/.test(bookId)) {
        res.status(400).json({ error: 'Invalid book ID.' });
        return;
      }
      const cat = loadNcertCatalog();
      const book = cat?.booksMap.get(bookId);
      if (!book) {
        res.status(404).json({ error: 'NCERT book not found.' });
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.json({
        id: book.id,
        bookName: book.bookName,
        classNum: book.classNum,
        subject: book.subject,
        hasCover: Boolean(book.image),
        coverUrl: book.image,
        chaptersCount: book.chapters.length,
        chapters: book.chapters.map((ch) => ({
          index: ch.index,
          name: ch.name,
          directUrl: ch.pdf,
          viewUrl: `/api/ncert/pdf?bookId=${encodeURIComponent(book.id)}&chapter=${ch.index}&mode=inline`,
          downloadUrl: `/api/ncert/pdf?bookId=${encodeURIComponent(book.id)}&chapter=${ch.index}&mode=download`,
        })),
      });
    } catch {
      res.status(500).json({ error: 'Failed to load NCERT book details.' });
    }
  });

  app.get('/api/ncert/cover', publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (req, res) => {
    const bookId = String(req.query.bookId || '').trim();
    if (!/^\d{1,12}$/.test(bookId)) {
      res.status(400).end();
      return;
    }
    const cat = loadNcertCatalog();
    const book = cat?.booksMap.get(bookId);
    if (!book || !book.image || !isAllowedCompetishunAssetUrl(book.image)) {
      res.status(404).end();
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    req.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    try {
      const upstream = await fetch(book.image, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Referer: 'https://competishun.com/ncert-textbook-pdf/',
          Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8',
        },
      });
      if (!upstream.ok || !upstream.body) {
        res.status(404).end();
        return;
      }
      const ct = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!ct.startsWith('image/')) {
        res.status(415).end();
        return;
      }
      res.setHeader('Content-Type', ct.split(';')[0]);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=604800');
      const len = upstream.headers.get('content-length');
      if (len && /^\d+$/.test(len)) {
        res.setHeader('Content-Length', len);
      }
      Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream).on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      }).pipe(res);
    } catch {
      if (!res.headersSent) res.status(502).end();
      else res.end();
    } finally {
      clearTimeout(timeout);
    }
  });

  app.get('/api/ncert/pdf', contentScrapeLimiter, publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (req, res) => {
    const bookId = String(req.query.bookId || '').trim();
    const chapterRaw = String(req.query.chapter ?? '').trim();
    const mode = req.query.mode === 'download' ? 'download' : 'inline';
    if (!/^\d{1,12}$/.test(bookId) || !/^\d{1,4}$/.test(chapterRaw)) {
      res.status(400).json({ error: 'Invalid bookId or chapter parameter.' });
      return;
    }
    const chapterIdx = Number(chapterRaw);
    const cat = loadNcertCatalog();
    const book = cat?.booksMap.get(bookId);
    const chapter = book?.chapters[chapterIdx];
    if (!book || !chapter || !isAllowedCompetishunAssetUrl(chapter.pdf)) {
      res.status(404).json({ error: 'PDF chapter not found.' });
      return;
    }

    const reqHeaders: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      Referer: 'https://competishun.com/ncert-textbook-pdf/',
      Accept: 'application/pdf,*/*;q=0.8',
    };
    const rangeHdr = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
    if (mode === 'inline' && /^bytes=\d*-\d*$/.test(rangeHdr)) {
      reqHeaders.Range = rangeHdr;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    req.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    try {
      const upstream = await fetch(chapter.pdf, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: reqHeaders,
      });
      if ((upstream.status !== 200 && upstream.status !== 206) || !upstream.body) {
        res.status(upstream.status === 404 ? 404 : 502).json({ error: 'Upstream PDF could not be retrieved.' });
        return;
      }
      const ct = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('pdf') && !ct.includes('octet-stream')) {
        res.status(415).json({ error: 'Upstream resource is not a PDF.' });
        return;
      }

      const { ascii, utf8 } = makeSafePdfDownloadFilename(book.bookName, book.classNum, chapter.name);
      const disp = mode === 'download' ? 'attachment' : 'inline';
      res.status(upstream.status);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', `${disp}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(utf8)}`);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      const len = upstream.headers.get('content-length');
      if (len && /^\d+$/.test(len)) {
        res.setHeader('Content-Length', len);
      }
      const contentRange = upstream.headers.get('content-range');
      if (contentRange && /^bytes \d+-\d+\/(\d+|\*)$/.test(contentRange)) {
        res.setHeader('Content-Range', contentRange);
      }
      Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream).on('error', () => {
        if (!res.headersSent) res.status(502).json({ error: 'Stream interrupted.' });
        else res.end();
      }).pipe(res);
    } catch {
      if (!res.headersSent) res.status(502).json({ error: 'Failed to stream PDF.' });
      else res.end();
    } finally {
      clearTimeout(timeout);
    }
  });

  // =========================================================================
  // RaavanKingX Digital Books, PYQs & Sandboxed Chapter Reader (Protected)
  // =========================================================================
  const RKX_BOOKS_UPSTREAM_ORIGIN = 'https://pwxbooks.pages.dev';
  const ALLOWED_RKX_BOOK_HOSTS = new Set(['pwxbooks.pages.dev', 'static.pw.live']);
  const RKX_BOOK_SUBJECT_MAP: Record<string, string> = {
    '67726dcaf5afe87e4e4bc903': 'Physics',
    '67726ddef5afe87e4e4bc906': 'Chemistry',
    '67726de3f5afe87e4e4bc909': 'Biology',
    '682ac477c42a98eb879f940a': 'Maths',
    '682ac489c42a98eb879f940b': 'Social Science',
    '682ac49dc42a98eb879f940c': 'Science',
    '691d64b5a61587addd7dc291': 'English',
  };
  const RKX_BOOK_FETCH_HEADERS = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Referer: 'https://pwxbooks.pages.dev/',
    Accept: 'application/json,text/plain,*/*',
  };

  function isValidRkxHexId(value: string): boolean {
    return /^[a-f0-9]{16,32}$/i.test(value);
  }

  function isAllowedRkxBookAssetUrl(raw: string, requireStaticHost = false): boolean {
    if (!raw || typeof raw !== 'string') return false;
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== 'https:') return false;
      if (parsed.username || parsed.password) return false;
      if (parsed.port && parsed.port !== '443') return false;
      const host = parsed.hostname.toLowerCase();
      if (requireStaticHost ? host !== 'static.pw.live' : !ALLOWED_RKX_BOOK_HOSTS.has(host)) {
        return false;
      }
      if (parsed.pathname.includes('..') || parsed.pathname.includes('\\')) return false;
      return true;
    } catch {
      return false;
    }
  }

  function getActiveBrandLabel(): string {
    const raw = (storeState.siteSettings.brandName || 'RaavanKingX').trim();
    return raw || 'RaavanKingX';
  }

  function scrubRkxBrand(input: unknown, brand = getActiveBrandLabel()): string {
    if (typeof input !== 'string' || !input) return '';
    return input
      .replace(/https?:\/\/(?:www\.)?(?:pwxbooks\.pages\.dev|pwxstudy\.site|pw\.live|pwskills\.com)\S*/gi, '')
      .replace(/\b(?:pwxstudy\.site|pwxbooks\.pages\.dev|pw\s*books?\s*app|pwx\s*books?|pw\s*books?|physics\s*wallah|physicswallah|pw\s*digital\s*book|pw\s*live)\b/gi, brand)
      .replace(/\bpwx\b/gi, brand)
      .replace(/\bPW\b/g, brand)
      .replace(new RegExp(`(${brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})(?:\\s+\\1)+`, 'gi'), brand)
      .replace(/\s*\|\s*$/, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  function detectRasterImageMime(buf: Buffer): string | null {
    if (!buf || buf.byteLength < 12) return null;
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      return 'image/png';
    }
    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return 'image/jpeg';
    }
    // GIF: GIF87a / GIF89a
    if (
      buf[0] === 0x47 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x38 &&
      (buf[4] === 0x37 || buf[4] === 0x39) &&
      buf[5] === 0x61
    ) {
      return 'image/gif';
    }
    // WebP: RIFF....WEBP
    if (
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    ) {
      return 'image/webp';
    }
    return null;
  }

  function extractSafeYoutubeEmbedUrl(raw: unknown): string {
    if (typeof raw !== 'string' || !raw.trim()) return '';
    try {
      const u = new URL(raw.trim());
      if (u.protocol !== 'https:') return '';
      const host = u.hostname.toLowerCase();
      let videoId = '';
      if (host === 'youtu.be') {
        videoId = u.pathname.replace(/^\/+/, '').split('/')[0] || '';
      } else if (host === 'www.youtube.com' || host === 'youtube.com' || host === 'www.youtube-nocookie.com') {
        if (u.pathname.startsWith('/embed/')) {
          videoId = u.pathname.slice('/embed/'.length).split('/')[0] || '';
        } else {
          videoId = u.searchParams.get('v') || '';
        }
      }
      if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return '';
      return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`;
    } catch {
      return '';
    }
  }

  async function checkRkxExerciseAvailable(testId: string): Promise<boolean> {
    if (!isValidRkxHexId(testId)) return false;
    const cacheKey = `rkx_ex_avail_${testId}`;
    const cached = getCachedPortal<boolean>(cacheKey);
    if (typeof cached === 'boolean') return cached;
    try {
      const r = await fetch(`${RKX_BOOKS_UPSTREAM_ORIGIN}/data/exercises/${testId}.json`, {
        method: 'HEAD',
        redirect: 'error',
        headers: RKX_BOOK_FETCH_HEADERS,
        signal: AbortSignal.timeout(3500),
      });
      const ct = (r.headers.get('content-type') || '').toLowerCase();
      const ok = r.ok && ct.includes('application/json');
      setCachedPortal(cacheKey, ok, ok ? 60 * 60_000 : 10 * 60_000);
      return ok;
    } catch {
      return false;
    }
  }

  function stripHtmlToPlainText(html: unknown, brand = getActiveBrandLabel()): string {
    if (typeof html !== 'string' || !html) return '';
    const text = html
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;/gi, "'")
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return scrubRkxBrand(text, brand);
  }

  function toRkxProxiedAssetUrl(rawUrl: unknown): string {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '';
    const trimmed = rawUrl.trim();
    if (!isAllowedRkxBookAssetUrl(trimmed, true)) return '';
    return `/api/rkx-books/asset?url=${encodeURIComponent(trimmed)}`;
  }

  function inferRkxSubject(subjectId: string, title: string): string {
    if (subjectId && RKX_BOOK_SUBJECT_MAP[subjectId]) {
      return RKX_BOOK_SUBJECT_MAP[subjectId];
    }
    const lower = (title || '').toLowerCase();
    if (lower.includes('physic')) return 'Physics';
    if (lower.includes('chem')) return 'Chemistry';
    if (lower.includes('bio') || lower.includes('botany') || lower.includes('zoology')) return 'Biology';
    if (lower.includes('math') || lower.includes('ganit')) return 'Maths';
    if (lower.includes('english') || lower.includes('flight') || lower.includes('footprint')) return 'English';
    if (lower.includes('history') || lower.includes('civics') || lower.includes('geograph') || lower.includes('econom') || lower.includes('politic') || lower.includes('india')) {
      return 'Social Science';
    }
    if (lower.includes('science')) return 'Science';
    return 'General';
  }

  function guessImageMimeFromPath(filePath: string): string | null {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.png') return 'image/png';
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    if (ext === '.webp') return 'image/webp';
    if (ext === '.gif') return 'image/gif';
    if (ext === '.svg') return 'image/svg+xml';
    return null;
  }

  async function fetchRkxBooksUpstreamJson<T>(url: string, cacheKey: string, ttlMs = 15 * 60_000): Promise<T> {
    const cached = getCachedPortal<T>(cacheKey);
    if (cached) return cached;
    if (!isAllowedRkxBookAssetUrl(url, false)) {
      throw new Error('Blocked non-allowlisted upstream host.');
    }
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      headers: RKX_BOOK_FETCH_HEADERS,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      throw new Error(`Upstream HTTP ${res.status}`);
    }
    const data = (await res.json()) as T;
    setCachedPortal(cacheKey, data, ttlMs);
    return data;
  }

  app.get('/api/rkx-books/catalog', contentScrapeLimiter, publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (_req, res) => {
    try {
      const brand = getActiveBrandLabel();
      const rawBooks = await fetchRkxBooksUpstreamJson<Array<Record<string, unknown>>>(
        `${RKX_BOOKS_UPSTREAM_ORIGIN}/data/books.json`,
        'rkx_books_raw_catalog',
        30 * 60_000
      );
      if (!Array.isArray(rawBooks)) {
        res.status(502).json({ error: 'Invalid catalog response.' });
        return;
      }

      const classSet = new Set<string>();
      const subjectSet = new Set<string>();
      const examSet = new Set<string>();
      let questionBankCount = 0;
      let textbookCount = 0;

      const books = rawBooks
        .filter((b) => b && typeof b._id === 'string' && isValidRkxHexId(b._id) && b.status !== 'INACTIVE')
        .map((b) => {
          const id = String(b._id);
          const rawTitle = String(b.title || 'Digital Book');
          const title = scrubRkxBrand(rawTitle, brand);
          const rawSubtitle = typeof b.subTitle === 'string' ? scrubRkxBrand(b.subTitle, brand) : '';
          const rawAuthor = typeof b.author === 'string' ? scrubRkxBrand(b.author, brand) : brand;
          const author = !rawAuthor || /^pw$/i.test(rawAuthor) ? brand : rawAuthor;
          const bookType = b.bookType === 'QUESTION_BANK' ? 'QUESTION_BANK' : 'TEXTBOOK';
          if (bookType === 'QUESTION_BANK') questionBankCount += 1;
          else textbookCount += 1;

          const subjectId = typeof b.subjectId === 'string' ? b.subjectId : '';
          const subject = inferRkxSubject(subjectId, rawTitle);
          subjectSet.add(subject);

          const classes = Array.isArray(b.classes)
            ? b.classes.map((c) => String(c).trim()).filter(Boolean)
            : [];
          classes.forEach((c) => classSet.add(c));

          const exams = Array.isArray(b.exams)
            ? b.exams.map((e) => scrubRkxBrand(String(e).trim(), brand)).filter(Boolean)
            : [];
          exams.forEach((e) => examSet.add(e));

          const boards = Array.isArray(b.boards)
            ? b.boards.map((bd) => scrubRkxBrand(String(bd).trim(), brand)).filter(Boolean)
            : [];

          const coverObj = b.coverImage && typeof b.coverImage === 'object' ? (b.coverImage as Record<string, unknown>) : null;
          const rawCoverUrl = coverObj && typeof coverObj.fullUrl === 'string' ? coverObj.fullUrl : '';
          const coverUrl = toRkxProxiedAssetUrl(rawCoverUrl);

          const darkColors = b.darkModeColors && typeof b.darkModeColors === 'object' ? (b.darkModeColors as Record<string, unknown>) : null;
          const lightColors = b.lightModeColors && typeof b.lightModeColors === 'object' ? (b.lightModeColors as Record<string, unknown>) : null;

          const parsedChapters = Number.parseInt(String(b.noOfChapters || '0'), 10);

          return {
            id,
            title,
            subtitle: rawSubtitle,
            author,
            bookType,
            subject,
            classes,
            displayClass: scrubRkxBrand(String(b.displayClass || ''), brand),
            exams,
            boards,
            edition: scrubRkxBrand(String(b.edition || ''), brand),
            chaptersCount: Number.isFinite(parsedChapters) && parsedChapters > 0 ? parsedChapters : 0,
            coverUrl,
            accentDark: typeof darkColors?.darkShade === 'string' ? darkColors.darkShade : '#0e7490',
            accentLight: typeof lightColors?.lightShade === 'string' ? lightColors.lightShade : '#f0f9ff',
            displayOrder: Number(b.displayOrder || 999),
          };
        })
        .sort((a, b) => {
          if (a.bookType !== b.bookType) return a.bookType === 'QUESTION_BANK' ? -1 : 1;
          return a.displayOrder - b.displayOrder;
        });

      const classOrder = (c: string) => {
        if (c === '12+') return 13;
        const n = Number.parseInt(c, 10);
        return Number.isFinite(n) ? n : 99;
      };

      res.setHeader('Cache-Control', 'private, max-age=600');
      res.json({
        brandName: brand,
        totalBooks: books.length,
        questionBankCount,
        textbookCount,
        classes: Array.from(classSet).sort((a, b) => classOrder(a) - classOrder(b)),
        subjects: Array.from(subjectSet).sort(),
        exams: Array.from(examSet).sort(),
        books,
      });
    } catch {
      res.status(502).json({ error: 'Failed to load RaavanKingX Digital Books catalog.' });
    }
  });

  app.get('/api/rkx-books/books/:bookId/chapters', contentScrapeLimiter, publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (req, res) => {
    try {
      const bookId = String(req.params.bookId || '').trim();
      if (!isValidRkxHexId(bookId)) {
        res.status(400).json({ error: 'Invalid book ID.' });
        return;
      }
      const brand = getActiveBrandLabel();
      const rawChapters = await fetchRkxBooksUpstreamJson<Array<Record<string, unknown>>>(
        `${RKX_BOOKS_UPSTREAM_ORIGIN}/data/chapters/${bookId}.json`,
        `rkx_books_chapters_${bookId}`,
        30 * 60_000
      );
      if (!Array.isArray(rawChapters)) {
        res.status(404).json({ error: 'Book chapters not found.' });
        return;
      }

      const chapters = rawChapters
        .filter((ch) => ch && typeof ch._id === 'string' && isValidRkxHexId(ch._id))
        .map((ch, idx) => {
          const id = String(ch._id);
          const title = scrubRkxBrand(String(ch.title || `Chapter ${idx + 1}`), brand);
          const readingDetails = ch.readingDetails && typeof ch.readingDetails === 'object' ? (ch.readingDetails as Record<string, unknown>) : null;
          const bookAssetUrl = readingDetails && typeof readingDetails.bookUrl === 'string' ? readingDetails.bookUrl.trim() : '';
          const lowerAssetUrl = bookAssetUrl.toLowerCase().split('?')[0];
          const isValidAsset = Boolean(bookAssetUrl && isAllowedRkxBookAssetUrl(bookAssetUrl, true));
          const isPdf = isValidAsset && lowerAssetUrl.endsWith('.pdf');
          const isZip = isValidAsset && lowerAssetUrl.endsWith('.zip');
          const readerType: 'pdf' | 'html' | '' = isPdf ? 'pdf' : isZip ? 'html' : '';
          const hasReader = Boolean(readerType);

          const importanceList = Array.isArray(ch.importance) ? (ch.importance as Array<Record<string, unknown>>) : [];
          let importanceSummary = '';
          const graphs: Array<{
            exam: string;
            title: string;
            data: Array<{ label: string; value: number }>;
          }> = [];

          for (const imp of importanceList) {
            if (!importanceSummary && typeof imp.text === 'string') {
              importanceSummary = stripHtmlToPlainText(imp.text, brand);
            }
            const examLabel = scrubRkxBrand(String(imp.exams || ''), brand);
            const rawGraphs = Array.isArray(imp.graphs) ? (imp.graphs as Array<Record<string, unknown>>) : [];
            for (const g of rawGraphs) {
              const gData = Array.isArray(g.data) ? (g.data as Array<Record<string, unknown>>) : [];
              const parsedPoints = gData
                .map((pt) => ({
                  label: scrubRkxBrand(String(pt.xAxis ?? pt.label ?? ''), brand),
                  value: Number(pt.yAxis ?? pt.value ?? 0),
                }))
                .filter((pt) => pt.label && Number.isFinite(pt.value));
              if (parsedPoints.length > 0) {
                graphs.push({
                  exam: examLabel || 'Exam',
                  title: scrubRkxBrand(String(g.title || 'Year-wise PYQs'), brand),
                  data: parsedPoints.slice(-12),
                });
              }
            }
          }

          const seenTestIds = new Set<string>();
          const exercises: Array<{
            testId: string;
            title: string;
            category: 'pyq' | 'exemplar' | 'mcq' | 'solution' | 'practice';
            questionCount: number;
            available: boolean;
          }> = [];

          const pushExercise = (
            rawTestId: unknown,
            title: string,
            category: 'pyq' | 'exemplar' | 'mcq' | 'solution' | 'practice',
            countRaw: unknown
          ) => {
            const testId = typeof rawTestId === 'string' ? rawTestId.trim() : '';
            if (!isValidRkxHexId(testId) || seenTestIds.has(testId)) return;
            seenTestIds.add(testId);
            const qCount = Number(countRaw || 0);
            exercises.push({
              testId,
              title: scrubRkxBrand(title, brand),
              category,
              questionCount: Number.isFinite(qCount) && qCount > 0 ? qCount : 0,
              available: true,
            });
          };

          if (Array.isArray(ch.combinedTestsWithType)) {
            for (const item of ch.combinedTestsWithType as Array<Record<string, unknown>>) {
              const tLabel = String(item.type || 'Practice Test');
              const lower = tLabel.toLowerCase();
              const cat: 'pyq' | 'exemplar' | 'mcq' | 'solution' | 'practice' = lower.includes('pyq')
                ? 'pyq'
                : lower.includes('exempl')
                ? 'exemplar'
                : lower.includes('solution')
                ? 'solution'
                : lower.includes('mcq')
                ? 'mcq'
                : 'practice';
              pushExercise(item.testId, tLabel, cat, item.numberOfQuestions);
            }
          }
          if (Array.isArray(ch.customPracticeSet)) {
            for (const item of ch.customPracticeSet as Array<Record<string, unknown>>) {
              pushExercise(item.testId, String(item.name || 'Rankers Quiz Set'), 'practice', item.numberOfQuestions);
            }
          }
          if (Array.isArray(ch.pyq)) {
            for (const item of ch.pyq as Array<Record<string, unknown>>) {
              const examTypes = Array.isArray(item.type) ? item.type.map(String).join(' / ') : '';
              pushExercise(item.testId, examTypes ? `${examTypes} PYQs` : 'PYQ Practice', 'pyq', item.numberOfQuestions);
            }
          }
          if (Array.isArray(ch.exempler)) {
            for (const item of ch.exempler as Array<Record<string, unknown>>) {
              pushExercise(item.testId, 'Exemplar Problems', 'exemplar', item.numberOfQuestions);
            }
          }
          if (Array.isArray(ch.ncertLineByLineMcq)) {
            for (const item of ch.ncertLineByLineMcq as Array<Record<string, unknown>>) {
              pushExercise(item.testId, 'Line-by-Line MCQs', 'mcq', item.numberOfQuestions);
            }
          }
          if (Array.isArray(ch.ncertSolutions)) {
            for (const item of ch.ncertSolutions as Array<Record<string, unknown>>) {
              pushExercise(item.testId, 'Textbook Solutions', 'solution', item.numberOfQuestions);
            }
          }
          if (Array.isArray(ch.practiceSet)) {
            for (const item of ch.practiceSet as Array<Record<string, unknown>>) {
              pushExercise(item.testId, String(item.name || 'Practice Set'), 'practice', item.numberOfQuestions);
            }
          }
          if (Array.isArray(ch.readSet)) {
            for (const item of ch.readSet as Array<Record<string, unknown>>) {
              pushExercise(item.testId, 'Solved Question Set', 'practice', item.numberOfQuestions);
            }
          }

          return {
            id,
            chapterNumber: Number(ch.displayChapterNumber || ch.displayOrder || idx + 1),
            title,
            hasReader,
            readerType,
            readerUrl: isPdf
              ? `/api/rkx-books/pdf/${encodeURIComponent(bookId)}/${encodeURIComponent(id)}?mode=inline`
              : isZip
              ? `/api/rkx-books/chapter-reader/${encodeURIComponent(bookId)}/${encodeURIComponent(id)}`
              : '',
            downloadPdfUrl: isPdf
              ? `/api/rkx-books/pdf/${encodeURIComponent(bookId)}/${encodeURIComponent(id)}?mode=download`
              : '',
            totalPages: Number(ch.totalPageCount || 0),
            importanceSummary,
            graphs,
            totalExerciseQuestions: exercises.reduce((sum, e) => sum + e.questionCount, 0),
            exercises,
            displayOrder: Number(ch.displayOrder || idx + 1),
          };
        })
        .sort((a, b) => a.displayOrder - b.displayOrder);

      // Probe real availability of unique exercises (up to 40 at a time, cached 60 min) so dead SPA-fallback buttons are excluded
      const uniqueTestIds = Array.from(new Set(chapters.flatMap((c) => c.exercises.map((e) => e.testId))));
      const availMap = new Map<string, boolean>();
      const BATCH = 12;
      for (let i = 0; i < Math.min(uniqueTestIds.length, 96); i += BATCH) {
        const slice = uniqueTestIds.slice(i, i + BATCH);
        const results = await Promise.all(slice.map((tid) => checkRkxExerciseAvailable(tid).then((ok) => [tid, ok] as const)));
        for (const [tid, ok] of results) availMap.set(tid, ok);
      }

      let availableExerciseCount = 0;
      const verifiedChapters = chapters.map((c) => {
        const updatedExercises = c.exercises
          .map((e) => ({
            ...e,
            available: availMap.has(e.testId) ? Boolean(availMap.get(e.testId)) : true,
          }))
          .filter((e) => e.available);
        availableExerciseCount += updatedExercises.length;
        return {
          ...c,
          exercises: updatedExercises,
          totalExerciseQuestions: updatedExercises.reduce((sum, e) => sum + e.questionCount, 0),
        };
      });

      res.setHeader('Cache-Control', 'private, max-age=600');
      res.json({
        brandName: brand,
        bookId,
        totalChapters: verifiedChapters.length,
        availableExerciseCount,
        chapters: verifiedChapters,
      });
    } catch {
      res.status(502).json({ error: 'Failed to load chapters for this book.' });
    }
  });

  app.get('/api/rkx-books/exercises/:testId', contentScrapeLimiter, publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (req, res) => {
    try {
      const testId = String(req.params.testId || '').trim();
      if (!isValidRkxHexId(testId)) {
        res.status(400).json({ error: 'Invalid exercise ID.' });
        return;
      }
      const brand = getActiveBrandLabel();
      const rawEx = await fetchRkxBooksUpstreamJson<Record<string, unknown>>(
        `${RKX_BOOKS_UPSTREAM_ORIGIN}/data/exercises/${testId}.json`,
        `rkx_books_exercise_${testId}`,
        30 * 60_000
      );
      if (!rawEx || typeof rawEx !== 'object' || !Array.isArray(rawEx.sections)) {
        res.status(404).json({ error: 'This real exercise set is not yet available from the archive.' });
        return;
      }

      // Resolve optional comprehension passages
      const compMap = new Map<string, { text: string; imageUrl: string }>();
      const compData = rawEx.comprehensionData && typeof rawEx.comprehensionData === 'object'
        ? (rawEx.comprehensionData as Record<string, unknown>)
        : null;
      const compList = Array.isArray(compData?.comprehensions) ? (compData.comprehensions as Array<Record<string, unknown>>) : [];
      for (const cp of compList) {
        const cid = String(cp._id || '');
        if (!cid) continue;
        const cpTexts = cp.texts && typeof cp.texts === 'object' ? (cp.texts as Record<string, unknown>) : null;
        const cpImgs = cp.imageIds && typeof cp.imageIds === 'object' ? (cp.imageIds as Record<string, Record<string, unknown>>) : null;
        const cpEn = cpImgs?.en || cpImgs?.hi || null;
        const cpImgUrl = cpEn && typeof cpEn.baseUrl === 'string' && typeof cpEn.key === 'string'
          ? toRkxProxiedAssetUrl(`${cpEn.baseUrl.replace(/\/+$/, '')}/${cpEn.key.replace(/^\/+/, '')}`)
          : '';
        compMap.set(cid, {
          text: scrubRkxBrand(stripHtmlToPlainText(cpTexts?.en || cpTexts?.hi || '', brand), brand),
          imageUrl: cpImgUrl,
        });
      }

      const testMeta = rawEx?.test && typeof rawEx.test === 'object' ? (rawEx.test as Record<string, unknown>) : null;
      const sections = Array.isArray(rawEx?.sections) ? (rawEx.sections as Array<Record<string, unknown>>) : [];
      const questions: Array<Record<string, unknown>> = [];

      for (const sec of sections) {
        const secName = scrubRkxBrand(String(sec.name || ''), brand);
        const secQs = Array.isArray(sec.questions) ? (sec.questions as Array<Record<string, unknown>>) : [];
        for (const q of secQs) {
          const qId = String(q._id || '');
          const qType = String(q.type || 'Single');
          const isMultiple = qType.toLowerCase() === 'multiple';
          const imgIds = q.imageIds && typeof q.imageIds === 'object' ? (q.imageIds as Record<string, Record<string, unknown>>) : null;
          const enImg = imgIds?.en || imgIds?.hi || null;
          const rawQImgUrl =
            enImg && typeof enImg.baseUrl === 'string' && typeof enImg.key === 'string'
              ? `${enImg.baseUrl.replace(/\/+$/, '')}/${enImg.key.replace(/^\/+/, '')}`
              : '';
          const questionImageUrl = toRkxProxiedAssetUrl(rawQImgUrl);

          const texts = q.texts && typeof q.texts === 'object' ? (q.texts as Record<string, unknown>) : null;
          const questionText = scrubRkxBrand(stripHtmlToPlainText(texts?.en || texts?.hi || '', brand), brand);

          const rawOptions = Array.isArray(q.options) ? (q.options as Array<Record<string, unknown>>) : [];
          const options = rawOptions.map((opt, oi) => {
            const optTexts = opt.texts && typeof opt.texts === 'object' ? (opt.texts as Record<string, unknown>) : null;
            const label = scrubRkxBrand(stripHtmlToPlainText(optTexts?.en || optTexts?.hi || '', brand), brand) || String.fromCharCode(65 + oi);
            const optImgs = opt.imageIds && typeof opt.imageIds === 'object' ? (opt.imageIds as Record<string, Record<string, unknown>>) : null;
            const optEnImg = optImgs?.en || optImgs?.hi || null;
            const rawOptUrl =
              optEnImg && typeof optEnImg.baseUrl === 'string' && typeof optEnImg.key === 'string'
                ? `${optEnImg.baseUrl.replace(/\/+$/, '')}/${optEnImg.key.replace(/^\/+/, '')}`
                : '';
            return {
              id: String(opt._id || `opt-${oi}`),
              text: label,
              imageUrl: toRkxProxiedAssetUrl(rawOptUrl),
            };
          });

          const correctOptionIds = Array.isArray(q.solutions) ? q.solutions.map((s) => String(s)) : [];
          const topAnswerText =
            typeof q.solutionText === 'string'
              ? scrubRkxBrand(stripHtmlToPlainText(q.solutionText, brand), brand)
              : typeof q.solutionText === 'number'
              ? String(q.solutionText)
              : '';
          const isNumeric =
            options.length === 0 && (qType.toLowerCase().includes('num') || qType.toLowerCase().includes('int') || qType.toLowerCase().includes('notebook') || Boolean(topAnswerText));

          const solDescs = Array.isArray(q.solutionDescription) ? (q.solutionDescription as Array<Record<string, unknown>>) : [];
          const solutionImageUrls: string[] = [];
          const solutionTextParts: string[] = [];
          let videoUrl = '';
          for (const sd of solDescs) {
            const sdImgs = sd.imageIds && typeof sd.imageIds === 'object' ? (sd.imageIds as Record<string, Record<string, unknown>>) : null;
            const sdEn = sdImgs?.en || sdImgs?.hi || null;
            if (sdEn && typeof sdEn.baseUrl === 'string' && typeof sdEn.key === 'string') {
              const pUrl = toRkxProxiedAssetUrl(`${sdEn.baseUrl.replace(/\/+$/, '')}/${sdEn.key.replace(/^\/+/, '')}`);
              if (pUrl && !solutionImageUrls.includes(pUrl)) solutionImageUrls.push(pUrl);
            }
            const sdTexts = sd.texts && typeof sd.texts === 'object' ? (sd.texts as Record<string, unknown>) : null;
            if (sdTexts?.en || sdTexts?.hi) {
              const cleaned = stripHtmlToPlainText(sdTexts?.en || sdTexts?.hi, brand);
              if (cleaned) solutionTextParts.push(cleaned);
            }
            if (!videoUrl) {
              const vids = sd.videos && typeof sd.videos === 'object' ? (sd.videos as Record<string, Record<string, unknown>>) : null;
              const rawVidUrl = vids?.en?.videoUrl || vids?.hi?.videoUrl || (sd.videoDetails as Record<string, unknown> | undefined)?.embedCode;
              videoUrl = extractSafeYoutubeEmbedUrl(rawVidUrl);
            }
          }

          const topicObj = q.topicId && typeof q.topicId === 'object' ? (q.topicId as Record<string, unknown>) : null;
          const pyqYears = Array.isArray(q.pyqYears) ? q.pyqYears.map((y) => String(y)).slice(0, 6) : [];
          const compEntry = typeof q.comprehensionId === 'string' ? compMap.get(q.comprehensionId) : undefined;

          questions.push({
            id: qId || `q-${questions.length + 1}`,
            number: Number(q.questionNumber || questions.length + 1),
            section: secName,
            type: qType,
            isMultiple,
            isNumeric,
            positiveMarks: Number(q.positiveMarks ?? 4),
            negativeMarks: Number(q.negativeMarks ?? 1),
            difficulty: Number(q.difficultyLevel ?? 1),
            topic: scrubRkxBrand(String(topicObj?.name || ''), brand),
            pyqYears,
            questionText,
            questionImageUrl,
            comprehensionText: compEntry?.text || '',
            comprehensionImageUrl: compEntry?.imageUrl || '',
            options,
            correctOptionIds,
            answerText: topAnswerText,
            solutionText: solutionTextParts.join('\n\n'),
            solutionImageUrl: solutionImageUrls[0] || '',
            solutionImageUrls,
            videoUrl,
          });
        }
      }

      res.setHeader('Cache-Control', 'private, max-age=600');
      res.json({
        brandName: brand,
        testId,
        title: scrubRkxBrand(String(testMeta?.name || 'Practice Exercise'), brand),
        totalQuestions: questions.length,
        durationMinutes: Number(testMeta?.maxDuration || 0),
        questions,
      });
    } catch {
      res.status(404).json({ error: 'This real exercise set could not be loaded right now.' });
    }
  });

  app.get('/api/rkx-books/asset', publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!isAllowedRkxBookAssetUrl(rawUrl, true)) {
      res.status(403).end();
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    req.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    try {
      const upstream = await fetch(rawUrl, {
        method: 'GET',
        redirect: 'error',
        signal: controller.signal,
        headers: {
          'User-Agent': RKX_BOOK_FETCH_HEADERS['User-Agent'],
          Referer: 'https://pwxbooks.pages.dev/',
          Accept: 'image/webp,image/png,image/jpeg,image/gif,image/*;q=0.8,*/*;q=0.5',
        },
      });
      if (!upstream.ok || !upstream.body) {
        res.status(404).end();
        return;
      }
      const len = upstream.headers.get('content-length');
      if (len && /^\d+$/.test(len) && Number(len) > 8 * 1024 * 1024) {
        res.status(413).end();
        return;
      }
      const imgBuf = Buffer.from(await upstream.arrayBuffer());
      if (imgBuf.byteLength === 0 || imgBuf.byteLength > 8 * 1024 * 1024) {
        res.status(413).end();
        return;
      }
      // Strictly validate binary magic bytes (upstream often sends application/octet-stream for valid PNG/JPG!)
      const detectedMime = detectRasterImageMime(imgBuf);
      if (!detectedMime) {
        res.status(415).end();
        return;
      }
      res.setHeader('Content-Type', detectedMime);
      res.setHeader('Content-Length', String(imgBuf.byteLength));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
      res.setHeader('Content-Security-Policy', 'sandbox');
      res.setHeader('Cache-Control', 'private, max-age=86400');
      res.end(imgBuf);
    } catch {
      if (!res.headersSent) res.status(502).end();
      else res.end();
    } finally {
      clearTimeout(timeout);
    }
  });

  app.get('/api/rkx-books/pdf/:bookId/:chapterId', contentScrapeLimiter, publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (req, res) => {
    const bookId = String(req.params.bookId || '').trim();
    const chapterId = String(req.params.chapterId || '').trim();
    const mode = req.query.mode === 'download' ? 'download' : 'inline';
    if (!isValidRkxHexId(bookId) || !isValidRkxHexId(chapterId)) {
      res.status(400).json({ error: 'Invalid book or chapter ID.' });
      return;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30_000);
    req.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    try {
      const brand = getActiveBrandLabel();
      const rawChapters = await fetchRkxBooksUpstreamJson<Array<Record<string, unknown>>>(
        `${RKX_BOOKS_UPSTREAM_ORIGIN}/data/chapters/${bookId}.json`,
        `rkx_books_chapters_${bookId}`,
        30 * 60_000
      );
      const chapter = Array.isArray(rawChapters) ? rawChapters.find((c) => String(c._id || '') === chapterId) : undefined;
      const readingDetails = chapter?.readingDetails && typeof chapter.readingDetails === 'object'
        ? (chapter.readingDetails as Record<string, unknown>)
        : null;
      const pdfUrl = readingDetails && typeof readingDetails.bookUrl === 'string' ? readingDetails.bookUrl.trim() : '';
      if (!chapter || !pdfUrl || !isAllowedRkxBookAssetUrl(pdfUrl, true) || !pdfUrl.toLowerCase().split('?')[0].endsWith('.pdf')) {
        res.status(404).json({ error: 'PDF not available for this chapter.' });
        return;
      }

      const reqHeaders: Record<string, string> = {
        'User-Agent': RKX_BOOK_FETCH_HEADERS['User-Agent'],
        Referer: 'https://pwxbooks.pages.dev/',
        Accept: 'application/pdf,*/*;q=0.8',
      };
      const rangeHdr = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
      if (mode === 'inline' && /^bytes=\d*-\d*$/.test(rangeHdr)) {
        reqHeaders.Range = rangeHdr;
      }

      const upstream = await fetch(pdfUrl, {
        method: 'GET',
        redirect: 'error',
        signal: controller.signal,
        headers: reqHeaders,
      });
      if ((upstream.status !== 200 && upstream.status !== 206) || !upstream.body) {
        res.status(upstream.status === 404 ? 404 : 502).json({ error: 'Upstream PDF could not be retrieved.' });
        return;
      }
      const ct = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('pdf') && !ct.includes('octet-stream')) {
        res.status(415).json({ error: 'Upstream resource is not a PDF.' });
        return;
      }
      const safeTitle = scrubRkxBrand(String(chapter.title || 'Chapter'), brand)
        .replace(/[\r\n\t/\\:*?"<>|]+/g, '_')
        .replace(/\s+/g, '_')
        .slice(0, 80);
      const safeBrand = brand.replace(/[^a-zA-Z0-9_-]/g, '') || 'RaavanKingX';
      const filename = `${safeBrand}_${safeTitle || 'Chapter'}.pdf`;
      const disp = mode === 'download' ? 'attachment' : 'inline';

      res.status(upstream.status);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
      res.setHeader('Content-Disposition', `${disp}; filename="${filename}"`);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'private, max-age=86400');
      const len = upstream.headers.get('content-length');
      if (len && /^\d+$/.test(len)) {
        res.setHeader('Content-Length', len);
      }
      const contentRange = upstream.headers.get('content-range');
      if (contentRange && /^bytes \d+-\d+\/(\d+|\*)$/.test(contentRange)) {
        res.setHeader('Content-Range', contentRange);
      }
      Readable.fromWeb(upstream.body as unknown as import('node:stream/web').ReadableStream)
        .on('error', () => {
          if (!res.headersSent) res.status(502).end();
          else res.end();
        })
        .pipe(res);
    } catch {
      if (!res.headersSent) res.status(502).json({ error: 'Failed to stream PDF.' });
      else res.end();
    } finally {
      clearTimeout(timeout);
    }
  });

  app.get('/api/rkx-books/chapter-reader/:bookId/:chapterId', contentScrapeLimiter, publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (req, res) => {
    const bookId = String(req.params.bookId || '').trim();
    const chapterId = String(req.params.chapterId || '').trim();
    if (!isValidRkxHexId(bookId) || !isValidRkxHexId(chapterId)) {
      res.status(400).send('Invalid book or chapter ID.');
      return;
    }
    try {
      const brand = getActiveBrandLabel();
      const cacheKey = `rkx_reader_html_${bookId}_${chapterId}`;
      const cachedHtml = getCachedPortal<string>(cacheKey);
      if (cachedHtml) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
        res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline';");
        res.setHeader('Cache-Control', 'private, max-age=1800');
        res.send(cachedHtml);
        return;
      }

      const rawChapters = await fetchRkxBooksUpstreamJson<Array<Record<string, unknown>>>(
        `${RKX_BOOKS_UPSTREAM_ORIGIN}/data/chapters/${bookId}.json`,
        `rkx_books_chapters_${bookId}`,
        30 * 60_000
      );
      const chapter = Array.isArray(rawChapters) ? rawChapters.find((c) => String(c._id || '') === chapterId) : undefined;
      const readingDetails = chapter?.readingDetails && typeof chapter.readingDetails === 'object'
        ? (chapter.readingDetails as Record<string, unknown>)
        : null;
      const zipUrl = readingDetails && typeof readingDetails.bookUrl === 'string' ? readingDetails.bookUrl.trim() : '';
      if (!chapter || !zipUrl || !isAllowedRkxBookAssetUrl(zipUrl, true)) {
        res.status(404).send('Interactive chapter reader is not available for this chapter.');
        return;
      }

      const upstream = await fetch(zipUrl, {
        method: 'GET',
        redirect: 'error',
        headers: { 'User-Agent': RKX_BOOK_FETCH_HEADERS['User-Agent'] },
        signal: AbortSignal.timeout(25_000),
      });
      if (!upstream.ok) {
        res.status(502).send('Could not download chapter package.');
        return;
      }
      const lenHeader = upstream.headers.get('content-length');
      if (lenHeader && Number(lenHeader) > 20 * 1024 * 1024) {
        res.status(413).send('Chapter package exceeds safe size limit.');
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.byteLength > 20 * 1024 * 1024) {
        res.status(413).send('Chapter package exceeds safe size limit.');
        return;
      }

      const zip = await JSZip.loadAsync(buf);
      const fileNames = Object.keys(zip.files).filter((k) => !zip.files[k].dir);
      const fileLookupLower = new Map<string, string>();
      for (const f of fileNames) fileLookupLower.set(f.toLowerCase(), f);

      const rawEntry = typeof chapter.entryFilePath === 'string' ? chapter.entryFilePath.replace(/^\/+/, '') : '';
      let entryName = fileNames.find((f) => f === rawEntry) || fileLookupLower.get(rawEntry.toLowerCase());
      if (!entryName) {
        entryName = fileNames.find((f) => /\.(xhtml|html|htm)$/i.test(f) && !f.toLowerCase().includes('nav') && !f.toLowerCase().includes('toc'));
      }
      if (!entryName) {
        res.status(404).send('Chapter content file not found.');
        return;
      }

      const entryDir = path.posix.dirname(entryName);
      let rawHtml = await zip.files[entryName].async('string');
      if (rawHtml.length > 6 * 1024 * 1024) {
        res.status(413).send('Chapter document exceeds safe size limit.');
        return;
      }

      // Extract & inline relative stylesheets safely (no @import / javascript: / external url())
      const cssMatches = Array.from(rawHtml.matchAll(/<link[^>]*rel=["']stylesheet["'][^>]*href=["']([^"']+)["'][^>]*>/gi));
      let collectedCss = '';
      for (const m of cssMatches) {
        const href = m[1];
        if (!href || /^https?:|^data:/i.test(href)) continue;
        try {
          const resolved = path.posix.normalize(path.posix.join(entryDir === '.' ? '' : entryDir, decodeURIComponent(href.split('#')[0].split('?')[0])));
          const matchedCssName = zip.files[resolved] ? resolved : fileLookupLower.get(resolved.toLowerCase());
          const cssFile = matchedCssName ? zip.files[matchedCssName] : undefined;
          if (cssFile && !cssFile.dir) {
            const cssText = await cssFile.async('string');
            if (cssText.length < 300_000) {
              collectedCss += '\n' + cssText.replace(/@import[^;]+;/gi, '').replace(/url\([^)]*\)/gi, 'none');
            }
          }
        } catch {
          // skip malformed stylesheet path
        }
      }

      // Sanitize dangerous tags and attributes strictly before inline image resolution
      const bodyMatch = rawHtml.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
      let bodyHtml = bodyMatch ? bodyMatch[1] : rawHtml;
      bodyHtml = bodyHtml
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
        .replace(/<object[\s\S]*?<\/object>/gi, '')
        .replace(/<embed[^>]*>/gi, '')
        .replace(/<form[\s\S]*?<\/form>/gi, '')
        .replace(/<input[^>]*>/gi, '')
        .replace(/<button[\s\S]*?<\/button>/gi, '')
        .replace(/<meta[^>]*>/gi, '')
        .replace(/<link[^>]*>/gi, '')
        .replace(/<base[^>]*>/gi, '')
        .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
        .replace(/(href|src|xlink:href)\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*')/gi, '$1="#"');

      // Resolve relative images into data URIs with case-insensitive fallback (capped to 24 MB cumulative)
      const imgSrcs = Array.from(new Set(Array.from(bodyHtml.matchAll(/<img[^>]*\ssrc=["']([^"']+)["']/gi)).map((m) => m[1])));
      let totalInlinedBytes = 0;
      const replacements = new Map<string, string>();
      for (const src of imgSrcs) {
        if (!src || /^data:/i.test(src)) continue;
        if (/^https?:/i.test(src)) {
          replacements.set(src, '');
          continue;
        }
        try {
          const cleanSrc = decodeURIComponent(src.split('#')[0].split('?')[0]).replace(/^\/+/, '');
          const resolved = path.posix.normalize(path.posix.join(entryDir === '.' ? '' : entryDir, cleanSrc));
          if (resolved.startsWith('..')) continue;
          const exactName = zip.files[resolved]
            ? resolved
            : fileLookupLower.get(resolved.toLowerCase()) ||
              fileNames.find((f) => f.toLowerCase().endsWith('/' + path.posix.basename(cleanSrc).toLowerCase()));
          if (!exactName) continue;
          const zf = zip.files[exactName];
          if (!zf || zf.dir) continue;
          const imgBuf = await zf.async('nodebuffer');
          if (imgBuf.byteLength > 3 * 1024 * 1024 || totalInlinedBytes + imgBuf.byteLength > 24 * 1024 * 1024) {
            continue;
          }
          const mime = detectRasterImageMime(imgBuf) || guessImageMimeFromPath(exactName);
          if (!mime || mime === 'image/svg+xml') continue;
          totalInlinedBytes += imgBuf.byteLength;
          replacements.set(src, `data:${mime};base64,${imgBuf.toString('base64')}`);
        } catch {
          // ignore malformed asset reference
        }
      }
      bodyHtml = bodyHtml.replace(/(<img[^>]*\ssrc=["'])([^"']+)(["'])/gi, (_full, pre, srcVal, post) => {
        if (replacements.has(srcVal)) {
          return `${pre}${replacements.get(srcVal)}${post}`;
        }
        if (/^https?:/i.test(srcVal)) return `${pre}${post}`;
        return `${pre}${srcVal}${post}`;
      });

      // Scrub third-party brand mentions strictly inside text nodes (>text<)
      bodyHtml = bodyHtml.replace(/>([^<]+)</g, (_full, textNode: string) => {
        return `>${scrubRkxBrand(textNode, brand)}<`;
      });

      const safeTitle = scrubRkxBrand(String(chapter.title || 'Chapter Reader'), brand)
        .replace(/[<>"'&]/g, '');

      const finalDoc = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${safeTitle} — ${brand.replace(/[<>"'&]/g, '')}</title>
<style>
${collectedCss}
body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  line-height: 1.72;
  color: #0f172a;
  background: #ffffff;
  max-width: 860px;
  margin: 0 auto;
  padding: 20px 18px 64px;
  overflow-wrap: break-word;
}
img { max-width: 100%; height: auto; border-radius: 8px; margin: 12px auto; display: block; }
table { width: 100%; border-collapse: collapse; margin: 14px 0; overflow-x: auto; display: block; }
th, td { border: 1px solid #cbd5e1; padding: 8px 10px; font-size: 14px; }
h1, h2, h3 { color: #0c4a6e; line-height: 1.3; margin-top: 1.3em; }
.rkx-reader-banner {
  border-bottom: 2px solid #0891b2;
  padding-bottom: 12px;
  margin-bottom: 22px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #0e7490;
}
</style>
</head>
<body>
<div class="rkx-reader-banner">
  <span>${brand.replace(/[<>"'&]/g, '')} Digital Reader</span>
  <span>${safeTitle}</span>
</div>
${bodyHtml}
</body>
</html>`;

      setCachedPortal(cacheKey, finalDoc, 30 * 60_000);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
      res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline';");
      res.setHeader('Cache-Control', 'private, max-age=1800');
      res.send(finalDoc);
    } catch {
      res.status(502).send('Failed to open digital chapter reader.');
    }
  });

  // Minimal Public Health Check (no infrastructure or capability disclosure)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      status: 'healthy',
      timestamp: new Date().toISOString(),
    });
  });

  // Public site configuration + device activation check (hydrated from Firestore for multi-container sync)
  app.get('/api/public/config', publicApiLimiter, async (req, res) => {
    const forceFresh = req.query.fresh === '1';
    await hydrateStoreFromPublicFirestore(forceFresh);
    const deviceId = sanitizeId(req.query.deviceId);
    const integration = getAroLinksIntegrationStatus();
    const activationStatus = deviceId
      ? getDeviceActivationStatus(storeState, deviceId)
      : { activated: false, blocked: false, activation: null };

    res.json({
      siteSettings: storeState.siteSettings,
      keySettings: storeState.keySettings,
      integration: {
        arolinksApiConfigured: integration.arolinksApiConfigured,
      },
      deviceStatus: activationStatus,
      liveBroadcast: storeState.liveBroadcast,
      securityShield: getPublicSecurityShieldSummary(),
      categorySettings: storeState.categorySettings || defaultCategorySettings(),
      customBooksCount: Object.values(storeState.customBooks).filter((b) => b.enabled).length,
    });
  });

  // Cloudflare Turnstile Server-Side Verification Endpoint
  app.post('/api/public/turnstile-verify', publicApiLimiter, async (req, res) => {
    const ip = getClientIp(req);
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const secret = (process.env.TURNSTILE_SECRET_KEY || '').trim();

    if (!secret || !storeState.securityShield.turnstileEnabled) {
      const shieldToken = signPayload({ kind: 'turnstile', ip, exp: Date.now() + 30 * 60_000 });
      res.json({ ok: true, shieldToken, mode: 'bypassed' });
      return;
    }

    if (!token || token.length > 4096) {
      shieldStats.totalTurnstileFailed += 1;
      recordShieldEvent(ip, 'TURNSTILE', 'Missing Turnstile challenge token', req.path, 1, storeState.securityShield.autoBanMinutes);
      res.status(400).json({ error: 'Verification token is missing.', code: 'TURNSTILE_MISSING' });
      return;
    }

    try {
      const form = new URLSearchParams();
      form.set('secret', secret);
      form.set('response', token);
      if (ip && ip !== 'unknown' && !isLocalLoopbackIp(ip)) {
        form.set('remoteip', ip);
      }
      const cfRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString(),
        signal: AbortSignal.timeout(7000),
      });
      const data = (await cfRes.json()) as { success?: boolean; 'error-codes'?: string[] };
      if (!cfRes.ok || !data?.success) {
        shieldStats.totalTurnstileFailed += 1;
        recordShieldEvent(
          ip,
          'TURNSTILE',
          `Turnstile rejected: ${(data?.['error-codes'] || ['invalid']).join(',')}`,
          req.path,
          2,
          storeState.securityShield.autoBanMinutes
        );
        res.status(403).json({ error: 'Human verification failed. Please retry.', code: 'TURNSTILE_FAILED' });
        return;
      }

      shieldStats.totalTurnstilePassed += 1;
      const shieldToken = signPayload({ kind: 'turnstile', ip, exp: Date.now() + 60 * 60_000 });
      res.json({ ok: true, shieldToken, expiresInSeconds: 3600 });
    } catch {
      res.status(502).json({ error: 'Verification service temporarily unreachable. Please retry.' });
    }
  });

  // Check device key status (lightweight endpoint for live unlock polling)
  app.get('/api/keys/status', statusPollLimiter, async (req, res) => {
    await hydrateStoreFromPublicFirestore(false);
    const deviceId = sanitizeId(req.query.deviceId);
    if (!deviceId) {
      res.status(400).json({ error: 'Valid deviceId is required' });
      return;
    }
    res.json(getDeviceActivationStatus(storeState, deviceId));
  });

  // Anti-Bot Proof-of-Work Challenge for Key Generation & Activation
  app.get('/api/keys/challenge', publicApiLimiter, async (req, res) => {
    const deviceId = sanitizeId(req.query.deviceId);
    if (!deviceId) {
      res.status(400).json({ error: 'Valid deviceId is required' });
      return;
    }
    const ip = getClientIp(req);
    if (storeState.keySettings.botProtectionEnabled !== false) {
      if (isBotQuarantined(ip, deviceId)) {
        res.status(403).json({
          error: 'Too many security retries. Please wait 5 minutes before retrying.',
          code: 'BOT_QUARANTINED',
        });
        return;
      }
      const uaCheck = detectAutomatedClient(req);
      if (uaCheck.isBot) {
        await recordBotBlock(ip, deviceId, uaCheck.reason, 'challenge', true);
        res.status(403).json({
          error: 'Automated scripts & bots are blocked.',
          code: 'BOT_BLOCKED',
        });
        return;
      }
    }
    const now = Date.now();
    const challengeToken = signPayload({
      did: deviceId,
      ip,
      nonce: crypto.randomBytes(16).toString('hex'),
      iat: now,
      exp: now + 300_000,
    });
    if (!challengeToken) {
      res.status(503).json({ error: 'Verification challenge unavailable.' });
      return;
    }
    res.json({ challengeToken, difficulty: 3 });
  });

  // Start a key generation session and generate real AroLinks URLs
  app.post('/api/key-sessions/start', sessionStartLimiter, verifyAppCheckMiddleware, async (req, res) => {
    const check = assertAllowedKeys(req.body, ['deviceId', 'challengeToken', 'challengeNonce', 'botTrap']);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const deviceId = sanitizeId(check.obj.deviceId);
    if (!deviceId) {
      res.status(400).json({ error: 'Valid deviceId is required' });
      return;
    }
    const blockedRec = findBlockedDeviceRecord(storeState.blockedDevices, deviceId);
    if (blockedRec) {
      res.status(403).json({
        error: `This device is blocked by administrator: ${blockedRec.reason || 'Policy restriction'}`,
        code: 'DEVICE_BLOCKED',
      });
      return;
    }
    const botCheck = await verifyKeyBotGuard(
      req,
      deviceId,
      check.obj.challengeToken,
      check.obj.challengeNonce,
      check.obj.botTrap
    );
    if (!botCheck.ok) {
      res.status(botCheck.status).json({ error: botCheck.error, code: botCheck.code });
      return;
    }
    if (!ACTIVE_SIGNING_SECRET) {
      res.status(503).json({ error: 'Key generation service is not properly configured on the server.' });
      return;
    }
    if (!storeState.siteSettings.websiteOpen) {
      res.status(503).json({ error: 'Website is currently closed by the administrator.' });
      return;
    }
    if (!storeState.keySettings.keyGenerationEnabled) {
      res.status(403).json({ error: 'Key generation is currently disabled by the administrator.' });
      return;
    }
    if (!storeState.keySettings.arolinksEnabled) {
      res.status(403).json({ error: 'AroLinks integration is currently disabled by the administrator.' });
      return;
    }

    const integration = getAroLinksIntegrationStatus();
    if (!integration.arolinksApiConfigured) {
      res.status(424).json({
        error: 'Key generator is temporarily syncing after a server restart. Please retry in a few seconds, or enter an active key / share your Device ID with Admin.',
        code: 'AROLINKS_API_NOT_CONFIGURED',
        integration: { arolinksApiConfigured: false },
      });
      return;
    }

    const activeLinks = storeState.arolinksLinks
      .filter((l) => l.enabled)
      .sort((a, b) => a.sequence - b.sequence);

    const requiredSteps = Math.max(1, Math.min(15, storeState.keySettings.adPageCount));
    const sessionId = `sess_${crypto.randomBytes(12).toString('hex')}`;
    const baseUrl = getPublicBaseUrl(req);
    const now = Date.now();
    const expiresAt = new Date(now + 30 * 60_000).toISOString();

    const steps: SessionStep[] = [];
    for (let i = 1; i <= requiredSteps; i++) {
      const linkCfg = activeLinks[(i - 1) % Math.max(1, activeLinks.length)] || {
        id: `step_${i}`,
        label: `Verification Step ${i}`,
        destinationUrl: `${baseUrl}/verify-step`,
        sequence: i,
        enabled: true,
      };
      const nonce = crypto.randomBytes(16).toString('hex');
      const tokenPayload: StepTokenPayload = {
        sid: sessionId,
        step: i,
        did: deviceId,
        nonce,
        exp: now + 30 * 60_000,
      };
      const signedToken = signPayload(tokenPayload);
      if (!signedToken) {
        res.status(503).json({ error: 'Key generation service is temporarily unavailable.' });
        return;
      }
      const callbackTarget = `${baseUrl}/api/arolinks/callback?token=${encodeURIComponent(signedToken)}`;

      const generated = await generateAroLinksShortUrl({
        destinationUrl: callbackTarget,
        alias: linkCfg.customAlias ? `${linkCfg.customAlias}-${sessionId.slice(-6)}-${i}` : undefined,
        apiOptions: linkCfg.apiOptions,
      });

      if (!generated.ok) {
        res.status(502).json({
          error: generated.error,
          code: 'AROLINKS_GENERATION_FAILED',
          integration: { arolinksApiConfigured: integration.arolinksApiConfigured },
        });
        return;
      }

      steps.push({
        stepIndex: i,
        label: linkCfg.label || `Verification Step ${i}`,
        linkId: linkCfg.id,
        destinationUrl: callbackTarget,
        shortUrl: generated.shortUrl,
        nonce,
        status: 'pending',
        verifiedAt: null,
      });
    }

    const sessionRecord = await withTransaction((draft) => {
      const createdAt = new Date().toISOString();
      const record: KeyGenerationSessionRecord = {
        sessionId,
        deviceId,
        status: 'pending',
        requiredSteps,
        completedSteps: 0,
        steps,
        issuedKeyCode: null,
        createdAt,
        expiresAt,
        updatedAt: createdAt,
      };
      draft.sessions[sessionId] = record;
      addAuditLog(
        draft,
        'SESSION_STARTED',
        deviceId,
        sessionId,
        `Started ${requiredSteps}-step AroLinks key generation session`
      );
      return record;
    });

    res.json({
      session: {
        sessionId: sessionRecord.sessionId,
        deviceId: sessionRecord.deviceId,
        status: sessionRecord.status,
        requiredSteps: sessionRecord.requiredSteps,
        completedSteps: sessionRecord.completedSteps,
        expiresAt: sessionRecord.expiresAt,
        steps: sessionRecord.steps.map((s) => ({
          stepIndex: s.stepIndex,
          label: s.label,
          shortUrl: s.shortUrl,
          status: s.status,
          verifiedAt: s.verifiedAt,
        })),
      },
      integration: { arolinksApiConfigured: integration.arolinksApiConfigured },
    });
  });

  // Poll session progress (never reveals destination internal URLs or nonces)
  app.get('/api/key-sessions/:sessionId', publicApiLimiter, (req, res) => {
    const sessionId = sanitizeId(req.params.sessionId);
    const deviceId = sanitizeId(req.query.deviceId);
    if (!sessionId || !deviceId) {
      res.status(400).json({ error: 'Valid sessionId and deviceId are required' });
      return;
    }
    const session = storeState.sessions[sessionId];
    if (!session || session.deviceId !== deviceId) {
      res.status(404).json({ error: 'Session not found for this device' });
      return;
    }
    const effectiveStatus =
      session.status === 'pending' && Date.now() > new Date(session.expiresAt).getTime()
        ? 'expired'
        : session.status;

    res.json({
      session: {
        sessionId: session.sessionId,
        deviceId: session.deviceId,
        status: effectiveStatus,
        requiredSteps: session.requiredSteps,
        completedSteps: session.completedSteps,
        issuedKeyCode: session.issuedKeyCode,
        expiresAt: session.expiresAt,
        steps: session.steps.map((s) => ({
          stepIndex: s.stepIndex,
          label: s.label,
          shortUrl: s.shortUrl,
          status: s.status,
          verifiedAt: s.verifiedAt,
        })),
      },
      integration: { arolinksApiConfigured: getAroLinksIntegrationStatus().arolinksApiConfigured },
    });
  });

  // Server-side verified completion callback (redirect from AroLinks)
  app.get('/api/arolinks/callback', publicApiLimiter, async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    const aroSig = typeof req.query.sig === 'string' ? req.query.sig : '';
    const integration = getAroLinksIntegrationStatus();
    const requireCallbackHmac = process.env.REQUIRE_CALLBACK_HMAC === 'true';

    const payload = verifySignedPayload<StepTokenPayload>(token);
    if (!payload) {
      securityLog('WARN', 'CALLBACK_INVALID_TOKEN', { ip: getClientIp(req) });
      res.redirect('/verify-step?status=invalid_token');
      return;
    }
    if (Date.now() > payload.exp) {
      res.redirect(`/verify-step?sessionId=${encodeURIComponent(payload.sid)}&status=expired`);
      return;
    }

    if (requireCallbackHmac && !integration.callbackSecretConfigured) {
      res.redirect(
        `/verify-step?sessionId=${encodeURIComponent(payload.sid)}&step=${payload.step}&status=verification_unconfigured`
      );
      return;
    }

    if (integration.callbackSecretConfigured) {
      if (!aroSig || !verifyAroLinksCallbackSignature(`${payload.sid}:${payload.step}:${payload.nonce}`, aroSig)) {
        securityLog('WARN', 'CALLBACK_INVALID_SIGNATURE', { ip: getClientIp(req), sid: payload.sid });
        res.redirect(
          `/verify-step?sessionId=${encodeURIComponent(payload.sid)}&step=${payload.step}&status=invalid_signature`
        );
        return;
      }
    }

    if (storeState.keySettings.botProtectionEnabled !== false) {
      const ip = getClientIp(req);
      const uaCheck = detectAutomatedClient(req);
      if (uaCheck.isBot || isBotQuarantined(ip, payload.did)) {
        await recordBotBlock(ip, payload.did, uaCheck.isBot ? uaCheck.reason : 'QUARANTINED_CALLBACK', payload.sid);
        res.redirect(`/verify-step?sessionId=${encodeURIComponent(payload.sid)}&step=${payload.step}&status=bot_blocked`);
        return;
      }
    }

    const outcome = await withTransaction((draft) => {
      if (draft.usedNonces.includes(payload.nonce)) {
        return { ok: false as const, reason: 'replay_rejected' };
      }
      const session = draft.sessions[payload.sid];
      if (!session || session.deviceId !== payload.did) {
        return { ok: false as const, reason: 'session_mismatch' };
      }
      if (session.status === 'expired' || Date.now() > new Date(session.expiresAt).getTime()) {
        session.status = 'expired';
        return { ok: false as const, reason: 'expired' };
      }
      const step = session.steps.find((s) => s.stepIndex === payload.step);
      if (!step) {
        return { ok: false as const, reason: 'step_not_found' };
      }
      if (step.status === 'verified' || step.nonce !== payload.nonce) {
        return { ok: false as const, reason: 'duplicate_rejected' };
      }

      if (draft.keySettings.botProtectionEnabled !== false) {
        let baselineMs = Date.parse(session.createdAt) || 0;
        for (const s of session.steps) {
          if (s.verifiedAt) {
            const vMs = Date.parse(s.verifiedAt) || 0;
            if (vMs > baselineMs) baselineMs = vMs;
          }
        }
        const elapsedMs = Date.now() - baselineMs;
        if (baselineMs > 0 && elapsedMs < 5000) {
          draft.blockedBotAttempts = (draft.blockedBotAttempts || 0) + 1;
          addAuditLog(
            draft,
            'BOT_BLOCKED',
            session.deviceId,
            session.sessionId,
            `Blocked rapid shortener-bypass bot on step ${payload.step} (${elapsedMs}ms elapsed < 5000ms)`
          );
          return { ok: false as const, reason: 'bot_blocked' };
        }
      }

      const nowIso = new Date().toISOString();
      step.status = 'verified';
      step.verifiedAt = nowIso;
      draft.usedNonces.push(payload.nonce);
      if (draft.usedNonces.length > 5000) {
        draft.usedNonces = draft.usedNonces.slice(-5000);
      }

      session.completedSteps = session.steps.filter((s) => s.status === 'verified').length;
      session.updatedAt = nowIso;

      if (session.completedSteps >= session.requiredSteps && !session.issuedKeyCode) {
        const keyCode = generateKeyCode();
        const durationDays =
          draft.keySettings.defaultDurationDays === 0
            ? 0
            : draft.keySettings.defaultDurationDays || draft.keySettings.customDurationDays || 7;
        const isLifetime = durationDays === 0;
        const expiresAt = isLifetime
          ? null
          : new Date(Date.now() + durationDays * 86_400_000).toISOString();

        draft.accessKeys[keyCode] = {
          keyCode,
          boundDeviceId: draft.keySettings.singleDeviceBinding ? session.deviceId : null,
          durationDays,
          isLifetime,
          maxActivations: Math.max(1, draft.keySettings.maxActivationsPerKey || 1),
          activationCount: 0,
          status: 'unused',
          source: 'arolinks',
          createdAt: nowIso,
          expiresAt,
          updatedAt: nowIso,
        };
        session.issuedKeyCode = keyCode;
        session.status = 'completed';
        addAuditLog(
          draft,
          'KEY_ISSUED',
          session.deviceId,
          keyCode,
          `Issued key via verified ${session.requiredSteps}-step AroLinks session ${session.sessionId}`
        );
      } else {
        addAuditLog(
          draft,
          'STEP_VERIFIED',
          session.deviceId,
          session.sessionId,
          `Verified step ${step.stepIndex} of ${session.requiredSteps}`
        );
      }

      return { ok: true as const, issuedKeyCode: session.issuedKeyCode };
    });

    if (!outcome.ok) {
      if (outcome.reason === 'replay_rejected') {
        securityLog('WARN', 'CALLBACK_REPLAY_REJECTED', { ip: getClientIp(req), sid: payload.sid });
      }
      res.redirect(
        `/verify-step?sessionId=${encodeURIComponent(payload.sid)}&step=${payload.step}&status=${outcome.reason}`
      );
      return;
    }

    res.redirect(
      `/verify-step?sessionId=${encodeURIComponent(payload.sid)}&step=${payload.step}&status=verified`
    );
  });

  // Server-to-server AroLinks webhook callback
  app.post('/api/arolinks/webhook', publicApiLimiter, async (req, res) => {
    const check = assertAllowedKeys(req.body, ['token', 'signature']);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }

    const integration = getAroLinksIntegrationStatus();
    if (!integration.callbackSecretConfigured) {
      res.status(428).json({
        error: 'Callback verification secret is not configured on the server.',
        code: 'CALLBACK_SECRET_MISSING',
      });
      return;
    }
    const token = typeof check.obj.token === 'string' ? check.obj.token : '';
    const sigHeader = req.headers['x-arolinks-signature'];
    const providedSig =
      (typeof sigHeader === 'string' ? sigHeader : '') ||
      (typeof check.obj.signature === 'string' ? check.obj.signature : '');

    const payload = verifySignedPayload<StepTokenPayload>(token);
    if (!payload) {
      securityLog('WARN', 'WEBHOOK_INVALID_TOKEN', { ip: getClientIp(req) });
      res.status(400).json({ error: 'Invalid step verification token.' });
      return;
    }
    if (Date.now() > payload.exp) {
      res.status(410).json({ error: 'Step verification token has expired.' });
      return;
    }
    if (!providedSig || !verifyAroLinksCallbackSignature(`${payload.sid}:${payload.step}:${payload.nonce}`, providedSig)) {
      securityLog('WARN', 'WEBHOOK_INVALID_SIGNATURE', { ip: getClientIp(req), sid: payload.sid });
      res.status(403).json({ error: 'Invalid AroLinks HMAC callback signature.' });
      return;
    }

    const result = await withTransaction((draft) => {
      if (draft.usedNonces.includes(payload.nonce)) {
        return { ok: false as const, status: 409, error: 'Replay rejected: step nonce already used.' };
      }
      const session = draft.sessions[payload.sid];
      if (!session || session.deviceId !== payload.did) {
        return { ok: false as const, status: 404, error: 'Session not found for device.' };
      }
      if (session.status === 'expired' || Date.now() > new Date(session.expiresAt).getTime()) {
        session.status = 'expired';
        return { ok: false as const, status: 410, error: 'Verification session has expired.' };
      }
      const step = session.steps.find((s) => s.stepIndex === payload.step);
      if (!step || step.status === 'verified' || step.nonce !== payload.nonce) {
        return { ok: false as const, status: 409, error: 'Step already completed or invalid.' };
      }
      const nowIso = new Date().toISOString();
      step.status = 'verified';
      step.verifiedAt = nowIso;
      draft.usedNonces.push(payload.nonce);
      if (draft.usedNonces.length > 5000) {
        draft.usedNonces = draft.usedNonces.slice(-5000);
      }
      session.completedSteps = session.steps.filter((s) => s.status === 'verified').length;
      session.updatedAt = nowIso;

      if (session.completedSteps >= session.requiredSteps && !session.issuedKeyCode) {
        const keyCode = generateKeyCode();
        const durationDays = draft.keySettings.defaultDurationDays;
        const isLifetime = durationDays === 0;
        draft.accessKeys[keyCode] = {
          keyCode,
          boundDeviceId: draft.keySettings.singleDeviceBinding ? session.deviceId : null,
          durationDays,
          isLifetime,
          maxActivations: Math.max(1, draft.keySettings.maxActivationsPerKey || 1),
          activationCount: 0,
          status: 'unused',
          source: 'arolinks',
          createdAt: nowIso,
          expiresAt: isLifetime ? null : new Date(Date.now() + durationDays * 86_400_000).toISOString(),
          updatedAt: nowIso,
        };
        session.issuedKeyCode = keyCode;
        session.status = 'completed';
        addAuditLog(
          draft,
          'KEY_ISSUED',
          session.deviceId,
          keyCode,
          `Issued key via AroLinks webhook for session ${session.sessionId}`
        );
      }
      return { ok: true as const, session };
    });

    if (!result.ok) {
      if (result.status === 409) {
        securityLog('WARN', 'WEBHOOK_REPLAY_OR_CONFLICT', { ip: getClientIp(req), sid: payload.sid });
      }
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ ok: true, completedSteps: result.session.completedSteps, issuedKeyCode: result.session.issuedKeyCode });
  });

  // Verify Access Key & Bind to Device ID
  app.post('/api/keys/activate', activateLimiter, verifyAppCheckMiddleware, async (req, res) => {
    const check = assertAllowedKeys(req.body, ['deviceId', 'keyCode', 'challengeToken', 'challengeNonce', 'botTrap']);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const deviceId = sanitizeId(check.obj.deviceId);
    const rawKeyInput = typeof check.obj.keyCode === 'string' ? check.obj.keyCode.trim().replace(/\s+/g, '') : '';
    const keyCode = sanitizeId(rawKeyInput);
    if (!deviceId || !keyCode) {
      res.status(400).json({ error: 'Valid Device ID and Access Key are required.' });
      return;
    }
    const blockedRec = findBlockedDeviceRecord(storeState.blockedDevices, deviceId);
    if (blockedRec) {
      res.status(403).json({
        error: `This device is blocked by administrator: ${blockedRec.reason || 'Policy restriction'}`,
        code: 'DEVICE_BLOCKED',
      });
      return;
    }
    const botCheck = await verifyKeyBotGuard(
      req,
      deviceId,
      check.obj.challengeToken,
      check.obj.challengeNonce,
      check.obj.botTrap
    );
    if (!botCheck.ok) {
      res.status(botCheck.status).json({ error: botCheck.error, code: botCheck.code });
      return;
    }
    if (!ACTIVE_SIGNING_SECRET) {
      res.status(503).json({ error: 'Activation signing service is not configured.' });
      return;
    }
    if (!storeState.siteSettings.websiteOpen) {
      res.status(503).json({ error: 'Website is currently closed by the administrator.' });
      return;
    }

    const clientIp = getClientIp(req);
    const preMatch = findAccessKeyEntry(storeState.accessKeys, keyCode);
    const isExplicitBoundValidKey = Boolean(
      preMatch &&
        preMatch.record.status !== 'revoked' &&
        preMatch.record.boundDeviceId &&
        sameId(preMatch.record.boundDeviceId, deviceId)
    );
    if (!isExplicitBoundValidKey && checkActivationAbuseLockout(clientIp, deviceId)) {
      securityLog('WARN', 'ABUSE_ACTIVATION_THROTTLED', { ip: clientIp, deviceId });
      res.status(429).json({
        error: 'Too many invalid key attempts. Please wait a few minutes or ask Admin to unlock your Device ID.',
        code: 'ACTIVATION_LOCKED',
      });
      return;
    }

    const result = await withTransaction((draft) => {
      const matched = findAccessKeyEntry(draft.accessKeys, keyCode);
      if (!matched) {
        return { ok: false as const, status: 404, error: 'Invalid Access Key. Please check the code or generate a new key.' };
      }
      const { canonicalKeyCode, record: key } = matched;
      if (key.status === 'revoked') {
        return { ok: false as const, status: 403, error: 'This Access Key has been revoked by the administrator.' };
      }
      const now = Date.now();
      if (key.expiresAt && new Date(key.expiresAt).getTime() <= now) {
        key.status = 'expired';
        return { ok: false as const, status: 403, error: 'This Access Key has expired.' };
      }
      if (key.boundDeviceId && !sameId(key.boundDeviceId, deviceId)) {
        return {
          ok: false as const,
          status: 403,
          error: 'Device binding mismatch: this Access Key is bound to another Device ID.',
        };
      }
      if (!key.boundDeviceId && key.activationCount >= key.maxActivations) {
        return {
          ok: false as const,
          status: 403,
          error: 'Maximum activation limit reached for this Access Key.',
        };
      }

      const nowIso = new Date().toISOString();
      if (!key.boundDeviceId && draft.keySettings.singleDeviceBinding) {
        key.boundDeviceId = deviceId;
      }
      if (key.status === 'unused') {
        key.activationCount += 1;
        if (!key.isLifetime && !key.expiresAt && key.durationDays > 0) {
          key.expiresAt = new Date(now + key.durationDays * 86_400_000).toISOString();
        }
      } else if (!key.boundDeviceId || !sameId(key.boundDeviceId, deviceId)) {
        key.activationCount += 1;
      }
      key.status = 'active';
      key.updatedAt = nowIso;

      // Supersede older active key grants for this device
      for (const act of draft.activations) {
        if (sameId(act.deviceId, deviceId) && act.status === 'active') {
          act.status = 'expired';
          act.updatedAt = nowIso;
        }
      }

      const activation: KeyActivationRecord = {
        id: `act_${crypto.randomBytes(8).toString('hex')}`,
        deviceId,
        keyCode: canonicalKeyCode,
        accessType: 'key',
        status: 'active',
        activatedAt: nowIso,
        expiresAt: key.expiresAt,
        updatedAt: nowIso,
      };
      draft.activations.unshift(activation);
      addAuditLog(draft, 'KEY_ACTIVATED', deviceId, canonicalKeyCode, `Device ${deviceId} activated key ${canonicalKeyCode}`);

      return { ok: true as const, activation, canonicalKeyCode };
    });

    if (!result.ok) {
      recordFailedActivation(clientIp, deviceId);
      res.status(result.status).json({ error: result.error });
      return;
    }

    clearDeviceSecurityLocks(deviceId, clientIp);
    broadcastVisitorEvent('device_updated', { action: 'activated', deviceId, keyCode: result.canonicalKeyCode }, deviceId);

    res.json({
      ok: true,
      deviceStatus: getDeviceActivationStatus(storeState, deviceId),
    });
  });

  // -------------------------------------------------------------------------
  // Real Book Question Bank & CBT Mock Proxy (Activated Devices Only)
  // -------------------------------------------------------------------------

  const UPSTREAM_BOOK_ORIGIN = 'https://book.mock.silentprep.online';
  const GK_COMPILATION_ORIGIN = 'https://lingering-poetry-7369.gkcompilation.workers.dev';
  const SPIDY_ORIGIN = 'https://test.spidyuniverse.in';
  const ANKIT_ORIGIN = 'https://ankitprep.silentpreparationhub.workers.dev';
  const BOE_ORIGIN = 'https://www.bookofexams.in';
  const TB_ORIGIN = 'https://testbook.com';
  const GK_BOOK_PREFIX = 'gkcomp-';
  const SPIDY_BOOK_PREFIX = 'spidy-';
  const ANKIT_BOOK_PREFIX = 'ankit-';
  const BOE_BOOK_PREFIX = 'boe-';
  const TB_BOOK_PREFIX = 'tb-';
  const CUSTOM_BOOK_PREFIX = 'custom-';
  const portalCache = new Map<string, { expiresAt: number; data: unknown }>();

  interface GkIndexChapterEntry {
    id: string;
    hi?: string;
    en?: string;
    keys?: number;
  }

  interface GkIndexPayload {
    index: Record<string, GkIndexChapterEntry[]>;
    counts: Record<string, number>;
    subjects: Record<string, string>;
  }

  interface PortalPublicQuestion {
    id: string;
    chapterId: string;
    question: { en: string; hi: string };
    options: { en: string[]; hi: string[] };
    img?: string;
  }

  interface PortalAnswerEntry {
    answer: number;
    ungraded?: boolean;
    explanation: { en: string; hi: string };
  }

  interface PortalChapterCacheData {
    publicQuestions: PortalPublicQuestion[];
    answerKey: Record<string, PortalAnswerEntry>;
  }

  function getCachedPortal<T>(key: string): T | null {
    const entry = portalCache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      portalCache.delete(key);
      return null;
    }
    return entry.data as T;
  }

  function setCachedPortal(key: string, data: unknown, ttlMs: number) {
    if (portalCache.size > 350) {
      const oldestKey = portalCache.keys().next().value;
      if (oldestKey) portalCache.delete(oldestKey);
    }
    portalCache.set(key, { expiresAt: Date.now() + ttlMs, data });
  }

  function decodeHtmlEntities(input: string): string {
    const named: Record<string, string> = {
      nbsp: ' ',
      amp: '&',
      lt: '<',
      gt: '>',
      quot: '"',
      apos: "'",
      '#39': "'",
      lsquo: "'",
      rsquo: "'",
      ldquo: '"',
      rdquo: '"',
      ndash: '-',
      mdash: '-',
      minus: '-',
      times: '×',
      divide: '÷',
      rArr: '⇒',
      lArr: '⇐',
      rarr: '→',
      there4: '∴',
      deg: '°',
      ge: '≥',
      le: '≤',
      ne: '≠',
      plusmn: '±',
      radic: '√',
      infin: '∞',
      pi: 'π',
      theta: 'θ',
      alpha: 'α',
      beta: 'β',
      gamma: 'γ',
      delta: 'Δ',
      percent: '%',
    };
    return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z0-9]+);/g, (_m, code: string) => {
      if (code.startsWith('#x') || code.startsWith('#X')) {
        const cp = Number.parseInt(code.slice(2), 16);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ' ';
      }
      if (code.startsWith('#')) {
        const cp = Number.parseInt(code.slice(1), 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ' ';
      }
      return named[code] ?? ' ';
    });
  }

  function cleanUpstreamHtml(raw: unknown): string {
    if (typeof raw !== 'string' || !raw.trim()) return '';
    let text = raw
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
      .replace(/<td[^>]*>/gi, '  ')
      .replace(/<[^>]+>/g, '');
    text = decodeHtmlEntities(text);
    return text
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }

  function extractFirstSafeImageUrl(raw: unknown): string | undefined {
    if (typeof raw !== 'string' || !raw.trim()) return undefined;
    const trimmed = raw.trim();
    if (/^https:\/\/[^\s"'<>]+$/i.test(trimmed)) return trimmed;
    if (/^\/\/[a-zA-Z0-9.-]+\/[^\s"'<>]+$/.test(trimmed)) return `https:${trimmed}`;
    const imgMatch = /<img[^>]+src\s*=\s*["']([^"']+)["']/i.exec(trimmed);
    if (imgMatch?.[1]) {
      const candidate = imgMatch[1].trim();
      if (/^https:\/\/[^\s"'<>]+$/i.test(candidate)) return candidate;
      if (/^\/\/[a-zA-Z0-9.-]+\/[^\s"'<>]+$/.test(candidate)) return `https:${candidate}`;
    }
    return undefined;
  }

  // -------------------------------------------------------------------------
  // 1) GK Compilation Helper
  // -------------------------------------------------------------------------

  function getGkChapterCount(counts: Record<string, number>, chId: string): number {
    const n = Number(counts?.[chId]);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  async function fetchGkCompilationIndex(): Promise<GkIndexPayload> {
    const cached = getCachedPortal<GkIndexPayload>('gkcomp_index');
    if (cached) return cached;
    const upstream = await fetch(`${GK_COMPILATION_ORIGIN}/api/get-index`, {
      headers: { Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
    if (!upstream.ok) {
      throw new Error(`GK Compilation index error (HTTP ${upstream.status})`);
    }
    const json = (await upstream.json()) as Partial<GkIndexPayload>;
    const normalized: GkIndexPayload = {
      index: json?.index && typeof json.index === 'object' ? json.index : {},
      counts: json?.counts && typeof json.counts === 'object' ? { ...json.counts } : {},
      subjects: json?.subjects && typeof json.subjects === 'object' ? json.subjects : {},
    };

    const missingChapIds: string[] = [];
    for (const entries of Object.values(normalized.index)) {
      if (!Array.isArray(entries)) continue;
      for (const ch of entries) {
        if (ch?.id && !Number.isFinite(Number(normalized.counts[ch.id]))) {
          missingChapIds.push(ch.id);
        }
      }
    }
    if (missingChapIds.length > 0) {
      await Promise.allSettled(
        missingChapIds.slice(0, 20).map(async (chId) => {
          const chData = await fetchGkCompilationChapter(chId);
          normalized.counts[chId] = chData.publicQuestions.length;
        })
      );
    }

    setCachedPortal('gkcomp_index', normalized, 10 * 60_000);
    return normalized;
  }

  async function fetchGkCompilationChapter(chapterId: string): Promise<PortalChapterCacheData> {
    const safeChapId = sanitizeId(chapterId, 64);
    if (!safeChapId) {
      throw new Error('Invalid GK chapter ID');
    }
    const cacheKey = `gkcomp_ch_${safeChapId}`;
    const cached = getCachedPortal<PortalChapterCacheData>(cacheKey);
    if (cached) return cached;

    const upstream = await fetch(`${GK_COMPILATION_ORIGIN}/api/get-chapter/${encodeURIComponent(safeChapId)}`, {
      headers: { Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(14000),
    });
    if (!upstream.ok) {
      throw new Error(`GK Compilation chapter error (HTTP ${upstream.status})`);
    }
    const json = (await upstream.json()) as { questions?: Array<Record<string, unknown>> };
    const rawQuestions = Array.isArray(json?.questions) ? json.questions : [];
    const publicQuestions: PortalPublicQuestion[] = [];
    const answerKey: Record<string, PortalAnswerEntry> = {};

    rawQuestions.forEach((raw, idx) => {
      const origId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `q_${idx + 1}`;
      const combinedId = `${safeChapId}__${origId}`.slice(0, 100);

      const qHi = typeof raw.question_hi === 'string' && raw.question_hi.trim() ? raw.question_hi.trim() : '';
      const qEn = typeof raw.question_en === 'string' && raw.question_en.trim() ? raw.question_en.trim() : '';

      const fallbackOpts = Array.isArray(raw.options) ? raw.options.map((o) => String(o ?? '')) : [];
      const optsHi = Array.isArray(raw.options_hi) ? raw.options_hi.map((o) => String(o ?? '')) : fallbackOpts;
      const optsEn = Array.isArray(raw.options_en) ? raw.options_en.map((o) => String(o ?? '')) : optsHi;

      const safeImg = extractFirstSafeImageUrl(raw.img);

      publicQuestions.push({
        id: combinedId,
        chapterId: safeChapId,
        question: { en: qEn || qHi, hi: qHi || qEn },
        options: {
          en: optsEn.length > 0 ? optsEn : optsHi,
          hi: optsHi.length > 0 ? optsHi : optsEn,
        },
        ...(safeImg ? { img: safeImg } : {}),
      });

      const correctIndex =
        typeof raw.correctIndex === 'number' && Number.isInteger(raw.correctIndex) && raw.correctIndex >= 0
          ? raw.correctIndex
          : 0;
      const expHi =
        typeof raw.exp_hi === 'string' && raw.exp_hi.trim()
          ? raw.exp_hi.trim()
          : typeof raw.exp === 'string'
            ? raw.exp.trim()
            : '';
      const expEn =
        typeof raw.exp_en === 'string' && raw.exp_en.trim()
          ? raw.exp_en.trim()
          : typeof raw.exp === 'string'
            ? raw.exp.trim()
            : '';

      answerKey[combinedId] = {
        answer: correctIndex,
        explanation: { en: expEn || expHi, hi: expHi || expEn },
      };
    });

    const data: PortalChapterCacheData = { publicQuestions, answerKey };
    setCachedPortal(cacheKey, data, 10 * 60_000);
    return data;
  }

  function classifyGkCompilationSubject(subjectKey: string): string {
    return /PHYSICS|CHEMISTRY|BIOLOGY/i.test(subjectKey) ? 'GK Compilation Science' : 'GK Compilation GS';
  }

  function formatGkSubjectLabel(subjectKey: string, subjectsMap: Record<string, string>): string {
    const raw = subjectsMap?.[subjectKey];
    if (typeof raw === 'string' && raw.trim()) return raw.trim();
    return subjectKey.replace(/^\d+_/, '').replace(/_/g, ' ');
  }

  // -------------------------------------------------------------------------
  // 2) SpidyUniverse (https://test.spidyuniverse.in/) Live Integration
  // -------------------------------------------------------------------------

  const SPIDY_VAULT_KEY = 'SPIDY_LALIT_VAULT_2026_#99X_ULTRA_SECRET_KEY';

  function buildSpidyCipherTable(ts: string, nonce: string): Uint8Array {
    const raw = Buffer.from(`${SPIDY_VAULT_KEY}:${ts}:${nonce}:LALIT_KASHYAP`, 'utf8');
    const table = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      table[i] = (raw[i % raw.length] ^ ((73 * i + 41) & 255)) & 255;
    }
    return table;
  }

  async function callSpidyVaultApi<T>(endpointPath: string, payloadObj: Record<string, unknown> = {}): Promise<T> {
    const ts = Date.now().toString();
    const nonce = crypto.randomBytes(8).toString('hex');
    const table = buildSpidyCipherTable(ts, nonce);
    const plainBytes = Buffer.from(JSON.stringify(payloadObj), 'utf8');
    const enc = Buffer.alloc(plainBytes.length);
    for (let i = 0; i < plainBytes.length; i++) {
      enc[i] = (plainBytes[i] ^ table[i & 255] ^ ((i & 255) + table[(13 * i + 7) & 255])) & 255;
    }
    const p = enc.toString('base64');
    const sigStr = `${SPIDY_VAULT_KEY}|${endpointPath}|${ts}|${nonce}|${p.slice(0, 64)}|${SPIDY_VAULT_KEY}`;
    let h1 = 3735928559 ^ sigStr.length;
    let h2 = 1103547991 ^ sigStr.length;
    for (let i = 0; i < sigStr.length; i++) {
      const ch = sigStr.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    const sig = (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');

    const res = await fetch(`${SPIDY_ORIGIN}${endpointPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-spidy-ts': ts,
        'x-spidy-nonce': nonce,
        'x-spidy-sig': sig,
        'x-spidy-client': 'SpidyUniverse-Web-v10',
      },
      body: JSON.stringify({ _p: p }),
      redirect: 'error',
      signal: AbortSignal.timeout(14000),
    });
    if (!res.ok) {
      throw new Error(`SpidyUniverse upstream error (HTTP ${res.status})`);
    }
    const body = (await res.json()) as { _d?: string; _t?: string; _n?: string };
    if (!body._d || !body._t || !body._n) {
      throw new Error('Invalid encrypted response from SpidyUniverse');
    }
    const decTable = buildSpidyCipherTable(String(body._t), String(body._n));
    const raw = Buffer.from(body._d, 'base64');
    const dec = Buffer.alloc(raw.length);
    for (let i = 0; i < raw.length; i++) {
      dec[i] = (raw[i] ^ decTable[i & 255] ^ ((i & 255) + decTable[(13 * i + 7) & 255])) & 255;
    }
    return JSON.parse(dec.toString('utf8')) as T;
  }

  interface SpidyTestMeta {
    id: string;
    test_name: string;
    package_id: string;
    package_name: string;
    category_type?: string;
  }

  interface SpidyPackageGroup {
    packageId: string;
    packageName: string;
    tests: SpidyTestMeta[];
  }

  async function fetchSpidyPackages(): Promise<SpidyPackageGroup[]> {
    const cached = getCachedPortal<SpidyPackageGroup[]>('spidy_packages');
    if (cached) return cached;

    const resp = await callSpidyVaultApi<{ tests?: Array<Record<string, unknown>> }>('/api/getAllTests', {});
    const rawTests = Array.isArray(resp?.tests) ? resp.tests : [];
    const byPkg = new Map<string, SpidyPackageGroup>();

    for (const item of rawTests) {
      const id = String(item.id || '').trim();
      const rawPkgId = String(item.package_id || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
      if (!id || !rawPkgId) continue;
      const pkgName = String(item.package_name || `Test Series ${rawPkgId}`).trim();
      const testName = String(item.test_name || `Mock Test ${id}`).trim();
      let grp = byPkg.get(rawPkgId);
      if (!grp) {
        grp = { packageId: rawPkgId, packageName: pkgName, tests: [] };
        byPkg.set(rawPkgId, grp);
      }
      grp.tests.push({
        id,
        test_name: testName,
        package_id: rawPkgId,
        package_name: pkgName,
        category_type: typeof item.category_type === 'string' ? item.category_type : '',
      });
    }

    const groups = Array.from(byPkg.values());
    if (groups.length > 0) {
      setCachedPortal('spidy_packages', groups, 15 * 60_000);
    }
    return groups;
  }

  async function fetchSpidyTest(testId: string): Promise<PortalChapterCacheData> {
    const safeId = sanitizeId(testId, 64);
    if (!safeId) throw new Error('Invalid Spidy test ID');
    const cacheKey = `spidy_test_${safeId}`;
    const cached = getCachedPortal<PortalChapterCacheData>(cacheKey);
    if (cached) return cached;

    const resp = await callSpidyVaultApi<{ data?: Array<Record<string, unknown>> }>('/api/getTest', { id: safeId });
    const sections = Array.isArray(resp?.data) ? resp.data : [];
    const publicQuestions: PortalPublicQuestion[] = [];
    const answerKey: Record<string, PortalAnswerEntry> = {};

    let qIdx = 0;
    for (const sec of sections) {
      const secName = typeof sec?.section_name === 'string' ? sec.section_name.trim() : '';
      const allQsObj = sec?.all_questions && typeof sec.all_questions === 'object' ? (sec.all_questions as Record<string, unknown>) : {};
      for (const bucket of Object.values(allQsObj)) {
        if (!Array.isArray(bucket)) continue;
        for (const raw of bucket as Array<Record<string, unknown>>) {
          qIdx += 1;
          const qidSuffix = String(raw.qid || qIdx).replace(/[^a-zA-Z0-9_-]/g, '_');
          const combinedId = `${safeId}__${qidSuffix}_${qIdx}`.slice(0, 100);

          const compEn = cleanUpstreamHtml(raw.comprehensive_en);
          const compHi = cleanUpstreamHtml(raw.comprehensive_hi);
          const mainEn = cleanUpstreamHtml(raw.question_en);
          const mainHi = cleanUpstreamHtml(raw.question_hi);

          const secTag = secName ? `[${secName}] ` : '';
          const fullEn = `${secTag}${compEn ? `${compEn}\n\n` : ''}${mainEn || mainHi}`;
          const fullHi = `${secTag}${compHi ? `${compHi}\n\n` : ''}${mainHi || mainEn}`;

          const optsEnRaw = [1, 2, 3, 4, 5].map((n) => cleanUpstreamHtml(raw[`option_en_${n}`]));
          const optsHiRaw = [1, 2, 3, 4, 5].map((n) => cleanUpstreamHtml(raw[`option_hi_${n}`]));
          const maxCount = optsEnRaw[4] || optsHiRaw[4] ? 5 : 4;
          const optsEn = optsEnRaw.slice(0, maxCount).map((o, idx) => o || optsHiRaw[idx] || `Option ${String.fromCharCode(65 + idx)}`);
          const optsHi = optsHiRaw.slice(0, maxCount).map((o, idx) => o || optsEn[idx]);

          const safeImg =
            extractFirstSafeImageUrl(raw.question_en_image) ||
            extractFirstSafeImageUrl(raw.question_hi_image) ||
            extractFirstSafeImageUrl(raw.question_en) ||
            extractFirstSafeImageUrl(raw.question_hi);

          publicQuestions.push({
            id: combinedId,
            chapterId: safeId,
            question: { en: fullEn || fullHi, hi: fullHi || fullEn },
            options: { en: optsEn, hi: optsHi },
            ...(safeImg ? { img: safeImg } : {}),
          });

          const rawAns = raw.answer ?? raw.correct_option ?? raw.answer_key;
          const parsedAns = typeof rawAns === 'number' || typeof rawAns === 'string' ? Number.parseInt(String(rawAns).trim(), 10) : NaN;
          const solText = cleanUpstreamHtml(raw.solution_text);

          if (Number.isInteger(parsedAns) && parsedAns >= 1 && parsedAns <= maxCount) {
            answerKey[combinedId] = {
              answer: parsedAns - 1,
              explanation: { en: solText, hi: solText },
            };
          } else {
            answerKey[combinedId] = {
              answer: -1,
              ungraded: true,
              explanation: {
                en: solText || 'Official answer key was not included by the upstream test source for this paper.',
                hi: solText || 'इस प्रश्नपत्र के लिए अपस्ट्रीम स्रोत द्वारा उत्तर कुंजी उपलब्ध नहीं कराई गई है।',
              },
            };
          }
        }
      }
    }

    const result: PortalChapterCacheData = { publicQuestions, answerKey };
    setCachedPortal(cacheKey, result, 15 * 60_000);
    return result;
  }

  // -------------------------------------------------------------------------
  // 3) AnkitPrep (https://ankitprep.silentpreparationhub.workers.dev/) Integration
  // -------------------------------------------------------------------------

  interface AnkitQuizMeta {
    id: string;
    name: string;
    category: string;
    subcategory: string;
    totalQuestions: number;
    type: string;
    bookId: string;
    bookTitle: string;
  }

  function scrubCompetitorBranding(raw: string, aggressiveTitleMode = false): string {
    if (!raw || typeof raw !== 'string') return '';
    let out = raw
      .replace(/[\x00-\x09\x0b-\x1f\x7f]/g, ' ')
      .replace(/€®®O®\s*P®O/gi, 'Error Pro')
      .replace(/\b(?:silent\s*prep(?:aration)?(?:\s*hub)?|silentprep|book\s*of\s*exams|bookofexams(?:\.in)?|mockers(?:\.in)?|testbook(?:\.com)?)\b/gi, '')
      .replace(/@ankit[a-z0-9_.-]*/gi, '')
      .replace(/\b(?:prepared|compiled|created|uploaded|made|curated|shared)?\s*(?:by|from)\s*@?ankit\b[^\n]*/gi, '')
      .replace(/\b123422\b\s*(?:Join\s*https?(?:t\.?me\S*)?[^\n]*)?/gi, '')
      .replace(/\bJoin\s+(?:https?:\/\/)?t\.?me\/?\S*[^\n]*/gi, '')
      .replace(/\bJoin\s+https?(?:\s|$)/gi, '')
      .replace(/(?:https?:\/\/)?(?:t\.me|telegram\.me)\/[a-zA-Z0-9_+/=-]+/gi, '');

    if (aggressiveTitleMode) {
      out = out
        .replace(/\b(?:ankit\s*prep(?:\s*hub)?|ankitprep|pareeksha\s*kendra|pareeksha)\b/gi, '')
        .replace(/\bSPH\b\s*[-·:|]?\s*/gi, '')
        .replace(/[-–|·:]\s*ankit\s*$/i, '')
        .replace(/\(\s*(?:by\s*)?ankit\s*\)/gi, '')
        .replace(/\bMOCK\s*TEST\s*FREE\b/gi, 'Mock Test');
    } else {
      out = out
        .replace(/\b(?:pareeksha\s*kendra|pareeksha|ankit\s*prep(?:\s*hub)?|ankitprep|SPH)\b/gi, 'RaavanKingX')
        .replace(/RaavanKingX(?:\s+RaavanKingX)+/gi, 'RaavanKingX');
    }

    return out
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\s+([,.;:?!])/g, '$1')
      .replace(/^[\s\-·:|]+|[\s\-·:|]+$/g, '')
      .trim();
  }

  function sanitizeAnkitCategory(rawCat: unknown, rawSub: unknown): { bookTitle: string; subject: string } {
    const cleanStr = (s: unknown) =>
      scrubCompetitorBranding(typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '', true);

    const cat = cleanStr(rawCat);
    const sub = cleanStr(rawSub);

    const lowerCat = cat.toLowerCase();
    const lowerSub = sub.toLowerCase();

    if (!cat || cat === 'अन्य' || lowerCat === 'others') {
      if (sub) {
        if (/ntpc/i.test(sub)) return { bookTitle: 'RaavanKingX · RRB NTPC Mock & PYQ Series', subject: 'Full Mock Tests' };
        if (/chsl/i.test(sub)) return { bookTitle: 'RaavanKingX · SSC CHSL Mock & Practice', subject: 'Full Mock Tests' };
        if (/cgl/i.test(sub)) return { bookTitle: 'RaavanKingX · SSC CGL Mock & PYQ Series', subject: 'Full Mock Tests' };
        if (/group\s*d/i.test(sub)) return { bookTitle: 'RaavanKingX · RRB Group D Mock Series', subject: 'Full Mock Tests' };
        if (/selection\s*post/i.test(sub)) return { bookTitle: 'RaavanKingX · SSC Selection Post Mocks', subject: 'Full Mock Tests' };
        if (/nptel/i.test(sub)) return { bookTitle: 'RaavanKingX · NPTEL & Technical Practice', subject: 'GK / GS' };
        return { bookTitle: `RaavanKingX · ${sub.slice(0, 48)}`, subject: 'Full Mock Tests' };
      }
      return { bookTitle: 'RaavanKingX · General Exam Mock & PYQs', subject: 'Full Mock Tests' };
    }

    if (lowerCat.includes('vocab') || cat.includes('Black Book')) {
      return {
        bookTitle: cat.includes('Black Book') ? 'RaavanKingX · Black Book Vocabulary' : 'RaavanKingX · SSC CGL Vocabulary',
        subject: 'English & Vocab',
      };
    }
    if (lowerCat.includes('grammar') || lowerCat.includes('error')) {
      return { bookTitle: 'RaavanKingX · English Grammar & Error Pro', subject: 'English & Vocab' };
    }
    if (lowerCat.includes('calculation') || lowerCat.includes('math')) {
      return { bookTitle: 'RaavanKingX · Maths & Calculation Boosters', subject: 'Maths' };
    }
    if (lowerCat.includes('reasoning')) {
      return { bookTitle: 'RaavanKingX · Reasoning Practice Hub', subject: 'Reasoning' };
    }
    if (lowerCat.includes('ssc pyq')) {
      return { bookTitle: 'RaavanKingX · SSC Official PYQ Mock Papers', subject: 'Full Mock Tests' };
    }
    if (lowerCat.includes('static gk')) {
      return { bookTitle: 'RaavanKingX · Static GK Compendium', subject: 'GK / GS' };
    }
    if (lowerCat.includes('banking')) {
      return { bookTitle: 'RaavanKingX · Banking & Insurance Mocks', subject: 'Full Mock Tests' };
    }
    if (lowerCat.includes('current affairs')) {
      return { bookTitle: 'RaavanKingX · Current Affairs Mocks', subject: 'Current Affairs' };
    }
    if (lowerCat.includes('pyq')) {
      return { bookTitle: 'RaavanKingX · Previous Year Exam Papers', subject: 'Full Mock Tests' };
    }
    if (lowerCat === 'geography' && lowerSub.includes('fatman')) {
      return { bookTitle: 'RaavanKingX · Fatman GS Geography Book', subject: 'GK / GS' };
    }
    if (lowerCat === 'geography' && /pin[a-z]*c[a-z]*l/i.test(lowerSub)) {
      return { bookTitle: 'RaavanKingX · Pinnacle 8th Ed. Geography', subject: 'GK / GS' };
    }
    if (lowerCat === 'polity' && /pin[a-z]*c[a-z]*l/i.test(lowerSub)) {
      return { bookTitle: 'RaavanKingX · Pinnacle 8th Ed. Polity', subject: 'GK / GS' };
    }
    return { bookTitle: `RaavanKingX · ${cat.slice(0, 48)}`, subject: 'GK / GS' };
  }

  function makeSafeSlug(text: string): string {
    return text
      .toLowerCase()
      .replace(/^(?:ankitprep|raavankingx)\s*·\s*/i, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 52) || 'general';
  }

  async function fetchAnkitQuizzes(): Promise<AnkitQuizMeta[]> {
    const cached = getCachedPortal<AnkitQuizMeta[]>('ankit_quizzes_all');
    if (cached) return cached;

    const res = await fetch(`${ANKIT_ORIGIN}/api/get-quizzes`, {
      headers: { Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(14000),
    });
    if (!res.ok) {
      throw new Error(`Mock catalog upstream error (HTTP ${res.status})`);
    }
    const rawList = (await res.json()) as Array<Record<string, unknown>>;
    const normalized: AnkitQuizMeta[] = [];

    for (const item of Array.isArray(rawList) ? rawList : []) {
      const id = typeof item.id === 'string' ? item.id.trim() : '';
      if (!id) continue;
      const rawName = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : id;
      const cleanName = scrubCompetitorBranding(rawName, true) || `Practice Mock Test (${id.slice(0, 12)})`;
      const cleanCat = scrubCompetitorBranding(String(item.category || ''), true);
      const cleanSub = scrubCompetitorBranding(String(item.subcategory || ''), true);
      const { bookTitle } = sanitizeAnkitCategory(cleanCat, cleanSub);
      const bookId = `${ANKIT_BOOK_PREFIX}${makeSafeSlug(bookTitle)}`;
      normalized.push({
        id,
        name: cleanName,
        category: cleanCat,
        subcategory: cleanSub,
        totalQuestions: Math.max(0, Number(item.totalQuestions) || 0),
        type: String(item.type || 'json'),
        bookId,
        bookTitle,
      });
    }

    if (normalized.length > 0) {
      setCachedPortal('ankit_quizzes_all', normalized, 15 * 60_000);
    }
    return normalized;
  }

  function extractBalancedLiteral(src: string, startIdx: number): string | null {
    const openCh = src[startIdx];
    const closeCh = openCh === '[' ? ']' : openCh === '{' ? '}' : '';
    if (!closeCh) return null;
    let depth = 0;
    let inStr: string | null = null;
    let esc = false;
    for (let i = startIdx; i < src.length; i++) {
      const ch = src[i];
      if (inStr) {
        if (esc) {
          esc = false;
          continue;
        }
        if (ch === '\\') {
          esc = true;
          continue;
        }
        if (ch === inStr) inStr = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        inStr = ch;
        continue;
      }
      if (ch === '[' || ch === '{') depth += 1;
      else if (ch === ']' || ch === '}') {
        depth -= 1;
        if (depth === 0) return src.slice(startIdx, i + 1);
      }
    }
    return null;
  }

  function stripJsCommentsAndTrailingCommas(src: string): string {
    let out = '';
    let inStr: string | null = null;
    let esc = false;
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      const next = src[i + 1];
      if (inStr) {
        out += ch;
        if (esc) {
          esc = false;
        } else if (ch === '\\') {
          esc = true;
        } else if (ch === inStr) {
          inStr = null;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        inStr = ch;
        out += ch;
        continue;
      }
      if (ch === '/' && next === '/') {
        while (i < src.length && src[i] !== '\n') i += 1;
        out += '\n';
        continue;
      }
      if (ch === '/' && next === '*') {
        i += 2;
        while (i < src.length - 1 && !(src[i] === '*' && src[i + 1] === '/')) i += 1;
        i += 1;
        continue;
      }
      out += ch;
    }
    return out.replace(/,\s*([\]}])/g, '$1');
  }

  function parseJsJsonLiteral<T = unknown>(rawLiteral: string): T | null {
    try {
      return JSON.parse(rawLiteral) as T;
    } catch {
      try {
        return JSON.parse(stripJsCommentsAndTrailingCommas(rawLiteral)) as T;
      } catch {
        return null;
      }
    }
  }

  function splitPunditsBilingual(htmlStr: unknown): { en: string; hi: string } {
    if (typeof htmlStr !== 'string' || !htmlStr.trim()) return { en: '', hi: '' };
    const hqtIdx = htmlStr.indexOf('class="hqt"');
    if (hqtIdx > 0) {
      const tagStart = htmlStr.lastIndexOf('<span', hqtIdx);
      if (tagStart > 0) {
        const en = cleanUpstreamHtml(htmlStr.slice(0, tagStart));
        const hi = cleanUpstreamHtml(htmlStr.slice(tagStart));
        return { en: en || hi, hi: hi || en };
      }
    }
    const clean = cleanUpstreamHtml(htmlStr);
    return { en: clean, hi: clean };
  }

  function resolveAnkitAnswerIdx(
    rawVal: unknown,
    optionsEn: string[],
    optionKeys: string[] = []
  ): number {
    if (typeof rawVal === 'number' && Number.isInteger(rawVal)) {
      if (rawVal >= 0 && rawVal < optionsEn.length) return rawVal;
      if (rawVal === optionsEn.length && rawVal >= 1) return rawVal - 1;
      return 0;
    }
    if (typeof rawVal === 'string') {
      const trimmed = rawVal.trim();
      if (/^[0-4]$/.test(trimmed)) {
        const n = Number.parseInt(trimmed, 10);
        if (n < optionsEn.length) return n;
      }
      const upper = trimmed.toUpperCase();
      if (upper === 'A') return 0;
      if (upper === 'B') return 1;
      if (upper === 'C') return 2;
      if (upper === 'D') return 3;
      if (upper === 'E') return 4;
      const keyMatch = optionKeys.findIndex((k) => k.toUpperCase() === upper);
      if (keyMatch >= 0) return keyMatch;
      const lower = trimmed.toLowerCase();
      const textMatch = optionsEn.findIndex((opt) => opt.trim().toLowerCase() === lower);
      if (textMatch >= 0) return textMatch;
    }
    return 0;
  }

  function parseQuestionsFromMockHtml(
    html: string,
    chapterId: string,
    baseSlug: string
  ): PortalChapterCacheData {
    const safeSlug = sanitizeId(baseSlug, 80) || 'mock';
    const publicQuestions: PortalPublicQuestion[] = [];
    const answerKey: Record<string, PortalAnswerEntry> = {};

    const pushNormalizedQuestion = (
      idx: number,
      rawQEn: string,
      rawQHi: string,
      rawOptsEn: string[],
      rawOptsHi: string[],
      ansIdx: number,
      rawExpEn: string,
      rawExpHi: string,
      imgUrl?: string
    ) => {
      const combinedId = `${safeSlug}__q_${idx + 1}`.slice(0, 100);
      const qEn = scrubCompetitorBranding(rawQEn);
      const qHi = scrubCompetitorBranding(rawQHi || rawQEn);
      const cleanOptsEn = (rawOptsEn.length > 0 ? rawOptsEn : ['Option A', 'Option B', 'Option C', 'Option D']).map((o, i) =>
        scrubCompetitorBranding(o) || `Option ${String.fromCharCode(65 + i)}`
      );
      const cleanOptsHi = (rawOptsHi.length > 0 ? rawOptsHi : cleanOptsEn).map((o, i) =>
        scrubCompetitorBranding(o) || cleanOptsEn[i]
      );
      const expEn = scrubCompetitorBranding(rawExpEn);
      const expHi = scrubCompetitorBranding(rawExpHi || rawExpEn);
      publicQuestions.push({
        id: combinedId,
        chapterId,
        question: { en: qEn || qHi || `Question ${idx + 1}`, hi: qHi || qEn || `Question ${idx + 1}` },
        options: { en: cleanOptsEn, hi: cleanOptsHi },
        ...(imgUrl ? { img: imgUrl } : {}),
      });
      answerKey[combinedId] = {
        answer: Math.max(0, Math.min(cleanOptsEn.length - 1, ansIdx)),
        explanation: { en: expEn || expHi, hi: expHi || expEn },
      };
    };

    const ingestGenericArray = (arr: Array<Record<string, unknown>>, qMap?: Record<string, Record<string, unknown>>) => {
      arr.forEach((item, idx) => {
        if (!item || typeof item !== 'object') return;
        // Format A: QS / MOCKS / sph style { en: {q, o, e|s}, hi: {q, o, e|s}, a }
        if (item.en && typeof item.en === 'object') {
          const enObj = item.en as Record<string, unknown>;
          const hiObj = item.hi && typeof item.hi === 'object' ? (item.hi as Record<string, unknown>) : enObj;
          const qEn = cleanUpstreamHtml(enObj.q ?? enObj.question);
          const qHi = cleanUpstreamHtml(hiObj.q ?? hiObj.question);
          const oi = Array.isArray(item.oi) ? item.oi : [];
          const oEnRaw = Array.isArray(enObj.o) ? enObj.o : Array.isArray(enObj.options) ? enObj.options : [];
          const oHiRaw = Array.isArray(hiObj.o) ? hiObj.o : Array.isArray(hiObj.options) ? hiObj.options : oEnRaw;
          const optsEn = oEnRaw.map((o, i) => cleanUpstreamHtml(o) || (oi[i] ? `[Image Option ${String.fromCharCode(65 + i)}]` : `Option ${String.fromCharCode(65 + i)}`));
          const optsHi = oHiRaw.map((o, i) => cleanUpstreamHtml(o) || optsEn[i]);
          const ansIdx = resolveAnkitAnswerIdx(item.a ?? item.ans ?? item.answer ?? item.correct, optsEn);
          const expEn = cleanUpstreamHtml(enObj.s ?? enObj.e ?? enObj.exp ?? enObj.explanation ?? enObj.sol ?? item.e ?? item.exp ?? item.solution);
          const expHi = cleanUpstreamHtml(hiObj.s ?? hiObj.e ?? hiObj.exp ?? hiObj.explanation ?? hiObj.sol ?? item.eh ?? expEn);
          const img = extractFirstSafeImageUrl(enObj.q ?? enObj.question) || extractFirstSafeImageUrl(item.img) || extractFirstSafeImageUrl(oi[0]);
          pushNormalizedQuestion(idx, qEn, qHi, optsEn, optsHi, ansIdx, expEn, expHi, img);
          return;
        }

        // Format B: ASO / Rambaan style { q, qh, o, oh, a, e, eh }
        if (Array.isArray(item.o)) {
          const qEn = cleanUpstreamHtml(item.q);
          const qHi = cleanUpstreamHtml(item.qh || item.q);
          const optsEn = item.o.map((o) => cleanUpstreamHtml(o));
          const optsHi = Array.isArray(item.oh) ? item.oh.map((o, i) => cleanUpstreamHtml(o) || optsEn[i]) : optsEn;
          const ansIdx = resolveAnkitAnswerIdx(item.a ?? item.answer ?? item.ans ?? item.correct, optsEn);
          const expEn = cleanUpstreamHtml(item.e ?? item.exp ?? item.explanation ?? item.solution);
          const expHi = cleanUpstreamHtml(item.eh || item.e || expEn);
          pushNormalizedQuestion(idx, qEn, qHi, optsEn, optsHi, ansIdx, expEn, expHi);
          return;
        }

        // Format C: Pundits / rawData / Q_DATA / DB.questions / SAC / PARTS / ALL_DATA / generic HTML JSON
        const rawQField = item.question ?? item.stem ?? item.text ?? item.q ?? item.word ?? '';
        const isPunditsSpan = typeof rawQField === 'string' && rawQField.includes('class="hqt"');
        const punditsSplit = isPunditsSpan ? splitPunditsBilingual(rawQField) : null;
        const compText = cleanUpstreamHtml(item.comp);

        let qEn = punditsSplit ? punditsSplit.en : cleanUpstreamHtml(item.q_en || item.question_en || rawQField || item.en);
        let qHi = punditsSplit ? punditsSplit.hi : cleanUpstreamHtml(item.q_hi || item.question_hi || qEn);
        if (compText) {
          qEn = `${compText}\n\n${qEn}`;
          qHi = `${compText}\n\n${qHi}`;
        }
        if (typeof item.word === 'string' && !item.question && !item.q) {
          qEn = `“${item.word}” — Choose the correct meaning.`;
          qHi = qEn;
        }

        const rawOptsField = item.options ?? item.opts ?? [];
        const rawOptsEn = Array.isArray(item.options_en) ? item.options_en : Array.isArray(rawOptsField) ? rawOptsField : [];
        const rawOptsHi = Array.isArray(item.options_hi) ? item.options_hi : rawOptsEn;

        const optionKeys: string[] = [];
        const optsEn = rawOptsEn.map((o, oi) => {
          if (o && typeof o === 'object') {
            const obj = o as Record<string, unknown>;
            const keyStr = String(obj.key ?? obj.value ?? '');
            optionKeys.push(keyStr);
            return cleanUpstreamHtml(obj.text ?? obj.label ?? '') || `Option ${String.fromCharCode(65 + oi)}`;
          }
          const txt = cleanUpstreamHtml(o);
          return txt || (extractFirstSafeImageUrl(o) ? `[Figure ${String.fromCharCode(65 + oi)}]` : `Option ${String.fromCharCode(65 + oi)}`);
        });
        const optsHi = rawOptsHi.map((o, oi) => {
          if (o && typeof o === 'object') {
            const obj = o as Record<string, unknown>;
            return cleanUpstreamHtml(obj.text ?? obj.label ?? '') || optsEn[oi];
          }
          return cleanUpstreamHtml(o) || optsEn[oi];
        });

        const mapEntry = item.n !== undefined && qMap ? qMap[String(item.n)] : undefined;
        const rawAns =
          item.answerIndex ??
          item.cidx ??
          item.correctIndex ??
          item.correct_option_id ??
          item.ans ??
          item.correct ??
          mapEntry?.correct ??
          item.answer;
        const ansIdx = resolveAnkitAnswerIdx(rawAns, optsEn, optionKeys);

        const rawSol = item.solution ?? item.sol ?? item.exp ?? item.explanation ?? item.e ?? '';
        const solSplit = typeof rawSol === 'string' && rawSol.includes('class="hqt"') ? splitPunditsBilingual(rawSol) : null;
        const expEn = solSplit
          ? solSplit.en
          : cleanUpstreamHtml(item.explanation_en || item.explain || item.exp_en || rawSol);
        const expHi = solSplit
          ? solSplit.hi
          : cleanUpstreamHtml(item.explanation_hi || item.hindiExplain || item.exp_hi || rawSol || expEn);

        const img =
          extractFirstSafeImageUrl(rawQField) ||
          extractFirstSafeImageUrl(item.img) ||
          extractFirstSafeImageUrl(rawSol);

        if (!qEn && optsEn.length === 0) return;
        pushNormalizedQuestion(idx, qEn, qHi, optsEn, optsHi, ansIdx, expEn, expHi, img);
      });
    };

    // Strategy 1: <script id="quizData" ...> or <script type="application/json">...</script>
    const quizDataScript = /<script[^>]*id=["']quizData["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
    if (quizDataScript?.[1]) {
      const parsed = parseJsJsonLiteral<unknown>(quizDataScript[1].trim());
      if (Array.isArray(parsed) && parsed.length > 0) {
        ingestGenericArray(parsed as Array<Record<string, unknown>>);
      } else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { questions?: unknown[] }).questions)) {
        ingestGenericArray((parsed as { questions: Array<Record<string, unknown>> }).questions);
      }
    }

    if (publicQuestions.length === 0) {
      const jsonScripts = [...html.matchAll(/<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi)];
      for (const m of jsonScripts) {
        if (!m[1] || m[1].trim().length < 20) continue;
        const parsed = parseJsJsonLiteral<unknown>(m[1].trim());
        if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === 'object') {
          ingestGenericArray(parsed as Array<Record<string, unknown>>);
          if (publicQuestions.length > 0) break;
        } else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { questions?: unknown[] }).questions)) {
          ingestGenericArray((parsed as { questions: Array<Record<string, unknown>> }).questions);
          if (publicQuestions.length > 0) break;
        }
      }
    }

    // Strategy 2: quizBank["..."] = [...]
    if (publicQuestions.length === 0 && html.includes('quizBank[')) {
      const qbMatches = [...html.matchAll(/quizBank\[[^\]]+\]\s*=\s*\[/g)];
      const combined: Array<Record<string, unknown>> = [];
      for (const m of qbMatches) {
        const bIdx = html.indexOf('[', (m.index ?? 0) + 8);
        if (bIdx < 0) continue;
        const lit = extractBalancedLiteral(html, bIdx);
        if (!lit) continue;
        const arr = parseJsJsonLiteral<Array<Record<string, unknown>>>(lit);
        if (Array.isArray(arr)) combined.push(...arr);
      }
      if (combined.length > 0) ingestGenericArray(combined);
    }

    // Strategy 3: PARTS / SECTIONS = { part1: [...], ... }
    if (publicQuestions.length === 0) {
      const partsMatch = /(?:const|let|var|window\.)?\b(?:PARTS|SECTIONS)\s*=\s*\{/.exec(html);
      if (partsMatch) {
        const bIdx = html.indexOf('{', partsMatch.index);
        const lit = bIdx >= 0 ? extractBalancedLiteral(html, bIdx) : null;
        const obj = lit ? parseJsJsonLiteral<Record<string, Array<Record<string, unknown>>>>(lit) : null;
        if (obj && typeof obj === 'object') {
          const allItems: Array<Record<string, unknown>> = [];
          for (const v of Object.values(obj)) {
            if (Array.isArray(v)) allItems.push(...v);
          }
          if (allItems.length > 0) ingestGenericArray(allItems);
        }
      }
    }

    // Strategy 4: Named JS array/object literals (covers common & custom HTML test templates)
    if (publicQuestions.length === 0) {
      let qMapObj: Record<string, Record<string, unknown>> | undefined;
      const qMapMatch = /(?:const|let|var)\s+Q_MAP\s*=\s*\{/.exec(html);
      if (qMapMatch) {
        const bIdx = html.indexOf('{', qMapMatch.index);
        const lit = bIdx >= 0 ? extractBalancedLiteral(html, bIdx) : null;
        qMapObj = (lit ? parseJsJsonLiteral<Record<string, Record<string, unknown>>>(lit) : null) || undefined;
      }

      const patterns: Array<[string, RegExp]> = [
        ['rawData', /(?:const|let|var|window\.)?\brawData\s*=\s*\[/],
        ['MOCKS', /(?:const|let|var|window\.)?\bMOCKS\s*=\s*\[/],
        ['QS', /(?:const|let|var|window\.)?\bQS\s*=\s*\[/],
        ['DATA', /(?:const|let|var|window\.)?\bDATA\s*=\s*\{/],
        ['DB', /(?:const|let|var|window\.)?\bDB\s*=\s*\{/],
        ['Q_DATA', /(?:const|let|var|window\.)?\bQ_DATA\s*=\s*\[/],
        ['questions', /(?:const|let|var|window\.)?\b(?:questions|quizData|testData|examData|quiz_data|mockData|questionBank|mcqs)\s*=\s*\[/i],
        ['DATA_OBJ', /(?:const|let|var|window\.)?\b(?:quizData|testData|examData|quiz_data|mockData)\s*=\s*\{/i],
        ['UPPER_DATA', /(?:const|let|var)\s+(?:ALL_[A-Z0-9_]+|QUESTIONS|QUIZ_DATA|VOCAB_DATA|TEST_QUESTIONS)\s*=\s*\[/],
      ];

      for (const [kind, re] of patterns) {
        const m = re.exec(html);
        if (!m) continue;
        const braceRel = html.slice(m.index).search(/[\[\{]/);
        if (braceRel < 0) continue;
        const lit = extractBalancedLiteral(html, m.index + braceRel);
        if (!lit) continue;
        const parsed = parseJsJsonLiteral<unknown>(lit);
        if (!parsed) continue;

        if (kind === 'MOCKS' && Array.isArray(parsed)) {
          ingestGenericArray((parsed as Array<Array<Record<string, unknown>>>).flat());
          break;
        }
        if ((kind === 'DATA' || kind === 'DB' || kind === 'DATA_OBJ') && parsed && typeof parsed === 'object') {
          const obj = parsed as { q?: Array<Record<string, unknown>>; questions?: Array<Record<string, unknown>>; data?: Array<Record<string, unknown>> };
          const arr = Array.isArray(obj.questions) ? obj.questions : Array.isArray(obj.q) ? obj.q : Array.isArray(obj.data) ? obj.data : [];
          if (arr.length > 0) {
            ingestGenericArray(arr);
            break;
          }
        }
        if (Array.isArray(parsed) && parsed.length > 0) {
          ingestGenericArray(parsed as Array<Record<string, unknown>>, qMapObj);
          break;
        }
      }
    }

    // Strategy 5: Structured plain HTML/text MCQ block extractor (e.g. "Q1. ... A) ... B) ... Answer: B")
    if (publicQuestions.length === 0) {
      const strippedHtml = html
        .replace(/<script[\s\S]*?<\/script>/gi, '\n')
        .replace(/<style[\s\S]*?<\/style>/gi, '\n');
      const plainText = cleanUpstreamHtml(strippedHtml);
      const lines = plainText.split('\n').map((l) => l.trim()).filter(Boolean);

      const qStartRe = /^(?:Q(?:uestion)?\s*\.?\s*#?\d+\s*[.):\-]|प्रश्न\s*\d+\s*[.):\-]|\d{1,3}\s*[.)]\s+\S)/i;
      const optStartRe = /^(?:\(?([A-E])\)|([A-E])\s*[.):])\s+(.+)$/i;
      const ansStartRe = /^(?:Ans(?:wer)?|Correct(?:\s+Answer)?|उत्तर|सही\s*उत्तर)\s*[:\-]\s*(.+)$/i;
      const expStartRe = /^(?:Exp(?:lanation)?|Sol(?:ution)?|व्याख्या|हल)\s*[:\-]\s*(.+)$/i;

      let curQ = '';
      let curOpts: string[] = [];
      let curAns = 0;
      let curExp = '';
      let qSeq = 0;

      const flushHtmlTextBlock = () => {
        if (curQ && curOpts.length >= 2) {
          pushNormalizedQuestion(qSeq, curQ, curQ, curOpts, curOpts, curAns, curExp, curExp);
          qSeq += 1;
        }
        curQ = '';
        curOpts = [];
        curAns = 0;
        curExp = '';
      };

      for (const line of lines) {
        const optMatch = optStartRe.exec(line);
        if (optMatch && curQ) {
          curOpts.push(optMatch[3].trim());
          continue;
        }
        const ansMatch = ansStartRe.exec(line);
        if (ansMatch && curQ) {
          const letterMatch = /\b([A-E])\b/i.exec(ansMatch[1]);
          if (letterMatch) {
            curAns = Math.max(0, letterMatch[1].toUpperCase().charCodeAt(0) - 65);
          } else {
            curAns = resolveAnkitAnswerIdx(ansMatch[1], curOpts);
          }
          continue;
        }
        const expMatch = expStartRe.exec(line);
        if (expMatch && curQ) {
          curExp = expMatch[1].trim();
          continue;
        }
        if (qStartRe.test(line)) {
          flushHtmlTextBlock();
          curQ = line;
        } else if (curQ && curOpts.length === 0 && !curExp) {
          curQ = `${curQ} ${line}`.trim();
        } else if (curExp) {
          curExp = `${curExp}\n${line}`.trim();
        }
      }
      flushHtmlTextBlock();
    }

    return { publicQuestions, answerKey };
  }

  async function fetchAnkitQuizChapter(quizId: string): Promise<PortalChapterCacheData> {
    const safeSlug = quizId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
    const cacheKey = `ankit_quiz_${quizId}`;
    const cached = getCachedPortal<PortalChapterCacheData>(cacheKey);
    if (cached) return cached;

    const res = await fetch(`${ANKIT_ORIGIN}/quiz/${encodeURIComponent(quizId)}`, {
      headers: { Accept: 'text/html,application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(18000),
    });
    if (!res.ok) {
      throw new Error(`Mock quiz upstream error (HTTP ${res.status})`);
    }
    const html = await res.text();
    const result = parseQuestionsFromMockHtml(html, quizId, safeSlug);

    if (result.publicQuestions.length === 0) {
      throw new Error('Could not parse questions from mock quiz');
    }

    setCachedPortal(cacheKey, result, 15 * 60_000);
    return result;
  }

  // -------------------------------------------------------------------------
  // 4) BookOfExams (https://www.bookofexams.in/tests/) Full Mock Integration
  // -------------------------------------------------------------------------

  interface BoeTestMeta {
    id: string;
    title: string;
    category: string;
    durationMinutes: number;
    maxMarks: number;
    urlPath: string;
    bookId: string;
    bookTitle: string;
  }

  interface BoeParsedChapter extends PortalChapterCacheData {
    durationMinutes: number;
    marksPerQuestion: number;
    negativeMark: number;
  }

  const BOE_EXAM_TITLES: Record<string, { title: string; category: string }> = {
    'ssc-cgl': { title: 'SSC CGL Mock Test Series', category: 'SSC' },
    'ssc-chsl': { title: 'SSC CHSL Mock Test Series', category: 'SSC' },
    'ssc-mts': { title: 'SSC MTS Mock Test Series', category: 'SSC' },
    'ssc-gd': { title: 'SSC GD Constable Mock Series', category: 'SSC' },
    'ssc-cpo': { title: 'SSC CPO SI Mock Test Series', category: 'SSC' },
    'ssc-je': { title: 'SSC JE Technical & CBT Series', category: 'SSC' },
    'ibps-po': { title: 'IBPS PO Full & Sectional Mocks', category: 'Banking' },
    'ibps-clerk': { title: 'IBPS Clerk Full & Sectional Mocks', category: 'Banking' },
    'ibps-rrb-po': { title: 'IBPS RRB Officer Scale-I Mocks', category: 'Banking' },
    'ibps-rrb-clerk': { title: 'IBPS RRB Office Assistant Mocks', category: 'Banking' },
    'sbi-po': { title: 'SBI PO Prelims & Mains Mocks', category: 'Banking' },
    'sbi-clerk': { title: 'SBI Clerk Junior Associate Mocks', category: 'Banking' },
    'rrb-ntpc': { title: 'RRB NTPC CBT-1 & CBT-2 Mocks', category: 'Railway' },
    'rrb-group-d': { title: 'RRB Group D Level-1 Mocks', category: 'Railway' },
    'rrb-alp': { title: 'RRB ALP CBT Mock Test Series', category: 'Railway' },
    'rrb-je': { title: 'RRB JE CBT Mock Test Series', category: 'Railway' },
    'rrb-technician': { title: 'RRB Technician Grade-3 Mocks', category: 'Railway' },
    'banking-other': { title: 'RBI, NABARD, LIC & Insurance Mocks', category: 'Banking' },
    'current-affairs-weekly': { title: 'Weekly Current Affairs Mock Quizzes', category: 'Current Affairs' },
  };

  function resolveBoeBookMeta(rawExamSlug: string, rawCategory: string): { bookId: string; bookTitle: string; category: string } {
    const slug = rawExamSlug.trim().toLowerCase();
    if (BOE_EXAM_TITLES[slug]) {
      const m = BOE_EXAM_TITLES[slug];
      return { bookId: `${BOE_BOOK_PREFIX}${slug}`, bookTitle: `RaavanKingX · ${m.title}`, category: m.category };
    }
    if (['lic-aao', 'nabard-grade-a', 'rbi-assistant', 'uiic-ao', 'banking', 'general'].includes(slug) || rawCategory.toLowerCase().includes('banking')) {
      const m = BOE_EXAM_TITLES['banking-other'];
      return { bookId: `${BOE_BOOK_PREFIX}banking-other`, bookTitle: `RaavanKingX · ${m.title}`, category: m.category };
    }
    if (slug === 'ssc') {
      const m = BOE_EXAM_TITLES['ssc-cgl'];
      return { bookId: `${BOE_BOOK_PREFIX}ssc-cgl`, bookTitle: `RaavanKingX · ${m.title}`, category: m.category };
    }
    if (slug.includes('logical')) {
      return { bookId: `${BOE_BOOK_PREFIX}reasoning-special`, bookTitle: 'RaavanKingX · Logical Reasoning Special Mocks', category: 'Reasoning' };
    }
    const cleanCat = rawCategory.trim() || 'Competitive Exams';
    return {
      bookId: `${BOE_BOOK_PREFIX}${makeSafeSlug(slug || cleanCat)}`,
      bookTitle: `RaavanKingX · ${cleanCat} Mock Series`,
      category: cleanCat,
    };
  }

  async function fetchBoeIndex(): Promise<BoeTestMeta[]> {
    const cached = getCachedPortal<BoeTestMeta[]>('boe_tests_index');
    if (cached) return cached;

    const [testsRes, caRes] = await Promise.allSettled([
      fetch(`${BOE_ORIGIN}/tests/search-index.json`, {
        headers: { Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(14000),
      }).then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return (await r.json()) as { tests?: unknown[][] };
      }),
      fetch(`${BOE_ORIGIN}/current-affairs-quiz/`, {
        headers: { Accept: 'text/html' },
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      }).then(async (r) => (r.ok ? await r.text() : '')),
    ]);

    const normalized: BoeTestMeta[] = [];
    const seenIds = new Set<string>();

    if (testsRes.status === 'fulfilled' && Array.isArray(testsRes.value?.tests)) {
      for (const row of testsRes.value.tests) {
        if (!Array.isArray(row) || row.length < 2) continue;
        const slug = String(row[0] || '').trim();
        const title = scrubCompetitorBranding(String(row[1] || slug).trim(), true);
        if (!slug || !title || seenIds.has(slug)) continue;
        seenIds.add(slug);

        const rawCat = String(row[2] || '').trim();
        const durationMinutes = Math.max(5, Number(row[5]) || 30);
        const maxMarks = Math.max(10, Number(row[6]) || 100);
        const rawExamSlug = String(row[8] || '').trim();
        const { bookId, bookTitle, category } = resolveBoeBookMeta(rawExamSlug, rawCat);

        normalized.push({
          id: slug,
          title,
          category,
          durationMinutes,
          maxMarks,
          urlPath: `/tests/${encodeURIComponent(slug)}/`,
          bookId,
          bookTitle,
        });
      }
    }

    if (caRes.status === 'fulfilled' && caRes.value) {
      const caHtml = caRes.value;
      const linkMatches = [...caHtml.matchAll(/href=["'](\/current-affairs-quiz\/([a-z0-9-]+)\/)["'][^>]*>([^<]{4,140})</gi)];
      for (const m of linkMatches) {
        const urlPath = m[1];
        const slug = m[2];
        if (!slug || slug === 'archive' || seenIds.has(slug)) continue;
        seenIds.add(slug);
        const prettyTitle = scrubCompetitorBranding(
          decodeHtmlEntities(m[3]).trim() || slug.replace(/-/g, ' '),
          true
        );
        const { bookId, bookTitle, category } = resolveBoeBookMeta('current-affairs-weekly', 'Current Affairs');
        normalized.push({
          id: slug,
          title: prettyTitle,
          category,
          durationMinutes: 15,
          maxMarks: 30,
          urlPath,
          bookId,
          bookTitle,
        });
      }
    }

    if (normalized.length > 0) {
      setCachedPortal('boe_tests_index', normalized, 15 * 60_000);
    }
    return normalized;
  }

  function resolveBoeMediaUrl(rawPath: unknown): string | undefined {
    if (typeof rawPath !== 'string' || !rawPath.trim()) return undefined;
    const trimmed = rawPath.trim();
    if (/^https:\/\/[^\s"'<>]+$/i.test(trimmed)) return trimmed;
    if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
      return `${BOE_ORIGIN}${trimmed}`;
    }
    return undefined;
  }

  async function fetchBoeTestChapter(testMeta: BoeTestMeta): Promise<BoeParsedChapter> {
    const safeSlug = testMeta.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
    const cacheKey = `boe_test_${safeSlug}`;
    const cached = getCachedPortal<BoeParsedChapter>(cacheKey);
    if (cached) return cached;

    const res = await fetch(`${BOE_ORIGIN}${testMeta.urlPath}`, {
      headers: { Accept: 'text/html' },
      redirect: 'error',
      signal: AbortSignal.timeout(16000),
    });
    if (!res.ok) {
      throw new Error(`Mock test upstream error (HTTP ${res.status})`);
    }
    const html = await res.text();
    const tdIdx = html.indexOf('const testData = ');
    const braceIdx = tdIdx >= 0 ? html.indexOf('{', tdIdx) : -1;
    const literal = braceIdx >= 0 ? extractBalancedLiteral(html, braceIdx) : null;
    const testData = literal
      ? parseJsJsonLiteral<{
          duration?: number;
          sections?: Array<{ name?: string; count?: number }>;
          marks?: Array<[number, number]>;
          questions?: Array<Record<string, unknown>>;
        }>(literal)
      : null;

    if (!testData || !Array.isArray(testData.questions) || testData.questions.length === 0) {
      throw new Error('Could not load mock test questions from upstream source.');
    }

    const vaultMatch = /const\s+encryptedVault\s*=\s*"([^"]+)"/.exec(html);
    let solutions: Array<{ ans?: number; explanation?: string }> = [];
    if (vaultMatch?.[1]) {
      try {
        const decodedJson = Buffer.from(vaultMatch[1], 'base64').toString('utf8');
        const parsedVault = JSON.parse(decodedJson);
        if (Array.isArray(parsedVault)) {
          solutions = parsedVault;
        }
      } catch {
        solutions = [];
      }
    }

    // Map question index -> section name when sections metadata is present
    const sectionRanges: Array<{ start: number; end: number; name: string }> = [];
    if (Array.isArray(testData.sections)) {
      let cursor = 0;
      for (const sec of testData.sections) {
        const count = Number(sec?.count) || 0;
        const secName = typeof sec?.name === 'string' ? sec.name.trim() : '';
        if (count > 0 && secName) {
          sectionRanges.push({ start: cursor, end: cursor + count, name: secName });
        }
        cursor += count;
      }
    }

    const passageTextCache = new Map<string, string>();
    const passageImgCache = new Map<string, string>();
    const publicQuestions: PortalPublicQuestion[] = [];
    const answerKey: Record<string, PortalAnswerEntry> = {};

    testData.questions.forEach((rawQ, idx) => {
      if (!rawQ || typeof rawQ !== 'object') return;
      const combinedId = `${safeSlug}__q_${idx + 1}`.slice(0, 100);
      const passageId = typeof rawQ.passageId === 'string' ? rawQ.passageId.trim() : '';
      const rawPassageText = cleanUpstreamHtml(rawQ.passageText);
      const rawPassageImg = resolveBoeMediaUrl(rawQ.passageImage);

      if (passageId && rawPassageText) {
        passageTextCache.set(passageId, rawPassageText);
      }
      if (passageId && rawPassageImg) {
        passageImgCache.set(passageId, rawPassageImg);
      }

      const sharedPassage = passageId ? passageTextCache.get(passageId) || '' : rawPassageText;
      const secName = sectionRanges.find((sr) => idx >= sr.start && idx < sr.end)?.name || '';
      const qBody = cleanUpstreamHtml(rawQ.q);
      const prefixTag = secName ? `[${secName}] ` : '';
      const fullText = scrubCompetitorBranding(
        `${prefixTag}${sharedPassage ? `${sharedPassage}\n\n` : ''}${qBody}`
      );

      const rawOpts = Array.isArray(rawQ.options) ? rawQ.options : [];
      const opts = rawOpts
        .slice(0, 5)
        .map((o, oi) => scrubCompetitorBranding(cleanUpstreamHtml(o)) || `Option ${String.fromCharCode(65 + oi)}`);
      while (opts.length < 4) opts.push(`Option ${String.fromCharCode(65 + opts.length)}`);

      const img = resolveBoeMediaUrl(rawQ.image) || (passageId ? passageImgCache.get(passageId) : rawPassageImg);

      publicQuestions.push({
        id: combinedId,
        chapterId: testMeta.id,
        question: { en: fullText || `Question ${idx + 1}`, hi: fullText || `Question ${idx + 1}` },
        options: { en: opts, hi: opts },
        ...(img ? { img } : {}),
      });

      const sol = solutions[idx];
      const rawAns = Number(sol?.ans ?? rawQ.ans ?? -1);
      const cleanExp = scrubCompetitorBranding(cleanUpstreamHtml(sol?.explanation ?? rawQ.explanation ?? ''));
      if (Number.isInteger(rawAns) && rawAns >= 0 && rawAns < opts.length) {
        answerKey[combinedId] = {
          answer: rawAns,
          explanation: { en: cleanExp, hi: cleanExp },
        };
      } else {
        answerKey[combinedId] = {
          answer: -1,
          ungraded: true,
          explanation: { en: cleanExp, hi: cleanExp },
        };
      }
    });

    const firstMark = Array.isArray(testData.marks) && Array.isArray(testData.marks[0]) ? testData.marks[0] : [1, 0.25];
    const result: BoeParsedChapter = {
      publicQuestions,
      answerKey,
      durationMinutes: Math.max(5, Number(testData.duration) || testMeta.durationMinutes || 30),
      marksPerQuestion: Number(firstMark[0]) > 0 ? Number(firstMark[0]) : 1,
      negativeMark: Number(firstMark[1]) >= 0 ? Number(firstMark[1]) : 0.25,
    };

    setCachedPortal(cacheKey, result, 15 * 60_000);
    return result;
  }

  interface TbTopicMeta {
    id: string;
    title: string;
    url: string;
    bookId: string;
    bookTitle: string;
    subjectGroup: string;
  }

  function resolveTbBookMeta(cleanTitle: string): { bookId: string; bookTitle: string; subjectGroup: string } {
    const t = cleanTitle.toLowerCase();
    if (/\b(?:polity|constitution|parliament|fundamental|president|governor|panchayat|amendment|judiciary|supreme court|election|citizen|lok sabha|rajya sabha)\b/.test(t)) {
      return { bookId: `${TB_BOOK_PREFIX}polity`, bookTitle: 'RaavanKingX · Indian Polity & Constitution Mock Series', subjectGroup: 'Full Mock Tests' };
    }
    if (/\b(?:history|harappan|indus|vedic|maurya|gupta|mughal|delhi sultanate|british|gandhi|revolt|1857|freedom|buddh|jain|maratha|chola|vijayanagara|ancient india|medieval india|modern india)\b/.test(t)) {
      return { bookId: `${TB_BOOK_PREFIX}history`, bookTitle: 'RaavanKingX · Indian History & Culture Mock Series', subjectGroup: 'Full Mock Tests' };
    }
    if (/\b(?:geography|river|mountain|climate|monsoon|soil|plateau|island|ocean|solar system|atmosphere|biosphere|national park|agriculture|mineral|forest|earthquake|volcano)\b/.test(t)) {
      return { bookId: `${TB_BOOK_PREFIX}geography`, bookTitle: 'RaavanKingX · Geography & Environment Mock Series', subjectGroup: 'Full Mock Tests' };
    }
    if (/\b(?:economy|economics|gdp|rbi|monetary|fiscal|budget|inflation|banking|tax|gst|five year plan|niti aayog|poverty|unemployment|market|demand|supply)\b/.test(t)) {
      return { bookId: `${TB_BOOK_PREFIX}economy`, bookTitle: 'RaavanKingX · Economics, Banking & Finance Mock Series', subjectGroup: 'Full Mock Tests' };
    }
    if (/\b(?:percentage|profit|loss|ratio|proportion|average|interest|time and work|speed|distance|train|boat|algebra|geometry|trigonometry|mensuration|number system|hcf|lcm|permutation|probability|logarithm|simplification|quadratic|fraction|decimal|surds|calculus|matrix|matrices)\b/.test(t)) {
      return { bookId: `${TB_BOOK_PREFIX}maths`, bookTitle: 'RaavanKingX · Quantitative Aptitude & Maths Mock Series', subjectGroup: 'Full Mock Tests' };
    }
    if (/\b(?:reasoning|coding|decoding|analogy|syllogism|blood relation|direction|seating|puzzle|series|dice|mirror|venn diagram|clock|calendar|statement|ranking|missing number|non verbal)\b/.test(t)) {
      return { bookId: `${TB_BOOK_PREFIX}reasoning`, bookTitle: 'RaavanKingX · Reasoning & Mental Ability Mock Series', subjectGroup: 'Full Mock Tests' };
    }
    if (/\b(?:english|grammar|tense|voice|narration|preposition|conjunction|synonym|antonym|idiom|phrase|one word|spelling|error|comprehension|cloze|sentence correction|vocabulary|noun|pronoun|verb|adjective|adverb)\b/.test(t)) {
      return { bookId: `${TB_BOOK_PREFIX}english`, bookTitle: 'RaavanKingX · English Grammar & Vocab Mock Series', subjectGroup: 'Full Mock Tests' };
    }
    if (/\b(?:physics|chemistry|biology|cell|vitamin|disease|human body|blood|digestive|nervous|acid|base|salt|periodic|atom|optics|electricity|magnet|newton|thermodynamics|genetics|botany|zoology)\b/.test(t)) {
      return { bookId: `${TB_BOOK_PREFIX}science`, bookTitle: 'RaavanKingX · General Science (Phy/Chem/Bio) Mock Series', subjectGroup: 'Full Mock Tests' };
    }
    if (/\b(?:computer|operating system|dbms|sql|network|osi|html|cyber|internet|memory|cpu|software|ms excel|ms word|protocol|binary|java|python|c\+\+|algorithm|data structure)\b/.test(t)) {
      return { bookId: `${TB_BOOK_PREFIX}computer`, bookTitle: 'RaavanKingX · Computer & IT Awareness Mock Series', subjectGroup: 'Full Mock Tests' };
    }
    if (/\b(?:hindi|sandhi|samas|alankar|ras|chhand|muhavare|vilom|paryayvachi|karak|kriya|sangya|sarvanam)\b/.test(t)) {
      return { bookId: `${TB_BOOK_PREFIX}hindi`, bookTitle: 'RaavanKingX · General Hindi Grammar Mock Series', subjectGroup: 'Full Mock Tests' };
    }
    if (/\b(?:current affairs|award|sports|book|author|dance|festival|temple|unesco|organization|headquarter|capital|currency|defence|isro)\b/.test(t)) {
      return { bookId: `${TB_BOOK_PREFIX}current-gk`, bookTitle: 'RaavanKingX · Static GK & Current Affairs Mock Series', subjectGroup: 'Full Mock Tests' };
    }
    if (/\b(?:teaching|pedagogy|learning|curriculum|child development|cdp|ctet|classroom|inclusive education)\b/.test(t)) {
      return { bookId: `${TB_BOOK_PREFIX}teaching`, bookTitle: 'RaavanKingX · Teaching & Pedagogy (TET) Mock Series', subjectGroup: 'Full Mock Tests' };
    }
    if (/\b(?:accounting|auditing|commerce|management|marketing|contract act|evidence act|constitution act|law|ipc|crpc|company law)\b/.test(t)) {
      return { bookId: `${TB_BOOK_PREFIX}commerce-law`, bookTitle: 'RaavanKingX · Commerce, Accounts & Law Mock Series', subjectGroup: 'Full Mock Tests' };
    }
    if (/\b(?:electrical|circuit|transformer|motor|generator|thevenin|induction|ac |dc |power system|control system|semiconductor|diode|transistor|amplifier|digital electronics)\b/.test(t)) {
      return { bookId: `${TB_BOOK_PREFIX}eng-electrical`, bookTitle: 'RaavanKingX · Electrical & Electronics (JE/AE) Mock Series', subjectGroup: 'Full Mock Tests' };
    }
    if (/\b(?:mechanical|civil|fluid|strength of materials|concrete|surveying|structural|soil mechanics|hydration|boiler|ic engine|machining|casting|welding|manufacturing)\b/.test(t)) {
      return { bookId: `${TB_BOOK_PREFIX}eng-mech-civil`, bookTitle: 'RaavanKingX · Mechanical & Civil (JE/AE) Mock Series', subjectGroup: 'Full Mock Tests' };
    }
    return { bookId: `${TB_BOOK_PREFIX}general-practice`, bookTitle: 'RaavanKingX · Topic-Wise Practice MCQ Compendium', subjectGroup: 'Full Mock Tests' };
  }

  function decodeTbSlugTitle(rawSlug: string): string {
    let decoded = rawSlug;
    try {
      decoded = decodeURIComponent(rawSlug);
    } catch {
      decoded = rawSlug;
    }
    const clean = scrubCompetitorBranding(
      decoded
        .replace(/^mcq-on-/i, '')
        .replace(/-/g, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
      true
    );
    if (!clean) return '';
    return clean.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
  }

  async function fetchTestbookIndex(): Promise<TbTopicMeta[]> {
    const cached = getCachedPortal<TbTopicMeta[]>('tb_topics_index');
    if (cached) return cached;

    const res = await fetch(`${TB_ORIGIN}/objective-questions/mcq_sitemap/mcq-on.xml`, {
      headers: {
        Accept: 'application/xml,text/xml',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(16000),
    });
    if (!res.ok) throw new Error(`Testbook sitemap HTTP ${res.status}`);
    const xml = await res.text();

    const normalized: TbTopicMeta[] = [];
    const seenIds = new Set<string>();
    const locMatches = xml.matchAll(/<loc>(https:\/\/testbook\.com\/objective-questions\/[^<]+)<\/loc>/gi);

    for (const m of locMatches) {
      const url = m[1].trim();
      const tail = url.slice(`${TB_ORIGIN}/objective-questions/`.length);
      const sepIdx = tail.lastIndexOf('--');
      if (sepIdx <= 0) continue;
      const slugPart = tail.slice(0, sepIdx);
      const hexId = tail.slice(sepIdx + 2).replace(/[^a-zA-Z0-9_-]/g, '');
      if (!hexId || seenIds.has(hexId)) continue;
      const title = decodeTbSlugTitle(slugPart);
      if (!title || /[^\x20-\x7e]/.test(title) && title.length < 3) continue;
      seenIds.add(hexId);

      const { bookId, bookTitle, subjectGroup } = resolveTbBookMeta(title);
      normalized.push({
        id: hexId,
        title,
        url,
        bookId,
        bookTitle,
        subjectGroup,
      });
    }

    if (normalized.length > 0) {
      setCachedPortal('tb_topics_index', normalized, 30 * 60_000);
    }
    return normalized;
  }

  function stripTbHtmlToText(rawHtml: string): string {
    if (!rawHtml) return '';
    const clean = rawHtml
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');
    const plain = decodeHtmlEntities(clean)
      .replace(/\u00a0/g, ' ')
      .replace(/\\(?:left|right|rm|text|mathrm|mathbf|displaystyle)\b/g, ' ')
      .replace(/\\frac\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, '($1/$2)')
      .replace(/\\sqrt\s*\{([^{}]+)\}/g, '√($1)')
      .replace(/\\times\b/g, '×')
      .replace(/\\div\b/g, '÷')
      .replace(/\\pm\b/g, '±')
      .replace(/\\(?:leq|le)\b/g, '≤')
      .replace(/\\(?:geq|ge)\b/g, '≥')
      .replace(/\\neq\b/g, '≠')
      .replace(/\\approx\b/g, '≈')
      .replace(/\\pi\b/g, 'π')
      .replace(/\\theta\b/g, 'θ')
      .replace(/\\alpha\b/g, 'α')
      .replace(/\\beta\b/g, 'β')
      .replace(/\\degree\b/g, '°')
      .replace(/\\\(|\\\)|\\\[|\\\]/g, ' ');
    return scrubCompetitorBranding(
      plain
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/[ \t]{2,}/g, ' ')
        .trim(),
      false
    );
  }

  async function fetchTestbookChapter(topicMeta: TbTopicMeta): Promise<BoeParsedChapter> {
    const safeTopicId = topicMeta.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    const cacheKey = `tb_topic_${safeTopicId}`;
    const cached = getCachedPortal<BoeParsedChapter>(cacheKey);
    if (cached) return cached;

    const res = await fetch(topicMeta.url, {
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(16000),
    });
    if (!res.ok) throw new Error(`Testbook topic HTTP ${res.status}`);
    const html = await res.text();

    const rawBlocks = html.split('<div class="question-container">').slice(1);
    const publicQuestions: PortalPublicQuestion[] = [];
    const answerKey: Record<string, PortalAnswerEntry> = {};

    rawBlocks.forEach((block, idx) => {
      const qAreaMatch = block.match(/class="[^"]*questionBody[^"]*"[^>]*>([\s\S]*?)<div class="options">/i);
      const qHtml = qAreaMatch ? qAreaMatch[1] : '';
      const qText = stripTbHtmlToText(qHtml);
      if (!qText) return;

      let questionImage: string | undefined;
      const qImgMatch = qHtml.match(/<(?:amp-)?img[^>]+src=["']([^"']+)["']/i);
      if (qImgMatch && /^https?:\/\//i.test(qImgMatch[1]) && !/super_logo|mcq-banner/i.test(qImgMatch[1])) {
        questionImage = qImgMatch[1];
      }

      const optsBlock = block.match(/<ol class="options-list">([\s\S]*?)<\/ol>/i);
      const rawOpts = optsBlock
        ? [...optsBlock[1].matchAll(/<li class="option"[^>]*>([\s\S]*?)<\/li>/gi)]
            .map((m) => stripTbHtmlToText(m[1]))
            .filter(Boolean)
        : [];
      if (rawOpts.length < 2) return;

      const ansCardMatch = block.match(/<div class="card answer-card">[\s\S]*?Option\s*(\d+)\s*:/i);
      const ansOneBased = ansCardMatch ? Number.parseInt(ansCardMatch[1], 10) : 0;
      const optLimit = Math.max(4, Math.min(5, ansOneBased || 4));
      const finalOpts = rawOpts.slice(0, optLimit);
      const ansIdx = ansOneBased >= 1 && ansOneBased <= finalOpts.length ? ansOneBased - 1 : -1;

      let solHtml = '';
      const solStart = block.indexOf('<div class="solution">');
      if (solStart >= 0) {
        const afterSol = block.slice(solStart + '<div class="solution">'.length);
        const solEnd = afterSol.search(/<\/div>\s*(?:<\/div>|<div class="card|<a |<script|$)/i);
        solHtml = solEnd >= 0 ? afterSol.slice(0, solEnd) : afterSol.slice(0, 6000);
      }
      const cleanExp = stripTbHtmlToText(solHtml);

      const qid = `${safeTopicId}__q_${idx + 1}`;
      publicQuestions.push({
        id: qid,
        chapterId: topicMeta.id,
        question: { en: qText, hi: qText },
        options: { en: finalOpts, hi: finalOpts },
        ...(questionImage ? { questionImage } : {}),
      });

      if (ansIdx >= 0) {
        answerKey[qid] = {
          answer: ansIdx,
          explanation: { en: cleanExp, hi: cleanExp },
        };
      } else {
        answerKey[qid] = {
          answer: 0,
          ungraded: true,
          explanation: { en: cleanExp, hi: cleanExp },
        };
      }
    });

    if (publicQuestions.length === 0) {
      throw new Error('No questions extracted from Testbook topic page');
    }

    const result: BoeParsedChapter = {
      publicQuestions,
      answerKey,
      durationMinutes: Math.max(10, Math.round(publicQuestions.length * 0.8)),
      marksPerQuestion: 2,
      negativeMark: 0.5,
    };

    setCachedPortal(cacheKey, result, 15 * 60_000);
    return result;
  }

  async function requireActivatedDevice(req: Request, res: Response, next: NextFunction) {
    await hydrateStoreFromPublicFirestore(false);
    if (!storeState.siteSettings.websiteOpen) {
      res.status(503).json({ error: 'Website is currently closed by the administrator.' });
      return;
    }
    const rawId =
      (typeof req.headers['x-device-id'] === 'string' && req.headers['x-device-id']) ||
      (typeof req.query.deviceId === 'string' && req.query.deviceId) ||
      '';
    const deviceId = sanitizeId(rawId);
    if (deviceId) {
      const blockedRec = findBlockedDeviceRecord(storeState.blockedDevices, deviceId);
      if (blockedRec) {
        res.status(403).json({
          error: blockedRec.reason || 'This device has been blocked by the administrator.',
          code: 'DEVICE_BLOCKED',
        });
        return;
      }
    }
    if (storeState.keySettings.keyVerificationRequired === true) {
      if (!deviceId) {
        res.status(403).json({
          error: 'Device verification is required. Please verify an access key to continue.',
          code: 'KEY_REQUIRED',
        });
        return;
      }
      const status = getDeviceActivationStatus(storeState, deviceId);
      if (!status.activated) {
        res.status(403).json({
          error: 'Access key verification is active. Please enter or generate a valid key.',
          code: 'KEY_REQUIRED',
        });
        return;
      }
      // Cryptographically bind request to the server-signed activation token so guessed deviceIds cannot impersonate another user
      const isMediaDocGet =
        req.method === 'GET' &&
        (req.path === '/api/ncert/cover' ||
          req.path === '/api/ncert/pdf' ||
          req.path === '/api/rkx-books/asset' ||
          req.path.startsWith('/api/rkx-books/pdf/') ||
          req.path.startsWith('/api/rkx-books/chapter-reader/'));
      const providedToken =
        (typeof req.headers['x-activation-token'] === 'string' && req.headers['x-activation-token'].trim()) ||
        (isMediaDocGet && typeof req.query.token === 'string' ? req.query.token.trim() : '');
      if (!providedToken) {
        res.status(403).json({
          error: 'Signed device verification token required. Please refresh or re-verify your key.',
          code: 'KEY_REQUIRED',
        });
        return;
      }
      const verified = verifySignedPayload<{ did?: string; exp?: number }>(providedToken);
      if (!verified || !verified.did || !sameId(verified.did, deviceId) || (verified.exp && Date.now() > verified.exp)) {
        securityLog('WARN', 'ACTIVATION_TOKEN_INVALID', { ip: getClientIp(req), path: req.path });
        res.status(403).json({
          error: 'Invalid or expired device verification token. Please verify your access key again.',
          code: 'KEY_REQUIRED',
        });
        return;
      }
    }
    next();
  }

  async function loadUpstreamCatalogBooks(): Promise<Array<Record<string, unknown>>> {
    const cached = getCachedPortal<Array<Record<string, unknown>>>('upstream_books_list');
    if (cached) {
      return cached;
    }

    const [primaryRes, gkRes, spidyRes, ankitRes, boeRes, tbRes] = await Promise.allSettled([
      fetch(`${UPSTREAM_BOOK_ORIGIN}/api/books`, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        },
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      }).then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return (await r.json()) as { ok?: boolean; books?: Array<Record<string, unknown>> };
      }),
      fetchGkCompilationIndex(),
      fetchSpidyPackages(),
      fetchAnkitQuizzes(),
      fetchBoeIndex(),
      fetchTestbookIndex(),
    ]);

    const primaryBooks =
      primaryRes.status === 'fulfilled' && Array.isArray(primaryRes.value?.books)
        ? primaryRes.value.books
        : [];

    const gkBooks: Array<Record<string, unknown>> = [];
    if (gkRes.status === 'fulfilled') {
      const gkData = gkRes.value;
      const subjectKeys = Object.keys(gkData.index).sort();
      for (const subjectKey of subjectKeys) {
        const safeSubject = sanitizeId(subjectKey, 64);
        if (!safeSubject) continue;
        const entries = Array.isArray(gkData.index[subjectKey]) ? gkData.index[subjectKey] : [];
        if (entries.length === 0) continue;
        const totalQs = entries.reduce((sum, ch) => sum + getGkChapterCount(gkData.counts, ch.id), 0);
        const label = formatGkSubjectLabel(subjectKey, gkData.subjects);
        gkBooks.push({
          id: `${GK_BOOK_PREFIX}${safeSubject}`,
          name: `GK Compilation · ${label}`,
          subject: classifyGkCompilationSubject(subjectKey),
          chapters: entries.length,
          questions: totalQs,
          autoTranslate: false,
        });
      }
    }

    const spidyBooks: Array<Record<string, unknown>> = [];
    if (spidyRes.status === 'fulfilled') {
      for (const pkg of spidyRes.value) {
        let cachedSum = 0;
        let cachedCount = 0;
        for (const t of pkg.tests) {
          const cachedTest = getCachedPortal<PortalChapterCacheData>(`spidy_test_${t.id}`);
          if (cachedTest) {
            cachedSum += cachedTest.publicQuestions.length;
            cachedCount += 1;
          }
        }
        const avgPerTest = cachedCount > 0 ? Math.round(cachedSum / cachedCount) : 100;
        const estimatedTotalQs = pkg.tests.length * avgPerTest;
        spidyBooks.push({
          id: `${SPIDY_BOOK_PREFIX}${pkg.packageId}`,
          name: `${pkg.packageName} · Full Test Series`,
          subject: 'Full Mock Tests',
          chapters: pkg.tests.length,
          questions: estimatedTotalQs,
          isMockSeries: true,
          autoTranslate: false,
        });
      }
    }

    const ankitBooks: Array<Record<string, unknown>> = [];
    if (ankitRes.status === 'fulfilled') {
      const grouped = new Map<string, { id: string; name: string; subject: string; quizzes: AnkitQuizMeta[] }>();
      for (const qz of ankitRes.value) {
        const { subject } = sanitizeAnkitCategory(qz.category, qz.subcategory);
        let entry = grouped.get(qz.bookId);
        if (!entry) {
          entry = { id: qz.bookId, name: qz.bookTitle, subject, quizzes: [] };
          grouped.set(qz.bookId, entry);
        }
        entry.quizzes.push(qz);
      }
      for (const entry of grouped.values()) {
        const totalQs = entry.quizzes.reduce((sum, qz) => sum + (qz.totalQuestions || 0), 0);
        ankitBooks.push({
          id: entry.id,
          name: entry.name,
          subject: entry.subject,
          chapters: entry.quizzes.length,
          questions: totalQs,
          isMockSeries: true,
          autoTranslate: false,
        });
      }
    }

    const boeBooks: Array<Record<string, unknown>> = [];
    if (boeRes.status === 'fulfilled') {
      const grouped = new Map<string, { id: string; name: string; category: string; tests: BoeTestMeta[] }>();
      for (const t of boeRes.value) {
        let entry = grouped.get(t.bookId);
        if (!entry) {
          entry = { id: t.bookId, name: t.bookTitle, category: t.category, tests: [] };
          grouped.set(t.bookId, entry);
        }
        entry.tests.push(t);
      }
      for (const entry of grouped.values()) {
        const estQs = entry.tests.reduce((sum, t) => {
          const cachedTest = getCachedPortal<BoeParsedChapter>(`boe_test_${t.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)}`);
          return sum + (cachedTest ? cachedTest.publicQuestions.length : Math.min(200, t.maxMarks || 100));
        }, 0);
        boeBooks.push({
          id: entry.id,
          name: entry.name,
          subject: entry.category === 'Current Affairs' ? 'Current Affairs' : 'Full Mock Tests',
          chapters: entry.tests.length,
          questions: estQs,
          isMockSeries: true,
          autoTranslate: false,
        });
      }
    }

    const tbBooks: Array<Record<string, unknown>> = [];
    if (tbRes.status === 'fulfilled') {
      const grouped = new Map<string, { id: string; name: string; subject: string; topics: TbTopicMeta[] }>();
      for (const topic of tbRes.value) {
        let entry = grouped.get(topic.bookId);
        if (!entry) {
          entry = { id: topic.bookId, name: topic.bookTitle, subject: topic.subjectGroup, topics: [] };
          grouped.set(topic.bookId, entry);
        }
        entry.topics.push(topic);
      }
      for (const entry of grouped.values()) {
        tbBooks.push({
          id: entry.id,
          name: entry.name,
          subject: entry.subject,
          chapters: entry.topics.length,
          questions: entry.topics.length * 15,
          isMockSeries: true,
          autoTranslate: false,
        });
      }
    }

    // Put Full Mock Series & Primary Books together cleanly
    const combined = [...primaryBooks, ...boeBooks, ...tbBooks, ...spidyBooks, ...ankitBooks, ...gkBooks];
    const coreSourcesOk =
      boeBooks.length > 0 && tbBooks.length > 0 && spidyBooks.length > 0 && ankitBooks.length > 0 && gkBooks.length > 0;
    if (combined.length > 0) {
      setCachedPortal('upstream_books_list', combined, coreSourcesOk ? 10 * 60_000 : 60_000);
    }
    return combined;
  }

  // ---------------------------------------------------------------------------
  // Recent Tests Hub (Protected — 14 Batches, 80 Subjects, 5,623 Sets, 177k+ Qs)
  // ---------------------------------------------------------------------------
  interface RecentTestBatch {
    id: string;
    title: string;
    subtitle: string;
    icon: string;
    badge: string;
  }
  interface RecentTestSubject {
    id: string;
    title: string;
    icon: string;
    batch: string;
  }
  interface RecentTestGroup {
    id: string;
    title: string;
    subject: string;
    icon: string;
  }
  interface RecentTestTopic {
    id: string;
    group: string;
    part: string;
    title: string;
    icon: string;
    duration: string;
    timeSeconds: number;
    n: number;
  }
  interface RecentTestCatalogCache {
    batches: RecentTestBatch[];
    subjects: RecentTestSubject[];
    groups: RecentTestGroup[];
    topics: RecentTestTopic[];
    totalSets: number;
    totalQuestions: number;
    subjectsMap: Map<string, RecentTestSubject>;
    groupsMap: Map<string, RecentTestGroup>;
    topicsMap: Map<string, RecentTestTopic>;
  }
  interface RawRedQuestion {
    q?: unknown;
    tag?: unknown;
    opts?: unknown;
    ans?: unknown;
    sol?: unknown;
  }
  interface ParsedRecentQuestion {
    id: string;
    qEn: string;
    qHi: string;
    qImages: string[];
    tag: string;
    opts: Array<{ en: string; hi: string }>;
    ans: number;
    solEn: string;
    solHi: string;
  }

  let recentCatalogCache: RecentTestCatalogCache | null = null;
  const recentSubjectCache = new Map<string, { fetchedAt: number; topics: Record<string, ParsedRecentQuestion[]> }>();
  const RECENT_SUBJECT_CACHE_MAX = 10;
  const RECENT_SUBJECT_TTL_MS = 60 * 60_000;

  function loadRecentTestCatalog(): RecentTestCatalogCache | null {
    if (recentCatalogCache) return recentCatalogCache;
    const filePath = path.resolve(process.cwd(), 'data', 'redrmy-catalog.json');
    if (!fs.existsSync(filePath)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as {
        batches?: RecentTestBatch[];
        subjects?: RecentTestSubject[];
        groups?: RecentTestGroup[];
        topics?: RecentTestTopic[];
      };
      if (
        !Array.isArray(parsed.batches) ||
        !Array.isArray(parsed.subjects) ||
        !Array.isArray(parsed.groups) ||
        !Array.isArray(parsed.topics)
      ) {
        return null;
      }
      const subjectsMap = new Map<string, RecentTestSubject>();
      const groupsMap = new Map<string, RecentTestGroup>();
      const topicsMap = new Map<string, RecentTestTopic>();
      for (const s of parsed.subjects) {
        if (s?.id && /^[a-zA-Z0-9_-]{1,64}$/.test(s.id)) subjectsMap.set(s.id, s);
      }
      for (const g of parsed.groups) {
        if (g?.id) groupsMap.set(g.id, g);
      }
      let totalQuestions = 0;
      for (const t of parsed.topics) {
        if (t?.id) topicsMap.set(t.id, t);
        totalQuestions += Number(t?.n) || 0;
      }
      recentCatalogCache = {
        batches: parsed.batches,
        subjects: parsed.subjects,
        groups: parsed.groups,
        topics: parsed.topics,
        totalSets: parsed.topics.length,
        totalQuestions,
        subjectsMap,
        groupsMap,
        topicsMap,
      };
      return recentCatalogCache;
    } catch {
      return null;
    }
  }

  function decodeHtmlEntitiesBasic(input: string): string {
    return input
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
        const code = Number.parseInt(hex, 16);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
      })
      .replace(/&#(\d+);/g, (_m, dec) => {
        const code = Number.parseInt(dec, 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
      });
  }

  function stripHtmlToText(html: string): string {
    const withBreaks = html
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(div|p|li|tr|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, '');
    return decodeHtmlEntitiesBasic(withBreaks)
      .replace(/redrmytest|redrmyaio|redrmy/gi, '')
      .replace(/pareeksha\s*kendra|\bpareeksha\b|\bankit\s*prep\b|\bankitprep\b|\bsph\b/gi, 'RaavanKingX')
      .replace(/RaavanKingX(?:\s+RaavanKingX)+/gi, 'RaavanKingX')
      .replace(/\r/g, '')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function parseBilingualHtmlField(raw: unknown): { en: string; hi: string; images: string[] } {
    const str = typeof raw === 'string' ? raw : '';
    if (!str) return { en: '', hi: '', images: [] };
    const images: string[] = [];
    const imgRegex = /<img[^>]+src=["'](https:\/\/[^"'\s]+)["']/gi;
    let imgMatch: RegExpExecArray | null;
    while ((imgMatch = imgRegex.exec(str)) !== null && images.length < 4) {
      const candidate = imgMatch[1].trim();
      if (isSafeExternalUrl(candidate, false)) {
        images.push(candidate);
      }
    }
    const hiParts: string[] = [];
    let enRaw = str;
    const hiRegex = /<(div|span)[^>]*class=["'][^"']*\bhi\b[^"']*["'][^>]*>([\s\S]*?)<\/\1>/gi;
    enRaw = enRaw.replace(hiRegex, (_m, _tag, inner: string) => {
      const clean = stripHtmlToText(inner);
      if (clean) hiParts.push(clean);
      return '\n';
    });
    const en = stripHtmlToText(enRaw);
    const hi = hiParts.join('\n').trim();
    return { en, hi, images };
  }

  function parseRawQuestionList(topicId: string, list: RawRedQuestion[]): ParsedRecentQuestion[] {
    const out: ParsedRecentQuestion[] = [];
    for (let i = 0; i < list.length && i < 300; i++) {
      const item = list[i];
      if (!item || typeof item !== 'object') continue;
      const qParsed = parseBilingualHtmlField(item.q);
      const rawOpts = Array.isArray(item.opts) ? item.opts.slice(0, 6) : [];
      const opts = rawOpts.map((o) => {
        const parsed = parseBilingualHtmlField(o);
        return { en: parsed.en, hi: parsed.hi };
      });
      if (!qParsed.en && !qParsed.hi && qParsed.images.length === 0) continue;
      if (opts.length < 2) continue;
      const ansRaw = Number(item.ans);
      const ans = Number.isFinite(ansRaw) && ansRaw >= 0 && ansRaw < opts.length ? Math.floor(ansRaw) : 0;
      const solParsed = parseBilingualHtmlField(item.sol);
      const tag = typeof item.tag === 'string' ? stripHtmlToText(item.tag).slice(0, 120) : '';
      out.push({
        id: `${topicId}_q${i + 1}`,
        qEn: qParsed.en,
        qHi: qParsed.hi,
        qImages: qParsed.images,
        tag,
        opts,
        ans,
        solEn: solParsed.en,
        solHi: solParsed.hi,
      });
    }
    return out;
  }

  async function loadRecentSubjectTopics(subjectId: string): Promise<Record<string, ParsedRecentQuestion[]> | null> {
    const cat = loadRecentTestCatalog();
    if (!cat || !cat.subjectsMap.has(subjectId)) return null;
    const cached = recentSubjectCache.get(subjectId);
    if (cached && Date.now() - cached.fetchedAt < RECENT_SUBJECT_TTL_MS) {
      // Refresh LRU order
      recentSubjectCache.delete(subjectId);
      recentSubjectCache.set(subjectId, cached);
      return cached.topics;
    }
    const upstreamUrl = `https://redrmytest.vercel.app/data/subjects/${encodeURIComponent(subjectId)}.js`;
    const r = await fetch(upstreamUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
        Accept: 'application/javascript,text/javascript,*/*',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) return null;
    const jsText = await r.text();
    if (!jsText || jsText.length > 20 * 1024 * 1024) return null;
    const sandbox: { window: { RED_Q: Record<string, unknown> } } = { window: { RED_Q: {} } };
    vm.runInNewContext(jsText, sandbox, { timeout: 2500 });
    const rawMap = sandbox.window?.RED_Q;
    if (!rawMap || typeof rawMap !== 'object') return null;

    const parsedTopics: Record<string, ParsedRecentQuestion[]> = {};
    for (const [tid, qList] of Object.entries(rawMap)) {
      if (Array.isArray(qList)) {
        parsedTopics[tid] = parseRawQuestionList(tid, qList as RawRedQuestion[]);
      }
    }
    if (recentSubjectCache.size >= RECENT_SUBJECT_CACHE_MAX) {
      const oldestKey = recentSubjectCache.keys().next().value;
      if (oldestKey) recentSubjectCache.delete(oldestKey);
    }
    recentSubjectCache.set(subjectId, { fetchedAt: Date.now(), topics: parsedTopics });
    return parsedTopics;
  }

  app.get('/api/portal/recent-tests/catalog', publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, (_req, res) => {
    const cat = loadRecentTestCatalog();
    if (!cat) {
      res.status(503).json({ error: 'Recent tests catalog is unavailable.' });
      return;
    }
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.json({
      ok: true,
      totalBatches: cat.batches.length,
      totalSubjects: cat.subjects.length,
      totalSets: cat.totalSets,
      totalQuestions: cat.totalQuestions,
      batches: cat.batches,
      subjects: cat.subjects,
      groups: cat.groups,
      topics: cat.topics,
    });
  });

  app.get('/api/portal/recent-tests/questions', contentScrapeLimiter, publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (req, res) => {
    const subjectId = sanitizeId(req.query.subjectId, 64);
    const topicId = sanitizeId(req.query.topicId, 128);
    if (!subjectId || !topicId) {
      res.status(400).json({ error: 'Valid subjectId and topicId are required.' });
      return;
    }
    const cat = loadRecentTestCatalog();
    if (!cat || !cat.subjectsMap.has(subjectId)) {
      res.status(404).json({ error: 'Test subject not found.' });
      return;
    }
    const topicMeta = cat.topicsMap.get(topicId);
    if (!topicMeta) {
      res.status(404).json({ error: 'Test set not found.' });
      return;
    }
    try {
      const subjectTopics = await loadRecentSubjectTopics(subjectId);
      const questions = subjectTopics?.[topicId] || [];
      if (!questions.length) {
        res.status(404).json({ error: 'Questions for this test set could not be loaded.' });
        return;
      }
      res.setHeader('Cache-Control', 'private, max-age=600');
      res.json({
        ok: true,
        subjectId,
        topic: topicMeta,
        total: questions.length,
        questions,
      });
    } catch {
      res.status(502).json({ error: 'Unable to fetch questions right now. Please try again.' });
    }
  });

  // -------------------------------------------------------------------------
  // Real-Time Student Rank & Highest Usage Leaderboard System (100% Real Data)
  // -------------------------------------------------------------------------

  const LEADERBOARD_COLORS = [
    '#06b6d4',
    '#8b5cf6',
    '#f59e0b',
    '#10b981',
    '#ec4899',
    '#3b82f6',
    '#f97316',
    '#14b8a6',
    '#e11d48',
    '#6366f1',
  ];

  function derivePublicPlayerId(deviceId: string): { playerId: string; playerTag: string; deviceIdHash: string } {
    const hash = crypto
      .createHash('sha256')
      .update(`rkx_lb_v1:${deviceId.trim().toLowerCase()}`)
      .digest('hex');
    const short = hash.slice(0, 16);
    return {
      playerId: `rkx_${short}`,
      playerTag: `RKX-${hash.slice(0, 4).toUpperCase()}`,
      deviceIdHash: hash,
    };
  }

  function sanitizeStudentName(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const cleaned = raw
      .replace(/<[^>]*>/g, '')
      .replace(/[\x00-\x1f\x7f]/g, ' ')
      .replace(/[<>"{}`\\]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length < 2 || cleaned.length > 40) return null;
    return cleaned;
  }

  function getAvatarColorForPlayer(playerId: string): string {
    let sum = 0;
    for (let i = 0; i < playerId.length; i++) sum += playerId.charCodeAt(i);
    return LEADERBOARD_COLORS[sum % LEADERBOARD_COLORS.length];
  }

  function getStudentInitials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'ST';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }

  function computeRankScore(p: {
    totalScore: number;
    totalUsageSeconds: number;
    totalQuestions: number;
    totalMocks: number;
    avgAccuracy: number;
    currentStreak: number;
  }): number {
    const scorePoints = Math.max(0, p.totalScore);
    const usagePoints = Math.round(Math.max(0, p.totalUsageSeconds) / 60) * 1.5;
    const volumePoints = Math.max(0, p.totalQuestions) * 0.5 + Math.max(0, p.totalMocks) * 10;
    const accuracyBonus =
      p.totalMocks >= 1 ? Math.round((Math.max(0, Math.min(100, p.avgAccuracy)) / 100) * Math.min(p.totalMocks, 20) * 5) : 0;
    const streakBonus = Math.max(0, p.currentStreak) * 15;
    return Math.max(0, Math.round(scorePoints + usagePoints + volumePoints + accuracyBonus + streakBonus));
  }

  function getRankTier(rankScore: number): string {
    if (rankScore >= 10000) return 'Legend';
    if (rankScore >= 4000) return 'Grandmaster';
    if (rankScore >= 1500) return 'Pro Scholar';
    if (rankScore >= 500) return 'Fighter';
    if (rankScore >= 100) return 'Rising Star';
    return 'Aspirant';
  }

  function getPrevIstDateKey(daysAgo = 1): string {
    return getIstDateKey(Date.now() - daysAgo * 86_400_000);
  }

  function updateStreakForToday(p: LeaderboardProfileRecord) {
    const today = getIstDateKey();
    if (p.lastActiveDateIst === today) return;
    const yesterday = getPrevIstDateKey(1);
    if (p.lastActiveDateIst === yesterday) {
      p.currentStreak = Math.max(1, (p.currentStreak || 0) + 1);
    } else {
      p.currentStreak = 1;
    }
    p.longestStreak = Math.max(p.longestStreak || 0, p.currentStreak);
    p.activeDays = Math.max(1, (p.activeDays || 0) + 1);
    p.lastActiveDateIst = today;
  }

  function pruneOldDailyBuckets(buckets: Record<string, LeaderboardDailyBucket>) {
    const cutoff = getPrevIstDateKey(35);
    for (const k of Object.keys(buckets)) {
      if (k < cutoff) delete buckets[k];
    }
  }

  type LeaderboardCat = 'overall' | 'score' | 'usage' | 'accuracy' | 'streak';
  type LeaderboardPer = 'all' | 'today' | 'week';

  function getLast7IstDateKeys(): Array<{ key: string; label: string }> {
    const out: Array<{ key: string; label: string }> = [];
    for (let i = 6; i >= 0; i--) {
      const ms = Date.now() - i * 86_400_000;
      const key = getIstDateKey(ms);
      const d = new Date(ms + 5.5 * 3600_000);
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const label = i === 0 ? 'Today' : `${dayNames[d.getUTCDay()]} ${d.getUTCDate()}`;
      out.push({ key, label });
    }
    return out;
  }

  function computeLeaderboardProjection(
    store: ServerStore,
    opts: {
      category: LeaderboardCat;
      period: LeaderboardPer;
      search: string;
      tierFilter?: string;
      callerPlayerId: string;
      limit?: number;
    }
  ) {
    const allProfiles = Object.values(store.leaderboardProfiles || {}).filter((p) => p && p.isPublic !== false);
    const todayKey = getIstDateKey();
    const last7 = getLast7IstDateKeys();
    const weekKeys = new Set<string>(last7.map((d) => d.key));

    const projected = allProfiles
      .map((p) => {
        const buckets = p.dailyBuckets || {};
        const weeklyUsageSec = last7.map((d) => buckets[d.key]?.usageSeconds || 0);
        if (opts.period === 'all') {
          const rs = computeRankScore(p);
          return {
            playerId: p.playerId,
            playerTag: p.playerTag,
            displayName: p.displayName,
            initials: getStudentInitials(p.displayName),
            avatarColor: p.avatarColor || getAvatarColorForPlayer(p.playerId),
            isMe: p.playerId === opts.callerPlayerId,
            totalMocks: p.totalMocks || 0,
            totalQuestions: p.totalQuestions || 0,
            totalCorrect: p.totalCorrect || 0,
            totalWrong: p.totalWrong || 0,
            totalScore: Number((p.totalScore || 0).toFixed(2)),
            bestScore: Number((p.bestScore || 0).toFixed(2)),
            avgAccuracy: p.avgAccuracy || 0,
            totalUsageSeconds: p.totalUsageSeconds || 0,
            currentStreak: p.currentStreak || 0,
            longestStreak: p.longestStreak || 0,
            activeDays: p.activeDays || 0,
            rankScore: rs,
            tier: getRankTier(rs),
            lastActiveAt: p.lastActiveAt || p.updatedAt,
            weeklyUsageSec,
          };
        }
        let mocks = 0;
        let questions = 0;
        let correct = 0;
        let wrong = 0;
        let score = 0;
        let usageSeconds = 0;
        for (const [dayKey, b] of Object.entries(buckets)) {
          if (opts.period === 'today' ? dayKey === todayKey : weekKeys.has(dayKey)) {
            mocks += b.mocks || 0;
            questions += b.questions || 0;
            correct += b.correct || 0;
            wrong += b.wrong || 0;
            score += b.score || 0;
            usageSeconds += b.usageSeconds || 0;
          }
        }
        const attempted = correct + wrong;
        const avgAccuracy = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
        const rankScore = computeRankScore({
          totalScore: score,
          totalUsageSeconds: usageSeconds,
          totalQuestions: questions,
          totalMocks: mocks,
          avgAccuracy,
          currentStreak: p.currentStreak || 0,
        });
        return {
          playerId: p.playerId,
          playerTag: p.playerTag,
          displayName: p.displayName,
          initials: getStudentInitials(p.displayName),
          avatarColor: p.avatarColor || getAvatarColorForPlayer(p.playerId),
          isMe: p.playerId === opts.callerPlayerId,
          totalMocks: mocks,
          totalQuestions: questions,
          totalCorrect: correct,
          totalWrong: wrong,
          totalScore: Number(score.toFixed(2)),
          bestScore: Number((p.bestScore || 0).toFixed(2)),
          avgAccuracy,
          totalUsageSeconds: usageSeconds,
          currentStreak: p.currentStreak || 0,
          longestStreak: p.longestStreak || 0,
          activeDays: p.activeDays || 0,
          rankScore,
          tier: getRankTier(rankScore),
          lastActiveAt: p.lastActiveAt || p.updatedAt,
          weeklyUsageSec,
        };
      })
      .filter((row) => {
        if (opts.period === 'all') return true;
        return row.totalMocks > 0 || row.totalQuestions > 0 || row.totalUsageSeconds >= 60;
      });

    projected.sort((a, b) => {
      switch (opts.category) {
        case 'score':
          return b.totalScore - a.totalScore || b.avgAccuracy - a.avgAccuracy || b.totalQuestions - a.totalQuestions;
        case 'usage':
          return b.totalUsageSeconds - a.totalUsageSeconds || b.totalMocks - a.totalMocks || b.totalQuestions - a.totalQuestions;
        case 'accuracy':
          return b.avgAccuracy - a.avgAccuracy || b.totalQuestions - a.totalQuestions || b.totalMocks - a.totalMocks;
        case 'streak':
          return b.currentStreak - a.currentStreak || b.longestStreak - a.longestStreak || b.rankScore - a.rankScore;
        case 'overall':
        default:
          return b.rankScore - a.rankScore || b.totalScore - a.totalScore || b.totalUsageSeconds - a.totalUsageSeconds;
      }
    });

    const ranked = projected.map((row, idx) => ({ ...row, rank: idx + 1 }));
    const myEntry = ranked.find((r) => r.playerId === opts.callerPlayerId) || null;
    const tierCounts: Record<string, number> = {
      Legend: 0,
      Grandmaster: 0,
      'Pro Scholar': 0,
      Fighter: 0,
      'Rising Star': 0,
      Aspirant: 0,
    };
    let totalCorrectAll = 0;
    let totalAttemptedAll = 0;
    let activeTodayCount = 0;
    for (const p of allProfiles) {
      if (p.dailyBuckets?.[todayKey] && ((p.dailyBuckets[todayKey].usageSeconds || 0) >= 30 || (p.dailyBuckets[todayKey].mocks || 0) > 0)) {
        activeTodayCount += 1;
      }
    }
    const summaryBase = ranked.reduce(
      (acc, r) => {
        acc.totalStudents += 1;
        acc.totalMocksAll += r.totalMocks;
        acc.totalQuestionsAll += r.totalQuestions;
        acc.totalUsageSecondsAll += r.totalUsageSeconds;
        totalCorrectAll += r.totalCorrect;
        totalAttemptedAll += r.totalCorrect + r.totalWrong;
        tierCounts[r.tier] = (tierCounts[r.tier] || 0) + 1;
        return acc;
      },
      { totalStudents: 0, totalMocksAll: 0, totalQuestionsAll: 0, totalUsageSecondsAll: 0 }
    );
    const summary = {
      ...summaryBase,
      avgAccuracyAll: totalAttemptedAll > 0 ? Math.round((totalCorrectAll / totalAttemptedAll) * 100) : 0,
      activeTodayCount,
    };

    const q = opts.search.trim().toLowerCase();
    const tierWanted = (opts.tierFilter || '').trim();
    let filtered = q
      ? ranked.filter((r) => r.displayName.toLowerCase().includes(q) || r.playerTag.toLowerCase().includes(q))
      : ranked;
    if (tierWanted && tierWanted !== 'All') {
      filtered = filtered.filter((r) => r.tier === tierWanted);
    }

    return {
      entries: filtered.slice(0, Math.min(200, Math.max(1, opts.limit || 100))),
      allRanked: ranked,
      myEntry,
      summary,
      tierCounts,
    };
  }

  function buildDailyActivitySeries(store: ServerStore, filterPlayerId?: string) {
    const last7 = getLast7IstDateKeys();
    const profiles = filterPlayerId
      ? (store.leaderboardProfiles?.[filterPlayerId] ? [store.leaderboardProfiles[filterPlayerId]] : [])
      : Object.values(store.leaderboardProfiles || {}).filter((p) => p && p.isPublic !== false);

    return last7.map(({ key, label }) => {
      let mocks = 0;
      let questions = 0;
      let score = 0;
      let usageSeconds = 0;
      let correct = 0;
      let wrong = 0;
      let activeStudents = 0;
      for (const p of profiles) {
        const b = p.dailyBuckets?.[key];
        if (!b) continue;
        mocks += b.mocks || 0;
        questions += b.questions || 0;
        score += b.score || 0;
        usageSeconds += b.usageSeconds || 0;
        correct += b.correct || 0;
        wrong += b.wrong || 0;
        if ((b.mocks || 0) > 0 || (b.usageSeconds || 0) >= 30) activeStudents += 1;
      }
      const attempted = correct + wrong;
      return {
        date: key,
        label,
        mocks,
        questions,
        score: Number(score.toFixed(2)),
        usageSeconds,
        accuracy: attempted > 0 ? Math.round((correct / attempted) * 100) : 0,
        activeStudents,
      };
    });
  }

  function buildChampions(store: ServerStore, period: LeaderboardPer, callerPlayerId: string) {
    const pick = (cat: LeaderboardCat) => {
      const p = computeLeaderboardProjection(store, {
        category: cat,
        period,
        search: '',
        callerPlayerId,
        limit: 1,
      });
      return p.allRanked[0] || null;
    };
    return {
      overall: pick('overall'),
      usage: pick('usage'),
      score: pick('score'),
      accuracy: pick('accuracy'),
      streak: pick('streak'),
    };
  }

  function formatStudentProfileResponse(profile: LeaderboardProfileRecord, rank: number | null) {
    return {
      playerId: profile.playerId,
      playerTag: profile.playerTag,
      displayName: profile.displayName,
      avatarColor: profile.avatarColor,
      totalMocks: profile.totalMocks,
      totalQuestions: profile.totalQuestions,
      totalCorrect: profile.totalCorrect,
      totalWrong: profile.totalWrong,
      totalScore: Number((profile.totalScore || 0).toFixed(2)),
      bestScore: Number((profile.bestScore || 0).toFixed(2)),
      avgAccuracy: profile.avgAccuracy,
      totalUsageSeconds: profile.totalUsageSeconds,
      currentStreak: profile.currentStreak,
      longestStreak: profile.longestStreak,
      activeDays: profile.activeDays,
      rankScore: profile.rankScore,
      tier: getRankTier(profile.rankScore),
      rank,
      lastActiveAt: profile.lastActiveAt,
      updatedAt: profile.updatedAt,
    };
  }

  let leaderboardBroadcastTimer: NodeJS.Timeout | null = null;
  function scheduleLeaderboardBroadcast() {
    if (leaderboardBroadcastTimer) return;
    leaderboardBroadcastTimer = setTimeout(() => {
      leaderboardBroadcastTimer = null;
      broadcastVisitorEvent('leaderboard_updated', {
        updatedAt: new Date().toISOString(),
        totalStudents: Object.keys(storeState.leaderboardProfiles || {}).length,
      });
    }, 1200);
    leaderboardBroadcastTimer.unref?.();
  }

  function extractDeviceId(req: Request): string {
    const rawId =
      (typeof req.headers['x-device-id'] === 'string' && req.headers['x-device-id']) ||
      (typeof req.query.deviceId === 'string' && req.query.deviceId) ||
      '';
    return sanitizeId(rawId) || '';
  }

  // Get own student leaderboard profile
  app.get('/api/portal/leaderboard/profile', publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, (req, res) => {
    const deviceId = extractDeviceId(req);
    if (!deviceId) {
      res.status(400).json({ error: 'Device ID required.' });
      return;
    }
    const { playerId } = derivePublicPlayerId(deviceId);
    const profile = storeState.leaderboardProfiles?.[playerId];
    if (!profile) {
      res.json({ ok: true, profile: null });
      return;
    }
    const proj = computeLeaderboardProjection(storeState, {
      category: 'overall',
      period: 'all',
      search: '',
      callerPlayerId: playerId,
      limit: 1,
    });
    res.json({ ok: true, profile: formatStudentProfileResponse(profile, proj.myEntry?.rank ?? null) });
  });

  // Save/Update student display name
  app.post('/api/portal/leaderboard/profile', publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (req, res) => {
    const deviceId = extractDeviceId(req);
    if (!deviceId) {
      res.status(400).json({ error: 'Device ID required.' });
      return;
    }
    const displayName = sanitizeStudentName((req.body as Record<string, unknown> | undefined)?.displayName);
    if (!displayName) {
      res.status(400).json({ error: 'Please enter a valid name (2 to 40 characters).' });
      return;
    }
    const { playerId, playerTag, deviceIdHash } = derivePublicPlayerId(deviceId);
    const nowIso = new Date().toISOString();
    let saved: LeaderboardProfileRecord | null = null;

    await withTransaction((draft) => {
      if (!draft.leaderboardProfiles) draft.leaderboardProfiles = {};
      const existing = draft.leaderboardProfiles[playerId];
      if (existing) {
        existing.displayName = displayName;
        existing.isPublic = true;
        existing.updatedAt = nowIso;
        existing.lastActiveAt = nowIso;
        updateStreakForToday(existing);
        existing.rankScore = computeRankScore(existing);
        saved = structuredClone(existing);
      } else {
        const created: LeaderboardProfileRecord = {
          playerId,
          playerTag,
          deviceIdHash,
          displayName,
          avatarColor: getAvatarColorForPlayer(playerId),
          isPublic: true,
          totalMocks: 0,
          totalQuestions: 0,
          totalCorrect: 0,
          totalWrong: 0,
          totalScore: 0,
          bestScore: 0,
          avgAccuracy: 0,
          totalUsageSeconds: 0,
          currentStreak: 1,
          longestStreak: 1,
          activeDays: 1,
          lastActiveDateIst: getIstDateKey(),
          dailyBuckets: {},
          rankScore: 15,
          lastActiveAt: nowIso,
          lastHeartbeatMs: Date.now(),
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        draft.leaderboardProfiles[playerId] = created;
        saved = structuredClone(created);
      }
      if (Array.isArray(draft.leaderboardAttempts)) {
        for (const att of draft.leaderboardAttempts) {
          if (att.playerId === playerId) att.displayName = displayName;
        }
      }
    });

    if (!saved) {
      res.status(500).json({ error: 'Unable to save profile.' });
      return;
    }
    const finalProfile = saved as LeaderboardProfileRecord;
    const proj = computeLeaderboardProjection(storeState, {
      category: 'overall',
      period: 'all',
      search: '',
      callerPlayerId: playerId,
      limit: 1,
    });
    scheduleLeaderboardBroadcast();
    res.json({ ok: true, profile: formatStudentProfileResponse(finalProfile, proj.myEntry?.rank ?? null) });
  });

  // Track real active study/usage seconds (strictly wall-clock capped)
  app.post('/api/portal/leaderboard/heartbeat', publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (req, res) => {
    const deviceId = extractDeviceId(req);
    if (!deviceId) {
      res.status(400).json({ error: 'Device ID required.' });
      return;
    }
    const { playerId } = derivePublicPlayerId(deviceId);
    const body = (req.body || {}) as Record<string, unknown>;
    const requestedDelta = Math.max(0, Math.min(60, Math.floor(Number(body.deltaSec) || 0)));
    if (requestedDelta === 0) {
      res.json({ ok: true, addedSec: 0 });
      return;
    }
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let addedSec = 0;
    let totalUsageSeconds = 0;

    await withTransaction((draft) => {
      const p = draft.leaderboardProfiles?.[playerId];
      if (!p) return;
      const lastHb = typeof p.lastHeartbeatMs === 'number' ? p.lastHeartbeatMs : nowMs - requestedDelta * 1000;
      const elapsedSec = Math.max(0, Math.floor((nowMs - lastHb) / 1000));
      if (elapsedSec < 20) return; // ignore spammy duplicate pings
      const safeAdd = Math.min(requestedDelta, elapsedSec, 90);
      if (safeAdd <= 0) return;
      p.lastHeartbeatMs = nowMs;
      p.totalUsageSeconds = Math.max(0, (p.totalUsageSeconds || 0) + safeAdd);
      p.lastActiveAt = nowIso;
      p.updatedAt = nowIso;
      updateStreakForToday(p);
      if (!p.dailyBuckets) p.dailyBuckets = {};
      const dayKey = getIstDateKey();
      const bucket = p.dailyBuckets[dayKey] || { mocks: 0, questions: 0, correct: 0, wrong: 0, score: 0, usageSeconds: 0 };
      bucket.usageSeconds += safeAdd;
      p.dailyBuckets[dayKey] = bucket;
      pruneOldDailyBuckets(p.dailyBuckets);
      p.rankScore = computeRankScore(p);
      addedSec = safeAdd;
      totalUsageSeconds = p.totalUsageSeconds;
    });

    if (addedSec > 0) scheduleLeaderboardBroadcast();
    res.json({ ok: true, addedSec, totalUsageSeconds });
  });

  // Record a completed real mock/practice test attempt & recompute ranks
  app.post('/api/portal/leaderboard/attempt', publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (req, res) => {
    const deviceId = extractDeviceId(req);
    if (!deviceId) {
      res.status(400).json({ error: 'Device ID required.' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const { playerId, playerTag, deviceIdHash } = derivePublicPlayerId(deviceId);
    const maybeName = sanitizeStudentName(body.displayName);

    const total = Math.max(1, Math.min(300, Math.floor(Number(body.total) || 0)));
    const correct = Math.max(0, Math.min(total, Math.floor(Number(body.correct) || 0)));
    const wrong = Math.max(0, Math.min(total - correct, Math.floor(Number(body.wrong) || 0)));
    const skipped = Math.max(0, total - correct - wrong);
    const maxScore = Math.max(total, Math.min(total * 10, Number(body.maxScore) || total * 2));
    const rawScore = Number(body.score);
    const safeScore = Number.isFinite(rawScore)
      ? Math.max(-total * 5, Math.min(maxScore, Number(rawScore.toFixed(2))))
      : Number((correct * 2 - wrong * 0.5).toFixed(2));
    const attempted = correct + wrong;
    const accuracy = attempted > 0 ? Math.round((correct / attempted) * 100) : 0;
    const durationSec = Math.max(1, Math.min(18000, Math.floor(Number(body.durationSec) || 0)));
    const sourceRaw = typeof body.source === 'string' ? body.source : 'book';
    const source: LeaderboardAttemptRecord['source'] =
      sourceRaw === 'recent' || sourceRaw === 'smart_mix' || sourceRaw === 'html_mock' ? sourceRaw : 'book';
    const mode = typeof body.mode === 'string' ? body.mode.slice(0, 24) : 'mock';
    const testTitle =
      typeof body.testTitle === 'string' && body.testTitle.trim()
        ? body.testTitle.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 120)
        : 'Mock Test';
    const clientAttemptId = typeof body.attemptId === 'string' ? sanitizeId(body.attemptId, 80) : '';
    const attemptId = clientAttemptId || `att_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    // Anti-cheat sanity check: block physically impossible rapid bulk submissions (e.g., 50+ Qs in < 10s with >= 80% accuracy)
    if (total >= 50 && durationSec < 10 && accuracy >= 80) {
      res.status(429).json({ error: 'Submission rejected by fair-play verification.' });
      return;
    }

    const beforeProj = computeLeaderboardProjection(storeState, {
      category: 'overall',
      period: 'all',
      search: '',
      callerPlayerId: playerId,
      limit: 1,
    });
    const previousRank = beforeProj.myEntry?.rank ?? null;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let updatedProfile: LeaderboardProfileRecord | null = null;
    let pointsEarned = 0;
    let rejectedReason: string | null = null;

    await withTransaction((draft) => {
      if (!draft.leaderboardProfiles) draft.leaderboardProfiles = {};
      if (!Array.isArray(draft.leaderboardAttempts)) draft.leaderboardAttempts = [];

      // Prevent duplicate submission of same attemptId
      if (clientAttemptId && draft.leaderboardAttempts.some((a) => a.id === clientAttemptId)) {
        const cur = draft.leaderboardProfiles[playerId];
        if (cur) updatedProfile = structuredClone(cur);
        return;
      }

      let profile = draft.leaderboardProfiles[playerId];
      if (!profile) {
        if (!maybeName) {
          rejectedReason = 'NAME_REQUIRED';
          return;
        }
        profile = {
          playerId,
          playerTag,
          deviceIdHash,
          displayName: maybeName,
          avatarColor: getAvatarColorForPlayer(playerId),
          isPublic: true,
          totalMocks: 0,
          totalQuestions: 0,
          totalCorrect: 0,
          totalWrong: 0,
          totalScore: 0,
          bestScore: 0,
          avgAccuracy: 0,
          totalUsageSeconds: 0,
          currentStreak: 0,
          longestStreak: 0,
          activeDays: 0,
          lastActiveDateIst: '',
          dailyBuckets: {},
          rankScore: 0,
          lastActiveAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        draft.leaderboardProfiles[playerId] = profile;
      } else {
        if (maybeName && profile.displayName !== maybeName) {
          profile.displayName = maybeName;
        }
        // Prevent rapid automated submission flooding (15 sec cooldown)
        if (typeof profile.lastAttemptMs === 'number' && nowMs - profile.lastAttemptMs < 15000) {
          rejectedReason = 'RATE_LIMIT';
          return;
        }
      }

      const prevScorePts = profile.rankScore || 0;
      profile.lastAttemptMs = nowMs;
      profile.totalMocks = (profile.totalMocks || 0) + 1;
      profile.totalQuestions = (profile.totalQuestions || 0) + total;
      profile.totalCorrect = (profile.totalCorrect || 0) + correct;
      profile.totalWrong = (profile.totalWrong || 0) + wrong;
      profile.totalScore = Number(((profile.totalScore || 0) + safeScore).toFixed(2));
      profile.bestScore = Math.max(profile.bestScore || 0, safeScore);
      const totalAttempted = profile.totalCorrect + profile.totalWrong;
      profile.avgAccuracy = totalAttempted > 0 ? Math.round((profile.totalCorrect / totalAttempted) * 100) : 0;
      profile.totalUsageSeconds = (profile.totalUsageSeconds || 0) + Math.min(durationSec, 3600);
      profile.lastActiveAt = nowIso;
      profile.updatedAt = nowIso;
      updateStreakForToday(profile);

      if (!profile.dailyBuckets) profile.dailyBuckets = {};
      const dayKey = getIstDateKey();
      const bucket = profile.dailyBuckets[dayKey] || { mocks: 0, questions: 0, correct: 0, wrong: 0, score: 0, usageSeconds: 0 };
      bucket.mocks += 1;
      bucket.questions += total;
      bucket.correct += correct;
      bucket.wrong += wrong;
      bucket.score = Number((bucket.score + safeScore).toFixed(2));
      bucket.usageSeconds += Math.min(durationSec, 3600);
      profile.dailyBuckets[dayKey] = bucket;
      pruneOldDailyBuckets(profile.dailyBuckets);

      profile.rankScore = computeRankScore(profile);
      pointsEarned = Math.max(0, profile.rankScore - prevScorePts);

      const attemptRecord: LeaderboardAttemptRecord = {
        id: attemptId,
        playerId,
        displayName: profile.displayName,
        avatarColor: profile.avatarColor,
        testTitle,
        source,
        mode,
        total,
        correct,
        wrong,
        skipped,
        score: safeScore,
        maxScore,
        accuracy,
        durationSec,
        submittedAt: nowIso,
      };
      draft.leaderboardAttempts.unshift(attemptRecord);
      if (draft.leaderboardAttempts.length > 400) draft.leaderboardAttempts.length = 400;

      updatedProfile = structuredClone(profile);
    });

    if (rejectedReason === 'NAME_REQUIRED') {
      res.status(400).json({ error: 'Student name required to record rank.', code: 'NAME_REQUIRED' });
      return;
    }
    if (rejectedReason === 'RATE_LIMIT') {
      res.status(429).json({ error: 'Please wait a moment before submitting another score.' });
      return;
    }
    if (!updatedProfile) {
      res.status(500).json({ error: 'Unable to record attempt.' });
      return;
    }
    const finalProfile = updatedProfile as LeaderboardProfileRecord;
    const afterProj = computeLeaderboardProjection(storeState, {
      category: 'overall',
      period: 'all',
      search: '',
      callerPlayerId: playerId,
      limit: 1,
    });
    const newRank = afterProj.myEntry?.rank ?? 1;
    const rankDelta = previousRank !== null ? previousRank - newRank : 0;

    scheduleLeaderboardBroadcast();
    res.json({
      ok: true,
      profile: formatStudentProfileResponse(finalProfile, newRank),
      rank: newRank,
      previousRank,
      rankDelta,
      pointsEarned,
      totalStudents: afterProj.summary.totalStudents,
    });
  });

  // Public (activated-device) live leaderboard & highest-usage rankings
  app.get('/api/portal/leaderboard', publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, (req, res) => {
    const deviceId = extractDeviceId(req);
    const callerPlayerId = deviceId ? derivePublicPlayerId(deviceId).playerId : '';
    const catRaw = typeof req.query.category === 'string' ? req.query.category : 'overall';
    const category: LeaderboardCat =
      catRaw === 'score' || catRaw === 'usage' || catRaw === 'accuracy' || catRaw === 'streak' ? catRaw : 'overall';
    const perRaw = typeof req.query.period === 'string' ? req.query.period : 'all';
    const period: LeaderboardPer = perRaw === 'today' || perRaw === 'week' ? perRaw : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 60) : '';
    const tierFilter = typeof req.query.tier === 'string' ? req.query.tier.slice(0, 32) : '';

    const proj = computeLeaderboardProjection(storeState, {
      category,
      period,
      search,
      tierFilter,
      callerPlayerId,
      limit: 100,
    });

    const champions = buildChampions(storeState, period, callerPlayerId);
    const dailySeries = buildDailyActivitySeries(storeState);

    const recentActivity = (storeState.leaderboardAttempts || []).slice(0, 20).map((a) => ({
      id: a.id,
      playerId: a.playerId,
      displayName: a.displayName,
      avatarColor: a.avatarColor,
      testTitle: a.testTitle,
      source: a.source,
      mode: a.mode,
      total: a.total,
      correct: a.correct,
      wrong: a.wrong,
      score: a.score,
      maxScore: a.maxScore,
      accuracy: a.accuracy,
      durationSec: a.durationSec,
      submittedAt: a.submittedAt,
    }));

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      category,
      period,
      entries: proj.entries,
      myEntry: proj.myEntry,
      summary: proj.summary,
      champions,
      dailySeries,
      tierCounts: proj.tierCounts,
      recentActivity,
      generatedAt: new Date().toISOString(),
    });
  });

  // Public (activated-device) student detail & head-to-head comparison (zero PII / deviceId)
  app.get('/api/portal/leaderboard/player/:playerId', publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, (req, res) => {
    const targetId = sanitizeId(req.params.playerId, 128);
    if (!targetId) {
      res.status(400).json({ error: 'Invalid player ID.' });
      return;
    }
    const profile = storeState.leaderboardProfiles?.[targetId];
    if (!profile || profile.isPublic === false) {
      res.status(404).json({ error: 'Student profile not found.' });
      return;
    }
    const deviceId = extractDeviceId(req);
    const callerPlayerId = deviceId ? derivePublicPlayerId(deviceId).playerId : '';

    const cats: LeaderboardCat[] = ['overall', 'usage', 'score', 'accuracy', 'streak'];
    const ranks: Record<LeaderboardCat, number | null> = {
      overall: null,
      usage: null,
      score: null,
      accuracy: null,
      streak: null,
    };
    let playerEntry: ReturnType<typeof computeLeaderboardProjection>['allRanked'][number] | null = null;
    let meEntry: ReturnType<typeof computeLeaderboardProjection>['allRanked'][number] | null = null;
    let totalStudents = 0;

    for (const c of cats) {
      const p = computeLeaderboardProjection(storeState, {
        category: c,
        period: 'all',
        search: '',
        callerPlayerId,
        limit: 500,
      });
      if (c === 'overall') {
        totalStudents = p.summary.totalStudents;
        playerEntry = p.allRanked.find((r) => r.playerId === targetId) || null;
        meEntry = p.myEntry;
      }
      ranks[c] = p.allRanked.find((r) => r.playerId === targetId)?.rank ?? null;
    }

    if (!playerEntry) {
      res.status(404).json({ error: 'Student ranking record not found.' });
      return;
    }

    const daily = buildDailyActivitySeries(storeState, targetId);
    const attempts = (storeState.leaderboardAttempts || [])
      .filter((a) => a.playerId === targetId)
      .slice(0, 15)
      .map((a) => ({
        id: a.id,
        playerId: a.playerId,
        displayName: a.displayName,
        avatarColor: a.avatarColor,
        testTitle: a.testTitle,
        source: a.source,
        mode: a.mode,
        total: a.total,
        correct: a.correct,
        wrong: a.wrong,
        score: a.score,
        maxScore: a.maxScore,
        accuracy: a.accuracy,
        durationSec: a.durationSec,
        submittedAt: a.submittedAt,
      }));

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      player: playerEntry,
      ranks,
      totalStudents,
      me: meEntry,
      daily,
      attempts,
      generatedAt: new Date().toISOString(),
    });
  });

  // Admin: inspect or remove leaderboard profiles
  app.get('/api/admin/leaderboard', adminLimiter, verifyAppCheckMiddleware, requireAdmin, (_req, res) => {
    const proj = computeLeaderboardProjection(storeState, {
      category: 'overall',
      period: 'all',
      search: '',
      callerPlayerId: '',
      limit: 500,
    });
    res.json({
      ok: true,
      entries: proj.entries,
      summary: proj.summary,
      totalAttemptsStored: (storeState.leaderboardAttempts || []).length,
    });
  });

  app.delete('/api/admin/leaderboard/:playerId', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const playerId = sanitizeId(req.params.playerId, 128);
    if (!playerId) {
      res.status(400).json({ error: 'Invalid player ID.' });
      return;
    }
    let removed = false;
    await withTransaction((draft) => {
      if (draft.leaderboardProfiles && draft.leaderboardProfiles[playerId]) {
        delete draft.leaderboardProfiles[playerId];
        removed = true;
      }
      if (Array.isArray(draft.leaderboardAttempts)) {
        draft.leaderboardAttempts = draft.leaderboardAttempts.filter((a) => a.playerId !== playerId);
      }
      if (removed) {
        addAuditLog(draft, 'LEADERBOARD_PROFILE_REMOVED', req.adminUser?.email || 'admin', playerId, 'Removed student from leaderboard');
      }
    });
    if (removed) scheduleLeaderboardBroadcast();
    res.json({ ok: true, removed });
  });

  app.get('/api/portal/books', publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (_req, res) => {
    try {
      const upstreamBooks = await loadUpstreamCatalogBooks();
      const customBooks = Object.values(storeState.customBooks)
        .filter((b) => b.enabled)
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
        .map((b) => ({
          id: `${CUSTOM_BOOK_PREFIX}${b.id}`,
          name: b.name,
          subject: b.subject,
          chapters: b.chapters.length || 1,
          questions: b.questions.length,
          autoTranslate: false,
          isCustom: true,
          isMockSeries:
            b.subject.toLowerCase().includes('mock') ||
            Boolean(b.customHtmlContent && b.questions.length === 0),
          hasCustomHtml: Boolean(b.customHtmlContent && b.questions.length === 0),
          coverImageUrl: b.coverImageUrl || '',
        }));

      const hiddenSet = new Set(storeState.siteSettings.hiddenBookIds || []);
      const metaOverrides = storeState.categorySettings?.bookMetaOverrides || {};
      const combinedBooks = [...customBooks, ...upstreamBooks]
        .filter((book) => {
          const bid = typeof book.id === 'string' ? book.id : '';
          return bid && !hiddenSet.has(bid);
        })
        .map((book) => {
          const bid = typeof book.id === 'string' ? book.id : '';
          const ov = metaOverrides[bid];
          if (!ov) return book;
          return {
            ...book,
            ...(ov.thumbnailUrl ? { coverImageUrl: ov.thumbnailUrl, thumbnailUrl: ov.thumbnailUrl } : {}),
            ...(ov.logoUrl ? { logoUrl: ov.logoUrl } : {}),
          };
        });

      if (combinedBooks.length === 0 && upstreamBooks.length === 0 && customBooks.length === 0) {
        res.status(502).json({ error: 'Failed to load book catalog from upstream services.' });
        return;
      }

      res.json({ ok: true, books: combinedBooks });
    } catch {
      res.status(502).json({ error: 'Failed to load book catalog from upstream service.' });
    }
  });

  app.get('/api/portal/books/:bookId', publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (req, res) => {
    const bookId = sanitizeId(req.params.bookId);
    if (!bookId) {
      res.status(400).json({ error: 'Invalid bookId' });
      return;
    }
    if ((storeState.siteSettings.hiddenBookIds || []).includes(bookId)) {
      res.status(404).json({ error: 'Book is currently hidden by the administrator.' });
      return;
    }
    try {
      if (bookId.startsWith(CUSTOM_BOOK_PREFIX)) {
        const rawId = bookId.slice(CUSTOM_BOOK_PREFIX.length);
        const customBook = storeState.customBooks[rawId];
        if (!customBook || !customBook.enabled) {
          res.status(404).json({ error: 'Custom book or mock series not found.' });
          return;
        }
        let runningStart = 1;
        const sourceChapters =
          customBook.chapters.length > 0
            ? customBook.chapters
            : [{ chapterId: 'ch_1', title: customBook.name, summary: customBook.description, keyPoints: [], practiceNote: '' }];
        const chapters = sourceChapters.map((ch) => {
          const count = customBook.questions.filter((q) => q.chapterId === ch.chapterId).length;
          const item = {
            chapterId: ch.chapterId,
            chapterName: { en: ch.title, hi: ch.title },
            questionsCount: count,
            globalStart: runningStart,
          };
          runningStart += count;
          return item;
        });
        res.json({
          ok: true,
          book: {
            bookId,
            bookName: customBook.name,
            subject: customBook.subject,
            totalQuestions: customBook.questions.length,
            durationMinutes: customBook.durationMinutes,
            marksPerQuestion: customBook.marksPerQuestion,
            negativeMark: customBook.negativeMark,
            hasCustomHtml: Boolean(customBook.customHtmlContent && customBook.questions.length === 0),
            autoTranslate: false,
            chapters,
          },
        });
        return;
      }

      const cacheKey = `book_${bookId}`;
      const cached = getCachedPortal<unknown>(cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }

      if (bookId.startsWith(GK_BOOK_PREFIX)) {
        const subjectKey = bookId.slice(GK_BOOK_PREFIX.length);
        const gkData = await fetchGkCompilationIndex();
        const entries = gkData.index[subjectKey];
        if (!Array.isArray(entries)) {
          res.status(404).json({ error: 'GK Compilation subject not found.' });
          return;
        }
        let runningStart = 1;
        const chapters = entries.map((ch) => {
          const count = getGkChapterCount(gkData.counts, ch.id);
          const item = {
            chapterId: ch.id,
            chapterName: {
              en: (ch.en || ch.hi || ch.id).trim(),
              hi: (ch.hi || ch.en || ch.id).trim(),
            },
            questionsCount: count,
            globalStart: runningStart,
          };
          runningStart += count;
          return item;
        });
        const totalQuestions = chapters.reduce((s, c) => s + c.questionsCount, 0);
        const label = formatGkSubjectLabel(subjectKey, gkData.subjects);
        const result = {
          ok: true,
          book: {
            bookId,
            bookName: `GK Compilation · ${label}`,
            subject: classifyGkCompilationSubject(subjectKey),
            totalQuestions,
            autoTranslate: false,
            chapters,
          },
        };
        setCachedPortal(cacheKey, result, 10 * 60_000);
        res.json(result);
        return;
      }

      if (bookId.startsWith(SPIDY_BOOK_PREFIX)) {
        const pkgId = bookId.slice(SPIDY_BOOK_PREFIX.length);
        const packages = await fetchSpidyPackages();
        const pkg = packages.find((p) => p.packageId === pkgId);
        if (!pkg) {
          res.status(404).json({ error: 'Test series package not found.' });
          return;
        }
        const chapters = pkg.tests.map((t, idx) => {
          const cachedTest = getCachedPortal<PortalChapterCacheData>(`spidy_test_${t.id}`);
          return {
            chapterId: t.id,
            chapterName: { en: t.test_name, hi: t.test_name },
            questionsCount: cachedTest ? cachedTest.publicQuestions.length : 0,
            globalStart: idx + 1,
          };
        });
        const result = {
          ok: true,
          book: {
            bookId,
            bookName: `${pkg.packageName} · Test Series`,
            subject: 'Full Mock Tests',
            totalQuestions: chapters.reduce((s, c) => s + c.questionsCount, 0),
            autoTranslate: false,
            chapters,
          },
        };
        setCachedPortal(cacheKey, result, 5 * 60_000);
        res.json(result);
        return;
      }

      if (bookId.startsWith(ANKIT_BOOK_PREFIX)) {
        const quizzes = await fetchAnkitQuizzes();
        const matching = quizzes.filter((qz) => qz.bookId === bookId);
        if (matching.length === 0) {
          res.status(404).json({ error: 'Mock test collection not found.' });
          return;
        }
        const { subject } = sanitizeAnkitCategory(matching[0].category, matching[0].subcategory);
        let runningStart = 1;
        const chapters = matching.map((qz) => {
          const count = qz.totalQuestions || 0;
          const item = {
            chapterId: qz.id,
            chapterName: { en: qz.name, hi: qz.name },
            questionsCount: count,
            globalStart: runningStart,
          };
          runningStart += count;
          return item;
        });
        const result = {
          ok: true,
          book: {
            bookId,
            bookName: matching[0].bookTitle,
            subject,
            totalQuestions: chapters.reduce((s, c) => s + c.questionsCount, 0),
            autoTranslate: false,
            chapters,
          },
        };
        setCachedPortal(cacheKey, result, 10 * 60_000);
        res.json(result);
        return;
      }

      if (bookId.startsWith(BOE_BOOK_PREFIX)) {
        const allTests = await fetchBoeIndex();
        const matching = allTests.filter((t) => t.bookId === bookId);
        if (matching.length === 0) {
          res.status(404).json({ error: 'Mock test series not found.' });
          return;
        }
        const chapters = matching.map((t, idx) => {
          const cachedTest = getCachedPortal<BoeParsedChapter>(
            `boe_test_${t.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80)}`
          );
          return {
            chapterId: t.id,
            chapterName: { en: t.title, hi: t.title },
            questionsCount: cachedTest ? cachedTest.publicQuestions.length : 0,
            globalStart: idx + 1,
          };
        });
        const result = {
          ok: true,
          book: {
            bookId,
            bookName: matching[0].bookTitle,
            subject: matching[0].category === 'Current Affairs' ? 'Current Affairs' : 'Full Mock Tests',
            totalQuestions: chapters.reduce((s, c) => s + c.questionsCount, 0),
            autoTranslate: false,
            chapters,
          },
        };
        setCachedPortal(cacheKey, result, 10 * 60_000);
        res.json(result);
        return;
      }

      if (bookId.startsWith(TB_BOOK_PREFIX)) {
        const allTopics = await fetchTestbookIndex();
        const matching = allTopics.filter((t) => t.bookId === bookId);
        if (matching.length === 0) {
          res.status(404).json({ error: 'Topic mock series not found.' });
          return;
        }
        const chapters = matching.map((t, idx) => {
          const safeTopicId = t.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
          const cachedTopic = getCachedPortal<BoeParsedChapter>(`tb_topic_${safeTopicId}`);
          return {
            chapterId: t.id,
            chapterName: { en: t.title, hi: t.title },
            questionsCount: cachedTopic ? cachedTopic.publicQuestions.length : 0,
            globalStart: idx + 1,
          };
        });
        const result = {
          ok: true,
          book: {
            bookId,
            bookName: matching[0].bookTitle,
            subject: matching[0].subjectGroup,
            totalQuestions: chapters.reduce((s, c) => s + c.questionsCount, 0),
            autoTranslate: false,
            chapters,
          },
        };
        setCachedPortal(cacheKey, result, 10 * 60_000);
        res.json(result);
        return;
      }

      const upstream = await fetch(`${UPSTREAM_BOOK_ORIGIN}/api/books/${encodeURIComponent(bookId)}`, {
        headers: { Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      });
      if (!upstream.ok) {
        res.status(502).json({ error: `Book detail upstream error (HTTP ${upstream.status}).` });
        return;
      }
      const json = await upstream.json();
      setCachedPortal(cacheKey, json, 10 * 60_000);
      res.json(json);
    } catch {
      res.status(502).json({ error: 'Failed to load book details from upstream service.' });
    }
  });

  app.get('/api/portal/books/:bookId/html-mock', contentScrapeLimiter, publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (req, res) => {
    const bookId = sanitizeId(req.params.bookId);
    if (!bookId || !bookId.startsWith(CUSTOM_BOOK_PREFIX)) {
      res.status(400).json({ error: 'Valid custom HTML mock bookId is required.' });
      return;
    }
    if ((storeState.siteSettings.hiddenBookIds || []).includes(bookId)) {
      res.status(404).json({ error: 'Mock test is currently hidden by the administrator.' });
      return;
    }
    const rawId = bookId.slice(CUSTOM_BOOK_PREFIX.length);
    const customBook = storeState.customBooks[rawId];
    if (!customBook || !customBook.enabled || !customBook.customHtmlContent) {
      res.status(404).json({ error: 'Standalone HTML mock file not found.' });
      return;
    }
    res.json({
      ok: true,
      name: customBook.name,
      html: customBook.customHtmlContent,
    });
  });

  app.get('/api/portal/books/:bookId/questions', contentScrapeLimiter, publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (req, res) => {
    const bookId = sanitizeId(req.params.bookId);
    if (!bookId) {
      res.status(400).json({ error: 'Invalid bookId' });
      return;
    }
    if ((storeState.siteSettings.hiddenBookIds || []).includes(bookId)) {
      res.status(404).json({ error: 'Book is currently hidden by the administrator.' });
      return;
    }
    const chapterId = typeof req.query.chapterId === 'string' ? req.query.chapterId.trim().slice(0, 120) : '';
    const isSingleMockFullLaunch =
      Boolean(chapterId) &&
      (bookId.startsWith(SPIDY_BOOK_PREFIX) ||
        bookId.startsWith(ANKIT_BOOK_PREFIX) ||
        bookId.startsWith(BOE_BOOK_PREFIX) ||
        bookId.startsWith(TB_BOOK_PREFIX) ||
        bookId.startsWith(CUSTOM_BOOK_PREFIX));
    const maxLimit = isSingleMockFullLaunch || bookId.startsWith(CUSTOM_BOOK_PREFIX) ? 500 : 50;
    const offset = Math.max(0, Number.parseInt(String(req.query.offset ?? '0'), 10) || 0);
    const limit = Math.max(1, Math.min(maxLimit, Number.parseInt(String(req.query.limit ?? '25'), 10) || 25));

    try {
      if (bookId.startsWith(CUSTOM_BOOK_PREFIX)) {
        const rawId = bookId.slice(CUSTOM_BOOK_PREFIX.length);
        const customBook = storeState.customBooks[rawId];
        if (!customBook || !customBook.enabled) {
          res.status(404).json({ error: 'Custom book or mock series not found.' });
          return;
        }
        const filtered = chapterId
          ? customBook.questions.filter((q) => q.chapterId === chapterId)
          : customBook.questions;
        const publicQuestions: PortalPublicQuestion[] = filtered.slice(offset, offset + limit).map((q) => ({
          id: q.id,
          chapterId: q.chapterId,
          question: q.question,
          options: q.options,
        }));
        res.json({ ok: true, questions: publicQuestions, total: filtered.length });
        return;
      }

      const cacheKey = `q_${bookId}_${chapterId}_${offset}_${limit}`;
      const cached = getCachedPortal<unknown>(cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }

      if (bookId.startsWith(GK_BOOK_PREFIX)) {
        const subjectKey = bookId.slice(GK_BOOK_PREFIX.length);
        const gkData = await fetchGkCompilationIndex();
        const entries = gkData.index[subjectKey];
        if (!Array.isArray(entries)) {
          res.status(404).json({ error: 'GK Compilation subject not found.' });
          return;
        }

        if (chapterId) {
          const validChapter = entries.some((e) => e.id === chapterId);
          if (!validChapter) {
            res.status(404).json({ error: 'Chapter not found in selected GK subject.' });
            return;
          }
          const chData = await fetchGkCompilationChapter(chapterId);
          const sliced = chData.publicQuestions.slice(offset, offset + limit);
          const result = { ok: true, questions: sliced, total: chData.publicQuestions.length };
          setCachedPortal(cacheKey, result, 5 * 60_000);
          res.json(result);
          return;
        }

        let cursor = 0;
        let total = 0;
        const targets: Array<{ id: string; localStart: number; localEnd: number }> = [];
        const endOffset = offset + limit;

        for (const ch of entries) {
          const chCount = getGkChapterCount(gkData.counts, ch.id);
          const chStart = cursor;
          const chEnd = cursor + chCount;
          cursor = chEnd;
          total += chCount;

          if (chCount > 0 && chEnd > offset && chStart < endOffset) {
            targets.push({
              id: ch.id,
              localStart: Math.max(0, offset - chStart),
              localEnd: Math.min(chCount, endOffset - chStart),
            });
          }
        }

        const fetchedChapters = await Promise.all(targets.map((t) => fetchGkCompilationChapter(t.id)));
        const mixedQuestions: PortalPublicQuestion[] = [];
        targets.forEach((t, idx) => {
          const qs = fetchedChapters[idx]?.publicQuestions || [];
          mixedQuestions.push(...qs.slice(t.localStart, t.localEnd));
        });

        const result = { ok: true, questions: mixedQuestions.slice(0, limit), total };
        setCachedPortal(cacheKey, result, 5 * 60_000);
        res.json(result);
        return;
      }

      if (bookId.startsWith(SPIDY_BOOK_PREFIX)) {
        const pkgId = bookId.slice(SPIDY_BOOK_PREFIX.length);
        const packages = await fetchSpidyPackages();
        const pkg = packages.find((p) => p.packageId === pkgId);
        if (!pkg || pkg.tests.length === 0) {
          res.status(404).json({ error: 'SpidyUniverse package not found.' });
          return;
        }
        const targetTestId = chapterId
          ? pkg.tests.find((t) => t.id === chapterId)?.id
          : pkg.tests[0].id;
        if (!targetTestId) {
          res.status(404).json({ error: 'Mock test not found in selected series.' });
          return;
        }
        const testData = await fetchSpidyTest(targetTestId);
        const result = {
          ok: true,
          questions: testData.publicQuestions.slice(offset, offset + limit),
          total: testData.publicQuestions.length,
        };
        setCachedPortal(cacheKey, result, 5 * 60_000);
        res.json(result);
        return;
      }

      if (bookId.startsWith(ANKIT_BOOK_PREFIX)) {
        const quizzes = await fetchAnkitQuizzes();
        const matching = quizzes.filter((qz) => qz.bookId === bookId);
        if (matching.length === 0) {
          res.status(404).json({ error: 'Mock test collection not found.' });
          return;
        }
        const targetQuiz = chapterId
          ? matching.find((qz) => qz.id === chapterId)
          : matching[0];
        if (!targetQuiz) {
          res.status(404).json({ error: 'Quiz not found in selected mock series.' });
          return;
        }
        const quizData = await fetchAnkitQuizChapter(targetQuiz.id);
        const result = {
          ok: true,
          questions: quizData.publicQuestions.slice(offset, offset + limit),
          total: quizData.publicQuestions.length,
        };
        setCachedPortal(cacheKey, result, 5 * 60_000);
        res.json(result);
        return;
      }

      if (bookId.startsWith(BOE_BOOK_PREFIX)) {
        const allTests = await fetchBoeIndex();
        const matching = allTests.filter((t) => t.bookId === bookId);
        if (matching.length === 0) {
          res.status(404).json({ error: 'Mock test series not found.' });
          return;
        }
        const targetTest = chapterId ? matching.find((t) => t.id === chapterId) : matching[0];
        if (!targetTest) {
          res.status(404).json({ error: 'Mock test not found in selected series.' });
          return;
        }
        const testData = await fetchBoeTestChapter(targetTest);
        const result = {
          ok: true,
          questions: testData.publicQuestions.slice(offset, offset + limit),
          total: testData.publicQuestions.length,
          durationMinutes: testData.durationMinutes,
          marksPerQuestion: testData.marksPerQuestion,
          negativeMark: testData.negativeMark,
        };
        setCachedPortal(cacheKey, result, 5 * 60_000);
        res.json(result);
        return;
      }

      if (bookId.startsWith(TB_BOOK_PREFIX)) {
        const allTopics = await fetchTestbookIndex();
        const matching = allTopics.filter((t) => t.bookId === bookId);
        if (matching.length === 0) {
          res.status(404).json({ error: 'Topic mock series not found.' });
          return;
        }
        const targetTopic = chapterId ? matching.find((t) => t.id === chapterId) : matching[0];
        if (!targetTopic) {
          res.status(404).json({ error: 'Topic quiz not found in selected series.' });
          return;
        }
        const topicData = await fetchTestbookChapter(targetTopic);
        const result = {
          ok: true,
          questions: topicData.publicQuestions.slice(offset, offset + limit),
          total: topicData.publicQuestions.length,
          durationMinutes: topicData.durationMinutes,
          marksPerQuestion: topicData.marksPerQuestion,
          negativeMark: topicData.negativeMark,
        };
        setCachedPortal(cacheKey, result, 5 * 60_000);
        res.json(result);
        return;
      }

      const qs = new URLSearchParams({ offset: String(offset), limit: String(limit) });
      if (chapterId) qs.set('chapterId', chapterId);

      const upstream = await fetch(
        `${UPSTREAM_BOOK_ORIGIN}/api/books/${encodeURIComponent(bookId)}/questions?${qs.toString()}`,
        {
          headers: { Accept: 'application/json' },
          redirect: 'error',
          signal: AbortSignal.timeout(14000),
        }
      );
      if (!upstream.ok) {
        res.status(502).json({ error: `Questions upstream error (HTTP ${upstream.status}).` });
        return;
      }
      const json = await upstream.json();
      setCachedPortal(cacheKey, json, 5 * 60_000);
      res.json(json);
    } catch {
      res.status(502).json({ error: 'Failed to load questions from upstream service.' });
    }
  });

  app.post('/api/portal/books/:bookId/grade', publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (req, res) => {
    const bookId = sanitizeId(req.params.bookId);
    if (!bookId) {
      res.status(400).json({ error: 'Invalid bookId' });
      return;
    }
    if ((storeState.siteSettings.hiddenBookIds || []).includes(bookId)) {
      res.status(404).json({ error: 'Book is currently hidden by the administrator.' });
      return;
    }
    const check = assertAllowedKeys(req.body, ['questionIds']);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const rawIds: unknown[] = Array.isArray(check.obj.questionIds) ? check.obj.questionIds : [];
    const questionIds = rawIds
      .filter((id: unknown): id is string => typeof id === 'string' && id.trim().length > 0 && id.length <= 120)
      .slice(0, 200);
    if (questionIds.length === 0) {
      res.status(400).json({ error: 'questionIds array is required' });
      return;
    }

    try {
      if (bookId.startsWith(CUSTOM_BOOK_PREFIX)) {
        const rawId = bookId.slice(CUSTOM_BOOK_PREFIX.length);
        const customBook = storeState.customBooks[rawId];
        if (!customBook || !customBook.enabled) {
          res.status(404).json({ error: 'Custom book or mock series not found.' });
          return;
        }
        const byId = new Map<string, PortalAnswerEntry>();
        for (const q of customBook.questions) {
          byId.set(q.id, { answer: q.answer, explanation: q.explanation });
        }
        const key: Record<string, PortalAnswerEntry> = {};
        for (const qid of questionIds) {
          const found = byId.get(qid);
          if (found) key[qid] = found;
        }
        res.json({ ok: true, key });
        return;
      }

      if (bookId.startsWith(GK_BOOK_PREFIX)) {
        const subjectKey = bookId.slice(GK_BOOK_PREFIX.length);
        const gkData = await fetchGkCompilationIndex();
        const entries = gkData.index[subjectKey];
        if (!Array.isArray(entries)) {
          res.status(404).json({ error: 'GK Compilation subject not found.' });
          return;
        }
        const allowedChapIds = new Set(entries.map((e) => e.id));
        const neededChaps = new Set<string>();
        for (const qid of questionIds) {
          const sepIdx = qid.indexOf('__');
          if (sepIdx <= 0) continue;
          const chId = sanitizeId(qid.slice(0, sepIdx), 64);
          if (chId && allowedChapIds.has(chId)) neededChaps.add(chId);
        }

        const chapList = Array.from(neededChaps).slice(0, 25);
        const loadedChaps = await Promise.all(chapList.map((chId) => fetchGkCompilationChapter(chId)));
        const key: Record<string, PortalAnswerEntry> = {};
        for (const chData of loadedChaps) {
          for (const qid of questionIds) {
            if (chData.answerKey[qid]) key[qid] = chData.answerKey[qid];
          }
        }
        res.json({ ok: true, key });
        return;
      }

      if (bookId.startsWith(SPIDY_BOOK_PREFIX)) {
        const pkgId = bookId.slice(SPIDY_BOOK_PREFIX.length);
        const packages = await fetchSpidyPackages();
        const pkg = packages.find((p) => p.packageId === pkgId);
        if (!pkg) {
          res.status(404).json({ error: 'SpidyUniverse package not found.' });
          return;
        }
        const allowedTestIds = new Set(pkg.tests.map((t) => t.id));
        const neededTests = new Set<string>();
        for (const qid of questionIds) {
          const sepIdx = qid.indexOf('__');
          if (sepIdx <= 0) continue;
          const tid = qid.slice(0, sepIdx);
          if (allowedTestIds.has(tid)) neededTests.add(tid);
        }
        const loadedTests = await Promise.all(Array.from(neededTests).slice(0, 10).map((tid) => fetchSpidyTest(tid)));
        const key: Record<string, PortalAnswerEntry> = {};
        for (const td of loadedTests) {
          for (const qid of questionIds) {
            if (td.answerKey[qid]) key[qid] = td.answerKey[qid];
          }
        }
        res.json({ ok: true, key });
        return;
      }

      if (bookId.startsWith(ANKIT_BOOK_PREFIX)) {
        const quizzes = await fetchAnkitQuizzes();
        const matching = quizzes.filter((qz) => qz.bookId === bookId);
        if (matching.length === 0) {
          res.status(404).json({ error: 'Mock test collection not found.' });
          return;
        }
        const bySlug = new Map<string, string>();
        for (const qz of matching) {
          bySlug.set(qz.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80), qz.id);
        }
        const neededQuizIds = new Set<string>();
        for (const qid of questionIds) {
          const sepIdx = qid.indexOf('__q_');
          if (sepIdx <= 0) continue;
          const slug = qid.slice(0, sepIdx);
          const realId = bySlug.get(slug);
          if (realId) neededQuizIds.add(realId);
        }
        const loadedQuizzes = await Promise.all(
          Array.from(neededQuizIds).slice(0, 10).map((qid) => fetchAnkitQuizChapter(qid))
        );
        const key: Record<string, PortalAnswerEntry> = {};
        for (const qd of loadedQuizzes) {
          for (const qid of questionIds) {
            if (qd.answerKey[qid]) key[qid] = qd.answerKey[qid];
          }
        }
        res.json({ ok: true, key });
        return;
      }

      if (bookId.startsWith(BOE_BOOK_PREFIX)) {
        const allTests = await fetchBoeIndex();
        const matching = allTests.filter((t) => t.bookId === bookId);
        if (matching.length === 0) {
          res.status(404).json({ error: 'Mock test series not found.' });
          return;
        }
        const bySlug = new Map<string, BoeTestMeta>();
        for (const t of matching) {
          bySlug.set(t.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80), t);
        }
        const neededTests = new Map<string, BoeTestMeta>();
        for (const qid of questionIds) {
          const sepIdx = qid.indexOf('__q_');
          if (sepIdx <= 0) continue;
          const slug = qid.slice(0, sepIdx);
          const meta = bySlug.get(slug);
          if (meta) neededTests.set(meta.id, meta);
        }
        const loadedTests = await Promise.all(
          Array.from(neededTests.values()).slice(0, 10).map((t) => fetchBoeTestChapter(t))
        );
        const key: Record<string, PortalAnswerEntry> = {};
        for (const td of loadedTests) {
          for (const qid of questionIds) {
            if (td.answerKey[qid]) key[qid] = td.answerKey[qid];
          }
        }
        res.json({ ok: true, key });
        return;
      }

      if (bookId.startsWith(TB_BOOK_PREFIX)) {
        const allTopics = await fetchTestbookIndex();
        const matching = allTopics.filter((t) => t.bookId === bookId);
        if (matching.length === 0) {
          res.status(404).json({ error: 'Topic mock series not found.' });
          return;
        }
        const bySlug = new Map<string, TbTopicMeta>();
        for (const t of matching) {
          bySlug.set(t.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64), t);
        }
        const neededTopics = new Map<string, TbTopicMeta>();
        for (const qid of questionIds) {
          const sepIdx = qid.indexOf('__q_');
          if (sepIdx <= 0) continue;
          const slug = qid.slice(0, sepIdx);
          const meta = bySlug.get(slug);
          if (meta) neededTopics.set(meta.id, meta);
        }
        const loadedTopics = await Promise.all(
          Array.from(neededTopics.values()).slice(0, 10).map((t) => fetchTestbookChapter(t))
        );
        const key: Record<string, PortalAnswerEntry> = {};
        for (const td of loadedTopics) {
          for (const qid of questionIds) {
            if (td.answerKey[qid]) key[qid] = td.answerKey[qid];
          }
        }
        res.json({ ok: true, key });
        return;
      }

      const upstream = await fetch(`${UPSTREAM_BOOK_ORIGIN}/api/books/${encodeURIComponent(bookId)}/grade`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ questionIds }),
        redirect: 'error',
        signal: AbortSignal.timeout(14000),
      });
      if (!upstream.ok) {
        res.status(502).json({ error: `Grading upstream error (HTTP ${upstream.status}).` });
        return;
      }
      const json = await upstream.json();
      res.json(json);
    } catch {
      res.status(502).json({ error: 'Failed to grade questions via upstream service.' });
    }
  });

  // -------------------------------------------------------------------------
  // Admin-Only APIs (Protected by Firebase verifyIdToken + email/custom claim)
  // -------------------------------------------------------------------------

  app.post('/api/admin/sync-config', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const bodyCheck = assertAllowedKeys(req.body, ['siteSettings', 'keySettings', 'arolinksLinks']);
    if (!bodyCheck.ok) {
      res.status(400).json({ error: bodyCheck.error });
      return;
    }
    const body = bodyCheck.obj;
    const sanitizeAssetUrl = (val: unknown, fallback: string, allowRelative = true): string => {
      if (typeof val !== 'string') return fallback;
      const trimmed = val.trim().slice(0, 500);
      if (!trimmed) return '';
      return isSafeStoredUrl(trimmed, allowRelative) ? trimmed : fallback;
    };
    const sanitizeExternalLink = (val: unknown, fallback: string): string => {
      if (typeof val !== 'string') return fallback;
      const trimmed = val.trim().slice(0, 300);
      if (!trimmed) return '';
      return isSafeExternalUrl(trimmed, false) ? trimmed : fallback;
    };

      await withTransaction((draft) => {
        const prevHiddenJson = JSON.stringify(draft.siteSettings.hiddenBookIds || []);
        if (body.siteSettings && typeof body.siteSettings === 'object' && !Array.isArray(body.siteSettings)) {
          const s = body.siteSettings as Record<string, unknown>;
          const cleanBanners: HomeBannerSlide[] = Array.isArray(s.homeBanners)
            ? s.homeBanners
                .filter((b: unknown): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
                .slice(0, 7)
                .map((b: Record<string, unknown>, idx: number): HomeBannerSlide => ({
                  id: sanitizeId(b.id) || `banner_${idx + 1}`,
                  imageUrl: sanitizeAssetUrl(b.imageUrl, '', true),
                  title: typeof b.title === 'string' ? b.title.slice(0, 140) : '',
                  subtitle: typeof b.subtitle === 'string' ? b.subtitle.slice(0, 200) : '',
                  textStyle:
                    b.textStyle === 'red_white' ||
                    b.textStyle === 'orange' ||
                    b.textStyle === 'gold' ||
                    b.textStyle === 'white'
                      ? b.textStyle
                      : 'white',
                  textPosition: b.textPosition === 'center' ? 'center' : 'bottom',
                  linkUrl: sanitizeExternalLink(b.linkUrl, ''),
                }))
                .filter((b: HomeBannerSlide) => Boolean(b.imageUrl))
            : draft.siteSettings.homeBanners;

          const cleanChannels: SocialGateChannel[] = Array.isArray(s.socialGateChannels)
            ? s.socialGateChannels
                .filter((c: unknown): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
                .slice(0, 10)
                .map((c: Record<string, unknown>, idx: number): SocialGateChannel => ({
                  id: sanitizeId(c.id) || `social_${idx + 1}`,
                  platform:
                    c.platform === 'telegram' ||
                    c.platform === 'youtube' ||
                    c.platform === 'instagram' ||
                    c.platform === 'whatsapp'
                      ? c.platform
                      : 'custom',
                  title: typeof c.title === 'string' ? c.title.slice(0, 80) : `Channel ${idx + 1}`,
                  description: typeof c.description === 'string' ? c.description.slice(0, 160) : '',
                  buttonText: typeof c.buttonText === 'string' ? c.buttonText.slice(0, 40) : 'Join Now',
                  url: sanitizeExternalLink(c.url, ''),
                  enabled: typeof c.enabled === 'boolean' ? c.enabled : true,
                }))
                .filter((c: SocialGateChannel) => Boolean(c.url))
            : draft.siteSettings.socialGateChannels;

          const cleanHiddenBookIds: string[] = Array.isArray(s.hiddenBookIds)
            ? s.hiddenBookIds
                .filter((id: unknown): id is string => typeof id === 'string')
                .map((id) => sanitizeId(id, 96))
                .filter((id): id is string => Boolean(id))
                .slice(0, 500)
            : draft.siteSettings.hiddenBookIds || [];

          const firstBannerUrl =
            cleanBanners[0]?.imageUrl || sanitizeAssetUrl(s.homeBannerUrl, draft.siteSettings.homeBannerUrl, true);
          const firstBannerTitle =
            cleanBanners[0]?.title ||
            (typeof s.homeBannerTitle === 'string' ? s.homeBannerTitle.slice(0, 140) : draft.siteSettings.homeBannerTitle);

          draft.siteSettings = {
            brandName: typeof s.brandName === 'string' && s.brandName.trim() ? s.brandName.trim().slice(0, 60) : draft.siteSettings.brandName,
            poweredByText:
              typeof s.poweredByText === 'string' && s.poweredByText.trim()
                ? s.poweredByText.trim().slice(0, 80)
                : draft.siteSettings.poweredByText,
            logoUrl:
              typeof s.logoUrl === 'string' && s.logoUrl.trim() && isSafeStoredUrl(s.logoUrl, true)
                ? s.logoUrl.trim().slice(0, 500)
                : draft.siteSettings.logoUrl,
            loadingLogoUrl: sanitizeAssetUrl(s.loadingLogoUrl, draft.siteSettings.loadingLogoUrl, true),
            loadingAnimation:
              s.loadingAnimation === 'pulse' ||
              s.loadingAnimation === 'flip3d' ||
              s.loadingAnimation === 'float' ||
              s.loadingAnimation === 'radar' ||
              s.loadingAnimation === 'none' ||
              s.loadingAnimation === 'orbit'
                ? s.loadingAnimation
                : draft.siteSettings.loadingAnimation || 'orbit',
            loadingDurationSeconds:
              typeof s.loadingDurationSeconds === 'number' && s.loadingDurationSeconds >= 1 && s.loadingDurationSeconds <= 15
                ? Math.floor(s.loadingDurationSeconds)
                : draft.siteSettings.loadingDurationSeconds || 1,
            activationPhotoUrl: sanitizeAssetUrl(s.activationPhotoUrl, draft.siteSettings.activationPhotoUrl, true),
            themeMode:
              s.themeMode === 'white' ||
              s.themeMode === 'black' ||
              s.themeMode === 'obsidian' ||
              s.themeMode === 'red_white'
                ? s.themeMode
                : draft.siteSettings.themeMode,
            textAccent:
              s.textAccent === 'orange' ||
              s.textAccent === 'red' ||
              s.textAccent === 'white' ||
              s.textAccent === 'default'
                ? s.textAccent
                : draft.siteSettings.textAccent,
            fontFamily:
              s.fontFamily === 'editorial' ||
              s.fontFamily === 'condensed' ||
              s.fontFamily === 'clean' ||
              s.fontFamily === 'mono' ||
              s.fontFamily === 'modern'
                ? s.fontFamily
                : draft.siteSettings.fontFamily,
            forceGlobalTheme:
              typeof s.forceGlobalTheme === 'boolean'
                ? s.forceGlobalTheme
                : Boolean(draft.siteSettings.forceGlobalTheme),
            homeBannerUrl: firstBannerUrl,
            homeBannerTitle: firstBannerTitle,
            homeBanners: cleanBanners,
            websiteOpen: typeof s.websiteOpen === 'boolean' ? s.websiteOpen : draft.siteSettings.websiteOpen,
            maintenanceTitle:
              typeof s.maintenanceTitle === 'string' ? s.maintenanceTitle.slice(0, 120) : draft.siteSettings.maintenanceTitle,
            maintenanceMessage:
              typeof s.maintenanceMessage === 'string' ? s.maintenanceMessage.slice(0, 500) : draft.siteSettings.maintenanceMessage,
            announcementEnabled:
              typeof s.announcementEnabled === 'boolean' ? s.announcementEnabled : draft.siteSettings.announcementEnabled,
            announcementTitle:
              typeof s.announcementTitle === 'string' ? s.announcementTitle.slice(0, 120) : draft.siteSettings.announcementTitle,
            announcementBody:
              typeof s.announcementBody === 'string' ? s.announcementBody.slice(0, 600) : draft.siteSettings.announcementBody,
            announcementImageUrl: sanitizeAssetUrl(s.announcementImageUrl, draft.siteSettings.announcementImageUrl, true),
            announcementBlink:
              typeof s.announcementBlink === 'boolean' ? s.announcementBlink : draft.siteSettings.announcementBlink,
            announcementStyle:
              s.announcementStyle === 'urgent' || s.announcementStyle === 'gold' || s.announcementStyle === 'cyan'
                ? s.announcementStyle
                : draft.siteSettings.announcementStyle,
            announcementPublishedAt:
              typeof s.announcementPublishedAt === 'string' && s.announcementPublishedAt
                ? s.announcementPublishedAt.slice(0, 60)
                : draft.siteSettings.announcementPublishedAt,
            liveBannerEnabled:
              typeof s.liveBannerEnabled === 'boolean'
                ? s.liveBannerEnabled
                : Boolean(draft.siteSettings.liveBannerEnabled),
            liveBannerText:
              typeof s.liveBannerText === 'string'
                ? s.liveBannerText.slice(0, 240)
                : draft.siteSettings.liveBannerText || '',
            liveBannerStyle:
              s.liveBannerStyle === 'urgent' || s.liveBannerStyle === 'gold' || s.liveBannerStyle === 'info'
                ? s.liveBannerStyle
                : draft.siteSettings.liveBannerStyle || 'info',
            liveBannerUpdatedAt:
              typeof s.liveBannerUpdatedAt === 'string' && s.liveBannerUpdatedAt
                ? s.liveBannerUpdatedAt.slice(0, 60)
                : draft.siteSettings.liveBannerUpdatedAt || '',
            hiddenBookIds: cleanHiddenBookIds,
            telegramEnabled: typeof s.telegramEnabled === 'boolean' ? s.telegramEnabled : draft.siteSettings.telegramEnabled,
            telegramGateEnabled:
              typeof s.telegramGateEnabled === 'boolean' ? s.telegramGateEnabled : draft.siteSettings.telegramGateEnabled,
            telegramGateSeconds:
              typeof s.telegramGateSeconds === 'number' && s.telegramGateSeconds >= 1 && s.telegramGateSeconds <= 30
                ? Math.floor(s.telegramGateSeconds)
                : draft.siteSettings.telegramGateSeconds,
            telegramChannelName:
              typeof s.telegramChannelName === 'string' ? s.telegramChannelName.slice(0, 80) : draft.siteSettings.telegramChannelName,
            telegramUrl: sanitizeExternalLink(s.telegramUrl, draft.siteSettings.telegramUrl),
            socialGateMode: s.socialGateMode === 'any_one' ? 'any_one' : 'all_sequence',
            socialGateChannels: cleanChannels,
            socialSectionEnabled:
              typeof s.socialSectionEnabled === 'boolean' ? s.socialSectionEnabled : draft.siteSettings.socialSectionEnabled,
            instagramUrl: sanitizeExternalLink(s.instagramUrl, draft.siteSettings.instagramUrl),
            youtubeUrl: sanitizeExternalLink(s.youtubeUrl, draft.siteSettings.youtubeUrl),
            whatsappUrl: sanitizeExternalLink(s.whatsappUrl, draft.siteSettings.whatsappUrl),
            ownerName: typeof s.ownerName === 'string' ? s.ownerName.slice(0, 80) : draft.siteSettings.ownerName,
            ownerRole: typeof s.ownerRole === 'string' ? s.ownerRole.slice(0, 80) : draft.siteSettings.ownerRole,
            ownerBio: typeof s.ownerBio === 'string' ? s.ownerBio.slice(0, 240) : draft.siteSettings.ownerBio,
            ownerPhotoUrl: sanitizeAssetUrl(s.ownerPhotoUrl, draft.siteSettings.ownerPhotoUrl, true),
            adsenseEnabled:
              typeof s.adsenseEnabled === 'boolean'
                ? s.adsenseEnabled
                : draft.siteSettings.adsenseEnabled !== false,
            adsenseClientId: sanitizeAdClientId(
              s.adsenseClientId,
              draft.siteSettings.adsenseClientId || DEFAULT_AD_CLIENT_ID
            ),
            adsAutoAdsEnabled:
              typeof s.adsAutoAdsEnabled === 'boolean'
                ? s.adsAutoAdsEnabled
                : draft.siteSettings.adsAutoAdsEnabled !== false,
            adsTestMode:
              typeof s.adsTestMode === 'boolean'
                ? s.adsTestMode
                : Boolean(draft.siteSettings.adsTestMode),
            adsHideDuringMock:
              typeof s.adsHideDuringMock === 'boolean'
                ? s.adsHideDuringMock
                : draft.siteSettings.adsHideDuringMock !== false,
            adsHideInAdmin:
              typeof s.adsHideInAdmin === 'boolean'
                ? s.adsHideInAdmin
                : draft.siteSettings.adsHideInAdmin !== false,
            adsTxtContent: sanitizeAdsTxt(
              s.adsTxtContent,
              draft.siteSettings.adsTxtContent || ''
            ),
            adsPlacements: sanitizeAdPlacements(
              s.adsPlacements,
              draft.siteSettings.adsPlacements || DEFAULT_AD_PLACEMENTS
            ),
            updatedAt: new Date().toISOString(),
          };
        }

        if (body.keySettings && typeof body.keySettings === 'object' && !Array.isArray(body.keySettings)) {
          const k = body.keySettings as Record<string, unknown>;
          draft.keySettings = {
            arolinksEnabled: typeof k.arolinksEnabled === 'boolean' ? k.arolinksEnabled : draft.keySettings.arolinksEnabled,
            keyGenerationEnabled:
              typeof k.keyGenerationEnabled === 'boolean' ? k.keyGenerationEnabled : draft.keySettings.keyGenerationEnabled,
            keyVerificationRequired:
              typeof k.keyVerificationRequired === 'boolean'
                ? k.keyVerificationRequired
                : draft.keySettings.keyVerificationRequired,
            botProtectionEnabled:
              typeof k.botProtectionEnabled === 'boolean'
                ? k.botProtectionEnabled
                : draft.keySettings.botProtectionEnabled,
            adPageCount:
              typeof k.adPageCount === 'number' && k.adPageCount >= 1 && k.adPageCount <= 15
                ? Math.floor(k.adPageCount)
                : draft.keySettings.adPageCount,
            defaultDurationDays:
              typeof k.defaultDurationDays === 'number' && k.defaultDurationDays >= 0 && k.defaultDurationDays <= 3650
                ? Math.floor(k.defaultDurationDays)
                : draft.keySettings.defaultDurationDays,
            customDurationDays:
              typeof k.customDurationDays === 'number' && k.customDurationDays >= 0 && k.customDurationDays <= 3650
                ? Math.floor(k.customDurationDays)
                : draft.keySettings.customDurationDays,
            singleDeviceBinding:
              typeof k.singleDeviceBinding === 'boolean' ? k.singleDeviceBinding : draft.keySettings.singleDeviceBinding,
            maxActivationsPerKey:
              typeof k.maxActivationsPerKey === 'number' && k.maxActivationsPerKey >= 1 && k.maxActivationsPerKey <= 100
                ? Math.floor(k.maxActivationsPerKey)
                : draft.keySettings.maxActivationsPerKey,
          };
        }

        if (Array.isArray(body.arolinksLinks)) {
          draft.arolinksLinks = body.arolinksLinks
            .filter((item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
            .slice(0, 50)
            .map((item: Record<string, unknown>, idx: number) => ({
              id: sanitizeId(item.id) || `link_${idx + 1}`,
              label: typeof item.label === 'string' ? item.label.slice(0, 80) : `Gate ${idx + 1}`,
              destinationUrl:
                typeof item.destinationUrl === 'string' && isSafeExternalUrl(item.destinationUrl, false)
                  ? item.destinationUrl.trim().slice(0, 500)
                  : '',
              sequence: typeof item.sequence === 'number' ? item.sequence : idx + 1,
              enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
              customAlias: typeof item.customAlias === 'string' ? item.customAlias.slice(0, 80) : '',
              apiOptions: typeof item.apiOptions === 'string' ? item.apiOptions.slice(0, 300) : '',
            }));
        }

        const nextHiddenJson = JSON.stringify(draft.siteSettings.hiddenBookIds || []);
        if (prevHiddenJson !== nextHiddenJson) {
          broadcastVisitorEvent('books_updated', { updatedAt: draft.siteSettings.updatedAt });
        }

        addAuditLog(
          draft,
          'CONFIG_SYNCED',
          req.adminUser?.email || 'admin',
          'settings',
          'Admin synchronized site settings, key settings, and AroLinks links to server'
        );
      });

      lastKeyFirestoreUpdatedMs = Date.now();
      lastFirestoreHydrateAt = Date.now();
      firestoreMissingDocCache.delete('siteSettings/main');
      firestoreMissingDocCache.delete('keySettings/main');

      broadcastVisitorEvent('config_updated', {
        updatedAt: storeState.siteSettings.updatedAt,
        websiteOpen: storeState.siteSettings.websiteOpen,
        forceGlobalTheme: Boolean(storeState.siteSettings.forceGlobalTheme),
        siteSettings: storeState.siteSettings,
        keySettings: storeState.keySettings,
      });

      res.json({ ok: true, siteSettings: storeState.siteSettings, keySettings: storeState.keySettings });
    });

  app.post('/api/admin/arolinks/credentials', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const check = assertAllowedKeys(req.body, ['apiUrl', 'apiToken', 'autoRestore']);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const rawUrl = normalizeAroLinksUrl(check.obj.apiUrl);
    const rawToken = normalizeAroLinksSecret(check.obj.apiToken);
    const isAutoRestore = check.obj.autoRestore === true;

    const urlCheck = await validateOutboundDestination(rawUrl);
    if (!rawUrl || !urlCheck.ok) {
      securityLog('WARN', 'SSRF_CREDENTIAL_REJECTED', { ip: getClientIp(req), uid: req.adminUser?.uid });
      res.status(400).json({
        error: urlCheck.ok
          ? 'Valid public HTTPS AroLinks API URL is required.'
          : urlCheck.reason,
      });
      return;
    }

    await withTransaction((draft) => {
      const nextToken = rawToken || normalizeAroLinksSecret(draft.arolinksConfig.apiToken);
      draft.arolinksConfig = {
        apiUrl: rawUrl,
        apiToken: nextToken,
      };
      if (nextToken) {
        arolinksTokenDecryptFailed = false;
      }
      if (!isAutoRestore) {
        addAuditLog(
          draft,
          'AROLINKS_CREDENTIALS_UPDATED',
          req.adminUser?.email || 'admin',
          'arolinksConfig',
          'Updated AroLinks API URL and Token on server'
        );
      }
    });

    const { apiUrl, apiToken } = getEffectiveAroLinksCredentials();
    const nextIntegration = getAroLinksIntegrationStatus();
    broadcastVisitorEvent('config_updated', {
      siteSettings: storeState.siteSettings,
      keySettings: storeState.keySettings,
      categorySettings: storeState.categorySettings || defaultCategorySettings(),
      integration: {
        arolinksApiConfigured: nextIntegration.arolinksApiConfigured,
      },
    });
    res.json({
      ok: true,
      arolinksCredentials: {
        apiUrl,
        hasToken: Boolean(apiToken),
        tokenPreview: apiToken ? `${'•'.repeat(Math.max(4, Math.min(12, apiToken.length - 4)))}${apiToken.slice(-4)}` : '',
      },
      integration: nextIntegration,
    });
  });

  app.get('/api/admin/categories', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (_req, res) => {
    await hydrateStoreFromPublicFirestore(false).catch(() => undefined);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      categorySettings: storeState.categorySettings || defaultCategorySettings(),
    });
  });

  app.post('/api/admin/categories', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const clean = sanitizeCategorySettings({
      ...(req.body && typeof req.body === 'object' ? req.body : {}),
      updatedAt: new Date().toISOString(),
    });
    await withTransaction((draft) => {
      draft.categorySettings = clean;
      addAuditLog(
        draft,
        'CATEGORIES_UPDATED',
        req.adminUser?.email || 'admin',
        'categorySettings',
        `Saved ${clean.categories.length} exam categories and ${Object.keys(clean.bookMetaOverrides).length} book media overrides`
      );
    });
    broadcastVisitorEvent('config_updated', {
      siteSettings: storeState.siteSettings,
      keySettings: storeState.keySettings,
      categorySettings: clean,
    });
    broadcastVisitorEvent('books_updated', { updatedAt: clean.updatedAt });
    res.json({
      ok: true,
      categorySettings: clean,
    });
  });

  app.get('/api/public/external-links', publicApiLimiter, verifyAppCheckMiddleware, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const links = (storeState.externalMockLinks || [])
      .filter((l) => l.enabled)
      .sort((a, b) => a.layoutOrder - b.layoutOrder);
    res.json({ ok: true, links });
  });

  app.get('/api/admin/external-links', adminLimiter, verifyAppCheckMiddleware, requireAdmin, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const links = [...(storeState.externalMockLinks || [])].sort((a, b) => a.layoutOrder - b.layoutOrder);
    res.json({ ok: true, links });
  });

  app.post('/api/admin/external-links', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const rawLinks = Array.isArray((req.body as { links?: unknown })?.links)
      ? (req.body as { links: unknown[] }).links
      : [];
    const nowIso = new Date().toISOString();
    const cleaned = sanitizeExternalMockLinks(
      rawLinks.map((item, idx) => ({
        ...(item && typeof item === 'object' ? (item as Record<string, unknown>) : {}),
        layoutOrder: idx,
        updatedAt: nowIso,
      }))
    );
    await withTransaction((draft) => {
      draft.externalMockLinks = cleaned;
      draft.externalMockLinksCustomized = true;
      addAuditLog(
        draft,
        'EXTERNAL_LINKS_UPDATED',
        req.adminUser?.email || 'admin',
        'externalMockLinks',
        `Saved ${cleaned.length} external free mock test links`
      );
    });
    broadcastVisitorEvent('external_links_updated', { count: cleaned.length, updatedAt: nowIso });
    res.json({ ok: true, links: cleaned });
  });

  app.delete('/api/admin/external-links/:id', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const targetId = String(req.params.id || '').trim();
    await withTransaction((draft) => {
      draft.externalMockLinks = (draft.externalMockLinks || []).filter((l) => l.id !== targetId);
      draft.externalMockLinksCustomized = true;
      addAuditLog(
        draft,
        'EXTERNAL_LINK_DELETED',
        req.adminUser?.email || 'admin',
        targetId,
        'Deleted external free mock test link'
      );
    });
    broadcastVisitorEvent('external_links_updated', { deletedId: targetId, updatedAt: new Date().toISOString() });
    res.json({ ok: true });
  });

  app.get('/api/admin/overview', adminLimiter, verifyAppCheckMiddleware, requireAdmin, (_req, res) => {
    const now = Date.now();
    const keys = Object.values(storeState.accessKeys).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    const sessions = Object.values(storeState.sessions).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );

    const isKeyExpired = (k: AccessKeyRecord) =>
      k.status === 'expired' || (k.expiresAt ? new Date(k.expiresAt).getTime() <= now : false);

    const liveVisitors = getLiveVisitorsSnapshot();
    const customBooks = Object.values(storeState.customBooks).sort(
      (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
    );
    const blockedDevices = Object.values(storeState.blockedDevices).sort(
      (a, b) => Date.parse(b.blockedAt) - Date.parse(a.blockedAt)
    );
    const adminMembers = Object.values(storeState.adminMembers);

    const stats = {
      totalGeneratedKeys: keys.length,
      totalActiveKeys: keys.filter((k) => k.status === 'active' && !isKeyExpired(k)).length,
      totalExpiredKeys: keys.filter((k) => isKeyExpired(k)).length,
      totalUnusedKeys: keys.filter((k) => k.status === 'unused' && !isKeyExpired(k)).length,
      totalGenerationSessions: sessions.length,
      completedSessions: sessions.filter((s) => s.status === 'completed').length,
      incompleteSessions: sessions.filter((s) => s.status !== 'completed').length,
      blockedBotAttempts: storeState.blockedBotAttempts || 0,
      liveVisitorCount: liveVisitors.length,
      customBookCount: customBooks.length,
      blockedDeviceCount: blockedDevices.length,
    };

    const { apiUrl, apiToken } = getEffectiveAroLinksCredentials();

    res.json({
      stats,
      keys,
      sessions: sessions.map((s) => ({
        sessionId: s.sessionId,
        deviceId: s.deviceId,
        status: s.status,
        requiredSteps: s.requiredSteps,
        completedSteps: s.completedSteps,
        issuedKeyCode: s.issuedKeyCode,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
      })),
      activations: storeState.activations,
      auditLogs: storeState.auditLogs.slice(0, 100),
      arolinksLinks: storeState.arolinksLinks,
      customBooks,
      blockedDevices,
      adminMembers,
      liveBroadcast: storeState.liveBroadcast,
      liveVisitors,
      integration: getAroLinksIntegrationStatus(),
      arolinksCredentials: {
        apiUrl,
        hasToken: Boolean(apiToken),
        tokenPreview: apiToken ? `${'•'.repeat(Math.max(4, Math.min(12, apiToken.length - 4)))}${apiToken.slice(-4)}` : '',
      },
    });
  });

  app.post('/api/admin/upload-image', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const check = assertAllowedKeys(req.body, ['dataUrl', 'kind', 'assetId']);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const dataUrl = typeof check.obj.dataUrl === 'string' ? check.obj.dataUrl : '';
    const kindRaw = typeof check.obj.kind === 'string' ? check.obj.kind : 'asset';
    const kind = ['logo', 'loading_logo', 'activation_photo', 'owner_photo', 'banner', 'announcement', 'book_cover'].includes(kindRaw)
      ? kindRaw
      : 'asset';
    const requestedAssetId = check.obj.assetId !== undefined ? sanitizeId(check.obj.assetId, 128) : null;
    if (check.obj.assetId !== undefined && !requestedAssetId) {
      res.status(400).json({ error: 'Invalid assetId format.' });
      return;
    }

    const match = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i.exec(dataUrl.trim());
    if (!match) {
      res.status(400).json({ error: 'Invalid image format. Please upload a PNG, JPG, WebP, or GIF image.' });
      return;
    }

    const mimeExt = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
    const normalizedMime = mimeExt === 'jpg' ? 'image/jpeg' : `image/${mimeExt}`;
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.length === 0 || buffer.length > 4 * 1024 * 1024) {
      res.status(400).json({ error: 'Image size must be under 4 MB.' });
      return;
    }
    if (!verifyImageMagicBytes(buffer, mimeExt)) {
      securityLog('WARN', 'UPLOAD_MAGIC_BYTE_MISMATCH', { ip: getClientIp(req), kind, claimedExt: mimeExt });
      res.status(400).json({ error: 'Uploaded file signature does not match declared image format.' });
      return;
    }

    if (!fs.existsSync(UPLOADS_DIR)) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true, mode: 0o700 });
    }
    const resolvedDir = path.resolve(UPLOADS_DIR);

    if (requestedAssetId) {
      if (mediaMemoryCache.size > 60) {
        const oldest = mediaMemoryCache.keys().next().value;
        if (oldest) mediaMemoryCache.delete(oldest);
      }
      mediaMemoryCache.set(requestedAssetId, {
        mimeType: normalizedMime,
        buf: buffer,
        expiresAt: Date.now() + 30 * 60_000,
      });

      const fileName = `${requestedAssetId}.${mimeExt}`;
      const filePath = path.resolve(resolvedDir, fileName);
      if (!filePath.startsWith(resolvedDir + path.sep)) {
        res.status(400).json({ error: 'Invalid upload destination path.' });
        return;
      }
      fs.writeFileSync(filePath, buffer, { mode: 0o600 });

      const url = `/api/media/${requestedAssetId}`;
      await withTransaction((draft) => {
        addAuditLog(draft, 'IMAGE_UPLOADED', req.adminUser?.email || 'admin', kind, `Uploaded ${kind} image (${url})`);
      });
      res.json({ ok: true, url });
      return;
    }

    const fileName = `${kind}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${mimeExt}`;
    const filePath = path.resolve(resolvedDir, fileName);
    if (!filePath.startsWith(resolvedDir + path.sep)) {
      res.status(400).json({ error: 'Invalid upload destination path.' });
      return;
    }
    fs.writeFileSync(filePath, buffer, { mode: 0o600 });

    const url = `/uploads/${fileName}`;
    await withTransaction((draft) => {
      addAuditLog(draft, 'IMAGE_UPLOADED', req.adminUser?.email || 'admin', kind, `Uploaded ${kind} image (${url})`);
    });

    res.json({ ok: true, url });
  });

  app.post('/api/admin/keys/manual', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const check = assertAllowedKeys(req.body, [
      'durationDays',
      'isLifetime',
      'customExpiresAt',
      'maxActivations',
      'boundDeviceId',
      'count',
      'customKeyCode',
      'prefix',
      'autoActivate',
    ]);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const obj = check.obj;
    const durationDaysRaw = Number(obj.durationDays ?? storeState.keySettings.defaultDurationDays);
    const isLifetime = Boolean(obj.isLifetime) || durationDaysRaw === 0;
    const customExpiresAt = typeof obj.customExpiresAt === 'string' && obj.customExpiresAt ? obj.customExpiresAt : null;
    const maxActivations = Math.max(1, Math.min(100, Number(obj.maxActivations || 1)));
    let boundDeviceId = obj.boundDeviceId ? sanitizeId(obj.boundDeviceId) : null;
    const count = Math.max(1, Math.min(50, Math.floor(Number(obj.count || 1))));
    const customKeyCode =
      count === 1 && typeof obj.customKeyCode === 'string' && obj.customKeyCode.trim()
        ? sanitizeId(obj.customKeyCode.trim().toUpperCase())
        : null;
    const prefixRaw = typeof obj.prefix === 'string' ? obj.prefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) : '';
    const prefix = prefixRaw || 'RKX';

    if (obj.boundDeviceId && !boundDeviceId) {
      res.status(400).json({ error: 'Invalid boundDeviceId format' });
      return;
    }
    // Canonicalize against connected visitor if case differs
    if (boundDeviceId) {
      for (const cli of liveVisitorClients.values()) {
        if (sameId(cli.deviceId, boundDeviceId)) {
          boundDeviceId = cli.deviceId;
          break;
        }
      }
    }
    const autoActivate = Boolean(boundDeviceId && count === 1 && obj.autoActivate !== false);

    if (count === 1 && req.body?.customKeyCode && (!customKeyCode || customKeyCode.length < 6)) {
      res.status(400).json({ error: 'Custom key code must be 6+ characters (letters, numbers, dashes, underscores).' });
      return;
    }
    if (customKeyCode && findAccessKeyEntry(storeState.accessKeys, customKeyCode)) {
      res.status(409).json({ error: `Key ${customKeyCode} already exists.` });
      return;
    }

    const createdKeys = await withTransaction((draft) => {
      const nowIso = new Date().toISOString();
      let expiresAt: string | null = null;
      if (!isLifetime) {
        if (customExpiresAt) {
          const parsedDate = new Date(customExpiresAt);
          if (!Number.isNaN(parsedDate.getTime())) {
            expiresAt = parsedDate.toISOString();
          }
        }
        if (!expiresAt) {
          expiresAt = new Date(Date.now() + Math.max(1, durationDaysRaw) * 86_400_000).toISOString();
        }
      }

      const list: AccessKeyRecord[] = [];
      for (let i = 0; i < count; i++) {
        let keyCode = customKeyCode || '';
        if (!keyCode) {
          const seg1 = crypto.randomBytes(3).toString('hex').toUpperCase();
          const seg2 = crypto.randomBytes(3).toString('hex').toUpperCase();
          const seg3 = crypto.randomBytes(2).toString('hex').toUpperCase();
          keyCode = `${prefix}-${seg1}-${seg2}-${seg3}`;
        }
        while (draft.accessKeys[keyCode]) {
          keyCode = generateKeyCode();
        }

        const record: AccessKeyRecord = {
          keyCode,
          boundDeviceId,
          durationDays: isLifetime ? 0 : Math.max(1, durationDaysRaw),
          isLifetime,
          maxActivations,
          activationCount: autoActivate ? 1 : 0,
          status: autoActivate ? 'active' : 'unused',
          source: 'manual',
          createdAt: nowIso,
          expiresAt,
          updatedAt: nowIso,
        };
        draft.accessKeys[keyCode] = record;
        list.push(record);
      }

      if (autoActivate && boundDeviceId && list[0]) {
        for (const act of draft.activations) {
          if (sameId(act.deviceId, boundDeviceId) && act.status === 'active') {
            act.status = 'expired';
            act.updatedAt = nowIso;
          }
        }
        draft.activations.unshift({
          id: `act_${crypto.randomBytes(8).toString('hex')}`,
          deviceId: boundDeviceId,
          keyCode: list[0].keyCode,
          accessType: 'key',
          status: 'active',
          activatedAt: nowIso,
          expiresAt: list[0].expiresAt,
          updatedAt: nowIso,
        });
      }

      addAuditLog(
        draft,
        count > 1 ? 'BULK_KEYS_CREATED' : autoActivate ? 'MANUAL_KEY_AUTO_ACTIVATED' : 'MANUAL_KEY_CREATED',
        req.adminUser?.email || 'admin',
        list[0].keyCode,
        `Generated ${count} ${isLifetime ? 'Lifetime' : `${Math.max(1, durationDaysRaw)}d`} key(s)${
          boundDeviceId ? ` bound to ${boundDeviceId}${autoActivate ? ' (Instant Unlocked)' : ''}` : ''
        }`
      );
      return list;
    });

    if (boundDeviceId) {
      clearDeviceSecurityLocks(boundDeviceId);
    }

    broadcastVisitorEvent('device_updated', {
      action: autoActivate ? 'activated' : 'key_created',
      deviceId: boundDeviceId || '*',
      keyCode: createdKeys[0]?.keyCode,
    }, boundDeviceId || '*');

    res.json({ ok: true, key: createdKeys[0], keys: createdKeys, autoActivated: autoActivate });
  });

  app.post('/api/admin/keys/:keyCode/extend', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const keyCode = sanitizeId(req.params.keyCode);
    if (!keyCode) {
      res.status(400).json({ error: 'Invalid keyCode' });
      return;
    }
    const check = assertAllowedKeys(req.body || {}, ['setLifetime', 'addDays']);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const setLifetime = Boolean(check.obj.setLifetime);
    const addDays = Math.max(1, Math.min(3650, Number(check.obj.addDays || 7)));

    const updated = await withTransaction((draft) => {
      const key = draft.accessKeys[keyCode];
      if (!key) return null;
      const nowIso = new Date().toISOString();
      if (setLifetime) {
        key.isLifetime = true;
        key.durationDays = 0;
        key.expiresAt = null;
      } else {
        const baseTime = key.expiresAt ? Math.max(Date.now(), new Date(key.expiresAt).getTime()) : Date.now();
        key.isLifetime = false;
        key.durationDays = (key.durationDays || 0) + addDays;
        key.expiresAt = new Date(baseTime + addDays * 86_400_000).toISOString();
      }
      if (key.status === 'expired') {
        key.status = key.activationCount > 0 ? 'active' : 'unused';
      }
      key.updatedAt = nowIso;
      for (const act of draft.activations) {
        if (act.keyCode === keyCode && (act.status === 'active' || act.status === 'expired')) {
          act.expiresAt = key.expiresAt;
          act.status = 'active';
          act.updatedAt = nowIso;
        }
      }
      addAuditLog(
        draft,
        'KEY_EXTENDED',
        req.adminUser?.email || 'admin',
        keyCode,
        setLifetime ? `Upgraded key ${keyCode} to Lifetime` : `Extended key ${keyCode} by +${addDays} days`
      );
      return key;
    });

    if (!updated) {
      res.status(404).json({ error: 'Key not found' });
      return;
    }
    broadcastVisitorEvent('device_updated', { action: 'key_extended', keyCode, deviceId: updated.boundDeviceId || '*' }, updated.boundDeviceId || '*');
    res.json({ ok: true, key: updated });
  });

  app.post('/api/admin/keys/:keyCode/reactivate', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const keyCode = sanitizeId(req.params.keyCode);
    if (!keyCode) {
      res.status(400).json({ error: 'Invalid keyCode' });
      return;
    }

    const updated = await withTransaction((draft) => {
      const key = draft.accessKeys[keyCode];
      if (!key) return null;
      const nowIso = new Date().toISOString();
      key.status = key.activationCount > 0 ? 'active' : 'unused';
      key.updatedAt = nowIso;
      for (const act of draft.activations) {
        if (act.keyCode === keyCode && act.status === 'revoked') {
          act.status = 'active';
          act.updatedAt = nowIso;
        }
      }
      addAuditLog(draft, 'KEY_REACTIVATED', req.adminUser?.email || 'admin', keyCode, `Reactivated key ${keyCode}`);
      return key;
    });

    if (!updated) {
      res.status(404).json({ error: 'Key not found' });
      return;
    }
    broadcastVisitorEvent('device_updated', { action: 'key_reactivated', keyCode, deviceId: updated.boundDeviceId || '*' }, updated.boundDeviceId || '*');
    res.json({ ok: true, key: updated });
  });

  app.delete('/api/admin/keys/:keyCode', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const keyCode = sanitizeId(req.params.keyCode);
    if (!keyCode) {
      res.status(400).json({ error: 'Invalid keyCode' });
      return;
    }

    const deleted = await withTransaction((draft) => {
      const key = draft.accessKeys[keyCode];
      if (!key) return false;
      const nowIso = new Date().toISOString();
      delete draft.accessKeys[keyCode];
      for (const act of draft.activations) {
        if (act.keyCode === keyCode && act.status === 'active') {
          act.status = 'revoked';
          act.updatedAt = nowIso;
        }
      }
      addAuditLog(draft, 'KEY_DELETED', req.adminUser?.email || 'admin', keyCode, `Deleted key ${keyCode}`);
      return true;
    });

    if (!deleted) {
      res.status(404).json({ error: 'Key not found' });
      return;
    }
    broadcastVisitorEvent('device_updated', { action: 'key_deleted', keyCode }, '*');
    res.json({ ok: true });
  });

  app.post('/api/admin/keys/:keyCode/revoke', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const keyCode = sanitizeId(req.params.keyCode);
    if (!keyCode) {
      res.status(400).json({ error: 'Invalid keyCode' });
      return;
    }

    const updated = await withTransaction((draft) => {
      const key = draft.accessKeys[keyCode];
      if (!key) return null;
      const nowIso = new Date().toISOString();
      key.status = 'revoked';
      key.updatedAt = nowIso;
      for (const act of draft.activations) {
        if (act.keyCode === keyCode && act.status === 'active') {
          act.status = 'revoked';
          act.updatedAt = nowIso;
        }
      }
      addAuditLog(draft, 'KEY_REVOKED', req.adminUser?.email || 'admin', keyCode, `Revoked key ${keyCode}`);
      return key;
    });

    if (!updated) {
      res.status(404).json({ error: 'Key not found' });
      return;
    }
    broadcastVisitorEvent('device_updated', { action: 'key_revoked', keyCode, deviceId: updated.boundDeviceId || '*' }, updated.boundDeviceId || '*');
    res.json({ ok: true, key: updated });
  });

  app.post('/api/admin/devices/reset', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const check = assertAllowedKeys(req.body, ['keyCode', 'deviceId']);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const keyCode = check.obj.keyCode ? sanitizeId(check.obj.keyCode) : null;
    const deviceId = check.obj.deviceId ? sanitizeId(check.obj.deviceId) : null;
    if (!keyCode && !deviceId) {
      res.status(400).json({ error: 'Provide keyCode or deviceId to reset' });
      return;
    }

    await withTransaction((draft) => {
      const nowIso = new Date().toISOString();
      if (keyCode && draft.accessKeys[keyCode]) {
        draft.accessKeys[keyCode].boundDeviceId = null;
        draft.accessKeys[keyCode].activationCount = 0;
        if (draft.accessKeys[keyCode].status === 'active') {
          draft.accessKeys[keyCode].status = 'unused';
        }
        draft.accessKeys[keyCode].updatedAt = nowIso;
      }
      if (deviceId) {
        for (const act of draft.activations) {
          if (act.deviceId === deviceId && act.status === 'active') {
            act.status = 'revoked';
            act.updatedAt = nowIso;
          }
        }
      }
      addAuditLog(
        draft,
        'DEVICE_RESET',
        req.adminUser?.email || 'admin',
        keyCode || deviceId || 'device',
        `Reset binding/activations for ${keyCode || ''} ${deviceId || ''}`.trim()
      );
    });

    broadcastVisitorEvent('device_updated', { action: 'device_reset', keyCode, deviceId }, deviceId || '*');
    res.json({ ok: true });
  });

  app.post('/api/admin/free-access/grant', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const check = assertAllowedKeys(req.body, ['deviceId', 'expiresAt']);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    let deviceId = sanitizeId(check.obj.deviceId);
    if (!deviceId) {
      res.status(400).json({ error: 'Valid deviceId is required' });
      return;
    }
    for (const cli of liveVisitorClients.values()) {
      if (sameId(cli.deviceId, deviceId)) {
        deviceId = cli.deviceId;
        break;
      }
    }
    const expiresAtRaw = typeof check.obj.expiresAt === 'string' && check.obj.expiresAt ? check.obj.expiresAt : null;
    let expiresAt: string | null = null;
    if (expiresAtRaw) {
      const parsed = new Date(expiresAtRaw);
      if (Number.isNaN(parsed.getTime())) {
        res.status(400).json({ error: 'Invalid expiry date' });
        return;
      }
      expiresAt = parsed.toISOString();
    }

    const activation = await withTransaction((draft) => {
      const nowIso = new Date().toISOString();
      // Remove block if admin explicitly grants free access to this device
      for (const bKey of Object.keys(draft.blockedDevices)) {
        if (sameId(bKey, deviceId) || sameId(draft.blockedDevices[bKey]?.deviceId, deviceId)) {
          delete draft.blockedDevices[bKey];
        }
      }
      for (const act of draft.activations) {
        if (sameId(act.deviceId, deviceId) && act.status === 'active') {
          act.status = 'expired';
          act.updatedAt = nowIso;
        }
      }
      const record: KeyActivationRecord = {
        id: `free_${crypto.randomBytes(8).toString('hex')}`,
        deviceId,
        keyCode: null,
        accessType: 'free_access',
        status: 'active',
        activatedAt: nowIso,
        expiresAt,
        updatedAt: nowIso,
      };
      draft.activations.unshift(record);
      addAuditLog(
        draft,
        'FREE_ACCESS_GRANTED',
        req.adminUser?.email || 'admin',
        deviceId,
        `Granted free access to ${deviceId}${expiresAt ? ` until ${expiresAt}` : ' (Lifetime)'}`
      );
      return record;
    });

    clearDeviceSecurityLocks(deviceId);
    broadcastVisitorEvent('device_updated', { action: 'free_access_granted', deviceId }, deviceId);
    res.json({ ok: true, activation });
  });

  app.post('/api/admin/free-access/revoke', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const check = assertAllowedKeys(req.body, ['deviceId']);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const deviceId = sanitizeId(check.obj.deviceId);
    if (!deviceId) {
      res.status(400).json({ error: 'Valid deviceId is required' });
      return;
    }

    await withTransaction((draft) => {
      const nowIso = new Date().toISOString();
      for (const act of draft.activations) {
        if (sameId(act.deviceId, deviceId) && act.accessType === 'free_access' && act.status === 'active') {
          act.status = 'revoked';
          act.updatedAt = nowIso;
        }
      }
      addAuditLog(draft, 'FREE_ACCESS_REVOKED', req.adminUser?.email || 'admin', deviceId, `Revoked free access for ${deviceId}`);
    });

    broadcastVisitorEvent('device_updated', { action: 'free_access_revoked', deviceId }, deviceId);
    res.json({ ok: true });
  });

  // -------------------------------------------------------------------------
  // Advanced Admin Endpoints (Live Visitors, Broadcast, Books, Blocks, Team, Backup)
  // -------------------------------------------------------------------------

  app.get('/api/admin/live-visitors', adminLimiter, verifyAppCheckMiddleware, requireAdmin, (_req, res) => {
    const visitors = getLiveVisitorsSnapshot();
    const ts = ensureTrafficStats();
    res.json({
      ok: true,
      visitors,
      onlineCount: visitors.length,
      totalVisits: ts.totalVisits,
      peakOnline: ts.peakOnline,
      liveBroadcast: storeState.liveBroadcast,
    });
  });

  app.get('/api/admin/analytics', adminLimiter, verifyAppCheckMiddleware, requireAdmin, (_req, res) => {
    const ts = ensureTrafficStats();
    const liveVisitors = getLiveVisitorsSnapshot();
    const activeConnections = liveVisitorClients.size;
    const onlineNow = liveVisitors.length;
    updateOnlinePeaksAndCounts(onlineNow);

    const onlineByView = { portal: 0, verify_step: 0, admin: 0, other: 0 };
    const onlineByAccess = { key: 0, free_access: 0, bypassed: 0, locked: 0 };
    for (const v of liveVisitors) {
      if (v.view === 'portal') onlineByView.portal += 1;
      else if (v.view === 'verify_step') onlineByView.verify_step += 1;
      else if (v.view === 'admin') onlineByView.admin += 1;
      else onlineByView.other += 1;
      onlineByAccess[v.accessType] = (onlineByAccess[v.accessType] || 0) + 1;
    }

    const nowMs = Date.now();
    const todayDate = getIstDateKey(nowMs);
    const yesterdayDate = getIstDateKey(nowMs - 86_400_000);
    const todayBucket = ts.dailyBuckets[todayDate] || { visits: 0, uniqueCount: ts.todayUniqueDeviceIds.length, peakOnline: 0 };
    const yesterdayBucket = ts.dailyBuckets[yesterdayDate] || { visits: 0, uniqueCount: 0, peakOnline: 0 };

    const dailySeries = [];
    let last7DaysVisits = 0;
    let last30DaysVisits = 0;
    for (let i = 29; i >= 0; i--) {
      const dk = getIstDateKey(nowMs - i * 86_400_000);
      const b = ts.dailyBuckets[dk] || { visits: 0, uniqueCount: 0, peakOnline: 0 };
      last30DaysVisits += b.visits;
      if (i < 7) last7DaysVisits += b.visits;
      if (i < 14) {
        const dt = new Date(`${dk}T00:00:00Z`);
        const label = dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' });
        dailySeries.push({
          date: dk,
          label,
          visits: b.visits,
          uniqueCount: b.uniqueCount,
          peakOnline: b.peakOnline,
        });
      }
    }

    const hourlySeries = [];
    for (let h = 0; h < 24; h++) {
      const hk = String(h).padStart(2, '0');
      const h12 = h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`;
      hourlySeries.push({
        hour: hk,
        label: h12,
        visits: ts.hourlyToday[hk] || 0,
      });
    }

    const growthPct =
      yesterdayBucket.visits > 0
        ? Math.round(((todayBucket.visits - yesterdayBucket.visits) / yesterdayBucket.visits) * 100)
        : todayBucket.visits > 0
          ? 100
          : 0;

    // Live-adjusted duration for recent visits
    const recentVisits = ts.recentVisits.map((v) => {
      const isOnlineNow = liveVisitors.some((lv) => sameId(lv.deviceId, v.deviceId));
      const computedDur = isOnlineNow
        ? Math.max(v.durationSec, Math.round((nowMs - Date.parse(v.startedAt)) / 1000))
        : v.durationSec;
      return { ...v, durationSec: Math.max(0, computedDur) };
    });

    const durSamples = recentVisits.filter((v) => v.durationSec > 0);
    const avgSessionSeconds =
      durSamples.length > 0
        ? Math.round(durSamples.reduce((s, v) => s + v.durationSec, 0) / durSamples.length)
        : 0;

    const returningCount = recentVisits.filter((v) => v.isReturning).length;
    const returningRatePct =
      recentVisits.length > 0 ? Math.round((returningCount / recentVisits.length) * 100) : 0;

    res.json({
      ok: true,
      onlineNow,
      activeConnections,
      onlineByView,
      onlineByAccess,
      totalVisits: ts.totalVisits,
      totalUniqueVisitors: ts.totalUniqueVisitors,
      todayDate,
      todayVisits: todayBucket.visits,
      todayUnique: Math.max(todayBucket.uniqueCount, ts.todayUniqueDeviceIds.length),
      yesterdayVisits: yesterdayBucket.visits,
      growthPct,
      last7DaysVisits,
      last30DaysVisits,
      peakOnline: ts.peakOnline,
      peakOnlineAt: ts.peakOnlineAt,
      avgSessionSeconds,
      returningRatePct,
      dailySeries,
      hourlySeries,
      deviceBreakdown: ts.deviceBreakdown,
      browserBreakdown: ts.browserBreakdown,
      osBreakdown: ts.osBreakdown,
      liveVisitors,
      recentVisits,
      generatedAt: new Date(nowMs).toISOString(),
    });
  });

  app.post('/api/admin/broadcast', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const check = assertAllowedKeys(req.body, ['message', 'style', 'targetDeviceId', 'active']);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const message = typeof check.obj.message === 'string' ? check.obj.message.trim().slice(0, 240) : '';
    const style =
      check.obj.style === 'urgent' || check.obj.style === 'gold' || check.obj.style === 'info'
        ? check.obj.style
        : 'info';
    const rawTarget = typeof check.obj.targetDeviceId === 'string' ? check.obj.targetDeviceId.trim() : '*';
    const targetDeviceId = !rawTarget || rawTarget === '*' ? '*' : sanitizeId(rawTarget) || '*';
    const active = typeof check.obj.active === 'boolean' ? check.obj.active : Boolean(message);
    const nowIso = new Date().toISOString();

    const broadcastState: LiveBroadcastState = {
      message: active ? message : '',
      style,
      targetDeviceId,
      active: active && Boolean(message),
      publishedAt: nowIso,
    };

    await withTransaction((draft) => {
      draft.liveBroadcast = broadcastState;
      if (targetDeviceId === '*') {
        draft.siteSettings.liveBannerEnabled = broadcastState.active;
        draft.siteSettings.liveBannerText = broadcastState.message;
        draft.siteSettings.liveBannerStyle = broadcastState.style;
        draft.siteSettings.liveBannerUpdatedAt = nowIso;
        draft.siteSettings.updatedAt = nowIso;
      }
      addAuditLog(
        draft,
        broadcastState.active ? 'BROADCAST_PUSHED' : 'BROADCAST_CLEARED',
        req.adminUser?.email || 'admin',
        targetDeviceId,
        broadcastState.active ? `Live banner (${style}): ${message}` : 'Cleared active live broadcast banner'
      );
    });

    lastFirestoreHydrateAt = Date.now();
    firestoreMissingDocCache.delete('portalBroadcasts/latest');

    broadcastVisitorEvent('admin_broadcast', { ...broadcastState }, targetDeviceId);
    if (targetDeviceId === '*') {
      broadcastVisitorEvent('config_updated', {
        updatedAt: storeState.siteSettings.updatedAt,
        websiteOpen: storeState.siteSettings.websiteOpen,
        forceGlobalTheme: Boolean(storeState.siteSettings.forceGlobalTheme),
        siteSettings: storeState.siteSettings,
        keySettings: storeState.keySettings,
      });
    }

    res.json({ ok: true, liveBroadcast: broadcastState, siteSettings: storeState.siteSettings });
  });

  // ---------------------------------------------------------------------------
  // Advanced Announcements & Voice Messages (Public + Admin + Audio Streaming)
  // ---------------------------------------------------------------------------
  app.get('/api/audio/:audioId', publicApiLimiter, async (req, res) => {
    const audioId = sanitizeId(req.params.audioId, 128);
    if (!audioId) {
      res.status(400).json({ error: 'Invalid audio ID.' });
      return;
    }
    const resolvedDir = path.resolve(AUDIO_DIR);
    let foundPath: string | null = null;
    let foundExt = '';
    for (const ext of ['mp3', 'wav', 'ogg', 'webm', 'm4a']) {
      const candidate = path.resolve(resolvedDir, `${audioId}.${ext}`);
      if (candidate.startsWith(resolvedDir + path.sep) && fs.existsSync(candidate)) {
        foundPath = candidate;
        foundExt = ext;
        break;
      }
    }

    // Fallback: hydrate missing audio file from Cloud Firestore chunked publicAudio store
    if (!foundPath && firebaseProjectId) {
      const meta = await fetchPublicFirestoreDoc('publicAudio', audioId).catch(() => null);
      if (meta) {
        const metaExt = typeof meta.ext === 'string' ? meta.ext.trim().toLowerCase() : '';
        const totalChunks = typeof meta.totalChunks === 'number' ? Math.floor(meta.totalChunks) : 0;
        if (
          ['mp3', 'wav', 'ogg', 'webm', 'm4a'].includes(metaExt) &&
          totalChunks >= 1 &&
          totalChunks <= 20
        ) {
          const chunkParts: string[] = [];
          let failed = false;
          for (let i = 0; i < totalChunks; i++) {
            const chunkDoc = await fetchPublicFirestoreDoc(`publicAudio/${audioId}/chunks`, String(i), true).catch(() => null);
            const dataBase64 = typeof chunkDoc?.dataBase64 === 'string' ? chunkDoc.dataBase64 : '';
            if (!dataBase64) {
              failed = true;
              break;
            }
            chunkParts.push(dataBase64);
          }
          if (!failed && chunkParts.length === totalChunks) {
            const buf = Buffer.from(chunkParts.join(''), 'base64');
            if (buf.length > 0 && buf.length <= 8 * 1024 * 1024 && verifyAudioMagicBytes(buf, metaExt)) {
              try {
                if (!fs.existsSync(resolvedDir)) {
                  fs.mkdirSync(resolvedDir, { recursive: true, mode: 0o700 });
                }
                const targetPath = path.resolve(resolvedDir, `${audioId}.${metaExt}`);
                if (targetPath.startsWith(resolvedDir + path.sep)) {
                  fs.writeFileSync(targetPath, buf, { mode: 0o600 });
                  foundPath = targetPath;
                  foundExt = metaExt;
                }
              } catch {
                // fall through to 404
              }
            }
          }
        }
      }
    }

    if (!foundPath) {
      res.status(404).json({ error: 'Audio file not found.' });
      return;
    }
    const stat = fs.statSync(foundPath);
    const total = stat.size;
    const mime = audioMimeForExt(foundExt);
    res.setHeader('Content-Type', mime);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=604800');
    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      const start = match[1] ? Number.parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(total - 1, Number.parseInt(match[2], 10)) : total - 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total || end < start) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(foundPath, { start, end }).pipe(res);
      return;
    }
    res.setHeader('Content-Length', String(total));
    fs.createReadStream(foundPath).pipe(res);
  });

  app.get('/api/public/announcements', publicApiLimiter, (req, res) => {
    const deviceId = sanitizeId(req.query.deviceId) || '';
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      announcements: getActivePublicAnnouncements(deviceId),
    });
  });

  app.post('/api/public/announcements/:id/like', publicApiLimiter, async (req, res) => {
    const id = sanitizeId(req.params.id, 80);
    if (!id) {
      res.status(400).json({ error: 'Invalid announcement ID.' });
      return;
    }
    const rawDid =
      req.body && typeof req.body === 'object' && typeof (req.body as Record<string, unknown>).deviceId === 'string'
        ? sanitizeId((req.body as Record<string, unknown>).deviceId, 80)
        : '';
    const deviceKey = rawDid || `anon_${getClientIp(req)}`;
    let updated: AnnouncementRecord | null = null;
    let likedByMe = false;

    await withTransaction((draft) => {
      if (!Array.isArray(draft.announcements)) draft.announcements = [];
      const found = draft.announcements.find((a) => a.id === id);
      if (!found || !found.active || isAnnouncementExpired(found)) return;
      if (!Array.isArray(found.likedDeviceIds)) found.likedDeviceIds = [];
      const idx = found.likedDeviceIds.findIndex((d) => d.trim().toLowerCase() === deviceKey.toLowerCase());
      if (idx >= 0) {
        found.likedDeviceIds.splice(idx, 1);
        found.likesCount = Math.max(0, (found.likesCount || 0) - 1);
        likedByMe = false;
      } else {
        found.likedDeviceIds.push(deviceKey);
        if (found.likedDeviceIds.length > 10000) found.likedDeviceIds.shift();
        found.likesCount = Math.max(0, (found.likesCount || 0) + 1);
        likedByMe = true;
      }
      updated = { ...found };
    });

    if (!updated) {
      res.status(404).json({ error: 'Announcement not found or inactive.' });
      return;
    }
    const finalRec = updated as AnnouncementRecord;
    broadcastVisitorEvent('announcement_stats', {
      id: finalRec.id,
      likesCount: finalRec.likesCount,
      viewsCount: finalRec.viewsCount,
      audioPlaysCount: finalRec.audioPlaysCount,
    });
    res.json({
      ok: true,
      id: finalRec.id,
      likesCount: finalRec.likesCount,
      likedByMe,
    });
  });

  app.post('/api/public/announcements/:id/engage', publicApiLimiter, async (req, res) => {
    const id = sanitizeId(req.params.id, 80);
    if (!id) {
      res.status(400).json({ error: 'Invalid announcement ID.' });
      return;
    }
    const action =
      req.body && typeof req.body === 'object' && (req.body as Record<string, unknown>).action === 'audio_play'
        ? 'audio_play'
        : 'view';
    let updated: AnnouncementRecord | null = null;
    await withTransaction((draft) => {
      if (!Array.isArray(draft.announcements)) draft.announcements = [];
      const found = draft.announcements.find((a) => a.id === id);
      if (!found || !found.active) return;
      if (action === 'audio_play') {
        found.audioPlaysCount = Math.max(0, (found.audioPlaysCount || 0) + 1);
      } else {
        found.viewsCount = Math.max(0, (found.viewsCount || 0) + 1);
      }
      updated = { ...found };
    });
    if (!updated) {
      res.status(404).json({ error: 'Announcement not found.' });
      return;
    }
    const finalRec = updated as AnnouncementRecord;
    broadcastVisitorEvent('announcement_stats', {
      id: finalRec.id,
      likesCount: finalRec.likesCount,
      viewsCount: finalRec.viewsCount,
      audioPlaysCount: finalRec.audioPlaysCount,
    });
    res.json({
      ok: true,
      id: finalRec.id,
      likesCount: finalRec.likesCount,
      viewsCount: finalRec.viewsCount,
      audioPlaysCount: finalRec.audioPlaysCount,
    });
  });

  app.post('/api/admin/upload-audio', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const check = assertAllowedKeys(req.body, ['dataUrl', 'fileName', 'durationSec']);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const dataUrl = typeof check.obj.dataUrl === 'string' ? check.obj.dataUrl.trim() : '';
    const rawFileName = typeof check.obj.fileName === 'string' ? check.obj.fileName.trim().slice(0, 120) : 'voice-message';
    const durationSec = Math.max(0, Math.min(3600, Math.floor(Number(check.obj.durationSec) || 0)));

    const match = /^data:audio\/(mpeg|mp3|wav|x-wav|wave|ogg|webm|mp4|x-m4a|m4a|aac)(?:;codecs=[a-zA-Z0-9.,_-]+)?;base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
    if (!match) {
      res.status(400).json({ error: 'Invalid audio format. Supported: MP3, WAV, OGG, M4A, WebM.' });
      return;
    }
    const rawSubtype = match[1].toLowerCase();
    const ext =
      rawSubtype === 'mpeg' || rawSubtype === 'mp3'
        ? 'mp3'
        : rawSubtype === 'wav' || rawSubtype === 'x-wav' || rawSubtype === 'wave'
          ? 'wav'
          : rawSubtype === 'ogg'
            ? 'ogg'
            : rawSubtype === 'webm'
              ? 'webm'
              : 'm4a';
    const cleanBase64 = match[2].replace(/\s+/g, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length === 0 || buffer.length > 8 * 1024 * 1024) {
      res.status(400).json({ error: 'Audio size must be under 8 MB.' });
      return;
    }
    if (!verifyAudioMagicBytes(buffer, ext)) {
      res.status(400).json({ error: 'Uploaded audio file signature does not match declared format.' });
      return;
    }
    if (!fs.existsSync(AUDIO_DIR)) {
      fs.mkdirSync(AUDIO_DIR, { recursive: true, mode: 0o700 });
    }
    const audioId = `aud_${Date.now()}_${crypto.randomBytes(5).toString('hex')}`;
    const resolvedDir = path.resolve(AUDIO_DIR);
    const filePath = path.resolve(resolvedDir, `${audioId}.${ext}`);
    if (!filePath.startsWith(resolvedDir + path.sep)) {
      res.status(400).json({ error: 'Invalid destination path.' });
      return;
    }
    fs.writeFileSync(filePath, buffer, { mode: 0o600 });
    const mimeType = audioMimeForExt(ext);
    const url = `/api/audio/${audioId}`;
    await withTransaction((draft) => {
      addAuditLog(draft, 'AUDIO_UPLOADED', req.adminUser?.email || 'admin', audioId, `Uploaded voice announcement (${rawFileName}, ${Math.round(buffer.length / 1024)} KB)`);
    });
    res.json({
      ok: true,
      url,
      mimeType,
      sizeBytes: buffer.length,
      fileName: rawFileName.replace(/[^\w.\-\s()]/g, '').slice(0, 80) || `voice.${ext}`,
      durationSec,
    });
  });

  app.get('/api/admin/announcements', adminLimiter, verifyAppCheckMiddleware, requireAdmin, (_req, res) => {
    const list = Array.isArray(storeState.announcements) ? storeState.announcements : [];
    const sorted = sortAnnouncements(list).map((a) => toAdminAnnouncement(a));
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, announcements: sorted });
  });

  app.post('/api/admin/announcements', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const b = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const title = typeof b.title === 'string' ? b.title.trim().slice(0, 140) : '';
    const message = typeof b.message === 'string' ? b.message.trim().slice(0, 2000) : '';
    const audioUrlRaw = typeof b.audioUrl === 'string' ? b.audioUrl.trim() : '';
    const imageUrlRaw = typeof b.imageUrl === 'string' ? b.imageUrl.trim() : '';
    const ctaUrlRaw = typeof b.ctaUrl === 'string' ? b.ctaUrl.trim() : '';

    if (!title && !message && !audioUrlRaw) {
      res.status(400).json({ error: 'Please add a title, message, or voice audio.' });
      return;
    }
    if (audioUrlRaw && !isSafeStoredUrl(audioUrlRaw, true)) {
      res.status(400).json({ error: 'Invalid audio URL.' });
      return;
    }
    if (imageUrlRaw && !isSafeStoredUrl(imageUrlRaw, true)) {
      res.status(400).json({ error: 'Invalid image URL.' });
      return;
    }
    if (ctaUrlRaw && !isSafeStoredUrl(ctaUrlRaw, true)) {
      res.status(400).json({ error: 'Invalid button URL.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const priority = sanitizePriority(b.priority);
    const expiresRaw = typeof b.expiresAt === 'string' ? b.expiresAt.trim() : '';
    const expiresAt = expiresRaw && Number.isFinite(Date.parse(expiresRaw)) ? new Date(Date.parse(expiresRaw)).toISOString() : '';

    const rec: AnnouncementRecord = {
      id: `ann_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      title: title || (priority === 'urgent' ? 'URGENT ANNOUNCEMENT' : 'Important Update'),
      message,
      priority,
      blinkFast: typeof b.blinkFast === 'boolean' ? b.blinkFast : priority === 'urgent',
      autoPopup: typeof b.autoPopup === 'boolean' ? b.autoPopup : true,
      dismissible: typeof b.dismissible === 'boolean' ? b.dismissible : true,
      closeDelaySeconds: Math.max(0, Math.min(15, Math.floor(Number(b.closeDelaySeconds) || 0))),
      imageUrl: imageUrlRaw.slice(0, 500),
      audioUrl: audioUrlRaw.slice(0, 500),
      audioMimeType: typeof b.audioMimeType === 'string' ? b.audioMimeType.trim().slice(0, 60) : '',
      audioDurationSec: Math.max(0, Math.min(3600, Math.floor(Number(b.audioDurationSec) || 0))),
      audioFileName: typeof b.audioFileName === 'string' ? b.audioFileName.trim().slice(0, 100) : '',
      autoPlayAudio: Boolean(b.autoPlayAudio),
      ctaLabel: typeof b.ctaLabel === 'string' ? b.ctaLabel.trim().slice(0, 60) : '',
      ctaUrl: ctaUrlRaw.slice(0, 500),
      active: typeof b.active === 'boolean' ? b.active : true,
      pinned: Boolean(b.pinned),
      expiresAt,
      likesCount: 0,
      likedDeviceIds: [],
      viewsCount: 0,
      audioPlaysCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
      publishedAt: nowIso,
      createdBy: req.adminUser?.email || 'admin',
    };

    await withTransaction((draft) => {
      if (!Array.isArray(draft.announcements)) draft.announcements = [];
      draft.announcements.unshift(rec);
      if (draft.announcements.length > 100) draft.announcements = draft.announcements.slice(0, 100);
      addAuditLog(
        draft,
        'ANNOUNCEMENT_CREATED',
        req.adminUser?.email || 'admin',
        rec.id,
        `Created ${rec.priority} announcement: ${rec.title}${rec.audioUrl ? ' (+voice)' : ''}`
      );
    });

    if (rec.active && !isAnnouncementExpired(rec)) {
      broadcastVisitorEvent('announcement_updated', {
        announcement: toPublicAnnouncement(rec, ''),
        forcePopup: rec.autoPopup,
      });
    }
    res.json({ ok: true, announcement: toAdminAnnouncement(rec) });
  });

  app.put('/api/admin/announcements/:id', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const id = sanitizeId(req.params.id, 80);
    if (!id) {
      res.status(400).json({ error: 'Invalid announcement ID.' });
      return;
    }
    const b = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    if (typeof b.audioUrl === 'string' && b.audioUrl.trim() && !isSafeStoredUrl(b.audioUrl.trim(), true)) {
      res.status(400).json({ error: 'Invalid audio URL.' });
      return;
    }
    if (typeof b.imageUrl === 'string' && b.imageUrl.trim() && !isSafeStoredUrl(b.imageUrl.trim(), true)) {
      res.status(400).json({ error: 'Invalid image URL.' });
      return;
    }
    if (typeof b.ctaUrl === 'string' && b.ctaUrl.trim() && !isSafeStoredUrl(b.ctaUrl.trim(), true)) {
      res.status(400).json({ error: 'Invalid button URL.' });
      return;
    }
    const republish = Boolean(b.republish);
    let updated: AnnouncementRecord | null = null;
    let oldAudioUrl = '';
    const nowIso = new Date().toISOString();

    await withTransaction((draft) => {
      if (!Array.isArray(draft.announcements)) draft.announcements = [];
      const found = draft.announcements.find((a) => a.id === id);
      if (!found) return;
      oldAudioUrl = found.audioUrl || '';
      if (typeof b.title === 'string') found.title = b.title.trim().slice(0, 140) || found.title;
      if (typeof b.message === 'string') found.message = b.message.trim().slice(0, 2000);
      if (b.priority !== undefined) found.priority = sanitizePriority(b.priority);
      if (typeof b.blinkFast === 'boolean') found.blinkFast = b.blinkFast;
      if (typeof b.autoPopup === 'boolean') found.autoPopup = b.autoPopup;
      if (typeof b.dismissible === 'boolean') found.dismissible = b.dismissible;
      if (b.closeDelaySeconds !== undefined) {
        found.closeDelaySeconds = Math.max(0, Math.min(15, Math.floor(Number(b.closeDelaySeconds) || 0)));
      }
      if (typeof b.imageUrl === 'string') found.imageUrl = b.imageUrl.trim().slice(0, 500);
      if (typeof b.audioUrl === 'string') found.audioUrl = b.audioUrl.trim().slice(0, 500);
      if (typeof b.audioMimeType === 'string') found.audioMimeType = b.audioMimeType.trim().slice(0, 60);
      if (b.audioDurationSec !== undefined) {
        found.audioDurationSec = Math.max(0, Math.min(3600, Math.floor(Number(b.audioDurationSec) || 0)));
      }
      if (typeof b.audioFileName === 'string') found.audioFileName = b.audioFileName.trim().slice(0, 100);
      if (typeof b.autoPlayAudio === 'boolean') found.autoPlayAudio = b.autoPlayAudio;
      if (typeof b.ctaLabel === 'string') found.ctaLabel = b.ctaLabel.trim().slice(0, 60);
      if (typeof b.ctaUrl === 'string') found.ctaUrl = b.ctaUrl.trim().slice(0, 500);
      if (typeof b.active === 'boolean') found.active = b.active;
      if (typeof b.pinned === 'boolean') found.pinned = b.pinned;
      if (typeof b.expiresAt === 'string') {
        const expRaw = b.expiresAt.trim();
        found.expiresAt = expRaw && Number.isFinite(Date.parse(expRaw)) ? new Date(Date.parse(expRaw)).toISOString() : '';
      }
      found.updatedAt = nowIso;
      if (republish) found.publishedAt = nowIso;
      updated = { ...found };
      addAuditLog(draft, 'ANNOUNCEMENT_UPDATED', req.adminUser?.email || 'admin', found.id, `Updated announcement: ${found.title}`);
    });

    if (!updated) {
      res.status(404).json({ error: 'Announcement not found.' });
      return;
    }
    const finalRec = updated as AnnouncementRecord;
    if (oldAudioUrl && oldAudioUrl !== finalRec.audioUrl) {
      deleteUnusedAudioFile(oldAudioUrl, storeState.announcements || []);
    }
    if (finalRec.active && !isAnnouncementExpired(finalRec)) {
      broadcastVisitorEvent('announcement_updated', {
        announcement: toPublicAnnouncement(finalRec, ''),
        forcePopup: republish,
      });
    } else {
      broadcastVisitorEvent('announcement_deleted', { id: finalRec.id });
    }
    res.json({ ok: true, announcement: toAdminAnnouncement(finalRec) });
  });

  app.post('/api/admin/announcements/:id/push', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const id = sanitizeId(req.params.id, 80);
    if (!id) {
      res.status(400).json({ error: 'Invalid announcement ID.' });
      return;
    }
    const nowIso = new Date().toISOString();
    let pushed: AnnouncementRecord | null = null;
    await withTransaction((draft) => {
      if (!Array.isArray(draft.announcements)) draft.announcements = [];
      const found = draft.announcements.find((a) => a.id === id);
      if (!found) return;
      found.active = true;
      found.autoPopup = true;
      found.publishedAt = nowIso;
      found.updatedAt = nowIso;
      if (isAnnouncementExpired(found)) found.expiresAt = '';
      pushed = { ...found };
      addAuditLog(draft, 'ANNOUNCEMENT_PUSHED_LIVE', req.adminUser?.email || 'admin', found.id, `Force-pushed live center popup: ${found.title}`);
    });
    if (!pushed) {
      res.status(404).json({ error: 'Announcement not found.' });
      return;
    }
    const finalRec = pushed as AnnouncementRecord;
    broadcastVisitorEvent('announcement_updated', {
      announcement: toPublicAnnouncement(finalRec, ''),
      forcePopup: true,
    });
    res.json({
      ok: true,
      announcement: toAdminAnnouncement(finalRec),
      onlineReached: getUniqueOnlineCount(),
    });
  });

  app.delete('/api/admin/announcements/:id', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const id = sanitizeId(req.params.id, 80);
    if (!id) {
      res.status(400).json({ error: 'Invalid announcement ID.' });
      return;
    }
    let deletedAudioUrl = '';
    let removed = false;
    await withTransaction((draft) => {
      if (!Array.isArray(draft.announcements)) draft.announcements = [];
      const idx = draft.announcements.findIndex((a) => a.id === id);
      if (idx < 0) return;
      deletedAudioUrl = draft.announcements[idx].audioUrl || '';
      const title = draft.announcements[idx].title;
      draft.announcements.splice(idx, 1);
      removed = true;
      addAuditLog(draft, 'ANNOUNCEMENT_DELETED', req.adminUser?.email || 'admin', id, `Deleted announcement: ${title}`);
    });
    if (!removed) {
      res.status(404).json({ error: 'Announcement not found.' });
      return;
    }
    if (deletedAudioUrl) {
      deleteUnusedAudioFile(deletedAudioUrl, storeState.announcements || []);
    }
    broadcastVisitorEvent('announcement_deleted', { id });
    res.json({ ok: true, id });
  });

  // ---------------------------------------------------------------------------
  // Hidden Background Voices (Loading Screen + Key Verification Screen)
  // ---------------------------------------------------------------------------
  app.get('/api/public/voice-settings', publicApiLimiter, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      voiceSettings: storeState.voiceSettings || defaultVoiceSettings(),
    });
  });

  app.get('/api/admin/voice-settings', adminLimiter, verifyAppCheckMiddleware, requireAdmin, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      voiceSettings: storeState.voiceSettings || defaultVoiceSettings(),
    });
  });

  app.put('/api/admin/voice-settings', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const b = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const nowIso = new Date().toISOString();
    let oldLoadingUrl = '';
    let oldVerifyUrl = '';
    let nextSettings: BackgroundVoiceSettingsRecord = defaultVoiceSettings();

    await withTransaction((draft) => {
      const current = draft.voiceSettings || defaultVoiceSettings();
      oldLoadingUrl = current.loadingVoice?.audioUrl || '';
      oldVerifyUrl = current.keyVerifyVoice?.audioUrl || '';

      const nextLoading = b.loadingVoice !== undefined
        ? sanitizeVoiceSlot(b.loadingVoice, current.loadingVoice)
        : { ...current.loadingVoice };
      const nextVerify = b.keyVerifyVoice !== undefined
        ? sanitizeVoiceSlot(b.keyVerifyVoice, current.keyVerifyVoice)
        : { ...current.keyVerifyVoice };

      if (b.loadingVoice !== undefined) nextLoading.updatedAt = nowIso;
      if (b.keyVerifyVoice !== undefined) nextVerify.updatedAt = nowIso;

      nextSettings = {
        loadingVoice: nextLoading,
        keyVerifyVoice: nextVerify,
        updatedAt: nowIso,
      };
      draft.voiceSettings = nextSettings;
      addAuditLog(
        draft,
        'VOICE_SETTINGS_UPDATED',
        req.adminUser?.email || 'admin',
        'voice',
        `Updated background voices (Loading: ${nextLoading.enabled && nextLoading.audioUrl ? 'ON' : 'OFF'}, Key Verify: ${nextVerify.enabled && nextVerify.audioUrl ? 'ON' : 'OFF'})`
      );
    });

    if (oldLoadingUrl && oldLoadingUrl !== nextSettings.loadingVoice.audioUrl) {
      deleteUnusedAudioFile(oldLoadingUrl, storeState.announcements || []);
    }
    if (oldVerifyUrl && oldVerifyUrl !== nextSettings.keyVerifyVoice.audioUrl) {
      deleteUnusedAudioFile(oldVerifyUrl, storeState.announcements || []);
    }

    broadcastVisitorEvent('voice_settings_updated', { voiceSettings: nextSettings });
    res.json({ ok: true, voiceSettings: nextSettings });
  });

  app.post('/api/admin/force-refresh', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const check = assertAllowedKeys(req.body || {}, ['targetDeviceId', 'hardReload']);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const rawTarget = typeof check.obj.targetDeviceId === 'string' ? check.obj.targetDeviceId.trim() : '*';
    const targetDeviceId = !rawTarget || rawTarget === '*' ? '*' : sanitizeId(rawTarget) || '*';
    const hardReload = Boolean(check.obj.hardReload);

    await withTransaction((draft) => {
      addAuditLog(
        draft,
        'FORCE_REFRESH_PUSHED',
        req.adminUser?.email || 'admin',
        targetDeviceId,
        `Pushed live ${hardReload ? 'hard reload' : 'config & catalog sync'} to ${targetDeviceId}`
      );
    });

    const delivered = broadcastVisitorEvent(
      'force_refresh',
      { hardReload, triggeredAt: new Date().toISOString() },
      targetDeviceId
    );
    res.json({ ok: true, delivered });
  });

  app.post('/api/admin/keys/bulk', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const check = assertAllowedKeys(req.body, ['action', 'keyCodes', 'addDays']);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const action = typeof check.obj.action === 'string' ? check.obj.action : '';
    if (!['revoke', 'reactivate', 'extend', 'delete', 'purge_expired'].includes(action)) {
      res.status(400).json({ error: 'Invalid bulk key action.' });
      return;
    }
    const rawCodes = Array.isArray(check.obj.keyCodes) ? check.obj.keyCodes : [];
    const keyCodes = rawCodes
      .filter((k): k is string => typeof k === 'string')
      .map((k) => sanitizeId(k))
      .filter((k): k is string => Boolean(k))
      .slice(0, 200);
    const addDays = Math.max(1, Math.min(3650, Number(check.obj.addDays || 7)));

    const affected = await withTransaction((draft) => {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      let count = 0;

      if (action === 'purge_expired') {
        for (const [code, key] of Object.entries(draft.accessKeys)) {
          const expired =
            key.status === 'expired' || (key.expiresAt ? new Date(key.expiresAt).getTime() <= nowMs : false);
          if (expired) {
            delete draft.accessKeys[code];
            count += 1;
          }
        }
        addAuditLog(
          draft,
          'BULK_KEYS_PURGE_EXPIRED',
          req.adminUser?.email || 'admin',
          'bulk',
          `Purged ${count} expired keys`
        );
        return count;
      }

      for (const code of keyCodes) {
        const key = draft.accessKeys[code];
        if (!key) continue;
        count += 1;
        if (action === 'revoke') {
          key.status = 'revoked';
          key.updatedAt = nowIso;
          for (const act of draft.activations) {
            if (act.keyCode === code && act.status === 'active') {
              act.status = 'revoked';
              act.updatedAt = nowIso;
            }
          }
        } else if (action === 'reactivate') {
          key.status = key.activationCount > 0 ? 'active' : 'unused';
          key.updatedAt = nowIso;
          for (const act of draft.activations) {
            if (act.keyCode === code && act.status === 'revoked') {
              act.status = 'active';
              act.updatedAt = nowIso;
            }
          }
        } else if (action === 'extend') {
          const baseTime = key.expiresAt ? Math.max(nowMs, new Date(key.expiresAt).getTime()) : nowMs;
          key.isLifetime = false;
          key.durationDays = (key.durationDays || 0) + addDays;
          key.expiresAt = new Date(baseTime + addDays * 86_400_000).toISOString();
          if (key.status === 'expired') {
            key.status = key.activationCount > 0 ? 'active' : 'unused';
          }
          key.updatedAt = nowIso;
          for (const act of draft.activations) {
            if (act.keyCode === code && (act.status === 'active' || act.status === 'expired')) {
              act.expiresAt = key.expiresAt;
              act.status = 'active';
              act.updatedAt = nowIso;
            }
          }
        } else if (action === 'delete') {
          delete draft.accessKeys[code];
          for (const act of draft.activations) {
            if (act.keyCode === code && act.status === 'active') {
              act.status = 'revoked';
              act.updatedAt = nowIso;
            }
          }
        }
      }

      addAuditLog(
        draft,
        `BULK_KEYS_${action.toUpperCase()}`,
        req.adminUser?.email || 'admin',
        'bulk',
        `Applied ${action} across ${count} key(s)`
      );
      return count;
    });

    broadcastVisitorEvent('device_updated', { action: `bulk_${action}`, affected }, '*');
    res.json({ ok: true, affected });
  });

  app.get('/api/admin/books', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (_req, res) => {
    let catalogBooks: Array<Record<string, unknown>> = [];
    try {
      catalogBooks = await loadUpstreamCatalogBooks();
    } catch {
      catalogBooks = [];
    }
    const customBooks = Object.values(storeState.customBooks)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
      .map((b) => toPublicAdminCustomBook(b));
    res.json({
      ok: true,
      customBooks,
      hiddenBookIds: storeState.siteSettings.hiddenBookIds || [],
      catalogBooks,
    });
  });

  app.post('/api/admin/books/import-html', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const check = assertAllowedKeys(req.body, [
      'bookId',
      'name',
      'subject',
      'description',
      'chapterTitle',
      'durationMinutes',
      'marksPerQuestion',
      'negativeMark',
      'enabled',
      'htmlContent',
      'allowRawHtmlFallback',
    ]);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }

    const htmlContent = typeof check.obj.htmlContent === 'string' ? check.obj.htmlContent : '';
    if (!htmlContent.trim()) {
      res.status(400).json({ error: 'Uploaded HTML file content is empty.' });
      return;
    }
    if (htmlContent.length > 12 * 1024 * 1024) {
      res.status(400).json({ error: 'HTML file exceeds maximum 12 MB limit.' });
      return;
    }

    const targetBookIdRaw = typeof check.obj.bookId === 'string' ? sanitizeId(check.obj.bookId, 64) : '';
    const existing = targetBookIdRaw ? storeState.customBooks[targetBookIdRaw] : undefined;
    const requestedName = typeof check.obj.name === 'string' ? check.obj.name.trim().slice(0, 140) : '';
    const finalName = requestedName || existing?.name || '';
    if (!finalName) {
      res.status(400).json({ error: 'Mock Test Name is required.' });
      return;
    }

    const rawId = existing?.id || targetBookIdRaw || `html_${crypto.randomBytes(4).toString('hex')}`;
    const chapterId = `ch_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
    const chapterTitle =
      (typeof check.obj.chapterTitle === 'string' && check.obj.chapterTitle.trim()) ||
      requestedName ||
      finalName;

    const parsed = parseQuestionsFromMockHtml(htmlContent, chapterId, `${rawId}_${chapterId}`);
    const parsedCount = parsed.publicQuestions.length;
    const allowFallback = check.obj.allowRawHtmlFallback !== false;

    if (parsedCount === 0 && !allowFallback) {
      res.status(400).json({ error: 'Could not extract structured MCQs from this HTML file.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const convertedQuestions: CustomBookQuestionRecord[] = parsed.publicQuestions.slice(0, 1500).map((pq, idx) => {
      const key = parsed.answerKey[pq.id];
      const suffix = `${Date.now().toString(36)}_${idx + 1}`;
      return {
        id: sanitizeId(`${chapterId}_${suffix}`, 64) || `hq_${suffix}`,
        chapterId,
        question: pq.question,
        options: pq.options,
        answer: key ? Math.max(0, key.answer) : 0,
        explanation: key?.explanation || { en: '', hi: '' },
      };
    });

    const subject =
      (typeof check.obj.subject === 'string' && check.obj.subject.trim()) ||
      existing?.subject ||
      'Full Mock Tests';
    const description =
      typeof check.obj.description === 'string' && check.obj.description.trim()
        ? check.obj.description.trim()
        : existing?.description ||
          (parsedCount > 0
            ? `Imported HTML Mock (${parsedCount} Questions)`
            : 'Interactive HTML Mock Test');

    const newChapter: CustomBookChapterRecord = {
      chapterId,
      title: chapterTitle.slice(0, 140),
      summary:
        parsedCount > 0
          ? `${parsedCount} MCQ questions extracted from uploaded HTML mock test.`
          : 'Interactive standalone HTML mock test.',
      keyPoints: [],
      practiceNote: '',
    };

    const nextChapters = existing
      ? [...existing.chapters.filter((c) => !(existing.questions.length === 0 && c.chapterId === 'ch_1')), newChapter]
      : [newChapter];
    const nextQuestions = existing
      ? [...existing.questions, ...convertedQuestions]
      : convertedQuestions;

    const sanitized = sanitizeCustomBookFromUnknown(
      rawId,
      {
        name: finalName,
        subject,
        description,
        coverImageUrl: existing?.coverImageUrl || '',
        durationMinutes:
          check.obj.durationMinutes ??
          existing?.durationMinutes ??
          Math.max(15, Math.min(240, Math.round((parsedCount || 25) * 0.6))),
        marksPerQuestion: check.obj.marksPerQuestion ?? existing?.marksPerQuestion ?? 2,
        negativeMark: check.obj.negativeMark ?? existing?.negativeMark ?? 0.5,
        enabled: check.obj.enabled !== false,
        chapters: nextChapters,
        questions: nextQuestions,
        customHtmlContent:
          parsedCount === 0
            ? htmlContent.slice(0, 6 * 1024 * 1024)
            : existing?.customHtmlContent,
        createdAt: existing?.createdAt || nowIso,
        updatedAt: nowIso,
      },
      existing?.createdAt
    );

    if (!sanitized) {
      res.status(400).json({ error: 'Invalid mock book payload after HTML processing.' });
      return;
    }

    await withTransaction((draft) => {
      draft.customBooks[rawId] = sanitized;
      addAuditLog(
        draft,
        existing ? 'CUSTOM_HTML_MOCK_APPENDED' : 'CUSTOM_HTML_MOCK_IMPORTED',
        req.adminUser?.email || 'admin',
        `${CUSTOM_BOOK_PREFIX}${rawId}`,
        `Imported HTML mock "${sanitized.name}" (${parsedCount > 0 ? `${parsedCount} MCQs extracted` : 'Standalone HTML runner'})`
      );
    });

    portalCache.delete(`book_${CUSTOM_BOOK_PREFIX}${rawId}`);
    broadcastVisitorEvent('books_updated', { bookId: `${CUSTOM_BOOK_PREFIX}${rawId}`, updatedAt: sanitized.updatedAt });
    res.json({
      ok: true,
      mode: parsedCount > 0 ? 'parsed_mcq' : 'standalone_html',
      parsedCount,
      book: toPublicAdminCustomBook(sanitized),
    });
  });

  app.post('/api/admin/books', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const check = assertAllowedKeys(req.body, [
      'id',
      'name',
      'subject',
      'description',
      'coverImageUrl',
      'durationMinutes',
      'marksPerQuestion',
      'negativeMark',
      'enabled',
      'chapters',
      'questions',
    ]);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const rawId = sanitizeId(check.obj.id || `book_${crypto.randomBytes(4).toString('hex')}`, 64);
    if (!rawId) {
      res.status(400).json({ error: 'Valid book id is required' });
      return;
    }
    const existing = storeState.customBooks[rawId];
    const sanitized = sanitizeCustomBookFromUnknown(rawId, {
      ...check.obj,
      ...(existing?.customHtmlContent ? { customHtmlContent: existing.customHtmlContent } : {}),
      createdAt: existing?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    if (!sanitized) {
      res.status(400).json({ error: 'Book name is required.' });
      return;
    }

    await withTransaction((draft) => {
      draft.customBooks[rawId] = sanitized;
      addAuditLog(
        draft,
        existing ? 'CUSTOM_BOOK_UPDATED' : 'CUSTOM_BOOK_CREATED',
        req.adminUser?.email || 'admin',
        `${CUSTOM_BOOK_PREFIX}${rawId}`,
        `${existing ? 'Updated' : 'Created'} custom book "${sanitized.name}" (${sanitized.questions.length} Qs)`
      );
    });

    portalCache.delete(`book_${CUSTOM_BOOK_PREFIX}${rawId}`);
    broadcastVisitorEvent('books_updated', { bookId: `${CUSTOM_BOOK_PREFIX}${rawId}`, updatedAt: sanitized.updatedAt });
    res.json({ ok: true, book: toPublicAdminCustomBook(sanitized) });
  });

  app.delete('/api/admin/books/:bookId', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const rawParam = sanitizeId(req.params.bookId, 64);
    if (!rawParam) {
      res.status(400).json({ error: 'Invalid bookId' });
      return;
    }
    const rawId = rawParam.startsWith(CUSTOM_BOOK_PREFIX)
      ? rawParam.slice(CUSTOM_BOOK_PREFIX.length)
      : rawParam;

    const deleted = await withTransaction((draft) => {
      const existing = draft.customBooks[rawId];
      if (!existing) return false;
      delete draft.customBooks[rawId];
      addAuditLog(
        draft,
        'CUSTOM_BOOK_DELETED',
        req.adminUser?.email || 'admin',
        `${CUSTOM_BOOK_PREFIX}${rawId}`,
        `Deleted custom book "${existing.name}"`
      );
      return true;
    });

    if (!deleted) {
      res.status(404).json({ error: 'Custom book not found' });
      return;
    }

    portalCache.delete(`book_${CUSTOM_BOOK_PREFIX}${rawId}`);
    broadcastVisitorEvent('books_updated', { bookId: `${CUSTOM_BOOK_PREFIX}${rawId}`, deleted: true });
    res.json({ ok: true });
  });

  app.post('/api/admin/devices/block', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const check = assertAllowedKeys(req.body, ['deviceId', 'reason']);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const deviceId = sanitizeId(check.obj.deviceId);
    if (!deviceId) {
      res.status(400).json({ error: 'Valid deviceId is required' });
      return;
    }
    const reason =
      typeof check.obj.reason === 'string' && check.obj.reason.trim()
        ? check.obj.reason.trim().slice(0, 240)
        : 'Blocked by administrator.';

    const record = await withTransaction((draft) => {
      const nowIso = new Date().toISOString();
      const rec: BlockedDeviceRecord = {
        deviceId,
        reason,
        blockedAt: nowIso,
        blockedBy: req.adminUser?.email || 'admin',
      };
      draft.blockedDevices[deviceId] = rec;
      for (const act of draft.activations) {
        if (act.deviceId === deviceId && act.status === 'active') {
          act.status = 'revoked';
          act.updatedAt = nowIso;
        }
      }
      addAuditLog(draft, 'DEVICE_BLOCKED', req.adminUser?.email || 'admin', deviceId, `Blocked ${deviceId}: ${reason}`);
      return rec;
    });

    broadcastVisitorEvent('device_updated', { action: 'blocked', deviceId, reason }, deviceId);
    res.json({ ok: true, blockedDevice: record });
  });

  app.post('/api/admin/devices/unblock', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const check = assertAllowedKeys(req.body, ['deviceId']);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const deviceId = sanitizeId(check.obj.deviceId);
    if (!deviceId) {
      res.status(400).json({ error: 'Valid deviceId is required' });
      return;
    }

    await withTransaction((draft) => {
      if (draft.blockedDevices[deviceId]) {
        delete draft.blockedDevices[deviceId];
      }
      addAuditLog(draft, 'DEVICE_UNBLOCKED', req.adminUser?.email || 'admin', deviceId, `Unblocked device ${deviceId}`);
    });

    broadcastVisitorEvent('device_updated', { action: 'unblocked', deviceId }, deviceId);
    res.json({ ok: true });
  });

  app.get('/api/admin/team', adminLimiter, verifyAppCheckMiddleware, requireAdmin, (_req, res) => {
    res.json({
      ok: true,
      bootstrapEmails: Array.from(BOOTSTRAP_ADMIN_EMAILS),
      members: Object.values(storeState.adminMembers),
    });
  });

  app.post('/api/admin/team', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const check = assertAllowedKeys(req.body, ['email', 'uid', 'role']);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const email = typeof check.obj.email === 'string' ? check.obj.email.trim().toLowerCase().slice(0, 140) : '';
    const rawUid = typeof check.obj.uid === 'string' ? sanitizeId(check.obj.uid.trim(), 128) : '';
    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Valid email address is required' });
      return;
    }
    const uid = rawUid || `email_${crypto.createHash('sha256').update(email).digest('hex').slice(0, 20)}`;
    const role: 'admin' | 'super_admin' = check.obj.role === 'super_admin' ? 'super_admin' : 'admin';

    const member = await withTransaction((draft) => {
      const rec: AdminMemberRecord = {
        uid,
        email,
        role,
        createdAt: new Date().toISOString(),
      };
      draft.adminMembers[uid] = rec;
      addAuditLog(draft, 'TEAM_MEMBER_ADDED', req.adminUser?.email || 'admin', email, `Added co-admin ${email} (${role})`);
      return rec;
    });

    res.json({ ok: true, member });
  });

  app.delete('/api/admin/team/:uid', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const uid = sanitizeId(req.params.uid, 128);
    if (!uid) {
      res.status(400).json({ error: 'Invalid member UID' });
      return;
    }
    const existing = storeState.adminMembers[uid];
    if (!existing) {
      res.status(404).json({ error: 'Admin member not found' });
      return;
    }
    if (BOOTSTRAP_ADMIN_EMAILS.has(existing.email.toLowerCase())) {
      res.status(403).json({ error: 'Bootstrap owner email cannot be removed.' });
      return;
    }

    await withTransaction((draft) => {
      delete draft.adminMembers[uid];
      addAuditLog(
        draft,
        'TEAM_MEMBER_REMOVED',
        req.adminUser?.email || 'admin',
        existing.email,
        `Removed co-admin ${existing.email}`
      );
    });

    res.json({ ok: true });
  });

  function collectReferencedMediaIds(store: ServerStore): Map<string, string> {
    const map = new Map<string, string>();
    const recordUrl = (rawUrl: unknown, kind: string) => {
      if (typeof rawUrl !== 'string') return;
      const m = /^\/api\/media\/([a-zA-Z0-9_-]{1,128})$/.exec(rawUrl.trim());
      if (m?.[1] && !map.has(m[1])) {
        map.set(m[1], kind);
      }
    };
    const s = store.siteSettings;
    recordUrl(s.logoUrl, 'logo');
    recordUrl(s.loadingLogoUrl, 'loading_logo');
    recordUrl(s.activationPhotoUrl, 'activation_photo');
    recordUrl(s.ownerPhotoUrl, 'owner_photo');
    recordUrl(s.announcementImageUrl, 'announcement');
    recordUrl(s.homeBannerUrl, 'banner');
    if (Array.isArray(s.homeBanners)) {
      for (const slide of s.homeBanners) {
        recordUrl(slide?.imageUrl, 'banner');
      }
    }
    for (const book of Object.values(store.customBooks)) {
      recordUrl(book?.coverImageUrl, 'asset');
    }
    if (fs.existsSync(UPLOADS_DIR)) {
      try {
        for (const fileName of fs.readdirSync(UPLOADS_DIR)) {
          const m = /^([a-zA-Z0-9_-]{1,128})\.(png|jpg|jpeg|webp|gif)$/i.exec(fileName);
          if (m?.[1] && !map.has(m[1])) {
            const guessedKind = m[1].startsWith('logo_')
              ? 'logo'
              : m[1].startsWith('loading_logo_')
                ? 'loading_logo'
                : m[1].startsWith('activation_photo_')
                  ? 'activation_photo'
                  : m[1].startsWith('owner_photo_')
                    ? 'owner_photo'
                    : m[1].startsWith('banner_')
                      ? 'banner'
                      : m[1].startsWith('announcement_')
                        ? 'announcement'
                        : 'asset';
            map.set(m[1], guessedKind);
          }
        }
      } catch {
        // ignore read error
      }
    }
    return map;
  }

  function guessMimeFromExt(ext: string): 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | null {
    const e = ext.toLowerCase();
    if (e === 'png') return 'image/png';
    if (e === 'jpg' || e === 'jpeg') return 'image/jpeg';
    if (e === 'webp') return 'image/webp';
    if (e === 'gif') return 'image/gif';
    return null;
  }

  app.get('/api/admin/backup', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    const scope = req.query.scope === 'photos_arolinks' ? 'photos_arolinks' : 'full';
    const isPhotosAroLinksOnly = scope === 'photos_arolinks';
    const includeSecrets = isPhotosAroLinksOnly ? true : req.query.includeSecrets !== '0';
    const includeMedia = isPhotosAroLinksOnly ? true : req.query.includeMedia !== '0';

    const mediaAssets: Record<string, { assetId: string; kind: string; mimeType: string; dataBase64: string }> = {};
    if (includeMedia) {
      const refs = collectReferencedMediaIds(storeState);
      const resolvedUploads = path.resolve(UPLOADS_DIR);
      for (const [assetId, kind] of refs.entries()) {
        if (Object.keys(mediaAssets).length >= 50) break;
        const cached = mediaMemoryCache.get(assetId);
        if (cached?.buf?.length) {
          const b64 = cached.buf.toString('base64');
          if (b64.length <= 480_000) {
            mediaAssets[assetId] = { assetId, kind, mimeType: cached.mimeType, dataBase64: b64 };
            continue;
          }
        }
        let loadedFromDisk = false;
        if (fs.existsSync(resolvedUploads)) {
          for (const ext of ['png', 'jpg', 'jpeg', 'webp', 'gif']) {
            const fp = path.resolve(resolvedUploads, `${assetId}.${ext}`);
            if (!fp.startsWith(resolvedUploads + path.sep) || !fs.existsSync(fp)) continue;
            try {
              const buf = fs.readFileSync(fp);
              const mimeType = guessMimeFromExt(ext);
              const b64 = buf.toString('base64');
              if (mimeType && b64.length >= 10 && b64.length <= 480_000) {
                mediaAssets[assetId] = { assetId, kind, mimeType, dataBase64: b64 };
                loadedFromDisk = true;
                break;
              }
            } catch {
              // continue
            }
          }
        }
        if (loadedFromDisk) continue;
        const docFields = await fetchPublicFirestoreDoc('publicAssets', assetId).catch(() => null);
        if (docFields) {
          const mimeType = typeof docFields.mimeType === 'string' ? docFields.mimeType : '';
          const dataBase64 = typeof docFields.dataBase64 === 'string' ? docFields.dataBase64 : '';
          const docKind = typeof docFields.kind === 'string' ? docFields.kind : kind;
          if (mimeToExt(mimeType) && dataBase64.length >= 10 && dataBase64.length <= 480_000) {
            mediaAssets[assetId] = { assetId, kind: docKind, mimeType, dataBase64 };
          }
        }
      }
    }

    // Collect voice audio files from disk (referenced by announcements & background voices) + Firestore fallback
    const audioAssets: Record<string, { audioId: string; ext: string; mimeType: string; dataBase64: string; sizeBytes: number }> = {};
    if (includeMedia && !isPhotosAroLinksOnly) {
      const resolvedAudioDir = path.resolve(AUDIO_DIR);
      const audioIdSet = new Set<string>();
      const addAudioUrl = (u?: string) => {
        if (!u || !u.startsWith('/api/audio/')) return;
        const id = sanitizeId(u.slice('/api/audio/'.length).split('?')[0], 128);
        if (id) audioIdSet.add(id);
      };
      addAudioUrl(storeState.voiceSettings?.loadingVoice?.audioUrl);
      addAudioUrl(storeState.voiceSettings?.keyVerifyVoice?.audioUrl);
      for (const ann of Array.isArray(storeState.announcements) ? storeState.announcements : []) {
        addAudioUrl(ann.audioUrl);
      }
      if (fs.existsSync(resolvedAudioDir)) {
        try {
          for (const entry of fs.readdirSync(resolvedAudioDir)) {
            const m = /^([a-zA-Z0-9_-]+)\.(mp3|wav|ogg|webm|m4a)$/.exec(entry);
            if (m && m[1]) audioIdSet.add(m[1]);
          }
        } catch {
          // ignore
        }
      }
      for (const audioId of audioIdSet) {
        if (Object.keys(audioAssets).length >= 25) break;
        let loaded = false;
        if (fs.existsSync(resolvedAudioDir)) {
          for (const ext of ['mp3', 'wav', 'ogg', 'webm', 'm4a']) {
            const fp = path.resolve(resolvedAudioDir, `${audioId}.${ext}`);
            if (!fp.startsWith(resolvedAudioDir + path.sep) || !fs.existsSync(fp)) continue;
            try {
              const buf = fs.readFileSync(fp);
              if (buf.length > 0 && buf.length <= 8 * 1024 * 1024 && verifyAudioMagicBytes(buf, ext)) {
                audioAssets[audioId] = {
                  audioId,
                  ext,
                  mimeType: audioMimeForExt(ext),
                  dataBase64: buf.toString('base64'),
                  sizeBytes: buf.length,
                };
                loaded = true;
                break;
              }
            } catch {
              // continue
            }
          }
        }
        if (loaded || !firebaseProjectId) continue;
        const meta = await fetchPublicFirestoreDoc('publicAudio', audioId).catch(() => null);
        if (meta) {
          const metaExt = typeof meta.ext === 'string' ? meta.ext.trim().toLowerCase() : '';
          const totalChunks = typeof meta.totalChunks === 'number' ? Math.floor(meta.totalChunks) : 0;
          if (['mp3', 'wav', 'ogg', 'webm', 'm4a'].includes(metaExt) && totalChunks >= 1 && totalChunks <= 20) {
            const parts: string[] = [];
            let ok = true;
            for (let i = 0; i < totalChunks; i++) {
              const ch = await fetchPublicFirestoreDoc(`publicAudio/${audioId}/chunks`, String(i), true).catch(() => null);
              const b64 = typeof ch?.dataBase64 === 'string' ? ch.dataBase64 : '';
              if (!b64) {
                ok = false;
                break;
              }
              parts.push(b64);
            }
            if (ok && parts.length === totalChunks) {
              const joined = parts.join('');
              const buf = Buffer.from(joined, 'base64');
              if (buf.length > 0 && buf.length <= 8 * 1024 * 1024 && verifyAudioMagicBytes(buf, metaExt)) {
                audioAssets[audioId] = {
                  audioId,
                  ext: metaExt,
                  mimeType: audioMimeForExt(metaExt),
                  dataBase64: joined,
                  sizeBytes: buf.length,
                };
              }
            }
          }
        }
      }
    }

    const s = storeState.siteSettings;
    const photoSlots = {
      logoUrl: s.logoUrl || '',
      loadingLogoUrl: s.loadingLogoUrl || '',
      activationPhotoUrl: s.activationPhotoUrl || '',
      ownerPhotoUrl: s.ownerPhotoUrl || '',
      announcementImageUrl: s.announcementImageUrl || '',
      homeBannerUrl: s.homeBannerUrl || '',
      homeBanners: Array.isArray(s.homeBanners) ? s.homeBanners.slice(0, 7) : [],
    };
    const photoSlotsCount = [
      photoSlots.logoUrl,
      photoSlots.loadingLogoUrl,
      photoSlots.activationPhotoUrl,
      photoSlots.ownerPhotoUrl,
      photoSlots.announcementImageUrl,
    ].filter(Boolean).length + photoSlots.homeBanners.length;
    const announcementsList = Array.isArray(storeState.announcements) ? storeState.announcements : [];
    const voiceSettingsObj = storeState.voiceSettings || defaultVoiceSettings();

    const backupPayload = isPhotosAroLinksOnly
      ? {
          schemaVersion: 3,
          scope: 'photos_arolinks',
          arolinksConfig: {
            apiUrl: storeState.arolinksConfig.apiUrl || '',
            apiToken: storeState.arolinksConfig.apiToken || '',
          },
          arolinksLinks: storeState.arolinksLinks,
          photoSlots,
          mediaAssets,
        }
      : {
          schemaVersion: 3,
          scope: 'full',
          siteSettings: storeState.siteSettings,
          keySettings: storeState.keySettings,
          ...(includeSecrets
            ? {
                arolinksConfig: {
                  apiUrl: storeState.arolinksConfig.apiUrl || '',
                  apiToken: storeState.arolinksConfig.apiToken || '',
                },
              }
            : {}),
          arolinksLinks: storeState.arolinksLinks,
          securityShield: storeState.securityShield,
          liveBroadcast: storeState.liveBroadcast,
          accessKeys: storeState.accessKeys,
          activations: storeState.activations,
          customBooks: storeState.customBooks,
          blockedDevices: storeState.blockedDevices,
          adminMembers: storeState.adminMembers,
          announcements: announcementsList,
          voiceSettings: voiceSettingsObj,
          trafficStats: storeState.trafficStats || defaultTrafficStats(),
          leaderboardProfiles: storeState.leaderboardProfiles || {},
          leaderboardAttempts: (storeState.leaderboardAttempts || []).slice(0, 400),
          mediaAssets,
          audioAssets,
        };

    res.json({
      ok: true,
      schemaVersion: 3,
      scope,
      exportedAt: new Date().toISOString(),
      includesSecrets: includeSecrets,
      counts: {
        mediaAssets: Object.keys(mediaAssets).length,
        audioAssets: Object.keys(audioAssets).length,
        announcements: isPhotosAroLinksOnly ? 0 : announcementsList.length,
        hasVoiceSettings: !isPhotosAroLinksOnly,
        hasTrafficStats: !isPhotosAroLinksOnly && Boolean(storeState.trafficStats),
        photoSlots: photoSlotsCount,
        customBooks: isPhotosAroLinksOnly ? 0 : Object.keys(storeState.customBooks).length,
        accessKeys: isPhotosAroLinksOnly ? 0 : Object.keys(storeState.accessKeys).length,
        activations: isPhotosAroLinksOnly ? 0 : storeState.activations.length,
        arolinksLinks: storeState.arolinksLinks.length,
        blockedDevices: isPhotosAroLinksOnly ? 0 : Object.keys(storeState.blockedDevices).length,
        adminMembers: isPhotosAroLinksOnly ? 0 : Object.keys(storeState.adminMembers).length,
        hasApiUrl: Boolean(includeSecrets && storeState.arolinksConfig.apiUrl),
        hasApiToken: Boolean(includeSecrets && storeState.arolinksConfig.apiToken),
      },
      backup: backupPayload,
    });
  });

  app.post('/api/admin/restore', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const raw = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
    const backup = raw && raw.backup && typeof raw.backup === 'object' ? (raw.backup as Record<string, unknown>) : raw;
    if (!backup || typeof backup !== 'object') {
      res.status(400).json({ error: 'Valid JSON backup payload is required.' });
      return;
    }

    const isPhotosAroLinksOnly = backup.scope === 'photos_arolinks' || raw?.scope === 'photos_arolinks';
    let restoredMediaCount = 0;
    const restoredMediaAssets: Array<{ assetId: string; kind: string; mimeType: string; dataBase64: string }> = [];
    if (backup.mediaAssets && typeof backup.mediaAssets === 'object' && !Array.isArray(backup.mediaAssets)) {
      if (!fs.existsSync(UPLOADS_DIR)) {
        fs.mkdirSync(UPLOADS_DIR, { recursive: true, mode: 0o700 });
      }
      const resolvedUploads = path.resolve(UPLOADS_DIR);
      const entries = Object.entries(backup.mediaAssets as Record<string, unknown>).slice(0, 50);
      for (const [rawKey, itemVal] of entries) {
        if (!itemVal || typeof itemVal !== 'object' || Array.isArray(itemVal)) continue;
        const item = itemVal as Record<string, unknown>;
        const assetId = sanitizeId(item.assetId || rawKey, 128);
        const mimeType = typeof item.mimeType === 'string' ? item.mimeType.trim().toLowerCase() : '';
        const dataBase64 = typeof item.dataBase64 === 'string' ? item.dataBase64.trim() : '';
        const rawKind = typeof item.kind === 'string' ? item.kind.trim() : 'asset';
        const kind = ['logo', 'loading_logo', 'activation_photo', 'owner_photo', 'banner', 'announcement', 'asset'].includes(rawKind)
          ? rawKind
          : 'asset';
        const ext = mimeToExt(mimeType);
        if (!assetId || !ext || dataBase64.length < 10 || dataBase64.length > 480_000) continue;
        const buf = Buffer.from(dataBase64, 'base64');
        if (!buf.length || !verifyImageMagicBytes(buf, ext)) continue;

        const filePath = path.resolve(resolvedUploads, `${assetId}.${ext}`);
        if (!filePath.startsWith(resolvedUploads + path.sep)) continue;
        try {
          fs.writeFileSync(filePath, buf, { mode: 0o600 });
          mediaMemoryCache.set(assetId, {
            mimeType,
            buf,
            expiresAt: Date.now() + 30 * 60_000,
          });
          restoredMediaCount += 1;
          restoredMediaAssets.push({ assetId, kind, mimeType, dataBase64 });
        } catch {
          // continue restoring remaining assets
        }
      }
    }

    let restoredAudioCount = 0;
    const restoredAudioAssets: Array<{ audioId: string; ext: string; mimeType: string; dataBase64: string; sizeBytes: number }> = [];
    if (!isPhotosAroLinksOnly && backup.audioAssets && typeof backup.audioAssets === 'object' && !Array.isArray(backup.audioAssets)) {
      if (!fs.existsSync(AUDIO_DIR)) {
        fs.mkdirSync(AUDIO_DIR, { recursive: true, mode: 0o700 });
      }
      const resolvedAudioDir = path.resolve(AUDIO_DIR);
      const audioEntries = Object.entries(backup.audioAssets as Record<string, unknown>).slice(0, 25);
      for (const [rawKey, itemVal] of audioEntries) {
        if (!itemVal || typeof itemVal !== 'object' || Array.isArray(itemVal)) continue;
        const item = itemVal as Record<string, unknown>;
        const audioId = sanitizeId(item.audioId || rawKey, 128);
        const ext = typeof item.ext === 'string' ? item.ext.trim().toLowerCase() : '';
        const dataBase64 = typeof item.dataBase64 === 'string' ? item.dataBase64.trim() : '';
        if (!audioId || !['mp3', 'wav', 'ogg', 'webm', 'm4a'].includes(ext) || dataBase64.length < 24) continue;
        const buf = Buffer.from(dataBase64, 'base64');
        if (!buf.length || buf.length > 8 * 1024 * 1024 || !verifyAudioMagicBytes(buf, ext)) continue;
        const filePath = path.resolve(resolvedAudioDir, `${audioId}.${ext}`);
        if (!filePath.startsWith(resolvedAudioDir + path.sep)) continue;
        try {
          fs.writeFileSync(filePath, buf, { mode: 0o600 });
          const mimeType = audioMimeForExt(ext);
          restoredAudioCount += 1;
          restoredAudioAssets.push({ audioId, ext, mimeType, dataBase64, sizeBytes: buf.length });
        } catch {
          // continue restoring remaining audio files
        }
      }
    }

    let restoredBooksCount = 0;
    let restoredAnnouncementsCount = 0;
    let restoredVoiceSettingsFlag = false;
    let restoredTrafficStatsFlag = false;
    await withTransaction((draft) => {
      if (backup.photoSlots && typeof backup.photoSlots === 'object' && !Array.isArray(backup.photoSlots)) {
        const ps = backup.photoSlots as Record<string, unknown>;
        const safeSlot = (val: unknown, fallback: string) =>
          typeof val === 'string' && (!val.trim() || /^(\/[a-zA-Z0-9_.\-/]+|https?:\/\/[^\s]+)$/.test(val.trim()))
            ? val.trim().slice(0, 500)
            : fallback;
        draft.siteSettings = {
          ...draft.siteSettings,
          logoUrl: safeSlot(ps.logoUrl, draft.siteSettings.logoUrl) || draft.siteSettings.logoUrl,
          loadingLogoUrl: safeSlot(ps.loadingLogoUrl, draft.siteSettings.loadingLogoUrl),
          activationPhotoUrl: safeSlot(ps.activationPhotoUrl, draft.siteSettings.activationPhotoUrl),
          ownerPhotoUrl: safeSlot(ps.ownerPhotoUrl, draft.siteSettings.ownerPhotoUrl),
          announcementImageUrl: safeSlot(ps.announcementImageUrl, draft.siteSettings.announcementImageUrl),
          homeBannerUrl: safeSlot(ps.homeBannerUrl, draft.siteSettings.homeBannerUrl),
          ...(Array.isArray(ps.homeBanners)
            ? {
                homeBanners: ps.homeBanners
                  .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
                  .slice(0, 7)
                  .map((b, idx) => ({
                    id: sanitizeId(b.id) || `banner_${idx + 1}`,
                    imageUrl: safeSlot(b.imageUrl, ''),
                    title: typeof b.title === 'string' ? b.title.slice(0, 140) : '',
                    subtitle: typeof b.subtitle === 'string' ? b.subtitle.slice(0, 200) : '',
                    textStyle: (b.textStyle === 'red_white' || b.textStyle === 'orange' || b.textStyle === 'gold'
                      ? b.textStyle
                      : 'white') as 'white' | 'red_white' | 'orange' | 'gold',
                    textPosition: (b.textPosition === 'center' ? 'center' : 'bottom') as 'center' | 'bottom',
                    linkUrl: safeSlot(b.linkUrl, ''),
                  }))
                  .filter((b) => Boolean(b.imageUrl)),
              }
            : {}),
          updatedAt: new Date().toISOString(),
        };
      }
      if (!isPhotosAroLinksOnly && backup.siteSettings && typeof backup.siteSettings === 'object' && !Array.isArray(backup.siteSettings)) {
        draft.siteSettings = {
          ...draft.siteSettings,
          ...(backup.siteSettings as Partial<SiteConfig>),
          updatedAt: new Date().toISOString(),
        };
      }
      if (!isPhotosAroLinksOnly && backup.keySettings && typeof backup.keySettings === 'object' && !Array.isArray(backup.keySettings)) {
        draft.keySettings = {
          ...draft.keySettings,
          ...(backup.keySettings as Partial<KeyConfig>),
        };
      }
      if (backup.arolinksConfig && typeof backup.arolinksConfig === 'object' && !Array.isArray(backup.arolinksConfig)) {
        const cfg = backup.arolinksConfig as Record<string, unknown>;
        const nextUrl = typeof cfg.apiUrl === 'string' && (!cfg.apiUrl.trim() || isSafeExternalUrl(cfg.apiUrl.trim(), false))
          ? cfg.apiUrl.trim().slice(0, 500)
          : draft.arolinksConfig.apiUrl;
        const nextToken = typeof cfg.apiToken === 'string' ? cfg.apiToken.trim().slice(0, 500) : '';
        draft.arolinksConfig = {
          apiUrl: nextUrl,
          apiToken: nextToken || draft.arolinksConfig.apiToken,
          ...(nextToken && HAS_PERSISTENT_SIGNING_SECRET
            ? { apiTokenEncrypted: encryptSecret(nextToken) }
            : {}),
        };
      }
      if (Array.isArray(backup.arolinksLinks)) {
        draft.arolinksLinks = backup.arolinksLinks
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .slice(0, 50)
          .map((item, idx) => ({
            id: sanitizeId(item.id) || `link_${idx + 1}`,
            label: typeof item.label === 'string' ? item.label.slice(0, 80) : `Gate ${idx + 1}`,
            destinationUrl:
              typeof item.destinationUrl === 'string' && isSafeExternalUrl(item.destinationUrl, false)
                ? item.destinationUrl.trim().slice(0, 500)
                : '',
            sequence: typeof item.sequence === 'number' ? item.sequence : idx + 1,
            enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
            customAlias: typeof item.customAlias === 'string' ? item.customAlias.slice(0, 80) : '',
            apiOptions: typeof item.apiOptions === 'string' ? item.apiOptions.slice(0, 300) : '',
          }));
      }
      if (!isPhotosAroLinksOnly && backup.securityShield && typeof backup.securityShield === 'object' && !Array.isArray(backup.securityShield)) {
        const sh = backup.securityShield as Record<string, unknown>;
        const siteKeyRaw = typeof sh.turnstileSiteKey === 'string' ? sh.turnstileSiteKey.trim().slice(0, 120) : draft.securityShield.turnstileSiteKey;
        draft.securityShield = {
          ...draft.securityShield,
          enabled: typeof sh.enabled === 'boolean' ? sh.enabled : draft.securityShield.enabled,
          wafEnabled: typeof sh.wafEnabled === 'boolean' ? sh.wafEnabled : draft.securityShield.wafEnabled,
          badBotBlockEnabled: typeof sh.badBotBlockEnabled === 'boolean' ? sh.badBotBlockEnabled : draft.securityShield.badBotBlockEnabled,
          allowSearchBots: typeof sh.allowSearchBots === 'boolean' ? sh.allowSearchBots : draft.securityShield.allowSearchBots,
          underAttackMode: typeof sh.underAttackMode === 'boolean' ? sh.underAttackMode : draft.securityShield.underAttackMode,
          rateLimitBurstPerMin:
            typeof sh.rateLimitBurstPerMin === 'number' && Number.isFinite(sh.rateLimitBurstPerMin)
              ? Math.max(20, Math.min(2000, Math.floor(sh.rateLimitBurstPerMin)))
              : draft.securityShield.rateLimitBurstPerMin,
          autoBanMinutes:
            typeof sh.autoBanMinutes === 'number' && Number.isFinite(sh.autoBanMinutes)
              ? Math.max(1, Math.min(1440, Math.floor(sh.autoBanMinutes)))
              : draft.securityShield.autoBanMinutes,
          turnstileEnabled: typeof sh.turnstileEnabled === 'boolean' ? sh.turnstileEnabled : draft.securityShield.turnstileEnabled,
          turnstileSiteKey: /^[a-zA-Z0-9_-]*$/.test(siteKeyRaw) ? siteKeyRaw : draft.securityShield.turnstileSiteKey,
          originLockEnabled: typeof sh.originLockEnabled === 'boolean' ? sh.originLockEnabled : draft.securityShield.originLockEnabled,
          antiProxyEnabled: typeof sh.antiProxyEnabled === 'boolean' ? sh.antiProxyEnabled : draft.securityShield.antiProxyEnabled,
          updatedAt: new Date().toISOString(),
        };
      }
      if (!isPhotosAroLinksOnly && backup.liveBroadcast && typeof backup.liveBroadcast === 'object' && !Array.isArray(backup.liveBroadcast)) {
        const lb = backup.liveBroadcast as Record<string, unknown>;
        draft.liveBroadcast = {
          message: typeof lb.message === 'string' ? lb.message.slice(0, 240) : '',
          style: lb.style === 'urgent' || lb.style === 'gold' ? lb.style : 'info',
          targetDeviceId: typeof lb.targetDeviceId === 'string' && lb.targetDeviceId ? lb.targetDeviceId.slice(0, 128) : '*',
          active: Boolean(lb.active),
          publishedAt: typeof lb.publishedAt === 'string' && lb.publishedAt ? lb.publishedAt : new Date().toISOString(),
        };
      }
      if (!isPhotosAroLinksOnly && backup.accessKeys && typeof backup.accessKeys === 'object' && !Array.isArray(backup.accessKeys)) {
        draft.accessKeys = {
          ...draft.accessKeys,
          ...(backup.accessKeys as Record<string, AccessKeyRecord>),
        };
      }
      if (!isPhotosAroLinksOnly && Array.isArray(backup.activations)) {
        draft.activations = backup.activations as KeyActivationRecord[];
      }
      if (!isPhotosAroLinksOnly && backup.customBooks && typeof backup.customBooks === 'object' && !Array.isArray(backup.customBooks)) {
        for (const [id, bookVal] of Object.entries(backup.customBooks as Record<string, unknown>)) {
          if (bookVal && typeof bookVal === 'object' && !Array.isArray(bookVal)) {
            const clean = sanitizeCustomBookFromUnknown(id, bookVal as Record<string, unknown>);
            if (clean) {
              draft.customBooks[clean.id] = clean;
              restoredBooksCount += 1;
            }
          }
        }
      }
      if (!isPhotosAroLinksOnly && backup.blockedDevices && typeof backup.blockedDevices === 'object' && !Array.isArray(backup.blockedDevices)) {
        draft.blockedDevices = {
          ...draft.blockedDevices,
          ...(backup.blockedDevices as Record<string, BlockedDeviceRecord>),
        };
      }
      if (!isPhotosAroLinksOnly && backup.adminMembers && typeof backup.adminMembers === 'object' && !Array.isArray(backup.adminMembers)) {
        draft.adminMembers = {
          ...draft.adminMembers,
          ...(backup.adminMembers as Record<string, AdminMemberRecord>),
        };
      }
      if (!isPhotosAroLinksOnly && backup.voiceSettings && typeof backup.voiceSettings === 'object' && !Array.isArray(backup.voiceSettings)) {
        const vs = backup.voiceSettings as Record<string, unknown>;
        const base = draft.voiceSettings || defaultVoiceSettings();
        draft.voiceSettings = {
          loadingVoice: sanitizeVoiceSlot(vs.loadingVoice, base.loadingVoice),
          keyVerifyVoice: sanitizeVoiceSlot(vs.keyVerifyVoice, base.keyVerifyVoice),
          updatedAt: new Date().toISOString(),
        };
        restoredVoiceSettingsFlag = true;
      }
      if (!isPhotosAroLinksOnly && Array.isArray(backup.announcements)) {
        const nowIso = new Date().toISOString();
        const existingMap = new Map<string, AnnouncementRecord>();
        for (const a of Array.isArray(draft.announcements) ? draft.announcements : []) {
          existingMap.set(a.id, a);
        }
        const safeAnnUrl = (v: unknown) =>
          typeof v === 'string' && v.trim() && isSafeStoredUrl(v.trim(), true) ? v.trim().slice(0, 500) : '';
        const cleanedList: AnnouncementRecord[] = [];
        for (const rawItem of backup.announcements.slice(0, 100)) {
          if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) continue;
          const item = rawItem as Record<string, unknown>;
          const id = sanitizeId(item.id, 80) || `ann_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
          const prev = existingMap.get(id);
          cleanedList.push({
            id,
            title: typeof item.title === 'string' ? item.title.slice(0, 140) : '',
            message: typeof item.message === 'string' ? item.message.slice(0, 2000) : '',
            priority: sanitizePriority(item.priority),
            blinkFast: Boolean(item.blinkFast),
            autoPopup: item.autoPopup !== false,
            dismissible: item.dismissible !== false,
            closeDelaySeconds:
              typeof item.closeDelaySeconds === 'number' && Number.isFinite(item.closeDelaySeconds)
                ? Math.max(0, Math.min(15, Math.floor(item.closeDelaySeconds)))
                : 0,
            imageUrl: safeAnnUrl(item.imageUrl),
            audioUrl: safeAnnUrl(item.audioUrl),
            audioMimeType: typeof item.audioMimeType === 'string' ? item.audioMimeType.slice(0, 60) : '',
            audioDurationSec:
              typeof item.audioDurationSec === 'number' && Number.isFinite(item.audioDurationSec)
                ? Math.max(0, Math.min(3600, Math.floor(item.audioDurationSec)))
                : 0,
            audioFileName: typeof item.audioFileName === 'string' ? item.audioFileName.slice(0, 120) : '',
            autoPlayAudio: item.autoPlayAudio !== false,
            ctaLabel: typeof item.ctaLabel === 'string' ? item.ctaLabel.slice(0, 60) : '',
            ctaUrl: safeAnnUrl(item.ctaUrl),
            active: item.active !== false,
            pinned: Boolean(item.pinned),
            expiresAt: typeof item.expiresAt === 'string' ? item.expiresAt.slice(0, 60) : '',
            likesCount: Math.max(
              0,
              Math.floor(Number(item.likesCount) || prev?.likesCount || 0)
            ),
            likedDeviceIds: Array.isArray(item.likedDeviceIds)
              ? item.likedDeviceIds.filter((s): s is string => typeof s === 'string').slice(-5000)
              : Array.isArray(prev?.likedDeviceIds)
                ? prev!.likedDeviceIds
                : [],
            viewsCount: Math.max(
              0,
              Math.floor(Number(item.viewsCount) || prev?.viewsCount || 0)
            ),
            audioPlaysCount: Math.max(
              0,
              Math.floor(Number(item.audioPlaysCount) || prev?.audioPlaysCount || 0)
            ),
            createdAt: typeof item.createdAt === 'string' && item.createdAt ? item.createdAt.slice(0, 60) : nowIso,
            updatedAt: nowIso,
            publishedAt: typeof item.publishedAt === 'string' && item.publishedAt ? item.publishedAt.slice(0, 60) : nowIso,
            createdBy: typeof item.createdBy === 'string' ? item.createdBy.slice(0, 120) : req.adminUser?.email || 'admin',
          });
        }
        draft.announcements = cleanedList;
        restoredAnnouncementsCount = cleanedList.length;
      }
      if (!isPhotosAroLinksOnly && backup.trafficStats && typeof backup.trafficStats === 'object' && !Array.isArray(backup.trafficStats)) {
        const ts = backup.trafficStats as Record<string, unknown>;
        const def = defaultTrafficStats();
        const cur = draft.trafficStats || def;
        const dbk = ts.deviceBreakdown && typeof ts.deviceBreakdown === 'object' ? (ts.deviceBreakdown as Record<string, unknown>) : {};
        draft.trafficStats = {
          totalVisits: Math.max(cur.totalVisits || 0, Math.floor(Number(ts.totalVisits) || 0)),
          totalUniqueVisitors: Math.max(cur.totalUniqueVisitors || 0, Math.floor(Number(ts.totalUniqueVisitors) || 0)),
          knownDeviceIds: Array.isArray(ts.knownDeviceIds)
            ? Array.from(new Set([...(cur.knownDeviceIds || []), ...ts.knownDeviceIds.filter((s): s is string => typeof s === 'string')])).slice(-5000)
            : cur.knownDeviceIds || [],
          todayDate:
            typeof ts.todayDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ts.todayDate)
              ? ts.todayDate
              : def.todayDate,
          todayUniqueDeviceIds: Array.isArray(ts.todayUniqueDeviceIds)
            ? ts.todayUniqueDeviceIds.filter((s): s is string => typeof s === 'string').slice(-5000)
            : cur.todayUniqueDeviceIds || [],
          hourlyToday: ts.hourlyToday && typeof ts.hourlyToday === 'object' ? (ts.hourlyToday as Record<string, number>) : cur.hourlyToday || {},
          dailyBuckets: ts.dailyBuckets && typeof ts.dailyBuckets === 'object' ? (ts.dailyBuckets as Record<string, TrafficDailyBucket>) : cur.dailyBuckets || {},
          peakOnline: Math.max(cur.peakOnline || 0, Math.floor(Number(ts.peakOnline) || 0)),
          peakOnlineAt: typeof ts.peakOnlineAt === 'string' ? ts.peakOnlineAt : cur.peakOnlineAt || '',
          deviceBreakdown: {
            mobile: Math.max(cur.deviceBreakdown?.mobile || 0, Math.floor(Number(dbk.mobile) || 0)),
            desktop: Math.max(cur.deviceBreakdown?.desktop || 0, Math.floor(Number(dbk.desktop) || 0)),
            tablet: Math.max(cur.deviceBreakdown?.tablet || 0, Math.floor(Number(dbk.tablet) || 0)),
          },
          browserBreakdown: ts.browserBreakdown && typeof ts.browserBreakdown === 'object' ? (ts.browserBreakdown as Record<string, number>) : cur.browserBreakdown || {},
          osBreakdown: ts.osBreakdown && typeof ts.osBreakdown === 'object' ? (ts.osBreakdown as Record<string, number>) : cur.osBreakdown || {},
          recentVisits: Array.isArray(ts.recentVisits) ? (ts.recentVisits as TrafficVisitLog[]).slice(0, 60) : cur.recentVisits || [],
        };
        restoredTrafficStatsFlag = true;
      }
      if (!isPhotosAroLinksOnly && backup.leaderboardProfiles && typeof backup.leaderboardProfiles === 'object' && !Array.isArray(backup.leaderboardProfiles)) {
        if (!draft.leaderboardProfiles) draft.leaderboardProfiles = {};
        for (const [k, v] of Object.entries(backup.leaderboardProfiles as Record<string, unknown>).slice(0, 5000)) {
          if (!v || typeof v !== 'object') continue;
          const rec = v as Partial<LeaderboardProfileRecord>;
          const pid = sanitizeId(rec.playerId || k, 128);
          const nm = sanitizeStudentName(rec.displayName);
          if (!pid || !nm) continue;
          draft.leaderboardProfiles[pid] = {
            playerId: pid,
            playerTag: typeof rec.playerTag === 'string' ? rec.playerTag.slice(0, 32) : `RKX-${pid.slice(-4).toUpperCase()}`,
            deviceIdHash: typeof rec.deviceIdHash === 'string' ? rec.deviceIdHash : '',
            displayName: nm,
            avatarColor: typeof rec.avatarColor === 'string' ? rec.avatarColor.slice(0, 24) : getAvatarColorForPlayer(pid),
            isPublic: rec.isPublic !== false,
            totalMocks: Math.max(0, Math.floor(Number(rec.totalMocks) || 0)),
            totalQuestions: Math.max(0, Math.floor(Number(rec.totalQuestions) || 0)),
            totalCorrect: Math.max(0, Math.floor(Number(rec.totalCorrect) || 0)),
            totalWrong: Math.max(0, Math.floor(Number(rec.totalWrong) || 0)),
            totalScore: Number.isFinite(Number(rec.totalScore)) ? Number(rec.totalScore) : 0,
            bestScore: Number.isFinite(Number(rec.bestScore)) ? Number(rec.bestScore) : 0,
            avgAccuracy: Math.max(0, Math.min(100, Math.round(Number(rec.avgAccuracy) || 0))),
            totalUsageSeconds: Math.max(0, Math.floor(Number(rec.totalUsageSeconds) || 0)),
            currentStreak: Math.max(0, Math.floor(Number(rec.currentStreak) || 0)),
            longestStreak: Math.max(0, Math.floor(Number(rec.longestStreak) || 0)),
            activeDays: Math.max(0, Math.floor(Number(rec.activeDays) || 0)),
            lastActiveDateIst: typeof rec.lastActiveDateIst === 'string' ? rec.lastActiveDateIst.slice(0, 16) : '',
            dailyBuckets: rec.dailyBuckets && typeof rec.dailyBuckets === 'object' && !Array.isArray(rec.dailyBuckets) ? rec.dailyBuckets : {},
            rankScore: Math.max(0, Math.round(Number(rec.rankScore) || 0)),
            lastActiveAt: typeof rec.lastActiveAt === 'string' ? rec.lastActiveAt : new Date().toISOString(),
            createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : new Date().toISOString(),
            updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString(),
          };
        }
      }
      if (!isPhotosAroLinksOnly && Array.isArray(backup.leaderboardAttempts)) {
        draft.leaderboardAttempts = (backup.leaderboardAttempts as LeaderboardAttemptRecord[])
          .filter((a) => Boolean(a && typeof a === 'object' && typeof a.id === 'string' && typeof a.playerId === 'string'))
          .slice(0, 400);
      }
      addAuditLog(
        draft,
        isPhotosAroLinksOnly ? 'PHOTOS_AROLINKS_RESTORED' : 'BACKUP_RESTORED',
        req.adminUser?.email || 'admin',
        'restore',
        isPhotosAroLinksOnly
          ? `Restored Photos + AroLinks pack (${restoredMediaCount} images, ${draft.arolinksLinks.length} AroLinks)`
          : `Restored full portal recovery kit (${restoredMediaCount} images, ${restoredAudioCount} audio, ${restoredAnnouncementsCount} announcements, ${restoredBooksCount} books, ${draft.arolinksLinks.length} AroLinks)`
      );
    });

    lastKeyFirestoreUpdatedMs = Date.now();
    lastFirestoreHydrateAt = Date.now();
    firestoreMissingDocCache.delete('siteSettings/main');
    firestoreMissingDocCache.delete('keySettings/main');
    firestoreMissingDocCache.delete('portalBroadcasts/latest');
    firestoreMissingDocCache.delete('voiceSettings/main');

    broadcastVisitorEvent('config_updated', {
      updatedAt: storeState.siteSettings.updatedAt,
      websiteOpen: storeState.siteSettings.websiteOpen,
      forceGlobalTheme: Boolean(storeState.siteSettings.forceGlobalTheme),
      siteSettings: storeState.siteSettings,
      keySettings: storeState.keySettings,
      securityShield: getPublicSecurityShieldSummary(),
    });
    broadcastVisitorEvent('books_updated', { restored: true });
    broadcastVisitorEvent('device_updated', { action: 'backup_restored' }, '*');
    if (storeState.liveBroadcast.message) {
      broadcastVisitorEvent('admin_broadcast', { ...storeState.liveBroadcast }, storeState.liveBroadcast.targetDeviceId || '*');
    }
    if (restoredVoiceSettingsFlag && storeState.voiceSettings) {
      broadcastVisitorEvent('voice_settings_updated', { voiceSettings: storeState.voiceSettings });
    }
    if (restoredAnnouncementsCount > 0) {
      broadcastVisitorEvent('announcement_updated', { restored: true });
    }

    res.json({
      ok: true,
      scope: isPhotosAroLinksOnly ? 'photos_arolinks' : 'full',
      restoredCounts: {
        mediaAssets: restoredMediaCount,
        audioAssets: restoredAudioCount,
        announcements: restoredAnnouncementsCount,
        hasVoiceSettings: restoredVoiceSettingsFlag,
        hasTrafficStats: restoredTrafficStatsFlag,
        customBooks: isPhotosAroLinksOnly ? 0 : restoredBooksCount,
        accessKeys: isPhotosAroLinksOnly ? 0 : Object.keys(storeState.accessKeys).length,
        activations: isPhotosAroLinksOnly ? 0 : storeState.activations.length,
        arolinksLinks: storeState.arolinksLinks.length,
        blockedDevices: isPhotosAroLinksOnly ? 0 : Object.keys(storeState.blockedDevices).length,
        hasApiUrl: Boolean(storeState.arolinksConfig.apiUrl),
        hasApiToken: Boolean(storeState.arolinksConfig.apiToken),
      },
      siteSettings: storeState.siteSettings,
      keySettings: storeState.keySettings,
      arolinksLinks: storeState.arolinksLinks,
      customBooks: isPhotosAroLinksOnly ? [] : Object.values(storeState.customBooks),
      blockedDevices: isPhotosAroLinksOnly ? [] : Object.values(storeState.blockedDevices),
      liveBroadcast: isPhotosAroLinksOnly ? null : storeState.liveBroadcast,
      announcements: isPhotosAroLinksOnly ? [] : (storeState.announcements || []).map((a) => toAdminAnnouncement(a)),
      voiceSettings: isPhotosAroLinksOnly ? null : storeState.voiceSettings || defaultVoiceSettings(),
      mediaAssets: restoredMediaAssets,
      audioAssets: restoredAudioAssets,
    });
  });

  app.post('/api/admin/arolinks/test-connection', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req, res) => {
    const integration = getAroLinksIntegrationStatus();
    if (!integration.arolinksApiConfigured) {
      res.status(424).json({
        ok: false,
        error: 'AroLinks API URL or Token is missing on this server instance. Save them in Admin Panel (or restore from Cloud Vault), and for zero-restart cold starts set AROLINKS_API_BASE_URL and AROLINKS_API_TOKEN in Environment Secrets.',
        integration,
      });
      return;
    }
    const baseUrl = getPublicBaseUrl(req);
    const result = await generateAroLinksShortUrl({
      destinationUrl: `${baseUrl}/verify-step?test=1`,
    });
    if (!result.ok) {
      res.status(502).json({ ok: false, error: result.error, integration });
      return;
    }
    res.json({ ok: true, testShortUrl: result.shortUrl, integration });
  });

  // -------------------------------------------------------------------------
  // Cloudflare Full Protection Shield Admin Endpoints
  // -------------------------------------------------------------------------
  app.get('/api/admin/shield', adminLimiter, verifyAppCheckMiddleware, requireAdmin, (_req, res) => {
    const bannedIps = getActiveShieldBannedIps();
    res.json({
      ok: true,
      config: storeState.securityShield,
      env: {
        cloudflareProxyEnabled: isCloudflareProxyTrusted(),
        originSecretConfigured: Boolean((process.env.CLOUDFLARE_ORIGIN_SECRET || '').trim()),
        turnstileSecretConfigured: Boolean((process.env.TURNSTILE_SECRET_KEY || '').trim()),
      },
      stats: {
        ...shieldStats,
        activeBannedIps: bannedIps.length,
      },
      bannedIps,
      recentEvents: shieldRecentEvents.slice(0, 40),
    });
  });

  app.post('/api/admin/shield', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const b = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
    const siteKeyRaw = typeof b.turnstileSiteKey === 'string' ? b.turnstileSiteKey.trim().slice(0, 120) : storeState.securityShield.turnstileSiteKey;
    const cleanSiteKey = /^[a-zA-Z0-9_-]*$/.test(siteKeyRaw) ? siteKeyRaw : storeState.securityShield.turnstileSiteKey;

    await withTransaction((draft) => {
      draft.securityShield = {
        enabled: typeof b.enabled === 'boolean' ? b.enabled : draft.securityShield.enabled,
        wafEnabled: typeof b.wafEnabled === 'boolean' ? b.wafEnabled : draft.securityShield.wafEnabled,
        badBotBlockEnabled:
          typeof b.badBotBlockEnabled === 'boolean' ? b.badBotBlockEnabled : draft.securityShield.badBotBlockEnabled,
        allowSearchBots:
          typeof b.allowSearchBots === 'boolean' ? b.allowSearchBots : draft.securityShield.allowSearchBots,
        underAttackMode:
          typeof b.underAttackMode === 'boolean' ? b.underAttackMode : draft.securityShield.underAttackMode,
        rateLimitBurstPerMin:
          typeof b.rateLimitBurstPerMin === 'number' && Number.isFinite(b.rateLimitBurstPerMin)
            ? Math.max(20, Math.min(2000, Math.floor(b.rateLimitBurstPerMin)))
            : draft.securityShield.rateLimitBurstPerMin,
        autoBanMinutes:
          typeof b.autoBanMinutes === 'number' && Number.isFinite(b.autoBanMinutes)
            ? Math.max(1, Math.min(1440, Math.floor(b.autoBanMinutes)))
            : draft.securityShield.autoBanMinutes,
        turnstileEnabled:
          typeof b.turnstileEnabled === 'boolean' ? b.turnstileEnabled : draft.securityShield.turnstileEnabled,
        turnstileSiteKey: cleanSiteKey,
        originLockEnabled:
          typeof b.originLockEnabled === 'boolean' ? b.originLockEnabled : draft.securityShield.originLockEnabled,
        antiProxyEnabled:
          typeof b.antiProxyEnabled === 'boolean' ? b.antiProxyEnabled : draft.securityShield.antiProxyEnabled,
        updatedAt: new Date().toISOString(),
      };
      addAuditLog(
        draft,
        'SHIELD_UPDATED',
        req.adminUser?.email || 'admin',
        'security_shield',
        `Shield=${draft.securityShield.enabled ? 'ON' : 'OFF'}, UnderAttack=${draft.securityShield.underAttackMode ? 'ON' : 'OFF'}, WAF=${draft.securityShield.wafEnabled ? 'ON' : 'OFF'}, Turnstile=${draft.securityShield.turnstileEnabled ? 'ON' : 'OFF'}`
      );
    });

    broadcastVisitorEvent('config_updated', {
      securityShield: getPublicSecurityShieldSummary(),
    });

    const bannedIps = getActiveShieldBannedIps();
    res.json({
      ok: true,
      config: storeState.securityShield,
      bannedIps,
      stats: {
        ...shieldStats,
        activeBannedIps: bannedIps.length,
      },
    });
  });

  app.post('/api/admin/shield/unban', adminLimiter, verifyAppCheckMiddleware, requireAdmin, (req, res) => {
    const clearAll = Boolean(req.body?.clearAll);
    const ip = typeof req.body?.ip === 'string' ? req.body.ip.trim() : '';
    if (clearAll) {
      shieldBannedIps.clear();
      shieldStrikeBuckets.clear();
      shieldBurstBuckets.clear();
    } else if (ip) {
      shieldBannedIps.delete(ip);
      shieldStrikeBuckets.delete(ip);
      shieldBurstBuckets.delete(ip);
    }
    const bannedIps = getActiveShieldBannedIps();
    res.json({ ok: true, bannedIps, activeBannedIps: bannedIps.length });
  });

  app.post('/api/admin/shield/reset-stats', adminLimiter, verifyAppCheckMiddleware, requireAdmin, (_req, res) => {
    shieldStats.totalRequestsInspected = 0;
    shieldStats.totalWafBlocked = 0;
    shieldStats.totalBotBlocked = 0;
    shieldStats.totalRateBlocked = 0;
    shieldStats.totalOriginBlocked = 0;
    shieldStats.totalProxyBlocked = 0;
    shieldStats.totalTurnstilePassed = 0;
    shieldStats.totalTurnstileFailed = 0;
    shieldRecentEvents.length = 0;
    res.json({ ok: true });
  });

  // -------------------------------------------------------------------------
  // Vite / Static Frontend Serving + Safe Error Handling
  // -------------------------------------------------------------------------

  app.get('/robots.txt', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    const blockedBots = [
      'GPTBot',
      'CCBot',
      'Bytespider',
      'ClaudeBot',
      'anthropic-ai',
      'PerplexityBot',
      'AhrefsBot',
      'SemrushBot',
      'MJ12bot',
      'DotBot',
      'HTTrack',
      'Scrapy',
      'PetalBot',
      'Amazonbot',
      'meta-externalagent',
      'Applebot-Extended',
      'Diffbot',
      'omgili',
      'DataForSeoBot',
    ];
    const botRules = blockedBots.map((bot) => `User-agent: ${bot}\nDisallow: /\n`).join('\n');
    res.send(
      `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /uploads/\nDisallow: /admin\nDisallow: /verify\nDisallow: /verify-step\n\n${botRules}`
    );
  });

  app.get('/ads.txt', publicApiLimiter, async (_req, res) => {
    await hydrateStoreFromPublicFirestore(false).catch(() => undefined);
    const client = sanitizeAdClientId(storeState.siteSettings.adsenseClientId, DEFAULT_AD_CLIENT_ID);
    const fallbackLine = client ? `google.com, ${client.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0` : '';
    const txt = (storeState.siteSettings.adsTxtContent || fallbackLine).trim();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(txt ? `${txt}\n` : '');
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);
    app.get('*', async (req, res, next) => {
      try {
        await hydrateStoreFromPublicFirestore(false).catch(() => undefined);
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const withAds = injectAdSenseIntoHead(transformed, storeState.siteSettings);
        const finalHtml = injectAntiProxyGuardIntoHtml(withAds, storeState.siteSettings.brandName, Array.from(allowedHostnames));
        res.status(200).set({ 'Content-Type': 'text/html' }).end(finalHtml);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath, { index: false }));
    app.get('*', async (_req, res, next) => {
      try {
        await hydrateStoreFromPublicFirestore(false).catch(() => undefined);
        const distIndex = path.join(distPath, 'index.html');
        const rawHtml = fs.readFileSync(distIndex, 'utf8');
        const withAds = injectAdSenseIntoHead(rawHtml, storeState.siteSettings);
        const finalHtml = injectAntiProxyGuardIntoHtml(withAds, storeState.siteSettings.brandName, Array.from(allowedHostnames));
        res.status(200).set({ 'Content-Type': 'text/html' }).end(finalHtml);
      } catch (err) {
        next(err);
      }
    });
  }

  // Generic Safe Error Handler (handles malformed JSON 400, payload limits 413, and unexpected 500 without leaking stacks/paths)
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const statusCandidate =
      err && typeof err === 'object' && 'status' in err && typeof (err as { status?: unknown }).status === 'number'
        ? (err as { status: number }).status
        : 500;
    const typeCandidate =
      err && typeof err === 'object' && 'type' in err && typeof (err as { type?: unknown }).type === 'string'
        ? (err as { type: string }).type
        : '';

    if (typeCandidate === 'entity.parse.failed' || statusCandidate === 400) {
      res.status(400).json({ error: 'Malformed JSON request payload.' });
      return;
    }
    if (typeCandidate === 'entity.too.large' || statusCandidate === 413) {
      res.status(413).json({ error: 'Request payload exceeds allowed size limit.' });
      return;
    }

    securityLog('ERROR', 'UNHANDLED_SERVER_ERROR', {
      path: req.path,
      method: req.method,
      status: statusCandidate,
    });
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error.' });
    }
  });

  return app;
}

async function startServer() {
  const app = await createApp();
  app.listen(PORT, '0.0.0.0', () => {
    securityLog('INFO', 'SERVER_STARTED', { port: PORT, prod: IS_PRODUCTION });
  });
}

if (process.env.RKX_SKIP_LISTEN !== 'true') {
  startServer().catch(() => {
    securityLog('ERROR', 'SERVER_START_FAILED', { message: 'Failed to start RaavanKingX server.' });
    process.exit(1);
  });
}
