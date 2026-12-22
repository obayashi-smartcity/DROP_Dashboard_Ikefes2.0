/** Summary：KPI、日別の推移、わかったこと */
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

    put("kpis",
      D.metric({ label: "利用者", value: users.count("all", "all", all), unit: "台", target: target.access, color: "c-access", href: "usage.html" }),
      D.metric({ label: "アカウント登録", value: meta.signup, unit: "人", target: target.signup, color: "c-signup", href: "signup.html" }),
      D.metric({ label: "投稿した人", value: meta.posters, unit: "人", target: target.poster, color: "c-post", sub: "投稿 " + num(meta.posts) + "件", href: "posts.html" }),
      D.metric({ label: "スタンプを押した人", value: meta.stampers, unit: "人", target: target.stamp, color: "c-stamp", sub: "スタンプ " + num(meta.stamps) + "件", href: "stamps.html" }),
      D.metric({ label: "今年の投稿へのいいね！", value: meta.likes, unit: "件", target: target.like, color: "c-post", href: "posts.html" }));

    put("trend-users", D.columns({ days, mainDays, unit: "台", color: "c-access", value: (d) => users.count("all", "all", D.oneDay(d)) }));
    const small = [["アカウント登録", "signup", "人", "c-signup"], ["投稿", "posts", "件", "c-post"],
      ["スタンプ", "stamps", "件", "c-stamp"], ["いいね！", "likes", "件", "c-post"]];
    put("trend-actions", small.map(([label, key, unit, color]) =>
      h("div", { class: "mini" }, h("h3", {}, label, h("small", {}, unit)),
        D.columns({ days, mainDays, unit, color, small: true, value: (d) => (daily.get(d) || {})[key] || 0 }))));

    put("insights", t("insight").map((r) => {
      const linked = r.page && r.page !== "index.html";
      return h("li", {}, h("h3", {}, r.title), h("p", {}, r.text), linked ? h("a", { href: r.page }, "詳しく見る") : null);
    }));
  });
})();
