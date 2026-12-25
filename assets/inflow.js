/** 流入分析：新しい利用者（first_visit）の日別、流入の種類、埋め込みMAPへの流入、埋め込みMAPからの移動、スポット別の流入、流入元 */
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
    const users = D.userCounter(t("users"), meta), pv = D.pvCounter(t("pv"));
    const clicks = t("map_clicks");
    let list = [], kind = ALL, period = null;

    // リンク先が ComingSoonページだったときのクリック。期間の前の参考値なので、期間の絞り込みでは変えない
    const SOON = "ComingSoonページ", soon = clicks.find((r) => r.link === SOON && r.kind === "合計"), soonDays = clicks.filter((r) => r.link === SOON && r.kind === "日").map((r) => String(r.key)).sort();
    put("soon", D.metric({ label: SOON + "への移動", value: soon.clicks, unit: "回", sub: num(soon.users) + "人", pick: () => X.clicks(SOON) }));
    put("soon-days", D.md(soonDays[0]) + "〜" + D.md(soonDays[soonDays.length - 1]) + " 11:13");

    // スポット別の流入。[見出し, dash_users.csv・dash_pv.csv の dim, 合計の dim と key, 色]
    const FLOWS = [["イケフェス公式 → 埋め込みMAP", "spot_map", ["func", D.MAP_FUNCS[0]], "c-map"], ["埋め込みMAP → みんまちDROP", "moved_spot", ["moved", "all"], "c-site"]];
    const search = document.getElementById("flow-search");
    let flow = 0, wide = false;   // wide：全スポットを表示しているか

    function renderFlow() {
      const word = search.value.trim().toLowerCase(), other = 1 - flow;
      put("flow-sorts", FLOWS.map(([label], i) => h("button", { type: "button", class: "btn", "aria-pressed": String(i === flow), onclick: () => { flow = i; renderFlow(); } }, label + "の多い順")));
      const spots = [...new Set(FLOWS.flatMap(([, dim]) => users.keys(dim)))].map((name) => ({ name, n: FLOWS.map(([, dim]) => users.count(dim, name, period)), views: FLOWS.map(([, dim]) => pv(dim, name, period)) }))
        .filter((s) => s.n[0] || s.n[1]).sort((a, b) => b.n[flow] - a.n[flow] || b.views[flow] - a.views[flow] || b.n[other] - a.n[other]);
      spots.forEach((s, i) => { s.rank = i + 1; });
      const all = { name: "合計（重複なし）", n: FLOWS.map(([, , whole]) => users.count(...whole, period)), views: FLOWS.map(([, , whole]) => pv(...whole, period)) };
      put("flow-total", num(spots.length) + "か所");
      put("flow-sum", FLOWS.map(([label, , , color], i) => h("p", {}, h("i", { class: "mark " + color }), label, "　合計（重複なし） ", h("strong", {}, num(all.n[i])), "人　", num(all.views[i]) + "回")));
      const found = spots.filter((s) => s.name.toLowerCase().includes(word)), shown = word || wide ? found : found.slice(0, 20);
      put("flow", shown.length ? D.pairs(shown.map((s) => ({ label: s.rank + ". " + s.name,
        parts: FLOWS.map(([key, dim, , color], i) => ({ key, color, value: s.n[i], text: num(s.views[i]) + "回", pick: () => X.spot(s.name, period, dim) })) })), "人") : D.bars([]));
      put("flow-more", shown.length < found.length ? [h("button", { type: "button", class: "btn btn-more", onclick: () => { wide = true; renderFlow(); } }, "すべて表示（" + num(found.length) + "件）")] : []);
      put("flow-csv", X.csvButton("スポット別の流入_" + period.from + "_" + period.to, [["スポット", (s) => s.name], ...FLOWS.flatMap(([label], i) => [[label + "（人）", (s) => s.n[i]], [label + "（回）", (s) => s.views[i]]])], [all, ...spots]));
    }
    search.oninput = renderFlow;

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
      put("daily", D.columns({ days: p.days, mainDays: D.mainDaysOf(meta), unit: "人", value: (d) => count(list.filter((r) => r.date === d)),
        series: D.SITES.map((s) => ({ ...s, value: (d) => count(list.filter((r) => r.date === d && isMap(r) === (s.key === D.MAP))) })),
        pick: (d) => X.inflow({ from: d, to: d, days: [d], has: (x) => x === d }) }));
      const map = list.filter(isMap), site = list.filter((r) => !isMap(r));
      put("groups-total", "埋め込みMAPを除く " + num(count(site)) + "人");
      put("groups", D.bars(groupBy(site, (r) => r.category).map((r) => ({ label: r.category, value: r.users, text: D.pct(r.users, count(site)), pick: () => X.inflow(p, { map: false, category: r.category }) })), "c-site", "人"));
      put("map-total", num(count(map)) + "人");
      put("map", D.bars(groupBy(map, (r) => r.entry).map((r) => ({ label: r.entry, value: r.users, text: D.pct(r.users, count(map)), pick: () => X.inflow(p, { map: true, entry: r.entry }) })), "c-map", "人"));
      put("map-users", X.links([["埋め込みMAPの利用者（以前から使っている人も入れた数）", users.count("site", D.MAP, p), "人", () => X.site(D.MAP, p)]]));
      const pages = pv("func", "スポット閲覧", p), moved = users.count("moved", "all", p), linked = D.sum(clicks.filter((r) => r.link === "スポット詳細" && r.kind === "日" && p.has(String(r.key))), (r) => r.clicks);
      put("moved", D.metric({ label: "移動した人", value: moved, unit: "人", sub: "みんまちDROPの利用者の " + D.pct(moved, users.count("site", D.DROP, p)), pick: () => X.moved(p) }),
        D.metric({ label: "スポット詳細の全閲覧数", value: pages, unit: "回", sub: "うち埋め込みMAPから " + num(pv("moved", "all", p)) + "回（" + D.pct(pv("moved", "all", p), pages) + "）", pick: () => X.pages(p) }),
        D.metric({ label: "「Read more」のクリック", value: linked, unit: "回", pick: linked ? () => X.clicks("スポット詳細", p) : null }));
      renderFlow();
      renderSources();
    });
  });
})();
