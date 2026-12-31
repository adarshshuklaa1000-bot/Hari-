import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Ban,
  Check,
  CloudLightning,
  Copy,
  DatabaseBackup,
  Download,
  Lock,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
  UserPlus,
} from 'lucide-react';
import type {
  AdminMemberRecord,
  BlockedDeviceRecord,
  SecurityShieldConfig,
  ShieldTelemetrySnapshot,
} from '../types/raavankingx';

interface AdminSecurityTabProps {
  blockedDevices: BlockedDeviceRecord[];
  adminMembers: AdminMemberRecord[];
  bootstrapEmails: string[];
  shieldData: ShieldTelemetrySnapshot | null;
  saving: boolean;
  onRefreshShield: () => Promise<void>;
  onSaveShield: (config: Partial<SecurityShieldConfig>) => Promise<void>;
  onUnbanShieldIp: (ip: string, clearAll?: boolean) => Promise<void>;
  onResetShieldStats: () => Promise<void>;
  onBlockDevice: (deviceId: string, reason: string) => Promise<void>;
  onUnblockDevice: (deviceId: string) => Promise<void>;
  onAddAdminMember: (email: string, uid: string, role: 'admin' | 'super_admin') => Promise<void>;
  onRemoveAdminMember: (uid: string) => Promise<void>;
  onDownloadBackup: () => Promise<void>;
  onRestoreBackup: (jsonPayload: unknown) => Promise<void>;
  onSyncRecordsToFirestore: () => Promise<void>;
}

const DEFAULT_SHIELD_CONFIG: SecurityShieldConfig = {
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
  updatedAt: '',
};

const CF_WAF_RULE = `(http.request.uri.path contains "/.env") or (http.request.uri.path contains "/wp-admin") or (http.request.uri.path contains "/phpmyadmin") or (http.request.uri.query contains "<script") or (http.request.uri.query contains "union select") or (cf.threat_score gt 14)`;

const CF_RATE_LIMIT_RULE = `Path starts with "/api/" AND NOT Path starts with "/api/health" → 60 requests / 10 seconds → Block for 10 minutes`;

export function AdminSecurityTab({
  blockedDevices,
  adminMembers,
  bootstrapEmails,
  shieldData,
  saving,
  onRefreshShield,
  onSaveShield,
  onUnbanShieldIp,
  onResetShieldStats,
  onBlockDevice,
  onUnblockDevice,
  onAddAdminMember,
  onRemoveAdminMember,
  onDownloadBackup,
  onRestoreBackup,
  onSyncRecordsToFirestore,
}: AdminSecurityTabProps) {
  const [localShield, setLocalShield] = useState<SecurityShieldConfig>(
    shieldData?.config || DEFAULT_SHIELD_CONFIG
  );
  const [shieldDirty, setShieldDirty] = useState(false);
  const [copiedId, setCopiedId] = useState<string>('');
  const [blockDeviceId, setBlockDeviceId] = useState('');
  const [blockReason, setBlockReason] = useState('Suspicious automation / abuse detected.');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberUid, setMemberUid] = useState('');
  const [memberRole, setMemberRole] = useState<'admin' | 'super_admin'>('admin');
  const restoreFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (shieldData?.config && !shieldDirty) {
      setLocalShield(shieldData.config);
    }
  }, [shieldData?.config, shieldDirty]);

  function updateShieldField<K extends keyof SecurityShieldConfig>(key: K, val: SecurityShieldConfig[K]) {
    setShieldDirty(true);
    setLocalShield((prev) => ({ ...prev, [key]: val }));
  }

  async function handleSaveShieldClick() {
    await onSaveShield(localShield);
    setShieldDirty(false);
  }

  async function handleCopy(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(''), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  }

  async function handleBlockSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!blockDeviceId.trim()) return;
    await onBlockDevice(blockDeviceId.trim(), blockReason.trim());
    setBlockDeviceId('');
  }

  async function handleTeamSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!memberEmail.trim()) return;
    await onAddAdminMember(memberEmail.trim(), memberUid.trim(), memberRole);
    setMemberEmail('');
    setMemberUid('');
  }

  async function handleRestoreFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    const parsed = JSON.parse(text);
    await onRestoreBackup(parsed);
  }

  const stats = shieldData?.stats;
  const envInfo = shieldData?.env;
  const bannedIps = shieldData?.bannedIps || [];
  const recentEvents = shieldData?.recentEvents || [];
  const totalBlocked =
    (stats?.totalWafBlocked || 0) +
    (stats?.totalBotBlocked || 0) +
    (stats?.totalRateBlocked || 0) +
    (stats?.totalOriginBlocked || 0) +
    (stats?.totalProxyBlocked || 0) +
    (stats?.totalTurnstileFailed || 0);

  return (
    <div className="space-y-6">
      {/* Cloudflare Full Protection & WAF Shield Center */}
      <div className="rounded-[24px] border border-orange-500/35 rkx-card p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold rkx-text-primary flex items-center gap-2">
              <CloudLightning className="h-5 w-5 text-orange-500" />
              Cloudflare &amp; Edge Shield — Full Protection
            </h2>
            <p className="text-xs rkx-text-muted mt-0.5">
              Real-time WAF firewall, scanner blocker, DDoS burst limiter, IP auto-ban, Origin Lock &amp; Cloudflare Turnstile verification.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold border ${
                !localShield.enabled
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-500'
                  : localShield.underAttackMode
                    ? 'border-orange-500/50 bg-orange-500/15 text-orange-500 dark:text-orange-300'
                    : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {!localShield.enabled
                ? 'SHIELD OFF'
                : localShield.underAttackMode
                  ? 'UNDER ATTACK MODE'
                  : 'FULL PROTECTION ON'}
            </span>
            <button
              type="button"
              onClick={() => void onRefreshShield()}
              className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface px-3 py-1.5 text-xs font-semibold rkx-text-primary hover:opacity-90"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        </div>

        {/* Live Telemetry Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-2xl border rkx-border rkx-surface p-3.5">
            <p className="text-[11px] rkx-text-muted">Inspected Requests</p>
            <p className="font-mono-tabular text-xl font-bold rkx-text-primary mt-0.5">
              {(stats?.totalRequestsInspected || 0).toLocaleString()}
            </p>
          </div>
          <div className="rounded-2xl border border-orange-500/30 bg-orange-500/5 p-3.5">
            <p className="text-[11px] rkx-text-muted">Threats Blocked</p>
            <p className="font-mono-tabular text-xl font-bold text-orange-500 dark:text-orange-300 mt-0.5">
              {totalBlocked.toLocaleString()}
            </p>
          </div>
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/5 p-3.5">
            <p className="text-[11px] rkx-text-muted">Active Auto-Bans</p>
            <p className="font-mono-tabular text-xl font-bold text-rose-500 dark:text-rose-300 mt-0.5">
              {bannedIps.length}
            </p>
          </div>
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-3.5">
            <p className="text-[11px] rkx-text-muted">Proxy / WAF / Bot Hits</p>
            <p className="font-mono-tabular text-xl font-bold text-emerald-600 dark:text-emerald-300 mt-0.5">
              {(stats?.totalProxyBlocked || 0) + (stats?.totalWafBlocked || 0) + (stats?.totalBotBlocked || 0)}
            </p>
          </div>
        </div>

        {/* Protection Toggles */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          <label className="flex items-start justify-between gap-3 rounded-2xl border rkx-border rkx-surface p-4 cursor-pointer">
            <div>
              <span className="block text-xs font-bold rkx-text-primary">Master Edge Shield</span>
              <span className="text-[11px] rkx-text-muted">Protects all routes &amp; APIs in real time</span>
            </div>
            <input
              type="checkbox"
              checked={localShield.enabled}
              onChange={(e) => updateShieldField('enabled', e.target.checked)}
              className="h-4 w-4 mt-0.5 accent-emerald-500"
            />
          </label>

          <label className="flex items-start justify-between gap-3 rounded-2xl border rkx-border rkx-surface p-4 cursor-pointer">
            <div>
              <span className="block text-xs font-bold rkx-text-primary">WAF Exploit Firewall</span>
              <span className="text-[11px] rkx-text-muted">Blocks SQLi, XSS, .env &amp; wp-admin probes</span>
            </div>
            <input
              type="checkbox"
              checked={localShield.wafEnabled}
              onChange={(e) => updateShieldField('wafEnabled', e.target.checked)}
              className="h-4 w-4 mt-0.5 accent-emerald-500"
            />
          </label>

          <label className="flex items-start justify-between gap-3 rounded-2xl border rkx-border rkx-surface p-4 cursor-pointer">
            <div>
              <span className="block text-xs font-bold rkx-text-primary">Bad Bot &amp; Scanner Guard</span>
              <span className="text-[11px] rkx-text-muted">Blocks sqlmap, nikto, nmap, nuclei &amp; scrapers</span>
            </div>
            <input
              type="checkbox"
              checked={localShield.badBotBlockEnabled}
              onChange={(e) => updateShieldField('badBotBlockEnabled', e.target.checked)}
              className="h-4 w-4 mt-0.5 accent-emerald-500"
            />
          </label>

          <label className="flex items-start justify-between gap-3 rounded-2xl border border-orange-500/40 bg-orange-500/5 p-4 cursor-pointer">
            <div>
              <span className="block text-xs font-bold text-orange-600 dark:text-orange-300">Under Attack Mode</span>
              <span className="text-[11px] rkx-text-muted">Tightens burst limits during heavy DDoS spikes</span>
            </div>
            <input
              type="checkbox"
              checked={localShield.underAttackMode}
              onChange={(e) => updateShieldField('underAttackMode', e.target.checked)}
              className="h-4 w-4 mt-0.5 accent-orange-500"
            />
          </label>

          <label className="flex items-start justify-between gap-3 rounded-2xl border rkx-border rkx-surface p-4 cursor-pointer">
            <div>
              <span className="block text-xs font-bold rkx-text-primary">Allow Google &amp; AdSense Bots</span>
              <span className="text-[11px] rkx-text-muted">Keeps SEO indexing &amp; AdSense verification safe</span>
            </div>
            <input
              type="checkbox"
              checked={localShield.allowSearchBots}
              onChange={(e) => updateShieldField('allowSearchBots', e.target.checked)}
              className="h-4 w-4 mt-0.5 accent-cyan-500"
            />
          </label>

          <label className="flex items-start justify-between gap-3 rounded-2xl border border-cyan-500/35 bg-cyan-500/5 p-4 cursor-pointer">
            <div>
              <span className="block text-xs font-bold rkx-text-primary">Anti-Proxy &amp; Mirror Shield</span>
              <span className="text-[11px] rkx-text-muted">Blocks reverse-proxy cloning, host spoofing &amp; hotlinking</span>
            </div>
            <input
              type="checkbox"
              checked={localShield.antiProxyEnabled !== false}
              onChange={(e) => updateShieldField('antiProxyEnabled', e.target.checked)}
              className="h-4 w-4 mt-0.5 accent-cyan-500"
            />
          </label>

          <label className="flex items-start justify-between gap-3 rounded-2xl border rkx-border rkx-surface p-4 cursor-pointer">
            <div>
              <span className="block text-xs font-bold rkx-text-primary">Cloudflare Origin Lock</span>
              <span className="text-[11px] rkx-text-muted">
                Requires X-Origin-Verify ({envInfo?.originSecretConfigured ? 'Secret Ready' : 'Env Pending'})
              </span>
            </div>
            <input
              type="checkbox"
              checked={localShield.originLockEnabled}
              onChange={(e) => updateShieldField('originLockEnabled', e.target.checked)}
              className="h-4 w-4 mt-0.5 accent-cyan-500"
            />
          </label>
        </div>

        {/* Rate Limit & Auto-Ban Settings */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl border rkx-border rkx-surface p-4 space-y-2">
            <label className="block text-xs font-bold rkx-text-primary">
              DDoS Burst Limit (Requests / Minute / IP)
            </label>
            <input
              type="number"
              min={20}
              max={2000}
              value={localShield.rateLimitBurstPerMin}
              onChange={(e) =>
                updateShieldField(
                  'rateLimitBurstPerMin',
                  Math.max(20, Math.min(2000, Number(e.target.value) || 240))
                )
              }
              className="w-full rounded-xl border rkx-border rkx-card-flat px-3.5 py-2 font-mono-tabular text-sm rkx-text-primary"
            />
            <p className="text-[11px] rkx-text-muted">
              Recommended: 240 req/min (automatically throttled to ~25% in Under Attack Mode).
            </p>
          </div>

          <div className="rounded-2xl border rkx-border rkx-surface p-4 space-y-2">
            <label className="block text-xs font-bold rkx-text-primary">
              Auto-Ban Duration (Minutes)
            </label>
            <input
              type="number"
              min={1}
              max={1440}
              value={localShield.autoBanMinutes}
              onChange={(e) =>
                updateShieldField(
                  'autoBanMinutes',
                  Math.max(1, Math.min(1440, Number(e.target.value) || 15))
                )
              }
              className="w-full rounded-xl border rkx-border rkx-card-flat px-3.5 py-2 font-mono-tabular text-sm rkx-text-primary"
            />
            <p className="text-[11px] rkx-text-muted">
              Repeat scanners &amp; flooders are automatically locked out after 6 security strikes.
            </p>
          </div>
        </div>

        {/* Cloudflare Turnstile Integration */}
        <div className="rounded-2xl border rkx-border rkx-surface p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold rkx-text-primary flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-orange-500" />
                Cloudflare Turnstile Human Verification
              </p>
              <p className="text-[11px] rkx-text-muted">
                Requires visitors to pass Turnstile before entering mocks/keys. Secret key stays safely on the server (`TURNSTILE_SECRET_KEY`).
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-bold rkx-text-primary cursor-pointer">
              <input
                type="checkbox"
                checked={localShield.turnstileEnabled}
                onChange={(e) => updateShieldField('turnstileEnabled', e.target.checked)}
                className="h-4 w-4 accent-orange-500"
              />
              Enable Turnstile
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-center">
            <input
              type="text"
              value={localShield.turnstileSiteKey}
              onChange={(e) => updateShieldField('turnstileSiteKey', e.target.value)}
              placeholder="Cloudflare Turnstile Site Key (public, e.g. 0x4AAAAAAA...)"
              className="w-full rounded-xl border rkx-border rkx-card-flat px-3.5 py-2 font-mono-tabular text-xs rkx-text-primary"
            />
            <span
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-bold border whitespace-nowrap ${
                envInfo?.turnstileSecretConfigured
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300'
              }`}
            >
              {envInfo?.turnstileSecretConfigured ? 'Server Secret Configured' : 'Set TURNSTILE_SECRET_KEY in Env'}
            </span>
          </div>

          <div className="flex flex-wrap gap-2 text-[11px] rkx-text-muted">
            <span className={`rounded-lg border px-2.5 py-1 ${envInfo?.cloudflareProxyEnabled ? 'border-emerald-500/40 text-emerald-600 dark:text-emerald-300' : 'rkx-border'}`}>
              CF Proxy Trust: {envInfo?.cloudflareProxyEnabled ? 'ON' : 'OFF'}
            </span>
            <span className={`rounded-lg border px-2.5 py-1 ${envInfo?.originSecretConfigured ? 'border-emerald-500/40 text-emerald-600 dark:text-emerald-300' : 'rkx-border'}`}>
              Origin Lock Env: {envInfo?.originSecretConfigured ? 'READY' : 'OPTIONAL'}
            </span>
            <span className="rounded-lg border rkx-border px-2.5 py-1">
              Turnstile Passed: {stats?.totalTurnstilePassed || 0} · Failed: {stats?.totalTurnstileFailed || 0}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={() => void onResetShieldStats()}
            className="rounded-xl border rkx-border rkx-surface px-3.5 py-2 text-xs font-semibold rkx-text-muted hover:rkx-text-primary"
          >
            Reset Counters &amp; Log
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSaveShieldClick()}
            className="inline-flex items-center gap-2 rounded-xl rkx-cta-primary px-5 py-2.5 text-xs font-bold"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Applying...' : 'Save & Apply Full Protection'}
          </button>
        </div>

        {/* Auto-Banned IPs */}
        <div className="pt-4 border-t rkx-border space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold rkx-text-primary flex items-center gap-1.5">
              <Ban className="h-4 w-4 text-rose-500" />
              Temporary Auto-Banned IPs ({bannedIps.length})
            </h3>
            {bannedIps.length > 0 && (
              <button
                type="button"
                onClick={() => void onUnbanShieldIp('', true)}
                className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-300"
              >
                Clear All Auto-Bans
              </button>
            )}
          </div>
          {bannedIps.length === 0 ? (
            <p className="text-xs rkx-text-muted">No IPs are currently auto-banned.</p>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              {bannedIps.map((rec) => (
                <div
                  key={rec.ip}
                  className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-mono-tabular font-bold rkx-text-primary">{rec.ip}</p>
                    <p className="text-[11px] rkx-text-muted">
                      {rec.reason} · {rec.hits} strikes · Until {new Date(rec.bannedUntil).toLocaleTimeString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onUnbanShieldIp(rec.ip, false)}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-300"
                  >
                    <Unlock className="h-3 w-3" />
                    Unban
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Recent Blocked Threat Log */}
        {recentEvents.length > 0 && (
          <div className="pt-4 border-t rkx-border space-y-2">
            <h3 className="text-sm font-bold rkx-text-primary flex items-center gap-1.5">
              <Activity className="h-4 w-4 text-orange-500" />
              Recent Blocked Threats ({recentEvents.length})
            </h3>
            <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
              {recentEvents.slice(0, 15).map((evt) => (
                <div
                  key={evt.id}
                  className="rounded-xl border rkx-border rkx-surface px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="rounded-md bg-orange-500/15 text-orange-600 dark:text-orange-300 px-1.5 py-0.5 font-mono-tabular font-bold shrink-0">
                      {evt.kind}
                    </span>
                    <span className="font-mono-tabular rkx-text-primary shrink-0">{evt.ip}</span>
                    <span className="rkx-text-muted truncate">{evt.reason}</span>
                  </div>
                  <span className="font-mono-tabular rkx-text-muted shrink-0">
                    {evt.path} · {new Date(evt.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Free Cloudflare DNS/Edge Setup Rules (Copy-Paste Ready) */}
        <div className="pt-4 border-t rkx-border space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider rkx-text-muted">
            Optional Custom Domain Cloudflare Edge Rules (Copy-Paste Ready)
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-xl border rkx-border rkx-surface p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold rkx-text-primary">WAF Custom Rule Expression</span>
                <button
                  type="button"
                  onClick={() => void handleCopy('waf', CF_WAF_RULE)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold rkx-text-accent"
                >
                  {copiedId === 'waf' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedId === 'waf' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <code className="block break-all text-[10px] font-mono-tabular rkx-text-muted leading-relaxed">
                {CF_WAF_RULE}
              </code>
            </div>

            <div className="rounded-xl border rkx-border rkx-surface p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold rkx-text-primary">Rate Limiting Rule (Free Plan)</span>
                <button
                  type="button"
                  onClick={() => void handleCopy('rl', CF_RATE_LIMIT_RULE)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold rkx-text-accent"
                >
                  {copiedId === 'rl' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedId === 'rl' ? 'Copied' : 'Copy'}
                </button>
              </div>
              <code className="block break-words text-[10px] font-mono-tabular rkx-text-muted leading-relaxed">
                {CF_RATE_LIMIT_RULE}
              </code>
            </div>
          </div>
          <p className="text-[11px] rkx-text-muted">
            Tip: For full DNS-level DDoS scrubbing, connect your custom domain to Cloudflare (free plan, orange cloud proxy ON), set <code className="font-mono-tabular">CLOUDFLARE_PROXY_ENABLED=true</code>, and optionally add a Transform Rule header <code className="font-mono-tabular">X-Origin-Verify</code> matching <code className="font-mono-tabular">CLOUDFLARE_ORIGIN_SECRET</code>.
          </p>
        </div>
      </div>

      {/* Device Blocklist Manager */}
      <div className="rounded-[24px] border rkx-card p-6 space-y-5">
        <div>
          <h2 className="font-display text-lg font-bold rkx-text-primary flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-rose-500" />
            Blocked Devices Firewall ({blockedDevices.length})
          </h2>
          <p className="text-xs rkx-text-muted mt-0.5">
            Blocked devices are kicked out immediately in real time and cannot activate keys or open the portal.
          </p>
        </div>

        <form onSubmit={handleBlockSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            required
            value={blockDeviceId}
            onChange={(e) => setBlockDeviceId(e.target.value)}
            placeholder="Device ID (e.g. RKXDEV_...)"
            className="rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 font-mono-tabular text-xs rkx-text-primary"
          />
          <input
            type="text"
            value={blockReason}
            onChange={(e) => setBlockReason(e.target.value)}
            placeholder="Reason shown to visitor"
            className="rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 text-xs rkx-text-primary"
          />
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white px-4 py-2.5 text-xs font-bold"
          >
            <Ban className="h-3.5 w-3.5" />
            Block Device Live
          </button>
        </form>

        <div className="space-y-2">
          {blockedDevices.length === 0 ? (
            <p className="text-xs rkx-text-muted">No devices are currently blocked.</p>
          ) : (
            blockedDevices.map((b) => (
              <div
                key={b.deviceId}
                className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <p className="font-mono-tabular font-bold rkx-text-primary">{b.deviceId}</p>
                  <p className="text-[11px] rkx-text-muted">
                    {b.reason} · Blocked by {b.blockedBy} on {new Date(b.blockedAt).toLocaleString()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void onUnblockDevice(b.deviceId)}
                  className="rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-300"
                >
                  Unblock Device
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Co-Admin Team Manager */}
      <div className="rounded-[24px] border rkx-card p-6 space-y-5">
        <div>
          <h3 className="font-display text-lg font-bold rkx-text-primary flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 rkx-text-accent" />
            Authorized Admin Team
          </h3>
          <p className="text-xs rkx-text-muted mt-0.5">
            Primary Owner accounts: {bootstrapEmails.join(', ')}. Add trusted co-admin Google emails below.
          </p>
        </div>

        <form onSubmit={handleTeamSubmit} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            type="email"
            required
            value={memberEmail}
            onChange={(e) => setMemberEmail(e.target.value)}
            placeholder="Co-Admin Google Email"
            className="sm:col-span-2 rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 text-xs rkx-text-primary"
          />
          <input
            type="text"
            value={memberUid}
            onChange={(e) => setMemberUid(e.target.value)}
            placeholder="Firebase UID (Optional)"
            className="rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 font-mono-tabular text-xs rkx-text-primary"
          />
          <div className="flex gap-2">
            <select
              value={memberRole}
              onChange={(e) => setMemberRole(e.target.value === 'super_admin' ? 'super_admin' : 'admin')}
              className="rounded-xl border rkx-border rkx-surface px-3 py-2.5 text-xs font-semibold rkx-text-primary"
            >
              <option value="admin">Admin</option>
              <option value="super_admin">Super Admin</option>
            </select>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl rkx-cta-primary px-3.5 py-2.5 text-xs font-bold"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Add
            </button>
          </div>
        </form>

        <div className="space-y-2">
          {adminMembers.map((m) => (
            <div
              key={m.uid}
              className="rounded-xl border rkx-border rkx-surface px-4 py-3 flex items-center justify-between gap-3 text-xs"
            >
              <div>
                <p className="font-semibold rkx-text-primary">{m.email}</p>
                <p className="font-mono-tabular text-[11px] rkx-text-muted">
                  Role: {m.role} · UID: {m.uid}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void onRemoveAdminMember(m.uid)}
                className="rounded-lg border border-rose-500/35 bg-rose-500/10 p-1.5 text-rose-500"
                title="Remove Admin"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Cloud Sync + Full Backup / Restore */}
      <div className="rounded-[24px] border rkx-card p-6 space-y-4">
        <div>
          <h3 className="font-display text-lg font-bold rkx-text-primary flex items-center gap-2">
            <DatabaseBackup className="h-5 w-5 rkx-text-brand-accent" />
            Full Portal Backup, Restore &amp; Cloud Sync
          </h3>
          <p className="text-xs rkx-text-muted mt-0.5">
            Download a full JSON snapshot of settings, AroLinks, custom books, keys, and blocked devices, or restore anytime.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={saving}
            onClick={() => void onDownloadBackup()}
            className="inline-flex items-center gap-2 rounded-xl rkx-cta-primary px-4 py-2.5 text-xs font-bold"
          >
            <Download className="h-3.5 w-3.5" />
            Export Full JSON Backup
          </button>

          <input
            ref={restoreFileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              void handleRestoreFile(file);
            }}
          />
          <button
            type="button"
            disabled={saving}
            onClick={() => restoreFileRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-xl border rkx-border rkx-surface-2 px-4 py-2.5 text-xs font-bold rkx-text-primary"
          >
            <Upload className="h-3.5 w-3.5 rkx-text-accent" />
            Restore From JSON File
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void onSyncRecordsToFirestore()}
            className="inline-flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs font-bold rkx-text-brand-accent"
          >
            Sync Keys &amp; Audit Logs to Firestore
          </button>
        </div>
      </div>
    </div>
  );
}
