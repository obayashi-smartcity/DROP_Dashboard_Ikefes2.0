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

    function renderSpots() {
      const word = search.value.trim().toLowerCase();
      const ranked = users.keys("spot").map((name) => ({
        name, users: users.count("spot", name, period),
        page: pv("spot_page", name, period), map: pv("spot_map", name, period),
      })).filter((s) => s.users).sort((a, b) => b.users - a.users || b.page + b.map - a.page - a.map);
      ranked.forEach((s, i) => { s.rank = i + 1; });
      put("spots", D.table([
        { label: "スポット", cell: (s) => [h("span", { class: "rank" }, s.rank), s.name] },
        { label: "見た人", cell: (s) => h("strong", {}, num(s.users)) },
        { label: "詳細ページなどの閲覧", cell: (s) => num(s.page) },
        { label: "埋め込みMAPでの表示", cell: (s) => num(s.map) },
      ], ranked.filter((s) => s.name.toLowerCase().includes(word)), word ? 0 : 20, (s) => X.spot(s.name, period)));
    }

    function render(p) {
      period = p;
      const total = users.count("all", "all", p);
      const views = pv("all", "all", p);
      put("kpis",
        D.metric({ label: "利用者", value: total, unit: "人", sub: "端末ごとに1人と数えています", pick: () => X.users(p) }),
        D.metric({ label: "閲覧数", value: views, unit: "回" }),
        D.metric({ label: "見られたスポット", value: users.keys("spot").filter((k) => users.count("spot", k, p)).length, unit: "か所" }));
      const list = (dim) => users.keys(dim).map((key) => ({ label: key, value: users.count(dim, key, p), views: pv(dim, key, p) }))
        .filter((x) => x.value).sort((a, b) => b.value - a.value);
      put("funcs", D.bars(list("func").map((x) => ({ ...x, pick: () => X.func(x.label, p), text: D.pct(x.value, total) + "、閲覧 " + num(x.views) + "回" })), "c-access", "人"));
      put("devices", D.bars(list("device").map((x) => ({ ...x, pick: () => X.device(x.label, p), text: D.pct(x.value, total) + "、閲覧 " + num(x.views) + "回" })), "c-access", "人"));
      renderSpots();
    }

    search.oninput = renderSpots;
    D.periodFilter(document.getElementById("filter"), meta, render);
  });
})();
