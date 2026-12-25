# 元データ

`tools/build_data.py` に渡す元データの、中身・取り出し方・使う列・読み違えやすい点。

> 元データは ID や個人の行動の記録を含む。**git に入れない**。置き場所と実際の BigQuery のプロジェクト名は、リポジトリの外の引き継ぎ資料にある（[handover.md](handover.md)）。

## 一覧

| 元データ | 渡し方 | 中身 | 使う行 |
|---|---|---|---|
| `mart_ga.csv` | `--ga` か、元データのフォルダー | GA4 の記録を整えた表。1行＝1イベント | `page_view`、`first_visit`。**9/25 から**（10/18 までは、埋め込みMAPの閲覧と、`first_visit` だけを使う） |
| `mart_user.csv` | `--users` か、元データのフォルダー | アカウント。1行＝1アカウント（全イベント分） | すべて |
| `mart_drop.csv` | 元データのフォルダー | 投稿。1行＝1件 | `post_collab_event_name` が `ikefes-2026` |
| `mart_inspiration.csv` | 元データのフォルダー | いいね！。1行＝1件 | `inspiration_collab_event_name` が `ikefes-2026` |
| `mart_stamp.csv` | 元データのフォルダー | スタンプ。1行＝1件 | `collab_event_name` が `ikefes-2026` |
| read_more_click の CSV | `--clicks` | 埋め込みMAPの「Read more」のクリック | 9/25〜10/31。それより前の行があってもよい（使わない） |
| pin_click の CSV | `--pins` | 埋め込みMAPのピンのクリック | 9/25〜10/31 |
| 会員の初回の記録の CSV | `--first-visits` | 会員が使った端末の、9/24 以前の `first_visit`。会員が最初に開いたページだけに使う | 9/24 以前 |
| 昨年の閲覧の CSV | `--past-ga` | 昨年の建物ホストの投稿の、昨年の閲覧 | 2025-10-17〜31 |
| 昨年の mart のフォルダー | `--past-marts` | 昨年の投稿も入った `mart_drop.csv` と `mart_inspiration.csv` | `tenant` が `ikefes_host` |
| アカウントの対応表 | `--moved` | 移行先と元のアカウントの組（`new_account_id`、`old_account_id`） | すべて |
| `イベント参加user_id.txt` | 元データのフォルダー | 対面参加者リスト。1行＝1つの `user_id` | すべて |
| `*データ連携.xlsx` | 元データのフォルダー | スポットの一覧（シート「イベント一覧」）と建物ホスト（「公式認定ユーザー」） | 6行目から |
| `*アンケート分析用*.xlsx` | `--survey` か、元データのフォルダー | アンケートの設問と回答（「設問マスター」「カンマ区切り」） | すべて |

## 使う列

### mart_ga

| 列 | 使い方 |
|---|---|
| `event_name` | `page_view`＝閲覧、`first_visit`＝初めての利用 |
| `event_date_jp` / `event_date_time_jp` | 日付／日時（日本時間）。時は1桁のことがある（`2:43:03`） |
| `user_pseudo_id` | 端末（ブラウザ）の ID。利用者の単位 |
| `user_id` | 対面参加者の比較の単位。**埋め込みMAPの閲覧には入っていない** |
| `account_id` | ログイン中の閲覧だけに入る |
| `ga_session_id` | 訪問回数 |
| `page_location` | 開いたページの URL。機能と、スポットの指定（`event_id`）を見る |
| `page_referrer` | 直前のページ。埋め込みMAPからの移動と、参照元 |
| `event_id_extracted_from_page_location` | スポットの ID。**URL に小文字で書かれていると空**になる。スクリプトが URL から補う |
| `artwork_id_extracted_from_page_location` | 投稿の ID |
| `page_location_display_page_name` / `page_location_display_page_name_grop` | ページの名前／種類（`grop` は元の列名のまま） |
| `collab_event_name` | どのイベントの記録か |
| `inflow_category` / `source_description` | 流入の種類／流入元の説明。`first_visit` の行だけで使う（`page_view` の行にも入っていることがあるが、使わない） |
| `category` | 端末の種類（`mobile`、`desktop`、`tablet`） |
| `user_first_touch_timestamp` | 初めて来た日時。マイクロ秒の UNIX 時刻（UTC） |
| `is_operation_member` | 運営か |

### そのほか

| 元データ | 使う列 |
|---|---|
| `mart_user` | `account_id`、`account_name`、`created_at`、`gender`、`age_group`、`inflow_event_id`（登録したイベント）、`is_operation_member` |
| `mart_drop` | `artwork_id`、`account_id`、`account_name`、`post_dated_at`、`event_id`（スポット）、`open_range`（1＝公開）、`artwork_is_deleted`、`word1`〜`word5`、`sentence`、`image_file_path`、`image_file_path_thumbnail`、`latitude`、`longitude`、`post_collab_event_name`、`tenant`、`is_operation_member` |
| `mart_inspiration` | `inspiration_id`（`check_accounts.py` だけ）、`artwork_id`、`inspiration_account_id`、`inspiration_occurred_at`、`inspiration_collab_event_name`、`inspiration_account_is_operation_member` |
| `mart_stamp` | `action_id`（`check_accounts.py` だけ）、`action_account_id`、`action_occurred_at`、`event_id`、`event_name`、`collab_event_name`、`action_account_is_operation_member` |
| read_more_click、pin_click | `event_date_time_jp`、`event_date_jp`、`user_pseudo_id`、`click_event_id`（スポット）、`page_location`、`category`、`is_operation_member` |
| 会員の初回の記録 | `event_date_time_jp`、`event_date_jp`、`user_pseudo_id`、`page_location`、`page_location_display_page_name`、`page_location_display_page_name_grop`、`event_id_extracted_from_page_location`、`collab_event_name`、`inflow_category`、`is_operation_member` |
| 昨年の閲覧 | `event_date_jp`、`user_pseudo_id`、`artwork_id`、`is_operation_member` |
| データ連携 Excel | 「イベント一覧」A＝ID、E＝名称、H＝掲載状態、DN＝エリア。「公式認定ユーザー」A＝`account_id` |
| アンケート Excel | 「設問マスター」A＝アンケートの種類、B＝番号、C＝設問、D＝単一・複数、F＝選択肢。「カンマ区切り」2行目＝見出し、`結合Account_ID` の列と、設問ごとの列 |

列の位置や見出しが変わると、読めないか、違う列を読む。Excel を差し替えたら、上の列が同じ意味かを開いて確かめる。

## BigQuery からの取り出し方

`<プロジェクト>.<データセット>` は、引き継ぎ資料の値に置き換える。結果は CSV（UTF-8）で保存し、**表計算ソフトで開いて保存し直さない**（下の「落とし穴」）。

```sql
-- 閲覧と初めての利用（--ga）。埋め込みMAPの分があるので 9/25 から
SELECT
  event_date_time_jp, event_date_jp, event_name, page_location, page_referrer, ga_session_id, category,
  account_id, user_id, CAST(user_pseudo_id AS STRING) AS user_pseudo_id, user_first_touch_timestamp,
  event_id_extracted_from_page_location, artwork_id_extracted_from_page_location,
  page_location_display_page_name, page_location_display_page_name_grop,
  inflow_category, source_description, is_operation_member, collab_event_name
FROM `<プロジェクト>.<データセット>.mart_ga`
WHERE CAST(event_date_jp AS STRING) BETWEEN '2026-09-25' AND '2026-10-31'
  AND event_name IN ('page_view', 'first_visit');

-- 保存する前の確認。first_visit があり、inflow_category の空が first_visit で0件であること
SELECT event_name, COUNT(*) AS n, COUNTIF(IFNULL(inflow_category, '') = '') AS no_inflow
FROM `<プロジェクト>.<データセット>.mart_ga`
WHERE CAST(event_date_jp AS STRING) BETWEEN '2026-09-25' AND '2026-10-31'
  AND event_name IN ('page_view', 'first_visit')
GROUP BY event_name;

-- 会員が使った端末の、9/24 以前の初めての利用（--first-visits）。端末の ID は、文字列にして桁を残す
SELECT
  event_date_time_jp, event_date_jp, event_name, page_location, page_referrer, CAST(user_pseudo_id AS STRING) AS user_pseudo_id,
  event_id_extracted_from_page_location, page_location_display_page_name, page_location_display_page_name_grop,
  inflow_category, source_description, is_operation_member, collab_event_name
FROM `<プロジェクト>.<データセット>.mart_ga`
WHERE event_name = 'first_visit'
  AND CAST(event_date_jp AS STRING) < '2026-09-25'
  AND user_pseudo_id IN (
    SELECT user_pseudo_id FROM `<プロジェクト>.<データセット>.mart_ga`
    WHERE CAST(event_date_jp AS STRING) BETWEEN '2026-10-19' AND '2026-10-31' AND IFNULL(CAST(account_id AS STRING), '') != '');

-- 埋め込みMAPの「Read more」のクリック（--clicks）。リンク先を切り替える前（10/19 より前）も入れる
SELECT event_date_time_jp, event_date_jp, user_pseudo_id, click_event_id, page_location, category, is_operation_member
FROM `<プロジェクト>.<データセット>.mart_ga`
WHERE event_name = 'read_more_click'
  AND CAST(event_date_jp AS STRING) <= '2026-10-31'
  AND page_location LIKE '%/collab/upload/map/ikefes-2026%'
ORDER BY event_date_time_jp;

-- 埋め込みMAPのピンのクリック（--pins）
SELECT event_date_time_jp, event_date_jp, user_pseudo_id, click_event_id, page_location, category, is_operation_member
FROM `<プロジェクト>.<データセット>.mart_ga`
WHERE event_name = 'pin_click'
  AND CAST(event_date_jp AS STRING) BETWEEN '2026-09-25' AND '2026-10-31'
  AND page_location LIKE '%/collab/upload/map/ikefes-2026%'
ORDER BY event_date_time_jp;

-- 昨年の建物ホストの投稿の、昨年の閲覧（--past-ga）
SELECT event_date_time_jp, event_date_jp, user_pseudo_id, artwork_id_extracted_from_page_location AS artwork_id,
  page_location, category, collab_event_name, is_operation_member
FROM `<プロジェクト>.<データセット>.mart_ga`
WHERE event_name = 'page_view'
  AND CAST(event_date_jp AS STRING) BETWEEN '2025-10-17' AND '2025-10-31'
  AND artwork_id_extracted_from_page_location IN (
    SELECT artwork_id FROM `<プロジェクト>.<データセット>.mart_drop` WHERE tenant = 'ikefes_host')
ORDER BY event_date_time_jp;
```

`mart_user`・`mart_drop`・`mart_inspiration`・`mart_stamp` は、表の全体を書き出したものを使っている（取り出しに使った SQL の記録は残っていない）。スクリプトがイケフェスの分だけを選ぶので、全イベント分でよい。

2026年12月に、元の表の定義が変わった。**以前と同じ数字を再現するには、変更前のバックアップのデータセットを使う**（名前は引き継ぎ資料）。新しい定義の表を使うと、列や分類が変わっている可能性がある。

## アカウントの移行

2026年12月に、サービスの統合でアカウントが移行され、一部の人の `account_id` が変わった。イベントのあとに登録したように見えるアカウントが、期間中の投稿の持ち主になっていることがある。

- `--moved` の対応表で、移行先のアカウントの記録を、**期間中に使っていた元のアカウント**に戻す（`restore_accounts()`）。移行先のアカウントは画面に出さない。
- 元に戻すのは、**投稿・スタンプ・いいね！の3つ**。この3つに、期間のあとに登録したアカウントの記録があり、対応表にないときは、スクリプトが止まる。
- `mart_ga` とアンケートのアカウント ID は、戻さず、止まりもしない（いまのデータには、移行先の ID は入っていない）。取り直したデータに入っていると、期間のあとに登録した会員の記録として、スクリプトが止まる。下の `check_accounts.py` で見つけ、`restore_accounts()` の対象に足す。
- 対応表は依頼者から受け取る。**名前・時刻・投稿の内容からの推定で、組を足さない**。同じ人かどうかは、手元の CSV だけでは確かめられない。

元データを取り直したら、`build_data.py` の前に必ず確かめる：

```sh
py -3.12 tools/check_accounts.py "<新しい元データのフォルダー>" "<前の版のフォルダー>" "<mart_user の CSV>" "<対応表の CSV>" "<mart_ga の CSV>" "<アンケート分析用の Excel>"
```

「要確認」が出たら、対応表の更新が必要かを依頼者に確かめる。

## 一部だけを取り直すとき

別々の時期に取り出したファイルを混ぜると、つながらなくなる組み合わせがある。

| 取り直すもの | 一緒に取り直すもの | 理由 |
|---|---|---|
| `mart_ga` | pin_click | ピンを押した人から、`mart_ga` で見つけた重複の端末を除く。いまは2つとも端末の ID が同じ形に丸められていて、つながっている。片方だけを取り直すと、つながらなくなる |
| 会員の初回の記録 | — | ログインに使った端末が変わらなければ、取り直さなくてよい。端末の ID は桁が残っているので、スクリプトが `mart_ga` と同じ桁に丸めてつなぐ（`short_id()`）。つながらない端末があると止まる。`mart_ga` を丸めない形で取り直したときは、`short_id()` も見直す |
| `mart_drop`・`mart_stamp`・`mart_inspiration` のどれか | ほかの2つと、`mart_user`、対応表 | アカウントの移行が進んでいると、ファイルごとに ID が違う |
| `mart_user` | 対応表 | 対応表の移行先と元のアカウントが、両方とも `mart_user` にいないと、スクリプトが止まる。会員の属性（年代など）が変わっていることもある |
| read_more_click、昨年の閲覧 | — | 端末の ID を、ほかの表とつないでいない |
| データ連携 Excel | — | スポットの名前・掲載状態・エリア・建物ホストが変わりうる。変わった行を先に確かめる |

## 落とし穴

| 起きること | 原因と対処 |
|---|---|
| 端末の ID の桁が減り、別の端末が1つにまとまる。初回日時が `1.79281E+15` のようになる | CSV を表計算ソフトで開いて保存すると、長い数字が丸められる。**BigQuery から書き出したままのファイルを使う**。いま使っている `mart_ga` の CSV と pin_click の CSV は、すでにこの形（小数部が丸められている）。read_more_click と昨年の閲覧は丸められていないので、**端末の ID で `mart_ga` とつなげない**。`mart_ga` を取り直すと、人数がわずかに変わる可能性がある |
| 流入分析が作れない | `first_visit` を取り出していないか、`inflow_category` が空。スクリプトが止めて知らせる |
| ComingSoonページの行がない | read_more_click を 10/19 からで取り出している。9/25 から入れる |
| 10/18 までの埋め込みMAPの `collab_event_name` が、`ikefes-2026` でない | 元データでは、10/19 より前の記録がほかのイベントの分になっている。スクリプトは、URL で埋め込みMAPを見分ける。イベントの名前で絞って取り出さない |
| 同じ端末に `first_visit` が2回ある | まれにある。10/19 以降の記録を優先して使う（[metrics.md](metrics.md#利用者の新規既存)） |
| 登録日がない会員がいる | データベースに直接追加した建物ホスト。誤りではない。期間中の登録に数え、`signup_from` を「直接追加」とする。実行結果の「データベースに直接追加した建物ホスト」が1人より増えたら確かめる |
| 会員の年代が「0代」「100代」 | 初期値のままとみられる。「未回答・不明」に入れている |
| 公式ページからの流入に、参照元がない人が多い | 公式ページに埋め込まれた地図からは、参照元が残らないことがある。「記録なし」として出す |
| ピンの記録に、同じ時刻の行が並ぶ | GA が数秒分の操作をまとめて送るため。二重の記録とは限らないので、除いていない |
| 投稿・スタンプの `event_id` が空 | スポットを選ばずに投稿したもの。誤りではない |

## 期間やイベントを変えるとき

来年のイベントなど、別の期間で使うときに直す場所（すべて `tools/build_data.py` の先頭）：

| 定数 | 内容 |
|---|---|
| `EVENT`、`START`、`END`、`MAIN_DAYS` | イベントの名前、みんまちDROPの期間、開催日 |
| `MAP_START` | 埋め込みMAPの期間の初日。`START` と同じ日にすると、期間は1つになる |
| `NEW`、`NEW_EARLY`、`OLD`、`START_…` | 新規・既存と、使い始め方の区分の名前。日付が入っているので直す。`tools/check_data.py`、`assets/charts.js`（`VISITORS`）、`assets/drill.js`（`START_NOTE`）にも同じ名前がある |
| `SPOT_PREFIX` | 今年のスポットの ID の始まり |
| `MAP_URL` | 埋め込みMAPの URL |
| `LINK_SWITCHED` | 「Read more」のリンク先を切り替えた時刻 |
| `QR_ID`、`QR_TEST_DAY` | 現地案内用の QR と、準備で開かれた日 |
| `PAST_TENANT`、`PAST_START`、`PAST_END` | 比べる前年の投稿と期間 |
| `EXTRA_HOSTS`、`SIGNUP_FROM` | 建物ホストに加える名前、登録したイベントの表示名 |

ほかに、`func_of()` の `mood=ikefes-2026`、`DUPLICATE` などの文字、`tools/check_accounts.py` の `OPENED`、画面の文章（HTML の注記にある日付やイベント名、`assets/api.js` の `EVENT_NAME`、`assets/drill.js` の保存ファイル名）も見直す。
