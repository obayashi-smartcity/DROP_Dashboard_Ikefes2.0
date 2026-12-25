/**
 * 押せる数字・棒・表の行をすべて押し、開いたパネルの数字が、押した数字と同じかを確かめる。パネルの中の2段目も同じように調べる。
 * 期間を選べるページは、全期間のほかに、みんまちDROPが始まる前（10/18まで）と後（10/19以降）でも調べる。
 *
 *   npm run drill              全ページ（1〜2分）
 *   NAMES=kpi npm run drill    一部のページだけ
 */
"use strict";
const { startServer, pageNames, openBrowser, openPage, signedIn, report } = require("./gas_mock.js");

/** ブラウザーの中で動く。{ first：1段目の数, second：2段目の数, bad：不具合 } を返す。 */
async function pressAll() {
  const bad = [];
  let first = 0, second = 0;
  const MAX_FIRST = 60, MAX_SECOND = 45;   // 2段目を調べる、1段目の数と、1つのパネルの中の数（同じ形の行が続くため）
  const wait = () => new Promise((done) => setTimeout(done));
  const toNumber = (s) => Number(s.replace(/,/g, ""));
  const dialog = () => document.querySelector("dialog.drill");
  const title = () => dialog().querySelector("h2").textContent;
  const back = () => dialog().querySelector(".drill-bar .btn");
  /** 押す部品に書いてある数字。aria-label は「◯◯ 1,234人の内訳を開く」の形。 */
  const numberOf = (el) => {
    const text = el.matches(".hit") ? el.getAttribute("aria-label").replace(/の内訳を開く$/, "") : el.matches(".drill-link") ? el.querySelector("strong").textContent : el.matches(".link") ? el.textContent : "";
    const m = /(-?[\d,]+)(人|件|回|か所)?$/.exec(text);
    return m ? toNumber(m[1]) : null;
  };
  /** 開いたパネルの見出しの数字（合計と、その横の小さい字）に want があるか。数字のないパネルは調べない。 */
  const matches = (want) => {
    const total = dialog().querySelector(".drill-total");
    return want === null || !total || [...total.textContent.matchAll(/[\d,]+/g)].some((m) => toNumber(m[0]) === want);
  };
  const name = (el) => (el.getAttribute("aria-label") || el.textContent).slice(0, 40);

  const inside = ".hit, .drill-link:not(:disabled), tr.is-pick, .seg button";
  for (const el of document.querySelectorAll("main .hit, main .metric-parts .link, main tr.is-pick, main td .link, main .compare-open")) {
    const want = numberOf(el);
    el.click();
    if (!dialog() || !dialog().open) { bad.push("開かない：" + name(el)); continue; }
    first++;
    if (!matches(want)) bad.push(`数字が違う：${name(el)} → ${title()} ${dialog().querySelector(".drill-total").textContent}`);
    const opened = title(), count = first <= MAX_FIRST ? Math.min(MAX_SECOND, dialog().querySelectorAll(inside).length) : 0;
    for (let i = 0; i < count; i++) {
      const next = dialog().querySelectorAll(inside)[i];   // 押すたびに作り直されるので、毎回探す
      if (!next) break;
      if (next.matches(".seg button")) { next.click(); continue; }   // 分け方の切り替え。段は進まない
      const inner = numberOf(next), label = name(next);
      next.click();
      second++;
      if (back().hidden) { bad.push(`進まない：${opened} > ${label}`); continue; }
      if (!matches(inner)) bad.push(`数字が違う：${opened} > ${label} → ${title()} ${dialog().querySelector(".drill-total").textContent}`);
      back().click();
      if (title() !== opened) { bad.push("戻れない：" + opened); break; }
    }
    dialog().close();
    await wait();   // 閉じたあとの片付け（close）が終わってから、次を押す
  }
  return { first, second, bad: [...new Set(bad)] };
}

(async () => {
  const server = await startServer(), browser = await openBrowser();
  try {
    const context = await signedIn(browser, { viewport: { width: 1280, height: 900 } });
    const halves = (page) => page.locator("#filter .btn", { hasText: /^\d+\/\d+(まで|以降)$/ });
    /** span：期間のボタンの名前。省くと全期間。 */
    async function check(name, span = "") {
      const { page, errors } = await openPage(context, server.base + name + ".html");
      const rest = span ? [] : (await halves(page).allTextContents()).map((s) => check(name, s));
      if (span) await halves(page).filter({ hasText: span }).click();
      const r = await page.evaluate(pressAll);
      report(!errors.length && !r.bad.length, name + (span ? "（" + span + "）" : ""), `1段目 ${r.first}か所、2段目 ${r.second}か所、不具合 ${r.bad.length}件` + [...new Set(errors), ...r.bad.slice(0, 20)].map((x) => "\n   " + x).join(""));
      await Promise.all(rest);
    }
    await Promise.all(pageNames().map((name) => check(name)));
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => report(false, "途中で止まった", e.message));
