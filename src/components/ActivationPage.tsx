import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  ClipboardPaste,
  Copy,
  ExternalLink,
  KeyRound,
  Megaphone,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { getSavedActiveSessionId, saveActiveSessionId } from '../lib/device';
import { getAppCheckHeaders } from '../lib/firebase';
import { solveKeyBotChallenge } from '../lib/pow';
import { DEFAULT_LOGO_URL, handleLogoError, safeHref } from '../lib/url';
import type {
  DeviceActivationInfo,
  KeySessionView,
  KeySettings,
  SiteSettings,
} from '../types/raavankingx';
import { BrandMark } from './BrandMark';
import { SocialLinksBar } from './SocialLinksBar';

interface ActivationPageProps {
  deviceId: string;
  siteSettings: SiteSettings;
  keySettings: KeySettings;
  deviceStatus?: DeviceActivationInfo;
  arolinksConfigured?: boolean | null;
  onRefreshConfig?: () => Promise<unknown> | void;
  onActivated: () => Promise<void> | void;
  onOpenAnnouncement: () => void;
}

function renderSplitBrandName(brandName: string) {
  const clean = (brandName || 'RaavanKingX').trim();
  const idx = clean.toLowerCase().indexOf('king');
  if (idx > 0) {
    return (
      <>
        <span className="rkx-text-primary">{clean.slice(0, idx)}</span>
        <span className="rkx-text-brand-accent">{clean.slice(idx)}</span>
      </>
    );
  }
  return <span className="rkx-text-brand-accent">{clean}</span>;
}

export function ActivationPage({
  deviceId,
  siteSettings,
  keySettings,
  deviceStatus,
  arolinksConfigured,
  onRefreshConfig,
  onActivated,
  onOpenAnnouncement,
}: ActivationPageProps) {
  const [copiedDeviceId, setCopiedDeviceId] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [accessKey, setAccessKey] = useState(() => {
    try {
      const k = new URLSearchParams(window.location.search).get('key');
      return k ? k.trim() : '';
    } catch {
      return '';
    }
  });
  const [botTrap, setBotTrap] = useState('');
  const [session, setSession] = useState<KeySessionView | null>(null);
  const [startingSession, setStartingSession] = useState(false);
  const [refreshingSession, setRefreshingSession] = useState(false);
  const [activating, setActivating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const syncSavedSession = useCallback(async () => {
    const savedSid = getSavedActiveSessionId();
    if (!savedSid) return;
    try {
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch(
        `/api/key-sessions/${encodeURIComponent(savedSid)}?deviceId=${encodeURIComponent(deviceId)}`,
        { headers: appCheckHeaders, cache: 'no-store' }
      );
      if (!res.ok) return;
      const data = await res.json();
      if (data?.session) {
        setSession(data.session);
        if (data.session.issuedKeyCode) {
          setAccessKey(data.session.issuedKeyCode);
          setInfoMsg('Verification confirmed! Tap "Verify Key & Open" below.');
        }
      }
    } catch {
      // ignore transient error on resume
    }
  }, [deviceId]);

  const checkLiveDeviceUnlock = useCallback(async () => {
    try {
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch(`/api/keys/status?deviceId=${encodeURIComponent(deviceId)}`, {
        headers: appCheckHeaders,
        cache: 'no-store',
      });
      if (!res.ok) return;
      const st = (await res.json()) as DeviceActivationInfo;
      if (!st.blocked && st.activated) {
        saveActiveSessionId(null);
        await onActivated();
      }
    } catch {
      // ignore transient poll failure
    }
  }, [deviceId, onActivated]);

  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('key')) {
        window.history.replaceState({}, '', url.pathname || '/');
      }
    } catch {
      // ignore history errors
    }

    void syncSavedSession();

    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        void syncSavedSession();
        void checkLiveDeviceUnlock();
      }
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleResume);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('rkx_verify_channel');
      channel.onmessage = (evt) => {
        if (evt.data?.type === 'step_verified' || evt.data?.type === 'activated') {
          void syncSavedSession();
          if (evt.data?.type === 'activated') {
            void onActivated();
          }
        }
      };
    }

    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleResume);
      channel?.close();
    };
  }, [checkLiveDeviceUnlock, onActivated, syncSavedSession]);

  // Automatic live polling every 4s so admin free-access grants or instant key unlocks open ExamPortal immediately
  useEffect(() => {
    if (deviceStatus?.blocked) return;
    const timer = window.setInterval(() => {
      void checkLiveDeviceUnlock();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [checkLiveDeviceUnlock, deviceStatus?.blocked]);

  // If the server just restarted and AroLinks credentials are still syncing, refresh config every 10s automatically
  useEffect(() => {
    if (arolinksConfigured !== false || !onRefreshConfig || deviceStatus?.blocked) return;
    const timer = window.setInterval(() => {
      void onRefreshConfig();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [arolinksConfigured, deviceStatus?.blocked, onRefreshConfig]);

  async function handleCopyDeviceId() {
    try {
      await navigator.clipboard.writeText(deviceId);
      setCopiedDeviceId(true);
      setTimeout(() => setCopiedDeviceId(false), 1800);
    } catch {
      setErrorMsg('Clipboard blocked. Please copy your Device ID manually.');
    }
  }

  async function handlePasteKey() {
    setErrorMsg(null);
    try {
      const clip = await navigator.clipboard.readText();
      if (clip.trim()) {
        setAccessKey(clip.replace(/\s+/g, '').trim());
      } else {
        setInfoMsg('Clipboard is empty. Copy your key first.');
      }
    } catch {
      setErrorMsg('Clipboard permission denied. Paste manually with Ctrl+V.');
    }
  }

  async function handleCopyGeneratedKey(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedKey(true);
      setAccessKey(code);
      setTimeout(() => setCopiedKey(false), 1800);
    } catch {
      setAccessKey(code);
    }
  }

  async function parseApiResponse(res: Response) {
    const rawText = await res.text();
    try {
      return JSON.parse(rawText);
    } catch {
      return {
        error: `Server returned HTTP ${res.status}${rawText ? `: ${rawText.slice(0, 140)}` : ''}`,
      };
    }
  }

  async function handleGenerateKey() {
    setErrorMsg(null);
    setInfoMsg(null);
    setStartingSession(true);
    try {
      const appCheckHeaders = await getAppCheckHeaders();
      const attemptStart = async () => {
        const pow = await solveKeyBotChallenge(deviceId, appCheckHeaders);
        const res = await fetch('/api/key-sessions/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...appCheckHeaders },
          body: JSON.stringify({
            deviceId,
            challengeToken: pow.challengeToken,
            challengeNonce: pow.challengeNonce,
            botTrap,
          }),
        });
        const data = (await parseApiResponse(res)) as {
          error?: string;
          code?: string;
          session?: KeySessionView;
        };
        return { res, data };
      };

      let { res, data } = await attemptStart();
      if (
        !res.ok &&
        res.status === 403 &&
        (data.code === 'BOT_CHALLENGE_EXPIRED' || data.code === 'BOT_CHALLENGE_REUSED')
      ) {
        ({ res, data } = await attemptStart());
      }

      if (!res.ok || !data.session) {
        setErrorMsg(data.error || `Unable to start key session (HTTP ${res.status}).`);
        return;
      }
      setSession(data.session);
      saveActiveSessionId(data.session.sessionId);
      setInfoMsg(
        `Complete ${data.session.requiredSteps} AroLinks ${
          data.session.requiredSteps === 1 ? 'step' : 'steps'
        } below to get your key.`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? `Connection error: ${err.message}`
          : 'Connection error while starting key session.'
      );
    } finally {
      setStartingSession(false);
    }
  }

  async function handleRefreshSession() {
    if (!session) return;
    setRefreshingSession(true);
    setErrorMsg(null);
    try {
      const appCheckHeaders = await getAppCheckHeaders();
      const res = await fetch(
        `/api/key-sessions/${encodeURIComponent(session.sessionId)}?deviceId=${encodeURIComponent(deviceId)}`,
        { headers: appCheckHeaders, cache: 'no-store' }
      );
      const data = await parseApiResponse(res);
      if (res.ok && data.session) {
        setSession(data.session);
        if (data.session.issuedKeyCode) {
          setAccessKey(data.session.issuedKeyCode);
          setInfoMsg('Verification confirmed! Your Access Key is ready below.');
        }
      } else if (!res.ok) {
        setErrorMsg(data.error || `Could not refresh status (HTTP ${res.status}).`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not refresh status.');
    } finally {
      setRefreshingSession(false);
    }
  }

  async function handleVerifyAndOpen(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = accessKey.replace(/\s+/g, '').trim();
    if (!cleaned) {
      setErrorMsg('Please enter or paste your Access Key.');
      return;
    }
    setActivating(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const appCheckHeaders = await getAppCheckHeaders();
      const attemptActivate = async () => {
        const pow = await solveKeyBotChallenge(deviceId, appCheckHeaders);
        const res = await fetch('/api/keys/activate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...appCheckHeaders },
          body: JSON.stringify({
            deviceId,
            keyCode: cleaned,
            challengeToken: pow.challengeToken,
            challengeNonce: pow.challengeNonce,
            botTrap,
          }),
        });
        const data = (await parseApiResponse(res)) as { error?: string; code?: string };
        return { res, data };
      };

      let { res, data } = await attemptActivate();
      if (
        !res.ok &&
        res.status === 403 &&
        (data.code === 'BOT_CHALLENGE_EXPIRED' || data.code === 'BOT_CHALLENGE_REUSED')
      ) {
        ({ res, data } = await attemptActivate());
      }

      if (!res.ok) {
        setErrorMsg(data.error || `Key verification failed (HTTP ${res.status}).`);
        return;
      }
      saveActiveSessionId(null);
      await onActivated();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? `Connection error: ${err.message}` : 'Connection error while verifying key.'
      );
    } finally {
      setActivating(false);
    }
  }

  return (
    <div className="min-h-screen rkx-ambient-bg flex flex-col">
      <main className="flex-1 flex flex-col items-center justify-center px-3.5 py-5">
        <div className="w-full max-w-[390px]">
          <div className="rounded-[22px] border rkx-card overflow-hidden">
            {siteSettings.activationPhotoUrl && (
              <div className="relative aspect-[16/5] w-full overflow-hidden border-b rkx-border rkx-surface">
                <img
                  src={siteSettings.activationPhotoUrl}
                  alt={`${siteSettings.brandName} Key Verification`}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-transparent flex items-end px-3.5 py-2">
                  <p className="text-[10px] font-extrabold uppercase tracking-wider text-white drop-shadow">
                    {siteSettings.brandName} · Access Verification
                  </p>
                </div>
              </div>
            )}

            <div className="p-4 sm:p-5 space-y-3.5">
              {/* Compact Header Row */}
              <div className="flex items-center gap-3">
                <BrandMark
                  brandName={siteSettings.brandName}
                  logoUrl={siteSettings.logoUrl}
                  size="sm"
                  shape="square"
                  animated
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <h1 className="font-display text-lg sm:text-xl font-extrabold tracking-tight truncate">
                      {renderSplitBrandName(siteSettings.brandName)}
                    </h1>
                    <ShieldCheck className="h-4 w-4 rkx-text-accent shrink-0" />
                  </div>
                  <p className="text-[11px] rkx-text-muted leading-tight">
                    Access Key Verification · Mocks &amp; Books Portal
                  </p>
                </div>
              </div>

              {/* Compact Device ID Bar */}
              <div className="rounded-xl border rkx-surface px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 text-[10px] font-bold tracking-[0.1em] rkx-text-accent uppercase">
                    <Smartphone className="h-3 w-3" />
                    <span>Device ID</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyDeviceId}
                    className="inline-flex items-center gap-1 rounded-lg border rkx-border rkx-surface-2 px-2.5 py-1 text-[11px] font-semibold rkx-text-primary transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedDeviceId ? (
                      <Check className="h-3 w-3 text-emerald-500" />
                    ) : (
                      <Copy className="h-3 w-3 rkx-text-accent" />
                    )}
                    {copiedDeviceId ? 'Copied' : 'Copy ID'}
                  </button>
                </div>
                <p className="mt-1 font-mono-tabular text-xs font-bold tracking-wide rkx-text-primary break-all">
                  {deviceId}
                </p>
                <p className="mt-0.5 text-[10px] rkx-text-muted leading-snug">
                  Share ID with Admin for instant unlock or generate a key below.
                </p>
              </div>

              {deviceStatus?.blocked && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-500/45 bg-rose-500/10 p-3 text-[11px] text-rose-700 dark:text-rose-200">
                  <AlertCircle className="h-3.5 w-3.5 text-rose-500 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold uppercase tracking-wider text-[10px]">Device Blocked</p>
                    <p className="mt-0.5 opacity-90">
                      {deviceStatus.blockReason || 'Access has been restricted for this Device ID.'}
                    </p>
                  </div>
                </div>
              )}

              {keySettings.keyGenerationEnabled &&
                keySettings.arolinksEnabled &&
                arolinksConfigured === false && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-800 dark:text-amber-200">
                    <RefreshCw className="h-3.5 w-3.5 text-amber-500 shrink-0 mt-0.5 animate-spin" />
                    <div>
                      <p className="font-bold text-[10px] uppercase tracking-wider">Key Server Syncing</p>
                      <p className="mt-0.5 leading-snug opacity-90">
                        Key generator is refreshing after a server restart. Retrying automatically — you can also paste an existing key below or send your Device ID to Admin.
                      </p>
                    </div>
                  </div>
                )}

              {/* Compact GENERATE KEY Button */}
              <button
                type="button"
                onClick={handleGenerateKey}
                disabled={startingSession || !keySettings.keyGenerationEnabled || !keySettings.arolinksEnabled}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl rkx-cta-primary px-4 py-2.5 text-xs font-extrabold tracking-wider uppercase shadow-[0_8px_22px_rgba(34,211,238,0.2)] hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {startingSession
                  ? 'CREATING SESSION...'
                  : !keySettings.keyGenerationEnabled || !keySettings.arolinksEnabled
                    ? 'KEY GENERATION PAUSED'
                    : arolinksConfigured === false
                      ? 'RETRY GENERATE KEY'
                      : 'GENERATE KEY'}
              </button>

              {/* Active Session Steps */}
              {session && (
                <div className="rounded-xl border rkx-surface p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold rkx-text-accent">
                      Steps ({session.completedSteps}/{session.requiredSteps})
                    </p>
                    <button
                      type="button"
                      onClick={handleRefreshSession}
                      disabled={refreshingSession}
                      className="inline-flex items-center gap-1 rounded-lg border rkx-border rkx-surface-2 px-2.5 py-1 text-[11px] font-medium rkx-text-primary transition-colors whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className={`h-3 w-3 ${refreshingSession ? 'animate-spin' : ''}`} />
                      Refresh
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    {session.steps.map((step) => (
                      <div
                        key={step.stepIndex}
                        className="flex items-center justify-between gap-2 rounded-lg border rkx-border rkx-card-flat px-2.5 py-1.5"
                      >
                        <p className="text-[11px] font-medium rkx-text-primary truncate">
                          Step {step.stepIndex}: {step.label}
                        </p>
                        {step.status === 'verified' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                            <Check className="h-3 w-3" />
                            Done
                          </span>
                        ) : safeHref(step.shortUrl) ? (
                          <a
                            href={safeHref(step.shortUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg rkx-cta-primary px-2.5 py-1 text-[11px] font-semibold hover:opacity-95 transition-opacity whitespace-nowrap shrink-0"
                          >
                            Open
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        ) : (
                          <span className="text-[11px] rkx-text-muted shrink-0">Unavailable</span>
                        )}
                      </div>
                    ))}
                  </div>

                  {session.issuedKeyCode && (
                    <div className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                          Generated Key
                        </p>
                        <p className="font-mono-tabular text-xs font-bold rkx-text-primary truncate">
                          {session.issuedKeyCode}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyGeneratedKey(session.issuedKeyCode!)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0"
                      >
                        {copiedKey ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                        {copiedKey ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Compact ENTER ACCESS KEY Form */}
              <form onSubmit={handleVerifyAndOpen} className="space-y-2.5 pt-0.5">
                <input
                  type="text"
                  name="website_hp"
                  value={botTrap}
                  onChange={(e) => setBotTrap(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden="true"
                  className="sr-only pointer-events-none"
                />
                <div>
                  <label
                    htmlFor="rkx-access-key"
                    className="block text-[10px] font-bold tracking-[0.1em] rkx-text-muted uppercase mb-1.5"
                  >
                    Enter Access Key
                  </label>
                  <div className="flex items-stretch gap-2">
                    <div className="flex-1 min-w-0 flex items-center gap-2 rounded-xl border rkx-surface px-3 focus-within:border-cyan-400/60 transition-colors">
                      <KeyRound className="h-3.5 w-3.5 rkx-text-muted shrink-0" />
                      <input
                        id="rkx-access-key"
                        type="text"
                        value={accessKey}
                        onChange={(e) => setAccessKey(e.target.value)}
                        placeholder="RKX-XXXXXX-XXXXXX"
                        autoComplete="off"
                        className="w-full min-w-0 bg-transparent py-2.5 font-mono-tabular text-xs rkx-text-primary placeholder:opacity-50 focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handlePasteKey}
                      className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-3 py-2.5 text-xs font-semibold rkx-text-primary transition-colors whitespace-nowrap shrink-0"
                    >
                      <ClipboardPaste className="h-3.5 w-3.5 rkx-text-accent" />
                      Paste
                    </button>
                  </div>
                </div>

                {errorMsg && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-[11px] text-rose-600 dark:text-rose-300">
                    <AlertCircle className="h-3.5 w-3.5 text-rose-500 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {infoMsg && (
                  <div className="rounded-xl border border-cyan-500/35 bg-cyan-500/10 p-2.5 text-[11px] rkx-text-accent">
                    {infoMsg}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={activating}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-xl rkx-cta-reversed px-4 py-2.5 text-xs font-bold shadow-[0_8px_22px_rgba(147,51,234,0.2)] hover:opacity-95 disabled:opacity-50 transition-opacity"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {activating ? 'Verifying Key...' : 'Verify Key & Open Website'}
                </button>
              </form>

              {(siteSettings.announcementEnabled || (siteSettings.telegramEnabled && siteSettings.telegramUrl)) && (
                <div className="pt-2.5 border-t rkx-border flex items-center justify-between gap-2">
                  {siteSettings.announcementEnabled ? (
                    <button
                      type="button"
                      onClick={onOpenAnnouncement}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold rkx-text-brand-accent hover:opacity-80 transition-opacity"
                    >
                      <Megaphone className="h-3 w-3" />
                      Updates
                    </button>
                  ) : (
                    <span />
                  )}
                  {siteSettings.telegramEnabled && safeHref(siteSettings.telegramUrl) && (
                    <a
                      href={safeHref(siteSettings.telegramUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold rkx-text-accent hover:opacity-80 transition-opacity whitespace-nowrap shrink-0"
                    >
                      <Send className="h-3 w-3" />
                      Join {siteSettings.telegramChannelName || 'Telegram'}
                    </a>
                  )}
                </div>
              )}

              <SocialLinksBar siteSettings={siteSettings} compact />
            </div>
          </div>

          <div className="mt-3.5 flex items-center justify-center gap-2">
            <img
              src={siteSettings.logoUrl || DEFAULT_LOGO_URL}
              alt={siteSettings.brandName}
              referrerPolicy="no-referrer"
              onError={handleLogoError}
              className="h-5 w-5 rounded-md object-cover border rkx-border shrink-0"
            />
            <p className="text-center text-[11px] font-extrabold tracking-[0.14em] uppercase rkx-text-brand-accent">
              {siteSettings.poweredByText}
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
