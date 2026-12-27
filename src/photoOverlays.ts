import type { WindowBounds } from './illustratedFrames';

export interface OverlayItem {
  id: string;
  kind: 'sticker' | 'timestamp' | 'text';
  content: string;
  x: number;
  y: number;
  size: number;
  font: string;
  color: string;
}

const emojiFont = '"Apple Color Emoji", "Segoe UI Emoji", sans-serif';
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));

export function layoutOverlay(ctx: CanvasRenderingContext2D, item: OverlayItem, w: number, h: number, safe?: WindowBounds) {
  let size = Math.max(1, Math.round(item.size * w / 100));
  const font = () => item.kind === 'sticker' ? `${size}px ${emojiFont}` : `700 ${size}px ${item.font}`;
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const measure = () => {
    ctx.font = font();
    const m = ctx.measureText(item.content);
    return {
      halfW: Math.max(m.width / 2, m.actualBoundingBoxLeft, m.actualBoundingBoxRight) + w * 0.012,
      halfH: Math.max(size * 0.55, m.actualBoundingBoxAscent, m.actualBoundingBoxDescent) + w * 0.012,
    };
  };
  let { halfW, halfH } = measure();
  let x = item.x / 100 * w, y = item.y / 100 * h;
  if (safe) {
    const [sx, sy, sw, sh] = safe;
    while (size > 1 && (halfW * 2 > sw || halfH * 2 > sh)) {
      size--;
      ({ halfW, halfH } = measure());
    }
    x = clamp(x, sx + halfW, sx + sw - halfW);
    y = clamp(y, sy + halfH, sy + sh - halfH);
  }
  const result = { x, y, size, font: font(), halfW, halfH };
  ctx.restore();
  return result;
}

export function drawOverlays(ctx: CanvasRenderingContext2D, overlays: OverlayItem[], safe?: WindowBounds) {
  const { width: w, height: h } = ctx.canvas;
  for (const item of overlays) {
    const layout = layoutOverlay(ctx, item, w, h, safe);
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = layout.font;
    ctx.fillStyle = item.color;
    ctx.shadowColor = item.kind === 'sticker' ? '#68445b66' : '#513b4b88';
    ctx.shadowBlur = w * (item.kind === 'sticker' ? 0.008 : 0.006);
    ctx.fillText(item.content, layout.x, layout.y);
    ctx.restore();
  }
}
