import test from 'node:test';
import assert from 'node:assert/strict';
import { ENCLOSURES } from '../src/presets.js';
import { faceScreenClearances, lidDatumHeight, lidDatumScreenY } from '../src/faceReference.js';
import { faceSize, partWorld } from '../src/layout.js';

test('the 2D edge guides use stored hole centres on each face', () => {
  const preset = ENCLOSURES['1590B'];
  for (const face of ['top', 'front', 'back', 'left', 'right']) {
    const part = { u: 8, v: 4, keepout: 10 };
    const dim = faceSize(preset, face);
    const { left, right, top, bottom } = faceScreenClearances(part, dim);
    assert.ok(Math.abs(left - right - 16) < 1e-8, face);
    assert.ok(Math.abs(top - bottom - 8) < 1e-8, face);
  }
});

test('side-panel hole height is measured from the bottom-plate mating plane', () => {
  for (const preset of Object.values(ENCLOSURES)) {
    for (const face of ['front', 'back', 'left', 'right']) {
      const part = { face, u: 4, v: 7 };
      const physicalY = partWorld(part, preset, 2.4).position[1];
      assert.equal(lidDatumHeight(part, preset), Math.round(physicalY * 10) / 10);
      assert.equal(lidDatumScreenY(face, preset), preset.h / 2);
      assert.equal(Math.round((lidDatumScreenY(face, preset) - part.v) * 10) / 10, lidDatumHeight(part, preset));
    }
  }
  const preset = ENCLOSURES['1590B'];
  assert.equal(lidDatumHeight({ face: 'top', u: 0, v: 0 }, preset), null);
  assert.equal(lidDatumScreenY('top', preset), null);
});
