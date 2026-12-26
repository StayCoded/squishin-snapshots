export const BORDERS = [
  { name: 'No frame', value: 'none' },
  { name: 'Baby pink', value: 'pink' },
  { name: 'Lavender', value: 'lavender' },
  { name: 'Dotted', value: 'dotted' },
  { name: 'Hearts', value: 'hearts' },
  { name: 'Film', value: 'film' },
] as const;
export type BorderStyle = typeof BORDERS[number]['value'];
export function drawBorder(ctx: CanvasRenderingContext2D, style: BorderStyle) {
  const w = ctx.canvas.width, h = ctx.canvas.height;
  ctx.save();
  if (style === 'pink' || style === 'lavender') {
    ctx.strokeStyle = style === 'pink' ? '#f4a9ce' : '#c5b2ed';
    ctx.lineWidth = Math.max(12, w * 0.025);
    ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
    const inset = ctx.lineWidth;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(3, w * 0.006);
    ctx.strokeRect(inset + ctx.lineWidth / 2, inset + ctx.lineWidth / 2, w - inset * 2 - ctx.lineWidth, h - inset * 2 - ctx.lineWidth);
  } else if (style === 'dotted') {
    ctx.strokeStyle = '#f09bc7';
    ctx.lineWidth = Math.max(5, w * 0.012);
    ctx.setLineDash([w * 0.018, w * 0.018]);
    ctx.strokeRect(ctx.lineWidth, ctx.lineWidth, w - ctx.lineWidth * 2, h - ctx.lineWidth * 2);
  } else if (style === 'hearts') {
    ctx.strokeStyle = '#e99bc4';
    ctx.lineWidth = Math.max(7, w * 0.014);
    ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
    ctx.font = `${Math.round(w * 0.045)}px serif`;
    ctx.fillStyle = '#e58bb9';
    ctx.textAlign = 'left';
    ctx.fillText('♡', w * 0.035, h * 0.09);
    ctx.textAlign = 'right';
    ctx.fillText('♡', w * 0.965, h * 0.09);
    ctx.textAlign = 'left';
    ctx.fillText('♡', w * 0.035, h * 0.97);
    ctx.textAlign = 'right';
    ctx.fillText('♡', w * 0.965, h * 0.97);
  } else if (style === 'film') {
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = Math.max(20, w * 0.045);
    ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
    ctx.fillStyle = '#d3aecb';
    const band = ctx.lineWidth, hole = w * 0.025, holeHeight = w * 0.018;
    for (let x = w * 0.08; x < w * 0.95; x += w * 0.12) {
      ctx.fillRect(x, (band - holeHeight) / 2, hole, holeHeight);
      ctx.fillRect(x, h - (band + holeHeight) / 2, hole, holeHeight);
    }
  }
  ctx.restore();
}
export function borderClass(style: BorderStyle) { return style === 'none' ? '' : `frame-${style}`; }
