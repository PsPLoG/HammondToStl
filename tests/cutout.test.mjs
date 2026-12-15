import test from 'node:test';
import assert from 'node:assert/strict';
import { cutoutMask } from '../src/cutout.js';
import { traceColorArtwork } from '../src/artworkPalette.js';
import { sanitizeArtwork } from '../src/artwork.js';
import { buildArtwork } from '../src/geometry.js';
import { getPreset } from '../src/presets.js';

const blue = [69,143,204,255];
const ink = [18,23,48,255];
function pixels(width, height, color) {
  const data = new Uint8ClampedArray(width*height*4);
  for (let i=0;i<width*height;i++) data.set(color(i%width, Math.floor(i/width)), 4*i);
  return { data, width, height };
}
const pick = (x,y) => ({ tool:'pick', points:[[x,y]] });
const stroke = (tool,x,y) => ({ tool, radius:1, points:[[x,y]] });

test('click stops at closed outlines even when the subject matches the background', () => {
  const image = pixels(15, 15, (x,y) => Math.max(Math.abs(x-7),Math.abs(y-7)) === 4 ? ink : blue);
  const mask = cutoutMask(image, [pick(0,0)], {smooth:0});
  assert.equal(mask[0],0);
  assert.equal(mask[7*15+7],255);
  assert.equal(mask[7*15+3],255);
  const both = cutoutMask(image, [pick(0,0),pick(7,7)], {smooth:0});
  assert.equal(both[7*15+7],0);
  assert.equal(both[7*15+3],255);
});

test('protection, erasure and smoothing respect transparent source pixels', () => {
  const image = pixels(20,20,(x,y) => x === 0 ? [0,0,0,0] : x < 10 ? blue : ink);
  const mask = cutoutMask(image,[pick(2,1),stroke('keep',5,10),stroke('erase',15,10),stroke('keep',0,1)]);
  assert.equal(mask[205],255);
  assert.equal(mask[215],0);
  assert.equal(mask[20],0);
  assert.ok(mask[89] > 0 && mask[89] < 128);
  assert.ok(mask[90] > 128 && mask[90] < 255);
});

test('graph cut chooses a contrast edge in a varying background', () => {
  const image = pixels(30,16, x => x < 15 ? [100+x,100+x,100+x,255] : [145,145,145,255]);
  const mask = cutoutMask(image,[pick(0,0)], {smooth:0,tolerance:14,edge:.5});
  assert.equal(mask[14],0);
  assert.equal(mask[15],255);
});

test('smoothed multicolor outlines still produce closed meshes', async () => {
  const image = pixels(24,24,(x,y) => x+y<10 ? [0,0,0,0] : x<12 ? blue : ink);
  const raw = traceColorArtwork(image,'dominant',true,3);
  const art = sanitizeArtwork({ ...raw, width:30 });
  const result = await buildArtwork(getPreset('1590B'), [], art);
  assert.equal(result.layers.length,2);
  result.layers.forEach(l => l.mesh.geometry.dispose());
});
