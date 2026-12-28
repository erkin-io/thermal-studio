// Turns the brightness of a picture into black dots, in the way that suits it best: a photo, a logo, a newspaper
// look, a drawing, or a page of handwriting. Pure sums on arrays, no DOM access, so it also runs in Node.
// Nothing here is random: the same picture always gives the same dots.
(() => {
  "use strict";
  const TP = (globalThis.WebThermalPrint ??= {});

  // `uses` says which settings change anything besides brightness, contrast, gamma, sharpen and invert, which always
  // do. `sharpen` is what the style starts with when the setting is left out.
  const STYLES = [
    { style: "photo", name: "Photo", hint: "Fine dots with natural greys. The best start for most photos.", uses: [], sharpen: 25 },
    { style: "crisp", name: "Crisp photo", hint: "More contrast: clean whites and solid blacks.", uses: [], sharpen: 25 },
    { style: "smooth", name: "Smooth photo", hint: "Softer greys, good for faces, skies and drawings with shading.", uses: [], sharpen: 40 },
    { style: "noise", name: "Fine grain", hint: "Evenly scattered dots, like film grain, without lines or swirls.", uses: [], sharpen: 50 },
    { style: "even", name: "Even pattern", hint: "A regular grid of dots, good for charts and flat greys.", uses: [], sharpen: 50 },
    { style: "halftone", name: "Newspaper dots", hint: "Round dots that grow with the darkness. Prints reliably on a weak print head.", uses: ["cell"], sharpen: 50 },
    { style: "poster", name: "Poster", hint: "White, two greys and black in flat areas, for a bold look.", uses: [], sharpen: 0 },
    { style: "line", name: "Logo or text", hint: "Only black and white, no greys.", uses: ["threshold"], sharpen: 0 },
    { style: "lineart", name: "Pencil drawing", hint: "Turns a photo into outlines. Uses little black.", uses: ["threshold"], sharpen: 0 },
    { style: "scan", name: "Document or handwriting", hint: "Removes shadows and yellowed paper, and keeps the writing.", uses: ["threshold"], sharpen: 40 },
  ];

  const number = (value, low, high, missing) => (value === null || value === "" || !Number.isFinite(+value) ? missing : Math.min(high, Math.max(low, +value)));

  // A dot wherever test(place) holds. Many times faster than Uint8Array.from() with a function.
  const mark = (length, test) => {
    const dots = new Uint8Array(length);
    for (let i = 0; i < length; i++) if (test(i)) dots[i] = 1;
    return dots;
  };

  // Position in a row that is mirrored at both ends, so blurs and patterns carry on smoothly past the edge.
  const reflect = (i, size) => {
    if (size === 1) return 0;
    const period = 2 * size - 2;
    const at = ((i % period) + period) % period;
    return at < size ? at : period - at;
  };

  // Brightness and contrast work as in raster.toGray(). Gamma then moves the middle greys and leaves black and
  // white alone: above 1 is lighter, below 1 is darker.
  // Gamma starts at 1, with no correction for the hot dots spreading on the paper. That spreading is needed: 128 on a
  // screen gives only about 22% of the light of white, but every other dot black leaves 50%, which looks washed out.
  // If dots spread enough to cover about 75% instead of 50%, the print matches the screen again. That is an estimate,
  // not a measurement: use a lower gamma for a head that prints pale and a higher one if shadows fill up.
  function tone(gray, { invert, brightness, contrast, gamma }) {
    const gain = contrast >= 0 ? 1 + contrast / 50 : 1 + contrast / 100;
    const steps = 2048;
    const curve = new Float32Array(steps + 1);
    for (let i = 0; i <= steps; i++) {
      const v = (i * 255) / steps;
      const moved = Math.min(255, Math.max(0, ((invert ? 255 - v : v) - 128) * gain + 128 + brightness * 1.28));
      curve[i] = gamma === 1 ? moved : 255 * (moved / 255) ** (1 / gamma);
    }
    const out = new Float32Array(gray.length);
    for (let i = 0; i < out.length; i++) {
      const v = gray[i];
      out[i] = curve[v >= 255 ? steps : v > 0 ? Math.round((v * steps) / 255) : 0]; // Not a number counts as black.
    }
    return out;
  }

  function blur(src, width, height, sigma) {
    const reach = Math.max(1, Math.ceil(sigma * 2.6));
    const weights = Float64Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * sigma * sigma)));
    const sum = weights.reduce((a, b) => a + b);
    weights.forEach((w, i) => { weights[i] = w / sum; });
    const across = new Float32Array(src.length), out = new Float32Array(src.length);
    const line = new Float32Array(width + 2 * reach);
    const sources = Int32Array.from(line, (_, x) => reflect(x - reach, width));
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < line.length; x++) line[x] = src[row + sources[x]];
      for (let x = 0; x < width; x++) {
        let v = weights[reach] * line[x + reach];
        for (let k = 0; k < reach; k++) v += weights[k] * (line[x + k] + line[x + 2 * reach - k]);
        across[row + x] = v;
      }
    }
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let k = 0; k <= reach; k++) {
        const above = reflect(y + k - reach, height) * width, below = reflect(y + reach - k, height) * width;
        const w = k < reach ? weights[k] : weights[k] / 2; // The middle row is counted twice.
        for (let x = 0; x < width; x++) out[row + x] += w * (across[above + x] + across[below + x]);
      }
    }
    return out;
  }

  function sharpened(src, width, height, amount) {
    if (!amount) return src;
    const soft = blur(src, width, height, 1);
    const gain = amount / 50;
    return src.map((v, i) => Math.min(255, Math.max(0, v + gain * (v - soft[i]))));
  }

  // --- Error diffusion: each dot passes what it got wrong on to its neighbours ---

  // [right, down, share], for a row that runs to the right.
  const FLOYD = [[1, 0, 7], [-1, 1, 3], [0, 1, 5], [1, 1, 1]].map(([x, y, w]) => [x, y, w / 16]);
  // Shares add up to 6/8: the lost quarter is what makes Atkinson clean and full of contrast.
  const ATKINSON = [[1, 0], [2, 0], [-1, 1], [0, 1], [1, 1], [0, 2]].map(([x, y]) => [x, y, 1 / 8]);
  const STUCKI = [
    [1, 0, 8], [2, 0, 4],
    [-2, 1, 2], [-1, 1, 4], [0, 1, 8], [1, 1, 4], [2, 1, 2],
    [-2, 2, 1], [-1, 2, 2], [0, 2, 4], [1, 2, 2], [2, 2, 1],
  ].map(([x, y, w]) => [x, y, w / 42]);

  // Every other row runs backwards, so patterns don't lean to one side. `wobble` moves the switching point a little
  // from dot to dot, which breaks up worms and checkerboards. The picture is continued as a mirror image above and
  // beside itself: without that run-up the first rows of a light grey stay empty and dots line up along the edges.
  const MARGIN = 16;
  function diffuse(gray, width, height, kernel, wobble) {
    const dots = new Uint8Array(width * height);
    const wide = width + 2 * MARGIN;
    const sources = Int32Array.from({ length: wide }, (_, x) => reflect(x - MARGIN, width));
    const edge = 2; // The widest share goes two dots sideways.
    let rows = [0, 1, 2].map(() => new Float32Array(wide + 2 * edge));
    const count = kernel.length;
    const dx = Int32Array.from(kernel, (k) => k[0]), dy = Int32Array.from(kernel, (k) => k[1]), share = Float64Array.from(kernel, (k) => k[2]);
    const scatter = blueNoise();
    for (let y = -MARGIN; y < height; y++) {
      const from = reflect(y, height) * width;
      const step = y & 1 ? -1 : 1;
      const noiseRow = (y & (TILE - 1)) * TILE;
      for (let n = 0, x = step > 0 ? 0 : wide - 1; n < wide; n++, x += step) {
        const v = gray[from + sources[x]];
        // Pure white and pure black stay clean, whatever is next to them.
        let black = v < 1, error = 0;
        if (v >= 1 && v <= 254) {
          const want = v + rows[0][x + edge];
          black = want < 128 + wobble * (scatter[noiseRow + (x & (TILE - 1))] - 0.5);
          error = want - (black ? 0 : 255);
          for (let k = 0; k < count; k++) rows[dy[k]][x + edge + dx[k] * step] += error * share[k];
        }
        if (black && y >= 0 && x >= MARGIN && x < MARGIN + width) dots[y * width + x - MARGIN] = 1;
      }
      rows[0].fill(0);
      rows = [rows[1], rows[2], rows[0]];
    }
    return dots;
  }

  // --- Patterns: each dot is compared with a repeating tile of levels ---

  // Tiles hold 0..1, in the order in which places turn black. The half step keeps white white and black black.
  const ranked = (order) => {
    const tile = new Float32Array(order.length);
    order.forEach((at, i) => { tile[at] = (i + 0.5) / order.length; });
    return tile;
  };

  function screen(gray, width, height, tile, size) {
    const dots = new Uint8Array(width * height);
    for (let y = 0, i = 0; y < height; y++) {
      const row = (y % size) * size;
      for (let x = 0; x < width; x++, i++) if (255 - gray[i] > 255 * tile[row + (x % size)]) dots[i] = 1;
    }
    return dots;
  }

  const bayer = (size) => {
    if (size === 1) return [0];
    const half = size / 2, inner = bayer(half);
    return Array.from({ length: size * size }, (_, i) => {
      const x = i % size, y = (i - x) / size;
      return 4 * inner[(y % half) * half + (x % half)] + (y < half ? (x < half ? 0 : 2) : x < half ? 3 : 1);
    });
  };
  const GRID = Float32Array.from(bayer(8), (level) => (level + 0.5) / 64);

  // Two dots per tile, one in the middle and one on the corners, so the rows of dots run at 45 degrees, where the
  // eye notices them least. Ranking the places makes each grey exactly as dark as it should be at any dot size.
  function roundDots(cell) {
    const size = Math.round(cell * Math.SQRT2);
    const turn = (2 * Math.PI) / size;
    const height = Float64Array.from({ length: size * size }, (_, i) => {
      const x = (i % size) + 0.27, y = Math.floor(i / size) + 0.41; // Off centre, so that dots grow by one place at a time.
      return Math.cos(x * turn) * Math.cos(y * turn);
    });
    return { size, tile: ranked([...height.keys()].sort((a, b) => height[b] - height[a] || a - b)) };
  }

  // Blue noise by void and cluster (Ulichney 1993): each new dot goes where the emptiest spot is.
  const TILE = 64;
  let noiseTile;
  function blueNoise() {
    if (noiseTile) return noiseTile;
    const all = TILE * TILE, reach = 7;
    const weight = [];
    for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) weight.push(Math.exp(-(x * x + y * y) / (2 * 1.5 * 1.5)));
    const crowd = new Float64Array(all), taken = new Uint8Array(all);
    const change = (at, sign) => {
      const cx = at % TILE, cy = (at - cx) / TILE;
      taken[at] = sign > 0 ? 1 : 0;
      for (let y = -reach, k = 0; y <= reach; y++) {
        const row = ((cy + y) & (TILE - 1)) * TILE;
        for (let x = -reach; x <= reach; x++, k++) crowd[row + ((cx + x) & (TILE - 1))] += sign * weight[k];
      }
    };
    const find = (wanted, better) => {
      let best = -1;
      for (let i = 0; i < all; i++) if (taken[i] === wanted && (best < 0 || better * (crowd[i] - crowd[best]) > 0)) best = i;
      return best;
    };
    const void_ = () => find(0, -1), cluster = () => find(1, 1);
    // A small fixed scramble to start from, evened out until moving a dot no longer helps.
    const first = all >> 4;
    for (let i = 0, at = 1; i < first; i++) {
      at = (at * 1229 + 2531) % all;
      while (taken[at]) at = (at + 1) % all;
      change(at, 1);
    }
    for (let i = 0; i < all; i++) {
      const from = cluster();
      change(from, -1);
      const to = void_();
      change(to, 1);
      if (from === to) break;
    }
    const start = taken.slice(), order = new Array(all);
    for (let i = first - 1; i >= 0; i--) change((order[i] = cluster()), -1);
    start.forEach((dot, at) => { if (dot) change(at, 1); });
    for (let i = first; i < all; i++) change((order[i] = void_()), 1);
    return (noiseTile = ranked(order));
  }

  // Integral images of the values and their squares: the average and spread of any rectangle in four look-ups.
  function totals(src, width, height) {
    const wide = width + 1;
    const sums = new Float64Array(wide * (height + 1)), squares = new Float64Array(wide * (height + 1));
    for (let y = 0; y < height; y++) {
      let sum = 0, square = 0;
      for (let x = 0; x < width; x++) {
        const v = src[y * width + x], at = (y + 1) * wide + x + 1;
        sum += v;
        square += v * v;
        sums[at] = sums[at - wide] + sum;
        squares[at] = squares[at - wide] + square;
      }
    }
    return { wide, sums, squares };
  }

  // Each dot takes the average of the calmest of the four squares it is a corner of (Kuwahara). That turns noise and
  // texture into flat areas but keeps edges sharp.
  function flatten(src, width, height, reach) {
    const { wide, sums, squares } = totals(src, width, height);
    const out = new Float32Array(src.length);
    for (let y = 0; y < height; y++) {
      const tops = [Math.max(0, y - reach) * wide, y * wide], bottoms = [(y + 1) * wide, Math.min(height, y + reach + 1) * wide];
      for (let x = 0; x < width; x++) {
        const before = Math.max(0, x - reach), after = Math.min(width, x + reach + 1);
        let calmest = Infinity, value = 0;
        for (let n = 0; n < 4; n++) {
          const top = tops[n >> 1], bottom = bottoms[n >> 1], left = n & 1 ? x : before, right = n & 1 ? after : x + 1;
          const area = ((bottom - top) / wide) * (right - left);
          const mean = (sums[bottom + right] - sums[bottom + left] - sums[top + right] + sums[top + left]) / area;
          const spread = (squares[bottom + right] - squares[bottom + left] - squares[top + right] + squares[top + left]) / area - mean * mean;
          if (spread < calmest) { calmest = spread; value = mean; }
        }
        out[y * width + x] = value;
      }
    }
    return out;
  }

  // White, a light grey, a dark grey and black.
  function poster(gray, width, height) {
    const flat = blur(flatten(gray, width, height, 4), width, height, 0.8);
    const { tile, size } = roundDots(4);
    return screen(flat.map((v) => (v >= 200 ? 255 : v >= 128 ? 255 * 0.78 : v >= 60 ? 255 * 0.36 : 0)), width, height, tile, size);
  }

  // --- Black and white only ---

  // Otsu's method: the level that separates the dark and the light part of the picture best, and the average of
  // both. Null for one flat tone, where there is nothing to separate.
  function otsu(gray) {
    const counts = new Float64Array(256);
    for (let i = 0; i < gray.length; i++) counts[Math.round(gray[i])]++;
    let total = 0, dark = 0, light = 0;
    for (let v = 0; v < 256; v++) total += v * counts[v];
    let below = 0, sumBelow = 0, best = 0, from = 128, to = 128;
    for (let v = 0; v < 255; v++) {
      below += counts[v];
      sumBelow += v * counts[v];
      const above = gray.length - below;
      if (!below || !above) continue;
      const lower = sumBelow / below, upper = (total - sumBelow) / above;
      if (upper - lower < 24) continue; // Only a little noise.
      const score = below * above * (upper - lower) ** 2;
      if (score > best * (1 + 1e-9)) { best = score; from = to = v; dark = lower; light = upper; } else if (score >= best * (1 - 1e-9)) to = v;
    }
    // Halfway along when several levels are equally good, as in a drawing with only two tones.
    return best ? { level: (from + to) / 2 + 0.5, dark, light } : null;
  }

  // The level for a logo or text. It lies a little towards the paper, because thin strokes are paler than thick ones
  // and would fall apart.
  function autoLevel(gray) {
    const parts = otsu(gray);
    return parts ? parts.level + 0.4 * (parts.light - parts.level) : 128;
  }

  const threshold = (gray, level) => mark(gray.length, (i) => gray[i] < level || gray[i] <= 0);

  // The steps to the eight neighbours of a dot, clockwise from the one above.
  const around = (width) => [-width, 1 - width, 1, width + 1, width, width - 1, -1, -width - 1];

  // Looks at every group of touching dots and removes those that keep(size, sure) turns down. A group is sure when
  // it holds at least one strong dot.
  function sift(dots, strong, width, height, keep) {
    const group = new Int32Array(dots.length), steps = Int32Array.from(around(width));
    const left = Uint8Array.from(dots);
    for (let start = 0; start < dots.length; start++) {
      if (!left[start]) continue;
      let size = 1, sure = false;
      group[0] = start;
      left[start] = 0;
      for (let n = 0; n < size; n++) {
        const at = group[n], x = at % width;
        if (strong[at]) sure = true;
        for (let k = 0; k < 8; k++) {
          const next = at + steps[k];
          if (!left[next]) continue; // Also above the first and below the last row, where nothing is found.
          if ((x === 0 && k > 4) || (x === width - 1 && k > 0 && k < 4)) continue;
          left[next] = 0;
          group[size++] = next;
        }
      }
      if (!keep(size, sure)) for (let n = 0; n < size; n++) dots[group[n]] = 0;
    }
    return dots;
  }

  // The highest (sign 1) or lowest (sign -1) value within `reach` in both directions.
  function extreme(src, width, height, reach, sign) {
    const across = new Float32Array(src.length), out = new Float32Array(src.length);
    for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) {
      let v = sign * src[i];
      const to = Math.min(width - 1, x + reach) - x;
      for (let n = Math.max(0, x - reach) - x; n <= to; n++) { const other = sign * src[i + n]; if (other > v) v = other; }
      across[i] = v;
    }
    for (let y = 0; y < height; y++) {
      const row = y * width, last = Math.min(height - 1, y + reach);
      for (let x = 0; x < width; x++) out[row + x] = across[row + x];
      for (let n = Math.max(0, y - reach); n <= last; n++) {
        const from = n * width;
        for (let x = 0; x < width; x++) if (across[from + x] > out[row + x]) out[row + x] = across[from + x];
      }
      if (sign < 0) for (let x = 0; x < width; x++) out[row + x] = -out[row + x];
    }
    return out;
  }
  // Fills in everything dark that is narrower than twice the reach, and leaves larger shapes as they were.
  const closing = (src, width, height, reach) => extreme(extreme(src, width, height, reach, 1), width, height, reach, -1);

  // Peels groups of dots down to lines one dot wide without breaking them (Zhang and Suen 1984).
  function thin(dots, width, height) {
    // An empty rim saves looking for the edge of the picture.
    const wide = width + 2, map = new Uint8Array(wide * (height + 2));
    let left = [];
    dots.forEach((dot, i) => {
      if (!dot) return;
      const at = i + wide + 1 + 2 * Math.floor(i / width);
      map[at] = 1;
      left.push(at);
    });
    const [N, NE, E, SE, S, SW, W, NW] = around(wide);
    for (let busy = true; busy;) {
      busy = false;
      for (let pass = 0; pass < 2; pass++) {
        const gone = [], kept = [];
        for (const at of left) {
          const n = map[at + N], ne = map[at + NE], e = map[at + E], se = map[at + SE];
          const s = map[at + S], sw = map[at + SW], w = map[at + W], nw = map[at + NW];
          const count = n + ne + e + se + s + sw + w + nw;
          const runs = (~n & ne) + (~ne & e) + (~e & se) + (~se & s) + (~s & sw) + (~sw & w) + (~w & nw) + (~nw & n);
          const blocked = pass ? (n & e & w) | (n & s & w) : (n & e & s) | (e & s & w);
          (count > 1 && count < 7 && runs === 1 && !blocked ? gone : kept).push(at);
        }
        for (const at of gone) map[at] = 0;
        if (gone.length) busy = true;
        left = kept;
      }
    }
    return mark(dots.length, (i) => dots[i] && map[i + wide + 1 + 2 * Math.floor(i / width)]);
  }

  // Difference of two blurs, which is positive on the dark side of an edge. Divided by the local brightness, so
  // edges in the shadows count as much as those in the light. Weak lines stay only where they join a strong one.
  // All of them become strokes of two dots (a quarter of a millimetre), which prints more surely than one.
  function lineart(gray, width, height, level) {
    const flat = flatten(gray, width, height, 2); // Without it, grass and skin turn into a thousand specks.
    const fine = blur(flat, width, height, 0.8), wide = blur(flat, width, height, 1.6);
    const edge = fine.map((v, i) => (wide[i] - v) / (wide[i] + 40));
    const least = 0.02 * 2 ** ((128 - level) / 40);
    const pick = (low) => mark(edge.length, (i) => edge[i] > low);
    const lines = thin(sift(pick(least), pick(least * 2.5), width, height, (size, sure) => sure && size >= 24), width, height);
    // Dark details narrower than five dots, like pupils and eyebrows, are filled in: outlines alone would lose them.
    const soft = blur(gray, width, height, 0.8);
    const filled = closing(soft, width, height, 2);
    const detail = mark(soft.length, (i) => (filled[i] - soft[i]) / (filled[i] + 40) > least * 9);
    const dots = sift(detail, detail, width, height, (size) => size >= 6);
    lines.forEach((dot, i) => {
      if (!dot) return;
      dots[i] = 1;
      const right = (i + 1) % width > 0, below = i + width < dots.length;
      if (right) dots[i + 1] = 1;
      if (below) dots[i + width] = 1;
      if (right && below) dots[i + width + 1] = 1;
    });
    return dots;
  }

  // The brightness of the empty paper at every dot. Small squares each give their light end, closing covers the
  // writing, and the result is blurred and stretched back over the page.
  function paper(gray, width, height) {
    const size = 4, across = Math.ceil(width / size), down = Math.ceil(height / size);
    const grid = new Float32Array(across * down), square = new Float32Array(size * size);
    for (let cy = 0; cy < down; cy++) {
      for (let cx = 0; cx < across; cx++) {
        let count = 0;
        for (let y = cy * size; y < Math.min(height, (cy + 1) * size); y++) for (let x = cx * size; x < Math.min(width, (cx + 1) * size); x++) square[count++] = gray[y * width + x];
        grid[cy * across + cx] = square.subarray(0, count).sort()[Math.floor((count - 1) * 0.8)];
      }
    }
    // The rim is carried on outwards first. Otherwise a shadow that ends in a corner is taken for writing.
    const reach = 8, rim = 2 * reach, wide = across + 2 * rim, tall = down + 2 * rim;
    const within = (n, count) => Math.min(count - 1, Math.max(0, n));
    const big = new Float32Array(wide * tall);
    for (let y = 0; y < tall; y++) for (let x = 0; x < wide; x++) big[y * wide + x] = grid[within(y - rim, down) * across + within(x - rim, across)];
    const light = blur(closing(big, wide, tall, reach), wide, tall, 1);
    const out = new Float32Array(gray.length);
    for (let y = 0; y < height; y++) {
      const gy = (y + 0.5) / size - 0.5 + rim, row = Math.floor(gy) * wide, fy = gy - Math.floor(gy);
      for (let x = 0; x < width; x++) {
        const gx = (x + 0.5) / size - 0.5 + rim, at = row + Math.floor(gx), fx = gx - Math.floor(gx);
        const top = light[at] * (1 - fx) + light[at + 1] * fx, bottom = light[at + wide] * (1 - fx) + light[at + wide + 1] * fx;
        out[y * width + x] = top * (1 - fy) + bottom * fy;
      }
    }
    return out;
  }

  // Paper as white, whatever the light was like. Below 24 there is no paper to be seen, only black.
  const evened = (gray, width, height) => {
    const light = paper(gray, width, height);
    return gray.map((v, i) => Math.min(255, (v * 255) / Math.max(24, light[i])));
  };

  // Sauvola's method: the level follows the average and the contrast around each dot, from integral images.
  function scan(gray, width, height, level) {
    const flat = evened(gray, width, height);
    const { wide, sums, squares } = totals(flat, width, height);
    const reach = 12, k = 0.2 * 2 ** ((128 - level) / 90);
    // This keeps the inside of a big dark area black, where there is no contrast to go by.
    const parts = otsu(flat), solid = parts ? Math.max(80, parts.dark + 0.25 * (parts.level - parts.dark)) : 80;
    const dots = new Uint8Array(gray.length), dark = new Uint8Array(gray.length), light = new Uint8Array(gray.length);
    for (let y = 0; y < height; y++) {
      const top = Math.max(0, y - reach) * wide, bottom = Math.min(height, y + reach + 1) * wide;
      for (let x = 0; x < width; x++) {
        const left = Math.max(0, x - reach), right = Math.min(width, x + reach + 1);
        const area = ((bottom - top) / wide) * (right - left);
        const mean = (sums[bottom + right] - sums[bottom + left] - sums[top + right] + sums[top + left]) / area;
        const square = (squares[bottom + right] - squares[bottom + left] - squares[top + right] + squares[top + left]) / area;
        const spread = Math.sqrt(Math.max(0, square - mean * mean));
        const at = y * width + x, v = flat[at];
        if (v < mean * (1 + k * (spread / 128 - 1)) || v < solid) dots[at] = 1;
        const inside = x > 2 && y > 2 && x < width - 3 && y < height - 3; // The rim of a photo of a page is rarely writing.
        if (v < 80 || (v < mean * 0.7 && inside)) dark[at] = 1;
        if (v > solid + 45) light[at] = 1;
      }
    }
    // Specks stay only if they are as dark as writing, like a full stop. Pinholes in black areas are filled.
    sift(dots, dark, width, height, (size, sure) => sure || size >= 12);
    const holes = sift(mark(dots.length, (i) => !dots[i]), light, width, height, (size, sure) => sure || size >= 8);
    return mark(dots.length, (i) => !holes[i]);
  }

  // --- The styles ---

  const DRAW = {
    photo: (g, w, h) => diffuse(g, w, h, FLOYD, 60),
    crisp: (g, w, h) => diffuse(g, w, h, ATKINSON, 30),
    smooth: (g, w, h) => diffuse(g, w, h, STUCKI, 40),
    noise: (g, w, h) => screen(g, w, h, blueNoise(), TILE),
    even: (g, w, h) => screen(g, w, h, GRID, 8),
    halftone: (g, w, h, { cell }) => { const { tile, size } = roundDots(cell); return screen(g, w, h, tile, size); },
    poster,
    line: (g, w, h, { level }) => threshold(g, level ?? autoLevel(g)),
    lineart: (g, w, h, { level }) => lineart(g, w, h, level ?? 128),
    scan: (g, w, h, { level }) => scan(g, w, h, level ?? 128),
  };

  const check = (gray, width, height) => {
    if (!(width > 0 && height > 0) || gray.length !== width * height) throw new RangeError("The picture and its size don't match.");
  };

  // gray: brightness 0..255 per dot. Returns one byte per dot, 1 = black.
  function process(gray, width, height, options = {}) {
    check(gray, width, height);
    const kind = STYLES.find((s) => s.style === options.style) ?? STYLES[0];
    const invert = !!options.invert;
    const toned = tone(gray, {
      invert: invert && kind.style !== "lineart",
      brightness: number(options.brightness, -100, 100, 0),
      contrast: number(options.contrast, -100, 100, 0),
      gamma: number(options.gamma, 0.4, 2.5, 1),
    });
    const ready = sharpened(toned, width, height, number(options.sharpen, 0, 100, kind.sharpen));
    const dots = DRAW[kind.style](ready, width, height, { cell: number(options.cell, 3, 20, 6), level: number(options.threshold, 0, 255, null) });
    // The outlines of a negative are the same outlines, so a drawing is turned into white lines on black instead.
    return invert && kind.style === "lineart" ? mark(dots.length, (i) => !dots[i]) : dots;
  }

  // --- Choosing a style ---

  // How much of the picture is a level grey, neither paper nor ink nor the soft edge of a line. That is what
  // separates photos, which are full of it, from logos and writing.
  function shares(gray, width, height, low, high) {
    const range = high - low, step = range * 0.12;
    let grey = 0, ink = 0;
    for (let y = 0, i = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i++) {
        const v = gray[i];
        if (v < low + 0.55 * range) ink++;
        if (v < low + 0.15 * range || v > low + 0.82 * range) continue;
        const across = x + 1 < width ? Math.abs(gray[i + 1] - v) : 0, down = y + 1 < height ? Math.abs(gray[i + width] - v) : 0;
        const back = x ? Math.abs(gray[i - 1] - v) : 0, up = y ? Math.abs(gray[i - width] - v) : 0;
        if (across < step && down < step && back < step && up < step) grey++;
      }
    }
    return { grey: grey / gray.length, ink: ink / gray.length };
  }

  // The brightness below which `share` of the picture lies, counting only what is darker than `limit`.
  function percentile(gray, share, limit = 256) {
    const counts = new Float64Array(256);
    let total = 0, sum = 0;
    for (let i = 0; i < gray.length; i++) if (gray[i] < limit) { counts[Math.min(255, Math.max(0, Math.round(gray[i])))]++; total++; }
    for (let v = 0; v < 255; v++) if ((sum += counts[v]) > share * total) return v;
    return 255;
  }

  // Settings to start from. Writing in even light is a logo or text, writing that only shows once the light has been
  // evened out is a document, and everything else is a photo.
  function auto(gray, width, height) {
    check(gray, width, height);
    const plain = { brightness: 0, contrast: 0, gamma: 1 };
    const low = percentile(gray, 0.005), high = percentile(gray, 0.995), range = high - low;
    if (range < 24) return { style: "photo", ...plain }; // One flat tone. Stretching it would only show the noise.
    if (shares(gray, width, height, low, high).grey < 0.04) return { style: "line", ...plain };
    const page = evened(gray, width, height);
    const { grey, ink } = shares(page, width, height, Math.min(160, percentile(page, 0.005)), 255);
    if (grey < 0.06 && ink > 0.003 && ink < 0.4) return { style: "scan", ...plain };

    // A dull photo is stretched to run from black to white, but never more than about twice.
    const gain = Math.min(2.2, Math.max(1, 245 / range));
    // White surroundings must stay white, so a picture that has them is only stretched downwards.
    const shift = high >= 250 ? 127 * (1 - gain) : (128 - (low + high) / 2) * gain;
    const settings = { style: "photo", brightness: Math.min(100, Math.max(-100, Math.ceil(shift / 1.28))), contrast: Math.round((gain - 1) * 50) };
    // Then the middle greys move halfway to a good middle. White surroundings don't count.
    const middle = Math.min(250, Math.max(5, percentile(tone(gray, { ...settings, gamma: 1 }), 0.5, 245)));
    const gamma = Math.log(middle / 255) / Math.log((middle + 116) / 2 / 255);
    return { ...settings, gamma: Math.round(Math.min(1.8, Math.max(0.7, gamma)) * 20) / 20 };
  }

  TP.picture = { styles: STYLES, process, auto };
})();
