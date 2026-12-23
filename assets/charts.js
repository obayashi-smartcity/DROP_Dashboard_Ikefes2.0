/** 共通：数字の表記、期間の絞り込み、グラフの部品 */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h } = D;

  const numberFormat = new Intl.NumberFormat("ja-JP");
  const num = (v) => (typeof v === "number" && isFinite(v) ? numberFormat.format(v) : "—");
  const pct = (a, b, digits = 0) => (b ? ((a / b) * 100).toFixed(digits) + "%" : "—");
  const sum = (list, f = (x) => x) => list.reduce((s, x) => s + f(x), 0);

  // ---- 日付・期間 ----

  /** 開始日から終了日までの "YYYY-MM-DD" の配列 */
  function daysOf(meta) {
    const days = [];
    for (let t = Date.parse(meta.start); t <= Date.parse(meta.end); t += 86400000) days.push(new Date(t).toISOString().slice(0, 10));
    return days;
  }
  const md = (ymd) => Number(ymd.slice(5, 7)) + "/" + Number(ymd.slice(8, 10));
  const weekday = (ymd) => "日月火水木金土"[new Date(ymd + "T00:00:00Z").getUTCDay()];

  /**
   * 期間の絞り込み。onChange({ from, to, has }) を、作ったときと変えたときに呼ぶ。
   * from / to は日付、has(日付) は期間に入るかどうか。
   */
  function periodFilter(mount, meta, onChange) {
    const days = daysOf(meta);
    const main = String(meta.event_days).split("|").map((d) => days.indexOf(d));
    const first = Math.min(...main), last = Math.max(...main), end = days.length - 1;
    const presets = [["全期間", 0, end], ["開催前", 0, first - 1], ["開催日", first, last], ["開催後", last + 1, end]];
    let from = 0, to = end;
    const buttons = presets.map(([label, a, b]) => h("button", { type: "button", class: "btn", onclick: () => set(a, b) }, label));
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

  /**
   * 期間内の利用者数（重複なし）を数える関数を作る。
   * users 表の days は「mask:端末数」の並び。mask は、来た日を日ごとのビットで表したもの。
   */
  function userCounter(rows, meta) {
    const days = daysOf(meta);
    const parsed = new Map(rows.map((r) => [r.dim + "\n" + r.key, String(r.days).split(" ").map((x) => x.split(":").map(Number))]));
    const count = (dim, key, period) => {
      let mask = 0;
      days.forEach((d, i) => { if (period.has(d)) mask |= 1 << i; });
      return sum(parsed.get(dim + "\n" + key) || [], ([m, n]) => (m & mask ? n : 0));
    };
    return { count, keys: (dim) => rows.filter((r) => r.dim === dim).map((r) => String(r.key)) };
  }
  const oneDay = (d) => ({ has: (x) => x === d });

  /** 期間内の閲覧数を数える関数を作る。pv 表は、日付の列にその日の閲覧数が入る。 */
  function pvCounter(rows) {
    const byKey = new Map(rows.map((r) => [r.dim + "\n" + r.key, r]));
    return (dim, key, period) => {
      const row = byKey.get(dim + "\n" + key);
      return row ? sum(Object.keys(row).filter((k) => /^\d{4}-/.test(k) && period.has(k)), (k) => row[k]) : 0;
    };
  }

  // ---- 部品 ----

  /** 押せる部品に重ねる透明なボタン。pick がなければ何も置かない。 */
  const hit = (pick, label) => (pick ? h("button", { type: "button", class: "hit", "aria-label": label + "の内訳を開く", onclick: pick }) : null);

  /** 画像。http(s) 以外の URL は使わない。 */
  const photo = (url, alt, cls) => (/^https?:\/\//.test(url) ? h("img", { src: url, alt, class: cls, loading: "lazy", onerror: (e) => e.target.classList.add("is-broken") }) : null);

  /** 数字のタイル。target があれば達成率の棒を付ける。 */
  function metric({ label, value, unit, sub, target, color, pick }) {
    const body = [
      h("span", { class: "metric-label" }, label),
      h("strong", { class: "metric-value" }, num(value)),
      h("span", { class: "metric-unit" }, unit),
      target ? h("div", { class: "progress metric-progress", "aria-hidden": "true" },
        h("div", { class: "progress-bar " + color, style: "width:" + Math.min(100, (value / target) * 100) + "%" })) : null,
      target ? h("span", { class: "metric-sub" }, "目標 " + num(target) + " の " + pct(value, target)) : null,
      sub ? h("span", { class: "metric-sub" }, sub) : null,
    ];
    return h("div", { class: "metric" + (pick ? " is-pick" : "") }, body, hit(pick, label + " " + num(value) + unit));
  }

  /** 日別の縦棒。days は日付の配列、value(日付) は値。値は棒の上に直接書く。pick(日付) は押したときの動き。 */
  function columns({ days, value, unit, color, mainDays = [], small, pick }) {
    const values = days.map(value);
    const max = Math.max(1, ...values);
    return h("ol", { class: "columns" + (small ? " is-small" : "") }, days.map((d, i) => {
      const main = mainDays.includes(d);
      return h("li", { class: "column" + (main ? " is-main" : "") + (pick && values[i] ? " is-pick" : ""), title: md(d) + "（" + weekday(d) + "）" + (main ? " 開催日" : "") + "：" + num(values[i]) + unit },
        h("span", { class: "column-plot" },
          h("span", { class: "column-value" + (values[i] ? "" : " is-zero") }, num(values[i])),
          h("span", { class: "column-bar " + color, style: "height:" + (values[i] / max) * 100 + "%" })),
        h("span", { class: "column-label" }, md(d), h("small", {}, weekday(d))),
        hit(pick && values[i] ? () => pick(d) : null, md(d) + " " + num(values[i]) + unit));
    }));
  }

  /** 横棒の一覧。items = [{ label, note, value, text, pick }]。並び順は呼び出し側で決める。full は棒が満杯になる値（省くと最大値）。 */
  function bars(items, color, unit, full) {
    if (!items.length) return h("p", { class: "empty-state" }, "この条件に当てはまるデータはありません。期間や条件を変えてください。");
    const max = full || Math.max(1, ...items.map((x) => x.value));
    return h("div", { class: "bars" }, items.map((x) =>
      h("div", { class: "bars-row" + (x.pick ? " is-pick" : ""), title: x.label + "：" + num(x.value) + unit },
        h("div", { class: "bars-label" }, x.label, x.note ? h("small", {}, x.note) : null),
        h("div", { class: "bar-track" }, h("span", { class: "bar-seg " + color, style: "width:" + (x.value / max) * 100 + "%" })),
        h("div", { class: "bars-value" }, h("strong", {}, num(x.value)), unit, x.text ? h("small", {}, x.text) : null),
        hit(x.pick, x.label + " " + num(x.value) + unit))));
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
      h("div", { class: "donut-figure" }, ring(items.map((x) => [x.color, total ? x.value / total : 0]), 0.008), h("strong", {}, num(total) + unit)),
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

  Object.assign(D, { num, pct, sum, daysOf, md, periodFilter, userCounter, oneDay, pvCounter, photo, hit, metric, columns, bars, donut, shares, table, put, mainDaysOf });
})();
