/** ページ利用：分類別の利用者と閲覧数、端末、スポット別ランキング */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, num, put } = D;

  D.start((t, meta) => {
    const users = D.userCounter(t("users"), meta);
    const pv = D.pvCounter(t("pv"));
    const X = D.drill(t, meta);
    const search = document.getElementById("spot-search");
    let period = null;

    const SORTS = D.SITES.map((s) => s.key).reverse();   // 並べ替え（はじめは、みんまちDROPで見た人の多い順）
    let sort = SORTS[0];

    function renderSpots() {
      put("spot-sorts", SORTS.map((k) => h("button", { type: "button", class: "btn", "aria-pressed": String(k === sort), onclick: () => { sort = k; renderSpots(); } }, k + "の多い順")));
      const word = search.value.trim().toLowerCase(), by = sort === D.MAP ? ["map", "site"] : ["site", "map"];
      const ranked = [...new Set([...users.keys("spot_page"), ...users.keys("spot_map")])].map((name) => ({
        name, site: users.count("spot_page", name, period), map: users.count("spot_map", name, period),
        siteViews: pv("spot_page", name, period), mapViews: pv("spot_map", name, period),
      })).filter((s) => s.site || s.map).sort((a, b) => b[by[0]] - a[by[0]] || b[by[0] + "Views"] - a[by[0] + "Views"] || b[by[1]] - a[by[1]]);
      ranked.forEach((s, i) => { s.rank = i + 1; });
      put("spot-total", num(ranked.length) + "か所");
      put("spots", D.table([
        { label: "スポット", cell: (s) => [h("span", { class: "rank" }, s.rank), s.name] },
        { label: "埋め込みMAPで見た人", cell: (s) => h("strong", {}, num(s.map)) },
        { label: "埋め込みMAPでの表示", cell: (s) => num(s.mapViews) },
        { label: "みんまちDROPで見た人", cell: (s) => h("strong", {}, num(s.site)) },
        { label: "みんまちDROPでの閲覧", cell: (s) => num(s.siteViews) },
      ], ranked.filter((s) => s.name.toLowerCase().includes(word)), word ? 0 : 20, (s) => X.spot(s.name, period, sort)));
    }

    function render(p) {
      period = p;
      const views = (dim, key) => "閲覧 " + num(pv(dim, key, p)) + "回";
      put("kpis",
        D.metric({ label: "利用者", value: users.count("all", "all", p), unit: "人", sub: views("all", "all"), pick: () => X.users(p) }),
        D.SITES.map((s) => D.metric({ label: s.key, value: users.count("site", s.key, p), unit: "人", sub: views("site", s.key), mark: s.color, pick: () => X.site(s.key, p) })),
        D.metric({ label: "両方を利用", value: D.bothOf(users, p), unit: "人", pick: () => X.both(p) }));
      put("funcs", D.SITES.map((s) => h("div", { class: "func-group" }, h("h3", {}, h("i", { class: "mark " + s.color }), s.key),
        D.bars(users.keys("func").filter((k) => (k === "埋め込みMAP利用") === (s.key === D.MAP)).map((key) => ({ label: key === "埋め込みMAP利用" ? "地図の表示" : key, key, value: users.count("func", key, p) }))
          .filter((x) => x.value).sort((a, b) => b.value - a.value)
          .map((x) => ({ ...x, text: D.pct(x.value, users.count("site", s.key, p)) + "、" + views("func", x.key), pick: () => X.func(x.key, p) })), s.color, "人"))));
      put("devices", X.devicePairs(p));
      renderSpots();
    }

    search.oninput = renderSpots;
    D.periodFilter(document.getElementById("filter"), meta, render);
  });
})();
