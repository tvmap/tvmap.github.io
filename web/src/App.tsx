import { useCallback, useEffect, useRef, useState } from 'react';
import { FilterPanel } from './components/FilterPanel';
import { HoverTooltip } from './components/HoverTooltip';
import { MapCanvas, type MapCanvasHandle } from './components/MapCanvas';
import { ShowInspector } from './components/ShowInspector';
import { TopBar } from './components/TopBar';
import { ZoomControls } from './components/ZoomControls';
import {
  countActiveFilters,
  createDefaultFilters,
  useFilterEvaluation,
} from './state/useFilters';
import { useGraphData } from './state/useGraphData';
import type { FilterState } from './types/graph';

const FALLBACK_YEAR_BOUNDS: [number, number] = [1950, 2026];

export function App() {
  const { graph, details, loading, error } = useGraphData();
  const mapRef = useRef<MapCanvasHandle | null>(null);

  const yearBounds = graph?.bundle.meta.yearBounds ?? FALLBACK_YEAR_BOUNDS;
  const [filters, setFilters] = useState<FilterState>(() =>
    createDefaultFilters(FALLBACK_YEAR_BOUNDS)
  );
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [hoverState, setHoverState] = useState<{
    index: number | null;
    x: number;
    y: number;
  }>({ index: null, x: 0, y: 0 });

  const [filtersOpen, setFiltersOpen] = useState(false);

  useEffect(() => {
    if (graph) {
      setFilters((prev) => ({
        ...prev,
        yearRange: [graph.bundle.meta.yearBounds[0], graph.bundle.meta.yearBounds[1]],
      }));
    }
  }, [graph]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedIndex !== null) {
          setSelectedIndex(null);
        } else if (filtersOpen) {
          setFiltersOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedIndex, filtersOpen]);

  const nodes = graph?.bundle.nodes ?? [];
  const { mask, visibleCount } = useFilterEvaluation(nodes, filters, yearBounds);

  const handleHoverChange = useCallback((index: number | null, x: number, y: number) => {
    setHoverState((prev) => {
      if (prev.index === null && index === null) return prev;
      return { index, x, y };
    });
  }, []);

  const handleSelectShow = useCallback((index: number | null) => {
    setSelectedIndex(index);
    if (index !== null) {
      setFiltersOpen(false);
    }
  }, []);

  const handleFlyAndSelect = useCallback((nodeIndex: number) => {
    setSelectedIndex(nodeIndex);
    setFiltersOpen(false);
    mapRef.current?.flyToShow(nodeIndex, 1.65);
  }, []);

  const handleResetFilters = useCallback(() => {
    setFilters(createDefaultFilters(yearBounds));
  }, [yearBounds]);

  if (loading) {
    return (
      <main className="loading-screen">
        <div className="loading-card">
          <h1>TVMap</h1>
          <p>Loading TV show map...</p>
        </div>
      </main>
    );
  }

  if (error || !graph) {
    return (
      <main className="loading-screen">
        <div className="loading-card">
          <h1>Could not load TVMap</h1>
          <p>{error || 'Missing graph.json in public/data/. Run the Python pipeline first.'}</p>
        </div>
      </main>
    );
  }

  const activeFilterCount = countActiveFilters(filters, yearBounds);

  return (
    <div className="app-shell">
      <MapCanvas
        ref={mapRef}
        graph={graph}
        visibilityMask={mask}
        selectedIndex={selectedIndex}
        hoveredIndex={hoverState.index}
        onHoverChange={handleHoverChange}
        onSelectShow={handleSelectShow}
      />

      <TopBar
        graph={graph}
        details={details}
        visibleCount={visibleCount}
        animationMode={filters.animationMode}
        activeFilterCount={activeFilterCount}
        filtersOpen={filtersOpen}
        onAnimationModeChange={(mode) => setFilters((prev) => ({ ...prev, animationMode: mode }))}
        onToggleFilters={() => {
          setFiltersOpen((prev) => {
            const next = !prev;
            if (next) setSelectedIndex(null);
            return next;
          });
        }}
        onSelectSearchResult={handleFlyAndSelect}
      />

      <FilterPanel
        open={filtersOpen}
        dictionaries={graph.bundle.dictionaries}
        yearBounds={yearBounds}
        filters={filters}
        onChange={setFilters}
        onReset={handleResetFilters}
        onClose={() => setFiltersOpen(false)}
      />

      <ShowInspector
        graph={graph}
        details={details}
        selectedIndex={selectedIndex}
        visibilityMask={mask}
        onClose={() => setSelectedIndex(null)}
        onSelectNeighbor={handleFlyAndSelect}
      />

      <HoverTooltip
        graph={graph}
        nodeIndex={hoverState.index}
        screenX={hoverState.x}
        screenY={hoverState.y}
      />

      <ZoomControls
        onZoomIn={() => mapRef.current?.zoomBy(1.38)}
        onZoomOut={() => mapRef.current?.zoomBy(0.72)}
        onReset={() => mapRef.current?.resetView()}
      />
    </div>
  );
}
