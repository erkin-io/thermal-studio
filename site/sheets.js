// Ready-made sheets: calendars, rulers, puzzles, lined paper and lists that add up. Everything is worked out
// here from the options, so the same options always print the same sheet, puzzles included.
// Lines are filled rectangles on whole dots: a line between two dots prints grey, which means patchy or not at all.
// Works without a page up to draw(), which needs a 2D canvas context.
(() => {
  "use strict";
  const TP = (globalThis.WebThermalPrint ??= {});

  const FONT = "Arial, Helvetica, Roboto, sans-serif";
  const SMALLEST = 2.2; // mm, the smallest text that prints clearly
  const CAPITAL = 0.716; // how tall capitals and digits are in that font

  // ---- Random numbers that repeat: the same number always gives the same puzzle

  function seedOf(value) {
    const number = Number(value);
    if (String(value).trim() && Number.isFinite(number)) return Math.trunc(number) >>> 0;
    let hash = 2166136261;
    for (const char of String(value)) hash = Math.imul(hash ^ char.codePointAt(0), 16777619);
    return hash >>> 0;
  }
  function random(seed) {
    let state = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
    const below = (limit) => {
      state = (state + 0x6d2b79f5) >>> 0;
      let v = Math.imul(state ^ (state >>> 15), state | 1);
      v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
      return Math.floor((((v ^ (v >>> 14)) >>> 0) / 4294967296) * limit);
    };
    const shuffle = (list) => {
      const out = [...list];
      for (let i = out.length - 1; i > 0; i--) {
        const j = below(i + 1);
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    };
    return { below, shuffle };
  }

  // Puzzles are asked for twice, for the size and for drawing, and on every key press.
  const made = new Map();
  function once(key, make) {
    if (!made.has(key)) {
      if (made.size > 40) made.clear();
      made.set(key, make());
    }
    return made.get(key);
  }

  // ---- Dates, kept in UTC so that summer time never moves a day

  const DAY = 86400000;
  const today = () => { const now = TP.sheets.now(); return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())); };
  function dateOf(text) {
    const found = /^(\d{4})-(\d\d)(?:-(\d\d))?$/.exec(String(text).trim());
    if (!found) return null;
    const [year, month, day] = [Number(found[1]), Number(found[2]) - 1, Number(found[3] ?? 1)];
    const date = new Date(Date.UTC(year, month, day));
    return date.getUTCMonth() === month && date.getUTCDate() === day ? date : null;
  }
  const later = (date, days) => new Date(date.getTime() + days * DAY);
  const weekStart = (date, begin) => later(date, -((date.getUTCDay() - begin + 7) % 7));

  // Weeks from Monday follow ISO 8601: week 1 has the first Thursday. Weeks from Sunday follow the American
  // way: week 1 has 1 January.
  function weekNumber(start, begin) {
    const inYear = later(start, begin ? 3 : 6), first = Date.UTC(inYear.getUTCFullYear(), 0, 1);
    return Math.floor((inYear.getTime() - first) / DAY / 7) + 1;
  }

  const language = (locale) => { try { return Intl.getCanonicalLocales(locale || undefined); } catch { return []; } };
  function say(date, locale, options) {
    const text = new Intl.DateTimeFormat(language(locale), { ...options, timeZone: "UTC" }).format(date);
    return text.charAt(0).toLocaleUpperCase(language(locale)) + text.slice(1);
  }

  function calendar({ month, begin }) {
    const day = dateOf(month) ?? today(), index = day.getUTCMonth();
    const first = new Date(Date.UTC(day.getUTCFullYear(), index, 1)), from = Number(begin);
    const weeks = [];
    for (let start = weekStart(first, from); start.getTime() <= first.getTime() || start.getUTCMonth() === index; start = later(start, 7)) {
      weeks.push({
        number: weekNumber(start, from),
        days: Array.from({ length: 7 }, (_, i) => later(start, i)).map((d) => (d.getUTCMonth() === index ? d.getUTCDate() : null)),
      });
    }
    return { first, weeks };
  }

  // ---- Sudoku. A grid is 81 numbers, 0 for empty; the choices of a cell are bits 1 to 9.

  const UNITS = [], PEERS = [];
  for (let i = 0; i < 9; i++) {
    UNITS.push(Array.from({ length: 9 }, (_, j) => i * 9 + j), Array.from({ length: 9 }, (_, j) => j * 9 + i));
    UNITS.push(Array.from({ length: 9 }, (_, j) => (Math.floor(i / 3) * 3 + Math.floor(j / 3)) * 9 + (i % 3) * 3 + (j % 3)));
  }
  for (let cell = 0; cell < 81; cell++) PEERS.push([...new Set(UNITS.filter((unit) => unit.includes(cell)).flat())].filter((other) => other !== cell));
  const choicesFor = (grid, cell) => PEERS[cell].reduce((left, peer) => left & ~(1 << grid[peer]), 0x3fe);
  const bitCount = (bits) => { let count = 0; for (; bits; bits &= bits - 1) count++; return count; };

  // Counts solutions up to a limit, always trying the cell with the fewest choices. Leaves the first in `found`.
  function solve(grid, limit, order = [1, 2, 3, 4, 5, 6, 7, 8, 9], found = {}) {
    let best = -1, choices = 0, fewest = 10;
    for (let cell = 0; cell < 81 && fewest > 1; cell++) {
      if (grid[cell]) continue;
      const bits = choicesFor(grid, cell), count = bitCount(bits);
      if (count < fewest) { best = cell; choices = bits; fewest = count; }
    }
    if (best < 0) { found.grid ??= [...grid]; return 1; }
    let total = 0;
    for (const digit of order) {
      if (!(choices & (1 << digit))) continue;
      grid[best] = digit;
      total += solve(grid, limit - total, order, found);
      if (total >= limit) break;
    }
    grid[best] = 0;
    return total;
  }

  // Whether it can be solved by only filling in cells that have one choice, or digits that have one place.
  function isGentle(puzzle) {
    const grid = [...puzzle];
    for (let moved = true; moved;) {
      moved = false;
      for (let cell = 0; cell < 81; cell++) {
        const bits = grid[cell] ? 0 : choicesFor(grid, cell);
        if (bitCount(bits) === 1) { grid[cell] = Math.log2(bits); moved = true; }
      }
      for (const unit of UNITS) for (let digit = 1; digit <= 9; digit++) {
        if (unit.some((cell) => grid[cell] === digit)) continue;
        const places = unit.filter((cell) => !grid[cell] && choicesFor(grid, cell) & (1 << digit));
        if (places.length === 1) { grid[places[0]] = digit; moved = true; }
      }
    }
    return grid.every(Boolean);
  }

  const CLUES = { easy: 40, medium: 32, hard: 26 };
  const sudoku = ({ seed, level }) => once(`sudoku ${seedOf(seed)} ${level}`, () => {
    const chance = random(seedOf(seed) ^ (CLUES[level] << 24));
    let puzzle, solution;
    // Easy and medium need no guessing. Hard needs more than that, which most puzzles this empty do.
    for (let attempt = 0; attempt < 40; attempt++) {
      const found = {};
      const start = Array(81).fill(0);
      chance.shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]).forEach((digit, i) => { start[i] = digit; });
      solve(start, 1, chance.shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]), found);
      solution = found.grid;
      puzzle = [...solution];
      let clues = 81;
      for (const cell of chance.shuffle(puzzle.keys())) {
        if (clues === CLUES[level]) break;
        const digit = puzzle[cell];
        puzzle[cell] = 0;
        if (solve(puzzle, 2) === 1) clues--; else puzzle[cell] = digit;
      }
      if (isGentle(puzzle) === (level !== "hard")) break;
    }
    return { puzzle, solution };
  });

  // ---- Maze: every cell can be reached in exactly one way. right and down say where the wall is missing.

  const maze = (seed, columns, rows) => once(`maze ${seedOf(seed)} ${columns} ${rows}`, () => {
    const chance = random(seedOf(seed)), count = columns * rows;
    const right = new Uint8Array(count), down = new Uint8Array(count), from = new Int32Array(count).fill(-1);
    const stack = [0];
    from[0] = 0;
    while (stack.length) {
      const cell = stack.at(-1), x = cell % columns;
      const free = [x > 0 && cell - 1, x < columns - 1 && cell + 1, cell >= columns && cell - columns, cell < count - columns && cell + columns]
        .filter((next) => next !== false && from[next] < 0);
      if (!free.length) { stack.pop(); continue; }
      const next = free[chance.below(free.length)];
      if (Math.abs(next - cell) === 1) right[Math.min(cell, next)] = 1; else down[Math.min(cell, next)] = 1;
      from[next] = cell;
      stack.push(next);
    }
    const way = [count - 1];
    while (way[0]) way.unshift(from[way[0]]);
    return { columns, rows, right, down, way };
  });

  // ---- Word search

  const linesOf = (text) => String(text).split("\n").map((line) => line.trim()).filter(Boolean);
  const WAYS = [[1, 0], [0, 1], [1, 1], [1, -1], [-1, 0], [0, -1], [-1, -1], [-1, 1]];
  const lettersOf = (word) => [...word.normalize("NFC").toUpperCase()].filter((char) => /[\p{L}\p{N}]/u.test(char));

  const wordSearch = ({ words, columns, ways, seed }) => once(`words ${JSON.stringify([words, columns, ways, seedOf(seed)])}`, () => {
    const list = [...new Set(linesOf(words).map((word) => lettersOf(word).join("")))].filter(Boolean);
    if (!list.length) throw new Error("Type some words to hide, one on each line.");
    const chance = random(seedOf(seed)), directions = WAYS.slice(0, { easy: 2, medium: 4, hard: 8 }[ways]);
    const used = [...new Set(list.join(""))];
    const filler = [...new Set([...used, ...(used.some((char) => /[A-Z]/.test(char)) ? "ABCDEFGHIJKLMNOPQRSTUVWXYZ" : "")])];
    const longestFirst = [...list].sort((a, b) => [...b].length - [...a].length);
    // The grid grows downwards until everything fits.
    for (let rows = columns; rows <= 60; rows++) for (let attempt = 0; attempt < 6; attempt++) {
      const grid = Array(columns * rows).fill(null);
      const places = [];
      const fits = longestFirst.every((word) => {
        const letters = [...word];
        for (let go = 0; go < 150; go++) {
          const [dx, dy] = directions[chance.below(directions.length)], reach = letters.length - 1;
          const spanX = columns - Math.abs(dx) * reach, spanY = rows - Math.abs(dy) * reach;
          if (spanX < 1 || spanY < 1) continue;
          const x = chance.below(spanX) + (dx < 0 ? reach : 0), y = chance.below(spanY) + (dy < 0 ? reach : 0);
          const cells = letters.map((_, i) => (y + dy * i) * columns + x + dx * i);
          if (!cells.every((cell, i) => grid[cell] === null || grid[cell] === letters[i])) continue;
          cells.forEach((cell, i) => { grid[cell] = letters[i]; });
          places.push({ word, cells });
          return true;
        }
        return false;
      });
      if (fits) return { columns, rows, list, places, grid: grid.map((letter) => letter ?? filler[chance.below(filler.length)]) };
    }
    throw new Error("These words don’t fit. Use fewer or shorter words, or more letters across.");
  });

  // ---- Bingo: numbers in the usual columns of 15, or your own words

  const FREE = null;
  const bingo = ({ size, free, words, seed }) => {
    const side = Number(size), chance = random(seedOf(seed)), own = [...new Set(linesOf(words))];
    const middle = free && side % 2 ? (side * side - 1) / 2 : -1, needed = side * side - (middle < 0 ? 0 : 1);
    if (own.length && own.length < needed) throw new Error(`This card needs ${needed} different words. You have ${own.length}.`);
    const columns = Array.from({ length: side }, (_, c) => chance.shuffle(Array.from({ length: 15 }, (_, i) => String(c * 15 + i + 1))));
    const picks = own.length ? chance.shuffle(own) : null;
    return Array.from({ length: side * side }, (_, i) => (i === middle ? FREE : picks ? picks.pop() : columns[i % side][Math.floor(i / side)]));
  };

  // ---- A list with prices, added up in whole cents. Reads 1,200.50 and 1 200,50 and "2 x 3.50".

  function amountOf(text) {
    // Exactly one number, with anything but digits around it. "2 for 5.00" holds two, so it isn't a price.
    const only = /^(\D*?)(\d{1,3}(?:[\s'’]\d{3})+(?:[.,]\d+)?|\d+(?:[.,]\d+)*)(\D*)$/.exec(text);
    if (!only || /[.,]\s*$/.test(only[1]) || only[3].includes("-")) return null;
    const bare = (only[1].includes("-") ? "-" : "") + only[2].replace(/[\s'’]/g, "");
    // The last dot or comma is the decimal one, unless exactly three digits follow it as in 1,200.
    const found = /^(-?)([\d.,]*?)(?:([.,])(\d+))?$/.exec(bare);
    let [, minus, whole, mark, part = ""] = found;
    if (mark && part.length === 3 && !/^0?$/.test(whole)) { whole += mark + part; mark = undefined; part = ""; }
    const digits = whole.replace(/\D/g, "") || "0";
    const cents = Math.round(Number(`${digits}.${part || 0}`) * 100);
    return { cents: minus ? -cents : cents, mark, group: /[.,]/.exec(whole)?.[0] ?? (/\d\s\d{3}/.test(text) ? " " : ""), decimals: Boolean(part) };
  }
  function total({ text }) {
    const rows = linesOf(text).map((line) => {
      const cut = line.lastIndexOf("|");
      if (cut < 0) return { name: line, price: "", cents: null };
      const name = line.slice(0, cut).trim(), price = line.slice(cut + 1).trim();
      const times = /^(\d+(?:[.,]\d+)?)\s*[x×*]\s*(.+)$/i.exec(price);
      const amount = amountOf(times ? times[2] : price);
      const count = times ? Number(times[1].replace(",", ".")) : 1;
      return { name, price, amount, times: times && amount ? times[1] : "", cents: amount && Math.round(amount.cents * count) };
    });
    const amounts = rows.map((row) => row.amount).filter(Boolean);
    const decimals = rows.some((row) => row.amount && (row.amount.decimals || row.cents % 100));
    const mark = amounts.find((a) => a.mark)?.mark ?? (amounts.some((a) => a.group === ".") ? "," : ".");
    const group = amounts.find((a) => a.group && a.group !== mark)?.group ?? "";
    const write = (cents) => {
      const whole = String(Math.floor(Math.abs(cents) / 100)).replace(/\B(?=(\d{3})+$)/g, group);
      return (cents < 0 ? "-" : "") + whole + (decimals ? mark + String(Math.abs(cents) % 100).padStart(2, "0") : "");
    };
    return {
      rows: rows.map(({ name, price, amount, times, cents }) => ({
        name, cents, price: cents === null ? price : write(cents), times: times && `${times} × ${write(amount.cents)}`,
      })),
      sum: rows.reduce((sum, row) => sum + (row.cents ?? 0), 0),
      unread: rows.filter((row) => row.price && row.cents === null).map((row) => row.name || row.price),
      write,
    };
  }

  // ---- Ruler: every mark is placed from the start, so rounding to dots never adds up

  function ticks(unit, length, dotsPerMm) {
    const step = unit === "inch" ? 25.4 / 8 : 1, big = unit === "inch" ? 8 : 10, out = [];
    for (let i = 0; Math.round(i * step * dotsPerMm) <= length; i++) {
      const long = i % big === 0 ? 7 : i % (big / 2) === 0 ? 5 : unit === "inch" && i % 2 === 0 ? 4 : 3;
      out.push({ at: Math.round(i * step * dotsPerMm), long, label: i % big === 0 ? String(i / big) : "" });
    }
    return out;
  }

  // ---- Drawing. All sizes are dots; `mm` turns mm into dots.

  function penFor(ctx, dotsPerMm) {
    const mm = (length) => Math.max(1, Math.round(length * dotsPerMm));
    const least = Math.ceil(SMALLEST * dotsPerMm);
    const face = (size, bold) => `${bold ? "bold " : ""}${size}px ${FONT}`;
    const bar = (x, y, w, h) => { if (w > 0 && h > 0) ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
    const wide = (text, size, bold = true) => { ctx.font = face(size, bold); return ctx.measureText(text).width; };
    const put = (text, x, y, size, align, bold) => {
      ctx.font = face(size, bold);
      ctx.textAlign = align;
      ctx.textBaseline = "alphabetic";
      ctx.fillText(text, Math.round(x), Math.round(y));
    };
    // One line, made smaller until it fits the box and then cut short.
    function line(text, x, y, w, h, { size = h, align = "center", bold = true } = {}) {
      let px = Math.max(least, Math.floor(size));
      const needs = wide(text, px, bold);
      if (needs > w) px = Math.max(least, Math.floor((px * w) / needs));
      let shown = text;
      if (wide(shown, px, bold) > w) {
        const letters = [...text];
        while (letters.length > 1 && wide(`${letters.join("")}…`, px, bold) > w) letters.pop();
        shown = `${letters.join("").trimEnd()}…`;
      }
      const at = { left: x, center: x + w / 2, right: x + w - 1 }[align];
      put(shown, at, y + (h + CAPITAL * px) / 2, px, align, bold);
      return px;
    }
    // Several lines, as big as fits.
    function block(text, x, y, w, h, { size = h, bold = true } = {}) {
      const wrap = (px) => {
        const lines = [];
        let split = false;
        for (const paragraph of text.split("\n")) {
          let row = "";
          for (const word of paragraph.trim().split(/\s+/)) {
            const longer = row ? `${row} ${word}` : word;
            if (wide(longer, px, bold) <= w) { row = longer; continue; }
            if (row) lines.push(row);
            row = "";
            for (const char of word) {
              if (row && wide(row + char, px, bold) > w) { lines.push(row); row = ""; split = true; }
              row += char;
            }
          }
          lines.push(row);
        }
        return { lines, split };
      };
      let px = Math.max(least, Math.floor(size)), fit = wrap(px);
      while (px > least && (fit.split || fit.lines.length * px * 1.2 > h)) { px = Math.max(least, Math.floor(px * 0.94)); fit = wrap(px); }
      const high = px * 1.2, lines = fit.lines.slice(0, Math.max(1, Math.floor(h / high)));
      const top = y + (h - lines.length * high) / 2;
      lines.forEach((row, i) => put(row, x + w / 2, top + (i + 0.5) * high + (CAPITAL * px) / 2, px, "center", bold));
    }
    // Draws in a box turned to be read from the right-hand side: draw(width, height) gets the turned size.
    function upwards(x, y, w, h, draw) {
      ctx.save();
      ctx.translate(Math.round(x), Math.round(y + h));
      ctx.rotate(-Math.PI / 2);
      draw(h, w);
      ctx.restore();
    }
    const white = (draw) => { ctx.fillStyle = "#fff"; draw(); ctx.fillStyle = "#000"; };
    const dots = (x, y, w, size = 2, gap = 4) => { for (let at = 0; at + size <= w; at += size + gap) bar(x + at, y, size, size); };
    const frame = (x, y, w, h, thick) => { bar(x, y, w, thick); bar(x, y + h - thick, w, thick); bar(x, y, thick, h); bar(x + w - thick, y, thick, h); };
    return { ctx, mm, least, bar, wide, line, block, upwards, white, dots, frame, thin: mm(0.25), thick: mm(0.5) };
  }

  // Where n equal parts of a length start, on whole dots.
  const share = (length, count, i) => Math.round((length * i) / count);

  // ---- The kinds. size() is the height in dots when the item has none; draw() gets whatever height there is.

  const LANGUAGES = [
    ["", "As this device"], ["en-GB", "English (UK)"], ["en-US", "English (US)"], ["cs", "Čeština"], ["da", "Dansk"], ["de", "Deutsch"],
    ["es", "Español"], ["fr", "Français"], ["hr", "Hrvatski"], ["it", "Italiano"], ["hu", "Magyar"], ["nl", "Nederlands"], ["nb", "Norsk"],
    ["pl", "Polski"], ["pt", "Português"], ["ro", "Română"], ["sk", "Slovenčina"], ["fi", "Suomi"], ["sv", "Svenska"], ["tr", "Türkçe"],
    ["el", "Ελληνικά"], ["bg", "Български"], ["uk", "Українська"], ["ru", "Русский"], ["ja", "日本語"], ["zh", "中文"],
  ];
  const choose = (key, label, options, fallback = options[0][0]) =>
    ({ key, label, type: "select", options, default: fallback });
  const count = (key, label, fallback, min, max, step = 1) => ({ key, label, type: "number", default: fallback, min, max, step });
  const tick = (key, label, fallback = false) => ({ key, label, type: "checkbox", default: fallback });
  const field = (type, key, label, fallback = "") => ({ key, label, type, default: fallback });
  const LANGUAGE = choose("locale", "Language", LANGUAGES);
  const BEGIN = choose("begin", "Week starts on", [["1", "Monday"], ["0", "Sunday"]]);
  const NUMBER = { ...count("seed", "Number of the puzzle", 1, 0, 999999), seed: true };
  const ANSWER = tick("answer", "Print the answer");

  const weekdays = (o, style) => Array.from({ length: 7 }, (_, i) => say(new Date(Date.UTC(2024, 0, 7 + Number(o.begin) + i)), o.locale, { weekday: style }));

  const SHEETS = {
    calendar: {
      name: "Calendar", hint: "One month. Leave the month empty for the current one.",
      fields: [field("month", "month", "Month"), BEGIN, tick("weeks", "Week numbers"), tick("grid", "Boxes to write in"), LANGUAGE],
      size(o, W, mm) {
        const row = o.grid ? mm(9) : Math.max(mm(3.4), Math.round((W / (o.weeks ? 8 : 7)) * 0.8));
        return mm(6) + mm(4) + calendar(o).weeks.length * row;
      },
      draw(pen, o, W, H) {
        const { mm, bar, line } = pen, { first, weeks } = calendar(o);
        const lead = o.weeks ? 1 : 0, columns = 7 + lead, title = mm(6), head = mm(4), top = title + head;
        const x = (c) => share(W, columns, c), y = (r) => top + share(H - top - (o.grid ? pen.thin : 0), weeks.length, r);
        line(say(first, o.locale, { month: "long", year: "numeric" }), 0, 0, W, title - mm(0.5), { size: mm(4.4) });
        const short = weekdays(o, "short"), names = short.every((name) => pen.wide(name, pen.least) <= x(1) - 4) ? short : weekdays(o, "narrow");
        names.forEach((name, i) => line(name, x(i + lead), title, x(i + lead + 1) - x(i + lead), head, { size: mm(2.6) }));
        bar(0, top - pen.thin, W, pen.thin);
        if (lead && !o.grid) bar(x(1) - pen.thin, title, pen.thin, H - title);
        weeks.forEach(({ number, days }, r) => {
          const high = y(r + 1) - y(r), size = Math.min(high * 0.85, (x(1) - x(0)) * 0.72, o.grid ? mm(3) : mm(5));
          if (lead) line(String(number), 0, y(r), x(1) - pen.thin, high, { size: pen.least, bold: false });
          days.forEach((day, i) => {
            if (!day) return;
            const at = x(i + lead);
            if (o.grid) line(String(day), at + mm(0.8), y(r) + pen.thin, x(1) - mm(1), Math.min(high, mm(3.6)), { size, align: "left" });
            else line(String(day), at, y(r), x(i + lead + 1) - at, high, { size });
          });
          if (o.grid) bar(0, y(r + 1), W, pen.thin);
        });
        if (o.grid) for (let c = 0; c <= columns; c++) bar(Math.min(x(c), W - pen.thin), top, pen.thin, H - top);
      },
    },

    week: {
      name: "Week planner", hint: "Seven days with lines to write on. Add a date to print the dates of its week.",
      fields: [field("date", "date", "Any day of the week"), BEGIN, count("lines", "Lines for each day", 3, 1, 8), tick("notes", "Room for notes"), LANGUAGE],
      size: (o, W, mm) => (dateOf(o.date) ? mm(6) : 0) + (7 + (o.notes ? 1 : 0)) * o.lines * mm(6) + mm(0.5),
      draw(pen, o, W, H) {
        const { mm, bar, line, dots } = pen, day = dateOf(o.date), first = day && weekStart(day, Number(o.begin));
        const top = first ? mm(6) : 0, rows = 7 + (o.notes ? 1 : 0), left = Math.min(mm(12), Math.round(W * 0.3));
        if (first) {
          const dates = new Intl.DateTimeFormat(language(o.locale), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
          line(dates.formatRange(first, later(first, 6)), 0, 0, W, top - mm(0.5), { size: mm(3.6) });
        }
        const names = weekdays(o, "short"), y = (r) => top + share(H - top - pen.thick, rows, r);
        for (let r = 0; r < rows; r++) {
          const start = y(r), high = y(r + 1) - start;
          bar(0, start, W, pen.thick);
          for (let i = 1; i < o.lines; i++) dots(r < 7 ? left : 0, start + share(high, o.lines, i), W - (r < 7 ? left : 0));
          if (r === 7) continue;
          const each = Math.min(mm(5), first ? (high - pen.thick) / 2 : high - pen.thick);
          line(names[r], 0, start + pen.thick + 1, left - mm(1), each, { size: mm(3.6), align: "left" });
          if (first) line(String(later(first, r).getUTCDate()), 0, start + pen.thick + each, left - mm(1), each, { size: mm(3.6), align: "left", bold: false });
        }
        bar(0, H - pen.thick, W, pen.thick);
      },
    },

    habits: {
      name: "Habit tracker", hint: "A box for every habit on every day. Up to 10 habits.",
      fields: [
        field("text", "title", "Title"), field("textarea", "habits", "Habits, one on each line", "Water\nExercise\nRead\nNo phone in bed"),
        field("month", "month", "Month, or empty for plain numbers"), { ...count("days", "Days", 31, 1, 31), only: { month: "" } }, LANGUAGE,
      ],
      plan(o, mm) {
        const habits = linesOf(o.habits), month = dateOf(o.month);
        if (habits.length > 10) throw new Error("At most 10 habits fit side by side.");
        const days = month ? new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate() : o.days;
        const longest = Math.max(0, ...habits.map((habit) => habit.length));
        return { habits, month, days, title: o.title || (month ? say(month, o.locale, { month: "long", year: "numeric" }) : ""), head: mm(Math.min(24, Math.max(8, longest * 1.9 + 2))) };
      },
      size(o, W, mm) { const { days, title, head } = this.plan(o, mm); return (title ? mm(6) : 0) + head + days * mm(4.5) + mm(0.25); },
      draw(pen, o, W, H) {
        const { mm, bar, line } = pen, { habits, month, days, title, head } = this.plan(o, mm);
        const above = title ? mm(6) : 0, top = above + head, left = mm(month ? 9.5 : 5.5);
        if (title) line(title, 0, 0, W, above - mm(0.5), { size: mm(4) });
        const columns = Math.max(1, habits.length), x = (c) => left + share(W - left - pen.thin, columns, c), y = (r) => top + share(H - top - pen.thin, days, r);
        habits.forEach((habit, c) => pen.upwards(x(c), above, x(c + 1) - x(c), head, (w, h) => line(habit, mm(1), 0, w - mm(1.5), h, { size: mm(3.2), align: "left" })));
        for (let r = 0; r < days; r++) {
          const high = y(r + 1) - y(r), size = Math.min(mm(2.9), high * 0.9);
          line(String(r + 1), 0, y(r), mm(4.4), high, { size, align: "right" });
          if (!month) continue;
          const date = later(month, r), weekend = date.getUTCDay() % 6 === 0;
          line(say(date, o.locale, { weekday: "narrow" }), mm(5), y(r), mm(4), high, { size, bold: weekend });
        }
        for (let r = 0; r <= days; r++) bar(left, y(r), W - left, pen.thin);
        for (let c = 0; c <= columns; c++) bar(x(c), top, pen.thin, H - top);
      },
    },

    ruler: {
      name: "Ruler", hint: "Real size, along the paper. Check it once against a real ruler: if 100 mm comes out as 99, set the correction to 101.",
      fields: [count("length", "Length in cm", 10, 1, 50), choose("right", "Right side", [["none", "Nothing"], ["cm", "Centimetres"], ["inch", "Inches"]]), count("scale", "Correction in %", 100, 90, 110, 0.1)],
      size: (o, W, mm, dotsPerMm) => mm(2) * 2 + Math.round(o.length * 10 * dotsPerMm * (o.scale / 100)) + mm(0.25),
      draw(pen, o, W, H, dotsPerMm) {
        const { mm, bar, line } = pen, start = mm(2), shrink = Math.min(1, W / mm(o.right === "none" ? 13 : 26));
        const side = (unit, right) => {
          for (const { at, long, label } of ticks(unit, H - start * 2 - pen.thin, dotsPerMm * (o.scale / 100))) {
            const w = mm(long * shrink), y = start + at;
            bar(right ? W - w : 0, y, w, pen.thin);
            const room = mm(5.5 * shrink);
            if (label) line(label, right ? W - w - mm(0.6) - room : w + mm(0.6), y - mm(2), room, mm(4) + pen.thin, { size: mm(3.6), align: right ? "right" : "left" });
          }
        };
        side("cm", false);
        if (o.right !== "none") side(o.right, true);
      },
    },

    paper: {
      name: "Lined paper", hint: "Lines, squares, dots or music staves.",
      fields: [
        choose("pattern", "Pattern", [["lined", "Lines"], ["grid", "Squares"], ["dots", "Dots"], ["music", "Music"]]),
        { ...count("spacing", "Spacing in mm", 6, 2, 20, 0.5), only: { pattern: ["lined", "grid", "dots"] } }, count("length", "Length in mm", 80, 10, 500),
      ],
      size: (o, W, mm) => mm(o.length),
      draw(pen, o, W, H, dotsPerMm) {
        const { mm, bar } = pen, step = o.spacing * dotsPerMm, at = (i) => Math.round(i * step);
        if (o.pattern === "music") {
          const gap = 1.75 * dotsPerMm, stave = Math.round(gap * 4) + pen.thin, between = mm(8);
          for (let y = mm(2); y + stave <= H; y += stave + between) for (let i = 0; i < 5; i++) bar(0, y + Math.round(i * gap), W, pen.thin);
          return;
        }
        const thick = o.pattern === "dots" ? mm(0.35) : pen.thin;
        if (o.pattern === "lined") { for (let i = 1; at(i) + thick <= H; i++) bar(0, at(i), W, thick); return; }
        const across = Math.floor((W - thick) / step), down = Math.floor((H - thick) / step);
        const left = (W - at(across) - thick) >> 1, top = (H - at(down) - thick) >> 1;
        for (let c = 0; c <= across; c++) {
          if (o.pattern === "grid") bar(left + at(c), top, thick, at(down) + thick);
          else for (let r = 0; r <= down; r++) bar(left + at(c), top + at(r), thick, thick);
        }
        if (o.pattern === "grid") for (let r = 0; r <= down; r++) bar(left, top + at(r), at(across) + thick, thick);
      },
    },

    sudoku: {
      name: "Sudoku", hint: "Always has exactly one answer. The same number prints the same puzzle.",
      fields: [choose("level", "Level", [["easy", "Easy"], ["medium", "Medium"], ["hard", "Hard"]]), NUMBER, ANSWER],
      size: (o, W, mm) => W + mm(3.5),
      draw(pen, o, W, H) {
        const { mm, bar, line } = pen, { puzzle, solution } = sudoku(o), foot = mm(3.5);
        const cell = Math.max(1, Math.floor((Math.min(W, H - foot) - pen.thick) / 9)), side = cell * 9, left = (W - side - pen.thick) >> 1;
        for (let i = 0; i <= 9; i++) {
          const strong = i % 3 === 0, thick = strong ? pen.thick : pen.thin, shift = (pen.thick - thick) >> 1;
          bar(left + i * cell + shift, 0, thick, side + pen.thick);
          bar(left, i * cell + shift, side + pen.thick, thick);
        }
        solution.forEach((digit, i) => {
          if (!puzzle[i] && !o.answer) return;
          line(String(digit), left + (i % 9) * cell + pen.thick / 2, Math.floor(i / 9) * cell + pen.thick / 2, cell, cell, { size: cell * 0.68, bold: Boolean(puzzle[i]) });
        });
        const level = o.level[0].toUpperCase() + o.level.slice(1);
        line(`${level} · No. ${o.seed}${o.answer ? " · Answer" : ""}`, 0, side + pen.thick, W, foot, { size: pen.least, bold: false });
      },
    },

    maze: {
      name: "Maze", hint: "From the gap at the top to the gap at the bottom. There’s always one way through.",
      fields: [choose("paths", "Paths", [["wide", "Wide"], ["medium", "Medium"], ["narrow", "Narrow"]], "medium"), count("length", "Length in mm", 60, 10, 300), NUMBER, ANSWER],
      size: (o, W, mm) => mm(o.length) + mm(3.5),
      draw(pen, o, W, H) {
        const { mm, bar, line } = pen, wall = mm(0.35), cell = mm({ wide: 5, medium: 3.6, narrow: 2.6 }[o.paths]), foot = mm(3.5);
        const columns = Math.max(2, Math.floor((W - wall) / cell)), rows = Math.max(2, Math.floor((H - foot - wall) / cell));
        const { right, down, way } = maze(o.seed, columns, rows), left = Math.max(0, (W - columns * cell - wall) >> 1);
        const x = (c) => left + c * cell, y = (r) => r * cell;
        bar(x(1), 0, (columns - 1) * cell + wall, wall);
        bar(left, 0, wall, rows * cell + wall);
        for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
          const at = r * columns + c;
          if (!right[at]) bar(x(c + 1), y(r), wall, cell + wall);
          if (!down[at] && at < columns * rows - 1) bar(x(c), y(r + 1), cell + wall, wall);
        }
        if (o.answer) {
          const thick = Math.max(2, Math.round(cell * 0.32)), middle = (cell + wall - thick) >> 1;
          bar(x(0) + middle, 0, thick, middle);
          bar(x(columns - 1) + middle, y(rows - 1) + middle, thick, cell - middle + wall);
          for (let i = 1; i < way.length; i++) {
            const [a, b] = [Math.min(way[i - 1], way[i]), Math.max(way[i - 1], way[i])];
            bar(x(a % columns) + middle, y(Math.floor(a / columns)) + middle, b - a === 1 ? cell + thick : thick, b - a === 1 ? thick : cell + thick);
          }
        }
        line(`No. ${o.seed}`, 0, rows * cell + wall, W - cell - wall, foot, { size: pen.least, bold: false, align: "left" });
      },
    },

    words: {
      name: "Word search", hint: "Hides your words between random letters. The grid gets longer when they need room.",
      fields: [
        field("textarea", "words", "Words, one on each line", "PRINTER\nPAPER\nLABEL\nSTICKER\nBARCODE\nICON"), count("columns", "Letters across", 12, 6, 18),
        choose("ways", "Words run", [["easy", "Across and down"], ["medium", "Diagonally too"], ["hard", "Backwards too"]]), tick("list", "Print the words", true), NUMBER, ANSWER,
      ],
      LIST_ROW: 4,
      size(o, W, mm) {
        const { columns, rows, list } = wordSearch(o);
        return Math.floor((W - mm(0.25) * 2) / columns) * rows + mm(0.25) * 2 + (o.list ? mm(1.5) + Math.ceil(list.length / 2) * mm(this.LIST_ROW) : 0) + mm(3.5);
      },
      draw(pen, o, W, H) {
        const { mm, bar, line } = pen, { columns, rows, list, places, grid } = wordSearch(o), foot = mm(3.5), edge = pen.thin;
        const under = foot + (o.list ? mm(1.5) + Math.ceil(list.length / 2) * mm(this.LIST_ROW) : 0);
        const cell = Math.max(1, Math.floor(Math.min((W - edge * 2) / columns, (H - under - edge * 2) / rows))), left = (W - columns * cell) >> 1;
        pen.frame(left - edge, 0, columns * cell + edge * 2, rows * cell + edge * 2, edge);
        const marked = new Set(o.answer ? places.flatMap(({ cells }) => cells) : []);
        grid.forEach((letter, i) => {
          const x = left + (i % columns) * cell, y = edge + Math.floor(i / columns) * cell;
          const draw = () => line(letter, x, y, cell, cell, { size: cell * 0.72 });
          if (marked.has(i)) { bar(x, y, cell, cell); pen.white(draw); } else draw();
        });
        let y = rows * cell + edge * 2;
        if (o.list) {
          list.forEach((word, i) => line(word, (i % 2) * (W / 2), y + mm(1.5) + Math.floor(i / 2) * mm(this.LIST_ROW), W / 2 - mm(1), mm(this.LIST_ROW), { size: mm(2.8), align: "left" }));
          y += under - foot;
        }
        line(`No. ${o.seed}${o.answer ? " · Answer" : ""}`, 0, y, W, foot, { size: pen.least, bold: false, align: "left" });
      },
    },

    bingo: {
      name: "Bingo card", hint: "Every number gives a different card. Leave the words empty for ordinary numbers.",
      fields: [choose("size", "Size", [["5", "5 × 5"], ["4", "4 × 4"], ["3", "3 × 3"]]), tick("free", "Free square in the middle", true), field("textarea", "words", "Own words, one on each line"), { ...NUMBER, label: "Number of the card" }],
      title: (o) => (o.size === "5" && !linesOf(o.words).length ? [..."BINGO"] : ["BINGO"]),
      size: (o, W, mm) => mm(8) + W + mm(3.5),
      draw(pen, o, W, H) {
        const { mm, bar, line } = pen, side = Number(o.size), cards = bingo(o), head = mm(8), foot = mm(3.5), heads = this.title(o);
        const x = (c) => share(W - pen.thin, side, c), y = (r) => head + share(H - head - foot - pen.thin, side, r);
        bar(0, 0, W, head);
        pen.white(() => heads.forEach((text, i) => line(text, share(W, heads.length, i), 0, W / heads.length, head, { size: mm(6) })));
        for (let i = 0; i <= side; i++) { bar(x(i), head, pen.thin, y(side) - head); bar(0, y(i), W, pen.thin); }
        cards.forEach((text, i) => {
          const c = i % side, r = Math.floor(i / side), w = x(c + 1) - x(c) - pen.thin, h = y(r + 1) - y(r) - pen.thin;
          if (text !== FREE) { pen.block(text, x(c) + pen.thin + 2, y(r) + pen.thin, w - 4, h, { size: Math.min(w, h) * 0.55 }); return; }
          bar(x(c), y(r), w + pen.thin, h + pen.thin);
          pen.white(() => line("FREE", x(c) + pen.thin, y(r) + pen.thin, w - pen.thin, h, { size: mm(3) }));
        });
        line(`No. ${o.seed}`, 0, H - foot, W, foot, { size: pen.least, bold: false });
      },
    },

    noughts: {
      name: "Noughts and crosses", hint: "Empty boards to play tic-tac-toe on.",
      fields: [count("boards", "Boards", 4, 1, 24), count("across", "Side by side", 2, 1, 4)],
      size: (o, W, mm) => { const rows = Math.ceil(o.boards / o.across), gap = mm(4); return rows * Math.floor((W - gap * (o.across - 1)) / o.across) + (rows - 1) * gap; },
      draw(pen, o, W, H) {
        const { mm, bar } = pen, gap = mm(4), rows = Math.ceil(o.boards / o.across), thick = pen.thick;
        const side = Math.floor(Math.min((W - gap * (o.across - 1)) / o.across, (H - gap * (rows - 1)) / rows));
        const left = (W - side * o.across - gap * (o.across - 1)) >> 1;
        for (let i = 0; i < o.boards; i++) {
          const x = left + (i % o.across) * (side + gap), y = Math.floor(i / o.across) * (side + gap);
          for (const part of [1, 2]) {
            bar(x + share(side - thick, 3, part), y, thick, side);
            bar(x, y + share(side - thick, 3, part), side, thick);
          }
        }
      },
    },

    scores: {
      name: "Score table", hint: "A column for each player and a row for each round. Up to 8 players.",
      fields: [field("text", "title", "Title"), field("textarea", "players", "Players, one on each line", "Player 1\nPlayer 2\nPlayer 3"), count("rounds", "Rounds", 10, 1, 40), tick("total", "Row for the total", true)],
      size: (o, W, mm) => (o.title ? mm(6) : 0) + mm(7) + (o.rounds + (o.total ? 1 : 0)) * mm(6.5) + mm(0.25),
      draw(pen, o, W, H) {
        const { mm, bar, line } = pen, players = linesOf(o.players), above = o.title ? mm(6) : 0, rows = o.rounds + (o.total ? 1 : 0);
        if (players.length > 8) throw new Error("At most 8 players fit side by side.");
        const columns = Math.max(1, players.length), left = mm(5.5), top = above + mm(7);
        const x = (c) => left + share(W - left - pen.thin, columns, c), y = (r) => top + share(H - top - pen.thin, rows, r);
        if (o.title) line(o.title, 0, 0, W, above - mm(0.5), { size: mm(4) });
        bar(left, above, W - left, top - above);
        pen.white(() => players.forEach((name, c) => line(name, x(c) + mm(0.9), above, x(c + 1) - x(c) - mm(1.6), top - above, { size: mm(3.4) })));
        for (let r = 0; r < rows; r++) line(r < o.rounds ? String(r + 1) : "=", 0, y(r), left - mm(0.8), y(r + 1) - y(r), { size: mm(r < o.rounds ? 2.8 : 4), align: "right" });
        for (let r = 1; r <= rows; r++) bar(left, y(r), W - left, o.total && r === o.rounds ? pen.thick : pen.thin);
        for (let c = 0; c <= columns; c++) bar(x(c), top, pen.thin, H - top);
      },
    },

    cable: {
      name: "Cable flag", hint: "Wrap the empty part around the cable, fold at the dashed line and stick the two halves together. It reads the right way on both sides.",
      w: 25,
      fields: [
        field("textarea", "text", "Text", "Router\nPort 1"), count("cable", "Cable thickness in mm", 5, 1, 30, 0.5), count("flag", "Length of the flag in mm", 25, 8, 100),
        count("size", "Text size in mm, 0 for as big as fits", 0, 0, 30, 0.5), tick("along", "Text along the paper"),
      ],
      size: (o, W, mm) => mm(o.flag) * 2 + mm(o.cable * Math.PI),
      draw(pen, o, W, H) {
        const { ctx, mm } = pen, wrap = Math.min(H >> 1, mm(o.cable * Math.PI)), flag = (H - wrap) >> 1, edge = mm(1);
        const size = o.size ? mm(o.size) : mm(12), text = String(o.text).trim();
        const half = () => {
          const draw = (w, h) => pen.block(text, edge, edge, w - edge * 2, h - edge * 2, { size });
          if (o.along) pen.upwards(0, 0, W, flag, draw); else draw(W, flag);
        };
        half();
        // Folding turns the lower half over its top edge, so it has to be upside down, not mirrored.
        ctx.save();
        ctx.translate(W, H);
        ctx.rotate(Math.PI);
        half();
        ctx.restore();
        const dash = mm(1.5);
        for (let x = 0; x < W; x += dash * 2) pen.bar(x, (H - pen.thin) >> 1, Math.min(dash, W - x), pen.thin);
      },
    },

    total: {
      name: "List with a total", hint: "One “item | price” on each line. “2 x 3.50” works as a price too.",
      fields: [field("text", "title", "Title"), field("textarea", "text", "Items", "Coffee | 2 x 3.50\nCake | 4.20"), field("text", "currency", "Currency"), field("text", "label", "Word for the total", "Total")],
      // Long lines take two rows: the name first and the price below. Guessed from the letters, because size() can't measure.
      long: ({ name, price, times }, o, W, mm) => [name, times, price, price && o.currency].filter(Boolean).join("  ").length * mm(3.4) * 0.52 > W,
      size(o, W, mm) {
        const { rows, unread } = total(o);
        return (o.title ? mm(7) : 0) + rows.reduce((high, row) => high + mm(5) * (this.long(row, o, W, mm) ? 2 : 1), 0) + mm(8.5) + (unread.length ? mm(4) : 0);
      },
      draw(pen, o, W, H) {
        const { mm, bar, line } = pen, { rows, sum, unread, write } = total(o), size = mm(3.4), row = mm(5);
        // A single sign goes in front, as in £5, and anything longer behind, as in 500 Ft.
        const sign = o.currency.trim(), money = (text) => (!sign ? text : [...sign].length > 1 ? `${text} ${sign}` : text.startsWith("-") ? `-${sign}${text.slice(1)}` : sign + text);
        let y = 0;
        if (o.title) { line(o.title, 0, 0, W, mm(6), { size: mm(4.5) }); y = mm(7); }
        for (const entry of rows) {
          const { price, times, cents } = entry;
          let { name } = entry;
          if (this.long(entry, o, W, mm)) { line(name, 0, y, W, row, { size, align: "left", bold: false }); name = ""; y += row; }
          const shown = cents === null ? price : money(price), right = shown ? Math.min(W * 0.6, pen.wide(shown, size, false) + mm(0.5)) : 0;
          if (shown) line(shown, W - right, y, right, row, { size, align: "right", bold: false });
          const room = W - right - mm(1.5), extra = times ? `  ${times}` : "", needs = extra ? Math.min(room * 0.6, pen.wide(extra, size, false)) : 0;
          const used = Math.min(room - needs, pen.wide(name, size, false));
          if (name) line(name, 0, y, room - needs, row, { size, align: "left", bold: false });
          if (extra) line(extra.trim(), used + mm(1.5), y, needs, row, { size, align: "left", bold: false });
          y += row;
        }
        bar(0, y + mm(0.6), W, pen.thick);
        y += mm(1.5);
        const amount = money(write(sum)), big = mm(5), right = Math.min(W * 0.7, pen.wide(amount, big) + mm(0.5));
        line(o.label, 0, y, W - right - mm(1.5), mm(7), { size: big, align: "left" });
        line(amount, W - right, y, right, mm(7), { size: big, align: "right" });
        if (unread.length) line(`Not counted: ${unread.join(", ")}`, 0, y + mm(7), W, mm(4), { size: mm(2.6), align: "left" });
      },
    },

    date: {
      name: "Date", hint: "A large date, or the number of days to it. Leave the date empty for today.",
      fields: [
        choose("mode", "Show", [["page", "Large date"], ["line", "One line"], ["days", "Days to go"]]), field("text", "label", "Words above"),
        field("date", "date", "Date"), count("ahead", "Days later", 0, -3650, 3650), LANGUAGE,
      ],
      size: (o, W, mm) => (o.label.trim() ? mm(6) : 0) + (o.mode === "line" ? Math.max(mm(4), Math.round(W * 0.16)) : Math.round(W * 0.68)),
      draw(pen, o, W, H) {
        const { mm, line } = pen, date = later(dateOf(o.date) ?? today(), o.ahead), top = o.label.trim() ? mm(6) : 0, high = H - top;
        if (top) line(o.label.trim(), 0, 0, W, top - mm(0.5), { size: mm(4.4) });
        if (o.mode === "line") { line(say(date, o.locale, { day: "numeric", month: "short", year: "numeric" }), 0, top, W, high, { size: high * 1.1 }); return; }
        let above = say(date, o.locale, { weekday: "long" }), number = String(date.getUTCDate()), below = say(date, o.locale, { month: "long", year: "numeric" });
        if (o.mode === "days") {
          const parts = new Intl.RelativeTimeFormat(language(o.locale)).formatToParts(Math.round((date - today()) / DAY), "day");
          const at = parts.findIndex((part) => part.type === "integer"), last = parts.findLastIndex((part) => part.type === "integer");
          const words = (list) => list.map((part) => part.value).join("").trim();
          above = words(parts.slice(0, at)); number = words(parts.slice(at, last + 1)); below = words(parts.slice(last + 1));
        }
        const a = Math.round(high * 0.2), b = Math.round(high * 0.2);
        if (above) line(above, 0, top, W, a, { size: a * 0.9 });
        line(number, 0, top + a, W, high - a - b, { size: (high - a - b) * 1.25 });
        if (below) line(below, 0, H - b, W, b, { size: b * 0.9 });
      },
    },
  };

  // Fills in what's missing and puts wrong values right, so that half-typed options never break a sheet.
  function clean(sheet, options = {}) {
    if (!Object.hasOwn(SHEETS, sheet)) throw new Error("This design uses a sheet that isn’t in this version.");
    return Object.fromEntries(SHEETS[sheet].fields.map(({ key, type, default: fallback, options: choices, min, max, step, seed }) => {
      const value = options?.[key] ?? fallback;
      if (type === "checkbox") return [key, value === true || value === "true"];
      if (type === "select") return [key, choices.some(([choice]) => choice === String(value)) ? String(value) : fallback];
      if (type !== "number") return [key, String(value)];
      if (seed && String(value).trim() && !Number.isFinite(Number(value))) return [key, String(value).trim()]; // any text works as a seed
      const number = String(value).trim() ? Number(value) : NaN;
      if (!Number.isFinite(number)) return [key, fallback];
      return [key, Math.min(max, Math.max(min, step === 1 ? Math.round(number) : number))];
    }));
  }

  // The height in dots a sheet takes by itself.
  function size(sheet, options, wDots, dotsPerMm) {
    const o = clean(sheet, options), mm = (length) => Math.max(1, Math.round(length * dotsPerMm));
    return Math.max(1, Math.round(SHEETS[sheet].size(o, wDots, mm, dotsPerMm)));
  }

  // Draws on a white context. Both may throw an Error that says what to change.
  function draw(ctx, sheet, options, wDots, hDots, dotsPerMm) {
    const o = clean(sheet, options);
    ctx.save();
    ctx.fillStyle = "#000";
    try { SHEETS[sheet].draw(penFor(ctx, dotsPerMm), o, wDots, hDots, dotsPerMm); } finally { ctx.restore(); }
  }

  TP.sheets = {
    kinds: Object.entries(SHEETS).map(([sheet, { name, hint, fields, w = 48 }]) => ({ sheet, name, hint, fields, defaults: { w } })),
    size, draw, clean,
    now: () => new Date(), // replaced in tests
    make: { calendar, sudoku, solve, isGentle, maze, wordSearch, bingo, total, ticks },
  };
})();
