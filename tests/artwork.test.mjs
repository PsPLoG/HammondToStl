import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { strFromU8, unzipSync } from 'fflate';
import { artworkContours, artworkImportOptions, sanitizeArtwork } from '../src/artwork.js';
import { traceImageOutline } from '../src/artworkOutline.js';
import { restoreInterior, traceColorArtwork } from '../src/artworkPalette.js';
import { buildArtwork, buildLid, buildShell, create3MFArchive } from '../src/geometry.js';
import { DEFAULT_SETTINGS, ENCLOSURES } from '../src/presets.js';

const preset = ENCLOSURES['1590B'];

test('outline smoothing reduces stair steps and keeps sharp artwork corners', () => {
  const artwork = sanitizeArtwork({
    outline: [[0, 20, 16, 24, 32, 20, 48, 24, 64, 20, 80, 24, 96, 20, 96, 96, 0, 96]],
    maskWidth: 96, maskHeight: 96, width: 9.6,
  }, preset);
  const [original] = artworkContours(artwork);
  const [smoothed] = artworkContours(artwork, true);
  assert.deepEqual(smoothed.slice(7), original.slice(7));
  assert.ok(Math.abs(smoothed[2][1] - smoothed[3][1]) < Math.abs(original[2][1] - original[3][1]));
});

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
  const { mesh: relief } = await buildArtwork(preset, [], artwork);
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
  const { mesh: relief } = await buildArtwork(preset, parts, artwork);
  assert.equal((await buildArtwork(preset, parts, { ...artwork, width: 2 })).clipped, true);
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

test('four traced colors survive project reload, share edges and export as separate 3MF parts', async () => {
  const palette = ['#ec2020', '#18a040', '#1c41e0', '#fbe32a'];
  const width = 12, height = 12;
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const color = palette[(y >= 6 ? 2 : 0) + (x >= 6 ? 1 : 0)];
      data.set([1, 3, 5].map(i => Number.parseInt(color.slice(i, i + 2), 16)), (y * width + x) * 4);
    }
  }
  const traced = traceColorArtwork({ data, width, height });
  assert.deepEqual(new Set(traced.colors), new Set(palette));
  assert.deepEqual([traced.maskWidth, traced.maskHeight], [10, 10]);
  assert.equal(sanitizeArtwork({ ...traced, colors: palette.slice(0, 3) }, preset), null);
  const artwork = sanitizeArtwork(JSON.parse(JSON.stringify({ ...traced, width: 20, resolution: 192 })), preset);
  assert.equal(artwork.resolution, 192);
  const parts = [{ face: 'top', hole: 6, u: 0, v: 0 }];
  const { layers } = await buildArtwork(preset, parts, artwork, { preview: true });
  const body = await buildShell(preset, DEFAULT_SETTINGS, parts);
  const lid = await buildLid(preset, DEFAULT_SETTINGS);
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  try {
    assert.deepEqual(layers.map(layer => layer.colorIndex), [0, 1, 2, 3]);
    layers.forEach(({ mesh, path, colorIndex }) => {
      const index = palette.indexOf(artwork.colors[colorIndex]);
      assert.ok(path);
      const target = new THREE.Mesh(mesh.geometry, material);
      const hit = (x, z) => new THREE.Raycaster(new THREE.Vector3(x, 32, z), new THREE.Vector3(0, -1, 0))
        .intersectObject(target).length > 0;
      assert.equal(hit(0, 0), false);
      assert.equal(hit(-5, -5), index === 0);
      assert.equal(hit(5, -5), index === 1);
      assert.equal(hit(-5, 5), index === 2);
      assert.equal(hit(5, 5), index === 3);
      mesh.geometry.computeBoundingBox();
      assert.equal(index % 2 ? mesh.geometry.boundingBox.min.x : mesh.geometry.boundingBox.max.x, 0);
    });
    const relief = layers.map(layer => ({ ...layer, color: artwork.colors[layer.colorIndex] }));
    const model = strFromU8(unzipSync(create3MFArchive(body, lid, relief))['3D/3dmodel.model']);
    artwork.colors.forEach((color, index) => {
      assert.ok(model.includes(`<base name="Artwork ${index + 1}" displaycolor="${color}FF"/>`));
      assert.ok(model.includes(`<object id="${index + 4}" type="model" name="Artwork ${index + 1}" pid="1" pindex="${index + 2}">`));
      assert.ok(model.includes(`<component objectid="${index + 4}"/>`));
    });
    assert.ok(model.includes('<build><item objectid="8"/><item objectid="3"/></build>'));
  } finally {
    material.dispose();
    [body, lid, ...layers.map(layer => layer.mesh)].forEach(mesh => mesh.geometry.dispose());
  }
});

test('selectable color quantizers produce distinct palettes and restore the selected method', () => {
  const shades = [[12, 37], [42, 13], [72, 45], [115, 8], [147, 4], [176, 16], [214, 23], [236, 15]];
  const pixels = shades.flatMap(([shade, count]) => Array.from({ length: count }, () => [shade, shade, shade, 255]));
  const image = { width: pixels.length, height: 1, data: new Uint8ClampedArray(pixels.flat()) };
  const expected = {
    dominant: ['#484848', '#d6d6d6', '#0c0c0c', '#b0b0b0'],
    medianCut: ['#2d2d2d', '#9a9a9a', '#d6d6d6', '#ececec'],
    kMeans: ['#474747', '#dfdfdf', '#0c0c0c', '#aaaaaa'],
  };
  for (const [paletteMethod, colors] of Object.entries(expected)) {
    const traced = traceColorArtwork(image, paletteMethod);
    assert.deepEqual(traced.colors, colors);
    assert.equal(traced.layers.length, colors.length);
    const artwork = sanitizeArtwork(JSON.parse(JSON.stringify({ ...traced, paletteMethod })), preset);
    assert.equal(artworkImportOptions(artwork).paletteMethod, paletteMethod);
  }
  assert.deepEqual(traceColorArtwork(image, 'invalid').colors, expected.dominant);
  assert.equal(artworkImportOptions(sanitizeArtwork(traceColorArtwork(image), preset)).paletteMethod, 'dominant');
});

test('nozzle analysis marks a 0.3 mm stroke and can remove it from exported artwork', async () => {
  const artwork = sanitizeArtwork({
    outline: [
      [100, 50, 1900, 50, 1900, 150, 100, 150],
      [100, 230, 1900, 230, 1900, 260, 100, 260],
    ],
    maskWidth: 2000,
    maskHeight: 400,
    width: 20,
    nozzle: 0.4,
  }, preset);
  const warning = await buildArtwork(preset, [], artwork, { preview: true });
  const filtered = await buildArtwork(preset, [], { ...artwork, thinMode: 'hide' });
  const fineNozzle = await buildArtwork(preset, [], { ...artwork, nozzle: 0.2, thinMode: 'hide' });
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const hit = (mesh, z) => new THREE.Raycaster(new THREE.Vector3(0, 32, z), new THREE.Vector3(0, -1, 0))
    .intersectObject(new THREE.Mesh(mesh.geometry, material)).length > 0;
  try {
    assert.equal(warning.hasThin, true);
    assert.ok(warning.thinPath);
    assert.equal(hit(warning.mesh, 0.45), true);
    assert.equal(hit(filtered.mesh, 0.45), false);
    assert.equal(hit(filtered.mesh, -1), true);
    assert.equal(hit(fineNozzle.mesh, 0.45), true);
    const onlyThin = { ...artwork, outline: [artwork.outline[1]], thinMode: 'hide' };
    const result = await buildArtwork(preset, [], onlyThin, { preview: true });
    assert.equal(result.mesh, null);
    assert.equal(result.removed, true);
    assert.equal(result.thinPath, '');
  } finally {
    material.dispose();
    [warning.mesh, filtered.mesh, fineNozzle.mesh].forEach(mesh => mesh.geometry.dispose());
  }
});

test('auto-thicken preserves the stroke, clears drilled holes, and uses the same geometry in 3MF', async () => {
  const source = {
    outline: [[0, 0, 2000, 0, 2000, 30, 0, 30]],
    maskWidth: 2000, maskHeight: 30, width: 20, nozzle: 0.4,
  };
  assert.equal(sanitizeArtwork({ ...source, hideThin: true }, preset).thinMode, 'hide');
  const artwork = sanitizeArtwork({ ...source, thinMode: 'thicken' }, preset);
  const parts = [{ face: 'top', hole: 6, u: 0, v: 0 }];
  const drawing = await buildArtwork(preset, parts, artwork, { preview: true });
  const exported = await buildArtwork(preset, parts, artwork);
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const object = new THREE.Mesh(drawing.mesh.geometry, material);
  const atY = preset.h + artwork.relief / 2;
  try {
    assert.equal(drawing.thickened, true);
    assert.ok(drawing.path);
    const intersections = x => new THREE.Raycaster(new THREE.Vector3(x, atY, -2), new THREE.Vector3(0, 0, 1))
      .intersectObject(object).map(hit => hit.point.z);
    const positions = intersections(6);
    assert.equal(positions.length, 2);
    assert.ok(positions[1] - positions[0] >= artwork.nozzle);
    assert.deepEqual(intersections(3.3), [], 'growth must respect the drill clearance');
    assert.deepEqual(drawing.mesh.geometry.attributes.position.array, exported.mesh.geometry.attributes.position.array);
    assert.deepEqual(drawing.mesh.geometry.index.array, exported.mesh.geometry.index.array);
  } finally {
    material.dispose();
    [drawing.mesh, exported.mesh].forEach(mesh => mesh.geometry.dispose());
  }
});

test('auto-thicken keeps close parallel strokes and the channel in a connected stroke open', async () => {
  const line = (top, bottom) => [0, top, 2000, top, 2000, bottom, 0, bottom];
  const parallel = [line(100, 130), line(150, 180), line(280, 310)];
  const connected = [[0, 100, 2000, 100, 2000, 180, 0, 180, 0, 150, 1970, 150, 1970, 130, 0, 130]];
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const at = (mesh, x, z) => new THREE.Raycaster(new THREE.Vector3(x, 32, z), new THREE.Vector3(0, -1, 0))
    .intersectObject(new THREE.Mesh(mesh.geometry, material)).length;
  try {
    for (const outline of [parallel, connected]) {
      const artwork = sanitizeArtwork({ outline, maskWidth: 2000, maskHeight: 400, width: 20, nozzle: 0.4, thinMode: 'thicken' }, preset);
      const graphic = await buildArtwork(preset, [], artwork, { preview: true });
      try {
        assert.equal(graphic.thickened, true);
        for (const x of [-9.5, 0, 9]) {
          assert.equal(at(graphic.mesh, x, -0.6), 0, 'gap between the two strokes filled in');
          assert.ok(at(graphic.mesh, x, -0.85) >= 2, 'first original stroke lost');
          assert.ok(at(graphic.mesh, x, -0.35) >= 2, 'second original stroke lost');
        }
        if (outline === parallel) {
          assert.ok(at(graphic.mesh, 0, 0.77) >= 2, 'isolated stroke should still grow');
        } else {
          assert.ok(at(graphic.mesh, 9.9, -0.6) >= 2, 'the original U-shaped connection should remain');
        }
      } finally {
        graphic.mesh.geometry.dispose();
      }
    }
  } finally {
    material.dispose();
  }
});

test('vector artwork preserves SVG fill rules and unions overlapping painted paths', async () => {
  const rectangle = (l, t, r, b) => [l, t, r, t, r, b, l, b];
  const source = {
    outline: [rectangle(0, 0, 10000, 10000), rectangle(2000, 2000, 8000, 8000),
      rectangle(4500, 4500, 10500, 5500)],
    maskWidth: 10500,
    maskHeight: 10000,
    width: 21,
    vectorGroups: [{ count: 2, evenOdd: true }, { count: 1, evenOdd: false }],
  };
  assert.equal(sanitizeArtwork({ ...source, vectorGroups: [{ count: 4, evenOdd: false }] }, preset), null);
  const artwork = sanitizeArtwork(source, preset);
  const { mesh } = await buildArtwork(preset, [], artwork);
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const object = new THREE.Mesh(mesh.geometry, material);
  const filled = (x, z) => new THREE.Raycaster(new THREE.Vector3(x, 32, z), new THREE.Vector3(0, -1, 0))
    .intersectObject(object).length > 0;
  try {
    assert.equal(filled(-3, 0), false, 'even-odd hole must be open');
    assert.equal(filled(0, 0), true, 'a separately painted path must fill part of the hole');
    assert.equal(filled(8, 0), true, 'overlap must stay filled');
    assert.equal(filled(8, 4), true, 'original outer path remains');
  } finally {
    material.dispose();
    mesh.geometry.dispose();
  }
});

test('auto-thicken eases into a taper without steps along the printed outline', async () => {
  const artwork = sanitizeArtwork({
    outline: [[0, 0, 2000, 25, 2000, 55, 0, 80]],
    maskWidth: 2000, maskHeight: 80, width: 20, nozzle: 0.4, thinMode: 'thicken',
  }, preset);
  const graphic = await buildArtwork(preset, [], artwork, { preview: true });
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(graphic.mesh.geometry, material);
  try {
    assert.equal(graphic.thickened, true);
    const edges = [];
    for (let i = 0; i < 300; i += 1) {
      const x = -7.983 + i * 0.06;
      const hits = new THREE.Raycaster(new THREE.Vector3(x, preset.h + 0.23, -1), new THREE.Vector3(0, 0, 1))
        .intersectObject(mesh);
      assert.ok(hits.length >= 2, 'stroke should remain continuous');
      edges.push([hits[0].point.z, hits[hits.length - 1].point.z]);
    }
    for (let i = 1; i < edges.length; i += 1) {
      for (const side of [0, 1]) {
        assert.ok(Math.abs(edges[i][side] - edges[i - 1][side]) < 0.01, 'width correction introduced an abrupt edge step');
      }
    }
    const [thickStart, thickEnd] = edges[0];
    const [thinStart, thinEnd] = edges[275];
    assert.ok(thickEnd - thickStart > 0.7, 'wide artwork should keep its shape');
    assert.ok(thinEnd - thinStart >= 0.4, 'the narrow part of the taper should fit the nozzle');
  } finally {
    graphic.mesh.geometry.dispose();
    material.dispose();
  }
});

test('lid relief stays outside the mounting face, clears its drill, and is grouped with the lid', async () => {
  const settings = { ...DEFAULT_SETTINGS, mountingPanel: 'lid', lidThickness: 4 };
  const artwork = sanitizeArtwork({ rows: ['1'], u: 4, v: -14, width: 20, relief: 0.8, color: '#6633ee' }, preset);
  const parts = [{ face: 'top', hole: 6, u: 4, v: -14 }];
  const body = await buildShell(preset, settings, parts);
  const lid = await buildLid(preset, settings, parts);
  const { mesh: relief } = await buildArtwork(preset, parts, artwork, { settings, preview: true });
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(relief.geometry, material);
  const cast = (x, z) => new THREE.Raycaster(new THREE.Vector3(x, -6, z), new THREE.Vector3(0, 1, 0)).intersectObject(mesh);
  try {
    relief.geometry.computeBoundingBox();
    assert.ok(Math.abs(relief.geometry.boundingBox.min.y + settings.lidThickness + artwork.relief) < 1e-5);
    assert.ok(Math.abs(relief.geometry.boundingBox.max.y + settings.lidThickness) < 1e-5);
    assert.equal(cast(4, 14).length, 0, 'lid drill remains clear of the relief');
    assert.ok(cast(10, 14).length >= 2, 'visible relief lies beside the lid drill');
    assert.equal(cast(10, -14).length, 0, 'relief keeps its direction when viewed from outside');
    const model = strFromU8(unzipSync(create3MFArchive(body, lid, relief, artwork.color, settings.mountingPanel))['3D/3dmodel.model']);
    assert.match(model, /<base name="Artwork" displaycolor="#6633eeFF"/);
    assert.match(model, /<components><component objectid="3"\/><component objectid="4"\/><\/components>/);
    assert.match(model, /<build><item objectid="2"\/><item objectid="5"\/><\/build>/);
  } finally {
    material.dispose();
    [body, lid, relief].forEach(object => object.geometry.dispose());
  }
});

function meshVolume({ geometry }) {
  const point = i => new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, geometry.index.getX(i));
  let sum = 0;
  for (let i = 0; i < geometry.index.count; i += 3) sum += point(i).dot(point(i + 1).cross(point(i + 2))) / 6;
  return sum;
}

for (const mountingPanel of ['top', 'lid']) {
  test('backlit artwork replaces the entire panel thickness on ' + mountingPanel, async () => {
    const settings = { ...DEFAULT_SETTINGS, mountingPanel, wall: 3, lidThickness: 4 };
    const lid = mountingPanel === 'lid';
    const thickness = lid ? settings.lidThickness : settings.wall;
    const artwork = sanitizeArtwork({ rows: ['1'], width: 10, backlit: true }, preset);
    const panel = await (lid ? buildLid : buildShell)(preset, settings);
    for (const preview of [true, false]) {
      const { panelMesh, layers } = await buildArtwork(preset, [], artwork, { settings, preview });
      assert.equal(layers[0].depth, thickness);
      assert.ok(Math.abs(meshVolume(layers[0].mesh) - 100 * thickness) < 0.01);
      assert.ok(Math.abs(meshVolume(panel) - meshVolume(panelMesh) - 100 * thickness) < 0.01);
      layers[0].mesh.geometry.dispose();
      panelMesh.geometry.dispose();
    }
    panel.geometry.dispose();
  });

  test('flush colors replace equal panel volume at independent depths on ' + mountingPanel, async () => {
    const settings = { ...DEFAULT_SETTINGS, mountingPanel };
    const artwork = sanitizeArtwork({
      maskWidth: 20, maskHeight: 10, width: 20, flush: true, depths: [0.4, 1],
      colors: ['#ffffff', '#000000'], layers: [
        { outline: [[0,0,10,0,10,10,0,10]] }, { outline: [[10,0,20,0,20,10,10,10]] },
      ],
    }, preset);
    const lid = mountingPanel === 'lid';
    const panel = await (lid ? buildLid : buildShell)(preset, settings);
    const { panelMesh, layers } = await buildArtwork(preset, [], artwork, { settings });
    assert.ok(Math.abs(meshVolume(panel) - meshVolume(panelMesh) - 140) < 0.01);
    for (const { mesh, colorIndex } of layers) {
      mesh.geometry.computeBoundingBox();
      const bounds = mesh.geometry.boundingBox;
      assert.ok(Math.abs(lid ? bounds.min.y + settings.lidThickness : bounds.max.y - preset.h) < 1e-5);
      assert.ok(Math.abs(bounds.max.y - bounds.min.y - artwork.depths[colorIndex]) < 1e-5);
    }
    const raised = await buildArtwork(preset, [], { ...artwork, flush: false }, { settings });
    assert.equal(raised.panelMesh, undefined);
    assert.ok(Math.abs(meshVolume(raised.layers[0].mesh) - 40) < 0.01);
    assert.ok(Math.abs(meshVolume(raised.layers[1].mesh) - 100) < 0.01);
  });
}

test('knob captions work alone and reserve their area over the image', async () => {
  const captions = [{ rows: ['1'], width: 2, u: 0, v: 0, color: '#ffffff', relief: 0.4 }];
  const options = { settings: DEFAULT_SETTINGS, preview: true };
  const alone = await buildArtwork(preset, [], { layers: [], captions }, options);
  assert.equal(alone.layers[0].captionColor, '#ffffff');
  assert.ok(alone.layers[0].path);
  const combined = await buildArtwork(preset, [], { rows: ['1'], width: 10, u: 0, v: 0, relief: 1, captions }, options);
  assert.ok(Math.abs(meshVolume(combined.layers[1].mesh) - 96) < 0.01);
});

for (const mountingPanel of ['top', 'lid']) {
  test('oversized artwork keeps its placement and clips to the panel on ' + mountingPanel, async () => {
    const settings = { ...DEFAULT_SETTINGS, mountingPanel };
    const width = preset.l * 3;
    const artwork = sanitizeArtwork({ rows: ['1'], width, u: width / 2 - 5, v: 10, flush: true }, preset);
    assert.deepEqual([artwork.width, artwork.u, artwork.v], [width, width / 2 - 5, 10]);
    for (const preview of [true, false]) {
      const { layers, panelMesh } = await buildArtwork(preset, [], artwork, { settings, preview });
      const { geometry } = layers[0].mesh;
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox;
      assert.ok(Math.abs(min.x + 5) < 1e-4);
      assert.ok(Math.abs(max.x - preset.w / 2) < 1e-4);
      assert.ok(Math.abs(min.z + preset.l / 2) < 1e-4);
      assert.ok(Math.abs(max.z - preset.l / 2) < 1e-4);
      assert.ok(meshVolume(panelMesh) > 0);
      geometry.dispose();
      panelMesh.geometry.dispose();
    }
    const outside = sanitizeArtwork({ ...artwork, u: 2000 }, preset);
    assert.equal(outside.u, 2000);
    assert.equal((await buildArtwork(preset, [], outside, { settings })).clipped, true);
  });
}

test('opaque white inside a colored outline survives while exterior white is removed', () => {
  const data = new Uint8ClampedArray(7 * 7 * 4).fill(255);
  for (let y = 1; y <= 5; y++) {
    for (let x = 1; x <= 5; x++) {
      if (x === 1 || x === 5 || y === 1 || y === 5) data.set([24,80,180,255], 4 * (7 * y + x));
    }
  }
  for (const method of ['dominant','medianCut','kMeans']) {
    const traced = traceColorArtwork({ data, width: 7, height: 7 }, method);
    assert.equal(traced.maskWidth, 5);
    assert.ok(traced.colors.includes('#ffffff'));
    assert.equal(restoreInterior(traced, 0), null);
  }
  data.set([255,255,255,255], 4 * 10);
  assert.deepEqual(traceColorArtwork({ data, width: 7, height: 7 }).colors, ['#1850b4']);
});

test('interior repair is reversible and keeps exterior transparency and drill holes', async () => {
  const data = new Uint8ClampedArray(5 * 5 * 4);
  for (let i = 0; i < 25; i++) {
    if (i !== 0 && i !== 12) data.set([30,80,180,255], 4 * i);
  }
  const raw = traceColorArtwork({ data, width: 5, height: 5 });
  const artwork = sanitizeArtwork({ ...raw, fillIndex: 0, width: 10, relief: 1 }, preset);
  const original = JSON.stringify(artwork);
  const restored = restoreInterior(artwork, artwork.fillIndex);
  assert.equal(restored.pixels, 1);
  assert.equal(JSON.stringify(artwork), original);
  const filled = { ...artwork, layers: restored.layers };
  const visible = await buildArtwork(preset, [], filled);
  assert.equal(visible.layers[0].volume, 96);
  const drilled = await buildArtwork(preset, [{face:'top', u:0, v:0, hole:2}], filled);
  assert.ok(Math.abs(drilled.layers[0].volume - (96 - Math.PI * 1.4 ** 2)) < 0.03);
  visible.layers[0].mesh.geometry.dispose();
  drilled.layers[0].mesh.geometry.dispose();
});

test('two artwork panels keep separate drill masks and 3MF assemblies', async () => {
  for (const mountingPanel of ['top','lid']) {
    const settings = { ...DEFAULT_SETTINGS, mountingPanel };
    const parts = [{ face:'top', u:0, v:0, hole:8 }];
    const artwork = sanitizeArtwork({ rows:['1'], width:20, u:0, v:0, relief:0.8, color:'#6633ee' });
    const shell = await buildShell(preset, settings, parts);
    const lid = await buildLid(preset, settings, parts);
    const layers = [];
    const material = new THREE.MeshBasicMaterial({ side:THREE.DoubleSide });
    try {
      for (const panel of ['top','lid']) {
        const { mesh } = await buildArtwork(preset, parts, artwork, { settings, imagePanel:panel });
        layers.push({ mesh, panel, color:artwork.color });
        const cast = new THREE.Raycaster(new THREE.Vector3(0,100,0),new THREE.Vector3(0,-1,0));
        assert.equal(cast.intersectObject(new THREE.Mesh(mesh.geometry,material)).length === 0, panel === mountingPanel);
      }
      const xml = strFromU8(unzipSync(create3MFArchive(shell,lid,layers))['3D/3dmodel.model']);
      assert.ok(xml.includes('<component objectid="2"/><component objectid="4"/>'));
      assert.ok(xml.includes('<component objectid="3"/><component objectid="5"/>'));
      assert.ok(xml.includes('<build><item objectid="6"/><item objectid="7"/></build>'));
    } finally {
      material.dispose();
      [shell,lid,...layers.map(layer => layer.mesh)].forEach(mesh => mesh.geometry.dispose());
    }
  }
});
