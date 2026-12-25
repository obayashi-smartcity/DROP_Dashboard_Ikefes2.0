/**
 * ページの間で、数字に矛盾がないかを確かめる（ページ間の検算）。
 * 全ページを開き、画面に出た数字を読み取って、次の4つを調べる。
 *   1. 同じ意味の数字は、どのページでも同じか。明細（list_*.csv）や会員の一覧から、別に数えた値とも同じか
 *   2. 足し引き（合計と内訳、日別と合計など）が合うか。割合が、画面に出ている分子と分母から計算した値と同じか
 *   3. 画面の文章にある日付が、いまの期間と合うか
 *   4. 画面に増えた数字が、この検算に入っているか（入っていなければ NG。下の facts() か SKIP に足す）
 *
 *   npm run cross              全ページ（10〜20秒。NAMES では絞れない）
 *   DETAIL=1 npm run cross     合っているものも、どの場所を比べたかを表示する
 *
 * ページ・指標・計算・見出しを変えたら、この検算も直して実行する（docs/operations.md の「検算」）。
 * 数字そのものは書かない（このファイルは公開される）。
 */
"use strict";
const fs = require("fs"), path = require("path"), readline = require("readline");
const { CSV_DIR, parseCsv, startServer, pageNames, openBrowser, openPage, signedIn, report } = require("./gas_mock.js");

const DROP = "みんまちDROP", MAP = "埋め込みMAP", MAP_FUNCS = ["マップ内スポット情報", "埋め込みMAPそのもの"];
const ALL = "全期間", EARLY = "前", LATE = "後";   // 期間のボタン。前＝みんまちDROPが始まる前、後＝始まったあと
const SPANS = [ALL, EARLY, LATE];

// ---- 画面を読む（ブラウザーの中で動く） ----

/** 1ページ分の数字を { 状態: { id: 読み取った内容 } } で返す。状態は、期間やタブを切り替えたときの名前。 */
function collect({ name, SPANS }) {
  const text = (el) => (el ? el.innerText.replace(/\s+/g, " ").trim() : "");
  const press = (box, test) => {
    const b = [...document.querySelectorAll(box + " .btn")].find((x) => test.test(x.textContent));
    if (!b) throw new Error(`ボタンがない：${name} ${box} ${test}`);
    b.click();
  };
  const labels = (box) => [...document.querySelectorAll(box + " .btn")].map((b) => b.textContent);
  const exact = (s) => new RegExp("^" + s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$");
  function read(only) {
    for (let b; (b = document.querySelector("main .btn-more"));) b.click();   // 一覧は、すべて表示してから読む
    const out = {};
    for (const el of document.querySelectorAll(only || "main [id]")) {
      const all = (selector, make) => [...el.querySelectorAll(selector)].map(make);
      out[el.id] = {
        text: text(el),
        tiles: all(".metric", (m) => ({ label: text(m.querySelector(".metric-label")), value: text(m.querySelector(".metric-value")), sub: [...m.querySelectorAll(".metric-sub")].map(text).join(" / "),
          parts: [...m.querySelectorAll(".metric-parts li")].map((li) => [li.firstChild.textContent, text(li.querySelector("button"))]) })),
        bars: all(".bars-row", (r) => ({ label: r.querySelector(".bars-label").firstChild.textContent, note: text(r.querySelector(".bars-label small")), value: text(r.querySelector(".bars-value strong")), text: text(r.querySelector(".bars-value small")) })),
        pairs: all(".pair", (p) => ({ label: text(p.querySelector("h4")), rows: [...p.querySelectorAll(".pair-row")].map((r) => ({ key: r.title.slice(text(p.querySelector("h4")).length + 1).split("：")[0], value: text(r.querySelector("strong")), text: text(r.querySelector("small")) })) })),
        shares: all(".shares-list li", (li) => ({ label: text(li.querySelector(".shares-label")), pct: text(li.querySelector("strong")), value: text(li.querySelector("small")) })),
        rows: all("tbody tr", (tr) => [...tr.children].map(text)),
        days: all(".column", (c) => c.title),
        steps: all(".step", (s) => ({ label: text(s.querySelector("h3")), value: text(s.querySelector(".step-value")), rate: text(s.querySelector(".step-rate")), parts: [...s.querySelectorAll("li")].map(text) })),
        goals: all(".goal", (g) => ({ group: text(g.closest(".goal-card").querySelector("h3 small")), label: text(g.querySelector(".goal-label")), text: text(g.querySelector(".goal-main")), formula: text(g.querySelector(".goal-formula")) })),
        heat: all(".heat-day", (d) => { let s = d; while (!s.matches(".heat-sum")) s = s.nextElementSibling; return [text(d), text(s)]; }),
        parts: all(".overlap-part", (p) => [text(p.querySelector(".overlap-label")), text(p.querySelector("strong")), text(p.querySelector("small"))]),
      };
    }
    return out;
  }
  const out = {}, SPAN = { [SPANS[0]]: /^全期間$/, [SPANS[1]]: /^\d+\/\d+まで$/, [SPANS[2]]: /^\d+\/\d+以降$/ };
  if (name === "usage" || name === "inflow") {
    for (const span of SPANS) {
      press("#filter", SPAN[span]);
      out[span] = read();
      if (name === "usage") for (const view of labels("#spot-views")) { press("#spot-views", exact(view)); out[span + view] = read("#spots"); }
      if (name === "usage") press("#spot-views", exact(labels("#spot-views")[0]));
    }
  } else if (name === "signup" || name === "posts") {
    for (const kind of labels("#kinds")) { press("#kinds", exact(kind)); out[kind] = read(); }
  } else if (name === "survey") {
    for (const host of labels("#host")) for (const s of labels("#surveys")) { press("#host", exact(host)); press("#surveys", exact(s)); out[s + "・" + host] = read(); }
  } else if (name === "kpi") {
    out[""] = read();
    for (const dim of labels("#member-dims")) { press("#member-dims", exact(dim)); out[dim] = read("#members"); }
    for (const kind of labels("#heat-kinds")) {
      press("#heat-kinds", exact(kind));
      for (const site of labels("#heat-sites").length ? labels("#heat-sites") : [""]) for (const span of labels("#heat-spans").length ? SPANS : [""]) {
        if (site) press("#heat-sites", exact(site));
        if (span) press("#heat-spans", SPAN[span]);
        out[kind + site + span] = read("#heat");
      }
    }
  } else out[""] = read();
  // 注記の文章。昨年の投稿の節は、期間が違うので除く
  out.notes = [...document.querySelectorAll("main .note, main .callout")].filter((e) => !e.closest(".post") && !/昨年/.test(e.textContent)).map(text);
  return out;
}

// ---- 別に数える ----

const load = (name) => { const [head, ...rows] = parseCsv(fs.readFileSync(path.join(CSV_DIR, name + ".csv"), "utf8").replace(/^\uFEFF/, "")); return rows.map((r) => Object.fromEntries(head.map((k, i) => [k, r[i]]))); };
const sum = (list, f = (x) => x) => list.reduce((s, x) => s + Number(f(x)), 0);

/** 明細 list_views.csv から、{ "種別\t項目\t列": [人数, 回数] } を作る。大きいので1行ずつ読む。 */
async function countViews(columns) {
  const out = new Map(), lines = readline.createInterface({ input: fs.createReadStream(path.join(CSV_DIR, "list_views.csv")) });
  let head = null, at = null;
  for await (const line of lines) {
    const r = line.includes('"') ? parseCsv(line)[0] : line.split(",");
    if (!head) { head = r.map((x) => x.replace(/^\uFEFF/, "")); at = columns.map((c) => [c, head.indexOf(c)]); continue; }
    for (const [c, i] of at) {
      if (r[i] === "0") continue;
      const k = r[5] + "\t" + r[6] + "\t" + c, cell = out.get(k) || out.set(k, [0, 0]).get(k);
      if (r[7] === "はい") cell[0]++;
      cell[1] += Number(r[i]);
    }
  }
  if (head[5] !== "種別" || head[6] !== "項目" || head[7] !== "人数に数える") throw new Error("list_views.csv の列の並びが変わっている");
  return out;
}

// ---- 比べる ----

const used = new Set(), problems = [];
let P = {}, groups = 0, compared = 0;
const number = (s) => { const m = /-?\d[\d,]*(\.\d+)?/.exec(s ?? ""); return m ? Number(m[0].replace(/,/g, "")) : null; };
const numbers = (s) => [...String(s).matchAll(/\d[\d,]*(\.\d+)?/g)].map((m) => Number(m[0].replace(/,/g, "")));
const after = (s, word) => (s.includes(word) ? number(s.slice(s.indexOf(word) + word.length)) : null);   // word のすぐ後の数字

/** 画面の1か所。at は "ページ#id" か "ページ@状態#id"。 */
function box(at) {
  const [, page, , state = "", id] = /^(\w+)(@([^#]*))?#(.+)$/.exec(at) || [], found = ((P[page] || {})[state] || {})[id];
  used.add(page + "#" + id);
  if (!found) throw new Error("画面にない：" + at);
  return found;
}
const pick = (list, label, at) => { const x = list.find((r) => r.label === label); if (!x) throw new Error(`「${label}」が画面にない：${at}`); return x; };
const tile = (at, label) => { const x = pick(box(at).tiles, label, at); used.add(at.replace(/@[^#]*/, "") + "/" + label); return x; };
const bar = (at, label) => pick(box(at).bars, label, at);
const row = (at, label, from = 0) => { const rows = box(at).rows, i = rows.findIndex((r, j) => j >= from && r[0] === label); if (i < 0) throw new Error(`「${label}」の行が画面にない：${at}`); return Object.assign(rows[i], { at: i }); };

/** places（{ 場所: 値 }）が、すべて同じか。計算できない場所（見出しが変わったなど）も NG にする。 */
function same(what, places) {
  const got = Object.entries(places).map(([where, value]) => { try { return [where, typeof value === "function" ? value() : value]; } catch (e) { return [where, e.message]; } });
  groups++;
  compared += got.length;
  const ok = got.every(([, v]) => v === got[0][1] && typeof v === "number" && !Number.isNaN(v));
  if (!ok) problems.push(what);
  if (!ok || process.env.DETAIL) report(ok, what, got.map(([where, v]) => `\n   ${where}：${v}`).join(""));
}
/** 割合。画面の文字と、分子・分母から計算した文字が同じか。 */
const share = (what, a, b, digits, places) => same("割合：" + what, { "分子÷分母": Number(((a / b) * 100).toFixed(digits)), ...places });

/** 検算に入れないもの。理由を書く。 */
const SKIP = {
  "period": "期間", "filter": "期間の選択", "kinds": "絞り込みのボタン", "surveys": "切り替えのボタン", "host": "切り替えのボタン", "splits": "切り替えのボタン", "jump": "目次",
  "load-message": "読み込み中の文", "page-footer": "元データの日時", "spot-views": "切り替えのボタン", "spot-sorts": "並べ替え", "spot-about": "説明の文", "flow-sorts": "並べ替え", "source-kinds": "絞り込みのボタン", "sorts": "並べ替え",
  "heat-spans": "切り替えのボタン", "heat-kinds": "切り替えのボタン", "heat-sites": "切り替えのボタン", "member-dims": "切り替えのボタン", "host-sorts": "並べ替え", "past-sorts": "並べ替え",
  "halves-note": "説明の文", "note-listed": "手書きの文（check_data.py で確かめる）", "note-compare": "手書きの文", "note-compare_lead": "手書きの文（check_data.py で確かめる）", "heat-note": "説明の文",
  "map": "地図", "list": "投稿のカード（件数は count で確かめる）", "host-list": "投稿のカード", "past-list": "投稿のカード",
  "compare": "user_id で数えた比較（check_data.py で明細と照合する）", "host-days": "日別のグラフ（check_data.py で合計と照合する）", "past-days": "日別のグラフ（同上）", "host-span": "期間", "past-total": "昨年との比較（check_data.py で照合する）",
  "soon-days": "期間",
};

function facts(list, members) {
  const { people, actions, posts, hidden, spots, survey, inflow, tableau, days, late } = members;
  const L = (kind, item, column, i = 0) => (list.get(kind + "\t" + item + "\t" + column) || [0, 0])[i];
  const COLUMN = { [ALL]: "閲覧数", [EARLY]: Object.keys(members.devices[0]).find((k) => /^\d+\/\d+まで$/.test(k)), [LATE]: Object.keys(members.devices[0]).find((k) => /^\d+\/\d+以降$/.test(k)) };
  const device = (column, test = () => true) => members.devices.filter((r) => r["利用者に数える"] === "はい" && r[column] !== "0" && test(r)).length;
  const did = (type) => people.filter((p) => actions.some((a) => a.type === type && a.p === p.p));
  const count = (type) => actions.filter((a) => a.type === type).length;
  const SITES = [DROP, MAP];
  const day = (title) => { const [, m, d] = /^(\d+)\/(\d+)/.exec(title); return days.find((x) => Number(x.slice(5, 7)) === Number(m) && Number(x.slice(8)) === Number(d)); };
  const dayValue = (at, d, word) => { const t = box(at).days.find((x) => day(x) === d); return t === undefined ? 0 : after(t.slice(t.indexOf("：")), word); };
  const dayTotal = (at, from = 0, to = Infinity) => sum(box(at).days.slice(from, to), (t) => number(t.slice(t.indexOf("：") + 1)));
  const step = (label) => pick(box("kpi#steps").steps, label, "kpi#steps"), stepPart = (label, part) => { const t = step(label).parts.find((x) => x.startsWith(part)); return t === undefined ? 0 : after(t, part); };
  const goal = (group, label) => { const g = box("kpi#goals").goals.find((x) => x.group === group && x.label === label); if (!g) throw new Error(`KPIの指標がない：${group} ${label}`); return g; };
  const heatSum = (state) => { const h = box(`kpi@${state}#heat`).heat; return number(h[h.length - 1][1]); };
  const pair = (at, label, key) => { const p = box(at).pairs.find((x) => x.label.replace(/^\d+\. /, "") === label); return p ? p.rows.find((r) => r.key === key) : { value: "0", text: "0回" }; };

  // ---- 利用者（端末） ----
  for (const span of SPANS) {
    const c = COLUMN[span], whole = span === ALL, use = (label) => tile(`usage@${span}#kpis`, label);
    const part = (label) => number(tile("index#users", label).parts[span === EARLY ? 0 : 1][1]);
    same(`利用者（${span}）`, { "明細": device(c), "ページ利用": () => number(use("利用者").value), "Summary": () => (whole ? number(tile("index#users", "利用者").value) : part("利用者")),
      ...(whole ? { "Summaryの新規・既存の合計": () => sum(box("index#visitors").shares, (x) => number(x.value)), "Summary詳細": () => number(row("funnel#split", "利用者（人）")[1]), "KPI": () => after(box("kpi#overlap").text, "利用者 "),
        "KPIの3つの区分の合計": () => sum(box("kpi#overlap").parts, (x) => number(x[1])), "KPIの再訪の合計": () => sum(box("kpi#again").bars, (x) => number(x.value)) } : {}),
      ...(span === LATE ? { "SummaryのTableauの表": () => number(row("index#tableau", "利用者")[1]) } : {}) });
    for (const site of SITES) {
      same(`${site}の利用者（${span}）`, { "明細": L("サイト", site, c), "ページ利用": () => number(use(site).value),
        ...(whole ? { "Summary": () => number(tile("index#users", site).value), "Summary詳細": () => number(row("funnel#split", site)[1]), "KPIのファネル": () => after(box("kpi#overlap").text, site + " "), "KPIのページの閲覧": () => after(box("kpi#views").text, site) } : {}),
        ...(site === MAP && !whole ? { "Summary": () => part(site), "KPI": () => after(box("kpi#overlap").text, span === EARLY ? "まで " : "以降 ") } : {}),
        ...(site === MAP ? { "流入分析": () => after(box(`inflow@${span}#map-users`).text, "）") } : {}),
        ...(site === DROP && whole ? { "KPIのファネルの最初の段": () => number(step("みんまちDROPの利用者").value) } : {}) });
      same(`${site}の閲覧（${span}）`, { "明細": L("サイト", site, c, 1), "ページ利用": () => number(use(site).sub), "機能ごとの閲覧の合計": () => sum(box(`usage@${span}#funcs`).bars.filter((x) => MAP_FUNCS.includes(x.label) === (site === MAP)), (x) => after(x.text, "閲覧 ")),
        "端末ごとの閲覧の合計": () => sum(box(`usage@${span}#devices`).pairs, (p) => number(p.rows.find((r) => r.key === site).text)), "KPIの時間帯の合計": () => heatSum("閲覧" + site + span),
        ...(whole ? { "KPIのページの閲覧": () => after(box("kpi#views").text.slice(box("kpi#views").text.indexOf(site)), "閲覧 ") } : {}) });
      same(`${site}の新規・既存の合計（${span}）`, { "明細": L("サイト", site, c), ...(whole ? { "Summary詳細（新規＋既存＋判定できず）": () => { const r = row("funnel#split", site); return number(r[2]) + number(r[3]) + after(box("funnel#unknown").text, site + " "); } } : { "ページ利用": () => number(use(site).value) }) });
    }
    same(`両方を利用（${span}）`, { "2つのサイトの合計−利用者": () => number(use(DROP).value) + number(use(MAP).value) - number(use("利用者").value), "ページ利用": () => number(use("両方を利用").value),
      ...(whole ? { "明細": members.devices.filter((r) => r["両方に数える"] === "はい").length, "Summary": () => number(tile("index#users", "両方を利用").value), "Summary詳細": () => number(row("funnel#split", "両方を利用")[1]), "KPI": () => number(box("kpi#overlap").parts.find((x) => x[0] === "両方を利用")[1]) } : {}) });
    same(`すべての閲覧（${span}）`, { "明細": sum(members.devices, (r) => r[c]), "ページ利用": () => number(use("利用者").sub), "KPIの時間帯の合計": () => heatSum("閲覧合計" + span), ...(span === LATE ? { "SummaryのTableauの表": () => number(row("index#tableau", "ページ全体の閲覧数")[1]) } : {}) });
    for (const x of box(`usage@${span}#funcs`).bars) {
      const site = MAP_FUNCS.includes(x.label) ? MAP : DROP, inKpi = whole && site === DROP && x.label !== "DROPS閲覧";
      same(`${x.label}の人数（${span}）`, { "明細": L("機能", x.label, c), "ページ利用": number(x.value), ...(inKpi ? { "KPI": () => number(bar("kpi#views", x.label).value) } : {}) });
      same(`${x.label}の閲覧（${span}）`, { "明細": L("機能", x.label, c, 1), "ページ利用": after(x.text, "閲覧 "), ...(inKpi ? { "KPI": () => number(bar("kpi#views", x.label).text) } : {}) });
      share(`${x.label}（${span}）`, number(x.value), L("サイト", site, c), number(x.value) / L("サイト", site, c) < 0.005 ? 1 : 0, { "ページ利用": number(x.text) });
    }
    for (const d of box(`usage@${span}#devices`).pairs) for (const site of SITES) same(`${d.label}・${site}（${span}）`, { "明細": L(`端末（${site}）`, d.label, c), "ページ利用": () => number(d.rows.find((r) => r.key === site).value) });

    // ---- 移動・スポット ----
    const flowText = () => box(`inflow@${span}#flow-sum`).text, FLOW = ["イケフェス公式 → 埋め込みMAP", "埋め込みMAP → みんまちDROP"], flow = (i) => numbers(flowText().slice(flowText().indexOf(FLOW[i])));
    same(`埋め込みMAPから移動した人（${span}）`, { "明細": L("埋め込みMAPからの移動", "すべて", c), "流入分析": () => number(tile(`inflow@${span}#moved`, "移動した人").value), "流入分析のスポット別の合計": () => flow(1)[0],
      ...(whole ? { "KPI": () => after(box("kpi#overlap").text, "移動した人は "), "KPIの流入者数": () => number(goal("KPI③", "流入者数").text) } : {}) });
    same(`移動した先の閲覧（${span}）`, { "明細": L("埋め込みMAPからの移動", "すべて", c, 1), "流入分析": () => number(tile(`inflow@${span}#moved`, "スポット詳細の全閲覧数").sub), "流入分析のスポット別の合計": () => flow(1)[1], "スポットごとの合計": () => sum(box(`inflow@${span}#flow`).pairs, (p) => number(p.rows[1].text)) });
    same(`スポット詳細の閲覧（${span}）`, { "明細": L("機能", "スポット閲覧", c, 1), "流入分析": () => number(tile(`inflow@${span}#moved`, "スポット詳細の全閲覧数").value) });
    same(`リンクから開いた埋め込みMAPの人数（${span}）`, { "明細": L("機能", MAP_FUNCS[0], c), "流入分析のスポット別の合計": () => flow(0)[0] });
    same(`リンクから開いた埋め込みMAPの回数（${span}）`, { "明細": L("機能", MAP_FUNCS[0], c, 1), "流入分析のスポット別の合計": () => flow(0)[1], "スポットごとの合計": () => sum(box(`inflow@${span}#flow`).pairs, (p) => number(p.rows[0].text)) });
    const SEEN = [["みんまちDROP（スポット詳細）", `スポット（${DROP}）`], ["埋め込みMAP（イケフェス公式から）", `スポット（${MAP}）`], ["埋め込みMAP（スポットをタップ）", "ピンを押したスポット"]];
    const bad = [];   // スポットは数が多いので、合わないものをまとめて数える
    for (const s of spots) {
      const at = (view, key) => number(pair(`usage@${span}${view}#spots`, s.spot, key).value), flowOf = (i) => pair(`inflow@${span}#flow`, s.spot, FLOW[i]);
      SEEN.forEach(([key, kind]) => { if (at("見た人", key) !== L(kind, s.spot, c) || at("見られた回数", key) !== L(kind, s.spot, c, 1)) bad.push(s.spot); });
      [`スポット（${MAP}）`, "埋め込みMAPからの移動先"].forEach((kind, i) => { const rank = pair(`usage@${span}流入経路#spots`, s.spot, FLOW[i]); [rank, flowOf(i)].forEach((r) => { if (number(r.value) !== L(kind, s.spot, c) || number(r.text) !== L(kind, s.spot, c, 1)) bad.push(s.spot); }); });
      if (whole && (number((box("kpi#views").bars.find((x) => x.label === s.spot) || { value: "0" }).value) !== L(`スポット（${MAP}）`, s.spot, c))) bad.push(s.spot);
    }
    same(`スポットごとの人数・回数の不一致（${span}。明細、ページ利用の3つの見方、流入分析、KPI）`, { ["合わない数" + (bad.length ? "（" + [...new Set(bad)].slice(0, 5).join("、") + "）" : "")]: bad.length, "あるべき数": 0 });
    same(`ランキングのスポットの数（${span}）`, { "見出し": () => number(box(`usage@${span}#spot-total`).text), "棒の数": () => box(`usage@${span}見た人#spots`).pairs.length });
    same(`流入のスポットの数（${span}）`, { "見出し": () => number(box(`inflow@${span}#flow-total`).text), "棒の数": () => box(`inflow@${span}#flow`).pairs.length });

    // ---- 流入（期間中に初めて来た人） ----
    const at = (id) => box(`inflow@${span}#${id}`), came = inflow.filter((r) => span === ALL || (span === EARLY) === (r.date < late)), isMap = (r) => MAP_FUNCS.includes(r.entry);
    const news = members.devices.filter((r) => r["新しい利用者に数える"] === "はい" && (whole || (span === EARLY) === (r["流入日"] < late)));
    same(`新しい利用者（${span}）`, { "明細": news.length, "流入分析の見出し": () => number(at("total").text), "日別の合計": () => sum(at("daily").days, (t) => (/合計/.test(t) ? after(t, "合計 ") : number(t.slice(t.indexOf("：") + 1)))), "2つのサイトの合計": () => after(at("groups-total").text, "除く ") + number(at("map-total").text),
      ...(whole ? { "KPIの流入元の合計": () => sum(box("kpi#media").bars, (x) => number(x.value)) } : {}) });
    same(`みんまちDROPへの流入（${span}）`, { "明細": news.filter((r) => !MAP_FUNCS.includes(r["着地先の区分"])).length, "見出し": () => after(at("groups-total").text, "除く "), "流入の種類の合計": () => sum(at("groups").bars, (x) => number(x.value)), "流入元の表の合計": () => sum(at("sources").rows.filter((r) => r.length > 2), (r) => number(r[2])) });
    same(`埋め込みMAPへの流入（${span}）`, { "明細": news.filter((r) => MAP_FUNCS.includes(r["着地先の区分"])).length, "見出し": () => number(at("map-total").text), "開き方の合計": () => sum(at("map").bars, (x) => number(x.value)),
      "Summary詳細の使い始め方": () => sum(box("funnel#start").bars.filter((x) => x.label.startsWith("最初に埋め込みMAPを開いた") && (whole || x.label.includes(span === EARLY ? "〜" : "以降"))), (x) => number(x.value)) });
    same(`重複の端末（${span}）`, { "CSV": sum(came.filter((r) => r.category.includes("重複")), (r) => r.users), "流入分析の注記": () => after(at("duplicate").text, "重複した ") });
    if (whole) for (const x of at("sources").rows.filter((r) => r.length > 2)) same(`流入元：${x[0]}（${x[1]}）`, { "明細": news.filter((r) => !MAP_FUNCS.includes(r["着地先の区分"]) && (r["流入元"] || "（説明なし）") === x[0] && r["流入の種類"] === x[1]).length, "流入分析": number(x[2]),
      "KPI": () => sum(box("kpi#media").bars.filter((b) => b.label === x[0] && b.note === x[1]).slice(0, 1), (b) => number(b.value)) });
  }
  const start = () => box("funnel#start").bars;
  same("埋め込みMAPの使い始め方の合計", { "明細": L("サイト", MAP, COLUMN[ALL]), "Summary詳細": () => sum(start(), (x) => number(x.value)) });
  for (const x of start()) same(`使い始め方：${x.label}`, { "明細": members.devices.filter((r) => r["使い始め"] === x.label && r["埋め込みMAPに数える"] === "はい").length, "Summary詳細": number(x.value) });
  for (const d of days) for (const site of SITES) if (d >= late || site === MAP) {
    const [m, n] = [Number(d.slice(5, 7)), Number(d.slice(8))], cell = () => number(box(`kpi@利用者${site}${ALL}#heat`).heat.find((x) => x[0].startsWith(`${m}/${n}（`))[1]);
    same(`${m}/${n}の${site}の利用者`, { "明細": L("サイト", site, d), "Summary": () => (d < late ? number(box("index#trend-users").days.find((t) => day(t) === d).split("：")[1]) : dayValue("index#trend-users", d, site + " ")), "KPIの時間帯の「1日」": cell });
  }
  const KINDS = [["新規（10/19以降）", "10/19以降 "], ["新規（9/25〜10/18）", "10/18 "], ["既存（9/24以前）", ""], ["判定できず", ""]];
  KINDS.forEach(([kind, word], i) => {
    same(`利用者：${kind}`, { "明細": device(COLUMN[ALL], (r) => r["新規・既存"] === kind), "Summary": () => number(pick(box("index#visitors").shares, kind, "index#visitors").value),
      "Summary詳細": () => { const r = row("funnel#split", "利用者（人）"); return i < 2 ? after(r[2], word) : i === 2 ? number(r[3]) : after(box("funnel#unknown").text, "うち "); } });
    same(`みんまちDROPの利用者：${kind}`, { "Summary詳細": () => { const r = row("funnel#split", DROP); return i < 2 ? after(r[2], word) : i === 2 ? number(r[3]) : after(box("funnel#unknown").text, DROP + " "); }, "KPIのファネル": () => stepPart("みんまちDROPの利用者", kind) });
  });
  const again = () => box("kpi#again").bars.map((x) => number(x.value)), visited = members.devices.filter((r) => r["利用者に数える"] === "はい").map((r) => days.filter((d) => r[d] !== "0").length);
  same("2日以上使った人", { "明細": visited.filter((n) => n > 1).length, "KPIの棒の合計": () => sum(again().slice(1)), "KPIのボタン": () => after(box("kpi#again").text, "）") });
  same("ComingSoonページへの移動", { "CSV": Number(members.clicks.find((r) => r.link.startsWith("ComingSoon") && r.kind === "合計").clicks), "流入分析": () => number(tile(`inflow@${ALL}#soon`, "ComingSoonページへの移動").value) });
  same("「Read more」のクリック", { "CSV": Number(members.clicks.find((r) => r.link === "スポット詳細" && r.kind === "合計").clicks), "流入分析": () => number(tile(`inflow@${ALL}#moved`, "「Read more」のクリック").value) });

  // ---- 会員 ----
  const isNew = (p) => p.when === "新規", isHost = (p) => p.kind === "建物ホスト", undated = people.filter((p) => isNew(p) && !p.joined).length;
  const signed = people.filter(isNew), who = { "投稿": did("投稿"), "スタンプ": did("スタンプ"), "いいね！": did("いいね！") }, prize = people.filter((p) => p.prize === "あり");
  const stage = (label, kind) => { const lead = row("funnel#split", label); return kind ? row("funnel#split", kind, lead.at) : lead; };
  const signup = (kind, label) => number(tile(`signup@${kind}#kpis`, label).value);
  same("利用アカウント", { "会員の一覧": people.length, "Summary": () => number(tile("index#kpis", "利用アカウント").value), "Summaryの新規・既存の合計": () => sum(box("index#accounts").shares, (x) => number(x.value)), "Summary詳細": () => number(stage("利用アカウント（人）")[1]), "KPIのファネル": () => number(step("利用アカウント").value) });
  same("アカウント登録", { "会員の一覧": signed.length, "Summary": () => number(tile("index#kpis", "アカウント登録").value), "Summaryの新規アカウント": () => number(pick(box("index#accounts").shares, "新規アカウント", "").value), "Summaryの日別の合計＋登録日のない人": () => dayTotal("index#trend-actions", 0, box("index#trend-actions").days.length / 4) + undated,
    "SummaryのTableauの表": () => number(row("index#tableau", "期間中の新規会員")[1]), "Summary詳細": () => number(stage("アカウント登録（人）")[1]), "KPIのファネル": () => number(step("アカウント登録").value), "KPIの流入元の注記": () => after(box("kpi#media-note").text, "登録した"), "アカウント登録": () => signup("すべて", "アカウント登録"),
    "アカウント登録の一般＋建物ホスト": () => signup("すべて", "うち一般の人") + signup("すべて", "うち建物ホスト"), "アカウント登録の日別の合計＋登録日のない人": () => dayTotal("signup@すべて#daily") + undated, "初回の着地先の合計": () => sum(box("signup@すべて#first").bars, (x) => number(x.value)), "性別の合計": () => sum(box("signup@すべて#gender").bars, (x) => number(x.value)), "年代の合計": () => sum(box("signup@すべて#age").bars, (x) => number(x.value)) });
  same("登録日のない人", { "会員の一覧": undated, "アカウント登録の注記": () => after(box("signup@すべて#undated").text, "建物ホストが") });
  same("流入元がわかる登録者", { "会員の一覧": signed.filter((p) => p.inflow).length, "KPIの注記": () => after(box("kpi#media-note").text, "わかるのは"), "KPIの流入元の登録の合計": () => sum(box("kpi#media").bars, (x) => after(x.text, "登録 ")) });
  for (const [kind, test] of [["一般", (p) => !isHost(p)], ["建物ホスト", isHost]]) {
    same(`アカウント登録：${kind}`, { "会員の一覧": signed.filter(test).length, "アカウント登録": () => signup("すべて", kind === "一般" ? "うち一般の人" : "うち建物ホスト"), "アカウント登録（絞り込み）": () => signup(kind, "アカウント登録"), "Summary詳細": () => number(stage("アカウント登録（人）", kind)[1]), "KPIのファネル": () => stepPart("アカウント登録", kind + " ") });
    same(`利用アカウント：${kind}`, { "会員の一覧": people.filter(test).length, "Summary詳細": () => number(stage("利用アカウント（人）", kind)[1]), "KPIのファネル": () => stepPart("利用アカウント", kind + " "), "KPIの会員の表": () => number(row("kpi@種類#members", kind)[1]) });
    same(`投稿した人：${kind}`, { "投稿の記録": who["投稿"].filter(test).length, "Summary詳細": () => number(stage("投稿した人（人）", kind)[1]), "Summary詳細の応募の表": () => number(row("funnel#prize", kind)[1]), "KPIのファネル": () => stepPart("投稿した人", kind + " "), "KPIの会員の表": () => numbers(row("kpi@種類#members", kind)[2])[1] });
    same(`特典に応募した人：${kind}`, { "会員の一覧": prize.filter(test).length, "Summary詳細": () => number(stage("アンケート回答者（人）", kind)[1]), "KPIのファネル": () => stepPart("特典に応募した人", kind + " ") });
  }
  for (const state of Object.keys(P.kpi)) if (P.kpi[state].members && state) same(`KPIの会員の表の合計（${state}）`, { "会員の一覧": people.length, "表": () => sum(box(`kpi@${state}#members`).rows, (r) => number(r[1])) });
  for (const [when, label] of [["新規", "新規アカウント"], ["既存", "既存アカウント"]]) {
    const i = when === "新規" ? 2 : 3, list_ = (l) => l.filter((p) => p.when === when).length;
    same(`利用アカウント：${when}`, { "会員の一覧": list_(people), "Summary": () => number(pick(box("index#accounts").shares, label, "").value), "Summary詳細": () => number(stage("利用アカウント（人）")[i]), "KPIの会員の表": () => number(row("kpi@新規・既存#members", when)[1]) });
    same(`投稿した人：${when}`, { "投稿の記録": list_(who["投稿"]), "Summary詳細": () => number(stage("投稿した人（人）")[i]), "KPIの会員の表": () => numbers(row("kpi@新規・既存#members", when)[2])[1] });
    same(`スタンプを押した人：${when}`, { "スタンプの記録": list_(who["スタンプ"]), "Summary詳細": () => number(stage("スタンプを押した人（人）")[i]), "KPIの会員の表": () => numbers(row("kpi@新規・既存#members", when)[4])[1] });
    same(`特典に応募した人：${when}`, { "会員の一覧": list_(prize), "Summary詳細": () => number(stage("アンケート回答者（人）")[i]), "KPIの会員の表": () => numbers(row("kpi@新規・既存#members", when)[6])[1] });
  }

  // ---- 投稿・スタンプ・いいね！・アンケート ----
  const quarter = (i) => dayTotal("index#trend-actions", i * box("index#trend-actions").days.length / 4, (i + 1) * box("index#trend-actions").days.length / 4), TILE = { "投稿": ["posts@すべて#kpis", "投稿"], "スタンプ": ["stamps#kpis", "スタンプ"], "いいね！": ["posts@すべて#kpis", "今年の投稿へのいいね！"] };
  Object.entries(TILE).forEach(([type, [at, label]], i) => same(`${type}の件数`, { "記録": count(type), "Summary": () => (type === "いいね！" ? number(tile("index#kpis", label).value) : number(tile("index#kpis", type === "投稿" ? "投稿した人" : "スタンプを押した人").sub.split("/").pop())), "Summaryの日別の合計": () => quarter(i + 1), "SummaryのTableauの表": () => number(row("index#tableau", type)[1]),
    [type === "スタンプ" ? "スタンプ" : "投稿・いいね！"]: () => number(tile(at, label).value), "KPIの時間帯の合計": () => heatSum(type) }));
  same("投稿の件数（Summary詳細）", { "記録": count("投稿"), "Summary詳細": () => number(stage("投稿（件）")[1]), "新規＋既存": () => number(stage("投稿（件）")[2]) + number(stage("投稿（件）")[3]), "一般＋建物ホスト": () => number(stage("投稿（件）", "一般")[1]) + number(stage("投稿（件）", "建物ホスト")[1]) });
  same("投稿＝公開＋非公開", { "記録": count("投稿"), "一覧の件数＋非公開の件数": () => number(box("posts@すべて#count").text) + after(box("posts@すべて#hidden-note").text, "非公開の投稿 "), "一般＋建物ホスト＋非公開": () => number(box("posts@一般#count").text) + number(box("posts@建物ホスト#count").text) + hidden });
  same("投稿した人", { "記録": who["投稿"].length, "Summary": () => number(tile("index#kpis", "投稿した人").value), "Summary詳細": () => number(stage("投稿した人（人）")[1]), "Summary詳細の応募の表": () => number(row("funnel#prize", "投稿した人")[1]), "投稿・いいね！": () => number(tile("posts@すべて#kpis", "投稿した人").value), "KPIのファネル": () => number(step("投稿した人").value) });
  same("スタンプを押した人", { "記録": who["スタンプ"].length, "Summary": () => number(tile("index#kpis", "スタンプを押した人").value), "Summary詳細": () => number(stage("スタンプを押した人（人）")[1]), "Summary詳細の応募の表": () => number(row("funnel#prize", "スタンプを押した人")[1]), "スタンプ": () => number(tile("stamps#kpis", "押した人").value), "スタンプの1人あたりの合計": () => sum(box("stamps#per-user").bars, (x) => number(x.value)), "KPIの回遊の合計": () => sum(box("kpi#tour").bars, (x) => number(x.value)) });
  same("スタンプの件数（スタンプ・KPI）", { "記録": count("スタンプ"), "日別の合計": () => dayTotal("stamps#daily"), "スポット別の合計": () => sum(box("stamps#spots").rows, (r) => number(r[1])), "KPIのエリア別の合計": () => sum(box("kpi#areas").rows, (r) => number(r[5])) });
  same("押されたスポット", { "記録": new Set(actions.filter((a) => a.type === "スタンプ").map((a) => a.spot)).size, "スタンプ": () => number(tile("stamps#kpis", "押されたスポット").value), "表の行の数": () => box("stamps#spots").rows.length });
  same("掲載スポット", { "CSV": spots.length, "KPIのエリア別の合計": () => sum(box("kpi#areas").rows, (r) => number(r[1])), "KPIの数字のタイル": () => number(tile("kpi#spots", "閲覧されたスポット").sub) });
  for (const [label, kinds] of [["閲覧されたスポット", [`スポット（${DROP}）`, `スポット（${MAP}）`, "ピンを押したスポット"]], ["みんまちDROP（スポット詳細）", [`スポット（${DROP}）`]], ["埋め込みMAP（リンクから）", [`スポット（${MAP}）`]], ["埋め込みMAP（ピンを押した）", ["ピンを押したスポット"]]])
    same(`KPI：${label}`, { "明細": spots.filter((s) => kinds.some((k) => L(k, s.spot, COLUMN[ALL], 1))).length, "KPI": () => number(tile("kpi#spots", label).value) });
  same("エリア別の閲覧の合計", { "明細（スポット詳細＋リンクからの埋め込みMAP）": sum(spots, (s) => L(`スポット（${DROP}）`, s.spot, COLUMN[ALL], 1) + L(`スポット（${MAP}）`, s.spot, COLUMN[ALL], 1)), "KPI": () => sum(box("kpi#areas").rows, (r) => number(r[2])) });
  same("エリア別のピンの合計", { "明細": L("ピンを押した", "すべて", COLUMN[ALL], 1), "KPI": () => sum(box("kpi#areas").rows, (r) => number(r[4])) });
  same("エリア別の投稿の合計", { "記録（スポットを指定した投稿）": actions.filter((a) => a.type === "投稿" && spots.some((s) => s.spot === a.spot)).length, "KPI": () => sum(box("kpi#areas").rows, (r) => number(r[6])) });
  const S = (name) => Object.keys(P.survey).filter((k) => k.startsWith(name)), answered = (name, test = () => true) => new Set(survey.filter((r) => r.survey === name && test(people.find((p) => p.p === r.p))).map((r) => r.p)).size;
  same("特典に応募した人", { "会員の一覧": prize.length, "Summary": () => number(tile("index#kpis", "アンケート回答").value), "Summary詳細": () => number(stage("アンケート回答者（人）")[1]), "KPIのファネル": () => number(step("特典に応募した人").value), "KPIの体験価値": () => number(box("kpi#value-count").text), "アンケート": () => number(tile(`survey@${S("特典応募時")[0]}#kpis`, "回答した人").value), "アンケートの1人ごとの表": () => box(`survey@${S("特典応募時")[0]}#answers`).rows.length, "比較": () => after(tile("compare#visited", "淀屋橋で体験した人").sub, "応募した") });
  for (const name of ["会員登録時", "特典応募時"]) S(name).forEach((state, i) => same(`アンケートの回答者：${state}`, { "回答の記録": answered(name, i ? (p) => !isHost(p) : undefined), "見出し": () => number(tile(`survey@${state}#kpis`, "回答した人").value), "1人ごとの表": () => box(`survey@${state}#answers`).rows.length }));
  same("会員登録時のアンケートの回答者と、登録した人", { "会員の一覧（イケフェスから登録した人）": signed.filter((p) => p.signup_from === "イケフェス").length, "アンケート": () => number(tile(`survey@${S("会員登録時")[0]}#kpis`, "回答した人").value), "登録−回答の記録がない人（アンケートの注記）": () => numbers(box(`survey@${S("会員登録時")[0]}#survey-note`).text)[0] - numbers(box(`survey@${S("会員登録時")[0]}#survey-note`).text)[1] });
  const onsite = people.filter((p) => p.yodoyabashi === "体験した"), postsOf = (l) => actions.filter((a) => a.type === "投稿" && l.some((p) => p.p === a.p)).length;
  for (const state of Object.keys(P.survey).filter((k) => k !== "notes")) {
    const name = state.startsWith("会員登録時") ? "会員登録時" : "特典応募時", in_ = (p) => !state.endsWith("除く") || !isHost(p), parts = box(`survey@${state}#kpis`).tiles.map((t) => t.label).filter((x) => x.startsWith("うち"));
    if (parts.length) same(`アンケートの内訳の合計：${state}`, { "回答の記録": answered(name, in_), "うち◯◯の合計": () => sum(parts, (x) => number(tile(`survey@${state}#kpis`, x).value)) });
    for (const option of new Set(box(`survey@${state}#questions`).bars.map((x) => x.label))) {   // 別の設問に同じ選択肢があるときは、足して比べる
      const of = (list) => sum(list.filter((x) => x.label === option), (x) => number(x.value)), inKpi = state === S("特典応募時")[0] && box("kpi#value").bars.some((x) => x.label === option);
      same(`アンケートの選択肢：${option}（${state}）`, { "回答の記録": survey.filter((r) => r.survey === name && r.answer === option && in_(people.find((p) => p.p === r.p))).length, "アンケート": of(box(`survey@${state}#questions`).bars), ...(inKpi ? { "KPIの体験価値": () => of(box("kpi#value").bars) } : {}) });
    }
  }
  for (const label of ["公式投稿の参考度", "イベント体験の充実度"]) same(`KPI②の${label}`, { "KPIの分子": () => numbers(goal("KPI②", label).formula)[0], "KPIの体験価値": () => number(box("kpi#value").bars.find((x) => goal("KPI②", label).formula.startsWith(x.label)).value) });
  same("淀屋橋で体験した人", { "会員の一覧": onsite.length, "比較": () => number(tile("compare#visited", "淀屋橋で体験した人").value), "KPIのいいね率の分母": () => numbers(goal("KPI①", "いいね率").formula)[1] });
  same("淀屋橋で体験した人の投稿", { "記録": postsOf(onsite), "比較": () => number(tile("compare#visited", "うち投稿した人").sub), "KPIの平均投稿数の分子": () => number(goal("KPI①", "平均投稿数").formula) });
  same("淀屋橋で体験した人のスタンプ", { "記録": actions.filter((a) => a.type === "スタンプ" && onsite.some((p) => p.p === a.p)).length, "比較": () => number(tile("compare#visited", "うちスタンプを押した人").sub) });
  same("対面参加者", { "CSV": members.listed, "リストの内訳の合計": () => sum(box("compare#listed").shares, (x) => number(x.value)), "見出し": () => number(box("compare#listed-total").text), "比較": () => after(box("compare#compare").text, "対面参加者 ") });

  // ---- 投稿の閲覧といいね！（投稿・いいね！と KPI） ----
  const host = posts.filter((p) => p.kind === "建物ホスト"), old = members.past, cell = (label, i) => number(row("posts@すべて#host-total", label)[i]);
  for (const [label, key, now, past] of [["投稿", () => 1, host, old], ["閲覧", (p) => p.pv ?? p.pv_2026, host, old], ["いいね！", (p) => p.likes ?? p.likes_2026, host, old]]) {
    same(`建物ホストの今年の投稿：${label}`, { "投稿の一覧": sum(now, key), "投稿・いいね！": () => cell(label, 2) });
    same(`建物ホストの昨年の投稿：${label}`, { "昨年の投稿の一覧": sum(past, key), "投稿・いいね！": () => cell(label, 1), ...(label === "投稿" ? { "昨年との比較の見出し": () => number(box("posts@すべて#past-count").text) } : { "昨年との比較の表": () => number(row("posts@すべて#past-total", label)[2]) }) });
  }
  const most = (y) => number(row("posts@すべて#host-total", "1人が付けた最多のいいね！")[y]), noted = (id) => box("posts@すべて#" + id).text;
  same("昨年の投稿へのいいね！のうち、1人が付けた数", { "投稿・いいね！の表": () => most(1), "建物ホストの比較の注記": () => after(noted("host-note"), "件のうち "), "昨年との比較の注記": () => after(noted("past-note"), "件のうち ") });
  same("建物ホストの投稿の切り替えのボタンの件数", { "投稿の一覧": host.length + old.length, "ボタン": () => sum(noted("host-posts").match(/（(\d+)件）/g), number) });
  const F = (label) => numbers(goal("KPI②", label).formula), pvOf = (l) => sum(l, (p) => p.pv ?? p.pv_2026), likesOf = (l) => sum(l, (p) => p.likes ?? p.likes_2026);
  same("公式投稿の件数", { "投稿の一覧": host.length + old.length, "KPI": () => F("公式投稿数")[0], "投稿・いいね！（今年＋昨年）": () => cell("投稿", 1) + cell("投稿", 2) });
  same("公式投稿の閲覧", { "投稿の一覧": pvOf(host) + pvOf(old), "KPIのPV数の分子": () => F("公式投稿のPV数")[0], "KPIのいいね率の分母": () => F("公式投稿のいいね率")[1], "投稿・いいね！（今年＋昨年）": () => cell("閲覧", 1) + cell("閲覧", 2) });
  same("公式投稿のいいね！", { "投稿の一覧": likesOf(host) + likesOf(old), "KPIのいいね率の分子": () => F("公式投稿のいいね率")[0], "投稿・いいね！（今年＋昨年）": () => cell("いいね！", 1) + cell("いいね！", 2) });
  same("今年の公開中の投稿へのいいね！", { "投稿の一覧": sum(posts, (p) => p.likes), "いいね！の合計−非公開の投稿への分": () => number(tile("posts@すべて#kpis", "今年の投稿へのいいね！").value) - (after(box("posts@すべて#hidden-note").text, "いいね！の合計にも、非公開の投稿への ") || 0) });

  // ---- 割合・平均（分子と分母は、上で確かめた数） ----
  const drop = L("サイト", DROP, COLUMN[ALL]), whole = device(COLUMN[ALL]), fixed = (n, d) => Number(n.toFixed(d)), inGoal = (g, l) => after(goal(g, l).text, "全体 ");
  share("アカウント登録 ÷ みんまちDROPの利用者", signed.length, drop, 1, { "Summary詳細": () => after(stage("アカウント登録（人）")[1], "利用者の "), "KPIのファネル": () => number(step("アカウント登録").rate), "KPI①の全体": () => inGoal("KPI①", "会員登録率"), "KPI③の全体": () => inGoal("KPI③", "会員登録率") });
  share("利用アカウント ÷ みんまちDROPの利用者", people.length, drop, 1, { "KPIのファネル": () => number(step("利用アカウント").rate) });
  share("投稿した人 ÷ 利用アカウント", who["投稿"].length, people.length, 1, { "KPIのファネル": () => number(step("投稿した人").rate), "KPI①の全体": () => inGoal("KPI①", "投稿者率"), "KPI③の全体": () => inGoal("KPI③", "投稿者率") });
  share("特典に応募した人 ÷ 利用アカウント", prize.length, people.length, 1, { "KPIのファネル": () => number(step("特典に応募した人").rate) });
  share("いいね！した人 ÷ 利用アカウント", who["いいね！"].length, people.length, 1, { "KPI①の全体": () => inGoal("KPI①", "いいね率"), "KPI③の全体": () => inGoal("KPI③", "いいね率") });
  for (const [label, l] of [["投稿した人（人）", who["投稿"]], ["スタンプを押した人（人）", who["スタンプ"]], ["アンケート回答者（人）", prize]]) {
    share(`${label} ÷ アカウント登録`, l.length, signed.length, 1, { "Summary詳細": () => after(stage(label)[1], "登録者の ") });
    share(`${label} ÷ アカウント登録（新規だけ）`, l.filter(isNew).length, signed.length, 1, { "Summary詳細": () => after(stage(label)[2], "登録者の ") });
  }
  same("平均：1人の投稿数", { "投稿÷投稿した人": fixed(count("投稿") / who["投稿"].length, 2), "Summary詳細": () => after(stage("投稿（件）")[1], "1人 "), "KPI①の全体": () => inGoal("KPI①", "平均投稿数"), "KPI③の全体": () => inGoal("KPI③", "平均投稿数") });
  same("平均：みんまちDROPの1人あたりの閲覧", { "閲覧÷利用者": fixed(L("サイト", DROP, COLUMN[ALL], 1) / drop, 1), "KPI①の全体": () => inGoal("KPI①", "平均PV数"), "KPI③の全体": () => inGoal("KPI③", "平均PV数") });
  share("移動した人 ÷ みんまちDROPの利用者", L("埋め込みMAPからの移動", "すべて", COLUMN[ALL]), drop, 0, { "流入分析": () => number(tile(`inflow@${ALL}#moved`, "移動した人").sub), "KPI": () => after(box("kpi#overlap").text, "みんまちDROPの利用者の") });
  box("kpi#overlap").parts.forEach(([label, n, text]) => share("KPIの区分：" + label, number(n), whole, 0, { "KPI": number(text) }));
  for (const g of box("kpi#goals").goals) {   // カードの値と、その下の式
    const [a, b] = g.formula.split("÷").map((x) => number(/[\d,.]+(?=\D*$)/.exec(x)[0])), v = number(g.text), digits = (/\.(\d+)/.exec(g.text.split(" ")[0]) || ["", ""])[1].length;
    same(`KPIの値と式：${g.group} ${g.label}`, { "式": fixed((b ? a / b : a) * (/^[\d.,]+%/.test(g.text) ? 100 : 1), digits), "カード": v });
  }
  for (const [, name, p, a, b] of box("kpi#member-fact").text.matchAll(/「([^」]+)」（([\d.]+)%、(\d+)人／(\d+)人）/g)) share(`KPIの会員の文：${name}`, Number(a), Number(b), 0, { "文": Number(p), "表": () => number(row("kpi@新規・既存#members", name)[2]) });
  const heat = box(`kpi@閲覧合計${LATE}#heat`).heat, main = members.main.map((d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}（`);
  share("開催日の閲覧 ÷ 10/19以降の閲覧", sum(heat.filter(([d]) => main.some((m) => d.startsWith(m))), (x) => number(x[1])), number(heat[heat.length - 1][1]), 0, { "KPIの時間帯の文": () => after(box("kpi#heat-fact").text, "この期間の") });
  const targets = members.targets;
  for (const [at, label, key] of [["index#users", "利用者", "access"], ["index#kpis", "アカウント登録", "signup"], ["index#kpis", "投稿した人", "poster"], ["index#kpis", "スタンプを押した人", "stamp"]])
    if (targets[key]) {
      same(`目標：${label}`, { "config.js": targets[key], "Summary": () => after(tile(at, label).sub, "目標 ") });
      share(`目標に対する${label}`, number(tile(at, label).value), targets[key], 0, { "Summary": () => after(tile(at, label).sub, " の ") });
    }
  same("Tableauの表：今年の投稿の閲覧", { "投稿の一覧（公開中）": sum(posts, (p) => p.pv), "Summaryの理由の文": () => after(row("index#tableau", "今年の投稿の閲覧数")[3], "公開中の投稿") });
  same("Tableauの表：スポットに関する閲覧", { "明細（今年のスポットの詳細）": sum(spots, (s) => L(`スポット（${DROP}）`, s.spot, COLUMN[LATE], 1)), "Summaryの理由の文": () => after(row("index#tableau", "スポットに関する閲覧数")[3], "スポット詳細") });
  for (const r of tableau) same(`Tableauの表の差：${r.item}`, { "Tableau−この画面": Math.abs(r.tableau - r.dashboard), "理由の文": () => (Number(r.tableau) === Number(r.dashboard) ? (/一致/.test(r.reason) ? 0 : null) : after(r.reason, /差は/.test(r.reason) ? "差は" : "差の")) });
}

/** 期間とは関係なく、文章に出てよい日付。 */
const OTHER_DATES = { "10/21": "対面参加者リストの一部の人が、現地案内用QRを開いた日" };
/** 文章の中の日付が、いまの期間の初日・最終日・開催日か、その前後の日か。 */
function dates(meta) {
  const md = (t) => { const d = new Date(t); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`; }, DAY = 86400000;
  const known = new Set([...Object.keys(OTHER_DATES), ...[meta.start, meta.start_map, meta.end, ...meta.event_days.split("|")].flatMap((d) => [md(Date.parse(d)), md(Date.parse(d) - DAY)])]);
  const wrong = Object.entries(P).flatMap(([page, x]) => x.notes.flatMap((t) => [...t.matchAll(/(?<!\d)(\d{1,2}\/\d{1,2})(?!\d)/g)].filter((m) => !known.has(m[1])).map((m) => `${page}：${m[1]}（${t.slice(Math.max(0, m.index - 20), m.index + 15)}）`)));
  return [...new Set(wrong)];
}

/** 数字が出ているのに、検算で一度も読んでいない場所。 */
function unread() {
  const out = new Set();
  for (const [page, states] of Object.entries(P)) for (const [state, ids] of Object.entries(states)) if (state !== "notes") for (const [id, x] of Object.entries(ids)) {
    if (x.tiles.length) x.tiles.forEach((t) => { if (!used.has(`${page}#${id}/${t.label}`)) out.add(`${page}.html #${id} の「${t.label}」`); });
    else if (/\d/.test(x.text) && !used.has(page + "#" + id) && !SKIP[id]) out.add(`${page}.html #${id}（${x.text.slice(0, 30)}…）`);
  }
  return [...out];
}

(async () => {
  if (!fs.existsSync(path.join(CSV_DIR, "list_views.csv"))) throw new Error("明細（list_*.csv）がない：" + CSV_DIR);
  const meta = Object.fromEntries(load("dash_meta").map((r) => [r.key, r.value])), devices = load("list_devices"), days = Object.keys(devices[0]).filter((k) => /^\d{4}-/.test(k));
  const spans = Object.keys(devices[0]).filter((k) => k === "閲覧数" || /^\d+\/\d+(まで|以降)$/.test(k));
  const server = await startServer(), browser = await openBrowser();
  try {
    const counting = countViews([...spans, ...days]), context = await signedIn(browser, { viewport: { width: 1280, height: 900 } });
    let targets = {};
    await Promise.all(pageNames().map(async (name) => {
      const { page, errors } = await openPage(context, server.base + name + ".html");
      if (errors.length) throw new Error(`${name}：${errors[0]}`);
      P[name] = await page.evaluate(collect, { name, SPANS });
      targets = await page.evaluate(() => window.Dashboard.config.targets);
    }));
    facts(await counting, { devices, days, late: meta.start, targets, people: load("dash_people"), actions: load("dash_actions"), posts: load("dash_posts"), past: load("dash_past_hosts"), hidden: Number(meta.posts_hidden), spots: load("dash_spots"),
      survey: load("dash_survey"), inflow: load("dash_inflow"), clicks: load("dash_map_clicks"), tableau: load("dash_tableau"), listed: load("dash_listed_people").length, main: meta.event_days.split("|") });
    const wrong = dates(meta), missing = unread();
    report(!problems.length, "ページ間の一致と足し引き", `${groups}組、${compared}か所の数字を比べて、不一致 ${problems.length}組`);
    report(!wrong.length, "文章の中の日付", wrong.map((x) => "\n   " + x).join(""));
    report(!missing.length, "検算に入っていない数字", missing.length ? missing.map((x) => "\n   " + x).join("") + "\n   → tools/screen_test/cross.js の facts に、同じ意味の数字との比較を足す。比べるものがないときは、理由を書いて SKIP に足す" : "なし");
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => { report(false, "途中で止まった", e.stack.split("\n").slice(0, 3).join("\n")); });
