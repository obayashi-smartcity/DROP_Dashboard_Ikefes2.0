/** アカウント登録：日別の登録数、属性、登録画面ごとの人数 */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, put } = D;

  D.start((t, meta) => {
    const rows = t("signup");
    const ALL = "すべて";
    const kinds = [ALL, ...new Set(rows.map((r) => r.kind))];
    let period = null, kind = ALL;

    function render() {
      put("kinds", kinds.map((k) => h("button", { type: "button", class: "btn", "aria-pressed": String(k === kind), onclick: () => { kind = k; render(); } }, k)));
      const list = rows.filter((r) => period.has(r.date) && (kind === ALL || r.kind === kind));
      const total = D.sum(list, (r) => r.count);
      const of = (test) => D.sum(list.filter(test), (r) => r.count);
      put("kpis",
        D.metric({ label: "アカウント登録", value: total, unit: "人" }),
        D.metric({ label: "うち一般の人", value: of((r) => r.kind === "一般"), unit: "人" }),
        D.metric({ label: "うち出展者など", value: of((r) => r.kind === "出展者など"), unit: "人" }));
      put("daily", D.columns({ days: period.days, mainDays: D.mainDaysOf(meta), unit: "人", color: "c-signup", value: (d) => of((r) => r.date === d) }));
      const group = (key, order) => [...new Set(list.map((r) => r[key]))].map((v) => ({ label: v, value: of((r) => r[key] === v) }))
        .sort(order).map((x) => ({ ...x, text: D.pct(x.value, total) }));
      put("gender", D.bars(group("gender", (a, b) => b.value - a.value), "c-signup", "人"));
      put("age", D.bars(group("age", (a, b) => (parseInt(a.label, 10) || 999) - (parseInt(b.label, 10) || 999)), "c-signup", "人"));
    }

    put("funnel", D.funnel(t("funnel").filter((r) => r.funnel === "signup"), "c-signup"));
    D.periodFilter(document.getElementById("filter"), meta, (p) => { period = p; render(); });
  });
})();
