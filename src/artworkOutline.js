const SUBPIXELS = 16;
export const MAX_ARTWORK_VERTICES = 60_000;
export const ARTWORK_SAMPLE_SIZE = 768;
export const ARTWORK_VECTOR_GRID = 32768;
export const ARTWORK_COMPLEXITY_ERROR = '이미지 윤곽이 너무 복잡합니다. 해상도를 낮추거나 배경을 정리해 주세요.';

function simplifyClosed(points) {
  const closed = [...points, points[0]];
  const kept = new Set([0]);
  const pending = [[0, points.length]];
  const toleranceSquared = 0.18 ** 2;
  while (pending.length) {
    const [start, end] = pending.pop();
    const [ax, ay] = closed[start];
    const [bx, by] = closed[end];
    const dx = bx - ax, dy = by - ay;
    const lengthSquared = dx * dx + dy * dy;
    let farthest = -1, maxDistance = toleranceSquared;
    for (let i = start + 1; i < end; i += 1) {
      const x = closed[i][0] - ax, y = closed[i][1] - ay;
      const t = lengthSquared ? Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSquared)) : 0;
      const distance = (x - t * dx) ** 2 + (y - t * dy) ** 2;
      if (distance > maxDistance) {
        maxDistance = distance;
        farthest = i;
      }
    }
    if (farthest >= 0) {
      kept.add(farthest);
      pending.push([start, farthest], [farthest, end]);
    }
  }
  return kept.size >= 3 ? points.filter((_, index) => kept.has(index)) : points;
}

function marchingContours(samples, width, height, threshold) {
  const nodes = new Map();
  const corners = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const edges = [[0, 1], [1, 2], [3, 2], [0, 3]];
  for (let y = 0; y < height - 1; y += 1) {
    for (let x = 0; x < width - 1; x += 1) {
      const offset = y * width + x;
      const a = samples[offset], b = samples[offset + 1];
      const c = samples[offset + width + 1], d = samples[offset + width];
      const count = (a > threshold) + (b > threshold) + (c > threshold) + (d > threshold);
      if (count === 0 || count === 4) continue;
      const values = [a, b, c, d];
      const crossings = [];
      for (const [first, second] of edges) {
        if ((values[first] > threshold) === (values[second] > threshold)) continue;
        const [ax, ay] = corners[first], [bx, by] = corners[second];
        const id = ((y + ay) * width + x + ax) * 2 + (ax === bx ? 1 : 0);
        let node = nodes.get(id);
        if (!node) {
          if (nodes.size >= MAX_ARTWORK_VERTICES * 3) throw new Error(ARTWORK_COMPLEXITY_ERROR);
          const t = (threshold - values[first]) / (values[second] - values[first]);
          node = { point: [x + ax + (bx - ax) * t, y + ay + (by - ay) * t], neighbors: [] };
          nodes.set(id, node);
        }
        crossings.push(node);
      }
      if (crossings.length === 4) {
        // Resolve diagonally opposed pixels using the bilinear saddle.
        const joinFirstPair = (a - threshold) * (c - threshold) > (b - threshold) * (d - threshold);
        if (!joinFirstPair) crossings.push(crossings.shift());
      }
      for (let i = 0; i < crossings.length; i += 2) {
        crossings[i].neighbors.push(crossings[i + 1]);
        crossings[i + 1].neighbors.push(crossings[i]);
      }
    }
  }

  const contours = [];
  const visited = new Set();
  for (const start of nodes.values()) {
    if (visited.has(start)) continue;
    const contour = [];
    let node = start, previous;
    while (!visited.has(node)) {
      visited.add(node);
      contour.push(node.point);
      const next = node.neighbors.find(neighbor => neighbor !== previous);
      previous = node;
      node = next;
    }
    contours.push(simplifyClosed(contour));
  }
  return contours;
}

export function traceImageOutline({ data, width, height }) {
  let useAlpha = false;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 128) {
      useAlpha = true;
      break;
    }
  }
  // The empty border closes outlines that touch the edge of the source.
  const stride = width + 2;
  const samples = new Float32Array(stride * (height + 2));
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      samples[(y + 1) * stride + x + 1] = useAlpha ? data[i + 3] :
        255 - (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
    }
  }
  const contours = marchingContours(samples, stride, height + 2, useAlpha ? 95.5 : 30.5);
  if (!contours.length) return null;
  if (contours.reduce((count, contour) => count + contour.length, 0) > MAX_ARTWORK_VERTICES) {
    throw new Error(ARTWORK_COMPLEXITY_ERROR);
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const outline = contours.map(contour => contour.flatMap(([x, y]) => {
    const px = Math.round(x * SUBPIXELS), py = Math.round(y * SUBPIXELS);
    minX = Math.min(minX, px);
    minY = Math.min(minY, py);
    maxX = Math.max(maxX, px);
    maxY = Math.max(maxY, py);
    return [px, py];
  }));
  return {
    outline: outline.map(contour => contour.map((coordinate, index) => coordinate - (index % 2 ? minY : minX))),
    maskWidth: maxX - minX,
    maskHeight: maxY - minY,
  };
}

export function validImageOutline(raw) {
  const { outline, maskWidth, maskHeight, vectorGroups } = raw ?? {};
  const maxDimension = vectorGroups ? ARTWORK_VECTOR_GRID : (ARTWORK_SAMPLE_SIZE + 2) * SUBPIXELS;
  if (![maskWidth, maskHeight].every(value => Number.isInteger(value) && value > 0 && value <= maxDimension) ||
      !Array.isArray(outline) || !outline.length || outline.length > MAX_ARTWORK_VERTICES / 3) return false;
  if (vectorGroups && (!Array.isArray(vectorGroups) || !vectorGroups.length ||
      vectorGroups.length > outline.length || !vectorGroups.every(group =>
        group && Number.isInteger(group.count) && group.count > 0 && typeof group.evenOdd === 'boolean') ||
      vectorGroups.reduce((total, group) => total + group.count, 0) !== outline.length)) return false;
  let coordinates = 0;
  for (const contour of outline) {
    if (!Array.isArray(contour) || contour.length < 6 || contour.length % 2) return false;
    coordinates += contour.length;
    if (coordinates > MAX_ARTWORK_VERTICES * 2 ||
        !contour.every((value, i) => Number.isInteger(value) && value >= 0 && value <= (i % 2 ? maskHeight : maskWidth))) return false;
  }
  return true;
}
