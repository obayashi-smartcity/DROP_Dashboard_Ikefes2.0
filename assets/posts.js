/** 投稿・いいね！：投稿マップ、投稿の一覧（並べ替えがランキングを兼ねる）、昨年の建物ホストの投稿の比較 */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, num, put } = D;
  const PAGE_SIZE = 24;
  const SORTS = [["いいね！の多い順", (a, b) => b.likes - a.likes || b.pv - a.pv], ["閲覧の多い順", (a, b) => b.pv - a.pv || b.likes - a.likes],
    ["新しい順", (a, b) => (a.at < b.at ? 1 : -1)]];
  let map = null, layer = null;
  const formatTime = (at) => D.md(at) + "（" + "日月火水木金土"[new Date(at.slice(0, 10) + "T00:00:00Z").getUTCDay()] + "） " + at.slice(11, 16);
  const normalize = (v) => String(v).normalize("NFKC").toLowerCase();

  const { photo } = D;
  let X = null;
  const author = (p) => (p.who ? X.nameOf(p.who, p.account) : p.account);
  const facts = (p) => h("span", { class: "post-facts" }, h("span", {}, "いいね！ ", h("strong", {}, num(p.likes))), h("span", {}, "閲覧 ", h("strong", {}, num(p.pv))));

  const dateTime = (p) => h("time", {}, p.when);
  const text = (p) => h("p", { class: "post-text" }, p.phrases.map((x) => h("span", {}, x)));

  /** 昨年の建物ホストの投稿の、昨年と今年の数 */
  const pastFacts = (p) => h("span", { class: "post-years" }, [["今年", "2026"], ["昨年", "2025"]].map(([label, y]) => h("span", {}, h("b", {}, label), " 閲覧 ", h("strong", {}, num(p["pv_" + y])), "　いいね！ ", h("strong", {}, num(p["likes_" + y])))));

  function card(p) {
    return h("button", { type: "button", class: "post", title: "写真を大きく表示", onclick: () => openPost(p) },
      h("span", { class: "post-media" }, photo(p.thumb, "", "post-photo")),
      h("span", { class: "post-body" }, h("strong", {}, author(p)), dateTime(p),
        h("span", { class: "post-text" }, p.phrases.map((x) => h("span", {}, x))), p.past ? pastFacts(p) : facts(p)));
  }

  /** 元の画像を、縦横比を保ったままモーダルで見せる。読み込めないときは小さい画像を使う。 */
  function openPost(p) {
    const image = photo(p.image, p.account + "の投稿写真", "") || photo(p.thumb, p.account + "の投稿写真", "");
    if (image) image.onerror = () => { image.onerror = null; image.src = p.thumb; };
    put("post-dialog-body", h("div", { class: "post-dialog-media" }, image),
      h("div", { class: "post-dialog-text" }, h("strong", {}, author(p)), dateTime(p), text(p), p.spot ? h("p", { class: "post-spot" }, p.spot) : null, p.past ? pastFacts(p) : facts(p),
        p.who ? h("button", { type: "button", class: "btn", onclick: () => { document.getElementById("post-dialog").close(); X.person(p.who); } }, "この人のまとめを見る") : null));
    document.getElementById("post-dialog").showModal();
  }

  function drawMap(posts) {
    const box = document.getElementById("map");
    if (!window.L) { box.replaceChildren(h("p", { class: "empty-state" }, "地図の部品を読み込めませんでした。通信環境を確認して、再読込してください。")); return; }
    const c = D.config.map || {};
    if (!map) {
      map = L.map(box, { scrollWheelZoom: false }).setView([34.686, 135.503], 14);
      L.tileLayer(c.tile + (c.cartoApiKey ? "?key=" + encodeURIComponent(c.cartoApiKey) : ""), { attribution: c.attribution, maxZoom: 19 }).addTo(map);
    }
    if (layer) layer.remove();
    layer = L.layerGroup().addTo(map);
    const placed = posts.filter((p) => typeof p.lat === "number" && typeof p.lng === "number" && p.lat && p.lng);
    placed.forEach((p) => L.circleMarker([p.lat, p.lng], { radius: 7, color: "#fff", weight: 2, fillColor: "#7a58b0", fillOpacity: 0.85 })
      .on("click", () => openPost(p)).addTo(layer));
    if (placed.length) {
      // 離れた場所の投稿に引っ張られないよう、中央の7割が入る範囲に合わせる
      const mid = (key) => { const v = placed.map((p) => p[key]).sort((a, b) => a - b); return [v[Math.floor((v.length - 1) * 0.15)], v[Math.ceil((v.length - 1) * 0.85)]]; };
      const [s, n] = mid("lat"), [w, e] = mid("lng");
      map.fitBounds([[s, w], [n, e]], { padding: [24, 24], maxZoom: 16 });
    }
  }

  /** 昨年の建物ホストの投稿：昨年と今年の比較、日別の閲覧、一覧 */
  function drawPast(t) {
    const total = new Map(t("past_hosts_total").map((r) => [r.label, r]));
    const span = (y) => { const [a, b] = ["開始日", "終了日"].map((k) => D.md(String(total.get(k)[y]))); return a + "〜" + b + "（" + total.get("日数")[y] + "日間）"; };
    const rows = [...total.values()].filter((r) => !["投稿", "開始日", "終了日", "日数"].includes(r.label));
    put("past-count", num(total.get("投稿").y2026) + "件");
    put("past-total", D.table([
      { label: "", cell: (r) => r.label }, { label: "昨年 " + span("y2025"), cell: (r) => [h("strong", {}, num(r.y2025)), r.unit] }, { label: "今年 " + span("y2026"), cell: (r) => [h("strong", {}, num(r.y2026)), r.unit] },
    ], rows, 0));
    const most = total.get("1人が付けた最多のいいね！").y2026, likes = total.get("いいね！").y2026;
    put("past-note", "運営を除いています。今年は期間が2日短いことに注意してください。" + (most > likes / 2 ? "今年のいいね！" + num(likes) + "件のうち " + num(most) + "件は、1人が付けたものです。" : ""));

    const views = t("past_hosts_views").map((r) => ({ ...r, date: String(r.date) })), of = (test) => D.sum(views.filter(test), (r) => r.views);
    const chart = (label, y) => h("div", { class: "mini" }, h("h3", {}, label, h("small", {}, "回")),
      D.columns({ days: D.daysOf({ start: total.get("開始日")[y], end: total.get("終了日")[y] }), unit: "回", color: "c-post", small: true, value: (d) => of((r) => r.date === d) }));
    put("past-days", chart("昨年の日別の閲覧", "y2025"), chart("今年の日別の閲覧", "y2026"));
    const now = views.filter((r) => r.from), names = [...new Set(now.map((r) => r.from))];
    put("past-from", D.bars(names.map((k) => [k, of((r) => r.from === k)]).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([label, value]) => ({ label, value, text: D.pct(value, D.sum(now, (r) => r.views)) })), "c-post", "回"));

    const list = t("past_hosts").map((p) => ({ ...p, past: true, account: String(p.account), phrases: String(p.text).split("\t"), when: String(p.at).slice(0, 4) + "/" + formatTime(String(p.at)) }));
    const ORDER = [["今年の閲覧の多い順", "pv_2026"], ["昨年の閲覧の多い順", "pv_2025"], ["今年のいいね！の多い順", "likes_2026"], ["昨年のいいね！の多い順", "likes_2025"]];
    let key = ORDER[0][1], shown = 8;
    const draw = () => {
      put("past-sorts", ORDER.map(([label, k]) => h("button", { type: "button", class: "btn", "aria-pressed": String(k === key), onclick: () => { key = k; draw(); } }, label)));
      put("past-list", [...list].sort((a, b) => b[key] - a[key] || b.pv_2026 - a.pv_2026 || b.pv_2025 - a.pv_2025).slice(0, shown).map(card));
      put("past-more", shown < list.length ? [h("button", { type: "button", class: "btn btn-more", onclick: () => { shown = list.length; draw(); } }, "すべて表示（" + num(list.length) + "件）")] : []);
    };
    draw();
  }

  D.start((t, meta) => {
    X = D.drill(t, meta);
    const all = t("posts").map((p) => ({
      ...p, who: X.posts.get(p.no).who, account: String(p.account), phrases: String(p.text).split("\t"), day: String(p.at).slice(0, 10), when: formatTime(String(p.at)),
      search: normalize([p.text, p.account, p.spot].join("\t")),
    }));
    const dialog = document.getElementById("post-dialog");
    document.getElementById("post-dialog-close").onclick = () => dialog.close();
    dialog.onclick = (e) => { if (e.target === dialog) dialog.close(); };
    const search = document.getElementById("post-search");
    const kinds = ["すべて", ...new Set(all.map((p) => p.kind))];
    let period = null, kind = kinds[0], sort = 0, shown = PAGE_SIZE;

    put("kpis",
      D.metric({ label: "投稿", value: meta.posts, unit: "件", pick: () => X.acts("投稿", "投稿", X.actsIn("投稿", X.everyDay)) }),
      D.metric({ label: "投稿した人", value: meta.posters, unit: "人", pick: () => X.people("投稿した人", X.all.filter((p) => p.acts["投稿"].length), { color: "c-post" }) }),
      D.metric({ label: "今年の投稿へのいいね！", value: meta.likes, unit: "件", pick: () => X.acts("今年の投稿へのいいね！", "いいね！", X.actsIn("いいね！", X.everyDay)) }));
    put("hidden-note", "非公開の投稿 " + num(meta.posts_hidden) + "件は、件数にだけ含め、地図と一覧には出していません。" + X.DUP_NOTE);

    const choice = (items, current, pick) => items.map((label, i) =>
      h("button", { type: "button", class: "btn", "aria-pressed": String(current(label, i)), onclick: () => { pick(label, i); shown = PAGE_SIZE; render(); } }, label));
    function render(redraw = true) {
      put("kinds", choice(kinds, (k) => k === kind, (k) => { kind = k; }));
      put("sorts", choice(SORTS.map((s) => s[0]), (_, i) => i === sort, (_, i) => { sort = i; }));
      const words = normalize(search.value).split(/\s+/).filter(Boolean);
      const list = all.filter((p) => period.has(p.day) && (kind === kinds[0] || p.kind === kind) && words.every((w) => p.search.includes(w))).sort(SORTS[sort][1]);
      put("count", num(list.length) + "件");
      put("list", list.length ? list.slice(0, shown).map(card) : h("p", { class: "empty-state" }, "この条件に当てはまる投稿はありません。期間や検索語を変えてください。"));
      put("more", list.length > shown ? [h("button", { type: "button", class: "btn btn-more", onclick: () => { shown += PAGE_SIZE; render(false); } }, "さらに表示（残り" + num(list.length - shown) + "件）")] : []);
      // 枠が表示されてから描く（読み込み中は枠が隠れていて、大きさが決まらないため）
      if (redraw) setTimeout(() => { drawMap(list); map && map.invalidateSize(); }, 0);
    }
    drawPast(t);
    search.oninput = () => { shown = PAGE_SIZE; render(); };
    D.periodFilter(document.getElementById("filter"), meta, (p) => { period = p; shown = PAGE_SIZE; render(); });
  });
})();
