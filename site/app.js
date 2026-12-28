// The page: picks the printer and paper, shows the print dot for dot, and sends it to the printer.
(() => {
  "use strict";
  const { raster, core, catalog, transports, items, feed, option, store, studio: { createStudio }, panels: { createPanels, keepLocal }, design: { MARGIN, EMPTY, createDesign, geometry, series: seriesFor, render: renderDesign, secretsOf }, createConnectWindow } = globalThis.WebThermalPrint;
  const $ = (id) => document.getElementById(id);

  const STORE_MODEL = "tp.model";
  const STORE_PAPERS = "tp.papers";
  const STORE_CHOICES = "tp.choices";
  const STORE_SMALL = "tp.smallPackets";
  const STORE_DARK = "tp.dark"; // only once the user has chosen
  const STORE_ZOOM = "tp.zoom";
  const STORE_APART = "tp.apart";
  const STORE_INSTALL = "tp.install"; // whether the question about installing has been answered
  const FIXABLE_FAULTS = new Set(["paper", "cover", "battery", "hot", "ribbon", "cutter"]);

  function loadJson(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  }
  function saveJson(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable */ }
  }

  const AUTO_SETUP = { family: "receipt", dpi: 203, paper: "plain_384r", papers: ["plain_384r"] };
  const AUTO_PAPER = { key: "plain_384r", label: "Plain roll", mode: "plain", width: 384 };

  let pickedModel = catalog.getModel(loadJson(STORE_MODEL, null)); // chosen by the user; null means auto-detect
  let selectedModel = pickedModel; // the one in use, which may have been detected
  let paperChoices = loadJson(STORE_PAPERS, {});
  let nameChoices = loadJson(STORE_CHOICES, {});
  let smallPacketChoices = loadJson(STORE_SMALL, {});
  let activePapers = selectedModel ? selectedModel.papers : [AUTO_PAPER];
  let activePaper = selectedModel ? pickPaper(selectedModel, activePapers) : AUTO_PAPER;

  let printer = null; // core.Printer
  let transport = null; // live transport
  let connectedDeviceName = "";
  let connecting = false;
  let current = null; // { page: { dots, width, height }, text, cut } ready for printer.print()
  let broken = null; // { item, error } if part of the design can't be printed
  let stopper = null;
  let shown = 0; // which print of a series is in the preview
  let running = 1; // how many are being printed
  let accepted = false; // told that some prints don't fit, and nothing has changed since
  let onShow = { w: 48, h: 30, mm: 8, roll: true, places: new Map(), notes: new Map(), geometry: null }; // the page on screen, in mm
  let zoom = loadJson(STORE_ZOOM, 1);

  const say = (text) => { $("status").textContent = text; };
  const fail = (text) => { $("error").textContent = text; };
  const currentSetup = () => printer?.setup ?? selectedModel?.setup ?? AUTO_SETUP;

  function pickPaper(model, papers) {
    if (!model) return papers[0] ?? AUTO_PAPER;
    const saved = paperChoices[model.key];
    return papers.find((p) => p.key === saved)
      ?? papers.find((p) => p.key === model.setup.paper)
      ?? papers[0];
  }

  // ---- The design

  const design = createDesign({ onChange: changed });
  const panelsAnnounce = (text) => { $("announce").textContent = text; };
  const editor = createStudio({ design, page: () => onShow, onEdit: edit, announce: panelsAnnounce });

  // Changes an item, and moves what's under it along, so a longer text doesn't end up behind the next item.
  let under = null; // the items below the one being edited, decided once, so growing back moves the same ones
  function edit(item, changes, { quiet = false } = {}) {
    const fill = (options) => currentFill(options, secretsOf(item)), g = onShow.geometry;
    const high = () => { const { image } = items.draw(item, g, fill); return image ? image.height / g.dotsPerMm : (item.turn ?? 0) % 180 ? item.w : item.h ?? EMPTY; };
    const before = high(), from = item.y + before;
    if (under?.id !== item.id) under = { id: item.id, below: new Set(design.items.filter((other) => other !== item && other.y >= from - 0.3).map(({ id }) => id)) };
    if (quiet) design.place(item, changes); else design.set(item, changes);
    const by = Object.keys(changes).every((key) => key === "x" || key === "y") ? 0 : high() - before;
    if (by) for (const other of design.items) if (under.below.has(other.id) && !design.isSelected(other.id)) design.place(other, { y: Math.max(0, other.y + by) });
    if ("y" in changes) under = null; // somewhere else now
    if (quiet) changed({});
  }
  let currentFill = (options) => options;

  const pictureInput = $("picture-file");
  let pictureFor = null;
  function choosePicture(item = null) {
    pictureFor = item;
    pictureInput.value = "";
    pictureInput.click();
  }
  pictureInput.addEventListener("change", () => { if (pictureInput.files[0]) openPicture(pictureInput.files[0], pictureFor); });
  async function openPicture(file, item = null) {
    let bitmap;
    try { bitmap = await createImageBitmap(file); } catch { fail("That file couldn’t be opened as a picture."); return; }
    if (item && design.get(item.id)) { edit(design.get(item.id), { bitmap, blob: file, crop: null }); panels.build(); return; }
    const w = onShow.tape ? 48 : Math.min(onShow.w, 48), H = Math.max(1, Math.round((192 * bitmap.height) / bitmap.width));
    const best = H <= 2000 ? globalThis.WebThermalPrint.picture.auto(items.pictureGray({ bitmap }, 192, H), 192, H) : {};
    panels.add({ type: "image", bitmap, blob: file, w, ...pickSettings(best) }, { focus: false });
  }
  const pickSettings = ({ style = "photo", brightness = 0, contrast = 0, gamma = null }) => ({ style, brightness, contrast, gamma });

  const panels = createPanels({ design, studio: editor, edit, page: () => onShow, fail, tell: say, announce: panelsAnnounce, openPicture, choosePicture });

  // ---- Preview

  function estimateSeconds(setup, dotsPerMm, { width, height }) {
    if (setup.family === "yhk") return Math.max(1, Math.round(height / 47));
    const feedSec = (height / dotsPerMm) / 8;
    const rawBytes = Math.ceil(width / 8) * height;
    const compressed = setup.encoding === "tiny_rle" || setup.encoding === "luck_normal_compressed" || setup.compressed;
    const bytes = compressed ? rawBytes * 0.45 : rawBytes;
    const useBle = transport ? transport.kind === "Bluetooth" : (!setup.classic && transports.bluetoothSupported);
    if (useBle) {
      const ble = transports.bleConfigFor(setup);
      const plan = transports.packetPlan(ble, {
        bulk: Boolean(ble.bulk),
        withResponse: Boolean(ble.acknowledged),
        smallPackets: $("small-packets").checked,
      });
      const bytesPerSec = plan.size / Math.max(0.015, (plan.delay + 10) / 1000);
      return Math.max(1, Math.round(Math.max(feedSec, bytes / bytesPerSec)));
    }
    const [chunk, delay] = setup.stream ?? [512, 4];
    const bytesPerSec = chunk / Math.max(0.004, (delay + 2) / 1000);
    return Math.max(1, Math.round(Math.max(feedSec, bytes / bytesPerSec)));
  }

  function formatDuration(seconds) {
    if (seconds < 60) return `about ${seconds} s`;
    const mins = Math.floor(seconds / 60);
    const rem = seconds % 60;
    return rem >= 15 ? `about ${mins} min ${rem} s` : `about ${mins} min`;
  }

  // what: { structure } when items came, went or were selected, so the forms have to be made again.
  let rebuild = false;
  function changed(what = {}) {
    if (!stopper) paperFeed.rest();
    if (!what.selection) fail("");
    if (what.structure) rebuild = true;
    if (what.structure || what.moved) under = null;
    if (!what.selection) {
      accepted = false;
      if (!stopper && $("status").textContent.startsWith("Saved")) say(""); // not true any more
    }
    renderSoon();
  }

  // ---- Copies, {n} and {item}

  function seriesOf(list) {
    const copies = Math.min(50, Math.max(1, Math.floor(+$("copies").value) || 1));
    return seriesFor(list, { copies, first: design.first, list: design.list });
  }

  // Draws print i of a design. view is the page the way it's read, and current is what to send, or null.
  function draw(blocks, series, i, g, paper, length = design.length) {
    const { page: view, cut, hasPicture, notes, places: where } = renderDesign(blocks, g, { fill: series.fill(i), length });
    const problem = [...notes].find(([, note]) => note.error);
    return {
      view, notes, where,
      broken: problem ? { item: problem[0], error: problem[1].error } : null,
      current: view && { page: raster.rotate(view, paper.rotate ?? 0), text: !hasPicture, cut },
    };
  }

  // Goes through every print without printing: how long they are, and which don't work or don't fit.
  // Works in short turns so the page stays quick. Resolves to null once signal says it's out of date.
  async function survey(blocks, series, g, paper, setup, signal) {
    const result = { height: 0, seconds: 0, cut: [], broken: null };
    const [different, times] = series.varies ? [series.count, 1] : [1, series.count];
    let turn = performance.now();
    for (let i = 0; i < different; i++) {
      const print = draw(blocks, series, i, g, paper);
      if (print.broken) { result.broken = { ...print.broken, at: i }; break; }
      if (print.current) {
        result.height += print.view.height * times;
        result.seconds += estimateSeconds(setup, g.dotsPerMm, print.current.page) * times;
        if (print.current.cut) result.cut.push(i);
      }
      if (performance.now() - turn < 12) continue;
      await new Promise((resolve) => setTimeout(resolve));
      if (signal.aborted) return null;
      turn = performance.now();
    }
    return result;
  }

  function dontFit({ length, 0: first }, series) {
    if (!length || !series.varies) return "";
    return length === 1 ? ` Number ${first + 1} doesn’t all fit.` : ` ${length} of them don’t all fit, starting with number ${first + 1}.`;
  }

  let counting = null; // the AbortController of the count that's under way
  async function showTotal(series, g, paper, setup) {
    counting?.abort();
    const { signal } = counting = new AbortController();
    $("total").hidden = series.count === 1 || !current;
    if ($("total").hidden) return;
    $("total").textContent = `${series.count} prints.`;
    await new Promise((resolve) => setTimeout(resolve, 150)); // wait for a pause in the typing
    if (signal.aborted) return;
    // Copies of the blocks, so drawing the others doesn't push out what's kept for the one on show.
    const found = await survey(design.items.map((item) => ({ ...item })), series, g, paper, setup, signal);
    if (!found || signal.aborted) return;
    // With the white it feeds after each print and after the last one.
    const { lead = 0, gap = 0, tail = 0 } = setup.tune ?? {}, between = $("apart").checked ? tail : gap;
    const cm = (found.height + lead + between * (series.count - 1) + tail) / g.dotsPerMm / 10;
    const length = g.height || g.sideways ? "" : `, ${cm < 100 ? `${cm.toFixed(1)} cm` : `${(cm / 100).toFixed(1)} m`} of paper`;
    $("total").textContent = found.broken
      ? `${series.count} prints. Number ${found.broken.at + 1} can’t be printed: ${found.broken.error}`
      : `${series.count} prints${length}, ${formatDuration(found.seconds)} in all.${dontFit(found.cut, series)}`;
  }

  function step(by) {
    shown += by;
    render();
    const [pressed, other] = by < 0 ? ["previous", "next"] : ["next", "previous"];
    if ($(pressed).disabled) $(other).focus();
  }

  function render() {
    for (const key of ["first", "list"]) if ($(key).value !== design[key] && document.activeElement !== $(key)) $(key).value = design[key];
    const setup = currentSetup(), paper = activePaper;
    const g = geometry(setup, paper);
    const series = seriesOf(design.items);
    shown = series.varies ? Math.min(shown, series.count - 1) : 0;
    currentFill = series.fill(shown);
    const { view: page, notes, where, ...drawn } = draw(design.items, series, shown, g, paper);
    ({ current, broken } = drawn);
    $("series").toggleAttribute("data-used", series.uses.number || series.uses.item);
    if ((series.uses.number || series.uses.item) && !$("series").dataset.opened) { $("series").open = true; $("series").dataset.opened = "yes"; }
    $("stepper").hidden = !series.varies;
    $("which").textContent = `${shown + 1} of ${series.count}`;
    $("previous").disabled = shown === 0;
    $("next").disabled = shown === series.count - 1;
    if (!stopper) $("print").textContent = series.count > 1 ? `Print ${series.count}` : "Print";
    showTotal(series, g, paper, setup);
    if (!stopper) { // while it prints, the preview shows what's being printed
      // An empty item is on screen but not on the page, so there has to be paper under it.
      const reach = Math.max(0, ...[...where.values()].map((place) => place.y + place.h + MARGIN)), mm = g.dotsPerMm;
      const least = g.height ?? Math.round((design.length ?? Math.max(reach, design.items.length ? 0 : 34, editor.pen ? Math.max(60, onShow.h) : 0)) * mm); // room to draw
      const sheet = page && page.height >= least ? page : raster.pad(page ?? { dots: new Uint8Array(0), width: g.width ?? 320, height: 0 }, { bottom: least - (page?.height ?? 0) });
      onShow = { w: sheet.width / mm, h: sheet.height / mm, mm, roll: !g.height && !design.length, tape: g.sideways && !g.width, places: where, notes, geometry: g };
      paint(sheet, g);
      editor.sync();
    }
    panels.sync({ rebuild });
    rebuild = false;
    $("start-hint").hidden = design.items.length > 0;
    $("undo").disabled = !design.canUndo;
    $("redo").disabled = !design.canRedo;
    $("new").disabled = $("save").disabled = !design.items.length;
    $("length-field").hidden = Boolean(g.height || g.sideways);
    $("length-kind").value = design.length ? "fixed" : "auto";
    $("length-mm").hidden = !design.length;
    if (design.length && document.activeElement !== $("length")) $("length").value = design.length;

    $("dimensions").textContent = current ? describe(setup, paper, g, page, current.cut)
      : broken ? "Something in the design needs fixing." : `${Math.round((g.width ?? 384) / g.dotsPerMm)} mm wide paper`;
    refresh();
  }

  // Puts a page in the preview, on paper drawn to scale. page is null when there's nothing to print.
  function paint(page, g) {
    const canvas = $("print-canvas");
    const shape = g.isSheet ? "sheet" : (g.height || g.sideways) ? "label" : "roll";
    $("paper").dataset.shape = shape;
    const emptyW = g.width ?? Math.round(g.height * 2.5);
    const { dots, width, height } = page ?? { width: emptyW, height: g.height ?? Math.min(200, Math.max(80, Math.round(emptyW * 0.35))) };
    canvas.width = width;
    canvas.height = height;
    // To scale, with the edges the printer can't reach.
    const side = g.edge.side * g.dotsPerMm, end = g.edge.end * g.dotsPerMm;
    const paperWidth = width + side * 2, percent = (part) => `${(part / paperWidth) * 100}%`;
    $("paper").style.setProperty("--ratio", shape === "roll" ? 100 : paperWidth / (height + end * 2));
    $("preview").style.setProperty("--dots", `${paperWidth}px`);
    $("sheet").style.setProperty("--mm", `${100 / (width / g.dotsPerMm)}%`);
    $("sheet").style.setProperty("--side", percent(side));
    $("sheet").style.setProperty("--end", percent(end));
    const image = new ImageData(width, height);
    const pixels = new Uint32Array(image.data.buffer).fill(0xffffffff);
    dots?.forEach((dot, i) => { if (dot) pixels[i] = 0xff000000; });
    canvas.getContext("2d").putImageData(image, 0, 0);
    sharpen();
  }

  const paperFeed = feed.createFeed({ preview: $("preview"), stage: $("stage"), paper: $("paper") });

  // Square dots look right when they're big. Scaled down they'd lose lines, so then they're blended.
  function sharpen() {
    const canvas = $("print-canvas");
    canvas.toggleAttribute("data-crisp", canvas.clientWidth * devicePixelRatio >= canvas.width * 1.9);
  }
  new ResizeObserver(sharpen).observe($("print-canvas"));

  function describe(setup, paper, g, page, cut) {
    const time = formatDuration(estimateSeconds(setup, g.dotsPerMm, current.page));
    const tail = !cut ? "" : !g.height && (g.sideways ? page.width : page.height) >= g.longest ? ". Too long, so the end is cut off." : ". Part of it is outside the paper and won’t be printed.";
    const [across, along] = paper.mm ?? [];
    if (paper.height && across && along) return `${across} × ${along} mm label, ${time}${tail}`;
    if (g.isSheet) return `${paper.label}, ${time}${tail}`;
    const [wide, long] = g.sideways ? [page.height, page.width] : [page.width, page.height];
    return `${Math.round(wide / g.dotsPerMm)} mm wide, ${(long / g.dotsPerMm / 10).toFixed(1)} cm long, ${time}${tail}`;
  }

  // At 1 every dot of the print is one pixel, so it stays sharp.
  const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3];
  function setZoom(value) {
    zoom = ZOOMS.includes(value) ? value : 1;
    $("preview").style.setProperty("--zoom", zoom);
    saveJson(STORE_ZOOM, zoom);
    sharpen();
  }

  let queued = false;
  function renderSoon() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; render(); });
  }

  // ---- Model and paper selection

  function populatePapers(papers) {
    activePapers = papers;
    activePaper = pickPaper(selectedModel, papers);
    const select = $("paper-select");
    select.replaceChildren(...papers.map((p) => {
      const opt = document.createElement("option");
      opt.value = p.key;
      opt.textContent = p.label;
      return opt;
    }));
    select.value = activePaper.key;
    $("paper-row").hidden = papers.length <= 1;
  }

  function applyModel(model) {
    selectedModel = model;
    showDarkness();
    accepted = false;
    if (!model) {
      $("model-name").textContent = "Auto-detect";
      $("model-meta").textContent = "Works out the model when you connect";
      $("change-model").textContent = "Choose";
      $("untested-notice").hidden = true;
      $("density-field").hidden = false;
      $("strips").hidden = $("apart-field").hidden = true;
      $("small-packets").checked = false;
      populatePapers([AUTO_PAPER]);
      render();
      return;
    }
    $("model-name").textContent = model.label;
    $("model-meta").textContent = catalog.describeModel(model);
    $("change-model").textContent = "Change";
    $("untested-notice").hidden = model.tested;
    $("density-field").hidden = model.setup.family === "receipt";
    $("strips").hidden = $("apart-field").hidden = !model.setup.tune;
    $("small-packets").checked = smallPacketChoices[model.key] ?? Boolean(model.setup.smallPackets);
    populatePapers(model.papers);
    render();
  }

  // ---- Windows

  // Light-dismiss fallback for browsers without <dialog closedby="any"> (Safari).
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    const outside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      let pressedOutside = false;
      dialog.addEventListener("pointerdown", (e) => { pressedOutside = outside(e, dialog); });
      dialog.addEventListener("pointerup", (e) => { if (pressedOutside && outside(e, dialog)) dialog.close(); });
    }
  }

  function renderModelList(query) {
    const matches = catalog.searchModels(query);
    const trimmed = query.trim();
    $("model-count").textContent = trimmed
      ? `${matches.length} ${matches.length === 1 ? "printer" : "printers"} found`
      : `${matches.length} printers in catalogue (most not yet tested on real hardware)`;
    const item = (key, title, about, picked) => {
      const li = document.createElement("li"), button = option(title, about, () => {
        $("model-dialog").close();
        switchModel(key ? catalog.getModel(key) : null);
      });
      if (picked) button.setAttribute("aria-current", "true");
      li.append(button);
      return li;
    };
    const items = matches.map((model) => {
      const { aliases } = model;
      const extras = aliases.length ? `Also: ${aliases.slice(0, 4).join(", ")}${aliases.length > 4 ? "…" : ""} · ` : "";
      return item(model.key, model.label, `${extras}${catalog.describeModel(model)}`, model === (printer ? selectedModel : pickedModel));
    });
    if (!trimmed && !printer) items.unshift(item("", "Auto-detect", "Works out the model when you connect", !pickedModel));
    $("model-list").replaceChildren(...items);
  }

  function openModelDialog() {
    $("model-search").value = "";
    renderModelList("");
    $("model-dialog").showModal();
  }

  function rememberForDevice(name, model) {
    if (!name) return;
    nameChoices[name] = model.key;
    saveJson(STORE_CHOICES, nameChoices);
  }

  async function switchModel(model) {
    pickedModel = model;
    saveJson(STORE_MODEL, model?.key ?? null);
    if (printer && model) rememberForDevice(connectedDeviceName, model);
    if (model === selectedModel) return;
    applyModel(model);
    if (!printer || !transport || !model) return;
    if (transport.kind === "Bluetooth") {
      const ok = await transport.reconfigure?.(model.setup, { smallPackets: $("small-packets").checked });
      if (!ok) {
        await printer.close();
        say("Model changed. Connect again to use it.");
        return;
      }
    } else if (transport.kind === "Serial") {
      transport.setStream?.(model.setup.stream);
    }
    printer.detach();
    await attachPrinter(transport, model);
  }

  // ---- Printer connection and printing

  // { text, charge } with charge from 0 to 100, or null if it isn't known. A USB cable charges the printer,
  // which makes the battery look fuller than it is.
  function batteryNow() {
    const { battery: text, charge = parseInt(text, 10) } = printer?.status ?? {};
    return text && transport.kind !== "USB" ? { text, charge } : null;
  }

  function refresh() {
    const printing = Boolean(stopper);
    const connected = Boolean(printer);
    $("disconnect").disabled = printing;
    $("connected-change").disabled = printing;
    $("change-model").disabled = printing;
    $("paper-select").disabled = printing;
    $("print").disabled = printing;
    $("strips").disabled = printing;
    if (printing) $("previous").disabled = $("next").disabled = true;
    $("stop").hidden = !printing || !(printer?.canStop || running > 1);
    $("progress").hidden = !printing;
    $("keep-open").hidden = !printing;
    $("update-now").disabled = printing;
    $("connect").disabled = connecting;
    $("connect").toggleAttribute("data-connected", connected);
    $("connect-label").textContent = connecting ? "Connecting…" : connected ? transport.name : "Connect";
    const battery = connecting ? null : batteryNow();
    $("battery").toggleAttribute("hidden", !battery);
    if (battery) {
      $("battery").toggleAttribute("data-low", battery.charge <= 20);
      $("battery-charge").setAttribute("width", Math.max(1.5, 0.12 * battery.charge));
    }
    $("connect").setAttribute("aria-label", connected ? `${transport.name}, connected${battery ? `, battery: ${battery.text}` : ""}` : connecting ? "Connecting…" : "Connect a printer");
    connectWindow.update($("status").textContent);
  }

  const connectWindow = createConnectWindow({
    ways: { bluetooth: transports.bluetoothSupported, usb: transports.usbSupported, serial: transports.serialSupported },
    connect: (way, { all = false } = {}) => connect({
      bluetooth: () => transports.requestBluetooth({ all }),
      usb: transports.connectUsb,
      serial: transports.connectSerial,
    }[way]),
    details: () => printer && {
      name: `${transport.name} (${transport.kind})`,
      model: selectedModel.label,
      paper: activePaper.label,
      bluetooth: transport.kind === "Bluetooth",
    },
    onDone: (purpose) => { if (purpose === "print") print(); },
  });

  // Resolves to a warning if the printer needs something, such as paper, or to undefined.
  async function attachPrinter(liveTransport, model) {
    let warning;
    const candidate = new core.Printer(liveTransport, model.setup, model.papers);
    candidate.onClose = () => {
      if (printer !== candidate) return;
      printer = null;
      transport = null;
      connectedDeviceName = "";
      say("Printer disconnected.");
      refresh();
    };
    try {
      const other = await candidate.start();
      if (other) {
        candidate.detach();
        rememberForDevice(connectedDeviceName, other);
        applyModel(other);
        await liveTransport.reconfigure?.(other.setup, { smallPackets: $("small-packets").checked });
        return await attachPrinter(liveTransport, other);
      }
      await candidate.check();
      if (candidate.setup.family === "yhk" && candidate.status?.dots && candidate.status.dots !== 384) {
        throw new Error(`This printer is ${candidate.status.dots} dots wide. Expected 384 dots for this YHK printer.`);
      }
    } catch (error) {
      if (!FIXABLE_FAULTS.has(error.code)) {
        await candidate.close();
        throw error;
      }
      warning = error.message;
      fail(warning);
    }
    printer = candidate;
    transport = liveTransport;
    if (candidate.papers !== activePapers || candidate.setup !== model.setup) {
      populatePapers(candidate.papers);
      render();
    }
    say("Printer ready.");
    refresh();
    return warning;
  }

  // request() asks the browser for a printer; see transports.js for what it resolves to.
  // Resolves to { ok, warning }, { cancelled } or { error }, a text.
  async function connect(request) {
    fail("");
    say("");
    connecting = true;
    let device = null;
    try {
      connectWindow.tell("Pick your printer in the browser’s list.");
      device = await request();
      if (!device) return { cancelled: true };
      refresh();
      connectWindow.tell("Connecting…");
      const asking = (question) => (...args) => { connectWindow.tell("Working out which model it is…"); return question(...args); };
      const found = device.isYhk
        ? { model: catalog.getModel("yhk") }
        : await catalog.chooseModel({
            name: device.name,
            about: device.about,
            saved: nameChoices,
            picked: pickedModel,
            supports: device.supports,
            narrow: asking(device.narrow),
            identify: asking(device.identify),
            choose: (candidates) => connectWindow.choose(device.name, candidates,
              (model) => `${catalog.describeModel(model)}${model.tested ? "" : " · not tested on a real printer"}`),
          });
      if (!found) { await device.close(); return { cancelled: true }; }
      if (found.how === "chosen") rememberForDevice(device.name, found.model);

      connectedDeviceName = device.isYhk ? "" : device.name;
      applyModel(found.model);
      connectWindow.tell("Connecting…");
      const live = await device.open(found.model.setup, { smallPackets: $("small-packets").checked });
      device = null; // attachPrinter closes it from here on
      return { ok: true, warning: await attachPrinter(live, found.model) };
    } catch (error) {
      await device?.close();
      return error.name === "NotFoundError" ? { cancelled: true } : { error: explain(error) }; // NotFoundError: the browser's list was closed
    } finally {
      connecting = false;
      refresh();
    }
  }

  function explain(error) {
    if (error.name === "SecurityError" && /open|claim/i.test(error.message)) {
      return "The computer wouldn’t give the browser access to the USB printer. Try Bluetooth instead.";
    }
    if (error.name === "NetworkError") {
      return "Couldn’t reach the printer. Check that it’s on and that no other app or tab is using it.";
    }
    return error.message;
  }

  async function print() {
    if (stopper || connecting) return;
    render(); // a change may still be waiting for the next frame
    say("");
    fail(broken ? broken.error : current ? "" : "Add something to print first.");
    if (broken || !current) {
      if (broken) design.select(broken.item.id);
      return;
    }

    // Everything is copied first, so changing the design while it prints makes no difference.
    const blocks = design.items.map((item) => ({ ...item })), { length } = design;
    const series = seriesOf(blocks), { count } = series;
    const setup = currentSetup(), paper = activePaper, level = +$("density").value, { text } = current;
    const g = geometry(setup, paper);
    if (series.noList) {
      fail("Type the list first, with one line for each print.");
      $("series").open = true;
      $("list").focus();
      return;
    }
    if (!printer) {
      connectWindow.open("print");
      return;
    }
    const { signal } = stopper = new AbortController();
    running = count;
    $("progress").value = 0;
    say("Printing…");
    refresh();
    editor.setPen(null);
    design.select([]);
    keepAwake();
    let turn = 0; // which print it's on
    try {
      if (printer.renewing || transport.reopening) {
        say("Connecting to the printer again. This takes a few seconds…");
        await (printer.renewing ? core.orStopped(printer.renewing, signal) : transport.reopen(signal));
        say("Printing…");
      }
      if (!(await allFit(blocks, series, g, paper, setup, signal))) return;
      const confirmed = await printer.printAll(count, (i) => {
        const { view, current: { page } } = draw(blocks, series, i, g, paper, length);
        if (series.varies) {
          shown = i;
          $("which").textContent = `${i + 1} of ${count}`;
        }
        paperFeed.next(() => paint(view, g), estimateSeconds(setup, g.dotsPerMm, page));
        return page;
      }, {
        paper, text, level, signal, apart: $("apart").checked,
        seconds: (page) => estimateSeconds(setup, g.dotsPerMm, page),
        onStart: (i) => { turn = i; if (count > 1) say(`Printing ${i + 1} of ${count}…`); },
        onProgress: (done) => {
          $("progress").value = done;
          paperFeed.progress(done * count - turn);
        },
      });
      paperFeed.finish(confirmed);
      const all = count > 1 ? ` all ${count}` : "";
      if (confirmed === true) say(`Printed${all}.`);
      else if (confirmed === false) say(`Sent${all}, but the printer didn’t confirm it finished.`);
      else say(`Sent${all}. This printer doesn’t report when it finishes.`);
    } catch (error) {
      paperFeed.drop();
      const progress = count > 1 ? ` ${error.printed ?? 0} of ${count} printed.` : "";
      say("");
      if (error.code === "cancelled") say(error.message + progress);
      else fail(explain(error) + progress);
    } finally {
      stopper = null;
      running = 1;
      awake?.release();
      awake = null;
      render();
    }
  }

  // Looks at every print before the first one is sent, and shows the one with a problem.
  async function allFit(blocks, series, g, paper, setup, signal) {
    const found = await survey(blocks, series, g, paper, setup, signal);
    if (!found) throw new core.PrinterError("cancelled");
    const { broken: problem, cut } = found;
    if (!problem && (!cut.length || accepted)) return true;
    say("");
    shown = problem ? problem.at : cut[0];
    if (problem) {
      fail(`Nothing was printed. Number ${problem.at + 1} can’t be: ${problem.error}`);
      design.select(problem.item.id);
    } else {
      accepted = true;
      fail(`Nothing was printed yet.${series.varies ? dontFit(cut, series) : " Part of the design doesn’t fit on the paper."} Press Print again to print it anyway.`);
    }
    return false;
  }

  // Strips that differ in one thing at a time, to see on paper what makes a printer print dark.
  const STRIPS = [
    ["1  catalogue", {}], ["2  density only", { density: 200 }], ["3  energy only", { energy: 32768 }], ["4  quality only", { quality: 5 }],
    ["5  all three", { density: 200, energy: 32768, quality: 5 }], ["6  this page", null],
  ];
  function stripPage(title) {
    const width = 384, height = 40, ctx = items.blank(width, height);
    ctx.font = "bold 20px Arial, sans-serif";
    ctx.fillText(title, 0, 10);
    ctx.font = "18px Arial, sans-serif";
    ctx.fillText("Hello World 0123", 0, 30);
    const slope = ctx.createLinearGradient(280, 0, width, 0);
    slope.addColorStop(0, "#000");
    slope.addColorStop(1, "#fff");
    ctx.fillRect(190, 0, 80, height);
    ctx.fillStyle = slope;
    ctx.fillRect(280, 0, width - 280, height);
    const gray = raster.toGray(ctx.getImageData(0, 0, width, height).data);
    return { dots: raster.dither(gray, width, height), width, height };
  }
  const activeUsual = () => currentSetup().tune?.usual ?? 3;
  async function printStrips() {
    if (stopper || connecting) return;
    if (!printer) { connectWindow.open(); return; }
    const { signal } = stopper = new AbortController();
    running = STRIPS.length;
    fail("");
    refresh();
    keepAwake();
    try {
      for (const [i, [title, recipe]] of STRIPS.entries()) {
        say(`Printing strip ${i + 1} of ${STRIPS.length}…`);
        $("progress").value = i / STRIPS.length;
        const last = i === STRIPS.length - 1;
        await printer.print(stripPage(title), { paper: activePaper, text: true, level: recipe ? 3 : activeUsual(), recipe: recipe && { ...recipe, tail: last ? 100 : 16 }, signal });
        // The head has to cool down, or the last strips would have an advantage.
        for (let wait = 0; wait < 40 && i < STRIPS.length - 1 && !signal.aborted; wait++) await core.sleep(100);
        if (signal.aborted) throw new core.PrinterError("cancelled");
      }
      say("Strips printed. Compare the black squares and the first line of each.");
    } catch (error) {
      say("");
      if (error.code === "cancelled") say(error.message); else fail(explain(error));
    } finally {
      stopper = null;
      running = 1;
      awake?.release();
      awake = null;
      render();
    }
  }

  // Phones stop talking to the printer once the screen turns off. Not every browser can prevent it.
  let awake = null;
  async function keepAwake() {
    try {
      const lock = await navigator.wakeLock?.request("screen");
      if (stopper) awake = lock;
      else lock?.release();
    } catch { /* a low battery, for example */ }
  }
  document.addEventListener("visibilitychange", () => { if (stopper && !document.hidden) keepAwake(); });

  // ---- Events

  $("controls").addEventListener("submit", (event) => { event.preventDefault(); print(); });
  // Enter in a small field would press Print, and that's a waste of paper.
  $("controls").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.matches("input:not([type=file])")) event.preventDefault();
  });
  $("controls").addEventListener("input", (event) => {
    const { id } = event.target;
    if (id === "paper-select") {
      activePaper = activePapers.find((p) => p.key === event.target.value) ?? activePapers[0];
      if (selectedModel) {
        paperChoices[selectedModel.key] = activePaper.key;
        saveJson(STORE_PAPERS, paperChoices);
      }
      accepted = false;
      render();
    } else if (id === "first" || id === "list") design.setSeries({ [id]: event.target.value });
    else if (id === "length" && event.target.validity.valid && +event.target.value) design.setLength(+event.target.value);
    else if (id === "density") { saveJson(STORE_DARK, +event.target.value); showDarkness(); }
  });
  $("copies").addEventListener("input", () => changed());
  $("apart").checked = loadJson(STORE_APART, false);
  $("apart").addEventListener("change", ({ target }) => { saveJson(STORE_APART, target.checked); changed(); });
  $("length-kind").addEventListener("change", ({ target }) => design.setLength(target.value === "fixed" ? Math.max(5, Math.ceil(onShow.h)) : null));
  const DARKNESS = ["Lightest", "Light", "Normal", "Dark", "Darkest"];
  function showDarkness() {
    $("density").value = Math.min(5, Math.max(1, loadJson(STORE_DARK, selectedModel?.setup.tune?.usual ?? 3)));
    $("density-name").textContent = DARKNESS[$("density").value - 1];
  }
  $("small-packets").addEventListener("change", ({ target: { checked } }) => {
    if (selectedModel) {
      smallPacketChoices[selectedModel.key] = checked;
      saveJson(STORE_SMALL, smallPacketChoices);
    }
    if (transport?.kind === "Bluetooth") transport.smallPackets = checked;
    renderSoon();
  });
  $("previous").addEventListener("click", () => step(-1));
  $("next").addEventListener("click", () => step(1));
  $("stop").addEventListener("click", () => { stopper?.abort(); say("Stopping…"); });
  $("undo").addEventListener("click", design.undo);
  $("redo").addEventListener("click", design.redo);
  $("new").addEventListener("click", () => { design.load({ items: [] }); });
  $("save").addEventListener("click", () => panels.openSave());
  $("zoom-in").addEventListener("click", () => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + 1)]));
  $("zoom-out").addEventListener("click", () => setZoom(ZOOMS[Math.max(0, ZOOMS.indexOf(zoom) - 1)]));
  $("pen-thick").addEventListener("input", ({ target }) => editor.setPen({ thick: +target.value }));
  $("pen-done").addEventListener("click", () => { editor.setPen(null); renderSoon(); });
  $("privacy").addEventListener("click", () => $("privacy-dialog").showModal());
  $("privacy-close").addEventListener("click", () => $("privacy-dialog").close());
  $("erase").addEventListener("click", async () => {
    if (!await panels.ask("Erase everything?", "This deletes your saved designs and the settings this page keeps in this browser. It can’t be undone.", "Erase")) return;
    try { await store.erase(); location.reload(); } catch (error) { $("privacy-dialog").close(); fail(error.message); }
  });
  $("strips").addEventListener("click", () => $("strips-dialog").showModal());
  $("strips-no").addEventListener("click", () => $("strips-dialog").close());
  $("strips-go").addEventListener("click", () => { $("strips-dialog").close(); printStrips(); });
  $("connect").addEventListener("click", () => connectWindow.open());
  $("disconnect").addEventListener("click", () => {
    connectWindow.close();
    printer?.close();
  });

  for (const id of ["change-model", "connected-change"]) $(id).addEventListener("click", openModelDialog);
  $("model-dialog-close").addEventListener("click", () => $("model-dialog").close());
  $("model-search").addEventListener("input", (event) => renderModelList(event.target.value));
  $("model-search").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing) return;
    const first = $("model-list").querySelector(".model-option");
    if (first && $("model-list").children.length === 1) {
      event.preventDefault();
      first.click();
    }
  });
  const pictureIn = (list) => [...(list?.files ?? [])].find((file) => file.type.startsWith("image/"));
  addEventListener("dragover", (event) => { event.preventDefault(); document.body.classList.add("dropping"); });
  addEventListener("dragleave", (event) => { if (!event.relatedTarget) document.body.classList.remove("dropping"); });
  addEventListener("drop", (event) => {
    event.preventDefault();
    document.body.classList.remove("dropping");
    const file = pictureIn(event.dataTransfer);
    if (file) openPicture(file);
  });
  addEventListener("paste", (event) => {
    if (document.querySelector("dialog[open]")) return;
    const file = pictureIn(event.clipboardData), typing = editor.typing(event.target);
    if (!typing && editor.canPaste) { event.preventDefault(); editor.actions.paste(); return; }
    if (file) { event.preventDefault(); openPicture(file); return; }
    if (typing) return;
    event.preventDefault();
    const text = event.clipboardData.getData("text/plain").trim();
    if (text) panels.add({ type: "text", text }, { focus: false });
  });
  addEventListener("beforeunload", (event) => { if (stopper) event.preventDefault(); });

  // ---- Progressive Web App (offline cache, installing, shared files/text)

  const isSecureAppOrigin = !("single" in document.documentElement.dataset) && (
    location.protocol === "https:" ||
    location.hostname === "localhost" ||
    location.hostname === "127.0.0.1");

  if ("serviceWorker" in navigator && isSecureAppOrigin) {
    const swUrl = globalThis.trustedTypes
      ? globalThis.trustedTypes.createPolicy("sw", {
          createScriptURL(url) {
            if (url !== "./sw.js") throw new TypeError("Unexpected service worker URL");
            return url;
          },
        }).createScriptURL("./sw.js")
      : "./sw.js";
    navigator.serviceWorker.register(swUrl, { scope: "./" }).then(watchForUpdates, () => {});
  }

  // The page never looks for a newer version, only this button does. A new version waits until it's asked to take over.
  function watchForUpdates(registration) {
    const show = () => { $("update-ready").hidden = !(registration.waiting && navigator.serviceWorker.controller); };
    registration.addEventListener("updatefound", () => {
      registration.installing?.addEventListener("statechange", show);
    });
    $("newest").hidden = false;
    $("newest").addEventListener("click", async () => {
      $("privacy-dialog").close();
      say("Looking for a newer version…");
      const missing = "The newest version couldn’t be downloaded. You still have the one you’re using.";
      try {
        await caches.open("thermal-studio-wanted"); // sw.js downloads nothing without this
        await registration.update();
        const found = registration.installing;
        if (found) found.addEventListener("statechange", () => { if (found.state === "installed") say(""); else if (found.state === "redundant") { say(""); fail(missing); } });
        else if (!registration.waiting) { await caches.delete("thermal-studio-wanted"); say("You have the newest version."); }
        else say("");
      } catch {
        await caches.delete("thermal-studio-wanted").catch(() => {});
        say("");
        fail(missing);
      }
    });
    $("update-now").addEventListener("click", () => {
      navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
      registration.waiting?.postMessage("update");
    });
    show();
  }

  // Phones are asked once whether to install the page as an app. Computers have a button for it in the
  // address bar.
  if (navigator.userAgentData?.mobile ?? /Mobi/.test(navigator.userAgent)) {
    let browserPrompt = null; // the browser's own question, which only opens after a tap
    const offer = () => {
      if (loadJson(STORE_INSTALL, false)) return;
      $("install-yes").hidden = !browserPrompt;
      $("install-steps").hidden = Boolean(browserPrompt); // iPhones have no such question, only a menu
      $("install").hidden = false;
      $("announce").textContent = "You can install this page as an app.";
    };
    const answered = () => {
      $("install").hidden = true;
      saveJson(STORE_INSTALL, true);
    };
    addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      browserPrompt = event;
      offer();
    });
    addEventListener("appinstalled", answered);
    $("install-no").addEventListener("click", answered);
    $("install-yes").addEventListener("click", () => {
      answered();
      browserPrompt.prompt().catch(() => {}); // it can only be asked once
    });
    if (/iPhone|iPod/.test(navigator.userAgent) && !navigator.standalone) offer();
  }

  if ("launchQueue" in window) {
    window.launchQueue.setConsumer(async (params) => {
      const handle = params.files?.[0];
      if (!handle) return;
      try { await openPicture(await handle.getFile()); } catch { /* ignore */ }
    });
  }

  $("unsupported").hidden = transports.bluetoothSupported || transports.serialSupported || transports.usbSupported;
  for (const control of document.querySelectorAll("input, textarea")) keepLocal(control);
  if (/^https?:$/.test(location.protocol)) {
    const item = document.createElement("li"), file = document.createElement("a");
    file.href = "thermal-studio.html";
    file.download = "thermal-studio.html";
    file.textContent = "download it as one file";
    item.append(`This page was downloaded from ${location.hostname} and is now kept in this browser. It never looks for a newer version. The browser itself may still ask that address whether the page’s offline script has changed. A page can’t turn that off, and the request holds nothing you typed. For no contact at all, and for passwords, `, file, " and open that file instead.");
    document.querySelector("#privacy-dialog .facts-list").append(item);
  }
  store.tidy().catch(() => {}); // storage unavailable
  setZoom(zoom);
  applyModel(selectedModel);
  // A USB printer used before connects by itself.
  if (transports.usbSupported) {
    connect(transports.reconnectUsb).then(({ error = "" }) => {
      fail(error);
      connectWindow.close(); // it may have asked which model this is
    });
  }
})();
