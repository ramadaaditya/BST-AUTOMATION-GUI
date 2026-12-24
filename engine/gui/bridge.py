#!/usr/bin/env python3
"""JSON bridge antara GUI dan adb. Usage: bridge.py status|packages|apk|install ..."""
import json, os, re, shutil, subprocess, sys, tempfile, zipfile
from pathlib import Path

MANAGERS = {"com.topjohnwu.magisk": "Magisk", "io.github.vvb2060.magisk": "Magisk Alpha",
            "io.github.huskydg.magisk": "Kitsune Mask", "io.github.x0eg0.magisk": "Kitsune Mask",
            "me.weishu.kernelsu": "KernelSU", "com.rifsxd.ksunext": "KernelSU Next",
            "me.bmax.apatch": "APatch"}

def run(*cmd):
    return subprocess.run(cmd, capture_output=True, text=True, errors="replace", timeout=600)

def adb(serial, *args):
    return run("adb", "-s", serial, *args)

def packages(serial):
    out = adb(serial, "shell", "pm", "list", "packages", "--user", "current").stdout
    return sorted(l[8:].strip() for l in out.splitlines() if l.startswith("package:"))

def status():
    env = Path(os.environ.get("BST_ENV", ""))
    res = {"adb": bool(shutil.which("adb")), "env": (env / "venv/bin/frida").exists(), "devices": []}
    if not res["adb"]:
        return res
    for line in run("adb", "devices").stdout.splitlines()[1:]:
        parts = line.split()
        if len(parts) < 2:
            continue
        d = {"serial": parts[0], "state": parts[1], "model": parts[0], "android": "?", "managers": [], "mt": False}
        if parts[1] == "device":
            prop = lambda k: adb(parts[0], "shell", "getprop", k).stdout.strip()
            pkgs = packages(parts[0])
            d.update(model=prop("ro.product.model"), android=prop("ro.build.version.release"), mt="bin.mt.plus" in pkgs,
                     managers=[{"package": p, "name": n} for p, n in MANAGERS.items() if p in pkgs])
        res["devices"].append(d)
    return res

def aapt2():
    hits = [p for p in Path(os.environ["BST_ENV"], "venv").rglob("aapt2") if p.is_file()
            and (sys.platform != "darwin" or "linux" not in str(p))]
    if not hits:
        raise RuntimeError("aapt2 tidak ditemukan. Jalankan Setup environment.")
    return str(hits[0])

def split_files(path, tmp):
    if not path.lower().endswith(".apks"):
        return [path]
    with zipfile.ZipFile(path) as z:
        z.extractall(tmp)
    files = [str(p) for p in Path(tmp).rglob("*.apk")]
    if any("toc.pb" == p.name for p in Path(tmp).rglob("*")):
        raise RuntimeError("APKS dari bundletool belum didukung; gunakan APKS hasil ekstraksi device.")
    return files

def apk_info(path):
    with tempfile.TemporaryDirectory() as tmp:
        for f in sorted(split_files(path, tmp), key=lambda f: "base" not in Path(f).name):
            m = re.search(r"package: name='([^']+)' versionCode='([^']*)' versionName='([^']*)'",
                          run(aapt2(), "dump", "badging", f).stdout)
            if m and m[3]:
                return {"package": m[1], "versionCode": m[2], "versionName": m[3]}
    raise RuntimeError("Info paket tidak bisa dibaca dari file ini.")

def installed_version(serial, pkg):
    m = re.search(r"versionName=(\S+)", adb(serial, "shell", "dumpsys", "package", pkg).stdout)
    return m[1] if m else None

def install(serial, path, reinstall):
    info = apk_info(path)
    if reinstall == "1":
        adb(serial, "uninstall", info["package"])
    with tempfile.TemporaryDirectory() as tmp:
        files = split_files(path, tmp)
        cmd = "install-multiple" if len(files) > 1 else "install"
        r = adb(serial, cmd, "-r", "-d", *files)
    if r.returncode or "Failure" in r.stdout + r.stderr:
        raise RuntimeError((r.stdout + r.stderr).strip())
    return info

try:
    cmd, a = sys.argv[1], sys.argv[2:]
    if cmd == "status": out = status()
    elif cmd == "packages": out = packages(a[0])
    elif cmd == "apk":
        out = apk_info(a[1]); out["installed"] = installed_version(a[0], out["package"])
    elif cmd == "install": out = install(*a)
    else: raise RuntimeError("perintah tidak dikenal")
    print(json.dumps(out))
except Exception as e:
    print(e, file=sys.stderr); sys.exit(1)
