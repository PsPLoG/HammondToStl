import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, getPreset } from '../src/presets.js';
import { faceSize, safePosition } from '../src/layout.js';
import { buildShell, buildLid } from '../src/geometry.js';
import { getFastenerLayout } from '../src/fasteners.js';

const settings = { ...DEFAULT_SETTINGS, enclosure:'custom', custom:{ w:82.4, l:135, h:42, radius:8 } };
test('custom case dimensions survive JSON and reach face layout and clearances', () => {
  const preset = getPreset(JSON.parse(JSON.stringify(settings)));
  assert.equal(preset.assembledH,45.2);
  assert.deepEqual(faceSize(settings,'top'), {width:82.4,height:135,radius:8});
  assert.deepEqual(faceSize(settings,'left'), {width:135,height:42,radius:2});
  assert.equal(faceSize(settings,'front').width,82.4);
  const part = { type:'led', hole:5, keepout:8, face:'top', u:100, v:100 };
  assert.ok(safePosition(part,settings).u > safePosition(part,DEFAULT_SETTINGS).u);
  assert.equal(getPreset('1590B').w,60.5);
});
for (const closure of ['screw','magnet']) {
  test('custom shell and lid exterior match for ' + closure, async () => {
    const config = { ...settings, closure };
    const preset = getPreset(config);
    assert.ok(getFastenerLayout(preset,config).outerSkin >= 1.199);
    for (const build of [buildShell,buildLid]) {
      const {geometry} = await build(preset,config);
      geometry.computeBoundingBox();
      const {min,max} = geometry.boundingBox;
      assert.ok(Math.abs(max.x-min.x-preset.w)<1e-4);
      assert.ok(Math.abs(max.z-min.z-preset.l)<1e-4);
      assert.ok(Math.abs(build === buildShell ? max.y-preset.h : min.y+config.lidThickness)<1e-4);
      geometry.dispose();
    }
  });
}

test('small custom shell accommodates large corner radii', async () => {
  for (const radius of [1, 12]) {
    const config = { ...settings, custom:{w:36,l:36,h:15,radius}, wall:5 };
    const shell = await buildShell(getPreset(config), config);
    assert.ok(shell.geometry.index.count > 0);
    shell.geometry.dispose();
  }
});
