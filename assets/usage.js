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

    // スポット別ランキング。上のボタンで見るものを選び、スポットごとに2〜3本の棒を並べる。並び順のボタンは、出している棒と同じ
    const SEEN_NOTE = "「みんまちDROP（スポット詳細）」は、スポット詳細画面を閲覧した分です。「埋め込みMAP（イケフェス公式から）」は、スポットを指定したリンク（URLに event_id が付いたもの）から開いた分で、検索やSNSなどから直接開いた分も少し含みます。「埋め込みMAP（スポットをタップ）」は、地図の中でスポットのピンをタップ（クリック）した分です。";
    const VIEWS = [
      { label: "見た人", unit: "人", bars: X.SEEN, note: SEEN_NOTE },
      { label: "見られた回数", unit: "回", bars: X.SEEN, note: SEEN_NOTE + "同じ人がもう一度見た分も数えています。" },
      { label: "流入経路", unit: "人", bars: X.FLOWS, times: true, note: X.FLOW_NOTE + "棒の長さは人数で、回数を横に書いています。" },
    ];
    let view = VIEWS[0], sort = 0, wide = false;   // wide：全スポットを表示しているか

    function renderSpots() {
      const word = search.value.trim().toLowerCase(), of = view.unit === "回" ? pv : (dim, key, p) => users.count(dim, key, p);
      const buttons = (list, on, pick) => list.map((label, i) => h("button", { type: "button", class: "btn", "aria-pressed": String(i === on), onclick: () => { pick(i); renderSpots(); } }, label));
      put("spot-views", buttons(VIEWS.map((v) => v.label), VIEWS.indexOf(view), (i) => { view = VIEWS[i]; sort = 0; }));
      put("spot-sorts", buttons(view.bars.map(([label]) => label + "の多い順"), sort, (i) => { sort = i; }));
      put("spot-about", view.note);
      const ranked = [...new Set(view.bars.flatMap(([, dim]) => users.keys(dim)))].map((name) => ({ name, n: view.bars.map(([, dim]) => of(dim, name, period)) }))
        .filter((s) => s.n.some(Boolean)).sort((a, b) => b.n[sort] - a.n[sort] || D.sum(b.n, Number) - D.sum(a.n, Number));
      ranked.forEach((s, i) => { s.rank = i + 1; });
      put("spot-total", num(ranked.length) + "か所");
      const found = ranked.filter((s) => s.name.toLowerCase().includes(word)), shown = word || wide ? found : found.slice(0, 20);
      put("spots", shown.length ? D.pairs(shown.map((s) => ({ label: s.rank + ". " + s.name, parts: view.bars.map(([key, dim, color], i) => ({
        key, color, value: s.n[i], text: view.times ? num(pv(dim, s.name, period)) + "回" : "", pick: s.n[i] ? () => X.spot(s.name, period, dim, view.unit === "回") : null })) })), view.unit) : D.bars([]));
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
