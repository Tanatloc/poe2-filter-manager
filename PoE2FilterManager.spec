# PyInstaller build definition, used by build.ps1
import re
from pathlib import Path

from PyInstaller.utils.win32.versioninfo import (FixedFileInfo, StringFileInfo, StringStruct, StringTable, VarFileInfo,
                                                 VarStruct, VSVersionInfo)

version = re.search(r'__version__ = "([^"]+)"', Path("poe2fm/__init__.py").read_text()).group(1)
numbers = tuple(int(n) for n in version.split(".")) + (0,)
info = VSVersionInfo(
    ffi=FixedFileInfo(filevers=numbers, prodvers=numbers),
    kids=[StringFileInfo([StringTable("040904B0", [
        StringStruct("FileDescription", "PoE2 Filter Manager"), StringStruct("ProductName", "PoE2 Filter Manager"),
        StringStruct("FileVersion", version), StringStruct("ProductVersion", version),
        StringStruct("OriginalFilename", "PoE2FilterManager.exe"),
        StringStruct("LegalCopyright", "Copyright 2026 Tanatloc. PolyForm Noncommercial 1.0.0")])]), VarFileInfo([VarStruct("Translation", [1033, 1200])])])

a = Analysis(["run.py"], datas=[("poe2fm/web", "poe2fm/web"), ("LICENSE", "."), ("THIRD_PARTY_NOTICES.md", ".")],
             excludes=["tkinter", "PIL", "numpy", "unittest", "pytest"])
exe = EXE(PYZ(a.pure), a.scripts, a.binaries, a.datas, name="PoE2FilterManager", icon="assets/icon.ico",
          console=False, upx=False, version=info)
