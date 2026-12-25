"""公開するファイルに、個人データ・ID・社内の場所・集計結果の数字が混ざっていないかを調べる。

使い方（Python 3.12。追加のインストールは不要）：
    py -3.12 tools/check_public.py [--data <CSV のフォルダー>]

- このリポジトリは、コミットしたファイルが誰でも読める。commit の前に実行する。
- 調べるのは、git で管理しているファイルと、まだ追加していないファイル（.gitignore の対象は除く）。
- --data を付けると、表示用CSVを使って、会員のニックネームと、集計結果の数字も調べる。
- 見つけられるのは形の決まったものだけ。文章の中の社内情報は、人が読んで確かめる。
"""
import argparse
import csv
import re
import subprocess
import sys
from pathlib import Path

from build_data import EXTRA_HOSTS

ROOT = Path(__file__).resolve().parent.parent
PATTERNS = {
    "メールアドレス": r"[\w.+-]+@[\w-]+\.[a-z]\w*",
    "アカウントID（UUID）": r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b",
    "Google Drive・ドキュメントのURL": r"(?:drive|docs)\.google\.com/\S+|script\.google\.com/(?:d|home/projects)/\S+",
    "Google Drive のID": r"(?<![\w-])(?:1[\w-]{32}|1[\w-]{43}|0A[\w-]{17})(?![\w-])",
    "BigQuery の場所": r"[a-z][a-z0-9-]+\.\w+\.mart_\w+",
    "パソコンの中の場所": r"(?i)\b[a-z]:[\\/]+users[\\/]+\w+|/c/users/\w+",
}
ALLOWED = {"noreply@anthropic.com"}
FORBIDDEN_FILES = re.compile(r"\.(csv|xlsx|pptx|twbx|pem|key)$|(^|/)\.(env|memo)")


def public_files():
    out = subprocess.run(["git", "-c", "core.quotepath=off", "ls-files", "-c", "-o", "--exclude-standard"], cwd=ROOT, capture_output=True, check=True).stdout
    return [f for f in out.decode("utf-8").splitlines() if (ROOT / f).is_file()]


def secrets(folder):
    """表示用CSVから、{探す文字: 種類} を作る。"""
    def load(name):
        with open(folder / f"{name}.csv", encoding="utf-8-sig", newline="") as f:
            return list(csv.DictReader(f))
    # 短い名前は、ふつうの言葉と重なるので調べない。EXTRA_HOSTS は、公開しているスクリプトに書いてある施設名
    words = {r["name"].strip(): "会員のニックネーム" for r in load("dash_people") if len(r["name"].strip()) >= 5 and r["name"].strip() not in EXTRA_HOSTS}
    for r in load("dash_tableau"):
        for v in (r["dashboard"], r["tableau"]):
            if v.isdigit() and int(v) >= 1000:
                words[v] = words[f"{int(v):,}"] = "集計結果の数字"
    return words


def main():
    parser = argparse.ArgumentParser(description="公開するファイルの検査")
    parser.add_argument("--data", type=Path, help="表示用CSVのフォルダー")
    words = secrets(folder) if (folder := parser.parse_args().data) else {}
    files, found = public_files(), []
    for name in files:
        if FORBIDDEN_FILES.search(name):
            found.append((name, 0, "公開しない種類のファイル", ""))
            continue
        text = (ROOT / name).read_text(encoding="utf-8", errors="ignore")
        for n, line in enumerate(text.splitlines(), 1):
            for kind, pattern in PATTERNS.items():
                found += [(name, n, kind, m) for m in re.findall(pattern, line) if m not in ALLOWED]
            found += [(name, n, kind, word) for word, kind in words.items() if word in line and re.search(r"(?<![A-Za-z0-9,.])" + re.escape(word) + r"(?![A-Za-z0-9])", line)]
    for name, n, kind, text in found:
        print(f"NG\t{name}:{n}\t{kind}\t{text}")
    print(f"調べたファイル {len(files)}件、見つかったもの {len(found)}件")
    return bool(found)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
