/**
 * GAS の動き、ログイン、全ページの表示（PC・スマートフォンの幅）を確かめる。
 *
 *   npm run pages              全ページ
 *   NAMES=kpi,usage npm run pages   一部のページだけ
 *   SHOTS=<フォルダー> npm run pages  画面の画像も保存する（リポジトリの外か、git の対象外の場所を指定する）
 */
"use strict";
const path = require("path");
const { PASSWORD, file, loadGas, startServer, pageNames, openBrowser, openPage, signedIn, report } = require("./gas_mock.js");

function checkGas() {
  const { gas, cache, post } = loadGas();
  const right = JSON.stringify({ password: PASSWORD }), wrong = '{"password":"x"}';
  report(((r) => r.error === "AUTH" && !r.tables)(post(wrong)), "GAS：パスワードが違うときは、データを返さない");
  report(["", "null", "{}", JSON.stringify({ password: [PASSWORD] })].every((b) => post(b).error === "AUTH"), "GAS：本文が空・壊れているときも返さない");
  const first = post(right), second = post(right);
  report(first.ok && JSON.stringify(first.tables) === JSON.stringify(second.tables) && [...cache.keys()].some((k) => k.startsWith("data_")), "GAS：正しいパスワードで返し、2回目はキャッシュから同じものを返す",
    `${Object.keys(first.tables || {}).length}表、${Math.round(Buffer.byteLength(JSON.stringify(first)) / 1024)}KB`);
  report(Object.keys(first.tables || {}).every((name) => !name.startsWith("list_")), "GAS：明細（list_*.csv）は返さない");
  for (let i = 0; i < 20; i++) post(wrong);
  report(post(right).error === "LOCKED", "GAS：20回失敗するとロックする");
  gas.resetAuthLock();
  report(post(right).ok, "GAS：resetAuthLock でロックが解ける");
  const bad = { ...file("dash_meta.csv"), getId: () => "bad", getName: () => "dash_bad.csv", getLastUpdated: () => new Date(), getBlob: () => ({ getDataAsString: () => "account_id,n\nx,1\n" }) };
  report(loadGas([bad]).post(right).error === "SERVER", "GAS：ID の列がある表を置くと、返すのを止める");
}

async function checkLogin(browser, base) {
  const context = await browser.newContext(), page = await context.newPage();
  let calls = 0;
  page.on("request", (r) => { if (r.url().endsWith("/api")) calls++; });
  await page.goto(base + "usage.html");
  await page.waitForURL(/login\.html\?next=usage/);
  report(calls === 0, "ログイン：していないときは、データを取りに行かずログイン画面へ移る");
  await page.fill("#password", "x");
  await page.click("#login-button");
  await page.waitForFunction(() => document.getElementById("login-message").textContent);
  report((await page.textContent("#login-message")).includes("違います"), "ログイン：パスワードが違うと、理由を出す");
  await page.fill("#password", PASSWORD);
  await page.click("#login-button");
  await page.waitForURL((url) => url.pathname.endsWith("/usage.html"));   // ログイン画面の ?next=usage.html に一致させない
  await page.waitForFunction(() => document.getElementById("load-message").hidden);
  report(true, "ログイン：成功すると、元のページに戻る");
  await page.click("#btn-logout");
  await page.waitForURL((url) => url.pathname.endsWith("/login.html"));
  report(await page.evaluate(() => localStorage.length === 0), "ログアウト：保存したパスワードを消す");
  await context.close();
}

async function checkPages(browser, base) {
  const sizes = [["PC", 1280, 900], ["スマートフォン", 390, 844]];
  await Promise.all(sizes.map(async ([label, width, height]) => {
    const context = await signedIn(browser, { viewport: { width, height } });
    await Promise.all(pageNames().map(async (name) => {
      const { page, errors } = await openPage(context, base + name + ".html");
      await page.waitForTimeout(800);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (over > 0) errors.push(`横に ${over}px はみ出している`);
      if (/NaN|undefined|Infinity/.test(await page.evaluate(() => document.querySelector("main").innerText))) errors.push("計算できていない値（NaN など）がある");
      report(!errors.length, `表示：${name}（${label}）`, [...new Set(errors)].join(" | "));
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${name}_${width}.png`), fullPage: true });
    }));
  }));
}

(async () => {
  checkGas();
  const server = await startServer(), browser = await openBrowser();
  try {
    await checkLogin(browser, server.base);
    await checkPages(browser, server.base);
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => report(false, "途中で止まった", e.message));
