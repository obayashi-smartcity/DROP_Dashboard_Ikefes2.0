"""元データに、対応表にないアカウントの移行がないかを調べる。

使い方（Python 3.12。追加のインストールは不要）：
    py -3.12 tools/check_accounts.py <調べる元データのフォルダー> <前の版のフォルダー> <mart_user の CSV> <対応表の CSV> [mart_ga の CSV] [アンケート分析用の Excel]

- 投稿・スタンプ・いいね！は、前の版との ID の違いと、登録日のおかしなものを調べる。
- mart_ga とアンケートは、移行先のアカウントの ID が入っていないかを調べる。build_data.py はこの2つの ID を元に戻さないので、
  見つかったら、先に restore_accounts() の対象に足す。

- 元データを取り直したら、build_data.py の前に実行する。背景は docs/data-sources.md の「アカウントの移行」を参照。
- 「要確認」が1つでも出たら、対応表（new_account_id, old_account_id の2列）の更新を依頼者に頼む。名前や時刻からの推定で組を足さない。
- 画面に account_id を表示する。結果を git に入れたり、社外に送ったりしない。
"""
import csv
import sys
from collections import Counter
from pathlib import Path

from build_data import DAYS, EVENT, read_survey

OPENED = "2025-08-01"   # みんまちDROPのサービス開始。これより前の登録は、移行先のアカウントとみられる
# (表の名前, 行のID, アカウントの列, イベントの列, 日時の列)
TABLES = (("drop", "artwork_id", "account_id", "post_collab_event_name", "post_dated_at"),
          ("stamp", "action_id", "action_account_id", "collab_event_name", "action_occurred_at"),
          ("inspiration", "inspiration_id", "inspiration_account_id", "inspiration_collab_event_name", "inspiration_occurred_at"))


def rows(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def used_accounts(ga_file, survey_file):
    """mart_ga とアンケートに出てくるアカウントと、その行数。"""
    if ga_file:
        with open(ga_file, encoding="utf-8-sig", newline="") as f:   # 大きいので、1行ずつ読む
            yield "mart_ga", Counter(r["account_id"] for r in csv.DictReader(f) if r["account_id"])
    if survey_file:
        yield "アンケート", Counter(a for a, *_ in read_survey(survey_file)[1])


def main(new_dir, old_dir, user_file, map_file, ga_file=None, survey_file=None):
    users = {u["account_id"]: u for u in rows(user_file)}
    moved = {r["new_account_id"].strip() for r in rows(map_file)}
    found, unknown = {}, set()
    for table, key, account, event, at in TABLES:
        now = [r for r in rows(new_dir / f"mart_{table}.csv") if r[event] == EVENT]
        before = {r[key]: r[account] for r in rows(old_dir / f"mart_{table}.csv") if r[event] == EVENT}
        print(f"{table}：今回 {len(now)}行、前の版 {len(before)}行")
        for r in now:
            a = r[account]
            user = users.get(a)
            if a in moved or user and user["is_operation_member"].lower() == "true":
                continue
            joined = user["created_at"][:19].replace("T", " ") if user else ""
            if not joined:
                unknown.add(a)
            reasons = {f"前の版と ID が違う（前：{before.get(r[key])}）": before.get(r[key], a) != a,
                       "登録が期間のあと": joined[:10] > DAYS[-1],
                       "登録がサービス開始より前": bool(joined) and joined[:10] < OPENED,
                       "登録より前に行動している": bool(joined) and joined > r[at][:19].replace("T", " ")}
            for reason, hit in reasons.items():
                if hit:
                    found.setdefault((a, reason), set()).add((table, r[key]))
    for name, accounts in used_accounts(ga_file, survey_file):
        print(f"{name}：アカウント {len(accounts)}人")
        for a, n in accounts.items():
            user = users.get(a)
            if user and user["is_operation_member"].lower() == "true":
                continue
            if a in moved or user and user["created_at"][:10] > DAYS[-1]:
                found[a, f"{name} に、移行先のアカウントの ID が入っている"] = {(name, i) for i in range(n)}
    for (a, reason), records in sorted(found.items()):
        print("要確認", a, reason, f"{len(records)}件", sep="\t")
    print(f"要確認 {len(found)}件")
    print(f"mart_user にいない人 {len(unknown)}人（1人は、データベースに直接追加した建物ホスト。2人以上なら確認する）")
    return bool(found) or len(unknown) > 1


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    if not 5 <= len(sys.argv) <= 7:
        raise SystemExit(__doc__)
    sys.exit(main(*map(Path, sys.argv[1:])))
