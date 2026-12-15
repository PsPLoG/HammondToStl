export function colorOrder(artwork) {
  const ids = (artwork.colors ?? [artwork.color]).map((_, i) => i);
  const order = artwork.order;
  return Array.isArray(order) && order.length === ids.length && ids.every(i => order.includes(i)) ? order : ids;
}

export function stackPlan(artwork, active = colorOrder(artwork)) {
  let top = 0;
  return colorOrder(artwork).filter(i => active.includes(i)).map(colorIndex => {
    const count = Math.max(1, Math.min(10, Math.round((artwork.depths?.[colorIndex] ?? artwork.relief) * 5)));
    const start = top;
    top += count;
    return { colorIndex, start, count, end: top };
  });
}

// Minimum swaps when each filament is used once per layer and the next
// layer may start with the previous layer's last filament.
export function estimateChanges(artwork, active, purgeVolume) {
  const plan = stackPlan(artwork, active);
  const color = i => (artwork.colors?.[i] ?? artwork.color).toLowerCase();
  const sameLevel = Array.from({ length: Math.max(0, ...plan.map(p => p.count)) }, (_, i) =>
    [...new Set(plan.filter(p => p.count > i).map(p => color(p.colorIndex)))]);
  const stacked = plan.map(p => [color(p.colorIndex)]);
  function estimate(rows) {
    let costs = new Map([[null, 0]]);
    for (const row of rows) {
      const next = new Map();
      for (const last of row) {
        let best = Infinity;
        for (const first of row) {
          if (row.length > 1 && first === last) continue;
          for (const [prev, cost] of costs) {
            best = Math.min(best, cost + row.length - 1 + Number(prev !== null && prev !== first));
          }
        }
        next.set(last, best);
      }
      costs = next;
    }
    const swaps = Math.min(...costs.values());
    return { swaps, grams: swaps * purgeVolume * 1.24 / 1000 };
  }
  return { raised: estimate(sameLevel), stacked: estimate(stacked) };
}
