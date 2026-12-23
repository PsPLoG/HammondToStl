import * as THREE from 'three';
import { pcbVolumes } from './pcb.js';

// Some CAD imports are open surfaces. Clip those triangles directly instead
// of treating empty space in the bounding box as material.
function clipSurface(vertices, indices, box, output) {
  for (let i = 0; i < indices.length; i += 3) {
    let polygon = [0, 1, 2].map(j => new THREE.Vector3().fromArray(vertices, indices[i + j] * 3));
    for (const axis of ['x', 'y', 'z']) {
      for (const side of ['min', 'max']) {
        if (!polygon.length) break;
        const bound = box[side][axis];
        const inside = p => side === 'min' ? p[axis] > bound : p[axis] < bound;
        const clipped = [];
        let a = polygon.at(-1);
        for (const b of polygon) {
          if (inside(a) !== inside(b)) clipped.push(a.clone().lerp(b, (bound - a[axis]) / (b[axis] - a[axis])));
          if (inside(b)) clipped.push(b);
          a = b;
        }
        polygon = clipped;
      }
    }
    for (let j = 2; j < polygon.length; j++) {
      for (const point of [polygon[0], polygon[j - 1], polygon[j]]) point.toArray(output, output.length);
    }
  }
}

export function intersectionVertices({ Manifold, Mesh, keep }, boards, solids, obstacles) {
  const output = [];
  const cube = box => keep(keep(Manifold.cube(box.getSize(new THREE.Vector3()).toArray()))
    .translate(box.min.toArray()));
  const volumes = boards.flatMap((board, owner) => pcbVolumes(board).map(v => ({ ...v, owner })));
  const boxes = volumes.map(board => {
    const { low, high } = board;
    return new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(board.x, (low + high) / 2, board.z),
      new THREE.Vector3(board.width, high - low, board.length));
  });
  const blocks = boxes.map(cube);
  const intersect = (a, b) => {
    const result = keep(Manifold.intersection(a, b));
    if (result.isEmpty() || result.volume() <= 1e-7) return;
    const { triVerts, vertProperties } = result.getMesh();
    for (const i of triVerts) output.push(vertProperties[i*3], vertProperties[i*3+1], vertProperties[i*3+2]);
  };
  blocks.forEach((block, i) => {
    for (const solid of solids) intersect(block, solid);
    for (let j = 0; j < i; j++) {
      if (volumes[i].owner !== volumes[j].owner && boxes[i].intersectsBox(boxes[j])) intersect(block, blocks[j]);
    }
  });
  for (const { vertices, indices, min, max } of obstacles) {
    const bounds = vertices ? new THREE.Box3().setFromArray(vertices) :
      new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max));
    const hits = boxes.flatMap((box, i) => box.intersectsBox(bounds) ? [i] : []);
    if (!hits.length) continue;
    if (!vertices) {
      const solid = cube(bounds);
      for (const i of hits) intersect(blocks[i], solid);
      continue;
    }
    const triVerts = indices ? new Uint32Array(indices) : Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i);
    let solid;
    try {
      const mesh = new Mesh({ numProp: 3, vertProperties: vertices, triVerts });
      mesh.merge();
      solid = keep(Manifold.ofMesh(mesh));
    } catch {
      // Non-manifold triangle soups are common in STEP and OBJ files.
    }
    for (const i of hits) {
      if (solid?.status() === 'NoError' && solid.volume() > 0) intersect(blocks[i], solid);
      else clipSurface(vertices, triVerts, boxes[i], output);
    }
  }
  return new Float32Array(output);
}
