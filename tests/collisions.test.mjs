import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS as settings, ENCLOSURES, DEFAULT_PARTS, getPreset } from '../src/presets.js';
import { checkHardwareCollisions, makeHardwarePlacementCheck, needsMeasuredDepth } from '../src/hardwareCollisions.js';
import { findOpenSpot, issueForPart, moveWithSnap } from '../src/layout.js';
import { makePCB, checkPCBLayout } from '../src/pcb.js';
import { getFastenerLayout } from '../src/fasteners.js';

const preset = getPreset(settings);
const led = { id: 'light', type: 'led', face: 'top', hole: 5, keepout: 9, u: 0, v: 0 };
const board = { ...makePCB(preset, settings), width: 10, length: 10 };
const check = (parts, boards = [], options = settings) =>
  checkHardwareCollisions(parts, boards, getPreset(options), options, {});

test('PCB collisions identify both boards, or the part and the board', () => {
  const pair = checkPCBLayout([board, { ...board, id: 'b' }], preset, settings, getFastenerLayout(preset, settings));
  assert.equal(pair.length, 1);
  assert.deepEqual([pair[0].id, pair[0].relatedId], ['b', board.id]);
  const high = { ...board, componentHeight: 16 };
  assert.deepEqual(check([led], [board]), []);
  assert.equal(check([led], [high])[0].relatedId, board.id);
  const lid = { ...settings, mountingPanel: 'lid' };
  assert.equal(check([{ ...led, v: -16 }], [{ ...board, z: 16 }], lid)[0].relatedId, board.id);
  assert.deepEqual(check([{ ...led, v: 16 }], [{ ...board, z: 16 }], lid), []);
});

test('same-face 3D overlap, separation and new placement avoiding a board', () => {
  const other = { ...led, id: 'second', u: 4 };
  assert.deepEqual(check([led, other]).map(i => i.id), ['light', 'second']);
  assert.deepEqual(check([led, { ...other, u: 12 }]), []);
  const high = { ...board, bottomY: 20 };
  const fits = makeHardwarePlacementCheck([], [high], preset, settings, {});
  assert.equal(fits(led), false);
  const placed = findOpenSpot(led, [], settings, fits);
  assert.ok(placed);
  assert.deepEqual(check([placed], [high]), []);
});

test('measured depth starts at the inner surface and CAD-free parts report missing dimensions', () => {
  const toggle = { ...led, type: 'toggle', insideDepth: 4 };
  assert.ok(needsMeasuredDepth(toggle));
  assert.ok(!needsMeasuredDepth(led));
  const touching = { ...board, bottomY: preset.h - settings.wall - 4 - board.thickness };
  assert.deepEqual(check([toggle], [touching]), []);
  assert.equal(check([{ ...toggle, insideDepth: 4.1 }], [touching])[0].relatedId, board.id);
  assert.match(check([{ ...toggle, insideDepth: 30 }])[0].error, /반대편/);
});

test('panel holes and hardware avoid corner structures for every case and closure', () => {
  for (const enclosure of [...Object.keys(ENCLOSURES), 'custom']) {
    for (const closure of ['screw', 'magnet']) {
      const options = { ...settings, enclosure, closure, custom: { w: 80, l: 100, radius: 12, h: 32 } };
      const p = getPreset(options);
      const [x,z] = getFastenerLayout(p, options).centers[3];
      const tiny = { ...led, hole: 3, keepout: 3, hardwareVariant: 'led3' };
      for (const face of ['front','back','left','right']) {
        const u = (face === 'left' || face === 'right' ? p.l : p.w) / 2 - 6;
        assert.match(issueForPart({ ...tiny, face, u }, [], options), /기둥/);
        assert.match(check([{ ...led, face, u }], [], options)[0].error, /기둥/);
        assert.deepEqual(check([{ ...led, face }], [], options), []);
      }
      for (const mountingPanel of ['top','lid']) {
        const opts = { ...options, mountingPanel };
        assert.match(issueForPart({ ...tiny, u: x, v: z }, [], opts), /체결/);
        assert.match(check([{ ...led, u: x - 1.5, v: z - 1.5 }], [], opts)[0].error, /기둥/);
      }
    }
  }
});

test('side hardware and cutouts avoid roof and lid tabs while defaults remain clear', () => {
  const options = { ...settings, edgeClearance: 1.5 };
  const tiny = { ...led, face: 'right', hole: 3, keepout: 3, hardwareVariant: 'led3' };
  assert.match(issueForPart({ ...tiny, v: 10.9 }, [], options), /탭/);
  assert.match(issueForPart({ ...tiny, v: -10.9 }, [], options), /상판/);
  assert.match(check([{ ...led, face: 'right', v: 10 }])[0].error, /탭/);
  assert.match(check([{ ...led, face: 'right', v: -10 }])[0].error, /내벽/);
  assert.deepEqual(check(DEFAULT_PARTS), []);
});

test('zero edge clearance allows low jacks but retains lid and tab collision checks', () => {
  const options = { ...settings, edgeClearance: 0 };
  const jack = { ...DEFAULT_PARTS.find(p => p.jackRole === 'in'), face: 'front', u: 14 };
  const { v } = moveWithSnap(jack, jack.u, 100, [jack], options);
  const low = { ...jack, v };
  assert.equal(v, 5.7);
  assert.equal(issueForPart(low, [low], options), null);
  assert.deepEqual(check([low], [], options), []);
  assert.match(check([{ ...low, u: 0 }], [], options)[0].error, /탭/);
  assert.match(check([{ ...low, v: v + 0.1 }], [], options)[0].error, /반대편 판/);
});

test('a positive clearance below the configured margin is distinguished from 3D overlap', () => {
  const jack = { ...DEFAULT_PARTS.find(p => p.jackRole === 'in'), face:'front', u:14, v:5.7 };
  assert.deepEqual(check([jack]), []);
  assert.match(issueForPart(jack, [jack], settings), /벽 여유 부족 · 현재 0.01 mm .*3.0 mm/);
  assert.equal(issueForPart(jack, [jack], { ...settings, edgeClearance:0 }), null);
});
