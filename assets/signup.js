/** アカウント登録：日別の登録数、属性 */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, put } = D;

  D.start((t, meta) => {
    const rows = t("signup");
    const X = D.drill(t, meta);
    const ALL = "すべて";
    const kinds = [ALL, ...["一般", "建物ホスト"].filter((k) => rows.some((r) => r.kind === k))];
    let period = null, kind = ALL;

    function render() {
      put("kinds", kinds.map((k) => h("button", { type: "button", class: "btn", "aria-pressed": String(k === kind), onclick: () => { kind = k; render(); } }, k)));
      const list = rows.filter((r) => (r.date ? period.has(r.date) : X.isWhole(period)) && (kind === ALL || r.kind === kind));
      const total = D.sum(list, (r) => r.count);
      const of = (test) => D.sum(list.filter(test), (r) => r.count);
      const open = (label, test = () => true) => () => X.people(X.range(period) + label + (kind === ALL ? "" : "（" + kind + "）"), X.joinedIn(period).filter((p) => (kind === ALL || p.kind === kind) && test(p)));
      put("kpis",
        D.metric({ label: "アカウント登録", value: total, unit: "人", pick: open("アカウント登録") }),
        D.metric({ label: "うち一般の人", value: of((r) => r.kind === "一般"), unit: "人", pick: open("一般の登録", (p) => p.kind === "一般") }),
        D.metric({ label: "うち建物ホスト", value: of((r) => r.kind === "建物ホスト"), unit: "人", pick: open("建物ホストの登録", (p) => p.kind === "建物ホスト") }));
      put("daily", D.columns({ days: period.days, mainDays: D.mainDaysOf(meta), unit: "人", stacked: X.FIRST.map(([key, label, color]) => ({ key: label, color, value: (d) => of((r) => r.date === d && r.first_site === key) })), value: (d) => of((r) => r.date === d), pick: (d) => open(D.md(d) + "の登録", (p) => p.joined === d)() }));
      const undated = of((r) => !r.date);   // データベースに直接追加した建物ホスト
      put("undated", undated ? "このほかに、登録日のない建物ホストが" + undated + "人います（会員登録の手続きを通さず、データベースに直接追加したアカウント）。上の合計には入れ、日別のグラフには入れていません。期間を絞ると、合計からも外れます。" : "");
      put("first", D.bars(X.FIRST.map(([key, , color]) => ({ label: key, color, value: of((r) => r.first_site === key) })).filter((x) => x.value)
        .map((x) => ({ ...x, text: D.pct(x.value, total), pick: open("登録：" + x.label, (p) => p.first_site === x.label) })), "c-signup", "人"));
      const group = (key, order) => [...new Set(list.map((r) => r[key]))].map((v) => ({ label: v, value: of((r) => r[key] === v) }))
        .sort(order).map((x) => ({ ...x, text: D.pct(x.value, total), pick: open("登録：" + x.label, (p) => p[key] === x.label) }));
      put("gender", D.bars(group("gender", (a, b) => b.value - a.value), "c-signup", "人"));
      put("age", D.bars(group("age", (a, b) => (parseInt(a.label, 10) || 999) - (parseInt(b.label, 10) || 999)), "c-signup", "人"));
    }

    D.periodFilter(document.getElementById("filter"), meta, (p) => { period = p; render(); }, true);
  });
})();
