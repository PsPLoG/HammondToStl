import * as THREE from 'three';
import { partMount, partWorld } from './layout.js';
import ledCad from './cad/kicadLed5mm.json' with { type: 'json' };

// The LED is triangulated from KiCad's LED_D5.0mm.wrl (CC-BY-SA 4.0).
function makeKiCadLed(wall) {
  const root = new THREE.Group();
  for (const source of ledCad.meshes) {
    const positions = new Float32Array(source.positions.length);
    for (let i = 0; i < positions.length; i += 3) {
      // The lens is centred between the leads. Its flange seats under the panel.
      positions[i] = (source.positions[i] - 0.5) * ledCad.unitScale;
      positions[i + 1] = (source.positions[i + 2] - 1.5748) * ledCad.unitScale - wall;
      positions[i + 2] = source.positions[i + 1] * ledCad.unitScale;
    }
    const indices = source.indices.slice();
    for (let i = 0; i < indices.length; i += 3) {
      [indices[i + 1], indices[i + 2]] = [indices[i + 2], indices[i + 1]];
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
      color: source.color, roughness: 0.48, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    root.add(mesh);
  }
  return root;
}

function jackRing(profile, material) {
  const geometry = new THREE.LatheGeometry(profile.map(([radius, y]) => new THREE.Vector2(radius, y)), 48);
  return new THREE.Mesh(geometry, material);
}

function threadedProfile(radius, low, high, pitch) {
  const profile = [[radius - 0.2, low]];
  for (let y = low; y + pitch <= high + 1e-6; y += pitch) {
    profile.push([radius, y + pitch / 2], [radius - 0.2, y + pitch]);
  }
  profile.push([radius - 0.2, high]);
  return profile;
}

function panelRing(outer, inner, low, height, material, sides = 48, offset = 0) {
  const profile = new THREE.Shape();
  if (sides === 6) {
    for (let i = 0; i < sides; i++) {
      const angle = i * Math.PI / 3;
      const point = [outer * Math.cos(angle), outer * Math.sin(angle)];
      if (i === 0) profile.moveTo(...point);
      else profile.lineTo(...point);
    }
    profile.closePath();
  } else profile.absarc(0, 0, outer, 0, 2 * Math.PI, false);
  const bore = new THREE.Path();
  bore.absarc(0, -offset, inner, 0, 2 * Math.PI, true);
  profile.holes.push(bore);
  const geometry = new THREE.ExtrudeGeometry(profile, { depth: height, bevelEnabled: false, curveSegments: 32 });
  const ring = new THREE.Mesh(geometry, material);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = low;
  return ring;
}

function solderLug(width, length, material) {
  const radius = width / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-radius, 0);
  shape.lineTo(-radius, radius - length);
  shape.absarc(0, radius - length, radius, Math.PI, 2 * Math.PI, false);
  shape.lineTo(radius, 0);
  shape.closePath();
  const eyelet = new THREE.Path();
  eyelet.absarc(0, radius - length, radius * 0.46, 0, 2 * Math.PI, true);
  shape.holes.push(eyelet);
  return new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.65, bevelEnabled: false, curveSegments: 8 }), material);
}

function makePanelDcJack(wall) {
  // Tayda A-1656 / DC-022 reference, including its off-centre socket and inside nut.
  const root = new THREE.Group();
  const nylon = new THREE.MeshStandardMaterial({ color: '#f1eee2', roughness: 0.4 });
  const metal = new THREE.MeshStandardMaterial({ color: '#b8bdc0', metalness: 0.6, roughness: 0.27 });
  const phenolic = new THREE.MeshStandardMaterial({ color: '#a86427', roughness: 0.7 });
  const socketOffset = 2;
  const shaft = threadedProfile(6, -9.5, -0.5, 1);
  root.add(jackRing([[5.2, -11.7], [5.8, -10.5], ...shaft, [5.8, 0], [5.3, 0], [5.3, -11.7], [5.2, -11.7]], nylon));
  root.add(panelRing(7, 3.15, 0, 2, nylon, 48, socketOffset));
  root.add(panelRing(8.6, 6, -wall - 2, 2, metal, 6));
  const cup = jackRing([[0, -7], [3.25, -7], [3.25, 0.7], [2.8, 0.7], [2.8, -6], [0, -6]], metal);
  cup.position.z = socketOffset;
  root.add(cup);
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 6.5, 24), metal);
  pin.position.set(0, -3.7, socketOffset);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 1.4, 40), phenolic);
  cap.position.y = -11;
  root.add(pin, cap);
  for (const [x, z, height] of [[-2.2, 2.7, 4.5], [2.2, 0.2, 3.5], [0.5, -2.5, 4]]) {
    const terminal = solderLug(2.6, height, metal);
    terminal.position.set(x, -11.7, z);
    root.add(terminal);
  }
  return root;
}

function makeDc201(wall) {
  // PedalParts' side drawing supplies the axial dimensions for the white housing.
  const root = new THREE.Group();
  const nylon = new THREE.MeshStandardMaterial({ color: '#eeede9', roughness: 0.45 });
  const metal = new THREE.MeshStandardMaterial({ color: '#bac0c4', metalness: 0.6, roughness: 0.3 });
  const phenolic = new THREE.MeshStandardMaterial({ color: '#bd722c', roughness: 0.7 });
  const back = -12;
  const tip = 2.18;
  const nutDepth = 3;
  const sleeveBack = Math.min(-10.5, -wall - nutDepth);
  root.add(panelRing(6.6, 3.1, 0, tip, nylon));
  const thread = threadedProfile(5.95, sleeveBack, 0, 0.85);
  root.add(jackRing([...thread, [3.1, 0], [3.1, sleeveBack], [5.75, sleeveBack]], nylon));
  root.add(panelRing(8.19, 5.99, -wall - nutDepth, nutDepth, metal, 6));
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(4.7, 4.7, sleeveBack - back, 40), phenolic);
  cap.position.y = (sleeveBack + back) / 2;
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 8, 24), metal);
  pin.position.y = -4;
  root.add(cap, pin);
  for (const [x, z, length] of [[-2.2, 3, 4], [2.4, 0, 4.7], [0, -3, 4]]) {
    const lug = solderLug(2.3, length, metal);
    lug.position.set(x, back, z);
    root.add(lug);
  }
  return root;
}

function makeBoxJack(wall, pedalParts) {
  const root = new THREE.Group();
  const housing = new THREE.MeshStandardMaterial({ color: '#202225', roughness: 0.52 });
  const metal = new THREE.MeshStandardMaterial({ color: '#c4c6c8', metalness: 0.67, roughness: 0.26 });
  const bodyStart = pedalParts ? Math.max(wall, 3) : wall;
  const bodyDepth = pedalParts ? 19.55 : 19.6;
  const halfWidth = pedalParts ? 7.84 : 7.8;
  const corner = halfWidth - 1.2;
  const body = new THREE.Shape();
  body.moveTo(-corner, -halfWidth);
  for (const [x, y] of [[corner, -halfWidth], [halfWidth, -corner], [halfWidth, corner], [corner, halfWidth],
    [-corner, halfWidth], [-halfWidth, corner], [-halfWidth, -corner]]) {
    body.lineTo(x, y);
  }
  body.closePath();
  const shell = new THREE.Mesh(new THREE.ExtrudeGeometry(body, {
    depth: bodyDepth - 0.7, bevelThickness: 0.35, bevelSize: 0.35, bevelSegments: 1,
  }), housing);
  shell.rotation.x = -Math.PI / 2;
  shell.position.y = -bodyStart - bodyDepth + 0.35;
  root.add(shell);
  const tip = pedalParts ? 5.19 : 8.2 - wall;
  const radius = pedalParts ? 4.95 : 4.675;
  const thread = threadedProfile(radius, -bodyStart, tip - 0.5, 0.75);
  root.add(jackRing([...thread, [radius - 0.325, tip], [3.2, tip], [3.2, -bodyStart],
    [radius - 0.2, -bodyStart]], metal));
  root.add(panelRing(6.7, radius + 0.025, 0, 0.53, metal));
  root.add(panelRing(6.35, radius + 0.025, 0.53, 2, metal, 6));
  for (const [x, z, length] of [[-5.2, 5.6, pedalParts ? 7.6 : 7.4], [4.1, 5.6, 6.6], [0, -5.8, 4.9]]) {
    const lug = solderLug(2.1, length, metal);
    lug.position.set(x, -bodyStart - bodyDepth, z);
    root.add(lug);
  }
  return root;
}

function referenceModel(part) {
  if (part.type === 'led' && (!part.hardwareVariant || part.hardwareVariant === 'led5')) return 'KiCad LED';
  if (part.type === 'dcJack') {
    if (part.hardwareVariant === 'dc201') return 'DC201';
    if (!part.hardwareVariant || part.hardwareVariant === 'dc022') return 'DC-022';
  }
  if (part.type === 'audioJack') {
    if (part.jackType === 'pedalparts-audio') return 'PedalParts I/O';
    if (part.jackType === 'box') return 'PJ-612A';
  }
  return null;
}

export function hasPartReference(part) {
  return referenceModel(part) !== null;
}

export function makePartReference(part, preset, wall) {
  const model = referenceModel(part);
  let root;
  switch (model) {
    case 'KiCad LED': root = makeKiCadLed(wall); break;
    case 'DC-022': root = makePanelDcJack(wall); break;
    case 'DC201': root = makeDc201(wall); break;
    case 'PJ-612A': root = makeBoxJack(wall, false); break;
    case 'PedalParts I/O': root = makeBoxJack(wall, true); break;
    default: return null;
  }
  const transform = partWorld(part, preset, wall, wall / 2);
  root.position.set(...transform.position);
  root.rotation.set(...transform.rotation);
  if (model === 'PedalParts I/O' && part.jackRole === 'out') root.rotateY(Math.PI);
  return root;
}

export function partBoardCollisions(parts, boards, preset, settings) {
  const hits = [];
  for (const source of parts) {
    const { part, thickness } = partMount(source, settings);
    const object = makePartReference(part, preset, thickness);
    if (!object) continue;
    object.updateMatrixWorld(true);
    const bounds = new THREE.Box3().setFromObject(object);
    for (const pcb of boards) {
      const boardBounds = new THREE.Box3().setFromCenterAndSize(
        new THREE.Vector3(pcb.x, pcb.bottomY + pcb.thickness / 2, pcb.z),
        new THREE.Vector3(pcb.width, pcb.thickness, pcb.length),
      );
      if (bounds.intersectsBox(boardBounds)) {
        const model = referenceModel(part);
        hits.push({ id: part.id, error: `${part.id} / ${pcb.name} · ${model} 외형과 PCB 간섭 가능성` });
      }
    }
    object.traverse(node => {
      if (node.isMesh) {
        node.geometry.dispose();
        node.material.dispose();
      }
    });
  }
  return hits;
}
