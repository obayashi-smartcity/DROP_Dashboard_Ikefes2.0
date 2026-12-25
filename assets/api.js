/**
 * 共通：画面の枠（メニュー・上部の帯）、ログイン、API 呼び出し、表の読み出し。
 * 各ページは window.Dashboard.start(render) を呼ぶ。render(t) の t は、表の名前を渡すと行の配列を返す関数。
 */
(() => {
  "use strict";

  // 同じドメイン（obayashi-smartcity.github.io）のほかのダッシュボードと重ならない名前にする
  const PW_KEY = "ikefes_dashboard_pw";
  const MSG_KEY = "ikefes_dashboard_msg";
  const config = window.DASHBOARD_CONFIG || {};
  const EVENT_NAME = "イケフェス大阪2026";

  const PAGES = [
    { file: "index.html", label: "Summary", icon: "M4 19V9m5 10V5m5 14v-7m5 7V3" },
    { file: "kpi.html", label: "KPI", icon: "M19.4 9.5A8 8 0 1 1 14.5 4.4M15.6 10.9a4 4 0 1 1-2.5-2.7M12 12l8-8m-3.5.3v3.2h3.2" },
    { file: "funnel.html", label: "Summary詳細", icon: "M4 5h16v14H4zM4 10h16M4 14.5h16M10 5v14" },
    { file: "usage.html", label: "ページ利用", icon: "M4 5h16v14H4zM4 9h16M9 9v10" },
    { file: "inflow.html", label: "流入分析", icon: "M12 3v9m-3.5-3.5L12 12l3.5-3.5M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" },
    { file: "signup.html", label: "アカウント登録", icon: "M12 4.4a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2M5 20c1.2-3.6 4-5.4 7-5.4s5.8 1.8 7 5.4" },
    { file: "posts.html", label: "投稿・いいね！", icon: "M9 4.5 3.5 6.5v13L9 17.5l6 2 5.5-2v-13L15 6.5zM9 4.5v13m6-11v13" },
    { file: "stamps.html", label: "スタンプ", icon: "M12 3.5a4 4 0 0 0-2 7.5v3H6.5a2 2 0 0 0-2 2v1.5h15V16a2 2 0 0 0-2-2H14v-3a4 4 0 0 0-2-7.5M5 20.5h14" },
    { file: "survey.html", label: "アンケート", icon: "M6 4.5h12v16H6zM9 9h6M9 12.5h6M9 16h4" },
    { file: "compare.html", label: "対面参加者の比較", icon: "M5 6h6v13H5zM13 10h6v9h-6z" },
  ];

  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} },
    del: (k) => { try { localStorage.removeItem(k); } catch (_) {} },
  };
  const flash = {
    set: (v) => { try { sessionStorage.setItem(MSG_KEY, v); } catch (_) {} },
    take: () => {
      try {
        const v = sessionStorage.getItem(MSG_KEY);
        sessionStorage.removeItem(MSG_KEY);
        return v || "";
      } catch (_) { return ""; }
    },
  };

  // ---- 要素を作る ----

  /** 要素を作る。文字列は textContent として入れる（HTML としては解釈しない）。 */
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (v === null || v === undefined || v === false) return;
      if (k === "class") el.className = v;
      else if (k === "style") el.style.cssText = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    });
    children.flat(Infinity).forEach((c) => {
      if (c === null || c === undefined || c === false) return;
      el.append(c instanceof Node ? c : String(c));
    });
    return el;
  }

  function icon(d) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", d);
    svg.append(path);
    return svg;
  }

  // ---- API ----

  /** GAS に POST する。text/plain で送り、プリフライトを起こさない。 */
  function callApi(password) {
    if (!config.apiUrl) return Promise.reject(new Error("config.js の apiUrl が設定されていません"));
    return fetch(config.apiUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ password }),
      cache: "no-store",
      redirect: "follow",
    }).then((r) => {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    });
  }

  /** 応答の表を { 列名: 値 } の配列で返す関数を作る。数字だけの値は数値にする。 */
  function tableReader(res) {
    return (name) => {
      const table = (res.tables || {})[name];
      if (!table) throw new Error("Drive のフォルダーに dash_" + name + ".csv がありません");
      return table.rows.map((row) => Object.fromEntries(table.header.map((key, i) => {
        const v = row[i] === undefined ? "" : row[i];
        return [key, /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v];
      })));
    };
  }

  // ---- ページ移動 ----

  const fileName = () => location.pathname.split("/").pop() || "index.html";
  const isPage = (name) => PAGES.some((p) => p.file === name);
  const currentPage = () => (isPage(fileName()) ? fileName() : "index.html");

  /** ?next= の値。ダッシュボードのページ名だけを受け付ける。 */
  function nextPage() {
    const next = new URLSearchParams(location.search).get("next") || "";
    return isPage(next) ? next : "index.html";
  }

  function goLogin(message) {
    store.del(PW_KEY);
    if (message) flash.set(message);
    location.replace("login.html?next=" + encodeURIComponent(currentPage()));
  }

  // ---- 画面の枠 ----

  function brand(tag, attrs) {
    return h(tag, { class: "brand", ...attrs },
      h("span", { class: "brand-name" }, "DROP", h("span", {}, ".")),
      h("span", { class: "brand-subtitle" }, "IKEFES 2026"));
  }

  /** <main class="page"> を、メニューと上部の帯で囲む。 */
  function buildShell() {
    const main = document.querySelector("main.page");
    const page = PAGES.find((p) => p.file === currentPage());
    document.title = page.label + " | " + EVENT_NAME + " ダッシュボード";
    const nav = h("nav", { class: "nav-group", "aria-label": "ページ" }, PAGES.map((p) =>
      h("a", { class: "nav-link" + (p === page ? " active" : ""), href: p.file, "aria-current": p === page ? "page" : null }, icon(p.icon), p.label)));
    const button = (id, label, d) =>
      h("button", { type: "button", class: "btn btn-icon", id, "aria-label": label, title: label }, icon(d), h("span", { class: "btn-text" }, label));
    const layout = h("div", { class: "dashboard-layout" },
      h("aside", { class: "sidebar" }, brand("a", { href: "index.html", "aria-label": "Summary へ" }), nav,
        config.version ? h("span", { class: "app-version", title: "画面のバージョン" }, config.version) : null),
      h("div", { class: "main-column" },
        h("header", { class: "masthead" },
          h("div", { class: "data-status", id: "data-status", role: "status", "aria-live": "polite" },
            h("span", { class: "status-dot", "aria-hidden": "true" }), h("span", { id: "status-text" }, "読み込み中…")),
          h("div", { class: "masthead-actions" },
            button("btn-reload", "再読込", "M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7"),
            button("btn-logout", "ログアウト", "M10 4H5v16h5m4-12 4 4-4 4m4-4H9")))));
    document.body.prepend(layout);
    layout.querySelector(".main-column").append(main);
    main.prepend(
      h("section", { class: "intro" },
        h("div", {}, h("p", { class: "eyebrow" }, EVENT_NAME), h("h1", {}, page.file === "index.html" ? "利用状況サマリー" : page.label),
          h("p", { class: "intro-hint" }, "数字・グラフ・表の行を押すと、内訳や一覧が開きます。")),
        h("p", { class: "period", id: "period" })),
      h("p", { class: "load-message is-loading", id: "load-message" }, "データを読み込んでいます…"));
    main.append(h("footer", { class: "page-footer", id: "page-footer" }));
    // スマートフォン幅では、横に並ぶメニューの中で今のページが見えるようにする
    const active = nav.querySelector(".active");
    if (nav.scrollWidth > nav.clientWidth) nav.scrollLeft = active.offsetLeft - 16;
  }

  function setState(state, message) {
    const status = document.getElementById("data-status");
    const box = document.getElementById("load-message");
    status.classList.toggle("is-ready", state === "ready");
    status.classList.toggle("is-error", state === "error");
    document.getElementById("status-text").textContent =
      state === "loading" ? "読み込み中…" : state === "error" ? "取得できませんでした" : message;
    document.getElementById("btn-reload").disabled = state === "loading";
    document.body.classList.toggle("is-pending", state === "error" || (state === "loading" && document.body.classList.contains("is-pending")));
    box.hidden = state === "ready";
    box.classList.toggle("is-loading", state === "loading");
    box.textContent = state === "loading" ? "データを読み込んでいます…" : message || "";
  }

  /** 各ページの入口。保存済みのパスワードで API を呼び、render に表の読み出し関数を渡す。 */
  function start(render) {
    const run = () => {
      const pw = store.get(PW_KEY);
      if (!pw) { goLogin(); return; }
      setState("loading");
      callApi(pw).then((res) => {
        if (!res || !res.ok) {
          if (res && (res.error === "AUTH" || res.error === "LOCKED")) { goLogin(res.message); return; }
          throw new Error((res && res.message) || "不明なエラー");
        }
        const t = tableReader(res);
        const meta = Object.fromEntries(t("meta").map((r) => [r.key, r.value]));
        window.Dashboard.meta = meta;   // 日別のグラフを、みんまちDROPの開始日で分けるために使う（charts.js の columns）
        const md = (d) => Number(d.slice(5, 7)) + "/" + Number(d.slice(8, 10));
        document.getElementById("period").textContent = "対象期間 " + meta.start.slice(0, 4) + "/" + md(meta.start) + "〜" + md(meta.end) + (meta.start_map < meta.start ? "（埋め込みMAPは" + md(meta.start_map) + "から）" : "");
        document.getElementById("page-footer").textContent = "元データの取得 " + meta.data_at + "、集計 " + meta.built_at;
        render(t, meta);
        setState("ready", "元データ " + String(meta.data_at).slice(0, 10).replace(/-/g, "/") + " 時点");
      }).catch((err) => {
        setState("error", "データを読み込めませんでした。再読込しても直らないときは、管理者に次の内容を伝えてください：" + ((err && err.message) || err));
      });
    };
    document.getElementById("btn-reload").addEventListener("click", run);
    document.getElementById("btn-logout").addEventListener("click", () => goLogin());
    run();
  }

  // ---- ログイン画面 ----

  function startLogin() {
    const form = document.getElementById("login-form");
    const input = document.getElementById("password");
    const message = document.getElementById("login-message");
    const button = document.getElementById("login-button");
    form.prepend(brand("div"));
    if (config.version) form.parentNode.append(h("span", { class: "app-version", title: "画面のバージョン" }, config.version));
    if (store.get(PW_KEY)) { location.replace(nextPage()); return; }
    message.textContent = flash.take();
    input.focus();
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const pw = input.value;
      if (!pw) return;
      message.textContent = "";
      button.disabled = true;
      button.textContent = "確認中…";
      callApi(pw).then((res) => {
        if (res && res.ok) {
          store.set(PW_KEY, pw);
          location.replace(nextPage());
          return;
        }
        message.textContent = (res && res.message) || "ログインできませんでした";
        input.value = "";
        input.focus();
      }).catch((err) => {
        message.textContent = "通信に失敗しました。" + ((err && err.message) || err);
      }).finally(() => {
        button.disabled = false;
        button.textContent = "ログイン";
      });
    });
  }

  window.Dashboard = { config, h, start };

  if (fileName() === "login.html") startLogin();
  else if (!store.get(PW_KEY)) goLogin();
  else buildShell();
})();
