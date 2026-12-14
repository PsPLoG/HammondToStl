// Unique PedalParts patterns. Each point is [centred X, depth from first row, terminal angle, pot type].
import patterns from './pedalPartsKnobs.json' with { type: 'json' };
import { setHardwarePreset, setKnobDiameter } from './hardwarePresets.js';
import { faceSize, issueForPart, spacingIssue } from './layout.js';

export const knobGroups = new Map();
for (const pattern of patterns) {
  const { points } = pattern;
  const count = points.length;
  const width = Math.max(...points.map(([x]) => x)) * 2;
  const height = points.at(-1)[1];
  const depths = [...new Set(points.map(([, y]) => y))];
  const rows = depths.map(depth => points.filter(([, y]) => y === depth).length);
  if (!knobGroups.has(count)) knobGroups.set(count, []);
  knobGroups.get(count).push({ ...pattern, width, height, rows, depths });
}

export function boardKnobPlan(pattern, parts, settings, fits, diameter = pattern.diameter, variant) {
  const fixed = parts.filter(p => p.type !== 'potentiometer' || p.face !== 'top');
  const used = new Set(fixed.map(p => p.id));
  const pots = pattern.points.map(([u, v, potAngle, kind], index) => {
    let id = 'board-pot-' + (index + 1);
    while (used.has(id)) id += '-x';
    const pot = setHardwarePreset({ id, type: 'potentiometer', face: 'top', u, v, potAngle },
      variant || kind);
    return setKnobDiameter(pot, diameter);
  });
  const { height } = faceSize(settings.enclosure, 'top');
  const preferred = 17;
  const bottom = Math.max(...pots.map(p => p.v));
  const margin = settings.edgeClearance + Math.max(...pots.map(p => p.hole / 2));
  const internalErrors = pots.map(p => spacingIssue(p, pots, settings)).filter(Boolean);
  let best;
  // Translate as one unit. Preserve asymmetric columns and fractional pitches.
  for (let depth = Math.ceil(margin * 2) / 2; depth <= height - bottom - margin; depth += 0.5) {
    const placed = pots.map(p => ({ ...p, v: p.v + depth - height / 2 }));
    const all = [...fixed, ...placed];
    const errors = placed.flatMap(p => [
      issueForPart(p, fixed, settings), !fits(p) && '잭 또는 PCB와 3D 간섭',
    ]).filter(Boolean);
    const score = errors.length * height + Math.abs(depth - preferred);
    if (!best || score < best.score) {
      best = { score, parts: all, count: pots.length, firstRow: depth, errors: [...new Set([...errors, ...internalErrors])] };
    }
    if (!errors.length && depth >= preferred) break;
  }
  return best ?? { count: pots.length, parts, unavailable: true, errors: ['케이스 길이가 부족합니다.'] };
}
