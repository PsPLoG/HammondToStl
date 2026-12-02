import { Matrix4 } from 'three';

// The lid and every mounted object share this rigid preview transform.
export function previewAssemblyMatrix(height, flipped = false) {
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
