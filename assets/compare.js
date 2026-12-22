/** 対面参加者リストの内訳と、対面参加者・それ以外の人の比較 */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, num, put } = D;
  const SIDES = [["phone", "対面参加者", "スマホで閲覧した人", "is-phone"], ["others", "それ以外の人", "開催日にスマホで利用した一般の人", "is-others"]];

  D.start((t) => {
    t("notes").forEach((r) => put("note-" + r.key, r.text));
    const listed = t("listed");
    put("listed", D.bars(listed.map((r) => ({ label: r.label, value: r.count })), "c-access", "人"));
    put("listed-total", "リスト " + num(D.sum(listed, (r) => r.count)) + "人");

    const rows = t("compare");
    const people = rows.find((r) => r.format === "int");
    const groups = [...new Set(rows.filter((r) => r.group).map((r) => r.group))];
    const pair = (r) => h("div", { class: "versus-pair" }, SIDES.map(([key, name, , cls]) => (r.format === "share"
      ? D.donut({ label: name, value: r[key], total: people[key], color: cls })
      : h("div", { class: "versus-number " + cls }, h("strong", {}, r[key].toFixed(1)), h("p", {}, name)))));
    put("compare",
      h("div", { class: "versus-head" }, SIDES.map(([key, name, note, cls]) =>
        h("div", { class: cls }, h("h3", {}, name), h("strong", {}, num(people[key])), "人", h("p", {}, note)))),
      groups.map((g) => [h("h3", { class: "versus-title" }, g),
        h("div", { class: "versus-grid" + (rows.some((r) => r.group === g && r.format === "num") ? " is-numbers" : "") }, rows.filter((r) => r.group === g).map((r) => h("div", { class: "versus-item" }, h("h4", {}, r.label), pair(r))))]).flat());
  });
})();
