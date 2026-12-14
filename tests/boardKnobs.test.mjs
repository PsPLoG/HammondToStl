import test from 'node:test';
import assert from 'node:assert/strict';
import { knobGroups, boardKnobPlan } from '../src/boardKnobs.js';
import { DEFAULT_PARTS, DEFAULT_SETTINGS } from '../src/presets.js';

test('all PedalParts knob templates retain centre offsets, angles and fixed hardware', () => {
  const fixed = DEFAULT_PARTS.filter(p => p.type !== 'potentiometer');
  for (const [index, total] of [1, 2, 5, 4, 6, 2, 2].entries()) {
    const boards = knobGroups.get(index + 1);
    const shapes = boards.map(b => JSON.stringify(b.points.map(([x, y]) => [x, y])));
    assert.equal(new Set(shapes).size, total);
    assert.equal(boards.length, total);
    for (const board of boards) {
      const result = boardKnobPlan(board, DEFAULT_PARTS, DEFAULT_SETTINGS, () => true);
      assert.deepEqual(result.parts.slice(0, fixed.length), fixed);
      const pots = result.parts.slice(fixed.length);
      assert.equal(pots.length, index + 1);
      board.points.forEach(([x,y,angle], i) => {
        assert.equal(pots[i].u, x);
        assert.ok(Math.abs(pots[i].v - pots[0].v - (y - board.points[0][1])) < 1e-6);
        assert.equal(pots[i].potAngle, angle);
        assert.equal(pots[i].hole, 7);
      });
    }
  }
  assert.equal(knobGroups.get(5).length, 6);
  assert.deepEqual([...knobGroups.get(6).values()].map(g => g.height), [27, 28]);
});
