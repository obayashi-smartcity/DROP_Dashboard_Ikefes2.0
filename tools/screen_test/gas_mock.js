/**
 * 画面の確認用サーバー。gas/dashboard/コード.gs を手元で動かし、手元の CSV を返す（Drive にはつながない）。
 *
 * - CSV のフォルダーは環境変数 CSV_DIR（省くと .memo/03_表示用データ）。
 * - config.js の apiUrl は、このサーバーの /api に差し替えて返す。パスワードは PASSWORD の値。
 */
"use strict";
const fs = require("fs"), http = require("http"), path = require("path"), vm = require("vm"), crypto = require("crypto");

const ROOT = path.join(__dirname, "../..");
const CSV_DIR = process.env.CSV_DIR || path.join(ROOT, ".memo/03_表示用データ");
const PASSWORD = "test-pw";
const PW_KEY = /PW_KEY = "([^"]+)"/.exec(fs.readFileSync(path.join(ROOT, "assets/api.js"), "utf8"))[1];   // 画面がパスワードを保存する名前

/** GAS の Utilities.parseCsv と同じ形（行の配列）で読む。 */
function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const file = (name) => ({
  getId: () => name, getName: () => name, isTrashed: () => false,
  getLastUpdated: () => fs.statSync(path.join(CSV_DIR, name)).mtime,
  getBlob: () => ({ getDataAsString: () => fs.readFileSync(path.join(CSV_DIR, name), "utf8") }),
});

/** コード.gs を、GAS のサービスをまねた環境で読み込む。extra は、フォルダーにあることにする追加のファイル。 */
function loadGas(extra = []) {
  const cache = new Map();
  const gas = {
    console, Logger: { log: console.log },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => ({ PASSWORD, CSV_FOLDER_ID: "test" })[k] }) },
    CacheService: { getScriptCache: () => ({
      get: (k) => cache.get(k) ?? null, put: (k, v) => cache.set(k, v), remove: (k) => cache.delete(k),
      putAll: (o) => Object.entries(o).forEach(([k, v]) => { if (Buffer.byteLength(v) > 100 * 1024) throw new Error("1キー100KBを超えた"); cache.set(k, v); }),
      getAll: (keys) => Object.fromEntries(keys.filter((k) => cache.has(k)).map((k) => [k, cache.get(k)])),
    }) },
    DriveApp: {
      getFolderById: () => ({ getFiles: () => { const list = [...fs.readdirSync(CSV_DIR).map(file), ...extra]; let i = 0; return { hasNext: () => i < list.length, next: () => list[i++] }; } }),
      getFileById: (id) => extra.find((f) => f.getId() === id) || file(id),
    },
    Utilities: {
      sleep() {}, parseCsv, formatDate: () => "2026-01-01 00:00", DigestAlgorithm: { MD5: "md5" },
      computeDigest: (_, text) => [...crypto.createHash("md5").update(text).digest()].map((b) => (b > 127 ? b - 256 : b)),
    },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (text) => ({ setMimeType: () => text }) },
  };
  vm.createContext(gas);
  vm.runInContext(fs.readFileSync(path.join(ROOT, "gas/dashboard/コード.gs"), "utf8"), gas);
  return { gas, cache, post: (body) => JSON.parse(gas.doPost({ postData: { contents: body } })) };
}

/** 画面のファイルと /api を返すサーバーを起動し、{ base, close } を返す。 */
async function startServer() {
  const { post } = loadGas(), answers = new Map();   // answers：成功した応答。ページを開くたびに全部の CSV を読み直さないよう、使い回す
  const answer = (body) => {
    if (answers.has(body)) return answers.get(body);
    const res = post(body), text = JSON.stringify(res);
    if (res.ok) answers.set(body, text);
    return text;
  };
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(req.url.split("?")[0]);
    if (name === "/api") {
      let body = "";
      req.on("data", (d) => { body += d; });
      req.on("end", () => { res.setHeader("content-type", "application/json"); res.end(answer(body)); });
      return;
    }
    const target = path.join(ROOT, name === "/" ? "index.html" : name);
    if (!target.startsWith(ROOT) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) { res.statusCode = 404; res.end(); return; }
    res.setHeader("content-type", types[path.extname(target)] || "text/plain");
    let content = fs.readFileSync(target);
    if (name === "/config.js") content = String(content).replace(/apiUrl: "[^"]*"/, 'apiUrl: "/api"');
    res.end(content);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { base: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}

/** 調べるページの名前（拡張子なし）。環境変数 NAMES で絞れる。省くと、メニューにある全ページ。 */
const pageNames = () => (process.env.NAMES ? process.env.NAMES.split(",") : [...fs.readFileSync(path.join(ROOT, "assets/api.js"), "utf8").matchAll(/file: "(\w+)\.html"/g)].map((m) => m[1]));

/** インストール済みのブラウザーを開く。環境変数 BROWSER で変えられる（chrome、msedge）。 */
const openBrowser = () => require("playwright-core").chromium.launch({ channel: process.env.BROWSER || "chrome" });

/** ログイン済みの状態でページを開き、表示が終わるまで待つ。{ page, errors } を返す。 */
async function openPage(context, url) {
  const page = await context.newPage(), errors = [];
  page.on("response", (r) => r.status() === 404 && errors.push("404 " + r.url()));
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 160)));
  await page.goto(url);
  await page.waitForFunction(() => !document.body.classList.contains("is-pending") && document.getElementById("load-message").hidden, null, { timeout: 20000 })
    .catch(async () => errors.push("表示されない：" + await page.textContent("#load-message")));
  return { page, errors };
}
async function signedIn(browser, options) {
  const context = await browser.newContext(options);
  await context.addInitScript(([key, value]) => localStorage.setItem(key, value), [PW_KEY, PASSWORD]);
  return context;
}

/** 結果を1行ずつ表示し、1つでも NG があれば終了コードを 1 にする。 */
function report(ok, name, detail = "") {
  console.log(ok ? "OK" : "NG", name, detail);
  if (!ok) process.exitCode = 1;
}

if (!fs.existsSync(path.join(CSV_DIR, "dash_meta.csv"))) {
  console.error(`表示用CSVがありません：${CSV_DIR}\nリポジトリには入っていないので、前任者から受け取って置いてください（docs/handover.md の「受け取るもの」）`);
  process.exit(1);
}

module.exports = { CSV_DIR, PASSWORD, parseCsv, file, loadGas, startServer, pageNames, openBrowser, openPage, signedIn, report };
