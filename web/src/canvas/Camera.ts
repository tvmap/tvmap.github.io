export interface CameraState {
  /** World coordinate currently centered in the viewport */
  x: number;
  y: number;
  /** Pixels per world unit */
  scale: number;
}

interface FlyAnimation {
  startX: number;
  startY: number;
  startScale: number;
  targetX: number;
  targetY: number;
  targetScale: number;
  startTime: number;
  duration: number;
}

export const MIN_SCALE = 0.03;
export const MAX_SCALE = 5.5;

export class Camera {
  x = 0;
  y = 0;
  scale = 0.14;

  private vx = 0;
  private vy = 0;
  private anim: FlyAnimation | null = null;

  worldToScreen(wx: number, wy: number, viewW: number, viewH: number): [number, number] {
    return [
      (wx - this.x) * this.scale + viewW * 0.5,
      (wy - this.y) * this.scale + viewH * 0.5,
    ];
  }

  screenToWorld(sx: number, sy: number, viewW: number, viewH: number): [number, number] {
    return [
      (sx - viewW * 0.5) / this.scale + this.x,
      (sy - viewH * 0.5) / this.scale + this.y,
    ];
  }

  getVisibleWorldRect(
    viewW: number,
    viewH: number,
    marginPx = 90
  ): { minX: number; minY: number; maxX: number; maxY: number } {
    const [minX, minY] = this.screenToWorld(-marginPx, -marginPx, viewW, viewH);
    const [maxX, maxY] = this.screenToWorld(viewW + marginPx, viewH + marginPx, viewW, viewH);
    return { minX, minY, maxX, maxY };
  }

  panByScreenDelta(dx: number, dy: number): void {
    this.anim = null;
    this.x -= dx / this.scale;
    this.y -= dy / this.scale;
    this.vx = -dx / this.scale;
    this.vy = -dy / this.scale;
  }

  stopInertia(): void {
    this.vx = 0;
    this.vy = 0;
  }

  zoomAt(screenX: number, screenY: number, factor: number, viewW: number, viewH: number): void {
    this.anim = null;
    const [wxBefore, wyBefore] = this.screenToWorld(screenX, screenY, viewW, viewH);
    const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, this.scale * factor));
    this.scale = nextScale;
    this.x = wxBefore - (screenX - viewW * 0.5) / this.scale;
    this.y = wyBefore - (screenY - viewH * 0.5) / this.scale;
  }

  flyTo(
    targetX: number,
    targetY: number,
    targetScale: number,
    durationMs = 520,
    reducedMotion = false
  ): void {
    this.stopInertia();
    const clampedScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, targetScale));
    if (reducedMotion || durationMs <= 0) {
      this.x = targetX;
      this.y = targetY;
      this.scale = clampedScale;
      this.anim = null;
      return;
    }
    this.anim = {
      startX: this.x,
      startY: this.y,
      startScale: this.scale,
      targetX,
      targetY,
      targetScale: clampedScale,
      startTime: performance.now(),
      duration: durationMs,
    };
  }

  fitBounds(
    bounds: { minX: number; minY: number; maxX: number; maxY: number },
    viewW: number,
    viewH: number,
    paddingPx = 110,
    animate = true,
    reducedMotion = false
  ): void {
    const bw = Math.max(100, bounds.maxX - bounds.minX);
    const bh = Math.max(100, bounds.maxY - bounds.minY);
    const usableW = Math.max(180, viewW - paddingPx * 2);
    const usableH = Math.max(180, viewH - paddingPx * 2);
    const targetScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.min(usableW / bw, usableH / bh)));
    const cx = (bounds.minX + bounds.maxX) * 0.5;
    const cy = (bounds.minY + bounds.maxY) * 0.5;
    this.flyTo(cx, cy, targetScale, animate ? 520 : 0, reducedMotion);
  }

  tick(now: number, isDragging: boolean): boolean {
    if (this.anim) {
      const elapsed = now - this.anim.startTime;
      const t = Math.min(1, elapsed / this.anim.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      this.x = this.anim.startX + (this.anim.targetX - this.anim.startX) * ease;
      this.y = this.anim.startY + (this.anim.targetY - this.anim.startY) * ease;
      const logStart = Math.log(this.anim.startScale);
      const logEnd = Math.log(this.anim.targetScale);
      this.scale = Math.exp(logStart + (logEnd - logStart) * ease);
      if (t >= 1) {
        this.anim = null;
      }
      return true;
    }

    if (!isDragging && (Math.abs(this.vx) > 0.05 || Math.abs(this.vy) > 0.05)) {
      this.x += this.vx;
      this.y += this.vy;
      this.vx *= 0.86;
      this.vy *= 0.86;
      if (Math.abs(this.vx) <= 0.05) this.vx = 0;
      if (Math.abs(this.vy) <= 0.05) this.vy = 0;
      return true;
    }

    return false;
  }
}
