import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_PARTS, DEFAULT_SETTINGS, getPreset } from '../src/presets.js';
import { applyKnobPreset, knobPresetOptions } from '../src/knobPresets.js';
import { faceSize, layoutIssues } from '../src/layout.js';
import { setHardwarePreset, setKnobDiameter } from '../src/hardwarePresets.js';
import { checkHardwareCollisions, makeHardwarePlacementCheck } from '../src/hardwareCollisions.js';

test('all six knob counts generate valid spaced templates for 1590B', () => {
  // Use the Studio's placement for a footswitch without a battery below it.
  const parts = DEFAULT_PARTS.map(part => part.type === 'footswitch' ? { ...part, v: 37.8 } : part);
  for (let count=1;count<=6;count++) {
    const result=applyKnobPreset(count,parts,DEFAULT_SETTINGS);
    assert.equal(result.error,undefined,count + ' knobs: ' + result.error);
    const pots=result.parts.filter(p=>p.face==='top'&&p.type==='potentiometer');
    assert.equal(pots.length,count);
    assert.deepEqual(layoutIssues(result.parts,DEFAULT_SETTINGS),[]);
  }
});
test('knob preset preserves other components and does not accumulate knobs', () => {
  const a=applyKnobPreset(4,DEFAULT_PARTS,DEFAULT_SETTINGS);
  assert.equal(a.error, undefined);
  const b=applyKnobPreset(2,a.parts,DEFAULT_SETTINGS);
  assert.equal(b.parts.filter(p=>p.face==='top'&&p.type==='potentiometer').length,2);
  const originalOthers=DEFAULT_PARTS.filter(p=>p.type!=='potentiometer');
  for (const other of originalOthers) assert.ok(b.parts.some(x=>x.id===other.id));
});
test('a crowded case still receives all six drill centres inside the panel', () => {
  const settings = { ...DEFAULT_SETTINGS, enclosure: '1590A' };
  const { width, height } = faceSize(settings.enclosure, 'top');
  const result = applyKnobPreset(6, DEFAULT_PARTS, settings);
  assert.equal(result.error, undefined);
  assert.equal(result.needsAdjustment, true);
  const pots = result.parts.filter(part => part.type === 'potentiometer');
  assert.equal(pots.length, 6);
  assert.ok(pots.every(part => Math.abs(part.u) + part.hole / 2 < width / 2 &&
    Math.abs(part.v) + part.hole / 2 < height / 2));
});


test('legacy 18.6 mm spacing fails with 19 mm knobs and presets preserve chosen hardware', () => {
  const base = { id: 'a', type: 'potentiometer', face: 'top', u: -9.3, v: 0, hole: 7.5, keepout: 16 };
  assert.equal(layoutIssues([base, { ...base, id: 'b', u: 9.3 }], { ...DEFAULT_SETTINGS, partGap: 0 }).length, 2);

  const mini = setKnobDiameter(setHardwarePreset(base, 'pot9'), 14);
  const result = applyKnobPreset(3, [mini], DEFAULT_SETTINGS);
  const retained = result.parts.find(part => part.id === base.id);
  assert.equal(retained.hardwareVariant, 'pot9');
  assert.equal(retained.knobDiameter, 14);
  assert.equal(retained.hole, 7);
  assert.deepEqual(layoutIssues(result.parts, DEFAULT_SETTINGS), []);
});

test('inner pot footprints and unspecified momentary drills block fabrication', () => {
  const pot = { id: 'a', type: 'potentiometer', face: 'top', u: 0, v: 0, hole: 7, keepout: 14, knobDiameter: 14 };
  const row = [pot, { ...pot, id: 'b', v: 20 }];
  assert.match(layoutIssues(row, DEFAULT_SETTINGS)[0].error, /몸체/);
  assert.match(layoutIssues([{ ...pot, u: 15.5, v: -40.2 }], DEFAULT_SETTINGS)[0].error, /체결부/);

  const momentary = setHardwarePreset({ id: 'foot', type: 'footswitch', face: 'top', u: 0, v: 0 }, 'momentary');
  assert.match(layoutIssues([momentary], DEFAULT_SETTINGS)[0].error, /실측/);
  assert.deepEqual(layoutIssues([{ ...momentary, hole: 12 }], DEFAULT_SETTINGS), []);
});

test('1590B templates keep centred rows, the reference triangle and aligned six-knob columns', () => {
  const parts = DEFAULT_PARTS.map(part => part.type === 'footswitch' ? { ...part, v: 37.8 } : part);
  const knobRows = count => {
    const result = applyKnobPreset(count, parts, DEFAULT_SETTINGS);
    assert.equal(result.error, undefined);
    const groups = Map.groupBy(result.parts.filter(part => part.type === 'potentiometer'), part => part.v);
    return Array.from(groups.values(), row => row.map(part => part.u));
  };
  assert.deepEqual(knobRows(3), [[-17, 17], [0]]);
  assert.deepEqual(knobRows(5).map(row => row.length), [2, 2, 1]);
  const [first, second, third] = knobRows(6);
  assert.deepEqual(first, second);
  assert.deepEqual(second, third);
  assert.equal(first[0], -first[1]);
});

test('larger presets place every knob without moving non-knob hardware when clearance is insufficient', () => {
  for (const count of [5, 6]) {
    const result = applyKnobPreset(count, DEFAULT_PARTS, DEFAULT_SETTINGS);
    assert.equal(result.needsAdjustment, true);
    assert.equal(result.parts.filter(part => part.type === 'potentiometer').length, count);
    assert.deepEqual(result.parts.filter(part => part.type !== 'potentiometer'),
      DEFAULT_PARTS.filter(part => part.type !== 'potentiometer'));
    assert.ok(layoutIssues(result.parts, DEFAULT_SETTINGS).length);
  }
});

test('automatic 1590B five and six knob presets clear the fixed hardware on both panels', () => {
  const preset = getPreset('1590B');
  const fixed = DEFAULT_PARTS.filter(part => part.type !== 'potentiometer');
  for (const mountingPanel of ['top', 'lid']) {
    const settings = { ...DEFAULT_SETTINGS, mountingPanel };
    const fits = makeHardwarePlacementCheck(DEFAULT_PARTS, [], preset, settings, {});
    for (const count of [5, 6]) {
      const result = applyKnobPreset(count, DEFAULT_PARTS, settings, fits, 'auto');
      const knobs = result.parts.filter(part => part.type === 'potentiometer');
      assert.equal(result.automaticVariant, 'potDip');
      assert.equal(knobs.length, count);
      assert.ok(knobs.every(part => part.hardwareVariant === 'potDip'));
      assert.deepEqual(result.parts.filter(part => part.type !== 'potentiometer'), fixed);
      assert.deepEqual(layoutIssues(result.parts, settings), []);
      assert.deepEqual(checkHardwareCollisions(result.parts, [], preset, settings, {}), []);
    }
  }
});

test('automatic selection keeps custom hardware and explicit 16 mm choices', () => {
  const custom = DEFAULT_PARTS.map(part => part.type === 'potentiometer'
    ? setHardwarePreset(part, 'potSolder') : part);
  const preserved = applyKnobPreset(6, custom, DEFAULT_SETTINGS, () => false, 'auto');
  assert.equal(preserved.automaticVariant, undefined);
  assert.equal(preserved.parts.find(part => part.id === 'pot-1').hardwareVariant, 'potSolder');
  const explicit = applyKnobPreset(6, DEFAULT_PARTS, DEFAULT_SETTINGS, () => false, 'pot16');
  assert.equal(explicit.automaticVariant, undefined);
  assert.ok(explicit.parts.filter(part => part.type === 'potentiometer')
    .every(part => part.hardwareVariant === 'pot16'));
});

test('1590B uses the saved 34 by 27 mm four-knob grid and keeps all other hardware in place', () => {
  for (const mountingPanel of ['top', 'lid']) {
    const settings = { ...DEFAULT_SETTINGS, mountingPanel };
    const result = applyKnobPreset(4, DEFAULT_PARTS, settings);
    assert.deepEqual(result.rows, [2, 2]);
    assert.equal(result.firstRow, 22.3);
    assert.equal(result.pitch, 34);
    assert.equal(result.rowPitch, 27);
    assert.deepEqual(result.parts.filter(p => p.type === 'potentiometer').map(p => [p.u, p.v]),
      [[-17, -33.9], [17, -33.9], [-17, -6.9], [17, -6.9]]);
    assert.deepEqual(result.parts.filter(p => p.type !== 'potentiometer'),
      DEFAULT_PARTS.filter(p => p.type !== 'potentiometer'));
    assert.deepEqual(layoutIssues(result.parts, settings), []);
  }
});

test('presets avoid PCB obstructions when possible and provide an editable layout otherwise', () => {
  const canPlace = part => part.v > -27;
  const adjusted = applyKnobPreset(4, [], DEFAULT_SETTINGS, canPlace);
  assert.ok(adjusted.parts.every(canPlace));
  assert.ok(adjusted.firstRow > 29);
  const blocked = applyKnobPreset(1, DEFAULT_PARTS, DEFAULT_SETTINGS, () => false);
  assert.equal(blocked.needsAdjustment, true);
  assert.equal(blocked.parts.filter(part => part.type === 'potentiometer').length, 1);
  assert.deepEqual(layoutIssues(blocked.parts, DEFAULT_SETTINGS), []);
});

test('switching from four solder pots to five keeps the current layout until a fitting alternative is selected', () => {
  const preset = getPreset('1590B');
  const fits = makeHardwarePlacementCheck(DEFAULT_PARTS, [], preset, DEFAULT_SETTINGS, {});
  const four = applyKnobPreset(4, DEFAULT_PARTS, DEFAULT_SETTINGS, fits, 'potSolder');
  const five = knobPresetOptions(5, four.parts, DEFAULT_SETTINGS, fits, 'potSolder');
  assert.equal(five.needsAdjustment, true);
  assert.equal(five.parts, four.parts);
  assert.deepEqual(five.mini.rows, [3, 2]);
  assert.deepEqual(layoutIssues(five.mini.parts, DEFAULT_SETTINGS), []);
  assert.deepEqual(checkHardwareCollisions(five.mini.parts, [], preset, DEFAULT_SETTINGS, {}), []);
});
