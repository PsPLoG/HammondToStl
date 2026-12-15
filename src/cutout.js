// Distances in OKLab, scaled to roughly 0–100 for the tolerance control.
const linear = Float32Array.from({ length: 256 }, (_, i) =>
  i <= 10 ? i / 3294.6 : ((i / 255 + 0.055) / 1.055) ** 2.4);

function labPixels(data) {
  const lab = new Float32Array(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const r = linear[data[i]], g = linear[data[i + 1]], b = linear[data[i + 2]];
    const l = Math.cbrt(.41222147*r + .53633254*g + .05144599*b);
    const m = Math.cbrt(.2119035*r + .68069955*g + .10739696*b);
    const s = Math.cbrt(.08830246*r + .28171884*g + .6299787*b);
    lab[i] = 100 * (.21045426*l + .79361779*m - .00407205*s);
    lab[i+1] = 100 * (1.9779985*l - 2.4285922*m + .45059371*s);
    lab[i+2] = 100 * (.025904*l + .78277177*m - .80867577*s);
  }
  return lab;
}

function distance(lab, a, b) {
  a *= 4;
  b *= 4;
  return Math.sqrt((lab[a] - lab[b])**2 + (lab[a+1] - lab[b+1])**2 + (lab[a+2] - lab[b+2])**2);
}

// Dinic residual network. Source side is the background. Only ambiguous
// pixels need graph nodes; fixed neighbours contribute terminal weights.
function network(n) {
  const source = n, sink = n + 1;
  const head = new Int32Array(n + 2).fill(-1);
  const next = new Int32Array(8*n), to = new Int32Array(8*n), capacity = new Int32Array(8*n);
  let size = 0;
  function arc(a,b,c) {
    next[size] = head[a];
    head[a] = size;
    to[size] = b;
    capacity[size++] = c;
  }
  function link(a,b,c,back = 0) {
    arc(a,b,c);
    arc(b,a,back);
  }
  const queue = new Int32Array(n + 2), level = new Int32Array(n + 2), cursor = new Int32Array(n + 2);
  function bfs() {
    level.fill(-1);
    level[source] = 0;
    queue[0] = source;
    let end = 1;
    for (let i = 0; i < end; i++) {
      const a = queue[i];
      for (let e = head[a]; e >= 0; e = next[e]) {
        const b = to[e];
        if (capacity[e] && level[b] < 0) {
          level[b] = level[a] + 1;
          queue[end++] = b;
        }
      }
    }
    return level[sink] >= 0;
  }
  function push(a, limit) {
    if (a === sink) return limit;
    while (cursor[a] >= 0) {
      const e = cursor[a], b = to[e];
      if (capacity[e] && level[b] === level[a] + 1) {
        const sent = push(b, Math.min(limit, capacity[e]));
        if (sent) {
          capacity[e] -= sent;
          capacity[e ^ 1] += sent;
          return sent;
        }
      }
      cursor[a] = next[e];
    }
    return 0;
  }
  return { source, sink, link, cut() {
    while (bfs()) {
      cursor.set(head);
      while (push(source, 1000000)) { /* exhaust this level graph */ }
    }
    return level;
  } };
}

function neighbors(i, w, n, visit) {
  if (i % w) visit(i-1);
  if (i % w < w-1) visit(i+1);
  if (i >= w) visit(i-w);
  if (i+w < n) visit(i+w);
}

function connected(seed, w, n, accepts) {
  const seen = new Uint8Array(n), queue = new Int32Array(n);
  let end = 1;
  queue[0] = seed;
  seen[seed] = 1;
  for (let k = 0; k < end; k++) {
    const i = queue[k];
    neighbors(i, w, n, j => {
      if (!seen[j] && accepts(j,i)) {
        seen[j] = 1;
        queue[end++] = j;
      }
    });
  }
  return seen;
}

function selectBackground(image, lab, seed, protect, tolerance, edge) {
  const { width: w, data } = image, n = data.length / 4;
  const delta = new Float32Array(n);
  const allowed = connected(seed, w, n, (j,i) => {
    if (protect[j] || data[j*4+3] < 128) return false;
    delta[j] = distance(lab, j, seed);
    return delta[j] <= tolerance * 1.7 && distance(lab, i, j) <= tolerance * (1.7 - edge);
  });
  const ids = new Int32Array(n).fill(-1);
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (allowed[i] && delta[i] > tolerance * .32) ids[i] = count++;
  }
  if (!count) return allowed;
  const graph = network(count);
  for (let i = 0; i < n; i++) {
    if (ids[i] < 0) continue;
    const preference = Math.round(100 * (1 - delta[i] / tolerance));
    let background = Math.max(0, preference), foreground = Math.max(0, -preference);
    neighbors(i, w, n, j => {
      const cost = Math.round(150 * edge * Math.exp(-((distance(lab,i,j) / 8) ** 2)));
      if (ids[j] >= 0) {
        if (j < i && cost) graph.link(ids[i], ids[j], cost, cost);
      } else if (allowed[j]) background += cost;
      else if (data[4*j+3] >= 128) foreground += cost;
    });
    graph.link(graph.source, ids[i], background);
    graph.link(ids[i], graph.sink, foreground);
  }
  const side = graph.cut();
  return connected(seed, w, n, j => allowed[j] && (ids[j] < 0 || side[ids[j]] >= 0));
}

// Separable Gaussian approximation for the matte. Keep explicit brush
// strokes and source alpha authoritative after smoothing.
function blur(alpha, w, h, passes) {
  const tmp = new Float32Array(alpha.length);
  for (let pass = 0; pass < passes; pass++) {
    for (let i = 0; i < alpha.length; i++) {
      const x = i % w;
      tmp[i] = (alpha[x ? i-1 : i] + 2*alpha[i] + alpha[x < w-1 ? i+1 : i]) / 4;
    }
    for (let i = 0; i < alpha.length; i++) {
      alpha[i] = (tmp[i >= w ? i-w : i] + 2*tmp[i] + tmp[i < (h-1)*w ? i+w : i]) / 4;
    }
  }
}

export function cutoutMask(image, strokes, { tolerance = 12, edge = .7, smooth = 2, shift = 0 } = {}) {
  const { width: w, height: h, data } = image, n = w*h;
  const brush = new Int8Array(n);
  for (const { tool, points, radius } of strokes) {
    if (tool === 'pick') continue;
    for (const [x,y] of points) {
      for (let j = Math.max(0,y-radius); j <= Math.min(h-1,y+radius); j++) {
        for (let i = Math.max(0,x-radius); i <= Math.min(w-1,x+radius); i++) {
          if ((i-x)**2 + (j-y)**2 <= radius**2) brush[j*w+i] = tool === 'keep' ? 1 : -1;
        }
      }
    }
  }
  const alpha = new Float32Array(n);
  for (let i = 0; i < n; i++) alpha[i] = data[i*4+3] >= 128 ? 1 : 0;
  let lab;
  for (const { tool, points } of strokes) {
    if (tool !== 'pick') continue;
    const [[x,y]] = points, seed = y*w+x;
    if (!alpha[seed] || brush[seed] === 1) continue;
    lab ??= labPixels(data);
    const selection = selectBackground(image, lab, seed, brush, tolerance, edge);
    for (let i = 0; i < n; i++) if (selection[i]) alpha[i] = 0;
  }
  for (let i = 0; i < n; i++) if (brush[i]) alpha[i] = Number(brush[i] > 0);
  blur(alpha, w, h, smooth);
  const matte = new Uint8ClampedArray(n);
  for (let i = 0; i < n; i++) {
    const value = brush[i] ? Number(brush[i] > 0) : alpha[i] + shift;
    matte[i] = Math.min(data[i*4+3], Math.round(255 * value));
  }
  return matte;
}
