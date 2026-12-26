// Coordinates refer to the original artwork, so adding another design only
// requires an image and its four photo window bounds.
import hkCafe from './assets/frames/hk-cafe.webp';
import vintage from './assets/frames/vintage.webp';
import pudding from './assets/frames/pudding.webp';
import pineappleBun from './assets/frames/pineapple-bun.webp';
import retro from './assets/frames/retro.webp';
import eggTart from './assets/frames/egg-tart.webp';
import angel from './assets/frames/angel.webp';
import puddingParty from './assets/frames/pudding-party.webp';
import squishyFriends from './assets/frames/squishy-friends.webp';
import tomatoClub from './assets/frames/tomato-club.webp';
import sleepySquishies from './assets/frames/sleepy-squishies.webp';
import strawberryMilk from './assets/frames/strawberry-milk.webp';

type WindowBounds = readonly [x: number, y: number, width: number, height: number];
type FrameCategory = 'Hong Kong café' | 'Kawaii' | 'Classic retro';
export interface IllustratedFrame {
  id: string;
  name: string;
  category: FrameCategory;
  src: string;
  // For artwork with opaque white placeholders, remove only the connected
  // neutral-white region at the centre of each window, not white decorations.
  whiteWindows?: boolean;
  windows: readonly [WindowBounds, WindowBounds, WindowBounds, WindowBounds];
}
export const FRAME_CATEGORIES: FrameCategory[] = ['Hong Kong café', 'Kawaii', 'Classic retro'];
export const ILLUSTRATED_FRAMES: IllustratedFrame[] = [
  { id: 'hk-cafe', name: 'Cha chaan teng', category: 'Hong Kong café', src: hkCafe, whiteWindows: true,
    windows: [[145,340,390,320], [135,760,415,325], [108,1190,464,293], [117,1680,456,380]] },
  { id: 'pineapple-bun', name: 'Pineapple buns', category: 'Hong Kong café', src: pineappleBun,
    windows: [[59,218,575,416], [54,688,596,412], [61,1140,559,382], [66,1564,598,412]] },
  { id: 'pudding', name: 'Caramel pudding', category: 'Hong Kong café', src: pudding,
    windows: [[116,263,464,380], [110,691,473,392], [88,1127,485,388], [101,1559,474,404]] },
  { id: 'egg-tart', name: 'Egg tarts', category: 'Hong Kong café', src: eggTart, whiteWindows: true,
    windows: [[88,194,539,408], [83,642,546,431], [83,1120,546,410], [84,1562,551,439]] },
  { id: 'angel', name: 'Y2K angel', category: 'Kawaii', src: angel,
    windows: [[210,143,605,296], [210,483,604,286], [211,811,603,281], [211,1134,603,279]] },
  { id: 'pudding-party', name: 'Pudding party', category: 'Kawaii', src: puddingParty,
    windows: [[166,141,650,320], [167,478,649,317], [166,811,650,303], [166,1134,650,321]] },
  { id: 'squishy-friends', name: 'Squishy friends', category: 'Kawaii', src: squishyFriends, whiteWindows: true,
    windows: [[69,201,430,507], [524,201,430,507], [69,735,430,505], [524,735,430,505]] },
  { id: 'tomato-club', name: 'Tomato club', category: 'Kawaii', src: tomatoClub,
    windows: [[252,121,457,283], [247,479,497,280], [244,827,484,275], [243,1169,500,298]] },
  { id: 'sleepy-squishies', name: 'Sleepy squishies', category: 'Kawaii', src: sleepySquishies,
    windows: [[86,226,406,491], [529,226,405,491], [86,754,406,493], [529,754,405,493]] },
  { id: 'strawberry-milk', name: 'Strawberry milk', category: 'Kawaii', src: strawberryMilk, whiteWindows: true,
    windows: [[234,152,555,303], [234,475,555,304], [234,793,555,305], [234,1110,555,307]] },
  { id: 'vintage', name: 'Vintage monochrome', category: 'Classic retro', src: vintage, whiteWindows: true,
    windows: [[56,126,612,461], [67,671,594,420], [62,1174,602,415], [57,1658,610,436]] },
  { id: 'retro', name: 'Classic film booth', category: 'Classic retro', src: retro, whiteWindows: true,
    windows: [[79,175,566,448], [79,642,566,440], [79,1100,566,430], [79,1551,566,438]] },
];

export interface PreparedFrame {
  definition: IllustratedFrame;
  artwork: HTMLCanvasElement;
}
function canvasContext(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available.');
  return ctx;
}

// The opaque designs have near-white placeholders rather than alpha holes.
// Flood fill each one within its own bounds. Preserve black halftones,
// outlines, and illustrations (including decorations that overlap the hole).
function clearWhiteWindow(image: ImageData, bounds: WindowBounds) {
  const [x, y, w, h] = bounds;
  const { data, width } = image;
  const queue = new Int32Array(w * h);
  const visited = new Uint8Array(w * h);
  let head = 0, tail = 0;
  function visit(px: number, py: number) {
    if (px < 0 || py < 0 || px >= w || py >= h) return;
    const local = py * w + px;
    if (visited[local]) return;
    visited[local] = 1;
    const index = ((y + py) * width + x + px) * 4;
    const min = Math.min(data[index], data[index + 1], data[index + 2]);
    const max = Math.max(data[index], data[index + 1], data[index + 2]);
    if (data[index + 3] > 225 && (min < 211 || max - min > 23)) return;
    queue[tail++] = local;
    data[index + 3] = 0;
  }
  visit(Math.floor(w / 2), Math.floor(h / 2));
  while (head < tail) {
    const next = queue[head++];
    const px = next % w, py = Math.floor(next / w);
    visit(px - 1, py); visit(px + 1, py); visit(px, py - 1); visit(px, py + 1);
  }
  if (tail < w * h * 0.2) throw new Error('Could not find a photo opening in this frame.');
}

const prepared = new Map<string, Promise<PreparedFrame>>();
export function prepareFrame(definition: IllustratedFrame): Promise<PreparedFrame> {
  const cached = prepared.get(definition.id);
  if (cached) return cached;
  const result = new Promise<PreparedFrame>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const artwork = document.createElement('canvas');
        artwork.width = img.naturalWidth; artwork.height = img.naturalHeight;
        const ctx = canvasContext(artwork);
        ctx.drawImage(img, 0, 0);
        if (definition.whiteWindows) {
          const pixels = ctx.getImageData(0, 0, artwork.width, artwork.height);
          definition.windows.forEach(window => clearWhiteWindow(pixels, window));
          ctx.putImageData(pixels, 0, 0);
        }
        resolve({ definition, artwork });
      } catch (error) { reject(error); }
    };
    img.onerror = () => reject(new Error('Could not load the illustrated frame.'));
    img.src = definition.src;
  });
  prepared.set(definition.id, result);
  result.catch(() => prepared.delete(definition.id));
  return result;
}

function drawCover(ctx: CanvasRenderingContext2D, photo: HTMLCanvasElement, bounds: WindowBounds) {
  const [x, y, w, h] = bounds;
  const scale = Math.max(w / photo.width, h / photo.height);
  const sw = w / scale, sh = h / scale;
  ctx.drawImage(photo, (photo.width - sw) / 2, (photo.height - sh) / 2, sw, sh, x, y, w, h);
}

// Each capture goes into its own opening; the artwork sits above the photos
// so shaped holes and overlapping props preserve their original silhouette.
export function renderIllustratedStrip(canvas: HTMLCanvasElement, frame: PreparedFrame, photos: ReadonlyArray<HTMLCanvasElement | undefined>) {
  const { artwork, definition } = frame;
  if (canvas.width !== artwork.width) canvas.width = artwork.width;
  if (canvas.height !== artwork.height) canvas.height = artwork.height;
  const ctx = canvasContext(canvas);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  definition.windows.forEach((bounds, index) => {
    const photo = photos[index];
    if (photo) drawCover(ctx, photo, bounds);
  });
  ctx.drawImage(artwork, 0, 0);
}
