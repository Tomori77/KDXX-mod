# -*- coding: utf-8 -*-
"""口袋修仙 · Mod 编辑台 本地服务：静态页面 + 与编辑器同级的备份目录管理。"""
import argparse
import json
import mimetypes
import os
import re
import sys
import threading
import time
import urllib.parse
import webbrowser
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.dirname(BASE_DIR)
BACKUP_ROOT = os.path.join(REPO_ROOT, "Mod-Editor-备份")


def safe_mod_key(key):
    key = str(key or "").strip() or "unknown-mod"
    key = re.sub(r'[\\/:*?"<>|]+', "_", key)
    key = key.strip(". ")
    return key or "unknown-mod"


def safe_rel_path(rel):
    rel = str(rel or "").replace("\\", "/").lstrip("/")
    parts = []
    for part in rel.split("/"):
        if part in ("", ".", ".."):
            continue
        if ":" in part:
            continue
        parts.append(part)
    if not parts:
        raise ValueError("无效的文件路径")
    return "/".join(parts)


def snapshot_dir(mod_key):
    return os.path.join(BACKUP_ROOT, safe_mod_key(mod_key))


def read_index(mod_key):
    mod_dir = snapshot_dir(mod_key)
    index_path = os.path.join(mod_dir, "index.json")
    if os.path.isfile(index_path):
        try:
            with open(index_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            if isinstance(data, dict) and isinstance(data.get("snapshots"), list):
                return data
        except Exception:
            pass
    # 兜底：扫描已有快照目录
    snapshots = []
    if os.path.isdir(mod_dir):
        for name in sorted(os.listdir(mod_dir)):
            sub = os.path.join(mod_dir, name)
            if not os.path.isdir(sub):
                continue
            meta = read_meta(sub)
            if meta:
                snapshots.append(meta)
    return {"modKey": safe_mod_key(mod_key), "snapshots": snapshots}


def write_json(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def read_meta(snap_dir):
    meta_path = os.path.join(snap_dir, "meta.json")
    if not os.path.isfile(meta_path):
        return None
    try:
        with open(meta_path, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return None


def make_snapshot(mod_key, payload, force=False, reason="auto"):
    mod_dir = snapshot_dir(mod_key)
    index = read_index(mod_key)
    snapshots = index.get("snapshots", [])
    if snapshots and not force:
        latest = snapshots[-1]
        return {
            "ok": True,
            "created": False,
            "existing": True,
            "modKey": safe_mod_key(mod_key),
            "backupRoot": BACKUP_ROOT,
            "modDir": mod_dir,
            "snapshot": latest.get("snap"),
            "createdAt": latest.get("createdAt"),
            "fileCount": latest.get("fileCount", 0),
            "reason": latest.get("reason", "auto"),
        }

    files = payload.get("files")
    if not isinstance(files, dict):
        files = {}
    os.makedirs(mod_dir, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    snap = stamp
    snap_dir = os.path.join(mod_dir, snap)
    n = 2
    while os.path.exists(snap_dir):
        snap = f"{stamp}-{n}"
        snap_dir = os.path.join(mod_dir, snap)
        n += 1
    os.makedirs(snap_dir, exist_ok=True)

    saved_paths = []
    for rel, text in files.items():
        try:
            safe = safe_rel_path(rel)
        except ValueError:
            continue
        dest = os.path.join(snap_dir, *safe.split("/"))
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        with open(dest, "w", encoding="utf-8", newline="\n") as f:
            f.write(text if isinstance(text, str) else str(text))
        saved_paths.append(safe)

    meta = {
        "snap": snap,
        "createdAt": datetime.now().isoformat(timespec="seconds"),
        "reason": reason or "auto",
        "modKey": safe_mod_key(mod_key),
        "modId": payload.get("modId") or "",
        "modName": payload.get("modName") or "",
        "version": payload.get("version") or "",
        "folderName": payload.get("folderName") or "",
        "fileCount": len(saved_paths),
        "files": saved_paths,
    }
    write_json(os.path.join(snap_dir, "meta.json"), meta)
    snapshots.append(meta)
    index = {
        "modKey": safe_mod_key(mod_key),
        "modId": meta["modId"],
        "modName": meta["modName"],
        "version": meta["version"],
        "snapshots": snapshots,
    }
    write_json(os.path.join(mod_dir, "index.json"), index)
    return {
        "ok": True,
        "created": True,
        "existing": False,
        "modKey": safe_mod_key(mod_key),
        "backupRoot": BACKUP_ROOT,
        "modDir": mod_dir,
        "snapshot": snap,
        "createdAt": meta["createdAt"],
        "fileCount": len(saved_paths),
        "reason": meta["reason"],
    }


def load_snapshot(mod_key, snap):
    mod_dir = snapshot_dir(mod_key)
    snap = safe_mod_key(snap)
    snap_dir = os.path.join(mod_dir, snap)
    if not os.path.isdir(snap_dir):
        raise FileNotFoundError("找不到该备份快照")
    meta = read_meta(snap_dir) or {"snap": snap}
    files = {}
    rel_list = meta.get("files") if isinstance(meta.get("files"), list) else None
    if rel_list:
        for rel in rel_list:
            try:
                safe = safe_rel_path(rel)
            except ValueError:
                continue
            p = os.path.join(snap_dir, *safe.split("/"))
            if os.path.isfile(p):
                with open(p, "r", encoding="utf-8") as f:
                    files[safe] = f.read()
    else:
        for root, _dirs, names in os.walk(snap_dir):
            for name in names:
                if name == "meta.json":
                    continue
                full = os.path.join(root, name)
                rel = os.path.relpath(full, snap_dir).replace(os.sep, "/")
                with open(full, "r", encoding="utf-8") as f:
                    files[rel] = f.read()
    return {"ok": True, "files": files, "meta": meta}


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def log_message(self, fmt, *args):
        sys.stderr.write("[%s] %s\n" % (self.log_date_time_string(), fmt % args))

    def _send_json(self, data, status=200):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self):
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length > 0 else b"{}"
        return json.loads(raw.decode("utf-8"))

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/status":
            return self._send_json({"ok": True, "backupRoot": BACKUP_ROOT, "modEditorDir": BASE_DIR})
        if parsed.path == "/api/backups":
            qs = urllib.parse.parse_qs(parsed.query)
            mod_key = (qs.get("mod") or ["unknown-mod"])[0]
            index = read_index(mod_key)
            snaps = list(index.get("snapshots", []))
            snaps.sort(key=lambda x: (x.get("createdAt") or "", x.get("snap") or ""), reverse=True)
            return self._send_json({
                "ok": True,
                "modKey": safe_mod_key(mod_key),
                "backupRoot": BACKUP_ROOT,
                "modDir": snapshot_dir(mod_key),
                "snapshots": snaps,
            })
        if parsed.path == "/api/backup-snapshot":
            qs = urllib.parse.parse_qs(parsed.query)
            mod_key = (qs.get("mod") or ["unknown-mod"])[0]
            snap = (qs.get("snap") or [""])[0]
            try:
                data = load_snapshot(mod_key, snap)
                return self._send_json(data)
            except Exception as e:
                return self._send_json({"ok": False, "error": str(e)}, status=404)
        return super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/backup":
            try:
                payload = self._read_json_body()
                mod_key = payload.get("modKey") or payload.get("modId") or payload.get("folderName") or "unknown-mod"
                force = bool(payload.get("force"))
                reason = payload.get("reason") or ("manual" if force else "auto")
                result = make_snapshot(mod_key, payload, force=force, reason=reason)
                return self._send_json(result)
            except Exception as e:
                return self._send_json({"ok": False, "error": str(e)}, status=500)
        return self._send_json({"ok": False, "error": "not found"}, status=404)

    def end_headers(self):
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8788)
    parser.add_argument("--open", action="store_true")
    args = parser.parse_args()

    port = args.port
    httpd = None
    for candidate in range(args.port, args.port + 20):
        try:
            httpd = ThreadingHTTPServer(("127.0.0.1", candidate), Handler)
            port = candidate
            break
        except OSError:
            continue
    if httpd is None:
        print("无法绑定端口，请关闭占用端口的程序后重试。", file=sys.stderr)
        sys.exit(1)

    url = f"http://127.0.0.1:{port}/"
    print("=" * 56)
    print("口袋修仙 · Mod 编辑台 已启动")
    print("地址：" + url)
    print("备份目录：" + BACKUP_ROOT)
    print("关闭此窗口即可停止本地服务。")
    print("=" * 56)
    if args.open:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
