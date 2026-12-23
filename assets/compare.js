/** 対面参加者リストの内訳と、対面参加者・それ以外の人の比較 */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, num, put } = D;
  const SIDES = [["phone", "対面参加者", "スマホで閲覧した人", "is-phone"], ["others", "それ以外の人", "開催日にスマホで利用した一般の人", "is-others"]];

  D.start((t, meta) => {
    const X = D.drill(t, meta);
    const PHONE = "スマホで閲覧";
    t("notes").forEach((r) => put("note-" + r.key, r.text));
    const listed = t("listed");
    put("listed", D.bars(listed.map((r) => ({ label: r.label, value: r.count, pick: () => X.listed(r.label, r.label) })), "c-access", "人"));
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
      h("button", { type: "button", class: "btn compare-open", onclick: () => X.listed("対面参加者（" + PHONE + "）", PHONE) }, "対面参加者" + num(people.phone) + "人の、1人ごとの利用を見る"),
      groups.map((g) => [h("h3", { class: "versus-title" }, g),
        h("div", { class: "versus-grid" + (rows.some((r) => r.group === g && r.format === "num") ? " is-numbers" : "") }, rows.filter((r) => r.group === g).map((r) => h("div", { class: "versus-item" }, h("h4", {}, r.label), pair(r))))]).flat());

    // 特典応募時のアンケートで、淀屋橋の案内や体験に「参加した」と答えた人
    const visited = X.all.filter(X.experienced), who = (type) => visited.filter((p) => p.acts[type].length);
    const tile = (label, list, sub) => D.metric({ label, value: list.length, unit: "人", sub, pick: list.length ? () => X.people(label, list) : null });
    put("visited", tile("淀屋橋で体験した人", visited, "特典に応募した" + num(X.all.filter(X.applied).length) + "人の回答"),
      tile("うち投稿した人", who("投稿"), "投稿 " + num(D.sum(visited, (p) => p.acts["投稿"].length)) + "件"),
      tile("うちスタンプを押した人", who("スタンプ"), "スタンプ " + num(D.sum(visited, (p) => p.acts["スタンプ"].length)) + "件"));
  });
})();
