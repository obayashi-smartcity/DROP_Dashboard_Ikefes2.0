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

    // スポット別ランキング。ボタン1つにつき、1つの数え方だけを棒グラフで見せる。[ボタンの名前, dash_users.csv・dash_pv.csv の dim, 色, 数え方の説明]
    const SPOTS = [
      ["みんまちDROPのスポット詳細の閲覧数順", "spot_page", "c-site", "みんまちDROPのスポット詳細画面を閲覧した回数と、閲覧した人数です。"],
      ["イケフェス公式からの流入数順", "spot_map", "c-map", "スポットを指定したリンク（URLに event_id が付いたもの）から、埋め込みMAPを開いた回数と、開いた人数です。イケフェス公式ページの各スポットのリンクが中心で、検索やSNSなどから直接開いた分も少し含みます。"],
      ["埋め込みMAP内のスポットタップ数順", "pin_spot", "c-map", "埋め込みMAPの中で、スポットのピンをタップ（クリック）した回数と、タップした人数です。同じピンをもう一度タップした分も数えています。リンクから開いたときに自動で表示された分は入りません。"],
    ];
    let view = 0, wide = false;   // wide：全スポットを表示しているか

    function renderSpots() {
      const [, dim, color, about] = SPOTS[view], word = search.value.trim().toLowerCase();
      put("spot-sorts", SPOTS.map(([label], i) => h("button", { type: "button", class: "btn", "aria-pressed": String(i === view), onclick: () => { view = i; renderSpots(); } }, label)));
      put("spot-about", about);
      const ranked = users.keys(dim).map((name) => ({ name, n: users.count(dim, name, period), times: pv(dim, name, period) })).filter((s) => s.times).sort((a, b) => b.times - a.times || b.n - a.n);
      ranked.forEach((s, i) => { s.rank = i + 1; });
      put("spot-total", num(ranked.length) + "か所");
      const found = ranked.filter((s) => s.name.toLowerCase().includes(word)), shown = word || wide ? found : found.slice(0, 20);
      put("spots", D.bars(shown.map((s) => ({ label: s.rank + ". " + s.name, value: s.times, text: num(s.n) + "人", pick: () => X.spot(s.name, period, dim, true) })), color, "回", ranked.length ? ranked[0].times : 1));
      put("spot-more", shown.length < found.length ? [h("button", { type: "button", class: "btn btn-more", onclick: () => { wide = true; renderSpots(); } }, "すべて表示（" + num(found.length) + "件）")] : []);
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
