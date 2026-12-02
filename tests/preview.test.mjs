import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { previewAssemblyMatrix } from '../src/previewTransforms.js';
import { partWorld } from '../src/layout.js';
import { ENCLOSURES, DEFAULT_SETTINGS, FACES } from '../src/presets.js';

function scenePoint(height, flipped, y) {
  return new THREE.Vector3(0,y,0).applyMatrix4(previewAssemblyMatrix(height, flipped));
}

test('normal preview keeps lid below the enclosure', () => {
  const h=ENCLOSURES['1590B'].h;
  const bottomLidY=-DEFAULT_SETTINGS.lidThickness;
  assert.ok(Math.abs(scenePoint(h,false,0).y)<1e-8);
  assert.ok(Math.abs(scenePoint(h,false,h).y-h)<1e-8);
  assert.ok(scenePoint(h,false,bottomLidY).y<0);
});

test('every mounted part and its drill axis stay aligned in the flipped preview', () => {
  const preset = ENCLOSURES['1590B'];
  const wall = DEFAULT_SETTINGS.wall;
  const assembly = new THREE.Group();
  assembly.matrixAutoUpdate = false;
  const shell = new THREE.Group();
  assembly.add(shell);
  for (const { id: face } of FACES) {
    const part = { face, u: 11, v: 6 };
    const { position, rotation } = partWorld(part, preset, wall, wall / 2);
    const mount = new THREE.Group();
    mount.position.set(...position);
    mount.rotation.set(...rotation);
    assembly.add(mount);
    for (const flipped of [false, true]) {
      assembly.matrix.copy(previewAssemblyMatrix(preset.h, flipped));
      assembly.updateMatrixWorld(true);
      const hole = shell.localToWorld(new THREE.Vector3(...position));
      const axis = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(...rotation));
      const outside = shell.localToWorld(new THREE.Vector3(...position).add(axis));
      assert.ok(mount.getWorldPosition(new THREE.Vector3()).distanceTo(hole) < 1e-8, face);
      assert.ok(mount.localToWorld(new THREE.Vector3(0, 1, 0)).distanceTo(outside) < 1e-8, face);
    }
  }
});

test('flipped preview moves the bottom plate above the body and reverses its face', () => {
  for (const preset of Object.values(ENCLOSURES)) {
    const h=preset.h;
    assert.ok(Math.abs(scenePoint(h,true,0).y-h)<1e-8);
    assert.ok(Math.abs(scenePoint(h,true,h).y)<1e-8);
    assert.ok(scenePoint(h,true,-DEFAULT_SETTINGS.lidThickness).y>h);
    // The existing exploded lid uses a negative local Y offset.
    assert.ok(scenePoint(h,true,-14).y>h);
    const yDirection=scenePoint(h,true,1).sub(scenePoint(h,true,0));
    assert.ok(Math.abs(yDirection.y+1)<1e-8);
  }
});

test('the preview flip setting is disabled by default and does not change modeling dimensions', () => {
  assert.equal(DEFAULT_SETTINGS.flipPreview,false);
  const h=ENCLOSURES['1590B'].h;
  for(const mode of [false,true]){
    const distance=scenePoint(h,mode,h).distanceTo(scenePoint(h,mode,0));
    assert.ok(Math.abs(distance-h)<1e-8);
  }
});
