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

// Only near-white pixels reachable from the outside are background.
// A four-way flood does not leak through diagonal outline contacts.
function exteriorMask(blank, width, height) {
  const outside = new Uint8Array(blank.length);
  const queue = new Uint32Array(blank.length);
  let head = 0, tail = 0;
  const visit = i => {
    if (blank[i] && !outside[i]) {
      outside[i] = 1;
      queue[tail++] = i;
    }
  };
  for (let x = 0; x < width; x++) {
    visit(x);
    visit(blank.length - width + x);
  }
  for (let i = 0; i < blank.length; i += width) {
    visit(i);
    visit(i + width - 1);
  }
  while (head < tail) {
    const i = queue[head++];
    if (i % width) visit(i - 1);
    if (i % width < width - 1) visit(i + 1);
    if (i >= width) visit(i - width);
    if (i + width < width * height) visit(i + width);
  }
  return outside;
}

// Older projects store pixel-edge contours, not the original RGBA image.
// Rebuild the occupied cells with an even-odd scan, retaining the source
// contours so the user can undo a fill of deliberately transparent details.
export function restoreInterior({ layers, maskWidth: width, maskHeight: height }, target) {
  if (!layers?.[target] || width > 768 || height > 768) return null;
  const blank = new Uint8Array(width * height).fill(1);
  const paint = new Uint8Array(blank.length);
  for (const [id, layer] of layers.entries()) {
    const edges = new Uint8Array((width + 1) * height);
    for (const loop of layer.outline) {
      for (let j = 0; j < loop.length; j += 2) {
        const x = loop[j], y = loop[j + 1];
        const x2 = loop[(j + 2) % loop.length], y2 = loop[(j + 3) % loop.length];
        if (x !== x2 && y !== y2) return null;
        for (let row = Math.min(y, y2); row < Math.max(y, y2); row++) edges[row * (width + 1) + x] ^= 1;
      }
    }
    for (let y = 0; y < height; y++) {
      let inside = 0;
      for (let x = 0; x < width; x++) {
        inside ^= edges[y * (width + 1) + x];
        if (!inside) continue;
        blank[y * width + x] = 0;
        if (id === target) paint[y * width + x] = 1;
      }
    }
  }
  const outside = exteriorMask(blank, width, height);
  let pixels = 0;
  for (let i = 0; i < blank.length; i++) {
    if (blank[i] && !outside[i]) {
      paint[i] = 1;
      pixels++;
    }
  }
  if (!pixels) return null;
  const filled = traceLayer(paint, width, height, 1, 0, 0, () => {});
  return { pixels, layers: layers.map((layer, i) => i === target ? filled : layer) };
}

export function traceColorArtwork({ data, width, height }, method, keepWhite = false, smoothing = 0) {
  const useAlpha = data.some((value, index) => index % 4 === 3 && value < 128);
  let background;
  if (!keepWhite && !useAlpha) {
    const white = new Uint8Array(width * height);
    for (let i = 0; i < white.length; i++) {
      const offset = 4 * i;
      white[i] = Math.min(data[offset], data[offset + 1], data[offset + 2]) >= 240;
    }
    background = exteriorMask(white, width, height);
  }
  const labels = new Int16Array(width * height).fill(-1);
  const binIds = new Int16Array(32768).fill(-1);
  const bins = [];
  let left = width, top = height, right = 0, bottom = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = y * width + x;
      const offset = pixel * 4;
      const r = data[offset], g = data[offset + 1], b = data[offset + 2], a = data[offset + 3];
      if (a < 128 || background?.[pixel]) continue;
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
  const layers = palette.flatMap((_, label) => used.has(label) ?
    [traceLayer(labels, width, height, label, left, top, countVertices)] : []);
  // Move only exposed corners on a 1/16-pixel grid. At a junction between
  // filaments the vertices must stay identical to avoid gaps or overlaps.
  const scale = smoothing ? 16 : 1;
  if (smoothing) {
    const amount = Math.min(6, smoothing + 1);
    const at = (x,y) => x < 0 || y < 0 || x >= width || y >= height ? -1 : labels[y*width+x];
    for (const layer of layers) for (const loop of layer.outline) {
      for (let i = 0; i < loop.length; i += 2) {
        const x = loop[i] + left, y = loop[i+1] + top;
        loop[i] *= scale;
        loop[i+1] *= scale;
        const cells = [at(x-1,y-1),at(x,y-1),at(x-1,y),at(x,y)];
        const occupied = cells.filter(c => c >= 0);
        if (![1,3].includes(occupied.length) || !occupied.every(c => c === occupied[0])) continue;
        const corner = occupied.length === 1 ? cells.indexOf(occupied[0]) : cells.indexOf(-1);
        loop[i] += corner % 2 ? amount : -amount;
        loop[i+1] += corner >= 2 ? amount : -amount;
      }
    }
  }
  return {
    maskWidth: (right - left) * scale,
    maskHeight: (bottom - top) * scale,
    layers,
    colors: palette.filter((_, label) => used.has(label))
      .map(color => '#' + color.map(channel => channel.toString(16).padStart(2, '0')).join('')),
  };
}
