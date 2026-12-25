# 画面の作り方

静的な HTML と素の JavaScript だけで作っている。**ビルドはなく、フレームワークもパッケージも使わない**。ファイルを置けば、そのまま GitHub Pages で動く。

## 構成

| ファイル | 役割 |
|---|---|
| `*.html` | ページの枠。見出し、注記、部品を入れる空の要素（`id`）だけを書く。数字は書かない |
| `config.js` | API の URL、目標値、背景地図、バージョン |
| `assets/api.js` | メニュー・上部の帯・ログイン・API の呼び出し・表の読み出し。`window.Dashboard` を作る |
| `assets/charts.js` | 数字の表記、期間の絞り込み、人数の計算、グラフの部品 |
| `assets/drill.js` | 数字を押したときの、掘り下げパネル |
| `assets/<ページ>.js` | ページごとの表示（`index.html` だけは `summary.js`） |
| `assets/dashboard.css` | 全ページの見た目 |

外から読み込むのは、フォント（Google Fonts）と、投稿マップの Leaflet・CARTO の背景地図（`posts.html` だけ）、投稿の写真。

読み込みの順は `config.js` → `api.js` → `charts.js` → `drill.js` → ページの JS（すべて `defer`）。

### 動きの流れ

1. `api.js` が、パスワードがなければログイン画面へ移す。あれば枠を作る（`body.is-pending` のあいだ、中身は隠れる）。
2. ページの JS が `D.start((t, meta) => { … })` を呼ぶ。`start` が API からすべての表を受け取り、関数を1回呼ぶ。
3. `t("users")` で `dash_users.csv` の行（`{列名: 値}` の配列）を受け取り、`D.put("id", 部品…)` で要素に入れる。
4. 期間を変えたときは、通信せずに、受け取った表から計算し直す。

## ページを増やす

`stamps.html` と `assets/stamps.js` が一番小さいので、写して始める。

1. **HTML**：`stamps.html` を写し、`<title>`、最後の `<script>`、`<main>` の中を変える。`<body class="is-pending">` と `<main class="page">` は変えない。
2. **メニュー**：`assets/api.js` の `PAGES` に1行足す（`file`、`label`、`icon`＝24×24 の SVG の `path` の `d`）。見出し（h1）とタブの名前も、ここの `label` から付く。
3. **JS**：下の形で書く。
4. **確認**：`tools/screen_test` は `PAGES` を読むので、新しいページも自動で調べる対象になる。`cross.js` には、新しい数字の比較を足す（足すまで `npm run cross` が NG になる。[operations.md](operations.md#検算)）。
5. **資料**：[design.md](design.md) の画面の一覧と、[metrics.md](metrics.md) の参照元を足す。

```js
/** ページの説明（1行） */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, num, put } = D;

  D.start((t, meta) => {
    const X = D.drill(t, meta);                      // 掘り下げ。使わないなら、drill.js も読まない
    const users = D.userCounter(t("users"), meta);   // 期間内の人数（重複なし）
    const pv = D.pvCounter(t("pv"));                 // 期間内の回数

    D.periodFilter(document.getElementById("filter"), meta, (p) => {   // 期間を変えるたびに呼ばれる。p は { from, to, days, has(日付) }
      put("kpis",
        D.metric({ label: "利用者", value: users.count("all", "all", p), unit: "人", pick: () => X.users(p) }),
        D.metric({ label: "閲覧数", value: pv("all", "all", p), unit: "回" }));
    });
  });
})();
```

HTML の `<main>` には、`<section class="filter" id="filter" aria-label="期間の絞り込み"></section>` と `<section class="metrics cols-3" id="kpis"></section>` を置いておく。

`D.drill(t, meta)` は、会員・投稿・アンケートなどの表をまとめて読む。手元の CSV がすべてそろっていないと、エラーになる。

## 節（見出しと中身）の形

```html
<section class="metrics cols-3" id="kpis" aria-label="主な数字"></section>   <!-- 数字のタイル。cols-3 / cols-4 / cols-6 -->

<section class="section">
  <div class="section-heading"><h2>見出し</h2></div>
  <div class="section-body">
    <div id="daily"></div>
    <p class="note">何を数えているか、除いているものは何か。</p>
  </div>
</section>
```

## 部品

### `api.js`

| 部品 | 使い方 |
|---|---|
| `h(tag, 属性, …子)` | 要素を作る。**文字は必ず文字として入る**（HTML として解釈しない）。`onclick` などは関数を渡す。`null`・`false` の子は無視する |
| `D.start(render)` | ページの入口 |
| `D.config` | `config.js` の値 |

### `charts.js`

| 部品 | 使い方 |
|---|---|
| `D.num(n)` / `D.pct(n, 全体)` / `D.md("2026-10-24")` / `D.sum(配列, 関数)` | 桁区切り／割合／`10/24`／合計 |
| `D.daysOf(meta)` / `D.allDaysOf(meta)` / `D.mainDaysOf(meta)` | みんまちDROPの期間（10/19〜）の日付の配列／埋め込みMAPの期間（9/25〜）の日付の配列／開催日 |
| `D.periodFilter(要素, meta, 関数, drop)` | 期間の絞り込み。全期間・10/18まで・10/19以降・開催前・開催日・開催後のボタンと日付。関数は、作ったときにも1回呼ばれる。`drop` を `true` にすると、みんまちDROPの期間（10/19〜）だけから選ぶ。**登録・投稿など、会員の数字のページは `true` にする** |
| `D.periodOf(日付の配列)` | 日付の配列から期間を作る |
| `D.oneDay(日付)` | 1日だけの期間。`has` だけを持つので、人数や回数を数えるときに使う |
| `D.userCounter(rows, meta)` | `.count(dim, key, 期間)`＝人数（重複なし）、`.keys(dim)`＝項目の一覧 |
| `D.pvCounter(rows)` | `(dim, key, 期間)`＝回数 |
| `D.daysIn(meta)` | `dash_users.csv` の mask を、来た日の配列にする関数を作る。mask は37桁あり、`&` や `<<` では計算できないので、必ずこれか `D.userCounter` を使う |
| `D.bothOf(users, 期間)` | 両方のサイトを使った人 |
| `D.VISITORS` | 利用者の新規・既存の `[区分の名前, 色, 短い名前]`。**区分の名前を文字で書かずに、これを使う** |
| `D.metric({label, value, unit, sub, target, color, mark, pick, parts})` | 数字のタイル。`target` を渡すと達成率の棒が付く（棒の色の `color` も渡す）。`parts`（`[[名前, 数, 押したときの動き]]`）を渡すと、期間ごとの内訳が付く |
| `D.columns({days, value, unit, color, series, stacked, mainDays, small, pick})` | 日別の縦棒。`series` で2本並べ、`stacked` で積み上げ。10/19 の前後の日が混ざると、2つのグラフに自動で分ける（目盛りも別）。前の期間に数がなければ、10/19 以降だけを出す |
| `D.bars(items, color, unit, full)` | 横棒。`items` は `{label, value, text, note, color, pick}`。並び順は呼ぶ側で決める |
| `D.barsTop(items, 数, color, unit, 単位の言葉)` | 横棒の先頭だけを出し、残りは「すべて表示」で出す。**上位だけで終わらせず、これで全件を見られるようにする** |
| `D.pairs(items, unit)` | 2〜3本1組の横棒 |
| `D.donut({label, value, total, color})` / `D.shares(items, unit)` | 割合のドーナツ／内訳のドーナツ |
| `D.table(列, 行, 上限, pick)` | 表。上限を超えた分は、ボタンで全部出す |
| `D.legend(items)` / `D.photo(url, 説明, クラス)` | 凡例／写真（http(s) の URL だけ） |
| `D.put(id, …部品)` | 要素の中身を入れ替える |
| `MAP`、`DROP`、`SITES`、`MAP_FUNCS` | サイトの名前。**文字で書かずに、これを使う** |

### `drill.js`

`const X = D.drill(t, meta)` で使う。部品の `pick` に、押したときの動きを渡す。

| 関数 | 開くもの |
|---|---|
| `X.people(見出し, 会員の配列, {color, notes, extra})` | 人の一覧。属性ごとの内訳と「CSVで保存」が付く |
| `X.acts(見出し, 種類, 記録の配列)` | 投稿・スタンプ・いいね！の一覧 |
| `X.users(p)`、`X.site(サイト, p)`、`X.both(p)`、`X.only(サイト, p)`、`X.visitor(区分, p, サイト)` | 利用者の内訳 |
| `X.func(機能, p)`、`X.device(端末, p, サイト)`、`X.spot(名前, p, dim, 回数か, 地図の開き方)`、`X.pages(p)` | 機能・端末・スポット |
| `X.moved(p)`、`X.clicks(リンク先, p)`、`X.inflow(p, 条件)` | 移動・クリック・流入 |
| `X.startBars(p)` | 埋め込みMAPの利用者の使い始め方の棒（パネルではなく、部品を返す） |
| `X.survey(見出し, 人の配列)`、`X.listed(見出し, 区分)`、`X.post(投稿)` | アンケート・対面参加者・投稿 |
| `X.push(見出し, …中身)` と `X.total`、`X.block`、`X.note`、`X.links`、`X.csvButton` | 自分でパネルを組み立てる |

よく使うデータ：`X.all`（会員の配列。`p.acts["投稿"]` などで、その人の記録）、`X.actions`、`X.posts`、`X.everyDay`（埋め込みMAPを含む全期間）、`X.HALVES`（`[["10/18まで", 期間], ["10/19以降", 期間]]`）、`X.actsIn(種類, p)`、`X.joinedIn(p)`、`X.isWhole(p)`（みんまちDROPの期間のすべてを含むか。登録日のない人は、全期間のときだけ数える）、`X.applied(会員)`、`X.experienced(会員)`。

**決まり**

- **押した数字と、開いた先の数字は、必ず同じにする**。`npm run drill` が確かめる。
- ログインしていない利用者は、人を特定できない。人数の内訳までにする。
- 対面参加者は、登録・投稿・スタンプを 0 ではなく「確認できず」と出す。
- 保存する CSV は `X.csvButton` を使う（BOM と、数式として動く文字への対策が入っている）。

## 見た目

| 決まり | 内容 |
|---|---|
| 色は変数で使う | `dashboard.css` の先頭の `--paper`（背景）、`--surface`（面）、`--ink`（文字）、`--muted`（補足）、`--line`（線）、`--green`（達成・リンク）、`--coral`（未達・注意） |
| 項目の色は全ページで同じ | 利用者 `c-access`（グレー）、登録 `c-signup`（青）、スタンプ `c-stamp`（緑）、投稿・いいね！ `c-post`（紫）、埋め込みMAP `c-map`（黄土色）、みんまちDROP `c-site`（青）、ピン `c-pin`、期間前から `c-before`、記録なし `c-nolog` |
| サイトの並び | みんまちDROP、埋め込みMAPの順 |
| 開催日 | 棒の色を濃くし、日付を太字にする |
| 文字 | 日本語は Zen Kaku Gothic New、数字は DM Sans（`tabular-nums` で桁をそろえる） |
| 面 | 影や大きな角丸のカードは使わず、白い面と細い線で区切る |
| 幅 | 700px と 390px で配置が変わる。スマートフォンでは、メニューが上に横並びになる。**横にはみ出さない**こと（`npm run pages` が確かめる） |
| 動き | `prefers-reduced-motion` のときは止める |

新しい見た目を考えるときは、`.claude/skills/frontend-design` を参考にする。ただし、**このダッシュボードの色・字体・部品にそろえることを優先**し、ページだけ違う見た目にしない。グラフの種類や配色を選ぶときは、Claude Code に付いている `dataviz` スキルも使える。

### 文章

- 見る人の言葉で書く。`dim`、`page_view`、列名、システムの名前は画面に出さない。
- 注記には、何を数えたか、何を除いたかを短く書く。たとえ話はしない。
- ほかのページに、名前が近くて一致しない数字があるときは、何が違うかを注記に書く（[metrics.md](metrics.md#似ているが一致しない数字)）。
- 「誤り」「不明」だけで終わらせず、なぜそうなるかを書く（例：「データベースに直接追加した建物ホストは登録日がないため、日別には入れていません」）。
- 0人・0件のときも表示が崩れないようにし、分母が0の割合は「—」にする。

## KPIページに指標を増やす

画面のコードは変えず、`dash_kpi.csv` に1行足す（列の意味は [data-dictionary.md](data-dictionary.md#dash_kpicsv)、計算は [metrics.md](metrics.md#kpiページの計算)）。

- 計算の種類を増やすとき：`assets/kpi.js` の `CALCS` に足す。`{num, den, percent, digits, ways, more}` を返す関数で、`num` と `den` は `term(名前, 数, 単位, 押したときの動き)`。
- 対象者を増やすとき：`SEGMENTS`（人）か `POSTS`（投稿）に足す。
- 節を増やすとき：`kpi.html` に `<section>` を足す。上の目次は、見出しから自動で作られる。
- 報告書の目標値・実績値・文章は、コードに書かない（公開されるため）。`config.js` の `targets` は Summary の目標で、公開済みの 1.0 と同じ値。`access`（利用者）は、9/25 からの利用者の合計と比べる。

## 気をつけること

| こと | 理由 |
|---|---|
| `innerHTML` を使わない | ニックネームや投稿の文章に HTML が入っていても、動かないようにするため。`h()` を使う |
| CSV の値の型 | `tableReader` は、数字だけの値を**数値に変える**。名前が「123」の人もいるので、文字として使う列は `String(…)` にする |
| 閉じる動き | `<dialog>` の `close` は、少しあとに届く。テストで続けて押すときは、1回待つ |
| 表を読む `t("…")` | 表がないとエラーになり、ページ全体が止まる。画面を先に公開せず、**新しい CSV を Drive に置いてから**画面を公開する |
| 古い画面と新しい CSV | 公開の途中で組み合わさる。列を消したり、意味を変えたりするときは、古い画面が動くかも確かめる |
| 保存のキー | `localStorage` の `ikefes_dashboard_pw`。同じドメインに、ほかのダッシュボードもあるので、重ならない名前にする |
| 数字を HTML や JS に書かない | データを作り直しても変わらず、公開もされてしまう |
| `version` | 画面のファイルを変えたら、[AGENTS.md](../AGENTS.md) の「バージョン」に従う |
