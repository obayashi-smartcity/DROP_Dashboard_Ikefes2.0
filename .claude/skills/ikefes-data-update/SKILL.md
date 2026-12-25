---
name: ikefes-data-update
description: イケフェスのダッシュボードの元データや表示用CSV（dash_*.csv、list_*.csv）を更新する手順。元データを取り直した、CSVを作り直す、build_data.py を直す、列や表を増やす、アカウントの対応表が変わった、というときに使う。
---

# 表示用データの更新

くわしい手順は `docs/operations.md`、列の意味は `docs/data-dictionary.md`、元データの注意は `docs/data-sources.md`。ここでは、順番と、飛ばしてはいけない確認を示す。

## 作り直すとき

1. **使うファイルの版を決めて、書き出す**。`mart_ga`・`mart_user`・`mart_drop`・`mart_inspiration`・`mart_stamp`・クリック・ピン・会員の初回の記録・昨年分・対応表・Excel のそれぞれについて、どのファイルを使うかと日付を一覧にする。前回の組み合わせは `.memo/引継ぎ/` にある。一部だけを取り直すときは、一緒に取り直すものを `docs/data-sources.md` の「一部だけを取り直すとき」で確かめる。
2. **アカウントの移行を確かめる**：`py -3.12 tools/check_accounts.py …`。`mart_ga` とアンケートも渡す。「要確認」が出たら止まり、対応表の更新が必要かを依頼者に確かめる。名前や時刻から、同じ人だと推測して組を足さない。
3. **新しい一時フォルダーに作る**：`tools/build_data.py`。いまの CSV（`.memo/03_表示用データ`）を直接上書きしない。手書きの `dash_kpi.csv`・`dash_tableau.csv`・`dash_notes.csv` は写す。
4. **検算する**：`py -3.12 tools/check_data.py "<一時フォルダー>"`。不一致0件になるまで進まない。
5. **前の CSV と比べる**：`dash_meta.csv` と、変わった表。変わった数字は、理由を説明できるまで調べる。説明できない差を「誤差」としない。
6. **手書きの表を読み直す**：文章の中の数字が、新しいデータと合うか。
7. **画面で確かめる**：`CSV_DIR` に一時フォルダーを指定して、`tools/screen_test` の `npm run pages`、`npm run drill`、`npm run cross`（ページ間の検算）。
8. 依頼者に、変わった数字と理由、Drive に置くファイルの一覧を伝える。Drive への配置は、頼まれた範囲で行う。

## 列や表を増やすとき

1. いまの CSV だけで出せないかを先に確かめる。`list_*.csv` を絞り込んで出せるなら、増やさない。
2. `build()` の中で `write("名前", 見出し, 行)` を足す。`user_id`・`account_id`・端末ID・作品ID を出力に入れない。作品ID のほかは、最後の `verify()` が見つけて止める。作品ID は検査していないので、自分で確かめる。
3. 人数の列を足すときは、重複の端末と運営をどう扱うかを決め、`docs/metrics.md` の表に足す。
4. サイトで期間が違う（埋め込みMAPは 9/25 から、みんまちDROPは 10/19 から）。足す数字がどちらの期間かを決める（`docs/metrics.md` の「数える期間」）。期間で絞り込む人数は、日別の人数ではなく `dash_users.csv` の `dim` を増やす（`seen(dim, key, r)` と `pv[...]`）。`write_devices()` にも同じ項目を足し、明細から再現できるようにする。
5. `tools/check_data.py` に、足し引きの確認を足す。画面にも出すなら、`tools/screen_test/cross.js` に、明細から数えた値との比較を足す。
6. `docs/data-dictionary.md`・`docs/metrics.md` と、Drive の2つのスプレッドシートを直す（`docs/operations.md` の「数字を変えたときに直すもの」）。
7. いま公開中の画面が、新しい CSV でも動くかを確かめる。列を消す・意味を変えるときは特に。

## してはいけないこと

- 検査（`raise SystemExit`、`verify()`）を外して通す。
- 元データや CSV をコミットする。
- 元データの CSV を、表計算ソフトで開いて保存する（端末の ID が丸められる）。
