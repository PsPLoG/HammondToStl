import { getFastenerLayout, webLimits, TAB_RISE, getLidTabs } from './fasteners.js';
import { pcbVolumes } from './pcb.js';
import * as THREE from 'three';
import { CAD_CATALOG, makeMountedCadPart } from './externalCad.js';
import { COMPONENTS } from './presets.js';
import { partMount, partWorld } from './layout.js';
import { hardwarePreset } from './hardwarePresets.js';
import { hasPartReference, makePartReference } from './partModels.js';

function pcbBounds(board) {
  const { low, high } = board;
  return new THREE.Box3().setFromCenterAndSize(
    new THREE.Vector3(board.x, (low + high) / 2, board.z),
    new THREE.Vector3(board.width, high - low, board.length),
  );
}

function isAlphaPot(part) {
  return part.type === 'potentiometer' && (!part.hardwareVariant || part.hardwareVariant === 'alpha');
}

export function needsMeasuredDepth(part) {
  return !isAlphaPot(part) && !hasPartReference(part);
}

function mountedBounds(source, preset, settings, asset) {
  const { part, thickness } = partMount(source, settings);
  const model = asset ? makeMountedCadPart(part, preset, thickness, asset) : makePartReference(part, preset, thickness);
  if (!model) {
    if (!isAlphaPot(part) && !(part.insideDepth > 0)) return null;
    // Measured from the built-in RV16AF CAD at its mounting plane. Keep checking
    // the layout while the external STEP is downloading or unavailable.
    const { position, rotation } = partWorld(part, preset, thickness, thickness / 2);
    const orientation = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation))
      .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0),
        -THREE.MathUtils.degToRad(part.potAngle || 0)));
    const matrix = new THREE.Matrix4().makeRotationFromQuaternion(orientation);
    matrix.setPosition(...position);
    if (!isAlphaPot(part)) {
      const spec = hardwarePreset(part);
      const [width, length] = (spec?.sideView ? null : spec?.body) ?? [part.keepout, part.keepout];
      const offset = spec?.bodyOffset ?? 0;
      return new THREE.Box3(new THREE.Vector3(-width/2, -thickness - part.insideDepth, offset - length/2),
        new THREE.Vector3(width/2, -thickness, offset + length/2)).applyMatrix4(matrix);
    }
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

// Test the assembled case. The mounting wall itself is allowed to intersect
// the shaft, but the opposite wall, lid tabs and full-height bosses are not.
function caseCheck(preset, settings) {
  const mounting = getFastenerLayout(preset, settings);
  const { centers, radius } = mounting;
  const web = webLimits(preset, mounting);
  const tabs = getLidTabs(preset, settings);
  const xLimit = preset.w / 2 - settings.wall;
  const zLimit = preset.l / 2 - settings.wall;
  const roof = preset.h - settings.wall;
  return (source, { min, max }) => {
    const face = partMount(source, settings).part.face;
    if ((face !== 'left' && min.x < -xLimit - .01) || (face !== 'right' && max.x > xLimit + .01) ||
        (face !== 'back' && min.z < -zLimit - .01) || (face !== 'front' && max.z > zLimit + .01) ||
        (face !== 'lid' && min.y < -.01) || (face !== 'top' && max.y > roof + .01)) {
      return '부품 3D 외형이 내벽 또는 반대편 판과 겹칩니다.';
    }
    if (min.y >= roof || max.y <= 0) return null;
    if (centers.some(([x,z]) => {
      const dx = Math.max(min.x - x, x - max.x, 0);
      const dz = Math.max(min.z - z, z - max.z, 0);
      return Math.hypot(dx, dz) < radius - .01 ||
        ((x < 0 ? -min.x : max.x) > web.startX + .01 && (z < 0 ? -min.z : max.z) > web.startZ + .01);
    })) return '부품 3D 외형이 체결 기둥 또는 외벽 보강부와 겹칩니다.';
    if (min.y < TAB_RISE - .01 && tabs.some(({ x, z, width, length }) =>
      min.x < x + width/2 - .01 && max.x > x - width/2 + .01 &&
      min.z < z + length/2 - .01 && max.z > z - length/2 + .01)) {
      return '부품 3D 외형이 하판 정렬 탭과 겹칩니다.';
    }
    return null;
  };
}

export function checkHardwareCollisions(parts, boards, preset, settings, assets) {
  const structuralIssue = caseCheck(preset, settings);
  const hardware = parts.map(part => ({ part, box: mountedBounds(part, preset, settings, assets[part.id]) }))
    .filter(item => item.box);
  const pcbs = boards.map(board => ({ id: board.id, name: board.name, boxes: pcbVolumes(board).map(pcbBounds) }));
  const issues = [];
  const label = part => part.jackRole?.toUpperCase() ?? COMPONENTS[part.type].label;
  for (const [i, { part, box }] of hardware.entries()) {
    const error = structuralIssue(part, box);
    if (error) issues.push({ id: part.id, error });
    for (const other of hardware.slice(i + 1)) {
      if (!overlap(box, other.box)) continue;
      issues.push(
        { id: part.id, error: `${label(other.part)} 부품과 3D 외형 겹침` },
        { id: other.part.id, error: `${label(part)} 부품과 3D 외형 겹침` },
      );
    }
    for (const board of pcbs) {
      if (board.boxes.some(bounds => overlap(box, bounds))) issues.push({ id: part.id, relatedId: board.id, error: `${label(part)} ↔ ${board.name}: 3D 외형 겹침` });
    }
  }
  return issues;
}

export function makeHardwarePlacementCheck(parts, boards, preset, settings, assets, moving = p => p.face === 'top' && p.type === 'potentiometer') {
  const structuralIssue = caseCheck(preset, settings);
  const existing = new Map(parts.map(part => [part.id, part]));
  const fixed = parts.filter(p => !moving(p)).map(part => ({ part, box: mountedBounds(part, preset, settings, assets[part.id]) }))
    .filter(item => item.box);
  const pcbs = boards.flatMap(pcbVolumes).map(pcbBounds);
  const alpha = CAD_CATALOG.potentiometer[0];
  const cachedAlpha = Object.values(assets).find(asset => asset.id === alpha.id);
  const defaultAlpha = cachedAlpha && { ...cachedAlpha, ...alpha, offsetX: 0, offsetY: 0, offsetZ: 0 };
  const centered = new Map();
  const candidate = new THREE.Box3();
  const position = new THREE.Vector3();
  return source => {
    const original = existing.get(source.id);
    const linked = original && original.hardwareVariant === source.hardwareVariant && original.jackType === source.jackType
      ? assets[source.id] : null;
    const asset = linked ?? (isAlphaPot(source) ? defaultAlpha : null);
    const key = JSON.stringify([source.face, source.type, source.hardwareVariant, source.jackType,
      source.jackRole, source.potAngle, source.knobDiameter, source.keepout, source.insideDepth, linked && source.id]);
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
    return !structuralIssue(source, candidate) && pcbs.every(box => !overlap(candidate, box)) &&
      fixed.every(({ part, box }) => part.id === source.id || !overlap(candidate, box));
  };
}

// Send only potentially intersecting hardware to the preview worker. Keep CAD
// triangles in world coordinates so the overlay follows the actual mounting.
export function pcbObstacles(parts, preset, settings, assets, issues) {
  const ids = new Set(issues.filter(i => i.relatedId).map(i => i.id));
  const obstacles = [];
  for (const source of parts) {
    if (!ids.has(source.id)) continue;
    const { part, thickness } = partMount(source, settings);
    const asset = assets[source.id];
    const model = asset ? makeMountedCadPart(part, preset, thickness, asset) : makePartReference(part, preset, thickness);
    if (!model) {
      const box = mountedBounds(source, preset, settings, asset);
      if (box) obstacles.push({ min: box.min.toArray(), max: box.max.toArray() });
      continue;
    }
    model.updateMatrixWorld(true);
    model.traverse(node => {
      if (!node.isMesh) return;
      const geometry = node.geometry;
      const pos = geometry.attributes.position;
      const vertices = new Float32Array(pos.count * 3);
      const point = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        point.fromBufferAttribute(pos, i).applyMatrix4(node.matrixWorld).toArray(vertices, i * 3);
      }
      obstacles.push({ vertices, indices: geometry.index?.array });
      if (!asset) {
        geometry.dispose();
        node.material.dispose();
      }
    });
  }
  return obstacles;
}
