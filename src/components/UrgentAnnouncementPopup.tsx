import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  Heart,
  Info,
  Siren,
  X,
} from 'lucide-react';
import { safeHref } from '../lib/url';
import type { PublicAnnouncementItem } from '../types/raavankingx';

interface UrgentAnnouncementPopupProps {
  announcements: PublicAnnouncementItem[];
  open: boolean;
  brandName: string;
  previewMode?: boolean;
  onClose: (seenIds: string[]) => void;
  onToggleLike: (id: string) => Promise<void>;
  onEngage?: (id: string, action: 'view' | 'audio_play') => void;
}

function getAnnouncementVoiceKey(id: string, publishedAt: string): string {
  return `rkx_voice_once_ann_${id}_${publishedAt || 'v1'}`;
}

function hasAnnouncementVoicePlayed(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function markAnnouncementVoicePlayed(key: string) {
  try {
    localStorage.setItem(key, '1');
  } catch {
    // ignore storage errors
  }
}

function formatPublishedAgo(iso: string): string {
  if (!iso) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

export function UrgentAnnouncementPopup({
  announcements,
  open,
  brandName,
  previewMode = false,
  onClose,
  onToggleLike,
  onEngage,
}: UrgentAnnouncementPopupProps) {
  const [index, setIndex] = useState(0);
  const [closeCountdown, setCloseCountdown] = useState(0);
  const [likePending, setLikePending] = useState(false);
  const [likePopKey, setLikePopKey] = useState(0);

  // Completely invisible background audio ref (no visible player UI)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const viewedIdsRef = useRef<Set<string>>(new Set());
  const playedIdsRef = useRef<Set<string>>(new Set());

  const safeIndex = announcements.length > 0 ? Math.min(index, announcements.length - 1) : 0;
  const current = announcements[safeIndex] || null;

  useEffect(() => {
    if (!open) {
      setIndex(0);
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
        audioRef.current = null;
      }
      viewedIdsRef.current.clear();
      playedIdsRef.current.clear();
    }
  }, [open]);

  // Countdown lock before close unlocks (for critical urgent notices)
  useEffect(() => {
    if (!open || !current || previewMode) {
      setCloseCountdown(0);
      return;
    }
    const delay = current.closeDelaySeconds > 0 ? Math.min(15, current.closeDelaySeconds) : 0;
    if (delay <= 0) {
      setCloseCountdown(0);
      return;
    }
    setCloseCountdown(delay);
    const timer = window.setInterval(() => {
      setCloseCountdown((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, current?.id, current?.closeDelaySeconds, previewMode]);

  // Track view once per popup session
  useEffect(() => {
    if (!open || !current || previewMode || !onEngage) return;
    if (!viewedIdsRef.current.has(current.id)) {
      viewedIdsRef.current.add(current.id);
      onEngage(current.id, 'view');
    }
  }, [open, current?.id, onEngage, previewMode]);

  // Hidden background voice playback — real <audio autoPlay playsInline> with zero visible player UI
  useEffect(() => {
    const el = audioRef.current;
    if (!open || !current?.audioUrl || current.autoPlayAudio === false || !el) return;

    const onceKey = getAnnouncementVoiceKey(current.id, current.publishedAt);
    if (!previewMode && hasAnnouncementVoicePlayed(onceKey)) {
      el.pause();
      return;
    }

    el.loop = false;
    el.volume = 1;
    el.muted = false;

    let cleanedUp = false;
    let attempting = false;
    let started = false;
    const docEvents: Array<keyof DocumentEventMap> = [
      'pointerdown',
      'touchstart',
      'touchend',
      'mousedown',
      'click',
      'keydown',
      'visibilitychange',
    ];
    const winEvents: Array<keyof WindowEventMap> = ['scroll', 'wheel', 'focus'];
    const mediaEvents: Array<keyof HTMLMediaElementEventMap> = [
      'loadedmetadata',
      'canplay',
      'canplaythrough',
    ];

    const detachAll = () => {
      for (const evtName of docEvents) {
        document.removeEventListener(evtName, onFirstGesture, true);
      }
      for (const evtName of winEvents) {
        window.removeEventListener(evtName, onFirstGesture, true);
      }
      for (const evtName of mediaEvents) {
        el.removeEventListener(evtName, onMediaReady);
      }
    };

    const handleEnded = () => {
      if (!previewMode) {
        markAnnouncementVoicePlayed(onceKey);
      }
      el.pause();
      el.currentTime = 0;
      detachAll();
    };
    el.addEventListener('ended', handleEnded);

    const tryPlay = () => {
      if (cleanedUp || attempting || started) return;
      if (!previewMode && hasAnnouncementVoicePlayed(onceKey)) {
        detachAll();
        return;
      }
      attempting = true;
      el.muted = false;
      el.volume = 1;
      try {
        const W = window as unknown as {
          AudioContext?: typeof AudioContext;
          webkitAudioContext?: typeof AudioContext;
        };
        const Ctx = W.AudioContext || W.webkitAudioContext;
        if (Ctx) {
          const ctx = new Ctx();
          if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
          void ctx.close().catch(() => undefined);
        }
      } catch {
        // ignore
      }
      const promise = el.play();
      if (promise && typeof promise.then === 'function') {
        promise
          .then(() => {
            attempting = false;
            if (cleanedUp || el.paused || el.muted) return;
            started = true;
            detachAll();
            if (!previewMode) {
              markAnnouncementVoicePlayed(onceKey);
              if (onEngage && !playedIdsRef.current.has(current.id)) {
                playedIdsRef.current.add(current.id);
                onEngage(current.id, 'audio_play');
              }
            }
          })
          .catch(() => {
            attempting = false;
          });
      } else {
        attempting = false;
      }
    };

    const onMediaReady = () => {
      tryPlay();
    };

    const onFirstGesture = () => {
      if (document.visibilityState === 'hidden') return;
      tryPlay();
    };

    for (const evtName of mediaEvents) {
      el.addEventListener(evtName, onMediaReady);
    }
    for (const evtName of docEvents) {
      document.addEventListener(evtName, onFirstGesture, { capture: true, passive: true });
    }
    for (const evtName of winEvents) {
      window.addEventListener(evtName, onFirstGesture, { capture: true, passive: true });
    }

    tryPlay();
    const t1 = window.setTimeout(tryPlay, 250);
    const t2 = window.setTimeout(tryPlay, 800);

    return () => {
      cleanedUp = true;
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      el.removeEventListener('ended', handleEnded);
      detachAll();
      el.pause();
    };
  }, [open, current?.id, current?.audioUrl, current?.autoPlayAudio, current?.publishedAt, onEngage, previewMode]);

  const handleLikeClick = async () => {
    if (!current || likePending) return;
    setLikePending(true);
    setLikePopKey((k) => k + 1);
    try {
      await onToggleLike(current.id);
    } finally {
      setLikePending(false);
    }
  };

  const handleDismiss = () => {
    if (closeCountdown > 0 && !previewMode) return;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.src = '';
      audioRef.current = null;
    }
    onClose(announcements.map((a) => `${a.id}:${a.publishedAt}`));
  };

  if (!open || !current) return null;

  const isUrgent = current.priority === 'urgent';
  const fastBlink = Boolean(current.blinkFast);
  const canClose = previewMode || (current.dismissible && closeCountdown === 0) || (!current.dismissible && closeCountdown === 0);

  const theme = isUrgent
    ? {
        backdrop: fastBlink ? 'rkx-urgent-backdrop backdrop-blur-md' : 'bg-rose-950/75 backdrop-blur-md',
        cardAnim: fastBlink ? 'rkx-blink-urgent-fast' : 'border-rose-500 shadow-[0_24px_80px_rgba(220,38,38,0.45)]',
        headerBar: fastBlink ? 'rkx-urgent-header-flash text-white' : 'bg-rose-600 text-white',
        badgeText: 'URGENT ALERT',
        icon: Siren,
        ctaBtn: 'bg-rose-600 hover:bg-rose-500 text-white',
      }
    : current.priority === 'warning'
      ? {
          backdrop: 'bg-black/78 backdrop-blur-md',
          cardAnim: fastBlink ? 'rkx-blink-gold' : 'border-amber-400/75 shadow-[0_24px_80px_rgba(245,158,11,0.3)]',
          headerBar: 'bg-amber-500 text-slate-950',
          badgeText: 'IMPORTANT WARNING',
          icon: AlertTriangle,
          ctaBtn: 'bg-amber-500 hover:bg-amber-400 text-slate-950',
        }
      : current.priority === 'success'
        ? {
            backdrop: 'bg-black/78 backdrop-blur-md',
            cardAnim: 'border-emerald-400/75 shadow-[0_24px_80px_rgba(16,185,129,0.3)]',
            headerBar: 'bg-emerald-600 text-white',
            badgeText: 'GOOD NEWS',
            icon: CheckCircle2,
            ctaBtn: 'bg-emerald-600 hover:bg-emerald-500 text-white',
          }
        : {
            backdrop: 'bg-black/78 backdrop-blur-md',
            cardAnim: fastBlink ? 'rkx-blink-cyan' : 'border-cyan-400/70 shadow-[0_24px_80px_rgba(6,182,212,0.28)]',
            headerBar: 'bg-cyan-600 text-white',
            badgeText: 'ANNOUNCEMENT',
            icon: Info,
            ctaBtn: 'bg-cyan-600 hover:bg-cyan-500 text-white',
          };

  const Icon = theme.icon;
  const ctaLink = safeHref(current.ctaUrl);

  return (
    <div
      className={`fixed inset-0 z-[90] flex items-center justify-center p-3.5 sm:p-5 ${theme.backdrop}`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="rkx-live-announcement-title"
    >
      <div
        className={`relative w-full max-w-lg rounded-[26px] border-[3px] rkx-card-flat overflow-hidden flex flex-col max-h-[92vh] ${theme.cardAnim}`}
      >
        {/* Top Urgent/Priority Flashing Strip */}
        <div className={`px-4 py-2.5 flex items-center justify-between gap-2 shrink-0 ${theme.headerBar}`}>
          <div className="flex items-center gap-2 min-w-0">
            <span className={`inline-flex h-7 w-7 items-center justify-center rounded-full bg-white/20 shrink-0 ${fastBlink ? 'rkx-blink-fast' : ''}`}>
              <Icon className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full bg-white ${fastBlink ? 'rkx-blink-fast' : ''}`} />
                <span className="text-[11px] font-black uppercase tracking-[0.12em] truncate">
                  {theme.badgeText}
                </span>
                {current.pinned && (
                  <span className="rounded bg-black/25 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider">
                    PINNED
                  </span>
                )}
              </div>
              <p className="text-[10px] font-semibold opacity-90 truncate">
                {brandName} {current.publishedAt ? `• ${formatPublishedAgo(current.publishedAt)}` : ''}
                {previewMode ? ' • ADMIN PREVIEW' : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {announcements.length > 1 && (
              <div className="flex items-center gap-1 rounded-full bg-black/25 px-1.5 py-0.5 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setIndex((i) => (i - 1 + announcements.length) % announcements.length)}
                  aria-label="Previous announcement"
                  className="p-0.5 hover:opacity-80"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="tabular-nums px-0.5">
                  {safeIndex + 1}/{announcements.length}
                </span>
                <button
                  type="button"
                  onClick={() => setIndex((i) => (i + 1) % announcements.length)}
                  aria-label="Next announcement"
                  className="p-0.5 hover:opacity-80"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleDismiss}
              disabled={!canClose}
              aria-label="Close announcement"
              className="rounded-xl bg-black/25 hover:bg-black/40 disabled:opacity-50 px-2 py-1.5 text-[11px] font-bold transition-colors flex items-center gap-1"
            >
              {closeCountdown > 0 && !previewMode ? (
                <>
                  <Clock className="h-3.5 w-3.5" />
                  {closeCountdown}s
                </>
              ) : (
                <X className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto flex-1">
          {current.imageUrl && (
            <div className="border-b rkx-border rkx-surface">
              <img
                src={current.imageUrl}
                alt={current.title}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
                className="w-full max-h-52 object-cover"
              />
            </div>
          )}

          <div className="p-5 sm:p-6 space-y-4">
            <h2
              id="rkx-live-announcement-title"
              className={`font-display text-lg sm:text-2xl font-extrabold leading-snug ${
                isUrgent ? 'text-rose-600 dark:text-rose-400' : 'rkx-text-primary'
              }`}
            >
              {current.title}
            </h2>

            {current.message && (
              <div className="rounded-2xl border rkx-border rkx-surface p-4 text-sm rkx-text-primary whitespace-pre-line leading-relaxed max-h-48 overflow-y-auto">
                {current.message}
              </div>
            )}

            {/* Announcement voice plays completely hidden in background — zero visible player UI */}
            {current.audioUrl && current.autoPlayAudio !== false && (
              <audio
                ref={audioRef}
                src={current.audioUrl}
                autoPlay
                playsInline
                preload="auto"
                className="hidden"
                aria-hidden="true"
              />
            )}

            {/* Like Row + Stats + Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t rkx-border">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleLikeClick()}
                  disabled={likePending}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-extrabold transition-all active:scale-95 ${
                    current.likedByMe
                      ? 'bg-rose-500 text-white border-rose-500 shadow-[0_6px_18px_rgba(244,63,94,0.4)]'
                      : 'rkx-surface border-rose-500/35 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10'
                  }`}
                >
                  <Heart
                    key={likePopKey}
                    className={`h-4 w-4 ${current.likedByMe ? 'fill-current' : ''} ${likePopKey > 0 ? 'rkx-like-pop' : ''}`}
                  />
                  <span>{current.likedByMe ? 'Liked' : 'Like'}</span>
                  <span className="rounded-lg bg-black/15 px-1.5 py-0.5 text-xs tabular-nums">
                    {current.likesCount.toLocaleString('en-IN')}
                  </span>
                </button>

                {current.viewsCount > 0 && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold rkx-text-muted tabular-nums">
                    <Eye className="h-3.5 w-3.5" />
                    {current.viewsCount.toLocaleString('en-IN')}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 ml-auto">
                {ctaLink && current.ctaLabel && (
                  <a
                    href={ctaLink}
                    target={ctaLink.startsWith('/') ? undefined : '_blank'}
                    rel={ctaLink.startsWith('/') ? undefined : 'noopener noreferrer'}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold shadow-sm hover:opacity-95 ${theme.ctaBtn}`}
                  >
                    {current.ctaLabel}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}

                <button
                  type="button"
                  onClick={handleDismiss}
                  disabled={!canClose}
                  className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-4 py-2 text-xs sm:text-sm font-bold rkx-text-primary hover:opacity-90 disabled:opacity-50 transition-opacity"
                >
                  {closeCountdown > 0 && !previewMode ? (
                    <>
                      <BellRing className="h-3.5 w-3.5" />
                      Wait {closeCountdown}s
                    </>
                  ) : (
                    'Got It'
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
