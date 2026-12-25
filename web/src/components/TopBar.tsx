import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, SlidersHorizontal, X } from 'lucide-react';
import type { AnimationFilterMode, DetailsMap, IndexedGraph } from '../types/graph';

interface TopBarProps {
  graph: IndexedGraph;
  details: DetailsMap;
  visibleCount: number;
  animationMode: AnimationFilterMode;
  activeFilterCount: number;
  filtersOpen: boolean;
  onAnimationModeChange: (mode: AnimationFilterMode) => void;
  onToggleFilters: () => void;
  onSelectSearchResult: (nodeIndex: number) => void;
}

interface SearchHit {
  nodeIndex: number;
  title: string;
  year: number;
  rating: number;
  genreLabel: string;
  clusterColor: string;
  score: number;
}

const ANIM_OPTIONS: { value: AnimationFilterMode; label: string }[] = [
  { value: 'all', label: 'All TV' },
  { value: 'hide-anime', label: 'Hide Anime' },
  { value: 'live-action', label: 'Live-Action' },
];

export function TopBar({
  graph,
  details,
  visibleCount,
  animationMode,
  activeFilterCount,
  filtersOpen,
  onAnimationModeChange,
  onToggleFilters,
  onSelectSearchResult,
}: TopBarProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !inInput)) {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const results = useMemo<SearchHit[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const nodes = graph.bundle.nodes;
    const hits: SearchHit[] = [];

    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const titleLower = n.t.toLowerCase();
      let score = 0;

      if (titleLower === q) {
        score = 1000;
      } else if (titleLower.startsWith(q)) {
        score = 650;
      } else if (titleLower.includes(q)) {
        score = 420;
      } else {
        const d = details[String(n.id)];
        if (d) {
          if (d.originalTitle.toLowerCase().includes(q)) {
            score = 320;
          } else if (d.creators.some((c) => c.toLowerCase().includes(q))) {
            score = 260;
          } else if (d.keywords.some((k) => k.toLowerCase().includes(q))) {
            score = 190;
          }
        }
      }

      if (score > 0) {
        const cluster = graph.clusterById.get(n.c);
        const genres = n.g
          .slice(0, 2)
          .map((gid) => graph.bundle.dictionaries.genres[String(gid)])
          .filter(Boolean)
          .join(', ');
        hits.push({
          nodeIndex: i,
          title: n.t,
          year: n.y0,
          rating: n.v,
          genreLabel: genres || 'TV',
          clusterColor: cluster?.color || '#38bdf8',
          score: score + Math.log1p(n.vc) * 14,
        });
      }
    }

    hits.sort((a, b) => b.score - a.score);
    return hits.slice(0, 12);
  }, [query, graph, details]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  const pickHit = (hit: SearchHit) => {
    onSelectSearchResult(hit.nodeIndex);
    setQuery(hit.title);
    setOpen(false);
    inputRef.current?.blur();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
      return;
    }
    if (e.key === 'ArrowDown' && results.length > 0) {
      e.preventDefault();
      setOpen(true);
      setActiveIdx((prev) => (prev + 1) % results.length);
      return;
    }
    if (e.key === 'ArrowUp' && results.length > 0) {
      e.preventDefault();
      setOpen(true);
      setActiveIdx((prev) => (prev - 1 + results.length) % results.length);
      return;
    }
    if (e.key === 'Enter') {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
      if (results.length > 0) {
        e.preventDefault();
        pickHit(results[Math.min(activeIdx, results.length - 1)]);
      }
    }
  };

  return (
    <header className="top-bar" role="banner">
      <div className="top-bar-brand">
        <img
          src={`${import.meta.env.BASE_URL}logo.png`}
          alt="TVMap logo"
          className="brand-logo-img"
          width={36}
          height={36}
        />
        <div className="brand-text">
          <h1>TVMap</h1>
          <span className="brand-count" aria-live="polite">
            {visibleCount.toLocaleString()} / {graph.bundle.meta.nodeCount.toLocaleString()} shows
          </span>
        </div>
      </div>

      <div className="search-wrap" ref={containerRef}>
        <label htmlFor="tvmap-search" className="visually-hidden">
          Search TV shows, creators, or keywords
        </label>
        <Search size={15} className="search-icon" aria-hidden="true" />
        <input
          id="tvmap-search"
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={open && results.length > 0}
          aria-controls="tvmap-search-results"
          aria-autocomplete="list"
          placeholder="Search shows, creators, themes... (/)"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          autoComplete="off"
        />
        {query && (
          <button
            type="button"
            className="search-clear"
            aria-label="Clear search"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
          >
            <X size={14} />
          </button>
        )}

        {open && query.trim().length > 0 && (
          <ul id="tvmap-search-results" className="search-dropdown" role="listbox">
            {results.length === 0 ? (
              <li className="search-empty">No matching shows found</li>
            ) : (
              results.map((hit, idx) => (
                <li
                  key={hit.nodeIndex}
                  role="option"
                  aria-selected={idx === activeIdx}
                  className={`search-item ${idx === activeIdx ? 'is-active' : ''}`}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pickHit(hit);
                  }}
                >
                  <span
                    className="cluster-dot"
                    style={{ backgroundColor: hit.clusterColor }}
                    aria-hidden="true"
                  />
                  <div className="search-item-main">
                    <span className="search-item-title">{hit.title}</span>
                    <span className="search-item-meta">
                      {hit.year > 0 ? hit.year : 'N/A'} &middot; {hit.genreLabel}
                    </span>
                  </div>
                  {hit.rating > 0 && <span className="search-item-score">{hit.rating.toFixed(1)}</span>}
                </li>
              ))
            )}
          </ul>
        )}
      </div>

      <div className="top-bar-controls">
        <div className="segmented-control" role="group" aria-label="Animation visibility">
          {ANIM_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={`seg-btn ${animationMode === opt.value ? 'is-active' : ''}`}
              aria-pressed={animationMode === opt.value}
              onClick={() => onAnimationModeChange(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className={`hud-btn ${filtersOpen ? 'is-active' : ''}`}
          aria-expanded={filtersOpen}
          onClick={onToggleFilters}
        >
          <SlidersHorizontal size={15} aria-hidden="true" />
          <span>Filters</span>
          {activeFilterCount > 0 && <span className="badge-count">{activeFilterCount}</span>}
        </button>
      </div>
    </header>
  );
}
