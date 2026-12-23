import { randomComponents, tallest } from '../src/pcbComponents.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ENCLOSURES, DEFAULT_SETTINGS } from '../src/presets.js';
import { getFastenerLayout } from '../src/fasteners.js';
import { pcbVolumes, pcbSpan, makePCB, movePCB, sanitizePCB, checkPCBLayout } from '../src/pcb.js';
const settings = {...DEFAULT_SETTINGS};
const preset = ENCLOSURES['1590B'];
const mounting = getFastenerLayout(preset,settings);

test('default PCB fits available interior and full-height fastener posts', () => {
  for (const p of Object.values(ENCLOSURES)) {
    const board=makePCB(p,settings,0,'a');
    assert.equal(checkPCBLayout([board],p,settings,getFastenerLayout(p,settings)).length,0,p.code);
  }
});
test('PCB drag stays within straight wall boundaries', () => {
  const moved=movePCB(makePCB(preset,settings,0,'a'),200,-200,preset,settings);
  assert.ok(moved.x + moved.width/2 <= preset.w/2-settings.wall-0.8+0.01);
  assert.ok(moved.z - moved.length/2 >= -preset.l/2+settings.wall+0.8-0.01);
});
test('PCB collision catches adjacent corner posts and excessive height', () => {
  const board=makePCB(preset,settings,0,'a');
  const post=mounting.centers[0];
  const nearPost={...board,width:8,length:8,x:post[0],z:post[1]};
  assert.ok(checkPCBLayout([nearPost],preset,settings,mounting).some(x=>x.error.includes('기둥')));
  const tooHigh={...board,bottomY:preset.h-1};
  assert.ok(checkPCBLayout([tooHigh],preset,settings,mounting).some(x=>x.error.includes('높이')));
});
test('PCB validation detects 3D board overlap but allows vertically spaced boards', () => {
  const a=makePCB(preset,settings,0,'a');
  const b={...a,id:'b',name:'PCB 2'};
  assert.ok(checkPCBLayout([a,b],preset,settings,mounting).some(x=>x.error.includes('겹칩니다')));
  assert.equal(checkPCBLayout([a,{...b,bottomY:10}],preset,settings,mounting).length,0);
});
test('invalid imported PCB values are clamped to printable ranges', () => {
  const p=sanitizePCB({id:'bad',name:'Test',width:999,length:-2,thickness:-1,bottomY:999,x:Infinity},preset,settings);
  assert.ok(Number.isFinite(p.x) && p.width < preset.w && p.length >= 8 && p.thickness >= .8 && p.bottomY <= preset.h);
});

test('PCB component and solder envelopes survive import and affect stacking', () => {
  const a = makePCB(preset, settings);
  const b = { ...a, id: 'second', bottomY: 10 };
  const populated = sanitizePCB({ ...a, kind: 'pedal', componentHeight: 11, solderHeight: 1.5 }, preset, settings);
  assert.equal(populated.kind, 'pedal');
  assert.equal(checkPCBLayout([populated,b],preset,settings,mounting).length,1);
  assert.equal(checkPCBLayout([a,{...b,solderHeight:4}],preset,settings,mounting).length,1);
  assert.equal(checkPCBLayout([{...populated,bottomY:2}],preset,settings,mounting).length,1);
});

test('PCB clearance includes the inner corner of each wall reinforcement beyond the round post', () => {
  for (const closure of ['screw', 'magnet']) {
    const options = { ...settings, closure };
    const layout = getFastenerLayout(preset, options);
    for (const [x, z] of layout.centers) {
      const atGap = gap => {
        const inset = layout.radius * 0.78 + gap / Math.SQRT2;
        assert.ok(Math.SQRT2 * inset > layout.radius + 0.8);
        const board = { ...makePCB(preset, options), width: 8, length: 8,
          x: x - Math.sign(x) * (4 + inset), z: z - Math.sign(z) * (4 + inset) };
        return checkPCBLayout([board], preset, options, layout);
      };
      assert.ok(atGap(0.6).some(issue => issue.error.includes('보강부')));
      assert.deepEqual(atGap(0.8), []);
    }
  }
});

test('random PCB packages fit the board, do not overlap and reproduce after import', () => {
  for (const width of [8, 16, 40]) {
    for (let seed = 0; seed < 30; seed++) {
      const board = { ...makePCB(preset, settings), kind: 'random', seed, width, length: width };
      const parts = randomComponents(board);
      assert.ok(parts.length);
      assert.deepEqual(randomComponents(sanitizePCB(JSON.parse(JSON.stringify(board)), preset, settings)), parts);
      const peak = Math.max(...parts.map(p => p.height));
      assert.equal(pcbSpan(board).high, board.bottomY + board.thickness + peak);
      parts.forEach((p, i) => {
        assert.ok(Math.abs(p.x) + p.width/2 <= width/2 - .799);
        assert.ok(Math.abs(p.z) + p.length/2 <= width/2 - .799);
        for (const q of parts.slice(0, i)) {
          assert.ok(Math.abs(p.x-q.x) >= (p.width+q.width)/2+.799 ||
            Math.abs(p.z-q.z) >= (p.length+q.length)/2+.799);
        }
      });
    }
  }
});

test('random PCB height and stacking checks follow the tallest package footprint', () => {
  const a = { ...makePCB(preset, settings), kind: 'random', seed: 37, maxComponentHeight: 21 };
  const peak = tallest(randomComponents(a));
  const b = { ...a, id: 'b', kind: 'blank', x: peak.x, z: peak.z, width: 8, length: 8, bottomY: pcbSpan(a).high - 1 };
  const collides = board => checkPCBLayout([a,board],preset,settings,mounting).some(i => i.relatedId);
  assert.ok(collides(b));
  assert.ok(!collides({ ...b, x: -Math.sign(peak.x)*15, z: -Math.sign(peak.z)*25 }));
  assert.ok(checkPCBLayout([{ ...a, bottomY: preset.h - settings.wall - peak.height }], preset, settings, mounting)
    .some(issue => issue.error.includes('높이')));
});

test('PCB flip swaps component and solder clearance and persists on import', () => {
  const base = { ...makePCB(preset,settings), bottomY: 9, componentHeight: 8, solderHeight: 1 };
  const flipped = sanitizePCB({ ...base, flipped: true }, preset, settings);
  assert.deepEqual(pcbSpan(base), { low: 8, high: 18.6 });
  assert.deepEqual(pcbSpan(flipped), { low: 1, high: 11.6 });
  assert.ok(checkPCBLayout([flipped], preset, settings, mounting).some(i => i.error.includes('높이')));
  assert.equal(sanitizePCB({ ...base, flipped: undefined }, preset, settings).flipped, false);
  assert.deepEqual(pcbVolumes({ ...flipped, flipped: false }), pcbVolumes(base));
});

test('flipped random parts mirror Z around the board and extend below its substrate', () => {
  const base = { ...makePCB(preset,settings), kind:'random', seed:17, bottomY:20, z:7, solderHeight:1 };
  const flipped = { ...base, flipped:true };
  const [substrate, ...parts] = pcbVolumes(flipped);
  assert.equal(substrate.low, base.bottomY);
  assert.equal(substrate.high, base.bottomY + base.thickness + 1);
  randomComponents(base).forEach((p,i) => {
    assert.equal(parts[i].z, base.z - p.z);
    assert.equal(parts[i].x, base.x + p.x);
    assert.equal(parts[i].high, base.bottomY);
    assert.equal(parts[i].low, base.bottomY - p.height);
  });
  assert.equal(pcbSpan(flipped).low, Math.min(...parts.map(p=>p.low)));
});

test('random PCB height cap defaults to 12 mm and keeps the layout when edited', () => {
  const board = { ...makePCB(preset, settings), kind: 'random', seed: 17 };
  const original = randomComponents(board);
  assert.equal(tallest(original).height, 12);
  const legacy = sanitizePCB({ ...board, maxComponentHeight: undefined }, preset, settings);
  assert.equal(legacy.maxComponentHeight, 12);
  const capped = sanitizePCB({ ...board, maxComponentHeight: 8.5 }, preset, settings);
  assert.deepEqual(randomComponents(capped), original.map(p => ({ ...p, height: Math.min(8.5, p.height) })));
  assert.equal(pcbSpan(capped).high, board.bottomY + board.thickness + 8.5);
  assert.equal(pcbSpan({ ...capped, flipped: true }).low, board.bottomY - 8.5);
  assert.equal(Math.max(...pcbVolumes(capped).map(v => v.high)), pcbSpan(capped).high);
});
