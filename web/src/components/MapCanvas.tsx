import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from 'react';
import { Camera } from '../canvas/Camera';
import { renderGalaxy } from '../canvas/GraphRenderer';
import { PosterCache } from '../canvas/PosterCache';
import { SpatialIndex } from '../canvas/SpatialIndex';
import type { ClusterNode, IndexedGraph } from '../types/graph';

export interface MapCanvasHandle {
  flyToShow: (nodeIndex: number, minScale?: number) => void;
  flyToCluster: (cluster: ClusterNode) => void;
  zoomBy: (factor: number) => void;
  resetView: () => void;
}

interface MapCanvasProps {
  graph: IndexedGraph;
  visibilityMask: Uint8Array;
  selectedIndex: number | null;
  hoveredIndex: number | null;
  onHoverChange: (index: number | null, screenX: number, screenY: number) => void;
  onSelectShow: (index: number | null) => void;
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const MapCanvas = forwardRef<MapCanvasHandle, MapCanvasProps>(function MapCanvas(
  {
    graph,
    visibilityMask,
    selectedIndex,
    hoveredIndex,
    onHoverChange,
    onSelectShow,
  },
  ref
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cameraRef = useRef<Camera>(new Camera());
  const sizeRef = useRef({ w: 1200, h: 800, dpr: 1 });
  const isDraggingRef = useRef(false);
  const dragMovedRef = useRef(false);
  const lastPointerRef = useRef({ x: 0, y: 0 });
  const pinchDistRef = useRef<number | null>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dirtyRef = useRef(true);
  const rafRef = useRef<number>(0);

  const propsRef = useRef({
    graph,
    visibilityMask,
    selectedIndex,
    hoveredIndex,
  });
  propsRef.current = {
    graph,
    visibilityMask,
    selectedIndex,
    hoveredIndex,
  };

  const spatial = useMemo(() => new SpatialIndex(graph.bundle.nodes, 140), [graph]);

  const requestRedraw = useCallback(() => {
    dirtyRef.current = true;
  }, []);

  const posterCache = useMemo(
    () => new PosterCache(requestRedraw, graph.bundle.meta.atlas),
    [requestRedraw, graph]
  );

  // Preload initial local WebP poster atlases in background right after load
  useEffect(() => {
    posterCache.preloadInitialAtlases(6);
  }, [posterCache]);

  useEffect(() => {
    dirtyRef.current = true;
  }, [visibilityMask, selectedIndex, hoveredIndex, graph]);

  useImperativeHandle(
    ref,
    () => ({
      flyToShow(nodeIndex: number, minScale = 1.65) {
        const node = graph.bundle.nodes[nodeIndex];
        if (!node) return;
        const targetScale = Math.max(cameraRef.current.scale, minScale);
        cameraRef.current.flyTo(node.x, node.y, targetScale, 520, prefersReducedMotion());
        dirtyRef.current = true;
      },
      flyToCluster(cluster: ClusterNode) {
        const { w, h } = sizeRef.current;
        const pad = Math.max(cluster.r * 1.12, 160);
        cameraRef.current.fitBounds(
          {
            minX: cluster.cx - pad,
            minY: cluster.cy - pad,
            maxX: cluster.cx + pad,
            maxY: cluster.cy + pad,
          },
          w,
          h,
          120,
          true,
          prefersReducedMotion()
        );
        dirtyRef.current = true;
      },
      zoomBy(factor: number) {
        const { w, h } = sizeRef.current;
        cameraRef.current.zoomAt(w * 0.5, h * 0.5, factor, w, h);
        dirtyRef.current = true;
      },
      resetView() {
        const { w, h } = sizeRef.current;
        cameraRef.current.fitBounds(graph.bounds, w, h, 110, true, prefersReducedMotion());
        dirtyRef.current = true;
      },
    }),
    [graph]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let initialized = false;

    const updateSize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      sizeRef.current = { w, h, dpr };

      if (!initialized && w > 10 && h > 10) {
        initialized = true;
        cameraRef.current.fitBounds(graph.bounds, w, h, 110, false, true);
      }
      dirtyRef.current = true;
    };

    const observer = new ResizeObserver(updateSize);
    observer.observe(canvas);
    updateSize();

    return () => observer.disconnect();
  }, [graph]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const frame = (now: number) => {
      const moved = cameraRef.current.tick(now, isDraggingRef.current);
      if (moved || dirtyRef.current) {
        dirtyRef.current = false;
        const { w, h, dpr } = sizeRef.current;
        const p = propsRef.current;
        renderGalaxy(ctx, {
          graph: p.graph,
          spatial,
          camera: cameraRef.current,
          posterCache,
          visibilityMask: p.visibilityMask,
          hoveredIndex: p.hoveredIndex,
          selectedIndex: p.selectedIndex,
          viewW: w,
          viewH: h,
          dpr,
        });
      }
      rafRef.current = requestAnimationFrame(frame);
    };

    rafRef.current = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafRef.current);
  }, [spatial, posterCache]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const delta = Math.max(-120, Math.min(120, e.deltaY));
      const factor = Math.exp(-delta * 0.0022);
      const { w, h } = sizeRef.current;
      cameraRef.current.zoomAt(sx, sy, factor, w, h);
      dirtyRef.current = true;
    };

    canvas.addEventListener('wheel', handleWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', handleWheel);
  }, []);

  const hitTestAtClient = useCallback(
    (clientX: number, clientY: number): { index: number | null; sx: number; sy: number } => {
      const canvas = canvasRef.current;
      if (!canvas) return { index: null, sx: 0, sy: 0 };
      const rect = canvas.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;
      const { w, h } = sizeRef.current;
      const [wx, wy] = cameraRef.current.screenToWorld(sx, sy, w, h);
      const scale = cameraRef.current.scale;
      const posterBlend = Math.max(0, Math.min(1, (scale - 0.92) / 0.46));
      const idx = spatial.hitTest(wx, wy, scale, propsRef.current.visibilityMask, posterBlend);
      return { index: idx, sx, sy };
    },
    [spatial]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 1) {
      isDraggingRef.current = true;
      dragMovedRef.current = false;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      cameraRef.current.stopInertia();
    } else if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      pinchDistRef.current = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (activePointersRef.current.size === 2) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (pinchDistRef.current && dist > 10) {
        const factor = dist / pinchDistRef.current;
        const rect = e.currentTarget.getBoundingClientRect();
        const cx = (pts[0].x + pts[1].x) * 0.5 - rect.left;
        const cy = (pts[0].y + pts[1].y) * 0.5 - rect.top;
        const { w, h } = sizeRef.current;
        cameraRef.current.zoomAt(cx, cy, factor, w, h);
        dirtyRef.current = true;
      }
      pinchDistRef.current = dist;
      dragMovedRef.current = true;
      return;
    }

    if (isDraggingRef.current) {
      const dx = e.clientX - lastPointerRef.current.x;
      const dy = e.clientY - lastPointerRef.current.y;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        dragMovedRef.current = true;
      }
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      cameraRef.current.panByScreenDelta(dx, dy);
      dirtyRef.current = true;
      onHoverChange(null, 0, 0);
      return;
    }

    const { index, sx, sy } = hitTestAtClient(e.clientX, e.clientY);
    onHoverChange(index, sx, sy);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchDistRef.current = null;
    }
    if (activePointersRef.current.size === 0) {
      const wasDrag = dragMovedRef.current;
      isDraggingRef.current = false;
      if (!wasDrag) {
        const { index } = hitTestAtClient(e.clientX, e.clientY);
        onSelectShow(index);
      }
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const { index, sx, sy } = hitTestAtClient(e.clientX, e.clientY);
    if (index !== null) {
      const node = graph.bundle.nodes[index];
      cameraRef.current.flyTo(node.x, node.y, Math.max(cameraRef.current.scale * 1.5, 1.75), 420, prefersReducedMotion());
      onSelectShow(index);
      dirtyRef.current = true;
    } else {
      const { w, h } = sizeRef.current;
      cameraRef.current.zoomAt(sx, sy, 1.55, w, h);
      dirtyRef.current = true;
    }
  };

  return (
    <canvas
      ref={canvasRef}
      className={`map-canvas ${hoveredIndex !== null ? 'is-pointer' : ''}`}
      aria-label="Interactive TV Show Similarity Map"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={() => {
        if (!isDraggingRef.current) onHoverChange(null, 0, 0);
      }}
      onDoubleClick={handleDoubleClick}
    />
  );
});
