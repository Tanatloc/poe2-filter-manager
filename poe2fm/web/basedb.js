"use strict";
/* base database: every base with its stats, sortable by column */
const DB = { all: null, cat: "Body Armours", sort: "lvl", dir: 1, attr: new Set() };
const DB_GROUPS = {
  Armour: ["Body Armours", "Helmets", "Gloves", "Boots"],
  Offhand: ["Tower Shields", "Targes", "Crest Shields", "Bucklers", "Foci", "Quivers"],
  Weapons: ["One Hand Maces", "Two Hand Maces", "One Hand Swords", "Two Hand Swords", "One Hand Axes", "Two Hand Axes", "Spears", "Flails",
    "Claws", "Daggers", "Quarterstaves", "Bows", "Crossbows", "Wands", "Staves", "Sceptres", "Talismans", "Traps"],
  Accessories: ["Amulets", "Rings", "Belts", "Jewels"],
  Flasks: ["Life Flasks", "Mana Flasks", "Charms"],
};
const DB_COLS = [
  ["str", "Str", "Required Strength"], ["dex", "Dex", "Required Dexterity"], ["int", "Int", "Required Intelligence"],
  ["ar", "Armour"], ["ev", "Evasion"], ["es", "ES", "Energy Shield"], ["ward", "Ward", "Runic Ward"],
  ["block", "Block", "", v => v + "%"], ["ms", "Speed", "Movement speed", v => v + "%"],
  ["dmax", "Damage", "Physical damage", (v, b) => `${b.dmin}–${v}`], ["aps", "APS", "Attacks per second", v => v.toFixed(2)],
  ["dps", "DPS", "Physical DPS without mods", v => v.toFixed(1)], ["crit", "Crit", "Critical hit chance", v => v + "%"],
  ["range", "Range", "Melee range in metres", v => v.toFixed(1)],
  ["rec", "Recovery", "Total recovery per use"], ["dur", "Duration", "", v => v + "s"],
  ["chmax", "Charges", "Maximum charges"], ["chuse", "Per use", "Charges per use"],
];

async function openBaseDb() {
  showModal("#m-basedb");
  const r = cur();
  $("#db-target").innerHTML = r ? `Click a row to add it to or remove it from “${esc(r.name)}”` : "Create a rule first to add bases";
  if (!DB.all) {
    $("#db-cats").innerHTML = ""; $("#db-count").textContent = "";
    $("#db-table").innerHTML = `<div class="empty-state"><b>Loading the item database…</b>The first time it is downloaded, this takes a few seconds.</div>`;
    await loadGameData();
    const d = await call("base_db");
    if (!d || !d.bases.length) {
      $("#db-table").innerHTML = `<div class="empty-state"><b>The item database is not available</b>Check your internet connection and open this window again.</div>`;
      return;
    }
    DB.all = d.bases;
  }
  renderDb();
  $("#db-q").focus();
}

function renderDb() {
  if (!DB.all) return;
  const words = $("#db-q").value.toLowerCase().split(/\s+/).filter(Boolean);
  const num = id => { const n = parseInt($(id).value, 10); return isNaN(n) ? null : n; };
  const min = num("#db-min"), max = num("#db-max"), rune = $("#db-rune").checked;
  const match = DB.all.filter(b => (rune || !b.rune) && (min === null || b.lvl >= min) && (max === null || b.lvl <= max)
    && (!DB.attr.size || (b.attr.length === DB.attr.size && b.attr.every(a => DB.attr.has(a))))
    && words.every(w => (b.n + " " + b.imp.join(" ")).toLowerCase().includes(w)));

  const counts = {};
  match.forEach(b => counts[b.c] = (counts[b.c] || 0) + 1);
  const exists = new Set(DB.all.map(b => b.c));
  const cat = (c, n) => `<div class="db-cat ${c === DB.cat ? "on" : ""} ${n ? "" : "none"}" data-c="${esc(c)}">${esc(c)}<span>${n || 0}</span></div>`;
  $("#db-cats").innerHTML = cat("All bases", match.length) + Object.entries(DB_GROUPS).map(([g, cs]) => {
    cs = cs.filter(c => exists.has(c));
    return cs.length ? `<div class="db-group">${g}</div>` + cs.map(c => cat(c, counts[c])).join("") : "";
  }).join("");

  const every = DB.cat === "All bases";
  const rows = every ? match : match.filter(b => b.c === DB.cat);
  const pool = every ? DB.all : DB.all.filter(b => b.c === DB.cat);
  const cols = DB_COLS.filter(([k]) => every ? ["str", "dex", "int", "ar", "ev", "es", "dps"].includes(k) : pool.some(b => b[k] !== undefined && (rune || !b.rune)));
  const lvlTip = pool.every(b => !b.req) ? "Drop level (the game data has no required level)" : "Required level; italic = drop level";
  if (!["n", "lvl", "c"].includes(DB.sort) && !cols.some(c => c[0] === DB.sort) || (DB.sort === "c" && !every)) { DB.sort = "lvl"; DB.dir = 1; }
  const k = DB.sort;
  rows.sort((a, b) => {
    const x = a[k], y = b[k];
    if (x === undefined || y === undefined) { if (x !== y) return x === undefined ? 1 : -1; }   // empty values always last
    else if (x !== y) return (typeof x === "string" ? x.localeCompare(y) : x - y) * DB.dir;
    return a.lvl - b.lvl || a.n.localeCompare(b.n);
  });
  $("#db-count").textContent = `${rows.length} base${rows.length === 1 ? "" : "s"}`;
  const have = new Set(cur()?.bases || []);
  const th = (key, label, tip = "", cls = "") => `<th data-k="${key}" title="${esc(tip)}" class="${cls} ${key === k ? "on" : ""}">${label}<i>${key === k ? (DB.dir > 0 ? "▲" : "▼") : ""}</i></th>`;
  const el = $("#db-table");
  if (!rows.length) { el.innerHTML = `<div class="empty-state"><b>Nothing found</b>Change your search or filters, or pick another category.</div>`; return; }
  el.innerHTML = `<table><thead><tr><th class="tk"></th>${th("n", "Base", "", "l")}${every ? th("c", "Class", "", "l") : ""}${th("lvl", "Level", lvlTip)}
    ${cols.map(([key, label, tip]) => th(key, label, tip)).join("")}<th class="l nosort">Implicit / skill</th></tr></thead><tbody>
    ${rows.map(b => `<tr data-n="${esc(b.n)}" class="${have.has(b.n) ? "added" : ""}">
      <td class="tk"><span class="tick">${ICON.check}</span></td>
      <td class="l"><div class="db-name"><span class="db-img">${b.img ? `<img loading="lazy" src="${esc(encodeURI(b.img))}" alt="">` : ""}</span>${esc(b.n)}</div></td>
      ${every ? `<td class="l dim">${esc(b.c)}</td>` : ""}
      <td class="lv">${b.req ? b.lvl : `<em title="Drop level">${b.lvl}</em>`}</td>
      ${cols.map(([key, , , f]) => b[key] === undefined ? `<td class="nil">–</td>` : `<td class="c-${key}">${f ? f(b[key], b) : b[key]}</td>`).join("")}
      <td class="l imp">${b.imp.map(i => `<div>${esc(i)}</div>`).join("")}</td></tr>`).join("")}</tbody></table>`;
  $$(".db-img img", el).forEach(i => i.onerror = () => i.remove());
}
const dbTop = () => { renderDb(); $("#db-table").scrollTop = 0; };
$("#btn-base-db").onclick = openBaseDb;
["#db-q", "#db-min", "#db-max"].forEach(s => $(s).addEventListener("input", dbTop));
$("#db-rune").addEventListener("change", dbTop);
$$("#db-attr button").forEach(b => b.onclick = () => {
  const a = b.dataset.a;
  DB.attr.has(a) ? DB.attr.delete(a) : DB.attr.add(a);
  b.classList.toggle("on", DB.attr.has(a)); dbTop();
});
$("#db-cats").onclick = e => { const c = e.target.closest("[data-c]"); if (c) { DB.cat = c.dataset.c; DB.sort = "lvl"; DB.dir = 1; dbTop(); } };
$("#db-table").onclick = e => {
  const h = e.target.closest("th[data-k]");
  if (h) { const k = h.dataset.k; DB.dir = k === DB.sort ? -DB.dir : 1; DB.sort = k; dbTop(); return; }
  const tr = e.target.closest("tr[data-n]"), r = cur();
  if (!tr) return;
  if (!r) { toast("Create a rule first to add bases", "warn"); return; }
  const list = r.bases ||= [], n = tr.dataset.n, i = list.indexOf(n);
  i >= 0 ? list.splice(i, 1) : list.push(n);
  $$("#db-table tr[data-n]").forEach(t => { if (t.dataset.n === n) t.classList.toggle("added", i < 0); });
  changed();
};
