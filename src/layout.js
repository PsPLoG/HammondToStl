import { getPreset } from './presets.js';
import { clearanceDiameter, panelBody } from './hardwarePresets.js';
import { webLimits, TAB_RISE, TAB_SPAN, getFastenerLayout, getLidTabs, interiorCompliance, outlineClearance } from './fasteners.js';

export const mm = value => `${Number(value).toFixed(1)} mm`;
export const round1 = n => Math.round(n * 10) / 10;
export const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

export function faceSize(enclosure, face) {
  const { w, l, h, radius } = typeof enclosure === 'string' || enclosure.enclosure ? getPreset(enclosure) : enclosure;
  if (face === 'top') return { width: w, height: l, radius };
  if (face === 'front' || face === 'back') return { width: w, height: h, radius: 2 };
  return { width: l, height: h, radius: 2 };
}

export function safePosition(part, settings) {
  const dim = faceSize(settings, part.face);
  const r = clearanceDiameter(part) / 2;
  const maxU = Math.max(0, dim.width / 2 - settings.edgeClearance - r);
  const maxV = Math.max(0, dim.height / 2 - settings.edgeClearance - r);
  return { ...part, u: round1(clamp(part.u, -maxU, maxU)), v: round1(clamp(part.v, -maxV, maxV)) };
}

export function moveWithSnap(part, rawU, rawV, parts, settings, disableSnap = false) {
  const dim = faceSize(settings, part.face);
  const r = clearanceDiameter(part) / 2;
  const uMax = Math.max(0, dim.width / 2 - settings.edgeClearance - r);
  const vMax = Math.max(0, dim.height / 2 - settings.edgeClearance - r);
  let u = clamp(rawU, -uMax, uMax);
  let v = clamp(rawV, -vMax, vMax);
  let snappedU = null;
  let snappedV = null;
  if (!disableSnap) {
    const same = parts.filter(p => p.face === part.face && p.id !== part.id);
    const snap = (value, candidates) => {
      const target = candidates.reduce((best, c) => Math.abs(c - value) < Math.abs(best - value) ? c : best, Infinity);
      return Math.abs(target - value) <= 1.8 ? target : null;
    };
    snappedU = snap(u, [0, ...same.map(p => p.u), -uMax, uMax]);
    snappedV = snap(v, [0, ...same.map(p => p.v), -vMax, vMax]);
    if (snappedU !== null) u = snappedU;
    if (snappedV !== null) v = snappedV;
  }
  return { u: round1(u), v: round1(v), snappedU, snappedV };
}

export function issueForPart(part, parts, settings) {
  const d = faceSize(settings, part.face);
  const r = clearanceDiameter(part) / 2;
  const edge = settings.edgeClearance;
  if (part.keepout < part.hole) return '부품 간섭 지름이 홀 지름보다 작습니다.';
  if (part.hole <= 0) return '실측한 관통 홀 지름을 입력해 주세요.';
  if (part.keepout <= 0) return '지름은 0보다 커야 합니다.';
  const gap = Math.min(d.width / 2 - Math.abs(part.u), d.height / 2 - Math.abs(part.v)) - r;
  if (gap < edge - 0.01) {
    return gap < -0.01 ? `부품 간섭 영역이 면 경계를 ${(-gap).toFixed(2)} mm 벗어납니다.` :
      `벽 여유 부족 · 현재 ${Math.max(0, gap).toFixed(2)} mm / 설정 ${mm(edge)}`;
  }
  const preset = getPreset(settings);
  const mounting = getFastenerLayout(preset, settings);
  const { startX, startZ } = webLimits(preset, mounting);
  const holeRadius = part.hole / 2;
  if (part.face === 'top') {
    if (outlineClearance(preset, part.u, part.v) < settings.wall + holeRadius - .01 ||
        mounting.centers.some(([x,z]) => Math.hypot(part.u - x, part.v - z) < mounting.radius + holeRadius - .01) ||
        Math.hypot(Math.max(0, startX - Math.abs(part.u)),
          Math.max(0, startZ - Math.abs(part.v))) < holeRadius - .01) {
      return '홀이 내벽 또는 코너 체결부를 침범합니다.';
    }
  } else {
    const side = part.face === 'left' || part.face === 'right';
    const limit = Math.min(side ? startZ : startX,
      Math.abs(mounting.centers[0][side ? 1 : 0]) - mounting.radius);
    if (Math.abs(part.u) + holeRadius > limit + .01) return '측면 홀이 코너 기둥 또는 외벽 보강부와 겹칩니다.';
    const y = preset.h / 2 - part.v;
    if (y + holeRadius > preset.h - settings.wall + .01) return '측면 홀이 상판과 겹칩니다.';
    if (Math.hypot(Math.max(0, Math.abs(part.u) - TAB_SPAN / 2), Math.max(0, y - TAB_RISE)) < holeRadius - .01)
      return '측면 홀이 하판 정렬 탭과 겹칩니다.';
  }
  // The top's rounded X/Z corners also need clearance; checking the four
  // bounding-box edges alone would miss a circle that clips a corner arc.
  if (part.face === 'top') {
    const qx = Math.abs(part.u) - (d.width / 2 - d.radius);
    const qy = Math.abs(part.v) - (d.height / 2 - d.radius);
    const signedDistance = Math.hypot(Math.max(0, qx), Math.max(0, qy)) + Math.min(Math.max(qx, qy), 0) - d.radius;
    if (-signedDistance < r + edge - 0.01) {
      return `라운드 모서리 여유 부족 · 현재 ${(-signedDistance - r).toFixed(2)} mm / 설정 ${mm(edge)}`;
    }
    if (settings.mountingPanel === 'lid') {
      const z = -part.v;
      const { centers, radius } = mounting;
      const holeClearance = part.hole / 2 + 0.4;
      if (outlineClearance(preset, part.u, z) < settings.wall + holeClearance ||
          centers.some(([x, cz]) => Math.hypot(part.u - x, z - cz) < radius + r) ||
          getLidTabs(preset, settings).some(({ x, z: cz, width, length }) =>
            Math.hypot(Math.max(0, Math.abs(part.u - x) - width / 2),
              Math.max(0, Math.abs(z - cz) - length / 2)) < holeClearance)) {
        return '하판의 벽 또는 체결부에서 홀을 더 떨어뜨려 주세요.';
      }
    }
  }
  const body = panelBody(part);
  if (body) {
    const corners = [[body.left, body.top], [body.right, body.top],
      [body.right, body.bottom], [body.left, body.bottom]];
    if (corners.some(([u, v]) => outlineClearance(preset, u, v) < settings.wall + 2 - 0.01)) {
      return '내부 부품 몸체와 내벽 사이에 2.0 mm 이상 필요합니다.';
    }
    const { centers, radius } = mounting;
    const reachesWeb = Math.max(-body.left, body.right) > startX + .01 &&
      Math.max(-body.top, body.bottom) > startZ + .01;
    if (reachesWeb || centers.some(([u, v]) => Math.hypot(
      Math.max(body.left - u, u - body.right, 0),
      Math.max(body.top - v, v - body.bottom, 0),
    ) < radius - 0.01)) return '내부 부품 몸체가 케이스 체결부와 겹칩니다.';
  }
  return spacingIssue(part, parts, settings);
}

export function spacingIssue(part, parts, settings) {
  const body = panelBody(part);
  const conflict = parts.find(p => p.face === part.face && p.id !== part.id &&
    Math.hypot(p.u - part.u, p.v - part.v) < (clearanceDiameter(p) + clearanceDiameter(part)) / 2 + settings.partGap - 0.01);
  if (conflict) return `다른 부품과 필요한 간격 ${mm(settings.partGap)}이 부족합니다.`;
  if (body && parts.some(other => {
    if (other.id === part.id || other.face !== part.face) return false;
    const bounds = panelBody(other);
    if (!bounds) return false;
    const x = Math.max(bounds.left - body.right, body.left - bounds.right);
    const y = Math.max(bounds.top - body.bottom, body.top - bounds.bottom);
    return Math.hypot(Math.max(0, x), Math.max(0, y)) < settings.partGap - 0.01 ||
      (x < -0.01 && y < -0.01);
  })) return '케이스 내부에서 부품 몸체가 겹치거나 필요한 간격이 부족합니다.';
  return null;
}

export function layoutIssues(parts, settings) {
  return parts.map(p => ({ id: p.id, error: issueForPart(p, parts, settings) })).filter(x => x.error);
}

export function overlappingHoles(parts) {
  const overlaps = [];
  const arc = (part, radius, start, end, steps) => Array.from({ length: steps }, (_, i) => {
    const angle = start + (end - start) * i / steps;
    return [part.u + radius * Math.cos(angle), part.v + radius * Math.sin(angle)];
  });
  for (const [i, a] of parts.entries()) {
    for (const b of parts.slice(i + 1)) {
      if (a.face !== b.face || a.hole <= 0 || b.hole <= 0) continue;
      const r = a.hole / 2;
      const s = b.hole / 2;
      const u = b.u - a.u;
      const v = b.v - a.v;
      const d = Math.hypot(u, v);
      if (d >= r + s) continue;
      if (d <= Math.abs(r - s)) {
        overlaps.push({ id: a.id + '/' + b.id, part: a, points: arc(r <= s ? a : b, Math.min(r, s), 0, 2 * Math.PI, 48) });
        continue;
      }
      const bearing = Math.atan2(v, u);
      const angleA = Math.acos(clamp((d * d + r * r - s * s) / (2 * d * r), -1, 1));
      const angleB = Math.acos(clamp((d * d + s * s - r * r) / (2 * d * s), -1, 1));
      overlaps.push({ id: a.id + '/' + b.id, part: a, points: [
        ...arc(a, r, bearing - angleA, bearing + angleA, 24),
        ...arc(b, s, bearing + Math.PI - angleB, bearing + Math.PI + angleB, 24),
      ] });
    }
  }
  return overlaps;
}

export function edgeDistances(part, settings) {
  const d = faceSize(settings, part.face);
  const r = clearanceDiameter(part) / 2;
  return {
    left: round1(d.width / 2 + part.u - r),
    right: round1(d.width / 2 - part.u - r),
    top: round1(d.height / 2 + part.v - r),
    bottom: round1(d.height / 2 - part.v - r),
  };
}

export function nearestNeighbor(part, parts) {
  let best = null;
  for (const p of parts) {
    if (part.id === p.id || part.face !== p.face) continue;
    const dist = Math.hypot(p.u - part.u, p.v - part.v);
    const gap = dist - (clearanceDiameter(p) + clearanceDiameter(part)) / 2;
    if (!best || gap < best.gap) best = { part: p, dist, gap: round1(gap) };
  }
  return best;
}

export function distribute(parts, face, axis, settings, checkPosition = () => true, selection = null) {
  const target = parts.filter(p => p.face === face && (!selection || selection.includes(p.id))).sort((a, b) => a[axis] - b[axis]);
  if (target.length < 2) return { parts, error: '해당 면에 부품이 2개 이상 있어야 합니다.' };
  const d = faceSize(settings, face);
  const size = axis === 'u' ? d.width : d.height;
  const footprints = target.map(p => {
    const radius = clearanceDiameter(p) / 2;
    const body = panelBody(p);
    if (!body) return { before: radius, after: radius };
    const [start, end] = axis === 'u' ? [body.left, body.right] : [body.top, body.bottom];
    return { before: Math.max(radius, p[axis] - start), after: Math.max(radius, end - p[axis]) };
  });
  const total = footprints.reduce((sum, { before, after }) => sum + before + after, 0);
  const free = size - settings.edgeClearance * 2 - total;
  const gap = free / (target.length + 1);
  if (gap < settings.partGap) {
    return { parts, error: `이 면에는 필요한 간격이 없습니다. 홀 또는 간섭 지름을 줄여 주세요.` };
  }
  let cursor = -size / 2 + settings.edgeClearance + gap;
  const changed = new Map();
  target.forEach((p, index) => {
    const { before, after } = footprints[index];
    changed.set(p.id, round1(cursor + before));
    cursor += before + after + gap;
  });
  const arranged = parts.map(p => changed.has(p.id) ? { ...p, [axis]: changed.get(p.id) } : p);
  for (const part of arranged) {
    if (!changed.has(part.id)) continue;
    const error = issueForPart(part, arranged, settings);
    if (error) return { parts, error };
    if (!checkPosition(part)) return { parts, error: '균등 배치 시 다른 부품 또는 PCB와 3D 외형이 겹칩니다.' };
  }
  return { parts: arranged, gap: round1(gap) };
}

export function findOpenSpot(newPart, parts, settings, checkPosition = () => true) {
  const d = faceSize(settings, newPart.face);
  const origin = safePosition(newPart, settings);
  const fits = p => !issueForPart(p, parts, settings) && checkPosition(p);
  if (fits(origin)) return origin;
  // Search outwards from the requested point, which may be a duplication offset.
  for (let radius = 2; radius <= Math.hypot(d.width, d.height); radius += 2) {
    for (let i = 0; i < 16; i++) {
      const theta = 2 * Math.PI * i / 16;
      const next = safePosition({ ...newPart, u: origin.u + radius * Math.cos(theta), v: origin.v + radius * Math.sin(theta) }, settings);
      if (fits(next)) return next;
    }
  }
  return null;
}

export function partMount(part, settings) {
  if (part.face === 'top' && settings.mountingPanel === 'lid') {
    return { part: { ...part, face: 'lid' }, thickness: settings.lidThickness };
  }
  return { part, thickness: settings.wall };
}

// Positions on the lid are drawn looking at its exterior, with local +Y outward.
export function partWorld(part, preset, wall, offset = 0) {
  const { w, l, h } = preset;
  switch (part.face) {
    case 'top': return { position: [part.u, h - wall / 2 + offset, part.v], rotation: [0, 0, 0] };
    case 'lid': return { position: [part.u, -wall / 2 - offset, -part.v], rotation: [Math.PI, 0, 0] };
    case 'front': return { position: [part.u, h / 2 - part.v, l / 2 - wall / 2 + offset], rotation: [Math.PI / 2, 0, 0] };
    case 'back': return { position: [part.u, h / 2 - part.v, -l / 2 + wall / 2 - offset], rotation: [-Math.PI / 2, 0, 0] };
    case 'left': return { position: [-w / 2 + wall / 2 - offset, h / 2 - part.v, part.u], rotation: [0, 0, Math.PI / 2] };
    case 'right': return { position: [w / 2 - wall / 2 + offset, h / 2 - part.v, part.u], rotation: [0, 0, -Math.PI / 2] };
    default: throw new Error(`Unknown face: ${part.face}`);
  }
}

export function assemblyIssues(settings) {
  const errors = [];
  const fit = interiorCompliance(getPreset(settings), settings);
  if (fit.measured && !fit.passes) {
    errors.push({ id: 'inside-size', error: `하몬드 기준 평면 내경(${mm(fit.targetWidth)} × ${mm(fit.targetLength)})이 부족합니다. 벽 두께를 줄여 주세요.` });
  }
  if (settings.closure === 'magnet' && settings.magnetDepth + 0.2 > settings.lidThickness - 0.8) {
    errors.push({ id: 'lid-pocket-floor', error: '자석 포켓 아래 최소 0.8 mm 두께가 필요합니다.' });
  }
  return errors;
}
