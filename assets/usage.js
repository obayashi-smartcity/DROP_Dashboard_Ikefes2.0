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

    // スポット別ランキングの項目。[dash_users.csv・dash_pv.csv の dim, 並べ替えの名前, 人数の見出し, 回数の見出し]。はじめは、みんまちDROPで見た人の多い順
    const SPOTS = [["spot_page", "みんまちDROP", "みんまちDROPで見た人", "みんまちDROPでの閲覧"], ["spot_map", "埋め込みMAP（リンク）", "埋め込みMAPで開いた人", "埋め込みMAPで開いた回数"],
      ["pin_spot", "埋め込みMAP（ピン）", "埋め込みMAPでピンを押した人", "ピンを押した回数"]];
    let sort = 0;

    function renderSpots() {
      put("spot-sorts", SPOTS.map(([, label], i) => h("button", { type: "button", class: "btn", "aria-pressed": String(i === sort), onclick: () => { sort = i; renderSpots(); } }, label + "の多い順")));
      const word = search.value.trim().toLowerCase();
      const ranked = [...new Set(SPOTS.flatMap(([dim]) => users.keys(dim)))].map((name) => ({ name, n: SPOTS.map(([dim]) => users.count(dim, name, period)), views: SPOTS.map(([dim]) => pv(dim, name, period)) }))
        .filter((s) => s.n.some(Boolean)).sort((a, b) => b.n[sort] - a.n[sort] || b.views[sort] - a.views[sort] || D.sum(b.n, Number) - D.sum(a.n, Number));
      ranked.forEach((s, i) => { s.rank = i + 1; });
      put("spot-total", num(ranked.length) + "か所");
      put("spots", D.table([
        { label: "スポット", cell: (s) => [h("span", { class: "rank" }, s.rank), s.name] },
        ...SPOTS.flatMap(([, , people, times], i) => [{ label: people, cell: (s) => h("strong", {}, num(s.n[i])) }, { label: times, cell: (s) => num(s.views[i]) }]),
      ], ranked.filter((s) => s.name.toLowerCase().includes(word)), word ? 0 : 20, (s) => X.spot(s.name, period, SPOTS[sort][0])));
    }

    function render(p) {
      period = p;
      const views = (dim, key) => "閲覧 " + num(pv(dim, key, p)) + "回";
      put("kpis",
        D.metric({ label: "利用者", value: users.count("all", "all", p), unit: "人", sub: views("all", "all"), pick: () => X.users(p) }),
        D.SITES.map((s) => D.metric({ label: s.key, value: users.count("site", s.key, p), unit: "人", sub: views("site", s.key), mark: s.color, pick: () => X.site(s.key, p) })),
        D.metric({ label: "両方を利用", value: D.bothOf(users, p), unit: "人", pick: () => X.both(p) }));
      put("funcs", D.SITES.map((s) => h("div", { class: "func-group" }, h("h3", {}, h("i", { class: "mark " + s.color }), s.key),
        D.bars(users.keys("func").filter((k) => D.MAP_FUNCS.includes(k) === (s.key === D.MAP)).map((key) => ({ label: key, value: users.count("func", key, p) }))
          .filter((x) => x.value).sort((a, b) => b.value - a.value)
          .map((x) => ({ ...x, text: D.pct(x.value, users.count("site", s.key, p)) + "、" + views("func", x.label), pick: () => X.func(x.label, p) })), s.color, "人"))));
      put("devices", X.devicePairs(p));
      renderSpots();
    }

    search.oninput = renderSpots;
    D.periodFilter(document.getElementById("filter"), meta, render);
  });
})();
