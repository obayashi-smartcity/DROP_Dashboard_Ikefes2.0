/** 共通：数字の表記、期間の絞り込み、グラフの部品 */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h } = D;

  const numberFormat = new Intl.NumberFormat("ja-JP");
  const num = (v) => (typeof v === "number" && isFinite(v) ? numberFormat.format(v) : "—");
  /** 割合。0ではないのに「0%」になるときは、小数1桁まで出す。 */
  const pct = (a, b, digits = 0) => (b ? ((a / b) * 100).toFixed(a && a / b < 0.005 ? Math.max(1, digits) : digits) + "%" : "—");
  const sum = (list, f = (x) => x) => list.reduce((s, x) => s + f(x), 0);

  // ---- 日付・期間 ----

  /** 開始日から終了日までの "YYYY-MM-DD" の配列。画面の期間（meta）を渡すと、みんまちDROPの期間（10/19 から）になる。 */
  function daysOf(meta) {
    const days = [];
    for (let t = Date.parse(meta.start); t <= Date.parse(meta.end); t += 86400000) days.push(new Date(t).toISOString().slice(0, 10));
    return days;
  }
  /** 埋め込みMAPの期間（9/25 から）。10/18 までは、埋め込みMAPだけを数えている。 */
  const allDaysOf = (meta) => daysOf({ start: meta.start_map, end: meta.end });
  const md = (ymd) => Number(ymd.slice(5, 7)) + "/" + Number(ymd.slice(8, 10));
  const weekday = (ymd) => "日月火水木金土"[new Date(ymd + "T00:00:00Z").getUTCDay()];

  /**
   * 期間の絞り込み。onChange({ from, to, has }) を、作ったときと変えたときに呼ぶ。
   * from / to は日付、has(日付) は期間に入るかどうか。drop を true にすると、みんまちDROPの期間だけから選ぶ（登録や投稿のページ）。
   */
  function periodFilter(mount, meta, onChange, drop = false) {
    const days = drop ? daysOf(meta) : allDaysOf(meta), open = days.indexOf(meta.start);   // open：みんまちDROPの初日
    const main = String(meta.event_days).split("|").map((d) => days.indexOf(d));
    const first = Math.min(...main), last = Math.max(...main), end = days.length - 1;
    const presets = [["全期間", 0, end], ...(open ? [[md(days[open - 1]) + "まで", 0, open - 1], [md(days[open]) + "以降", open, end]] : []), ["開催前", open, first - 1], ["開催日", first, last], ["開催後", last + 1, end]];
    let from = 0, to = end;
    const buttons = presets.map(([label, a, b]) => h("button", { type: "button", class: "btn", title: md(days[a]) + "〜" + md(days[b]), onclick: () => set(a, b) }, label));
    const select = (label, onPick) => h("select", { class: "input input-date", "aria-label": label, onchange: (e) => onPick(Number(e.target.value)) },
      days.map((d, i) => h("option", { value: i }, md(d) + "（" + weekday(d) + "）")));
    const a = select("開始日", (v) => set(v, Math.max(v, to)));
    const b = select("終了日", (v) => set(Math.min(from, v), v));
    function set(x, y) {
      from = x; to = y;
      a.value = x; b.value = y;
      buttons.forEach((el, i) => el.setAttribute("aria-pressed", String(presets[i][1] === x && presets[i][2] === y)));
      onChange({ from: days[x], to: days[y], days: days.slice(x, y + 1), has: (d) => d >= days[x] && d <= days[y] });
    }
    mount.replaceChildren(h("div", { class: "filter-row" },
      h("div", { class: "seg", role: "group", "aria-label": "期間" }, buttons),
      h("div", { class: "filter-dates" }, a, h("span", {}, "〜"), b)));
    set(0, end);
  }

  /** 選んだ期間を、日付の配列から作る。 */
  const periodOf = (days) => ({ from: days[0], to: days[days.length - 1], days, has: (d) => days.includes(d) });

  // 「どの日に来たか」（dash_users.csv の mask）は、日ごとのビット。10/19 が1ビット目で、9/25〜10/18 は 10/31 の後ろに続く。
  // JavaScript のビット演算は32桁までなので、26桁ずつ、下と上に分けて調べる。
  const HALF = 2 ** 26;
  const bitDays = (meta) => { const drop = daysOf(meta), all = allDaysOf(meta); return [...drop, ...all.slice(0, all.length - drop.length)]; };
  const halves = (list) => list.reduce((out, on, i) => { if (on) out[i < 26 ? 0 : 1] |= 1 << (i % 26); return out; }, [0, 0]);
  /** mask を、来た日の配列（早い順）にする関数を作る。 */
  const daysIn = (meta) => { const order = bitDays(meta); return (m) => order.filter((_, i) => (i < 26 ? m % HALF : Math.floor(m / HALF)) & (1 << (i % 26))).sort(); };

  /**
   * 期間内の利用者数（重複なし）を数える関数を作る。
   * users 表の days は「mask:端末数」の並び。
   */
  function userCounter(rows, meta) {
    const days = bitDays(meta);
    const parsed = new Map(rows.map((r) => [r.dim + "\n" + r.key, String(r.days).split(" ").map((x) => x.split(":").map(Number))]));
    const count = (dim, key, period) => {
      const [low, high] = halves(days.map((d) => period.has(d)));
      return sum(parsed.get(dim + "\n" + key) || [], ([m, n]) => ((m % HALF) & low || Math.floor(m / HALF) & high ? n : 0));
    };
    return { count, keys: (dim) => rows.filter((r) => r.dim === dim).map((r) => String(r.key)) };
  }
  const oneDay = (d) => periodOf([d]);

  /** 期間内の閲覧数を数える関数を作る。pv 表は、日付の列にその日の閲覧数が入る。 */
  function pvCounter(rows) {
    const byKey = new Map(rows.map((r) => [r.dim + "\n" + r.key, r]));
    return (dim, key, period) => {
      const row = byKey.get(dim + "\n" + key);
      return row ? sum(Object.keys(row).filter((k) => /^\d{4}-/.test(k) && period.has(k)), (k) => row[k]) : 0;
    };
  }

  // ---- みんまちDROPと、埋め込みMAP（別々のサイトとして数え、この順に並べて見せる） ----

  const MAP = "埋め込みMAP", DROP = "みんまちDROP";
  const SITES = [{ key: DROP, color: "c-site" }, { key: MAP, color: "c-map" }];
  /** 埋め込みMAPの開き方（dash_users.csv の func）。これ以外の機能は、みんまちDROPのもの */
  const MAP_FUNCS = ["マップ内スポット情報", "埋め込みMAPそのもの"];
  /** 利用者の新規・既存。[dash_users.csv の visitor, 色, 短い名前]。先頭の2つが新規 */
  const VISITORS = [["新規（10/19以降）", "is-new", "10/19以降"], ["新規（9/25〜10/18）", "is-early", "9/25〜10/18"], ["既存（9/24以前）", "is-old", "9/24以前"], ["判定できず", "is-unknown", ""]];
  /** 期間内に両方を使った人。合計＝みんまちDROP＋埋め込みMAP−両方 */
  const bothOf = (users, period) => sum(SITES, (s) => users.count("site", s.key, period)) - users.count("all", "all", period);
  const legend = (items = SITES) => h("ul", { class: "legend" }, items.map((s) => h("li", { class: s.color }, s.label || s.key)));

  // ---- 部品 ----

  /** 押せる部品に重ねる透明なボタン。pick がなければ何も置かない。 */
  const hit = (pick, label) => (pick ? h("button", { type: "button", class: "hit", "aria-label": label + "の内訳を開く", onclick: pick }) : null);

  /** 画像。http(s) 以外の URL は使わない。 */
  const photo = (url, alt, cls) => (/^https?:\/\//.test(url) ? h("img", { src: url, alt, class: cls, loading: "lazy", onerror: (e) => e.target.classList.add("is-broken") }) : null);

  /** 数字のタイル。target があれば達成率の棒、mark があれば見出しに色の印、parts（[[名前, 数, 押したときの動き]]）があれば期間ごとの内訳を付ける。 */
  function metric({ label, value, unit, sub, target, color, mark, pick, parts }) {
    const body = [
      h("span", { class: "metric-label" }, mark ? h("i", { class: "mark " + mark }) : null, label),
      h("strong", { class: "metric-value" }, num(value)),
      h("span", { class: "metric-unit" }, unit),
      target ? h("div", { class: "progress metric-progress", "aria-hidden": "true" },
        h("div", { class: "progress-bar " + color, style: "width:" + Math.min(100, (value / target) * 100) + "%" })) : null,
      target ? h("span", { class: "metric-sub" }, "目標 " + num(target) + " の " + pct(value, target)) : null,
      sub ? h("span", { class: "metric-sub" }, sub) : null,
      parts ? h("ul", { class: "metric-parts" }, parts.map(([name, n, go]) => h("li", {}, name, h("button", { type: "button", class: "link", onclick: go }, num(n)), unit))) : null,
    ];
    return h("div", { class: "metric" + (pick ? " is-pick" : "") }, body, hit(pick, label + " " + num(value) + unit));
  }

  /**
   * 日別の縦棒。days は日付の配列、value(日付) は値。値は棒の上に直接書く。pick(日付) は押したときの動き。
   * series（[{ key, color, value(日付) }]）を渡すと、1日に2本を並べる。そのときの value は、押せる範囲に付ける合計の数。
   * stacked（series と同じ形）を渡すと、1本の棒を色分けして積む。棒の上の数は value（合計）。
   * みんまちDROPが始まる前（9/25〜10/18）の日が混ざるときは、2つのグラフに分ける。前の期間に数がなければ、後の期間だけを出す。
   */
  function columns(options) {
    const { days, value, series } = options, early = days.filter((d) => d < D.meta.start), late = days.filter((d) => d >= D.meta.start);
    if (!early.length || !late.length) return columnChart(options);
    if (!early.some(value)) return columnChart({ ...options, days: late });
    const span = (list) => (list.length > 1 ? md(list[0]) + "〜" + md(list[list.length - 1]) : md(list[0])), only = series && series.filter((s) => early.some(s.value));
    return h("div", { class: "columns-split" }, h("h4", {}, span(late)), columnChart({ ...options, days: late }),
      h("h4", {}, span(early), h("small", {}, "埋め込みMAPだけの期間（棒の目盛りは、上のグラフと違います）")), columnChart({ ...options, days: early, ...(only && only.length === 1 ? { series: null, color: only[0].color } : {}) }));
  }
  function columnChart({ days, value, unit, color, series, stacked, mainDays = [], small, pick }) {
    const lines = series || [{ color, value }];
    const max = Math.max(1, ...days.flatMap((d) => lines.map((s) => s.value(d))));
    const long = days.length > 16;
    const chart = h("ol", { class: "columns" + (small ? " is-small" : "") + (series ? " is-paired" : "") + (long ? " is-long" : "") }, days.map((d) => {
      const main = mainDays.includes(d), n = value(d), values = lines.map((s) => s.value(d));
      const text = series ? series.map((s, i) => s.key + " " + num(values[i]) + unit).join("、") + "、合計 " + num(n) + unit
        : num(n) + unit + (stacked && n ? "（" + stacked.filter((s) => s.value(d)).map((s) => s.key + " " + num(s.value(d))).join("、") + "）" : "");
      return h("li", { class: "column" + (main ? " is-main" : "") + (pick && n ? " is-pick" : ""), title: md(d) + "（" + weekday(d) + "）" + (main ? " 開催日" : "") + "：" + text },
        h("span", { class: "column-set" }, lines.map((s, i) => h("span", { class: "column-plot" },
          h("span", { class: "column-value" + (values[i] ? "" : " is-zero") }, num(values[i])),
          stacked ? h("span", { class: "column-bar is-stacked", style: "height:" + (values[i] / max) * 100 + "%" }, stacked.filter((x) => x.value(d)).map((x) => h("span", { class: x.color, style: "flex-grow:" + x.value(d) })))
            : h("span", { class: "column-bar " + s.color, style: "height:" + (values[i] / max) * 100 + "%" })))),
        h("span", { class: "column-label" }, md(d), h("small", {}, weekday(d))),
        hit(pick && n ? () => pick(d) : null, md(d) + " " + text));
    }));
    if (stacked) return h("div", {}, legend(stacked), chart);
    if (series) return h("div", {}, legend(series), h("div", { class: "columns-scroll" }, chart));
    return long ? h("div", { class: "columns-scroll" }, chart) : chart;
  }

  /** 2〜3本1組の横棒。items = [{ label, parts: [{ key, color, value, text, pick }] }]。棒の長さは、全部の中の最大値にそろえる。 */
  function pairs(items, unit) {
    const max = Math.max(1, ...items.flatMap((x) => x.parts.map((p) => p.value)));
    return h("div", {}, legend(items.length ? items[0].parts : SITES), h("div", { class: "pairs" }, items.map((x) => h("div", { class: "pair" }, h("h4", {}, x.label),
      x.parts.map((p) => h("div", { class: "pair-row" + (p.pick ? " is-pick" : ""), title: x.label + " " + p.key + "：" + num(p.value) + unit },
        h("div", { class: "bar-track" }, h("span", { class: "bar-seg " + p.color, style: "width:" + (p.value / max) * 100 + "%" })),
        h("div", { class: "bars-value" }, h("strong", {}, num(p.value)), unit, p.text ? h("small", {}, p.text) : null),
        hit(p.pick, x.label + " " + p.key + " " + num(p.value) + unit)))))));
  }

  /** 横棒の一覧。items = [{ label, note, value, text, pick }]。並び順は呼び出し側で決める。項目に color があれば、その棒だけ色を変える。full は棒が満杯になる値（省くと最大値）。 */
  function bars(items, color, unit, full) {
    if (!items.length) return h("p", { class: "empty-state" }, "この条件に当てはまるデータはありません。期間や条件を変えてください。");
    const max = full || Math.max(1, ...items.map((x) => x.value));
    return h("div", { class: "bars" }, items.map((x) =>
      h("div", { class: "bars-row" + (x.pick ? " is-pick" : ""), title: x.label + "：" + num(x.value) + unit },
        h("div", { class: "bars-label" }, x.label, x.note ? h("small", {}, x.note) : null),
        h("div", { class: "bar-track" }, h("span", { class: "bar-seg " + (x.color || color), style: "width:" + (x.value / max) * 100 + "%" })),
        h("div", { class: "bars-value" }, h("strong", {}, num(x.value)), unit, x.text ? h("small", {}, x.text) : null),
        hit(x.pick, x.label + " " + num(x.value) + unit))));
  }

  /** 横棒の一覧の先頭だけを出し、残りは「すべて表示」で出す。items は bars と同じ。 */
  function barsTop(items, limit, color, unit, word = "件") {
    const box = h("div", {}, bars(items.slice(0, limit), color, unit));
    if (items.length > limit) box.append(h("button", { type: "button", class: "btn btn-more", onclick: () => box.replaceChildren(bars(items, color, unit)) }, "すべて表示（" + num(items.length) + word + "）"));
    return box;
  }

  /** 輪の図。parts = [[色のクラス, 割合]] を、上から時計回りにつなぐ。すき間は gap（輪の長さに対する割合）。 */
  function ring(parts, gap = 0) {
    const length = 2 * Math.PI * 40;
    let from = 0;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("aria-hidden", "true");
    [["donut-track", 1], ...parts].forEach(([cls, share], i) => {
      const c = document.createElementNS(svg.namespaceURI, "circle");
      const attrs = { class: cls, cx: 50, cy: 50, r: 40, "stroke-dasharray": Math.max(0, share - (i ? gap : 0)) * length + " " + length, "stroke-dashoffset": -from * length };
      for (const [k, v] of Object.entries(attrs)) c.setAttribute(k, v);
      if (share) svg.append(c);
      if (i) from += share;
    });
    return svg;
  }

  /** 割合のドーナツ。中央に割合、下に人数を書く。 */
  function donut({ label, value, total, color }) {
    return h("div", { class: "donut" }, h("div", { class: "donut-figure" }, ring([[color, total ? value / total : 0]]), h("strong", {}, pct(value, total))),
      h("p", {}, label, h("small", {}, num(value) + " / " + num(total) + "人")));
  }

  /** 内訳のドーナツ。中央に合計、右に項目ごとの割合と数を書く。items = [{ label, value, color, pick }] */
  function shares(items, unit) {
    const total = sum(items, (x) => x.value);
    return h("div", { class: "shares" },
      h("div", { class: "donut-figure" + (total >= 10000 ? " is-wide" : "") }, ring(items.map((x) => [x.color, total ? x.value / total : 0]), 0.008), h("strong", {}, num(total) + unit)),
      h("ul", { class: "shares-list" }, items.map((x) => h("li", { class: x.color + (x.pick ? " is-pick" : "") },
        h("span", { class: "shares-label" }, x.label), h("strong", {}, pct(x.value, total)), h("small", {}, num(x.value) + unit), hit(x.pick, x.label + " " + num(x.value) + unit)))));
  }

  /** 表。columns = [{ label, cell(row), left }]。limit を超える分は、ボタンで全部出す。pick(row) があれば行を押せる。 */
  function table(cols, rows, limit, pick) {
    if (!rows.length) return h("p", { class: "empty-state" }, "この条件に当てはまるデータはありません。期間や条件を変えてください。");
    const body = h("tbody");
    const fill = (list) => body.replaceChildren(...list.map((r, i) =>
      h("tr", pick ? { class: "is-pick", onclick: () => pick(r) } : {}, cols.map((c, j) => h(j ? "td" : "th", { class: c.left ? "is-left" : null, scope: j ? null : "row" },
        pick && !j ? h("button", { type: "button", class: "link" }, c.cell(r, i)) : c.cell(r, i))))));
    fill(limit ? rows.slice(0, limit) : rows);
    const scroll = h("div", { class: "table-scroll" }, h("table", { class: "data-table" },
      h("thead", {}, h("tr", {}, cols.map((c) => h("th", { class: c.left ? "is-left" : null, scope: "col" }, c.label)))), body));
    if (!limit || rows.length <= limit) return scroll;
    const more = h("button", { type: "button", class: "btn btn-more", onclick: () => { fill(rows); more.remove(); } }, "すべて表示（" + num(rows.length) + "件）");
    return h("div", {}, scroll, more);
  }

  const put = (id, ...nodes) => document.getElementById(id).replaceChildren(...nodes.flat());
  const mainDaysOf = (meta) => String(meta.event_days).split("|");

  Object.assign(D, { num, pct, sum, daysOf, allDaysOf, md, periodFilter, periodOf, daysIn, userCounter, oneDay, pvCounter, photo, hit, metric, columns, pairs, legend, bars, barsTop, MAP, DROP, SITES, MAP_FUNCS, VISITORS, bothOf, donut, shares, table, put, mainDaysOf });
})();
