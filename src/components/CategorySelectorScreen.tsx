import { ArrowRight, Bell, LayoutGrid } from 'lucide-react';
import { motion } from 'motion/react';
import type { CategorySettings, ExamCategoryItem, SiteSettings } from '../types/raavankingx';
import { BrandMark } from './BrandMark';

interface CategorySelectorScreenProps {
  siteSettings: SiteSettings;
  categorySettings: CategorySettings;
  onSelectCategory: (categoryId: string | null) => void;
  onOpenAnnouncement?: () => void;
}

export function CategorySelectorScreen({
  siteSettings,
  categorySettings,
  onSelectCategory,
  onOpenAnnouncement,
}: CategorySelectorScreenProps) {
  const categories: ExamCategoryItem[] = [...(categorySettings.categories || [])]
    .filter((c) => c.enabled)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  const isVertical = categorySettings.pickerLayout === 'vertical';

  return (
    <div className="min-h-screen rkx-ambient-bg flex flex-col">
      <header className="sticky top-0 z-20 border-b rkx-header-bar backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BrandMark
              brandName={siteSettings.brandName}
              logoUrl={siteSettings.logoUrl}
              size="sm"
            />
            <div className="min-w-0">
              <p className="font-display text-sm font-extrabold rkx-text-primary truncate leading-tight">
                {siteSettings.brandName}
              </p>
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] rkx-text-brand-accent truncate">
                {siteSettings.poweredByText}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onOpenAnnouncement && (
              <button
                type="button"
                onClick={onOpenAnnouncement}
                aria-label="Open announcements"
                className="rounded-xl border rkx-border rkx-surface-2 p-2 rkx-text-muted hover:rkx-text-accent"
              >
                <Bell className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onSelectCategory(null)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-3.5 py-2 text-xs font-bold rkx-text-accent"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              All Exams
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-8">
        <div className="text-center max-w-2xl mx-auto space-y-2.5">
          <p className="text-xs font-extrabold uppercase tracking-[0.22em] rkx-text-accent">
            Verified Access Unlocked
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold rkx-text-primary tracking-tight">
            Select Your Exam Category
          </h1>
          <p className="text-sm rkx-text-muted">
            Apna target exam category choose karein — wahi ke real mocks, books aur practice sets open honge.
          </p>
        </div>

        <div
          className={
            isVertical
              ? 'flex flex-col gap-4 max-w-3xl mx-auto'
              : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5'
          }
        >
          {categories.map((cat, idx) => (
            <motion.button
              key={cat.id}
              type="button"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: Math.min(idx * 0.05, 0.3) }}
              onClick={() => onSelectCategory(cat.id)}
              className={`group text-left rounded-[24px] border rkx-card overflow-hidden hover:border-cyan-500/60 transition-all shadow-[0_12px_30px_rgba(0,0,0,0.14)] ${
                isVertical ? 'flex flex-col sm:flex-row items-stretch' : 'flex flex-col'
              }`}
            >
              <div
                className={`relative overflow-hidden bg-gradient-to-br from-slate-900 via-slate-800 to-cyan-950 shrink-0 ${
                  isVertical ? 'h-40 sm:h-auto sm:w-56' : 'h-40 w-full'
                }`}
              >
                {cat.thumbnailUrl ? (
                  <img
                    src={cat.thumbnailUrl}
                    alt={cat.name}
                    className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="h-full w-full flex items-center justify-center">
                    <span className="font-display text-4xl font-black tracking-tight text-white/20">
                      {cat.name.slice(0, 2).toUpperCase()}
                    </span>
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
                {cat.logoUrl && (
                  <div className="absolute bottom-3 left-3 h-12 w-12 rounded-xl overflow-hidden border border-white/30 bg-black/50 backdrop-blur-sm p-1 shadow-lg">
                    <img
                      src={cat.logoUrl}
                      alt={`${cat.name} logo`}
                      className="h-full w-full object-contain rounded-lg"
                    />
                  </div>
                )}
              </div>

              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-lg font-extrabold rkx-text-primary group-hover:rkx-text-accent transition-colors leading-snug">
                      {cat.name}
                    </h2>
                    <span className="font-mono-tabular text-[11px] font-bold rkx-text-brand-accent shrink-0">
                      {cat.bookIds.length} {cat.bookIds.length === 1 ? 'Series' : 'Items'}
                    </span>
                  </div>
                  {cat.description && (
                    <p className="text-xs rkx-text-muted leading-relaxed line-clamp-2">
                      {cat.description}
                    </p>
                  )}
                  {(() => {
                    const examLogos = (cat.bookIds || [])
                      .map((id) => categorySettings.bookMetaOverrides?.[id]?.logoUrl || '')
                      .filter(Boolean)
                      .slice(0, 5);
                    if (examLogos.length === 0) return null;
                    return (
                      <div className="flex items-center -space-x-2 pt-1.5">
                        {examLogos.map((src, i) => (
                          <img
                            key={`${cat.id}_elogo_${i}`}
                            src={src}
                            alt=""
                            className="h-7 w-7 rounded-full object-cover border-2 border-white dark:border-slate-900 bg-black/40 shadow-sm"
                          />
                        ))}
                        {cat.bookIds.length > examLogos.length && (
                          <span className="h-7 min-w-7 px-1.5 rounded-full border-2 border-white dark:border-slate-900 bg-cyan-500/20 text-[10px] font-bold rkx-text-accent flex items-center justify-center">
                            +{cat.bookIds.length - examLogos.length}
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </div>

                <div className="pt-3 border-t rkx-border flex items-center justify-between text-xs font-bold">
                  <span className="rkx-text-muted capitalize">{cat.layout} view</span>
                  <span className="inline-flex items-center gap-1 rkx-text-accent group-hover:translate-x-0.5 transition-transform">
                    Enter Category
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>
            </motion.button>
          ))}
        </div>

        <div className="text-center pt-2">
          <button
            type="button"
            onClick={() => onSelectCategory(null)}
            className="inline-flex items-center gap-2 rounded-2xl border rkx-border rkx-surface-2 px-5 py-2.5 text-xs font-bold rkx-text-primary hover:border-cyan-500/40 transition-colors"
          >
            <LayoutGrid className="h-4 w-4 rkx-text-accent" />
            Explore All Exams &amp; Books
          </button>
        </div>
      </main>
    </div>
  );
}
