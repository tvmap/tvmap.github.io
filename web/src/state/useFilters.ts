import { useMemo } from 'react';
import type { FilterState, ShowNode } from '../types/graph';

export function createDefaultFilters(yearBounds: [number, number]): FilterState {
  return {
    animationMode: 'all',
    statusMode: 'all',
    genres: [],
    themes: [],
    networks: [],
    countries: [],
    yearRange: [yearBounds[0], yearBounds[1]],
    minRating: 0,
    activeClusterId: null,
  };
}

export function countActiveFilters(filters: FilterState, yearBounds: [number, number]): number {
  let count = 0;
  if (filters.animationMode !== 'all') count++;
  if (filters.statusMode !== 'all') count++;
  if (filters.genres.length > 0) count += filters.genres.length;
  if (filters.themes.length > 0) count += filters.themes.length;
  if (filters.networks.length > 0) count += filters.networks.length;
  if (filters.countries.length > 0) count += filters.countries.length;
  if (filters.yearRange[0] > yearBounds[0] || filters.yearRange[1] < yearBounds[1]) count++;
  if (filters.minRating > 0) count++;
  if (filters.activeClusterId !== null) count++;
  return count;
}

export function evaluateFilterMask(
  nodes: ShowNode[],
  filters: FilterState,
  yearBounds: [number, number]
): { mask: Uint8Array; visibleCount: number; clusterVisibleCounts: Map<number, number> } {
  const mask = new Uint8Array(nodes.length);
  const genreSet = filters.genres.length > 0 ? new Set(filters.genres) : null;
  const themeSet = filters.themes.length > 0 ? new Set(filters.themes) : null;
  const networkSet = filters.networks.length > 0 ? new Set(filters.networks) : null;
  const countrySet = filters.countries.length > 0 ? new Set(filters.countries) : null;
  const checkYear =
    filters.yearRange[0] > yearBounds[0] || filters.yearRange[1] < yearBounds[1];
  const [minY, maxY] = filters.yearRange;
  const minRating = filters.minRating;
  const animMode = filters.animationMode;
  const statusMode = filters.statusMode;
  const activeCluster = filters.activeClusterId;

  let visibleCount = 0;
  const clusterVisibleCounts = new Map<number, number>();

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];

    // 1. Anime / Animation mode
    if (animMode === 'hide-anime' && n.a === 2) continue;
    if (animMode === 'live-action' && n.a !== 0) continue;

    // 2. Ongoing / Ended status
    if (statusMode === 'ongoing' && n.st !== 1) continue;
    if (statusMode === 'ended' && n.st === 1) continue;

    // 3. Cluster isolation
    if (activeCluster !== null && n.c !== activeCluster) continue;

    // 4. Minimum rating
    if (minRating > 0 && n.v < minRating) continue;

    // 5. Year range overlap (matches if the show aired during [minY, maxY])
    if (checkYear && n.y0 > 0) {
      const endY = n.y1 >= n.y0 ? n.y1 : n.y0;
      if (endY < minY || n.y0 > maxY) continue;
    }

    // 6. Genres (match any selected genre)
    if (genreSet) {
      let matched = false;
      for (let j = 0; j < n.g.length; j++) {
        if (genreSet.has(n.g[j])) {
          matched = true;
          break;
        }
      }
      if (!matched) continue;
    }

    // 7. Themes & Sub-Genres (match any selected theme)
    if (themeSet) {
      const th = n.th || [];
      let matched = false;
      for (let j = 0; j < th.length; j++) {
        if (themeSet.has(th[j])) {
          matched = true;
          break;
        }
      }
      if (!matched) continue;
    }

    // 8. Networks & Platforms (match any selected network)
    if (networkSet) {
      let matched = false;
      for (let j = 0; j < n.n.length; j++) {
        if (networkSet.has(n.n[j])) {
          matched = true;
          break;
        }
      }
      if (!matched) continue;
    }

    // 9. Countries (match any selected country code)
    if (countrySet) {
      const co = n.co || [];
      let matched = false;
      for (let j = 0; j < co.length; j++) {
        if (countrySet.has(co[j])) {
          matched = true;
          break;
        }
      }
      if (!matched) continue;
    }

    mask[i] = 1;
    visibleCount++;
    clusterVisibleCounts.set(n.c, (clusterVisibleCounts.get(n.c) || 0) + 1);
  }

  return { mask, visibleCount, clusterVisibleCounts };
}

export function useFilterEvaluation(
  nodes: ShowNode[],
  filters: FilterState,
  yearBounds: [number, number]
) {
  return useMemo(
    () => evaluateFilterMask(nodes, filters, yearBounds),
    [nodes, filters, yearBounds]
  );
}
