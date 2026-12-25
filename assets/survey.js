/** アンケート：登録時と特典応募時の回答を、設問ごとの比率と、1人ごとの答えで見せる */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, num, pct, put } = D;

  D.start((t, meta) => {
    const X = D.drill(t, meta);
    const surveysOf = (all) => [...new Set(X.items.map((i) => i.survey))].map((name) => {
      const items = X.items.filter((i) => i.survey === name);
      return { name, items, people: all.filter((p) => items.some((i) => X.answersOf(p, i).length)), color: name === "会員登録時" ? "c-signup" : "c-access" };
    });
    const FROM = { "直接追加": "データベースに直接追加した建物ホスト" };   // dash_people.csv の signup_from の、文章での書き方
    const WHOLE = "全体", HOST = ["建物ホストを含む", "建物ホストを除く"];
    const SURVEYS = { [HOST[0]]: surveysOf(X.all), [HOST[1]]: surveysOf(X.all.filter((p) => p.kind !== "建物ホスト")) };
    let host = HOST[0], survey = SURVEYS[host][0], split = WHOLE;

    const buttons = (id, names, current, pick) => put(id, names.map((x) => h("button", { type: "button", class: "btn", "aria-pressed": String(x === current), onclick: () => { pick(x); render(); } }, x)));
    const label = (s) => s.name + "のアンケート";
    const scoped = () => label(survey) + (host === HOST[1] ? "（建物ホストを除く）" : "");   // 開いた先の見出しと、CSVのファイル名

    /** 分け方ごとの列。全員が同じ値になる分け方は選択肢に出さない。 */
    const splitsOf = (s) => X.DIMS.filter(([name]) => ["種類", "新規・既存", "性別", "年代"].includes(name))
      .concat(s.items.includes(X.VISIT) ? [["淀屋橋での体験", (p) => X.answersOf(p, X.VISIT)[0] || "回答なし", X.VISIT.options]] : [])
      .map(([name, of, order]) => {
        const values = [...new Set(s.people.map(of))], at = (v) => { const i = (order || []).indexOf(v); return i < 0 ? 999 : i; };
        return { name, groups: values.sort((a, b) => at(a) - at(b)).map((v) => ({ name: v, list: s.people.filter((p) => of(p) === v) })) };
      }).filter((d) => d.groups.length > 1);

    /** 設問の、選択肢ごとの人数。割合の分母は、その設問に答えた人。 */
    const answered = (i, list) => list.filter((p) => X.answersOf(p, i).length);
    const chose = (i, option, list) => list.filter((p) => X.answersOf(p, i).includes(option));

    function crossTable(i, groups) {
      const cols = [{ name: WHOLE, list: survey.people }, ...groups].map((g) => ({ ...g, base: answered(i, g.list) }));
      return D.table([
        { label: "選択肢", cell: (o) => h("span", { class: "cell-text" }, o) },
        ...cols.map((g) => ({ label: [g.name, h("small", { class: "cell-rate" }, num(g.base.length) + "人")], cell: (o) => {
          const list = chose(i, o, g.base);
          if (!list.length) return h("span", { class: "zero" }, "0%");
          return [h("strong", {}, pct(list.length, g.base.length)), h("small", { class: "cell-rate" },
            h("button", { type: "button", class: "link", onclick: () => X.people(o + (g.name === WHOLE ? "" : "：" + g.name), list, { color: survey.color }) }, num(list.length)), "人")];
        } })),
      ], i.options, 0);
    }

    function question(i, dim) {
      const base = answered(i, survey.people);
      return h("section", { class: "section" },
        h("div", { class: "section-heading" }, h("h2", {}, i.question, h("small", {}, i.type + "・" + num(base.length) + "人が回答"))),
        h("div", { class: "section-body" }, dim ? crossTable(i, dim.groups) : X.options(i, base, survey.color), X.freeText(i, base)));
    }

    function render() {
      const find = (name) => { survey = SURVEYS[host].find((s) => s.name === name); };
      buttons("surveys", SURVEYS[host].map(label), label(survey), (x) => find(SURVEYS[host].find((s) => label(s) === x).name));
      buttons("host", HOST, host, (x) => { host = x; find(survey.name); });
      const dims = splitsOf(survey);
      if (!dims.some((d) => d.name === split)) split = WHOLE;
      const dim = dims.find((d) => d.name === split);
      buttons("splits", [WHOLE, ...dims.map((d) => d.name)], split, (x) => { split = x; });

      const open = (title, list) => () => X.people(scoped() + title, list, { color: survey.color });
      const tile = (name, test) => { const list = survey.people.filter(test); return D.metric({ label: name, value: list.length, unit: "人", pick: list.length ? open("：" + name, list) : null }); };
      const parts = new Set(survey.people.map((p) => p.when)).size > 1 ? X.WHEN.map((w) => [w, (p) => p.when === w]) : ["一般", "建物ホスト"].map((k) => [k, (p) => p.kind === k]);
      put("kpis", D.metric({ label: "回答した人", value: survey.people.length, unit: "人", pick: open("に答えた人", survey.people) }),
        parts.filter(([, test]) => survey.people.some(test)).map(([name, test], i, list) => (list.length > 1 ? tile("うち" + name, test) : null)).filter(Boolean));

      // 登録した人のうち、会員登録時の回答がない人。登録の人数（アカウント登録のページ）との差になる
      const joined = X.joinedIn(X.everyDay).filter((p) => host === HOST[0] || p.kind !== "建物ホスト"), silent = joined.filter((p) => !survey.people.includes(p));
      const from = [...new Set(silent.map((p) => p.signup_from))].map((k) => (FROM[k] || k + "から登録した人") + silent.filter((p) => p.signup_from === k).length + "人").join("、");
      put("survey-note", survey.name === "会員登録時" && silent.length ? "登録した" + num(joined.length) + "人のうち " + num(silent.length) + "人は、回答の記録がありません（" + from + "）。" : "");

      const groups = [{ name: WHOLE, list: survey.people }, ...(dim ? dim.groups : [])];
      const rows = survey.items.flatMap((i) => i.options.map((o) => ({ i, o })));
      put("sum-csv", X.csvButton(scoped() + "_集計" + (dim ? "_" + dim.name : ""), [
        ["設問", (r) => r.i.question], ["種別", (r) => r.i.type], ["選択肢", (r) => r.o],
        ...groups.flatMap((g) => [[g.name + "（人）", (r) => chose(r.i, r.o, g.list).length], [g.name + "（回答者）", (r) => answered(r.i, g.list).length],
          [g.name + "（%）", (r) => { const n = answered(r.i, g.list).length; return n ? Math.round((chose(r.i, r.o, g.list).length / n) * 1000) / 10 : ""; }]]),
      ], rows));
      put("questions", survey.items.map((i) => question(i, dim)));

      // ---- 1人ごとの回答 ----
      const list = [...survey.people].sort((a, b) => a.p - b.p);
      put("answers-csv", X.csvButton(scoped() + "_1人ごとの回答", [
        ["ニックネーム", (p) => p.name], ["同名の番号", (p) => p.dup], ["種類", (p) => p.kind], ["新規・既存", (p) => p.when], ["性別", (p) => p.gender], ["年代", (p) => p.age],
        ...survey.items.map((i) => [i.question, (p) => X.answersOf(p, i).join("、")]),
      ], list));
      put("answers", D.table([
        { label: "ニックネーム", cell: (p) => X.nameOf(p) }, { label: "種類", left: true, cell: (p) => p.kind }, { label: "新規・既存", left: true, cell: (p) => p.when },
        ...survey.items.map((i) => ({ label: h("span", { class: "answer-head", title: i.question }, i.question), left: true, cell: (p) => {
          const a = X.answersOf(p, i);
          return h("ul", { class: "answer-list" + (i.type === "複数選択" ? " is-multi" : "") }, a.length ? a.map((x) => h("li", {}, x)) : h("li", { class: "zero" }, "回答なし"));
        } })),
      ], list, 20, X.person), ...[X.dupNote(list)].filter(Boolean));
    }
    render();
  });
})();
