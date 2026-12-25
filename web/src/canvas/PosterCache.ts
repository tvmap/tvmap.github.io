import type { AtlasMeta, ShowNode } from '../types/graph';

const TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p/w185';
const MAX_DIRECT_CACHE = 400;
const MAX_CONCURRENT_DIRECT = 12;

interface AtlasEntry {
  img: HTMLImageElement | null;
  status: 'loading' | 'ready' | 'error';
}

interface DirectEntry {
  img: HTMLImageElement | null;
  status: 'loading' | 'ready' | 'error';
  lastUsed: number;
}

export interface PosterDrawSource {
  img: HTMLImageElement;
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * Dual-tier poster cache:
 * 1. Primary: Local cluster-ordered WebP sprite atlases (public/posters/atlas_N.webp)
 *    loading 256 posters in a single instant local request.
 * 2. Fallback: Bounded LRU direct TMDB CDN cache for nodes without an atlas entry.
 */
export class PosterCache {
  private readonly atlases = new Map<number, AtlasEntry>();
  private readonly direct = new Map<string, DirectEntry>();
  private readonly directQueue: string[] = [];
  private activeDirect = 0;
  private tickCounter = 0;
  private readonly onReady: () => void;
  private readonly atlasMeta: AtlasMeta | undefined;
  private readonly baseUrl: string;

  constructor(onReady: () => void, atlasMeta?: AtlasMeta) {
    this.onReady = onReady;
    this.atlasMeta = atlasMeta;
    this.baseUrl = import.meta.env.BASE_URL || './';
  }

  /** Warm up the first few local WebP atlases right after boot so zooming in is instant. */
  preloadInitialAtlases(maxCount = 4): void {
    if (!this.atlasMeta) return;
    const n = Math.min(maxCount, this.atlasMeta.count);
    for (let i = 0; i < n; i++) {
      this.getAtlasImage(i);
    }
  }

  getPosterSource(node: ShowNode): PosterDrawSource | null {
    // 1. Try instant local WebP sprite atlas first
    if (node.at && this.atlasMeta) {
      const [atlasIdx, col, row] = node.at;
      const atlasImg = this.getAtlasImage(atlasIdx);
      if (atlasImg) {
        return {
          img: atlasImg,
          sx: col * this.atlasMeta.tileW,
          sy: row * this.atlasMeta.tileH,
          sw: this.atlasMeta.tileW,
          sh: this.atlasMeta.tileH,
        };
      }
      return null;
    }

    // 2. Fallback to direct TMDB thumbnail
    if (!node.p) return null;
    const directImg = this.getDirectImage(node.p);
    if (!directImg) return null;
    return {
      img: directImg,
      sx: 0,
      sy: 0,
      sw: directImg.naturalWidth,
      sh: directImg.naturalHeight,
    };
  }

  private getAtlasImage(atlasIdx: number): HTMLImageElement | null {
    const existing = this.atlases.get(atlasIdx);
    if (existing) {
      return existing.status === 'ready' ? existing.img : null;
    }

    this.atlases.set(atlasIdx, { img: null, status: 'loading' });
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      this.atlases.set(atlasIdx, { img, status: 'ready' });
      this.onReady();
    };
    img.onerror = () => {
      this.atlases.set(atlasIdx, { img: null, status: 'error' });
    };
    img.src = `${this.baseUrl}posters/atlas_${atlasIdx}.webp`;
    return null;
  }

  private getDirectImage(posterPath: string): HTMLImageElement | null {
    const existing = this.direct.get(posterPath);
    if (existing) {
      existing.lastUsed = ++this.tickCounter;
      return existing.status === 'ready' ? existing.img : null;
    }

    this.direct.set(posterPath, {
      img: null,
      status: 'loading',
      lastUsed: ++this.tickCounter,
    });
    this.directQueue.push(posterPath);
    this.evictDirectIfNeeded();
    this.drainDirectQueue();
    return null;
  }

  private drainDirectQueue(): void {
    while (this.activeDirect < MAX_CONCURRENT_DIRECT && this.directQueue.length > 0) {
      const path = this.directQueue.shift()!;
      const entry = this.direct.get(path);
      if (!entry || entry.status !== 'loading') continue;

      this.activeDirect++;
      const img = new Image();
      img.decoding = 'async';
      img.crossOrigin = 'anonymous';

      const finish = (ok: boolean) => {
        this.activeDirect = Math.max(0, this.activeDirect - 1);
        const current = this.direct.get(path);
        if (current) {
          current.status = ok ? 'ready' : 'error';
          current.img = ok ? img : null;
        }
        if (ok) this.onReady();
        this.drainDirectQueue();
      };

      img.onload = () => finish(true);
      img.onerror = () => finish(false);
      img.src = `${TMDB_POSTER_BASE}${path}`;
    }
  }

  private evictDirectIfNeeded(): void {
    if (this.direct.size <= MAX_DIRECT_CACHE) return;
    let oldestKey: string | null = null;
    let oldestTick = Infinity;
    for (const [k, v] of this.direct.entries()) {
      if (v.status !== 'loading' && v.lastUsed < oldestTick) {
        oldestTick = v.lastUsed;
        oldestKey = k;
      }
    }
    if (oldestKey) this.direct.delete(oldestKey);
  }
}

export function getPosterUrl(posterPath: string, size: 'w185' | 'w342' = 'w342'): string | null {
  if (!posterPath) return null;
  return `https://image.tmdb.org/t/p/${size}${posterPath}`;
}

export function getAtlasUrl(atlasIdx: number): string {
  const base = import.meta.env.BASE_URL || './';
  return `${base}posters/atlas_${atlasIdx}.webp`;
}
