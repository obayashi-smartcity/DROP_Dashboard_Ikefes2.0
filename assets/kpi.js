/**
 * KPI：目標に対する結果と、その背景（ファネル、閲覧、会員、時間帯、流入、エリア、再訪、体験価値）を1ページで見せる。
 *
 * 指標と目標値は、手書きの表 dash_kpi.csv の行で決まる。行を足すと、カードに1つ増える（画面の変更は不要）。
 *   group / title：KPIの番号と名前。segment：施策の対象者（下の SEGMENTS か POSTS の名前）。calc：計算の名前（下の CALCS）。arg：アンケートの選択肢の文（一部でよい）。
 *   target：目標値（空なら目標なし）。num / den：データで数えられないときに、手で入れる分子と分母（入れると「参考値」になる）。num_label / den_label はその名前。
 *   group が「ファネル」の行は、段階ごとの目安。「現地の記録」の行は、手入力の人数（num）。
 * 新しい計算は CALCS に、新しい節は kpi.html に <section> を足して増やす。ページ上部の目次は、見出しから自動で作る。
 */
(() => {
  "use strict";
  const D = window.Dashboard;
  const { h, num, pct, put, sum, md, MAP, DROP } = D;
  const MOVED = "埋め込みMAPから移動した人", STAY = "移動していない人";   // dash_users.csv の from
  const [[NEW]] = D.VISITORS;   // 10/19以降に初めて使った人（みんまちDROPの期間の新規）

  D.start((t, meta) => {
    const X = D.drill(t, meta), all = X.everyDay;
    const users = D.userCounter(t("users"), meta), pv = D.pvCounter(t("pv"));
    const U = (dim, key, p = all) => users.count(dim, key, p), V = (dim, key, p = all) => pv(dim, key, p);
    const isNew = (p) => p.when === "新規", isHost = (p) => p.kind === "建物ホスト", has = (type) => (p) => p.acts[type].length > 0;
    const actsOf = (list, type) => list.flatMap((p) => p.acts[type]);
    const link = (text, open) => h("button", { type: "button", class: "link", onclick: open }, text);
    const buttons = (id, list, on, pick) => put(id, list.map((label) => h("button", { type: "button", class: "btn", "aria-pressed": String(label === on), onclick: () => pick(label) }, label)));

    // ---- 指標の計算 ----
    /** 分子・分母の1つ。open があれば、押すと中身が開く。 */
    const term = (label, n, unit, open) => ({ label, n, unit, open });
    const peopleTerm = (label, list) => term(label, list.length, "人", () => X.people(label, list));
    const actsTerm = (type, list) => term(type, list.length, "件", () => X.acts(type, type, list));

    /** 施策の対象者。people：会員、users：利用者の数、views：その人たちの閲覧 */
    const moved = X.all.filter((p) => p.moved === "あり"), onsite = X.all.filter(X.experienced), viewsOf = (list) => sum(list, (p) => p.pv);
    const siteViews = term("みんまちDROPの閲覧", V("site", DROP), "回", () => X.site(DROP)), siteUsers = term("みんまちDROPの利用者", U("site", DROP), "人", () => X.site(DROP));
    const SEGMENTS = {
      "全体": { member: "利用アカウント", people: X.all, users: siteUsers, views: siteViews, viewers: siteUsers },
      "オフライン体験者": { member: "淀屋橋で体験した会員", people: onsite, users: null,
        views: term("ログイン中の閲覧", viewsOf(onsite), "回", () => openViews("淀屋橋で体験した会員", onsite)), viewers: peopleTerm("ログインした会員", onsite.filter((p) => p.pv)) },
      "MAP流入者": { member: "移動した会員", people: moved, users: term(MOVED, U("from", MOVED), "人", () => X.moved()),
        views: term("みんまちDROPの閲覧", V("from", MOVED), "回", () => openMovedViews()), viewers: term(MOVED, U("from", MOVED), "人", () => X.moved()) },
    };
    /** 投稿（公開中のもの）。昨年の公式投稿は、今年の期間に見られた分を数える。 */
    const now = [...X.posts.values()].map((p) => ({ year: "今年", kind: p.kind, account: p.account, at: p.at, pv: p.pv, likes: p.likes, open: () => X.post(p) }));
    const past = t("past_hosts").map((p) => ({ year: "昨年", kind: "建物ホスト", account: String(p.account), at: String(p.at), pv: p.pv_2026, likes: p.likes_2026, pv0: p.pv_2025, likes0: p.likes_2025, open: () => openPast(p) }));
    const official = now.filter((p) => p.kind === "建物ホスト");
    const POSTS = { "全体": [...past, ...now], "公式投稿": [...past, ...official] };
    const postTerm = (label, list, of, unit) => term(label, of ? sum(list, of) : list.length, unit, () => openPosts(label, list));
    const seen = (list) => postTerm("投稿の閲覧", list, (p) => p.pv, "回"), liked = (list) => postTerm("いいね！", list, (p) => p.likes, "件"), count = (list) => postTerm("公開中の投稿", list, null, "件");
    /** 昨年と今年に分けた値。昨年の期間の値は、昨年の実績として見る。 */
    const byYear = (list, make) => ["今年", "昨年"].map((y) => [y + "の投稿だけ", ...make(list.filter((p) => p.year === y))]);
    const thisYear = (name) => POSTS[name].filter((p) => p.year === "今年");
    const lastYear = (a, b) => [["参考：昨年の公式投稿の、昨年の期間の実績", a, b]];
    const pastTerm = (label, of, unit) => term(label, of ? sum(past, of) : past.length, unit);

    const applied = X.all.filter(X.applied);
    const choice = (arg) => X.PRIZE.flatMap((item) => item.options.filter((o) => arg && o.includes(arg)).map((o) => ({ item, option: o })))[0];

    /**
     * 計算の一覧。引数は対象者の名前とアンケートの選択肢。
     * num：分子、den：分母（省くと分子がそのまま値）、percent：割合か、digits：小数の桁、ways：数え方を変えたときの [名前, 分子, 分母]、more：下に足す内訳
     * aside：カードに並べて出す、もう1つの値 [名前, 分子, 分母]（対象の値だけでは読み違えやすいもの）
     */
    const VISITORS = "現地参加者（約）", NEWCOMERS = "現地で新規登録した人";   // dash_kpi.csv の「現地の記録」の label
    const CALCS = {
      "利用者数": (name) => ({ num: SEGMENTS[name].users, digits: 0, ways: name === "全体" ? [] : [["移動の記録がない人も入れる（埋め込みMAPとの両方を使った人）", term("両方を利用", D.bothOf(users, all), "人", () => X.both())]], more: () => usedFuncs() }),
      "会員登録率": (name) => {
        const s = SEGMENTS[name], joined = s.people.filter(isNew), n = peopleTerm("期間中に登録した人", joined);
        const ways = name === "MAP流入者" ? [["登録の前に移動した人だけ", peopleTerm("移動したあとに登録した人", joined.filter((p) => p.moved_when === "登録の前")), s.users],
          ["移動していない人", peopleTerm("移動せずに登録した人", X.joinedIn(all).filter((p) => p.moved === "なし")), term(STAY, U("from", STAY), "人")]]
          : name === "オフライン体験者" ? (!hand[VISITORS] ? [] : [...(hand[NEWCOMERS] ? [["現地で新規登録した人で数える（手入力）", term(NEWCOMERS, hand[NEWCOMERS], "人"), term(VISITORS, hand[VISITORS], "人")]] : []),
            ["期間中に登録した人で数える（登録した人はアンケートの回答から）", n, term(VISITORS, hand[VISITORS], "人")]])
          : [["埋め込みMAPだけの人も分母に入れる（9/25から）", n, term("利用者", U("all", "all"), "人", () => X.users())], ["10/19以降に初めて使った人だけを分母にする", n, term("新規の利用者", U("site_visitor", DROP + "|" + NEW), "人", () => X.visitor(NEW, all, DROP))],
            ["建物ホストを除く（分母は同じ）", peopleTerm("登録した一般の人", joined.filter((p) => !isHost(p))), s.users]];
        return { num: n, den: s.users, percent: true, digits: 1, ways };
      },
      "投稿者率": (name) => {
        const s = SEGMENTS[name], rate = (label, who, list) => [label, peopleTerm("投稿した人", list.filter(has("投稿"))), peopleTerm(who, list)];
        return { num: peopleTerm("投稿した人", s.people.filter(has("投稿"))), den: peopleTerm(s.member, s.people), percent: true, digits: 1, more: () => memberBlock(s.people),
          ways: [...(name === "オフライン体験者" ? [rate("アンケートで「体験した」と答えた人で数える（全員が特典の応募者）", "体験したと答えた会員", s.people)] : []), rate("一般だけ", "一般の会員", s.people.filter((p) => !isHost(p))), rate("建物ホストだけ", "建物ホスト", s.people.filter(isHost)), rate("期間中に登録した人だけ", "期間中に登録した人", s.people.filter(isNew))] };
      },
      "平均投稿数": (name) => {
        const s = SEGMENTS[name], avg = (label, list, who = list.filter(has("投稿"))) => [label, actsTerm("投稿", actsOf(list, "投稿")), peopleTerm(who === list ? s.member : "投稿した人", who)];
        const [, n, den] = avg("", s.people);
        return { num: n, den, digits: 2, more: () => memberBlock(s.people), ways: [avg("投稿していない人も分母に入れる", s.people, s.people), avg("一般だけ", s.people.filter((p) => !isHost(p))), avg("建物ホストだけ", s.people.filter(isHost))] };
      },
      "1人あたりの閲覧数": (name) => {
        const s = SEGMENTS[name], login = (label, list) => [label, term("ログイン中の閲覧", viewsOf(list), "回", () => openViews(label, list)), peopleTerm("ログインした会員", list.filter((p) => p.pv))];
        return { num: s.views, den: s.viewers, digits: 1, aside: name === "オフライン体験者" ? login("会員全体", X.all) : null, more: () => (name === "オフライン体験者" ? null : usedFuncs()),
          ways: name === "全体" ? [["埋め込みMAPも入れる（9/25から）", term("すべての閲覧", V("all", "all"), "回"), term("利用者", U("all", "all"), "人", () => X.users())], login("会員だけ", X.all)]
            : name === "MAP流入者" ? [["移動していない人", term("みんまちDROPの閲覧", V("from", STAY), "回"), term(STAY, U("from", STAY), "人")], login("移動した会員だけ", s.people)] : [login("会員全体（同じ条件での比較用）", X.all)] };
      },
      "いいね！した人の割合": (name) => {
        const s = SEGMENTS[name];
        return { num: peopleTerm("いいね！した人", s.people.filter(has("いいね！"))), den: peopleTerm(s.member, s.people), percent: true, digits: 1, more: () => memberBlock(s.people),
          ways: name === "全体" ? [["今年の投稿の閲覧に対する、いいね！の割合", liked(now), seen(now)]] : [] };
      },
      "投稿数": (name) => ({ num: count(POSTS[name]), digits: 0, aside: ["今年だけ", count(thisYear(name))], ways: byYear(POSTS[name], (l) => [count(l)]), more: () => postBlock(POSTS[name]) }),
      "1投稿あたりの閲覧数": (name) => ({ num: seen(POSTS[name]), den: count(POSTS[name]), digits: 1, aside: ["今年だけ", seen(thisYear(name)), count(thisYear(name))], more: () => postBlock(POSTS[name]),
        ways: [...byYear(POSTS[name], (l) => [seen(l), count(l)]), ...lastYear(pastTerm("投稿の閲覧", (p) => p.pv0, "回"), pastTerm("投稿", null, "件"))] }),
      "閲覧に対するいいね！の割合": (name) => ({ num: liked(POSTS[name]), den: seen(POSTS[name]), percent: true, digits: 1, aside: ["今年だけ", liked(thisYear(name)), seen(thisYear(name))], more: () => postBlock(POSTS[name]),
        ways: [...byYear(POSTS[name], (l) => [liked(l), seen(l)]), ...lastYear(pastTerm("いいね！", (p) => p.likes0, "件"), pastTerm("投稿の閲覧", (p) => p.pv0, "回"))] }),
      "アンケート": (name, arg) => {
        const c = name === "全体" ? null : choice(arg);   // 対象者と全体の区別がないので、値は1つだけ
        if (!c) return {};
        return { num: peopleTerm(c.option, applied.filter((p) => X.answersOf(p, c.item).includes(c.option))), den: term("回答した人", applied.length, "人", () => X.survey("アンケート回答（特典応募）", applied)), percent: true, digits: 1,
          more: () => X.block(c.item.question, X.options(c.item, applied, "c-access")) };
      },
    };

    // ---- 目標の表 ----
    const table = t("kpi"), rows = table.filter((r) => r.calc), hand = Object.fromEntries(table.filter((r) => r.group === "現地の記録").map((r) => [r.label, r.num]));
    const goalOf = (label) => table.find((r) => r.group === "ファネル" && r.label === label);
    const valueOf = (c) => (!c || !c.num || (c.den && !c.den.n) ? null : (c.den ? c.num.n / c.den.n : c.num.n) * (c.percent ? 100 : 1));
    const show = (v, c, unit) => (v === null ? "—" : c.percent ? v.toFixed(c.digits) + "%" : c.digits ? v.toFixed(c.digits) + unit : num(v) + unit);
    const formula = (c) => (!c || !c.num ? "" : [c.num, c.den].filter(Boolean).map((x) => x.label + " " + num(x.n) + x.unit).join(" ÷ "));
    const FEW = 30;   // 分母がこの人数より少ない割合・平均には「少人数」と付ける
    const goals = rows.map((r) => {
      const calc = CALCS[r.calc];
      if (!calc) throw new Error("dash_kpi.csv の calc「" + r.calc + "」は、画面にない計算です");
      const own = calc(r.segment, r.arg), whole = calc("全体", r.arg), manual = r.num !== "";
      if (r.calc === "会員登録率" && !own.den && !manual) own.num = null;   // 分母のわからない割合は出さない
      if (manual) Object.assign(own, { num: term(r.num_label, r.num, "人"), den: r.den === "" ? null : term(r.den_label, r.den, "人") });
      const value = valueOf(own);
      const state = value === null ? "データなし" : manual ? "参考値" : r.target === "" ? "目標なし" : value >= r.target ? "達成" : "未達";
      const few = value !== null && own.den && own.den.unit === "人" && own.den.n < FEW;
      return { ...r, own, whole, manual, value, all: valueOf(whole), state, few };
    });
    const STATES = { "達成": "is-ok", "未達": "is-ng", "参考値": "is-ref", "目標なし": "is-ref", "データなし": "is-ref" };
    const chip = (state) => h("span", { class: "chip " + STATES[state] }, state);
    const goalText = (r) => (r.target === "" ? "目標 未定" : "目標 " + num(r.target) + r.unit);

    put("goals", [...new Set(goals.map((r) => r.group))].map((group) => {
      const list = goals.filter((r) => r.group === group), judged = list.filter((r) => r.state === "達成" || r.state === "未達");
      return h("div", { class: "goal-card" },
        h("div", { class: "goal-head" }, h("h3", {}, h("small", {}, group), list[0].title),
          h("p", {}, "対象：" + list[0].segment, h("strong", {}, "達成 " + judged.filter((r) => r.state === "達成").length + "、未達 " + judged.filter((r) => r.state === "未達").length))),
        list.map((r) => h("div", { class: "goal is-pick" },
          h("div", { class: "goal-top" }, h("span", { class: "goal-label" }, r.label), h("span", { class: "goal-chips" }, r.few ? h("small", {}, "少人数") : null, chip(r.state))),
          h("div", { class: "goal-main" }, h("strong", {}, show(r.value, r.own, r.unit)), h("span", {}, goalText(r)), r.all === null ? null : h("span", {}, "全体 " + show(r.all, r.whole, r.unit)), r.own.aside ? h("span", {}, r.own.aside[0] + " " + show(valueOf({ num: r.own.aside[1], den: r.own.aside[2], percent: r.own.percent }), r.own, r.unit)) : null),
          r.target === "" ? null : h("div", { class: "progress", "aria-hidden": "true" }, h("div", { class: "progress-bar " + STATES[r.state], style: "width:" + Math.min(100, ((r.value || 0) / r.target) * 100) + "%" })),
          h("p", { class: "goal-formula" }, formula(r.own) || "計算に使えるデータがありません"),
          D.hit(() => openGoal(r), r.label + " " + show(r.value, r.own, r.unit) + " " + r.state))));
    }));
    put("goals-csv", X.csvButton("KPIの達成状況", [["KPI", (r) => r.group + " " + r.title], ["指標", (r) => r.label], ["対象", (r) => r.segment], ["対象の値", (r) => show(r.value, r.own, r.unit)], ["全体の値", (r) => show(r.all, r.whole, r.unit)],
      ["目標", (r) => (r.target === "" ? "" : r.target + r.unit)], ["判定", (r) => r.state], ["少人数", (r) => (r.few ? "はい" : "")], ["対象の計算", (r) => formula(r.own)], ["全体の計算", (r) => formula(r.whole)], ["注記", (r) => r.note]], goals));

    /** 分子と分母のボタン */
    const terms = (c) => X.links([c.num, c.den].filter(Boolean).map((x, i) => [(i ? "÷ " : "") + x.label, x.n, x.unit, x.open]));
    function openGoal(r) {
      const bar = (label, v, color) => (v === null || v === "" ? null : { label, value: Number(v.toFixed(r.own.digits)), color });
      const same = (c, [, n, den]) => c.num && c.num.n === n.n && (c.den || {}).n === (den || {}).n;   // 元の値と同じ計算になるものと、分母が0のものは出さない
      const ways = [["", r.own], ["全体", r.whole]].flatMap(([tag, c]) => (c.ways || []).filter((w) => !same(c, w) && (!w[2] || w[2].n)).map((w) => [tag, ...w]))
        .filter((w, i, list) => !list.slice(0, i).some((x) => x[1] === w[1] && same({ num: x[2], den: x[3] }, w.slice(1))));   // 対象者と全体で同じ行は1つにする
      const wayValue = ([, , n, den]) => show(valueOf({ num: n, den, percent: r.own.percent }), r.own, r.unit);
      const handRows = r.manual ? Object.entries(hand) : [];
      X.push(r.group + "：" + r.label,
        h("p", { class: "drill-total" }, h("strong", {}, show(r.value, r.own, r.unit)), h("small", {}, goalText(r)), chip(r.state)), r.note ? X.note(r.note) : null,
        X.block("計算のもと（" + r.segment + "）", r.own.num ? terms(r.own) : h("p", { class: "empty-state" }, "計算に使えるデータがありません。")),
        r.whole.num ? X.block("計算のもと（全体）", terms(r.whole)) : null,
        X.block("目標・全体との比較", D.bars([bar(r.segment, r.value, "c-site"), bar("全体", r.all, "c-access"), bar("目標", r.target, "c-goal")].filter(Boolean), "c-access", r.unit)),
        ways.length ? X.block("数え方による違い", D.table([{ label: "数え方", cell: (w) => [w[1], w[0] ? h("small", {}, w[0]) : null] }, { label: "値", cell: (w) => h("strong", {}, wayValue(w)) },
          { label: "計算", left: true, cell: (w) => h("span", { class: "cell-text" }, [w[2], w[3]].filter(Boolean).map((x, i) => [i ? " ÷ " : "", x.label + " ", x.open && x.n ? link(num(x.n) + x.unit, x.open) : num(x.n) + x.unit])) }], ways)) : null,
        handRows.length ? X.block("現地の記録（手入力）", D.table([{ label: "項目", cell: ([k]) => k }, { label: "人数", cell: ([, n]) => num(n) + "人" }], handRows), X.note("データからは確かめられない値です。変えるときは、Driveの dash_kpi.csv を書き直してください。")) : null,
        r.own.more ? r.own.more() : null);
    }

    // ---- 掘り下げの内訳（投稿・使った機能） ----
    function openPast(p) {
      X.push(p.account + "の投稿（昨年）", h("p", { class: "note" }, String(p.at) + (p.spot ? "　" + p.spot : "")), h("div", { class: "drill-photo" }, D.photo(p.image, p.account + "の投稿写真", "")), h("p", { class: "post-text" }, String(p.text).split("\t").map((x) => h("span", {}, x))),
        D.table([{ label: "", cell: (r) => r[0] }, { label: "昨年の期間", cell: (r) => num(r[1]) }, { label: "今年の期間", cell: (r) => num(r[2]) }], [["閲覧（回）", p.pv_2025, p.pv_2026], ["見た人", p.viewers_2025, p.viewers_2026], ["いいね！（件）", p.likes_2025, p.likes_2026], ["いいね！した人", p.likers_2025, p.likers_2026]]));
    }
    const postRate = (l) => pct(sum(l, (p) => p.likes), sum(l, (p) => p.pv), 1);
    function postBlock(list) {
      const by = [...list.reduce((m, p) => m.set(p.account, [...(m.get(p.account) || []), p]), new Map())].map(([account, l]) => ({ account, l, pv: sum(l, (p) => p.pv), likes: sum(l, (p) => p.likes) })).sort((a, b) => b.pv - a.pv || b.likes - a.likes);
      return X.block("投稿した人ごと（" + num(by.length) + "人）", D.table([{ label: "投稿した人", cell: (r) => r.account }, { label: "投稿", cell: (r) => num(r.l.length) }, { label: "閲覧", cell: (r) => num(r.pv) }, { label: "1投稿あたり", cell: (r) => (r.pv / r.l.length).toFixed(1) },
        { label: "いいね！", cell: (r) => num(r.likes) }, { label: "いいね率", cell: (r) => postRate(r.l) }], by, 15, (r) => openPosts(r.account, r.l)));
    }
    /** 会員ごとの、ログイン中の閲覧 */
    function openViews(label, list) {
      const seers = list.filter((p) => p.pv).sort((a, b) => b.pv - a.pv);
      X.push("ログイン中の閲覧", X.total(viewsOf(list), "回", "ログインした会員 " + num(seers.length) + "人"), X.note("対象：" + label + "。ログインしていないときの閲覧は、だれのものかわからないため入りません。"),
        X.links([[label, list.length, "人", () => X.people(label, list)]]),
        X.block("会員ごとの閲覧（多い順）", D.table([{ label: "会員", cell: (p) => X.nameOf(p) }, { label: "種類", left: true, cell: (p) => p.kind }, { label: "閲覧", cell: (p) => num(p.pv) + "回" }], seers, 15, (p) => X.person(p))));
    }
    /** 埋め込みMAPから移動した人の、みんまちDROPでの閲覧 */
    function openMovedViews() {
      const n = U("from", MOVED), v = V("from", MOVED), funcs = users.keys("func").filter((f) => !D.MAP_FUNCS.includes(f)).map((f) => ({ label: f, value: V("from_func", MOVED + "|" + f), text: num(U("from_func", MOVED + "|" + f)) + "人" }));
      X.push(MOVED + "の閲覧", X.total(v, "回", num(n) + "人"), X.note("埋め込みMAPから移動した人が、みんまちDROPで見たページの回数です。移動する前に見た分も入ります。みんまちDROPの閲覧の " + pct(v, V("site", DROP)) + " にあたります。"),
        X.links([[MOVED, n, "人", () => X.moved()]]), X.block("使った機能（回数）", D.bars(funcs.filter((f) => f.value).sort((a, b) => b.value - a.value), "c-site", "回")));
    }
    function openPosts(title, list) {
      const sorted = [...list].sort((a, b) => b.pv - a.pv || b.likes - a.likes);
      const cols = [["年", (p) => p.year], ["日時", (p) => p.at], ["投稿した人", (p) => p.account], ["種類", (p) => p.kind], ["閲覧", (p) => p.pv], ["いいね！", (p) => p.likes]];
      X.push(title, X.total(list.length, "件", "閲覧 " + num(sum(list, (p) => p.pv)) + "回、いいね！ " + num(sum(list, (p) => p.likes)) + "件"), X.note("閲覧といいね！は、今年の期間の分です。行を押すと投稿が開きます。"),
        h("div", { class: "drill-head" }, h("h3", {}, "投稿の一覧（閲覧の多い順）"), X.csvButton(title, cols, sorted)),
        D.table([{ label: "投稿した人", cell: (p) => p.account }, { label: "日時", left: true, cell: (p) => p.at.slice(0, 10).replace(/-/g, "/") }, { label: "閲覧", cell: (p) => num(p.pv) }, { label: "いいね！", cell: (p) => num(p.likes) }], sorted, 20, (p) => p.open()));
    }
    /** 埋め込みMAPから移動した人と、していない人の、使った機能の違い（それぞれの人数に対する割合） */
    function usedFuncs() {
      const share = (who, func) => (U("from_func", who + "|" + func) / U("from", who)) * 100;
      const funcs = users.keys("func").filter((f) => !D.MAP_FUNCS.includes(f)).map((label) => ({ label, moved: share(MOVED, label), stay: share(STAY, label) })).sort((a, b) => b.moved + b.stay - a.moved - a.stay).slice(0, 8);
      return X.block("使った機能の違い（それぞれの人数に対する割合）", D.pairs(funcs.map((f) => ({ label: f.label, parts: [[MOVED, f.moved, "c-map"], [STAY, f.stay, "c-site"]].map(([key, v, color]) => ({ key, color, value: Math.round(v * 10) / 10, text: num(U("from_func", key + "|" + f.label)) + "人", pick: () => X.func(f.label) })) })), "%"));
    }

    // ---- 利用者数とファネル ----
    const total = U("all", "all"), map = U("site", MAP), drop = U("site", DROP), both = D.bothOf(users, all);
    const areas = [["みんまちDROPだけ", total - map, "c-site", () => X.only(DROP)], ["両方を利用", both, "c-both", () => X.both()], ["埋め込みMAPだけ", total - drop, "c-map", () => X.only(MAP)]];
    put("overlap",
      h("div", { class: "overlap-head" }, h("p", { class: "drill-total" }, "利用者 ", link(h("strong", {}, num(total)), () => X.users()), "人"),
        h("p", {}, "みんまちDROP ", link(num(drop) + "人", () => X.site(DROP)), "（" + pct(drop, total) + "）"), h("p", {}, "埋め込みMAP ", link(num(map) + "人", () => X.site(MAP)), "（" + pct(map, total) + "）")),
      h("div", { class: "overlap" }, areas.map(([label, n, color, open]) => h("div", { class: "overlap-part is-pick", style: "flex-grow:" + n }, h("span", { class: "overlap-bar " + color }), h("span", { class: "overlap-label" }, label), h("strong", {}, num(n)), h("small", {}, "人 " + pct(n, total)), D.hit(open, label + " " + num(n) + "人")))),
      X.HALVES.length ? h("p", { class: "fact" }, "埋め込みMAPの" + num(map) + "人は、" + md(all.from) + "からの人数です（", X.HALVES.map(([label, p], i) => [i ? "、" : "", label + " ", link(num(U("site", MAP, p)) + "人", () => X.site(MAP, p))]), "。両方の期間で使った人がいるため、足すと合計より多くなります）。") : null,
      h("p", { class: "fact" }, "埋め込みMAPからみんまちDROPへ移動した人は ", link(num(U("moved", "all")) + "人", () => X.moved()), " で、みんまちDROPの利用者の" + pct(U("moved", "all"), drop) + "です。"));

    const kinds = (list) => [["一般", list.filter((p) => !isHost(p)), "c-signup"], ["建物ホスト", list.filter(isHost), "c-stamp"]].map(([label, l, color]) => ({ label, n: l.length, color, open: () => X.people(label, l) }));
    const step = (label, list, base, baseText, goal, open) => ({ label, n: list.length, parts: kinds(list), rate: [baseText, list.length, base], goal: goalOf(goal), open: open || (() => X.people(label, list)) });
    const joined = X.joinedIn(all), posted = X.all.filter(has("投稿")), base = "みんまちDROPの利用者の", member = "利用アカウントの";
    const steps = [
      { label: "みんまちDROPの利用者", n: drop, goal: goalOf("総アクセス数"), open: () => X.site(DROP), parts: D.VISITORS.map(([k, color]) => ({ label: k, color, n: U("site_visitor", DROP + "|" + k), open: () => X.visitor(k, all, DROP) })) },
      step("利用アカウント", X.all, drop, base), step("アカウント登録", joined, drop, base, "アカウント登録率"), step("投稿した人", posted, X.all.length, member, "投稿率"),
      step("特典に応募した人", applied, X.all.length, member, "アンケート回答率", () => X.survey("アンケート回答（特典応募）", applied))];
    put("steps", steps.map((s) => {
      const rate = s.rate ? (s.rate[1] / s.rate[2]) * 100 : s.n, ok = s.goal && rate >= s.goal.target;
      return h("li", { class: "step" }, h("h3", {}, s.label), h("p", { class: "step-value" }, link(h("strong", {}, num(s.n)), s.open), "人"),
        h("div", { class: "step-bar", "aria-hidden": "true" }, s.parts.filter((x) => x.n).map((x) => h("span", { class: x.color, style: "flex-grow:" + x.n }))),
        h("ul", {}, s.parts.map((x) => h("li", { class: x.color }, x.label + " ", x.n ? link(num(x.n), x.open) : "0"))),
        h("p", { class: "step-rate" }, s.rate ? [s.rate[0], h("strong", {}, pct(s.rate[1], s.rate[2], 1))] : null),
        s.goal ? h("p", { class: "step-goal" }, s.goal.title + " " + num(s.goal.target) + s.goal.unit + " ", chip(ok ? "達成" : "未達")) : null);
    }));

    // ---- ページの閲覧 ----
    /** 投稿一覧・投稿の詳細 */
    function openDrops(k) {
      X.push(k, X.total(U("drops_page", k), "人", "閲覧 " + num(V("drops_page", k)) + "回"), X.links([["投稿のページ全体（DROPS閲覧）", U("func", "DROPS閲覧"), "人", () => X.func("DROPS閲覧")]]),
        X.daily("drops_page", k, all, "c-site"), X.block("日別（回）", D.columns({ days: all.days, mainDays: D.mainDaysOf(meta), unit: "回", color: "c-site", small: true, value: (d) => V("drops_page", k, D.oneDay(d)) })));
    }
    const pages = [...users.keys("func").filter((f) => !D.MAP_FUNCS.includes(f) && f !== "DROPS閲覧").map((f) => ({ label: f, value: U("func", f), text: num(V("func", f)) + "回", pick: () => X.func(f) })),
      ...users.keys("drops_page").map((k) => ({ label: k, value: U("drops_page", k), text: num(V("drops_page", k)) + "回", pick: () => openDrops(k) }))].sort((a, b) => b.value - a.value);
    const spotNames = t("spots").map((r) => ({ spot: String(r.spot), area: r.area }));
    const spotRows = spotNames.map((s) => ({ ...s, page: V("spot_page", s.spot), map: V("spot_map", s.spot), pin: V("pin_spot", s.spot) }));
    const TOP = 7;
    const viewSide = (site, title, list) => h("div", {}, h("h3", { class: "side-title" }, h("i", { class: "mark " + D.SITES.find((s) => s.key === site).color }), site, h("strong", {}, link(num(U("site", site)), () => X.site(site))), h("small", {}, "人　閲覧 " + num(V("site", site)) + "回")), h("p", { class: "note" }, title), D.barsTop(list, TOP, D.SITES.find((s) => s.key === site).color, "人"));
    put("views", viewSide(DROP, "ページの種類ごとの利用者", pages),
      viewSide(MAP, "リンクで開かれたスポットごとの利用者", spotRows.map((s) => ({ label: s.spot, value: U("spot_map", s.spot), text: num(s.map) + "回、ピン " + num(s.pin) + "回", pick: () => X.spot(s.spot, all, "spot_map") })).filter((x) => x.value).sort((a, b) => b.value - a.value)));
    /** スポットの一覧。閲覧の少ない順に並べ、見られていないスポットを先頭に出す。 */
    function openSpots(title, list) {
      const sorted = [...list].sort((a, b) => a.page + a.map - b.page - b.map);
      X.push(title, X.total(list.length, "か所"), X.note("閲覧（みんまちDROPと埋め込みMAPの合計）の少ない順です。行を押すと、そのスポットの内訳が開きます。"),
        h("div", { class: "drill-head" }, h("h3", {}, "スポットの一覧"), X.csvButton(title, [["スポット", (s) => s.spot], ["エリア", (s) => s.area], ["みんまちDROPの閲覧", (s) => s.page], ["埋め込みMAPの閲覧", (s) => s.map], ["ピンを押した回数", (s) => s.pin]], sorted)),
        D.table([{ label: "スポット", cell: (s) => [s.spot, h("small", {}, s.area)] }, { label: DROP, cell: (s) => num(s.page) }, { label: MAP, cell: (s) => num(s.map) }, { label: "ピン", cell: (s) => num(s.pin) }], sorted, 20, (s) => X.spot(s.spot)));
    }
    const covered = (label, test, sub) => { const list = spotRows.filter(test); return D.metric({ label, value: list.length, unit: "か所", sub: sub || "掲載 " + num(spotRows.length) + "か所の " + pct(list.length, spotRows.length), pick: () => openSpots(label, list) }); };
    put("spots", covered("閲覧されたスポット", (s) => s.page + s.map + s.pin), covered("みんまちDROP（スポット詳細）", (s) => s.page), covered("埋め込みMAP（リンクから）", (s) => s.map), covered("埋め込みMAP（ピンを押した）", (s) => s.pin));

    // ---- 利用アカウントの構成と行動 ----
    /** 値の大きさを背景の濃さで見せるマス */
    const tint = (share, ...body) => h("span", { class: "tint", style: "--v:" + Math.round(Math.min(1, share || 0) * 100) + "%" }, body);
    const LEAST = 10;   // 色を付けたり、割合の高い・低い区分として文にしたりするのは、この人数以上の区分だけ
    const MEMBER_DIMS = ["年代", "お住まい", "種類", "新規・既存", "イケフェスの参加回数", "性別", "初回の着地先"].map((name) => X.DIMS.find((d) => d[0] === name));
    const groupsOf = (list, [, of, order]) => {
      const m = list.reduce((a, p) => a.set(of(p), [...(a.get(of(p)) || []), p]), new Map()), at = (v) => { const i = (order || []).indexOf(v); return i < 0 ? 999 : i; };
      return [...m].map(([label, l]) => ({ label, l })).sort((a, b) => at(a.label) - at(b.label) || b.l.length - a.l.length);
    };
    function memberTable(list, dim) {
      const groups = groupsOf(list, dim), name = (g, what) => dim[0] + "：" + g.label + (what ? "、" + what : "");
      const share = (label, test) => ({ label, cell: (g) => { const l = g.l.filter(test); return tint(g.l.length < LEAST ? 0 : l.length / g.l.length, l.length ? link(pct(l.length, g.l.length), () => X.people(name(g, label), l)) : "0%", h("small", {}, num(l.length) + "人")); } });
      return D.table([{ label: dim[0], cell: (g) => g.label }, { label: "会員", cell: (g) => [link(num(g.l.length) + "人", () => X.people(name(g), g.l)), h("small", { class: "cell-rate" }, pct(g.l.length, list.length))] },
        share("投稿した", has("投稿")), { label: "1人の投稿数", cell: (g) => { const who = g.l.filter(has("投稿")).length; return who ? (actsOf(g.l, "投稿").length / who).toFixed(1) + "件" : "—"; } },
        share("スタンプを押した", has("スタンプ")), share("いいね！した", has("いいね！")), share("特典に応募した", X.applied),
        { label: "1人の閲覧数", cell: (g) => { const who = g.l.filter((p) => p.pv); return who.length ? num(Math.round(viewsOf(who) / who.length)) + "回" : "—"; } }], groups);
    }
    /** 掘り下げパネルの中の、分け方を選べる表 */
    function memberBlock(list) {
      const tabs = h("div", { class: "seg seg-sub", role: "group", "aria-label": "分け方" }), box = h("div");
      const dims = MEMBER_DIMS.filter((d) => groupsOf(list, d).length > 1);
      if (!dims.length) return null;
      const draw = (dim) => { tabs.replaceChildren(...dims.map((d) => h("button", { type: "button", class: "btn", "aria-pressed": String(d === dim), onclick: () => draw(d) }, d[0]))); box.replaceChildren(memberTable(list, dim)); };
      draw(dims[0]);
      return X.block("属性ごとの行動", tabs, box);
    }
    function drawMembers(name) {
      const dim = MEMBER_DIMS.find((d) => d[0] === name), rate = (g) => g.l.filter(has("投稿")).length / g.l.length;
      buttons("member-dims", MEMBER_DIMS.map((d) => d[0]), name, drawMembers);
      put("members", memberTable(X.all, dim));
      const big = groupsOf(X.all, dim).filter((g) => g.l.length >= LEAST && g.label !== "回答なし").sort((a, b) => rate(b) - rate(a)), [top] = big, last = big[big.length - 1];
      const text = (g) => "「" + g.label + "」（" + pct(g.l.filter(has("投稿")).length, g.l.length) + "、" + num(g.l.filter(has("投稿")).length) + "人／" + num(g.l.length) + "人）";
      put("member-fact", big.length > 1 ? "投稿した人の割合は、" + text(top) + "が最も高く、" + text(last) + "が最も低くなっています（" + LEAST + "人以上の区分で比べた場合）。" : "比べられる人数（" + LEAST + "人以上）の区分が、2つ以上ありません。");
    }
    drawMembers("新規・既存");

    // ---- 利用した日と時間帯 ----
    const hourly = new Map(t("hours").map((r) => [[r.date, r.hour, r.site].join(), r])), clock = [...Array(24).keys()];
    const KINDS = { "閲覧": "回", "利用者": "人", "投稿": "件", "スタンプ": "件", "いいね！": "件" };
    const actAt = (type, d, hr) => X.actions.filter((a) => a.type === type && (!d || a.day === d) && (hr === undefined || Number(a.at.slice(11, 13)) === hr));
    let heat = "閲覧", heatSite = "合計";
    const SPANS = [["全期間", all], ...X.HALVES].reverse(), HEAT_DAYS = SPANS.map(([label]) => label);   // 初めは、2つのサイトがそろう 10/19以降を見せる
    let heatSpan = HEAT_DAYS[0];
    const heatValue = (d, hr) => (heat === "閲覧" || heat === "利用者" ? (hourly.get([d, hr, heatSite].join()) || {})[heat === "閲覧" ? "pv" : "users"] || 0 : actAt(heat, d, hr).length);
    function openHour(d, hr) {
      const at = (site) => hourly.get([d, hr, site].join()) || { users: 0, pv: 0 }, title = md(d) + "の" + hr + "時台";
      X.push(title, X.total(at("合計").users, "人", "閲覧 " + num(at("合計").pv) + "回"), X.links([[md(d) + "の1日の内訳", U("all", "all", D.oneDay(d)), "人", () => X.day(d)], ...["投稿", "スタンプ", "いいね！"].map((type) => { const l = actAt(type, d, hr); return [type, l.length, "件", () => X.acts(title + "：" + type, type, l)]; })]),
        X.block("サイト別", D.bars(D.SITES.map((s) => ({ label: s.key, value: at(s.key).users, text: num(at(s.key).pv) + "回", color: s.color })), "c-access", "人"), X.note(X.SITE_NOTE)),
        X.block("この日の時間帯別（閲覧）", D.bars(clock.map((x) => ({ label: x + "時台", value: (hourly.get([d, x, "合計"].join()) || { pv: 0 }).pv })).filter((x) => x.value), "c-access", "回")));
    }
    function drawHeat() {
      const pageKind = heat === "閲覧" || heat === "利用者", unit = KINDS[heat], sites = ["合計", ...D.SITES.map((s) => s.key)];
      if (!pageKind) { heatSite = "合計"; heatSpan = HEAT_DAYS[0]; }
      const span = SPANS.find(([label]) => label === heatSpan)[1];
      buttons("heat-spans", pageKind && HEAT_DAYS.length > 1 ? HEAT_DAYS : [], heatSpan, (k) => { heatSpan = k; drawHeat(); });
      buttons("heat-kinds", Object.keys(KINDS), heat, (k) => { heat = k; drawHeat(); });
      buttons("heat-sites", pageKind ? sites : [], heatSite, (k) => { heatSite = k; drawHeat(); });
      const cells = span.days.flatMap((d) => clock.map((hr) => ({ d, hr, n: heatValue(d, hr) }))), max = Math.max(1, ...cells.map((c) => c.n)), top = cells.find((c) => c.n === max);
      const dayTotal = (d) => (heat !== "利用者" ? sum(cells.filter((c) => c.d === d), (c) => c.n) : heatSite === "合計" ? U("all", "all", D.oneDay(d)) : U("site", heatSite, D.oneDay(d)));
      const week = (d) => "日月火水木金土"[new Date(d + "T00:00:00Z").getUTCDay()], main = D.mainDaysOf(meta);
      put("heat", h("div", { class: "heat-scroll" }, h("div", { class: "heat" },
        h("span", {}), clock.map((x) => h("span", { class: "heat-hour" }, x)), h("span", { class: "heat-sum" }, "1日"),
        span.days.map((d) => [h("span", { class: "heat-day" + (main.includes(d) ? " is-main" : "") }, link(md(d) + "（" + week(d) + "）", () => X.day(d))),
          cells.filter((c) => c.d === d).map((c) => h("button", { type: "button", class: "heat-cell" + (c.n / max > 0.55 ? " is-dark" : ""), tabindex: "-1", style: "--v:" + Math.round(Math.sqrt(c.n / max) * 100) + "%", title: md(d) + "（" + week(d) + "）" + c.hr + "時台：" + num(c.n) + unit, "aria-label": md(d) + " " + c.hr + "時台 " + num(c.n) + unit, onclick: () => openHour(d, c.hr) }, c === top ? num(c.n) : "")),
          h("span", { class: "heat-sum" }, num(dayTotal(d)))]),
        heat === "利用者" ? null : [h("span", { class: "heat-day" }, "合計"), clock.map((hr) => h("span", { class: "heat-foot" }, num(sum(cells.filter((c) => c.hr === hr), (c) => c.n)))), h("span", { class: "heat-sum" }, num(sum(cells, (c) => c.n)))])));
      const whole = sum(cells, (c) => c.n), inMain = sum(cells.filter((c) => main.includes(c.d)), (c) => c.n);
      put("heat-fact", "最も多いのは、" + md(top.d) + "（" + week(top.d) + "）の" + top.hr + "時台で、" + num(top.n) + unit + "です。" + (heat === "利用者" || !inMain ? "" : "開催日（" + main.map(md).join("・") + "）が、この期間の" + pct(inMain, whole) + "を占めます。"));
      put("heat-note", (heatSpan === HEAT_DAYS[0] ? "" : md(X.HALVES[0][1].to) + "までは、埋め込みMAPだけの記録です。") + "色が濃いほど多い時間帯です（いちばん濃いマスだけ、数を書いています）。差が見えるように、色の濃さは数の平方根に合わせています。日付の太字は開催日です。" + (heat === "利用者" ? "利用者は、その1時間に使った人の数です。時間帯をまたいで使った人は、それぞれの時間帯に数えています。" : ""));
    }
    drawHeat();

    // ---- 流入元ごとの利用と登録 ----
    const media = [...t("inflow").filter((r) => r.category !== "集計対象外（重複）").reduce((m, r) => { const k = [r.category, r.source, X.isMap(r) ? "map" : ""].join("\t"); return m.set(k, (m.get(k) || 0) + r.users); }, new Map())]
      .map(([k, n]) => { const [category, source, site] = k.split("\t"), map = site === "map", who = X.all.filter((p) => p.inflow === category && String(p.source) === source && X.isMap(p) === map); return { category, source, map, n, joined: who.filter(isNew), posted: who.filter(has("投稿")) }; }).sort((a, b) => b.n - a.n);
    put("media", D.legend([{ label: "最初にみんまちDROPを開いた", color: "c-site" }, { label: "最初に埋め込みMAPを開いた", color: "c-map" }]), D.barsTop(media.map((m) => ({ label: m.source || m.category, note: m.category, value: m.n, color: m.map ? "c-map" : "c-site",
      text: "登録 " + num(m.joined.length) + "人（" + pct(m.joined.length, m.n, 1) + "）、投稿 " + num(m.posted.length) + "人", pick: () => X.inflow(all, { map: m.map, category: m.category, source: m.source }) })), 10, "c-site", "人"));
    put("media-note", "棒の長さは、期間中に初めて使った人の数です。最初に来たときの流入元（検索、SNS、計測用URLなど、来る前にいた場所）で分け、最初に開いたサイトを色で示しています。登録と投稿は、その人たちのうち、ログインして会員とわかった人だけです。登録した" + num(joined.length) + "人のうち、流入元がわかるのは" + num(joined.filter((p) => p.inflow).length) + "人です。アカウント登録のページの「初回の着地先」は、位置情報の設定ページなどから記録が始まった人も分けているため、人数が違います。埋め込みMAPの流入元は、流入分析の「マップ内スポット情報」などとは分け方が違い、人数が少し違います。");

    // ---- エリア別 ----
    const areaOf = new Map(spotNames.map((s) => [s.spot, s.area]));
    const areaRows = [...new Set(spotNames.map((s) => s.area))].map((area) => {
      const spots = spotRows.filter((s) => s.area === area), here = (type) => X.actions.filter((a) => a.type === type && areaOf.get(a.spot) === area);
      return { area, spots, page: sum(spots, (s) => s.page), map: sum(spots, (s) => s.map), pin: sum(spots, (s) => s.pin), stamps: here("スタンプ"), posts: here("投稿") };
    }).map((r) => ({ ...r, views: r.page + r.map })).sort((a, b) => b.views - a.views);
    const most = (of) => Math.max(1, ...areaRows.map(of));
    const amount = (label, of, unit, open) => { const max = most(of); return { label, cell: (r) => tint(of(r) / max, of(r) && open ? link(num(of(r)) + unit, () => open(r)) : num(of(r)) + unit) }; };
    put("areas", D.table([{ label: "エリア", cell: (r) => link(r.area, () => openSpots(r.area, r.spots)) }, { label: "掲載スポット", cell: (r) => num(r.spots.length) + "か所" },
      amount("閲覧", (r) => r.views, "回"), { label: "1か所あたりの閲覧", cell: (r) => num(Math.round(r.views / r.spots.length)) + "回" }, amount("ピンを押した", (r) => r.pin, "回"),
      amount("スタンプ", (r) => r.stamps.length, "件", (r) => X.acts(r.area + "のスタンプ", "スタンプ", r.stamps)), amount("投稿", (r) => r.posts.length, "件", (r) => X.acts(r.area + "の投稿", "投稿", r.posts))], areaRows));

    // ---- スタンプでの回遊 ----
    const stampers = X.all.filter(has("スタンプ")).map((p) => { const log = [...p.acts["スタンプ"]].sort((a, b) => (a.at < b.at ? -1 : 1)); return { p, log, spots: new Set(log.map((a) => a.spot)).size, areas: new Set(log.map((a) => areaOf.get(a.spot))).size }; });
    // 同じ日に続けて押した2つのスタンプを、1回の移動と数える
    const trips = stampers.flatMap((s) => s.log.slice(1).map((a, i) => ({ p: s.p, day: a.day, from: s.log[i], to: a })).filter((x) => x.from.day === x.to.day && x.from.spot !== x.to.spot));
    const across = trips.filter((x) => areaOf.get(x.from.spot) !== areaOf.get(x.to.spot)), crossed = stampers.filter((s) => s.areas > 1);
    const RANGES = [["1か所", 1, 1], ["2〜5か所", 2, 5], ["6〜10か所", 6, 10], ["11か所以上", 11, Infinity]];
    function openTrips() {
      const routes = [...trips.reduce((m, x) => { const k = areaOf.get(x.from.spot) + " → " + areaOf.get(x.to.spot); return m.set(k, [...(m.get(k) || []), x]); }, new Map())].sort((a, b) => b[1].length - a[1].length);
      X.push("スタンプの間の移動", X.total(trips.length, "回", "うちエリアをまたいだ移動 " + num(across.length) + "回"), X.note("同じ日に続けて押した2つのスタンプを、1回の移動と数えています。"),
        X.block("移動したエリア", D.table([{ label: "移動", cell: ([k]) => k }, { label: "回数", cell: ([, l]) => h("strong", {}, num(l.length)) }, { label: "人数", cell: ([, l]) => link(num(new Set(l.map((x) => x.p)).size) + "人", () => X.people("移動した人", [...new Set(l.map((x) => x.p))], { color: "c-stamp" })) }], routes, 15)));
    }
    put("tour", D.bars(RANGES.map(([label, a, b]) => { const l = stampers.filter((s) => s.spots >= a && s.spots <= b); return { label, value: l.length, text: pct(l.length, stampers.length), pick: l.length ? () => X.people("スタンプを押した場所が" + label + "の人", l.map((s) => s.p), { color: "c-stamp" }) : null }; }), "c-stamp", "人", stampers.length),
      X.links([["複数のエリアで押した人", crossed.length, "人", () => X.people("複数のエリアで押した人", crossed.map((s) => s.p), { color: "c-stamp" })], ["スタンプの間の移動", trips.length, "回", openTrips]]));

    // ---- 期間中の再訪 ----
    const cameOn = D.daysIn(meta);   // mask を、来た日の配列にする
    const visitDays = (dim, key) => { const row = t("users").find((r) => r.dim === dim && r.key === key), out = [0, 0, 0, 0]; if (row) String(row.days).split(" ").forEach((x) => { const [m, n] = x.split(":").map(Number); out[Math.min(4, cameOn(m).length) - 1] += n; }); return out; };
    const DAYS = ["1日だけ", "2日", "3日", "4日以上"], again = (list) => sum(list.slice(1)), allDays = visitDays("all", "all");
    /** 使った日の数で分けた人の内訳。at：DAYS の何番目か。省くと「2日以上」 */
    function openAgain(at = null) {
      const name = (at === null ? "2日以上" : DAYS[at]) + "使った人", pick = (list) => (at === null ? again(list) : list[at]), hit = (days) => (at === null ? days >= 2 : Math.min(days, 4) === at + 1);
      const groups = [["all", "all", "利用者"], ...D.SITES.map((s) => ["site", s.key, s.key]), ...D.VISITORS.slice(0, 3).map(([k]) => ["visitor", k, "利用者：" + k]), ...users.keys("device").map((k) => ["device", k, k]), ["from", MOVED, MOVED], ["from", STAY, STAY]].map(([dim, key, label]) => ({ label, list: visitDays(dim, key) }));
      const gaps = new Map(), perDay = new Map();
      String(t("users").find((r) => r.dim === "all").days).split(" ").forEach((x) => {
        const [m, n] = x.split(":").map(Number), on = cameOn(m);
        if (!hit(on.length)) return;
        on.forEach((d) => perDay.set(d, (perDay.get(d) || 0) + n));
        if (on.length < 2) return;
        const g = all.days.indexOf(on[1]) - all.days.indexOf(on[0]), k = g === 1 ? "次の日" : g <= 3 ? "2〜3日後" : g <= 6 ? "4〜6日後" : "7日以上あと";
        gaps.set(k, (gaps.get(k) || 0) + n);
      });
      const n = pick(allDays);
      X.push(name, X.total(n, "人", "利用者の " + pct(n, total)), at === null ? null : X.links([["2日以上使った人", again(allDays), "人", () => openAgain()]]),
        X.block("区分ごとの割合", D.table([{ label: "区分", cell: (r) => r.label }, { label: "人数", cell: (r) => num(sum(r.list)) }, { label: at === null ? "2日以上" : DAYS[at], cell: (r) => num(pick(r.list)) }, { label: "割合", cell: (r) => h("strong", {}, pct(pick(r.list), sum(r.list))) }], groups), X.note("サイトごとの行は、そのサイトを使った日で数えています。移動した人・していない人の行は、みんまちDROPを使った日です。")),
        X.block("使った日（人）", D.columns({ days: all.days, mainDays: D.mainDaysOf(meta), unit: "人", color: "c-access", small: true, value: (d) => perDay.get(d) || 0 }), at === 0 ? null : X.note("1人を、使った日のすべてに数えています。")),
        at === 0 ? null : X.block("最初の日から、次に使った日まで", D.bars(["次の日", "2〜3日後", "4〜6日後", "7日以上あと"].map((k) => ({ label: k, value: gaps.get(k) || 0, text: pct(gaps.get(k) || 0, n) })), "c-access", "人")));
    }
    put("again", D.bars(DAYS.map((label, i) => ({ label, value: allDays[i], text: pct(allDays[i], total), pick: () => openAgain(i) })), "c-access", "人", total), X.links([["2日以上使った人（" + pct(again(allDays), total) + "）", again(allDays), "人", () => openAgain()]]));

    // ---- 体験価値 ----
    put("value-count", "特典に応募した" + num(applied.length) + "人の回答");
    // 俯瞰しやすいように、選んだ人の多い順に並べ、だれも選んでいない選択肢は省く（すべての選択肢はアンケートのページにある）
    const chosen = (i, o) => applied.filter((p) => X.answersOf(p, i).includes(o)).length;
    put("value", ["当てはまること", "どのような影響"].map((word) => X.PRIZE.find((i) => i.question.includes(word))).filter(Boolean).map((i) => h("div", {}, h("h3", { class: "side-title" }, i.question),
      X.options({ ...i, options: i.options.filter((o) => chosen(i, o)).sort((a, b) => chosen(i, b) - chosen(i, a)) }, applied, "c-access"))));

    // ---- 目次 ----
    put("jump", [...document.querySelectorAll("main .section h2")].map((el) => h("button", { type: "button", class: "btn", onclick: () => el.closest(".section").scrollIntoView() }, el.firstChild.textContent)));
  });
})();
