import copy
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from poe2fm import core, gamedata  # noqa: E402

NS = core.NEVERSINK_PREFIX
NEVERSINK = ("#====\n# NeverSink's filter\n#====\n# VERSION:  1.2.3\n\n#====\n# [[0100]] Gold\n#====\n"
             "Show\n\tBaseType \"Vaal Mitts\"\n\tClass \"Gloves\"\n")


class CoreTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.dir = root / "Path of Exile 2"
        self.dir.mkdir()
        os.environ["POE2FM_DATA"] = str(root / "data")
        core.save_config(poe_dir=str(self.dir))
        core.forget_names()
        for n in ("0-SOFT", "1-REGULAR"):
            self.put(f"{NS}{n}.filter", NEVERSINK.encode())

    def tearDown(self):
        self.tmp.cleanup()

    def put(self, name, raw):
        (self.dir / name).write_bytes(raw)
        return self.dir / name

    def data(self, **kw):
        return {**core.load_rules(), **kw}

    def test_apply_is_idempotent_and_reversible(self):
        data = self.data(rules=[core.new_rule("A", bases=["Vaal Mitts"])])
        self.assertEqual(len(core.apply(data)), 2)
        text = (self.dir / f"{NS}0-SOFT.filter").read_text("utf-8")
        self.assertLess(text.index("# VERSION"), text.index(core.BEGIN))
        self.assertLess(text.index(core.END), text.index("# [[0100]] Gold"))
        self.assertEqual(core.apply(data), [])
        data["rules"][0]["enabled"] = False
        core.apply(data)
        self.assertEqual((self.dir / f"{NS}0-SOFT.filter").read_bytes(), NEVERSINK.encode())

    def test_other_filters_are_untouched_until_chosen(self):
        raw = b"\xef\xbb\xbf# mine\r\nShow\r\n\tClass \"Rings\"\r\n"
        f = self.put("Mine.filter", raw)
        rules = [core.new_rule("A", bases=["X"])]
        core.apply(self.data(rules=rules))
        self.assertEqual(f.read_bytes(), raw)
        core.apply(self.data(filters={"Mine.filter": rules}))
        self.assertTrue(f.read_bytes().startswith(b"\xef\xbb\xbf# >>>"))
        self.assertTrue(f.read_bytes().endswith(raw[3:]))
        core.apply(self.data(filters={"Mine.filter": []}))
        self.assertEqual(f.read_bytes(), raw)

    def test_encodings_survive(self):
        rules = [core.new_rule("A", bases=["X"])]
        for i, raw in enumerate(("# caf\u00e9\n".encode("latin-1"), "# caf\u00e9\n".encode("utf-16"))):
            f = self.put(f"E{i}.filter", raw)
            core.apply(self.data(filters={f.name: rules}))
            self.assertIn("caf\u00e9", core.read_filter(f)[0])
            core.apply(self.data(filters={f.name: []}))
            self.assertEqual(core.read_filter(f)[0], "# caf\u00e9\n")

    def test_block_of_an_older_version_is_replaced(self):
        old = "# >>> CUSTOM RULES (PoE2 Filter Manager) - old text >>>\nShow\n" + core.END + "\n\n"
        self.assertEqual(core.strip_block("top\n" + old + "rest\n"), "top\nrest\n")

    def test_rendering(self):
        r = core.new_rule('Bad\nname', "Orange", ["Rings"], ['Vaal "Mitts'], ["of War"], True, "Rare", ["ItemLevel >= 82"])
        r["look"].update(size=99, beamTemp=True, soundFile="ding.mp3", volume=120)
        out = core.render_rule(r).split("\n\t")
        self.assertEqual(out[:8], ["Show # Custom: Bad name", "Identified True", "Rarity Rare", 'Class == "Rings"',
                                   'BaseType "Vaal Mitts"', 'HasExplicitMod >=1 "of War"', "Quality > 0", "ItemLevel >= 82"])
        self.assertIn("SetFontSize 45", out)
        self.assertIn('CustomAlertSoundOptional "ding.mp3" 120', out)
        self.assertIn("PlayEffect Orange Temp", out)
        self.assertIn("MinimapIcon 0 Orange Star", out)
        r["action"] = "Hide"
        self.assertTrue(core.render_rule(r).startswith("Hide #"))
        self.assertNotIn("SetFontSize", core.render_rule(r))

    def test_every_look_and_preset_is_valid(self):
        for k in core.LOOKS.values():
            self.assertTrue(18 <= k["size"] <= 45 and (k["beam"] is None or k["beam"] in core.COLORS))
            if k["icon"]:
                self.assertIn(f"MinimapIcon {k['icon']['size']} {k['icon']['color']} {k['icon']['shape']}", core.render_look(k))
        self.assertEqual(core.problems([p["rule"] for p in core.PRESETS]), [])

    def test_conditions(self):
        def ok(x):
            return not core.problems([{**core.new_rule(), "extra": [x]}])
        for good in ("ItemLevel >= 82", "Corrupted True", "Sockets >= 2", 'BaseType "Vaal Mitts" "Gold Ring"', "Rarity >= Rare",
                     "Quality > 0", 'HasExplicitMod >=2 "of War" "of Battle"'):
            self.assertTrue(ok(good), good)
        for bad in ("ItemLvl >= 82", "ItemLevel", "Show", "ItemLevel >= 82\nHide", 'BaseType "Vaal', "a" * 5000 + "!", "SetFontSize 20"):
            self.assertFalse(ok(bad), bad[:20])

    def test_a_bad_condition_changes_nothing(self):
        before = (self.dir / f"{NS}0-SOFT.filter").read_bytes()
        with self.assertRaises(core.FilterError):
            core.apply(self.data(rules=[core.new_rule("A", extra=["Nonsense 1"])]))
        self.assertEqual((self.dir / f"{NS}0-SOFT.filter").read_bytes(), before)

    def test_backup_and_restore(self):
        original = (self.dir / f"{NS}0-SOFT.filter").read_bytes()
        core.apply(self.data(rules=[core.new_rule("A", bases=["X"])]))
        b = core.list_backups()
        self.assertEqual(b[0]["files"], 2)
        core.restore(b[0]["name"])
        self.assertEqual((self.dir / f"{NS}0-SOFT.filter").read_bytes(), original)
        with self.assertRaises(core.FilterError):
            core.restore("..")

    def test_damaged_settings_are_kept_aside(self):
        core.rules_file().write_text("{oops", "utf-8")
        self.assertEqual(core.load_rules()["rules"], [])
        self.assertTrue((core.data_dir() / "rules.broken.json").exists())

    def test_targets_and_names(self):
        self.assertEqual(core.target_of(self.data()), core.ALL)
        self.assertEqual(core.neversink_version(), "1.2.3")
        self.assertEqual(core.filter_names()["Class"], {"Gloves"})
        for f in self.dir.glob("*.filter"):
            f.unlink()
        name = core.create_blank_filter()
        self.assertEqual(core.target_of(self.data()), name)
        self.assertNotEqual(core.create_blank_filter(), name)

    def test_warnings_use_partial_matches(self):
        r = [core.new_rule("A", bases=["Mitts", "Val Mitts"])]
        w = core.warnings(r, {"Vaal Mitts"})
        self.assertEqual(len(w), 1)
        self.assertIn("did you mean Vaal Mitts", w[0])

    def test_looks_are_copied(self):
        a = core.new_rule()
        before = copy.deepcopy(core.LOOKS)
        a["look"]["text"][0] = 1
        self.assertEqual(core.LOOKS, before)

    def test_game_data_text(self):
        self.assertEqual(gamedata.clean_text("(6-15)% increased [ItemRarity|Rarity of Items] found"),
                         "(6-15)% increased Rarity of Items found")


if __name__ == "__main__":
    unittest.main()
