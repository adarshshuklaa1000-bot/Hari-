import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import dotenv from 'dotenv';
import { getApp, getApps, initializeApp, type App as FirebaseAdminApp } from 'firebase-admin/app';
import { getAppCheck } from 'firebase-admin/app-check';
import { getAuth } from 'firebase-admin/auth';
import { createServer as createViteServer } from 'vite';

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
  updatedAt: string;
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
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_FILE = path.join(DATA_DIR, 'raavankingx-store.json');

const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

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
      announcementTitle: 'SSC & Railway 2026 Full Mock Series Live',
      announcementBody:
        'Complete chapter-wise PYQ compendiums, Black Book vocabulary decks, and timed CBT mock tests are unlocked after key activation.',
      announcementImageUrl: '',
      announcementBlink: false,
      announcementStyle: 'cyan',
      announcementPublishedAt: now,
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
      liveBannerEnabled: false,
      liveBannerText: '',
      liveBannerStyle: 'info',
      liveBannerUpdatedAt: '',
      hiddenBookIds: [],
      ownerName: 'RaavanKingX',
      ownerRole: 'Founder & Lead Developer',
      ownerBio: 'Building next-gen study compendiums and authentic CBT exam simulators for competitive aspirants.',
      ownerPhotoUrl: '',
      updatedAt: '1970-01-01T00:00:00.000Z',
    },
    keySettings: {
      arolinksEnabled: true,
      keyGenerationEnabled: true,
      keyVerificationRequired: true,
      botProtectionEnabled: true,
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
      const loadedToken = (decryptedToken || parsed.arolinksConfig?.apiToken || '').trim();
      return {
        siteSettings: { ...base.siteSettings, ...parsed.siteSettings },
        keySettings: { ...base.keySettings, ...parsed.keySettings },
        arolinksConfig: {
          apiUrl: (parsed.arolinksConfig?.apiUrl || '').trim(),
          apiToken: loadedToken,
          apiTokenEncrypted: parsed.arolinksConfig?.apiTokenEncrypted || '',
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
    return /^\/(api\/media|uploads|assets|src\/assets)\/[a-zA-Z0-9_./-]+$/.test(trimmed);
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

function getClientIp(req: Request): string {
  // Uses Express req.ip (derived securely from trust proxy=1) rather than spoofing-prone raw X-Forwarded-For[0]
  return (req.ip || req.socket?.remoteAddress || 'unknown').trim();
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
}

function getEffectiveAroLinksCredentials() {
  const envUrl = (process.env.AROLINKS_API_BASE_URL || '').trim();
  const envToken = (process.env.AROLINKS_API_TOKEN || '').trim();
  const apiUrl = envUrl || (storeState.arolinksConfig?.apiUrl || '').trim();
  const apiToken = envToken || (storeState.arolinksConfig?.apiToken || '').trim();
  return { apiUrl, apiToken };
}

function getAroLinksIntegrationStatus(): AroLinksIntegrationStatus {
  const { apiUrl, apiToken } = getEffectiveAroLinksCredentials();
  const callbackSecret = (process.env.AROLINKS_CALLBACK_SECRET || '').trim();

  const arolinksApiConfigured = Boolean(apiUrl && apiToken && isSafeExternalUrl(apiUrl, true));
  const callbackSecretConfigured = Boolean(callbackSecret);

  const missingCapabilities: string[] = [];
  if (!apiUrl) missingCapabilities.push('AroLinks API URL is not set in Admin Panel or environment');
  else if (!isSafeExternalUrl(apiUrl, true)) missingCapabilities.push('AroLinks API URL must be a valid public HTTPS URL');
  if (!apiToken) missingCapabilities.push('AroLinks API Token is not set in Admin Panel or environment');

  return {
    arolinksApiConfigured,
    callbackSecretConfigured,
    completionVerificationMode: callbackSecretConfigured ? 'hmac_callback' : 'signed_redirect_token',
    missingCapabilities,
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
  return {
    activated: true as const,
    blocked: false as const,
    activation: {
      accessType: latest.accessType,
      keyCode: latest.keyCode,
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
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (IS_PRODUCTION || req.secure || xfProto === 'https') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (frameAncestorsDirective === "'self'") {
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    }

    const scriptSrc = IS_PRODUCTION
      ? "'self' https://www.google.com https://www.gstatic.com https://apis.google.com"
      : "'self' 'unsafe-inline' https://www.google.com https://www.gstatic.com https://apis.google.com";

    const csp = [
      "default-src 'self'",
      `script-src ${scriptSrc}`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https:",
      "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebaseapp.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firebaseappcheck.googleapis.com https://content-firebaseappcheck.googleapis.com https://www.google.com",
      "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://www.google.com https://recaptcha.google.com",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      `frame-ancestors ${frameAncestorsDirective}`,
    ].join('; ');
    res.setHeader('Content-Security-Policy', csp);
    next();
  });

  // Prevent caching/indexing on verification return routes
  app.use('/verify-step', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
  });

  // Strict CORS, Privacy Cache-Control, Anti-Capture Fetch-Metadata & Unexpected HTTP Method Protection on /api/*
  app.use('/api', (req, res, next) => {
    const allowedMethods = new Set(['GET', 'POST', 'DELETE', 'OPTIONS']);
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

      // Block cross-site programmatic XHR/fetch scraping attempts via Fetch Metadata
      const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
      if (secFetchSite === 'cross-site') {
        securityLog('WARN', 'CROSS_SITE_FETCH_BLOCKED', { path: req.path, ip: getClientIp(req) });
        res.status(403).json({ error: 'Cross-site request blocked by privacy shield.' });
        return;
      }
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
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Device-Id, X-Firebase-AppCheck');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  // Scoped JSON body size limits: 15mb for custom/HTML mock imports & restore, 6mb for images, 64kb for others
  const uploadJsonParser = express.json({ limit: '6mb' });
  const contentJsonParser = express.json({ limit: '15mb' });
  const standardJsonParser = express.json({ limit: '64kb' });
  app.use((req, res, next) => {
    if (req.path === '/api/admin/upload-image') {
      uploadJsonParser(req, res, next);
    } else if (
      req.path === '/api/admin/books' ||
      req.path === '/api/admin/books/import-html' ||
      req.path === '/api/admin/restore'
    ) {
      contentJsonParser(req, res, next);
    } else {
      standardJsonParser(req, res, next);
    }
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

  async function fetchPublicFirestoreDoc(collectionPath: string, docId: string): Promise<Record<string, unknown> | null> {
    if (!firebaseProjectId) return null;
    const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/${collectionPath}/${encodeURIComponent(docId)}`;
    try {
      const r = await fetch(endpoint, {
        headers: { Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      });
      if (!r.ok) return null;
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
  async function hydrateStoreFromPublicFirestore(force = false): Promise<void> {
    if (!firebaseProjectId) return;
    const now = Date.now();
    if (!force && now - lastFirestoreHydrateAt < 4_000) return;
    lastFirestoreHydrateAt = now;

    const [fsSite, fsKey, fsCustomBooks, fsBroadcast] = await Promise.all([
      fetchPublicFirestoreDoc('siteSettings', 'main'),
      fetchPublicFirestoreDoc('keySettings', 'main'),
      listPublicFirestoreCollection('customBooks', 50),
      fetchPublicFirestoreDoc('portalBroadcasts', 'latest'),
    ]);

    if (!fsSite && !fsKey && fsCustomBooks.length === 0 && !fsBroadcast) return;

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
            updatedAt: typeof fsSite.updatedAt === 'string' ? fsSite.updatedAt : draft.siteSettings.updatedAt,
          };
        }
      }
      if (fsKey) {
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

  function formatUaShort(ua: string): string {
    const clean = (ua || '').trim();
    if (!clean) return 'Unknown Browser';
    let os = 'Desktop';
    if (/android/i.test(clean)) os = 'Android';
    else if (/iphone|ipad|ipod/i.test(clean)) os = 'iOS';
    else if (/windows/i.test(clean)) os = 'Windows';
    else if (/mac os x|macintosh/i.test(clean)) os = 'macOS';
    else if (/linux/i.test(clean)) os = 'Linux';

    let browser = 'Browser';
    if (/edg\//i.test(clean)) browser = 'Edge';
    else if (/opr\/|opera/i.test(clean)) browser = 'Opera';
    else if (/chrome|crios/i.test(clean)) browser = 'Chrome';
    else if (/firefox|fxios/i.test(clean)) browser = 'Firefox';
    else if (/safari/i.test(clean)) browser = 'Safari';
    return `${browser} · ${os}`;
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

  app.get('/api/public/events', (req, res) => {
    const rawDid = sanitizeId(req.query.deviceId) || `guest_${crypto.randomBytes(4).toString('hex')}`;
    const viewRaw = typeof req.query.view === 'string' ? req.query.view.trim().slice(0, 32) : 'portal';
    const clientId = `cli_${crypto.randomBytes(8).toString('hex')}`;
    const nowIso = new Date().toISOString();

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const client: LiveVisitorClient = {
      clientId,
      deviceId: rawDid,
      view: viewRaw || 'portal',
      userAgentShort: formatUaShort(req.get('user-agent') || ''),
      connectedAt: nowIso,
      lastSeenAt: nowIso,
      res,
    };
    liveVisitorClients.set(clientId, client);

    res.write(
      `event: connected\ndata: ${JSON.stringify({
        clientId,
        deviceId: rawDid,
        serverTime: nowIso,
        liveBroadcast: storeState.liveBroadcast,
      })}\n\n`
    );

    req.on('close', () => {
      liveVisitorClients.delete(clientId);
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
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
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
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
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

  const publicApiLimiter = createRateLimiter('public', 90, 60_000);
  const statusPollLimiter = createRateLimiter('status_poll', 180, 60_000);
  const sessionStartLimiter = createRateLimiter('session_start', 12, 10 * 60_000);
  const activateLimiter = createRateLimiter('activate', 20, 5 * 60_000);
  const adminLimiter = createRateLimiter('admin', 120, 60_000);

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
      customBooksCount: Object.values(storeState.customBooks).filter((b) => b.enabled).length,
    });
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
        error: 'AroLinks service is not configured on the server.',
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
  const GK_BOOK_PREFIX = 'gkcomp-';
  const SPIDY_BOOK_PREFIX = 'spidy-';
  const ANKIT_BOOK_PREFIX = 'ankit-';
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
      .replace(/\b(?:ankit\s*prep(?:\s*hub)?|ankitprep|silent\s*prep(?:aration)?(?:\s*hub)?|silentprep)\b/gi, '')
      .replace(/@ankit[a-z0-9_.-]*/gi, '')
      .replace(/\b(?:prepared|compiled|created|uploaded|made|curated|shared)?\s*(?:by|from)\s*@?ankit\b[^\n]*/gi, '')
      .replace(/\b123422\b\s*(?:Join\s*https?(?:t\.?me\S*)?[^\n]*)?/gi, '')
      .replace(/\bJoin\s+(?:https?:\/\/)?t\.?me\/?\S*[^\n]*/gi, '')
      .replace(/\bJoin\s+https?(?:\s|$)/gi, '')
      .replace(/(?:https?:\/\/)?(?:t\.me|telegram\.me)\/[a-zA-Z0-9_+/=-]+/gi, '')
      .replace(/\bSPH\b\s*[-·:|]?\s*/g, '');

    if (aggressiveTitleMode) {
      out = out
        .replace(/[-–|·:]\s*ankit\s*$/i, '')
        .replace(/\(\s*(?:by\s*)?ankit\s*\)/gi, '')
        .replace(/\bMOCK\s*TEST\s*FREE\b/gi, 'Mock Test');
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
    if (storeState.keySettings.keyVerificationRequired === false) {
      next();
      return;
    }
    if (!deviceId) {
      res.status(401).json({ error: 'Valid Device ID is required.' });
      return;
    }
    const status = getDeviceActivationStatus(storeState, deviceId);
    if (!status.activated) {
      res.status(403).json({ error: 'Device is not activated. Please activate an Access Key.' });
      return;
    }
    next();
  }

  async function loadUpstreamCatalogBooks(): Promise<Array<Record<string, unknown>>> {
    const cached = getCachedPortal<Array<Record<string, unknown>>>('upstream_books_list');
    if (cached) {
      return cached;
    }

    const [primaryRes, gkRes, spidyRes, ankitRes] = await Promise.allSettled([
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

    // Put Full Mock Series & Primary Books together cleanly
    const combined = [...primaryBooks, ...spidyBooks, ...ankitBooks, ...gkBooks];
    const coreSourcesOk = spidyBooks.length > 0 && ankitBooks.length > 0 && gkBooks.length > 0;
    if (combined.length > 0) {
      setCachedPortal('upstream_books_list', combined, coreSourcesOk ? 10 * 60_000 : 60_000);
    }
    return combined;
  }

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
      const combinedBooks = [...customBooks, ...upstreamBooks].filter((book) => {
        const bid = typeof book.id === 'string' ? book.id : '';
        return bid && !hiddenSet.has(bid);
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

  app.get('/api/portal/books/:bookId/html-mock', publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (req, res) => {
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

  app.get('/api/portal/books/:bookId/questions', publicApiLimiter, verifyAppCheckMiddleware, requireActivatedDevice, async (req, res) => {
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
    const check = assertAllowedKeys(req.body, ['apiUrl', 'apiToken']);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return;
    }
    const rawUrl = typeof check.obj.apiUrl === 'string' ? check.obj.apiUrl.trim() : '';
    const rawToken = typeof check.obj.apiToken === 'string' ? check.obj.apiToken.trim() : '';

    const urlCheck = await validateOutboundDestination(rawUrl);
    if (!rawUrl || !urlCheck.ok) {
      securityLog('WARN', 'SSRF_CREDENTIAL_REJECTED', { ip: getClientIp(req), uid: req.adminUser?.uid });
      res.status(400).json({ error: 'Valid public HTTPS AroLinks API URL is required.' });
      return;
    }

    await withTransaction((draft) => {
      draft.arolinksConfig = {
        apiUrl: rawUrl.slice(0, 500),
        apiToken: rawToken ? rawToken.slice(0, 500) : draft.arolinksConfig.apiToken,
      };
      addAuditLog(
        draft,
        'AROLINKS_CREDENTIALS_UPDATED',
        req.adminUser?.email || 'admin',
        'arolinksConfig',
        'Updated AroLinks API URL and Token on server'
      );
    });

    const { apiUrl, apiToken } = getEffectiveAroLinksCredentials();
    res.json({
      ok: true,
      arolinksCredentials: {
        apiUrl,
        hasToken: Boolean(apiToken),
        tokenPreview: apiToken ? `${'•'.repeat(Math.max(4, Math.min(12, apiToken.length - 4)))}${apiToken.slice(-4)}` : '',
      },
      integration: getAroLinksIntegrationStatus(),
    });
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
    res.json({ ok: true, visitors: getLiveVisitorsSnapshot(), liveBroadcast: storeState.liveBroadcast });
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

  app.get('/api/admin/backup', adminLimiter, verifyAppCheckMiddleware, requireAdmin, (_req, res) => {
    res.json({
      ok: true,
      exportedAt: new Date().toISOString(),
      backup: {
        siteSettings: storeState.siteSettings,
        keySettings: storeState.keySettings,
        arolinksLinks: storeState.arolinksLinks,
        accessKeys: storeState.accessKeys,
        activations: storeState.activations,
        customBooks: storeState.customBooks,
        blockedDevices: storeState.blockedDevices,
        adminMembers: storeState.adminMembers,
      },
    });
  });

  app.post('/api/admin/restore', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req: AuthenticatedAdminRequest, res) => {
    const raw = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null;
    const backup = raw && raw.backup && typeof raw.backup === 'object' ? (raw.backup as Record<string, unknown>) : raw;
    if (!backup || typeof backup !== 'object') {
      res.status(400).json({ error: 'Valid JSON backup payload is required.' });
      return;
    }

    await withTransaction((draft) => {
      if (backup.siteSettings && typeof backup.siteSettings === 'object') {
        draft.siteSettings = {
          ...draft.siteSettings,
          ...(backup.siteSettings as Partial<SiteConfig>),
          updatedAt: new Date().toISOString(),
        };
      }
      if (backup.keySettings && typeof backup.keySettings === 'object') {
        draft.keySettings = {
          ...draft.keySettings,
          ...(backup.keySettings as Partial<KeyConfig>),
        };
      }
      if (Array.isArray(backup.arolinksLinks)) {
        draft.arolinksLinks = backup.arolinksLinks as AroLinksLinkItem[];
      }
      if (backup.accessKeys && typeof backup.accessKeys === 'object' && !Array.isArray(backup.accessKeys)) {
        draft.accessKeys = {
          ...draft.accessKeys,
          ...(backup.accessKeys as Record<string, AccessKeyRecord>),
        };
      }
      if (Array.isArray(backup.activations)) {
        draft.activations = backup.activations as KeyActivationRecord[];
      }
      if (backup.customBooks && typeof backup.customBooks === 'object' && !Array.isArray(backup.customBooks)) {
        for (const [id, bookVal] of Object.entries(backup.customBooks as Record<string, unknown>)) {
          if (bookVal && typeof bookVal === 'object' && !Array.isArray(bookVal)) {
            const clean = sanitizeCustomBookFromUnknown(id, bookVal as Record<string, unknown>);
            if (clean) draft.customBooks[clean.id] = clean;
          }
        }
      }
      if (backup.blockedDevices && typeof backup.blockedDevices === 'object' && !Array.isArray(backup.blockedDevices)) {
        draft.blockedDevices = {
          ...draft.blockedDevices,
          ...(backup.blockedDevices as Record<string, BlockedDeviceRecord>),
        };
      }
      addAuditLog(draft, 'BACKUP_RESTORED', req.adminUser?.email || 'admin', 'restore', 'Restored portal state from JSON backup');
    });

    broadcastVisitorEvent('config_updated', {
      updatedAt: storeState.siteSettings.updatedAt,
      websiteOpen: storeState.siteSettings.websiteOpen,
      forceGlobalTheme: Boolean(storeState.siteSettings.forceGlobalTheme),
      siteSettings: storeState.siteSettings,
      keySettings: storeState.keySettings,
    });
    broadcastVisitorEvent('books_updated', { restored: true });
    broadcastVisitorEvent('device_updated', { action: 'backup_restored' }, '*');

    res.json({ ok: true });
  });

  app.post('/api/admin/arolinks/test-connection', adminLimiter, verifyAppCheckMiddleware, requireAdmin, async (req, res) => {
    const integration = getAroLinksIntegrationStatus();
    if (!integration.arolinksApiConfigured) {
      res.status(424).json({
        ok: false,
        error: 'AROLINKS_API_BASE_URL or AROLINKS_API_TOKEN is not configured on the server.',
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
  // Vite / Static Frontend Serving + Safe Error Handling
  // -------------------------------------------------------------------------

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
    app.get('*', async (req, res, next) => {
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(transformed);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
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
