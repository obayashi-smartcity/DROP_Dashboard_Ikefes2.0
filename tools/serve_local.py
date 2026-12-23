"""push の前に、画面を手元のブラウザーで確認するためのサーバー。

使い方（Python 3.12。追加のインストールは不要）：
    py -3.12 tools/serve_local.py [CSV のフォルダー] [ポート番号]

- 省くと、CSV は .memo/03_表示用データ、ポート番号は 8000 を使う。
- 画面のファイルは今の作業フォルダーのもの、データは手元の dash_*.csv を使う。GAS と Drive にはつながない。
- ログイン画面のパスワードは、何を入れても通る。
- このパソコンからしか開けない（127.0.0.1 だけで待ち受ける）。終わるときは Ctrl+C。
"""
import csv
import json
import re
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def read_tables(folder):
    """GAS の応答と同じ形 { 表の名前: { header, rows } } にする。押すたびに読むので、CSV を直したら再読込で反映される。"""
    tables = {}
    for path in sorted(folder.glob("dash_*.csv")):
        with open(path, encoding="utf-8-sig", newline="") as f:
            rows = [r for r in csv.reader(f) if r]
        tables[path.stem.removeprefix("dash_")] = {"header": rows[0], "rows": rows[1:]}
    if not tables:
        raise FileNotFoundError(f"{folder} に dash_*.csv がありません")
    return tables


class Handler(SimpleHTTPRequestHandler):
    # Windows の設定によっては .js が別の種類で返るため、ここで決める
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".css": "text/css", ".html": "text/html"}

    def __init__(self, *args, data, **kwargs):
        self.data = data
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_text(self, text, kind):
        body = text.encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path.split("?")[0] == "/config.js":   # 接続先だけを手元に差し替える（ファイルは書き換えない）
            text = (ROOT / "config.js").read_text(encoding="utf-8")
            self.send_text(re.sub(r'apiUrl: "[^"]*"', 'apiUrl: "/api"', text), "text/javascript")
        else:
            super().do_GET()

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        try:
            res = {"ok": True, "tables": read_tables(self.data)}
        except Exception as e:
            res = {"ok": False, "error": "SERVER", "message": str(e)}
        self.send_text(json.dumps(res, ensure_ascii=False), "application/json")

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")   # 直したファイルがすぐ反映されるようにする
        super().end_headers()

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / ".memo" / "03_表示用データ"
    port = int(sys.argv[2]) if len(sys.argv) > 2 else 8000
    print(f"データ：{folder}（{len(read_tables(folder))}個の表）")
    with ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, data=folder)) as server:
        print(f"http://localhost:{port}/ をブラウザーで開いてください。パスワードは何でも通ります。終わるときは Ctrl+C", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("終了しました")
