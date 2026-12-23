import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildPCBOverlap, buildArtwork, buildLid, buildShell } from './geometry.js';

function serialize(geometry, transfers) {
  const position = geometry.attributes.position.array;
  const normal = geometry.attributes.normal.array;
  const index = geometry.index?.array;
  transfers.push(position.buffer, normal.buffer);
  if (index) transfers.push(index.buffer);
  return { position, normal, index };
}

self.onmessage = async ({ data: { id, kind, preset, settings, parts, artwork, imagePanel, boards, obstacles, checkCase } }) => {
  const geometries = [];
  const transfers = [];
  try {
    let result;
    if (kind === 'pcb') {
      const vertices = await buildPCBOverlap({ preset, settings, parts, boards, obstacles, checkCase });
      transfers.push(vertices.buffer);
      result = { vertices };
    } else if (kind === 'case') {
      const shell = (await buildShell(preset, settings, parts)).geometry;
      geometries.push(shell);
      const lid = (await buildLid(preset, settings, parts)).geometry;
      geometries.push(lid);
      result = { shell: serialize(shell, transfers), lid: serialize(lid, transfers) };
    } else {
      const { mesh: legacyMesh, panelMesh, layers, ...graphic } = await buildArtwork(preset, parts, artwork, { preview: true, settings, imagePanel });
      geometries.push(...layers.map(({ mesh }) => mesh.geometry));
      const previews = layers.map(({ mesh, ...layer }) => {
        const smooth = toCreasedNormals(mesh.geometry, Math.PI / 3);
        geometries.push(smooth);
        return { ...layer, geometry: serialize(smooth, transfers) };
      });
      if (panelMesh) geometries.push(panelMesh.geometry);
      result = { ...graphic, layers: previews, panel: panelMesh && serialize(panelMesh.geometry, transfers) };
    }
    self.postMessage({ id, result }, transfers);
  } catch (error) {
    self.postMessage({ id, error: error.message });
  } finally {
    geometries.forEach(geometry => geometry.dispose());
  }
};
