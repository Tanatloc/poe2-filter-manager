"""Filter logic: settings, rules, looks, and safely writing them into .filter files.

Rules live in rules.json in the user's app data folder, never only in the filter itself. When they are applied they
are written as one marked block into the filter, so the rest of the filter is left alone and the block can be
replaced or removed cleanly at any time.
"""
import copy
import ctypes
import io
import json
import os
import re
import shutil
import urllib.request
import zipfile
from datetime import datetime
from pathlib import Path

from . import __version__

APP_REPO = "Tanatloc/poe2-filter-manager"
NEVERSINK_REPO = "NeverSinkDev/NeverSink-Filter-for-PoE2"
NEVERSINK_PREFIX = "NeverSink's filter 2 - "
NEVERSINK_GLOB = NEVERSINK_PREFIX + "*.filter"
GAME_INI = "poe2_production_Config.ini"
USER_AGENT = {"User-Agent": f"poe2-filter-manager/{__version__}"}

ALL = "*"  # target name for "all NeverSink filters" (shared rules)
KEEP_BACKUPS = 15

BEGIN = "# >>> CUSTOM RULES (PoE2 Filter Manager) - managed by the app, do not edit by hand >>>"
END = "# <<< END CUSTOM RULES (PoE2 Filter Manager) <<<"
SEP = "#" + "=" * 111
BLOCK_RE = re.compile(r"# >>> CUSTOM RULES \(PoE2 Filter Manager\)[^\n]*\n.*?"
                      r"# <<< END CUSTOM RULES \(PoE2 Filter Manager\)[^\n]*(?:\n+|\Z)", re.S)

# ---------------------------------------------------------------- filter syntax (pathofexile.com/item-filter/about)
COLORS = ["Red", "Orange", "Yellow", "Green", "Cyan", "Blue", "Purple", "Pink", "White", "Grey", "Brown"]
SHAPES = ["Circle", "Diamond", "Hexagon", "Square", "Star", "Triangle", "Cross", "Moon", "Raindrop", "Kite",
          "Pentagon", "UpsideDownHouse"]
RARITIES = ["Normal", "Magic", "Rare", "Unique"]
SOUND_TYPES = (".mp3", ".wav", ".ogg")
CONDITIONS = {
    "AlwaysShow", "AnyEnchantment", "AreaLevel", "BaseArmour", "BaseEnergyShield", "BaseEvasion", "BaseWard",
    "BaseType", "Class", "Corrupted", "CorruptedMods", "DropLevel", "FracturedItem", "GemLevel", "HasEnchantment",
    "HasExplicitMod", "HasImplicitMod", "HasVaalUniqueMod", "Height", "Identified", "IsVaalUnique", "ItemLevel",
    "Mirrored", "Quality", "Rarity", "Sockets", "StackSize", "TwiceCorrupted", "UnidentifiedItemTier",
    "WaystoneTier", "Width"}
_VALUE = r'(?:"[^"\r\n]+"|[\w.\']+)'
CONDITION_RE = re.compile(rf"([A-Za-z]+)(?:\s*(?:==|!=|<=|>=|=|!|<|>)\s*)?(?:{_VALUE})?(?:\s+{_VALUE})*")

CLASSES = ["Amulets", "Augment", "Belts", "Body Armours", "Boots", "Bows", "Bucklers", "Charms", "Crest Shields",
           "Crossbows", "Daggers", "Expedition Logbook", "Fishing Rods", "Foci", "Gloves", "Helmets", "Jewels",
           "Life Flasks", "Mana Flasks", "Map Fragments", "Omen", "One Hand Maces", "One Hand Swords",
           "Pinnacle Keys", "Quarterstaves", "Quest Items", "Quivers", "Rings", "Sceptres", "Skill Gems", "Spears",
           "Stackable Currency", "Staves", "Support Gems", "Tablet", "Talismans", "Targes", "Tower Shields", "Traps",
           "Two Hand Maces", "Two Hand Swords", "Vault Keys", "Wands", "Waystones", "Wombgifts"]


def look(text, border, bg, size=43, beam=None, icon=None, sound=0, volume=300, temp=False):
    """How an item is displayed. Colours are [r, g, b, a]; icon is (size, colour, shape), size 0 is the largest."""
    return {"text": list(text), "border": list(border), "bg": list(bg), "size": size, "beam": beam, "beamTemp": temp,
            "icon": dict(zip(("size", "color", "shape"), icon)) if icon else None,
            "sound": sound, "soundFile": "", "volume": volume}


W, K = (255, 255, 255, 255), (0, 0, 0, 255)
LOOKS = {
    "Purple": look(W, (255, 0, 255, 255), (120, 0, 160, 240), 45, "Purple", (1, "Purple", "Diamond")),
    "Orange": look(K, (255, 140, 0, 255), (255, 190, 0, 250), 45, "Orange", (0, "Orange", "Star"), 1),
    "Cyan": look(W, (0, 255, 255, 255), (0, 90, 110, 230), 42, "Cyan", (1, "Cyan", "Circle")),
    "Red": look(W, (255, 0, 0, 255), (170, 0, 0, 245), 45, "Red", (0, "Red", "Star"), 2),
    "Green": look(K, (0, 120, 0, 255), (80, 230, 80, 245), 43, "Green", (1, "Green", "Triangle")),
    "Blue": look(W, (80, 160, 255, 255), (20, 60, 170, 240), 43, "Blue", (1, "Blue", "Hexagon")),
    "Jackpot": look((255, 0, 0, 255), (255, 0, 0, 255), W, 45, "Red", (0, "Red", "Star"), 6),
    "Gold": look((255, 214, 110, 255), (255, 200, 80, 255), (48, 32, 6, 250), 45, "Yellow", (0, "Yellow", "Kite"), 3),
    "Pink": look(K, (255, 255, 255, 255), (255, 130, 200, 245), 43, "Pink", (1, "Pink", "Pentagon")),
    "Frost": look((20, 40, 70, 255), (120, 200, 255, 255), (215, 240, 255, 245), 43, "White", (1, "White", "Raindrop")),
    "Outline": look((240, 225, 190, 255), (240, 225, 190, 255), (0, 0, 0, 170), 40, None, (2, "White", "Circle")),
    "Subtle": look((170, 170, 170, 230), (90, 90, 90, 200), (20, 20, 20, 180), 32),
}


def new_rule(name="New rule", style="Green", classes=(), bases=(), mods=(), quality=False,
             rarity="Normal Magic Rare", extra=()):
    return {"name": name, "enabled": True, "action": "Show", "classes": list(classes), "bases": list(bases),
            "mods": list(mods), "quality": quality, "rarity": rarity, "extra": list(extra),
            "look": copy.deepcopy(LOOKS[style])}


def preset(desc, *args, **kw):
    return {"desc": desc, "rule": new_rule(*args, **kw)}


JEWELLERY_ARMOUR = ["Body Armours", "Helmets", "Gloves", "Boots", "Belts", "Amulets", "Rings",
                    "Bucklers", "Crest Shields", "Targes", "Tower Shields"]
PRESETS = [
    preset("Start from scratch and choose your own bases, mods and classes.", "Empty rule"),
    preset("Pick the exact bases you want to see. Works on unidentified items too.", "My bases", "Purple"),
    preset("Only lights up at item level 82 or higher. Add the bases you craft on.", "Crafting bases, ilvl 82+",
           "Gold", extra=["ItemLevel >= 82"]),
    preset("+Level of all Melee Skills on melee weapons and amulets.", "Melee skill levels", "Orange",
           ["One Hand Maces", "Two Hand Maces", "Quarterstaves", "Spears", "One Hand Swords", "Two Hand Swords",
            "Talismans", "Amulets"], mods=["of Combat", "of Dueling", "of Conflict", "of Battle", "of War"]),
    preset("+Level of all Spell Skills on wands, staves, foci and amulets.", "Spell skill levels", "Blue",
           ["Wands", "Staves", "Foci", "Amulets"],
           mods=["Mage's", "Enchanter's", "Evoker's", "Sorceror's", "of the Mage", "of the Enchanter",
                 "of the Sorcerer"]),
    preset("High tiers of +Fire, Cold, Lightning or Chaos Spell Skills on wands and staves.",
           "Elemental & chaos spell levels", "Blue", ["Wands", "Staves"],
           mods=["Blazing", "Immolating", "Infernal", "Frostbitten", "Glacial", "Winter's", "Electric", "Storming",
                 "Thunderous", "Cataclysmic", "Annihilating", "Apocalyptic"]),
    preset("+Level of all Projectile Skills on bows, crossbows, spears, quivers and amulets.",
           "Projectile skill levels", "Green", ["Bows", "Crossbows", "Spears", "Quivers", "Amulets"],
           mods=["of the Archer", "of the Fletcher", "of the Sharpshooter", "of the Marksman", "of the Sniper"]),
    preset("+Level of all Minion Skills on sceptres, helmets and amulets.", "Minion skill levels", "Green",
           ["Sceptres", "Helmets", "Amulets"],
           mods=["Taskmaster's", "Despot's", "Overseer's", "Slavedriver's", "of the Taskmaster", "of the Despot",
                 "of the Overseer"]),
    preset("Boots with 30% (Cheetah's) or 35% (Hellion's) movement speed.", "Fast boots", "Red", ["Boots"],
           mods=["Cheetah's", "Hellion's"]),
    preset("Body armours and amulets with a high Spirit roll.", "High Spirit", "Purple", ["Body Armours", "Amulets"],
           mods=["Countess'", "Duchess'", "Princess'", "Queen's"]),
    preset("Armour, shields and jewellery with a high maximum Life roll.", "High Life", "Red", JEWELLERY_ARMOUR,
           mods=["Rotund", "Virile", "Athlete's", "Fecund", "Vigorous", "Rapturous", "Prime"]),
    preset("Makes every rare ring, amulet and belt stand out, also unidentified.", "Rare jewellery", "Cyan",
           ["Rings", "Amulets", "Belts"], rarity="Rare"),
    preset("All magic and rare jewels.", "Jewels", "Pink", ["Jewels"], rarity="Magic Rare"),
    preset("Every normal, magic or rare item that has quality.", "Items with quality", "Cyan", quality=True),
]


class FilterError(Exception):
    """A problem that is explained to the user as is."""


# ---------------------------------------------------------------- app data and settings
def data_dir():
    d = Path(os.environ.get("POE2FM_DATA") or Path(os.environ["APPDATA"]) / "PoE2FilterManager")
    d.mkdir(parents=True, exist_ok=True)
    return d


def write_atomic(path, data):
    """Never leaves a half-written file behind if something goes wrong while saving."""
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)


def read_json(name, default):
    path = data_dir() / name
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default
    except ValueError:
        shutil.copy2(path, path.with_suffix(".broken.json"))  # keep it, so nothing is lost
        return default


def write_json(name, obj, indent=2):
    write_atomic(data_dir() / name, json.dumps(obj, indent=indent, ensure_ascii=False).encode("utf-8"))


def load_config():
    return read_json("config.json", {})


def save_config(**changes):
    cfg = {**load_config(), **changes}
    write_json("config.json", cfg)
    return cfg


def rules_file():
    return data_dir() / "rules.json"


def load_rules():
    data = read_json("rules.json", {})
    data.setdefault("rules", [])
    data.setdefault("filters", {})
    data.setdefault("looks", {})
    data.setdefault("target", ALL)
    return data


def save_rules(data):
    write_json("rules.json", data)


# ---------------------------------------------------------------- the Path of Exile 2 folder
def documents_dir():
    """The real Documents folder, also when it was moved to another drive or OneDrive."""
    class GUID(ctypes.Structure):
        _fields_ = [("a", ctypes.c_ulong), ("b", ctypes.c_ushort), ("c", ctypes.c_ushort), ("d", ctypes.c_ubyte * 8)]

    guid = GUID(0xFDD39AD0, 0x238F, 0x46AF, (ctypes.c_ubyte * 8)(0xAD, 0xB4, 0x6C, 0x85, 0x48, 0x03, 0x69, 0xC7))
    out = ctypes.c_wchar_p()
    if ctypes.windll.shell32.SHGetKnownFolderPath(ctypes.byref(guid), 0, None, ctypes.byref(out)) == 0:
        path = Path(out.value)
        ctypes.windll.ole32.CoTaskMemFree(out)
        return path
    return Path.home() / "Documents"


def looks_like_poe2(path):
    path = Path(path)
    return path.is_dir() and ((path / GAME_INI).exists() or any(path.glob("*.filter"))
                              or path.name.lower() == "path of exile 2")


def detect_poe_dir():
    roots = [documents_dir(), Path.home() / "Documents"]
    roots += [Path(os.environ[v]) / "Documents" for v in ("OneDrive", "OneDriveConsumer") if os.environ.get(v)]
    found = [d for d in (r / "My Games" / "Path of Exile 2" for r in roots) if d.is_dir()]
    found.sort(key=lambda d: not (d / GAME_INI).exists())  # the folder the game really uses comes first
    return found[0] if found else None


def poe_dir():
    saved = load_config().get("poe_dir")
    if saved and Path(saved).is_dir():
        return Path(saved)
    return detect_poe_dir()


def require_poe_dir():
    d = poe_dir()
    if d is None:
        raise FilterError("The Path of Exile 2 folder was not found. Choose it under Setup.")
    return d


def all_filters():
    d = poe_dir()
    return sorted(d.glob("*.filter"), key=lambda f: f.name.lower()) if d else []


def is_neversink(name):
    return name.startswith(NEVERSINK_PREFIX) and name.lower().endswith(".filter")


def active_filter_name():
    d = poe_dir()
    try:
        for line in (d / GAME_INI).read_text(encoding="utf-8", errors="ignore").splitlines():
            if line.startswith("item_filter="):
                return line.split("=", 1)[1].strip()
    except (OSError, TypeError):
        pass
    return ""


def neversink_version():
    """Version of the installed NeverSink filters, or '' when they are not installed."""
    for f in all_filters():
        if is_neversink(f.name):
            m = re.search(r"^# VERSION:\s*(\S+)", read_filter(f)[0][:3000], re.M)
            if m:
                return m.group(1)
    return ""


def create_blank_filter(name="My Filter"):
    """A minimal filter: everything keeps the default game look, except what the user's rules change."""
    d = require_poe_dir()
    path, n = d / f"{name}.filter", 2
    while path.exists():
        path, n = d / f"{name} {n}.filter", n + 1
    write_atomic(path, b"# Created with PoE2 Filter Manager\n# Items that match none of your rules keep the default "
                       b"game look.\n")
    return path.name


# ---------------------------------------------------------------- which rules belong to which filter
def rules_for(data, name):
    """The rules that apply to a filter; None means this filter is never touched."""
    if name == ALL:
        return data["rules"]
    if name in data["filters"]:
        return data["filters"][name]
    return data["rules"] if is_neversink(name) else None


def set_rules(data, name, rules):
    if name == ALL:
        data["rules"] = rules
    else:
        data["filters"][name] = rules


def target_of(data):
    names = [f.name for f in all_filters()]
    if data["target"] in names:
        return data["target"]
    if any(is_neversink(n) for n in names):
        return ALL
    return names[0] if names else ALL


def managed_files(data):
    return [f for f in all_filters() if rules_for(data, f.name) is not None]


# ---------------------------------------------------------------- reading names from the installed filters
_names = None


def forget_names():
    global _names
    _names = None


def filter_names():
    """Base, class and mod names used in the installed filters."""
    global _names
    if _names is None:
        _names = {"BaseType": set(), "Class": set(), "HasExplicitMod": set()}
        for f in all_filters():
            for line in BLOCK_RE.sub("", read_filter(f)[0]).splitlines():
                words = line.strip().lstrip("#").split(None, 1)
                if len(words) == 2 and words[0] in _names:
                    _names[words[0]].update(n for n in re.findall(r'"([^"]+)"', words[1]) if len(n) > 1)
    return _names


# ---------------------------------------------------------------- turning rules into filter text
def is_empty(r):
    return not (r.get("bases") or r.get("mods") or r.get("quality") or r.get("classes") or r.get("extra"))


def is_live(r):
    return r.get("enabled", True) and not is_empty(r)


def quoted(items):
    return " ".join('"%s"' % re.sub(r'["\r\n]', "", i) for i in items)


def clamp(v, lo, hi):
    return max(lo, min(hi, int(v)))


def rgba(c):
    return " ".join(str(clamp(v, 0, 255)) for v in c)


def render_look(k):
    lines = [f"SetFontSize {clamp(k['size'], 18, 45)}", f"SetTextColor {rgba(k['text'])}",
             f"SetBorderColor {rgba(k['border'])}", f"SetBackgroundColor {rgba(k['bg'])}"]
    volume = clamp(k.get("volume", 300), 0, 300)
    if k.get("soundFile"):
        # "Optional": a missing sound file is skipped instead of breaking the whole filter
        lines.append(f"CustomAlertSoundOptional {quoted([k['soundFile']])} {volume}")
    elif k.get("sound"):
        lines.append(f"PlayAlertSound {clamp(k['sound'], 1, 16)} {volume}")
    if k.get("beam") in COLORS:
        lines.append(f"PlayEffect {k['beam']}" + (" Temp" if k.get("beamTemp") else ""))
    icon = k.get("icon")
    if icon and icon["color"] in COLORS and icon["shape"] in SHAPES:
        lines.append(f"MinimapIcon {clamp(icon['size'], 0, 2)} {icon['color']} {icon['shape']}")
    return lines


def render_rule(r):
    hide = r.get("action") == "Hide"
    lines = [("Hide" if hide else "Show") + " # Custom: " + re.sub(r"\s+", " ", r["name"])]
    if r.get("mods"):
        lines.append("Identified True")
    rarity = [x for x in RARITIES if x in (r.get("rarity") or "").split()]
    if rarity and len(rarity) < 4:
        lines.append("Rarity " + " ".join(rarity))
    if r.get("classes"):
        lines.append(f"Class == {quoted(r['classes'])}")
    if r.get("bases"):
        # partial match on purpose: also catches variants such as "Runeforged Vaal Mitts",
        # and the game does not reject the filter when a base is renamed in a patch
        lines.append(f"BaseType {quoted(r['bases'])}")
    if r.get("mods"):
        lines.append(f"HasExplicitMod >=1 {quoted(r['mods'])}")
    if r.get("quality"):
        lines.append("Quality > 0")
    lines += r.get("extra", [])
    if not hide:
        lines += render_look(r["look"])
    return "\n\t".join(lines)


def render_block(rules):
    parts = [BEGIN, SEP, "# [CUSTOM] Your own rules (PoE2 Filter Manager)", SEP, ""]
    for r in rules:
        if is_live(r):
            parts += [render_rule(r), ""]
    return "\n".join(parts + [SEP, END, ""])


def problems(rules):
    """Mistakes that would make the game reject the filter."""
    out = []
    for r in rules:
        for x in r.get("extra", []):
            m = None if re.search(r"[\r\n]", x) else CONDITION_RE.fullmatch(x)
            if not m or m.group(1) not in CONDITIONS or len(x.split()) < 2:
                out.append(f"“{r['name']}”: “{x}” is not a valid condition. Example: ItemLevel >= 82")
    return out


def warnings(rules, known_bases):
    """Base names nobody has heard of; probably a typo or renamed in a patch."""
    import difflib
    out = []
    if not known_bases:
        return out
    for r in rules:
        for b in r.get("bases", []):
            if not any(b in k for k in known_bases):
                near = difflib.get_close_matches(b, sorted(known_bases), n=2, cutoff=0.6)
                out.append(f"“{r['name']}”: unknown base “{b}”" + (f" (did you mean {' or '.join(near)}?)" if near else ""))
    return out


def read_filter(path):
    """(text, encoding). Filters found online can have a BOM, UTF-16 or ANSI characters."""
    raw = path.read_bytes()
    if raw[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return raw.decode("utf-16"), "utf-16"
    enc = "utf-8-sig" if raw[:3] == b"\xef\xbb\xbf" else "utf-8"
    try:
        return raw.decode(enc), enc
    except UnicodeDecodeError:
        return raw.decode("latin-1"), "latin-1"


def strip_block(text):
    return BLOCK_RE.sub("", text)


def insert_block(text, block):
    """The first matching rule wins in PoE2, so our block goes above everything else that does something."""
    text = strip_block(text)
    m = re.search(r"#=+\r?\n# \[\[0100\]\] Gold\r?\n#=", text)  # NeverSink: below the header and contents
    at = m.start() if m else 0
    return text[:at] + block + "\n" + text[at:]


# ---------------------------------------------------------------- actions
def backup_dir():
    return require_poe_dir() / "FilterManager-backups"


def backup(label, data=None):
    files = managed_files(data or load_rules())
    if not files:
        return None
    root = backup_dir()
    dest = root / f"{datetime.now():%Y%m%d-%H%M%S}-{label}"
    dest.mkdir(parents=True, exist_ok=True)
    for f in files:
        shutil.copy2(f, dest / f.name)
    for old in sorted(p for p in root.iterdir() if p.is_dir() and re.match(r"\d{8}-\d{6}-", p.name))[:-KEEP_BACKUPS]:
        shutil.rmtree(old, ignore_errors=True)
    return dest


def list_backups():
    out = []
    root = backup_dir()
    for b in sorted(root.iterdir(), reverse=True) if root.exists() else []:
        try:
            when = datetime.strptime(b.name[:15], "%Y%m%d-%H%M%S")
        except ValueError:
            continue
        out.append({"name": b.name, "date": f"{when.day} {when:%b %Y}", "time": f"{when:%H:%M}",
                    "label": b.name[16:].replace("-", " "), "files": len(list(b.glob("*.filter")))})
    return out


def restore(name):
    src = backup_dir() / name
    if name not in {b["name"] for b in list_backups()}:
        raise FilterError("That backup no longer exists.")
    backup("before-restore")
    for f in src.glob("*.filter"):
        shutil.copy2(f, require_poe_dir() / f.name)


def apply(data=None, make_backup=True):
    """Writes the rules into every managed filter. Returns the names of the files that changed."""
    data = data or load_rules()
    files = managed_files(data)
    for f in files:
        bad = problems(rules_for(data, f.name))
        if bad:
            raise FilterError(bad[0])
    todo = []
    for f in files:
        text, enc = read_filter(f)
        rules = rules_for(data, f.name)
        new = insert_block(text, render_block(rules)) if any(map(is_live, rules)) else strip_block(text)
        if new != text:
            try:
                todo.append((f, new.encode(enc)))
            except UnicodeEncodeError:
                todo.append((f, new.encode("utf-8")))
    if todo and make_backup:
        backup("before-save", data)
    for f, raw in todo:
        write_atomic(f, raw)
    return [f.name for f, _ in todo]


# ---------------------------------------------------------------- downloads
def fetch(url, timeout=60):
    with urllib.request.urlopen(urllib.request.Request(url, headers=USER_AGENT), timeout=timeout) as r:
        return r.read()


def latest_release(repo):
    info = json.loads(fetch(f"https://api.github.com/repos/{repo}/releases/latest", 20))
    return info["tag_name"], (info.get("published_at") or "")[:10], info["html_url"]


def install_neversink(log=print):
    """Installs or updates the NeverSink filters and puts the user's rules back. Returns the version."""
    dest = require_poe_dir()
    tag, date, _ = latest_release(NEVERSINK_REPO)
    log(f"Downloading NeverSink {tag} ({date})…")
    z = zipfile.ZipFile(io.BytesIO(fetch(f"https://github.com/{NEVERSINK_REPO}/archive/refs/tags/{tag}.zip", 120)))
    # only the standard filters in the root of the archive, not the (STYLE) folders
    files = {n.rsplit("/", 1)[1]: n for n in z.namelist() if n.count("/") == 1 and is_neversink(n.rsplit("/", 1)[1])}
    if not files:
        raise FilterError("The download did not contain any filters.")
    backup("before-update")
    for name, member in files.items():
        write_atomic(dest / name, z.read(member))
    forget_names()
    apply(make_backup=False)
    log(f"Installed {len(files)} NeverSink filters ({tag}) and put your rules back.")
    return tag
