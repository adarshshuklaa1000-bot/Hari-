import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Crown,
  Loader2,
  Lock,
  ShieldCheck,
  Trophy,
  User,
  X,
} from 'lucide-react';

interface StudentNameModalProps {
  open: boolean;
  mode: 'start' | 'edit';
  initialName?: string;
  brandName: string;
  pendingTestTitle?: string;
  saving: boolean;
  error?: string | null;
  onCancel: () => void;
  onSave: (name: string) => void | Promise<void>;
}

const PREVIEW_PALETTE = [
  '#D97706', // amber
  '#0284C7', // sky
  '#DC2626', // crimson
  '#059669', // emerald
  '#EA580C', // orange
  '#0D9488', // teal
  '#B45309', // gold-brown
  '#1D4ED8', // royal blue
];

function computePreviewInitials(raw: string): string {
  const parts = raw
    .replace(/[^a-zA-Z0-9\s\u0900-\u097F]/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'RX';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function computePreviewColor(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (!s) return '#D97706';
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + s.charCodeAt(i)) >>> 0;
  }
  return PREVIEW_PALETTE[h % PREVIEW_PALETTE.length];
}

function renderBrandSplit(brand: string) {
  const clean = (brand || 'RaavanKingX').trim() || 'RaavanKingX';
  if (/raavankingx/i.test(clean)) {
    return (
      <>
        <span className="text-white">Raavan</span>
        <span className="text-amber-400">KingX</span>
      </>
    );
  }
  return <span className="text-white">{clean}</span>;
}

export function StudentNameModal({
  open,
  mode,
  initialName = '',
  brandName,
  pendingTestTitle,
  saving,
  error,
  onCancel,
  onSave,
}: StudentNameModalProps) {
  const [name, setName] = useState(initialName);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName(initialName);
      setLocalError(null);
    }
  }, [open, initialName]);

  useEffect(() => {
    if (!open || saving) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onCancel]);

  const cleanedPreview = useMemo(
    () => name.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim(),
    [name]
  );
  const isValidName = cleanedPreview.length >= 2 && cleanedPreview.length <= 40;
  const initials = useMemo(() => computePreviewInitials(cleanedPreview), [cleanedPreview]);
  const avatarBg = useMemo(() => computePreviewColor(cleanedPreview), [cleanedPreview]);
  const brandLabel = (brandName || 'RaavanKingX').trim() || 'RaavanKingX';

  if (!open) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (cleanedPreview.length < 2) {
      setLocalError('Kam se kam 2 letters ka apna sahi naam likhein.');
      return;
    }
    if (cleanedPreview.length > 40) {
      setLocalError('Naam 40 letters se zyada nahi ho sakta.');
      return;
    }
    setLocalError(null);
    void onSave(cleanedPreview);
  };

  return (
    <div
      className="fixed inset-0 z-[130] bg-black/82 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-name-modal-title"
      onClick={() => {
        if (!saving) onCancel();
      }}
    >
      <div
        className="w-full max-w-[460px] rounded-[26px] border border-amber-500/35 bg-[#090B12] text-slate-100 overflow-hidden shadow-[0_32px_90px_rgba(0,0,0,0.85)] my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Flagship RaavanKingX Top Band */}
        <div
          className="relative px-6 pt-6 pb-5 border-b border-white/10"
          style={{
            background:
              'radial-gradient(circle at 12% 0%, rgba(245, 158, 11, 0.22) 0%, transparent 55%), radial-gradient(circle at 92% 10%, rgba(220, 38, 38, 0.18) 0%, transparent 52%), #0B0E17',
          }}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div
                className="h-12 w-12 rounded-2xl flex items-center justify-center shrink-0 border border-amber-400/40 shadow-[0_10px_30px_rgba(245,158,11,0.28)]"
                style={{
                  background: 'linear-gradient(145deg, #F59E0B 0%, #EA580C 58%, #991B1B 100%)',
                }}
              >
                <Crown className="h-6 w-6 text-slate-950" strokeWidth={2.4} />
              </div>
              <div className="min-w-0">
                <p className="font-display text-lg font-extrabold tracking-tight leading-none">
                  {renderBrandSplit(brandLabel)}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  {mode === 'edit' ? 'Update your public leaderboard name' : 'Student Rank Identity'}
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={onCancel}
              aria-label="Close modal"
              className="h-9 w-9 rounded-xl border border-white/12 bg-white/5 text-slate-300 flex items-center justify-center hover:bg-white/10 hover:text-white transition-colors disabled:opacity-50"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <h2
            id="student-name-modal-title"
            className="mt-4 font-display text-[22px] sm:text-2xl font-extrabold tracking-tight text-white leading-snug"
            style={{ textWrap: 'balance' }}
          >
            {mode === 'edit' ? 'Apna Leaderboard Name Update Karein' : 'Apna Naam Likhein aur Live Rank Paayein'}
          </h2>
          <p className="mt-1 text-xs sm:text-[13px] text-slate-400 leading-relaxed">
            {mode === 'edit'
              ? 'Naya naam aapki rank card, top users list aur pichle mock scores me turant update ho jayega.'
              : 'Bas ek baar apna naam save karein — har mock score, accuracy aur study time se automatic rank banegi.'}
          </p>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Live RaavanKingX Rank Card Preview */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <div className="flex items-center justify-between text-[11px] text-slate-400 mb-3">
              <span>Live Rank Card Preview</span>
              <span className="font-mono tabular-nums text-amber-400/90">
                {isValidName ? 'Ready to save' : 'Waiting for name'}
              </span>
            </div>
            <div className="flex items-center gap-3.5">
              <div
                className="h-12 w-12 rounded-2xl flex items-center justify-center text-white font-display text-lg font-extrabold shrink-0 border border-white/20 transition-colors duration-300 shadow-lg"
                style={{ backgroundColor: avatarBg }}
              >
                {initials}
              </div>
              <div className="min-w-0 flex-1">
                <p
                  className={`font-display text-base font-extrabold truncate transition-colors ${
                    cleanedPreview ? 'text-white' : 'text-slate-500'
                  }`}
                >
                  {cleanedPreview || 'Your Full Name'}
                </p>
                <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-400">
                  <span className="font-mono tabular-nums">RKX Member</span>
                  <span aria-hidden="true">·</span>
                  <span>Aspirant</span>
                  {isValidName && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Valid
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {pendingTestTitle && mode === 'start' && (
              <div className="mt-3 pt-3 border-t border-white/10 flex items-center justify-between gap-3 text-xs">
                <span className="text-slate-400 shrink-0">Starting Mock</span>
                <span className="font-semibold text-amber-300 truncate">{pendingTestTitle}</span>
              </div>
            )}
          </div>

          {/* Name Input */}
          <div className="space-y-2">
            <label htmlFor="rkx-student-name-input" className="block text-xs font-semibold text-slate-200">
              Full Name (Real Name Recommended)
            </label>
            <div
              className={`flex items-center gap-2.5 rounded-2xl border bg-[#05070C] px-4 transition-colors ${
                localError || error
                  ? 'border-rose-500/70'
                  : isValidName
                    ? 'border-amber-400/60 focus-within:border-amber-400'
                    : 'border-white/15 focus-within:border-amber-400/70'
              }`}
            >
              <User className="h-4 w-4 text-amber-400 shrink-0" />
              <input
                id="rkx-student-name-input"
                type="text"
                autoFocus
                autoComplete="name"
                maxLength={40}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (localError) setLocalError(null);
                }}
                placeholder="Jaise: Rahul Sharma"
                className="w-full bg-transparent py-3.5 text-sm sm:text-[15px] font-semibold text-white placeholder:text-slate-500 focus:outline-none"
              />
              {name && !saving && (
                <button
                  type="button"
                  onClick={() => {
                    setName('');
                    setLocalError(null);
                  }}
                  aria-label="Clear name"
                  className="text-slate-500 hover:text-slate-200 transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Ek baar save hoga, baad me edit kar sakte hain</span>
              <span className="font-mono tabular-nums">{cleanedPreview.length}/40</span>
            </div>
          </div>

          {(localError || error) && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/12 px-3.5 py-2.5 text-xs font-medium text-rose-300">
              {localError || error}
            </div>
          )}

          {/* Clean Unboxed Benefits Strip */}
          <div className="grid grid-cols-3 divide-x divide-white/10 pt-1 text-center">
            <div className="px-2 space-y-1">
              <Trophy className="h-4 w-4 text-amber-400 mx-auto" />
              <p className="text-[11px] font-semibold text-slate-200">Auto Rank</p>
            </div>
            <div className="px-2 space-y-1">
              <Clock className="h-4 w-4 text-sky-400 mx-auto" />
              <p className="text-[11px] font-semibold text-slate-200">Usage Track</p>
            </div>
            <div className="px-2 space-y-1">
              <Lock className="h-4 w-4 text-emerald-400 mx-auto" />
              <p className="text-[11px] font-semibold text-slate-200">ID Private</p>
            </div>
          </div>

          {/* Privacy Assurance */}
          <div className="flex items-start gap-2 text-[11px] text-slate-400 leading-relaxed pt-1 border-t border-white/10">
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>
              Public leaderboard me sirf aapka naam aur real exam stats dikhte hain. Device ID 100% private rehti hai.
            </span>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={onCancel}
              className="rounded-2xl border border-white/15 bg-white/5 px-5 py-3 text-xs font-semibold text-slate-200 hover:bg-white/10 transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !isValidName}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3 text-xs sm:text-sm font-extrabold text-slate-950 transition-all hover:brightness-110 active:scale-[0.99] disabled:opacity-45 disabled:hover:brightness-100 shadow-[0_12px_28px_rgba(245,158,11,0.28)]"
              style={{
                background: 'linear-gradient(95deg, #FBBF24 0%, #F59E0B 55%, #EA580C 100%)',
              }}
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <span>{mode === 'edit' ? 'Save New Name' : 'Save & Start Mock'}</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
