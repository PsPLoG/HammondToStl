import { COMPONENTS } from './presets.js';
import { faceSize, issueForPart, round1 } from './layout.js';
import { clearanceDiameter, PEDALPARTS_POTS, setHardwarePreset } from './hardwarePresets.js';

// Rows are centred on the case. Equal-width rows share the same columns.
const ROW_PATTERNS = {
  1: [[1]],
  2: [[2], [1, 1]],
  3: [[2, 1], [3], [1, 1, 1]],
  4: [[2, 2], [4], [1, 1, 1, 1]],
  5: [[3, 2], [2, 2, 1], [2, 1, 2], [1, 2, 2]],
  6: [[3, 3], [2, 2, 2], [1, 1, 1, 1, 1, 1]],
};

function orderedDistances(preferred, min, max, step = 1) {
  if (max < min) return [];
  const anchor = Math.max(min, Math.min(max, preferred));
  const values = new Set([round1(anchor), min, max]);
  for (let value = anchor - step; value >= min; value -= step) values.add(round1(value));
  for (let value = anchor + step; value <= max; value += step) values.add(round1(value));
  return [...values].sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred));
}

function positionKnobs(pots, rows, pitch, rowPitch, firstRow, height, rowDepths) {
  let index = 0;
  return rows.flatMap((length, row) => Array.from({ length }, (_, column) => {
    const offset = column - (length - 1) / 2;
    return { ...pots[index++], u: Math.sign(offset) * round1(Math.abs(offset) * pitch),
      v: round1((rowDepths?.[row] ?? firstRow + row * rowPitch) - height / 2) };
  }));
}

export function applyKnobPreset(count, parts, settings, checkPosition = () => true, variant) {
  if (!Number.isInteger(count) || count < 1 || count > 6) {
    return { parts, error: '노브 개수는 1~6개입니다.' };
  }
  const other = parts.filter(p => !(p.type === 'potentiometer' && p.face === 'top'));
  const usedIds = new Set(other.map(p=>p.id));
  const pot = COMPONENTS.potentiometer;
  const existing = parts.filter(p => p.type === 'potentiometer' && p.face === 'top');
  if (variant === 'auto' && count >= 5) {
    const standard = applyKnobPreset(count, parts, settings, checkPosition);
    const usesStockPots = existing.every(part => !part.hardwareVariant && part.hole === pot.hole &&
      part.keepout === pot.keepout && part.knobDiameter === undefined);
    if (!standard.needsAdjustment || !usesStockPots) return standard;
    const compact = applyKnobPreset(count, parts, settings, checkPosition, 'potDip');
    return compact.needsAdjustment ? standard : { ...compact, automaticVariant: 'potDip' };
  }
  const chosen = PEDALPARTS_POTS.includes(variant) ? variant : undefined;
  const common = existing[0]?.hardwareVariant;
  const fill = PEDALPARTS_POTS.includes(common) && existing.every(part => part.hardwareVariant === common) ? common : undefined;
  const getId = index => {
    const prior = existing[index]?.id;
    if (prior && !usedIds.has(prior)) { usedIds.add(prior); return prior; }
    let id = 'preset-knob-' + (index+1);
    while (usedIds.has(id)) id += '-x';
    usedIds.add(id);
    return id;
  };
  const pots = Array.from({ length: count }, (_, index) => {
    const part = {
      type: 'potentiometer', face: 'top', hole: pot.hole, keepout: pot.keepout,
      ...existing[index], id: getId(index),
    };
    const target = chosen ?? (existing[index] ? undefined : fill);
    return target && target !== part.hardwareVariant
      ? setHardwarePreset({ ...part, potAngle: undefined }, target)
      : part;
  });
  const { width, height } = faceSize(settings.enclosure, 'top');
  const diameter = Math.max(...pots.map(clearanceDiameter));
  const minPitch = Math.ceil((diameter + settings.partGap) * 10) / 10;
  const minTop = settings.edgeClearance + diameter / 2;
  const compact = pots.every(part => part.hardwareVariant === 'potDip');
  const canRotate = count === 4 && pots.some(part => part.potAngle === undefined);
  let planarFallback;
  const fixedFits = new Map();
  const fitsFixedParts = part => {
    const key = [part.id, part.u, part.v, part.potAngle].join('/');
    if (!fixedFits.has(key)) {
      fixedFits.set(key, !issueForPart(part, other, settings) && checkPosition(part));
    }
    return fixedFits.get(key);
  };

  if (compact && count >= 5 && settings.enclosure === '1590B' && settings.mountingPanel === 'lid') {
    // The side jacks occupy the middle of the closed lid. Split the rows
    // around their bodies and leave the lower centre available to the switch.
    const rows = count === 5 ? [2, 2, 1] : [2, 2, 2];
    const rowDepths = [15.2, 64.2, count === 5 ? 98.2 : 82.2];
    const pitch = 37;
    const positioned = positionKnobs(pots, rows, pitch, 0, rowDepths[0], height, rowDepths);
    const arranged = [...other, ...positioned];
    if (positioned.every(part => !issueForPart(part, arranged, settings) && checkPosition(part))) {
      return { parts: arranged, count, rows, layout: rows.join('·'), firstRow: rowDepths[0], pitch, rowDepths };
    }
  }

  for (const rows of ROW_PATTERNS[count]) {
    const columns = Math.max(...rows);
    const triangle = count === 3 && rows.length === 2;
    const referenceBoard = settings.enclosure === '1590B' && count === 4 && rows.length === 2;
    const referenceTriangle = settings.enclosure === '1590B' && triangle;
    const firstRow = compact ? 17 : referenceBoard ? 22.3 : referenceTriangle ? 17 : 22;
    const pitchU = compact ? 17 : referenceBoard || referenceTriangle ? 34 : 20;
    const pitchV = compact ? 17 : referenceBoard ? 27 : referenceTriangle ? 19 : 23;
    const maxPitch = Math.floor((width - 2 * minTop) / (columns - 1) * 10) / 10;
    const pitches = columns === 1 ? [0] : orderedDistances(pitchU, minPitch, maxPitch);
    const maxRowPitch = Math.floor((height - 2 * minTop) / (rows.length - 1) * 10) / 10;
    const rowPitches = rows.length === 1 ? [0] : orderedDistances(pitchV, triangle ? 0.1 : minPitch, maxRowPitch);
    const candidates = pitches.flatMap(u => rowPitches.map(v => ({ u, v,
      score: Math.abs(u - (columns === 1 ? 0 : pitchU)) + Math.abs(v - (rows.length === 1 ? 0 : pitchV)),
    }))).sort((a, b) => a.score - b.score);
    const anglePlans = canRotate && referenceBoard
      ? [[0, 0, 0, 0], [0, 0, 180, 180], [0, 0, 270, 90], [180, 180, 180, 180]]
      : [[0, 0, 0, 0]];

    let best;
    for (const { u: pitch, v: rowPitch, score } of candidates) {
      if (best && score >= best.score) break;
      const starts = orderedDistances(firstRow, minTop, height - minTop - rowPitch * (rows.length - 1));
      for (const top of starts) {
        const candidateScore = score + Math.abs(top - firstRow);
        if (best && candidateScore >= best.score) break;
        const positioned = positionKnobs(pots, rows, pitch, rowPitch, top, height);
        const describe = arranged => ({ parts: [...other, ...arranged], count, rows, layout: rows.join('·'),
          firstRow: round1(top), pitch: round1(pitch), rowPitch: round1(rowPitch), score: candidateScore });
        if (!planarFallback || candidateScore < planarFallback.score) {
          const all = [...other, ...positioned];
          if (positioned.every(part => !issueForPart(part, all, settings))) {
            planarFallback = { ...describe(positioned), needsAdjustment: true };
          }
        }
        for (const angles of anglePlans) {
          const arranged = positioned.map((part, i) =>
            part.potAngle === undefined && angles[i] ? { ...part, potAngle: angles[i] } : part);
          if (!arranged.every(fitsFixedParts) || arranged.some(part => issueForPart(part, arranged, settings))) continue;
          best = describe(arranged);
          break;
        }
        if (best?.score === candidateScore) break;
      }
    }
    if (best) return best;
  }
  if (planarFallback) return planarFallback;

  // Keep the preset editable even when the clearance envelopes cannot fit.
  // Fit the drill centres into the panel and let layout validation show conflicts.
  const rows = ROW_PATTERNS[count].find(pattern => Math.max(...pattern) <= 2);
  const columns = Math.max(...rows);
  const drillMargin = Math.max(...pots.map(part => part.hole / 2)) + settings.edgeClearance;
  const marginU = Math.min(drillMargin, width / 2);
  const marginV = Math.min(drillMargin, height / 2);
  const pitch = columns === 1 ? 0 : round1(Math.min(count === 4 && settings.enclosure === '1590B' ? 34 : Math.max(17, minPitch), width - 2 * marginU));
  const rowPitch = rows.length === 1 ? 0 : Math.floor(Math.min(compact ? 17 : Math.max(23, minPitch),
    (height - 2 * marginV) / (rows.length - 1)) * 10) / 10;
  const lastStart = height - marginV - rowPitch * (rows.length - 1);
  const firstRow = round1(Math.max(marginV, Math.min(compact ? 17 : 22, lastStart)));
  const positioned = positionKnobs(pots, rows, pitch, rowPitch, firstRow, height);
  const draft = [...other, ...positioned];
  const needsAdjustment = positioned.some(part => issueForPart(part, draft, settings) || !checkPosition(part));
  return { parts: draft, count, rows, layout: rows.join('·'), firstRow, pitch, rowPitch, needsAdjustment };
}

// An editable draft may still collide. Only offer validated layouts in the menu.
export function knobPresetOptions(count, parts, settings, checkPosition, variant) {
  const plan = applyKnobPreset(count, parts, settings, checkPosition, variant);
  if (!plan.needsAdjustment) return plan;
  const unavailable = { count, parts, needsAdjustment: true };
  if (count < 5 || variant === 'potDip') return unavailable;
  const mini = applyKnobPreset(count, parts, settings, checkPosition, 'potDip');
  return mini.needsAdjustment ? unavailable : { ...unavailable, mini };
}
