// Makes QR codes and barcodes as plain patterns, one value per module, 1 = black. No DOM access.
// Written for this project from the published standards (ISO/IEC 18004 for QR, 15417 for Code 128,
// 15420 for EAN and UPC, 16388 for Code 39, 16390 for interleaved 2 of 5, EN 798 for Codabar) and the makers'
// descriptions of Code 93, MSI and Pharmacode. codes2d.js draws the 2D barcodes. Errors say what to change, because the page shows them as they are.
(() => {
  "use strict";
  const TP = (globalThis.WebThermalPrint ??= {});

  // ---- QR codes: text as UTF-8 bytes, any version

  // From the standard, for versions 1 to 40: check bytes in each block, and how many blocks.
  const QR_LEVELS = {
    L: {
      format: 1,
      check: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
      blocks: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
    },
    M: {
      format: 0,
      check: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
      blocks: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
    },
    Q: {
      format: 3,
      check: [13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
      blocks: [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
    },
    H: {
      format: 2,
      check: [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
      blocks: [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
    },
  };

  // Arithmetic on bytes, as Reed-Solomon needs it.
  const EXP = new Uint8Array(510), LOG = new Uint8Array(256);
  for (let i = 0, v = 1; i < 255; i++) {
    EXP[i] = EXP[i + 255] = v;
    LOG[v] = i;
    v = (v << 1) ^ (v & 0x80 ? 0x11d : 0);
  }
  const times = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

  function checkBytes(data, count) {
    let divisor = [1];
    for (let i = 0; i < count; i++) {
      const next = [...divisor, 0];
      divisor.forEach((c, j) => { next[j + 1] ^= times(c, EXP[i]); });
      divisor = next;
    }
    const rest = new Uint8Array(data.length + count);
    rest.set(data);
    for (let i = 0; i < data.length; i++) {
      const factor = rest[i];
      if (factor) divisor.forEach((c, j) => { rest[i + j] ^= times(c, factor); });
    }
    return rest.slice(data.length);
  }

  // Where the centres of the small squares go, along both axes.
  function alignment(version) {
    if (version === 1) return [];
    const count = Math.floor(version / 7) + 2, last = version * 4 + 10;
    const step = version === 32 ? 26 : Math.ceil((last - 6) / (count - 1) / 2) * 2;
    return [6, ...Array.from({ length: count - 1 }, (_, i) => last - step * (count - 2 - i))];
  }

  // How many bytes a version holds, data and check bytes together.
  function capacity(version) {
    const size = version * 4 + 17, squares = alignment(version).length;
    let modules = size * size - 3 * 64 - 2 * 15 - 1 - 2 * (size - 16);
    if (squares) modules -= (squares * squares - 3) * 25 - (squares - 2) * 2 * 5;
    if (version >= 7) modules -= 36;
    return modules >> 3;
  }

  const bch = (value, bits, polynomial, degree) => {
    let rest = value << degree;
    for (let i = bits - 1; i >= 0; i--) if (rest & (1 << (i + degree))) rest ^= polynomial << i;
    return (value << degree) | rest;
  };
  const formatBits = (level, mask) => bch((QR_LEVELS[level].format << 3) | mask, 5, 0x537, 10) ^ 0x5412;
  const versionBits = (version) => bch(version, 6, 0x1f25, 12);

  const MASKS = [
    (x, y) => (x + y) % 2 === 0,
    (x, y) => y % 2 === 0,
    (x) => x % 3 === 0,
    (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + (y >> 1)) % 2 === 0,
    (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
    (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ];

  // How hard a pattern is to scan: long runs, solid blocks, false corner marks and uneven darkness.
  function penalty(dots, size) {
    let score = 0, dark = 0;
    const lines = [(i, j) => dots[i * size + j], (i, j) => dots[j * size + i]];
    for (const at of lines) {
      for (let i = 0; i < size; i++) {
        let run = 1, window = at(i, 0);
        for (let j = 1; j <= size; j++) {
          if (j < size && at(i, j) === at(i, j - 1)) run++;
          else { if (run >= 5) score += run - 2; run = 1; }
          if (j === size) break;
          window = ((window << 1) | at(i, j)) & 0x7ff;
          if (j >= 10 && (window === 0x5d0 || window === 0x05d)) score += 40;
        }
      }
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const v = dots[y * size + x];
        dark += v;
        if (x + 1 < size && y + 1 < size && v === dots[y * size + x + 1] && v === dots[(y + 1) * size + x] && v === dots[(y + 1) * size + x + 1]) score += 3;
      }
    }
    return score + Math.floor(Math.abs((dark * 20) / (size * size) - 10)) * 10;
  }

  // Resolves to { dots, width, height } with one value per module and no margin. level is how much damage it
  // survives: L about 7%, M 15%, Q 25% and H 30%.
  function qr(text, { level = "M" } = {}) {
    const bytes = new TextEncoder().encode(text);
    if (!bytes.length) throw new Error("Type the text or link for the QR code.");
    const { check, blocks } = QR_LEVELS[level];

    const dataBytes = (v) => capacity(v) - check[v - 1] * blocks[v - 1];
    let version = 1;
    while (version <= 40 && 4 + (version < 10 ? 8 : 16) + bytes.length * 8 > dataBytes(version) * 8) version++;
    if (version > 40) throw new Error("That’s too long for a QR code. Shorten it.");

    // The message: kind, length, bytes, an end mark, then filler.
    const room = dataBytes(version), bits = [];
    const put = (value, count) => { for (let i = count - 1; i >= 0; i--) bits.push((value >> i) & 1); };
    put(4, 4);
    put(bytes.length, version < 10 ? 8 : 16);
    for (const b of bytes) put(b, 8);
    put(0, Math.min(4, room * 8 - bits.length));
    put(0, (8 - (bits.length % 8)) % 8);
    const message = new Uint8Array(room);
    message.forEach((_, i) => {
      message[i] = i * 8 < bits.length ? bits.slice(i * 8, i * 8 + 8).reduce((v, b) => (v << 1) | b, 0) : (i - bits.length / 8) % 2 ? 0x11 : 0xec;
    });

    // Split into blocks, add check bytes to each, and interleave them.
    const count = blocks[version - 1], checks = check[version - 1];
    const short = Math.floor(room / count), longer = room % count;
    const parts = [];
    for (let i = 0, at = 0; i < count; i++) {
      const data = message.subarray(at, (at += short + (i >= count - longer ? 1 : 0)));
      parts.push({ data, check: checkBytes(data, checks) });
    }
    const stream = [];
    for (let i = 0; i <= short; i++) for (const p of parts) if (i < p.data.length) stream.push(p.data[i]);
    for (let i = 0; i < checks; i++) for (const p of parts) stream.push(p.check[i]);

    // The fixed marks. taken says which modules the message may not use.
    const size = version * 4 + 17;
    const dots = new Uint8Array(size * size), taken = new Uint8Array(size * size);
    const set = (x, y, on) => {
      if (x < 0 || y < 0 || x >= size || y >= size) return;
      dots[y * size + x] = on ? 1 : 0;
      taken[y * size + x] = 1;
    };
    for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, ring !== 2 && ring !== 4);
      }
    }
    const centres = alignment(version);
    centres.forEach((cy, i) => centres.forEach((cx, j) => {
      const last = centres.length - 1;
      if ((i === 0 && (j === 0 || j === last)) || (i === last && j === 0)) return; // a corner mark is there
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));
    const drawFormat = (mask) => {
      const value = formatBits(level, mask), bit = (i) => (value >> i) & 1;
      for (let i = 0; i <= 5; i++) set(8, i, bit(i));
      set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
      for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
      set(8, size - 8, 1);
    };
    drawFormat(0); // reserves its place
    if (version >= 7) {
      const value = versionBits(version);
      for (let i = 0; i < 18; i++) {
        const a = size - 11 + (i % 3), b = Math.floor(i / 3), on = (value >> i) & 1;
        set(a, b, on); set(b, a, on);
      }
    }

    // The message snakes up and down in columns two wide, from the bottom right.
    let at = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let step = 0; step < size; step++) {
        const y = (right + 1) & 2 ? step : size - 1 - step;
        for (const x of [right, right - 1]) {
          if (taken[y * size + x]) continue;
          if (at < stream.length * 8) dots[y * size + x] = (stream[at >> 3] >> (7 - (at & 7))) & 1;
          at++;
        }
      }
    }

    // Of the eight ways to break up the pattern, keep the easiest to scan.
    let best = null;
    const plain = dots.slice();
    MASKS.forEach((flip, mask) => {
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const i = y * size + x;
        if (!taken[i]) dots[i] = plain[i] ^ (flip(x, y) ? 1 : 0);
      }
      drawFormat(mask);
      const score = penalty(dots, size);
      if (!best || score < best.score) best = { score, mask, dots: dots.slice() };
    });
    return { dots: best.dots, width: size, height: size, version, mask: best.mask };
  }

  // ---- Barcodes with bars only. Each resolves to { bars, quiet, label }: bars has one value per module, quiet
  // is the white space needed at each side in modules, and label is what to write underneath. If there is a
  // note, it's something to tell the person who types.

  const CODE128 = (
    "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 " +
    "223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 " +
    "112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 " +
    "311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 " +
    "122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 " +
    "214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112"
  ).split(" ");

  // Turns widths such as "212222" into modules, starting with a bar.
  const widths = (text) => Array.from(text).flatMap((n, i) => new Array(+n).fill(i % 2 ? 0 : 1));

  function code128(text) {
    if (!text) throw new Error("Type the text or number for the barcode.");
    if (/[^ -~]/.test(text)) throw new Error("This barcode takes plain letters, numbers and symbols only, without accents.");
    // Set C packs two digits into one symbol, so it's worth using for longer runs of digits.
    const symbols = [];
    let set = null;
    const use = (next) => {
      if (set === next) return;
      symbols.push(set === null ? { B: 104, C: 105 }[next] : { B: 100, C: 99 }[next]);
      set = next;
    };
    for (let i = 0; i < text.length;) {
      let digits = /^\d*/.exec(text.slice(i))[0].length;
      const edge = i === 0 || i + digits === text.length;
      if (set === "C" ? digits >= 2 : digits >= (edge ? 4 : 6) || (digits === text.length && digits === 2)) {
        if (set !== "C" && digits % 2) { use("B"); symbols.push(text.charCodeAt(i++) - 32); digits--; }
        use("C");
        for (; digits >= 2; digits -= 2, i += 2) symbols.push(+text.slice(i, i + 2));
      } else {
        use("B");
        symbols.push(text.charCodeAt(i++) - 32);
      }
    }
    symbols.push(symbols.reduce((sum, v, i) => sum + v * Math.max(1, i), 0) % 103, 106);
    return { bars: symbols.flatMap((v) => widths(CODE128[v])), quiet: 10, label: text };
  }

  const DIGITS = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
  const flip = (bits) => bits.replace(/./g, (b) => 1 - b);
  const back = (bits) => [...bits].reverse().join("");
  const oddDigit = (d) => DIGITS[d], evenDigit = (d) => back(flip(DIGITS[d])), rightDigit = (d) => flip(DIGITS[d]);
  const EAN13_FIRST = ["OOOOOO", "OOEOEE", "OOEEOE", "OOEEEO", "OEOOEE", "OEEOOE", "OEEEOO", "OEOEOE", "OEOEEO", "OEEOEO"];
  const UPCE_LAST = ["EEEOOO", "EEOEOO", "EEOOEO", "EEOOOE", "EOEEOO", "EOOEEO", "EOOOEE", "EOEOEO", "EOEOOE", "EOOEOE"];
  const paired = (digits, pattern) => Array.from(digits, (d, i) => (pattern[i] === "O" ? oddDigit(d) : evenDigit(d))).join("");
  const bits = (text) => Array.from(text, Number);

  const checkDigit = (digits) => (10 - (Array.from(digits).reverse().reduce((sum, d, i) => sum + d * (i % 2 ? 1 : 3), 0) % 10)) % 10;

  // Accepts the number with or without its last, checking digit.
  function complete(text, length, name) {
    const digits = text.replace(/[\s-]/g, "");
    if (!digits) throw new Error("Type the number for the barcode.");
    if (!/^\d+$/.test(digits) || (digits.length !== length && digits.length !== length - 1)) {
      throw new Error(`${name} needs ${length} digits, or ${length - 1} to have the last one worked out.`);
    }
    const body = digits.slice(0, length - 1), last = checkDigit(name === "UPC-E" ? upcA(body) : body);
    if (digits.length === length && +digits.at(-1) !== last) {
      throw new Error(`The last digit should be ${last}. Check the number for a typing mistake.`);
    }
    return body + last;
  }

  function ean13(text) {
    const n = complete(text, 13, "EAN-13");
    return {
      bars: bits(`101${paired(n.slice(1, 7), EAN13_FIRST[n[0]])}01010${Array.from(n.slice(7), rightDigit).join("")}101`),
      quiet: 11, label: `${n[0]} ${n.slice(1, 7)} ${n.slice(7)}`,
    };
  }
  function ean8(text) {
    const n = complete(text, 8, "EAN-8");
    return { bars: bits(`101${Array.from(n.slice(0, 4), oddDigit).join("")}01010${Array.from(n.slice(4), rightDigit).join("")}101`), quiet: 7, label: `${n.slice(0, 4)} ${n.slice(4)}` };
  }
  function upca(text) {
    const n = complete(text, 12, "UPC-A");
    return { ...ean13(`0${n}`), quiet: 9, label: `${n[0]} ${n.slice(1, 6)} ${n.slice(6, 11)} ${n[11]}` };
  }
  // The full UPC-A number a short UPC-E one stands for, without its last digit.
  function upcA(body) {
    const [system, a, b, c, d, e, last] = body;
    if (last <= "2") return `${system}${a}${b}${last}0000${c}${d}${e}`;
    if (last === "3") return `${system}${a}${b}${c}00000${d}${e}`;
    if (last === "4") return `${system}${a}${b}${c}${d}00000${e}`;
    return `${system}${a}${b}${c}${d}${e}0000${last}`;
  }
  function upce(text) {
    const typed = text.replace(/[\s-]/g, "");
    const n = complete(/^\d{6}$/.test(typed) ? `0${typed}` : typed, 8, "UPC-E"); // 6 digits is how it's usually written
    if (n[0] > "1") throw new Error("A UPC-E number starts with 0 or 1.");
    const pattern = UPCE_LAST[n[7]];
    const flipped = pattern.replace(/./g, (p) => (p === "E" ? "O" : "E"));
    return { bars: bits(`101${paired(n.slice(1, 7), n[0] === "0" ? pattern : flipped)}010101`), quiet: 9, label: `${n[0]} ${n.slice(1, 7)} ${n[7]}` };
  }

  // A book's number is an EAN-13 that starts with 978 or 979. Older books have ten digits, where the last
  // one can be an X.
  function isbn(text) {
    const typed = text.replace(/^isbn(-1[03])?:?\s*/i, "").toUpperCase(), n = typed.replace(/[\s-]/g, "");
    if (!n) throw new Error("Type the ISBN of the book.");
    if (/^97/.test(n) && n.length > 10 ? !/^\d{12,13}$/.test(n) : !/^\d{9}[\dX]?$/.test(n)) {
      throw new Error("An ISBN has 13 digits and starts with 978 or 979, or has 10 digits on older books.");
    }
    if (!/^97[89]/.test(n) && n.length > 10) throw new Error("An ISBN with 13 digits starts with 978 or 979.");
    let full = typed;
    if (n.length <= 10) {
      const sum = Array.from(n.slice(0, 9)).reduce((total, d, i) => total + d * (10 - i), 0), last = "0123456789X"[(11 - (sum % 11)) % 11];
      if (n.length === 10 && n[9] !== last) throw new Error(`The last character should be ${last}. Check the ISBN for a typing mistake.`);
      full = `978-${n.length === 10 ? typed.replace(/[\s-]*.$/, "") : typed}`;
    } else if (n.length === 13) full = typed.replace(/[\s-]*.$/, "");
    const { bars, quiet, label } = ean13(n.length <= 10 ? full : n);
    // Keep the hyphens someone typed, because where they go depends on the country and publisher.
    const digits = label.replace(/ /g, "");
    return { bars, quiet, label: `ISBN ${typed.includes("-") ? `${full.trim().replace(/[\s-]+/g, "-")}-${digits[12]}` : digits}` };
  }

  // The small extra barcode beside a product or book number, for an issue (2 digits) or a price (5 digits).
  const ADD_ON_5 = ["EEOOO", "EOEOO", "EOOEO", "EOOOE", "OEEOO", "OOEEO", "OOOEE", "OEOEO", "OEOOE", "OOEOE"];
  const withAddOn = (draw) => (text) => {
    const [number, ...rest] = text.split("+"), extra = rest.join("+").replace(/[\s-]/g, "");
    if (!rest.length) return draw(text);
    if (!/^(\d{2}|\d{5})$/.test(extra)) throw new Error("After the + there must be 2 or 5 digits.");
    const { bars, quiet, label } = draw(number.trim());
    const pattern = extra.length === 2 ? ["OO", "OE", "EO", "EE"][extra % 4] : ADD_ON_5[Array.from(extra).reduce((sum, d, i) => sum + d * (i % 2 ? 9 : 3), 0) % 10];
    const small = Array.from(extra, (d, i) => paired(d, pattern[i])).join("01");
    return { bars: [...bars, ...bits(`0000000001011${small}`)], quiet, label: `${label}  ${extra}` };
  };

  // Some kinds have wide and narrow bars, here 3 modules and 1. Bit by bit from the highest, 1 is wide.
  const wideNarrow = (value, count) => Array.from({ length: count }, (_, i) => ((value >> (count - 1 - i)) & 1 ? 3 : 1)).join("");

  const LETTERS_39 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%";
  const CODE39 = [
    0x034, 0x121, 0x061, 0x160, 0x031, 0x130, 0x070, 0x025, 0x124, 0x064, 0x109, 0x049, 0x148, 0x019, 0x118, 0x058, 0x00d, 0x10c, 0x04c, 0x01c, 0x103, 0x043,
    0x142, 0x013, 0x112, 0x052, 0x007, 0x106, 0x046, 0x016, 0x181, 0x0c1, 0x1c0, 0x091, 0x190, 0x0d0, 0x085, 0x184, 0x0c4, 0x0a8, 0x0a2, 0x08a, 0x02a, 0x094,
  ].map((value) => widths(`${wideNarrow(value, 9)}1`)); // the last is the * at both ends
  function code39(text, check = false) {
    if (!text) throw new Error("Type the text or number for the barcode.");
    if (/[a-z]/.test(text)) throw new Error("Code 39 has no small letters. Use capitals, or choose Code 128.");
    const values = Array.from(text, (char) => LETTERS_39.indexOf(char));
    if (values.includes(-1)) throw new Error("Code 39 takes capitals, numbers, spaces and - . $ / + % only. Choose Code 128 for other symbols.");
    if (check) values.push(values.reduce((sum, v) => sum + v, 0) % 43);
    const label = values.map((v) => LETTERS_39[v]).join("");
    const code = { bars: [43, ...values, 43].flatMap((v) => CODE39[v]).slice(0, -1), quiet: 10, label };
    // Extended Code 39 writes other symbols that way, and many phones assume it.
    if (/[$/+%][A-Z]/.test(label)) code.note = "Some scanners read $ / + or % before a capital as one other symbol. Code 128 is safer here.";
    return code;
  }

  // After the 43 characters of Code 39 come four signs, here a to d, that make the next capital mean something else.
  const LETTERS_93 = `${LETTERS_39}abcd`;
  const CODE93 = [
    0x114, 0x148, 0x144, 0x142, 0x128, 0x124, 0x122, 0x150, 0x112, 0x10a, 0x1a8, 0x1a4, 0x1a2, 0x194, 0x192, 0x18a, 0x168, 0x164, 0x162, 0x134, 0x11a, 0x158, 0x14c, 0x146,
    0x12c, 0x116, 0x1b4, 0x1b2, 0x1ac, 0x1a6, 0x196, 0x19a, 0x16c, 0x166, 0x136, 0x13a, 0x12e, 0x1d4, 0x1d2, 0x1ca, 0x16e, 0x176, 0x1ae, 0x126, 0x1da, 0x1d6, 0x132, 0x15e,
  ].map((value) => bits(value.toString(2)));
  function code93(text) {
    if (!text) throw new Error("Type the text or number for the barcode.");
    if (/[^ -~]/.test(text)) throw new Error("This barcode takes plain letters, numbers and symbols only, without accents.");
    const capital = (n) => String.fromCharCode(65 + n);
    const spelled = Array.from(text, (char) => {
      const code = char.charCodeAt(0);
      if (LETTERS_39.includes(char)) return char;
      if (char >= "a" && char <= "z") return `d${char.toUpperCase()}`;
      if (char === "@") return "bV";
      if (char === "`") return "bW";
      if (code < 59) return `c${capital(code - 33)}`; // ! to :
      if (code < 64) return `b${capital(code - 54)}`; // ; to ?
      if (code < 96) return `b${capital(code - 81)}`; // [ to _
      return `b${capital(code - 108)}`; // { to ~
    }).join("");
    const values = Array.from(spelled, (char) => LETTERS_93.indexOf(char));
    for (const most of [20, 15]) values.push(values.reduceRight((sum, v, i) => sum + v * (((values.length - 1 - i) % most) + 1), 0) % 47);
    return { bars: [...[47, ...values, 47].flatMap((v) => CODE93[v]), 1], quiet: 10, label: text };
  }

  // Digits only, with a clear message. name goes in the middle of a sentence.
  function onlyDigits(text, name) {
    const digits = text.replace(/[\s-]/g, "");
    if (!digits) throw new Error("Type the number for the barcode.");
    if (/\D/.test(digits)) throw new Error(`${name} takes numbers only. Choose Code 128 for letters.`);
    return digits;
  }

  // Digits go in pairs: the first one in the bars and the second in the spaces between them.
  const TWO_OF_FIVE = [0b00110, 0b10001, 0b01001, 0b11000, 0b00101, 0b10100, 0b01100, 0b00011, 0b10010, 0b01010].map((value) => wideNarrow(value, 5));
  function itf(text) {
    const digits = onlyDigits(text, "Interleaved 2 of 5");
    if (digits.length % 2) throw new Error("Interleaved 2 of 5 needs an even number of digits. Put a 0 in front.");
    const pairs = digits.match(/../g).map(([a, b]) => Array.from(TWO_OF_FIVE[a], (w, i) => w + TWO_OF_FIVE[b][i]).join(""));
    return { bars: widths(`1111${pairs.join("")}311`), quiet: 10, label: digits };
  }
  function itf14(text) {
    const n = complete(text, 14, "ITF-14");
    return { ...itf(n), label: `${n[0]} ${n.slice(1, 3)} ${n.slice(3, 8)} ${n.slice(8, 13)} ${n[13]}` };
  }

  const LETTERS_CODABAR = "0123456789-$:/.+ABCD";
  const CODABAR = [0x03, 0x06, 0x09, 0x60, 0x12, 0x42, 0x21, 0x24, 0x30, 0x48, 0x0c, 0x18, 0x45, 0x51, 0x54, 0x15, 0x1a, 0x29, 0x0b, 0x0e];
  function codabar(text) {
    const typed = text.toUpperCase();
    if (!typed) throw new Error("Type the number for the barcode.");
    const full = /^[A-D].*[A-D]$/.test(typed) ? typed : `A${typed}A`;
    if (!/^[A-D][-0-9$:/.+]+[A-D]$/.test(full)) throw new Error("Codabar takes numbers and - $ : / . + only. It can start and end with a letter from A to D.");
    return { bars: widths(Array.from(full, (char) => `${wideNarrow(CODABAR[LETTERS_CODABAR.indexOf(char)], 7)}1`).join("")).slice(0, -1), quiet: 10, label: full };
  }

  // The check digit is always added, because the number itself doesn't show whether it's already there.
  function msi(text) {
    const digits = onlyDigits(text, "MSI");
    const sum = Array.from(digits).reverse().reduce((total, d, i) => total + (i % 2 ? +d : d > 4 ? d * 2 - 9 : d * 2), 0);
    const full = digits + ((10 - (sum % 10)) % 10);
    const each = Array.from(full, (d) => Array.from((+d).toString(2).padStart(4, "0"), (b) => (b === "1" ? "110" : "100")).join(""));
    return { bars: bits(`110${each.join("")}1001`), quiet: 12, label: full };
  }

  // A number in base 2, but counted with the digits 1 (a narrow bar) and 2 (a wide one).
  function pharmacode(text) {
    const digits = onlyDigits(text, "Pharmacode"), n = +digits;
    if (n < 3 || n > 131070) throw new Error("Pharmacode takes a number from 3 to 131070.");
    let bars = "";
    for (let rest = n; rest > 0; rest = Math.floor((rest - 1) / 2)) bars = `${rest % 2 ? "1" : "3"}${bars && "2"}${bars}`;
    return { bars: widths(bars), quiet: 6, label: String(n) };
  }

  // ---- Every kind, in the order to offer them

  const BARS = {
    code128, code39, code39check: (text) => code39(text, true), code93, ean13: withAddOn(ean13), ean8: withAddOn(ean8), upca: withAddOn(upca), upce: withAddOn(upce),
    isbn: withAddOn(isbn), itf, itf14, codabar, msi, pharmacode,
  };
  const KINDS = [
    ["Any text", 1, [
      ["code128", "Code 128", "Letters, numbers and symbols, without accents.", "ABC-1234"],
      ["code39", "Code 39", "Capitals, numbers, spaces and - . $ / + %", "PART 42"],
      ["code39check", "Code 39 with check character", "As Code 39. The check character is added.", "PART 42"],
      ["code93", "Code 93", "Letters, numbers and symbols, without accents.", "Box 7a"],
    ]],
    ["Shops and books", 1, [
      ["ean13", "EAN-13", "13 digits, or 12 to have the last one worked out. Add + and 2 or 5 digits for the small extra barcode.", "400638133393"],
      ["ean8", "EAN-8", "8 digits, or 7 to have the last one worked out.", "7351353"],
      ["upca", "UPC-A", "12 digits, or 11 to have the last one worked out.", "03600029145"],
      ["upce", "UPC-E", "6 digits, or 8 with the first and last one.", "123456"],
      ["isbn", "ISBN (books)", "The ISBN with 13 or 10 digits. Add + and 5 digits for a price.", "978-0-201-37962-4"],
    ]],
    ["Numbers", 1, [
      ["itf", "Interleaved 2 of 5", "An even number of digits, best 6 or more.", "12345678"],
      ["itf14", "ITF-14 (cartons)", "14 digits, or 13 to have the last one worked out.", "1540014128876"],
      ["codabar", "Codabar", "Numbers and - $ : / . + It can start and end with a letter from A to D.", "A40156B"],
      ["msi", "MSI", "Digits only. A check digit is added.", "1234567"],
      ["pharmacode", "Pharmacode", "A number from 3 to 131070.", "1234"],
    ]],
    ["2D codes", 2, [
      ["datamatrix", "Data Matrix", "Any text. The smallest code for a short one.", "Hello, world"],
      ["datamatrixrect", "Data Matrix, wide", "A short text, up to about 45 characters.", "Hello, world"],
      ["pdf417", "PDF417", "Any text. Wide and low.", "Hello, world"],
      ["azteccode", "Aztec", "Any text. Needs almost no margin.", "Hello, world"],
    ]],
  ];
  const kinds = KINDS.flatMap(([group, dimension, list]) => list.map(([kind, name, hint, example]) => ({ kind, name, hint, dimension, example, group })));

  // White space the 2D kinds need on all four sides, in modules. One or none is enough by the standards for
  // Data Matrix and Aztec, but two help a phone.
  const QUIET_2D = 2;

  // 2D kinds give { matrix, quiet, label, rowHeight } instead of bars. Each row of the matrix must be drawn
  // rowHeight modules high. Spaces at the ends stay in, because they may matter.
  function barcode(kind, text, options) {
    if (Object.hasOwn(BARS, kind)) return BARS[kind](text.trim());
    if (!Object.hasOwn(TP.codes2d ?? {}, kind)) throw new Error("This kind of barcode isn’t available. Choose another one.");
    if (!text.trim()) throw new Error("Type the text for the code.");
    const { rowHeight, ...matrix } = TP.codes2d[kind](text, options);
    return { matrix, quiet: QUIET_2D, label: text, rowHeight };
  }

  TP.codes = { qr, barcode, kinds, formatBits, versionBits, checkBytes, capacity, CODE128 };
})();
