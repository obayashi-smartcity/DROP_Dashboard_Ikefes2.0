# DROP_Dashboard_Ikefes2.0

イケフェス大阪2026の、みんまちDROPの利用状況を見る社内向けダッシュボードです。閲覧にはパスワードが必要です。

> このリポジトリは公開されています。パスワード・フォルダー ID・元データ・個人データは、コミットするファイルに書きません。

- 設計・数え方・表の増やし方：[docs/design.md](docs/design.md)
- GAS の設定とデプロイ：[gas/dashboard/README.md](gas/dashboard/README.md)

## 表示用データを作る

Python 3.12 で、このリポジトリのフォルダーから実行します。追加のインストールは不要で、数秒で終わります。

```sh
py -3.12 tools/build_data.py "<元データのフォルダー>" ".memo/03_表示用データ" --ga "<mart_ga の CSV>" --survey "<アンケート分析用の Excel>" --users "<mart_user の CSV>" --moved "<アカウントの対応表>" --pins "<pin_click の CSV>" --clicks "<read_more_click の CSV>" --past-ga "<昨年の閲覧の CSV>" --past-marts "<昨年の投稿も入った mart のフォルダー>"
```

| 指定 | 内容 | 省いたとき |
|---|---|---|
| `--ga` | mart_ga の CSV（下の条件で取り出したもの） | 元データのフォルダーの `mart_ga.csv` |
| `--survey` | アンケート分析用の Excel | 元データのフォルダーから探す |
| `--users` | mart_user の CSV | 元データのフォルダーの `mart_user.csv` |
| `--moved` | アカウントの移行先と元のアカウントの対応表（`new_account_id`、`old_account_id` の2列） | 使わない。期間のあとに登録したアカウントの記録があり、対応表にないときは、エラーで止まる |
| `--clicks` | 埋め込みMAPの `read_more_click` の CSV。期間の前の分も入れる | 省けない |
| `--pins` | 埋め込みMAPの `pin_click`（ピンを押した記録）の CSV | 省けない |
| `--past-ga` | 昨年の建物ホストの投稿（tenant が `ikefes_host`）の、昨年の閲覧の CSV | 省けない |
| `--past-marts` | 昨年の投稿も入った `mart_drop.csv` と `mart_inspiration.csv` のフォルダー | 省けない |

投稿・スタンプ・いいね！の CSV は、全イベント分でもかまいません（イケフェスの分だけを数えます）。元データは ID を含むので、git に入れないでください。`mart_ga` は、次の条件で取り出したものが必要です（流入分析と新規・既存に `first_visit`、そのほかに `page_view` を使います）。

```sql
SELECT *
FROM `<プロジェクト>.<データセット>.mart_ga`
WHERE event_date_jp BETWEEN '2026-10-19' AND '2026-10-31'
  AND event_name IN ('page_view', 'first_visit')
```

- 元データのフォルダーに必要なもの：`mart_ga.csv`、`mart_user.csv`、`mart_drop.csv`、`mart_inspiration.csv`、`mart_stamp.csv`、`イベント参加user_id.txt`、`【イベント用】みんまちDROP_データ連携.xlsx`
- 画面用に作られるのは `dash_*.csv` の24個です。`dash_tableau.csv`、`dash_notes.csv`、`dash_kpi.csv` の3個は手書きの表で、コマンドでは作られず、上書きもされません。
- ほかに、画面の数字を Excel で確かめるための明細 `list_*.csv` が3個作られます。画面では読みません（Drive の同じフォルダーに置いても、画面には影響しません）。
- KPIページの指標や目標値を変えるときは、`dash_kpi.csv` を直します（列の意味は設計書の「KPIページ」を参照）。
- `dash_*.csv` の合わせて27個を Drive のフォルダーに置くと、約1分で画面に反映されます。
- 実行後に表示される「検算用」の数字で、元データを正しく読めたか確かめられます。
- 出力先は、git の対象外の場所（`.memo/` など）にしてください。

## 画面を手元で確認する（push の前）

作業中の画面を、手元の CSV で表示します。GAS と Drive にはつなぎません。必要なのは Python 3.12 だけです。

1. `.memo/03_表示用データ` に `dash_*.csv` があることを確かめます（なければ、上の手順で作るか、Drive からダウンロードします）。
2. PowerShell で、このリポジトリのフォルダーから起動します。

   ```powershell
   py -3.12 tools/serve_local.py
   ```

3. ブラウザで `http://localhost:8000/` を開きます。ログイン画面では、どのパスワードでも通ります。
4. ファイルや CSV を直したら、ブラウザを再読込します。サーバーの再起動は不要です。
5. 終わるときは、PowerShell で Ctrl+C を押します。

CSV のフォルダーやポート番号を変えるとき（8000 番がほかで使われている場合など）：

```powershell
py -3.12 tools/serve_local.py ".memo/03_表示用データ" 8001
```

- 開けるのは、起動したパソコンだけです。
- 投稿の写真・地図・フォントは、インターネットから読み込みます。
- 実際のパスワードや Drive の CSV の確認はできません。公開後に、公開ページで確かめてください。
