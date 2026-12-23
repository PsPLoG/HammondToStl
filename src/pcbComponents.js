// Illustrative package envelopes in mm, not manufacturer footprints.
const packages = [
  { type: 'relay', name: '릴레이', width: 10, length: 15, heights: [12, 15, 18, 21], color: '#285ba1' },
  { type: 'film', name: '필름 콘덴서', width: 8, length: 4, heights: [6, 8, 10, 12], color: '#d35731' },
  { type: 'dip', name: 'DIP-8', width: 8, length: 10, heights: [4, 5], color: '#252a32' },
  { type: 'resistor', name: '칩 저항', width: 3.2, length: 1.6, heights: [0.6, 0.8], color: '#33343a' },
  { type: 'trim', name: '트리머', width: 5, length: 5, heights: [4, 6, 8], color: '#178cb6' },
];

export const DEFAULT_COMPONENT_LIMIT = 12;

export function randomComponents({ width, length, seed, maxComponentHeight = DEFAULT_COMPONENT_LIMIT }) {
  // A saved seed reproduces the same design after reload, undo and translation.
  let state = seed >>> 0;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const pick = items => items[Math.floor(random() * items.length)];
  const count = Math.min(36, Math.ceil(width * length / 125));
  const result = [];
  for (let attempt = 0; attempt < count * 40 && result.length < count; attempt++) {
    const spec = attempt < packages.length ? packages[attempt] : pick(packages);
    const rotated = random() < 0.5;
    const w = rotated ? spec.length : spec.width;
    const l = rotated ? spec.width : spec.length;
    if (width < w + 1.6 || length < l + 1.6) continue;
    const x = (random() - 0.5) * (width - w - 1.6);
    const z = (random() - 0.5) * (length - l - 1.6);
    if (result.some(p => Math.abs(x-p.x) < (w+p.width)/2 + 0.8 &&
      Math.abs(z-p.z) < (l+p.length)/2 + 0.8)) continue;
    result.push({ ...spec, x, z, width: w, length: l, rotated, height: Math.min(maxComponentHeight, pick(spec.heights)) });
  }
  return result;
}

export function tallest(parts) {
  return parts.reduce((best, p) => !best || p.height > best.height ? p : best, null);
}
