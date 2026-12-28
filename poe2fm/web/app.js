/* PoE2 Filter Manager - main window */
"use strict";
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const api = () => window.pywebview.api;

const ICON = {
  x: '<svg viewBox="0 0 20 20"><path d="M5 5l10 10M15 5L5 15"/></svg>',
  check: '<svg viewBox="0 0 20 20"><path d="M4.5 10.5l3.5 3.5 7.5-8"/></svg>',
  warn: '<svg viewBox="0 0 20 20"><path d="M10 6v5M10 14v.01"/></svg>',
  info: '<svg viewBox="0 0 20 20"><path d="M10 9v5M10 6v.01"/></svg>',
  box: '<svg viewBox="0 0 20 20"><path d="M4 7l6-3 6 3v6l-6 3-6-3zM4 7l6 3 6-3M10 10v6"/></svg>',
};
const RARITIES = ["Normal", "Magic", "Rare", "Unique"];
const ALL = "*";

const S = {
  rules: [], savedRules: "[]", sel: 0, looks: {}, myLooks: {}, presets: [], bases: [], mods: [], classes: [], colors: [], shapes: [],
  mtime: 0, logs: [], filters: [], target: ALL, active: "", shared: [], version: "", folder: "", app: "", demo: false,
};

/* ------------------------------------------------------------------ talking to Python */
async function call(fn, ...args) {
  const res = await api()[fn](...args);
  if (res && res.error) {
    app.log(res.error, "error");
    toast(res.error, "error", 7000);
    return null;
  }
  return res;
}

window.addEventListener("pywebviewready", boot);
async function boot() {
  const d = await call("init");
  if (!d) { $("#boot span").textContent = "Something went wrong while starting. Please restart the app."; return; }
  Object.assign(S, { looks: d.looks, presets: d.presets, colors: d.colors, shapes: d.shapes, app: d.app });
  $("#about").textContent = `PoE2 Filter Manager ${d.app}`;
  load(d);
  $("#boot").classList.add("done");
  app.log("Started.", "info", true);
  if (!d.setupDone || !S.filters.length) openSetup();
  else if (!d.tourDone) startTour();
  loadGameData().then(() => (d.warnings || []).forEach(w => app.log(w, "warn")));
  checkUpdates();
}

/* takes over whatever parts of the state Python sent along */
function load(d, withRules = true) {
  for (const k of ["bases", "mods", "classes", "filters", "active", "version", "folder", "shared"]) if (d[k] !== undefined) S[k] = d[k];
  if (d.saved) S.myLooks = d.saved;
  if (withRules && d.rules) {
    S.rules = d.rules; S.savedRules = JSON.stringify(d.rules); S.mtime = d.mtime; S.target = d.target;
    S.sel = Math.max(0, Math.min(S.sel, S.rules.length - 1));
  }
  renderStatus(d); renderAll();
}

let gameData = null;
function loadGameData() {
  gameData ||= call("load_game_data").then(d => {
    if (d?.changed) { load(d, false); DB.all = null; app.log("Item database updated.", "ok", true); }
    if (!d) gameData = null;               // try again next time
  });
  return gameData;
}

const newer = (a, b) => { const p = v => v.split(".").map(n => parseInt(n, 10) || 0), x = p(a), y = p(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
async function checkUpdates() {
  const u = await api().check_updates();
  if (u.app && newer(u.app.tag, S.app)) { $("#app-new").textContent = u.app.tag; $("#pill-app").hidden = false; $("#pill-app").onclick = () => call("open_link", "releases"); }
  S.latest = u.neversink;
  renderVersion();
  if (S.version && S.latest && S.latest.tag !== S.version) toast(`NeverSink ${S.latest.tag} is out. Click Update NeverSink to install it.`, "warn", 6000);
}

/* ------------------------------------------------------------------ status and filter picker */
const shortName = n => n.replace(/^NeverSink's filter 2 - /, "NeverSink ").replace(/\.filter$/i, "");
const nsShared = () => S.filters.filter(f => f.ns && !f.own).length;

function renderVersion() {
  const pill = $("#pill-version"), out = S.version && S.latest && S.latest.tag !== S.version;
  pill.hidden = !S.version;
  pill.classList.toggle("update", !!out);
  $(".pill-label", pill).textContent = out ? "Update available" : "NeverSink";
  $("#ver").textContent = out ? `${S.version} → ${S.latest.tag}` : S.version;
  pill.onclick = out ? installNeverSink : null;
  if (!$("#btn-update").classList.contains("spin")) $("#btn-update span").textContent = S.version ? "Update NeverSink" : "Install NeverSink";
}
function renderStatus(d = {}) {
  renderVersion();
  $("#active").textContent = S.active ? shortName(S.active) : "none";
  if (d.activeOk !== undefined) $("#pill-active").classList.toggle("warn", !d.activeOk);
  $("#pill-active").title = (S.active || "No loot filter") + "\nThe game saves this when it closes, so a choice you made just now is not shown yet.";
  const f = S.filters.find(x => x.name === S.target);
  $("#fsel-name").textContent = f ? shortName(f.name) : S.filters.length ? "All NeverSink filters" : "No loot filter found";
  $("#fsel-sub").textContent = f ? filterInfo(f) : S.filters.length ? `shared rules · ${plural(nsShared(), "filter")}` : "open Setup to add one";
}
function filterInfo(f) {
  return [f.name === S.active ? "last used in game" : "", f.own ? "own rules" : f.ns ? "uses the shared rules" : "no rules yet"].filter(Boolean).join(" · ");
}
function renderFilterMenu() {
  const row = (name, title, sub, f) => `<div class="fs-item ${name === S.target ? "on" : ""}" data-f="${esc(name)}" title="${esc(f ? f.name : title)}">
    <span class="tick">${ICON.check}</span><div><b>${esc(title)}</b><small>${esc(sub)}</small></div>
    ${f?.own && (f.ns || name !== S.target) ? `<button data-reset title="Discard this filter's own rules">${ICON.x}</button>` : ""}</div>`;
  const rows = l => l.map(f => row(f.name, shortName(f.name), filterInfo(f), f)).join("");
  const ns = S.filters.filter(f => f.ns), other = S.filters.filter(f => !f.ns);
  $("#fsel-menu").innerHTML = (ns.length ? row(ALL, "All NeverSink filters", `shared rules · ${plural(nsShared(), "filter")}`) + `<div class="db-group">NeverSink</div>${rows(ns)}` : "")
    + `<div class="db-group">Other filters</div>${rows(other) || `<div class="fs-none">Any .filter file you put in the folder shows up here.</div>`}`;
}
const closeFilterMenu = () => $("#fsel").classList.remove("open");
$("#fsel-btn").onclick = async () => {
  if ($("#fsel").classList.contains("open")) return closeFilterMenu();
  const d = await call("filters");                       // read the folder again, so new files show up right away
  if (!d) return;
  if (!d.filters.length) return openSetup();
  load(d, false); renderFilterMenu(); $("#fsel").classList.add("open");
};
document.addEventListener("mousedown", e => { if (!e.target.closest("#fsel")) closeFilterMenu(); });
$("#fsel-menu").onclick = async e => {
  const it = e.target.closest("[data-f]"); if (!it) return;
  closeFilterMenu();
  const name = it.dataset.f, f = S.filters.find(x => x.name === name), reset = !!e.target.closest("[data-reset]");
  if (reset) {
    if (!await confirmBox("Discard this filter's own rules?", `The own rules of “${shortName(name)}” will be deleted. `
      + (f.ns ? "It will use the shared rules again." : "Your rules are removed from the file.")
      + (isDirty() ? " Unsaved changes are lost too." : ""), "Discard")) return;
  } else {
    if (name === S.target) return;
    if (isDirty() && !await confirmBox("Unsaved changes", "Your changes to the current filter are not saved yet. Switch anyway and lose them?", "Switch")) return;
  }
  const d = await call(reset ? "drop_own_rules" : "set_target", name);
  if (!d) return;
  S.sel = 0; load(d);
  (d.warnings || []).forEach(w => app.log(w, "warn"));
  toast(reset ? `“${shortName(name)}” no longer has its own rules` : `You are now editing: ${$("#fsel-name").textContent}`, "ok");
};

/* ------------------------------------------------------------------ rules */
const cur = () => S.rules[S.sel];
function summary(r) {
  const p = [];
  if (r.action === "Hide") p.push("hide");
  if (r.bases?.length) p.push(plural(r.bases.length, "base"));
  if (r.mods?.length) p.push(plural(r.mods.length, "mod"));
  if (r.quality) p.push("quality");
  if (r.classes?.length) p.push(r.classes.slice(0, 2).join(", ") + (r.classes.length > 2 ? ` +${r.classes.length - 2}` : ""));
  if (r.extra?.length) p.push(r.extra.join(", "));
  return p.join(" · ") || "Empty, does nothing yet";
}
const accent = r => r.action === "Hide" ? "#6d6558" : r.look.beam ? HEX[r.look.beam] : `rgb(${r.look.border.slice(0, 3)})`;
const isDirty = () => !S.demo && JSON.stringify(S.rules) !== S.savedRules;
function markDirty() {
  const d = isDirty();
  $("#state").classList.toggle("dirty", d);
  $("#state-text").textContent = d ? "You have unsaved changes" : S.rules.length ? "Everything is saved and applied" : "Nothing to save yet";
  $("#btn-apply").disabled = $("#btn-revert").disabled = !d;
  api().set_dirty(d);
}
function renderAll() { renderList(); renderEditor(); markDirty(); }
function changed(light) { renderList(); if (!light) renderEditor(); markDirty(); }

function renderList() {
  const el = $("#rule-list");
  $("#rule-count").textContent = `${plural(S.rules.length, "rule")} · ${S.rules.filter(r => r.enabled !== false).length} on`;
  el.innerHTML = S.rules.map((r, i) => `
    <div class="rule-card ${i === S.sel ? "sel" : ""} ${r.enabled === false ? "off" : ""}" data-i="${i}" style="--accent:${accent(r)}">
      <div style="min-width:0"><div class="rc-name">${esc(r.name)}</div><div class="rc-meta">${esc(summary(r))}</div></div>
      <label class="switch" data-sw title="On / off"><input type="checkbox" ${r.enabled !== false ? "checked" : ""}><span class="track"><span class="thumb"></span></span></label>
    </div>`).join("") || `<div class="empty-state"><b>No rules yet</b>Click New to create one.
      ${S.target !== ALL && S.shared.length ? `<button class="btn gold sm" id="btn-take">Copy the shared rules</button>` : ""}</div>`;
  if ($("#btn-take")) $("#btn-take").onclick = () => { S.rules = clone(S.shared); S.sel = 0; renderAll(); };
}
$("#rule-list").addEventListener("click", e => {
  const c = e.target.closest(".rule-card"); if (!c) return;
  const i = +c.dataset.i;
  if (e.target.closest("[data-sw]")) { e.preventDefault(); S.rules[i].enabled = S.rules[i].enabled === false; changed(); }
  else if (i !== S.sel) { S.sel = i; renderList(); renderEditor(); }
});

function renderEditor() {
  const r = cur();
  $("#editor").classList.toggle("empty", !r);
  if (!r) return;
  const on = r.enabled !== false;
  $("#f-name").value = r.name;
  $("#f-enabled").checked = on;
  $("#f-enabled-label").textContent = on ? "On" : "Off";
  $("#f-quality").checked = !!r.quality;
  if (document.activeElement !== $("#f-extra")) $("#f-extra").value = (r.extra || []).join("; ");
  $$("#action button").forEach(b => b.classList.toggle("on", b.dataset.act === (r.action || "Show")));
  const rar = (r.rarity || "").split(/\s+/);
  $$("#rarity button").forEach(b => b.classList.toggle("on", rar.includes(b.dataset.r)));
  $("#btn-up").disabled = S.sel === 0;
  $("#btn-down").disabled = S.sel === S.rules.length - 1;
  renderClasses(); renderChips("bases"); renderChips("mods"); renderLook();
}
function renderClasses() {
  const r = cur();
  $("#classes-chips").innerHTML = (r.classes || []).map((c, i) => `<span class="chip">${esc(c)}<span class="x" data-ci="${i}">${ICON.x}</span></span>`).join("");
  $$("#classes-chips .x").forEach(x => x.onclick = e => { e.stopPropagation(); r.classes.splice(+x.dataset.ci, 1); changed(); });
  $("#classes-text").placeholder = r.classes?.length ? "Add a class…" : "All classes, type to narrow it down…";
}
function renderChips(kind) {
  const r = cur(), list = r[kind] ||= [], el = $("#" + kind), n = $(`#${kind}-count`);
  n.textContent = list.length || ""; n.style.display = list.length ? "" : "none";
  if (!list.length) {
    el.innerHTML = `<div class="empty-state"><b>No ${kind} yet</b>${kind === "bases" ? "Add the bases that should match, e.g. Vaal Mitts." : "Add affixes, e.g. of Battle (+3 to melee skills)."}</div>`;
    return;
  }
  const info = kind === "mods" ? Object.fromEntries(S.mods.map(m => [m.n, m])) : {};
  el.innerHTML = list.map((v, i) => {
    const d = info[v]?.d;
    return `<span class="chip" title="${esc(d || v)}">${esc(v)}${d ? `<span class="sub">${esc(d.split(" · ")[0])}</span>` : ""}<span class="x" data-i="${i}">${ICON.x}</span></span>`;
  }).join("");
  $$(".x", el).forEach(x => x.onclick = () => { list.splice(+x.dataset.i, 1); changed(); });
}

$("#f-name").addEventListener("input", e => { cur().name = e.target.value || "Unnamed rule"; changed(true); });
$("#f-enabled").addEventListener("change", e => { cur().enabled = e.target.checked; changed(); });
$("#f-quality").addEventListener("change", e => { cur().quality = e.target.checked; changed(); });
$("#f-extra").addEventListener("input", e => { cur().extra = e.target.value.split(";").map(x => x.trim()).filter(Boolean); changed(true); });
$$("#action button").forEach(b => b.onclick = () => { cur().action = b.dataset.act; changed(); });
$$("#rarity button").forEach(b => b.onclick = () => {
  const r = cur(), set = new Set((r.rarity || "").split(/\s+/).filter(Boolean));
  set.has(b.dataset.r) ? set.delete(b.dataset.r) : set.add(b.dataset.r);
  r.rarity = RARITIES.filter(x => set.has(x)).join(" "); changed();
});
function move(d) {
  const i = S.sel, j = i + d;
  if (j < 0 || j >= S.rules.length) return;
  [S.rules[i], S.rules[j]] = [S.rules[j], S.rules[i]]; S.sel = j; changed();
}
$("#btn-up").onclick = () => move(-1);
$("#btn-down").onclick = () => move(1);
$("#btn-copy").onclick = () => {
  const r = clone(cur()); r.name = (r.name + " copy").slice(0, 60);
  S.rules.splice(S.sel + 1, 0, r); S.sel++; changed();
};
$("#btn-delete").onclick = async () => {
  const r = cur(); if (!r) return;
  if (!await confirmBox("Delete this rule?", `“${r.name}” will be removed from your filter when you save.`, "Delete")) return;
  S.rules.splice(S.sel, 1); S.sel = Math.max(0, S.sel - 1); changed();
};

/* item classes with autocomplete */
(() => {
  const box = $("#classes-input"), inp = $("#classes-text"), ac = $("#classes-ac");
  let hits = [], hi = 0;
  const show = () => {
    const q = inp.value.trim().toLowerCase(), have = new Set(cur().classes || []);
    hits = S.classes.filter(c => !have.has(c) && c.toLowerCase().includes(q)); hi = 0;
    ac.innerHTML = hits.map((c, i) => `<div class="${i === hi ? "hi" : ""}" data-c="${esc(c)}">${esc(c)}</div>`).join("");
    ac.classList.toggle("open", document.activeElement === inp && hits.length > 0);
  };
  const add = c => { if (!c) return; (cur().classes ||= []).push(c); inp.value = ""; changed(); show(); inp.focus(); };
  box.addEventListener("click", () => inp.focus());
  inp.addEventListener("focus", () => { box.classList.add("focus"); show(); });
  inp.addEventListener("blur", () => setTimeout(() => { box.classList.remove("focus"); ac.classList.remove("open"); }, 120));
  inp.addEventListener("input", show);
  inp.addEventListener("keydown", e => {
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && hits.length) {
      e.preventDefault(); hi = (hi + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length;
      $$("div", ac).forEach((d, i) => d.classList.toggle("hi", i === hi)); $$("div", ac)[hi]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") { e.preventDefault(); add(hits[hi]); }
    else if (e.key === "Backspace" && !inp.value && cur().classes?.length) { cur().classes.pop(); changed(); show(); }
    else if (e.key === "Escape") inp.blur();
  });
  ac.addEventListener("mousedown", e => { const d = e.target.closest("[data-c]"); if (d) { e.preventDefault(); add(d.dataset.c); } });
})();

/* ------------------------------------------------------------------ modals */
let openModal = null;
function showModal(id, locked = false) {
  closeModal();
  openModal = $(id); openModal.locked = locked;
  openModal.classList.add("open"); $("#overlay").classList.add("open");
}
function closeModal() {
  if (!openModal) return;
  const m = openModal; openModal = null;
  m.classList.remove("open"); $("#overlay").classList.remove("open");
  if (m.onclosed) { const f = m.onclosed; m.onclosed = null; f(); }
}
const dismiss = () => { if (openModal && !openModal.locked) closeModal(); };
$("#overlay").onclick = dismiss;
$$("[data-close]").forEach(b => b.onclick = closeModal);

function confirmBox(title, text, yes = "Continue") {
  return new Promise(res => {
    $("#c-title").textContent = title; $("#c-text").textContent = text; $("#c-yes").textContent = yes;
    showModal("#m-confirm");
    let done = false;
    const fin = v => { if (done) return; done = true; closeModal(); res(v); };
    $("#c-yes").onclick = () => fin(true); $("#c-no").onclick = () => fin(false);
    $("#m-confirm").onclosed = () => fin(false);
    setTimeout(() => $("#c-yes").focus(), 50);
  });
}

/* searching bases / mods */
function palette(kind) {
  const r = cur(); if (!r) return;
  const list = r[kind] ||= [], q = $("#pal-q"), box = $("#pal-list");
  const items = () => kind === "bases" ? S.bases.map(n => ({ n })) : S.mods;
  q.value = ""; q.placeholder = kind === "bases" ? "Search a base… e.g. mitts, tower shield, vaal" : "Search by name or effect… e.g. melee, movement speed, spirit";
  let shown = [], hi = 0;
  const mark = (s, words) => {
    if (!words.length) return esc(s);
    const re = new RegExp("(" + words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|") + ")", "ig");
    return s.split(re).map((p, i) => i % 2 ? `<mark>${esc(p)}</mark>` : esc(p)).join("");
  };
  const render = () => {
    const words = q.value.toLowerCase().split(/\s+/).filter(Boolean), have = new Set(list), all = items();
    const nameHit = it => words.every(w => it.n.toLowerCase().includes(w));
    let hits = all.filter(it => words.every(w => (it.n + " " + (it.d || "")).toLowerCase().includes(w)));
    hits.sort((a, b) => (nameHit(b) - nameHit(a)) || (have.has(b.n) - have.has(a.n)));
    const total = hits.length, typed = q.value.trim();
    shown = hits.slice(0, 250);
    if (typed && !all.some(it => it.n.toLowerCase() === typed.toLowerCase())) shown.push({ n: typed.replace(/"/g, ""), custom: true });
    hi = Math.min(hi, Math.max(0, shown.length - 1));
    $("#pal-meta").textContent = `${total} ${kind === "bases" ? "bases" : "affixes"} ${words.length ? "found" : "available"}${total > 250 ? ", showing the first 250" : ""} · ${list.length} in this rule`;
    box.innerHTML = shown.map((it, i) => `
      <div class="pal-item ${have.has(it.n) ? "added" : ""} ${i === hi ? "hi" : ""} ${it.custom ? "custom" : ""}" data-i="${i}">
        <span class="tick">${ICON.check}</span>
        <div style="min-width:0"><div class="nm">${it.custom ? `Add “${esc(it.n)}”` : mark(it.n, words)}</div>
          ${it.d ? `<div class="ds">${mark(it.d, words)}</div>` : ""}
          <div class="mt">${it.custom ? `Not in the list. ${kind === "bases" ? "Part of a name is fine, e.g. Mitts matches every pair of mitts." : ""}` : esc(it.m || "")}</div></div>
        <span class="side">${have.has(it.n) ? "added" : ""}</span>
      </div>`).join("") || `<div class="empty-state"><b>Nothing here yet</b>${all.length ? "Try another word." : "The item database is still being downloaded."}</div>`;
  };
  const toggle = i => {
    const it = shown[i]; if (!it) return;
    const k = list.indexOf(it.n);
    k >= 0 ? list.splice(k, 1) : list.push(it.n);
    if (it.custom) q.value = "";
    changed(); render();
  };
  const setHi = i => { hi = i; $$(".pal-item", box).forEach((d, j) => d.classList.toggle("hi", j === hi)); };
  q.oninput = () => { hi = 0; render(); box.scrollTop = 0; };
  q.onkeydown = e => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); setHi(Math.max(0, Math.min(shown.length - 1, hi + (e.key === "ArrowDown" ? 1 : -1))));
      $$(".pal-item", box)[hi]?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") { e.preventDefault(); toggle(hi); }
  };
  box.onclick = e => { const d = e.target.closest(".pal-item"); if (d) toggle(+d.dataset.i); };
  box.onmousemove = e => { const d = e.target.closest(".pal-item"); if (d && +d.dataset.i !== hi) setHi(+d.dataset.i); };
  render(); showModal("#m-palette"); box.scrollTop = 0;
  loadGameData().then(() => { if (openModal === $("#m-palette")) render(); });
  setTimeout(() => q.focus(), 60);
}
$("#btn-add-base").onclick = () => palette("bases");
$("#btn-add-mod").onclick = () => palette("mods");

/* new rule */
function openPresets() {
  if (!S.filters.length) return openSetup();
  $("#preset-grid").innerHTML = S.presets.map((p, i) => {
    const r = p.rule, tags = [...r.classes.slice(0, 3), ...(r.classes.length > 3 ? [`+${r.classes.length - 3}`] : []), ...r.extra];
    return `<div class="preset" data-i="${i}" style="--accent:${accent(r)}"><h3><i></i>${esc(r.name)}</h3><p>${esc(p.desc)}</p>
      ${tags.length ? `<div class="tags">${tags.map(t => `<span>${esc(t)}</span>`).join("")}</div>` : ""}</div>`;
  }).join("");
  $$(".preset").forEach(c => c.onclick = () => {
    const i = +c.dataset.i, r = clone(S.presets[i].rule);
    if (i === 0) r.name = "New rule";
    S.rules.push(r); S.sel = S.rules.length - 1; closeModal(); changed();
    toast(r.classes.length || r.quality ? `“${r.name}” added. Adjust it if you like, then save.` : `“${r.name}” added. Now add some bases, mods or classes.`, "ok");
    if (i === 0) setTimeout(() => $("#f-name").select(), 80);
  });
  showModal("#m-presets");
}
$("#btn-new").onclick = $("#btn-first").onclick = openPresets;

/* ------------------------------------------------------------------ actions */
async function save(force = false) {
  $("#btn-apply").disabled = true;
  const res = await call("save", S.rules, S.mtime, force, S.target);
  if (!res) return markDirty();
  if (res.conflict) {
    if (await confirmBox("Rules were changed elsewhere", "Your rules file was changed outside this window. Save this version and overwrite those changes?", "Overwrite")) return save(true);
    return markDirty();
  }
  load(res);
  (res.warnings || []).forEach(w => app.log(w, "warn"));
  const where = S.target === ALL ? plural(nsShared(), "NeverSink filter") : shortName(S.target);
  app.log(`Saved and applied to ${where}.`, "ok", true);
  const act = S.filters.find(f => f.name === S.active);
  const inGame = S.target === ALL ? act?.ns && !act.own : S.target === S.active;
  if (inGame) toast("Applied. Reload the filter in game: Options → Game → Item Filter.", "ok", 6000);
  else toast(`Applied to ${where}. Make sure this filter is selected in game (Options → Game → Item Filter) and reload it. Last time the game used ${S.active ? shortName(S.active) : "no filter"}.`, "warn", 9000);
  if (res.warnings?.length) toast(res.warnings[0], "warn", 8000);
}
$("#btn-apply").onclick = () => save();
$("#btn-revert").onclick = () => { S.rules = JSON.parse(S.savedRules); S.sel = Math.max(0, Math.min(S.sel, S.rules.length - 1)); renderAll(); };

async function installNeverSink() {
  const b = $("#btn-update"); if (b.classList.contains("spin")) return false;
  if (S.version && !await confirmBox("Update the NeverSink filters?", "All NeverSink filter files are replaced by the newest version and your rules are put back. "
    + "Changes you made by hand in those files are lost, but a backup is made first.", "Update")) return false;
  b.classList.add("spin"); $("span", b).textContent = "Downloading…";
  const d = await call("install_neversink");
  b.classList.remove("spin");
  if (d) { load(d, !isDirty()); toast(`NeverSink ${d.tag} is installed`, "ok", 5000); }
  renderVersion();
  return !!d;
}
$("#btn-update").onclick = installNeverSink;

$("#btn-backups").onclick = async () => {
  const list = await call("backups"); if (!list) return;
  $("#backup-list").innerHTML = list.map(b => `
    <div class="backup"><div class="ic">${ICON.box}</div>
      <div><div class="t">${b.date} <span>at ${b.time}</span></div><div class="l">${esc(b.label)} · ${plural(b.files, "filter")}</div></div>
      <button class="btn gold sm" data-n="${esc(b.name)}">Restore</button></div>`).join("")
    || `<div class="empty-state"><b>No backups yet</b>The first one is made when you save.</div>`;
  $$("#backup-list [data-n]").forEach(btn => btn.onclick = async () => {
    if (!await confirmBox("Restore this backup?", "Your filter files go back to this backup. The current files are backed up first. Your rules in this app stay as they are.", "Restore")) return;
    const d = await call("restore", btn.dataset.n);
    if (d) { load(d, false); app.log("Backup restored: " + btn.dataset.n, "ok", true); toast("Backup restored. Reload the filter in game.", "ok"); }
  });
  showModal("#m-backups");
};
function renderLog() {
  $("#log-list").innerHTML = S.logs.slice().reverse().map(l => `<div class="log-row ${l.kind}"><time>${l.t}</time><span>${esc(l.msg)}</span></div>`).join("");
}
$("#btn-log").onclick = () => { renderLog(); $("#log-badge").classList.remove("on"); showModal("#m-log"); };
$("#btn-folder").onclick = () => call("open_folder");
$("#btn-github").onclick = () => call("open_link", "app");

/* ------------------------------------------------------------------ toasts, log, keys */
function toast(msg, kind = "info", ms = 3800) {
  const t = document.createElement("div");
  t.className = "toast " + kind;
  t.innerHTML = `<span class="ti">${{ ok: ICON.check, warn: ICON.warn, error: ICON.x, info: ICON.info }[kind]}</span><span>${esc(msg)}</span>`;
  $("#toasts").appendChild(t);
  setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 260); }, ms);
}
window.app = {
  log(msg, kind = "info", quiet = false) {
    S.logs.push({ t: new Date().toLocaleTimeString("en-GB"), msg, kind });
    if (!quiet && (kind === "warn" || kind === "error")) $("#log-badge").classList.add("on");
    if (openModal === $("#m-log")) renderLog();
  },
};
document.addEventListener("keydown", e => {
  if (e.key === "Escape") { closeFilterMenu(); if ($("#tour").classList.contains("open")) endTour(); else if (openModal) { e.preventDefault(); dismiss(); } }
  if (e.ctrlKey && e.key.toLowerCase() === "s") { e.preventDefault(); if (isDirty() && !openModal) save(); }
});
