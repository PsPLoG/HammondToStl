import { traceImageOutline } from './artworkOutline.js';
import { knobDiameter } from './hardwarePresets.js';

export function knobText(part) {
  const raw = part.caption ?? {};
  const number = (value, fallback, min, max) => Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
  return {
    text: typeof raw.text === 'string' ? raw.text.slice(0, 24) : '',
    size: number(raw.size, 3, 1, 10),
    x: number(raw.x, 0, -100, 100),
    y: number(raw.y, -(knobDiameter(part) / 2 + 3), -100, 100),
    color: /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : '#ffffff',
    flush: raw.flush === true,
    depth: number(raw.depth, 0.4, 0.2, 2),
  };
}

// Trace on the main thread so the worker and archive use identical system glyphs.
export function captionArtwork(part) {
  const c = knobText(part);
  if (!c.text.trim()) return null;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = 'bold 64px sans-serif';
  ctx.font = font;
  canvas.width = Math.ceil(ctx.measureText(c.text).width) + 32;
  canvas.height = 128;
  ctx.font = font;
  ctx.fillText(c.text, 16, 88);
  const mask = traceImageOutline(ctx.getImageData(0, 0, canvas.width, canvas.height));
  return mask && { ...mask, width: c.size * mask.maskWidth / mask.maskHeight,
    u: part.u + c.x, v: part.v + c.y, color: c.color, flush: c.flush, relief: c.depth };
}
