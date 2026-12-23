import { colorOrder } from './colorStack.js';
import { ARTWORK_SAMPLE_SIZE, MAX_ARTWORK_VERTICES, traceImageOutline, validImageOutline } from './artworkOutline.js';
import { ARTWORK_PALETTE_METHODS, traceColorArtwork } from './artworkPalette.js';

const DEFAULT_COLOR = '#e4aa48';
export const ARTWORK_NOZZLES = [0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.8, 1];
export const DEFAULT_ARTWORK_NOZZLE = 0.4;
export const ARTWORK_RESOLUTIONS = [ARTWORK_SAMPLE_SIZE, 384, 192, 96];
export const DEFAULT_ARTWORK_IMPORT = { colorLimit: 4, resolution: 384, paletteMethod: 'dominant' };

export function artworkImportOptions(artwork) {
  return {
    keepWhite: artwork?.keepWhite === true,
    colorLimit: artwork && !artwork.layers ? 1 : DEFAULT_ARTWORK_IMPORT.colorLimit,
    resolution: artwork?.resolution ?? DEFAULT_ARTWORK_IMPORT.resolution,
    paletteMethod: artwork?.paletteMethod ?? DEFAULT_ARTWORK_IMPORT.paletteMethod,
  };
}

export function artworkColor(value) {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value : DEFAULT_COLOR;
}

function artworkAspect(artwork) {
  return artwork.rows ? artwork.rows.length / artwork.rows[0].length : artwork.maskHeight / artwork.maskWidth;
}

export function artworkHeight(artwork) {
  return artwork.width * artworkAspect(artwork);
}

// Keep placement independent of the enclosure. The panel cuts the visible area.
export function fitArtwork(artwork) {
  return {
    ...artwork,
    width: Number.isFinite(artwork.width) ? Math.max(0.1, artwork.width) : 30,
    u: Number.isFinite(artwork.u) ? artwork.u : 0,
    v: Number.isFinite(artwork.v) ? artwork.v : 0,
  };
}

export function sanitizeArtwork(raw) {
  if (!raw) return null;
  let image;
  if (raw.layers !== undefined) {
    const { layers, colors, maskWidth, maskHeight } = raw;
    if (!Array.isArray(layers) || !layers.length || layers.length > 4 ||
        !Array.isArray(colors) || colors.length !== layers.length ||
        !layers.every(layer => layer && validImageOutline({ outline: layer.outline, maskWidth, maskHeight })) ||
        layers.flatMap(layer => layer.outline).reduce((count, contour) => count + contour.length, 0) > MAX_ARTWORK_VERTICES * 2) return null;
    image = { layers: layers.map(({ outline }) => ({ outline })), colors: colors.map(artworkColor), maskWidth, maskHeight };
  } else if (validImageOutline(raw)) {
    const { outline, maskWidth, maskHeight } = raw;
    image = { outline, maskWidth, maskHeight };
    if (raw.vectorGroups) image.vectorGroups = raw.vectorGroups;
  } else {
    const rows = raw.rows;
    if (!Array.isArray(rows) || !rows.length || rows.length > 96 ||
        !rows.every(row => typeof row === 'string' && /^[01]{1,96}$/.test(row) && row.length === rows[0].length) ||
        !rows.some(row => row.includes('1'))) return null;
    image = { rows };
  }
  return fitArtwork({
    ...image,
    width: Number(raw.width) || 30,
    u: Number(raw.u) || 0,
    v: Number(raw.v) || 0,
    relief: Math.min(2, Math.max(0.2, Number(raw.relief) || 0.6)),
    flush: raw.flush === true || raw.backlit === true,
    backlit: raw.backlit === true,
    ...(image.layers && {
      stacked: image.layers.length > 1 && !raw.flush && !raw.backlit && raw.stacked === true,
      keepWhite: raw.keepWhite === true,
      ...(Number.isInteger(raw.fillIndex) && image.layers[raw.fillIndex] && { fillIndex: raw.fillIndex }),
      order: colorOrder({ colors: image.colors, order: raw.order }),
    }),
    ...(image.layers && Array.isArray(raw.depths) && { depths: image.layers.map((_, i) =>
      Math.min(2, Math.max(0.2, Number(raw.depths[i]) || Number(raw.relief) || 0.6))) }),
    color: artworkColor(raw.color),
    ...(ARTWORK_RESOLUTIONS.includes(raw.resolution) && { resolution: raw.resolution }),
    ...(ARTWORK_PALETTE_METHODS.includes(raw.paletteMethod) && { paletteMethod: raw.paletteMethod }),
    nozzle: ARTWORK_NOZZLES.includes(Number(raw.nozzle)) ? Number(raw.nozzle) : DEFAULT_ARTWORK_NOZZLE,
    thinMode: ['warn', 'hide', 'thicken'].includes(raw.thinMode) ? raw.thinMode : raw.hideThin === true ? 'hide' : 'warn',
  });
}

export async function readArtwork(file, preset, { colorLimit, resolution, paletteMethod, keepWhite, smoothing } = DEFAULT_ARTWORK_IMPORT) {
  if (!/\.(png|jpe?g|webp|svg)$/i.test(file.name) || file.size > 10 * 1024 * 1024) {
    throw new Error('10 MB 이하의 PNG, JPG, WebP 또는 SVG를 선택하세요.');
  }
  const width = Math.min(30, preset.w * 0.6);
  if (colorLimit === 1 && /\.svg$/i.test(file.name)) {
    try {
      const { readVectorArtwork } = await import('./artworkVector.js');
      const vector = readVectorArtwork(await file.text());
      const artwork = vector && sanitizeArtwork({ ...vector, width, resolution, paletteMethod }, preset);
      if (artwork) return artwork;
    } catch {
      // A browser-renderable SVG may use features outside the vector subset.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = resolution / Math.max(image.naturalWidth, image.naturalHeight);
    const samplingScale = colorLimit === 1 ? scale : Math.min(1, scale);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * samplingScale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * samplingScale));
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const traced = colorLimit === 1 ? traceImageOutline(pixels) : traceColorArtwork(pixels, paletteMethod, keepWhite, smoothing);
    const artwork = traced && sanitizeArtwork({ ...traced, width, resolution, paletteMethod, keepWhite }, preset);
    if (!artwork) throw new Error('이미지에서 인쇄할 도형을 찾지 못했습니다.');
    return artwork;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function smoothContour(points) {
  if (points.length < 6) return points;
  const sample = (index, direction) => {
    // Outline coordinates use sixteenths of a pixel.
    let remaining = 40;
    let [x, y] = points[index];
    for (let step = 1; step < Math.min(points.length, 9); step += 1) {
      const next = (index + direction * step + points.length) % points.length;
      const [nx, ny] = points[next];
      const distance = Math.hypot(nx - x, ny - y);
      if (distance >= remaining) {
        const t = remaining / distance;
        return [x + (nx - x) * t, y + (ny - y) * t];
      }
      remaining -= distance;
      x = nx;
      y = ny;
    }
    return [x, y];
  };
  return points.map(([x, y], index) => {
    const [ax, ay] = sample(index, -1);
    const [bx, by] = sample(index, 1);
    const angle = (ax - x) * (bx - x) + (ay - y) * (by - y);
    if (angle > -0.65 * Math.hypot(ax - x, ay - y) * Math.hypot(bx - x, by - y)) return [x, y];
    const dx = (ax + bx) / 2 - x, dy = (ay + by) / 2 - y;
    const scale = Math.min(0.65, 6 / Math.hypot(dx, dy));
    return [x + dx * scale, y + dy * scale];
  });
}

export function artworkContours(artwork, smooth = false) {
  if (artwork.outline) {
    const { maskWidth, maskHeight } = artwork;
    const scale = artwork.width / maskWidth;
    const left = artwork.u - artwork.width / 2;
    const top = artwork.v - maskHeight * scale / 2;
    return artwork.outline.map(contour => {
      const points = [];
      for (let i = 0; i < contour.length; i += 2) {
        points.push([contour[i], contour[i + 1]]);
      }
      return (smooth ? smoothContour(points) : points).map(([x, y]) => [left + x * scale, -top - y * scale]);
    });
  }

  const pixel = artwork.width / artwork.rows[0].length;
  const left = artwork.u - artwork.width / 2;
  const top = artwork.v - artwork.rows.length * pixel / 2;
  return artwork.rows.flatMap((row, index) => [...row.matchAll(/1+/g)].map(run => {
    const x = left + run.index * pixel;
    const y = -top - index * pixel;
    const right = x + run[0].length * pixel;
    return [[x, y], [x, y - pixel], [right, y - pixel], [right, y]];
  }));
}

export function artworkSourcePaths(source) {
  if (source.layers) {
    return source.layers.flatMap(({ outline }, colorIndex) => artworkSourcePaths({
      outline, maskWidth: source.maskWidth, maskHeight: source.maskHeight,
    }).map(path => ({ ...path, colorIndex })));
  }
  const contours = artworkContours({ ...source, width: 1, u: 0, v: 0 });
  let index = 0;
  const groups = source.vectorGroups ?? [{ count: contours.length, evenOdd: Boolean(source.outline) }];
  return groups.map(({ count, evenOdd }) => {
    const path = contours.slice(index, index + count)
      .map(points => 'M' + points.map(([x, y]) => `${x} ${-y}`).join('L') + 'Z').join('');
    index += count;
    return { path, fillRule: evenOdd ? 'evenodd' : 'nonzero' };
  });
}
