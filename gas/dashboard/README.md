# gas/dashboard — データ API

Drive の `dash_*.csv` を、パスワードを確認してから画面に返す Google Apps Script（Webアプリ）。仕様は [docs/design.md](../../docs/design.md) を参照。

> パスワードとフォルダー ID は、スクリプトプロパティにだけ設定する。このフォルダーのファイルには書かない。

## 初回の設定

1. Drive に `dash_*.csv` 専用のフォルダーを作り、`tools/build_data.py` の出力と手書きの表をすべて置く。
2. そのフォルダーを閲覧できる Google アカウントで [script.google.com](https://script.google.com/) を開き、新しいプロジェクトを作る。
3. 「プロジェクトの設定」で「appsscript.json マニフェスト ファイルをエディタで表示する」をオンにする。
4. `コード.gs` と `appsscript.json` を、このフォルダーの内容で置き換えて保存する。
5. 「プロジェクトの設定」→「スクリプト プロパティ」に次の2つを追加する。

   | キー | 値 |
   |---|---|
   | `PASSWORD` | 閲覧パスワード（ほかで使っていない、推測されにくいもの） |
   | `CSV_FOLDER_ID` | 手順1のフォルダーの ID（URL の `folders/` の後ろ） |

6. エディタで `testRead` を実行し、権限（Drive の読み取り）を許可する。ログに27の表（`dash_*.csv` の数）と行数が出れば成功。
7. 「デプロイ」→「新しいデプロイ」→「ウェブアプリ」。実行するユーザーは **自分**、アクセスできるユーザーは **全員**。デプロイした人の権限で Drive を読むので、担当が代わるときは、新しい担当者がデプロイし直す（[docs/handover.md](../../docs/handover.md) の「GAS の移管」）。
8. 表示された URL（末尾が `/exec`）を、`config.js` の `apiUrl` に書く。

## 変更するとき

| したいこと | 操作 |
|---|---|
| データを更新する | 同じ名前で CSV を置き直す。約1分で反映される |
| 表を増やす | `dash_名前.csv` を置く。再デプロイは不要 |
| パスワードを変える | `PASSWORD` を変える。再デプロイは不要 |
| 新しい CSV をすぐに反映する | `clearDashboardCache` を実行する |
| ロックを解除する | `resetAuthLock` を実行する（失敗20回でロック、10分で自動解除） |
| コードを変える | 「デプロイを管理」→ 編集 → 「新バージョン」でデプロイする。URL は変わらない |

手元で動きを確かめるときは、`tools/screen_test` の `npm run pages` を使う。このフォルダーの `コード.gs` を模擬環境で動かす（[docs/operations.md](../../docs/operations.md) の「画面のテスト」）。
