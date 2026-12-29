// The maths. Everything the page shows about "meaning" comes from here.

// How alike are two sentences? Vectors have length 1, so multiplying them
// number by number and adding up gives 1 for identical and about 0 for unrelated.
const similarity = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);

// We want distance on screen = 1 - similarity. Hundreds of numbers can't fit
// into two without distortion, so this finds the least-bad layout, caring most
// about close pairs. It's called multidimensional scaling.
const wantedDistance = (s) => Math.max(0.03, 1 - s);

// Move one point until its distances to the others are as right as possible.
function settle(start, others, want, steps) {
  let [x, y] = start;
  const weight = want.map((d) => 1 / (d * d)),
    total = weight.reduce((a, b) => a + b, 0);
  for (let s = 0; s < steps; s++) {
    let nx = 0,
      ny = 0;
    others.forEach(([ox, oy], i) => {
      const dx = x - ox,
        dy = y - oy,
        pull = want[i] / Math.max(Math.hypot(dx, dy), 1e-6);
      nx += weight[i] * (ox + dx * pull);
      ny += weight[i] * (oy + dy * pull);
    });
    x = nx / total;
    y = ny / total;
  }
  const error = others.reduce(
    (e, [ox, oy], i) =>
      e + weight[i] * (Math.hypot(x - ox, y - oy) - want[i]) ** 2,
    0,
  );
  return { spot: [x, y], error };
}

// Lay out the first sentences together. Colours and group names are never used.
function layOut(vectors) {
  const n = vectors.length;
  const want = vectors.map((a) =>
    vectors.map((b) => wantedDistance(similarity(a, b))),
  );
  const sq = want.map((r, i) => r.map((d, j) => (i === j ? 0 : d * d)));
  const mean = sq.map((r) => r.reduce((a, b) => a + b, 0) / n),
    all = mean.reduce((a, b) => a + b, 0) / n;
  const centred = sq.map((r, i) =>
    r.map((d, j) => -0.5 * (d - mean[i] - mean[j] + all)),
  );
  const axes = []; // the two directions with the most spread, by power iteration
  for (let k = 0; k < 2; k++) {
    let v = Array.from({ length: n }, (_, i) => Math.sin((i + 1) * (k + 1.7))),
      size = 1;
    for (let t = 0; t < 300; t++) {
      let w = centred.map((r) => similarity(r, v));
      for (const a of axes) {
        const s = similarity(w, a.v);
        w = w.map((x, i) => x - s * a.v[i]);
      }
      size = Math.hypot(...w) || 1;
      v = w.map((x) => x / size);
    }
    axes.push({ v, size });
  }
  const spots = vectors.map((_, i) =>
    axes.map((a) => a.v[i] * Math.sqrt(a.size)),
  );
  for (let round = 0; round < 200; round++)
    for (let i = 0; i < n; i++) {
      const keep = (_, j) => j !== i;
      spots[i] = settle(
        spots[i],
        spots.filter(keep),
        want[i].filter(keep),
        1,
      ).spot;
    }
  return spots;
}

// Find a home for a new sentence without moving the others.
function locate(vector, points) {
  const want = points.map((p) => wantedDistance(similarity(p.vector, vector)));
  const spots = points.map((p) => p.spot);
  const near = want
    .map((d, i) => [d, i])
    .sort((a, b) => a[0] - b[0])
    .slice(0, 4)
    .map(([, i]) => spots[i]);
  const middle = [0, 1].map(
    (k) => near.reduce((s, p) => s + p[k], 0) / near.length,
  );
  return [middle, ...near.map(([x, y]) => [x + 0.01, y + 0.01])]
    .map((s) => settle(s, spots, want, 150))
    .sort((a, b) => a.error - b.error)[0].spot;
}
