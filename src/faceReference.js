import { clearanceDiameter } from './hardwarePresets.js';

const tenth = n => Math.round(n * 10) / 10;

export function faceScreenClearances(part, dim) {
  const { u, v } = part;
  const r = clearanceDiameter(part) / 2;
  return {
    left: tenth(dim.width / 2 + u - r),
    right: tenth(dim.width / 2 - u - r),
    top: tenth(dim.height / 2 + v - r),
    bottom: tenth(dim.height / 2 - v - r),
  };
}

// Y=0 at the mating plane of the bottom plate and shell (not the
// detached plate's lower surface); positive Y points toward the roof.
export function lidDatumHeight(part, preset) {
  if (part.face === 'top') return null;
  return tenth(preset.h / 2 - part.v);
}

export function lidDatumScreenY(face, preset) {
  if (face === 'top') return null;
  return preset.h / 2;
}
