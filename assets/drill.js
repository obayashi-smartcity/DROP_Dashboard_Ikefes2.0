/**
 * 掘り下げパネル：数字・棒・表の行を押すと画面の右に開き、内訳 → 人や投稿の一覧 → その人のまとめ、と進む。
 * 各ページは const X = D.drill(t, meta) で用意し、X.people(...) などを押したときに呼ぶ。
 */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, num, pct, sum, md } = D;

  const TYPES = { "投稿": "c-post", "スタンプ": "c-stamp", "いいね！": "c-post" };
  const WHEN = ["新規", "既存", "別の流入で登録", "登録日不明"];
  const ENTRY = ["埋め込みMAPそのもの", "スポットの詳細ページからのリンク"];
  const DUP_NOTE = "（1）（2）は、同じ名前の人を見分けるための番号です。ニックネームの一部ではありません。";
  const WHEN_NOTE = "新規は、イケフェスをきっかけに期間中に登録した人です。既存は、期間の前に登録した人です。";
  const UNKNOWN_NOTE = "登録日不明は、会員登録の手続きを通さず、データベースに直接追加した建物ホストのアカウントです。データの誤りではありません。";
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
    h("button", { type: "button", class: "drill-link", disabled: !n, onclick: go }, h("span", {}, label), h("strong", {}, num(n)), unit)));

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
      const top = dim.groups.slice(0, 12);
      chart.replaceChildren(D.bars(top.map(bar), color, unit));
      if (dim.groups.length > top.length) {
        const more = h("button", { type: "button", class: "btn btn-more", onclick: () => chart.replaceChildren(D.bars(dim.groups.map(bar), color, unit)) }, "すべて表示（" + num(dim.groups.length) + "項目）");
        chart.append(more);
      }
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
    const users = D.userCounter(t("users"), meta), pv = D.pvCounter(t("pv")), days = D.daysOf(meta), mainDays = D.mainDaysOf(meta);
    const inflow = t("inflow");
    const isMap = (r) => ENTRY.includes(r.entry);   // 着地先が埋め込みMAPか
    const everyDay = { from: days[0], to: days[days.length - 1], days, has: () => true };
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
    const DIMS = [
      ["種類", (p) => p.kind, ["一般", "建物ホスト"]], ["新規・既存", (p) => p.when, WHEN],
      ["したこと", did, ["投稿した", "スタンプを押した", "いいね！した", "特典に応募した", "どれもしていない"]],
      ["性別", (p) => p.gender], ["年代", (p) => p.age, ["10代", "20代", "30代", "40代", "50代", "60代", "70代", "80代", "90代", "未回答・不明"]],
      ["お住まい", answer(AREA), AREA && [...AREA.options, "回答なし"]], ["イケフェスの参加回数", answer(TIMES), TIMES && [...TIMES.options, "回答なし"]],
      ["最初の流入", (p) => p.inflow || "記録なし"],
    ];
    const PEOPLE_CSV = [
      ["ニックネーム", (p) => p.name], ["同名の番号", (p) => p.dup], ["種類", (p) => p.kind], ["新規・既存", (p) => p.when], ["登録日", (p) => p.joined], ["性別", (p) => p.gender], ["年代", (p) => p.age],
      ["お住まい", answer(AREA)], ["イケフェスの参加回数", answer(TIMES)], ["最初の流入", (p) => p.inflow], ["流入元", (p) => p.source], ["着地先", (p) => p.landing], ["閲覧した日数", (p) => p.visits.length], ["閲覧数", (p) => sum(p.visits, (v) => v.pv)],
      ["投稿", (p) => p.acts["投稿"].length], ["スタンプ", (p) => p.acts["スタンプ"].length], ["いいね！", (p) => p.acts["いいね！"].length], ["特典応募", (p) => (applied(p) ? "あり" : "")],
    ];
    function peopleTable(title, list) {
      const count = (type) => ({ label: type, cell: (p) => (p.acts[type].length ? num(p.acts[type].length) : h("span", { class: "zero" }, "0")) });
      const sorted = [...list].sort((a, b) => b.acts["投稿"].length - a.acts["投稿"].length || b.acts["スタンプ"].length - a.acts["スタンプ"].length || b.acts["いいね！"].length - a.acts["いいね！"].length || a.p - b.p);
      return block("", head("人の一覧", csvButton(title, PEOPLE_CSV, sorted)), D.table([
        { label: "ニックネーム", cell: (p) => nameOf(p) }, { label: "種類", left: true, cell: (p) => p.kind }, { label: "新規・既存", left: true, cell: (p) => p.when },
        count("投稿"), count("スタンプ"), count("いいね！"),
      ], sorted, 20, person), dupNote(list), note(WHEN_NOTE), list.some((p) => p.when === "登録日不明") ? note(UNKNOWN_NOTE) : null);
    }
    /** 人の集まりを開く。list は people の値の配列。 */
    function openPeople(title, list, { color = "c-signup", notes = [], extra = null } = {}) {
      push(title, total(list.length, "人"), notes.map((x) => note(x)), extra,
        breakdown(list, DIMS, color, "人", (label, sub) => openPeople(title + "：" + label, sub, { color })), list.length ? peopleTable(title, list) : null);
    }

    /** 日ごとに分けた時系列。log は [{ day, at（時刻。なければ空）, … }]、line は1件の表示を返す関数。 */
    function timeline(log, line) {
      const byDay = [...new Set(log.map((x) => x.day))];
      return block("期間中の動き", byDay.length ? h("ol", { class: "drill-log" }, byDay.map((d) => h("li", {}, h("strong", {}, dayText(d)),
        h("ul", {}, log.filter((x) => x.day === d).map((x) => h("li", {}, x.at ? h("time", {}, x.at) : null, h("span", {}, line(x)))))))) : h("p", { class: "empty-state" }, "期間中の記録はありません。"));
    }

    // ---- その人のまとめ ----
    function person(p) {
      const fact = (label, value) => [h("dt", {}, label), h("dd", {}, value || "—")];
      const views = sum(p.visits, (v) => v.pv);
      const log = [
        ...(p.joined && days.includes(p.joined) ? [{ day: p.joined, at: "", text: "アカウントを登録" }] : []),
        ...p.visits.map((v) => ({ day: v.date, at: "", text: "ログインして" + num(v.pv) + "ページ閲覧（" + v.funcs.slice(0, 3).map(([k, n]) => k + " " + n).join("、") + (v.funcs.length > 3 ? " など" : "") + "）" })),
        ...actions.filter((a) => a.who === p).map((a) => ({ day: a.day, at: a.at.slice(11, 16), act: a })),
      ].sort((a, b) => (a.day + a.at < b.day + b.at ? -1 : a.day + a.at > b.day + b.at ? 1 : 0));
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
        block("プロフィール", h("dl", { class: "drill-facts" }, fact("登録日", p.joined ? p.joined.replace(/-/g, "/") : "なし（データベースに直接追加したアカウント）"), fact("性別", p.gender), fact("年代", p.age), fact("お住まい", answer(AREA)(p)),
          fact("イケフェスの参加", answer(TIMES)(p)), fact("最初の流入", p.inflow ? p.inflow + (p.source ? "（" + p.source + "）" : "") : "記録なし"), p.landing ? fact("着地先", p.landing) : null, fact("ログイン中の閲覧", views ? num(views) + "ページ（" + p.visits.length + "日）" : "記録なし"))),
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
    const daily = (dim, key, p) => block("日別（人）", D.columns({ days: p.days, mainDays, unit: "人", color: "c-access", small: true, value: (d) => users.count(dim, key, D.oneDay(d)), pick: dim === "all" ? (d) => openDay(d) : null }));
    const members = (p, test = () => true) => all.filter((x) => x.visits.some((v) => p.has(v.date) && test(v)));
    const spotBars = (list, p) => D.bars(list.slice(0, 10).map(([name, value, unit]) => ({ label: name, value, pick: () => openSpot(name, p) })), "c-access", list.length ? list[0][2] : "人");
    const topSpots = (p) => spotBars(users.keys("spot").map((k) => [k, users.count("spot", k, p), "人"]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]), p);
    const actsIn = (type, p) => actions.filter((a) => a.type === type && p.has(a.day));
    const joinedIn = (p) => all.filter((x) => x.when === "新規" && p.has(x.joined));

    /** 利用者の内訳。1日だけの期間なら、その日の動きになる。 */
    function openUsers(p = everyDay) {
      const title = range(p) + "利用者", n = users.count("all", "all", p), login = members(p);
      push(title, total(n, "人", "閲覧 " + num(pv("all", "all", p)) + "回"), note("運営と、地図から別のタブで開いた重複を除き、端末ごとに1人と数えています。" + LOGIN_NOTE),
        links([["ログインした会員", login.length, "人", () => openPeople(title + "：ログインした会員", login)], ["アカウント登録", joinedIn(p).length, "人", () => openPeople(range(p) + "アカウント登録", joinedIn(p))],
          ...Object.keys(TYPES).map((type) => [type, actsIn(type, p).length, "件", () => openActions(range(p) + type, type, actsIn(type, p))])]),
        p.days.length > 1 ? daily("all", "all", p) : null,
        block("使った機能", D.bars(usersOf("func", p, n, (k) => openFunc(k, p)), "c-access", "人")),
        block("端末", D.bars(usersOf("device", p, n, (k) => openDevice(k, p)), "c-access", "人")),
        block("ログインの有無", D.bars(usersOf("login", p, n), "c-access", "人"), note("ログインありは、期間中に一度でもログインして閲覧した端末です。")),
        block("よく見られたスポット（上位10）", topSpots(p)));
    }
    const openDay = (d) => openUsers({ from: d, to: d, days: [d], has: (x) => x === d });
    const cross = (p, test, name) => usersOf("func_device", p, 0).filter((x) => test(x.label.split("|"))).map((x) => ({ ...x, label: name(x.label.split("|")) }));
    function openFunc(key, p = everyDay) {
      const title = range(p) + key, n = users.count("func", key, p), used = members(p, (v) => v.funcs.some(([k]) => k === key));
      const dim = { "スポット閲覧": "spot_page", "埋め込みMAP利用": "spot_map" }[key];
      const spots = dim ? users.keys("spot").map((k) => [k, pv(dim, k, p), "回"]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]) : [];
      push(title, total(n, "人", "閲覧 " + num(pv("func", key, p)) + "回"), note(LOGIN_NOTE), links([["ログインして使った会員", used.length, "人", () => openPeople(title + "：会員", used)]]),
        p.days.length > 1 ? daily("func", key, p) : null, block("端末", D.bars(cross(p, ([f]) => f === key, ([, d]) => d).map((x) => ({ ...x, text: pct(x.value, n) })), "c-access", "人")),
        spots.length ? block("よく見られたスポット（上位10、閲覧数）", spotBars(spots, p)) : null);
    }
    function openDevice(key, p = everyDay) {
      const n = users.count("device", key, p);
      push(range(p) + key + "の利用者", total(n, "人", "閲覧 " + num(pv("device", key, p)) + "回"), p.days.length > 1 ? daily("device", key, p) : null,
        block("使った機能", D.bars(cross(p, ([, d]) => d === key, ([f]) => f).map((x) => ({ ...x, text: pct(x.value, n) })), "c-access", "人")));
    }
    function openSpot(name, p = everyDay) {
      const at = (type) => actions.filter((a) => a.type === type && a.spot === name && p.has(a.day));
      push((range(p) ? range(p) : "") + name, total(users.count("spot", name, p), "人", "見た人"),
        links([...["スタンプ", "投稿"].map((type) => [type, at(type).length, "件", () => openActions(name + "：" + type, type, at(type))])]),
        p.days.length > 1 ? daily("spot", name, p) : null,
        block("見られた場所（回）", D.bars([["詳細ページなど", "spot_page"], ["埋め込みMAP", "spot_map"]].map(([label, dim]) => ({ label, value: pv(dim, name, p) })), "c-access", "回")), note(LOGIN_NOTE));
    }

    // ---- 流入 ----
    /**
     * 新しい利用者の内訳。f で絞り込む（省くと全体）。
     * map：埋め込みMAPに着地した人だけ（true）・以外だけ（false）、entry：埋め込みMAPへの入り方、category：流入の種類、source：流入元、landing：着地先
     */
    function openInflow(p, f = {}) {
      const match = (x, category) => (f.map === undefined || isMap(x) === f.map) && (!f.entry || x.entry === f.entry)
        && (!f.category || category === f.category) && (f.source === undefined || String(x.source) === String(f.source)) && (f.landing === undefined || x.landing === f.landing);
      const rows = inflow.filter((r) => p.has(r.date) && r.category !== "集計対象外（重複）" && match(r, r.category));
      const from = all.filter((x) => x.inflow && match(x, x.inflow));
      const n = sum(rows, (r) => r.users), name = f.landing ?? f.source ?? f.category ?? f.entry ?? (f.map ? "埋め込みMAPからの流入" : "新しい利用者"), title = range(p) + (name || "説明なし");
      const by = (of) => [...rows.reduce((m, r) => m.set(of(r), (m.get(of(r)) || 0) + r.users), new Map())].sort((a, b) => b[1] - a[1]);
      const bars = (label, of, key) => block(label, D.bars(by(of).map(([k, v]) => ({ label: k || "（説明なし）", value: v, text: pct(v, n), pick: () => openInflow(p, { ...f, [key]: k }) })), "c-access", "人"));
      push(title, total(n, "人", "新しい利用者"), links([["このうちログインした会員", from.length, "人", () => openPeople(title + "：会員", from)]]),
        note("会員は、期間全体で数えています。以前から使っている端末でログインした人は入りません。"),
        p.days.length > 1 ? block("日別（人）", D.columns({ days: p.days, mainDays, unit: "人", color: "c-access", small: true, value: (d) => sum(rows.filter((r) => r.date === d), (r) => r.users), pick: (d) => openInflow({ from: d, to: d, days: [d], has: (x) => x === d }, f) })) : null,
        f.map && !f.entry && f.landing === undefined ? bars("埋め込みMAPへの入り方", (r) => r.entry, "entry") : null,
        !f.map && !f.category && f.landing === undefined ? bars("流入の種類", (r) => r.category, "category") : null,
        f.source === undefined && (f.category || f.map || f.landing !== undefined) ? bars("流入元", (r) => r.source, "source") : null,
        f.landing === undefined ? block("着地先（最初に開いたページ）", D.table([
          { label: "ページ", cell: ([k]) => k }, { label: "人数", cell: ([, v]) => h("strong", {}, num(v)) }, { label: "割合", cell: ([, v]) => pct(v, n) },
        ], by((r) => r.landing), 15, ([k]) => openInflow(p, { ...f, landing: k })), rows.some((r) => r.entry === ENTRY[1]) ? note("「埋め込みMAP：◯◯」は、イケフェス公式ページの◯◯の詳細ページにあるリンクから開いたものです。") : null) : null);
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

    return { items, answersOf, options: optionBars, freeText, VISIT, DIMS, csvButton, all, actions, posts, everyDay, applied, experienced, did, nameOf, dupNote, DUP_NOTE, WHEN, joinedIn, actsIn, members,
      people: openPeople, person, acts: openActions, users: openUsers, day: openDay, func: openFunc, device: openDevice, spot: openSpot, inflow: openInflow, isMap, survey: openSurvey, listed: openListed, range };
  };
})();
