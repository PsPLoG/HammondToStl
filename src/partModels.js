import * as THREE from 'three';
import { partWorld } from './layout.js';
import { hardwarePreset, knobDiameter, PEDALPARTS_POTS } from './hardwarePresets.js';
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

function makePedalPartsPot(part, wall) {
  const root = new THREE.Group();
  const mini = part.hardwareVariant === 'potDip';
  const pinThroughBoard = part.hardwareVariant !== 'potSolder';
  const spec = hardwarePreset(part);
  const [, length] = spec.body;
  const terminalEnd = length / 2 + spec.bodyOffset;
  const metal = new THREE.MeshStandardMaterial({ color: '#bfc5c6', metalness: 0.65, roughness: 0.3 });
  const pins = new THREE.MeshStandardMaterial({ color: '#cebc8b', metalness: 0.55, roughness: 0.37 });
  const base = new THREE.MeshStandardMaterial({ color: mini ? '#242629' : '#a95e26', roughness: 0.62 });
  const grip = new THREE.MeshStandardMaterial({ color: '#33383b', roughness: 0.55 });
  const addCylinder = (radius, height, y, material) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 48), material);
    mesh.position.y = y;
    root.add(mesh);
  };
  const bodyDepth = mini ? 5.7 : 9.1;
  addCylinder(mini ? 5.45 : 8.5, bodyDepth, -wall - bodyDepth / 2, mini ? base : metal);
  addCylinder(mini ? 4.8 : 8.1, 1, -wall - bodyDepth - 0.5, base);
  addCylinder(3.45, wall + 1.1, (1.1 - wall) / 2, metal);
  if (!mini) root.add(panelRing(4.9, 3.46, 0.4, 1.7, metal, 6));
  const knobHeight = mini ? 2.1 : 11;
  addCylinder(knobDiameter(part) / 2, knobHeight, 1.1 + knobHeight / 2, grip);
  const pointer = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, mini ? 3.9 : knobDiameter(part) * 0.35), metal);
  pointer.position.set(0, 1.15 + knobHeight, mini ? 0 : knobDiameter(part) * 0.27);
  // The housing can turn to clear a jack. The knob index stays at twelve o'clock.
  pointer.name = 'knob-index';
  pointer.position.z *= -1;
  const indexRotation = THREE.MathUtils.degToRad(part.potAngle ?? 0);
  pointer.position.applyAxisAngle(new THREE.Vector3(0, 1, 0), indexRotation);
  pointer.rotation.y = indexRotation;
  root.add(pointer);
  const tabStart = mini ? 4 : 6;
  const tabEnd = mini ? 7 : pinThroughBoard ? 9 : 8.5;
  const tab = new THREE.Mesh(new THREE.BoxGeometry(mini ? 7 : 13, 1.25, tabEnd - tabStart), base);
  tab.position.set(0, -wall - bodyDepth + 1, (tabStart + tabEnd) / 2);
  root.add(tab);
  for (const x of mini ? [-2.5, 0, 2.5] : [-5, 0, 5]) {
    if (pinThroughBoard) {
      const pinOffset = mini ? 7 : 15;
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.65, 4.1, 0.7), pins);
      pin.name = 'pcb-pin';
      pin.position.set(x, -wall - bodyDepth - 1.5, pinOffset);
      root.add(pin);
      if (!mini) {
        const bend = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.65, pinOffset - tabEnd + 0.35), pins);
        bend.position.set(x, -wall - bodyDepth + 0.6, (pinOffset + tabEnd) / 2);
        root.add(bend);
      }
    } else {
      const lug = solderLug(2.6, 5, pins);
      lug.name = 'solder-lug';
      lug.rotation.x = -Math.PI / 2;
      lug.position.set(x, -wall - bodyDepth + 1, terminalEnd - 5);
      root.add(lug);
    }
  }
  if (mini) {
    for (const x of [-5.5, 5.5]) {
      const support = new THREE.Mesh(new THREE.BoxGeometry(1.1, 4.2, 1.1), metal);
      support.position.set(x, -wall - bodyDepth - 0.8, 0);
      root.add(support);
    }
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
  if (part.type === 'potentiometer' && PEDALPARTS_POTS.includes(part.hardwareVariant)) return 'PedalParts POT';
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
    case 'PedalParts POT': root = makePedalPartsPot(part, wall); break;
    default: return null;
  }
  const transform = partWorld(part, preset, wall, wall / 2);
  root.position.set(...transform.position);
  root.rotation.set(...transform.rotation);
  if (model === 'PedalParts I/O' && part.jackRole === 'out') root.rotateY(Math.PI);
  if (model === 'PedalParts POT' && part.potAngle) root.rotateY(-THREE.MathUtils.degToRad(part.potAngle));
  return root;
}
