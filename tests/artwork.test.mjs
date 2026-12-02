import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { strFromU8, unzipSync } from 'fflate';
import { imageMask, sanitizeArtwork } from '../src/artwork.js';
import { buildArtwork, buildLid, buildShell, create3MFArchive } from '../src/geometry.js';
import { DEFAULT_SETTINGS, ENCLOSURES } from '../src/presets.js';

const preset = ENCLOSURES['1590B'];

test('the image mask crops transparent margins and keeps opaque dark graphics', () => {
  const transparent = [0, 0, 0, 0];
  const white = [255, 255, 255, 255];
  const dark = [80, 30, 140, 255];
  const pixels = (width, colors) => ({
    width, height: colors.length / width, data: new Uint8ClampedArray(colors.flat()),
  });
  assert.deepEqual(imageMask(pixels(3, [transparent, white, transparent, transparent, dark, dark])), ['10', '11']);
  assert.deepEqual(imageMask(pixels(3, [white, white, white, white, dark, white])), ['1']);
  assert.deepEqual(imageMask(pixels(2, [white, white])), []);
  assert.equal(sanitizeArtwork({ rows: ['110', '1'] }, preset), null);
});

test('3MF artwork is a separate material-bearing component, with no relief across a drilled hole', async () => {
  const artwork = sanitizeArtwork({ rows: ['1'], width: 20, relief: 0.8, color: '#6633ee' }, preset);
  const parts = [{ face: 'top', hole: 6, u: 0, v: 0 }];
  const body = await buildShell(preset, DEFAULT_SETTINGS, parts);
  const lid = await buildLid(preset, DEFAULT_SETTINGS);
  const relief = await buildArtwork(preset, parts, artwork);
  assert.equal(await buildArtwork(preset, parts, { ...artwork, width: 2 }), null);
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(relief.geometry, material);
  const down = new THREE.Vector3(0, -1, 0);
  try {
    relief.geometry.computeBoundingBox();
    assert.ok(Math.abs(relief.geometry.boundingBox.min.y - preset.h) < 1e-5);
    assert.ok(Math.abs(relief.geometry.boundingBox.max.y - (preset.h + artwork.relief)) < 1e-5);
    assert.equal(new THREE.Raycaster(new THREE.Vector3(0, 32, 0), down).intersectObject(mesh).length, 0);
    assert.ok(new THREE.Raycaster(new THREE.Vector3(6, 32, 0), down).intersectObject(mesh).length >= 2);
    const model = strFromU8(unzipSync(create3MFArchive(body, lid, relief, artwork.color))['3D/3dmodel.model']);
    assert.match(model, /<base name="Artwork" displaycolor="#6633eeFF"\/>/);
    assert.match(model, /<object id="4" type="model" name="Artwork" pid="1" pindex="2">/);
    assert.match(model, /<components><component objectid="2"\/><component objectid="4"\/><\/components>/);
    assert.match(model, /<build><item objectid="5"\/><item objectid="3"\/><\/build>/);
  } finally {
    material.dispose();
    [body, lid, relief].forEach(mesh => mesh.geometry.dispose());
  }
});
