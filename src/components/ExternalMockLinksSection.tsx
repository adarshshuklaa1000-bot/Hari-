import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Columns2,
  ExternalLink,
  Rows3,
  Search,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { safeHref } from '../lib/url';
import type { ExternalMockLinkItem, SiteSettings } from '../types/raavankingx';
import { BrandMark } from './BrandMark';

interface ExternalMockLinksSectionProps {
  links: ExternalMockLinkItem[];
  siteSettings: SiteSettings;
  activeCategoryName?: string | null;
  compact?: boolean;
}

export function ExternalMockLinksSection({
  links,
  siteSettings,
  activeCategoryName = null,
  compact = false,
}: ExternalMockLinksSectionProps) {
  const [search, setSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState<string>('All');
  const [layoutMode, setLayoutMode] = useState<'horizontal' | 'vertical'>('horizontal');

  const enabledLinks = useMemo(
    () => [...links].filter((l) => l.enabled && safeHref(l.url)).sort((a, b) => a.layoutOrder - b.layoutOrder),
    [links]
  );

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const item of enabledLinks) {
      if (item.category.trim()) set.add(item.category.trim());
    }
    return Array.from(set);
  }, [enabledLinks]);

  const filteredLinks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const catFilter = activeCategoryName ? activeCategoryName.toLowerCase() : null;
    return enabledLinks.filter((item) => {
      if (catFilter) {
        const ic = item.category.toLowerCase();
        const matchesActive = ic.includes(catFilter) || catFilter.includes(ic);
        if (!matchesActive) return false;
      } else if (selectedCat !== 'All' && item.category.trim() !== selectedCat) {
        return false;
      }
      if (q && !`${item.title} ${item.category} ${item.description}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [enabledLinks, activeCategoryName, selectedCat, search]);

  if (enabledLinks.length === 0 || (compact && filteredLinks.length === 0)) {
    return null;
  }

  const tgUrl = siteSettings.telegramEnabled ? safeHref(siteSettings.telegramUrl) : '';

  return (
    <section className="space-y-4">
      {/* 100% RaavanKingX Branded Hub Header + Owner Telegram CTA */}
      {!compact && (
        <div className="rounded-[24px] border rkx-card p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <BrandMark
              brandName={siteSettings.brandName}
              logoUrl={siteSettings.logoUrl}
              size="md"
              animated={false}
            />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                  <ShieldCheck className="h-3 w-3" />
                  100% Free Practice
                </span>
                <span className="text-[11px] font-bold uppercase tracking-[0.16em] rkx-text-brand-accent truncate">
                  {siteSettings.poweredByText}
                </span>
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-extrabold rkx-text-primary leading-tight">
                {siteSettings.brandName} Free Mock Test Links
              </h2>
              <p className="text-xs sm:text-sm rkx-text-muted max-w-2xl">
                Official free practice series ke direct links — curated by {siteSettings.brandName}. Kisi bhi exam par click karke seedha free mock test start karein.
              </p>
            </div>
          </div>

          {tgUrl && (
            <a
              href={tgUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 inline-flex items-center justify-center gap-2 rounded-2xl bg-[#229ED9] hover:bg-[#1e8ec4] text-white px-5 py-3 text-xs sm:text-sm font-extrabold shadow-[0_10px_24px_rgba(34,158,217,0.3)] transition-colors"
            >
              <Send className="h-4 w-4" />
              Join {siteSettings.telegramChannelName || siteSettings.brandName} Telegram
            </a>
          )}
        </div>
      )}

      {compact && (
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div>
            <h3 className="font-display text-base sm:text-lg font-extrabold rkx-text-primary">
              More Free Practice Tests — {siteSettings.brandName}
            </h3>
            <p className="text-[11px] rkx-text-muted">
              Official free mock test links curated for {activeCategoryName}
            </p>
          </div>
          {tgUrl && (
            <a
              href={tgUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#229ED9]/15 border border-[#229ED9]/40 px-3 py-1.5 text-[11px] font-bold text-[#0c7fb5] dark:text-[#6fd0ff]"
            >
              <Send className="h-3 w-3" />
              Join {siteSettings.telegramChannelName || siteSettings.brandName}
            </a>
          )}
        </div>
      )}

      {/* Search + Category chips + Layout toggle */}
      {!compact && (
        <div className="rounded-2xl border rkx-card p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 flex-1 rounded-xl border rkx-border rkx-surface px-3.5 focus-within:border-cyan-500/60">
              <Search className="h-4 w-4 rkx-text-muted shrink-0" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Search ${siteSettings.brandName} free mock links (SSC CGL, NTPC, Group D, IBPS)...`}
                className="w-full bg-transparent py-2.5 text-sm rkx-text-primary placeholder:opacity-50 focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setLayoutMode('horizontal')}
                className={`inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-bold ${
                  layoutMode === 'horizontal'
                    ? 'rkx-cta-primary'
                    : 'border rkx-border rkx-surface-2 rkx-text-muted'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
                Grid
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('vertical')}
                className={`inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-bold ${
                  layoutMode === 'vertical'
                    ? 'rkx-cta-primary'
                    : 'border rkx-border rkx-surface-2 rkx-text-muted'
                }`}
              >
                <Rows3 className="h-3.5 w-3.5" />
                List
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCat(cat)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  selectedCat === cat
                    ? 'rkx-cta-primary'
                    : 'rkx-surface-2 rkx-text-muted border rkx-border hover:border-cyan-500/40'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Link Cards */}
      {filteredLinks.length === 0 ? (
        <div className="rounded-2xl border rkx-card p-8 text-center text-xs rkx-text-muted">
          No free mock links matched your search.
        </div>
      ) : (
        <div
          className={
            layoutMode === 'vertical' && !compact
              ? 'flex flex-col gap-3'
              : 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4'
          }
        >
          {filteredLinks.map((item) => {
            const href = safeHref(item.url);
            if (!href) return null;
            const isVert = layoutMode === 'vertical' && !compact;
            return (
              <a
                key={item.id}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className={`group rounded-2xl border rkx-card overflow-hidden hover:border-cyan-500/60 transition-all ${
                  isVert ? 'flex flex-col sm:flex-row items-stretch' : 'flex flex-col justify-between'
                }`}
              >
                {item.thumbnailUrl ? (
                  <div
                    className={`relative overflow-hidden bg-gradient-to-br from-slate-900 to-cyan-950 shrink-0 ${
                      isVert ? 'h-28 sm:h-auto sm:w-44' : 'h-32 w-full'
                    }`}
                  >
                    <img
                      src={item.thumbnailUrl}
                      alt={item.title}
                      className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />
                    {item.logoUrl && (
                      <img
                        src={item.logoUrl}
                        alt={`${item.title} logo`}
                        className="absolute bottom-2 left-2 h-10 w-10 rounded-xl object-contain bg-black/60 p-1 border border-white/35 shadow"
                      />
                    )}
                  </div>
                ) : null}

                <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-3">
                  <div className="flex items-start gap-3">
                    {!item.thumbnailUrl && (
                      <div className="h-12 w-12 rounded-xl border rkx-border rkx-surface-2 overflow-hidden shrink-0 flex items-center justify-center">
                        {item.logoUrl ? (
                          <img
                            src={item.logoUrl}
                            alt={`${item.title} logo`}
                            className="h-full w-full object-contain p-1"
                          />
                        ) : (
                          <span className="font-display text-sm font-black rkx-text-accent">
                            {item.title.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider rkx-text-accent truncate">
                          {item.category}
                        </span>
                        <span className="font-mono-tabular text-[10px] font-extrabold text-emerald-700 dark:text-emerald-300 shrink-0">
                          {item.badgeText || 'FREE'}
                        </span>
                      </div>
                      <h3 className="font-display text-base font-bold rkx-text-primary group-hover:rkx-text-accent transition-colors leading-snug">
                        {item.title}
                      </h3>
                      {item.description && (
                        <p className="text-xs rkx-text-muted line-clamp-2 leading-relaxed">
                          {item.description}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="pt-2.5 border-t rkx-border flex items-center justify-between text-xs">
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.14em] rkx-text-brand-accent truncate">
                      {siteSettings.brandName}
                    </span>
                    <span className="inline-flex items-center gap-1 font-bold rkx-text-accent shrink-0">
                      Start Free Test
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>
              </a>
            );
          })}
        </div>
      )}

      {!compact && (
        <p className="text-[11px] rkx-text-muted text-center flex items-center justify-center gap-1.5">
          <ExternalLink className="h-3 w-3 shrink-0" />
          Curated by <strong className="rkx-text-primary">{siteSettings.brandName}</strong>. Clicking a card opens the official free practice page in a new tab.
        </p>
      )}
    </section>
  );
}
