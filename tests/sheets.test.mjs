// Icons, ready-made sheets and layouts. Node has no canvas, so a stand-in writes down what would be drawn.
import assert from "node:assert/strict";
import { test } from "node:test";

const load = (name) => import(new URL(`../site/${name}.js`, import.meta.url));
for (const name of ["icons", "sheets", "templates"]) await load(name);
const { icons, sheets, templates } = globalThis.WebThermalPrint;
const { make } = sheets;

const TODAY = new Date(2027, 2, 14, 23, 30);
sheets.now = () => TODAY;
const kindOf = (sheet) => sheets.kinds.find((kind) => kind.sheet === sheet);

// Letters are taken as 0.6 of their size wide, a little more than bold Arial needs.
function paper() {
  const seen = { bars: [], texts: [], unknown: [] };
  let turned = 0;
  const ctx = {
    fillStyle: "#000", font: "", textAlign: "", textBaseline: "",
    save() {}, restore() { turned = 0; }, translate() {}, rotate(angle) { turned = angle; },
    fillRect(x, y, w, h) { seen.bars.push({ x, y, w, h, turned, white: ctx.fillStyle === "#fff" }); },
    measureText: (text) => ({ width: [...text].length * parseFloat(/([\d.]+)px/.exec(ctx.font)[1]) * 0.6 }),
    fillText(text, x, y) { seen.texts.push({ text, x, y, align: ctx.textAlign, size: parseFloat(/([\d.]+)px/.exec(ctx.font)[1]), turned }); },
  };
  const strict = new Proxy(ctx, { get(target, key) { if (!(key in target)) throw new Error(`ctx.${String(key)} isn't expected`); return target[key]; } });
  return { ctx: strict, seen };
}
function drawn(sheet, options = {}, w = 384, dotsPerMm = 8, h = sheets.size(sheet, options, w, dotsPerMm)) {
  const { ctx, seen } = paper();
  sheets.draw(ctx, sheet, options, w, h, dotsPerMm);
  return { ...seen, h };
}

// ---- Icons

test("every icon has its own name, a group, and a path a canvas and an SVG can read", () => {
  assert.ok(icons.list.length >= 70);
  assert.equal(new Set(icons.list.map(({ name }) => name)).size, icons.list.length);
  const takes = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, a: 7, z: 0 };
  for (const { name, label, group, tags } of icons.list) {
    assert.ok(label && group && tags.length, name);
    const { d, fill, viewBox } = icons.path(name);
    assert.equal(viewBox, 24);
    assert.equal(typeof fill, "boolean");
    assert.match(d, /^M/, name);
    for (const [, letter, rest] of d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)) {
      const numbers = rest.match(/-?(?:\d*\.\d+|\d+)/g) ?? [], needs = takes[letter.toLowerCase()];
      assert.notEqual(needs, undefined, `${name}: ${letter}`);
      assert.ok(needs ? numbers.length && numbers.length % needs === 0 : !numbers.length, `${name}: ${letter}${rest}`);
    }
  }
  assert.equal(icons.path("nothing"), null);
});

// ---- Sheets in general

test("every sheet has a size and draws inside its box with its usual options", () => {
  assert.equal(sheets.kinds.length, 14);
  for (const { sheet, name, hint, fields, defaults } of sheets.kinds) {
    assert.ok(name && hint && defaults.w > 0 && defaults.w <= 48, sheet);
    for (const { key, label, type, options, default: usual } of fields) {
      assert.ok(key && label && ["select", "number", "text", "checkbox", "month", "date", "textarea"].includes(type), `${sheet}.${key}`);
      assert.notEqual(usual, undefined);
      if (options) assert.ok(options.every((option) => option.length === 2) && options.some(([value]) => value === usual), `${sheet}.${key}`);
    }
    for (const [w, dotsPerMm] of [[384, 8], [384, 203 / 25.4], [240, 8], [576, 300 / 25.4]]) {
      const { bars, texts, h } = drawn(sheet, {}, w, dotsPerMm);
      assert.ok(Number.isInteger(h) && h > 0, `${sheet} ${h}`);
      assert.ok(bars.length || texts.length, sheet);
      for (const { x, y, w: wide, h: high, turned } of bars) {
        assert.ok([x, y, wide, high].every(Number.isInteger) && wide > 0 && high > 0, `${sheet}: not on whole dots`);
        if (!turned) assert.ok(x >= 0 && y >= 0 && x + wide <= w && y + high <= h, `${sheet} at ${w}: bar ${[x, y, wide, high]} outside ${w} x ${h}`);
      }
      for (const { text, x, y, size, align, turned } of texts) {
        assert.ok(size >= 2.2 * dotsPerMm, `${sheet}: “${text}” is only ${size} dots`);
        if (turned || !/^[\w .·:,-]+$/.test(text)) continue;
        const wide = text.length * size * 0.6, left = x - { left: 0, center: wide / 2, right: wide }[align];
        assert.ok(left >= -2 && left + wide <= w + 2, `${sheet} at ${w}: “${text}” sticks out`);
        assert.ok(y - size * 0.72 >= -1 && y <= h + 1, `${sheet}: “${text}” is above or below the paper`);
      }
    }
  }
});

test("wrong and half-typed options fall back instead of breaking", () => {
  assert.throws(() => sheets.size("poster", {}, 384, 8), /isn’t in this version/);
  const o = sheets.clean("ruler", { length: "9999", right: "miles", scale: "" });
  assert.deepEqual(o, { length: 50, right: "none", scale: 100 });
  assert.equal(sheets.clean("sudoku", { seed: "" }).seed, 1);
  assert.equal(sheets.clean("sudoku", { seed: "Anna" }).seed, "Anna");
  assert.equal(sheets.size("calendar", { month: "2027-13", locale: "not a language" }, 384, 8), sheets.size("calendar", {}, 384, 8));
  assert.throws(() => sheets.size("words", { words: " \n" }, 384, 8), /Type some words/);
  assert.throws(() => sheets.size("habits", { habits: "a\n".repeat(11) }, 384, 8), /10 habits/);
});

test("the same options always draw the same, and another number draws something else", () => {
  for (const sheet of ["sudoku", "maze", "words", "bingo"]) {
    const [a, b, c] = [5, 5, 6].map((seed) => JSON.stringify(drawn(sheet, { seed })));
    assert.equal(a, b);
    assert.notEqual(a, c, sheet);
  }
});

// ---- Dates

test("calendars have the right days, leap years included", () => {
  const month = (text, begin = "1") => make.calendar({ month: text, begin });
  const leap = month("2028-02");
  assert.deepEqual(leap.weeks[0].days, [null, 1, 2, 3, 4, 5, 6]); // 1 February 2028 is a Tuesday
  assert.deepEqual(leap.weeks.at(-1).days, [28, 29, null, null, null, null, null]);
  assert.equal(month("2027-02").weeks.length, 4); // starts on a Monday and has 28 days
  assert.equal(month("2026-02", "0").weeks.length, 4); // starts on a Sunday
  assert.equal(month("2027-08").weeks.length, 6);
  assert.equal(month("2100-02").weeks.flatMap(({ days }) => days).filter(Boolean).length, 28);
  assert.deepEqual(month("").first, new Date(Date.UTC(2027, 2, 1)));
  // Every month for 30 years, against the calendar in Date.
  for (let i = 0; i < 360; i++) for (const begin of ["0", "1"]) {
    const year = 2020 + Math.floor(i / 12), index = i % 12;
    const { weeks } = month(`${year}-${String(index + 1).padStart(2, "0")}`, begin);
    const days = weeks.flatMap(({ days: week }) => week);
    assert.equal(days.filter(Boolean).length, new Date(year, index + 1, 0).getDate());
    days.forEach((day, at) => { if (day) assert.equal((at + Number(begin)) % 7, new Date(year, index, day).getDay()); });
    assert.ok(weeks.every(({ days: week }) => week.some(Boolean)));
  }
});

test("week numbers follow ISO 8601 from Monday and the American way from Sunday", () => {
  const numbers = (month, begin) => make.calendar({ month, begin }).weeks.map(({ number }) => number);
  assert.deepEqual(numbers("2027-01", "1"), [53, 1, 2, 3, 4]); // 1 January 2027 is a Friday
  assert.deepEqual(numbers("2024-12", "1"), [48, 49, 50, 51, 52, 1]); // 30 December 2024 is in week 1 of 2025
  assert.deepEqual(numbers("2020-12", "1"), [49, 50, 51, 52, 53]);
  assert.deepEqual(numbers("2027-01", "0"), [1, 2, 3, 4, 5, 6]);
});

test("calendars, weeks and dates are written in the chosen language", () => {
  const words = (sheet, options) => drawn(sheet, options).texts.map(({ text }) => text);
  assert.ok(words("calendar", { month: "2028-02", locale: "de" }).includes("Februar 2028"));
  assert.equal(words("calendar", { month: "2028-02", locale: "en-GB" })[1], "Mon");
  assert.equal(words("calendar", { month: "2028-02", locale: "en-US", begin: "0" })[1], "Sun");
  assert.deepEqual(words("date", { locale: "en-GB" }), ["Sunday", "14", "March 2027"]);
  assert.deepEqual(words("date", { locale: "en-GB", ahead: 18 }), ["Thursday", "1", "April 2027"]);
  assert.deepEqual(words("date", { locale: "en-GB", mode: "days", date: "2027-04-01", label: "Holiday" }), ["Holiday", "in", "18", "days"]);
  assert.deepEqual(words("date", { locale: "en-GB", mode: "days", date: "2027-03-13" }), ["1", "day ago"]);
  assert.ok(words("week", { locale: "en-GB", date: "2027-01-01" }).includes("28"));
  assert.equal(words("habits", { month: "2028-02", locale: "en-GB" }).filter((text) => /^\d+$/.test(text)).length, 29);
});

// ---- Ruler

test("ruler marks are where they should be to the nearest dot, however long it is", () => {
  for (const dotsPerMm of [8, 203 / 25.4, 300 / 25.4]) {
    const { bars, texts, h } = drawn("ruler", { length: 30 }, 384, dotsPerMm), start = bars[0].y;
    assert.equal(bars.length, 301);
    bars.forEach(({ y, h: thick }, mm) => { assert.equal(y - start, Math.round(mm * dotsPerMm)); assert.equal(thick, bars[0].h); });
    assert.deepEqual(texts.map(({ text }) => text), Array.from({ length: 31 }, (_, i) => String(i)));
    assert.ok(bars.at(-1).y + bars.at(-1).h <= h);
  }
  const at8 = drawn("ruler", { length: 10 }).bars;
  assert.equal(at8[100].y - at8[0].y, 800);
  // A fixed height cuts the ruler off, and never stretches it.
  const short = drawn("ruler", { length: 10 }, 384, 8, 400).bars;
  assert.equal(short[10].y - short[0].y, 80);
  assert.equal(short.length, 46);
  const inches = drawn("ruler", { length: 11, right: "inch" }).bars.filter(({ x }) => x > 0);
  assert.equal(inches[32].y - inches[0].y, Math.round(4 * 25.4 * 8));
  const longer = drawn("ruler", { length: 10, scale: 101 }).bars;
  assert.equal(longer[100].y - longer[0].y, 808);
});

// ---- Puzzles

test("every sudoku has one solution, found by a different solver", () => {
  // Plain trial and error from the first empty cell on, sharing no code with sheets.js.
  function solutions(grid, limit = 2) {
    const at = grid.indexOf(0);
    if (at < 0) return [[...grid]];
    const row = Math.floor(at / 9), column = at % 9, box = Math.floor(row / 3) * 27 + Math.floor(column / 3) * 3, all = [];
    for (let digit = 1; digit <= 9 && all.length < limit; digit++) {
      let free = true;
      for (let i = 0; i < 9 && free; i++) free = grid[row * 9 + i] !== digit && grid[i * 9 + column] !== digit && grid[box + Math.floor(i / 3) * 9 + (i % 3)] !== digit;
      if (!free) continue;
      grid[at] = digit;
      all.push(...solutions(grid, limit - all.length));
      grid[at] = 0;
    }
    return all;
  }
  for (const level of ["easy", "medium", "hard"]) for (let seed = 0; seed < 12; seed++) {
    const { puzzle, solution } = make.sudoku({ seed, level }), clues = puzzle.filter(Boolean).length;
    assert.deepEqual(solutions([...puzzle]), [solution], `${level} ${seed}`);
    assert.equal(make.isGentle(puzzle), level !== "hard", `${level} ${seed}`);
    assert.ok({ easy: clues === 40, medium: clues === 32, hard: clues >= 24 && clues <= 32 }[level], `${level} ${seed} has ${clues}`);
  }
});

test("a maze reaches every cell and has exactly one way through", () => {
  for (const [columns, rows, seed] of [[2, 2, 1], [13, 16, 1], [18, 40, 99]]) {
    const { right, down, way } = make.maze(seed, columns, rows);
    const count = columns * rows, open = [...right, ...down].filter(Boolean).length;
    assert.equal(open, count - 1); // together with reaching every cell, this means there are no loops
    const linked = (a, b) => (b - a === 1 ? right[a] : b - a === columns ? down[a] : 0);
    const reached = new Set([0]), queue = [0];
    while (queue.length) {
      const cell = queue.pop();
      for (const next of [cell + 1, cell - 1, cell + columns, cell - columns]) {
        if (next < 0 || next >= count || reached.has(next) || !linked(Math.min(cell, next), Math.max(cell, next))) continue;
        reached.add(next);
        queue.push(next);
      }
    }
    assert.equal(reached.size, count);
    assert.equal(way[0], 0);
    assert.equal(way.at(-1), count - 1);
    for (let i = 1; i < way.length; i++) assert.ok(linked(Math.min(way[i - 1], way[i]), Math.max(way[i - 1], way[i])));
    for (let r = 0; r < rows; r++) assert.equal(right[r * columns + columns - 1], 0);
  }
});

test("a word search hides every word where it says, in the allowed directions", () => {
  const steps = { easy: 2, medium: 4, hard: 8 };
  for (const ways of Object.keys(steps)) for (let seed = 0; seed < 20; seed++) {
    const { columns, rows, list, places, grid } = make.wordSearch({ words: "printer\npaper\nice cream\nárvíztűrő\nlabel\nPAPER\nthermal\nstickers", columns: 8, ways, seed });
    assert.equal(grid.length, columns * rows);
    assert.ok(grid.every((letter) => [...letter].length === 1));
    assert.deepEqual([...list].sort(), places.map(({ word }) => word).sort());
    assert.equal(list.length, 7);
    for (const { word, cells } of places) {
      assert.equal(cells.map((cell) => grid[cell]).join(""), word);
      const [dx, dy] = [(cells[1] % columns) - (cells[0] % columns), Math.floor(cells[1] / columns) - Math.floor(cells[0] / columns)];
      assert.ok(Math.abs(dx) <= 1 && Math.abs(dy) <= 1);
      if (ways === "easy") assert.ok(dx + dy === 1 && dx * dy === 0);
      if (ways === "medium") assert.ok(dx >= 0 && (dx || dy > 0));
      cells.forEach((cell, i) => assert.equal(cell, cells[0] + i * (dy * columns + dx)));
    }
  }
  assert.throws(() => make.wordSearch({ words: "a".repeat(70), columns: 12, ways: "easy", seed: 1 }), /don’t fit/);
});

test("bingo cards have no number twice and keep to the usual columns", () => {
  for (let seed = 0; seed < 50; seed++) {
    const card = make.bingo({ size: "5", free: true, words: "", seed }), numbers = card.filter(Boolean).map(Number);
    assert.equal(card[12], null);
    assert.equal(new Set(numbers).size, 24);
    card.forEach((number, i) => { if (number) assert.equal(Math.ceil(number / 15), (i % 5) + 1); });
  }
  const words = Array.from({ length: 8 }, (_, i) => `word ${i}`);
  assert.deepEqual(make.bingo({ size: "3", free: true, words: words.join("\n"), seed: 1 }).filter(Boolean).sort(), words);
  assert.throws(() => make.bingo({ size: "3", free: false, words: words.join("\n"), seed: 1 }), /needs 9 different words. You have 8/);
});

// ---- Lists that add up

test("prices are added up without rounding errors, in the way they were typed", () => {
  const sum = (text) => { const { rows, sum: cents, unread, write } = make.total({ text }); return { shown: write(cents), prices: rows.map(({ price }) => price), unread }; };
  assert.deepEqual(sum("a | 0.10\nb | 0.20"), { shown: "0.30", prices: ["0.10", "0.20"], unread: [] });
  assert.equal(sum("Coffee | 2 x 3.50\nTea | 2.8").shown, "9.80");
  assert.equal(sum("a | £1,200.50\nb | £3").shown, "1,203.50");
  assert.equal(sum("a | 1 200 Ft\nb | 3x450 Ft").shown, "2 550");
  assert.equal(sum("a | 1.200,50 €\nb | 0,50").shown, "1.201,00");
  assert.equal(sum("a | 1,200\nb | 5").shown, "1,205");
  assert.equal(sum("a | 10\nvoucher | -2.50").shown, "7.50");
  assert.equal(sum("cheese | 0,350 x 10").shown, "3.50");
  assert.equal(sum("a | 1'200.50 CHF\nb | 2.50.").shown, "1203.00");
  // Two numbers in one price are never glued together.
  for (const price of ["2 for 5.00", "3,50 (2)", "1.5 kg 3.00", "2 x 3 x 4", "2 @ 3.50", "12 50", ".50"]) assert.equal(sum(`a | ${price}\nb | 1`).unread.length, 1, price);
  assert.deepEqual(sum("Note\na | 5\nb | free\nc |").unread, ["b"]);
  assert.equal(sum(Array(1000).fill("a | 0.07").join("\n")).shown, "70.00");
});

// ---- Layouts

const TYPES = {
  text: ["text", "font", "size", "bold", "italic", "underline", "align", "invert", "fit", "secret"], table: ["text", "borders", "header", "font", "size", "bold"],
  checklist: ["text", "box", "rule", "font", "size", "bold", "gap"], qr: ["kind", "data", "level"], barcode: ["kind", "text", "label"],
  line: ["style", "thick"], shape: ["shape", "thick", "fill"], icon: ["icon"], sheet: ["sheet", "options"],
};
const CHOICES = {
  font: ["sans", "serif", "mono", "narrow", "round"], align: ["left", "center", "right"], borders: ["none", "rows", "grid"], box: ["square", "round", "number", "dot"],
  level: ["L", "M", "Q", "H"], style: ["solid", "dashed", "dotted", "double", "cut"], shape: ["rect", "round", "ellipse"], fill: ["none", "black", "grey"],
};
// How high an item gets, for text that keeps to the lines it was given. width is a guess on the wide side.
function heightOf(item) {
  const lines = (item.text ?? "").split("\n").length;
  if (item.h) return item.h;
  switch (item.type) {
    case "text": return lines * item.size * 1.25 + (item.invert ? 1 : 0);
    case "table": return lines * (item.size * 1.25 + { none: 0, rows: 1.45, grid: 2.25 }[item.borders]) + (item.borders === "none" ? 0 : 0.5);
    case "checklist": return lines * (item.size * 1.25 + item.gap);
    case "line": return item.style === "cut" ? 3 : 1;
    case "sheet": return sheets.size(item.sheet, item.options, item.w * 8, 8) / 8;
    default: return item.w;
  }
}
const words = (item) => (item.text ?? "").replace(/\{date[+\d]*\}/g, "28 Sept 2026").replace("{time}", "00:00").replace("{n}", "99");

test("layouts only use what exists, stay on the paper and don't overlap", () => {
  const { groups, list } = templates;
  assert.ok(list.length >= 25);
  assert.equal(new Set(list.map(({ key }) => key)).size, list.length);
  for (const { key, name, about, group, icon, make: start } of list) {
    assert.ok(name && about && groups.includes(group) && icons.path(icon), key);
    const { items, page } = start({ today: TODAY, width: 48 });
    assert.ok(items.length && page.height === null, key);
    assert.equal(new Set(items.map(({ id }) => id)).size, items.length);
    const boxes = items.map((item) => {
      const { id, type, x, y, w, h, turn, ...options } = item, at = `${key}: ${item.text ?? item.icon ?? type}`;
      for (const [option, value] of Object.entries(options)) {
        assert.ok(TYPES[type].includes(option), `${at}: ${option}`);
        if (CHOICES[option] && !["sheet"].includes(type)) assert.ok(CHOICES[option].includes(value), `${at}: ${option} ${value}`);
      }
      if (type === "icon") assert.ok(icons.path(item.icon), at);
      if (type === "sheet") for (const option of Object.keys(item.options)) assert.ok(kindOf(item.sheet).fields.some((field) => field.key === option), `${at}: ${option}`);
      if (type === "text") {
        const widest = Math.max(...words(item).split("\n").map((line) => [...line].length)) * item.size;
        assert.ok(widest * (item.bold ? 0.58 : 0.52) <= w * 1.12, `${at}: the text may need another line`);
      }
      const high = heightOf(item), [wide, tall] = turn % 180 ? [high, w] : [w, high];
      assert.ok(x >= 0 && y >= 0 && x + wide <= 48.001, `${at}: ${x} + ${wide}`);
      return { at, type, x, y, wide, tall };
    });
    for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) {
      if (a.type === "shape") { assert.ok(b.x >= a.x && b.y >= a.y && b.x + b.wide <= a.x + a.wide && b.y + b.tall <= a.y + a.tall, `${b.at} isn't inside its frame`); continue; }
      const across = Math.min(a.x + a.wide, b.x + b.wide) - Math.max(a.x, b.x), down = Math.min(a.y + a.tall, b.y + b.tall) - Math.max(a.y, b.y);
      assert.ok(across <= 0.01 || down <= 0.01, `${a.at} overlaps ${b.at} by ${down.toFixed(2)} mm`);
    }
  }
});

test("passwords in layouts are marked, so that saving can leave them out", () => {
  for (const key of ["wifi", "password"]) {
    const { items } = templates.list.find((entry) => entry.key === key).make({ today: TODAY, width: 48 });
    assert.equal(items.filter(({ text, secret }) => text?.includes("change-me") && !secret).length, 0);
    assert.equal(items.filter(({ secret }) => secret).length, 1);
  }
});

test("layouts fit narrower paper and are centred on wider paper", () => {
  for (const { key, make: start } of templates.list) {
    for (const { x, w, turn } of start({ today: TODAY, width: 24 }).items) if (!turn) assert.ok(x + w <= 24.001, key);
  }
  const { items } = templates.list.find(({ key }) => key === "todo").make({ today: TODAY, width: 72 });
  assert.equal(items[0].x, 12);
});
