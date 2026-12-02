// Measure the local width inward from the original boundary. Expand that same
// boundary with a continuous width profile so neighbouring patches cannot leave ridges.
export function growArtworkContours(contours, nozzle) {
  const spacing = Math.max(0.06, nozzle / 8);
  const transition = Math.max(0.32, nozzle * 1.25);
  const cellSize = nozzle;
  const cell = coordinate => Math.floor(coordinate / cellSize);
  const index = new Map();
  const paths = contours.map(contour => {
    const points = [];
    for (let i = 0; i < contour.length; i += 1) {
      const a = contour[i], b = contour[(i + 1) % contour.length];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const n = Math.ceil(Math.hypot(dx, dy) / spacing);
      for (let j = 0; j < n; j += 1) points.push([a[0] + dx * j / n, a[1] + dy * j / n]);
    }
    for (let i = 0; i < points.length; i += 1) {
      const a = points[i], b = points[(i + 1) % points.length];
      const edge = [a[0], a[1], b[0] - a[0], b[1] - a[1]];
      for (let x = cell(Math.min(a[0], b[0])); x <= cell(Math.max(a[0], b[0])); x += 1) {
        for (let y = cell(Math.min(a[1], b[1])); y <= cell(Math.max(a[1], b[1])); y += 1) {
          const key = `${x},${y}`;
          if (!index.has(key)) index.set(key, []);
          index.get(key).push(edge);
        }
      }
    }
    return points;
  });
  const distance = (x, y, nx, ny, limit) => {
    const endX = x + nx * limit, endY = y + ny * limit;
    let nearest = limit;
    for (let i = cell(Math.min(x, endX)); i <= cell(Math.max(x, endX)); i += 1) {
      for (let j = cell(Math.min(y, endY)); j <= cell(Math.max(y, endY)); j += 1) {
        for (const [ax, ay, dx, dy] of index.get(`${i},${j}`) ?? []) {
          const divisor = nx * dy - ny * dx;
          if (Math.abs(divisor) < 1e-9) continue;
          const ex = ax - x, ey = ay - y;
          const along = (ex * dy - ey * dx) / divisor;
          const segment = (ex * ny - ey * nx) / divisor;
          if (along > 0.00005 && along < nearest && segment >= -1e-7 && segment <= 1 + 1e-7) nearest = along;
        }
      }
    }
    return nearest;
  };

  return paths.map(points => {
    const n = points.length;
    const widths = points.map(([x, y], i) => {
      const a = points[(i + n - 1) % n], b = points[(i + 1) % n];
      const from = Math.hypot(x - a[0], y - a[1]), to = Math.hypot(b[0] - x, b[1] - y);
      const tx = (x - a[0]) / (from || 1) + (b[0] - x) / (to || 1);
      const ty = (y - a[1]) / (from || 1) + (b[1] - y) / (to || 1);
      const length = Math.hypot(tx, ty);
      const nx = length > 1e-8 ? ty / length : 0;
      const ny = length > 1e-8 ? -tx / length : 0;
      const width = distance(x, y, -nx, -ny, nozzle + 0.02);
      const gap = distance(x, y, nx, ny, nozzle * 1.5);
      const room = Math.max(0, Math.min(1, (gap / nozzle - 0.5)));
      const cap = nozzle / 2 * room * room * (3 - 2 * room);
      return { nx, ny, cap, from, to, grow: Math.min(cap, (nozzle + 0.02 - width) / 2) };
    });

    return points.map(([x, y], i) => {
      const here = widths[i];
      let total = here.grow, weight = 1;
      for (const direction of [-1, 1]) {
        let travelled = 0, k = i;
        for (let count = 1; count < n; count += 1) {
          travelled += direction < 0 ? widths[k].from : widths[k].to;
          if (travelled >= transition) break;
          k = (k + direction + n) % n;
          const ratio = travelled / transition;
          const w = (1 - ratio * ratio) ** 2;
          total += widths[k].grow * w;
          weight += w;
        }
      }
      const growth = Math.min(here.cap, total / weight);
      return [x, y, here.nx * growth, here.ny * growth];
    });
  });
}
