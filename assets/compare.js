/** 対面参加者の比較と、Tableau との数字の違い */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, num, put } = D;
  const FORMAT = { int: num, num: (v) => v.toFixed(1), pct: (v) => (v * 100).toFixed(0) + "%" };

  D.start((t) => {
    t("notes").forEach((r) => put("note-" + r.key, r.text));
    const listed = t("listed");
    put("listed", D.bars(listed.map((r) => ({ label: r.label, value: r.count })), "c-access", "件"));
    put("listed-total", "リスト " + num(D.sum(listed, (r) => r.count)) + "件");
    const cell = (key) => (r) => FORMAT[r.format](r[key]);
    put("compare", D.table([
      { label: "指標", cell: (r) => r.label },
      { label: "対面参加者（スマホで閲覧）", cell: (r) => h("strong", {}, cell("phone")(r)) },
      { label: "開催日にスマホで利用した人", cell: cell("others") },
      { label: "左に、埋め込みMAPだけの人を加えた場合", cell: cell("others_with_map") },
      { label: "スタンプを押した人", cell: cell("stampers") },
    ], t("compare")));
    put("tableau", D.table([
      { label: "項目", cell: (r) => r.item },
      { label: "この画面", cell: (r) => h("strong", {}, num(r.dashboard)) },
      { label: "Tableau", cell: (r) => num(r.tableau) },
      { label: "違いの理由", left: true, cell: (r) => h("span", { class: "cell-text" }, r.reason) },
    ], t("tableau")));
  });
})();
