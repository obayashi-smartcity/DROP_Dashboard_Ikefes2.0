/** スタンプ：日別、1人あたりの数、スポット別 */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, num, put } = D;

  D.start((t, meta) => {
    const daily = new Map(t("daily").map((r) => [r.date, r]));
    const spots = t("stamps");
    const per = t("stamp_per_user");
    const X = D.drill(t, meta);
    const stamps = X.actsIn("スタンプ", X.everyDay), stampers = X.all.filter((p) => p.acts["スタンプ"].length);
    const byCount = (title, a, b) => () => X.people(title, stampers.filter((p) => p.acts["スタンプ"].length >= a && p.acts["スタンプ"].length <= b), { color: "c-stamp" });
    put("kpis",
      D.metric({ label: "スタンプ", value: meta.stamps, unit: "件", pick: () => X.acts("スタンプ", "スタンプ", stamps) }),
      D.metric({ label: "押した人", value: meta.stampers, unit: "人", pick: byCount("スタンプを押した人", 1, Infinity) }),
      D.metric({ label: "押されたスポット", value: spots.length, unit: "か所" }));
    put("daily", D.columns({ days: D.daysOf(meta), mainDays: D.mainDaysOf(meta), unit: "件", color: "c-stamp", value: (d) => (daily.get(d) || {}).stamps || 0, pick: (d) => X.acts(D.md(d) + "のスタンプ", "スタンプ", stamps.filter((a) => a.day === d)) }));
    const ranges = [["1件", 1, 1], ["2〜5件", 2, 5], ["6〜10件", 6, 10], ["11〜20件", 11, 20], ["21件以上", 21, Infinity]];
    put("per-user", D.bars(ranges.map(([label, a, b]) => ({ label, value: D.sum(per.filter((r) => r.stamps >= a && r.stamps <= b), (r) => r.accounts), pick: byCount("スタンプを" + label + "押した人", a, b) })), "c-stamp", "人"));
    put("spots", D.table([
      { label: "スポット", cell: (s) => s.spot },
      { label: "スタンプ（件）", cell: (s) => h("strong", {}, num(s.stamps)) },
      { label: "押した人（人）", cell: (s) => num(s.stampers) },
    ], spots, 20, (s) => X.acts(String(s.spot) + "のスタンプ", "スタンプ", stamps.filter((a) => a.spot === String(s.spot)))));
  });
})();
