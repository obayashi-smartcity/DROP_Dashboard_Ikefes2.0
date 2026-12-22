/**
 * DROP_Dashboard_Ikefes2.0 のデータ API（Google Apps Script・Webアプリ）
 *
 * - 画面（GitHub Pages）から POST {password} を受け取り、Drive の dash_*.csv を JSON で返す。
 * - 表を増やすときは、フォルダーに dash_<名前>.csv を置くだけでよい（このコードの変更・再デプロイは不要）。
 * - 元データ（mart_*.csv など）は読まない。個人を特定できる列がある表は、エラーにして返さない。
 * - ID・パスワードはコードに書かず、スクリプトプロパティから読む：PASSWORD / CSV_FOLDER_ID
 * - 権限は Drive の読み取り専用だけ。
 */

const TZ = 'Asia/Tokyo';
const FILE_PATTERN = /^dash_([a-z0-9_]+)\.csv$/;
// 元データ（mart_*.csv）を誤って置いたときに止めるための列名。投稿者名は account という列で渡す
const FORBIDDEN_COLUMNS = ['account_id', 'account_name', 'user_id', 'user_pseudo_id', 'ga_session_id', 'action_account_id', 'inspiration_account_id'];

const MAX_FAILS = 20;            // パスワードの失敗がこの回数に達したらロック
const LOCK_SECONDS = 600;        // ロックの長さ（秒）
const META_CACHE_SECONDS = 60;   // ファイル一覧
const DATA_CACHE_SECONDS = 21600; // 表の中身（CacheService の上限＝6時間）
const CHUNK_CHARS = 30000;       // CacheService は1キー100KBまで。日本語は1文字3バイトになる

// ---- 入口 ----

function doPost(e) {
  let body = {};
  try { body = JSON.parse(e.postData.contents) || {}; } catch (_) {}
  return ContentService.createTextOutput(JSON.stringify(getData(body.password)))
    .setMimeType(ContentService.MimeType.JSON);
}

function getData(password) {
  try {
    return checkPassword_(password) || Object.assign({ ok: true }, buildResponse_(true));
  } catch (err) {
    return { ok: false, error: 'SERVER', message: String((err && err.message) || err) };
  }
}

/** パスワードを確認する。正しければ null、そうでなければエラー応答を返す。 */
function checkPassword_(password) {
  const expected = prop_('PASSWORD');
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('auth_fails') || 0);
  if (fails >= MAX_FAILS) {
    return { ok: false, error: 'LOCKED', message: '試行回数が多すぎます。10分ほど待ってから、もう一度ログインしてください' };
  }
  if (typeof password === 'string' && password === expected) return null;
  cache.put('auth_fails', String(fails + 1), LOCK_SECONDS);
  Utilities.sleep(800);
  return { ok: false, error: 'AUTH', message: 'パスワードが違います' };
}

// ---- スクリプトエディタから実行する関数 ----

/** 読み取りの確認。表ごとの行数と、応答の大きさをログに出す。 */
function testRead() {
  const res = buildResponse_(false);
  Object.keys(res.tables).forEach(function (name) {
    Logger.log(name + '：' + res.tables[name].rows.length + '行');
  });
  Logger.log('応答の大きさ：' + JSON.stringify(res).length + '文字');
}

/** パスワード失敗のロックを解除する。 */
function resetAuthLock() {
  CacheService.getScriptCache().remove('auth_fails');
}

/** ファイル一覧のキャッシュを消す（CSV を置き直した直後に、すぐ反映したいとき）。 */
function clearDashboardCache() {
  CacheService.getScriptCache().remove('files');
}

// ---- 応答 ----

function buildResponse_(useCache) {
  const files = listFiles_(useCache);
  const key = 'data_' + digest_(JSON.stringify(files));
  let tables = useCache ? getChunked_(key) : null;
  if (!tables) {
    tables = {};
    files.forEach(function (f) { tables[f.name] = readTable_(f); });
    if (useCache) putChunked_(key, tables);
  }
  return { generatedAt: Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'), tables: tables };
}

/** フォルダー直下の dash_*.csv。同名が複数あれば、更新日時が最新のものを使う。 */
function listFiles_(useCache) {
  const cache = CacheService.getScriptCache();
  const hit = useCache && cache.get('files');
  if (hit) return JSON.parse(hit);
  const latest = {};
  const it = DriveApp.getFolderById(prop_('CSV_FOLDER_ID')).getFiles();
  while (it.hasNext()) {
    const f = it.next();
    const m = FILE_PATTERN.exec(f.getName());
    if (!m || f.isTrashed()) continue;
    const updated = f.getLastUpdated().getTime();
    if (!latest[m[1]] || updated > latest[m[1]].updated) latest[m[1]] = { name: m[1], id: f.getId(), updated: updated };
  }
  const files = Object.keys(latest).sort().map(function (name) { return latest[name]; });
  if (!files.length) throw new Error('CSV_FOLDER_ID のフォルダーに dash_*.csv がありません');
  if (useCache) cache.put('files', JSON.stringify(files), META_CACHE_SECONDS);
  return files;
}

function readTable_(file) {
  const text = DriveApp.getFileById(file.id).getBlob().getDataAsString('UTF-8').replace(/^\uFEFF/, '');
  const rows = Utilities.parseCsv(text).filter(function (r) { return r.length > 1 || r[0] !== ''; });
  const header = (rows.shift() || []).map(function (v) { return v.trim(); });
  const bad = header.filter(function (v) { return FORBIDDEN_COLUMNS.indexOf(v.toLowerCase()) >= 0; });
  if (bad.length) throw new Error('dash_' + file.name + '.csv に個人を特定できる列（' + bad.join('、') + '）があるため、表示を止めました');
  return { header: header, rows: rows };
}

// ---- 小道具 ----

function prop_(key) {
  const v = PropertiesService.getScriptProperties().getProperty(key);
  if (!v) throw new Error('スクリプトプロパティ ' + key + ' が未設定です');
  return v;
}

function digest_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, text).map(function (b) {
    return ('0' + ((b + 256) % 256).toString(16)).slice(-2);
  }).join('');
}

/** 大きい値を分割してキャッシュする。保存できないときは、毎回読む動きになるだけなので無視する。 */
function putChunked_(key, value) {
  const text = JSON.stringify(value);
  const parts = {};
  let n = 0;
  for (let i = 0; i < text.length; i += CHUNK_CHARS) parts[key + '_' + n++] = text.substring(i, i + CHUNK_CHARS);
  parts[key] = String(n);
  try { CacheService.getScriptCache().putAll(parts, DATA_CACHE_SECONDS); } catch (_) {}
}

function getChunked_(key) {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get(key) || 0);
  if (!n) return null;
  const keys = [];
  for (let i = 0; i < n; i++) keys.push(key + '_' + i);
  const parts = cache.getAll(keys);
  if (keys.some(function (k) { return !parts[k]; })) return null;
  return JSON.parse(keys.map(function (k) { return parts[k]; }).join(''));
}
