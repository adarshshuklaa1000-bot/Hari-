import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { saveActiveSessionId } from '../lib/device';
import { getAppCheckHeaders } from '../lib/firebase';
import { solveKeyBotChallenge } from '../lib/pow';
import type { KeySessionView, SiteSettings } from '../types/raavankingx';
import { BrandMark } from './BrandMark';

interface IntermediateVerifyPageProps {
  deviceId: string;
  siteSettings: SiteSettings;
  onReturnToActivation: () => Promise<void> | void;
}

export function IntermediateVerifyPage({
  deviceId,
  siteSettings,
  onReturnToActivation,
}: IntermediateVerifyPageProps) {
  const initialRef = useRef<{ sessionId: string; step: string; status: string } | null>(null);
  if (!initialRef.current) {
    const params = new URLSearchParams(window.location.search);
    initialRef.current = {
      sessionId: params.get('sessionId') || '',
      step: params.get('step') || '',
      status: params.get('status') || 'pending',
    };
  }
  const { sessionId, step, status } = initialRef.current;

  const [session, setSession] = useState<KeySessionView | null>(null);
  const [copied, setCopied] = useState(false);
  const [activating, setActivating] = useState(false);
  const [activateErr, setActivateErr] = useState<string | null>(null);

  useEffect(() => {
    try {
      if (window.location.search) {
        window.history.replaceState({}, '', '/verify-step');
      }
    } catch {
      // ignore history API failures
    }

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        const ch = new BroadcastChannel('rkx_verify_channel');
        ch.postMessage({ type: 'step_verified', sessionId, step, status });
        ch.close();
      } catch {
        // ignore channel errors
      }
    }

    if (!sessionId) return;
    saveActiveSessionId(sessionId);
    getAppCheckHeaders()
      .then((appCheckHeaders) =>
        fetch(`/api/key-sessions/${encodeURIComponent(sessionId)}?deviceId=${encodeURIComponent(deviceId)}`, {
          headers: appCheckHeaders,
          cache: 'no-store',
        })
      )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.session) setSession(data.session);
      })
      .catch(() => undefined);
  }, [sessionId, step, status, deviceId]);

  const isSuccess = status === 'verified';

  const statusCopy: Record<string, { title: string; detail: string }> = {
    verified: {
      title: `Step ${step || ''} Verified`.trim(),
      detail: 'Server confirmed your AroLinks verification step.',
    },
    verification_unconfigured: {
      title: 'Callback Verification Not Configured',
      detail: 'AROLINKS_CALLBACK_SECRET is missing on the server.',
    },
    invalid_signature: {
      title: 'Invalid Callback Signature',
      detail: 'The verification signature did not match.',
    },
    replay_rejected: {
      title: 'Token Already Used',
      detail: 'This verification link was already redeemed.',
    },
    duplicate_rejected: {
      title: 'Step Already Completed',
      detail: 'This step was already recorded.',
    },
    expired: {
      title: 'Session Expired',
      detail: 'Please return and generate a fresh key session.',
    },
    invalid_token: {
      title: 'Invalid Verification Token',
      detail: 'The verification step token could not be validated.',
    },
    bot_blocked: {
      title: 'Verification Blocked',
      detail: 'Automated bypass detected. Please complete the AroLinks page normally.',
    },
  };

  const info = statusCopy[status] || {
    title: 'Verification Gateway',
    detail: 'Checking step verification status...',
  };

  async function handleCopyKey() {
    if (!session?.issuedKeyCode) return;
    try {
      await navigator.clipboard.writeText(session.issuedKeyCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  }

  async function handleAutoActivateAndOpen() {
    if (!session?.issuedKeyCode) return;
    setActivating(true);
    setActivateErr(null);
    try {
      const appCheckHeaders = await getAppCheckHeaders();
      const attemptActivate = async () => {
        const pow = await solveKeyBotChallenge(deviceId, appCheckHeaders);
        const res = await fetch('/api/keys/activate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...appCheckHeaders },
          body: JSON.stringify({
            deviceId,
            keyCode: session.issuedKeyCode,
            challengeToken: pow.challengeToken,
            challengeNonce: pow.challengeNonce,
            botTrap: '',
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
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
        setActivateErr(data.error || `Activation failed (HTTP ${res.status}).`);
        return;
      }

      saveActiveSessionId(null);
      if (typeof BroadcastChannel !== 'undefined') {
        try {
          const ch = new BroadcastChannel('rkx_verify_channel');
          ch.postMessage({ type: 'activated' });
          ch.close();
        } catch {
          // ignore
        }
      }
      await onReturnToActivation();
    } catch (err) {
      setActivateErr(err instanceof Error ? err.message : 'Unable to activate key.');
    } finally {
      setActivating(false);
    }
  }

  return (
    <div className="min-h-screen rkx-ambient-bg flex flex-col items-center justify-center px-3.5 py-6">
      <div className="max-w-[380px] w-full rounded-[22px] border rkx-card p-5 text-center">
        <div className="flex items-center justify-center gap-2.5">
          <BrandMark brandName={siteSettings.brandName} logoUrl={siteSettings.logoUrl} size="sm" shape="square" animated />
          <span className="text-[11px] font-extrabold uppercase tracking-[0.14em] rkx-text-accent">
            {siteSettings.brandName} Verification
          </span>
        </div>

        <div className="mt-3.5 flex justify-center">
          {isSuccess ? (
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          ) : (
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-500/15 rkx-text-brand-accent border border-amber-500/30">
              <ShieldAlert className="h-5 w-5" />
            </div>
          )}
        </div>

        <h1 className="mt-2.5 font-display text-lg font-extrabold rkx-text-primary">{info.title}</h1>
        <p className="mt-1 text-xs rkx-text-muted leading-snug">{info.detail}</p>

        {session && (
          <div className="mt-3.5 rounded-xl border rkx-border rkx-surface p-3 text-left space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="rkx-text-muted">Completed Steps</span>
              <span className="font-mono-tabular font-bold rkx-text-accent">
                {session.completedSteps} / {session.requiredSteps}
              </span>
            </div>
            {session.issuedKeyCode && (
              <div className="pt-2 border-t rkx-border flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] text-emerald-600 dark:text-emerald-300 font-bold uppercase tracking-wider">
                    Access Key Ready
                  </p>
                  <p className="font-mono-tabular text-xs font-bold rkx-text-primary truncate">
                    {session.issuedKeyCode}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyKey}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200 whitespace-nowrap shrink-0"
                >
                  {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            )}
          </div>
        )}

        {activateErr && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-left text-[11px] text-rose-600 dark:text-rose-300">
            <AlertCircle className="h-3.5 w-3.5 text-rose-500 shrink-0 mt-0.5" />
            <span>{activateErr}</span>
          </div>
        )}

        {session?.issuedKeyCode ? (
          <button
            type="button"
            disabled={activating}
            onClick={() => void handleAutoActivateAndOpen()}
            className="mt-4 w-full inline-flex items-center justify-center gap-2 rounded-xl rkx-cta-reversed px-4 py-2.5 text-xs font-bold shadow-[0_8px_22px_rgba(147,51,234,0.22)] hover:opacity-95 disabled:opacity-50 transition-opacity"
          >
            {activating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
            {activating ? 'Activating...' : 'Verify Key & Open Website'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void onReturnToActivation()}
            className="mt-4 w-full inline-flex items-center justify-center gap-2 rounded-xl rkx-cta-primary px-4 py-2.5 text-xs font-bold shadow-[0_8px_22px_rgba(56,189,248,0.22)] hover:opacity-95 transition-opacity"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Return to Verification
          </button>
        )}

        <p className="mt-3.5 text-[10px] font-bold uppercase tracking-[0.16em] rkx-text-muted">
          {siteSettings.poweredByText}
        </p>
      </div>
    </div>
  );
}
