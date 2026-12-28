/* first start: find the folder, choose a filter, short tour */
"use strict";
let suStep = 0, suPick = null;

function openSetup() { suStep = 0; suPick = null; showModal("#m-setup", !S.filters.length); renderSetup(); }

function renderSetup() {
  $$("#su-steps i").forEach((d, i) => d.classList.toggle("on", i <= suStep));
  $("#su-back").style.visibility = suStep ? "" : "hidden";
  const next = $("#su-next"), body = $("#su-body");
  next.disabled = false; next.textContent = "Next";
  if (suStep === 0) {
    body.innerHTML = `<h2>Welcome, exile</h2><p>This app adds your own rules to your loot filter, so the drops you care about stand out. Your original filter stays intact and is backed up before every change.</p>
      <div class="su-card ${S.folder ? "ok" : "bad"}"><span class="ti">${S.folder ? ICON.check : ICON.warn}</span>
        <div><b>${S.folder ? "Path of Exile 2 folder found" : "Path of Exile 2 folder not found"}</b>
        <small>${S.folder ? esc(S.folder) : "Start the game once so it creates the folder, or choose it yourself. It normally is Documents\\My Games\\Path of Exile 2."}</small></div>
        <button class="btn gold sm" id="su-folder">${S.folder ? "Change" : "Choose folder"}</button></div>`;
    next.disabled = !S.folder;
    $("#su-folder").onclick = async () => { const d = await call("choose_folder"); if (d && !d.cancelled) { load(d, !isDirty()); suPick = null; renderSetup(); } };
  } else if (suStep === 1) {
    const ns = S.filters.filter(f => f.ns);
    suPick ??= S.filters.some(f => f.name === S.active) ? S.active : S.filters.length ? S.target : null;
    const row = (n, title, sub) => `<div class="fs-item ${n === suPick ? "on" : ""}" data-f="${esc(n)}"><span class="tick">${ICON.check}</span><div><b>${esc(title)}</b><small>${esc(sub)}</small></div></div>`;
    body.innerHTML = S.filters.length ? `<h2>Which filter do you want to edit?</h2><p>You can switch at any time in the top left corner.</p>
      <div class="su-list">${ns.length > 1 ? row(ALL, "All NeverSink filters", "The same rules in every strictness, handy if you switch while levelling") : ""}
      ${S.filters.map(f => row(f.name, shortName(f.name), f.name === S.active ? "Last used in game" : f.name)).join("")}</div>`
      : `<h2>You have no loot filter yet</h2><p>Pick one to start with. Filters you follow on the Path of Exile website are managed by the game and cannot be edited here.</p>`;
    body.innerHTML += `<div class="su-options">
      ${ns.length ? "" : `<button class="su-opt" id="su-ns"><b>Install NeverSink's filter</b><small>The most popular PoE2 filter. Free, downloaded from its official GitHub page. Best choice if you are unsure.</small></button>`}
      ${S.filters.length ? "" : `<button class="su-opt" id="su-blank"><b>Start with an empty filter</b><small>Everything looks like the normal game, except for your own rules.</small></button>`}</div>`;
    next.disabled = !suPick;
    $$("#su-body [data-f]").forEach(d => d.onclick = () => { suPick = d.dataset.f; const l = $(".su-list").scrollTop; renderSetup(); $(".su-list").scrollTop = l; });
    const act = async (btn, busy, fn) => {
      const t = $("b", btn).textContent; $("b", btn).textContent = busy; $$(".su-opt").forEach(b => b.disabled = true);
      const d = await call(fn);
      if (d) { load(d, !isDirty()); $("#m-setup").locked = false; suPick = fn === "create_filter" ? d.target : S.filters.find(f => /1-REGULAR/.test(f.name))?.name; renderSetup(); }
      else { $("b", btn).textContent = t; $$(".su-opt").forEach(b => b.disabled = false); }
    };
    if ($("#su-ns")) $("#su-ns").onclick = e => act(e.currentTarget, "Downloading…", "install_neversink");
    if ($("#su-blank")) $("#su-blank").onclick = e => act(e.currentTarget, "Creating…", "create_filter");
  } else {
    body.innerHTML = `<h2>You are ready</h2><p>One thing to remember: the game only reads your filter when you tell it to.</p>
      <ol class="su-how"><li>Create or change rules here and click <b>Save &amp; apply</b>.</li>
      <li>In game, open <b>Options → Game → Item Filter</b> and select <b>${esc(S.target === ALL ? "a NeverSink filter" : S.target.replace(/\.filter$/i, ""))}</b>.</li>
      <li>After every change, click the reload button next to it.</li></ol>`;
    next.textContent = "Show me around";
  }
}
$("#su-back").onclick = () => { suStep--; renderSetup(); };
$("#su-next").onclick = async () => {
  if (suStep === 1 && suPick !== S.target) {
    if (isDirty() && !confirm("You have unsaved changes. Switch filter and lose them?")) return;
    const d = await call("set_target", suPick); if (!d) return;
    S.sel = 0; load(d);
  }
  if (suStep < 2) { suStep++; return renderSetup(); }
  await call("finish", "setup_done");
  closeModal(); startTour();
};

/* ------------------------------------------------------------------ tour */
const TOUR = [
  ["#fsel", "Your loot filter", "This is the filter you are editing. Every filter can have its own rules. <b>Open folder</b> shows the files."],
  ["#side-head,#rule-list", "Rules", "Each rule picks out certain items. Click <b>New</b> to start from a ready-made example. If an item matches several rules, the top one wins."],
  ["#card-when", "Conditions", "Decide which items match: class, rarity, quality and more. An item has to meet <b>all</b> conditions. You can also <b>hide</b> items."],
  ["#card-bases", "Bases", "Pick exact item bases. The <b>Database</b> lists every base with its stats and requirements, sortable and searchable."],
  ["#card-look", "Appearance", "Choose a style, or click <b>Customize</b> for your own colours, size, light beam, map icon and sound."],
  [".actions", "Save & apply", "Nothing changes until you click here. Then reload the filter in game: <b>Options → Game → Item Filter</b>."],
];
let tourStep = 0;
function startTour() {
  closeModal(); tourStep = 0;
  if (!S.rules.length) {                       // show an example rule during the tour only
    S.demo = true; S.rules = [clone(S.presets.find(p => p.rule.name === "Rare jewellery").rule)]; S.sel = 0; renderAll();
  }
  $("#tour").classList.add("open"); renderTour();
}
function renderTour() {
  const [sel, title, text] = TOUR[tourStep], els = $$(sel), hole = $("#tour-hole"), tip = $("#tour-tip");
  els[0].scrollIntoView({ block: "nearest" });
  $("#tour-n").textContent = `${tourStep + 1} of ${TOUR.length}`; $("#tour-title").textContent = title; $("#tour-text").innerHTML = text;
  $("#tour-back").style.visibility = tourStep ? "" : "hidden";
  $("#tour-next").textContent = tourStep === TOUR.length - 1 ? "Done" : "Next";
  const b = els.map(e => e.getBoundingClientRect()), pad = 6;
  const r = { l: Math.min(...b.map(x => x.left)) - pad, t: Math.max(4, Math.min(...b.map(x => x.top)) - pad), r: Math.max(...b.map(x => x.right)) + pad, b: Math.min(innerHeight - 4, Math.max(...b.map(x => x.bottom)) + pad) };
  Object.assign(hole.style, { left: r.l + "px", top: r.t + "px", width: r.r - r.l + "px", height: r.b - r.t + "px" });
  const w = tip.offsetWidth, h = tip.offsetHeight, gap = 16;
  let x = r.r + gap, y = r.t;                  // right of it, else left, else above
  if (x + w > innerWidth - 10) x = r.l - gap - w;
  if (x < 10) { x = Math.min(r.l, innerWidth - w - 10); y = r.t - gap - h; }
  if (tourStep === TOUR.length - 1) { x = innerWidth - w - 24; y = r.t - gap - h; }
  Object.assign(tip.style, { left: Math.max(10, x) + "px", top: Math.max(10, Math.min(innerHeight - h - 10, y)) + "px" });
}
function endTour() {
  $("#tour").classList.remove("open");
  call("finish", "tour_done"); $("#editor").scrollTop = 0;
  if (S.demo) { S.demo = false; S.rules = []; S.sel = 0; renderAll(); openPresets(); }
}
$("#tour-next").onclick = () => { if (tourStep < TOUR.length - 1) { tourStep++; renderTour(); } else endTour(); };
$("#tour-back").onclick = () => { tourStep--; renderTour(); };
$("#tour-skip").onclick = endTour;
window.addEventListener("resize", () => { if ($("#tour").classList.contains("open")) renderTour(); });
$("#btn-help").onclick = () => { if (!S.filters.length) openSetup(); else startTour(); };
$("#btn-setup").onclick = openSetup;
