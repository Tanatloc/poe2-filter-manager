<div align="center">

<img src="docs/icon.png" width="112" alt="">

# PoE2 Filter Manager

**Make the drops you care about stand out in Path of Exile 2, without editing a loot filter by hand.**

[**Download for Windows**](https://github.com/Tanatloc/poe2-filter-manager/releases/latest) · [Quick start](#quick-start) · [FAQ](#faq) · [Report a problem](https://github.com/Tanatloc/poe2-filter-manager/issues)

Free · public source code · no account · no ads

<img src="docs/main.png" width="900" alt="The main window with a list of rules, conditions, a live preview and bases">

</div>

## What it does

You already use a loot filter such as NeverSink's, but you also want *your* bases, *your* mods and *your* crafting items to jump off the screen. PoE2 Filter Manager adds your own rules on top of the filter you have. Update the filter after a patch and your rules are put back automatically.

- **Works with any filter.** Pick the `.filter` file you want to edit. NeverSink can be installed and updated with one click.
- **Rules without syntax.** Choose classes, bases, mods, rarity and quality. Show items, or hide them.
- **14 ready-made starting points**, from fast boots to +skill levels.
- **Item database.** Every base with stats, requirements and implicits, sortable and searchable.
- **Your own look.** Label colours and opacity, font size, light beam, minimap icon and sound, with a live preview. Save looks as styles.
- **Safe.** Your rules go in one marked block and the rest of the file is left alone. Every change is backed up first, and mistakes that would break the filter are caught before saving.

<table>
<tr>
<td width="50%"><img src="docs/look.png" alt="Style editor"><br><b>Customize the drop</b>: colours, beam, minimap icon and sound</td>
<td width="50%"><img src="docs/database.png" alt="Item database"><br><b>Item database</b>: all bases, sorted from low to high level</td>
</tr>
<tr>
<td><img src="docs/presets.png" alt="Ready-made rules"><br><b>Ready-made rules</b> to start from</td>
<td><img src="docs/tour.png" alt="Tutorial"><br><b>Short tutorial</b> the first time you start</td>
</tr>
</table>

## Quick start

1. Download `PoE2FilterManager.exe` from the [latest release](https://github.com/Tanatloc/poe2-filter-manager/releases/latest) and start it. There is nothing to install.
2. The app looks for your Path of Exile 2 folder and asks which filter you want to edit. No filter yet? It can install NeverSink's for you.
3. Follow the short tour, click **New**, choose a starting point and adjust it.
4. Click **Save & apply**.
5. In game, go to **Options → Game → Item Filter**, select your filter and click the reload button next to it. Do this again after every change.

> [!NOTE]
> Windows may show a blue "Windows protected your PC" screen, because the app is not signed with a paid certificate. Click **More info → Run anyway**. If you would rather not, you can check the SHA-256 on the release page or [run it from source](#run-from-source).

**Requirements:** Windows 10 or 11, and the PC version of Path of Exile 2. The app uses Microsoft Edge WebView2, which is part of Windows 11 and most Windows 10 PCs. If it is missing, the app shows you where to get it.

## Good to know

- **The top rule wins.** If an item matches several rules, the first one decides how it looks. Use the arrows to reorder.
- **All conditions must match.** A rule for *Rare* + *Boots* + *Hellion's* only matches rare boots that have that mod.
- **Mods need identified items.** The game does not tell a filter which mods an unidentified item has.
- **Bases match part of the name.** `Vaal Mitts` also matches `Runeforged Vaal Mitts`.
- **Shared or separate rules.** With *All NeverSink filters* every strictness gets the same rules. Choose a single filter to give it its own.

<details>
<summary><b>Extra conditions you can type</b></summary>

Separate them with `;`, for example `ItemLevel >= 82; Corrupted False`.

| Condition | Example |
| --- | --- |
| Item level | `ItemLevel >= 82` |
| Area level | `AreaLevel < 65` |
| Quality | `Quality >= 15` |
| Sockets | `Sockets >= 2` |
| Stack size | `StackSize >= 5` |
| Waystone tier | `WaystoneTier >= 15` |
| Unidentified tier | `UnidentifiedItemTier >= 4` |
| Corrupted / mirrored | `Corrupted True`, `Mirrored False` |
| Base defences | `BaseArmour > 200`, `BaseEvasion > 200`, `BaseEnergyShield > 80` |

See the [official list](https://www.pathofexile.com/item-filter/about) for what they mean.

</details>

## FAQ

**I saved, but nothing changed in game.**
Click the reload button next to the filter in *Options → Game → Item Filter*, and check that the selected filter is the one you are editing. If the game went back to another filter, select yours again and close the game normally once, so it can remember your choice. The app can only show the filter the game last saved, not a choice you made just now.

**Can I edit a filter that I follow on the Path of Exile website?**
No, the game manages those itself. Download the filter as a file, for example from [FilterBlade](https://www.filterblade.xyz/?game=Poe2), and put it in your Path of Exile 2 folder. It then shows up in the app.

**Is this allowed by the game?**
The app only writes loot filter files, a feature the game officially supports. It does not read game memory, automate anything or touch the game itself.

**How do I add my own sound?**
Open *Customize → Sound → Add your own*. The sound is copied to your Path of Exile 2 folder, where the game looks for it.

**How do I undo everything?**
Turn off your rules and save. That removes the block from your filter, which is then exactly as it was. Under *Backups* you can also go back to an earlier version.

**Where are my rules stored?**
In `%APPDATA%\PoE2FilterManager\rules.json`. Copy that file to move them to another PC. Backups are in `FilterManager-backups` in your Path of Exile 2 folder.

**How do I uninstall it?**
Delete the exe and the folder `%APPDATA%\PoE2FilterManager`.

## Privacy

No accounts, no tracking, no analytics. The app only goes online to download public data: NeverSink's filter and version numbers from GitHub, and item data and icons from [RePoE](https://github.com/repoe-fork/repoe). Your rules never leave your PC.

## Run from source

Needs Python 3.10 or newer on Windows.

```powershell
git clone https://github.com/Tanatloc/poe2-filter-manager
cd poe2-filter-manager
pip install -r requirements.txt
python -m poe2fm
```

`python -m unittest discover -s tests` runs the tests and `.\build.ps1` builds the exe.

| Path | What is in it |
| --- | --- |
| `poe2fm/core.py` | rules, looks and safely writing them into filters |
| `poe2fm/gamedata.py` | downloads and compacts bases and affixes |
| `poe2fm/app.py` | the window, and the functions the interface can call |
| `poe2fm/web/` | the interface in plain HTML, CSS and JavaScript |

## Credits

- [NeverSink](https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2) for the filter most of us use. Please [support their work](https://www.patreon.com/Neversink).
- [RePoE](https://github.com/repoe-fork/repoe) for making the game data accessible.
- [pywebview](https://pywebview.flowrl.com/) and the [Cinzel](https://github.com/NDISCOVER/Cinzel) typeface.

## License

Free for everyone, but not for making money. The source code is public under the [PolyForm Noncommercial License 1.0.0](LICENSE):

- **Allowed:** use it, read the code, change it and share it or your own version, for any noncommercial purpose.
- **Not allowed:** sell it or use it commercially, and that includes modified versions.
- **When you share it:** include the license and its copyright notice.

This is a summary, the [license text](LICENSE) is what counts. Third-party components keep their own licenses, see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

This is an unofficial fan project. It is not affiliated with or endorsed by Grinding Gear Games or NeverSink. Path of Exile is a trademark of Grinding Gear Games, and item names, item data and item artwork belong to them.
