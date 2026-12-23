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
