/* appearance: live preview, styles and the style editor */
"use strict";
const HEX = { Purple: "#c060ff", Orange: "#ff9d2a", Cyan: "#35e4ff", Red: "#ff3b30", Green: "#4ce04c", Blue: "#4a8cff",
  Yellow: "#ffe040", White: "#ffffff", Brown: "#b07040", Grey: "#a0a0a0", Pink: "#ff70c0" };
const SAMPLE = { Amulets: "Jade Amulet", Boots: "Vaal Greaves", Wands: "Attuned Wand", Staves: "Reaping Staff", Rings: "Gold Ring", Jewels: "Ruby",
  Sceptres: "Omen Sceptre", Bows: "Warmonger Bow", Belts: "Plate Belt", "Body Armours": "Warlord Cuirass", "One Hand Maces": "Marauding Mace",
  Helmets: "Imperial Greathelm", Gloves: "Vaal Mitts", Quivers: "Primed Quiver", Crossbows: "Siege Crossbow", Spears: "Akoyan Spear" };
const css = c => `rgba(${c[0]},${c[1]},${c[2]},${(c[3] / 255).toFixed(3)})`;
const toHex = c => "#" + c.slice(0, 3).map(v => v.toString(16).padStart(2, "0")).join("");
const labelCss = k => `background:${css(k.bg)};color:${css(k.text)};border-color:${css(k.border)}`;

/* icon shapes in a 24 x 24 box */
const poly = (n, r = 9, rot = -90, inner = 0) => {
  const m = inner ? n * 2 : n;
  return "M" + Array.from({ length: m }, (_, i) => {
    const a = (rot + i * 360 / m) * Math.PI / 180, q = inner && i % 2 ? inner : r;
    return (12 + q * Math.cos(a)).toFixed(1) + " " + (12 + q * Math.sin(a)).toFixed(1);
  }).join("L") + "Z";
};
const SHAPE = {
  Circle: "M12 4a8 8 0 1 0 0 16 8 8 0 1 0 0-16Z", Diamond: poly(4, 9.5), Hexagon: poly(6, 9, 0), Square: "M5 5H19V19H5Z", Star: poly(5, 10, -90, 4.3),
  Triangle: "M12 4L20.500 19H3.500Z", Cross: "M9 3.500H15V9H20.500V15H15V20.500H9V15H3.500V9H9Z", Moon: "M15.500 3.500A9 9 0 1 0 20.500 15.500 7.500 7.500 0 0 1 15.500 3.500Z",
  Raindrop: "M12 2.500C15 7.500 18.500 11 18.500 14.500A6.500 6.500 0 0 1 5.500 14.500C5.500 11 9 7.500 12 2.500Z", Kite: "M12 2L18.500 9.500 12 22 5.500 9.500Z",
  Pentagon: poly(5, 9.5), UpsideDownHouse: "M5 4H19V13L12 20.500 5 13Z",
};
const shapeSvg = (shape, color) => `<svg class="shape" viewBox="0 0 24 24"><path d="${SHAPE[shape]}" fill="${color}" stroke="rgba(255,255,255,.85)" stroke-width="1"/></svg>`;

function sampleName(r) {
  let name = r.bases?.[0], c = r.classes?.[0];
  if (!name) name = SAMPLE[c] || (c ? c.replace(/s$/, "") : "Vaal Mitts");
  const m = r.mods?.[r.mods.length - 1];
  if (m) name = m.startsWith("of ") ? `${name} ${m}` : `${m} ${name}`;
  return r.quality ? "Superior " + name : name;
}
function renderScene(el, r) {
  const k = r.look, hidden = r.action === "Hide", big = el.classList.contains("big");
  const notes = [];
  if (hidden) notes.push("hidden in game");
  else {
    if (k.soundFile || k.sound) notes.push("♪ " + (k.soundFile || `sound ${k.sound}`));
    if (k.beam && k.beamTemp) notes.push("beam only while dropping");
  }
  if (r.mods?.length) notes.push("identified items only");
  if (r.enabled === false) notes.push("rule is off");
  el.classList.toggle("off", r.enabled === false || hidden);
  el.classList.toggle("nobeam", !k.beam);
  el.classList.toggle("temp", !!k.beamTemp);
  el.style.setProperty("--beam", HEX[k.beam] || "transparent");
  const scale = [1, .78, .6][k.icon?.size ?? 1];
  el.innerHTML = `<div class="scene-floor"></div><div class="beam"><div class="beam-glow"></div><div class="beam-core"></div></div><div class="pool"></div>
    <div class="drop" style="${labelCss(k)};font-size:${(k.size * (big ? .46 : .38)).toFixed(1)}px">${esc(sampleName(r))}</div>
    <div class="minimap"><div class="mm">${k.icon && !hidden ? `<span style="transform:scale(${scale})">${shapeSvg(k.icon.shape, HEX[k.icon.color])}</span>` : ""}</div><span>Minimap</span></div>
    <div class="scene-note">${notes.map(n => `<span>${esc(n)}</span>`).join("")}</div>`;
}
const styleName = k => Object.keys(S.looks).find(n => same(S.looks[n], k)) || Object.keys(S.myLooks).find(n => same(S.myLooks[n], k));

function renderSwatches(el) {
  const k = cur().look, on = styleName(k);
  const sw = (n, s, mine) => `<div class="sw ${n === on ? "on" : ""}" data-s="${esc(n)}" ${mine ? "data-mine" : ""} title="${esc(n)}" style="--beam:${HEX[s.beam] || "transparent"}">
    <i style="${labelCss(s)}">Aa</i><b></b>${mine ? `<button data-del title="Delete this style">${ICON.x}</button>` : ""}</div>`;
  el.innerHTML = Object.entries(S.looks).map(([n, s]) => sw(n, s)).join("") + Object.entries(S.myLooks).map(([n, s]) => sw(n, s, true)).join("");
}
function renderLook() {
  const r = cur(); if (!r) return;
  renderScene($("#scene"), r); renderSwatches($("#swatches"));
  $("#style-name").textContent = styleName(r.look) || "Custom";
  $("#card-look").classList.toggle("hidden-rule", r.action === "Hide");
  if (openModal === $("#m-look")) renderLookEditor();
}
["#swatches", "#lk-swatches"].forEach(id => $(id).onclick = async e => {
  const s = e.target.closest(".sw"); if (!s) return;
  const n = s.dataset.s, mine = "mine" in s.dataset;
  if (e.target.closest("[data-del]")) { const d = await call("save_look", n, null); if (d) { S.myLooks = d.saved; S.mtime = d.mtime; renderLook(); } return; }
  cur().look = clone((mine ? S.myLooks : S.looks)[n]); changed();
});

/* ---- style editor; every control changes the rule directly, the preview follows */
let lookBefore = null, sounds = [];
const player = new Audio();
async function openLook() {
  if (!cur()) return;
  lookBefore = clone(cur().look); $("#lk-name").value = "";
  showModal("#m-look"); renderLookEditor();
  $("#m-look").onclosed = () => player.pause();
  sounds = await call("sounds") || []; renderLookEditor();
}
function renderLookEditor() {
  const r = cur(), k = r.look;
  renderScene($("#lk-scene"), r); renderSwatches($("#lk-swatches"));
  for (const c of ["text", "border", "bg"]) {
    $(`[data-color=${c}]`).value = toHex(k[c]); $(`[data-alpha=${c}]`).value = k[c][3];
    $(`[data-alpha-out=${c}]`).textContent = Math.round(k[c][3] / 2.55) + "%";
  }
  $("#lk-size").value = k.size; $("#lk-size-out").textContent = k.size;
  const dots = (el, on) => $(el).innerHTML = `<button class="none ${on ? "" : "on"}" data-c="">None</button>`
    + S.colors.map(c => `<button class="${c === on ? "on" : ""}" data-c="${c}" title="${c}" style="--c:${HEX[c]}"></button>`).join("");
  dots("#lk-beam", k.beam); dots("#lk-icolor", k.icon?.color);
  $("#lk-temp").checked = !!k.beamTemp; $("#lk-temp").closest("label").classList.toggle("dim", !k.beam);
  $("#lk-iconopts").classList.toggle("dim", !k.icon);
  $("#lk-shape").innerHTML = S.shapes.map(s => `<button class="${k.icon?.shape === s ? "on" : ""}" data-shape="${s}" title="${s.replace(/([a-z])([A-Z])/g, "$1 $2")}">${shapeSvg(s, HEX[k.icon?.color] || "#777")}</button>`).join("");
  $$("#lk-isize button").forEach(b => b.classList.toggle("on", k.icon && +b.dataset.z === k.icon.size));
  const files = k.soundFile && !sounds.includes(k.soundFile) ? [k.soundFile, ...sounds] : sounds;
  $("#lk-sound").innerHTML = `<option value="0">No sound</option><optgroup label="Game sounds">${Array.from({ length: 16 }, (_, i) => `<option value="${i + 1}">Game sound ${i + 1}</option>`).join("")}</optgroup>`
    + (files.length ? `<optgroup label="Your sounds">${files.map(f => `<option value="f:${esc(f)}">${esc(f)}</option>`).join("")}</optgroup>` : "");
  $("#lk-sound").value = k.soundFile ? "f:" + k.soundFile : String(k.sound || 0);
  $("#lk-play").disabled = !k.soundFile;
  $("#lk-volume").value = k.volume; $("#lk-volume-out").textContent = Math.round(k.volume / 3) + "%";
  $("#lk-soundnote").textContent = k.soundFile ? "This file has to stay in your Path of Exile 2 folder." : k.sound ? "Game sounds can only be heard in game." : "";
}
const edit = fn => { fn(cur().look); changed(); };
$("#btn-look").onclick = openLook;
$("#scene").onclick = openLook;
$$("[data-color]").forEach(i => i.oninput = () => edit(k => { k[i.dataset.color].splice(0, 3, ...[1, 3, 5].map(p => parseInt(i.value.substr(p, 2), 16))); }));
$$("[data-alpha]").forEach(i => i.oninput = () => edit(k => { k[i.dataset.alpha][3] = +i.value; }));
$("#lk-size").oninput = e => edit(k => { k.size = +e.target.value; });
$("#lk-volume").oninput = e => edit(k => { k.volume = +e.target.value; });
$("#lk-temp").onchange = e => edit(k => { k.beamTemp = e.target.checked; });
$("#lk-beam").onclick = e => { const b = e.target.closest("button"); if (b) edit(k => { k.beam = b.dataset.c || null; }); };
$("#lk-icolor").onclick = e => { const b = e.target.closest("button"); if (b) edit(k => { k.icon = b.dataset.c ? { size: 1, shape: "Circle", ...k.icon, color: b.dataset.c } : null; }); };
$("#lk-shape").onclick = e => { const b = e.target.closest("button"); if (b) edit(k => { k.icon = { size: 1, color: k.beam || "White", ...k.icon, shape: b.dataset.shape }; }); };
$("#lk-isize").onclick = e => { const b = e.target.closest("button"); if (b) edit(k => { k.icon = { color: k.beam || "White", shape: "Circle", ...k.icon, size: +b.dataset.z }; }); };
$("#lk-sound").onchange = e => edit(k => { const v = e.target.value; k.soundFile = v.startsWith("f:") ? v.slice(2) : ""; k.sound = k.soundFile ? 0 : +v; });
$("#lk-play").onclick = async () => {
  const d = await call("sound_data", cur().look.soundFile); if (!d) return;
  player.src = d.url; player.volume = Math.min(1, cur().look.volume / 300);
  player.play().catch(() => toast("This sound file cannot be played.", "error"));
};
$("#lk-addsound").onclick = async () => {
  const d = await call("add_sound"); if (!d || d.cancelled) return;
  sounds = d.sounds; edit(k => { k.soundFile = d.name; k.sound = 0; });
};
$("#lk-save").onclick = async () => {
  const n = $("#lk-name").value.trim();
  if (S.looks[n]) return toast("That name is used by a built-in style, pick another one.", "warn");
  const d = await call("save_look", n, cur().look); if (!d) return;
  S.myLooks = d.saved; S.mtime = d.mtime; $("#lk-name").value = ""; renderLook();
  toast(`Style “${n}” saved. You can use it in every rule.`, "ok");
};
$("#lk-name").onkeydown = e => { if (e.key === "Enter") $("#lk-save").click(); };
$("#lk-undo").onclick = () => { cur().look = clone(lookBefore); changed(); };
