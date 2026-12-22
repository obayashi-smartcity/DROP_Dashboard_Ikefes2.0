/** 流入分析：日別の利用者、流入の種類、流入元 */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, num, put } = D;

  D.start((t, meta) => {
    const users = D.userCounter(t("users"), meta);
    const ALL = "すべて";
    let period = null, kind = ALL;
    const kinds = [ALL, ...new Set(users.keys("inflow").map((k) => k.split("｜")[0]))];

    function renderSources() {
      put("source-kinds", kinds.map((k) => h("button", { type: "button", class: "btn", "aria-pressed": String(k === kind), onclick: () => { kind = k; renderSources(); } }, k)));
      const rows = users.keys("inflow").map((key) => {
        const [group, ...rest] = key.split("｜");
        return { group, name: rest.join("｜"), users: users.count("inflow", key, period) };
      }).filter((r) => r.users && (kind === ALL || r.group === kind)).sort((a, b) => b.users - a.users);
      put("sources", D.table([
        { label: "流入元", cell: (r) => r.name },
        { label: "種類", left: true, cell: (r) => r.group },
        { label: "利用者（台）", cell: (r) => h("strong", {}, num(r.users)) },
      ], rows, 15));
    }

    D.periodFilter(document.getElementById("filter"), meta, (p) => {
      period = p;
      const total = users.count("all", "all", p);
      const mainDays = D.mainDaysOf(meta);
      put("daily", D.columns({ days: p.days, mainDays, unit: "台", color: "c-access", value: (d) => users.count("all", "all", D.oneDay(d)) }));
      put("groups", D.bars(users.keys("inflow_group").map((key) => ({ label: key, value: users.count("inflow_group", key, p) }))
        .filter((x) => x.value).sort((a, b) => b.value - a.value).map((x) => ({ ...x, text: D.pct(x.value, total) })), "c-access", "台"));
      renderSources();
    });
  });
})();
