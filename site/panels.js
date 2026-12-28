// The panels beside the paper: what can be added, ready-made layouts, saved designs, and the options of
// whatever is selected. Forms are built from descriptions, so a new kind of code or sheet needs no markup.
(() => {
  "use strict";
  const TP = (globalThis.WebThermalPrint ??= {});
  const $ = (id) => document.getElementById(id);
  const SVG = "http://www.w3.org/2000/svg";

  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (name === "class") node.className = value;
      else if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
      else if (name in node && !name.startsWith("aria-")) node[name] = value;
      else node.setAttribute(name, value === true ? "" : value);
    }
    node.append(...children.filter((child) => child !== null && child !== undefined && child !== false));
    return node;
  }
  // A picture for a button: one of the page's own, or one that can be printed.
  function icon(name) {
    const svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("class", "icon");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    if (document.getElementById(`i-${name}`)) {
      const use = document.createElementNS(SVG, "use");
      use.setAttribute("href", `#i-${name}`);
      svg.append(use);
    } else {
      const found = TP.icons.list.some((entry) => entry.name === name) ? name : "star", { d, fill } = TP.icons.path(found);
      const path = document.createElementNS(SVG, "path");
      path.setAttribute("d", d);
      if (fill) { path.setAttribute("fill", "currentColor"); path.setAttribute("fill-rule", "evenodd"); path.setAttribute("stroke", "none"); }
      svg.append(path);
    }
    return svg;
  }

  // Some browsers send what's typed to a server to check its spelling or suggest words. Never here.
  function keepLocal(control) {
    control.spellcheck = false;
    for (const [name, value] of Object.entries({
      autocomplete: "off", autocorrect: "off", autocapitalize: "off", writingsuggestions: "false", translate: "no",
      "data-gramm": "false", "data-gramm_editor": "false", "data-enable-grammarly": "false", "data-lpignore": "true", "data-1p-ignore": "", "data-bwignore": "", "data-form-type": "other",
    })) control.setAttribute(name, value);
    return control;
  }

  let count = 0;
  const choices = (options) => options.map((option) => (Array.isArray(option) ? option : [option, option]));

  // One control with its label. change(value) runs with every change.
  function field(desc, value, change) {
    const id = `f${++count}`, { type = "text", label } = desc;
    if (type === "checkbox") {
      return el("label", { class: "chip" }, el("input", { type, checked: Boolean(value), onchange: ({ target }) => change(target.checked) }), label);
    }
    if (type === "segments") {
      return el("fieldset", { class: "field" }, el("legend", {}, label), el("div", { class: "segments" },
        ...choices(desc.options).map(([option, text, picture]) => el("label", { title: text },
          el("input", { type: "radio", name: id, value: option, checked: option === value, "aria-label": text, onchange: () => change(option) }),
          picture ? icon(picture) : text))));
    }
    let control, extra = null;
    if (type === "textarea") {
      control = keepLocal(el("textarea", { id, value: value ?? "", rows: desc.rows ?? 3, placeholder: desc.placeholder ?? "", oninput: ({ target }) => change(target.value) }));
    } else if (type === "select") {
      control = el("select", { id, onchange: ({ target }) => change(target.value === "" && desc.none ? null : choices(desc.options).find(([option]) => String(option) === target.value)[0]) },
        ...groupOptions(desc));
      control.value = String(value ?? "");
    } else if (type === "range") {
      const shown = el("output", { htmlFor: id }, format(desc, value));
      control = el("input", { type, id, min: desc.min, max: desc.max, step: desc.step ?? 1, oninput: ({ target }) => { shown.textContent = format(desc, +target.value); change(+target.value); } });
      control.value = value;
      extra = shown;
    } else if (type === "number") {
      control = keepLocal(el("input", {
        type, id, min: desc.min, max: desc.max, step: desc.step ?? 1, inputMode: "decimal",
        // Dragging gives sizes between the steps, so only the limits count.
        oninput: ({ target }) => { if (target.value !== "" && +target.value >= (desc.min ?? -Infinity) && +target.value <= (desc.max ?? Infinity)) change(+target.value); },
      }));
      control.value = value ?? "";
    } else {
      const secret = type === "password", plain = { password: "text", datetime: "datetime-local" }[type] ?? type;
      // Not a real password field: those make browsers offer to keep the password.
      control = keepLocal(el("input", { type: plain, id, placeholder: desc.placeholder ?? "", maxLength: desc.max ?? 2000, class: secret ? "secret" : "", oninput: ({ target }) => change(target.value) }));
      control.value = value ?? "";
      if (secret) {
        const show = el("button", { type: "button", class: "icon-button", "aria-label": "Show the password", "aria-pressed": "false", onclick: () => {
          const on = control.classList.toggle("shown");
          show.setAttribute("aria-pressed", String(on));
        } }, icon("eye"));
        extra = show;
      }
    }
    if (desc.key) control.dataset.key = desc.key;
    const wrapper = el("div", { class: `field${desc.wide ? " wide" : ""}${extra && type !== "range" ? " with-button" : ""}` },
      el("label", { htmlFor: id }, label, desc.required ? el("span", { class: "needed" }, " needed") : null, type === "range" ? extra : null),
      type === "range" || !extra ? control : el("div", { class: "joined" }, control, extra),
      desc.hint ? el("p", { class: "hint" }, desc.hint) : null);
    return wrapper;
  }
  const format = ({ unit = "", format: how }, value) => (how ? how(value) : `${value}${unit}`);
  function groupOptions({ options, none }) {
    const list = none ? [el("option", { value: "" }, none)] : [];
    const groups = new Map();
    for (const [value, text, group] of choices(options)) {
      const option = el("option", { value: String(value) }, text);
      if (!group) { list.push(option); continue; }
      if (!groups.has(group)) { groups.set(group, el("optgroup", { label: group })); list.push(groups.get(group)); }
      groups.get(group).append(option);
    }
    return list;
  }
  const row = (...children) => el("div", { class: "row" }, ...children);
  const fields = (...children) => el("div", { class: "fields" }, ...children);
  const button = (text, picture, onclick, className = "chip") => el("button", { type: "button", class: className, onclick }, picture ? icon(picture) : null, text);

  // ---- What can be added

  const PAYLOAD_ICONS = { text: "qr", link: "globe", wifi: "wifi", contact: "person", email: "email", phone: "phone", sms: "chat", whatsapp: "chat", location: "pin", event: "calendar", sepa: "coin", otp: "key", crypto: "coin" };
  const SHEET_ICONS = { calendar: "calendar", ruler: "ruler" };

  function tiles() {
    const groups = [
      ["Write and draw", [
        ["Text", "text", { type: "text" }], ["Picture", "image", "picture"], ["Checklist", "checklist", { type: "checklist" }], ["Table", "columns", { type: "table" }],
        ["Icon", "star", { type: "icon", w: 12 }], ["Line", "line", { type: "line" }], ["Shape", "shape", { type: "shape" }], ["Pen", "pen", "pen"],
      ]],
      ["QR codes", TP.payloads.kinds.map(({ kind, name }) => [name, PAYLOAD_ICONS[kind] ?? "qr", { type: "qr", kind, data: {}, w: 30 }])],
      ["Barcodes", [
        ["Barcode", "barcode", { type: "barcode", w: 44 }],
        ...TP.codes.kinds.filter(({ dimension }) => dimension === 2).map(({ kind, name }) => [name, "qr", { type: "barcode", kind, w: /pdf/.test(kind) ? 46 : 22 }]),
      ]],
      ["Sheets", TP.sheets.kinds.map(({ sheet, name, defaults }) => [name, SHEET_ICONS[sheet] ?? "grid", { type: "sheet", sheet, options: {}, w: defaults?.w ?? 48, ...(defaults?.h && { h: defaults.h }) }])],
    ];
    return groups;
  }

  function createPanels({ design, studio, edit, page, fail, tell, announce, openPicture, choosePicture }) {
    // ---- Tabs
    const tabs = [...document.querySelectorAll("[role=tab]")];
    function openTab(name) {
      for (const tab of tabs) {
        const on = tab.dataset.tab === name;
        tab.setAttribute("aria-selected", String(on));
        tab.tabIndex = on ? 0 : -1;
        $(`tab-${tab.dataset.tab}`).hidden = !on;
      }
      if (name === "layouts") showLayouts();
      if (name === "saved") showSaved();
    }
    for (const tab of tabs) tab.addEventListener("click", () => openTab(tab.dataset.tab));
    tabs[0].parentElement.addEventListener("keydown", (event) => {
      const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (!by) return;
      const next = tabs[(tabs.indexOf(document.activeElement) + by + tabs.length) % tabs.length];
      openTab(next.dataset.tab);
      next.focus();
    });

    // ---- Add
    $("tab-add").append(...tiles().map(([title, list]) => el("section", { class: "tiles" }, el("h3", {}, title), el("div", { class: "tile-grid" },
      ...list.map(([name, picture, options]) => el("button", { type: "button", class: "tile", onclick: () => {
        if (options === "picture") choosePicture();
        else if (options === "pen") studio.setPen({ id: null });
        else { studio.setPen(null); add(options); }
      } }, icon(picture), el("span", {}, name)))))));

    // Puts a new item under the others, or after them on a tape.
    function add(options, { focus = true } = {}) {
      const { places, roll, tape, h: long } = page(), wide = tape ? 48 : page().w; // a tape is as long as it has to be
      const lowest = Math.max(0, ...[...places.values()].map(({ y, h }) => y + h)), furthest = Math.max(0, ...[...places.values()].map(({ x, w }) => x + w));
      const w = Math.min(options.w ?? wide, wide), x = tape ? (furthest ? furthest + 1.5 : 0) : (wide - w) / 2;
      const y = tape ? 0 : roll ? (design.items.length ? lowest + 1.5 : 0) : Math.min(lowest ? lowest + 1 : 1, Math.max(0, long - 8));
      const item = design.add({ ...structuredClone({ ...options, bitmap: undefined, blob: undefined }), ...(options.bitmap && { bitmap: options.bitmap, blob: options.blob }), w, x, y });
      requestAnimationFrame(() => {
        studio.reveal(item);
        if (focus) $("inspector").querySelector("textarea, input:is([type=text], [type=url], [type=tel], [type=email])")?.focus({ preventScroll: matchMedia("(width < 60rem)").matches });
      });
      return item;
    }

    // ---- Layouts, drawn small
    function thumbnail(list, length, most = 340) {
      const canvas = el("canvas", { class: "thumb", "aria-hidden": "true" });
      try {
        const g = { ...page().geometry, height: null, sideways: false, width: page().geometry.width ?? 384 };
        const { page: drawn } = TP.design.render(list, g, { length, fill: TP.design.series(list, {}).fill(0) });
        if (!drawn) return canvas;
        const height = Math.min(drawn.height, most * 2.2);
        canvas.width = drawn.width; canvas.height = height;
        const image = new ImageData(drawn.width, height), dots = new Uint32Array(image.data.buffer).fill(0xffffffff);
        for (let i = 0; i < dots.length; i++) if (drawn.dots[i]) dots[i] = 0xff000000;
        canvas.getContext("2d").putImageData(image, 0, 0);
      } catch { /* shown without a picture */ }
      return canvas;
    }
    let layoutsShown = false;
    function showLayouts() {
      if (layoutsShown) return;
      layoutsShown = true;
      const { groups, list } = TP.templates;
      const cards = list.map((template) => {
        const card = el("button", { type: "button", class: "card-button", onclick: () => {
          design.load(template.make({ today: new Date(), width: page().tape ? 48 : page().w }));
          announce(`${template.name} is on the paper.`);
        } }, el("span", { class: "thumb-box" }), el("strong", {}, template.name), el("span", { class: "hint" }, template.about));
        card.dataset.group = template.group;
        return card;
      });
      const seen = new IntersectionObserver((entries) => {
        for (const { isIntersecting, target } of entries) {
          if (!isIntersecting) continue;
          seen.unobserve(target);
          const { items, length = null, page: size } = list[cards.indexOf(target)].make({ today: new Date(), width: 48 });
          target.firstChild.append(thumbnail(items.map((item) => ({ turn: 0, w: 48, x: 0, y: 0, ...TP.items.DEFAULTS[item.type], ...item })), size?.height ?? length));
        }
      }, { root: $("rail") });
      const filter = field({ type: "select", label: "Show", options: [["", "All layouts"], ...groups.map((group) => (Array.isArray(group) ? group : [group.key ?? group, group.name ?? group]))] }, "", (group) => {
        for (const card of cards) card.hidden = Boolean(group) && card.dataset.group !== group;
      });
      $("tab-layouts").append(filter, el("div", { class: "cards" }, ...cards));
      cards.forEach((card) => seen.observe(card));
    }

    // ---- Saved designs
    async function showSaved() {
      const list = $("saved-list");
      try {
        const kept = await TP.store.list();
        $("saved-empty").hidden = kept.length > 0;
        $("export-all").hidden = !kept.length;
        list.replaceChildren(...kept.map((entry) => el("li", { class: "saved" },
          el("button", { type: "button", class: "card-button", onclick: async () => {
            try { design.load(await TP.store.ready(entry)); announce(`${entry.name} is on the paper.`); } catch (error) { fail(error.message); }
          } }, el("span", { class: "thumb-box" }, entry.thumb ? el("img", { class: "thumb", alt: "", src: entry.thumb }) : null), el("strong", {}, entry.name), el("span", { class: "hint" }, new Date(entry.saved).toLocaleDateString())),
          el("button", { type: "button", class: "icon-button", "aria-label": `Delete ${entry.name}`, onclick: async () => {
            if (!await ask(`Delete “${entry.name}”?`, "It can’t be brought back.", "Delete")) return;
            await TP.store.remove(entry.key);
            showSaved();
          } }, icon("delete")))));
      } catch (error) { list.replaceChildren(el("li", { class: "error" }, error.message)); }
    }

    // A question with one important answer. Resolves to true for that one.
    function ask(title, text, yes, no = "Cancel") {
      const dialog = $("ask-dialog");
      $("ask-title").textContent = title;
      $("ask-text").textContent = text;
      $("ask-yes").textContent = yes;
      $("ask-no").textContent = no;
      dialog.returnValue = "";
      dialog.showModal();
      return new Promise((resolve) => dialog.addEventListener("close", () => resolve(dialog.returnValue === "yes"), { once: true }));
    }

    function openSave() {
      if (!design.items.length) { fail("There’s nothing to save yet."); return; }
      $("save-secrets-field").hidden = !TP.store.hasSecrets(design);
      $("save-secrets").checked = false;
      $("save-shared").hidden = !TP.store.shared();
      $("save-dialog").showModal();
      $("save-name").select();
    }
    keepLocal($("save-name"));
    const nameNow = () => $("save-name").value.trim() || "Design";
    $("save-here").addEventListener("click", async () => {
      try {
        const small = thumbnail(design.items, design.length), box = el("canvas", { width: 120, height: Math.max(1, Math.round((small.height / Math.max(1, small.width)) * 120)) });
        box.getContext("2d").drawImage(small, 0, 0, box.width, box.height);
        // A picture of a password is still a password.
        const secrets = $("save-secrets").checked && !TP.store.shared(), leftOut = TP.store.hasSecrets(design) && !secrets;
        await TP.store.save(nameNow(), design, { secrets, thumb: leftOut ? null : box.toDataURL("image/png") });
        $("save-dialog").close();
        tell(leftOut ? "Saved in this browser, without the passwords." : "Saved in this browser.");
        openTab("saved");
      } catch (error) { $("save-dialog").close(); fail(error.message); }
    });
    function download(text, name) {
      const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
      el("a", { href: url, download: `${name.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "design"}.json` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }
    $("save-file").addEventListener("click", async () => {
      download(await TP.store.toFile([{ name: nameNow(), design }], $("save-secrets").checked), nameNow());
      $("save-dialog").close();
    });
    $("export-all").addEventListener("click", async () => {
      const kept = await TP.store.list(), designs = [];
      for (const entry of kept) designs.push({ name: entry.name, design: await TP.store.ready(entry) });
      const secrets = designs.some((entry) => TP.store.hasSecrets(entry.design))
        && await ask("Put the passwords in the file too?", "Anyone who can open the file can read them.", "Include passwords", "Leave them out");
      download(await TP.store.toFile(designs, secrets), "thermal-studio-designs");
    });
    $("open-file").addEventListener("change", async ({ target }) => {
      const [file] = target.files;
      target.value = "";
      if (!file) return;
      try {
        const found = await TP.store.fromFile(await file.text());
        design.load(found[0].design);
        if (found.length > 1 && await ask(`Keep these ${found.length} designs in this browser?`, "The first one is on the paper already. The others are only on the Saved list if you keep them.", "Keep them", "No")) {
          const secrets = !TP.store.shared() && found.some((entry) => TP.store.hasSecrets(entry.design))
            && await ask("Keep the passwords in them too?", "They aren’t encrypted, so anyone who can use this browser can read them.", "Keep passwords", "Leave them out");
          for (const { name, design: one } of found) await TP.store.save(name, one, { secrets });
        }
        showSaved();
      } catch (error) { fail(error.message); }
    });

    // ---- The options of what's selected

    const inspector = $("inspector");
    let shown = null; // what the form was made for
    let made = null, arranging = false; // the items it's for, and whether Place and size was open
    let numbers = []; // [input, () => value], kept up to date while dragging
    let sliders = 0; // the timer that waits before drawing all picture styles

    const set = (item, changes) => edit(item, changes);
    const option = (item, desc) => field(desc, item[desc.key], (value) => set(item, { [desc.key]: value }));
    const fontRow = (item) => [
      option(item, { key: "font", label: "Font", type: "select", options: Object.entries(TP.items.FONTS).map(([key, [name]]) => [key, name]) }),
      item.fit ? null : live(item, { key: "size", label: "Size (mm)", type: "number", min: 1.5, max: 200, step: 0.5 }),
    ];
    function live(item, desc, read = () => item[desc.key]) {
      const node = option(item, desc);
      numbers.push([node.querySelector("input"), read]);
      return node;
    }
    // Puts a word in the text box at the cursor.
    const insertRow = (item) => row(...[["{date}", "Date"], ["{date+7}", "Date in 7 days"], ["{n}", "Number"], ["{item}", "List line"]].map(([word, name]) =>
      button(name, null, () => {
        const box = inspector.querySelector("textarea");
        box.focus();
        box.setRangeText(word, box.selectionStart, box.selectionEnd, "end");
        box.dispatchEvent(new Event("input", { bubbles: true }));
      }, "chip small")));

    const secretOption = (item) => option(item, { key: "secret", label: "Password: leave out when saving", type: "checkbox" });

    const FORMS = {
      text: (item) => [
        option(item, { key: "text", label: "Text", type: "textarea", placeholder: "Type something to print" }),
        insertRow(item),
        fields(...fontRow(item)),
        row(option(item, { key: "align", label: "Align", type: "segments", options: [["left", "Left", "left"], ["center", "Centre", "center"], ["right", "Right", "right"]] })),
        row(...[["bold", "Bold"], ["italic", "Italic"], ["underline", "Underline"], ["invert", "White on black"]].map(([key, label]) => option(item, { key, label, type: "checkbox" })),
          field({ label: "Fill the width", type: "checkbox" }, item.fit, (fit) => { set(item, { fit }); build(); }),
          secretOption(item)),
      ],
      table: (item) => [
        option(item, { key: "text", label: "One row on each line, with | between the columns", type: "textarea", rows: 4, placeholder: "Coffee | 3.50\nCake | 4.00" }),
        fields(...fontRow(item), option(item, { key: "borders", label: "Lines", type: "select", options: [["none", "None"], ["rows", "Between rows"], ["grid", "Around every cell"]] })),
        row(option(item, { key: "header", label: "First row is a heading", type: "checkbox" }), option(item, { key: "bold", label: "Bold", type: "checkbox" }), secretOption(item)),
      ],
      checklist: (item) => [
        option(item, { key: "text", label: "One entry on each line", type: "textarea", rows: 5, placeholder: "Milk\nBread\nEggs" }),
        fields(option(item, { key: "box", label: "Mark", type: "select", options: [["square", "Box"], ["round", "Circle"], ["number", "Number"], ["dot", "Dot"]] }), ...fontRow(item),
          option(item, { key: "gap", label: "Space between (mm)", type: "number", min: 0, max: 20, step: 0.5 })),
        row(option(item, { key: "rule", label: "Line under each", type: "checkbox" }), option(item, { key: "bold", label: "Bold", type: "checkbox" }), secretOption(item)),
      ],
      qr: (item) => {
        const kind = TP.payloads.kinds.find((entry) => entry.kind === item.kind);
        const steers = new Set(kind.fields.flatMap(({ showIf }) => (showIf ? [showIf.key] : [])));
        return [
          field({ label: "What’s in it", type: "select", options: TP.payloads.kinds.map(({ kind: key, name }) => [key, name]) }, item.kind, (key) => { set(item, { kind: key, data: {} }); build(); }),
          kind.hint ? el("p", { class: "hint" }, kind.hint) : null,
          fields(...TP.payloads.visible(item.kind, item.data).map((desc) => field({ ...desc, wide: desc.type !== "number", none: undefined },
            item.data[desc.key] ?? desc.default ?? (desc.type === "checkbox" ? false : ""), (value) => {
              set(item, { data: { ...item.data, [desc.key]: value } });
              if (steers.has(desc.key)) build();
            }))),
          kind.level ? null : option(item, { key: "level", label: "Still scans when dirty or damaged", type: "select", options: [["L", "A little (7%), biggest squares"], ["M", "Normal (15%)"], ["Q", "Well (25%)"], ["H", "Best (30%), smallest squares"]] }),
          kind.fields.some(({ secret }) => secret) ? null : row(secretOption(item)),
        ];
      },
      barcode: (item) => {
        const kind = TP.codes.kinds.find((entry) => entry.kind === item.kind);
        return [
          field({ label: "Type", type: "select", options: TP.codes.kinds.map(({ kind: key, name, group }) => [key, name, group]) }, item.kind, (key) => { set(item, { kind: key }); build(); }),
          option(item, { key: "text", label: kind.dimension === 2 ? "Text" : "Text or number", type: kind.dimension === 2 ? "textarea" : "text", placeholder: kind.example, hint: kind.hint }),
          kind.dimension === 2 ? null : fields(live(item, { key: "h", label: "Height (mm)", type: "number", min: 3, max: 100, step: 0.5 })),
          row(secretOption(item)),
          kind.dimension === 2 ? null : row(option(item, { key: "label", label: "Text underneath", type: "checkbox" }), button("Turn along the paper", "turn", () => {
            // Long codes are too wide for a small printer, but the paper is as long as it has to be.
            let modules = 0;
            try { const { bars, quiet } = TP.codes.barcode(item.kind, item.text); modules = bars.length + quiet * 2; } catch { return; }
            const { mm, w: wide } = page(), w = Math.ceil((modules * Math.round(0.375 * mm)) / mm);
            set(item, { w, turn: 90, x: Math.max(0, (wide - item.h) / 2) });
            build();
          })),
        ];
      },
      image: (item) => { const kind = TP.picture.styles.find(({ style }) => style === item.style) ?? TP.picture.styles[0]; return [
        el("div", { class: "styles", role: "radiogroup", "aria-label": "Style" }, ...TP.picture.styles.map(({ style, name, hint }) =>
          el("button", { type: "button", role: "radio", class: "style", "aria-checked": String(item.style === style), title: hint, onclick: () => { set(item, { style, threshold: null, sharpen: null }); build(); } },
            el("canvas", { width: 96, height: 72 }), el("span", {}, name)))),
        fields(
          option(item, { key: "brightness", label: "Brightness", type: "range", min: -100, max: 100 }),
          option(item, { key: "contrast", label: "Contrast", type: "range", min: -100, max: 100 }),
          field({ label: "Greys", type: "range", min: 0.4, max: 2.5, step: 0.05, format: (v) => (v < 1 ? "darker" : v > 1 ? "lighter" : "as they are") }, item.gamma ?? 1, (gamma) => set(item, { gamma })),
          field({ label: "Sharpness", type: "range", min: 0, max: 100 }, item.sharpen ?? kind.sharpen, (sharpen) => set(item, { sharpen })),
          kind.uses.includes("threshold") ? field({ label: "How much is black", type: "range", min: 1, max: 254 }, item.threshold ?? 128, (threshold) => set(item, { threshold })) : null,
          kind.uses.includes("cell") ? option(item, { key: "cell", label: "Dot size", type: "range", min: 3, max: 16 }) : null),
        row(
          button("Best settings", "wand", () => {
            const W = Math.round(item.w * page().mm), H = Math.max(1, Math.round(W * TP.items.ratioOf(item)));
            const { style, brightness, contrast, gamma } = TP.picture.auto(TP.items.pictureGray(item, W, H), W, H);
            set(item, { style, brightness, contrast, gamma: gamma ?? null, sharpen: null, threshold: null });
            build();
          }),
          button("Crop", "crop", () => openCrop(item)),
          button("Other picture", "image", () => choosePicture(item)),
          option(item, { key: "flip", label: "Mirror", type: "checkbox" }), option(item, { key: "invert", label: "Swap black and white", type: "checkbox" })),
      ]; },
      line: (item) => [fields(
        option(item, { key: "style", label: "Style", type: "select", options: [["solid", "Solid"], ["dashed", "Dashed"], ["dotted", "Dotted"], ["double", "Double"], ["cut", "Cut here"]] }),
        option(item, { key: "thick", label: "Thickness (mm)", type: "number", min: 0.125, max: 10, step: 0.125 }))],
      shape: (item) => [fields(
        option(item, { key: "shape", label: "Shape", type: "select", options: [["rect", "Rectangle"], ["round", "Rounded"], ["ellipse", "Circle or oval"]] }),
        option(item, { key: "fill", label: "Inside", type: "select", options: [["none", "Empty"], ["grey", "Grey dots"], ["black", "Black"]] }),
        option(item, { key: "thick", label: "Line (mm)", type: "number", min: 0.125, max: 10, step: 0.125 }))],
      icon: (item) => {
        const grid = el("div", { class: "icon-grid", role: "radiogroup", "aria-label": "Icon" }, ...TP.icons.list.map(({ name, label, tags = [], group }) => {
          const choice = el("button", { type: "button", role: "radio", class: "icon-choice", title: label, "aria-label": label, "aria-checked": String(item.icon === name), onclick: () => {
            set(item, { icon: name });
            for (const other of grid.children) other.setAttribute("aria-checked", String(other === choice));
          } }, icon(name));
          choice.dataset.words = [name, label, group, tags].flat().join(" ").toLowerCase();
          return choice;
        }));
        return [field({ label: "Find an icon", type: "search", placeholder: "fragile, coffee, arrow" }, "", (text) => {
          for (const choice of grid.children) choice.hidden = !choice.dataset.words.includes(text.trim().toLowerCase());
        }), grid];
      },
      drawing: (item) => [row(button("Draw more", "pen", () => studio.setPen({ id: item.id })))],
      sheet: (item) => {
        const { fields: list, hint } = TP.sheets.kinds.find(({ sheet }) => sheet === item.sheet), now = TP.items.sheetOptions(item.sheet, item.options);
        const change = (key, value) => set(item, { options: { ...item.options, [key]: value } });
        const steers = new Set(list.flatMap(({ only }) => Object.keys(only ?? {})));
        const visible = list.filter(({ only }) => Object.entries(only ?? {}).every(([key, values]) => [values].flat().includes(now[key])));
        const seed = list.find((desc) => desc.seed);
        return [
          hint ? el("p", { class: "hint" }, hint) : null,
          fields(...visible.map((desc) => field({ ...desc, wide: desc.type === "textarea" }, now[desc.key], (value) => { change(desc.key, value); if (steers.has(desc.key)) build(); }))),
          seed ? row(button("Another one", "turn", () => { change(seed.key, crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000); build(); })) : null,
          list.some(({ type }) => type === "textarea") ? row(secretOption(item)) : null,
        ];
      },
    };

    const tool = (label, picture, run, disabled = false) => el("button", { type: "button", class: "icon-button", title: label, "aria-label": label, disabled, onclick: run }, icon(picture));

    // Makes the form again. Whatever had the keyboard gets it back, or the next key would reach the paper.
    function build() {
      const had = inspector.contains(document.activeElement) ? document.activeElement : null;
      const nameOf = (control) => control.closest(".field, .chip, .segments label")?.textContent.slice(0, 24) || control.getAttribute("aria-label") || control.textContent;
      const name = had && nameOf(had), same = made === design.selected.map(({ id }) => id).join();
      arranging = same && Boolean(inspector.querySelector(".arrange")?.open);
      make();
      if (!had || !same) return;
      const next = [...inspector.querySelectorAll(had.tagName)].find((control) => nameOf(control) === name) ?? inspector.querySelector("button");
      next?.focus({ preventScroll: true });
    }
    function make() {
      const chosen = design.selected, [item] = chosen;
      clearTimeout(sliders);
      numbers = [];
      made = chosen.map(({ id }) => id).join();
      shown = chosen.map(({ id, kind }) => `${id}${kind ?? ""}`).join();
      $("page-panel").hidden = chosen.length > 0;
      inspector.hidden = !chosen.length;
      if (!item) { inspector.replaceChildren(); return; }
      const { actions } = studio, { roll } = page();
      const name = chosen.length > 1 ? `${chosen.length} items` : item.type === "sheet" ? TP.sheets.kinds.find(({ sheet }) => sheet === item.sheet).name : TP.studio.NAMES[item.type];
      const place = (label, key, min) => {
        const node = field({ label, type: "number", step: 0.5, min, max: 1000 }, Math.round(item[key] * 10) / 10, (value) => set(item, { [key]: value }));
        const input = node.querySelector("input");
        input.step = "any"; // dragging gives sizes in between
        numbers.push([input, () => Math.round(item[key] * 10) / 10]);
        return node;
      };
      inspector.replaceChildren(
        el("div", { class: "inspector-head" }, el("h2", {}, name), el("div", { class: "tools" },
          tool("Turn (R)", "turn", actions.turn), tool("Copy below (Ctrl+D)", "copy", actions.duplicate), tool("Delete (Del)", "delete", actions.remove), tool("Done", "close", () => design.select([])))),
        ...(chosen.length === 1 ? [el("p", { class: "note", role: "status", id: "item-note" }), ...FORMS[item.type](item).filter(Boolean)] : []),
        el("details", { class: "arrange", open: chosen.length > 1 || arranging },
          el("summary", {}, icon("next"), "Place and size"),
          el("div", { class: "details-body" },
            el("div", { class: "tools" }, ...[["Left", "to-left", "left"], ["Centre", "to-centre", "centre"], ["Right", "to-right", "right"]].map(([label, picture, to]) => tool(label, picture, () => actions.align(to))),
              ...(chosen.length > 1 || !roll ? [["Top", "to-top", "top"], ["Middle", "to-middle", "middle"], ["Bottom", "to-bottom", "bottom"]].map(([label, picture, to]) => tool(label, picture, () => actions.align(to))) : []),
              tool("In front", "front", actions.front), tool("Behind", "back", actions.back)),
            chosen.length > 1 ? button("Stack with even space", "stack", () => actions.align("stack")) : null,
            chosen.length > 1 ? null : fields(place("From left (mm)", "x", -200), place("From top (mm)", "y", 0), place("Width (mm)", "w", 2), TP.studio.hasHeight(item) && item.type !== "barcode" ? place("Height (mm)", "h", 1) : null))));
      notes();
      if (item.type === "image" && chosen.length === 1) drawStyles(item);
    }

    // Every style on the picture itself, so they can be compared.
    function drawStyles(item) {
      const canvases = [...inspector.querySelectorAll(".style canvas")];
      const ratio = TP.items.ratioOf(item), W = 192, H = Math.max(1, Math.min(400, Math.round(W * ratio)));
      const gray = TP.items.pictureGray(item, W, H);
      canvases.forEach((canvas, i) => {
        sliders = setTimeout(() => {
          const dots = TP.picture.process(Float32Array.from(gray), W, H, { ...TP.items.pictureOptions(item), style: TP.picture.styles[i].style });
          canvas.width = W; canvas.height = Math.min(H, 144);
          const image = new ImageData(W, canvas.height), out = new Uint32Array(image.data.buffer), from = Math.max(0, (H - canvas.height) >> 1) * W;
          for (let n = 0; n < out.length; n++) out[n] = dots[from + n] ? 0xff000000 : 0xffffffff;
          canvas.getContext("2d").putImageData(image, 0, 0);
        }, i * 15);
      });
    }

    function notes() {
      const [item] = design.selected, note = $("item-note");
      if (!note) return;
      const { error, warning } = page().notes.get(item) ?? {};
      if (note.textContent !== (error ?? warning ?? "")) note.textContent = error ?? warning ?? "";
      note.toggleAttribute("data-error", Boolean(error));
    }

    // Brings the form up to date after a change on the paper.
    function sync({ rebuild = false } = {}) {
      const key = design.selected.map(({ id, kind }) => `${id}${kind ?? ""}`).join();
      if (rebuild || key !== shown) { build(); return; }
      for (const [input, read] of numbers) if (input !== document.activeElement && +input.value !== read()) input.value = read();
      notes();
    }

    // ---- Crop
    let cropping = null;
    function openCrop(item) {
      const canvas = $("crop-canvas"), { bitmap } = item, scale = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      cropping = { item, box: { ...(item.crop ?? { x: 0, y: 0, w: 1, h: 1 }) } };
      showCrop();
      $("crop-dialog").showModal();
    }
    function showCrop() {
      const { x, y, w, h } = cropping.box;
      Object.assign($("crop-box").style, { left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` });
    }
    $("crop-area").addEventListener("pointerdown", (event) => {
      event.preventDefault();
      const area = $("crop-area"), limits = area.getBoundingClientRect(), one = (n) => Math.min(1, Math.max(0, n));
      const at = (e) => ({ x: one((e.clientX - limits.left) / limits.width), y: one((e.clientY - limits.top) / limits.height) });
      const from = at(event), old = { ...cropping.box }, { edge } = event.target.dataset;
      // A corner stays where it is while the opposite one moves. Anywhere else starts a new box.
      const fixed = edge ? { x: edge.includes("w") ? old.x + old.w : old.x, y: edge.includes("n") ? old.y + old.h : old.y } : from;
      const inside = event.target.id === "crop-box" && old.w * old.h < 0.98;
      const move = (next) => {
        const to = at(next);
        if (inside) cropping.box = { ...old, x: Math.min(1 - old.w, Math.max(0, old.x + to.x - from.x)), y: Math.min(1 - old.h, Math.max(0, old.y + to.y - from.y)) };
        else if (Math.abs(to.x - fixed.x) > 0.02 && Math.abs(to.y - fixed.y) > 0.02) cropping.box = { x: Math.min(to.x, fixed.x), y: Math.min(to.y, fixed.y), w: Math.abs(to.x - fixed.x), h: Math.abs(to.y - fixed.y) };
        showCrop();
      };
      area.setPointerCapture(event.pointerId);
      area.addEventListener("pointermove", move);
      area.addEventListener("lostpointercapture", () => area.removeEventListener("pointermove", move), { once: true });
    });
    $("crop-all").addEventListener("click", () => { cropping.box = { x: 0, y: 0, w: 1, h: 1 }; showCrop(); });
    $("crop-trim").addEventListener("click", () => {
      const canvas = $("crop-canvas"), { width, height } = canvas;
      const gray = TP.raster.toGray(canvas.getContext("2d").getImageData(0, 0, width, height).data);
      const box = TP.raster.contentBox(gray, width, height);
      if (box) cropping.box = { x: box.x / width, y: box.y / height, w: box.width / width, h: box.height / height };
      showCrop();
    });
    $("crop-done").addEventListener("click", () => {
      const { item, box } = cropping;
      edit(item, { crop: box.w > 0.995 && box.h > 0.995 ? null : box });
      $("crop-dialog").close();
      build();
    });

    openTab("add");
    return { add, sync, build, openSave, openTab, ask, showSaved, restyle: () => { const [item] = design.selected; if (item?.type === "image") drawStyles(item); } };
  }

  TP.panels = { createPanels, keepLocal, el, icon };
})();
