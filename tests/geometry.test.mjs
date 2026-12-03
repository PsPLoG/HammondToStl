import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { unzipSync } from 'fflate';
import { ENCLOSURES, DEFAULT_PARTS, DEFAULT_SETTINGS } from '../src/presets.js';
import { buildShell, buildLid, createSTLArchive } from '../src/geometry.js';
import { getFastenerLayout } from '../src/fasteners.js';
import { partWorld } from '../src/layout.js';

// A coordinate-only check cannot catch lost CSG unions. Shoot vertical rays
// through the corner area BETWEEN the cylindrical boss and its adjacent wall.
// With a true solid fill, the bottom-most face is at the lid plane (Y=0).
test('CSG output includes solid full-height joins in all four corners', async () => {
  const settings = { ...DEFAULT_SETTINGS, closure: 'screw' };
  for (const preset of [ENCLOSURES['1590A'], ENCLOSURES['1590B'], ENCLOSURES['125B'], ENCLOSURES['1590BB']]) {
    const mesh = await buildShell(preset, settings);
    mesh.material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const mounts = getFastenerLayout(preset, settings);
    try {
      const positions = mesh.geometry.attributes.position;
      assert.ok(positions.count > 100, preset.code + ' generated too few faces');
      for (const [x,z] of mounts.centers) {
        // Keep this probe well inside the solid corner web, not 0.09 mm
        // above its polygon boundary (the old ray was susceptible to
        // floating-point/tessellation changes between runner versions).
        // Distance from the screw-boss centre is > 3 mm so this still tests
        // the web fill rather than just the cylinder.
        const px = x + Math.sign(x) * 3.15;
        const pz = z - Math.sign(z) * 1.25;
        const ray = new THREE.Raycaster(
          new THREE.Vector3(px, preset.h + 3, pz),
          new THREE.Vector3(0,-1,0),
          0, preset.h + 5,
        );
        const intersections = ray.intersectObject(mesh, false);
        assert.ok(intersections.length >= 2, preset.code + ' has an open or missing filled corner at ' + px + ',' + pz + ' (corner ' + x + ',' + z + ', hits=' + intersections.length + '; heights=' + intersections.map(hit => hit.point.y.toFixed(3)).join(',') + ')');
        const lowest = Math.min(...intersections.map(hit => hit.point.y));
        assert.ok(lowest < 0.08, preset.code + ' corner at ' + px + ',' + pz +
          ' is not filled to Y=0 (lowest mesh crossing at ' + lowest + ')');
      }
    } finally {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
});

function readSTL(bytes) {
  return new STLLoader().parse(bytes.slice().buffer);
}

function checkClosedSTL(bytes, expectedComponents) {
  const geometry = readSTL(bytes);
  const { position } = geometry.attributes;
  const vertices = new Map();
  const edges = new Map();
  const parents = [];
  const root = id => {
    while (id !== parents[id]) id = parents[id];
    return id;
  };
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const triangle = new THREE.Triangle(a, b, c);
  const vertexId = vertex => {
    const key = vertex.toArray().join(',');
    if (!vertices.has(key)) {
      vertices.set(key, parents.length);
      parents.push(parents.length);
    }
    return vertices.get(key);
  };
  for (let i = 0; i < position.count; i += 3) {
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, i + 1);
    c.fromBufferAttribute(position, i + 2);
    assert.ok(triangle.getArea() > 0, 'STL contains a zero-area triangle');
    const ids = [vertexId(a), vertexId(b), vertexId(c)];
    for (let j = 0; j < 3; j += 1) {
      const from = ids[j], to = ids[(j + 1) % 3];
      const key = from < to ? from + ',' + to : to + ',' + from;
      const edge = edges.get(key) ?? { count: 0, winding: 0 };
      edge.count += 1;
      edge.winding += from < to ? 1 : -1;
      edges.set(key, edge);
      parents[root(from)] = root(to);
    }
  }
  for (const [key, edge] of edges) {
    assert.equal(edge.count, 2, 'open or overlapping STL edge ' + key);
    assert.equal(edge.winding, 0, 'inconsistent STL winding on edge ' + key);
  }
  assert.equal(new Set(parents.map((_, id) => root(id))).size, expectedComponents);
  geometry.computeBoundingBox();
  assert.ok(Math.abs(geometry.boundingBox.min.z) < 1e-5, 'STL must rest flat on Z=0');
  return geometry;
}

test('exported shells and lids are closed printable solids across presets and closure types', async () => {
  for (const preset of Object.values(ENCLOSURES)) {
    for (const closure of ['screw', 'magnet']) {
      const settings = { ...DEFAULT_SETTINGS, closure };
      const parts = preset.code === '1590B' ? DEFAULT_PARTS : [];
      const shell = await buildShell(preset, settings, parts);
      const lid = await buildLid(preset, settings);
      try {
        const files = unzipSync(createSTLArchive(shell, lid, closure, 'test', preset.h, settings.lidThickness));
        const body = checkClosedSTL(files['test_body.stl'], 1);
        const plate = checkClosedSTL(files['test_bottom_lid.stl'], 1);
        assert.ok(Math.abs(body.boundingBox.max.z - preset.h) < 1e-5);
        assert.ok(Math.abs(plate.boundingBox.max.z - (settings.lidThickness + 1.6)) < 1e-5);
        body.dispose();
        plate.dispose();
        if (closure === 'screw') checkClosedSTL(files['test_M3_printable_screw_x4_TEST.stl'], 4).dispose();
        else assert.equal(Object.keys(files).length, 2);
      } finally {
        shell.geometry.dispose();
        lid.geometry.dispose();
      }
    }
  }
});

test('1590B STL has clear panel holes and correctly drilled corner posts and lid', async () => {
  const preset = ENCLOSURES['1590B'];
  const settings = DEFAULT_SETTINGS;
  const parts = [...DEFAULT_PARTS, { face: 'front', u: 0, v: 0, hole: 6 }];
  const shell = await buildShell(preset, settings, parts);
  const lid = await buildLid(preset, settings);
  const files = unzipSync(createSTLArchive(shell, lid, settings.closure, 'test', preset.h, settings.lidThickness));
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const body = new THREE.Mesh(readSTL(files['test_body.stl']), material);
  const plate = new THREE.Mesh(readSTL(files['test_bottom_lid.stl']), material);
  const hits = (mesh, origin, direction, distance) =>
    new THREE.Raycaster(origin, direction, 0, distance).intersectObject(mesh, false);
  try {
    const toPrint = point => new THREE.Vector3(point.x, point.z, preset.h - point.y);
    for (const part of parts) {
      const { position, rotation } = partWorld(part, preset, settings.wall);
      const centre = toPrint(new THREE.Vector3(...position));
      const normal = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(...rotation));
      normal.applyAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
      const start = centre.clone().addScaledVector(normal, 3);
      assert.equal(hits(body, start, normal.negate(), 6).length, 0, 'blocked hole on ' + part.face);
    }
    const down = new THREE.Vector3(0, 0, -1);
    for (const [x, z] of getFastenerLayout(preset, settings).centers) {
      const bore = hits(body, new THREE.Vector3(x + 0.13, z + 0.17, preset.h + 1), down, 13);
      assert.ok(bore.length > 0, 'missing bore floor');
      assert.ok(bore.every(hit => Math.abs(hit.point.z - (preset.h - 8.4)) < 1e-5), 'incorrect bore depth or blocked entry');
      assert.equal(hits(plate, new THREE.Vector3(x, -z, 6), down, 7).length, 0, 'blocked lid hole');
    }
  } finally {
    [shell, lid, body, plate].forEach(mesh => mesh.geometry.dispose());
    material.dispose();
  }
});

test('lid mounting exports the planar drill in the lid and leaves the side drill on the body', async () => {
  const preset = ENCLOSURES['1590B'];
  const settings = { ...DEFAULT_SETTINGS, mountingPanel: 'lid' };
  const parts = [
    { face: 'top', u: 6, v: -18, hole: 8 },
    { face: 'front', u: 0, v: 0, hole: 6 },
  ];
  const shell = await buildShell(preset, settings, parts);
  const lid = await buildLid(preset, settings, parts);
  const files = unzipSync(createSTLArchive(shell, lid, settings.closure, 'test', preset.h, settings.lidThickness));
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const body = new THREE.Mesh(checkClosedSTL(files['test_body.stl'], 1), material);
  const plate = new THREE.Mesh(checkClosedSTL(files['test_bottom_lid.stl'], 1), material);
  const down = new THREE.Vector3(0, 0, -1);
  const hits = (mesh, x, y) => new THREE.Raycaster(new THREE.Vector3(x, y, 7), down, 0, 8).intersectObject(mesh);
  try {
    assert.ok(hits(body, 6, -18).length > 0, 'former roof hole is filled');
    assert.equal(hits(plate, 6, -18).length, 0, 'lid hole is through and faces the correct direction');
    assert.ok(hits(plate, 6, 18).length > 0, 'opposite point on lid is solid');
    const frontProbe = new THREE.Raycaster(new THREE.Vector3(0, preset.l / 2 + 1, preset.h / 2),
      new THREE.Vector3(0, -1, 0), 0, 5);
    assert.equal(frontProbe.intersectObject(body).length, 0, 'side hole stays on the body');
  } finally {
    [shell, lid, body, plate].forEach(mesh => mesh.geometry.dispose());
    material.dispose();
  }
});
