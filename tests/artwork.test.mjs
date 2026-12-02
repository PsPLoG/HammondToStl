import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { strFromU8, unzipSync } from 'fflate';
import { sanitizeArtwork } from '../src/artwork.js';
import { traceImageOutline } from '../src/artworkOutline.js';
import { buildArtwork, buildLid, buildShell, create3MFArchive } from '../src/geometry.js';
import { DEFAULT_SETTINGS, ENCLOSURES } from '../src/presets.js';

const preset = ENCLOSURES['1590B'];

test('outlines retain thin strokes and holes while dropping opaque white backgrounds', async () => {
  const width = 768;
  const height = 240;
  const pixels = (sample, transparent) => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const filled = sample(x, y);
        const offset = (y * width + x) * 4;
        data.set(transparent ? [0, 0, 0, filled ? 255 : 0] :
          (filled ? [0, 0, 0, 255] : [255, 255, 255, 255]), offset);
      }
    }
    return { data, width, height };
  };
  // A 2-pixel sloped stroke nearly disappears at the former 96-pixel limit.
  const stroke = traceImageOutline(pixels((x, y) => Math.abs(y - 0.25 * x - 20) < 1.15, true));
  assert.equal(stroke.outline.length, 1);
  assert.ok(stroke.maskWidth > 11_500);
  const points = stroke.outline[0];
  assert.ok(points.some(value => value % 16 !== 0), 'contour needs subpixel edge positions');
  const outline = traceImageOutline(pixels((x, y) => {
    const r = Math.hypot(x - 384, y - 120);
    return r > 75 && r < 83;
  }, false));
  assert.equal(outline.outline.length, 2);
  assert.equal(traceImageOutline(pixels(() => false, false)), null);
  assert.equal(sanitizeArtwork({ rows: ['110', '1'] }, preset), null);
  const artwork = sanitizeArtwork({ ...outline, width: 20 }, preset);
  const relief = await buildArtwork(preset, [], artwork);
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(relief.geometry, material);
  const cast = x => new THREE.Raycaster(new THREE.Vector3(x, 32, 0), new THREE.Vector3(0, -1, 0)).intersectObject(mesh);
  try {
    assert.equal(cast(0).length, 0, 'traced inner contour should remain open');
    assert.ok(cast(9.5).length >= 2, 'thin ring should become solid artwork');
  } finally {
    relief.geometry.dispose();
    material.dispose();
  }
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
