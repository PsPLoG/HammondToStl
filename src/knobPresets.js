import { COMPONENTS } from './presets.js';
import { faceSize, layoutIssues, round1 } from './layout.js';
import { clearanceDiameter, hardwarePreset } from './hardwarePresets.js';

// Rows are centred on the case. Equal-width rows share the same columns.
const ROW_PATTERNS = {
  1: [[1]],
  2: [[2], [1, 1]],
  3: [[2, 1], [3], [1, 1, 1]],
  4: [[2, 2], [4], [1, 1, 1, 1]],
  5: [[3, 2], [2, 1, 2], [2, 2, 1], [1, 2, 2]],
  6: [[3, 3], [2, 2, 2], [1, 1, 1, 1, 1, 1]],
};

export function applyKnobPreset(count, parts, settings) {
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
  const bodyHeight = Math.max(...pots.map(part => hardwarePreset(part)?.body?.[1] ?? 0));
  const minPitch = Math.ceil(Math.max(20, diameter + settings.partGap) * 10) / 10;
  const rowPitch = Math.ceil(Math.max(23, diameter + settings.partGap, bodyHeight + settings.partGap) * 10) / 10;
  const potIds = new Set(pots.map(p => p.id));

  for (const rows of ROW_PATTERNS[count]) {
    const columns = Math.max(...rows);
    const topReference = count === 3 && rows.length === 2 && settings.enclosure === '1590B' ? 17 : 22;
    const starts = [topReference];
    for (let step = 1; step <= height; step += 1) {
      if (topReference + step < height) starts.push(topReference + step);
      if (topReference - step > 0) starts.push(topReference - step);
    }
    const maxPitch = columns === 1 ? minPitch : (width - diameter - 2 * settings.edgeClearance) / (columns - 1);
    const pitches = [];
    // The saved 1590B drawing uses 34 mm between the top two knobs of the triangle.
    if (topReference === 17 && minPitch <= 34 && maxPitch >= 34) pitches.push(34);
    for (let pitch = minPitch; pitch <= maxPitch + 0.001; pitch += 1) pitches.push(pitch);
    if (columns > 1 && maxPitch >= minPitch) pitches.push(Math.floor(maxPitch * 10) / 10);

    for (const pitch of pitches) {
      for (const top of starts) {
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
        if (!layoutIssues(candidate, settings).some(issue => potIds.has(issue.id))) {
          return { parts: candidate, count, rows, layout: rows.join('·') };
        }
      }
    }
  }
  return { parts, error: '현재 케이스와 다른 부품의 여유 공간에 ' + count + '노브를 배치할 수 없습니다. 큰 케이스를 선택하거나 기존 부품을 이동하세요.' };
}
