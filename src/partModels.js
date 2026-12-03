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

function makePanelDcJack() {
  // M12 panel barrel jack reference profile, based on the MJ10LR drawing.
  // The flange seats at Y=0. The inner ring leaves the socket physically open.
  const root = new THREE.Group();
  const plastic = new THREE.MeshStandardMaterial({ color: '#262a2c', roughness: 0.48 });
  const metal = new THREE.MeshStandardMaterial({ color: '#b8bdc0', metalness: 0.45, roughness: 0.27 });
  const profile = [
    [0, -12.2], [5.2, -12.2], [6, -10.6], [6, 0],
    [8, 0], [8, 2], [7, 4.5], [3, 4.5], [3, -4], [0, -4],
  ];
  const body = new THREE.Mesh(new THREE.LatheGeometry(profile.map(([radius, y]) => new THREE.Vector2(radius, y)), 48), plastic);
  const pin = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 7, 24), metal);
  pin.position.y = -0.6;
  root.add(body, pin);
  for (const x of [-2.8, 2.8]) {
    const terminal = new THREE.Mesh(new THREE.BoxGeometry(1.8, 3, 0.65), metal);
    terminal.position.set(x, -13.4, 0);
    root.add(terminal);
  }
  return root;
}

export function makePartReference(part, preset, wall) {
  const root = part.type === 'led' ? makeKiCadLed(wall) : part.type === 'dcJack' ? makePanelDcJack() : null;
  if (!root) return null;
  const transform = partWorld(part, preset, wall, wall / 2);
  root.position.set(...transform.position);
  root.rotation.set(...transform.rotation);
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
        const model = part.type === 'led' ? 'KiCad LED' : '패널형 DC 잭';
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
