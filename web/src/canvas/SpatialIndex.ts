import type { ShowNode } from '../types/graph';

/** Uniform grid spatial hash for fast viewport culling and pointer hit-testing. */
export class SpatialIndex {
  private readonly cellSize: number;
  private readonly cells = new Map<string, number[]>();
  private readonly nodes: ShowNode[];

  constructor(nodes: ShowNode[], cellSize = 96) {
    this.nodes = nodes;
    this.cellSize = cellSize;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const key = this.cellKey(Math.floor(node.x / cellSize), Math.floor(node.y / cellSize));
      let bucket = this.cells.get(key);
      if (!bucket) {
        bucket = [];
        this.cells.set(key, bucket);
      }
      bucket.push(i);
    }
  }

  private cellKey(cx: number, cy: number): string {
    return `${cx},${cy}`;
  }

  queryRect(minX: number, minY: number, maxX: number, maxY: number): number[] {
    const cx0 = Math.floor(minX / this.cellSize) - 1;
    const cy0 = Math.floor(minY / this.cellSize) - 1;
    const cx1 = Math.floor(maxX / this.cellSize) + 1;
    const cy1 = Math.floor(maxY / this.cellSize) + 1;

    const result: number[] = [];
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const bucket = this.cells.get(this.cellKey(cx, cy));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const idx = bucket[i];
          const n = this.nodes[idx];
          if (n.x >= minX && n.x <= maxX && n.y >= minY && n.y <= maxY) {
            result.push(idx);
          }
        }
      }
    }
    return result;
  }

  hitTest(
    worldX: number,
    worldY: number,
    scale: number,
    visibilityMask: Uint8Array | null,
    posterBlend: number
  ): number | null {
    const searchRadius = Math.max(24 / scale, 34);
    const candidates = this.queryRect(
      worldX - searchRadius,
      worldY - searchRadius,
      worldX + searchRadius,
      worldY + searchRadius
    );

    let bestIndex: number | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < candidates.length; i++) {
      const idx = candidates[i];
      if (visibilityMask && visibilityMask[idx] === 0) continue;
      const n = this.nodes[idx];

      if (posterBlend > 0.35) {
        const halfW = getPosterWorldWidth(n.r) * 0.5 + 3 / scale;
        const halfH = halfW * 1.5;
        const dx = Math.abs(worldX - n.x);
        const dy = Math.abs(worldY - n.y);
        if (dx <= halfW && dy <= halfH) {
          const dist = Math.hypot(dx, dy);
          if (dist < bestScore) {
            bestScore = dist;
            bestIndex = idx;
          }
        }
      } else {
        const hitR = Math.max(n.r * 1.15, 10 / scale);
        const dist = Math.hypot(worldX - n.x, worldY - n.y);
        if (dist <= hitR) {
          // Slight tie-break preference for closer & more prominent nodes
          const score = dist - n.r * 0.12;
          if (score < bestScore) {
            bestScore = score;
            bestIndex = idx;
          }
        }
      }
    }

    return bestIndex;
  }
}

export function getPosterWorldWidth(nodeRadius: number): number {
  return Math.max(22, Math.min(38, nodeRadius * 2.55));
}
