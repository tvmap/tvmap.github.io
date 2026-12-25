import { describe, expect, it } from 'vitest';
import { Camera } from '../canvas/Camera';
import { SpatialIndex } from '../canvas/SpatialIndex';
import type { ShowNode } from '../types/graph';

const NODES: ShowNode[] = [
  { id: 1, t: 'Alpha', x: 0, y: 0, r: 10, c: 0, y0: 2020, y1: 2024, v: 8.5, vc: 1000, g: [], n: [], a: 0, p: '' },
  { id: 2, t: 'Beta', x: 250, y: -180, r: 8, c: 1, y0: 2018, y1: 2021, v: 8.0, vc: 500, g: [], n: [], a: 0, p: '' },
];

describe('Camera and SpatialIndex', () => {
  it('round-trips worldToScreen and screenToWorld transforms accurately', () => {
    const cam = new Camera();
    cam.x = 42.5;
    cam.y = -18.25;
    cam.scale = 1.75;

    const [sx, sy] = cam.worldToScreen(120, -64, 1280, 720);
    const [wx, wy] = cam.screenToWorld(sx, sy, 1280, 720);

    expect(wx).toBeCloseTo(120, 6);
    expect(wy).toBeCloseTo(-64, 6);
  });

  it('finds visible nodes inside viewport rect and respects visibility mask during hitTest', () => {
    const index = new SpatialIndex(NODES, 96);
    expect(index.queryRect(-50, -50, 50, 50)).toEqual([0]);
    expect(index.queryRect(200, -220, 300, -140)).toEqual([1]);

    const allVisible = new Uint8Array([1, 1]);
    expect(index.hitTest(3, 2, 1.0, allVisible, 0)).toBe(0);

    const alphaHidden = new Uint8Array([0, 1]);
    expect(index.hitTest(3, 2, 1.0, alphaHidden, 0)).toBeNull();
  });
});
