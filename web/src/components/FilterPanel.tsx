import { useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import type { FilterState, GraphDictionaries, StatusFilterMode } from '../types/graph';

interface FilterPanelProps {
  open: boolean;
  dictionaries: GraphDictionaries;
  yearBounds: [number, number];
  filters: FilterState;
  onChange: (next: FilterState) => void;
  onReset: () => void;
  onClose: () => void;
}

const DECADE_PRESETS: { label: string; range: [number, number] | null }[] = [
  { label: 'All', range: null },
  { label: '50s', range: [1950, 1959] },
  { label: '60s', range: [1960, 1969] },
  { label: '70s', range: [1970, 1979] },
  { label: '80s', range: [1980, 1989] },
  { label: '90s', range: [1990, 1999] },
  { label: '2000s', range: [2000, 2009] },
  { label: '2010s', range: [2010, 2019] },
  { label: '2020s', range: [2020, 2029] },
];

const STATUS_OPTIONS: { value: StatusFilterMode; label: string }[] = [
  { value: 'all', label: 'Any Status' },
  { value: 'ongoing', label: 'Ongoing' },
  { value: 'ended', label: 'Ended' },
];

export function FilterPanel({
  open,
  dictionaries,
  yearBounds,
  filters,
  onChange,
  onReset,
  onClose,
}: FilterPanelProps) {
  const [themeQuery, setThemeQuery] = useState('');
  const [showAllThemes, setShowAllThemes] = useState(false);

  if (!open) return null;

  const [boundMin, boundMax] = yearBounds;
  const [curMin, curMax] = filters.yearRange;

  const genreList = Object.entries(dictionaries.genres)
    .map(([id, name]) => ({ id: Number(id), name }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const allThemes = dictionaries.topThemes || [];
  const filteredThemes = themeQuery.trim()
    ? allThemes.filter((t) => t.name.toLowerCase().includes(themeQuery.trim().toLowerCase()))
    : showAllThemes
    ? allThemes
    : allThemes.slice(0, 18);

  const networkList = dictionaries.topNetworks.slice(0, 24);
  const countryList = (dictionaries.topCountries || []).slice(0, 16);

  const toggleNumber = (list: number[], id: number): number[] =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const toggleString = (list: string[], code: string): string[] =>
    list.includes(code) ? list.filter((x) => x !== code) : [...list, code];

  const applyDecade = (range: [number, number] | null) => {
    if (!range) {
      onChange({ ...filters, yearRange: [boundMin, boundMax] });
    } else {
      const clampedMin = Math.max(boundMin, range[0]);
      const clampedMax = Math.min(boundMax, range[1]);
      onChange({ ...filters, yearRange: [clampedMin, Math.max(clampedMin, clampedMax)] });
    }
  };

  return (
    <aside className="floating-panel filter-panel" aria-label="Map Filters">
      <div className="panel-header">
        <h2>Filters</h2>
        <div className="panel-header-actions">
          <button type="button" className="text-btn" onClick={onReset}>
            <RotateCcw size={13} aria-hidden="true" />
            <span>Reset</span>
          </button>
          <button type="button" className="icon-btn" aria-label="Close filters" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="panel-body">
        {/* Year / Decade Scrubber */}
        <section className="filter-section">
          <div className="filter-label-row">
            <label htmlFor="year-min-slider">Aired Years</label>
            <span className="filter-readout">
              {curMin} to {curMax}
            </span>
          </div>

          <div className="dual-range-wrap">
            <div className="dual-range-track" aria-hidden="true">
              <div
                className="dual-range-fill"
                style={{
                  left: `${((curMin - boundMin) / Math.max(1, boundMax - boundMin)) * 100}%`,
                  right: `${((boundMax - curMax) / Math.max(1, boundMax - boundMin)) * 100}%`,
                }}
              />
            </div>
            <input
              id="year-min-slider"
              type="range"
              className="dual-range-input"
              aria-label="Start year"
              min={boundMin}
              max={boundMax}
              value={curMin}
              onChange={(e) => {
                const next = Math.min(Number(e.target.value), curMax);
                onChange({ ...filters, yearRange: [next, curMax] });
              }}
            />
            <input
              id="year-max-slider"
              type="range"
              className="dual-range-input"
              aria-label="End year"
              min={boundMin}
              max={boundMax}
              value={curMax}
              onChange={(e) => {
                const next = Math.max(Number(e.target.value), curMin);
                onChange({ ...filters, yearRange: [curMin, next] });
              }}
            />
          </div>

          <div className="preset-row">
            {DECADE_PRESETS.filter((p) => p.range === null || p.range[1] >= boundMin).map((p) => {
              const isAll = p.range === null;
              const active = isAll
                ? curMin === boundMin && curMax === boundMax
                : curMin === Math.max(boundMin, p.range![0]) &&
                  curMax === Math.min(boundMax, p.range![1]);
              return (
                <button
                  key={p.label}
                  type="button"
                  className={`preset-btn ${active ? 'is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => applyDecade(p.range)}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Show Status */}
        <section className="filter-section">
          <div className="filter-label-row">
            <span>Status</span>
          </div>
          <div className="segmented-control full-width" role="group" aria-label="Show status">
            {STATUS_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                className={`seg-btn ${filters.statusMode === opt.value ? 'is-active' : ''}`}
                aria-pressed={filters.statusMode === opt.value}
                onClick={() => onChange({ ...filters, statusMode: opt.value })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </section>

        {/* Minimum Rating */}
        <section className="filter-section">
          <div className="filter-label-row">
            <label htmlFor="rating-slider">Minimum Rating</label>
            <span className="filter-readout">
              {filters.minRating > 0 ? `${filters.minRating.toFixed(1)}+` : 'Any'}
            </span>
          </div>
          <input
            id="rating-slider"
            type="range"
            className="single-range"
            min={0}
            max={9}
            step={0.5}
            value={filters.minRating}
            onChange={(e) => onChange({ ...filters, minRating: Number(e.target.value) })}
          />
        </section>

        {/* Genres */}
        <section className="filter-section">
          <div className="filter-label-row">
            <span>Genres</span>
            {filters.genres.length > 0 && (
              <span className="filter-readout">{filters.genres.length} selected</span>
            )}
          </div>
          <div className="chip-grid">
            {genreList.map((g) => {
              const active = filters.genres.includes(g.id);
              return (
                <button
                  key={g.id}
                  type="button"
                  className={`chip-btn ${active ? 'is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => onChange({ ...filters, genres: toggleNumber(filters.genres, g.id) })}
                >
                  {g.name}
                </button>
              );
            })}
          </div>
        </section>

        {/* Granular Sub-Genres & Themes */}
        {allThemes.length > 0 && (
          <section className="filter-section">
            <div className="filter-label-row">
              <label htmlFor="theme-filter-input">Sub-Genres &amp; Themes</label>
              {filters.themes.length > 0 && (
                <span className="filter-readout">{filters.themes.length} selected</span>
              )}
            </div>
            <input
              id="theme-filter-input"
              type="search"
              className="mini-search"
              placeholder="Filter themes (e.g. superhero, sitcom, time travel)..."
              value={themeQuery}
              onChange={(e) => setThemeQuery(e.target.value)}
            />
            <div className="chip-grid">
              {filteredThemes.map((th) => {
                const active = filters.themes.includes(th.id);
                return (
                  <button
                    key={th.id}
                    type="button"
                    className={`chip-btn ${active ? 'is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() =>
                      onChange({ ...filters, themes: toggleNumber(filters.themes, th.id) })
                    }
                  >
                    {th.name}
                  </button>
                );
              })}
            </div>
            {!themeQuery.trim() && allThemes.length > 18 && (
              <button
                type="button"
                className="text-btn align-start"
                onClick={() => setShowAllThemes((prev) => !prev)}
              >
                {showAllThemes ? 'Show fewer themes' : `Show all ${allThemes.length} themes`}
              </button>
            )}
          </section>
        )}

        {/* Countries & Regions */}
        {countryList.length > 0 && (
          <section className="filter-section">
            <div className="filter-label-row">
              <span>Countries &amp; Regions</span>
              {filters.countries.length > 0 && (
                <span className="filter-readout">{filters.countries.length} selected</span>
              )}
            </div>
            <div className="chip-grid">
              {countryList.map((c) => {
                const active = filters.countries.includes(c.code);
                return (
                  <button
                    key={c.code}
                    type="button"
                    className={`chip-btn ${active ? 'is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() =>
                      onChange({ ...filters, countries: toggleString(filters.countries, c.code) })
                    }
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* Streaming Networks */}
        <section className="filter-section">
          <div className="filter-label-row">
            <span>Networks &amp; Platforms</span>
            {filters.networks.length > 0 && (
              <span className="filter-readout">{filters.networks.length} selected</span>
            )}
          </div>
          <div className="chip-grid">
            {networkList.map((net) => {
              const active = filters.networks.includes(net.id);
              return (
                <button
                  key={net.id}
                  type="button"
                  className={`chip-btn ${active ? 'is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() =>
                    onChange({ ...filters, networks: toggleNumber(filters.networks, net.id) })
                  }
                >
                  {net.name}
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </aside>
  );
}
