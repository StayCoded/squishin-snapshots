import { ILLUSTRATED_FRAMES, prepareFrame, renderIllustratedStrip } from '../illustratedFrames';
import { BORDERS, drawBorder } from '../photoBorders';
import type { BorderStyle } from '../photoBorders';
import type { Layout, SharedPhoto } from './api';

export const LAYOUTS: { value: Layout; name: string; detail: string }[] = [
  { value: 'duo', name: 'Classic duo', detail: 'A / B · 2 photos' },
  { value: 'alternating', name: 'Alternating', detail: 'A / B / A / B · 4 photos' },
  { value: 'grid', name: 'Side by side', detail: 'Two rows · 4 photos' },
];
export function frameOptions(layout: Layout) {
  const simple = BORDERS.map(b => ({ value: b.value as string, name: b.name }));
  if (layout === 'duo') return simple;
  return [...simple, ...ILLUSTRATED_FRAMES.filter(frame => {
    const grid = ['squishy-friends', 'sleepy-squishies'].includes(frame.id);
    return layout === 'grid' ? grid : !grid;
  }).map(f => ({ value: f.id, name: f.name }))];
}

function context(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot create a photo.');
  return ctx;
}

function canvasAtSize(image: CanvasImageSource, w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  context(canvas).drawImage(image, 0, 0, w, h);
  return canvas;
}

export function compressPhoto(original: HTMLCanvasElement): string {
  const width = Math.min(800, original.width);
  const canvas = canvasAtSize(original, width, Math.round(width * original.height / original.width));
  for (const quality of [0.82, 0.7, 0.55, 0.4, 0.25]) {
    const jpeg = canvas.toDataURL('image/jpeg', quality);
    if (jpeg.startsWith('data:image/jpeg;base64,') && jpeg.length <= 320000) return jpeg;
  }
  throw new Error('This photo is too large to send. Please try again.');
}

async function decodePhoto(photo: SharedPhoto): Promise<HTMLCanvasElement> {
  if (!photo.jpeg.startsWith('data:image/jpeg;base64,')) throw new Error('An uploaded photo is invalid.');
  const img = new Image();
  img.src = photo.jpeg;
  await img.decode();
  if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth > 1600 || img.naturalHeight > 1600) throw new Error('Invalid photo size.');
  return canvasAtSize(img, img.naturalWidth, img.naturalHeight);
}

export async function composeTogether(layout: Layout, frame: string, photos: SharedPhoto[]): Promise<string> {
  const rounds = layout === 'duo' ? 1 : 2;
  const ordered: SharedPhoto[] = [];
  for (let round = 0; round < rounds; round++) {
    for (const role of ['host', 'guest'] as const) {
      const photo = photos.find(p => p.round === round && p.role === role);
      if (!photo) throw new Error('A photo is missing from the strip.');
      ordered.push(photo);
    }
  }
  const images = await Promise.all(ordered.map(decodePhoto));
  const canvas = document.createElement('canvas');
  const illustrated = ILLUSTRATED_FRAMES.find(f => f.id === frame);
  if (illustrated && ordered.length === 4) {
    renderIllustratedStrip(canvas, await prepareFrame(illustrated), images);
  } else {
    const cols = layout === 'grid' ? 2 : 1, rows = images.length / cols;
    const w = 640, h = 480, margin = 24, gap = 20, footer = 58;
    canvas.width = cols * w + (cols - 1) * gap + 2 * margin;
    canvas.height = rows * h + (rows - 1) * gap + 2 * margin + footer;
    const ctx = context(canvas);
    ctx.fillStyle = frame === 'film' ? '#151515' : frame === 'lavender' ? '#f4edff' : '#fff6fb';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const border = BORDERS.some(f => f.value === frame) ? frame as BorderStyle : 'none';
    images.forEach((image, index) => {
      const normalized = canvasAtSize(image, w, h);
      drawBorder(context(normalized), border);
      ctx.drawImage(normalized, margin + (index % cols) * (w + gap), margin + Math.floor(index / cols) * (h + gap));
    });
    ctx.fillStyle = frame === 'film' ? '#fff' : '#b66e9d';
    ctx.font = 'bold 26px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('♡ SQUISH TOGETHER ♡', canvas.width / 2, canvas.height - 25);
  }
  return canvas.toDataURL('image/png');
}
