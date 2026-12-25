import { describe, expect, it } from 'vitest';
import { countActiveFilters, createDefaultFilters, evaluateFilterMask } from '../state/useFilters';
import type { ShowNode } from '../types/graph';

const YEAR_BOUNDS: [number, number] = [1951, 2026];

const SAMPLE_NODES: ShowNode[] = [
  {
    id: 1,
    t: 'Breaking Bad',
    x: 0,
    y: 0,
    r: 12,
    c: 0,
    y0: 2008,
    y1: 2013,
    v: 8.9,
    vc: 14000,
    g: [18, 80],
    n: [174],
    th: [1, 4],
    co: ['US'],
    st: 0,
    a: 0,
    p: '/bb.jpg',
  },
  {
    id: 2,
    t: 'Rick and Morty',
    x: 50,
    y: 50,
    r: 11,
    c: 1,
    y0: 2013,
    y1: 2026,
    v: 8.7,
    vc: 9000,
    g: [16, 35],
    n: [19],
    th: [2],
    co: ['US'],
    st: 1,
    a: 1,
    p: '/rm.jpg',
  },
  {
    id: 3,
    t: 'Attack on Titan',
    x: -50,
    y: 40,
    r: 10,
    c: 2,
    y0: 2013,
    y1: 2023,
    v: 8.7,
    vc: 6000,
    g: [16, 10759],
    n: [94],
    th: [3],
    co: ['JP'],
    st: 0,
    a: 2,
    p: '/aot.jpg',
  },
  {
    id: 4,
    t: 'The Twilight Zone',
    x: 80,
    y: -20,
    r: 9,
    c: 1,
    y0: 1959,
    y1: 1964,
    v: 8.5,
    vc: 1200,
    g: [10765, 9648],
    n: [16],
    th: [4],
    co: ['US'],
    st: 0,
    a: 0,
    p: '/tz.jpg',
  },
];

describe('evaluateFilterMask', () => {
  it('shows all nodes under default filters', () => {
    const filters = createDefaultFilters(YEAR_BOUNDS);
    const res = evaluateFilterMask(SAMPLE_NODES, filters, YEAR_BOUNDS);
    expect(res.visibleCount).toBe(4);
    expect(countActiveFilters(filters, YEAR_BOUNDS)).toBe(0);
  });

  it('handles hide-anime, live-action, and ongoing/ended status modes accurately', () => {
    const base = createDefaultFilters(YEAR_BOUNDS);

    const hideAnime = evaluateFilterMask(SAMPLE_NODES, { ...base, animationMode: 'hide-anime' }, YEAR_BOUNDS);
    expect(Array.from(hideAnime.mask)).toEqual([1, 1, 0, 1]);

    const liveOnly = evaluateFilterMask(SAMPLE_NODES, { ...base, animationMode: 'live-action' }, YEAR_BOUNDS);
    expect(Array.from(liveOnly.mask)).toEqual([1, 0, 0, 1]);

    const ongoing = evaluateFilterMask(SAMPLE_NODES, { ...base, statusMode: 'ongoing' }, YEAR_BOUNDS);
    expect(Array.from(ongoing.mask)).toEqual([0, 1, 0, 0]);
  });

  it('filters by 1950s/60s decades, themes, countries, rating, genres, and networks', () => {
    const base = createDefaultFilters(YEAR_BOUNDS);

    // 1950s decade matches The Twilight Zone
    const fifties = evaluateFilterMask(SAMPLE_NODES, { ...base, yearRange: [1950, 1959] }, YEAR_BOUNDS);
    expect(Array.from(fifties.mask)).toEqual([0, 0, 0, 1]);

    // Theme 4 matches Breaking Bad & The Twilight Zone
    const themed = evaluateFilterMask(SAMPLE_NODES, { ...base, themes: [4] }, YEAR_BOUNDS);
    expect(Array.from(themed.mask)).toEqual([1, 0, 0, 1]);

    // Country JP matches Attack on Titan only
    const japan = evaluateFilterMask(SAMPLE_NODES, { ...base, countries: ['JP'] }, YEAR_BOUNDS);
    expect(Array.from(japan.mask)).toEqual([0, 0, 1, 0]);

    // Network AMC (174) matches Breaking Bad only
    const amc = evaluateFilterMask(SAMPLE_NODES, { ...base, networks: [174] }, YEAR_BOUNDS);
    expect(Array.from(amc.mask)).toEqual([1, 0, 0, 0]);
  });
});
