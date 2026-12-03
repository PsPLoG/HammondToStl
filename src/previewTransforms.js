export function previewCameraPose({ w, h, l }, flipped = false) {
  const elevation = h * 3.2;
  return {
    target: [0, h / 2, 0],
    position: [w * 1.7, h / 2 + (flipped ? -elevation : elevation), l * (flipped ? -1.65 : 1.65)],
    up: [0, flipped ? -1 : 1, 0],
  };
}
