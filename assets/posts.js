/** 投稿・いいね！：投稿画面ごとの人数、投稿マップ、投稿の一覧（並べ替えがランキングを兼ねる） */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, num, put } = D;
  const PAGE_SIZE = 24;
  const SORTS = [["いいね！の多い順", (a, b) => b.likes - a.likes || b.pv - a.pv], ["閲覧の多い順", (a, b) => b.pv - a.pv || b.likes - a.likes],
    ["新しい順", (a, b) => (a.at < b.at ? 1 : -1)]];
  let map = null, layer = null;
  const normalize = (v) => String(v).normalize("NFKC").toLowerCase();

  /** 画像。http(s) 以外の URL は使わない。 */
  function photo(url, alt, cls) {
    return /^https?:\/\//.test(url) ? h("img", { src: url, alt, class: cls, loading: "lazy", onerror: (e) => e.target.classList.add("is-broken") }) : null;
  }
  const facts = (p) => h("p", { class: "post-facts" }, h("span", {}, "いいね！ ", h("strong", {}, num(p.likes))), h("span", {}, "閲覧 ", h("strong", {}, num(p.pv))));

  function card(p) {
    const image = photo(p.thumb, "", "post-photo");
    return h("article", { class: "post" },
      image && /^https?:\/\//.test(p.image) ? h("a", { href: p.image, target: "_blank", rel: "noopener noreferrer", "aria-label": "写真を大きく表示" }, image) : image,
      h("div", { class: "post-body" }, h("p", { class: "post-text" }, p.phrases.map((x) => h("span", {}, x))), p.spot ? h("p", { class: "post-spot" }, p.spot) : null,
        facts(p), h("p", { class: "post-meta" }, h("b", { title: p.account }, p.account), h("time", {}, p.day.replace(/-/g, "/")))));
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
      .bindPopup(() => card(p), { minWidth: 220, maxWidth: 220 }).addTo(layer));
    if (placed.length) {
      // 離れた場所の投稿に引っ張られないよう、中央の7割が入る範囲に合わせる
      const mid = (key) => { const v = placed.map((p) => p[key]).sort((a, b) => a - b); return [v[Math.floor((v.length - 1) * 0.15)], v[Math.ceil((v.length - 1) * 0.85)]]; };
      const [s, n] = mid("lat"), [w, e] = mid("lng");
      map.fitBounds([[s, w], [n, e]], { padding: [24, 24], maxZoom: 16 });
    }
  }

  D.start((t, meta) => {
    const all = t("posts").map((p) => ({
      ...p, account: String(p.account), phrases: String(p.text).split("\t"), day: String(p.at).slice(0, 10),
      search: normalize([p.text, p.account, p.spot].join("\t")),
    }));
    const search = document.getElementById("post-search");
    const kinds = ["すべて", ...new Set(all.map((p) => p.kind))];
    let period = null, kind = kinds[0], sort = 0, shown = PAGE_SIZE;

    put("kpis",
      D.metric({ label: "投稿", value: meta.posts, unit: "件" }),
      D.metric({ label: "投稿した人", value: meta.posters, unit: "人" }),
      D.metric({ label: "今年の投稿へのいいね！", value: meta.likes, unit: "件", sub: "昨年の投稿へは " + num(meta.likes_past) + "件" }));
    put("funnel", D.funnel(t("funnel").filter((r) => r.funnel === "post"), "c-post"));
    put("hidden-note", "非公開の投稿 " + num(meta.posts_hidden) + "件は、件数にだけ含め、地図と一覧には出していません。");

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
    search.oninput = () => { shown = PAGE_SIZE; render(); };
    D.periodFilter(document.getElementById("filter"), meta, (p) => { period = p; shown = PAGE_SIZE; render(); });
  });
})();
