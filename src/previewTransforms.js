import { Matrix4 } from 'three';

// Flip the shell and lid about the midpoint of the shell.
export function enclosurePreviewMatrix(height, flipped = false) {
  const matrix = new Matrix4();
  if (flipped) {
    matrix.set(
      1, 0, 0, 0,
      0, -1, 0, height,
      0, 0, -1, 0,
      0, 0, 0, 1,
    );
  }
  return matrix;
}
