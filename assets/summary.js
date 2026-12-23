/** Summary：KPI、日別の推移、Tableau との数字の違い */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, num, put } = D;

  D.start((t, meta) => {
    const target = D.config.targets || {};
    const users = D.userCounter(t("users"), meta);
    const daily = new Map(t("daily").map((r) => [r.date, r]));
    const days = D.daysOf(meta);
    const mainDays = D.mainDaysOf(meta);
    const all = { has: () => true };
    const X = D.drill(t, meta);
    const acts = (type, title = type) => () => X.acts(title, type, X.actsIn(type, X.everyDay));
    const applied = X.all.filter(X.applied);   // 特典応募時のアンケートに答えた人
    const whoDid = (type, title) => () => X.people(title, X.all.filter((p) => p.acts[type].length), { color: type === "投稿" ? "c-post" : "c-stamp" });

    put("kpis",
      D.metric({ label: "利用者", value: users.count("all", "all", all), unit: "人", target: target.access, color: "c-access", pick: () => X.users() }),
      D.metric({ label: "アカウント登録", value: meta.signup, unit: "人", target: target.signup, color: "c-signup", pick: () => X.people("アカウント登録", X.joinedIn(X.everyDay)) }),
      D.metric({ label: "投稿した人", value: meta.posters, unit: "人", target: target.poster, color: "c-post", sub: "投稿 " + num(meta.posts) + "件", pick: whoDid("投稿", "投稿した人") }),
      D.metric({ label: "スタンプを押した人", value: meta.stampers, unit: "人", target: target.stamp, color: "c-stamp", sub: "スタンプ " + num(meta.stamps) + "件", pick: whoDid("スタンプ", "スタンプを押した人") }),
      D.metric({ label: "今年の投稿へのいいね！", value: meta.likes, unit: "件", target: target.like, color: "c-post", pick: acts("いいね！", "今年の投稿へのいいね！") }),
      D.metric({ label: "アンケート回答", value: applied.length, unit: "人", sub: "特典応募時のアンケート", pick: () => X.survey("アンケート回答（特典応募）", applied) }));

    put("trend-users", D.columns({ days, mainDays, unit: "人", color: "c-access", value: (d) => users.count("all", "all", D.oneDay(d)), pick: X.day }));
    const small = [["アカウント登録", "signup", "人", "c-signup"], ["投稿", "posts", "件", "c-post"],
      ["スタンプ", "stamps", "件", "c-stamp"], ["いいね！", "likes", "件", "c-post"]];
    put("trend-actions", small.map(([label, key, unit, color]) =>
      h("div", { class: "mini" }, h("h3", {}, label, h("small", {}, unit)),
        D.columns({ days, mainDays, unit, color, small: true, value: (d) => (daily.get(d) || {})[key] || 0,
          pick: (d) => { const p = D.oneDay(d); if (key === "signup") X.people(D.md(d) + "のアカウント登録", X.joinedIn(p)); else X.acts(D.md(d) + "の" + label, label, X.actsIn(label, p)); } }))));

    put("tableau", D.table([
      { label: "項目", cell: (r) => r.item },
      { label: "この画面", cell: (r) => h("strong", {}, num(r.dashboard)) },
      { label: "Tableau", cell: (r) => num(r.tableau) },
      { label: "違いの理由", left: true, cell: (r) => h("span", { class: "cell-text" }, r.reason) },
    ], t("tableau")));
  });
})();
