import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  Heart,
  ImagePlus,
  Info,
  Loader2,
  Megaphone,
  Mic,
  Pause,
  Pin,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Send,
  Siren,
  Square,
  Trash2,
  Upload,
  Volume2,
  Zap,
} from 'lucide-react';
import type { AdminAnnouncementItem, AnnouncementPriority, PublicAnnouncementItem } from '../types/raavankingx';
import { AdminBackgroundVoicesCard } from './AdminBackgroundVoicesCard';
import { UrgentAnnouncementPopup } from './UrgentAnnouncementPopup';

interface AdminAnnouncementsTabProps {
  adminFetch: (path: string, init?: RequestInit) => Promise<Record<string, unknown>>;
  brandName: string;
}

interface AnnouncementFormState {
  id: string | null;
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
}

const EMPTY_FORM: AnnouncementFormState = {
  id: null,
  title: '',
  message: '',
  priority: 'urgent',
  blinkFast: true,
  autoPopup: true,
  dismissible: true,
  closeDelaySeconds: 0,
  imageUrl: '',
  audioUrl: '',
  audioMimeType: '',
  audioDurationSec: 0,
  audioFileName: '',
  autoPlayAudio: true,
  ctaLabel: '',
  ctaUrl: '',
  active: true,
  pinned: false,
  expiresAt: '',
};

function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed reading file.'));
    reader.readAsDataURL(file);
  });
}

function getAudioDuration(url: string): Promise<number> {
  return new Promise((resolve) => {
    const a = new Audio();
    a.preload = 'metadata';
    const done = (val: number) => {
      resolve(Number.isFinite(val) && val > 0 ? Math.round(val) : 0);
    };
    a.onloadedmetadata = () => done(a.duration);
    a.onerror = () => done(0);
    a.src = url;
  });
}

function formatDateShort(iso: string): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  return new Date(ms).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function AdminAnnouncementsTab({ adminFetch, brandName }: AdminAnnouncementsTabProps) {
  const [items, setItems] = useState<AdminAnnouncementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pushingId, setPushingId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const [form, setForm] = useState<AnnouncementFormState>(EMPTY_FORM);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  // Voice Recorder state
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const recStartRef = useRef<number>(0);

  // Preview popup state
  const [previewItem, setPreviewItem] = useState<PublicAnnouncementItem | null>(null);
  const [previewLiked, setPreviewLiked] = useState(false);

  const audioFileInputRef = useRef<HTMLInputElement | null>(null);
  const imageFileInputRef = useRef<HTMLInputElement | null>(null);

  const loadAnnouncements = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await adminFetch('/api/admin/announcements');
      if (Array.isArray(res.announcements)) {
        setItems(res.announcements as AdminAnnouncementItem[]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load announcements.');
    } finally {
      setLoading(false);
    }
  }, [adminFetch]);

  useEffect(() => {
    void loadAnnouncements();
    const timer = window.setInterval(() => void loadAnnouncements(true), 12000);
    return () => {
      window.clearInterval(timer);
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, [loadAnnouncements]);

  const stats = useMemo(() => {
    const now = Date.now();
    let activeLive = 0;
    let urgentLive = 0;
    let totalLikes = 0;
    let totalViews = 0;
    let totalPlays = 0;
    for (const a of items) {
      const expired = a.expiresAt ? Date.parse(a.expiresAt) <= now : false;
      if (a.active && !expired) {
        activeLive += 1;
        if (a.priority === 'urgent') urgentLive += 1;
      }
      totalLikes += a.likesCount || 0;
      totalViews += a.viewsCount || 0;
      totalPlays += a.audioPlaysCount || 0;
    }
    return { total: items.length, activeLive, urgentLive, totalLikes, totalViews, totalPlays };
  }, [items]);

  const uploadAudioBlob = useCallback(
    async (blob: Blob, fileName: string, knownDurationSec = 0) => {
      if (blob.size > 8 * 1024 * 1024) {
        setError('Voice/audio file must be under 8 MB.');
        return;
      }
      setUploadingAudio(true);
      setError('');
      try {
        const dataUrl = await fileToDataUrl(blob);
        const objectUrl = URL.createObjectURL(blob);
        const durationSec = knownDurationSec > 0 ? knownDurationSec : await getAudioDuration(objectUrl);
        URL.revokeObjectURL(objectUrl);
        const res = await adminFetch('/api/admin/upload-audio', {
          method: 'POST',
          body: JSON.stringify({ dataUrl, fileName, durationSec }),
        });
        setForm((prev) => ({
          ...prev,
          audioUrl: String(res.url || ''),
          audioMimeType: String(res.mimeType || blob.type || ''),
          audioDurationSec: Number(res.durationSec || durationSec || 0),
          audioFileName: String(res.fileName || fileName),
        }));
        setNotice(`Voice audio uploaded (${fileName}). Click Publish to send it live!`);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Audio upload failed.');
      } finally {
        setUploadingAudio(false);
      }
    },
    [adminFetch]
  );

  const handleAudioFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await uploadAudioBlob(file, file.name);
  };

  const handleImageFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 3.8 * 1024 * 1024) {
      setError('Image must be under 3.8 MB.');
      return;
    }
    setUploadingImage(true);
    setError('');
    try {
      const dataUrl = await fileToDataUrl(file);
      const res = await adminFetch('/api/admin/upload-image', {
        method: 'POST',
        body: JSON.stringify({ dataUrl, kind: 'announcement' }),
      });
      if (typeof res.url === 'string') {
        setForm((prev) => ({ ...prev, imageUrl: String(res.url) }));
        setNotice('Banner image uploaded!');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploadingImage(false);
    }
  };

  const handleStartRecording = async () => {
    setError('');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError('Voice recording is not supported in this browser. Please upload an MP3/WAV/M4A file.');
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
        const elapsedSec = Math.max(1, Math.round((Date.now() - recStartRef.current) / 1000));
        setIsRecording(false);
        setRecordingSec(0);
        const type = recorder.mimeType || 'audio/webm';
        const blob = new Blob(recordedChunksRef.current, { type });
        if (blob.size < 400) {
          setError('Recording was too short. Please record again.');
          return;
        }
        const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
        await uploadAudioBlob(blob, `admin-voice-${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}.${ext}`, elapsedSec);
      };
      mediaRecorderRef.current = recorder;
      recStartRef.current = Date.now();
      setRecordingSec(0);
      setIsRecording(true);
      recorder.start();
      recTimerRef.current = window.setInterval(() => {
        setRecordingSec(Math.floor((Date.now() - recStartRef.current) / 1000));
      }, 500);
    } catch {
      setError('Microphone permission denied. Please allow microphone access or upload an audio file.');
    }
  };

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const applyExpiryPreset = (hours: number) => {
    if (hours <= 0) {
      setForm((p) => ({ ...p, expiresAt: '' }));
      return;
    }
    const target = new Date(Date.now() + hours * 3600_000);
    const pad = (n: number) => String(n).padStart(2, '0');
    const localVal = `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}T${pad(target.getHours())}:${pad(target.getMinutes())}`;
    setForm((p) => ({ ...p, expiresAt: localVal }));
  };

  const handleSave = async (republishNow = false) => {
    setError('');
    setNotice('');
    if (!form.title.trim() && !form.message.trim() && !form.audioUrl) {
      setError('Please enter a title, message, or attach a voice audio.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim(),
        message: form.message.trim(),
        priority: form.priority,
        blinkFast: form.blinkFast,
        autoPopup: form.autoPopup,
        dismissible: form.dismissible,
        closeDelaySeconds: form.closeDelaySeconds,
        imageUrl: form.imageUrl.trim(),
        audioUrl: form.audioUrl.trim(),
        audioMimeType: form.audioMimeType,
        audioDurationSec: form.audioDurationSec,
        audioFileName: form.audioFileName,
        autoPlayAudio: form.autoPlayAudio,
        ctaLabel: form.ctaLabel.trim(),
        ctaUrl: form.ctaUrl.trim(),
        active: form.active,
        pinned: form.pinned,
        expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : '',
        ...(form.id ? { republish: republishNow } : {}),
      };
      if (form.id) {
        await adminFetch(`/api/admin/announcements/${encodeURIComponent(form.id)}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setNotice(republishNow ? 'Announcement updated & pushed live to all visitors!' : 'Announcement updated!');
      } else {
        await adminFetch('/api/admin/announcements', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setNotice(
          form.active
            ? 'Announcement published live! It is now blinking in the center of all visitor screens.'
            : 'Announcement saved as paused draft.'
        );
      }
      setForm(EMPTY_FORM);
      await loadAnnouncements(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save announcement.');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (item: AdminAnnouncementItem) => {
    let localExpiry = '';
    if (item.expiresAt) {
      const d = new Date(item.expiresAt);
      if (Number.isFinite(d.getTime())) {
        const pad = (n: number) => String(n).padStart(2, '0');
        localExpiry = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
      }
    }
    setForm({
      id: item.id,
      title: item.title,
      message: item.message,
      priority: item.priority,
      blinkFast: item.blinkFast,
      autoPopup: item.autoPopup,
      dismissible: item.dismissible,
      closeDelaySeconds: item.closeDelaySeconds,
      imageUrl: item.imageUrl,
      audioUrl: item.audioUrl,
      audioMimeType: item.audioMimeType,
      audioDurationSec: item.audioDurationSec,
      audioFileName: item.audioFileName,
      autoPlayAudio: item.autoPlayAudio,
      ctaLabel: item.ctaLabel,
      ctaUrl: item.ctaUrl,
      active: item.active,
      pinned: item.pinned,
      expiresAt: localExpiry,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePushLive = async (item: AdminAnnouncementItem) => {
    setPushingId(item.id);
    setError('');
    try {
      const res = await adminFetch(`/api/admin/announcements/${encodeURIComponent(item.id)}/push`, {
        method: 'POST',
      });
      const reached = Number(res.onlineReached || 0);
      setNotice(`Live popup pushed immediately! (${reached} online device${reached === 1 ? '' : 's'} reached)`);
      await loadAnnouncements(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to push popup.');
    } finally {
      setPushingId(null);
    }
  };

  const handleToggleActive = async (item: AdminAnnouncementItem) => {
    try {
      await adminFetch(`/api/admin/announcements/${encodeURIComponent(item.id)}`, {
        method: 'PUT',
        body: JSON.stringify({ active: !item.active }),
      });
      setNotice(item.active ? 'Announcement paused.' : 'Announcement activated live!');
      await loadAnnouncements(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleTogglePin = async (item: AdminAnnouncementItem) => {
    try {
      await adminFetch(`/api/admin/announcements/${encodeURIComponent(item.id)}`, {
        method: 'PUT',
        body: JSON.stringify({ pinned: !item.pinned }),
      });
      await loadAnnouncements(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleDelete = async (item: AdminAnnouncementItem) => {
    try {
      await adminFetch(`/api/admin/announcements/${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
      });
      setNotice('Announcement deleted.');
      if (form.id === item.id) setForm(EMPTY_FORM);
      await loadAnnouncements(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const openPreviewFromForm = () => {
    setPreviewLiked(false);
    setPreviewItem({
      id: 'preview',
      title: form.title.trim() || (form.priority === 'urgent' ? 'URGENT ANNOUNCEMENT' : 'Important Update'),
      message: form.message.trim() || 'This is how your announcement box will appear in the center of every visitor screen.',
      priority: form.priority,
      blinkFast: form.blinkFast,
      autoPopup: form.autoPopup,
      dismissible: form.dismissible,
      closeDelaySeconds: form.closeDelaySeconds,
      imageUrl: form.imageUrl.trim(),
      audioUrl: form.audioUrl.trim(),
      audioMimeType: form.audioMimeType,
      audioDurationSec: form.audioDurationSec,
      audioFileName: form.audioFileName,
      autoPlayAudio: form.autoPlayAudio,
      ctaLabel: form.ctaLabel.trim(),
      ctaUrl: form.ctaUrl.trim(),
      active: true,
      pinned: form.pinned,
      expiresAt: form.expiresAt,
      likesCount: 128,
      likedByMe: false,
      viewsCount: 540,
      audioPlaysCount: 215,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      publishedAt: new Date().toISOString(),
    });
  };

  const openPreviewFromItem = (item: AdminAnnouncementItem) => {
    setPreviewLiked(false);
    setPreviewItem({ ...item, likedByMe: false });
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-3xl border border-rose-500/35 bg-gradient-to-r from-rose-600/15 via-orange-500/10 to-cyan-500/10 p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="h-12 w-12 rounded-2xl bg-rose-600 text-white flex items-center justify-center shrink-0 shadow-[0_10px_28px_rgba(225,29,72,0.4)]">
            <Siren className="h-6 w-6 rkx-blink-fast" />
          </div>
          <div>
            <h2 className="font-display text-lg sm:text-xl font-extrabold rkx-text-primary">
              Advanced Announcements & Voice Alerts
            </h2>
            <p className="text-xs sm:text-sm rkx-text-muted mt-0.5">
              Push urgent fast-blinking red center popups, upload or record voice messages, and track live Likes, Views & Voice Plays.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadAnnouncements(true)}
          className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-3.5 py-2 text-xs font-bold rkx-text-primary hover:opacity-90"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh Stats
        </button>
      </div>

      {/* 2 Hidden Background Voice Slots (Loading Screen + Key Verification) */}
      <AdminBackgroundVoicesCard adminFetch={adminFetch} />

      {/* Live KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {[
          { label: 'Total Notices', value: stats.total, icon: Megaphone, color: 'text-cyan-500' },
          { label: 'Active Live', value: stats.activeLive, icon: Radio, color: 'text-emerald-500' },
          { label: 'Urgent Alerts', value: stats.urgentLive, icon: Siren, color: 'text-rose-500' },
          { label: 'Total Likes', value: stats.totalLikes, icon: Heart, color: 'text-rose-500' },
          { label: 'Voice Plays', value: stats.totalPlays, icon: Volume2, color: 'text-amber-500' },
        ].map((kpi) => {
          const KIcon = kpi.icon;
          return (
            <div key={kpi.label} className="rounded-2xl border rkx-border rkx-card p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider rkx-text-muted">{kpi.label}</span>
                <KIcon className={`h-4 w-4 ${kpi.color}`} />
              </div>
              <p className="mt-2 font-display text-2xl font-black rkx-text-primary tabular-nums">
                {kpi.value.toLocaleString('en-IN')}
              </p>
            </div>
          );
        })}
      </div>

      {notice && (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="font-bold underline shrink-0">
            OK
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} className="font-bold underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* Composer Card */}
      <div className="rounded-3xl border rkx-border rkx-card p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-base sm:text-lg font-bold rkx-text-primary flex items-center gap-2">
            {form.id ? <Edit3 className="h-4 w-4 text-amber-500" /> : <Plus className="h-4 w-4 text-rose-500" />}
            {form.id ? 'Edit Announcement' : 'Create New Announcement / Voice Alert'}
          </h3>
          {form.id && (
            <button
              type="button"
              onClick={() => setForm(EMPTY_FORM)}
              className="text-xs font-bold rkx-text-muted hover:rkx-text-primary underline"
            >
              Cancel Edit
            </button>
          )}
        </div>

        {/* Priority Selector */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {(
            [
              { id: 'urgent', label: 'Urgent (Red Blink)', icon: Siren, activeCls: 'bg-rose-600 text-white border-rose-500 shadow-[0_6px_18px_rgba(225,29,72,0.35)]' },
              { id: 'warning', label: 'Warning (Amber)', icon: AlertTriangle, activeCls: 'bg-amber-500 text-slate-950 border-amber-400' },
              { id: 'info', label: 'Info (Cyan)', icon: Info, activeCls: 'bg-cyan-600 text-white border-cyan-500' },
              { id: 'success', label: 'Success (Green)', icon: CheckCircle2, activeCls: 'bg-emerald-600 text-white border-emerald-500' },
            ] as const
          ).map((p) => {
            const PIcon = p.icon;
            const selected = form.priority === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    priority: p.id,
                    blinkFast: p.id === 'urgent' ? true : prev.blinkFast,
                  }))
                }
                className={`rounded-xl border px-3 py-2.5 text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                  selected ? p.activeCls : 'rkx-surface rkx-border rkx-text-primary hover:opacity-90'
                }`}
              >
                <PIcon className={`h-4 w-4 shrink-0 ${p.id === 'urgent' && selected ? 'rkx-blink-fast' : ''}`} />
                <span className="truncate">{p.label}</span>
              </button>
            );
          })}
        </div>

        {/* Title & Message */}
        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider rkx-text-muted mb-1">
              Announcement Title
            </label>
            <input
              type="text"
              maxLength={140}
              value={form.title}
              onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
              placeholder="e.g. URGENT: SSC CGL Mega Live Mock Test Today at 8 PM!"
              className="w-full rounded-xl border rkx-border rkx-surface px-4 py-2.5 text-sm rkx-text-primary focus:outline-none focus:ring-2 focus:ring-rose-500/50"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider rkx-text-muted mb-1">
              Message (Multiline Supported)
            </label>
            <textarea
              rows={4}
              maxLength={2000}
              value={form.message}
              onChange={(e) => setForm((p) => ({ ...p, message: e.target.value }))}
              placeholder="Write your full announcement message here..."
              className="w-full rounded-xl border rkx-border rkx-surface px-4 py-2.5 text-sm rkx-text-primary focus:outline-none focus:ring-2 focus:ring-rose-500/50"
            />
          </div>
        </div>

        {/* Voice / Audio Upload & Live Recorder */}
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/8 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Mic className="h-4 w-4 text-amber-500" />
              <h4 className="text-sm font-extrabold rkx-text-primary">Voice Message / Audio Upload (Optional)</h4>
            </div>
            <span className="text-[11px] font-semibold rkx-text-muted">MP3, WAV, OGG, M4A, WebM • Max 8 MB</span>
          </div>

          <input
            ref={audioFileInputRef}
            type="file"
            accept="audio/*,.mp3,.wav,.ogg,.m4a,.webm"
            onChange={(e) => void handleAudioFilePicked(e)}
            className="hidden"
          />

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={uploadingAudio || isRecording}
              onClick={() => audioFileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl border rkx-border rkx-surface-2 px-4 py-2.5 text-xs font-bold rkx-text-primary hover:opacity-90 disabled:opacity-50"
            >
              {uploadingAudio ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              Upload Voice / Audio File
            </button>

            {!isRecording ? (
              <button
                type="button"
                disabled={uploadingAudio}
                onClick={() => void handleStartRecording()}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white px-4 py-2.5 text-xs font-bold disabled:opacity-50"
              >
                <Mic className="h-4 w-4" />
                Record Voice Now
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStopRecording}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-700 text-white px-4 py-2.5 text-xs font-extrabold rkx-blink-fast"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Stop Recording ({formatSeconds(recordingSec)})
              </button>
            )}

            {form.audioUrl && (
              <button
                type="button"
                onClick={() =>
                  setForm((p) => ({
                    ...p,
                    audioUrl: '',
                    audioMimeType: '',
                    audioDurationSec: 0,
                    audioFileName: '',
                  }))
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 px-3 py-2 text-xs font-bold text-rose-500 hover:bg-rose-500/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove Voice
              </button>
            )}
          </div>

          {form.audioUrl && (
            <div className="rounded-xl border rkx-border rkx-surface p-3 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold rkx-text-primary">
                <span className="truncate flex items-center gap-1.5">
                  <Volume2 className="h-4 w-4 text-emerald-500 shrink-0" />
                  {form.audioFileName || 'Attached Voice Audio'}
                </span>
                {form.audioDurationSec > 0 && (
                  <span className="tabular-nums rkx-text-muted shrink-0">{formatSeconds(form.audioDurationSec)}</span>
                )}
              </div>
              <audio controls src={form.audioUrl} className="w-full h-9" />
            </div>
          )}
        </div>

        {/* Banner Image + CTA Button */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="block text-[11px] font-bold uppercase tracking-wider rkx-text-muted">
              Banner Image URL (Optional)
            </label>
            <input
              ref={imageFileInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleImageFilePicked(e)}
              className="hidden"
            />
            <div className="flex gap-2">
              <input
                type="text"
                value={form.imageUrl}
                onChange={(e) => setForm((p) => ({ ...p, imageUrl: e.target.value }))}
                placeholder="https://... or upload"
                className="flex-1 min-w-0 rounded-xl border rkx-border rkx-surface px-3.5 py-2 text-xs rkx-text-primary"
              />
              <button
                type="button"
                disabled={uploadingImage}
                onClick={() => imageFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border rkx-border rkx-surface-2 px-3 py-2 text-xs font-bold rkx-text-primary shrink-0"
              >
                {uploadingImage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
                Upload
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider rkx-text-muted mb-1">
                Button Text
              </label>
              <input
                type="text"
                maxLength={60}
                value={form.ctaLabel}
                onChange={(e) => setForm((p) => ({ ...p, ctaLabel: e.target.value }))}
                placeholder="Join Telegram"
                className="w-full rounded-xl border rkx-border rkx-surface px-3 py-2 text-xs rkx-text-primary"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider rkx-text-muted mb-1">
                Button Link
              </label>
              <input
                type="text"
                value={form.ctaUrl}
                onChange={(e) => setForm((p) => ({ ...p, ctaUrl: e.target.value }))}
                placeholder="https://t.me/..."
                className="w-full rounded-xl border rkx-border rkx-surface px-3 py-2 text-xs rkx-text-primary"
              />
            </div>
          </div>
        </div>

        {/* Expiry & Close Countdown */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="block text-[11px] font-bold uppercase tracking-wider rkx-text-muted">
              Auto-Expire (Optional)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: 'Never', h: 0 },
                { label: '1h', h: 1 },
                { label: '6h', h: 6 },
                { label: '24h', h: 24 },
                { label: '3d', h: 72 },
                { label: '7d', h: 168 },
              ].map((pr) => (
                <button
                  key={pr.label}
                  type="button"
                  onClick={() => applyExpiryPreset(pr.h)}
                  className="rounded-lg border rkx-border rkx-surface-2 px-2.5 py-1 text-[11px] font-bold rkx-text-primary hover:opacity-85"
                >
                  {pr.label}
                </button>
              ))}
            </div>
            <input
              type="datetime-local"
              value={form.expiresAt}
              onChange={(e) => setForm((p) => ({ ...p, expiresAt: e.target.value }))}
              className="w-full rounded-xl border rkx-border rkx-surface px-3 py-2 text-xs rkx-text-primary"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-[11px] font-bold uppercase tracking-wider rkx-text-muted">
              Force-Read Close Timer: {form.closeDelaySeconds}s
            </label>
            <input
              type="range"
              min={0}
              max={15}
              value={form.closeDelaySeconds}
              onChange={(e) => setForm((p) => ({ ...p, closeDelaySeconds: Number(e.target.value) }))}
              className="w-full accent-rose-500"
            />
            <p className="text-[11px] rkx-text-muted">
              Set to 3–10 seconds for critical alerts so visitors read the notice before dismissing.
            </p>
          </div>
        </div>

        {/* Advanced Toggles */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {[
            { key: 'blinkFast', label: 'Fast Blink Effect' },
            { key: 'autoPopup', label: 'Auto Center Popup' },
            { key: 'autoPlayAudio', label: 'Auto-Play Voice' },
            { key: 'pinned', label: 'Pin on Top' },
            { key: 'active', label: 'Publish Live' },
          ].map((tgl) => {
            const k = tgl.key as keyof Pick<
              AnnouncementFormState,
              'blinkFast' | 'autoPopup' | 'autoPlayAudio' | 'pinned' | 'active'
            >;
            const checked = Boolean(form[k]);
            return (
              <label
                key={k}
                className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold cursor-pointer select-none transition-all ${
                  checked
                    ? 'border-rose-500/50 bg-rose-500/12 rkx-text-primary'
                    : 'rkx-border rkx-surface rkx-text-muted'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => setForm((p) => ({ ...p, [k]: e.target.checked }))}
                  className="accent-rose-600 h-4 w-4"
                />
                <span>{tgl.label}</span>
              </label>
            );
          })}
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center gap-3 pt-2 border-t rkx-border">
          <button
            type="button"
            disabled={saving || uploadingAudio || isRecording}
            onClick={() => void handleSave(Boolean(form.id))}
            className="inline-flex items-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white px-5 py-3 text-sm font-extrabold shadow-[0_10px_28px_rgba(225,29,72,0.4)] disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
            {form.id ? 'Save & Push Live Popup' : form.active ? 'Publish Live Announcement' : 'Save Draft'}
          </button>

          {form.id && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave(false)}
              className="inline-flex items-center gap-2 rounded-xl border rkx-border rkx-surface-2 px-4 py-3 text-sm font-bold rkx-text-primary hover:opacity-90 disabled:opacity-50"
            >
              Save Without Re-Popup
            </button>
          )}

          <button
            type="button"
            onClick={openPreviewFromForm}
            className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-3 text-sm font-bold rkx-text-accent hover:opacity-90"
          >
            <Eye className="h-4 w-4" />
            Preview Center Box
          </button>
        </div>
      </div>

      {/* All Announcements List */}
      <div className="rounded-3xl border rkx-border rkx-card p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-display text-base sm:text-lg font-bold rkx-text-primary">
            All Announcements ({items.length})
          </h3>
          {loading && <Loader2 className="h-4 w-4 animate-spin rkx-text-muted" />}
        </div>

        {!loading && items.length === 0 ? (
          <div className="rounded-2xl border border-dashed rkx-border p-10 text-center space-y-2">
            <Megaphone className="h-8 w-8 mx-auto rkx-text-muted opacity-60" />
            <p className="text-sm font-bold rkx-text-primary">No announcements created yet</p>
            <p className="text-xs rkx-text-muted">
              Create your first urgent alert or voice message above to broadcast it instantly to all visitors.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((item) => {
              const expired = item.expiresAt ? Date.parse(item.expiresAt) <= Date.now() : false;
              const isUrgent = item.priority === 'urgent';
              return (
                <div
                  key={item.id}
                  className={`rounded-2xl border p-4 space-y-3 transition-all ${
                    item.active && !expired && isUrgent
                      ? 'border-rose-500/60 bg-rose-500/8'
                      : 'rkx-border rkx-surface'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-black uppercase tracking-wider ${
                            isUrgent
                              ? 'bg-rose-600 text-white'
                              : item.priority === 'warning'
                                ? 'bg-amber-500 text-slate-950'
                                : item.priority === 'success'
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-cyan-600 text-white'
                          } ${item.blinkFast && item.active && !expired ? 'rkx-blink-fast' : ''}`}
                        >
                          {isUrgent ? 'URGENT' : item.priority.toUpperCase()}
                        </span>

                        {item.audioUrl && (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 text-amber-600 dark:text-amber-300 border border-amber-500/35 px-2 py-0.5 text-[10px] font-bold">
                            <Mic className="h-3 w-3" />
                            VOICE {item.audioDurationSec > 0 ? formatSeconds(item.audioDurationSec) : ''}
                          </span>
                        )}

                        {item.pinned && (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-violet-500/20 text-violet-600 dark:text-violet-300 px-2 py-0.5 text-[10px] font-bold">
                            <Pin className="h-3 w-3" />
                            PINNED
                          </span>
                        )}

                        <span
                          className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${
                            expired
                              ? 'bg-slate-500/20 rkx-text-muted'
                              : item.active
                                ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {expired ? 'EXPIRED' : item.active ? 'LIVE' : 'PAUSED'}
                        </span>
                      </div>

                      <h4 className="text-sm sm:text-base font-extrabold rkx-text-primary leading-snug">
                        {item.title}
                      </h4>
                      {item.message && (
                        <p className="text-xs rkx-text-muted line-clamp-2 whitespace-pre-line">{item.message}</p>
                      )}
                    </div>

                    {/* Real-Time Engagement Badges */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <span className="inline-flex items-center gap-1 rounded-xl bg-rose-500/15 border border-rose-500/35 px-2.5 py-1.5 text-xs font-extrabold text-rose-600 dark:text-rose-400 tabular-nums">
                        <Heart className="h-3.5 w-3.5 fill-current" />
                        {item.likesCount.toLocaleString('en-IN')}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-xl rkx-surface-2 border rkx-border px-2.5 py-1.5 text-xs font-bold rkx-text-primary tabular-nums">
                        <Eye className="h-3.5 w-3.5 text-cyan-500" />
                        {item.viewsCount.toLocaleString('en-IN')}
                      </span>
                      {item.audioUrl && (
                        <span className="inline-flex items-center gap-1 rounded-xl rkx-surface-2 border rkx-border px-2.5 py-1.5 text-xs font-bold rkx-text-primary tabular-nums">
                          <Volume2 className="h-3.5 w-3.5 text-amber-500" />
                          {item.audioPlaysCount.toLocaleString('en-IN')}
                        </span>
                      )}
                    </div>
                  </div>

                  {item.audioUrl && (
                    <audio controls src={item.audioUrl} className="w-full h-8" />
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t rkx-border text-[11px] rkx-text-muted">
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      Published: {formatDateShort(item.publishedAt)}
                      {item.expiresAt ? ` • Expires: ${formatDateShort(item.expiresAt)}` : ''}
                    </span>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={pushingId === item.id}
                        onClick={() => void handlePushLive(item)}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white px-2.5 py-1.5 text-[11px] font-bold disabled:opacity-50"
                      >
                        {pushingId === item.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Send className="h-3 w-3" />
                        )}
                        Push Live Now
                      </button>
                      <button
                        type="button"
                        onClick={() => openPreviewFromItem(item)}
                        className="inline-flex items-center gap-1 rounded-lg border rkx-border rkx-surface-2 px-2.5 py-1.5 text-[11px] font-bold rkx-text-primary"
                      >
                        <Eye className="h-3 w-3" />
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleActive(item)}
                        className="inline-flex items-center gap-1 rounded-lg border rkx-border rkx-surface-2 px-2.5 py-1.5 text-[11px] font-bold rkx-text-primary"
                      >
                        {item.active ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                        {item.active ? 'Pause' : 'Go Live'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleTogglePin(item)}
                        className="inline-flex items-center gap-1 rounded-lg border rkx-border rkx-surface-2 px-2.5 py-1.5 text-[11px] font-bold rkx-text-primary"
                      >
                        <Pin className="h-3 w-3" />
                        {item.pinned ? 'Unpin' : 'Pin'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEdit(item)}
                        className="inline-flex items-center gap-1 rounded-lg border rkx-border rkx-surface-2 px-2.5 py-1.5 text-[11px] font-bold rkx-text-primary"
                      >
                        <Edit3 className="h-3 w-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(item)}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-2.5 py-1.5 text-[11px] font-bold text-rose-500 hover:bg-rose-500/10"
                      >
                        <Trash2 className="h-3 w-3" />
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Preview Popup */}
      <UrgentAnnouncementPopup
        announcements={
          previewItem
            ? [
                {
                  ...previewItem,
                  likedByMe: previewLiked,
                  likesCount: previewItem.likesCount + (previewLiked ? 1 : 0),
                },
              ]
            : []
        }
        open={Boolean(previewItem)}
        brandName={brandName}
        previewMode
        onClose={() => setPreviewItem(null)}
        onToggleLike={async () => {
          setPreviewLiked((v) => !v);
        }}
      />
    </div>
  );
}
