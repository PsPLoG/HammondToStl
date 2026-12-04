import { COMPONENTS } from './presets.js';
import { faceSize, issueForPart, round1 } from './layout.js';
import { clearanceDiameter } from './hardwarePresets.js';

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

export function applyKnobPreset(count, parts, settings, checkPosition = () => true) {
  if (!Number.isInteger(count) || count < 1 || count > 6) {
    return { parts, error: '노브 개수는 1~6개입니다.' };
  }
  const other = parts.filter(p => !(p.type === 'potentiometer' && p.face === 'top'));
  const usedIds = new Set(other.map(p=>p.id));
  const pot = COMPONENTS.potentiometer;
  const existing = parts.filter(p => p.type === 'potentiometer' && p.face === 'top');
  const getId = index => {
    const prior = existing[index]?.id;
    if (prior && !usedIds.has(prior)) { usedIds.add(prior); return prior; }
    let id = 'preset-knob-' + (index+1);
    while (usedIds.has(id)) id += '-x';
    usedIds.add(id);
    return id;
  };
  const pots = Array.from({ length: count }, (_, index) => ({
    type: 'potentiometer', face: 'top', hole: pot.hole, keepout: pot.keepout,
    ...existing[index], id: getId(index),
  }));
  const { width, height } = faceSize(settings.enclosure, 'top');
  const diameter = Math.max(...pots.map(clearanceDiameter));
  const minPitch = Math.ceil((diameter + settings.partGap) * 10) / 10;
  const minTop = settings.edgeClearance + diameter / 2;

  for (const rows of ROW_PATTERNS[count]) {
    const columns = Math.max(...rows);
    const triangle = count === 3 && rows.length === 2;
    const referenceBoard = settings.enclosure === '1590B' && count === 4 && rows.length === 2;
    const referenceTriangle = settings.enclosure === '1590B' && triangle;
    const firstRow = referenceBoard ? 22.3 : referenceTriangle ? 17 : 22;
    const pitchU = referenceBoard || referenceTriangle ? 34 : 20;
    const pitchV = referenceBoard ? 27 : referenceTriangle ? 19 : 23;
    const maxPitch = Math.floor((width - 2 * minTop) / (columns - 1) * 10) / 10;
    const pitches = columns === 1 ? [0] : orderedDistances(pitchU, minPitch, maxPitch);
    const maxRowPitch = Math.floor((height - 2 * minTop) / (rows.length - 1) * 10) / 10;
    const rowPitches = rows.length === 1 ? [0] : orderedDistances(pitchV, triangle ? 0.1 : minPitch, maxRowPitch);
    const candidates = pitches.flatMap(u => rowPitches.map(v => ({ u, v,
      score: Math.abs(u - (columns === 1 ? 0 : pitchU)) + Math.abs(v - (rows.length === 1 ? 0 : pitchV)),
    }))).sort((a, b) => a.score - b.score);

    let best;
    for (const { u: pitch, v: rowPitch, score } of candidates) {
      if (best && score >= best.score) break;
      const starts = orderedDistances(firstRow, minTop, height - minTop - rowPitch * (rows.length - 1));
      for (const top of starts) {
        const candidateScore = score + Math.abs(top - firstRow);
        if (best && candidateScore >= best.score) break;
        let index = 0;
        const positioned = rows.flatMap((length, row) => Array.from({ length }, (_, column) => {
          const offset = column - (length - 1) / 2;
          return {
            ...pots[index++],
            u: Math.sign(offset) * round1(Math.abs(offset) * pitch),
            v: round1(top - height / 2 + row * rowPitch),
          };
        }));
        const candidate = [...other, ...positioned];
        if (positioned.every(part => checkPosition(part) && !issueForPart(part, candidate, settings))) {
          best = { parts: candidate, count, rows, layout: rows.join('·'),
            firstRow: round1(top), pitch: round1(pitch), rowPitch: round1(rowPitch), score: candidateScore };
          break;
        }
      }
    }
    if (best) return best;
  }
  return { parts, error: '현재 케이스와 다른 부품의 여유 공간에 ' + count + '노브를 배치할 수 없습니다. 큰 케이스를 선택하거나 기존 부품을 이동하세요.' };
}
