// Draws one item of a design as black and white dots. Items are plain objects with their size in mm:
// { id, type, x, y, w, h?, turn, ...options }. w and h are the size before turning, and x and y the top left
// corner after it. Every item becomes dots by itself, so codes stay sharp next to photos.
(() => {
  "use strict";
  const TP = (globalThis.WebThermalPrint ??= {});
  const { raster } = TP;

  // Only fonts that are already on the computer. A page without internet can't get others.
  const FONTS = {
    sans: ["Sans", "Arial, Helvetica, Roboto, sans-serif"],
    serif: ["Serif", "Georgia, \"Times New Roman\", \"Noto Serif\", serif"],
    mono: ["Mono (clear 0 and O)", "Consolas, \"Cascadia Mono\", Menlo, \"DejaVu Sans Mono\", \"Roboto Mono\", monospace"],
    narrow: ["Narrow", "\"Arial Narrow\", \"Roboto Condensed\", \"Bahnschrift SemiCondensed\", Arial, sans-serif"],
    round: ["Friendly", "\"Segoe Print\", \"Comic Sans MS\", \"Chalkboard SE\", cursive"],
    heavy: ["Heavy", "Impact, \"Arial Black\", \"Roboto Black\", sans-serif"],
  };

  const DEFAULTS = {
    text: { text: "", font: "sans", size: 4, bold: false, italic: false, underline: false, align: "left", invert: false, fit: false, secret: false },
    table: { text: "", borders: "none", header: false, font: "sans", size: 3.5, bold: false, secret: false },
    checklist: { text: "", box: "square", rule: false, font: "sans", size: 4, bold: false, gap: 1.5, secret: false },
    qr: { kind: "text", data: {}, level: "M", secret: false },
    barcode: { kind: "code128", text: "", label: true, h: 10, secret: false },
    image: {
      style: "photo", brightness: 0, contrast: 0, gamma: null, sharpen: null, threshold: null, cell: 6, invert: false, flip: false,
      crop: null, blob: null, bitmap: null,
    },
    line: { style: "solid", thick: 0.25 },
    shape: { shape: "rect", thick: 0.4, fill: "none", h: 15 },
    icon: { icon: "wifi" },
    drawing: { strokes: [], thick: 0.5, h: 20 },
    sheet: { sheet: "calendar", options: {}, secret: false },
  };
  // Codes need their white edge, and pictures their greys, so these cover what's behind them.
  const OPAQUE = new Set(["qr", "barcode", "image"]);

  function blank(width, height) {
    const ctx = new OffscreenCanvas(Math.max(1, width), Math.max(1, height)).getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#000";
    ctx.textBaseline = "middle";
    return ctx;
  }
  let spare = null;
  const ruler = (font) => { spare ??= blank(1, 1); spare.font = font; return spare; };
  const pixels = (ctx) => ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;
  const ink = (ctx) => ({ dots: raster.threshold(raster.toGray(pixels(ctx))), width: ctx.canvas.width, height: ctx.canvas.height });
  const fontOf = ({ bold, italic, font }, size) => `${italic ? "italic " : ""}${bold ? "bold " : ""}${size}px ${(FONTS[font] ?? FONTS.sans)[1]}`;

  // Slanted letters and some fonts reach outside the space they take up. This is the ink of a line: how far it
  // starts before its place (left), and how wide it is with everything (all).
  function reach(ctx, text) {
    const { width, actualBoundingBoxLeft: before, actualBoundingBoxRight: after } = ctx.measureText(text);
    const left = Math.max(0, Math.ceil(before)), right = Math.max(width, Math.ceil(after));
    return { left, all: left + right, width };
  }
  // Extra rows above the first line, for fonts whose accents are higher than the line.
  const headroom = (ctx, lines, high) => Math.max(0, Math.ceil(Math.max(0, ...lines.map((line) => ctx.measureText(line || " ").actualBoundingBoxAscent)) - high / 2) + 1);
  // Writes a line between two edges, so that all of its ink is inside.
  function write(ctx, text, align, from, to, y) {
    const { left, all, width } = reach(ctx, text);
    ctx.textAlign = "left";
    const middle = Math.min(Math.max(from + left, (from + to - width) / 2), Math.max(from + left, to - all + left));
    const x = { left: from + left, center: middle, right: Math.max(from + left, to - all + left) }[align];
    ctx.fillText(text, x, y);
    return { x, width };
  }

  // Breaks text into lines, between words when it can.
  function wrap(ctx, text, most) {
    const fits = (line) => reach(ctx, line).all <= most;
    const lines = [];
    for (const paragraph of text.split("\n")) {
      let line = "";
      for (const word of paragraph.split(/(?<=\s)/)) {
        if (fits((line + word).trimEnd())) { line += word; continue; }
        if (line) lines.push(line.trimEnd());
        line = "";
        for (const char of word) {
          if (line && !fits((line + char).trimEnd())) { lines.push(line.trimEnd()); line = ""; }
          line += char;
        }
      }
      lines.push(line.trimEnd());
    }
    return lines;
  }

  const sizeIn = (item, g) => Math.max(10, Math.round(item.size * g.dotsPerMm));
  const leading = (size) => Math.round(size * 1.25);

  function drawText(item, g, W) {
    const text = item.text.trimEnd();
    if (!text.trim()) return null;
    const pad = item.invert ? Math.round(g.dotsPerMm) : 0, room = W - pad * 2;
    let size = sizeIn(item, g);
    if (item.fit) {
      const at100 = Math.max(...text.split("\n").map((line) => reach(ruler(fontOf(item, 100)), line).all), 1);
      size = Math.min(1600, Math.max(10, Math.floor(((room - 2) / at100) * 100)));
    }
    const ctx0 = ruler(fontOf(item, size));
    // One line across, unless it's so long that the smallest letters don't fit either.
    const lines = item.fit && text.split("\n").every((line) => reach(ctx0, line).all <= room) ? text.split("\n") : wrap(ctx0, text, room);
    const high = leading(size), above = headroom(ctx0, lines.slice(0, 1), high);
    const ctx = blank(W, above + lines.length * high + pad);
    ctx.font = fontOf(item, size);
    const stroke = Math.max(1, Math.round(size / 14));
    lines.forEach((line, i) => {
      const y = above + pad / 2 + (i + 0.5) * high, { x, width } = write(ctx, line, item.align, pad, W - pad, y);
      if (item.underline && line) ctx.fillRect(x, Math.round(y + size * 0.45), width, stroke);
    });
    const image = ink(ctx);
    if (item.invert) image.dots = image.dots.map((dot) => dot ^ 1);
    image.solid = item.invert;
    return image;
  }

  function drawTable(item, g, W) {
    if (!item.text.trim()) return null;
    const rows = item.text.trimEnd().split("\n").map((line) => line.split("|").map((cell) => cell.trim()));
    const count = Math.max(...rows.map((row) => row.length));
    const size = sizeIn(item, g), high = leading(size), line = Math.max(1, Math.round(0.2 * g.dotsPerMm));
    const pad = Math.round((item.borders === "grid" ? 1 : item.borders === "rows" ? 0.6 : 0) * g.dotsPerMm);
    const gap = item.borders === "grid" ? 0 : Math.round(2.5 * g.dotsPerMm), side = item.borders === "grid" ? pad : 0;
    const face = (head) => fontOf({ ...item, bold: item.bold || head }, size);
    const measure = (text, head) => Math.ceil(reach(ruler(face(head)), text).all) + side * 2;
    // Each column gets what it needs. If that's too much, the widest ones give way first.
    const needs = Array.from({ length: count }, (_, c) => Math.max(1, ...rows.map((row, r) => measure(row[c] ?? "", item.header && !r))));
    const room = W - gap * (count - 1);
    const widths = needs.slice();
    for (let over = widths.reduce((a, b) => a + b) - room; over > 0;) {
      const most = Math.max(...widths), wide = widths.filter((w) => w === most).length;
      const next = Math.max(size * 1.5 + side * 2, ...widths.filter((w) => w < most));
      if (most <= next) { for (let c = 0; c < count; c++) widths[c] = Math.floor(room / count); break; }
      const cut = Math.min(over / wide, most - next);
      for (let c = 0; c < count; c++) if (widths[c] === most) widths[c] = most - cut;
      over -= cut * wide;
    }
    const spareWidth = room - widths.reduce((a, b) => a + b);
    if (spareWidth > 0) { if (item.borders === "grid") widths.forEach((w, c) => { widths[c] = w + spareWidth / count; }); else widths[0] += spareWidth; }
    const starts = widths.map((_, c) => widths.slice(0, c).reduce((a, b) => a + b, 0) + gap * c);
    const laid = rows.map((row, r) => {
      const cells = widths.map((w, c) => wrap(ruler(face(item.header && !r)), row[c] ?? "", w - side * 2 + 0.5));
      return { cells, tall: Math.max(...cells.map((cell) => cell.length)) * high + pad * 2 };
    });
    const rule = item.borders === "none" ? 0 : line;
    const above = Math.max(0, headroom(ruler(face(item.header)), laid[0].cells.map(([first]) => first), high) - pad);
    laid[0].tall += above;
    const total = laid.reduce((n, row) => n + row.tall, 0) + rule * (item.borders === "grid" ? rows.length + 1 : rows.length);
    const ctx = blank(W, total);
    let y = item.borders === "grid" ? rule : 0;
    if (y) ctx.fillRect(0, 0, W, rule);
    laid.forEach(({ cells, tall }, r) => {
      ctx.font = face(item.header && !r);
      cells.forEach((cell, c) => {
        const right = c === count - 1 && c > 0 && item.borders !== "grid";
        cell.forEach((text, i) => write(ctx, text, right ? "right" : "left", Math.round(starts[c] + side), Math.round(starts[c] + widths[c] - side), y + pad + (r ? 0 : above) + (i + 0.5) * high));
      });
      y += tall;
      if (rule) ctx.fillRect(0, y, W, item.header && !r ? rule * 2 : rule);
      y += rule;
    });
    if (item.borders === "grid") [...starts.slice(1), 0, W - rule].forEach((x) => ctx.fillRect(Math.round(x), 0, rule, total));
    return ink(ctx);
  }

  function drawChecklist(item, g, W) {
    const entries = item.text.split("\n").map((line) => line.trim()).filter(Boolean);
    if (!entries.length) return null;
    const size = sizeIn(item, g), high = leading(size), ctx0 = ruler(fontOf(item, size));
    const box = Math.round(size * 0.85), thick = Math.max(2, Math.round(size / 14));
    const lead = Math.round(item.box === "number" ? ctx0.measureText(`${entries.length}. `).width + size * 0.15 : item.box === "dot" ? size * 0.8 : box + size * 0.5);
    const between = Math.round(item.gap * g.dotsPerMm), line = Math.max(1, Math.round(0.15 * g.dotsPerMm));
    const laid = entries.map((entry) => wrap(ctx0, entry, W - lead));
    const above = headroom(ctx0, laid[0].slice(0, 1), high);
    const total = laid.reduce((n, lines) => n + lines.length * high + between, above);
    const ctx = blank(W, total);
    ctx.font = fontOf(item, size);
    let y = above;
    laid.forEach((lines, i) => {
      const middle = y + high / 2, top = Math.round(middle - box / 2);
      if (item.box === "number") write(ctx, `${i + 1}.`, "left", 0, lead, middle);
      else if (item.box === "square") {
        ctx.fillRect(0, top, box, box);
        ctx.fillStyle = "#fff";
        ctx.fillRect(thick, top + thick, box - thick * 2, box - thick * 2);
        ctx.fillStyle = "#000";
      } else {
        const dot = item.box === "dot", radius = dot ? size * 0.16 : box / 2 - thick / 2;
        ctx.beginPath();
        ctx.arc(dot ? size * 0.25 : box / 2, middle, radius, 0, Math.PI * 2);
        ctx.lineWidth = thick;
        if (dot) ctx.fill(); else ctx.stroke();
      }
      lines.forEach((text, n) => write(ctx, text, "left", lead, W, y + (n + 0.5) * high));
      y += lines.length * high + between;
      if (item.rule) ctx.fillRect(0, y - Math.ceil(between / 2), W, line);
    });
    return ink(ctx);
  }

  // ---- Codes. Modules are always whole dots, because scanners need them all the same size.

  function drawQr(item, g, W) {
    const text = TP.payloads.build(item.kind, item.data);
    if (!text) return null;
    // Some kinds, such as bank transfers, only allow one level.
    const { level = item.level } = TP.payloads.kinds.find(({ kind }) => kind === item.kind);
    const code = TP.codes.qr(text, { level });
    const margin = 4, scale = Math.floor(W / (code.width + margin * 2));
    if (scale < 1) throw new Error("This QR code doesn’t fit. Make it bigger, or shorten what’s in it.");
    const edge = margin * scale, page = raster.enlarge(code, scale);
    const image = raster.pad(page, { left: edge, right: W - page.width - edge, top: edge, bottom: W - page.height - edge });
    // Centre it in the box, which is rarely a whole number of modules wide.
    const shift = (W - page.width - edge * 2) >> 1;
    const out = shift ? raster.compose(W, W, [{ image, x: shift, y: shift }]) : { ...image };
    if (scale / g.dotsPerMm < 0.33) out.warning = "The squares are very small, so it may not scan. Make it bigger or shorten what’s in it.";
    return out;
  }

  function drawBarcode(item, g, W) {
    if (!item.text.trim()) return null;
    const { bars, matrix, quiet, label, note, rowHeight = 1 } = TP.codes.barcode(item.kind, item.text);
    const across = (matrix ? matrix.width : bars.length) + quiet * 2;
    const widest = Math.max(1, Math.round((matrix ? 1.5 : 0.75) * g.dotsPerMm));
    const scale = Math.min(Math.floor(W / across), widest);
    if (scale < 1) throw new Error(`This code needs at least ${Math.ceil(across / g.dotsPerMm)} mm. Make it longer and turn it along the paper, or use a 2D code.`);
    const size = Math.round(2.8 * g.dotsPerMm), under = item.label && !matrix ? Math.round(size * 1.3) : 0;
    let code;
    if (matrix) {
      const high = rowHeight * scale, edge = quiet * scale;
      code = raster.pad(raster.enlarge(matrix, scale, high), { top: edge, bottom: edge });
    } else {
      const tall = Math.max(8, Math.round(item.h * g.dotsPerMm) - under);
      code = raster.enlarge({ dots: Uint8Array.from(bars), width: bars.length, height: 1 }, scale, tall);
    }
    const parts = [{ image: code, x: (W - code.width) >> 1, y: 0 }];
    if (under) {
      const ctx = blank(W, under);
      ctx.font = `${size}px ${FONTS.mono[1]}`;
      ctx.textAlign = "center";
      ctx.fillText(label, W / 2, under / 2, W);
      parts.push({ image: ink(ctx), x: 0, y: code.height });
    }
    const image = raster.compose(W, code.height + under, parts);
    if (!matrix && scale / g.dotsPerMm < 0.19) image.warning = "The bars are very thin, so it may not scan. Make it wider, or turn it along the paper.";
    else if (matrix && scale / g.dotsPerMm < 0.3) image.warning = "The squares are very small, so it may not scan. Make it bigger.";
    else if (!matrix && code.height < 5 * g.dotsPerMm) image.warning = "The bars are very low, so it may not scan. Make it higher, or leave out the text underneath.";
    else if (note) image.warning = note;
    return image;
  }

  // ---- Pictures

  // The brightness of a picture at the size it prints, before it becomes dots.
  function pictureGray(item, W, H) {
    const { bitmap, crop, flip } = item;
    const part = crop ?? { x: 0, y: 0, w: 1, h: 1 };
    const ctx = blank(W, H);
    ctx.imageSmoothingQuality = "high";
    if (flip) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    ctx.drawImage(bitmap, part.x * bitmap.width, part.y * bitmap.height, part.w * bitmap.width, part.h * bitmap.height, 0, 0, W, H);
    return raster.toGray(pixels(ctx));
  }
  const ratioOf = ({ bitmap, crop }) => ((crop?.h ?? 1) * bitmap.height) / ((crop?.w ?? 1) * bitmap.width);
  const pictureOptions = ({ style, brightness, contrast, gamma, sharpen, threshold, cell, invert }) => ({
    style, brightness, contrast, cell, invert, threshold, // null leaves it to the style
    ...(gamma !== null && { gamma }), ...(sharpen !== null && { sharpen }),
  });

  function drawImage(item, g, W) {
    if (!item.bitmap) return null;
    const H = Math.max(1, Math.round(W * ratioOf(item)));
    if (H > 500 * g.dotsPerMm) throw new Error("This picture is too long to print. Crop it or make it narrower.");
    return { dots: TP.picture.process(pictureGray(item, W, H), W, H, pictureOptions(item)), width: W, height: H };
  }

  // ---- Lines, shapes, icons and drawings

  function drawLine(item, g, W) {
    const thick = Math.max(1, Math.round(item.thick * g.dotsPerMm)), high = Math.max(thick * (item.style === "double" ? 3 : 1), Math.round(g.dotsPerMm));
    const cut = item.style === "cut", H = cut ? Math.max(high, Math.round(3 * g.dotsPerMm)) : high;
    const dots = new Uint8Array(W * H), top = (H - (item.style === "double" ? thick * 3 : thick)) >> 1;
    const dash = Math.round({ dashed: 1.5, cut: 1.5, dotted: Math.max(0.4, item.thick) }[item.style] * g.dotsPerMm) || 1;
    const bar = (y, from) => { for (let t = 0; t < thick; t++) for (let x = from; x < W; x++) if (["solid", "double"].includes(item.style) || Math.floor((x - from) / dash) % 2 === 0) dots[(y + t) * W + x] = 1; };
    bar(top, cut ? Math.round(4 * g.dotsPerMm) : 0);
    if (item.style === "double") bar(top + thick * 2, 0);
    const line = { dots, width: W, height: H };
    if (!cut) return line;
    const scissors = drawIcon({ icon: "scissors" }, g, H);
    return raster.compose(W, H, [{ image: line, x: 0, y: 0 }, { image: scissors, x: 0, y: 0 }]);
  }

  function drawShape(item, g, W) {
    const H = Math.max(2, Math.round(item.h * g.dotsPerMm)), thick = Math.max(1, Math.round(item.thick * g.dotsPerMm));
    const ctx = blank(W, H), inset = thick / 2;
    ctx.lineWidth = thick;
    ctx.beginPath();
    if (item.shape === "ellipse") ctx.ellipse(W / 2, H / 2, Math.max(0.5, W / 2 - inset), Math.max(0.5, H / 2 - inset), 0, 0, Math.PI * 2);
    else ctx.roundRect(inset, inset, Math.max(1, W - thick), Math.max(1, H - thick), item.shape === "round" ? Math.min(W, H, 3 * 2 * g.dotsPerMm) / 2 : 0);
    if (item.fill === "black") ctx.fill();
    if (item.fill === "grey") {
      ctx.fillStyle = "#c8c8c8";
      ctx.fill();
      const area = raster.ordered(raster.toGray(pixels(ctx)), W);
      const outline = drawShape({ ...item, fill: "none" }, g, W);
      return { dots: area.map((dot, i) => dot | outline.dots[i]), width: W, height: H };
    }
    ctx.stroke();
    return ink(ctx);
  }

  function drawIcon(item, g, W) {
    const { d, fill } = TP.icons.path(item.icon);
    const ctx = blank(W, W), path = new Path2D(d);
    ctx.scale(W / 24, W / 24);
    ctx.lineWidth = 2;
    ctx.lineCap = ctx.lineJoin = "round";
    if (fill) ctx.fill(path, "evenodd"); else ctx.stroke(path);
    return ink(ctx);
  }

  function drawDrawing(item, g, W) {
    if (!item.strokes.length) return null;
    const H = Math.max(1, Math.round(item.h * g.dotsPerMm)), ctx = blank(W, H);
    ctx.lineCap = ctx.lineJoin = "round";
    for (const { thick, points } of item.strokes) {
      ctx.lineWidth = Math.max(1.5, thick * g.dotsPerMm);
      ctx.beginPath();
      for (let i = 0; i < points.length; i += 2) ctx[i ? "lineTo" : "moveTo"](points[i] * W, points[i + 1] * H);
      if (points.length === 2) ctx.lineTo(points[0] * W + 0.1, points[1] * H);
      ctx.stroke();
    }
    return ink(ctx);
  }

  function drawSheet(item, g, W) {
    const { sheet } = item, options = sheetOptions(sheet, item.options);
    const natural = TP.sheets.size(sheet, options, W, g.dotsPerMm);
    const H = item.h ? Math.max(8, Math.round(item.h * g.dotsPerMm)) : Math.round(natural);
    if (H > 1000 * g.dotsPerMm) throw new Error("This is too long. Choose smaller numbers.");
    const ctx = blank(W, H);
    TP.sheets.draw(ctx, sheet, options, W, H, g.dotsPerMm);
    return ink(ctx);
  }
  const sheetOptions = (sheet, options) => TP.sheets.clean(sheet, options);

  const DRAW = {
    text: drawText, table: drawTable, checklist: drawChecklist, qr: drawQr, barcode: drawBarcode, image: drawImage,
    line: drawLine, shape: drawShape, icon: drawIcon, drawing: drawDrawing, sheet: drawSheet,
  };

  // Drawing is the slow part, so each item keeps its last result until something about it changes.
  // Resolves to { image: { dots, width, height } or null when it's still empty, solid, warning } or { error }.
  const kept = new WeakMap();
  function draw(item, g, fill = (value) => value) {
    const { bitmap, blob, id, x, y, name, ...options } = item;
    const filled = fill(options);
    const key = JSON.stringify([filled, g.dotsPerMm]);
    const last = kept.get(item);
    if (last?.key === key && last.bitmap === bitmap) return last.result;
    let result;
    try {
      const W = Math.max(4, Math.round(item.w * g.dotsPerMm));
      const { warning, solid, ...image } = DRAW[item.type]({ ...DEFAULTS[item.type], ...filled, bitmap }, g, W) ?? {};
      const image2 = image.dots ? raster.rotate(image, item.turn ?? 0) : null;
      result = { image: image2, solid: Boolean(solid) || OPAQUE.has(item.type), warning };
    } catch (error) {
      result = { image: null, error: error.message };
    }
    kept.set(item, { key, bitmap, result });
    return result;
  }

  TP.items = { FONTS, DEFAULTS, draw, drawIcon, pictureGray, pictureOptions, ratioOf, sheetOptions, blank };
})();
