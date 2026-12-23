/** ファネル：段階ごとの人数と割合を、富山・目安と並べる。新規だけ／建物ホストを除く、に切り替えられる */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, num, pct, put, sum } = D;

  D.start((t, meta) => {
    const X = D.drill(t, meta);
    const access = D.userCounter(t("users"), meta).count("all", "all", X.everyDay);
    const reference = new Map(t("reference").map((r) => [r.stage, r]));   // 富山の実績と目安（手書きの表）
    const has = (type) => (p) => p.acts[type].length > 0;
    const isNew = (p) => p.when === "新規";
    const posts = (list) => sum(list, (p) => p.acts["投稿"].length);
    const openPosts = (title, list) => X.acts(title, "投稿", list.flatMap((p) => p.acts["投稿"]));
    let onlyNew = false, noHost = false;

    // of：前の段階に対する割合の分母。avg は1人あたりの件数
    const STAGES = [
      { key: "access", label: "利用者", unit: "人", color: "c-access" },
      { key: "signup", label: "アカウント登録", unit: "人", color: "c-signup", test: isNew, of: "access", ofLabel: "利用者" },
      { key: "stampers", label: "スタンプを押した人", unit: "人", color: "c-stamp", test: has("スタンプ"), of: "signup", ofLabel: "登録者" },
      { key: "posters", label: "投稿した人", unit: "人", color: "c-post", test: has("投稿"), of: "signup", ofLabel: "登録者" },
      { key: "posts", label: "投稿", unit: "件", color: "c-post", test: has("投稿"), of: "posters", avg: true },
      { key: "survey", label: "アンケート回答者", unit: "人", color: "c-access", test: X.applied, of: "signup", ofLabel: "登録者" },
    ];
    const scopeText = () => [onlyNew ? "新規だけ" : "新規と既存", noHost ? "建物ホストを除く" : "建物ホストを含む"].join("、");
    const members = (s) => X.all.filter((p) => s.test(p) && (!onlyNew || isNew(p)) && (!noHost || p.kind !== "建物ホスト"));
    const open = (s, title, list) => (s.key === "posts" ? openPosts(title, list) : s.key === "survey" ? X.survey(title, list) : X.people(title, list, { color: s.color }));
    const rate = (s, v) => (!s.of ? "" : s.avg ? "1人あたり " + (v[s.of] ? (v[s.key] / v[s.of]).toFixed(2) : "—") + "件" : s.ofLabel + "の " + pct(v[s.key], v[s.of], 1));

    function render() {
      const choice = (id, labels, now, set) => put(id, labels.map((label, i) =>
        h("button", { type: "button", class: "btn", "aria-pressed": String(now === !!i), onclick: () => { set(!!i); render(); } }, label)));
      choice("scope", ["新規と既存", "新規だけ"], onlyNew, (v) => { onlyNew = v; });
      choice("host", ["建物ホストを含む", "建物ホストを除く"], noHost, (v) => { noHost = v; });
      put("scope-text", scopeText());

      const now = { access }, toyama = {};
      STAGES.forEach((s) => {
        if (s.test) now[s.key] = s.key === "posts" ? posts(members(s)) : members(s).length;
        toyama[s.key] = reference.get(s.key).toyama;
      });
      const share = (s, v) => (s.of ? v[s.key] / (v[s.of] || 1) : 0);
      const target = (s) => reference.get(s.key).target;
      put("stages", h("ol", { class: "stages" }, STAGES.map((s) => {
        const max = Math.max(share(s, now), share(s, toyama), s.of ? target(s) : 0) || 1;
        const line = (name, v, color) => h("div", { class: "stage-line" }, h("span", { class: "stage-name" }, name),
          h("span", { class: "stage-value" }, h("strong", {}, num(v[s.key])), s.unit),
          h("span", { class: "stage-track" }, s.of ? h("span", { class: "bar-seg " + color, style: "width:" + (share(s, v) / max) * 100 + "%" }) : null,
            s.of ? h("span", { class: "stage-target", style: "left:" + (target(s) / max) * 100 + "%", title: "目安" }) : null),
          h("span", { class: "stage-rate" }, rate(s, v)));
        const goal = !s.of ? num(target(s)) + s.unit : s.avg ? "1人あたり " + target(s) + "件" : s.ofLabel + "の " + pct(target(s), 1);
        const pick = s.test ? () => open(s, s.label + "（" + scopeText() + "）", members(s)) : () => X.users();
        return h("li", { class: "stage is-pick" }, h("div", { class: "stage-head" }, h("h3", {}, s.label), h("small", {}, "目安 " + goal)),
          line("イケフェス", now, s.color), line("富山", toyama, "c-reference"), D.hit(now[s.key] ? pick : null, s.label));
      })));
      put("rate-note", "棒は割合、縦の線は目安です。登録者は、期間中に新しく登録した人だけです。",
        onlyNew ? "" : "「新規と既存」では、スタンプ・投稿・アンケートに以前からの会員も入るため、登録者に対する割合が高く出ます。",
        "利用者は大半がログインしていないため、切り替えても変わりません。富山は、新規・既存と建物ホストを分けていない数字です。");
    }

    // ---- 内訳の表 ----
    const HOST = (p) => p.kind === "建物ホスト";
    const LOGIN = { key: "login", label: "ログインした会員", unit: "人", color: "c-access", test: (p) => p.visits.length > 0 };
    const rows = [LOGIN, ...STAGES.slice(1)].flatMap((s) => [["合計", () => true, true], ["一般", (p) => !HOST(p)], ["建物ホスト", HOST]].map(([kind, test, lead]) =>
      ({ s, kind, lead, list: X.all.filter((p) => s.test(p) && test(p)) })));
    const cell = (row, name, list) => {
      const n = row.s.key === "posts" ? posts(list) : list.length;
      return n ? h("button", { type: "button", class: "link", onclick: () => open(row.s, row.s.label + "：" + [row.kind, name].filter((x) => x !== "合計").join("・").replace(/^$/, "合計"), list) }, num(n)) : h("span", { class: "zero" }, "0");
    };
    const table = D.table([
      { label: "段階", cell: (r) => (r.lead ? r.s.label + "（" + r.s.unit + "）" : h("span", { class: "sub-row" }, r.kind)) },
      { label: "合計", cell: (r) => cell(r, "合計", r.list) },
      ...X.WHEN.map((w) => ({ label: w, cell: (r) => cell(r, w, r.list.filter((p) => p.when === w)) })),
    ], rows, 0);
    table.querySelectorAll("tbody tr").forEach((tr, i) => tr.classList.toggle("is-lead", !!rows[i].lead));
    put("split", table);

    // ---- 特典への応募 ----
    const groups = [["投稿した人", has("投稿")], ["　一般", (p) => has("投稿")(p) && !HOST(p)], ["　建物ホスト", (p) => has("投稿")(p) && HOST(p)], ["スタンプを押した人", has("スタンプ")], ["どちらかをした人", (p) => has("投稿")(p) || has("スタンプ")(p)]]
      .map(([label, test]) => ({ label, list: X.all.filter(test) }));
    const link = (title, list) => (list.length ? h("button", { type: "button", class: "link", onclick: () => X.people(title, list, { color: "c-post" }) }, num(list.length)) : h("span", { class: "zero" }, "0"));
    put("prize", D.table([
      { label: "", cell: (g) => g.label },
      { label: "合計", cell: (g) => link(g.label.trim(), g.list) },
      { label: "応募した", cell: (g) => link(g.label.trim() + "：応募した", g.list.filter(X.applied)) },
      { label: "応募していない", cell: (g) => link(g.label.trim() + "：応募していない", g.list.filter((p) => !X.applied(p))) },
      { label: "応募していない割合", cell: (g) => pct(g.list.filter((p) => !X.applied(p)).length, g.list.length) },
    ], groups, 0));
    render();
  });
})();
