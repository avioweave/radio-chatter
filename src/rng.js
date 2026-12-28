// Seeded random numbers, so a scenario replays the same way every time (tests, demos, bug reports).

/** Add the helpers the library uses (range, int, pick, chance, weighted) to any () => [0, 1) function. */
export function wrapRng(next) {
  next.range = (lo, hi) => lo + (hi - lo) * next();
  next.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * next());
  next.pick = (list) => list[Math.floor(next() * list.length)];
  next.chance = (p) => next() < p;
  /** Pick from [[weight, value], ...]. */
  next.weighted = (pairs) => {
    const total = pairs.reduce((s, [w]) => s + w, 0);
    let r = next() * total;
    for (const [w, v] of pairs) { if ((r -= w) < 0) return v; }
    return pairs[pairs.length - 1][1];
  };
  return next;
}

/** mulberry32: small, fast, good enough for picking chatter. Returns a function giving 0 <= x < 1. */
export function createRng(seed = 1) {
  let a = (Number(seed) >>> 0) || 0x9e3779b9;
  return wrapRng(() => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
}
