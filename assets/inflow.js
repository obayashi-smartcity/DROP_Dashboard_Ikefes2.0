/** 流入分析：新しい利用者（first_visit）の日別、流入の種類、埋め込みMAPからの流入、流入元 */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, num, put } = D;
  const ALL = "すべて";
  const DUPLICATE = "集計対象外（重複）";   // 別タブで開いて2回目の新規として数えられた分。Tableau と同じく除く

  D.start((t, meta) => {
    const rows = t("inflow");
    const X = D.drill(t, meta);
    const count = (list) => D.sum(list, (r) => r.users);
    /** 同じ値の行をまとめ、人数の多い順に並べる */
    const groupBy = (list, keyOf) => {
      const m = new Map();
      list.forEach((r) => { const k = keyOf(r); m.set(k, { ...r, users: (m.get(k)?.users || 0) + r.users }); });
      return [...m.values()].sort((a, b) => b.users - a.users);
    };
    const { isMap } = X;   // 埋め込みMAPに着地した人は、流入の種類・流入元とは別に数える
    const kinds = [ALL, ...groupBy(rows.filter((r) => r.category !== DUPLICATE && !isMap(r)), (r) => r.category).map((r) => r.category)];
    let list = [], kind = ALL, period = null;

    function renderSources() {
      put("source-kinds", kinds.map((k) => h("button", { type: "button", class: "btn", "aria-pressed": String(k === kind), onclick: () => { kind = k; renderSources(); } }, k)));
      put("sources", D.table([
        { label: "流入元", cell: (r) => r.source || "（説明なし）" },
        { label: "種類", left: true, cell: (r) => r.category },
        { label: "人数", cell: (r) => h("strong", {}, num(r.users)) },
      ], groupBy(list.filter((r) => !isMap(r) && (kind === ALL || r.category === kind)), (r) => r.category + "\n" + r.source), 15, (r) => X.inflow(period, { map: false, category: r.category, source: r.source })));
    }

    D.periodFilter(document.getElementById("filter"), meta, (p) => {
      period = p;
      const inPeriod = rows.filter((r) => p.has(r.date));
      list = inPeriod.filter((r) => r.category !== DUPLICATE);
      const total = count(list);
      put("total", num(total) + "人");
      put("duplicate", "別タブで開いて重複した " + num(count(inPeriod) - total) + "人は除いています。");
      put("daily", D.columns({ days: p.days, mainDays: D.mainDaysOf(meta), unit: "人", color: "c-access", value: (d) => count(list.filter((r) => r.date === d)),
        pick: (d) => X.inflow({ from: d, to: d, days: [d], has: (x) => x === d }) }));
      const map = list.filter(isMap), site = list.filter((r) => !isMap(r));
      put("groups-total", "埋め込みMAPを除く " + num(count(site)) + "人");
      put("groups", D.bars(groupBy(site, (r) => r.category).map((r) => ({ label: r.category, value: r.users, text: D.pct(r.users, count(site)), pick: () => X.inflow(p, { map: false, category: r.category }) })), "c-access", "人"));
      put("map-total", num(count(map)) + "人");
      put("map", D.bars(groupBy(map, (r) => r.entry).map((r) => ({ label: r.entry, value: r.users, text: D.pct(r.users, count(map)), pick: () => X.inflow(p, { map: true, entry: r.entry }) })), "c-access", "人"));
      renderSources();
    });
  });
})();
