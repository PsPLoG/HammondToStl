import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { ENCLOSURES, DEFAULT_PARTS, DEFAULT_SETTINGS } from '../src/presets.js';
import { partWorld, layoutIssues } from '../src/layout.js';
import { JACK_VARIANTS, jackVariant, savedJackVariant, setJackVariant } from '../src/jackVariants.js';
import { makePartReference } from '../src/partModels.js';
import { CAD_CATALOG, loadCatalogCad, makeMountedCadPart } from '../src/externalCad.js';
import { checkHardwareCollisions, makeHardwarePlacementCheck } from '../src/hardwareCollisions.js';
import { applyKnobPreset } from '../src/knobPresets.js';
import { panelBody, setHardwarePreset } from '../src/hardwarePresets.js';
import hooyaCad from '../src/cad/hooyaPj609ba.json' with { type: 'json' };

const preset = ENCLOSURES['1590B'];
const wall = DEFAULT_SETTINGS.wall;
const directions = {
  top: [0,1,0], front: [0,0,1], back: [0,0,-1], left: [-1,0,0], right: [1,0,0],
};
test('hole cutter and real hardware local Y axes face outward on all sides', () => {
  for (const [face, expected] of Object.entries(directions)) {
    const {rotation} = partWorld({face, u:0, v:0}, preset, wall);
    const normal = new THREE.Vector3(0,1,0).applyEuler(new THREE.Euler(...rotation));
    expected.forEach((coordinate,i) => assert.ok(Math.abs(normal.getComponent(i)-coordinate)<1e-7,face));
  }
});
test('unsupported hardware has no fallback mesh', () => {
  for (const type of ['potentiometer','audioJack','footswitch','toggle']) {
    assert.equal(makePartReference({type,face:'top',u:0,v:0},preset,wall),null,type);
  }
});
test('the LED model comes from KiCad LED CAD triangles', () => {
  const led = makePartReference({type:'led',face:'top',u:0,v:0},preset,wall);
  assert.ok(led.children.length >= 8);
  assert.ok(led.children.every(child => child.isMesh && child.geometry.index?.count > 0));
  led.traverse(node => { if(node.isMesh){node.geometry.dispose();node.material.dispose();} });
});
test('the LED lens is centred in its hole and the flange seats at the inner panel face', () => {
  const part = { type: 'led', face: 'top', u: 9, v: 14 };
  for (const thickness of [2.4, 5]) {
    const led = makePartReference(part, preset, thickness);
    led.updateMatrixWorld(true);
    const lens = new THREE.Box3().setFromObject(led.children[0]);
    const flange = new THREE.Box3().setFromObject(led.children[2]);
    const centre = lens.getCenter(new THREE.Vector3());
    assert.ok(Math.abs(centre.x - part.u) < 1e-4);
    assert.ok(Math.abs(centre.z - part.v) < 1e-4);
    assert.ok(Math.abs(flange.max.y - (preset.h - thickness)) < 1e-4);
    led.traverse(node => {
      if (node.isMesh) {
        node.geometry.dispose();
        node.material.dispose();
      }
    });
  }
});
test('the 16mm RV16 potentiometer points to a STEP source, not a 9mm substitute', () => {
  const pot = CAD_CATALOG.potentiometer[0];
  assert.match(pot.label,/RV16AF-41-15R1/);
  assert.ok(pot.url.endsWith('th-potentiometer-rv16af-41-15r1.step'));
  assert.match(pot.name,/\.step$/);
});
test('jack variants retain distinct hole parameters', () => {
  const base={id:'jack',type:'audioJack',face:'left',u:0,v:0};
  const box=setJackVariant(base,'box');
  const turtle=setJackVariant(base,'turtle');
  assert.equal(jackVariant(box).id,'box');
  assert.equal(jackVariant(turtle).id,'turtle');
  assert.ok(turtle.hole>box.hole);
  assert.equal(setJackVariant(base, 'pedalparts-audio').hole, 10);
  assert.equal(setJackVariant(base, 'pedalparts-turtle').hole, 12);
  assert.deepEqual(JACK_VARIANTS['pedalparts-turtle'].body, [36, 20]);
  assert.equal(makePartReference(turtle,preset,wall),null);
});
test('default layout still satisfies placement spacing rules', () => {
  assert.deepEqual(layoutIssues(DEFAULT_PARTS,DEFAULT_SETTINGS),[]);
});

test('both third-party jack models have direct public CAD sources and distinct variants', () => {
  const box = CAD_CATALOG.audioJack.find(item=>item.id==='amphenol-acjs-mhom');
  const turtle = CAD_CATALOG.audioJack.find(item=>item.id==='hooya-pj609ba');
  assert.equal(box.jackType, 'box-amphenol');
  assert.equal(turtle.jackType, 'turtle-pj609ba');
  assert.ok(box.url.endsWith('/ACJS-MHOM.stp'));
  assert.ok(turtle.url.endsWith('/jack_6.35mm_female.wrl'));
  assert.equal(turtle.axis, '-y');
});

test('Alpha RV16 shaft origin aligns with drilled hole, not asymmetric full CAD bounds', () => {
  const spec = CAD_CATALOG.potentiometer.find(item => item.id === 'alpha-rv16af-41-15r1');
  assert.deepEqual(spec.mountPoint, [0,0,9.1]);
  const group = new THREE.Group();
  // Representative measured CAD extents: X -8.24..10, Y -5.6..16.25,
  // Z -6.5..24.1, intentionally not centred on the shaft.
  const body = new THREE.Mesh(new THREE.BoxGeometry(18.24,21.85,30.6),new THREE.MeshBasicMaterial());
  body.position.set(.88,5.325,8.8);
  group.add(body);
  for(const face of ['top','left','right','front','back']){
    const part = {id:'pot-test',type:'potentiometer',face,u:7,v:-3};
    const asset={id:spec.id,group,axis:spec.axis,mountPoint:spec.mountPoint,outside:spec.outside,offsetX:0,offsetY:0,offsetZ:0};
    const placed=makeMountedCadPart(part,preset,wall,asset);
    placed.updateMatrixWorld(true);
    const hole=new THREE.Vector3(...partWorld(part,preset,wall,wall/2).position);
    const shaftCenter=new THREE.Vector3(...spec.mountPoint).applyMatrix4(placed.children[0].matrixWorld);
    assert.ok(shaftCenter.distanceTo(hole)<1e-5,face+' shaft needs to meet hole centre');
  }
  body.geometry.dispose();
  body.material.dispose();
});
test('Amphenol jack bushing origin aligns with the side-panel hole', () => {
  const spec=CAD_CATALOG.audioJack.find(item=>item.id==='amphenol-acjs-mhom');
  assert.deepEqual(spec.mountPoint,[0,0,0]);
  assert.equal(spec.outside,8.7);
  const group=new THREE.Group();
  const body=new THREE.Mesh(new THREE.BoxGeometry(17.325,23.866,47.1),new THREE.MeshBasicMaterial());
  body.position.set(1.445,-1.376,-14.85);
  group.add(body);
  for(const face of ['left','right']){
    const part={id:'jack-test',type:'audioJack',face,u:11,v:1};
    const asset={id:spec.id,group,axis:spec.axis,mountPoint:spec.mountPoint,outside:spec.outside,offsetX:0,offsetY:0,offsetZ:0};
    const placed=makeMountedCadPart(part,preset,wall,asset);
    placed.updateMatrixWorld(true);
    const target=new THREE.Vector3(...partWorld(part,preset,wall,wall/2).position);
    const holeAxis=new THREE.Vector3(...spec.mountPoint).applyMatrix4(placed.children[0].matrixWorld);
    assert.ok(holeAxis.distanceTo(target)<1e-5,face+' bushing origin must meet panel hole');
  }
  body.geometry.dispose();
  body.material.dispose();
});

test('the box jack is bundled as the complete original 1.8MB STEP rather than an empty file or Git LFS pointer', () => {
  const cad=readFileSync(new URL('../public/cad/amphenol/ACJS-MHOM.stp', import.meta.url),'utf8');
  assert.ok(cad.length>1000000, 'bundled box jack CAD must be complete');
  assert.ok(cad.startsWith('ISO-10303-21;'), 'STEP header missing');
  assert.match(cad,/PRODUCT\('ACJS-MHOM'/);
  assert.ok(cad.trimEnd().endsWith('END-ISO-10303-21;'));
  const item=CAD_CATALOG.audioJack.find(p=>p.id==='amphenol-acjs-mhom');
  assert.equal(item.url,'./cad/amphenol/ACJS-MHOM.stp');
  assert.deepEqual(item.mountPoint,[0,0,0]);
});

test('HOOYA 6-pin jack is bundled with authentic VRML triangles and does not require a network fetch', async () => {
  const src=readFileSync(new URL('../public/cad/hooya/jack_6.35mm_female.wrl', import.meta.url),'utf8');
  assert.ok(src.startsWith('#VRML V2.0 utf8'));
  assert.equal((src.match(/IndexedFaceSet/g)||[]).length, 2);
  assert.equal(hooyaCad.license, 'GPL-3.0');
  assert.equal(hooyaCad.meshes.reduce((total,mesh)=>total + mesh.indices.length/3,0),802);
  const item=CAD_CATALOG.audioJack.find(p=>p.id==='hooya-pj609ba');
  assert.equal(item.url, './cad/hooya/jack_6.35mm_female.wrl');
  const cad=await loadCatalogCad('audioJack','hooya-pj609ba');
  assert.equal(cad.group.children.length,2);
  assert.ok(cad.group.children.every(mesh=>mesh.isMesh && mesh.geometry.index.count>0));
  const part = setJackVariant(DEFAULT_PARTS.find(part => part.id === 'audio-2'), 'turtle-pj609ba');
  const model = makeMountedCadPart(part, preset, wall, cad);
  model.updateMatrixWorld(true);
  const metal = model.children[0].children[0].children[1];
  const vertices = metal.geometry.getAttribute('position');
  const bushing = new THREE.Box3();
  const point = new THREE.Vector3();
  for (let i = 0; i < vertices.count; i += 1) {
    point.fromBufferAttribute(vertices, i);
    if (point.y < 1) bushing.expandByPoint(point.applyMatrix4(metal.matrixWorld));
  }
  const centre = bushing.getCenter(new THREE.Vector3());
  const body = new THREE.Box3().setFromObject(model.children[0].children[0].children[0]);
  assert.ok(bushing.min.x > preset.w / 2, 'the metal socket faces out');
  assert.ok(body.max.x < preset.w / 2 + 1.1, 'the plastic housing remains inside the wall');
  const [, holeY, holeZ] = partWorld(part, preset, wall, wall / 2).position;
  assert.ok(Math.abs(centre.y - holeY) < 1e-4);
  assert.ok(Math.abs(centre.z - holeZ) < 1e-4);
  cad.group.traverse(mesh=>{ if(mesh.isMesh){mesh.geometry.dispose();mesh.material.dispose();} });
});

test('16mm potentiometer is rotated 180 degrees in the panel plane without moving its mounting axis', () => {
  const spec=CAD_CATALOG.potentiometer.find(p=>p.id==='alpha-rv16af-41-15r1');
  assert.equal(spec.panelRotation,180);
  const group=new THREE.Group();
  // Match the verified RV16 CAD maximum Z = 24.1 mm (15 mm outside the mounting point at Z = 9.1).
  // A shorter dummy mesh shifts the CAD's intentional outside correction and makes this test invalid.
  const body=new THREE.Mesh(new THREE.BoxGeometry(14,14,30.6),new THREE.MeshBasicMaterial());
  body.position.z=8.8;
  group.add(body);
  const part={id:'pot-orientation',type:'potentiometer',face:'top',u:8,v:-4};
  const baseAsset={id:spec.id,group,axis:spec.axis,mountPoint:spec.mountPoint,outside:spec.outside,offsetX:0,offsetY:0,offsetZ:0};
  const reference=makeMountedCadPart(part,preset,wall,{...baseAsset,panelRotation:0});
  const rotated=makeMountedCadPart(part,preset,wall,{...baseAsset,panelRotation:spec.panelRotation});
  reference.updateMatrixWorld(true);
  rotated.updateMatrixWorld(true);
  const target=new THREE.Vector3(...partWorld(part,preset,wall,wall/2).position);
  const mount=new THREE.Vector3(...spec.mountPoint);
  for(const model of [reference,rotated]){
    const position=mount.clone().applyMatrix4(model.children[0].matrixWorld);
    assert.ok(position.distanceTo(target)<1e-5,'rotation must keep shaft aligned with drilled hole');
  }
  const sample=mount.clone().add(new THREE.Vector3(5,0,0));
  const v0=sample.clone().applyMatrix4(reference.children[0].matrixWorld).sub(target);
  const v180=sample.clone().applyMatrix4(rotated.children[0].matrixWorld).sub(target);
  assert.ok(v0.clone().add(v180).length()<1e-5,'a 180 degree turn must reverse the terminal direction');
  body.geometry.dispose(); body.material.dispose();
});

test('white DC-022 flange seats on the outside and its nut sits inside the panel', () => {
  const part = { type: 'dcJack', face: 'back', u: 4, v: 1 };
  const model = makePartReference(part, preset, wall);
  model.updateMatrixWorld(true);
  const [x, y, z] = partWorld(part, preset, wall, wall / 2).position;
  const bounds = child => new THREE.Box3().setFromObject(child);
  const flange = bounds(model.children[1]);
  const nut = bounds(model.children[2]);
  const pin = bounds(model.children[4]);
  try {
    assert.ok(Math.abs(flange.max.z - z) < 1e-5);
    assert.ok(Math.abs(flange.min.z - (z - 2)) < 1e-5);
    assert.ok(Math.abs(nut.min.z - (z + wall)) < 1e-5);
    assert.ok(pin.min.z > flange.min.z, 'pin is recessed');
    assert.ok(Math.abs(pin.getCenter(new THREE.Vector3()).x - x) < 1e-5);
    assert.ok(Math.abs(Math.abs(pin.getCenter(new THREE.Vector3()).y - y) - 2) < 1e-5, 'pin follows eccentric bore');
  } finally {
    model.traverse(node => {
      if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); }
    });
  }
});

test('PJ-612A reference seats on both side walls with its socket facing outward', () => {
  for (const source of DEFAULT_PARTS.filter(part => part.type === 'audioJack')) {
    const part = setJackVariant(source, 'box');
    const model = makePartReference(part, preset, wall);
    model.updateMatrixWorld(true);
    const inside = new THREE.Box3().setFromObject(model.children[0]);
    const bushing = new THREE.Box3().setFromObject(model.children[1]);
    const sign = part.face === 'left' ? -1 : 1;
    const furthest = box => sign === -1 ? -box.min.x : box.max.x;
    try {
      assert.ok(Math.abs(furthest(inside) - (preset.w / 2 - wall)) < 1e-5);
      assert.ok(Math.abs(furthest(bushing) - (preset.w / 2 + 8.2 - wall)) < 1e-5);
      assert.ok(Math.abs(bushing.getCenter(new THREE.Vector3()).z - part.u) < 1e-5);
    } finally {
      model.traverse(node => {
        if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); }
      });
    }
  }
});

test('PedalParts side references align with the through-holes and fit the battery layout', () => {
  const parts = DEFAULT_PARTS.filter(part => part.face === 'left' || part.face === 'right');
  const bounds = [];
  for (const part of parts) {
    const model = makePartReference(part, preset, wall);
    model.updateMatrixWorld(true);
    const socket = model.children[part.type === 'audioJack' ? 1 : 0];
    const box = new THREE.Box3().setFromObject(socket);
    const center = box.getCenter(new THREE.Vector3());
    const outward = part.face === 'left' ? -box.min.x : box.max.x;
    try {
      assert.ok(Math.abs(center.z - part.u) < 1e-5);
      assert.ok(Math.abs(center.y - preset.h / 2) < 1e-5);
      assert.ok(Math.abs(outward - (preset.w / 2 + (part.type === 'audioJack' ? 5.19 : 2.18))) < 1e-5);
      bounds.push(new THREE.Box3().setFromObject(model));
    } finally {
      model.traverse(node => {
        if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); }
      });
    }
  }
  for (const [i, box] of bounds.entries()) {
    for (const other of bounds.slice(i + 1)) assert.equal(box.intersectsBox(other), false);
  }
});

test('legacy built-in jack pair switches to PJ-612A and other saved model choices are preserved', () => {
  assert.equal(savedJackVariant({ id: 'audio-1', jackType: 'box-amphenol' }, 3), 'box');
  assert.equal(savedJackVariant({ id: 'audio-2', jackType: 'turtle-pj609ba' }, 3), 'box');
  assert.equal(savedJackVariant({ id: 'audio-2', jackType: 'turtle-pj609ba' }, 4), 'turtle-pj609ba');
  assert.equal(savedJackVariant({ id: 'custom-jack', jackType: 'box-amphenol' }, 3), 'box-amphenol');
});

test('automatic panel placement checks translated CAD against fixed PCB positions', () => {
  const part = { id: 'pot', type: 'potentiometer', face: 'top', u: 0, v: 0 };
  const pcb = { width: 10, length: 10, thickness: 1.6, x: 0, z: 0, bottomY: 20 };
  const group = new THREE.Group();
  const housing = new THREE.Mesh(new THREE.BoxGeometry(6, 10, 6), new THREE.MeshBasicMaterial());
  housing.position.y = -5;
  group.add(housing);
  try {
    const asset = { id: 'local', group, axis: '+y', mountPoint: [0, 0, 0], outside: 0 };
    const accepts = makeHardwarePlacementCheck([part], [pcb], preset, DEFAULT_SETTINGS, { pot: asset });
    assert.equal(accepts(part), false);
    assert.equal(accepts({ ...part, u: 12 }), true);
    const acceptsLid = makeHardwarePlacementCheck([part], [pcb], preset,
      { ...DEFAULT_SETTINGS, mountingPanel: 'lid' }, { pot: asset });
    assert.equal(acceptsLid(part), true);
  } finally {
    housing.geometry.dispose();
    housing.material.dispose();
  }
});

test('legacy four-knob grid reports both jacks and lower pots when their 3D bounds overlap', () => {
  const { parts } = applyKnobPreset(4, DEFAULT_PARTS, DEFAULT_SETTINGS);
  assert.deepEqual(layoutIssues(parts, DEFAULT_SETTINGS), []);
  const issues = checkHardwareCollisions(parts, [], preset, DEFAULT_SETTINGS, {});
  assert.deepEqual(new Set(issues.map(issue => issue.id)),
    new Set(['audio-1', 'audio-2', 'preset-knob-3', 'preset-knob-4']));
});

test('PedalParts four-knob layouts use their own dimensions and avoid the fixed side hardware', () => {
  const fits = makeHardwarePlacementCheck(DEFAULT_PARTS, [], preset, DEFAULT_SETTINGS, {});
  const dip = applyKnobPreset(4, DEFAULT_PARTS, DEFAULT_SETTINGS, fits, 'potDip');
  const solder = applyKnobPreset(4, DEFAULT_PARTS, DEFAULT_SETTINGS, fits, 'potSolder');
  for (const [result, variant] of [[dip, 'potDip'], [solder, 'potSolder']]) {
    assert.equal(result.error, undefined);
    assert.ok(result.parts.filter(part => part.type === 'potentiometer')
      .every(part => part.hardwareVariant === variant && part.hole === 7));
    assert.deepEqual(checkHardwareCollisions(result.parts, [], preset, DEFAULT_SETTINGS, {}), []);
  }
  assert.notEqual(dip.pitch, solder.pitch);
});

test('reference potentiometer terminals turn around the shaft while the drill centre stays put', () => {
  const part = setHardwarePreset({ id: 'mini', type: 'potentiometer', face: 'top', u: 7, v: 5 }, 'potDip');
  const straight = makePartReference(part, preset, wall);
  const reversed = makePartReference({ ...part, potAngle: 180 }, preset, wall);
  try {
    assert.deepEqual(straight.position.toArray(), reversed.position.toArray());
    const original = new THREE.Box3().setFromObject(straight);
    const turned = new THREE.Box3().setFromObject(reversed);
    const outline = panelBody(part);
    assert.ok(original.max.z <= outline.bottom + 1e-5);
    assert.deepEqual(straight.children.filter(node => node.name === 'pcb-pin').map(node => [
      node.position.x, node.position.z,
    ]), [[-2.5, 7], [0, 7], [2.5, 7]]);
    assert.ok(Math.abs(original.max.z + turned.min.z - 2 * part.v) < 1e-5);
    assert.ok(Math.abs(original.min.z + turned.max.z - 2 * part.v) < 1e-5);
  } finally {
    for (const model of [straight, reversed]) model.traverse(node => {
      if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); }
    });
  }
});

test('16 mm right-angle DIP models PCB pins and solder type models three solder lugs', () => {
  const part = { id: 'pot', type: 'potentiometer', face: 'top', u: 0, v: 0 };
  const dip = makePartReference(setHardwarePreset(part, 'pot16'), preset, wall);
  const solder = makePartReference(setHardwarePreset(part, 'potSolder'), preset, wall);
  try {
    assert.deepEqual(dip.children.filter(node => node.name === 'pcb-pin').map(node => [
      node.position.x, node.position.z,
    ]), [[-5, 15], [0, 15], [5, 15]]);
    assert.equal(solder.children.filter(node => node.name === 'solder-lug').length, 3);
  } finally {
    for (const model of [dip, solder]) model.traverse(node => {
      if (node.isMesh) { node.geometry.dispose(); node.material.dispose(); }
    });
  }
});

test('turning the internal terminals keeps the knob index at twelve o’clock', () => {
  for (const potAngle of [0, 90, 180, 270]) {
    const part = setHardwarePreset({ type: 'potentiometer', face: 'top', u: 0, v: 0, potAngle }, 'potSolder');
    const model = makePartReference(part, preset, wall);
    const index = model.getObjectByName('knob-index').getWorldPosition(new THREE.Vector3());
    assert.ok(Math.abs(index.x) < 1e-6 && index.z < 0);
  }
});
