import { DEFAULT_COMPONENT_LIMIT, randomComponents, tallest } from './pcbComponents.js';
import { webLimits } from './fasteners.js';
import { getPreset } from './presets.js';

const min = (n,a,b) => Math.max(a,Math.min(b,n));
const n = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
export const PCB_GAP = 0.8;

// Rotate around the PCB's local X axis. bottomY always locates the
// substrate's lower surface, independently of the component side.
function boardSpan(board, height) {
  const solder = board.solderHeight ?? 0;
  return {
    low: board.bottomY - (board.flipped ? height : solder),
    high: board.bottomY + board.thickness + (board.flipped ? solder : height),
  };
}

export function pcbVolumes(board) {
  const { x, z, width, length, flipped } = board;
  const random = board.kind === 'random';
  const base = { x, z, width, length, ...boardSpan(board, random ? 0 : (board.componentHeight ?? 0)) };
  if (!random) return [base];
  const surface = flipped ? base.low : base.high;
  return [base, ...randomComponents(board).map(p => ({
    x: x + p.x, z: z + (flipped ? -p.z : p.z), width: p.width, length: p.length,
    low: flipped ? surface - p.height : surface, high: flipped ? surface : surface + p.height,
  }))];
}

export function pcbSpan(board) {
  const height = board.kind === 'random' ? tallest(randomComponents(board))?.height : board.componentHeight;
  return boardSpan(board, height ?? 0);
}

export function makePCB(preset, settings, index = 0, id = 'pcb-1') {
  return {
    id, name: 'PCB ' + (index + 1),
    width: Math.round(Math.min(40, preset.w - 2 * settings.wall - 8) * 10) / 10,
    length: Math.round(Math.min(60, preset.l - 2 * settings.wall - 16) * 10) / 10,
    maxComponentHeight: DEFAULT_COMPONENT_LIMIT,
    kind: "blank", flipped: false, componentHeight: 0, solderHeight: 0,
    thickness: 1.6, x: 0, z: 0, bottomY: 4.5 + index * 5,
  };
}

export function sanitizePCB(value, preset, settings) {
  const v = value || {};
  const maxWidth = Math.max(8, preset.w - 2 * settings.wall - 1.6);
  const maxLength = Math.max(8, preset.l - 2 * settings.wall - 1.6);
  const thickness = min(n(v.thickness, 1.6), 0.8, 4);
  return {
    id: String(v.id || 'pcb'),
    name: String(v.name || 'PCB').slice(0, 48),
    width: min(n(v.width, 30), 8, maxWidth),
    length: min(n(v.length, 40), 8, maxLength),
    ...(v.kind === 'random' && { seed: n(v.seed, 1) >>> 0 }),
    flipped: v.flipped === true,
    kind: ['perf', 'pedal', 'random'].includes(v.kind) ? v.kind : 'blank',
    maxComponentHeight: min(n(v.maxComponentHeight, DEFAULT_COMPONENT_LIMIT), 0.1, 100),
    componentHeight: min(n(v.componentHeight, 0), 0, 100),
    solderHeight: min(n(v.solderHeight, 0), 0, 20),
    thickness,
    x: min(n(v.x, 0), -preset.w, preset.w),
    z: min(n(v.z, 0), -preset.l, preset.l),
    bottomY: min(n(v.bottomY, 4.5), 0, preset.h),
  };
}

// Clamp drag positioning to nominal straight internal walls. Actual rounded
// corner / fastener collision detection is performed by checkPCBLayout.
export function movePCB(board, x, z, preset, settings) {
  const maxX = Math.max(0, preset.w / 2 - settings.wall - PCB_GAP - board.width / 2);
  const maxZ = Math.max(0, preset.l / 2 - settings.wall - PCB_GAP - board.length / 2);
  return {
    ...board,
    // Round inward; nearest-tenth rounding can push an edge past the wall by 0.05mm.
    x: Math.trunc(min(x, -maxX, maxX) * 10) / 10,
    z: Math.trunc(min(z, -maxZ, maxZ) * 10) / 10,
  };
}

function innerOutlineClearance(preset, settings, x, z) {
  const w = preset.w - 2 * settings.wall;
  const l = preset.l - 2 * settings.wall;
  const r = Math.max(0.7, preset.radius - settings.wall);
  const qx = Math.abs(x) - (w / 2 - r);
  const qz = Math.abs(z) - (l / 2 - r);
  return r - (Math.hypot(Math.max(qx,0), Math.max(qz,0)) + Math.min(Math.max(qx,qz),0));
}

function distanceToRect(px,pz,b) {
  const dx = Math.max(Math.abs(px-b.x) - b.width/2, 0);
  const dz = Math.max(Math.abs(pz-b.z) - b.length/2, 0);
  return Math.hypot(dx,dz);
}

export function checkPCBLayout(boards, presetOrKey, settings, mounting) {
  const preset = typeof presetOrKey === 'string' ? getPreset(presetOrKey) : presetOrKey;
  const errors = [];
  const { startX, startZ } = webLimits(preset, mounting);
  const bottomLimit = 1.7; // lid alignment tongues enter the box near the opening
  const topLimit = preset.h - settings.wall - 0.6;
  for (const board of boards) {
    const label = board.name || 'PCB';
    if (board.width < 8 || board.length < 8 || board.thickness < 0.8) {
      errors.push({ id: board.id, error: label + ': 기판 크기/두께를 확인하세요.' });
      continue;
    }
    const { low, high } = pcbSpan(board);
    if (low < bottomLimit - 1e-3 || high > topLimit + 1e-3) {
      const gaps = [];
      if (low < bottomLimit - 1e-3) gaps.push(`하판 기준 ${low.toFixed(2)} mm (최소 1.7 mm)`);
      if (high > topLimit + 1e-3) gaps.push(`상판까지 ${(preset.h - settings.wall - high).toFixed(2)} mm (최소 0.6 mm)`);
      errors.push({ id: board.id, error: label + ': 높이 여유 부족 · ' + gaps.join(', ') });
    }
    let tooClose = false;
    for (const dx of [-board.width/2, board.width/2]) {
      for (const dz of [-board.length/2, board.length/2]) {
        if (innerOutlineClearance(preset, settings, board.x + dx, board.z + dz) < PCB_GAP - 1e-3) tooClose = true;
      }
    }
    if (tooClose) errors.push({ id: board.id, error: label + ': 라운드 내벽에서 최소 0.8 mm 떨어뜨려 주세요.' });
    // Each web fills the corner outward from its inner edges. The rounded
    // outer arc lies beyond the inner wall checked above.
    const corners = mounting.centers.flatMap(([px, pz]) => {
      const dx = Math.max(0, startX - Math.sign(px) * board.x - board.width / 2);
      const dz = Math.max(0, startZ - Math.sign(pz) * board.z - board.length / 2);
      const postGap = distanceToRect(px, pz, board) - mounting.radius;
      if (Math.min(postGap, Math.hypot(dx, dz)) >= PCB_GAP - 1e-3) return [];
      return [`X${px < 0 ? '−' : '+'}/Z${pz < 0 ? '−' : '+'}`];
    });
    if (corners.length) {
      errors.push({ id: board.id, error: `${label}: 코너 체결 기둥·외벽 보강부(${corners.join(', ')})와 최소 ${PCB_GAP} mm 간격이 필요합니다.` });
    }
  }
  const volumes = boards.map(pcbVolumes);
  for (let i = 0; i < boards.length; i++) {
    const a = boards[i];
    for (let j = i + 1; j < boards.length; j++) {
      const b = boards[j];
      const within = gap => volumes[i].some(p => volumes[j].some(q =>
        Math.abs(p.x - q.x) < (p.width + q.width)/2 + gap &&
        Math.abs(p.z - q.z) < (p.length + q.length)/2 + gap &&
        p.low < q.high + gap && q.low < p.high + gap));
      if (within(PCB_GAP)) errors.push({ id: b.id, relatedId: a.id, error: `${a.name || 'PCB'} ↔ ${b.name || 'PCB'}: ${within(0) ? '기판이 겹칩니다.' : '기판 간격 부족.'} 최소 ${PCB_GAP} mm 간격이 필요합니다.` });
    }
  }
  return errors;
}
