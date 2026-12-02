import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { ARTWORK_VECTOR_GRID } from './artworkOutline.js';

// Complex paint, stroke, clipping and external-content features are handled
// by the browser's existing raster import instead of approximating their SVG semantics.
const supportedElements = new Set(['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'title', 'desc']);
const supportedAttributes = new Set([
  'id', 'xmlns', 'viewBox', 'width', 'height', 'fill', 'fill-rule', 'fill-opacity', 'opacity', 'stroke',
  'transform', 'd', 'points', 'x', 'y', 'rx', 'ry', 'cx', 'cy', 'r',
]);

function distanceToChordSquared(point, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length)) : 0;
  return (point.x - a.x - t * dx) ** 2 + (point.y - a.y - t * dy) ** 2;
}

function flattenCurve(curve, tolerance, points) {
  const append = (start, end, a, b, depth) => {
    const half = (start + end) / 2;
    const m = curve.getPoint(half);
    const deviations = [m, curve.getPoint((start + half) / 2), curve.getPoint((half + end) / 2)];
    if (depth < 12 && deviations.some(point => distanceToChordSquared(point, a, b) > tolerance ** 2)) {
      append(start, half, a, m, depth + 1);
      append(half, end, m, b, depth + 1);
    } else {
      points.push(b);
    }
  };
  const start = curve.getPoint(0);
  if (!points.length) points.push(start);
  append(0, 1, start, curve.getPoint(1), 0);
}

export function readVectorArtwork(source) {
  if (/<!DOCTYPE/i.test(source)) return null;
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  const root = doc.documentElement;
  if (root.localName !== 'svg' || doc.doctype || doc.querySelector('parsererror')) return null;
  const elements = [root, ...root.querySelectorAll('*')];
  if (elements.length > 1000 || elements.some(element =>
    !supportedElements.has(element.localName) || (element !== root && element.localName === 'svg') ||
    [...element.attributes].some(attr => !supportedAttributes.has(attr.name) || /url\s*\(/i.test(attr.value)))) return null;

  const viewBox = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  if (viewBox.length !== 4 || !viewBox.every(Number.isFinite) || viewBox[2] <= 0 || viewBox[3] <= 0) return null;
  const [viewX, viewY, viewW, viewH] = viewBox;
  const tolerance = Math.max(viewW, viewH) * 0.000075;
  const { paths } = new SVGLoader().parse(source);
  const contours = [], vectorGroups = [];
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  let pointCount = 0;
  for (const path of paths) {
    const style = path.userData.style;
    if ((style.stroke && style.stroke !== 'none') || (style.opacity ?? 1) !== 1 || (style.fillOpacity ?? 1) !== 1) return null;
    if (style.fill === 'none') continue;
    if (path.color.r > 0.9 && path.color.g > 0.9 && path.color.b > 0.9) return null;
    const before = contours.length;
    for (const subpath of path.subPaths) {
      const points = [];
      for (const curve of subpath.curves) {
        flattenCurve(curve, tolerance, points);
        if (pointCount + points.length > 60_000) return null;
      }
      if (points.length > 1 && points[0].equals(points[points.length - 1])) points.pop();
      if (points.length < 3) continue;
      for (const { x, y } of points) {
        if (!Number.isFinite(x) || !Number.isFinite(y) || x < viewX - tolerance || x > viewX + viewW + tolerance ||
            y < viewY - tolerance || y > viewY + viewH + tolerance) return null;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
      contours.push(points);
      pointCount += points.length;
    }
    if (contours.length > before) vectorGroups.push({ count: contours.length - before, evenOdd: style.fillRule === 'evenodd' });
  }
  if (!contours.length || !(right > left) || !(bottom > top)) return null;
  const scale = ARTWORK_VECTOR_GRID / Math.max(right - left, bottom - top);
  return {
    outline: contours.map(points => points.flatMap(({ x, y }) => [Math.round((x - left) * scale), Math.round((y - top) * scale)])),
    maskWidth: Math.round((right - left) * scale),
    maskHeight: Math.round((bottom - top) * scale),
    vectorGroups,
  };
}
