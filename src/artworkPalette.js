import { ARTWORK_COMPLEXITY_ERROR, MAX_ARTWORK_VERTICES } from './artworkOutline.js';

const DIRECTIONS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const PALETTE_LIMIT = 4;

function colorDistance(a, b) {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

function nearestColor(color, palette) {
  let nearest = 0;
  let shortest = colorDistance(color, palette[0]);
  for (let i = 1; i < palette.length; i += 1) {
    const distance = colorDistance(color, palette[i]);
    if (distance < shortest) {
      shortest = distance;
      nearest = i;
    }
  }
  return nearest;
}

export function keepArtworkColors(next, previous, edited, fallback) {
  const rgb = color => [1, 3, 5].map(index => Number.parseInt(color.slice(index, index + 2), 16));
  const distances = next.flatMap((color, newIndex) => previous.map((oldColor, oldIndex) => ({
    newIndex, oldIndex, distance: colorDistance(rgb(color), rgb(oldColor)),
  }))).sort((a, b) => a.distance - b.distance);
  const colors = fallback === undefined ? [...next] : next.map(() => fallback);
  const matched = new Set(), used = new Set();
  for (const { newIndex, oldIndex, distance } of distances) {
    if (distance > 64 ** 2 || matched.has(newIndex) || used.has(oldIndex)) continue;
    matched.add(newIndex);
    used.add(oldIndex);
    if (edited[oldIndex] !== previous[oldIndex]) colors[newIndex] = edited[oldIndex];
  }
  return colors;
}

function dominantPalette(bins, minDistance = 28 ** 2) {
  const palette = [bins.reduce((largest, bin) => bin.count > largest.count ? bin : largest).color];
  while (palette.length < PALETTE_LIMIT) {
    let best, score = 0;
    for (const { color, count } of bins) {
      const distance = colorDistance(color, palette[nearestColor(color, palette)]);
      if (distance < minDistance || distance * count <= score) continue;
      best = color;
      score = distance * count;
    }
    if (!best) break;
    palette.push(best);
  }
  return palette;
}

function addColor(target, { count, sum }) {
  target.count += count;
  for (let channel = 0; channel < 3; channel += 1) target.sum[channel] += sum[channel];
  return target;
}

function meanColor({ count, sum }) {
  return sum.map(channel => channel / count);
}

function colorBox(bins) {
  const min = [255, 255, 255], max = [0, 0, 0];
  const total = { count: 0, sum: [0, 0, 0] };
  for (const bin of bins) {
    addColor(total, bin);
    for (let channel = 0; channel < 3; channel += 1) {
      min[channel] = Math.min(min[channel], bin.color[channel]);
      max[channel] = Math.max(max[channel], bin.color[channel]);
    }
  }
  const ranges = max.map((value, channel) => value - min[channel]);
  const spread = Math.max(...ranges);
  return { bins, total, spread, channel: ranges.indexOf(spread) };
}

function medianCutPalette(bins) {
  const boxes = [colorBox(bins)];
  while (boxes.length < PALETTE_LIMIT) {
    const box = boxes.reduce((widest, current) => current.spread > widest.spread ? current : widest);
    if (!box.spread) break;
    // Split along the widest RGB channel, at the median by pixel count.
    const sorted = [...box.bins].sort((a, b) => a.color[box.channel] - b.color[box.channel]);
    let count = 0, split = 0;
    do {
      count += sorted[split].count;
      split += 1;
    } while (count < box.total.count / 2 && split < sorted.length - 1);
    boxes.splice(boxes.indexOf(box), 1, colorBox(sorted.slice(0, split)), colorBox(sorted.slice(split)));
  }
  return boxes.map(box => meanColor(box.total));
}

function kMeansPalette(bins) {
  let palette = dominantPalette(bins, 0);
  // Weight each histogram bin by its pixel count and keep initialization deterministic.
  for (let i = 0; i < 12; i += 1) {
    const clusters = palette.map(() => ({ count: 0, sum: [0, 0, 0] }));
    for (const bin of bins) addColor(clusters[nearestColor(bin.color, palette)], bin);
    const next = clusters.map((cluster, index) => cluster.count ? meanColor(cluster) : palette[index]);
    const settled = next.every((color, index) => colorDistance(color, palette[index]) < 0.01);
    palette = next;
    if (settled) break;
  }
  return palette;
}

const paletteMethods = { dominant: dominantPalette, medianCut: medianCutPalette, kMeans: kMeansPalette };
export const ARTWORK_PALETTE_METHODS = Object.keys(paletteMethods);

function traceLayer(labels, width, height, label, left, top, countVertices) {
  // Trace the edges of occupied cells. Adjacent colors share the same pixel
  // edges, including at junctions where three or four colors meet.
  const stride = width + 1;
  const edges = new Uint8Array(stride * (height + 1));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = y * width + x;
      if (labels[pixel] !== label) continue;
      const vertex = y * stride + x;
      if (!y || labels[pixel - width] !== label) edges[vertex] |= 1;
      if (x === width - 1 || labels[pixel + 1] !== label) edges[vertex + 1] |= 2;
      if (y === height - 1 || labels[pixel + width] !== label) edges[vertex + stride + 1] |= 4;
      if (!x || labels[pixel - 1] !== label) edges[vertex + stride] |= 8;
    }
  }
  const outline = [];
  const steps = DIRECTIONS.map(([x, y]) => x + y * stride);
  for (let start = 0; start < edges.length; start += 1) {
    while (edges[start]) {
      const firstDirection = DIRECTIONS.findIndex((_, i) => edges[start] & (1 << i));
      const contour = [];
      let vertex = start, direction = firstDirection;
      do {
        edges[vertex] ^= 1 << direction;
        vertex += steps[direction];
        // At a diagonal contact, turn right to follow the same occupied cell.
        const available = edges[vertex] | (vertex === start ? 1 << firstDirection : 0);
        const right = (direction + 1) % 4;
        const next = available & (1 << right) ? right : available & (1 << direction) ? direction : (direction + 3) % 4;
        if (next !== direction) {
          countVertices();
          contour.push(vertex % stride - left, Math.floor(vertex / stride) - top);
        }
        direction = next;
      } while (vertex !== start || direction !== firstDirection);
      outline.push(contour);
    }
  }
  return { outline };
}

export function traceColorArtwork({ data, width, height }, method) {
  const useAlpha = data.some((value, index) => index % 4 === 3 && value < 128);
  const labels = new Int16Array(width * height).fill(-1);
  const binIds = new Int16Array(32768).fill(-1);
  const bins = [];
  let left = width, top = height, right = 0, bottom = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = y * width + x;
      const offset = pixel * 4;
      const r = data[offset], g = data[offset + 1], b = data[offset + 2], a = data[offset + 3];
      if (a < 128 || (!useAlpha && Math.min(r, g, b) >= 240)) continue;
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      if (binIds[key] === -1) {
        binIds[key] = bins.length;
        bins.push({ sum: [0, 0, 0], count: 0 });
      }
      const bin = bins[binIds[key]];
      bin.sum[0] += r;
      bin.sum[1] += g;
      bin.sum[2] += b;
      bin.count += 1;
      labels[pixel] = binIds[key];
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + 1);
      bottom = Math.max(bottom, y + 1);
    }
  }
  if (!bins.length) return null;
  for (const bin of bins) bin.color = bin.sum.map(channel => Math.round(channel / bin.count));
  const extractPalette = Object.hasOwn(paletteMethods, method) ? paletteMethods[method] : dominantPalette;
  const palette = extractPalette(bins).map(color => color.map(Math.round));
  const assignments = bins.map(({ color }) => nearestColor(color, palette));
  const used = new Set(assignments);
  for (let i = 0; i < labels.length; i += 1) {
    if (labels[i] !== -1) labels[i] = assignments[labels[i]];
  }
  let vertices = 0;
  const countVertices = () => {
    if (++vertices > MAX_ARTWORK_VERTICES) throw new Error(ARTWORK_COMPLEXITY_ERROR);
  };
  return {
    maskWidth: right - left,
    maskHeight: bottom - top,
    layers: palette.flatMap((_, label) => used.has(label) ? [traceLayer(labels, width, height, label, left, top, countVertices)] : []),
    colors: palette.filter((_, label) => used.has(label))
      .map(color => '#' + color.map(channel => channel.toString(16).padStart(2, '0')).join('')),
  };
}
