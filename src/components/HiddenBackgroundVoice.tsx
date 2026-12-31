import { useEffect, useRef } from 'react';
import type { BackgroundVoiceSlot } from '../types/raavankingx';

interface HiddenBackgroundVoiceProps {
  /** Whether the target screen (loading or key verification) is currently active */
  active: boolean;
  /** Slot config uploaded from Admin Panel */
  slot: BackgroundVoiceSlot | null | undefined;
  /** Unique slot key so loading and key-verify track one-time play independently */
  slotKey: 'loading' | 'key_verify';
}

function getPlayedStorageKey(slotKey: string, audioUrl: string): string {
  return `rkx_voice_once_${slotKey}_${audioUrl}`;
}

function hasAlreadyPlayed(storageKey: string): boolean {
  if (!storageKey) return false;
  try {
    return localStorage.getItem(storageKey) === '1';
  } catch {
    return false;
  }
}

function markPlayed(storageKey: string) {
  if (!storageKey) return;
  try {
    localStorage.setItem(storageKey, '1');
  } catch {
    // ignore storage errors
  }
}

function tryResumeAudioContext() {
  try {
    const W = window as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const Ctx = W.AudioContext || W.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    void ctx.close().catch(() => undefined);
  } catch {
    // ignore
  }
}

/**
 * Completely invisible background voice player using a real hidden <audio autoPlay playsInline>
 * element. Zero visible controls or prompts on the visitor screen.
 * Retries immediately on load, metadata/canplay events, AudioContext resume, and earliest
 * browser-allowed interaction. Strictly plays once per visitor by default.
 */
export function HiddenBackgroundVoice({ active, slot, slotKey }: HiddenBackgroundVoiceProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const finishedOnceRef = useRef<boolean>(false);
  const startedRef = useRef<boolean>(false);

  const enabled = Boolean(slot?.enabled && slot?.audioUrl);
  const audioUrl = enabled ? slot!.audioUrl : '';
  const volume = Math.max(0, Math.min(1, (slot?.volume ?? 100) / 100));
  const playOnceOnly = slot?.playOnceOnly !== false;
  const loop = playOnceOnly ? false : Boolean(slot?.loop);
  const continueAfterScreen = Boolean(slot?.continueAfterScreen);
  const storageKey = audioUrl ? getPlayedStorageKey(slotKey, audioUrl) : '';

  // Reset completion tracking when a new audio file URL is uploaded
  useEffect(() => {
    finishedOnceRef.current = false;
    startedRef.current = false;
  }, [audioUrl]);

  // Live-update volume & loop
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.volume = volume;
    el.loop = loop;
  }, [volume, loop, audioUrl]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;

    // Already played once for this visitor — stay silent forever for this audio
    if (playOnceOnly && (finishedOnceRef.current || hasAlreadyPlayed(storageKey))) {
      finishedOnceRef.current = true;
      el.pause();
      return;
    }

    // Leaving the target screen: stop unless allowed to finish naturally
    if (!active) {
      if (!continueAfterScreen) {
        el.pause();
        el.currentTime = 0;
        startedRef.current = false;
      }
      return;
    }

    el.volume = volume;
    el.loop = loop;
    el.muted = false;

    let cleanedUp = false;
    let attempting = false;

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
        document.removeEventListener(evtName, onUnlockEvent, true);
      }
      for (const evtName of winEvents) {
        window.removeEventListener(evtName, onUnlockEvent, true);
      }
      for (const evtName of mediaEvents) {
        el.removeEventListener(evtName, onMediaReady);
      }
    };

    const handleEnded = () => {
      if (playOnceOnly || !el.loop) {
        finishedOnceRef.current = true;
        startedRef.current = false;
        if (playOnceOnly) {
          markPlayed(storageKey);
        }
        el.pause();
        el.currentTime = 0;
        detachAll();
      }
    };
    el.addEventListener('ended', handleEnded);

    const tryPlay = () => {
      if (cleanedUp || attempting || startedRef.current) return;
      if (!active && !continueAfterScreen) return;
      if (playOnceOnly && (finishedOnceRef.current || hasAlreadyPlayed(storageKey))) {
        detachAll();
        return;
      }
      if (finishedOnceRef.current && !loop) return;

      attempting = true;
      el.muted = false;
      el.volume = volume;
      tryResumeAudioContext();

      const promise = el.play();
      if (promise && typeof promise.then === 'function') {
        promise
          .then(() => {
            attempting = false;
            if (cleanedUp) return;
            // Verify unmuted playback actually remained active
            if (!el.paused && !el.muted) {
              startedRef.current = true;
              detachAll();
              if (playOnceOnly) {
                markPlayed(storageKey);
              }
            }
          })
          .catch(() => {
            attempting = false;
            // Browser blocked unmuted autoplay before first interaction — keep listeners armed silently
          });
      } else {
        attempting = false;
      }
    };

    const onMediaReady = () => {
      tryPlay();
    };

    const onUnlockEvent = () => {
      if (document.visibilityState === 'hidden') return;
      tryPlay();
    };

    // Arm media-ready & earliest unlock listeners before attempting immediately
    for (const evtName of mediaEvents) {
      el.addEventListener(evtName, onMediaReady);
    }
    for (const evtName of docEvents) {
      document.addEventListener(evtName, onUnlockEvent, { capture: true, passive: true });
    }
    for (const evtName of winEvents) {
      window.addEventListener(evtName, onUnlockEvent, { capture: true, passive: true });
    }

    tryPlay();

    // Quick retry wave for slow networks or desktop tabs becoming active
    const t1 = window.setTimeout(tryPlay, 250);
    const t2 = window.setTimeout(tryPlay, 800);

    return () => {
      cleanedUp = true;
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      el.removeEventListener('ended', handleEnded);
      detachAll();
    };
  }, [active, audioUrl, continueAfterScreen, loop, playOnceOnly, slotKey, storageKey, volume]);

  if (!audioUrl) return null;
  if (playOnceOnly && (finishedOnceRef.current || hasAlreadyPlayed(storageKey))) {
    return null;
  }

  return (
    <audio
      ref={audioRef}
      src={audioUrl}
      autoPlay
      playsInline
      preload="auto"
      className="hidden"
      aria-hidden="true"
    />
  );
}
