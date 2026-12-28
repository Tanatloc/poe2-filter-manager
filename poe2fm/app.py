"""The window (pywebview / Edge WebView2) and the functions the interface in web/ can call."""
import base64
import ctypes
import functools
import json
import os
import re
import shutil
import socket
import sys
import threading
import webbrowser
from pathlib import Path

import bottle
import webview

from . import __version__, core, gamedata

TITLE = "PoE2 Filter Manager"
WEB = Path(__file__).resolve().parent / "web"
MUTEX = "PoE2FilterManager.SingleInstance"
WEBVIEW2_URL = "https://developer.microsoft.com/microsoft-edge/webview2/"

_static_file = bottle.static_file


def _static_no_store(*a, **kw):
    """Never cache the interface, otherwise WebView2 can keep showing the old one after an app update."""
    res = _static_file(*a, **kw)
    res.set_header("Cache-Control", "no-store")
    return res


bottle.static_file = _static_no_store


def exposed(fn):
    """Errors are sent to the interface as {"error": text} instead of disappearing."""
    @functools.wraps(fn)
    def wrapper(*a, **kw):
        try:
            return fn(*a, **kw)
        except core.FilterError as e:
            return {"error": str(e)}
        except PermissionError as e:
            return {"error": f"Windows denied access to {e.filename or 'a file'}. Is it read-only or open elsewhere?"}
        except OSError as e:
            return {"error": f"{e.__class__.__name__}: {e}"}
        except Exception as e:  # noqa: BLE001 - the interface has to show something
            return {"error": f"Unexpected error: {e.__class__.__name__}: {e}"}
    return wrapper


class Api:
    # attributes are private on purpose: pywebview exposes everything that is public
    def __init__(self):
        self._window = None
        self._dirty = False
        self._game = gamedata.load()
        self._busy = threading.Lock()

    # ---------------------------------------------------------------- helpers
    def _js(self, code):
        if self._window:
            self._window.evaluate_js(code)

    def _log(self, msg, kind="info"):
        self._js(f"app.log({json.dumps(msg)}, {json.dumps(kind)})")

    def _mtime(self):
        f = core.rules_file()
        return f.stat().st_mtime if f.exists() else 0

    def _known_bases(self):
        return core.filter_names()["BaseType"] | {b["n"] for b in self._game.get("bases", [])}

    def _filters(self, data):
        act = core.active_filter_name()
        d = core.poe_dir()
        return {
            "target": core.target_of(data), "active": act, "version": core.neversink_version(),
            "activeOk": bool(act) and core.rules_for(data, act) is not None, "folder": str(d) if d else "",
            "filters": [{"name": f.name, "ns": core.is_neversink(f.name), "own": f.name in data["filters"]}
                        for f in core.all_filters()],
        }

    def _state(self):
        data = core.load_rules()
        rules = core.rules_for(data, core.target_of(data)) or []
        return {**self._filters(data), "rules": rules, "shared": data["rules"], "saved": data["looks"],
                "mtime": self._mtime(), "warnings": core.warnings(rules, self._known_bases())}

    def _names(self):
        names = core.filter_names()
        mods = self._game.get("mods", [])
        have = {m["n"] for m in mods}
        extra = [{"n": n, "d": "", "m": "used by your filter"} for n in names["HasExplicitMod"] if n not in have]
        return {"bases": sorted(self._known_bases(), key=str.lower), "classes": self._classes(),
                "mods": sorted(mods + extra, key=lambda m: m["n"].lower())}

    def _classes(self):
        return sorted(set(core.CLASSES) | core.filter_names()["Class"])

    # ---------------------------------------------------------------- starting up
    @exposed
    def init(self):
        cfg = core.load_config()
        return {**self._state(), **self._names(), "looks": core.LOOKS, "presets": core.PRESETS,
                "colors": core.COLORS, "shapes": core.SHAPES, "app": __version__,
                "setupDone": bool(cfg.get("setup_done")), "tourDone": bool(cfg.get("tour_done"))}

    @exposed
    def reload(self):
        return {**self._state(), **self._names()}

    @exposed
    def load_game_data(self, force=False):
        """Downloads bases and affixes when they are missing or older than two weeks."""
        with self._busy:
            if not force and not gamedata.is_stale(self._game):
                return {"changed": False}
            try:
                self._game = gamedata.refresh()
            except Exception as e:  # noqa: BLE001 - offline is fine as long as there is older data
                return {"error": f"Could not download the item database: {e}", "have": bool(self._game)}
            return {"changed": True, **self._names()}

    @exposed
    def base_db(self):
        """All bases with stats, without weapon types that exist in the data but not in the game yet."""
        classes = set(self._classes())
        return {"bases": [b for b in self._game.get("bases", []) if b["c"] in classes]}

    @exposed
    def check_updates(self):
        out = {}
        for key, repo in (("neversink", core.NEVERSINK_REPO), ("app", core.APP_REPO)):
            try:
                tag, date, url = core.latest_release(repo)
                out[key] = {"tag": tag.lstrip("v") if key == "app" else tag, "date": date, "url": url}
            except Exception:  # noqa: BLE001 - offline or no release: simply no update notice
                pass
        return out

    # ---------------------------------------------------------------- setup
    @exposed
    def choose_folder(self):
        start = core.poe_dir() or core.documents_dir()
        picked = self._window.create_file_dialog(webview.FileDialog.FOLDER, directory=str(start))
        if not picked:
            return {"cancelled": True}
        folder = picked if isinstance(picked, str) else picked[0]
        if not core.looks_like_poe2(folder):
            raise core.FilterError("That does not look like the Path of Exile 2 folder. It normally is "
                                   "Documents\\My Games\\Path of Exile 2.")
        core.save_config(poe_dir=folder)
        core.forget_names()
        return self.reload()

    @exposed
    def finish(self, what):
        if what in ("setup_done", "tour_done"):
            core.save_config(**{what: True})
        return True

    @exposed
    def install_neversink(self):
        with self._busy:
            tag = core.install_neversink(log=self._log)
        return {"tag": tag, **self.reload()}

    @exposed
    def create_filter(self):
        name = core.create_blank_filter()
        data = core.load_rules()
        data["target"], data["filters"][name] = name, []
        core.save_rules(data)
        return self.reload()

    # ---------------------------------------------------------------- filters and rules
    @exposed
    def filters(self):
        return self._filters(core.load_rules())

    @exposed
    def set_target(self, name):
        """Chooses which filter is edited; does not change any filter file yet."""
        if name != core.ALL and name not in {f.name for f in core.all_filters()}:
            raise core.FilterError("This filter is no longer in the folder.")
        data = core.load_rules()
        data["target"] = name
        core.save_rules(data)
        return self._state()

    @exposed
    def drop_own_rules(self, name):
        """NeverSink filters follow the shared rules again, other filters become clean."""
        data = core.load_rules()
        if name in data["filters"]:
            data["filters"][name] = data["rules"] if core.is_neversink(name) else []
            core.apply(data)
            del data["filters"][name]
            core.save_rules(data)
        return self._state()

    @exposed
    def save(self, rules, mtime, force=False, target=core.ALL):
        if not force and abs(self._mtime() - (mtime or 0)) > 1e-6:
            return {"conflict": True}
        names = {f.name for f in core.all_filters()}
        if not names:
            raise core.FilterError("There is no loot filter in your Path of Exile 2 folder yet. Open Setup to add one.")
        if target != core.ALL and target not in names:
            raise core.FilterError(f"{target} is no longer in the folder.")
        bad = core.problems(rules)
        if bad:
            raise core.FilterError(bad[0])
        data = core.load_rules()
        core.set_rules(data, target, rules)
        data["target"] = target
        core.save_rules(data)
        changed = core.apply(data)
        return {**self._state(), "changed": changed}

    @exposed
    def save_look(self, name, look):
        """Saves (or with look=None removes) one of the user's own styles."""
        data = core.load_rules()
        name = re.sub(r"\s+", " ", name).strip()[:30]
        if not name:
            raise core.FilterError("Give your style a name first.")
        if look is None:
            data["looks"].pop(name, None)
        else:
            data["looks"][name] = look
        core.save_rules(data)
        return {"saved": data["looks"], "mtime": self._mtime()}

    # ---------------------------------------------------------------- sounds
    @exposed
    def sounds(self):
        d = core.require_poe_dir()
        return sorted((f.name for f in d.iterdir() if f.suffix.lower() in core.SOUND_TYPES), key=str.lower)

    @exposed
    def add_sound(self):
        """Lets the user pick a sound and copies it next to the filters, where the game looks for it."""
        types = "Sound files (" + ";".join("*" + t for t in core.SOUND_TYPES) + ")"
        picked = self._window.create_file_dialog(webview.FileDialog.OPEN, file_types=(types,))
        if not picked:
            return {"cancelled": True}
        src = Path(picked if isinstance(picked, str) else picked[0])
        if src.suffix.lower() not in core.SOUND_TYPES:
            raise core.FilterError("Choose an mp3, wav or ogg file.")
        dest = core.require_poe_dir() / src.name
        if not dest.exists():
            shutil.copy2(src, dest)
        elif not os.path.samefile(src, dest) and src.read_bytes() != dest.read_bytes():
            raise core.FilterError(f"There already is a different sound called {src.name}. Rename yours first.")
        return {"name": dest.name, "sounds": self.sounds()}

    @exposed
    def sound_data(self, name):
        if name not in self.sounds():
            raise core.FilterError(f"{name} is not in your Path of Exile 2 folder.")
        f = core.require_poe_dir() / name
        kind = {".mp3": "mpeg", ".wav": "wav", ".ogg": "ogg"}[f.suffix.lower()]
        return {"url": f"data:audio/{kind};base64," + base64.b64encode(f.read_bytes()).decode()}

    # ---------------------------------------------------------------- backups and links
    @exposed
    def backups(self):
        return core.list_backups()

    @exposed
    def restore(self, name):
        core.restore(name)
        core.forget_names()
        return self.reload()

    @exposed
    def open_folder(self):
        os.startfile(core.require_poe_dir())

    @exposed
    def open_link(self, which):
        links = {"app": f"https://github.com/{core.APP_REPO}", "neversink": f"https://github.com/{core.NEVERSINK_REPO}",
                 "releases": f"https://github.com/{core.APP_REPO}/releases/latest",
                 "filterblade": "https://www.filterblade.xyz/?game=Poe2"}
        webbrowser.open(links[which])

    def set_dirty(self, dirty):
        self._dirty = bool(dirty)


# -------------------------------------------------------------------- window
def message(text, flags=0x40, hwnd=0):
    return ctypes.windll.user32.MessageBoxW(hwnd, text, TITLE, flags)


def dark_titlebar(window):
    try:
        hwnd = window.native.Handle.ToInt32()
        # dark mode, caption colour, text colour, border colour (BGR)
        for attr, value in ((20, 1), (35, 0x0008090B), (36, 0x0098C8E0), (34, 0x00203040)):
            v = ctypes.c_int(value)
            ctypes.windll.dwmapi.DwmSetWindowAttribute(hwnd, attr, ctypes.byref(v), 4)
    except Exception:  # noqa: BLE001 - only cosmetic, older Windows versions do not support it
        pass


def has_webview2():
    try:
        from webview.platforms import winforms
        return winforms._is_chromium()
    except Exception:  # noqa: BLE001 - unknown pywebview version: just try
        return True


def already_running():
    """Two windows would overwrite each other's rules, so a second start brings the first one forward."""
    k = ctypes.WinDLL("kernel32", use_last_error=True)
    already_running.handle = k.CreateMutexW(None, False, MUTEX)
    if ctypes.get_last_error() != 183:  # ERROR_ALREADY_EXISTS
        return False
    u = ctypes.windll.user32
    u.FindWindowW.restype = ctypes.c_void_p
    hwnd = ctypes.c_void_p(u.FindWindowW(None, TITLE))
    if hwnd:
        if u.IsIconic(hwnd):
            u.ShowWindow(hwnd, 9)
        u.SetForegroundWindow(hwnd)
    return True


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def run(on_ready=None, **window_options):
    if not has_webview2():
        if message("This app needs the Microsoft Edge WebView2 Runtime, which is missing on this PC.\n\n"
                   "Open the free Microsoft download page?", 0x34) == 6:
            webbrowser.open(WEBVIEW2_URL)
        return
    api = Api()
    height = min(900, ctypes.windll.user32.GetSystemMetrics(1) - 80)
    win = webview.create_window(TITLE, str(WEB / "index.html"), js_api=api, width=1400, height=height,
                                min_size=(1180, 640), background_color="#0b0a09", **window_options)
    api._window = win
    win.events.shown += lambda: dark_titlebar(win)

    def closing():
        if not api._dirty:
            return True
        return message("You have changes that are not saved yet.\n\nClose anyway?", 0x34,
                       win.native.Handle.ToInt32()) == 6

    win.events.closing += closing
    if on_ready:
        win.events.loaded += lambda: on_ready(win, api)
    webview.start(gui="edgechromium", private_mode=False, http_port=free_port(),
                  storage_path=str(core.data_dir() / "webview"))


def main():
    if sys.platform != "win32":
        sys.exit("PoE2 Filter Manager only runs on Windows.")
    if not already_running():
        run()
