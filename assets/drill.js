/**
 * 掘り下げパネル：数字・棒・表の行を押すと画面の右に開き、内訳 → 人や投稿の一覧 → その人のまとめ、と進む。
 * 各ページは const X = D.drill(t, meta) で用意し、X.people(...) などを押したときに呼ぶ。
 */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, num, pct, sum, md, MAP, DROP, SITES } = D;

  const TYPES = { "投稿": "c-post", "スタンプ": "c-stamp", "いいね！": "c-post" };
  const WHEN = ["新規", "既存"];
  const NOT_MAP = "埋め込みMAP以外", MAP_LINK = "マップ内スポット情報";   // 着地先の区分（dash_inflow.csv の entry）
  const DUP_NOTE = "（1）（2）は、同じ名前の人を見分けるための番号です。ニックネームの一部ではありません。";
  const WHEN_NOTE = "新規は、期間中に登録した人です（中之島版から登録して、イケフェスを使った人も入ります）。既存は、期間の前に登録した人です。";
  const UNDATED_NOTE = "登録元が「直接追加」の人は、会員登録の手続きを通さず、データベースに直接追加した建物ホストです。登録日がないため、日別の登録には入りません。";
  const SITE_NOTE = "両方を使った人は、みんまちDROPと埋め込みMAPのどちらにも数えています。そのため、2つを足すと合計より多くなります。";
  const DIRECT_NOTE = "直接流入は、参照元の記録がない人です（URLの直接入力、ブックマーク、アプリから開いた場合など）。";
  const LOGIN_NOTE = "ログインしていない人は、だれかを確かめられないため、人数の内訳までです。";
  const weekday = (ymd) => "日月火水木金土"[new Date(ymd + "T00:00:00Z").getUTCDay()];
  const dayText = (ymd) => md(ymd) + "（" + weekday(ymd) + "）";
  const timeText = (at) => dayText(at.slice(0, 10)) + " " + at.slice(11, 16);
  const unpack = (v) => (v ? String(v).split("\t").map((x) => { const i = x.lastIndexOf(":"); return [x.slice(0, i), Number(x.slice(i + 1))]; }) : []);

  // ---- パネル ----

  let dialog = null, bodyBox = null, backButton = null, crumbs = null, stack = [];

  function buildPanel() {
    backButton = h("button", { type: "button", class: "btn", onclick: () => goTo(stack.length - 2) }, "戻る");
    crumbs = h("nav", { class: "drill-crumbs", "aria-label": "たどってきた順" });
    bodyBox = h("div", { class: "drill-body" });
    dialog = h("dialog", { class: "drill", "aria-label": "内訳" },
      h("div", { class: "drill-bar" }, backButton, crumbs,
        h("button", { type: "button", class: "drill-close", "aria-label": "閉じる", onclick: () => dialog.close() }, "×")),
      bodyBox);
    dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
    dialog.addEventListener("close", () => { stack = []; bodyBox.replaceChildren(); });
    document.body.append(dialog);
  }

  /** 開いている画面の上に1段重ねる。戻ったときに同じ状態になるよう、要素をそのまま持っておく。 */
  function push(title, ...nodes) {
    if (!dialog) buildPanel();
    if (stack.length) stack[stack.length - 1].top = bodyBox.scrollTop;
    const heading = h("h2", { tabindex: "-1" }, title);
    stack.push({ title, el: h("div", { class: "drill-view" }, heading, nodes), heading, top: 0 });
    if (!dialog.open) dialog.showModal();
    show();
  }
  function goTo(i) {
    stack.length = i + 1;
    show();
  }
  function show() {
    const view = stack[stack.length - 1];
    backButton.hidden = stack.length < 2;
    crumbs.replaceChildren(...stack.slice(0, -1).map((v, i) => h("button", { type: "button", onclick: () => goTo(i) }, v.title)));
    crumbs.scrollLeft = crumbs.scrollWidth;
    bodyBox.replaceChildren(view.el);
    bodyBox.scrollTop = view.top;
    view.heading.focus({ preventScroll: true });
  }

  // ---- CSV ----

  /** 表示中の明細を CSV で保存する。Excel で文字化けしないよう BOM を付ける。 */
  function saveCsv(title, cols, rows) {
    const cell = (v) => {
      let s = String(v === undefined || v === null ? "" : v);
      if (typeof v !== "number" && /^[=+\-@\t]/.test(s)) s = "'" + s;   // 名前や文章が、Excel で数式として動かないようにする
      return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const text = [cols.map((c) => c[0]), ...rows.map((r) => cols.map((c) => c[1](r)))].map((r) => r.map(cell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + text + "\r\n"], { type: "text/csv;charset=utf-8" }));
    const a = h("a", { href: url, download: "ikefes2026_" + title.replace(/[\\/:*?"<>|\s]+/g, "_") + ".csv" });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ---- 部品 ----

  const total = (n, unit, sub) => h("p", { class: "drill-total" }, h("strong", {}, num(n)), unit, sub ? h("small", {}, sub) : null);
  const block = (title, ...nodes) => h("section", { class: "drill-block" }, title ? h("h3", {}, title) : null, nodes);
  const note = (...text) => h("p", { class: "note" }, ...text);
  const head = (title, button) => h("div", { class: "drill-head" }, h("h3", {}, title), button);
  const csvButton = (title, cols, rows) => h("button", { type: "button", class: "btn", onclick: () => saveCsv(title, cols, rows) }, "CSVで保存");
  /** 次の一覧へ進むボタンの並び。0件のものは押せない。 */
  const links = (items) => h("div", { class: "drill-links" }, items.map(([label, n, unit, go]) =>
    h("button", { type: "button", class: "drill-link", disabled: !n || !go, onclick: go }, h("span", {}, label), h("strong", {}, num(n)), unit)));

  /** 切り替えできる内訳。dims = [[見出し, 値を返す関数（配列なら複数）, 並び順]]。棒を押すと、その値の行だけで open を呼ぶ。 */
  function breakdown(rows, dims, color, unit, open) {
    const usable = dims.map(([name, of, order]) => {
      const m = new Map();
      rows.forEach((r) => [].concat(of(r)).forEach((v) => m.set(v, [...(m.get(v) || []), r])));
      const at = (v) => { const i = (order || []).indexOf(v); return i < 0 ? 999 : i; };
      return { name, groups: [...m].sort((a, b) => at(a[0]) - at(b[0]) || b[1].length - a[1].length) };
    }).filter((d) => d.groups.length > 1);   // 全員が同じ値の分け方は出さない
    if (!usable.length) return null;
    const tabs = h("div", { class: "seg seg-sub", role: "group", "aria-label": "内訳の分け方" }), chart = h("div");
    const draw = (dim) => {
      tabs.replaceChildren(...usable.map((d) => h("button", { type: "button", class: "btn", "aria-pressed": String(d === dim), onclick: () => draw(d) }, d.name)));
      const bar = ([label, list]) => ({ label, value: list.length, text: pct(list.length, rows.length), pick: list.length < rows.length ? () => open(label, list) : null });
      chart.replaceChildren(D.barsTop(dim.groups.map(bar), 12, color, unit, "項目"));
    };
    draw(usable[0]);
    return block("内訳", tabs, chart);
  }

  D.drill = (t, meta) => {
    // ---- 表をつなぐ ----
    const people = new Map(t("people").map((r) => [r.p, { ...r, name: String(r.name), acts: { "投稿": [], "スタンプ": [], "いいね！": [] }, visits: [], answers: new Map() }]));
    const posts = new Map(t("posts").map((r) => [r.no, { ...r, account: String(r.account), phrases: String(r.text).split("\t"), at: String(r.at) }]));
    const actions = t("actions").map((r) => ({ ...r, at: String(r.at), day: String(r.at).slice(0, 10), spot: String(r.spot), who: people.get(r.p), post: r.no === "" ? null : posts.get(r.no) }));
    actions.forEach((a) => {
      a.who.acts[a.type].push(a);
      if (a.post && a.type === "投稿") a.post.who = a.who;
      if (a.post && a.type === "いいね！") (a.post.liked = a.post.liked || []).push(a);
    });
    t("visits").forEach((v) => people.get(v.p).visits.push({ ...v, funcs: unpack(v.funcs) }));
    const items = t("survey_items").map((i) => ({ ...i, options: String(i.options).split("\t") }));
    t("survey").forEach((a) => {
      const m = people.get(a.p).answers, k = a.survey + a.q;
      m.set(k, [...(m.get(k) || []), String(a.answer)]);
    });
    const all = [...people.values()];
    const users = D.userCounter(t("users"), meta), pv = D.pvCounter(t("pv")), mainDays = D.mainDaysOf(meta);
    const days = D.allDaysOf(meta), dropDays = D.daysOf(meta);   // 埋め込みMAPの期間（全期間）と、みんまちDROPの期間
    const inflow = t("inflow");
    const isMap = (r) => r.entry !== NOT_MAP;   // 着地先が埋め込みMAPか
    const everyDay = { from: days[0], to: days[days.length - 1], days, has: () => true };
    const isAll = (p) => p.has(days[0]) && p.has(days[days.length - 1]);   // 埋め込みMAPの期間のすべてか
    const isWhole = (p) => p.has(dropDays[0]) && p.has(dropDays[dropDays.length - 1]);   // みんまちDROPの期間（登録・投稿のある期間）のすべてか
    /** みんまちDROPが始まる前と後。[名前, 期間] */
    const early = days.slice(0, days.length - dropDays.length);
    const HALVES = early.length ? [[md(early[early.length - 1]) + "まで", D.periodOf(early)], [md(dropDays[0]) + "以降", D.periodOf(dropDays)]] : [];
    /** p に、みんまちDROPが始まる前と後の両方が入っていれば、その前後に分けて [名前, 期間] を返す。 */
    const halvesIn = (p) => HALVES.map(([, half]) => p.days.filter(half.has)).filter((l) => l.length).map((l, i, all_) => (all_.length > 1 ? [l.length > 1 ? md(l[0]) + "〜" + md(l[l.length - 1]) : md(l[0]), D.periodOf(l)] : null)).filter(Boolean);
    const HALF_NOTE = "前と後の両方で使った人がいるため、2つを足すと合計より多くなります。";
    const range = (p) => (p.from === days[0] && p.to === days[days.length - 1] ? "" : p.from === p.to ? md(p.from) + "の" : md(p.from) + "〜" + md(p.to) + "の");

    const AREA = items.find((i) => i.survey === "会員登録時" && i.question.includes("お住まい"));
    const TIMES = items.find((i) => i.survey === "会員登録時" && i.question.includes("何回目"));
    const PRIZE = items.filter((i) => i.survey === "特典応募時");
    const VISIT = PRIZE.find((i) => i.question.includes("淀屋橋"));
    const answer = (item) => (p) => (item && p.answers.get(item.survey + item.q) || ["回答なし"])[0];
    const applied = (p) => PRIZE.some((i) => p.answers.has(i.survey + i.q));
    const experienced = (p) => answer(VISIT)(p) === "体験した";
    const did = (p) => {
      const list = [["投稿した", p.acts["投稿"].length], ["スタンプを押した", p.acts["スタンプ"].length], ["いいね！した", p.acts["いいね！"].length], ["特典に応募した", applied(p)]].filter((x) => x[1]).map((x) => x[0]);
      return list.length ? list : ["どれもしていない"];
    };

    // ---- 名前 ----
    /** ニックネーム。同じ名前の人がいるときは、番号を違う色で添える。 */
    const nameOf = (p, text = p.name) => [text, p.dup !== "" && text === p.name ? h("span", { class: "dup", title: "同じ名前の人を見分けるための番号" }, "（" + p.dup + "）") : null];
    const dupNote = (list) => (list.some((p) => p && p.dup !== "") ? note(DUP_NOTE) : null);

    // ---- 人の一覧 ----
    /** 最初の流入。流入分析に入るのは、期間中に初めて来た端末だけ */
    const inflowOf = (p) => p.inflow || (p.login === "あり" ? "流入分析の対象外" : "記録なし");
    /** 会員の初回の着地先。[dash_people.csv・dash_signup.csv の first_site, 凡例の名前, 色] */
    const FIRST = [[DROP, "初回：みんまちDROP", "c-site"], [MAP, "初回：埋め込みMAP", "c-map"], ["既存ユーザー（期間前から利用）", "既存ユーザー（期間前から利用）", "c-before"], ["ログイン記録なし", "ログイン記録なし", "c-nolog"]];
    const DIMS = [
      ["種類", (p) => p.kind, ["一般", "建物ホスト"]], ["新規・既存", (p) => p.when, WHEN], ["登録元", (p) => p.signup_from || "期間中の登録ではない"],
      ["初回の着地先", (p) => p.first_site, FIRST.map(([k]) => k)], ["埋め込みMAPから移動", (p) => p.moved, ["あり", "なし", "記録なし"]],
      ["したこと", did, ["投稿した", "スタンプを押した", "いいね！した", "特典に応募した", "どれもしていない"]],
      ["性別", (p) => p.gender], ["年代", (p) => p.age, ["10代", "20代", "30代", "40代", "50代", "60代", "70代", "80代", "90代", "未回答・不明"]],
      ["お住まい", answer(AREA), AREA && [...AREA.options, "回答なし"]], ["イケフェスの参加回数", answer(TIMES), TIMES && [...TIMES.options, "回答なし"]],
      ["最初の流入", (p) => inflowOf(p)],
    ];
    const PEOPLE_CSV = [
      ["ニックネーム", (p) => p.name], ["同名の番号", (p) => p.dup], ["種類", (p) => p.kind], ["新規・既存", (p) => p.when], ["登録日", (p) => p.joined], ["登録元", (p) => p.signup_from], ["初回の着地先", (p) => p.first_site], ["埋め込みMAPから移動", (p) => p.moved], ["性別", (p) => p.gender], ["年代", (p) => p.age],
      ["お住まい", answer(AREA)], ["イケフェスの参加回数", answer(TIMES)], ["最初の流入", (p) => p.inflow], ["流入元", (p) => p.source], ["最初に開いたページ", (p) => p.landing], ["最初に開いた日時", (p) => p.landing_at], ["みんまちDROPで最初に開いたページ", (p) => p.landing_drop], ["みんまちDROPで最初に開いた日時", (p) => p.landing_drop_at], ["閲覧した日数", (p) => p.visits.length], ["閲覧数", (p) => sum(p.visits, (v) => v.pv)],
      ["投稿", (p) => p.acts["投稿"].length], ["スタンプ", (p) => p.acts["スタンプ"].length], ["いいね！", (p) => p.acts["いいね！"].length], ["特典応募", (p) => (applied(p) ? "あり" : "")],
    ];
    function peopleTable(title, list) {
      const count = (type) => ({ label: type, cell: (p) => (p.acts[type].length ? num(p.acts[type].length) : h("span", { class: "zero" }, "0")) });
      const sorted = [...list].sort((a, b) => b.acts["投稿"].length - a.acts["投稿"].length || b.acts["スタンプ"].length - a.acts["スタンプ"].length || b.acts["いいね！"].length - a.acts["いいね！"].length || a.p - b.p);
      return block("", head("人の一覧", csvButton(title, PEOPLE_CSV, sorted)), D.table([
        { label: "ニックネーム", cell: (p) => nameOf(p) }, { label: "種類", left: true, cell: (p) => p.kind }, { label: "新規・既存", left: true, cell: (p) => p.when }, { label: "初回の着地先", left: true, cell: (p) => p.first_site },
        count("投稿"), count("スタンプ"), count("いいね！"),
      ], sorted, 20, person), dupNote(list), note(WHEN_NOTE), list.some((p) => p.when === "新規" && !p.joined) ? note(UNDATED_NOTE) : null);
    }
    /** 人の集まりを開く。list は people の値の配列。 */
    function openPeople(title, list, { color = "c-signup", notes = [], extra = null } = {}) {
      push(title, total(list.length, "人"), notes.map((x) => note(x)), extra,
        breakdown(list, DIMS, color, "人", (label, sub) => openPeople(title + "：" + label, sub, { color })), list.length ? peopleTable(title, list) : null);
    }

    /** 日ごとに分けた時系列。log は [{ day, at（時刻。なければ空）, … }]、line は1件の表示を返す関数。 */
    function timeline(log, line) {
      const byDay = [...new Set(log.map((x) => x.day))];
      const label = (d) => (d < days[0] ? [d.replace(/-/g, "/"), h("small", {}, "期間の前")] : dayText(d));
      return block("期間中の動き", byDay.length ? h("ol", { class: "drill-log" }, byDay.map((d) => h("li", {}, h("strong", {}, label(d)),
        h("ul", {}, log.filter((x) => x.day === d).map((x) => h("li", {}, x.at ? h("time", {}, x.at) : null, h("span", {}, line(x)))))))) : h("p", { class: "empty-state" }, "期間中の記録はありません。"));
    }

    // ---- その人のまとめ ----
    function person(p) {
      const fact = (label, value) => [h("dt", {}, label), h("dd", {}, value || "—")];
      const views = sum(p.visits, (v) => v.pv);
      // 初回アクセスは、ログインした端末の first_visit。それがみんまちDROPのページなら、「みんまちDROPで最初に開いたページ」は出さない（同じページのため）
      const landed = (at, order, text) => (at ? [{ day: at.slice(0, 10), at: at.slice(11, 16), order, text }] : []);
      const same = p.landing === p.landing_drop && String(p.landing_at).slice(0, 10) === String(p.landing_drop_at).slice(0, 10);
      const log = [
        ...landed(String(p.landing_at), 0, "初回アクセス：" + p.landing), ...(same ? [] : landed(String(p.landing_drop_at), 1, "みんまちDROPで最初に開いたページ：" + p.landing_drop)),
        ...(p.joined && dropDays.includes(p.joined) ? [{ day: p.joined, at: "", text: "アカウントを登録" }] : []),
        ...p.visits.map((v) => ({ day: v.date, at: "", text: "ログインして" + num(v.pv) + "ページ閲覧（" + v.funcs.slice(0, 3).map(([k, n]) => k + " " + n).join("、") + (v.funcs.length > 3 ? " など" : "") + "）" })),
        ...actions.filter((a) => a.who === p).map((a) => ({ day: a.day, at: a.at.slice(11, 16), act: a })),
      ].map((x) => ({ ...x, key: x.day + " " + (x.order ?? 2) + x.at })).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
      const line = (x) => {
        if (!x.act) return x.text;
        if (x.act.type === "スタンプ") return "スタンプ：" + x.act.spot;
        if (!x.act.post) return x.act.type + "（非公開の投稿）";
        const target = x.act.post;
        return h("button", { type: "button", class: "link", onclick: () => openPost(target) }, x.act.type + "：" + (x.act.type === "いいね！" ? target.account + "の投稿" : target.phrases.join(" ")));
      };
      const answered = items.filter((i) => p.answers.has(i.survey + i.q));
      push(nameOf(p).filter(Boolean).map((x) => (x instanceof Node ? x.textContent : x)).join(""),
        h("p", { class: "drill-tags" }, [p.kind, p.when, experienced(p) ? "淀屋橋で体験" : null, applied(p) ? "特典に応募" : null].filter(Boolean).map((x) => h("span", {}, x))),
        dupNote([p]),
        links([["投稿", p.acts["投稿"].length, "件", () => openActions(p.name + "の投稿", "投稿", p.acts["投稿"])], ["スタンプ", p.acts["スタンプ"].length, "件", () => openActions(p.name + "のスタンプ", "スタンプ", p.acts["スタンプ"])],
          ["いいね！", p.acts["いいね！"].length, "件", () => openActions(p.name + "のいいね！", "いいね！", p.acts["いいね！"])]]),
        block("プロフィール", h("dl", { class: "drill-facts" }, fact("登録日", p.joined ? p.joined.replace(/-/g, "/") : "なし（データベースに直接追加したアカウント）"), p.signup_from ? fact("登録元", p.signup_from) : null, fact("性別", p.gender), fact("年代", p.age), fact("お住まい", answer(AREA)(p)),
          fact("イケフェスの参加", answer(TIMES)(p)), fact("初回の着地先", p.first_site), fact("最初の流入", inflowOf(p) + (p.source ? "（" + p.source + "）" : "")), fact("最初に開いたページ", p.landing), fact("みんまちDROPで最初に開いたページ", p.landing_drop), fact("ログイン中の閲覧", views ? num(views) + "ページ（" + p.visits.length + "日）" : "記録なし"))),
        timeline(log, line),
        answered.length ? block("アンケートの回答", h("dl", { class: "drill-answers" }, answered.map((i) => [h("dt", {}, i.question, h("small", {}, i.survey)), h("dd", {}, h("ul", {}, p.answers.get(i.survey + i.q).map((a) => h("li", {}, a))))]))) : null);
    }

    // ---- 投稿・スタンプ・いいね！ ----
    const place = (a) => (a.type === "スタンプ" ? a.spot : a.type === "投稿" ? a.spot || "スポットの指定なし" : a.post ? a.post.account + "の投稿" : "非公開の投稿");
    const ACTION_CSV = [
      ["日時", (a) => a.at], ["種別", (a) => a.type], ["ニックネーム", (a) => a.who.name], ["同名の番号", (a) => a.who.dup], ["種類", (a) => a.who.kind], ["新規・既存", (a) => a.who.when],
      ["スポット", (a) => a.spot], ["内容", (a) => (a.type === "スタンプ" ? "" : !a.post ? "非公開の投稿" : a.type === "いいね！" ? a.post.account + "の投稿" : a.post.phrases.join(" "))],
    ];
    function openActions(title, type, list, notes = []) {
      const who = [...new Set(list.map((a) => a.who))], color = TYPES[type];
      const sorted = [...list].sort((a, b) => (a.at < b.at ? 1 : -1)), hidden = list.filter((a) => type === "投稿" && !a.post).length;
      const cols = [
        { label: "日時", cell: (a) => timeText(a.at) }, { label: "ニックネーム", left: true, cell: (a) => nameOf(a.who) },
        type === "投稿" ? { label: "投稿", left: true, cell: (a) => (a.post ? h("span", { class: "drill-post" }, D.photo(a.post.thumb, "", ""), h("span", {}, a.post.phrases.join(" "))) : h("span", { class: "zero" }, "非公開の投稿")) }
          : { label: type === "スタンプ" ? "スポット" : "いいね！した投稿", left: true, cell: (a) => h("span", { class: "cell-text" }, place(a)) },
      ];
      push(title, total(list.length, "件", who.length + "人"), notes.map((x) => note(x)),
        who.length > 1 ? links([[{ "投稿": "投稿した人", "スタンプ": "押した人", "いいね！": "いいね！した人" }[type], who.length, "人", () => openPeople(title + "：人", who, { color })]]) : null,
        breakdown(list, [["種類", (a) => a.who.kind, ["一般", "建物ホスト"]], ["新規・既存", (a) => a.who.when, WHEN], ["日", (a) => dayText(a.day), days.map(dayText)], [type === "いいね！" ? "投稿した人" : "スポット", place]],
          color, "件", (label, sub) => openActions(title + "：" + label, type, sub)),
        list.length ? block("", head(type + "の一覧", csvButton(title, ACTION_CSV, sorted)), D.table(cols, sorted, 20, (a) => (a.type !== "スタンプ" && a.post ? openPost(a.post) : person(a.who))),
          hidden ? note("非公開の投稿 " + num(hidden) + "件は、内容を出していません。") : null, dupNote(who)) : null);
    }
    function openPost(post) {
      const liked = post.liked || [];
      const image = D.photo(post.image, post.account + "の投稿写真", "") || D.photo(post.thumb, post.account + "の投稿写真", "");
      if (image) image.onerror = () => { image.onerror = null; image.src = post.thumb; };
      push(post.account + "の投稿", h("p", { class: "note" }, timeText(post.at), post.spot ? "　" + post.spot : ""), image ? h("div", { class: "drill-photo" }, image) : null,
        h("p", { class: "post-text" }, post.phrases.map((x) => h("span", {}, x))),
        links([["投稿した人のまとめ", 1, "人", () => person(post.who)], ["いいね！", liked.length, "件", () => openActions(post.account + "の投稿へのいいね！", "いいね！", liked)]]), note("閲覧 " + num(post.pv) + "回（運営を除く）"));
    }

    // ---- 利用者（端末） ----
    const usersOf = (dim, p, share, pick) => users.keys(dim).map((key) => ({ key, value: users.count(dim, key, p) })).filter((x) => x.value).sort((a, b) => b.value - a.value)
      .map((x) => ({ label: x.key, value: x.value, text: pct(x.value, share), pick: pick ? () => pick(x.key) : null }));
    const daily = (dim, key, p, color = "c-access") => block("日別（人）", D.columns({ days: p.days, mainDays, unit: "人", color, small: true, value: (d) => users.count(dim, key, D.oneDay(d)) }));
    /** みんまちDROPと埋め込みMAPを2本並べた日別の人数。押すと、その日の内訳を開く。 */
    const dailySites = (p, small) => D.columns({ days: p.days, mainDays, unit: "人", small, value: (d) => users.count("all", "all", D.oneDay(d)), pick: openDay,
      series: SITES.map((s) => ({ ...s, value: (d) => users.count("site", s.key, D.oneDay(d)) })) });
    const colorOf = (site) => SITES.find((s) => s.key === site).color;
    /** 端末ごとに、2つのサイトの人数を並べる。 */
    const devicePairs = (p) => D.pairs(users.keys("device").map((key) => ({ label: key, all: users.count("device", key, p),
      parts: SITES.map((s) => ({ ...s, value: users.count("site_device", s.key + "|" + key, p), text: "閲覧 " + num(pv("site_device", s.key + "|" + key, p)) + "回", pick: () => openDevice(key, p, s.key) })).map((x) => ({ ...x, pick: x.value ? x.pick : null })) }))
      .filter((x) => x.all).sort((a, b) => b.all - a.all), "人");
    /** 期間中に、登録・ログイン・投稿などの記録がある会員（利用アカウント） */
    const accountsIn = (p) => all.filter((x) => joins(x, p) || x.visits.some((v) => p.has(v.date)) || Object.values(x.acts).flat().some((a) => p.has(a.day)));
    const members = (p, test = () => true) => all.filter((x) => x.visits.some((v) => p.has(v.date) && test(v)));
    /** スポット別の項目。[サイト, 人数の説明, 回数の説明] */
    const SPOT_DIMS = { spot_page: [DROP, "みんまちDROPで見た人", "みんまちDROPでの閲覧"], spot_map: [MAP, "埋め込みMAPで開いた人", "埋め込みMAPで開いた回数"],
      pin_spot: [MAP, "埋め込みMAPでピンを押した人", "埋め込みMAPでピンを押した回数"], pin_func_spot: [MAP, "この開き方の地図でピンを押した人", "この開き方の地図でピンを押した回数"], moved_spot: [DROP, "埋め込みMAPから移動した人", "埋め込みMAPから移動した閲覧"] };
    const PIN_NOTE = "埋め込みMAPの中でピンを押した回数です（GAの pin_click）。同じピンをもう一度押した分も数えています。閲覧数には入れていません。";
    const TOP = 10;   // スポットの棒を、はじめに出す数。残りは「すべて表示」で出す
    /** ピンを押した回数の多いスポット。func を渡すと、その開き方の地図で押した分だけ。 */
    const topPins = (p, func = "") => {
      const dim = func ? "pin_func_spot" : "pin_spot";
      const list = users.keys("pin_spot").map((name) => [name, pv(dim, (func ? func + "|" : "") + name, p)]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]);
      return block("よく見られたスポット（ピンを押した回数）", D.barsTop(list.map(([name, value]) => ({ label: name, value, pick: () => openSpot(name, p, dim, true, func) })), TOP, "c-map", "回"), note(PIN_NOTE));
    };
    /** スポットの棒。dim は SPOT_DIMS のどれか */
    const topSpots = (dim, p, count = (k) => users.count(dim, k, p), unit = "人") => {
      const list = users.keys(dim).map((k) => [k, count(k)]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]);
      return D.barsTop(list.map(([name, value]) => ({ label: name, value, pick: () => openSpot(name, p, dim, unit === "回") })), TOP, colorOf(SPOT_DIMS[dim][0]), unit);
    };
    const actsIn = (type, p) => actions.filter((a) => a.type === type && p.has(a.day));
    /** 期間中に登録したか。登録日のない人（直接追加した建物ホスト）は、全期間のときだけ数える。 */
    const joins = (x, p) => x.when === "新規" && (x.joined ? p.has(x.joined) : isWhole(p));
    const joinedIn = (p) => all.filter((x) => joins(x, p));

    const funcSite = (func) => (D.MAP_FUNCS.includes(func) ? MAP : DROP);
    const funcBars = (p, site) => D.bars(usersOf("func", p, users.count("site", site, p), (k) => openFunc(k, p)).filter((x) => funcSite(x.label) === site), colorOf(site), "人");
    /** みんまちDROP・埋め込みMAP・両方の人数へ進むボタン */
    const siteLinks = (p) => [...SITES.map((s) => [s.key, users.count("site", s.key, p), "人", () => openSite(s.key, p)]), ["両方を利用", D.bothOf(users, p), "人", () => openBoth(p)]];
    const memberLinks = (p, title) => { const active = accountsIn(p); return [["利用アカウント", active.length, "人", () => openPeople(title + "：利用アカウント", active)], ["アカウント登録", joinedIn(p).length, "人", () => openPeople(range(p) + "アカウント登録", joinedIn(p))],
      ...Object.keys(TYPES).map((type) => [type, actsIn(type, p).length, "件", () => openActions(range(p) + type, type, actsIn(type, p))])]; };

    /** 利用者の内訳。1日だけの期間なら、その日の動きになる。 */
    function openUsers(p = everyDay) {
      const title = range(p) + "利用者", n = users.count("all", "all", p);
      push(title, total(n, "人", "閲覧 " + num(pv("all", "all", p)) + "回"), links(siteLinks(p)), note(SITE_NOTE), halfBlock("all", "all", p, (q) => openUsers(q)),
        p.days.length > 1 ? block("日別（人）", dailySites(p, true)) : null,
        block("新規・既存", D.bars(usersOf("visitor", p, n, (k) => openVisitor(k, p)), "c-access", "人")),
        block("端末", devicePairs(p)),
        block("ログインの有無", D.bars(usersOf("login", p, n), "c-access", "人"), note("ログインありは、期間中に一度でもログインして閲覧した端末です。")),
        block("会員の動き", links(memberLinks(p, title)), note("利用アカウントは、期間中に登録・ログイン・投稿などの記録がある会員です。" + LOGIN_NOTE)));
    }
    /** みんまちDROPが始まる前と後の人数。期間がどちらかだけなら出さない。 */
    function halfBlock(dim, key, p, open) {
      const halves = halvesIn(p);
      return halves.length ? block("期間ごとの人数", links(halves.map(([label, q]) => [label, users.count(dim, key, q), "人", () => open(q)])), note("埋め込みMAPは" + md(days[0]) + "から、みんまちDROPは" + md(dropDays[0]) + "から数えています。" + HALF_NOTE)) : null;
    }
    const openDay = (d) => openUsers(D.oneDay(d));
    /** 片方のサイトの内訳 */
    function openSite(site, p = everyDay) {
      const dim = site === MAP ? "spot_map" : "spot_page";
      push(range(p) + site + "の利用者", total(users.count("site", site, p), "人", "閲覧 " + num(pv("site", site, p)) + "回"), links([["両方を利用", D.bothOf(users, p), "人", () => openBoth(p)], ...(site === MAP ? [["ピンを押した人", users.count("pin", "all", p), "人", () => openPins(p)]] : [])]),
        site === MAP ? halfBlock("site", site, p, (q) => openSite(site, q)) : p.has(days[0]) && early.length ? note("みんまちDROPは、" + md(dropDays[0]) + "から数えています。") : null,
        p.days.length > 1 ? daily("site", site, p, colorOf(site)) : null,
        block(site === DROP ? "使った機能" : "開いた画面", funcBars(p, site)),
        block("端末", D.bars(cross("site_device", p, ([s]) => s === site, ([, d]) => d, users.count("site", site, p)), colorOf(site), "人")),
        block("新規・既存", D.bars(cross("site_visitor", p, ([s]) => s === site, ([, v]) => v, users.count("site", site, p)), colorOf(site), "人")),
        site === MAP ? [block("使い始め方（流入分析の人数との違い）", startBars(p)), topPins(p)] : null,
        block(site === MAP ? "リンクでよく開かれたスポット" : "よく見られたスポット", topSpots(dim, p)),
        site === DROP ? note("登録・投稿・スタンプ・いいね！は、すべてみんまちDROPで行われたものです。") : null);
    }
    const START_NOTE = { "最初に埋め込みMAPを開いた（10/19以降）": "10/19以降に初めて使い、最初のページが埋め込みMAPだった人です。流入分析の「埋め込みMAPへの流入」に入ります。",
      "最初に埋め込みMAPを開いた（9/25〜10/18）": "9/25〜10/18に初めて使い、最初のページが埋め込みMAPだった人です。流入分析の「埋め込みMAPへの流入」に入ります（流入分析の期間を10/19以降にすると、入りません）。",
      "9/24以前から利用": "9/25より前に、初めて使った人です。流入分析は、期間中に初めて使った人だけを数えるため、入りません。",
      "位置情報設定ページから記録が始まった": "埋め込みMAPから別のタブで開く、位置情報の設定ページから記録が始まった人です。元データでは「重複」に分けられているため、流入分析には入りません。別の端末と同じ人かどうかは確かめられないので、利用者には入れています。",
      "最初にみんまちDROPを開いた": "期間中に初めて使い、最初のページがみんまちDROPだった人です。流入分析では、10/19以降に使い始めた人だけが、みんまちDROPへの流入に入ります。",
      "最初にほかのイベントのページを開いた": "期間中に初めて使い、最初のページが、中之島版など、ほかのイベントのページだった人です。流入分析には入りません。",
      "初回の記録がない": "GAに、初回アクセスの記録がない人です。流入分析には入りません。" };
    /** 埋め込みMAPの利用者を、使い始め方で分ける。流入分析の人数との違いがわかる。 */
    const startBars = (p = everyDay) => [D.bars(usersOf("map_start", p, users.count("site", MAP, p), (k) => openStart(k, p)), "c-map", "人"),
      note(isAll(p) ? "流入分析の「埋め込みMAPへの流入」に入るのは、「最初に埋め込みMAPを開いた」人だけです（2つの行の合計）。"
        : isWhole(p) && !p.has(early[early.length - 1]) ? "流入分析の「埋め込みMAPへの流入」に入るのは、「最初に埋め込みMAPを開いた（10/19以降）」の人だけです。"
          : "流入分析の「埋め込みMAPへの流入」に入るのは、選んだ期間に初めて来て、最初に埋め込みMAPを開いた人だけです。ここには、それより前に使い始めた人も入るため、一致しません。")];
    function openStart(key, p = everyDay) {
      push(range(p) + "埋め込みMAPの利用者：" + key, total(users.count("map_start", key, p), "人", "埋め込みMAPの閲覧 " + num(pv("map_start", key, p)) + "回"), note(START_NOTE[key]), p.days.length > 1 ? daily("map_start", key, p, "c-map") : null);
    }
    /** 埋め込みMAPの中でピンを押した人 */
    function openPins(p = everyDay) {
      const n = users.count("pin", "all", p);
      push(range(p) + "ピンを押した人", total(n, "人", "ピンを押した回数 " + num(pv("pin", "all", p)) + "回"), note("埋め込みMAPの利用者の " + pct(n, users.count("site", MAP, p)) + " にあたります。"),
        p.days.length > 1 ? daily("pin", "all", p, "c-map") : null,
        block("押したときの地図の開き方", D.bars(D.MAP_FUNCS.map((k) => ({ label: k, value: users.count("pin", k, p), text: num(pv("pin", k, p)) + "回" })), "c-map", "人"), note("両方の開き方で押した人は、どちらにも数えています。")), topPins(p));
    }
    /** 両方を使った人。端末ごとの印は持っていないので、足し引きで求める。 */
    function openBoth(p = everyDay) {
      const at = (q) => D.bothOf(users, q), n = (site) => num(users.count("site", site, p));
      push(range(p) + "両方を利用した人", total(at(p), "人"), note(DROP + " " + n(DROP) + "人 ＋ " + MAP + " " + n(MAP) + "人 − 合計 " + num(users.count("all", "all", p)) + "人 で求めています。"),
        links([...SITES.map((s) => [s.key, users.count("site", s.key, p), "人", () => openSite(s.key, p)]), ["埋め込みMAPから移動した人", users.count("moved", "all", p), "人", () => openMoved(p)]]),
        p.days.length > 1 ? block("日別（人）", D.columns({ days: p.days, mainDays, unit: "人", color: "c-access", small: true, value: (d) => at(D.oneDay(d)) }), note("日別は、その日のうちに両方を使った人です。")) : null);
    }
    /** 片方のサイトだけを使った人。全体から、もう片方のサイトの利用者を引いて求める。 */
    function openOnly(site, p = everyDay) {
      const other = SITES.map((s) => s.key).find((k) => k !== site), at = (q) => users.count("all", "all", q) - users.count("site", other, q), n = at(p);
      const rest = (dim, cut) => users.keys(dim).map((k) => ({ label: k, value: users.count(dim, k, p) - users.count(cut, other + "|" + k, p) })).filter((x) => x.value > 0).sort((a, b) => b.value - a.value).map((x) => ({ ...x, text: pct(x.value, n) }));
      push(range(p) + site + "だけを利用した人", total(n, "人"), note("利用者 " + num(users.count("all", "all", p)) + "人 − " + other + " " + num(users.count("site", other, p)) + "人 で求めています。"),
        links([[site + "の利用者（両方を含む）", users.count("site", site, p), "人", () => openSite(site, p)], ["両方を利用", D.bothOf(users, p), "人", () => openBoth(p)]]),
        block("新規・既存", D.bars(rest("visitor", "site_visitor"), colorOf(site), "人")), block("端末", D.bars(rest("device", "site_device"), colorOf(site), "人"), note("2種類以上の端末で使った人がいるため、足すと上の人数より少し多くなります。")),
        p.days.length > 1 ? block("日別（人）", D.columns({ days: p.days, mainDays, unit: "人", color: colorOf(site), small: true, value: (d) => at(D.oneDay(d)) }), note("日別は、その日に" + other + "を使わなかった人です。別の日に使った人も入るため、足しても上の人数にはなりません。")) : null);
    }
    const VISITOR_NOTE = Object.fromEntries(D.VISITORS.map(([key, , when]) => [key, when ? when + (when.includes("以") ? "に" : "の間に") + "、初めて使った人です（GAの初回アクセスの記録で分けています）。" : "初回アクセスの記録がなく、新規か既存かを分けられない人です。"]));
    /** 新規・既存（端末の初回アクセスで分けたもの。会員の新規・既存とは別）。site を渡すと、そのサイトの利用者だけ。 */
    function openVisitor(kind, p = everyDay, site = "") {
      const [dim, key] = site ? ["site_visitor", site + "|" + kind] : ["visitor", kind];
      push(range(p) + (site ? site + "の" : "") + "利用者：" + kind, total(users.count(dim, key, p), "人"), note(VISITOR_NOTE[kind]), p.days.length > 1 ? daily(dim, key, p, site ? colorOf(site) : "c-access") : null,
        site ? null : block("使ったサイト", D.bars(SITES.map((s) => ({ label: s.key, value: users.count("site_visitor", s.key + "|" + kind, p) })), "c-access", "人"), note(SITE_NOTE)));
    }
    const cross = (dim, p, test, name, share) => usersOf(dim, p, share).filter((x) => test(x.label.split("|"))).map((x) => ({ ...x, label: name(x.label.split("|")) }));
    const FUNC_NOTE = { "スポット閲覧": "スポットの詳細ページです。イケフェス以外のスポットも、少し含みます。一覧のページは「スポット一覧」に分けています。", "スポット一覧": "スポットの一覧ページです（スポットTOP、絞り込みの結果、注目スポット）。" };
    function openFunc(key, p = everyDay) {
      const title = range(p) + key, n = users.count("func", key, p), used = members(p, (v) => v.funcs.some(([k]) => k === key)), color = colorOf(funcSite(key));
      const dim = { "スポット閲覧": "spot_page", [MAP_LINK]: "spot_map" }[key];
      push(title, total(n, "人", "閲覧 " + num(pv("func", key, p)) + "回"), FUNC_NOTE[key] ? note(FUNC_NOTE[key]) : null, note(LOGIN_NOTE), links([["ログインして使った会員", used.length, "人", () => openPeople(title + "：会員", used)]]),
        p.days.length > 1 ? daily("func", key, p, color) : null, block("端末", D.bars(cross("func_device", p, ([f]) => f === key, ([, d]) => d, n), color, "人")),
        D.MAP_FUNCS.includes(key) ? topPins(p, key) : null,
        dim ? block((key === MAP_LINK ? "リンクでよく開かれたスポット" : "よく見られたスポット") + "（閲覧数）", topSpots(dim, p, (k) => pv(dim, k, p), "回"), key === MAP_LINK ? note("スポットを指定したリンクから、地図のページを開いた回数です。") : null) : null);
    }
    function openDevice(key, p = everyDay, site = DROP) {
      const id = site + "|" + key, n = users.count("site_device", id, p);
      push(range(p) + key + "の利用者（" + site + "）", total(n, "人", "閲覧 " + num(pv("site_device", id, p)) + "回"), p.days.length > 1 ? daily("site_device", id, p, colorOf(site)) : null,
        block("使った機能", D.bars(cross("func_device", p, ([f, d]) => d === key && funcSite(f) === site, ([f]) => f, n), colorOf(site), "人")));
    }
    /** スポット別の流入。[見出し, dash_users.csv の dim] */
    // スポットごとに並べる棒。[名前, dash_users.csv・dash_pv.csv の dim, 色]。ページ利用のスポット別ランキングでも使う
    const SEEN = [["みんまちDROP（スポット詳細）", "spot_page", "c-site"], ["埋め込みMAP（イケフェス公式から）", "spot_map", "c-map"], ["埋め込みMAP（スポットをタップ）", "pin_spot", "c-pin"]];
    const FLOWS = [["イケフェス公式 → 埋め込みMAP", "spot_map", "c-map"], ["埋め込みMAP → みんまちDROP", "moved_spot", "c-site"]];
    const FLOW_NOTE = "「イケフェス公式 → 埋め込みMAP」は、スポットを指定したリンクから開いた人です。「埋め込みMAP → みんまちDROP」は、「Read more」からスポット詳細を開いた人です。";
    /** スポットの内訳。先頭には、dim（SPOT_DIMS のどれか）の人数と回数を出す。times を true にすると回数を大きく出す（回数の棒から開いたとき）。func は、dim が pin_func_spot のときの地図の開き方。 */
    function openSpot(name, p = everyDay, dim = "spot_page", times = false, func = "") {
      const key = (func ? func + "|" : "") + name, people_ = users.count(dim, key, p), views = pv(dim, key, p);
      const at = (type) => actions.filter((a) => a.type === type && a.spot === name && p.has(a.day));
      const both = (of) => SEEN.map(([label, d]) => ({ label, value: of(d, name, p) }));
      push(range(p) + name + (func ? "（" + func + "）" : ""), times ? total(views, "回", SPOT_DIMS[dim][2] + "　" + num(people_) + "人") : total(people_, "人", SPOT_DIMS[dim][1] + "　" + num(views) + "回"),
        func ? note("上の数字と日別は、「" + func + "」で開いた地図の分です。その下は、すべての開き方を合わせた数です。") : null,
        links([...["スタンプ", "投稿"].map((type) => [type, at(type).length, "件", () => openActions(name + "：" + type, type, at(type))])]),
        p.days.length > 1 ? daily(dim, key, p, colorOf(SPOT_DIMS[dim][0])) : null,
        block("見た人", D.bars(both(users.count), "c-access", "人")), block("見られた回数", D.bars(both(pv), "c-access", "回")),
        block("流入経路", D.bars(FLOWS.map(([label, d]) => ({ label, value: users.count(d, name, p), text: num(pv(d, name, p)) + "回" })), "c-access", "人"), note(FLOW_NOTE)), note(LOGIN_NOTE));
    }

    /** スポット詳細の全閲覧数（回）。埋め込みMAPから開いた分と、それ以外に分ける。 */
    function openPages(p = everyDay) {
      const n = pv("func", "スポット閲覧", p), from = pv("moved", "all", p);
      push(range(p) + "スポット詳細の全閲覧数", total(n, "回"), links([["スポット閲覧の利用者", users.count("func", "スポット閲覧", p), "人", () => openFunc("スポット閲覧", p)]]),
        p.days.length > 1 ? block("日別（回）", D.columns({ days: p.days, mainDays, unit: "回", color: "c-site", small: true, value: (d) => pv("func", "スポット閲覧", D.oneDay(d)) })) : null,
        block("どこから開いたか", D.bars([["埋め込みMAPから", from], ["それ以外", n - from]].map(([label, value]) => ({ label, value, text: pct(value, n) })), "c-site", "回"), note("「それ以外」は、みんまちDROPの中のページ、検索、リンクなどから開いた分です。スポットの一覧ページは入れていません。イケフェス以外のスポットは、少し含みます。")));
    }

    // ---- 埋め込みMAPからみんまちDROPへの移動 ----
    function openMoved(p = everyDay) {
      const n = users.count("moved", "all", p), site = users.count("site", DROP, p);
      push(range(p) + "埋め込みMAPから移動した人", total(n, "人", "スポット詳細の閲覧 " + num(pv("moved", "all", p)) + "回"),
        note("埋め込みMAPの「Read more」のリンクから、みんまちDROPのスポット詳細を開いた人です。みんまちDROPの利用者の " + pct(n, site) + " にあたります。"),
        p.days.length > 1 ? daily("moved", "all", p, "c-site") : null,
        block("移動先のスポット", D.table([{ label: "スポット", cell: (x) => x.name }, { label: "移動した人", cell: (x) => h("strong", {}, num(x.n)) }, { label: "閲覧", cell: (x) => num(x.views) }],
          users.keys("moved_spot").map((name) => ({ name, n: users.count("moved_spot", name, p), views: pv("moved_spot", name, p) })).filter((x) => x.n).sort((a, b) => b.n - a.n || b.views - a.views), 15)));
    }
    const clicks = t("map_clicks");
    /** 「Read more」のクリック。link はリンク先。期間で絞らず、記録のある日をすべて出す。 */
    function openClicks(link, period) {
      const rows = (kind) => clicks.filter((r) => r.link === link && r.kind === kind), [all_] = rows("合計");
      const days_ = rows("日").map((r) => ({ ...r, key: String(r.key) })).filter((r) => !period || period.has(r.key));
      push(period ? range(period) + "「Read more」のクリック：" + link : link + "への移動", total(sum(days_, (r) => r.clicks), "回", period ? null : num(all_.users) + "人"),
        note("運営を除きます。クリックが記録されていない人もいるため、実際より少なめに出ます。"),
        block("日別（回）", D.table([{ label: "日", cell: (r) => dayText(r.key) }, { label: "クリック", cell: (r) => h("strong", {}, num(r.clicks)) }, { label: "人数", cell: (r) => num(r.users) }], days_, 15)),
        period ? null : block("スポット", D.barsTop(rows("スポット").sort((a, b) => b.clicks - a.clicks).map((r) => ({ label: String(r.key), value: r.clicks, text: num(r.users) + "人" })), TOP, "c-map", "回")));
    }

    // ---- 流入 ----
    /**
     * 新しい利用者の内訳。f で絞り込む（省くと全体）。
     * map：埋め込みMAPに着地した人だけ（true）・以外だけ（false）、entry：埋め込みMAPの開き方、referrer：参照元、category：流入の種類、source：流入元、landing：着地先
     */
    function openInflow(p, f = {}) {
      const match = (x, category) => (f.map === undefined || isMap(x) === f.map) && (!f.entry || x.entry === f.entry) && (f.referrer === undefined || x.referrer === f.referrer)
        && (!f.category || category === f.category) && (f.source === undefined || String(x.source) === String(f.source)) && (f.landing === undefined || x.landing === f.landing);
      const rows = inflow.filter((r) => p.has(r.date) && r.category !== "集計対象外（重複）" && match(r, r.category));
      const from = f.referrer === undefined ? all.filter((x) => x.inflow && match(x, x.inflow)) : null;   // 会員の一覧には参照元がない
      const n = sum(rows, (r) => r.users), name = f.landing ?? f.source ?? f.category ?? (f.referrer && "参照元：" + f.referrer) ?? f.entry ?? (f.map ? "埋め込みMAPへの流入" : "新しい利用者"), title = range(p) + (name || "説明なし");
      const maps = new Set(rows.map(isMap)), color = maps.size === 1 ? colorOf(maps.has(true) ? MAP : DROP) : "c-access";   // 着地したサイトの色
      const by = (of) => [...rows.reduce((m, r) => m.set(of(r), (m.get(of(r)) || 0) + r.users), new Map())].sort((a, b) => b[1] - a[1]);
      const bars = (label, of, key) => block(label, D.bars(by(of).map(([k, v]) => ({ label: k || "（説明なし）", value: v, text: pct(v, n), pick: () => openInflow(p, { ...f, [key]: k }) })), color, "人"));
      push(title, total(n, "人", "新しい利用者"), from ? [links([["このうちログインした会員", from.length, "人", () => openPeople(title + "：会員", from)]]),
          note("会員は、期間全体で数えています。以前から使っている端末でログインした人は入りません。")] : null,
        f.category === "直接流入" ? note(DIRECT_NOTE) : null,
        p.days.length > 1 ? block("日別（人）", D.columns({ days: p.days, mainDays, unit: "人", color: color, small: true, value: (d) => sum(rows.filter((r) => r.date === d), (r) => r.users), pick: (d) => openInflow(D.oneDay(d), f) })) : null,
        f.map === undefined && !f.category && f.landing === undefined ? block("着地したサイト", D.bars([[DROP, false], [MAP, true]].map(([label, map]) => ({ label, value: sum(rows.filter((r) => isMap(r) === map), (r) => r.users), pick: () => openInflow(p, { ...f, map }) })).filter((x) => x.value), color, "人")) : null,
        f.map && !f.entry && f.landing === undefined ? bars("埋め込みMAPの開き方", (r) => r.entry, "entry") : null,
        f.map && f.referrer === undefined ? [bars("参照元（どのサイトから開いたか）", (r) => r.referrer, "referrer"), note("「記録なし」は、参照元がGAに残っていない人です。公式ページから来た人も含まれるとみられますが、記録では確かめられません。")] : null,
        !f.map && !f.category && f.landing === undefined ? bars("流入の種類", (r) => r.category, "category") : null,
        f.source === undefined && !f.map && (f.category || f.landing !== undefined) ? bars("流入元", (r) => r.source, "source") : null,
        f.landing === undefined ? block("着地先（最初に開いたページ）", D.table([
          { label: "ページ", cell: ([k]) => k }, { label: "人数", cell: ([, v]) => h("strong", {}, num(v)) }, { label: "割合", cell: ([, v]) => pct(v, n) },
        ], by((r) => r.landing), 15, ([k]) => openInflow(p, { ...f, landing: k })), rows.some((r) => r.entry === MAP_LINK) ? note("「埋め込みMAP：◯◯」は、◯◯の情報を指定して埋め込みMAPを開いたものです。") : null) : null);
    }

    // ---- アンケート・対面参加者 ----
    const answersOf = (p, item) => p.answers.get(item.survey + item.q) || [];
    /** 設問1つの、選択肢ごとの人数と割合。list は答えた人で、棒の長さは割合（全員で満杯）。 */
    const optionBars = (i, list, color) => D.bars(i.options.map((o) => {
      const chose = list.filter((p) => answersOf(p, i).includes(o));
      return { label: o, value: chose.length, text: pct(chose.length, list.length), pick: chose.length ? () => openPeople(o, chose, { color }) : null };
    }), color, "人", list.length);
    /** 選択肢にない答え（自由記述）。 */
    const freeText = (i, list) => list.flatMap((p) => answersOf(p, i).filter((a) => !i.options.includes(a)).map((a) =>
      note("自由記述：", h("button", { type: "button", class: "link", onclick: () => person(p) }, a))));
    /** 特典応募時のアンケート。選択肢を押すと、そう答えた人の一覧になる。 */
    function openSurvey(title, list) {
      push(title, total(list.length, "人"), note("選択肢を押すと、そう答えた人が出ます。複数選択の設問は、合計が人数と一致しません。"),
        links([["回答した人", list.length, "人", () => openPeople(title + "：人", list)]]),
        PRIZE.map((i) => block(i.question, optionBars(i, list, "c-access"), freeText(i, list))));
    }
    const UNKNOWN = "確認できず";
    /** 対面参加者リストの1人。閲覧した順に、すべてのページを並べる。 */
    function openListedPerson(r) {
      const log = t("listed_log").filter((x) => x.no === r.no).map((x) => ({ ...x, day: String(x.at).slice(0, 10), at: String(x.at).slice(11, 16) }));
      const devices = new Set(log.map((x) => x.device)).size > 1;   // 端末が1種類なら、上の説明だけで足りる
      push("対面参加者 " + r.no, note(r.group + "、" + r.device + "、" + r.days.map(dayText).join("・")), total(r.pv, "回", "閲覧"),
        timeline(log, (x) => {
          const extra = [x.source && "流入元：" + x.source, devices && x.device].filter(Boolean).join("、");
          return x.page + (extra ? "（" + extra + "）" : "");
        }),
        block("使った機能（回）", D.bars(r.funcs.map(([label, value]) => ({ label, value })), "c-access", "回")));
    }
    function openListed(title, group) {
      const list = t("listed_people").filter((r) => !group || r.group === group).map((r) => ({ ...r, days: String(r.dates).split(" "), funcs: unpack(r.funcs) }));
      const cols = [["番号", (r) => r.no], ["区分", (r) => r.group], ["端末", (r) => r.device], ["閲覧した日", (r) => r.days.map(md).join("、")], ["閲覧数", (r) => r.pv], ["訪問回数", (r) => r.sessions], ["見たスポット数", (r) => r.spots],
        ["使った機能", (r) => r.funcs.map(([k, n]) => k + " " + n).join("、")], ["登録", () => UNKNOWN], ["スタンプ", () => UNKNOWN], ["投稿", () => UNKNOWN]];
      push(title, total(list.length, "人"), note("リストの人はアカウントとつながらないため、名前はなく、登録・スタンプ・投稿をしたかどうかは確認できません。行を押すと、期間中の動きを時系列で見られます。"),
        block("", head("1人ごとの利用", csvButton(title, cols, list)), D.table([
          { label: "番号", cell: (r) => r.no }, ...(group ? [] : [{ label: "区分", left: true, cell: (r) => r.group }]), { label: "端末", left: true, cell: (r) => r.device }, { label: "閲覧した日", left: true, cell: (r) => r.days.map(md).join("、") }, { label: "閲覧数", cell: (r) => num(r.pv) }, { label: "訪問回数", cell: (r) => num(r.sessions) },
          { label: "スポット", cell: (r) => num(r.spots) }, { label: "登録・スタンプ・投稿", cell: () => h("span", { class: "zero" }, UNKNOWN) },
        ], list, 0, openListedPerson)));
    }

    return { push, total, block, note, links, daily, post: openPost, PRIZE, items, answersOf, options: optionBars, freeText, VISIT, DIMS, csvButton, all, actions, posts, everyDay, applied, experienced, did, nameOf, dupNote, DUP_NOTE, WHEN, isWhole, halvesIn, HALVES, HALF_NOTE, joinedIn, actsIn, members,
      people: openPeople, person, acts: openActions, users: openUsers, day: openDay, func: openFunc, device: openDevice, spot: openSpot, site: openSite, both: openBoth, only: openOnly, visitor: openVisitor, startBars, moved: openMoved, pages: openPages, clicks: openClicks, dailySites, devicePairs, SITE_NOTE, DIRECT_NOTE, SEEN, FLOWS, FLOW_NOTE, FIRST, inflow: openInflow, isMap, survey: openSurvey, listed: openListed, range };
  };
})();
