import { pcbSpan } from './pcb.js';
import * as THREE from 'three';
import { CAD_CATALOG, makeMountedCadPart } from './externalCad.js';
import { COMPONENTS } from './presets.js';
import { partMount, partWorld } from './layout.js';
import { makePartReference } from './partModels.js';

function pcbBounds(board) {
  const { low, high } = pcbSpan(board);
  return new THREE.Box3().setFromCenterAndSize(
    new THREE.Vector3(board.x, (low + high) / 2, board.z),
    new THREE.Vector3(board.width, high - low, board.length),
  );
}

function isAlphaPot(part) {
  return part.type === 'potentiometer' && (!part.hardwareVariant || part.hardwareVariant === 'alpha');
}

function mountedBounds(source, preset, settings, asset) {
  const { part, thickness } = partMount(source, settings);
  const model = asset ? makeMountedCadPart(part, preset, thickness, asset) : makePartReference(part, preset, thickness);
  if (!model) {
    if (!isAlphaPot(part)) return null;
    // Measured from the built-in RV16AF CAD at its mounting plane. Keep checking
    // the layout while the external STEP is downloading or unavailable.
    const { position, rotation } = partWorld(part, preset, thickness, thickness / 2);
    const orientation = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation))
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0),
        -THREE.MathUtils.degToRad(part.potAngle || 0)));
    const matrix = new THREE.Matrix4().makeRotationFromQuaternion(orientation);
    matrix.setPosition(...position);
    return new THREE.Box3(new THREE.Vector3(-8.25, -15.6, -8.25),
      new THREE.Vector3(8.25, 15, 16.25)).applyMatrix4(matrix);
  }
  const bounds = new THREE.Box3().setFromObject(model);
  if (!asset) model.traverse(node => {
    if (node.isMesh) {
      node.geometry.dispose();
      node.material.dispose();
    }
  });
  return bounds.isEmpty() ? null : bounds;
}

function overlap(a, b) {
  // Ignore contact between faces or floating-point noise at shared boundaries.
  return ['x', 'y', 'z'].every(axis =>
    Math.min(a.max[axis], b.max[axis]) - Math.max(a.min[axis], b.min[axis]) > 0.01);
}

export function checkHardwareCollisions(parts, boards, preset, settings, assets) {
  if (!boards.length && new Set(parts.map(part => part.face)).size < 2) return [];
  const hardware = parts.map(part => ({ part, box: mountedBounds(part, preset, settings, assets[part.id]) }))
    .filter(item => item.box);
  const pcbs = boards.map(board => ({ name: board.name, box: pcbBounds(board) }));
  const issues = [];
  const label = part => part.jackRole?.toUpperCase() ?? COMPONENTS[part.type].label;
  for (const [i, { part, box }] of hardware.entries()) {
    for (const other of hardware.slice(i + 1)) {
      if (part.face === other.part.face || !overlap(box, other.box)) continue;
      issues.push(
        { id: part.id, error: `${label(other.part)} 부품과 3D 외형 겹침` },
        { id: other.part.id, error: `${label(part)} 부품과 3D 외형 겹침` },
      );
    }
    for (const board of pcbs) {
      if (overlap(box, board.box)) issues.push({ id: part.id, error: `${board.name}와 3D 외형 겹침` });
    }
  }
  return issues;
}

export function makeHardwarePlacementCheck(parts, boards, preset, settings, assets) {
  const existing = new Map(parts.map(part => [part.id, part]));
  const fixed = parts.map(part => ({ part, box: mountedBounds(part, preset, settings, assets[part.id]) }))
    .filter(item => item.box);
  const pcbs = boards.map(pcbBounds);
  const alpha = CAD_CATALOG.potentiometer[0];
  const cachedAlpha = Object.values(assets).find(asset => asset.id === alpha.id);
  const defaultAlpha = cachedAlpha && { ...cachedAlpha, ...alpha, offsetX: 0, offsetY: 0, offsetZ: 0 };
  const centered = new Map();
  const fixedByFace = new Map();
  const candidate = new THREE.Box3();
  const position = new THREE.Vector3();
  return source => {
    if (!fixedByFace.has(source.face)) fixedByFace.set(source.face, fixed.filter(({ part }) => part.face !== source.face));
    const obstacles = fixedByFace.get(source.face);
    if (!pcbs.length && !obstacles.length) return true;
    const original = existing.get(source.id);
    const linked = original && original.hardwareVariant === source.hardwareVariant && original.jackType === source.jackType
      ? assets[source.id] : null;
    const asset = linked ?? (isAlphaPot(source) ? defaultAlpha : null);
    const key = JSON.stringify([source.face, source.type, source.hardwareVariant, source.jackType,
      source.jackRole, source.potAngle, source.knobDiameter, linked && source.id]);
    if (!centered.has(key)) {
      centered.set(key, mountedBounds({ ...source, u: 0, v: 0 }, preset, settings, asset));
    }
    const bounds = centered.get(key);
    if (!bounds) return true;
    const { part, thickness } = partMount(source, settings);
    const origin = partWorld({ ...part, u: 0, v: 0 }, preset, thickness).position;
    position.set(...partWorld(part, preset, thickness).position);
    position.x -= origin[0];
    position.y -= origin[1];
    position.z -= origin[2];
    candidate.copy(bounds).translate(position);
    return pcbs.every(box => !overlap(candidate, box)) &&
      obstacles.every(({ part, box }) => part.id === source.id || !overlap(candidate, box));
  };
}
