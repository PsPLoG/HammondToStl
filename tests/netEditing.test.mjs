import { distribute } from '../src/layout.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { moveSelection, netPoint, zoomAt } from '../src/netEditing.js';
import { FACES, DEFAULT_SETTINGS, getPreset } from '../src/presets.js';

test('zoom preserves the cursor anchor and stops at both limits', () => {
  const start = { x: 12, y: -10, scale: 2 };
  for (const factor of [.001, .65, 1.25, 100]) {
    const next = zoomAt(start, factor, 30, 12);
    assert.equal(next.scale, Math.min(8, Math.max(.5, 2*factor)));
    assert.ok(Math.abs(next.x + 9*next.scale - 30) < 1e-8);
    assert.ok(Math.abs(next.y + 11*next.scale - 12) < 1e-8);
  }
});

for (const mountingPanel of ['top','lid']) {
  test('group moves consistently across rotated faces on ' + mountingPanel, () => {
    const settings = { ...DEFAULT_SETTINGS, mountingPanel };
    const parts = FACES.map(({id}) => ({ id, face:id, type:'led', keepout:9, u:0, v:0 }));
    const point = p => netPoint(p,getPreset(settings),mountingPanel);
    const moved = moveSelection(parts, parts.map(p=>p.id), settings, 2, -3);
    moved.forEach((p,i) => {
      const [x,y] = point(parts[i]);
      assert.deepEqual(point(p), [x+2,y-3]);
    });
  });
}
test('one edge stops the entire group without moving unselected parts', () => {
  const a = { id:'a', face:'top', type:'led', keepout:9, u:22, v:0 };
  const b = { ...a, id:'b', u:0 };
  const c = { ...a, id:'c', u:-12 };
  const moved = moveSelection([a,b,c], ['a','b'], DEFAULT_SETTINGS, 10, -3);
  assert.equal(moved[0].u - moved[1].u, 22);
  assert.ok(moved[1].u < 1);
  assert.equal(moved[1].v,-3);
  assert.equal(moved[2],c);
});

test('distribution only changes the selected parts on a face', () => {
  const a = { id:'a', face:'top', type:'led', hole:5, keepout:9, u:5, v:0 };
  const b = { ...a, id:'b', u:20 };
  const c = { ...a, id:'c', u:-4, v:30 };
  const result = distribute([a,b,c], 'top', 'u', DEFAULT_SETTINGS, () => true, ['a','b']);
  assert.equal(result.error, undefined);
  assert.equal(result.parts[2], c);
  assert.equal(result.parts[0].u, -result.parts[1].u);
});
