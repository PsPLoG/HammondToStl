// Local side v increases toward the lid. Side u follows world Z on both walls.
export function netMatrix(face, { w, l, h }, panel) {
  const sign = panel === 'lid' ? -1 : 1;
  const dx = (w + h) / 2 + 2;
  const dy = (l + h) / 2 + 2;
  switch (face) {
    case 'front': return [1, 0, 0, 1, 0, sign * dy];
    case 'back': return [1, 0, 0, -1, 0, -sign * dy];
    case 'left': return [0, sign, -sign, 0, -dx, 0];
    case 'right': return [0, sign, sign, 0, dx, 0];
    default: return [1, 0, 0, 1, 0, 0];
  }
}

// The inverse of the orthogonal linear part is its transpose.
export function netDelta([a,b,c,d], x, y) {
  return [a*x + b*y, c*x + d*y];
}

// Rotate the shell layout 180° about X. The main panel already uses
// exterior coordinates, while wall holes use physical shell coordinates.
export function flipWallPart(part) {
  const negate = value => value === 0 ? 0 : -value;
  switch (part.face) {
    case 'left':
    case 'right':
      return { ...part, u: negate(part.u), v: negate(part.v) };
    case 'front':
    case 'back':
      return { ...part, face: part.face === 'front' ? 'back' : 'front', v: negate(part.v) };
    default:
      return part;
  }
}
