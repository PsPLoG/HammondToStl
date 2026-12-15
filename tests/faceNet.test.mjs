import test from 'node:test';
import assert from 'node:assert/strict';
import { netMatrix, netDelta, flipWallPart } from '../src/faceNet.js';

for (const panel of ['top','lid']) {
  test(panel + ' net aligns mounting edges and reverses screen movement', () => {
    const s = panel === 'top' ? 1 : -1;
    const preset = { w:60, l:100, h:30 };
    for (const [face, expected] of Object.entries({
      front:[7,52*s], back:[7,-52*s], left:[-32,7*s], right:[32,7*s],
    })) {
      const m = netMatrix(face,preset,panel);
      const [a,b,c,d,x,y] = m;
      assert.deepEqual([x+a*7-c*15*s,y+b*7-d*15*s], expected);
      assert.deepEqual(netDelta(m,a*2+c*3,b*2+d*3),[2,3]);
    }
  });
}

test('switching panels keeps each drilled center fixed in the net and round trips', () => {
  const preset = { w:94, l:119.5, h:31 };
  function screen(part, panel) {
    const [a,b,c,d,x,y] = netMatrix(part.face,preset,panel);
    return [x+a*part.u+c*part.v, y+b*part.u+d*part.v];
  }
  for (const face of ['top','left','right','front','back']) {
    for (const [u,v] of [[23.4,-4.2],[-16,0],[0,0]]) {
      const part = { id:'jack', face, u, v, hole:12 };
      const flipped = flipWallPart(part);
      assert.deepEqual(screen(flipped,'lid'),screen(part,'top'));
      assert.deepEqual(flipWallPart(flipped),part);
    }
  }
});
