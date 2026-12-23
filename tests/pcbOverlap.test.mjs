import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildPCBOverlap } from '../src/geometry.js';
import { DEFAULT_SETTINGS as settings, getPreset } from '../src/presets.js';
import { getFastenerLayout } from '../src/fasteners.js';
import { makePCB } from '../src/pcb.js';
import { pcbObstacles, checkHardwareCollisions } from '../src/hardwareCollisions.js';

const preset = getPreset(settings);
const board = { ...makePCB(preset, settings), width: 10, length: 10, bottomY: 5 };
const preview = (boards, obstacles = [], checkCase = false) =>
  buildPCBOverlap({ preset, settings, boards, parts: [], obstacles, checkCase });

test('only the intersection of two PCB volumes is highlighted, not clearance or contact', async () => {
  for (const x of [10, 10.4]) assert.equal((await preview([board, { ...board, x }])).length, 0);
  const points = await preview([board, { ...board, x: 8, bottomY: 6 }]);
  const box = new THREE.Box3().setFromArray(points);
  assert.equal(box.min.x, 3);
  assert.equal(box.max.x, 5);
  assert.equal(box.min.y, 6);
  assert.ok(Math.abs(box.max.y - 6.6) < 1e-5);
});

test('case intersections follow actual posts, excluding the empty gap and bore', async () => {
  const [x,z] = getFastenerLayout(preset, settings).centers[3];
  const near = { ...board, x: x - 8.4, z: z - 5 };
  assert.equal((await preview([near], [], true)).length, 0);
  const points = await preview([{ ...near, x: x - 7 }], [], true);
  assert.ok(points.length > 0);
  for (let i = 0; i < points.length; i += 3) {
    assert.ok(points[i] >= x - 3.01 && points[i] <= x - 1.99);
    assert.ok(points[i+2] >= z - 2.36 && points[i+2] <= z + .01);
  }
});

test('open CAD faces are clipped to the PCB and disjoint triangles leave no red material', async () => {
  const triangle = vertices => ({ vertices: new Float32Array(vertices) });
  const points = await preview([board], [triangle([-10,6,0, 10,6,0, 0,6,10])]);
  assert.ok(points.length);
  assert.ok(new THREE.Box3(new THREE.Vector3(-5,5,-5), new THREE.Vector3(5,6.6,5))
    .containsBox(new THREE.Box3().setFromArray(points)));
  assert.equal((await preview([board], [triangle([4,6,10, 10,6,4, 10,6,10])])).length, 0);
});

test('closed CAD and measured bounds include only the volume inside the PCB', async () => {
  const geometry = new THREE.BoxGeometry(20, 20, 20);
  const points = await preview([board], [{ vertices: geometry.attributes.position.array, indices: geometry.index.array }]);
  assert.ok(points.length);
  assert.equal(new THREE.Box3().setFromArray(points).max.x, 5);
  geometry.dispose();
  const parts = [{ id: 'toggle', type: 'toggle', face: 'top', u: 5, v: 0, insideDepth: 20 }];
  const issues = checkHardwareCollisions(parts, [board], preset, settings, {});
  const bounds = pcbObstacles(parts, preset, settings, {}, issues);
  const clipped = new THREE.Box3().setFromArray(await preview([board], bounds));
  assert.equal(clipped.min.x, 2.5);
  assert.equal(clipped.max.x, 5);
});

test('random board highlights only populated regions above the substrate', async () => {
  const populated = { ...board, kind: 'random', seed: 16 };
  const points = await preview([populated], [{ min: [-5, 6.7, -5], max: [5, 12, 5] }]);
  assert.ok(points.length);
  const bounds = new THREE.Box3().setFromArray(points);
  assert.ok(bounds.min.x >= -4.201 && bounds.max.x <= 4.201);
  assert.ok(bounds.min.z >= -4.201 && bounds.max.z <= 4.201);
  assert.equal((await preview([populated], [{ min: [-5, 6.7, -5], max: [-4.5, 12, 5] }])).length, 0);
});
