/** Summary詳細：段階ごとの人数と割合を、新規・既存と、一般・建物ホストに分けて見せる。特典への応募の有無も出す */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, num, pct, put, sum } = D;

  D.start((t, meta) => {
    const X = D.drill(t, meta);
    const users = D.userCounter(t("users"), meta), siteUsers = users.count("site", D.DROP, X.everyDay);
    const has = (type) => (p) => p.acts[type].length > 0;
    const isHost = (p) => p.kind === "建物ホスト";
    const isNew = (p) => p.when === "新規";
    const posts = (list) => sum(list, (p) => p.acts["投稿"].length);
    const zero = () => h("span", { class: "zero" }, "0");
    const link = (n, open) => (n ? h("button", { type: "button", class: "link", onclick: open }, num(n)) : zero());
    const openPeople = (color) => (title, list) => X.people(title, list, { color });

    // ---- 段階ごとの内訳 ----
    const STAGES = [
      { label: "利用アカウント", unit: "人", test: () => true, open: openPeople("c-access") },
      { label: "アカウント登録", unit: "人", test: isNew, open: openPeople("c-signup"), rate: (n) => "みんまちDROPの利用者の " + pct(n, siteUsers, 1) },
      { label: "スタンプを押した人", unit: "人", test: has("スタンプ"), open: openPeople("c-stamp") },
      { label: "投稿した人", unit: "人", test: has("投稿"), open: openPeople("c-post") },
      { label: "投稿", unit: "件", test: has("投稿"), count: posts, open: (title, list) => X.acts(title, "投稿", list.flatMap((p) => p.acts["投稿"])), rate: (n, list) => "1人 " + (n / list.length).toFixed(2) + "件", everyColumn: true },
      { label: "アンケート回答者", unit: "人", test: X.applied, open: X.survey },
    ];
    const KINDS = [["合計", () => true], ["一般", (p) => !isHost(p)], ["建物ホスト", isHost]];
    const rows = STAGES.flatMap((s) => KINDS.map(([kind, test], i) => ({
      s, kind, lead: !i, list: X.all.filter((p) => s.test(p) && test(p)), signups: X.all.filter((p) => isNew(p) && test(p)).length,
    })));
    // 利用者の新規・既存は、端末の初回アクセスで分ける（会員の登録日とは別）。分けられない人は、表の下に書く
    const [NEW, EARLY, OLD, UNKNOWN] = D.VISITORS.map(([key]) => key), GROUPS = { "新規": [NEW, EARLY], "既存": [OLD] };
    const visitors = (site) => (w) => users.count(site ? "site_visitor" : "visitor", (site ? site + "|" : "") + w, X.everyDay);
    const USERS = [
      { users: "利用者（人）", n: users.count("all", "all", X.everyDay), open: () => X.users(), of: visitors(""), openOf: (w) => X.visitor(w), lead: true },
      ...D.SITES.map((s) => ({ users: s.key, n: users.count("site", s.key, X.everyDay), open: () => X.site(s.key), of: visitors(s.key), openOf: (w) => X.visitor(w, X.everyDay, s.key) })),
      { users: "両方を利用", n: D.bothOf(users, X.everyDay), open: () => X.both(), of: (w) => sum(D.SITES, (s) => visitors(s.key)(w)) - visitors("")(w) },
    ];
    /** 利用者の行のマス。両方を利用は、足し引きで求めた数なので、新規・既存の内訳は開けない。 */
    const userCell = (r, column) => {
      if (column === "合計") return link(r.n, r.open);
      const parts = GROUPS[column].map((w) => ({ n: r.of(w), when: D.VISITORS.find((v) => v[0] === w)[2], go: r.openOf && (() => r.openOf(w)) }));
      const value = (x) => (x.go ? link(x.n, x.go) : num(x.n));
      if (parts.length === 1) return value(parts[0]);
      return [num(sum(parts, (x) => x.n)), parts.map((x) => h("small", { class: "cell-rate" }, x.when + " ", value(x)))];
    };
    /** 1つのマス。割合は、登録者と比べられる「合計」と「新規」の列にだけ出す（投稿の1人あたりは全部の列）。 */
    const cell = (r, column, test) => {
      if (r.users) return userCell(r, column);
      const list = r.list.filter(test), n = r.s.count ? r.s.count(list) : list.length;
      const rate = !n || !(r.s.everyColumn || column === "合計" || column === "新規") ? null
        : r.s.rate ? r.s.rate(n, list) : r.s === STAGES[0] ? null : "登録者の " + pct(n, r.signups, 1);
      const name = [r.kind, column].filter((x) => x !== "合計").join("・");
      return [link(n, () => r.s.open(r.s.label + (name ? "：" + name : ""), list)), rate ? h("small", { class: "cell-rate" }, rate) : null];
    };
    const all = [...USERS, ...rows];
    const table = D.table([
      { label: "段階", cell: (r) => (r.users ? (r.lead ? r.users : h("span", { class: "sub-row" }, r.users)) : r.lead ? r.s.label + "（" + r.s.unit + "）" : h("span", { class: "sub-row" }, r.kind)) },
      { label: "合計", cell: (r) => cell(r, "合計", () => true) },
      ...X.WHEN.map((w) => ({ label: w, cell: (r) => cell(r, w, (p) => p.when === w) })),
    ], all, 0);
    table.querySelectorAll("tbody tr").forEach((tr, i) => tr.classList.toggle("is-lead", Boolean(all[i].lead)));
    put("split", table);
    const [whole, ...parts] = USERS.map((r) => ({ name: r.users, n: r.of(UNKNOWN), open: r.openOf }));
    put("unknown", "利用者のうち ", link(whole.n, () => whole.open(UNKNOWN)), "人は、GAに初回アクセスの記録がなく、新規か既存かを判定できません（" + parts.map((x) => x.name + " " + num(x.n) + "人").join("、") + "）。合計にだけ入れています。");
    put("start", X.startBars());

    // ---- 特典への応募 ----
    const posted = has("投稿"), stamped = has("スタンプ");
    const groups = [["投稿した人", "", posted], ["投稿した人", "一般", (p) => posted(p) && !isHost(p)], ["投稿した人", "建物ホスト", (p) => posted(p) && isHost(p)],
      ["スタンプを押した人", "", stamped], ["どちらかをした人", "", (p) => posted(p) || stamped(p)]]
      .map(([label, kind, test]) => ({ label, kind, title: label + (kind ? "：" + kind : ""), list: X.all.filter(test) }));
    const part = (g, name, test) => { const list = g.list.filter(test); return link(list.length, () => X.people(g.title + name, list, { color: "c-post" })); };
    put("prize", D.table([
      { label: "", cell: (g) => (g.kind ? h("span", { class: "sub-row" }, g.kind) : g.label) },
      { label: "合計", cell: (g) => part(g, "", () => true) },
      { label: "応募した", cell: (g) => part(g, "：応募した", X.applied) },
      { label: "応募していない", cell: (g) => part(g, "：応募していない", (p) => !X.applied(p)) },
      { label: "応募していない割合", cell: (g) => pct(g.list.filter((p) => !X.applied(p)).length, g.list.length) },
    ], groups, 0));
  });
})();
