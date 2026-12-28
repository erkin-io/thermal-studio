// The paper on screen: picking up items, moving, resizing, snapping and drawing on it with a pen.
// It shows the dots app.js gives it, and lays a frame over each item that can be grabbed.
(() => {
  "use strict";
  const TP = (globalThis.WebThermalPrint ??= {});
  const $ = (id) => document.getElementById(id);
  const make = (tag, className, props = {}) => Object.assign(document.createElement(tag), { className }, props);

  const NAMES = {
    text: "Text", table: "Table", checklist: "Checklist", qr: "QR code", barcode: "Barcode", image: "Picture",
    line: "Line", shape: "Shape", icon: "Icon", drawing: "Drawing", sheet: "Sheet",
  };
  const hasHeight = (item) => ["shape", "drawing"].includes(item.type) || (item.type === "barcode" && TP.codes.kinds.find(({ kind }) => kind === item.kind)?.dimension !== 2);
  const scalesText = (item) => ["text", "table", "checklist"].includes(item.type) && !item.fit;
  const upright = (item) => (item.turn ?? 0) % 180 !== 0;

  // page() gives { w, h, mm, places } of what's on show: its size in mm, dots per mm, and where each item is.
  // edited(item) runs before the size of an item changes, so what's under it can keep its distance.
  function createStudio({ design, page, onEdit, announce }) {
    const overlay = $("overlay"), sheet = $("sheet"), stage = $("stage"), guides = $("guides"), marquee = $("marquee");
    const frames = new Map(); // id -> element
    let clipboard = [], fresh = false; // fresh: nothing was copied elsewhere since
    let pen = null; // { thick, item } while drawing

    const toMm = (event) => {
      const box = overlay.getBoundingClientRect(), { w, h } = page();
      return { x: ((event.clientX - box.left) / box.width) * w, y: ((event.clientY - box.top) / box.height) * h };
    };
    const placeOf = (item) => page().places.get(item) ?? { x: item.x, y: item.y, w: item.w, h: item.h ?? 6 };

    // ---- Frames

    function sync() {
      const { w, h, notes } = page(), { items } = design;
      for (const [id, frame] of frames) if (!design.get(id)) { frame.remove(); frames.delete(id); }
      for (const item of items) {
        let frame = frames.get(item.id);
        if (!frame) {
          frame = make("div", "frame", { tabIndex: 0 });
          frame.dataset.id = item.id;
          frame.setAttribute("role", "button");
          frames.set(item.id, frame);
        }
        const place = placeOf(item), { style } = frame, chosen = design.isSelected(item.id);
        style.left = `${(place.x / w) * 100}%`;
        style.top = `${(place.y / h) * 100}%`;
        style.width = `${(place.w / w) * 100}%`;
        style.height = `${(place.h / h) * 100}%`;
        frame.toggleAttribute("data-empty", Boolean(place.empty));
        frame.toggleAttribute("data-selected", chosen);
        frame.toggleAttribute("data-problem", Boolean(notes.get(item)));
        frame.dataset.name = place.empty ? `${NAMES[item.type]}: ${notes.get(item)?.error ? "needs fixing" : "empty"}` : "";
        frame.setAttribute("aria-label", `${NAMES[item.type]}, ${place.x.toFixed(0)} mm from the left, ${place.y.toFixed(0)} mm from the top`);
        frame.setAttribute("aria-pressed", String(chosen));
        const single = chosen && design.selected.length === 1;
        if (single !== Boolean(frame.firstChild)) {
          frame.replaceChildren(...(single ? ["along", "across", "corner"].map((role) => { const handle = make("i", `handle ${role}`); handle.dataset.role = role; return handle; }) : []));
        }
        if (single) {
          frame.toggleAttribute("data-upright", upright(item));
          frame.toggleAttribute("data-high", hasHeight(item) || item.type === "sheet");
        }
        if (overlay.children[items.indexOf(item)] !== frame) overlay.insertBefore(frame, overlay.children[items.indexOf(item)] ?? null);
      }
    }

    function showGuides(lines) {
      const { w, h } = page();
      guides.replaceChildren(...lines.map((line) => {
        const guide = make("i", line.x !== undefined ? "upright" : "level");
        guide.style[line.x !== undefined ? "left" : "top"] = `${((line.x ?? line.y) / (line.x !== undefined ? w : h)) * 100}%`;
        return guide;
      }));
    }

    // ---- Moving and resizing

    // Runs move(event) while the pointer is down, and end() once it's up or taken away.
    function follow(event, move, end) {
      const target = event.target;
      try { target.setPointerCapture(event.pointerId); } catch { /* it's gone already */ }
      const stop = (last) => {
        target.removeEventListener("pointermove", move);
        for (const type of ["pointerup", "pointercancel"]) target.removeEventListener(type, stop);
        end(last);
      };
      target.addEventListener("pointermove", move);
      for (const type of ["pointerup", "pointercancel"]) target.addEventListener(type, stop);
    }

    const keepOn = (at, size, limit) => (size <= limit ? Math.min(Math.max(0, at), limit - size) : Math.min(Math.max(limit - size, at), 0));

    function drag(event) {
      const start = toMm(event), { w: wide, roll, tape, h: long } = page(), scroll = stage.scrollTop;
      const moving = design.selected.map((item) => ({ item, x: item.x, y: item.y, place: { ...placeOf(item) } }));
      const others = design.items.filter((item) => !design.isSelected(item.id)).map(placeOf);
      const left = Math.min(...moving.map((m) => m.place.x)), top = Math.min(...moving.map((m) => m.place.y));
      const box = { x: left, y: top, w: Math.max(...moving.map((m) => m.place.x + m.place.w)) - left, h: Math.max(...moving.map((m) => m.place.y + m.place.h)) - top };
      const scale = overlay.getBoundingClientRect().width / wide; // stays the same while the paper grows
      let moved = false;
      follow(event, (next) => {
        let dx = (next.clientX - event.clientX) / scale, dy = (next.clientY - event.clientY + stage.scrollTop - scroll) / scale;
        if (!moved && Math.hypot(dx, dy) * scale < 4) return;
        if (!moved) { design.remember(); moved = true; document.body.classList.add("moving"); }
        if (next.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
        let lines = [];
        if (!next.altKey) {
          const near = TP.design.snap({ ...box, x: box.x + dx, y: box.y + dy }, others, { w: tape ? null : wide, h: roll ? null : long }, 6 / scale);
          dx += near.dx; dy += near.dy;
          ({ lines } = near);
          dx = (tape ? Math.max(0, box.x + dx) : keepOn(box.x + dx, box.w, wide)) - box.x;
          dy = (roll ? Math.max(0, box.y + dy) : keepOn(box.y + dy, box.h, long)) - box.y;
        }
        for (const { item, x, y } of moving) design.place(item, { x: x + dx, y: y + dy });
        showGuides(lines);
        const view = stage.getBoundingClientRect();
        if (next.clientY > view.bottom - 24) stage.scrollTop += 12;
        else if (next.clientY < view.top + 24) stage.scrollTop -= 12;
        design.changed({});
      }, () => {
        showGuides([]);
        document.body.classList.remove("moving");
        if (moved) design.changed({ moved: true });
      });
      return start;
    }

    // along changes how long the item is the way it's read, across how high it is, and corner both.
    function resize(event, item, role) {
      const scale = overlay.getBoundingClientRect().width / page().w;
      const from = { w: item.w, h: item.h, size: item.size, thick: item.thick, place: { ...placeOf(item) } };
      const quarter = upright(item), high = quarter ? from.place.w : from.place.h;
      let moved = false;
      follow(event, (next) => {
        const dx = (next.clientX - event.clientX) / scale, dy = (next.clientY - event.clientY) / scale;
        if (!moved && Math.hypot(dx, dy) * scale < 3) return;
        if (!moved) { design.remember(); moved = true; document.body.classList.add("moving"); }
        const long = quarter ? dy : dx, deep = quarter ? dx : dy;
        const room = quarter || page().tape ? 1000 : Math.max(2, page().w - item.x);
        const near = (value) => (next.altKey ? value : Math.round(value * 2) / 2);
        if (role === "along") onEdit(item, { w: Math.min(room, Math.max(2, near(from.w + long))) }, { quiet: true });
        else if (role === "across") onEdit(item, { h: Math.max(1, near((from.h ?? high) + deep)) }, { quiet: true });
        else {
          const w = Math.min(room, Math.max(2, near(from.w + (Math.abs(long) * high > Math.abs(deep) * from.w ? long : (deep * from.w) / high))));
          const by = w / from.w;
          const changes = { w };
          if (scalesText(item)) changes.size = Math.min(200, Math.max(1.5, Math.round(from.size * by * 10) / 10));
          if (from.h) changes.h = Math.max(1, Math.round(from.h * by * 10) / 10);
          onEdit(item, changes, { quiet: true });
        }
      }, () => {
        document.body.classList.remove("moving");
        if (moved) design.changed({});
      });
    }

    function choose(event) {
      const from = toMm(event);
      const { w, h } = page();
      const near = (point) => ({ x: Math.min(from.x, point.x), y: Math.min(from.y, point.y), w: Math.abs(from.x - point.x), h: Math.abs(from.y - point.y) });
      let box = null;
      follow(event, (next) => {
        box = near(toMm(next));
        marquee.hidden = false;
        Object.assign(marquee.style, { left: `${(box.x / w) * 100}%`, top: `${(box.y / h) * 100}%`, width: `${(box.w / w) * 100}%`, height: `${(box.h / h) * 100}%` });
      }, () => {
        marquee.hidden = true;
        const inside = !box ? [] : design.items.filter((item) => {
          const place = placeOf(item);
          return place.x < box.x + box.w && place.x + place.w > box.x && place.y < box.y + box.h && place.y + place.h > box.y;
        });
        design.select(inside.map(({ id }) => id));
      });
    }

    overlay.addEventListener("pointerdown", (event) => {
      if (event.button || $("preview").dataset.printing !== undefined) return;
      if (pen) { draw(event); return; }
      const { role } = event.target.dataset, frame = event.target.closest(".frame");
      if (event.pointerType !== "touch") event.preventDefault();
      if (!frame && event.pointerType === "touch") return; // the click below clears the selection
      if (!frame) { document.activeElement?.blur(); choose(event); return; }
      const item = design.get(frame.dataset.id);
      if (role) { resize(event, item, role); return; }
      if (event.shiftKey || event.ctrlKey || event.metaKey) { design.select(item.id, { add: true }); return; }
      if (!design.isSelected(item.id)) {
        // A finger may only want to scroll the paper, so the first touch selects and the next one moves.
        if (event.pointerType === "touch") return;
        design.select(item.id);
      }
      frame.focus({ preventScroll: true });
      drag(event);
    });
    overlay.addEventListener("click", (event) => { // after a tap, but not after scrolling
      if (event.pointerType !== "touch" || pen) return;
      const frame = event.target.closest(".frame");
      if (!frame) design.select([]);
      else if (!design.isSelected(frame.dataset.id)) design.select(frame.dataset.id);
    });
    overlay.addEventListener("dblclick", (event) => {
      if (event.target.closest(".frame")) document.querySelector("#inspector :is(textarea, input[type=text], .file input)")?.focus();
    });

    // ---- Pen

    // Strokes are kept as shares of the item, so a drawing can be resized like a picture.
    function draw(event) {
      event.preventDefault();
      const { w, h, mm } = page(), points = [], ctx = $("print-canvas").getContext("2d");
      const add = (next) => {
        for (const part of next.getCoalescedEvents?.().length ? next.getCoalescedEvents() : [next]) {
          const { x, y } = toMm(part);
          if (points.length && Math.hypot(points.at(-1).x - x, points.at(-1).y - y) < 0.15) continue;
          points.push({ x, y });
        }
        ctx.lineCap = ctx.lineJoin = "round";
        ctx.lineWidth = pen.thick * mm;
        ctx.beginPath();
        points.slice(-8).forEach(({ x, y }, i) => ctx[i ? "lineTo" : "moveTo"](x * mm, y * mm));
        ctx.stroke();
      };
      add(event);
      follow(event, add, () => {
        const old = design.get(pen.id);
        const strokes = (old?.strokes ?? []).map(({ thick, points: flat }) => {
          const list = [];
          for (let i = 0; i < flat.length; i += 2) {
            const a = flat[i] * old.w, b = flat[i + 1] * old.h; // before it was turned
            const [x, y] = { 0: [a, b], 90: [old.h - b, a], 180: [old.w - a, old.h - b], 270: [b, old.w - a] }[old.turn ?? 0];
            list.push({ x: old.x + x, y: old.y + y });
          }
          return { thick, list };
        });
        strokes.push({ thick: pen.thick, list: points });
        const all = strokes.flatMap(({ list }) => list), edge = Math.max(...strokes.map(({ thick }) => thick)) / 2 + 0.2;
        const x = Math.min(...all.map((p) => p.x)) - edge, y = Math.min(...all.map((p) => p.y)) - edge;
        const wide = Math.max(1, Math.max(...all.map((p) => p.x)) + edge - x), tall = Math.max(1, Math.max(...all.map((p) => p.y)) + edge - y);
        const options = {
          x, y, w: wide, h: tall, turn: 0,
          strokes: strokes.map(({ thick, list }) => ({ thick, points: list.flatMap((p) => [(p.x - x) / wide, (p.y - y) / tall].map((n) => Math.round(n * 1e4) / 1e4)) })),
        };
        if (old) design.set(old, options, `${old.id}:${strokes.length}`);
        else pen.id = design.add({ type: "drawing", ...options }, { select: false }).id;
      });
    }
    function setPen(options) {
      if (pen && !options) design.changed({}); // the paper goes back to its own length
      pen = options && { thick: 0.5, id: null, ...pen, ...options };
      overlay.toggleAttribute("data-pen", Boolean(pen));
      $("pen-bar").hidden = !pen;
      if (pen) { design.select([]); $("pen-thick").value = pen.thick; }
      return pen;
    }

    // ---- Doing things to what's selected

    const spanOf = (list) => { const places = list.map(placeOf); return Math.max(...places.map((p) => p.y + p.h)) - Math.min(...places.map((p) => p.y)); };
    const actions = {
      remove() { const n = design.selected.length; design.remove(); if (n) announce(n > 1 ? `${n} items removed.` : "Removed."); },
      duplicate() { design.paste(design.selected, { dx: 0, dy: spanOf(design.selected) + 1 }); },
      copy() { if (design.selected.length) { clipboard = design.selected.map((item) => ({ ...design.copy(item), wide: placeOf(item).w })); fresh = true; announce("Copied."); } },
      cut() { actions.copy(); actions.remove(); },
      paste() {
        const right = Math.max(...clipboard.map((item) => item.x + item.wide));
        design.paste(clipboard, { dx: Math.max(0, Math.min(2, page().w - right)), dy: 2 });
        clipboard = design.selected.map((item, i) => ({ ...design.copy(item), wide: clipboard[i].wide }));
      },
      all() { design.select(design.items.map(({ id }) => id)); },
      front() { design.order("front"); },
      back() { design.order("back"); },
      turn() {
        design.remember();
        for (const item of design.selected) {
          const { x, y, w, h } = placeOf(item), { w: wide } = page();
          const alone = design.selected.length === 1;
          const changes = { turn: ((item.turn ?? 0) + 90) % 360, x: Math.max(0, h <= wide ? Math.min(wide - h, x + (w - h) / 2) : 0) };
          if (alone) onEdit(item, changes, { quiet: true });
          else design.place(item, { ...changes, y: Math.max(0, y + (h - w) / 2) });
        }
        design.changed({ structure: true });
      },
      align(to) {
        const chosen = design.selected, places = chosen.map(placeOf), alone = chosen.length === 1;
        const { w: wide, h: long, roll } = page();
        const least = (side) => Math.min(...places.map((p) => p[side])), most = (side, size) => Math.max(...places.map((p) => p[side] + p[size]));
        const [left, right] = alone ? [0, wide] : [least("x"), most("x", "w")];
        const [top, bottom] = alone ? [0, roll ? null : long] : [least("y"), most("y", "h")];
        if (bottom === null && ["middle", "bottom"].includes(to)) return;
        design.remember();
        if (to === "stack") {
          const order = chosen.map((item, i) => ({ item, place: places[i] })).sort((a, b) => a.place.y - b.place.y);
          let y = order[0].place.y;
          for (const { item, place } of order) { design.place(item, { y }); y += place.h + 1.5; }
        } else {
          chosen.forEach((item, i) => {
            const { w, h } = places[i];
            design.place(item, {
              left: { x: left }, centre: { x: left + (right - left - w) / 2 }, right: { x: right - w },
              top: { y: top }, middle: { y: top + (bottom - top - h) / 2 }, bottom: { y: bottom - h },
            }[to]);
          });
        }
        design.changed({ moved: true });
      },
      nudge(dx, dy) {
        design.remember(`nudge:${design.selected.map(({ id }) => id)}`);
        for (const item of design.selected) design.place(item, { x: item.x + dx, y: Math.max(0, item.y + dy) });
        design.changed({ moved: true });
      },
    };

    const typing = (target) => target.closest?.("input:not([type=range], [type=checkbox], [type=radio]), textarea, dialog");
    addEventListener("keydown", (event) => {
      if (event.defaultPrevented || typing(event.target) || document.querySelector("dialog[open]")) return;
      const { key } = event, held = event.ctrlKey || event.metaKey, chosen = design.selected.length > 0;
      const step = event.shiftKey ? 5 : event.altKey ? 0.125 : 0.5;
      const run = held
        ? { z: event.shiftKey ? design.redo : design.undo, y: design.redo, a: actions.all, d: chosen && actions.duplicate, c: chosen && actions.copy, x: chosen && actions.cut }[key.toLowerCase()]
        : {
            ...(!event.target.closest("select") && { Delete: chosen && actions.remove, Backspace: chosen && actions.remove, r: chosen && actions.turn }),
            Escape: () => { if (pen) setPen(null); else design.select([]); },
            ...(chosen && !event.target.closest("[role=tablist], [role=radiogroup], input, select") && {
              ArrowLeft: () => actions.nudge(-step, 0), ArrowRight: () => actions.nudge(step, 0),
              ArrowUp: () => actions.nudge(0, -step), ArrowDown: () => actions.nudge(0, step),
            }),
            ...(event.target.classList.contains("frame") && { Enter: () => design.select(event.target.dataset.id), " ": () => design.select(event.target.dataset.id) }),
          }[key];
      if (!run) return;
      event.preventDefault();
      run();
    });
    addEventListener("blur", () => { fresh = false; });
    // Words copied from a text box are what the user wants to paste next, not the item from before.
    for (const type of ["copy", "cut"]) addEventListener(type, ({ target }) => { if (typing(target)) fresh = false; });

    return {
      sync, actions, setPen,
      get pen() { return pen; },
      get canPaste() { return clipboard.length > 0 && fresh; },
      typing,
      reveal(item) {
        const frame = frames.get(item.id);
        if (!frame) return;
        const box = frame.getBoundingClientRect(), view = stage.getBoundingClientRect();
        if (box.bottom > view.bottom - 16) stage.scrollTop += box.bottom - view.bottom + 32;
        else if (box.top < view.top + 16) stage.scrollTop -= view.top - box.top + 32;
      },
    };
  }

  TP.studio = { createStudio, NAMES, hasHeight };
})();
