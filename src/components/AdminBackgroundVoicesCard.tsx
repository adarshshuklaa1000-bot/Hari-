import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  EyeOff,
  KeyRound,
  Loader2,
  Mic,
  Save,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
} from 'lucide-react';
import type { BackgroundVoiceSettings, BackgroundVoiceSlot } from '../types/raavankingx';

interface AdminBackgroundVoicesCardProps {
  adminFetch: (path: string, init?: RequestInit) => Promise<Record<string, unknown>>;
}

type SlotKey = 'loadingVoice' | 'keyVerifyVoice';

function defaultSlot(loop: boolean, continueAfterScreen: boolean): BackgroundVoiceSlot {
  return {
    enabled: false,
    audioUrl: '',
    audioMimeType: '',
    audioFileName: '',
    audioDurationSec: 0,
    volume: 100,
    loop,
    playOnceOnly: true,
    continueAfterScreen,
    updatedAt: '',
  };
}

function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed reading audio file.'));
    reader.readAsDataURL(file);
  });
}

function getAudioDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const a = new Audio();
    a.preload = 'metadata';
    const done = (v: number) => resolve(Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
    a.onloadedmetadata = () => done(a.duration);
    a.onerror = () => done(0);
    a.src = url;
  });
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function AdminBackgroundVoicesCard({ adminFetch }: AdminBackgroundVoicesCardProps) {
  const [settings, setSettings] = useState<BackgroundVoiceSettings>({
    loadingVoice: defaultSlot(false, true),
    keyVerifyVoice: defaultSlot(false, false),
    updatedAt: '',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingSlot, setUploadingSlot] = useState<SlotKey | null>(null);
  const [recordingSlot, setRecordingSlot] = useState<SlotKey | null>(null);
  const [recordingSec, setRecordingSec] = useState(0);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadingFileRef = useRef<HTMLInputElement | null>(null);
  const verifyFileRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const recStartRef = useRef<number>(0);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFetch('/api/admin/voice-settings');
      const vs = res.voiceSettings as BackgroundVoiceSettings | undefined;
      if (vs && typeof vs === 'object') {
        setSettings({
          loadingVoice: { ...defaultSlot(false, true), ...(vs.loadingVoice || {}) },
          keyVerifyVoice: { ...defaultSlot(false, false), ...(vs.keyVerifyVoice || {}) },
          updatedAt: vs.updatedAt || '',
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load background voice settings.');
    } finally {
      setLoading(false);
    }
  }, [adminFetch]);

  useEffect(() => {
    void loadSettings();
    return () => {
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, [loadSettings]);

  const persistSlotSettings = useCallback(
    async (next: BackgroundVoiceSettings, successMsg: string) => {
      setSaving(true);
      setError('');
      setNotice('');
      try {
        const res = await adminFetch('/api/admin/voice-settings', {
          method: 'PUT',
          body: JSON.stringify({
            loadingVoice: next.loadingVoice,
            keyVerifyVoice: next.keyVerifyVoice,
          }),
        });
        if (res.voiceSettings) {
          setSettings(res.voiceSettings as BackgroundVoiceSettings);
        } else {
          setSettings(next);
        }
        setNotice(successMsg);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to save background voice settings.');
      } finally {
        setSaving(false);
      }
    },
    [adminFetch]
  );

  const uploadAudioToSlot = useCallback(
    async (slotKey: SlotKey, blob: Blob, fileName: string, knownDuration = 0) => {
      if (blob.size > 8 * 1024 * 1024) {
        setError('Audio file must be under 8 MB.');
        return;
      }
      setUploadingSlot(slotKey);
      setError('');
      setNotice('');
      try {
        const dataUrl = await fileToDataUrl(blob);
        const objUrl = URL.createObjectURL(blob);
        const durationSec = knownDuration > 0 ? knownDuration : await getAudioDuration(objUrl);
        URL.revokeObjectURL(objUrl);

        const res = await adminFetch('/api/admin/upload-audio', {
          method: 'POST',
          body: JSON.stringify({ dataUrl, fileName, durationSec }),
        });

        const updatedSlot: BackgroundVoiceSlot = {
          ...settings[slotKey],
          enabled: true,
          audioUrl: String(res.url || ''),
          audioMimeType: String(res.mimeType || blob.type || ''),
          audioFileName: String(res.fileName || fileName),
          audioDurationSec: Number(res.durationSec || durationSec || 0),
          updatedAt: new Date().toISOString(),
        };
        const nextSettings: BackgroundVoiceSettings = {
          ...settings,
          [slotKey]: updatedSlot,
          updatedAt: updatedSlot.updatedAt,
        };
        setSettings(nextSettings);
        await persistSlotSettings(
          nextSettings,
          `${slotKey === 'loadingVoice' ? 'Loading Screen' : 'Key Verification'} voice uploaded & turned ON (hidden from visitors)!`
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Voice upload failed.');
      } finally {
        setUploadingSlot(null);
      }
    },
    [adminFetch, persistSlotSettings, settings]
  );

  const handleFileChange = async (slotKey: SlotKey, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await uploadAudioToSlot(slotKey, file, file.name);
  };

  const handleStartRecord = async (slotKey: SlotKey) => {
    setError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError('Microphone recording is not supported here. Please upload an MP3/WAV/M4A file.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      recordedChunksRef.current = [];
      recorder.ondataavailable = (evt) => {
        if (evt.data && evt.data.size > 0) recordedChunksRef.current.push(evt.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recTimerRef.current) {
          window.clearInterval(recTimerRef.current);
          recTimerRef.current = null;
        }
        const elapsed = Math.max(1, Math.round((Date.now() - recStartRef.current) / 1000));
        setRecordingSlot(null);
        setRecordingSec(0);
        const type = recorder.mimeType || 'audio/webm';
        const blob = new Blob(recordedChunksRef.current, { type });
        if (blob.size < 400) {
          setError('Recording was too short. Please try again.');
          return;
        }
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        const label = slotKey === 'loadingVoice' ? 'loading-voice' : 'key-verify-voice';
        await uploadAudioToSlot(slotKey, blob, `${label}-${Date.now().toString().slice(-5)}.${ext}`, elapsed);
      };
      mediaRecorderRef.current = recorder;
      recStartRef.current = Date.now();
      setRecordingSlot(slotKey);
      setRecordingSec(0);
      recorder.start();
      recTimerRef.current = window.setInterval(() => {
        setRecordingSec(Math.floor((Date.now() - recStartRef.current) / 1000));
      }, 500);
    } catch {
      setError('Microphone permission denied. Please allow mic access or upload an audio file.');
    }
  };

  const handleStopRecord = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleRemoveAudio = (slotKey: SlotKey) => {
    setSettings((prev) => ({
      ...prev,
      [slotKey]: {
        ...prev[slotKey],
        enabled: false,
        audioUrl: '',
        audioMimeType: '',
        audioFileName: '',
        audioDurationSec: 0,
      },
    }));
  };

  const updateSlotField = <K extends keyof BackgroundVoiceSlot>(
    slotKey: SlotKey,
    field: K,
    value: BackgroundVoiceSlot[K]
  ) => {
    setSettings((prev) => ({
      ...prev,
      [slotKey]: { ...prev[slotKey], [field]: value },
    }));
  };

  const renderSlotCard = (
    slotKey: SlotKey,
    title: string,
    subtitle: string,
    icon: React.ReactNode,
    accentClass: string,
    fileRef: React.RefObject<HTMLInputElement | null>
  ) => {
    const slot = settings[slotKey];
    const isUploading = uploadingSlot === slotKey;
    const isRec = recordingSlot === slotKey;
    const isLoadingSlot = slotKey === 'loadingVoice';

    return (
      <div className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${accentClass}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-black/15 dark:bg-white/10 flex items-center justify-center shrink-0">
              {icon}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h4 className="text-sm sm:text-base font-extrabold rkx-text-primary">{title}</h4>
                <span className="inline-flex items-center gap-1 rounded-md bg-slate-900/15 dark:bg-white/15 px-2 py-0.5 text-[10px] font-bold rkx-text-primary">
                  <EyeOff className="h-3 w-3" />
                  Hidden From Visitors
                </span>
              </div>
              <p className="text-xs rkx-text-muted mt-0.5">{subtitle}</p>
            </div>
          </div>

          <label className="inline-flex items-center gap-2 rounded-xl border rkx-border rkx-surface px-3 py-1.5 text-xs font-extrabold cursor-pointer select-none shrink-0">
            <input
              type="checkbox"
              checked={slot.enabled}
              onChange={(e) => updateSlotField(slotKey, 'enabled', e.target.checked)}
              className="accent-emerald-500 h-4 w-4"
            />
            <span className={slot.enabled && slot.audioUrl ? 'text-emerald-600 dark:text-emerald-400' : 'rkx-text-muted'}>
              {slot.enabled && slot.audioUrl ? 'ON (Active)' : 'OFF'}
            </span>
          </label>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="audio/*,.mp3,.wav,.ogg,.m4a,.webm"
          onChange={(e) => void handleFileChange(slotKey, e)}
          className="hidden"
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isUploading || recordingSlot !== null}
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-3.5 py-2 text-xs font-bold rkx-text-primary hover:opacity-90 disabled:opacity-50"
          >
            {isUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            Upload Audio
          </button>

          {!isRec ? (
            <button
              type="button"
              disabled={isUploading || recordingSlot !== null}
              onClick={() => void handleStartRecord(slotKey)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white px-3.5 py-2 text-xs font-bold disabled:opacity-50"
            >
              <Mic className="h-3.5 w-3.5" />
              Record Voice
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStopRecord}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-700 text-white px-3.5 py-2 text-xs font-extrabold rkx-blink-fast"
            >
              <Square className="h-3 w-3 fill-current" />
              Stop ({fmtSec(recordingSec)})
            </button>
          )}

          {slot.audioUrl && (
            <button
              type="button"
              onClick={() => handleRemoveAudio(slotKey)}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-500/40 px-3 py-2 text-xs font-bold text-rose-500 hover:bg-rose-500/10"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove
            </button>
          )}
        </div>

        {slot.audioUrl ? (
          <div className="rounded-xl border rkx-border rkx-surface p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold rkx-text-primary">
              <span className="truncate flex items-center gap-1.5">
                <Volume2 className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                {slot.audioFileName || 'Uploaded voice'}
              </span>
              {slot.audioDurationSec > 0 && (
                <span className="tabular-nums rkx-text-muted shrink-0">{fmtSec(slot.audioDurationSec)}</span>
              )}
            </div>
            <audio controls src={slot.audioUrl} className="w-full h-8" />
          </div>
        ) : (
          <div className="rounded-xl border border-dashed rkx-border px-3 py-2.5 text-[11px] rkx-text-muted">
            No voice uploaded yet. Upload MP3/WAV/OGG/M4A/WebM (max 8 MB) or record live from mic.
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-bold rkx-text-muted">
              <span>Volume</span>
              <span className="tabular-nums rkx-text-primary">{slot.volume}%</span>
            </div>
            <input
              type="range"
              min={10}
              max={100}
              value={slot.volume}
              onChange={(e) => updateSlotField(slotKey, 'volume', Number(e.target.value))}
              className="w-full accent-cyan-500"
            />
          </div>

          <div className="flex flex-col gap-1.5 justify-center">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-emerald-600 dark:text-emerald-400 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={slot.playOnceOnly !== false}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setSettings((prev) => ({
                    ...prev,
                    [slotKey]: {
                      ...prev[slotKey],
                      playOnceOnly: checked,
                      ...(checked ? { loop: false } : {}),
                    },
                  }));
                }}
                className="accent-emerald-500 h-3.5 w-3.5"
              />
              <span>Play only once (then stop)</span>
            </label>
            <label
              className={`inline-flex items-center gap-2 text-xs font-semibold select-none ${
                slot.playOnceOnly !== false
                  ? 'opacity-45 cursor-not-allowed rkx-text-muted'
                  : 'rkx-text-primary cursor-pointer'
              }`}
            >
              <input
                type="checkbox"
                disabled={slot.playOnceOnly !== false}
                checked={slot.playOnceOnly !== false ? false : slot.loop}
                onChange={(e) => updateSlotField(slotKey, 'loop', e.target.checked)}
                className="accent-cyan-500 h-3.5 w-3.5"
              />
              <span>Loop continuously</span>
            </label>
            {isLoadingSlot && (
              <label className="inline-flex items-center gap-2 text-xs font-semibold rkx-text-primary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(slot.continueAfterScreen)}
                  onChange={(e) => updateSlotField(slotKey, 'continueAfterScreen', e.target.checked)}
                  className="accent-cyan-500 h-3.5 w-3.5"
                />
                <span>Finish full voice after loading</span>
              </label>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="rounded-3xl border border-violet-500/35 bg-gradient-to-br from-violet-500/8 via-transparent to-cyan-500/8 p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base sm:text-lg font-extrabold rkx-text-primary flex items-center gap-2">
            <Volume2 className="h-5 w-5 text-violet-500" />
            Hidden Background Voices (2 Slots)
          </h3>
          <p className="text-xs rkx-text-muted mt-0.5">
            Both voices play automatically in the background with <strong>no player, icon, or button visible</strong> on the visitor screen.
          </p>
        </div>

        <button
          type="button"
          disabled={saving || uploadingSlot !== null || recordingSlot !== null || loading}
          onClick={() => void persistSlotSettings(settings, 'Background voice settings saved & synced live!')}
          className="inline-flex items-center gap-2 rounded-xl rkx-cta-primary px-4 py-2.5 text-xs sm:text-sm font-extrabold disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save Voices Live
        </button>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="font-bold underline">OK</button>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="font-bold underline">Dismiss</button>
        </div>
      )}

      {loading ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs rkx-text-muted">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading voice slots...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {renderSlotCard(
            'loadingVoice',
            '1. Loading Screen Voice',
            'Plays invisibly when the site opens on the loading screen.',
            <Sparkles className="h-5 w-5 text-cyan-500" />,
            'border-cyan-500/35 bg-cyan-500/6',
            loadingFileRef
          )}
          {renderSlotCard(
            'keyVerifyVoice',
            '2. Key Verification Voice',
            'Plays invisibly during Key Activation & verification steps.',
            <KeyRound className="h-5 w-5 text-violet-500" />,
            'border-violet-500/35 bg-violet-500/6',
            verifyFileRef
          )}
        </div>
      )}

      <p className="text-[11px] rkx-text-muted">
        Note: Some mobile browsers pause automatic sound until the visitor taps anywhere on the screen — our hidden player automatically unlocks silently on their very first tap with zero popup or icon shown.
      </p>
    </div>
  );
}
