import { useEffect, useRef } from 'react';
import type { AdPlacementId, AdPlacementSlot, SiteSettings } from '../types/raavankingx';

declare global {
  interface Window {
    adsbygoogle?: Array<Record<string, unknown>>;
  }
}

export const DEFAULT_ADSENSE_CLIENT_ID = 'ca-pub-1452811566711738';

export const DEFAULT_AD_PLACEMENTS: AdPlacementSlot[] = [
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

export function isValidAdClientId(val: unknown): boolean {
  return typeof val === 'string' && /^ca-pub-\d{10,22}$/.test(val.trim());
}

/**
 * Singleton <head> AdSense verification script synchronizer.
 * Guarantees at most ONE adsbygoogle.js script in <head> across all SPA navigations
 * and live Admin Panel updates—never adds duplicate scripts.
 */
export function useAdSenseHeadSync(siteSettings: SiteSettings) {
  const enabled = siteSettings.adsenseEnabled !== false;
  const rawClient = (siteSettings.adsenseClientId || DEFAULT_ADSENSE_CLIENT_ID).trim();
  const validClient = isValidAdClientId(rawClient) ? rawClient : '';

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const existing = Array.from(
      document.querySelectorAll<HTMLScriptElement>(
        'script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]'
      )
    );

    if (!enabled || !validClient) {
      for (const el of existing) {
        el.remove();
      }
      return;
    }

    const expectedSrc = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${validClient}`;
    const matching = existing.find((el) => el.getAttribute('src') === expectedSrc);

    if (matching) {
      for (const el of existing) {
        if (el !== matching) el.remove();
      }
      return;
    }

    for (const el of existing) {
      el.remove();
    }

    const script = document.createElement('script');
    script.async = true;
    script.src = expectedSrc;
    script.crossOrigin = 'anonymous';
    document.head.appendChild(script);
  }, [enabled, validClient]);
}

interface AdSenseSlotProps {
  placementId: AdPlacementId;
  siteSettings: SiteSettings;
  isActiveMock?: boolean;
  className?: string;
}

export function AdSenseSlot({
  placementId,
  siteSettings,
  isActiveMock = false,
  className = '',
}: AdSenseSlotProps) {
  const insRef = useRef<HTMLModElement | null>(null);
  const pushedKeyRef = useRef<string>('');

  const enabled = siteSettings.adsenseEnabled !== false;
  const clientId = (siteSettings.adsenseClientId || DEFAULT_ADSENSE_CLIENT_ID).trim();
  const hideForMock = isActiveMock && siteSettings.adsHideDuringMock !== false;

  const placements =
    Array.isArray(siteSettings.adsPlacements) && siteSettings.adsPlacements.length > 0
      ? siteSettings.adsPlacements
      : DEFAULT_AD_PLACEMENTS;
  const slot = placements.find((p) => p.id === placementId);
  const cleanSlotId = (slot?.slotId || '').replace(/\D+/g, '');
  const canRenderUnit =
    enabled &&
    !hideForMock &&
    isValidAdClientId(clientId) &&
    Boolean(slot?.enabled) &&
    /^\d{6,24}$/.test(cleanSlotId);

  const renderKey = canRenderUnit
    ? `${clientId}:${cleanSlotId}:${slot?.format || 'auto'}:${siteSettings.adsTestMode ? '1' : '0'}`
    : '';

  useEffect(() => {
    if (!canRenderUnit || !renderKey || !insRef.current) return;
    if (pushedKeyRef.current === renderKey) return;
    if (insRef.current.getAttribute('data-adsbygoogle-status')) {
      pushedKeyRef.current = renderKey;
      return;
    }
    try {
      pushedKeyRef.current = renderKey;
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch {
      // AdSense script still initializing or ad-blocker active; ignore safely
    }
  }, [canRenderUnit, renderKey]);

  if (!canRenderUnit || !slot) {
    return null;
  }

  return (
    <div
      className={`rounded-2xl border rkx-border rkx-surface/60 px-3 py-2.5 overflow-hidden ${className}`}
      aria-label="Sponsored Advertisement"
    >
      <div className="flex items-center justify-between mb-1.5 px-1">
        <span className="text-[10px] font-bold uppercase tracking-[0.16em] rkx-text-muted opacity-70">
          Advertisement
        </span>
        {siteSettings.adsTestMode && (
          <span className="text-[10px] font-mono-tabular text-amber-500 font-bold">
            TEST MODE
          </span>
        )}
      </div>
      <div className="min-h-[90px] w-full flex items-center justify-center overflow-hidden">
        <ins
          ref={insRef}
          key={renderKey}
          className="adsbygoogle"
          style={{ display: 'block', width: '100%' }}
          data-ad-client={clientId}
          data-ad-slot={cleanSlotId}
          data-ad-format={slot.format || 'auto'}
          data-full-width-responsive={slot.responsive !== false ? 'true' : 'false'}
          {...(siteSettings.adsTestMode ? { 'data-adtest': 'on' } : {})}
        />
      </div>
    </div>
  );
}
