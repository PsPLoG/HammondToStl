import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeArtwork } from '../src/artwork.js';
import { traceColorArtwork } from '../src/artworkPalette.js';
import { estimateChanges, stackPlan } from '../src/colorStack.js';
import { buildArtwork } from '../src/geometry.js';
import { DEFAULT_SETTINGS, ENCLOSURES } from '../src/presets.js';

const preset = ENCLOSURES['1590B'];
const image = sanitizeArtwork({
  stacked: true, order: [2, 0, 1], depths: [0.2, 0.6, 0.4],
  colors: ['#000000', '#ffffff', '#123456'],
  width: 30, maskWidth: 30, maskHeight: 10,
  layers: [0, 10, 20].map(x => ({ outline: [[x,0,x+10,0,x+10,10,x,10]] })),
}, preset);

for (const mountingPanel of ['top', 'lid']) {
  test('color bands share faces and support all higher colors on ' + mountingPanel, async () => {
    const settings = { ...DEFAULT_SETTINGS, mountingPanel };
    const lid = mountingPanel === 'lid';
    const base = lid ? -settings.lidThickness : preset.h;
    for (const preview of [true, false]) {
      const { layers } = await buildArtwork(preset, [], image, { preview, settings });
      assert.deepEqual(layers.map(l => l.colorIndex), [2, 0, 1]);
      assert.deepEqual(layers.map(l => Math.round(l.volume)), [120, 40, 60]);
      let previous = base;
      for (const { mesh, depth, path } of layers) {
        mesh.geometry.computeBoundingBox();
        const { min, max } = mesh.geometry.boundingBox;
        assert.ok(Math.abs(previous - (lid ? max.y : min.y)) < 1e-5);
        previous += (lid ? -depth : depth);
        assert.ok(Math.abs(previous - (lid ? min.y : max.y)) < 1e-5);
        assert.equal(!!path, preview);
        mesh.geometry.dispose();
      }
    }
  });
}

test('reloaded stack order, invalid permutations and clipped colors', () => {
  assert.deepEqual(stackPlan(sanitizeArtwork(JSON.parse(JSON.stringify(image)), preset)), stackPlan(image));
  assert.deepEqual(sanitizeArtwork({ ...image, order: [0,0,2] }, preset).order, [0,1,2]);
  assert.deepEqual(stackPlan(image, [0,1]).map(l => l.start), [0,1]);
});

test('purge estimate counts transitions, not every layer or the initial load', () => {
  const colors = { ...image, depths: [0.6,0.6,0.6] };
  const result = estimateChanges(colors, [0,1,2], 400);
  assert.equal(result.raised.swaps, 6);
  assert.deepEqual(result.stacked, { swaps: 2, grams: 0.992 });
  assert.equal(estimateChanges({ ...colors, colors: ['#ffffff','#FFFFFF','#FFFFFF'] }, [0,1,2], 400).stacked.swaps, 0);
});

test('white background can be retained under dark text', () => {
  const pixels = { width: 2, height: 1, data: [255,255,255,255,0,0,0,255] };
  assert.equal(traceColorArtwork(pixels).colors.length, 1);
  assert.equal(traceColorArtwork(pixels, 'dominant', true).colors.length, 2);
});
