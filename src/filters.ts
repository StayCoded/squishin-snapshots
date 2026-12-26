// CSS filter presets. The live preview and saved canvas use the same settings.
type FilterStep = [type: 'brightness' | 'contrast' | 'saturate' | 'sepia' | 'hue-rotate', amount: number];
export interface Filter { name: string; steps: FilterStep[]; }
export const FILTERS: Filter[] = [
  { name: 'Original', steps: [] },
  { name: 'Rosy', steps: [['saturate', 1.25], ['sepia', 0.12], ['hue-rotate', 315]] },
  { name: 'Dreamy', steps: [['brightness', 1.12], ['saturate', 0.82], ['contrast', 0.92]] },
  { name: 'Bubblegum', steps: [['saturate', 1.5], ['hue-rotate', 325]] },
  { name: 'Vintage', steps: [['sepia', 0.28], ['contrast', 0.92], ['saturate', 0.8]] },
  { name: 'Cool', steps: [['hue-rotate', 18], ['saturate', 0.9], ['brightness', 1.05]] },
  { name: 'Cotton Candy', steps: [['brightness', 1.16], ['saturate', 1.2], ['hue-rotate', 335]] },
  { name: 'Y2K Flash', steps: [['brightness', 1.22], ['contrast', 1.18], ['saturate', 1.28]] },
  { name: 'Soft Focus', steps: [['brightness', 1.08], ['contrast', 0.82], ['saturate', 0.88]] },
  { name: 'Peachy', steps: [['sepia', 0.18], ['saturate', 1.3], ['hue-rotate', 345]] },
  { name: 'Lilac', steps: [['hue-rotate', 275], ['saturate', 0.92], ['brightness', 1.08]] },
  { name: 'Cherry', steps: [['hue-rotate', 345], ['saturate', 1.45], ['contrast', 1.05]] },
  { name: 'Milk Tea', steps: [['sepia', 0.35], ['saturate', 0.72], ['brightness', 1.05]] },
  { name: 'B&W', steps: [['saturate', 0], ['contrast', 1.12]] },
  { name: 'Retro', steps: [['sepia', 0.42], ['contrast', 1.12], ['saturate', 0.85]] },
  { name: 'Glowy', steps: [['brightness', 1.2], ['contrast', 0.88], ['saturate', 1.12]] },
];
export function toCss(filter: Filter): string {
  return filter.steps.map(([type, amount]) => `${type}(${amount}${type === 'hue-rotate' ? 'deg' : ''})`).join(' ') || 'none';
}
function toMatrix([type, a]: FilterStep): number[] {
  switch (type) {
    case 'brightness': return [a, 0, 0, 0, 0, a, 0, 0, 0, 0, a, 0];
    case 'contrast': { const offset = 127.5 * (1 - a); return [a, 0, 0, offset, 0, a, 0, offset, 0, 0, a, offset]; }
    case 'saturate': return [
      0.213 + 0.787 * a, 0.715 - 0.715 * a, 0.072 - 0.072 * a, 0,
      0.213 - 0.213 * a, 0.715 + 0.285 * a, 0.072 - 0.072 * a, 0,
      0.213 - 0.213 * a, 0.715 - 0.715 * a, 0.072 + 0.928 * a, 0,
    ];
    case 'sepia': { const k = 1 - a; return [
      0.393 + 0.607 * k, 0.769 - 0.769 * k, 0.189 - 0.189 * k, 0,
      0.349 - 0.349 * k, 0.686 + 0.314 * k, 0.168 - 0.168 * k, 0,
      0.272 - 0.272 * k, 0.534 - 0.534 * k, 0.131 + 0.869 * k, 0,
    ]; }
    case 'hue-rotate': { const c = Math.cos((a * Math.PI) / 180), s = Math.sin((a * Math.PI) / 180); return [
      0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0,
      0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0,
      0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072, 0,
    ]; }
  }
}
export function applyFilter(ctx: CanvasRenderingContext2D, filter: Filter): void {
  if (!filter.steps.length) return;
  const image = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  const { data } = image;
  for (const matrix of filter.steps.map(toMatrix)) {
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      data[i] = matrix[0] * r + matrix[1] * g + matrix[2] * b + matrix[3];
      data[i + 1] = matrix[4] * r + matrix[5] * g + matrix[6] * b + matrix[7];
      data[i + 2] = matrix[8] * r + matrix[9] * g + matrix[10] * b + matrix[11];
    }
  }
  ctx.putImageData(image, 0, 0);
}
