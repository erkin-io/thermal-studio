// Turning pictures into dots: greys stay as dark as they were, writing survives shadows, and the edges stay clean.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const file = new URL("../site/picture.js", import.meta.url);
await import(file);
const { picture } = globalThis.WebThermalPrint;
const names = picture.styles.map((s) => s.style);
const PHOTO = ["photo", "smooth", "noise", "even", "halftone"];

const make = (width, height, at) => Float32Array.from({ length: width * height }, (_, i) => at(i % width, Math.floor(i / width)));
const share = (dots, test = () => true) => {
  let black = 0, all = 0;
  dots.forEach((dot, i) => { if (test(i)) { black += dot; all++; } });
  return black / all;
};
// A scramble that is the same every time.
const grain = (x, y) => { const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return v - Math.floor(v) - 0.5; };

// Letters on 5 x 7 squares, so there is something to read without fonts.
const FONT = { A: "01110100011000111111100011000110001", E: "11111100001000011110100001000011111", H: "10001100011000111111100011000110001", T: "11111001000010000100001000010000100", 4: "00010001100101010010111110001000010", "-": "00000000000000011111000000000000000" };
function page(width, height, scale) {
  const ink = new Uint8Array(width * height);
  const text = "THE-HEAT-4-TEA-";
  for (let top = 12, n = 0; top + 7 * scale < height - 8; top += 11 * scale) {
    for (let left = 12; left + 5 * scale < width - 8; left += 7 * scale, n++) {
      const glyph = FONT[text[n % text.length]];
      for (let y = 0; y < 7 * scale; y++) for (let x = 0; x < 5 * scale; x++) {
        if (glyph[Math.floor(y / scale) * 5 + Math.floor(x / scale)] === "1") ink[(top + y) * width + left + x] = 1;
      }
    }
  }
  return ink;
}
const agreement = (dots, ink) => {
  let both = 0, extra = 0, missed = 0;
  ink.forEach((dot, i) => { if (dot && dots[i]) both++; else if (dots[i]) extra++; else if (dot) missed++; });
  return { found: both / (both + missed), clean: both / (both + extra || 1) };
};

test("the list of styles is complete and each one works", () => {
  for (const style of ["photo", "crisp", "smooth", "even", "halftone", "noise", "line", "lineart", "scan"]) assert.ok(names.includes(style), style);
  assert.equal(new Set(names).size, names.length);
  for (const { style, name, hint, uses, sharpen } of picture.styles) {
    assert.ok(name && hint && Array.isArray(uses) && sharpen >= 0, style);
    const gray = make(40, 30, (x, y) => x * 5 + y), before = gray.slice();
    const dots = picture.process(gray, 40, 30, { style });
    assert.ok(dots instanceof Uint8Array && dots.length === 1200 && dots.every((dot) => dot === 0 || dot === 1), style);
    assert.deepEqual(gray, before, `${style} must not change the picture it was given`);
    assert.deepEqual(picture.process(gray, 40, 30, { style }), dots, `${style} must give the same dots every time`);
  }
  assert.throws(() => picture.process(new Float32Array(5), 2, 3), RangeError);
  assert.throws(() => picture.auto(new Float32Array(0), 0, 0), RangeError);
});

test("no style uses chance or the network", () => {
  assert.doesNotMatch(readFileSync(file, "utf8"), /Math\.random|fetch|XMLHttp|WebSocket|sendBeacon|import\s*\(|https?:|innerHTML|localStorage|\beval\b/);
});

test("photo styles keep every grey as dark as it was", () => {
  const ramp = make(256, 120, (x) => x);
  for (const style of PHOTO) {
    const dots = picture.process(ramp, 256, 120, { style });
    for (let from = 0; from < 256; from += 32) {
      const black = share(dots, (i) => i % 256 >= from && i % 256 < from + 32), want = 1 - (from + 15.5) / 255;
      assert.ok(Math.abs(black - want) < 0.03, `${style} ${from}: ${black.toFixed(3)}, not ${want.toFixed(3)}`);
    }
    for (const level of [20, 64, 128, 191, 235]) {
      const black = share(picture.process(make(192, 192, () => level), 192, 192, { style }));
      assert.ok(Math.abs(black - (1 - level / 255)) < 0.015, `${style} flat ${level}: ${black.toFixed(3)}`);
    }
  }
  for (const cell of [3, 4, 5, 8, 13, 20]) {
    const black = share(picture.process(make(280, 280, () => 90), 280, 280, { style: "halftone", cell }));
    assert.ok(Math.abs(black - (1 - 90 / 255)) < 0.03, `cell ${cell}: ${black}`);
  }
  // Atkinson leaves out greys on purpose, but it still goes from black to white without a step back.
  const crisp = picture.process(ramp, 256, 120, { style: "crisp" });
  const steps = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => share(crisp, (i) => i % 256 >> 5 === n));
  assert.ok(steps.every((black, n) => !n || black < steps[n - 1] + 1e-9) && steps[0] > 0.98 && steps[7] < 0.02, steps.join());
});

test("pure white stays white and pure black stays black", () => {
  for (const style of names) {
    assert.equal(share(picture.process(make(50, 41, () => 255), 50, 41, { style })), 0, `${style} white`);
    assert.equal(share(picture.process(make(50, 41, () => 255), 50, 41, { style, invert: true })), 1, `${style} white, inverted`);
    if (style === "lineart") continue; // An outline of nothing is empty paper.
    assert.equal(share(picture.process(make(50, 41, () => 0), 50, 41, { style })), 1, `${style} black`);
  }
  // Also next to a grey area, where error diffusion would otherwise leave stray dots.
  const half = make(120, 80, (x) => (x < 40 ? 0 : x < 80 ? 130 : 255));
  for (const style of [...PHOTO, "crisp"]) {
    const dots = picture.process(half, 120, 80, { style });
    assert.equal(share(dots, (i) => i % 120 < 40), 1, style);
    assert.equal(share(dots, (i) => i % 120 >= 80), 0, style);
  }
});

test("light greys are even up to the edges, without worms", () => {
  const size = 160, light = make(size, size, () => 240);
  for (const style of ["photo", "smooth", "noise"]) {
    const dots = picture.process(light, size, size, { style });
    const rim = 10, want = 15 / 255;
    for (const [side, test] of Object.entries({ top: (x, y) => y < rim, bottom: (x, y) => y >= size - rim, left: (x) => x < rim, right: (x) => x >= size - rim })) {
      const black = share(dots, (i) => test(i % size, Math.floor(i / size)));
      assert.ok(black > want * 0.55 && black < want * 1.5, `${style} ${side}: ${black.toFixed(3)}`);
    }
    // In a worm the dots touch. Spread out, one dot in 17 has no neighbour.
    let touching = 0, black = 0;
    for (let y = 0; y < size - 1; y++) for (let x = 1; x < size - 1; x++) {
      if (!dots[y * size + x]) continue;
      black++;
      if (dots[y * size + x + 1] || dots[(y + 1) * size + x - 1] || dots[(y + 1) * size + x] || dots[(y + 1) * size + x + 1]) touching++;
    }
    assert.ok(touching / black < 0.02, `${style}: ${touching} of ${black} dots touch`);
  }
});

test("a scan recovers writing under a strong shadow", () => {
  const width = 384, height = 300;
  for (const scale of [2, 3]) {
    const ink = page(width, height, scale);
    // Light falls to a quarter from left to right, with a hard shadow across it, yellowed paper and some noise.
    const photo = make(width, height, (x, y) => {
      const light = (1 - (0.75 * x) / width) * (x + y / 2 > 300 ? 0.6 : 1);
      return Math.max(0, (ink[y * width + x] ? 60 : 215) * light + 8 * grain(x, y));
    });
    const { found, clean } = agreement(picture.process(photo, width, height, { style: "scan" }), ink);
    assert.ok(found > 0.97 && clean > 0.97, `scale ${scale}: found ${found.toFixed(3)}, clean ${clean.toFixed(3)}`);
    assert.ok(agreement(picture.process(photo, width, height, { style: "line" }), ink).clean < 0.6, "one level for the whole page can't do this");
    assert.equal(picture.auto(photo, width, height).style, "scan");
    // A photo of white paper that is almost black.
    const dark = make(width, height, (x, y) => (ink[y * width + x] ? 15 : 62) - (20 * y) / height + 4 * grain(x, y));
    const night = agreement(picture.process(dark, width, height, { style: "scan" }), ink);
    assert.ok(night.found > 0.95 && night.clean > 0.95, `dark: ${JSON.stringify(night)}`);
  }
  // Empty paper stays empty, and a solid block stays solid.
  assert.equal(share(picture.process(make(200, 150, (x, y) => 120 + x / 3 + 6 * grain(x, y)), 200, 150, { style: "scan" })), 0);
  const inside = (i) => i % 200 >= 44 && i % 200 < 116 && Math.floor(i / 200) >= 44 && Math.floor(i / 200) < 86;
  const block = make(200, 150, (x, y) => (x >= 40 && x < 120 && y >= 40 && y < 90 ? 40 : 220) + 6 * grain(x, y));
  assert.equal(share(picture.process(block, 200, 150, { style: "scan" }), inside), 1);
});

test("a drawing has thin lines along the edges and nothing else", () => {
  const size = 160, from = 40;
  const disc = make(size, size, (x, y) => (Math.hypot(x - 80, y - 80) < from ? 70 : 200) + 6 * grain(x, y));
  const dots = picture.process(disc, size, size, { style: "lineart" });
  let near = 0, thick = 0;
  dots.forEach((dot, i) => {
    if (!dot) return;
    const x = i % size, y = Math.floor(i / size);
    if (Math.abs(Math.hypot(x - 80, y - 80) - from) < 5) near++;
    let solid = true;
    for (let n = 0; n < 16; n++) if (!dots[i + (n >> 2) * size + (n & 3)]) solid = false;
    if (solid) thick++;
  });
  const black = dots.reduce((a, b) => a + b);
  assert.equal(near, black, "lines away from the edge");
  assert.equal(thick, 0, "nowhere four dots thick");
  assert.ok(black > 2 * Math.PI * from * 1.4 && black < 2 * Math.PI * from * 3, `${black} dots`);
});

test("the settings do what they say", () => {
  const gray = make(128, 64, (x) => 40 + x * 1.4);
  const black = (options) => share(picture.process(gray, 128, 64, options));
  for (const style of PHOTO) {
    const plain = black({ style });
    assert.ok(black({ style, brightness: 40 }) < plain && black({ style, brightness: -40 }) > plain, style);
    assert.ok(black({ style, gamma: 1.6 }) < plain && black({ style, gamma: 0.6 }) > plain, style);
    assert.ok(Math.abs(black({ style, invert: true }) - (1 - plain)) < 0.02, style);
  }
  assert.ok(black({ style: "line", threshold: 60 }) < black({ style: "line", threshold: 180 }));
  assert.deepEqual(picture.process(gray, 128, 64, { style: "line", threshold: "auto" }), picture.process(gray, 128, 64, { style: "line" }));
  assert.notDeepEqual(picture.process(gray, 128, 64, { style: "halftone", cell: 4 }), picture.process(gray, 128, 64, { style: "halftone", cell: 12 }));
  // Settings from a damaged design fall back to the usual ones instead of giving a blank picture.
  assert.deepEqual(picture.process(gray, 128, 64, { style: "nonsense", gamma: NaN, brightness: "", contrast: null, cell: {}, sharpen: "x" }), picture.process(gray, 128, 64));
  assert.deepEqual(picture.process(gray, 128, 64, { gamma: 99 }), picture.process(gray, 128, 64, { gamma: 2.5 }));
});

test("a logo keeps its pale thin strokes, and one flat tone isn't split in two", () => {
  const strokes = make(90, 40, (x) => (x < 30 ? 30 : x % 10 === 0 ? 140 : 255));
  const dots = picture.process(strokes, 90, 40, { style: "line" });
  assert.equal(share(dots, (i) => i % 90 < 30 || (i % 90) % 10 === 0), 1);
  assert.equal(share(dots, (i) => i % 90 >= 30 && (i % 90) % 10), 0);
  assert.equal(share(picture.process(make(60, 60, (x, y) => 248 + 8 * grain(x, y)), 60, 60, { style: "line" })), 0);
});

test("auto tells photos, logos and documents apart", () => {
  const photo = make(200, 160, (x, y) => 110 + 60 * Math.sin(x / 23) * Math.cos(y / 31) + 30 * Math.sin((x + y) / 9));
  const shape = make(200, 160, (x, y) => (Math.hypot(x - 80, y - 80) < 50 ? 20 : 255));
  const found = picture.auto(photo, 200, 160);
  assert.equal(found.style, "photo");
  assert.equal(picture.auto(shape, 200, 160).style, "line");
  for (const [name, change] of [["dark", (v) => v * 0.3], ["pale", (v) => 170 + v * 0.3]]) {
    const dull = photo.map(change), settings = picture.auto(dull, 200, 160);
    const contrast = (options) => {
      const dots = picture.process(dull, 200, 160, options);
      const light = (i) => photo[i] > 140, shadow = (i) => photo[i] < 80;
      return share(dots, shadow) - share(dots, light);
    };
    assert.ok(contrast(settings) > contrast({ style: "photo" }) * 1.7, name);
    assert.ok(settings.gamma >= 0.7 && settings.gamma <= 1.8 && Math.abs(settings.brightness) <= 100 && Math.abs(settings.contrast) <= 100);
  }
  // White around a product stays white.
  const product = make(200, 160, (x, y) => (Math.hypot(x - 100, y - 80) < 60 ? 60 + x / 2 : 255));
  const settings = picture.auto(product, 200, 160);
  assert.equal(settings.style, "photo");
  assert.equal(share(picture.process(product, 200, 160, settings), (i) => product[i] === 255), 0);
  assert.equal(picture.auto(make(30, 30, () => 200), 30, 30).style, "photo");
});

test("tiny and narrow pictures work", () => {
  for (const [width, height] of [[1, 1], [1, 60], [60, 1], [2, 2], [3, 50], [7, 9]]) {
    const gray = make(width, height, (x, y) => (x * 37 + y * 53) % 256);
    for (const style of names) assert.equal(picture.process(gray, width, height, { style, sharpen: 60 }).length, width * height, `${style} ${width} x ${height}`);
    assert.ok(names.includes(picture.auto(gray, width, height).style));
  }
  for (const style of names) assert.equal(picture.process([255], 1, 1, { style })[0], 0, style);
});

test("a label-sized photo takes no time", () => {
  const gray = make(384, 600, (x, y) => 128 + 90 * Math.sin(x / 17 + y / 40) + 30 * Math.sin(x * 1.7) * Math.sin(y * 2.3));
  const time = (run) => Math.min(...[1, 2, 3].map(() => { const start = performance.now(); run(); return performance.now() - start; }));
  // The goal is 120 ms. The limit is higher, because other tests and programs run at the same time.
  for (const style of names) { const ms = time(() => picture.process(gray, 384, 600, { style })); assert.ok(ms < 800, `${style}: ${ms.toFixed(0)} ms`); }
  assert.ok(time(() => picture.auto(gray, 384, 600)) < 800);
});
