// ─── LibraryMovieStylesTab — Epic Hertz Studio v2 ────────────────────────────
// Dedicated library section for Movie Style Text Templates:
// - Blockbuster action trailers, Film Noir, Sci-Fi Odyssey, Vintage 35mm, Hollywood Gold, etc.
// - Formats video text and captions with cinematic typography, animations, colors, and letter-spacing.
import React, { useState, useMemo } from 'react';
import { Search, Heart } from 'lucide-react';
import type { Segment, CaptionStyle } from '../../types';
import { CAPTION_TEMPLATES, FEATURED_CAPTION_TEMPLATE_IDS } from '../../engine/templateCatalog';
import { templateToStyle } from '../../engine/templateSchema';
import StyleThumbnail from '../StyleThumbnail';
import { toggleFavoritePresetId } from '../userPresets';

export interface LibraryMovieStylesTabProps {
  style: CaptionStyle;
  sampleSegment: Segment;
  favorites: string[];
  onFavoritesChange: (favs: string[]) => void;
  onApplyPreset: (targetStyle: CaptionStyle, name: string) => void;
  onNotification?: (msg: string) => void;
}

export const LibraryMovieStylesTab: React.FC<LibraryMovieStylesTabProps> = ({
  style,
  sampleSegment,
  favorites,
  onFavoritesChange,
  onApplyPreset,
  onNotification,
}) => {
  const [search, setSearch] = useState('');
  const [hoveredPresetId, setHoveredPresetId] = useState<string | null>(null);

  // Use the same featured cinematic styles as the caption gallery.
  const movieTemplateItems = useMemo(() => {
    const featured = new Set<string>(FEATURED_CAPTION_TEMPLATE_IDS);
    return CAPTION_TEMPLATES.filter((t) => t.category === 'Cinematic' && featured.has(t.id)).map(
      (t) => ({
        template: t,
        style: templateToStyle(t),
      }),
    );
  }, []);

  const filteredTemplates = useMemo(() => {
    return movieTemplateItems.filter(({ template }) => {
      const q = search.toLowerCase().trim();
      return (
        !q ||
        template.name.toLowerCase().includes(q) ||
        (template.description || '').toLowerCase().includes(q) ||
        template.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [movieTemplateItems, search]);

  const handleApply = (targetStyle: CaptionStyle, name: string) => {
    onApplyPreset(targetStyle, name);
    if (onNotification) {
      onNotification(`Applied "${name}" movie style to captions`);
    }
  };

  return (
    <div className="space-y-3 pb-8">
      {/* Screen-reader accessible section header */}
      <h2 className="sr-only">
        <span>Movie Style Text Templates</span>
        <span>{movieTemplateItems.length} featured styles</span>
      </h2>

      {/* Search Input */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-smoke absolute left-2.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search movie styles…"
          className="w-full bg-ink-2 border border-white/10 focus:border-amber-400 rounded-lg pl-8 pr-3 py-1.5 text-xs text-bone placeholder:text-smoke/60 focus:outline-none"
        />
      </div>

      {/* Movie Templates Grid */}
      {filteredTemplates.length === 0 ? (
        <div className="py-8 text-center text-xs text-smoke">
          No movie styles match your search.
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          {filteredTemplates.map(({ template, style: tStyle }) => {
            const isFav = favorites.includes(template.id);
            const isSelected = style.id === tStyle.id || style.name === template.name;

            return (
              <div
                key={template.id}
                onClick={() => handleApply(tStyle, template.name)}
                onMouseEnter={() => setHoveredPresetId(template.id)}
                onMouseLeave={() => setHoveredPresetId(null)}
                title={`${template.name}${template.description ? `: ${template.description}` : ''}`}
                className={`group relative rounded-xl bg-ink-2 border p-2 cursor-pointer transition-all hover:scale-102 flex flex-col gap-1.5 shadow-sm ${
                  isSelected
                    ? 'border-amber-400 ring-1 ring-amber-400/40 bg-amber-400/10'
                    : 'border-white/10 hover:border-amber-400/60 hover:bg-[#1d1d1b]'
                }`}
              >
                {/* Live Canvas Preview with User's Actual Text */}
                <StyleThumbnail
                  style={tStyle}
                  sampleSegment={sampleSegment}
                  isHovered={hoveredPresetId === template.id}
                  className="rounded-lg overflow-hidden"
                />

                {/* Card Meta & Badges */}
                <div className="flex items-center justify-between gap-1 pt-0.5">
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-bone truncate block leading-snug group-hover:text-amber-300">
                      {template.name}
                    </span>
                    <span className="text-[9px] text-smoke font-mono uppercase tracking-wider block truncate">
                      {template.tags.slice(0, 2).join(' • ')}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onFavoritesChange(toggleFavoritePresetId(template.id));
                    }}
                    className="p-1 rounded text-smoke hover:text-amber-400 shrink-0 cursor-pointer"
                    title={isFav ? 'Remove from favorites' : 'Add to favorites'}
                  >
                    <Heart
                      className={`w-3.5 h-3.5 ${
                        isFav ? 'fill-amber-400 text-amber-400' : 'text-smoke/60'
                      }`}
                    />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default LibraryMovieStylesTab;
