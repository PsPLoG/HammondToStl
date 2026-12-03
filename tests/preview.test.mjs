import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { previewCameraPose } from '../src/previewTransforms.js';
import { ENCLOSURES, DEFAULT_SETTINGS } from '../src/presets.js';

test('the preview starts with the lid closed and the camera above the shell', () => {
  assert.equal(DEFAULT_SETTINGS.showLid, true);
  assert.equal(DEFAULT_SETTINGS.exploded, false);
  assert.equal(DEFAULT_SETTINGS.mountingPanel, 'top');
  const preset = ENCLOSURES['1590B'];
  assert.ok(previewCameraPose(preset).position[1] > preset.h);
});

test('the underside view looks at the same assembly from below with equal framing', () => {
  for (const preset of Object.values(ENCLOSURES)) {
    const normal = previewCameraPose(preset);
    const underside = previewCameraPose(preset, true);
    const target = new THREE.Vector3(...normal.target);
    const above = new THREE.Vector3(...normal.position).sub(target);
    const below = new THREE.Vector3(...underside.position).sub(target);
    assert.deepEqual(underside.target, normal.target);
    assert.ok(underside.position[1] < -DEFAULT_SETTINGS.lidThickness);
    assert.deepEqual(underside.up, [0, -1, 0]);
    assert.ok(below.distanceTo(new THREE.Vector3(above.x, -above.y, -above.z)) < 1e-8);
  }
});
