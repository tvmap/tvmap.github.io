import type { ClusterNode, IndexedGraph, ShowNode } from '../types/graph';
import type { Camera } from './Camera';
import type { PosterCache } from './PosterCache';
import { getPosterWorldWidth, type SpatialIndex } from './SpatialIndex';

export interface RenderOptions {
  graph: IndexedGraph;
  spatial: SpatialIndex;
  camera: Camera;
  posterCache: PosterCache;
  visibilityMask: Uint8Array;
  hoveredIndex: number | null;
  selectedIndex: number | null;
  viewW: number;
  viewH: number;
  dpr: number;
}

interface LabelBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const STARS = Array.from({ length: 130 }, (_, i) => {
  const s1 = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  const s2 = Math.sin(i * 269.5 + 183.3) * 43758.5453;
  const s3 = Math.sin(i * 419.2 + 97.1) * 43758.5453;
  return {
    nx: s1 - Math.floor(s1),
    ny: s2 - Math.floor(s2),
    r: 0.6 + (s3 - Math.floor(s3)) * 1.1,
    alpha: 0.08 + (s3 - Math.floor(s3)) * 0.22,
  };
});

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function boxesOverlap(a: LabelBox, b: LabelBox): boolean {
  return !(a.x1 < b.x0 || a.x0 > b.x1 || a.y1 < b.y0 || a.y0 > b.y1);
}

/**
 * Render the continuous similarity galaxy:
 * - No drawn cluster hull blobs or auto-generated genre-union titles.
 * - Vibrant colored dots blend smoothly across one organic terrain.
 * - Zoomed out shows iconic landmark show titles (collision-free, sorted by popularity).
 * - Zooming in reveals progressively more show titles, then crisp local WebP poster cards.
 * - Hovering any show illuminates its weighted recommendation links cleanly.
 */
export function renderGalaxy(ctx: CanvasRenderingContext2D, opts: RenderOptions): void {
  const {
    graph,
    spatial,
    camera,
    posterCache,
    visibilityMask,
    hoveredIndex,
    selectedIndex,
    viewW,
    viewH,
    dpr,
  } = opts;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // 1. Deep cosmic background + subtle vignette
  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, viewW, viewH);

  const bgGrad = ctx.createRadialGradient(
    viewW * 0.5,
    viewH * 0.45,
    viewW * 0.06,
    viewW * 0.5,
    viewH * 0.5,
    Math.max(viewW, viewH) * 0.72
  );
  bgGrad.addColorStop(0, 'rgba(30, 41, 72, 0.22)');
  bgGrad.addColorStop(1, 'rgba(5, 7, 12, 0.55)');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, viewW, viewH);

  // Subtle parallax starfield
  const pxOffset = (camera.x * 0.015) % viewW;
  const pyOffset = (camera.y * 0.015) % viewH;
  for (let i = 0; i < STARS.length; i++) {
    const s = STARS[i];
    const sx = ((s.nx * viewW - pxOffset) % viewW + viewW) % viewW;
    const sy = ((s.ny * viewH - pyOffset) % viewH + viewH) % viewH;
    ctx.fillStyle = `rgba(214, 226, 255, ${s.alpha})`;
    ctx.beginPath();
    ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
    ctx.fill();
  }

  const { nodes } = graph.bundle;
  const scale = camera.scale;
  const posterBlend = smoothstep(0.92, 1.38, scale);

  // Show connection lines strictly on hover
  const hoverNeighbors = new Map<number, { weight: number; isMutual: boolean }>();
  if (hoveredIndex !== null) {
    const links = graph.adjacency[hoveredIndex];
    for (let i = 0; i < links.length; i++) {
      const link = links[i];
      hoverNeighbors.set(link.nodeIndex, { weight: link.weight, isMutual: link.isMutual });
    }
  }

  const rect = camera.getVisibleWorldRect(viewW, viewH, 140);
  const visibleNodeIndices = spatial.queryRect(rect.minX, rect.minY, rect.maxX, rect.maxY);
  const visibleSet = new Set<number>(visibleNodeIndices);

  ctx.save();
  ctx.translate(viewW * 0.5, viewH * 0.5);
  ctx.scale(scale, scale);
  ctx.translate(-camera.x, -camera.y);

  // 2. Hover-only curved recommendation edges
  if (hoveredIndex !== null) {
    const src = nodes[hoveredIndex];
    const srcCluster = graph.clusterById.get(src.c);
    const srcColor = srcCluster ? srcCluster.color : '#38bdf8';
    const links = graph.adjacency[hoveredIndex];

    for (let i = 0; i < links.length; i++) {
      const link = links[i];
      const dst = nodes[link.nodeIndex];
      const dstVisible = visibilityMask[link.nodeIndex] === 1;
      const alpha = dstVisible ? (link.isMutual ? 0.92 : 0.48) : 0.14;
      const width =
        ((link.isMutual ? 2.4 : 1.4) * (0.7 + link.weight * 0.55)) / Math.pow(scale, 0.58);

      const mx = (src.x + dst.x) * 0.5;
      const my = (src.y + dst.y) * 0.5;
      const dx = dst.x - src.x;
      const dy = dst.y - src.y;
      const bend = 0.11 * (i % 2 === 0 ? 1 : -1);
      const cx = mx - dy * bend;
      const cy = my + dx * bend;

      const grad = ctx.createLinearGradient(src.x, src.y, dst.x, dst.y);
      const dstCluster = graph.clusterById.get(dst.c);
      const dstColor = dstCluster ? dstCluster.color : '#94a3b8';
      grad.addColorStop(0, hexToRgba(srcColor, alpha));
      grad.addColorStop(1, hexToRgba(dstColor, alpha * 0.9));

      ctx.strokeStyle = grad;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(src.x, src.y);
      ctx.quadraticCurveTo(cx, cy, dst.x, dst.y);
      ctx.stroke();
    }
  }

  // 3. Render visible show nodes (dots -> instant WebP atlas poster cards)
  const normalVisible: number[] = [];
  const dimmedVisible: number[] = [];
  const highlightedVisible: number[] = [];

  for (let i = 0; i < visibleNodeIndices.length; i++) {
    const idx = visibleNodeIndices[i];
    const passesFilter = visibilityMask[idx] === 1;
    const isHoverOrSelected = idx === hoveredIndex || idx === selectedIndex;
    const isHoverNeighbor = hoverNeighbors.has(idx);

    if (isHoverOrSelected || (isHoverNeighbor && passesFilter)) {
      highlightedVisible.push(idx);
    } else if (!passesFilter || hoveredIndex !== null) {
      dimmedVisible.push(idx);
    } else {
      normalVisible.push(idx);
    }
  }

  if (hoveredIndex !== null && !visibleSet.has(hoveredIndex)) {
    highlightedVisible.push(hoveredIndex);
  }
  if (selectedIndex !== null && selectedIndex !== hoveredIndex && !visibleSet.has(selectedIndex)) {
    highlightedVisible.push(selectedIndex);
  }

  for (let i = 0; i < dimmedVisible.length; i++) {
    const idx = dimmedVisible[i];
    const n = nodes[idx];
    const passesFilter = visibilityMask[idx] === 1;
    const alpha = passesFilter ? 0.22 : 0.08;
    drawShowNode(ctx, n, graph.clusterById.get(n.c), alpha, posterBlend, posterCache, scale, false, false);
  }

  for (let i = 0; i < normalVisible.length; i++) {
    const idx = normalVisible[i];
    const n = nodes[idx];
    drawShowNode(ctx, n, graph.clusterById.get(n.c), 0.96, posterBlend, posterCache, scale, false, false);
  }

  highlightedVisible.sort((a, b) => {
    if (a === hoveredIndex) return 1;
    if (b === hoveredIndex) return -1;
    if (a === selectedIndex) return 1;
    if (b === selectedIndex) return -1;
    return 0;
  });

  for (let i = 0; i < highlightedVisible.length; i++) {
    const idx = highlightedVisible[i];
    const n = nodes[idx];
    const isPrimary = idx === hoveredIndex || idx === selectedIndex;
    drawShowNode(ctx, n, graph.clusterById.get(n.c), 1.0, posterBlend, posterCache, scale, isPrimary, true);
  }

  ctx.restore();

  // 4. Progressive Collision-Free Landmark & Show Titles
  // Because `nodes` are sorted by descending vote_count, zoomed-out view automatically
  // renders iconic landmark shows spread cleanly across the galaxy with generous spacing,
  // and zooming in smoothly uncovers more and more shows!
  const placed: LabelBox[] = [];
  const labelCandidates: number[] = [];
  const seenCand = new Set<number>();

  const pushCand = (idx: number) => {
    if (!seenCand.has(idx)) {
      seenCand.add(idx);
      labelCandidates.push(idx);
    }
  };

  if (hoveredIndex !== null) {
    pushCand(hoveredIndex);
    const links = graph.adjacency[hoveredIndex];
    for (let i = 0; i < links.length; i++) {
      if (visibilityMask[links[i].nodeIndex] === 1) {
        pushCand(links[i].nodeIndex);
      }
    }
  }
  if (selectedIndex !== null) {
    pushCand(selectedIndex);
  }

  const sortedVis = visibleNodeIndices.slice().sort((a, b) => a - b);
  for (let i = 0; i < sortedVis.length; i++) {
    const idx = sortedVis[i];
    if (visibilityMask[idx] === 1) {
      pushCand(idx);
    }
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  // At macro zoom, use wide collision padding so ~30-45 crisp landmark titles guide navigation
  const isMacro = scale < 0.45;
  const padX = isMacro ? 26 : posterBlend > 0.5 ? 6 : 12;
  const padY = isMacro ? 18 : posterBlend > 0.5 ? 3 : 7;
  const maxLabels = isMacro ? 44 : posterBlend > 0.5 ? 160 : 105;
  let countPlaced = 0;

  for (let i = 0; i < labelCandidates.length && countPlaced < maxLabels; i++) {
    const idx = labelCandidates[i];
    const n = nodes[idx];
    const isPrimary = idx === hoveredIndex || idx === selectedIndex;
    const isNeighbor = hoverNeighbors.has(idx);

    if (!isPrimary && !isNeighbor && hoveredIndex !== null) {
      continue;
    }

    const [sx, sy] = camera.worldToScreen(n.x, n.y, viewW, viewH);
    if (sx < -140 || sx > viewW + 140 || sy < -60 || sy > viewH + 60) continue;

    const cardHalfH =
      posterBlend > 0.35 ? getPosterWorldWidth(n.r) * 0.75 * scale : n.r * scale;

    const labelY = sy + Math.max(cardHalfH, 3) + 4;
    const fontSize = isPrimary
      ? 13.5
      : isMacro
      ? clamp(11 + (n.r - 9) * 0.38, 11, 13.5)
      : clamp(10.5 + (n.r - 5) * 0.2, 10.5, 13);

    const fontFamily = isMacro && !isPrimary
      ? '"Space Grotesk", "Inter", system-ui, sans-serif'
      : '"Inter", system-ui, sans-serif';
    ctx.font = `${isPrimary || isMacro ? 700 : 500} ${fontSize}px ${fontFamily}`;

    const title = n.t.length > 26 && !isPrimary ? `${n.t.slice(0, 24)}...` : n.t;
    const textW = ctx.measureText(title).width;
    const box: LabelBox = {
      x0: sx - textW * 0.5 - padX,
      y0: labelY - padY * 0.5,
      x1: sx + textW * 0.5 + padX,
      y1: labelY + fontSize + padY,
    };

    if (!isPrimary) {
      let collides = false;
      for (let j = 0; j < placed.length; j++) {
        if (boxesOverlap(box, placed[j])) {
          collides = true;
          break;
        }
      }
      if (collides) continue;
    }

    placed.push(box);
    countPlaced++;

    const alpha = isPrimary ? 1.0 : isNeighbor ? 0.96 : isMacro ? 0.92 : 0.9;
    ctx.lineWidth = isMacro ? 4 : 3.5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = `rgba(9, 11, 16, ${alpha * 0.96})`;
    ctx.strokeText(title, sx, labelY);

    ctx.fillStyle = isPrimary
      ? '#ffffff'
      : isNeighbor
      ? 'rgba(241, 245, 249, 0.98)'
      : `rgba(241, 245, 249, ${alpha})`;
    ctx.fillText(title, sx, labelY);
  }

  ctx.restore();
}

function drawShowNode(
  ctx: CanvasRenderingContext2D,
  node: ShowNode,
  cluster: ClusterNode | undefined,
  alpha: number,
  posterBlend: number,
  posterCache: PosterCache,
  scale: number,
  isPrimary: boolean,
  isHighlighted: boolean
): void {
  const color = cluster ? cluster.color : '#38bdf8';

  if (posterBlend > 0.25 && alpha > 0.2) {
    const w = getPosterWorldWidth(node.r) * (isPrimary ? 1.12 : 1.0);
    const h = w * 1.5;
    const x = node.x - w * 0.5;
    const y = node.y - h * 0.5;
    const cornerR = Math.min(4.2, w * 0.13);

    ctx.save();
    ctx.globalAlpha = alpha * posterBlend;

    if (isPrimary) {
      ctx.shadowColor = color;
      ctx.shadowBlur = 18 / scale;
    }

    ctx.beginPath();
    ctx.roundRect(x, y, w, h, cornerR);

    const src = posterCache.getPosterSource(node);
    if (src) {
      ctx.save();
      ctx.clip();
      ctx.drawImage(src.img, src.sx, src.sy, src.sw, src.sh, x, y, w, h);
      ctx.restore();
    } else {
      const grad = ctx.createLinearGradient(x, y, x + w, y + h);
      grad.addColorStop(0, hexToRgba(color, 0.35));
      grad.addColorStop(1, '#111827');
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.fillStyle = 'rgba(248, 250, 252, 0.8)';
      ctx.font = `700 ${w * 0.34}px "Space Grotesk", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const initials = node.t
        .split(/\s+/)
        .slice(0, 2)
        .map((s) => s[0] || '')
        .join('')
        .toUpperCase();
      ctx.fillText(initials, node.x, node.y);
    }

    ctx.shadowBlur = 0;
    ctx.lineWidth = (isPrimary ? 2.6 : isHighlighted ? 1.7 : 1.0) / scale;
    ctx.strokeStyle = isPrimary ? '#ffffff' : hexToRgba(color, isHighlighted ? 0.95 : 0.72);
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, cornerR);
    ctx.stroke();

    if (node.v > 0 && scale >= 1.2) {
      const badgeW = w * 0.44;
      const badgeH = w * 0.24;
      const bx = x + w - badgeW - 1.4;
      const by = y + 1.4;
      ctx.fillStyle = 'rgba(9, 11, 16, 0.84)';
      ctx.beginPath();
      ctx.roundRect(bx, by, badgeW, badgeH, 2.2);
      ctx.fill();
      ctx.fillStyle = node.v >= 8.0 ? '#facc15' : '#e2e8f0';
      ctx.font = `700 ${badgeH * 0.68}px "Inter", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(node.v.toFixed(1), bx + badgeW * 0.5, by + badgeH * 0.54);
    }

    ctx.restore();
    if (posterBlend > 0.92) return;
  }

  const dotAlpha = alpha * (1 - posterBlend * 0.88);
  if (dotAlpha <= 0.01) return;

  const minScreenR = clamp(1.25 + (node.r - 4) * 0.14, 1.25, 2.5);
  const baseR = Math.max(node.r, minScreenR / scale);
  const r = baseR * (isPrimary ? 1.28 : 1.0);
  const screenR = r * scale;

  if (isPrimary || (alpha > 0.7 && node.r >= 11.0)) {
    const haloR = r * (isPrimary ? 2.4 : 1.75);
    const halo = ctx.createRadialGradient(node.x, node.y, r * 0.3, node.x, node.y, haloR);
    halo.addColorStop(0, hexToRgba(color, isPrimary ? 0.52 : 0.22));
    halo.addColorStop(1, hexToRgba(color, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(node.x, node.y, haloR, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = hexToRgba(color, dotAlpha);
  ctx.beginPath();
  ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
  ctx.fill();

  if (isPrimary || isHighlighted) {
    ctx.lineWidth = (isPrimary ? 2.6 : 1.4) / Math.pow(scale, 0.6);
    ctx.strokeStyle = isPrimary ? '#ffffff' : hexToRgba('#f8fafc', 0.85);
    ctx.stroke();
  } else if (alpha > 0.5 && screenR >= 3.2) {
    ctx.lineWidth = 0.8 / Math.pow(scale, 0.5);
    ctx.strokeStyle = 'rgba(9, 11, 16, 0.65)';
    ctx.stroke();
  }
}
