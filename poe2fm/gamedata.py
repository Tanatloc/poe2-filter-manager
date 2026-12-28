"""Bases and affixes from the PoE2 game data (RePoE), downloaded on first use and kept as compact JSON files."""
import json
import re
import time

from . import core

SOURCE = "https://repoe-fork.github.io/poe2/"
FILE = "gamedata.json"
FORMAT = 1
MAX_AGE = 14 * 24 * 3600

EQUIPMENT = {
    "Body Armour", "Helmet", "Gloves", "Boots", "TowerShield", "Targe", "CrestShield", "Buckler", "Focus", "Quiver",
    "One Hand Mace", "Two Hand Mace", "One Hand Sword", "Two Hand Sword", "One Hand Axe", "Two Hand Axe", "Spear",
    "Flail", "Claw", "Dagger", "Warstaff", "Bow", "Crossbow", "Wand", "Staff", "Sceptre", "Talisman", "TrapTool",
    "Amulet", "Ring", "Belt", "Jewel", "LifeFlask", "ManaFlask", "UtilityFlask"}
RANGED = {"Bow", "Crossbow", "TrapTool"}
DEFENCES = (("armour", "ar"), ("evasion", "ev"), ("energy_shield", "es"), ("ward", "ward"))


def clean_text(t):
    """'[ItemRarity|Rarity of Items] found' -> 'Rarity of Items found'"""
    return re.sub(r"\[([^|\]]*\|)?([^\]]*)\]", r"\2", t or "").replace("\n", " / ")


def base_entry(v, cls, mods, items):
    p, req, tags = v.get("properties") or {}, v.get("requirements"), v.get("tags") or []
    e = {"n": v["name"], "c": cls, "lvl": req["level"] if req else v.get("drop_level") or 0}
    if req:
        e["req"] = True
        e.update({k[:3]: req[k] for k in ("strength", "dexterity", "intelligence") if req.get(k)})
    # attribute type: from the armour tag (low level armour has no requirements yet), otherwise from the requirements
    arm = next((t for t in tags if re.fullmatch(r"(str|dex|int)(_(str|dex|int))*_armour", t)), None)
    e["attr"] = [a for a in ("str", "dex", "int") if (a in arm.split("_") if arm else a in e)]
    for src, dst in DEFENCES:
        if p.get(src):
            e[dst] = p[src]["max"]
    if p.get("block"):
        e["block"] = p["block"]
    if p.get("movement_speed"):
        e["ms"] = p["movement_speed"] / 100
    if p.get("attack_time"):
        lo, hi, aps = p.get("physical_damage_min") or 0, p.get("physical_damage_max") or 0, 1000 / p["attack_time"]
        e.update(aps=round(aps, 2), crit=(p.get("critical_strike_chance") or 0) / 100)
        if hi:
            e.update(dmin=lo, dmax=hi, dps=round((lo + hi) / 2 * aps, 1))
        if p.get("range") and v["item_class"] not in RANGED:
            e["range"] = p["range"] / 10
    for src, dst in (("life_per_use", "rec"), ("mana_per_use", "rec"), ("charges_max", "chmax"),
                     ("charges_per_use", "chuse")):
        if p.get(src):
            e[dst] = p[src]
    if p.get("duration"):
        e["dur"] = p["duration"] / 10
    imp = [clean_text((mods.get(i) or {}).get("text")) for i in v.get("implicits") or []]
    imp += ["Skill: " + items[s]["name"] for s in v.get("skills_granted") or [] if s in items]
    e["imp"] = [i for i in imp if i]
    if "runeforged" in tags:
        e["rune"] = True
    dds = (v.get("visual_identity") or {}).get("dds_file") or ""
    if dds.endswith(".dds"):
        e["img"] = SOURCE + dds[:-4] + ".webp"
    return e


def build_bases(items, mods, classes):
    out, seen = [], set()
    for v in items.values():
        tags = v.get("tags") or []
        if (v["item_class"] not in EQUIPMENT or v.get("release_state") != "released" or not v.get("name")
                or v["name"].startswith("[") or "demigods" in tags or "not_for_sale" in tags):
            continue
        e = base_entry(v, classes[v["item_class"]]["name"], mods, items)
        if "armour" in tags and not e["imp"] and not any(d in e for _, d in DEFENCES):
            continue  # placeholder without stats
        key = json.dumps({k: x for k, x in e.items() if k != "img"}, sort_keys=True)
        if key not in seen:
            seen.add(key)
            out.append(e)
    return out


def build_mods(mods):
    agg = {}
    for v in mods.values():
        if v.get("domain") != "item" or v.get("generation_type") not in ("prefix", "suffix") or not v.get("name"):
            continue
        tags = [w["tag"] for w in v.get("spawn_weights", []) if w.get("weight", 0) > 0 and w["tag"] != "default"]
        if not tags:
            continue
        e = agg.setdefault(v["name"], {"n": v["name"], "kind": set(), "texts": [], "lvls": set(), "tags": set()})
        e["kind"].add(v["generation_type"])
        text = clean_text(v.get("text"))
        if text and text not in e["texts"]:
            e["texts"].append(text)
        e["lvls"].add(v.get("required_level") or 0)
        e["tags"].update(tags)
    out = []
    for e in agg.values():
        lo, hi = min(e["lvls"]), max(e["lvls"])
        out.append({"n": e["n"], "d": " · ".join(e["texts"][:3]) + (" …" if len(e["texts"]) > 3 else ""),
                    "m": f"{'/'.join(sorted(e['kind']))} · lvl {lo if lo == hi else f'{lo}–{hi}'} · "
                         + ", ".join(t.replace("_", " ") for t in sorted(e["tags"])[:5])})
    return sorted(out, key=lambda e: e["n"].lower())


def load():
    d = core.read_json(FILE, {})
    return d if d.get("format") == FORMAT else {}


def is_stale(d):
    return not d or time.time() - d.get("time", 0) > MAX_AGE


def refresh():
    items, mods, classes = (json.loads(core.fetch(SOURCE + f, 120))
                            for f in ("base_items.min.json", "mods.min.json", "item_classes.min.json"))
    bases, affixes = build_bases(items, mods, classes), build_mods(mods)
    if not bases or not affixes:
        raise core.FilterError("The game data source returned no items.")
    d = {"format": FORMAT, "time": time.time(), "bases": bases, "mods": affixes}
    core.write_json(FILE, d, indent=None)
    return d
