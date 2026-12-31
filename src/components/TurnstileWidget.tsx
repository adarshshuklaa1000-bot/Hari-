import { useEffect, useRef, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { DEFAULT_LOGO_URL, handleLogoError } from '../lib/url';
import type { SiteSettings } from '../types/raavankingx';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          theme?: 'dark' | 'light' | 'auto';
          callback: (token: string) => void;
          'error-callback'?: () => void;
          'expired-callback'?: () => void;
        }
      ) => string;
      reset: (widgetId: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

interface TurnstileGateProps {
  siteSettings: SiteSettings;
  siteKey: string;
  underAttackMode?: boolean;
  onVerified: (shieldToken: string) => void;
}

const TURNSTILE_SCRIPT_ID = 'cf-turnstile-api-script';

function ensureTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();

  const existing = document.getElementById(TURNSTILE_SCRIPT_ID) as HTMLScriptElement | null;
  if (existing) {
    return new Promise((resolve, reject) => {
      if (window.turnstile) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load verification script.')), { once: true });
    });
  }

  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.id = TURNSTILE_SCRIPT_ID;
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Cloudflare Turnstile.'));
    document.head.appendChild(script);
  });
}

export function TurnstileGate({ siteSettings, siteKey, underAttackMode = false, onVerified }: TurnstileGateProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'verifying' | 'error'>('loading');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setErrorMsg('');

    async function verifyWithServer(cfToken: string) {
      setStatus('verifying');
      setErrorMsg('');
      try {
        const res = await fetch('/api/public/turnstile-verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: cfToken }),
        });
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; shieldToken?: string; error?: string };
        if (!res.ok || !data.ok || !data.shieldToken) {
          throw new Error(data.error || 'Verification failed. Please retry.');
        }
        if (!cancelled) {
          onVerified(data.shieldToken);
        }
      } catch (err) {
        if (!cancelled) {
          setStatus('error');
          setErrorMsg(err instanceof Error ? err.message : 'Verification failed. Please retry.');
          if (widgetIdRef.current && window.turnstile) {
            window.turnstile.reset(widgetIdRef.current);
          }
        }
      }
    }

    ensureTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        containerRef.current.innerHTML = '';
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme: 'auto',
          callback: (token) => {
            void verifyWithServer(token);
          },
          'error-callback': () => {
            if (!cancelled) {
              setStatus('error');
              setErrorMsg('Security check encountered an error. Please retry.');
            }
          },
          'expired-callback': () => {
            if (!cancelled) {
              setStatus('ready');
            }
          },
        });
        if (!cancelled) setStatus('ready');
      })
      .catch(() => {
        if (!cancelled) {
          setStatus('error');
          setErrorMsg('Could not load security check. Check your connection and retry.');
        }
      });

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore cleanup failure
        }
        widgetIdRef.current = null;
      }
    };
  }, [onVerified, retryCount, siteKey]);

  return (
    <div className="min-h-screen w-full rkx-bg flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-[28px] border rkx-border rkx-card p-6 sm:p-8 text-center space-y-5 shadow-2xl">
        <div className="flex flex-col items-center gap-3">
          <img
            src={siteSettings.logoUrl || DEFAULT_LOGO_URL}
            onError={handleLogoError}
            alt={siteSettings.brandName}
            className="h-14 w-14 rounded-2xl object-cover border rkx-border shadow-md"
          />
          <div className="inline-flex items-center gap-1.5 rounded-full border border-orange-500/35 bg-orange-500/10 px-3 py-1 text-[11px] font-bold text-orange-500 dark:text-orange-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            {underAttackMode ? 'Strict Shield Active' : 'Security Check'}
          </div>
          <h1 className="font-display text-xl sm:text-2xl font-bold rkx-text-primary">
            Verifying you are human
          </h1>
          <p className="text-xs sm:text-sm rkx-text-muted leading-relaxed">
            {siteSettings.brandName} uses automated edge protection to block bots and DDoS traffic. Complete the quick check below to continue.
          </p>
        </div>

        <div className="min-h-[72px] flex items-center justify-center rounded-2xl border rkx-border rkx-surface p-3">
          <div ref={containerRef} />
        </div>

        {status === 'verifying' && (
          <p className="text-xs font-semibold text-cyan-500">Checking security token…</p>
        )}

        {errorMsg && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-500 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        <button
          type="button"
          onClick={() => setRetryCount((c) => c + 1)}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-4 py-2 text-xs font-bold rkx-text-primary hover:opacity-90"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry Security Check
        </button>

        <p className="text-[11px] rkx-text-muted">Protected by Cloudflare Turnstile &amp; Edge Shield</p>
      </div>
    </div>
  );
}
