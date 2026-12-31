import { useMemo, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  EyeOff,
  FileCode2,
  Globe,
  Layers,
  Power,
  Save,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type { AdPlacementId, AdPlacementSlot, SiteSettings } from '../types/raavankingx';
import { DEFAULT_AD_PLACEMENTS, DEFAULT_ADSENSE_CLIENT_ID, isValidAdClientId } from './AdSenseSlot';

interface AdminAdsTabProps {
  localSite: SiteSettings;
  setLocalSite: React.Dispatch<React.SetStateAction<SiteSettings>>;
  saving: boolean;
  onSaveSite: (overrideSite?: SiteSettings, successText?: string) => Promise<void>;
}

const PLACEMENT_DESCRIPTIONS: Record<AdPlacementId, string> = {
  top_banner: 'Appears neatly below the hero banner on the Book Bank & Full Mocks tabs.',
  in_feed: 'Displayed inside catalog feeds between Mock Series and Book lists.',
  notes_reader: 'Shown inside the Study Notes 1,237+ PDF Library & HD Page Reader.',
  result_summary: 'High-engagement slot shown immediately after submitting a mock test.',
  footer_banner: 'Responsive horizontal banner positioned just above the portal footer.',
};

export function AdminAdsTab({
  localSite,
  setLocalSite,
  saving,
  onSaveSite,
}: AdminAdsTabProps) {
  const [pasteSnippet, setPasteSnippet] = useState('');
  const [parseTargetSlot, setParseTargetSlot] = useState<AdPlacementId>('top_banner');
  const [parseFeedback, setParseFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const adsEnabled = localSite.adsenseEnabled !== false;
  const clientId = (localSite.adsenseClientId ?? DEFAULT_ADSENSE_CLIENT_ID).trim();
  const validClient = isValidAdClientId(clientId);
  const autoAdsEnabled = localSite.adsAutoAdsEnabled !== false;
  const testMode = Boolean(localSite.adsTestMode);
  const hideDuringMock = localSite.adsHideDuringMock !== false;
  const hideInAdmin = localSite.adsHideInAdmin !== false;

  const placements: AdPlacementSlot[] = useMemo(() => {
    const incoming = Array.isArray(localSite.adsPlacements) ? localSite.adsPlacements : [];
    const byId = new Map<AdPlacementId, AdPlacementSlot>();
    for (const def of DEFAULT_AD_PLACEMENTS) {
      byId.set(def.id, { ...def });
    }
    for (const item of incoming) {
      if (item && byId.has(item.id)) {
        byId.set(item.id, { ...byId.get(item.id)!, ...item });
      }
    }
    return DEFAULT_AD_PLACEMENTS.map((d) => byId.get(d.id)!);
  }, [localSite.adsPlacements]);

  const activeConfiguredUnits = useMemo(
    () => placements.filter((p) => p.enabled && /^\d{6,24}$/.test((p.slotId || '').trim())).length,
    [placements]
  );

  const defaultAdsTxtLine = validClient
    ? `google.com, ${clientId.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0`
    : 'google.com, pub-1452811566711738, DIRECT, f08c47fec0942fa0';

  const adsTxtValue =
    typeof localSite.adsTxtContent === 'string' ? localSite.adsTxtContent : defaultAdsTxtLine;

  const generatedHeadSnippet = validClient
    ? `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${clientId}"\n     crossorigin="anonymous"></script>`
    : '<!-- Enter a valid ca-pub-... Publisher ID above to generate verification script -->';

  function copyWithBadge(text: string, id: string) {
    navigator.clipboard?.writeText(text).catch(() => undefined);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  }

  function updatePlacement(id: AdPlacementId, patch: Partial<AdPlacementSlot>) {
    const next = placements.map((p) => (p.id === id ? { ...p, ...patch } : p));
    setLocalSite((prev) => ({ ...prev, adsPlacements: next }));
  }

  function handleParseAndApplySnippet(autoPublish = false) {
    const raw = pasteSnippet.trim();
    if (!raw) {
      setParseFeedback({ type: 'err', msg: 'Paste your Google AdSense <script> or <ins> code first.' });
      return;
    }

    const clientMatch = /ca-pub-(\d{10,22})/i.exec(raw);
    const slotMatch = /data-ad-slot=["']?(\d{6,24})["']?/i.exec(raw);
    const formatMatch = /data-ad-format=["']?(auto|horizontal|rectangle|fluid)["']?/i.exec(raw);

    if (!clientMatch && !slotMatch) {
      setParseFeedback({
        type: 'err',
        msg: 'No valid ca-pub-... Publisher ID or data-ad-slot found in pasted code.',
      });
      return;
    }

    const parsedClient = clientMatch ? `ca-pub-${clientMatch[1]}` : clientId;
    const parsedSlot = slotMatch ? slotMatch[1] : '';
    const parsedFormat = (formatMatch?.[1]?.toLowerCase() || 'auto') as AdPlacementSlot['format'];

    const nextPlacements = parsedSlot
      ? placements.map((p) =>
          p.id === parseTargetSlot
            ? { ...p, enabled: true, slotId: parsedSlot, format: parsedFormat }
            : p
        )
      : placements;

    const nextAdsTxt =
      parsedClient && isValidAdClientId(parsedClient)
        ? !adsTxtValue.trim() || adsTxtValue.includes('pub-')
          ? `google.com, ${parsedClient.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0`
          : adsTxtValue
        : adsTxtValue;

    const updatedSite: SiteSettings = {
      ...localSite,
      adsenseEnabled: true,
      adsenseClientId: parsedClient,
      adsAutoAdsEnabled: autoAdsEnabled,
      adsTestMode: testMode,
      adsHideDuringMock: hideDuringMock,
      adsHideInAdmin: hideInAdmin,
      adsTxtContent: nextAdsTxt,
      adsPlacements: nextPlacements,
    };

    setLocalSite(updatedSite);

    const summaryParts = [];
    if (clientMatch) summaryParts.push(`Publisher ${parsedClient}`);
    if (slotMatch) summaryParts.push(`Slot #${parsedSlot} -> ${parseTargetSlot}`);

    setParseFeedback({
      type: 'ok',
      msg: autoPublish
        ? `Parsed (${summaryParts.join(' · ')}) and publishing live...`
        : `Parsed ${summaryParts.join(' · ')}! Click "Save & Publish Ads Live" to push globally.`,
    });

    if (autoPublish) {
      void onSaveSite(
        updatedSite,
        `Google AdSense (${parsedClient}) verified, injected into <head> with zero duplicates, and published live!`
      );
    }
  }

  return (
    <div className="space-y-6">
      {/* Status Overview Banner */}
      <div className="rounded-[26px] border rkx-card p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider rkx-text-accent">
              <Sparkles className="h-4 w-4" />
              <span>Advance Google AdSense &amp; Monetization Studio</span>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold rkx-text-primary">
              Head Verification, Auto Ads &amp; Dynamic Slot Manager
            </h2>
            <p className="text-xs rkx-text-muted max-w-2xl">
              Paste your Google AdSense script or ad unit code here to publish it across all pages inside{' '}
              <code className="rkx-text-accent">&lt;head&gt;</code> with zero duplicates, live{' '}
              <code className="rkx-text-accent">/ads.txt</code> hosting, and smart exam-screen protection.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const toggled = { ...localSite, adsenseEnabled: !adsEnabled };
                setLocalSite(toggled);
              }}
              className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-bold transition-colors ${
                adsEnabled
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
              }`}
            >
              <Power className="h-4 w-4" />
              {adsEnabled ? 'AdSense: LIVE' : 'AdSense: PAUSED'}
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void onSaveSite(
                  {
                    ...localSite,
                    adsenseEnabled: adsEnabled,
                    adsenseClientId: clientId,
                    adsAutoAdsEnabled: autoAdsEnabled,
                    adsTestMode: testMode,
                    adsHideDuringMock: hideDuringMock,
                    adsHideInAdmin: hideInAdmin,
                    adsTxtContent: adsTxtValue,
                    adsPlacements: placements,
                  },
                  'Google AdSense settings, <head> verification script & /ads.txt published live across all pages!'
                )
              }
              className="inline-flex items-center gap-2 rounded-xl rkx-cta-primary px-5 py-2.5 text-xs font-extrabold shadow-[0_8px_24px_rgba(34,211,238,0.22)] disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Publishing...' : 'Save & Publish Ads Live'}
            </button>
          </div>
        </div>

        {/* Telemetry & Verification Health Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl border rkx-border rkx-surface p-4 space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider rkx-text-muted">
              &lt;head&gt; Script Status
            </p>
            <p className="font-mono-tabular text-sm font-extrabold rkx-text-primary flex items-center gap-1.5">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  adsEnabled && validClient ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                }`}
              />
              {adsEnabled && validClient ? 'Active on All Pages' : 'Paused / Needs ID'}
            </p>
            <p className="text-[11px] rkx-text-muted">Singleton guard · 0 duplicates</p>
          </div>

          <div className="rounded-2xl border rkx-border rkx-surface p-4 space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider rkx-text-muted">
              Publisher ID
            </p>
            <p className="font-mono-tabular text-sm font-extrabold rkx-text-accent truncate">
              {validClient ? clientId : 'Not configured'}
            </p>
            <p className="text-[11px] rkx-text-muted">
              {autoAdsEnabled ? 'Auto Ads enabled in <head>' : 'Manual slots only'}
            </p>
          </div>

          <div className="rounded-2xl border rkx-border rkx-surface p-4 space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider rkx-text-muted">
              Active Ad Unit Slots
            </p>
            <p className="font-mono-tabular text-sm font-extrabold rkx-text-brand-accent">
              {activeConfiguredUnits} / {placements.length} Configured
            </p>
            <p className="text-[11px] rkx-text-muted">
              {hideDuringMock ? 'Hidden during timed CBT mock' : 'Shown everywhere'}
            </p>
          </div>

          <div className="rounded-2xl border rkx-border rkx-surface p-4 space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider rkx-text-muted">
              Live ads.txt Endpoint
            </p>
            <div className="flex items-center justify-between gap-2">
              <a
                href="/ads.txt"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-mono-tabular text-sm font-extrabold text-emerald-500 hover:underline"
              >
                /ads.txt
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <span className="text-[11px] rkx-text-muted">
                {adsTxtValue.trim() ? 'Ready' : 'Empty'}
              </span>
            </div>
            <p className="text-[11px] rkx-text-muted">Served directly at root /ads.txt</p>
          </div>
        </div>
      </div>

      {/* Smart Code Importer & Live <head> Verification Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 rounded-[24px] border rkx-card p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider rkx-text-accent">
            <Wand2 className="h-4 w-4" />
            <span>Smart AdSense Code Importer (Paste &amp; Publish)</span>
          </div>
          <p className="text-xs rkx-text-muted leading-relaxed">
            Paste your Google AdSense <code className="rkx-text-primary">&lt;script&gt;</code> verification snippet
            or any <code className="rkx-text-primary">&lt;ins class="adsbygoogle"&gt;</code> ad unit code below.
            It safely extracts your Publisher ID &amp; Slot ID without raw script injection risks.
          </p>

          <textarea
            rows={4}
            value={pasteSnippet}
            onChange={(e) => {
              setPasteSnippet(e.target.value);
              setParseFeedback(null);
            }}
            placeholder={`<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-1452811566711738" crossorigin="anonymous"></script>`}
            className="w-full rounded-2xl border rkx-border rkx-surface px-4 py-3 font-mono-tabular text-xs rkx-text-primary focus:outline-none focus:border-cyan-500/60"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <span className="rkx-text-muted font-semibold">Assign Slot ID (if &lt;ins&gt;) to:</span>
              <select
                value={parseTargetSlot}
                onChange={(e) => setParseTargetSlot(e.target.value as AdPlacementId)}
                className="rounded-xl border rkx-border rkx-surface px-3 py-1.5 text-xs font-semibold rkx-text-primary"
              >
                {placements.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleParseAndApplySnippet(false)}
                className="rounded-xl border rkx-border rkx-surface-2 px-3.5 py-2 text-xs font-bold rkx-text-primary hover:border-cyan-500/40"
              >
                Parse Code Only
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleParseAndApplySnippet(true)}
                className="inline-flex items-center gap-1.5 rounded-xl rkx-cta-primary px-4 py-2 text-xs font-extrabold disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Parse &amp; Publish Live
              </button>
            </div>
          </div>

          {parseFeedback && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                parseFeedback.type === 'ok'
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              {parseFeedback.msg}
            </div>
          )}

          {/* Direct Publisher ID & Global Behavior Switches */}
          <div className="pt-3 border-t rkx-border space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider rkx-text-muted mb-1">
                  AdSense Publisher ID (ca-pub-...)
                </label>
                <input
                  type="text"
                  value={clientId}
                  onChange={(e) =>
                    setLocalSite((prev) => ({
                      ...prev,
                      adsenseClientId: e.target.value.trim(),
                    }))
                  }
                  placeholder="ca-pub-1452811566711738"
                  className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 font-mono-tabular text-xs font-bold rkx-text-primary focus:outline-none focus:border-cyan-500/60"
                />
                {!validClient && clientId.length > 0 && (
                  <p className="mt-1 text-[11px] text-rose-500 font-semibold">
                    Format must be ca-pub- followed by 10–22 digits.
                  </p>
                )}
              </div>

              <div className="flex flex-col justify-end gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setLocalSite((prev) => ({ ...prev, adsAutoAdsEnabled: !autoAdsEnabled }))
                  }
                  className={`rounded-xl border px-3.5 py-2.5 text-xs font-bold flex items-center justify-between ${
                    autoAdsEnabled
                      ? 'border-cyan-500/45 bg-cyan-500/10 rkx-text-accent'
                      : 'rkx-border rkx-surface rkx-text-muted'
                  }`}
                >
                  <span>Auto Ads (&lt;head&gt; Page Ads)</span>
                  <span>{autoAdsEnabled ? 'ON' : 'OFF'}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() =>
                  setLocalSite((prev) => ({ ...prev, adsHideDuringMock: !hideDuringMock }))
                }
                className={`rounded-xl border px-3 py-2.5 text-left text-xs font-semibold flex items-center justify-between gap-2 ${
                  hideDuringMock
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'rkx-border rkx-surface rkx-text-muted'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <EyeOff className="h-3.5 w-3.5 shrink-0" />
                  Hide in Live Exam
                </span>
                <span className="font-bold">{hideDuringMock ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setLocalSite((prev) => ({ ...prev, adsHideInAdmin: !hideInAdmin }))
                }
                className={`rounded-xl border px-3 py-2.5 text-left text-xs font-semibold flex items-center justify-between gap-2 ${
                  hideInAdmin
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'rkx-border rkx-surface rkx-text-muted'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  Admin Self-Click Guard
                </span>
                <span className="font-bold">{hideInAdmin ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={() => setLocalSite((prev) => ({ ...prev, adsTestMode: !testMode }))}
                className={`rounded-xl border px-3 py-2.5 text-left text-xs font-semibold flex items-center justify-between gap-2 ${
                  testMode
                    ? 'border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : 'rkx-border rkx-surface rkx-text-muted'
                }`}
              >
                <span>AdSense Test Mode</span>
                <span className="font-bold">{testMode ? 'ON' : 'OFF'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Live <head> Verification Preview & ads.txt Manager */}
        <div className="lg:col-span-5 space-y-5">
          <div className="rounded-[24px] border rkx-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider rkx-text-brand-accent">
                <Code2 className="h-4 w-4" />
                <span>Live &lt;head&gt; Verification Tag</span>
              </div>
              <button
                type="button"
                onClick={() => copyWithBadge(generatedHeadSnippet, 'head_snippet')}
                className="inline-flex items-center gap-1 rounded-lg border rkx-border rkx-surface-2 px-2.5 py-1 text-[11px] font-bold rkx-text-primary"
              >
                {copiedId === 'head_snippet' ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copy
                  </>
                )}
              </button>
            </div>
            <pre className="rounded-xl border rkx-border rkx-surface p-3 text-[11px] font-mono-tabular rkx-text-primary overflow-x-auto whitespace-pre-wrap break-all">
              {generatedHeadSnippet}
            </pre>
            <p className="text-[11px] rkx-text-muted">
              Injected automatically in <code className="rkx-text-accent">index.html</code> &amp; dynamic server HTML responses on every route—guaranteed single instance, no duplicates.
            </p>
          </div>

          <div className="rounded-[24px] border rkx-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider rkx-text-accent">
                <FileCode2 className="h-4 w-4" />
                <span>ads.txt Manager</span>
              </div>
              <button
                type="button"
                onClick={() =>
                  setLocalSite((prev) => ({
                    ...prev,
                    adsTxtContent: defaultAdsTxtLine,
                  }))
                }
                className="rounded-lg border rkx-border rkx-surface-2 px-2.5 py-1 text-[11px] font-bold rkx-text-primary hover:border-cyan-500/40"
              >
                Auto-Generate Line
              </button>
            </div>

            <textarea
              rows={3}
              value={adsTxtValue}
              onChange={(e) =>
                setLocalSite((prev) => ({ ...prev, adsTxtContent: e.target.value }))
              }
              placeholder="google.com, pub-1452811566711738, DIRECT, f08c47fec0942fa0"
              className="w-full rounded-xl border rkx-border rkx-surface px-3.5 py-2.5 font-mono-tabular text-xs rkx-text-primary focus:outline-none focus:border-cyan-500/60"
            />
            <div className="flex items-center justify-between text-[11px] rkx-text-muted">
              <span className="inline-flex items-center gap-1">
                <Globe className="h-3.5 w-3.5" />
                Served at <code>/ads.txt</code>
              </span>
              <a
                href="/ads.txt"
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold rkx-text-accent hover:underline inline-flex items-center gap-1"
              >
                Verify /ads.txt
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* Granular 5-Slot Placement Manager */}
      <div className="rounded-[26px] border rkx-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider rkx-text-accent">
              <Layers className="h-4 w-4" />
              <span>Ad Unit Placements (Optional Slot IDs)</span>
            </div>
            <p className="text-xs rkx-text-muted mt-0.5">
              Leave Slot ID blank if you only want Google Auto Ads, or paste your AdSense Unit Slot IDs from AdSense Dashboard → Ads → By ad unit.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {placements.map((slot) => {
            const hasValidSlot = /^\d{6,24}$/.test((slot.slotId || '').trim());
            return (
              <div
                key={slot.id}
                className="rounded-2xl border rkx-border rkx-surface p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold rkx-text-primary">{slot.label}</p>
                    <p className="text-[11px] rkx-text-muted mt-0.5">
                      {PLACEMENT_DESCRIPTIONS[slot.id]}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => updatePlacement(slot.id, { enabled: !slot.enabled })}
                    className={`rounded-xl border px-3 py-1.5 text-[11px] font-bold shrink-0 ${
                      slot.enabled
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'rkx-border rkx-surface-2 rkx-text-muted'
                    }`}
                  >
                    {slot.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider rkx-text-muted mb-1">
                      data-ad-slot (Numeric ID)
                    </label>
                    <input
                      type="text"
                      value={slot.slotId}
                      onChange={(e) =>
                        updatePlacement(slot.id, {
                          slotId: e.target.value.replace(/\D+/g, '').slice(0, 24),
                        })
                      }
                      placeholder="e.g. 9876543210"
                      className="w-full rounded-xl border rkx-border rkx-surface-2 px-3 py-2 font-mono-tabular text-xs rkx-text-primary focus:outline-none focus:border-cyan-500/60"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider rkx-text-muted mb-1">
                      Ad Format
                    </label>
                    <select
                      value={slot.format}
                      onChange={(e) =>
                        updatePlacement(slot.id, {
                          format: e.target.value as AdPlacementSlot['format'],
                        })
                      }
                      className="w-full rounded-xl border rkx-border rkx-surface-2 px-3 py-2 text-xs font-semibold rkx-text-primary"
                    >
                      <option value="auto">Auto (Responsive)</option>
                      <option value="horizontal">Horizontal Banner</option>
                      <option value="rectangle">Rectangle Box</option>
                      <option value="fluid">In-Feed Fluid</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1 text-[11px]">
                  <span
                    className={`font-semibold ${
                      slot.enabled && hasValidSlot
                        ? 'text-emerald-500'
                        : slot.enabled
                          ? 'rkx-text-muted'
                          : 'text-rose-400'
                    }`}
                  >
                    {slot.enabled && hasValidSlot
                      ? `Live Unit Ready (#${slot.slotId})`
                      : slot.enabled
                        ? 'Auto Ads only (add Slot ID to show manual unit)'
                        : 'Slot disabled'}
                  </span>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer rkx-text-muted font-semibold">
                    <input
                      type="checkbox"
                      checked={slot.responsive !== false}
                      onChange={(e) => updatePlacement(slot.id, { responsive: e.target.checked })}
                      className="rounded border-slate-500"
                    />
                    Full-Width Responsive
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
