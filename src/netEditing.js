import { netMatrix, netDelta } from './faceNet.js';
import { safePosition, round1 } from './layout.js';
import { getPreset } from './presets.js';

export function zoomAt(view, factor, x, y) {
  const scale = Math.max(.5, Math.min(8, view.scale * factor));
  const ratio = scale / view.scale;
  return { scale, x: x + (view.x - x) * ratio, y: y + (view.y - y) * ratio };
}

export function netPoint(part, preset, panel) {
  const [a,b,c,d,x,y] = netMatrix(part.face, preset, panel);
  return [a*part.u + c*part.v + x, b*part.u + d*part.v + y];
}

// Limit the screen-space displacement once for the whole selection. Clamping
// each part separately would distort the group at a panel boundary.
export function moveSelection(parts, ids, settings, dx, dy) {
  const preset = getPreset(settings);
  const matrices = new Map();
  const limit = (delta, allowed) => Math.sign(delta) * Math.max(0, Math.min(Math.abs(delta), Math.sign(delta)*allowed));
  for (const p of parts) {
    if (!ids.includes(p.id)) continue;
    const m = netMatrix(p.face, preset, settings.mountingPanel);
    matrices.set(p.id, m);
    const [du,dv] = netDelta(m, dx, dy);
    const next = safePosition({ ...p, u:p.u+du, v:p.v+dv }, settings);
    const [a,b,c,d] = m;
    dx = limit(dx, a*(next.u-p.u) + c*(next.v-p.v));
    dy = limit(dy, b*(next.u-p.u) + d*(next.v-p.v));
  }
  return parts.map(p => {
    if (!matrices.has(p.id)) return p;
    const [u,v] = netDelta(matrices.get(p.id), round1(dx), round1(dy));
    return { ...p, u:round1(p.u+u), v:round1(p.v+v) };
  });
}

// Pointer capture stays on the original nested SVG even when its part moves.
// Resolve the pointer in net coordinates, then invert the destination wall.
export function wallAtPointer(sourceFace, point, preset, panel) {
  const [x,y] = netPoint({ face: sourceFace, ...point }, preset, panel);
  for (const face of ['left','right','front','back']) {
    const m = netMatrix(face, preset, panel);
    const [u,v] = netDelta(m, x - m[4], y - m[5]);
    const width = face === 'left' || face === 'right' ? preset.l : preset.w;
    if (Math.abs(u) <= width/2 && Math.abs(v) <= preset.h/2) return { face, u, v };
  }
  return null;
}

export function pairedJack(parts, jack) {
  if (jack?.type !== 'audioJack' || !jack.mirrorId) return null;
  return parts.find(p => p.id === jack.mirrorId && p.id !== jack.id &&
    p.type === 'audioJack' && p.mirrorId === jack.id) ?? null;
}

export function mirrorJack(parts, sourceId) {
  const source = parts.find(p => p.id === sourceId);
  const partner = pairedJack(parts, source);
  if (!partner) return parts;
  const opposite = { left:'right', right:'left' }[source.face];
  return parts.map(p => p !== partner ? p : {
    ...p, face: opposite ?? source.face, u: opposite ? source.u : -source.u || 0, v: source.v,
  });
}

export function linkJacks(parts, id, partnerId) {
  const source = parts.find(p => p.id === id && p.type === 'audioJack');
  const partner = parts.find(p => p.id === partnerId && p.type === 'audioJack' && p !== source);
  const existing = pairedJack(parts, partner);
  if (!source || (partnerId && !partner) || (existing && existing.id !== id)) return parts;
  const linked = parts.map(p => {
    if (p === source) return { ...p, mirrorId: partner?.id };
    if (p === partner) return { ...p, mirrorId: id };
    if (p.mirrorId === id) return { ...p, mirrorId: undefined };
    return p;
  });
  return mirrorJack(linked, id);
}

export function syncMovedJacks(parts, movedIds) {
  const handled = new Set();
  for (const id of movedIds) {
    if (handled.has(id)) continue;
    const other = pairedJack(parts, parts.find(p => p.id === id));
    if (!other) continue;
    parts = mirrorJack(parts, id);
    handled.add(other.id);
  }
  return parts;
}
