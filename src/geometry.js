import { intersectionVertices } from './pcbOverlap.js';
import { stackPlan } from './colorStack.js';
import * as THREE from 'three';
import ManifoldModule from 'manifold-3d';
import { growArtworkContours } from './artworkGrowth.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { strToU8, zipSync } from 'fflate';
import { partMount, partWorld } from './layout.js';
import { COMPACT_SCREW, getFastenerLayout, getCornerWebs, getLidTabs, TAB_RISE } from './fasteners.js';
import { artworkColor, artworkContours, DEFAULT_ARTWORK_NOZZLE } from './artwork.js';


function roundedRectangle(w, l, radius) {
  const r = Math.min(Math.max(radius, 0.5), w / 2 - 0.1, l / 2 - 0.1);
  const x = w / 2;
  const y = l / 2;
  const s = new THREE.Shape();
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y);
  s.quadraticCurveTo(x, -y, x, -y + r);
  s.lineTo(x, y - r);
  s.quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y);
  s.quadraticCurveTo(-x, y, -x, y - r);
  s.lineTo(-x, -y + r);
  s.quadraticCurveTo(-x, -y, -x + r, -y);
  s.closePath();
  return s;
}

let kernelPromise;

function solidKernel() {
  kernelPromise ??= (async () => {
    const options = {};
    if (typeof self !== 'undefined') {
      const { default: wasmUrl } = await import('manifold-3d/manifold.wasm?url');
      options.locateFile = () => wasmUrl;
    }
    const kernel = await ManifoldModule(options);
    kernel.setup();
    return kernel;
  })().catch(error => {
    kernelPromise = null;
    throw error;
  });
  return kernelPromise;
}

async function withSolidKernel(build) {
  const { Manifold, CrossSection, Mesh } = await solidKernel();
  const solids = [];
  const keep = solid => {
    solids.push(solid);
    return solid;
  };
  const place = (solid, position, rotation = [0, 0, 0]) => {
    keep(solid);
    const turned = keep(solid.rotate(rotation));
    return keep(turned.translate(position));
  };
  const extrude = (shape, depth, baseY) => {
    const contour = shape.getPoints(10);
    if (THREE.ShapeUtils.isClockWise(contour)) contour.reverse();
    const sections = [contour.map(({ x, y }) => [x, y])];
    return place(Manifold.extrude(sections, depth), [0, baseY, 0], [-90, 0, 0]);
  };
  const cylinder = (radius, depth, segments, position, rotation = [0, 0, 0]) => {
    // The kernel's cylinder points along Z. partWorld rotates a Y-axis cutter.
    const [x, y, z] = rotation.map(THREE.MathUtils.radToDeg);
    return place(Manifold.cylinder(depth, radius, radius, segments, true), position, [x - 90, y, z]);
  };
  try {
    return build({ Manifold, CrossSection, Mesh, keep, place, extrude, cylinder });
  } finally {
    for (const solid of solids.reverse()) solid.delete();
  }
}

function solidMesh(solid) {
  const status = solid.status();
  if (status !== 'NoError' || solid.isEmpty()) {
    throw new Error('닫힌 솔리드 메시를 생성할 수 없습니다. (' + status + ')');
  }
  const { vertProperties, triVerts } = solid.getMesh();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(vertProperties, 3));
  geometry.setIndex(new THREE.BufferAttribute(triVerts, 1));
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry);
}

function buildSolidMesh(build) {
  return withSolidKernel(context => solidMesh(build(context)));
}

function cornerShape(web) {
  return new THREE.Shape(web.points.map(([x, z]) => new THREE.Vector2(x, -z)));
}

// Use the same profile for the reinforcing solid and its inspection overlay.
export function makeCornerWebGeometry(web, height) {
  const geometry = new THREE.ExtrudeGeometry(cornerShape(web), {
    depth: height, bevelEnabled: false,
  });
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

export function buildShell(preset, settings, parts = []) {
  return buildSolidMesh(ctx => makeShell(preset, settings, parts, ctx));
}

function makeShell(preset, settings, parts, { Manifold, keep, extrude, cylinder }) {
    const { w, l, h, radius } = preset;
    const t = settings.wall;
    const mounting = getFastenerLayout(preset, settings);
    const { centers, bossHeight: height } = mounting;
    const exterior = extrude(roundedRectangle(w, l, radius), h, 0);
    const cavity = extrude(roundedRectangle(w - 2 * t, l - 2 * t, Math.max(0.7, radius - t)), h - t + 3.5, -3.5);
    const walls = keep(exterior.subtract(cavity));
    const posts = centers.map(([x, z]) => cylinder(mounting.radius, height, 40, [x, height / 2, z]));
    const webs = getCornerWebs(preset, settings).map(web => extrude(cornerShape(web), height, 0));
    const body = keep(Manifold.union([walls, ...posts, ...webs]));

    const isScrew = settings.closure === 'screw';
    const boreRadius = isScrew ? COMPACT_SCREW.pilot / 2 : (settings.magnetDiameter + settings.magnetTolerance) / 2;
    const boreDepth = isScrew ? Math.min(8.4, height - 1.5) : settings.magnetDepth + 0.2;
    const bores = centers.map(([x, z]) => cylinder(boreRadius, boreDepth + 0.6, isScrew ? 40 : 48,
      [x, (boreDepth - 0.6) / 2, z]));
    const holes = panelCutters(preset, settings, parts, false, cylinder);
    return keep(Manifold.difference([body, ...bores, ...holes]));
}

function panelCutters(preset, settings, parts, onLid, cylinder) {
  return parts.flatMap(source => {
    if (source.hole <= 0) return [];
    const { part, thickness } = partMount(source, settings);
    if ((part.face === 'lid') !== onLid) return [];
    const { position, rotation } = partWorld(part, preset, thickness);
    return [cylinder(part.hole / 2, thickness + 5, 48, position, rotation)];
  });
}

export function buildLid(preset, settings, parts = []) {
  return buildSolidMesh(ctx => makeLid(preset, settings, parts, ctx));
}

function makeLid(preset, settings, parts, { Manifold, keep, place, extrude, cylinder }) {
    const { w, l, radius } = preset;
    const t = settings.lidThickness;
    const plate = extrude(roundedRectangle(w, l, radius), t, -t);

    // Register the plate against the inner walls with four short, overlapping tabs.
    const tabHeight = TAB_RISE + 0.3;
    const y = TAB_RISE - tabHeight / 2;
    const tabs = getLidTabs(preset, settings).map(({ x, z, width, length }) =>
      place(Manifold.cube([width, tabHeight, length], true), [x, y, z]));
    const lid = keep(Manifold.union([plate, ...tabs]));
    const posts = getFastenerLayout(preset, settings).centers;
    const isScrew = settings.closure === 'screw';
    const boreRadius = isScrew ? COMPACT_SCREW.clearance / 2 : (settings.magnetDiameter + settings.magnetTolerance) / 2;
    const depth = isScrew ? t : settings.magnetDepth + 0.2;
    const bores = posts.map(([x, z]) => cylinder(boreRadius, depth + (isScrew ? 2 : 0.6), isScrew ? 36 : 48,
      [x, -depth / 2 + (isScrew ? 0 : 0.3), z]));
    const holes = panelCutters(preset, settings, parts, true, cylinder);
    return keep(Manifold.difference([lid, ...bores, ...holes]));
}

function sectionPath(section) {
  return section.toPolygons().map(polygon => 'M' + polygon.map(([x, y]) => `${x} ${-y}`).join('L') + 'Z').join('');
}

const MIN_THIN_AREA = 0.005;

function sectionTopology(section, holeTolerance = 0) {
  const contours = section.toPolygons();
  let outside = 0, holes = 0;
  for (const contour of contours) {
    let area = 0;
    for (let i = 0; i < contour.length; i += 1) {
      const [x, y] = contour[i];
      const [nextX, nextY] = contour[(i + 1) % contour.length];
      area += x * nextY - y * nextX;
    }
    if (area > 0) outside += 1;
    else if (-area / 2 > holeTolerance) holes += 1;
  }
  return `${outside}/${holes}`;
}

function nozzleArtwork(original, allowed, artwork, preview, CrossSection, keep) {
  const mode = artwork.thinMode;
  if (!preview && mode !== 'hide' && mode !== 'thicken') return { section: original };

  // A round extrusion line needs a centre path that is at least half a nozzle
  // from the edges. Leave 0.01 mm of total tolerance for equal-width strokes.
  const reach = (artwork.nozzle ?? DEFAULT_ARTWORK_NOZZLE) / 2 - 0.005;
  const offset = (section, distance) => keep(section.offset(distance, 'Round', 2, 32));
  const printable = section => {
    const core = offset(section, -reach);
    const outer = offset(core, reach);
    return keep(CrossSection.intersection(keep(outer.simplify(0.002)), section));
  };
  const originalPrintable = printable(original);
  const thin = keep(CrossSection.difference(original, originalPrintable));
  if (mode === 'hide') return { section: originalPrintable, removed: thin.area() > MIN_THIN_AREA };
  if (mode !== 'thicken' || thin.area() <= MIN_THIN_AREA) return { section: original, thin };

  // Closing finds slots and holes that the widest pair of opposing growth
  // fronts could fill. Keep the original empty region clear during expansion.
  const gapReach = reach * 1.5;
  const closed = offset(offset(original, gapReach), -gapReach);
  const gaps = keep(CrossSection.difference(closed, original));
  const protectedSpace = [offset(gaps, Math.min(0.05, reach / 4))];
  const components = original.decompose().map(keep);
  if (components.length > 1 && components.length <= 128) {
    let occupied = offset(components[0], reach + 0.01);
    for (const component of components.slice(1)) {
      const envelope = offset(component, reach + 0.01);
      const overlap = keep(CrossSection.intersection(occupied, envelope));
      if (!overlap.isEmpty()) protectedSpace.push(overlap);
      occupied = keep(CrossSection.union(occupied, envelope));
    }
  }
  const growthArea = keep(CrossSection.difference([allowed, ...protectedSpace]));
  // A sharp corner on one connected body should not force every other
  // stroke to use a smaller correction.
  const bodies = components.length <= 128 ? components : [original];
  const sourceContours = bodies.map(body => body.toPolygons());
  const growth = growArtworkContours(sourceContours.flat(), artwork.nozzle ?? DEFAULT_ARTWORK_NOZZLE);
  const topologyOf = section => sectionTopology(section, 0.001);
  let contourStart = 0;
  const corrected = bodies.map((body, bodyIndex) => {
    const end = contourStart + sourceContours[bodyIndex].length;
    const profiles = growth.slice(contourStart, end);
    contourStart = end;
    const topology = topologyOf(body);
    for (const scale of [1, 0.75, 0.5, 0.25]) {
      const ribbons = profiles.flatMap(points => points.flatMap(([x, y, dx, dy], index) => {
        const [nx, ny, ndx, ndy] = points[(index + 1) % points.length];
        if (dx === 0 && dy === 0 && ndx === 0 && ndy === 0) return [];
        // Anchor each expansion inside the original edge so it remains joined.
        return [[
          [x - dx * 0.1, y - dy * 0.1], [x + dx * scale, y + dy * scale],
          [nx + ndx * scale, ny + ndy * scale], [nx - ndx * 0.1, ny - ndy * 0.1],
        ]];
      }));
      if (!ribbons.length) return body;
      const outline = keep(CrossSection.ofPolygons(ribbons, 'Positive'));
      const safeGrowth = keep(CrossSection.intersection(outline, growthArea));
      const joined = keep(CrossSection.union(body, safeGrowth));
      const attached = joined.decompose().map(keep).filter(piece => keep(CrossSection.intersection(piece, body)).area() > 0);
      const section = keep(CrossSection.union(attached));
      if (topologyOf(section) === topology) return section;
    }
    return body;
  });
  const section = keep(CrossSection.union(corrected));
  if (topologyOf(section) !== topologyOf(original)) return { section: original, thin };
  const remaining = keep(CrossSection.difference(original, printable(section)));
  return { section, thin: remaining, thickened: section.area() - original.area() > MIN_THIN_AREA };
}

function artworkSection(artwork, CrossSection, keep) {
  const contours = artworkContours(artwork);
  if (artwork.vectorGroups) {
    let index = 0;
    const fills = artwork.vectorGroups.map(({ count, evenOdd }) => {
      const section = keep(CrossSection.ofPolygons(contours.slice(index, index + count), evenOdd ? 'EvenOdd' : 'NonZero'));
      index += count;
      return section;
    });
    return keep(CrossSection.union(fills));
  }
  const mask = keep(CrossSection.ofPolygons(contours, artwork.outline ? 'EvenOdd' : 'NonZero'));
  if (artwork.layers || !artwork.outline) return mask;
  const smooth = keep(CrossSection.ofPolygons(artworkContours(artwork, true), 'EvenOdd'));
  return sectionTopology(smooth) === sectionTopology(mask) ? smooth : mask;
}

export function buildArtwork(preset, parts, artwork, { preview = false, settings, imagePanel = settings?.mountingPanel ?? 'top' } = {}) {
  const onLid = imagePanel === 'lid';
  return withSolidKernel(ctx => {
    const { Manifold, CrossSection, keep, place } = ctx;
    const outline = roundedRectangle(preset.w, preset.l, preset.radius);
    const panel = keep(CrossSection.ofPolygons([outline.getPoints(10).map(({ x, y }) => [x, y])], 'NonZero'));
    const holes = parts.filter(part => imagePanel === (settings?.mountingPanel ?? 'top') && part.face === 'top' && part.hole > 0).map(part => {
      const hole = keep(CrossSection.circle(part.hole / 2 + 0.4, 48));
      return keep(hole.translate([part.u, -part.v]));
    });
    if (onLid && settings.closure === 'screw') {
      for (const [x, z] of getFastenerLayout(preset, settings).centers) {
        const screw = keep(CrossSection.circle(COMPACT_SCREW.headRadius + 0.4, 48));
        holes.push(keep(screw.translate([x, z])));
      }
    }
    const allowed = keep(CrossSection.difference([panel, ...holes]));
    const labels = artwork.captions ?? [];
    const sources = [...labels, ...(artwork.layers ?? [artwork])];
    const inserts = [];
    const originals = [];
    for (const source of sources) {
      const image = artworkSection(originals.length < labels.length ? source : { ...artwork, outline: source.outline }, CrossSection, keep);
      const clipped = keep(CrossSection.intersection(image, allowed));
      originals.push(originals.length ? keep(CrossSection.difference([clipped, ...originals])) : clipped);
    }
    const imageClipped = sources.length > labels.length && originals.slice(labels.length).every(section => section.isEmpty());
    if (originals.every(section => section.isEmpty())) return { clipped: true, layers: [] };
    const base = onLid ? -settings.lidThickness : preset.h;
    const layers = [];
    const occupied = [];
    const regions = [];
    let thinPath = '', removed = false, thickened = false;
    try {
      originals.forEach((original, index) => {
        const colorIndex = index - labels.length;
        const caption = labels[index];
        if (original.isEmpty()) return;
        // Leave every other color's original area reserved when growing strokes.
        const growthArea = artwork.thinMode === 'thicken' && originals.length > 1 ?
          keep(CrossSection.difference([allowed, ...originals.slice(index + 1), ...occupied])) : allowed;
        const result = caption ? { section: original } : nozzleArtwork(original, growthArea, artwork, preview, CrossSection, keep);
        const { section, thin } = result;
        if (preview && thin && thin.area() > MIN_THIN_AREA) thinPath += sectionPath(thin);
        removed ||= Boolean(result.removed);
        thickened ||= Boolean(result.thickened);
        if (section.isEmpty()) return;
        occupied.push(section);
        regions.push({ section, colorIndex, caption });
      });

      const emit = ({ section, colorIndex, caption }, offset = 0, bandDepth) => {
        const backlit = !caption && artwork.backlit;
        const flush = backlit || (caption ?? artwork).flush;
        const requested = bandDepth ?? caption?.relief ?? artwork.depths?.[colorIndex] ?? artwork.relief;
        const thickness = onLid ? settings.lidThickness : settings?.wall ?? 2;
        const depth = backlit ? thickness : flush ? Math.min(requested, thickness - 0.4) : requested;
        const origin = base + (onLid ? -1 : 1) * (flush ? -depth : offset);
        const solid = place(Manifold.extrude(section, depth), [0, origin, 0], [onLid ? 90 : -90, 0, 0]);
        if (flush) inserts.push(solid);
        layers.push({ mesh: solidMesh(solid), path: preview ? sectionPath(section) : '',
          colorIndex, captionColor: caption?.color, offset, depth, volume: section.area() * depth });
      };
      if (artwork.stacked && artwork.layers && !artwork.flush && !artwork.backlit) {
        const images = new Map();
        for (const region of regions) {
          if (region.caption) emit(region);
          else images.set(region.colorIndex, region.section);
        }
        const plan = stackPlan(artwork, [...images.keys()]);
        // A lower band also supports every visible region above it.
        let footprint;
        const bands = [];
        for (const band of [...plan].reverse()) {
          const section = images.get(band.colorIndex);
          footprint = footprint ? keep(CrossSection.union(section, footprint)) : section;
          bands.unshift({ ...band, section: footprint });
        }
        for (const band of bands) emit(band, band.start / 5, band.count / 5);
      } else {
        regions.forEach(region => emit(region));
      }
      let panelMesh;
      if (inserts.length) {
        const panelSolid = (onLid ? makeLid : makeShell)(preset, settings, parts, ctx);
        panelMesh = solidMesh(keep(Manifold.difference([panelSolid, ...inserts])));
      }
      return {
        panelMesh, layers, imageClipped,
        mesh: artwork.layers ? null : layers[0]?.mesh ?? null,
        path: regions.map(({ section }) => preview ? sectionPath(section) : '').join(''),
        thinPath,
        hasThin: Boolean(thinPath),
        removed,
        thickened,
      };
    } catch (error) {
      layers.forEach(({ mesh }) => mesh.geometry.dispose());
      throw error;
    }
  });
}

// Printable M3-ish threaded thumb screw mesh (4 per STL) intended for test prints.
// True fit depends on printer, resin, nozzle, material and slicer calibration.
export function makePrintedScrew() {
  const segments = 48;
  const headR = COMPACT_SCREW.headRadius;
  const headH = COMPACT_SCREW.headHeight;
  const shaftLength = COMPACT_SCREW.shaftLength;
  const pitch = COMPACT_SCREW.pitch;
  const knurled = theta => headR + 0.13 * Math.cos(theta * 12);
  const rings = [
    { y: 0, radius: knurled },
    { y: headH, radius: knurled },
  ];
  const rowCount = 144;
  for (let j = 0; j <= rowCount; j++) {
    const along = shaftLength * j / rowCount;
    rings.push({
      y: headH + along,
      radius: theta => {
        const fraction = ((along / pitch - theta / (2 * Math.PI)) % 1 + 1) % 1;
        const distance = Math.min(fraction, 1 - fraction);
        const ridge = Math.max(0, 1 - distance / 0.32);
        const tip = Math.min(1, Math.max(0.15, (shaftLength - along) / 0.8));
        return 1.23 + 0.27 * ridge * tip;
      },
    });
  }
  const vertices = [];
  const indices = [];
  for (const ring of rings) {
    for (let i = 0; i < segments; i++) {
      const th = 2 * Math.PI * i / segments;
      const r = ring.radius(th);
      vertices.push(r * Math.cos(th), ring.y, r * Math.sin(th));
    }
  }
  for (let j = 0; j < rings.length - 1; j++) {
    for (let i = 0; i < segments; i++) {
      const a = j * segments + i;
      const b = j * segments + (i + 1) % segments;
      const c = (j + 1) * segments + i;
      const d = (j + 1) * segments + (i + 1) % segments;
      indices.push(a, c, b, b, c, d);
    }
  }
  const bottomCenter = vertices.length / 3;
  vertices.push(0, 0, 0);
  const topCenter = vertices.length / 3;
  vertices.push(0, headH + shaftLength, 0);
  const last = (rings.length - 1) * segments;
  for (let i = 0; i < segments; i++) {
    const next = (i + 1) % segments;
    indices.push(bottomCenter, i, next);
    indices.push(topCenter, last + next, last + i);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo);
}

export function makeFourScrews() {
  const group = new THREE.Group();
  const template = makePrintedScrew();
  for (let i = 0; i < 4; i++) {
    const copy = template.clone();
    copy.position.set((i - 1.5) * 10, 0, 0);
    group.add(copy);
  }
  return group;
}

export function exportBinarySTL(object) {
  const exporter = new STLExporter();
  const data = exporter.parse(object, { binary: true });
  return new Blob([data], { type: 'model/stl' });
}

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function toBytes(data) {
  if (data instanceof DataView) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  throw new Error('Unsupported STL exporter result');
}

export function createSTLArchive(shell, lid, mode, prefix, bodyHeight, lidThickness) {
  const exporter = new STLExporter();
  const serialize = (object, up, lift = 0) => {
    // Exact quarter turn, so nominal bed vertices stay at exactly Z=0.
    object.matrixAutoUpdate = false;
    object.matrix.set(
      1, 0, 0, 0,
      0, 0, -up, 0,
      0, up, 0, Math.fround(lift),
      0, 0, 0, 1,
    );
    object.updateMatrixWorld(true);
    return toBytes(exporter.parse(object, { binary: true }));
  };
  // STL is Z-up. Rest the roof and the flat underside of the lid on the bed.
  const files = {
    [`${prefix}_body.stl`]: serialize(shell.clone(), -1, bodyHeight),
    [`${prefix}_bottom_lid.stl`]: serialize(lid.clone(), 1, lidThickness),
  };
  if (mode === 'screw') {
    const screws = makeFourScrews();
    try {
      files[`${prefix}_M3_printable_screw_x4_TEST.stl`] = serialize(screws, 1);
    } finally {
      screws.children[0].geometry.dispose(); // Four instances share this geometry.
    }
  }
  return zipSync(files, { level: 0 });
}

export function modelToSTL(shell, lid, mode, prefix, bodyHeight, lidThickness) {
  const archive = createSTLArchive(shell, lid, mode, prefix, bodyHeight, lidThickness);
  downloadBlob(new Blob([archive], { type: 'application/zip' }), `${prefix}_STL_bundle.zip`);
}

export const FASTENER_SPEC = {
  screwMajor: COMPACT_SCREW.major,
  screwPilot: COMPACT_SCREW.pilot,
  screwClearance: COMPACT_SCREW.clearance,
  postRadius: COMPACT_SCREW.postRadius,
};

function meshXml(mesh, id, mat, name) {
  const { attributes: { position }, index } = mesh.geometry;
  const vertices = [];
  const triangles = [];
  for (let i = 0; i < position.count; i += 1) {
    vertices.push('<vertex x="'+position.getX(i)+'" y="'+(-position.getZ(i))+'" z="'+position.getY(i)+'"/>');
  }
  for (let i = 0; i < index.count; i += 3) {
    triangles.push('<triangle v1="'+index.getX(i)+'" v2="'+index.getX(i + 1)+'" v3="'+index.getX(i + 2)+'"/>');
  }
  return '<object id="'+id+'" type="model" name="'+name+'" pid="1" pindex="'+mat+'"><mesh><vertices>'+vertices.join('')+'</vertices><triangles>'+triangles.join('')+'</triangles></mesh></object>';
}

export function create3MFArchive(shell, lid, relief = null, color = null, mountingPanel = 'top') {
  // Keep the actual assembly coordinates in the 3MF, unlike separate STL
  // files which are arranged independently for printing.
  const layers = Array.isArray(relief) ? relief : relief ? [{ mesh: relief, color }] : [];
  const artworkParts = layers.map((layer, index) => ({ ...layer, id: index + 4, material: index + 2,
    name: layer.colorIndex < 0 ? `Knob Text ${-layer.colorIndex}` : layer.colorIndex === undefined ? 'Artwork' : `Artwork ${layer.colorIndex + 1}` }));
  const artworkMaterial = artworkParts.map(part => `<base name="${part.name}" displaycolor="${artworkColor(part.color)}FF"/>`).join('');
  let artworkObjects = artworkParts.map(part => meshXml(part.mesh, part.id, part.material, part.name)).join('');
  let nextId = artworkParts.length + 4;
  const items = ['top', 'lid'].map((panel, index) => {
    const baseId = index + 2;
    const attached = artworkParts.filter(part => (part.panel ?? mountingPanel) === panel);
    if (!attached.length) return baseId;
    const id = nextId++;
    const components = [baseId, ...attached.map(part => part.id)].map(ref => `<component objectid="${ref}"/>`).join('');
    artworkObjects += `<object id="${id}" type="model" name="${index ? 'Bottom lid' : 'Enclosure'} with artwork"><components>${components}</components></object>`;
    return id;
  });
  const model = '<?xml version="1.0" encoding="UTF-8"?>' +
    '<model unit="millimeter" xml:lang="ko-KR" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">' +
    '<metadata name="Title">PEDALFORM enclosure assembly</metadata><resources>' +
    '<basematerials id="1"><base name="Enclosure" displaycolor="#8CA4A5FF"/><base name="Bottom lid" displaycolor="#6B888BFF"/>' + artworkMaterial + '</basematerials>' +
    meshXml(shell, 2, 0, 'Enclosure') + meshXml(lid, 3, 1, 'Bottom lid') + artworkObjects +
    `</resources><build><item objectid="${items[0]}"/><item objectid="${items[1]}"/></build></model>`;
  const files = {
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" Target="/3D/3dmodel.model"/></Relationships>'),
    '3D/3dmodel.model': strToU8(model),
  };
  return zipSync(files, { level: 6 });
}

export function export3MF(shell, lid, prefix, relief, color, mountingPanel) {
  const archive = create3MFArchive(shell, lid, relief, color, mountingPanel);
  downloadBlob(new Blob([archive],{type:'model/3mf'}),prefix+'_Bambu_Studio.3mf');
}

export function buildPCBOverlap({ preset, settings, parts, boards, obstacles, checkCase }) {
  return withSolidKernel(ctx => {
    const solids = checkCase ? [makeShell(preset, settings, parts, ctx), makeLid(preset, settings, parts, ctx)] : [];
    return intersectionVertices(ctx, boards, solids, obstacles);
  });
}
