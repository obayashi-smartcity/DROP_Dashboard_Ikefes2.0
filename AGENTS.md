# AGENTS.md

イケフェス大阪2026（2026/10/19〜10/31）の、みんまちDROPの利用状況を社内で見るダッシュボード。手元で集計した小さな CSV を Google Drive に置き、GAS がパスワードを確認して返し、静的な画面（GitHub Pages）がブラウザで集計して見せる。

## 言語
- 回答・報告・質問は、すべて日本語で書く。
- コードのコメント、コミットメッセージ、PR のタイトルと説明も日本語で書く。
- コマンド、ファイル名、関数名、エラーメッセージの原文は、英語のままでよい。

## 作業の決まり
- このリポジトリは GitHub Pages でそのまま公開される（.nojekyll）。
- コミットしたファイルは 誰でも読めるので、git対象として社内メモ・秘密情報・個人データは置かない。

## バージョン
- 画面のバージョンは `config.js` の `version` で管理する（形式は `vX.Y.Z`）。値はこの1か所だけに書き、HTML や他の JS には直接書かない。
- 上げるタイミングは依頼者が指示する。指示がないときは勝手に上げない。
- 画面のファイル（`*.html`、`assets/`、`config.js`）を変更したのに `version` が前回の push 時から変わっていない状態で、commit・push・PR を作ろうとしたら、作業の前に依頼者に「version を上げるか」を確認する。
- GAS・ドキュメントだけの変更では上げない（確認も不要）。

## はじめに読むもの

| すること | 読むもの |
|---|---|
| 引き継いだばかり | [docs/handover.md](docs/handover.md) |
| 全体の流れと仕様を知る | [docs/design.md](docs/design.md) |
| 数字の意味・計算・参照元を調べる | [docs/metrics.md](docs/metrics.md) |
| CSV の列の意味・算出方法を調べる | [docs/data-dictionary.md](docs/data-dictionary.md) |
| 元データを取り直す・読み解く | [docs/data-sources.md](docs/data-sources.md) |
| 画面やページを作る・直す | [docs/frontend.md](docs/frontend.md) |
| データを更新する・テストする・公開する | [docs/operations.md](docs/operations.md) |
| GAS を設定する | [gas/dashboard/README.md](gas/dashboard/README.md) |

決まった手順のある作業には、`.claude/skills/` のスキルを使う。

| スキル | 使うとき |
|---|---|
| `ikefes-data-update` | 元データや表示用CSVを更新する、列や表を増やす |
| `ikefes-dashboard-page` | ページ・グラフ・指標・掘り下げを作る、直す |
| `ikefes-number-check` | 数字の意味や食い違いを聞かれた、数字を確かめる |
| `ikefes-release-check` | コミット・PR・公開の前と後 |
| `frontend-design` | 新しい見た目を考える（Anthropic 作、Apache License 2.0。このダッシュボードの見た目にそろえることを優先する） |

## ファイルの構成

```
*.html, config.js, assets/   画面（変えたら version の確認が要る）
gas/dashboard/               GAS（API）
tools/build_data.py          元データ → 表示用CSV
tools/check_data.py          表示用CSVの検算
tools/check_accounts.py      元データを取り直したときの、アカウント移行の確認
tools/check_public.py        公開するファイルに、ID や個人データが混ざっていないかの検査
tools/serve_local.py         手元で画面を見るサーバー
tools/screen_test/           画面のテスト（表示、押した数字と開いた先の一致、ページ間の検算）
docs/                        設計、辞書、数え方、手順、引き継ぎ
.memo/                       社内用の資料・元データ・表示用CSV（git の対象外。別に受け取る）
```

`.memo/` があれば、作業の前に `.memo/引継ぎ/README.md` を読む。なければ、前任者から受け取る必要があると依頼者に伝える（中身を想像で補わない）。

## よく使うコマンド

```sh
py -3.12 tools/serve_local.py                                       # 画面を手元で見る（http://localhost:8000/）
py -3.12 tools/check_data.py                                        # 表示用CSVの検算
py -3.12 tools/check_public.py --data ".memo/03_表示用データ"          # 公開前の検査
cd tools/screen_test && npm install && npm run pages && npm run drill && npm run cross   # 画面のテスト（cross はページ間の検算）
```

Python は標準ライブラリだけを使う。画面のビルドはない。

## 実装の決まり

- **数字は CSV から出す**。HTML・JS・ドキュメントに、集計結果の数字を書かない。
- **画面の数字は、どれも CSV をフィルターで絞り込んで再現できる**ようにする。できない数字を足すときは、明細（`list_*.csv`）も足す（いま明細がないものは、[docs/metrics.md](docs/metrics.md) の「明細がない人数」）。
- **押した数字と、開いた先の数字を同じにする**。
- **同じ意味の数字は、どのページでも同じにする**。範囲や分母が違って一致しない数字は、違いを画面の注記に書く。
- **ページの構成を変えたら、同じ作業の中で検算する**。ページ・節・指標・計算・見出し・注記を足す、変える、消すときは、どれも当てはまる。`check_data.py` と、画面のテスト3つ（`pages`、`drill`、`cross`）を NG 0件にし、比べた件数と結果を依頼者に伝える。新しい数字は、`tools/screen_test/cross.js` に比較を足す（[docs/operations.md](docs/operations.md) の「検算」）。
- **人数は足さない**。期間の人数は `D.userCounter` で数える。
- **数える期間は、サイトで違う**。埋め込みMAPは 9/25 から、みんまちDROPと会員の数字は 10/19 から（どちらも 10/31 まで。[docs/metrics.md](docs/metrics.md) の「数える期間」）。
- サイトは、みんまちDROP、埋め込みMAPの順に並べる。名前と色は `D.SITES` などの定数を使う。
- 画面に文字を入れるときは `h()` を使い、`innerHTML` を使わない。
- `user_id`・`account_id`・端末ID を、CSV にも画面にも出さない。非公開の投稿は、文章と写真を CSV にも画面にも出さない。
- CSV は BOM 付きの UTF-8 で書く。Excel で上書き保存しない。
- 新しい CSV を Drive に置いてから、画面を公開する。
- 画面の文章は、見る人の言葉で短く書く。何を数え、何を除いたかを注記に書く。
- 数字・定義・列を変えたら、[docs/operations.md](docs/operations.md) の「数字を変えたときに直すもの」を同じ作業で直す。

## 判断の決まり

「依頼者」は、Agent に作業を頼む人。このダッシュボードの担当者で、引き継いだあとは新しい担当者になる。数字を見る人・要望を出す人は「関係者」と書く。

- 数え方を変えるときは、先に依頼者に確かめる（[docs/handover.md](docs/handover.md) の「変えるときに依頼者の判断が要ること」）。
- 同じ人かどうかを、名前や時刻から推測でつながない。アカウントの移行は、依頼者から受け取った対応表だけを使う。
- 確かめられたことと、推測を分けて伝える。記録がないものは「記録がなく、確かめられない」と書く。
- push・PR の作成・マージなど、GitHub に反映する操作は人が行う。Agent は、手元のブランチとコミットまでを行い、コマンドを示す。
- 前の版（1.0）のダッシュボードと、ほかのリポジトリには触らない。
