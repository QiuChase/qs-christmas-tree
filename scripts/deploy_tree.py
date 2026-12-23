#!/usr/bin/env python3
"""Deploy the QS aurora gesture Christmas tree template to a local folder and start its server.

Zero third-party dependencies (stdlib only).
"""
from __future__ import annotations

import argparse
import html
import os
import re
import shutil
import socket
import subprocess
import sys
import time
import webbrowser
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parent.parent
TEMPLATE = SKILL_DIR / "assets" / "app"


def desktop_dir() -> Path:
    home = Path.home()
    for cand in (home / "Desktop", home / "OneDrive" / "Desktop", home / "OneDrive" / "桌面"):
        if cand.is_dir():
            return cand
    return home


def copy_tree(src: Path, dst: Path) -> None:
    if dst.exists():
        shutil.rmtree(dst)
    dst.mkdir(parents=True, exist_ok=True)
    for root, _dirs, files in os.walk(src):
        rel = Path(root).relative_to(src)
        (dst / rel).mkdir(parents=True, exist_ok=True)
        for f in files:
            shutil.copy2(Path(root) / f, dst / rel / f)


def patch_index(index: Path, args: argparse.Namespace) -> None:
    s = index.read_text(encoding="utf-8")

    if args.page_title:
        s = re.sub(r"<title>.*?</title>", f"<title>{html.escape(args.page_title)}</title>", s, count=1)
    if args.headline:
        s = re.sub(
            r'(<h1 class="script-title">).*?(</h1>)',
            lambda m: m.group(1) + html.escape(args.headline) + m.group(2),
            s,
            count=1,
            flags=re.S,
        )
    if args.subtitle:
        line = html.escape(args.subtitle).replace("\\n", "\n").replace("\n", "<br>")
        s = re.sub(
            r'(<p class="lead">).*?(</p>)',
            lambda m: m.group(1) + line + m.group(2),
            s,
            count=1,
            flags=re.S,
        )
    if args.eyebrow:
        s = re.sub(
            r'(<div class="eyebrow">).*?(</div>)',
            lambda m: m.group(1) + html.escape(args.eyebrow) + m.group(2),
            s,
            count=1,
            flags=re.S,
        )
    index.write_text(s, encoding="utf-8")


def write_bat(dest: Path, port: int) -> None:
    bat = dest / "启动圣诞树.bat"
    bat.write_text(
        "@echo off\r\n"
        "chcp 65001 >nul\r\n"
        "cd /d \"%~dp0\"\r\n"
        f"python start_server.py --port {port}\r\n"
        "pause\r\n",
        encoding="utf-8",
    )


def port_free(start: int) -> int:
    for p in range(start, start + 50):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", p))
                return p
            except OSError:
                continue
    raise SystemExit("没有可用端口")


def launch(dest: Path, port: int) -> str:
    py = sys.executable or "python"
    flags = 0
    if os.name == "nt":
        flags = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0) | getattr(subprocess, "DETACHED_PROCESS", 0)
    proc = subprocess.Popen(
        [py, str(dest / "start_server.py"), "--port", str(port), "--no-open"],
        cwd=str(dest),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        creationflags=flags,
    )
    url = None
    deadline = time.time() + 12
    while time.time() < deadline:
        line = proc.stdout.readline() if proc.stdout else ""
        if not line:
            if proc.poll() is not None:
                break
            time.sleep(0.05)
            continue
        m = re.search(r"READY\s+(\S+)", line)
        if m:
            url = m.group(1).rstrip("/")
            break
    if not url:
        url = f"http://127.0.0.1:{port}/"
    return url


def main() -> int:
    ap = argparse.ArgumentParser(description="Deploy QS aurora gesture Christmas tree locally")
    ap.add_argument("--dest", default=str(desktop_dir() / "QS 极光圣诞树"))
    ap.add_argument("--port", type=int, default=5288)
    ap.add_argument("--page-title", default="")
    ap.add_argument("--headline", default="", help="large script title, e.g. \"Merry Christmas\"")
    ap.add_argument("--subtitle", default="", help="hero lead copy, \\n for a line break")
    ap.add_argument("--eyebrow", default="")
    ap.add_argument("--no-launch", action="store_true", help="only write files, do not start the server")
    ap.add_argument("--no-open", action="store_true", help="start server but do not open the browser")
    args = ap.parse_args()

    if not TEMPLATE.is_dir():
        raise SystemExit(f"template missing: {TEMPLATE}")

    dest = Path(args.dest).expanduser().resolve()
    copy_tree(TEMPLATE, dest)
    patch_index(dest / "index.html", args)
    write_bat(dest, args.port)
    print(f"DEPLOYED {dest}")

    if args.no_launch:
        return 0

    port = port_free(args.port)
    url = launch(dest, port)
    print(f"READY {url}")
    if not args.no_open:
        try:
            webbrowser.open(url)
        except Exception:
            pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
