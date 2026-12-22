"""ダッシュボード表示用の小さい集計CSV（dash_*.csv）を作る。

使い方（Python 3.12。追加のインストールは不要）：
    py -3.12 tools/build_data.py <元データのフォルダー> <出力フォルダー>

- 元データ：mart_ga / mart_user / mart_drop / mart_inspiration / mart_stamp の各CSV、
  対面参加者リスト（イベント参加user_id.txt）、データ連携Excel。
- 出力した dash_*.csv を Drive のフォルダーに置くと、GAS がそのまま画面に返す。
- 出力には user_id・account_id・端末ID・メールアドレスを入れない（最後に検査し、あれば止める）。
- アカウント名は、投稿一覧（dash_posts.csv）の投稿者名にだけ使う。
- このリポジトリは公開されるので、集計結果の数字や元データをこのファイルに書かない。

表を増やすとき：build() の中で write("名前", 見出し, 行) を1つ足す。GAS の変更は不要。
"""
import csv
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from bisect import bisect_left
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path
from statistics import mean, median
from urllib.parse import urlsplit

EVENT = "ikefes-2026"
START, END = date(2026, 10, 19), date(2026, 10, 31)
MAIN_DAYS = {"2026-10-24", "2026-10-25"}   # イケフェスの開催日（土日）
SPOT_PREFIX = "EV0101"                      # 今年のイケフェスのスポット
QR_ID = "ikefes_y26c13s22"                  # 現地案内用QRの utm_id
QR_TEST_DAY = "2026-10-21"                  # 開催前にQRのURLが開かれた日
DAYS = [(START + timedelta(n)).isoformat() for n in range((END - START).days + 1)]
BIT = {d: 1 << i for i, d in enumerate(DAYS)}
FUNCS = ["スポット閲覧", "埋め込みMAP利用", "MAP利用", "DROPS閲覧", "TOP", "遊び方", "投稿画面",
         "ログイン・会員登録", "マイページ", "ドロップレンズ", "特典応募の案内", "イケフェスのその他案内", "その他"]
DEVICE = {"mobile": "スマホ", "desktop": "PC", "tablet": "タブレット"}


# ---- 読み込み ----

def read_csv(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def read_xlsx(path, wanted):
    """xlsx から、シートごとに指定した列（A, E など）だけを {行番号: {列: 値}} で読む。"""
    ns = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    rid = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
    out = {}
    with zipfile.ZipFile(path) as z:
        shared = []
        for _, el in ET.iterparse(z.open("xl/sharedStrings.xml")):
            if el.tag == ns + "si":
                # ふりがな（rPh）は除く
                shared.append("".join(t.text or "" for c in el if c.tag != ns + "rPh" for t in c.iter(ns + "t")))
                el.clear()
        rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
        for s in ET.fromstring(z.read("xl/workbook.xml")).iter(ns + "sheet"):
            cols = wanted.get(s.get("name"))
            if not cols:
                continue
            target = rels[s.get(rid)].lstrip("/")
            rows = defaultdict(dict)
            for _, el in ET.iterparse(z.open(target if target.startswith("xl/") else "xl/" + target)):
                if el.tag == ns + "c":
                    col, row = re.match(r"([A-Z]+)(\d+)", el.get("r")).groups()
                    v = el.find(ns + "v")
                    if col in cols and v is not None and v.text:
                        rows[int(row)][col] = shared[int(v.text)] if el.get("t") == "s" else v.text
                elif el.tag == ns + "row":
                    el.clear()
            out[s.get("name")] = rows
    return out


def is_true(v):
    return (v or "").strip().lower() == "true"


def to_time(v):
    v = v.strip().replace("T", " ")
    d, _, t = v.partition(" ")
    h, m, s = (t or "0:0:0").split(":")
    return datetime.fromisoformat(f"{d} {int(h):02d}:{m}:{s[:2]}")


# ---- 分類 ----

def func_of(path, query):
    """1回の閲覧を、必ず1つの分類に入れる。"""
    if path == "/collab/":
        return "TOP"
    if path.startswith("/collab/event/"):
        return "スポット閲覧"
    if path.startswith("/collab/map/"):
        return "MAP利用"
    if path.startswith("/collab/upload/map/ikefes-2026/"):
        return "埋め込みMAP利用"
    if path.startswith("/collab/drops/"):
        return "DROPS閲覧"
    if path.startswith("/collab/story/detail/") and "mood=ikefes-2026" in query:
        return "遊び方" if "page=event" in query else "特典応募の案内" if "page=prize" in query else "イケフェスのその他案内"
    if path.startswith("/collab/post/"):
        return "投稿画面"
    if path.startswith(("/collab/login/", "/collab/register/")):
        return "ログイン・会員登録"
    if path.startswith(("/collab/mypage/", "/collab/account/")):
        return "マイページ"
    if path.startswith("/collab/droplens/"):
        return "ドロップレンズ"
    return "その他"


SOURCE_NAMES = {"google": "Google", "yahoo": "Yahoo!", "bing": "Bing", "ikenchiku.jp": "イケフェス公式サイト（ikenchiku.jp）",
                "facebook.com": "Facebook", "m.facebook.com": "Facebook", "l.facebook.com": "Facebook", "lm.facebook.com": "Facebook",
                "instagram": "Instagram", "l.instagram.com": "Instagram", "twitter": "X", "t.co": "X", "threads": "Threads", "l.threads.com": "Threads"}
SNS = {"Facebook", "Instagram", "X", "Threads"}


def inflow_of(r):
    """（流入の種類, 流入元）。流入元の記録がない行は None。"""
    desc, source, medium = r["source_description"].strip(), r["source"].strip(), r["medium"].strip()
    if desc:
        return "告知・掲示物（計測用URL）", desc
    if not source or source == "(direct)":
        return None
    name = SOURCE_NAMES.get(source, source)
    if medium == "organic":
        return "検索", name
    if medium == "social" or name in SNS:
        return "SNS", name
    return "他サイトのリンク", name


def spot_name(names, fallback, eid):
    return names.get(eid) or fallback.get(eid) or "（名称不明）"


# ---- 集計 ----

def build(src, out):
    ga_all = read_csv(src / "mart_ga.csv")
    users, drops, likes, stamps = (read_csv(src / f"mart_{n}.csv") for n in ("user", "drop", "inspiration", "stamp"))
    listed = set((src / "イベント参加user_id.txt").read_text(encoding="utf-8-sig").split())
    book = read_xlsx(next(src.glob("*データ連携.xlsx")), {"イベント一覧": {"A", "E"}, "公式認定ユーザー": {"A"}})
    official = {r["A"] for n, r in book["公式認定ユーザー"].items() if n >= 6 and r.get("A")}
    names = {r["A"]: re.sub(r"\s+", " ", r["E"]).strip() for n, r in book["イベント一覧"].items()
             if n >= 6 and r.get("A") and r.get("E")}
    op_acc = {u["account_id"] for u in users if is_true(u["is_operation_member"])}

    written = {}

    def write(name, header, rows):
        rows = [list(r) for r in rows]
        with open(out / f"dash_{name}.csv", "w", encoding="utf-8", newline="") as f:
            w = csv.writer(f)
            w.writerow(header)
            w.writerows(rows)
        written[name] = len(rows)

    # --- ページ閲覧の下ごしらえ ---
    for r in ga_all:
        u = urlsplit(r["page_location"])
        r["path"], r["query"] = u.path, u.query.replace("&amp;", "&")
        r["t"], r["op"] = to_time(r["event_date_time_jp"]), is_true(r["is_operation_member"])
    ga_all.sort(key=lambda r: r["t"])
    ga = [r for r in ga_all if r["path"].startswith("/collab/") and r["event_date_jp"] in BIT]
    page_names = defaultdict(Counter)
    for r in ga_all:
        eid = r["event_id_extracted_from_page_location"]
        n = re.split(r"\s[|｜]\s", r["page_location_display_page_name"])[0].strip()
        if eid and n:
            page_names[eid][n] += 1
    fallback = {e: c.most_common(1)[0][0] for e, c in page_names.items()}
    for r in ga:
        r["func"] = func_of(r["path"], r["query"])
        eid = r["event_id_extracted_from_page_location"]
        r["eid"] = eid if eid.startswith(SPOT_PREFIX) else ""
        r["any_spot"] = eid if r["func"] in ("スポット閲覧", "埋め込みMAP利用") else ""
    pub = [r for r in ga if not r["op"]]   # 運営を除いた閲覧。利用者数は端末（user_pseudo_id）で数える

    # --- 期間で絞り込める利用者数：「どの日に来たか」の組み合わせごとの端末数 ---
    # mask は日ごとのビット（1日目=1、2日目=2、3日目=4…）。画面側で期間と重なる mask の端末数を足す
    masks = defaultdict(lambda: defaultdict(int))
    pv = Counter()

    def seen(dim, key, r):
        masks[(dim, key)][r["user_pseudo_id"]] |= BIT[r["event_date_jp"]]

    has_source = set()
    for r in pub:
        day = r["event_date_jp"]
        spot = spot_name(names, fallback, r["eid"]) if r["eid"] else ""
        for dim, key in (("all", "all"), ("func", r["func"]), ("device", DEVICE.get(r["category"], "その他"))):
            seen(dim, key, r)
            pv[(dim, key, day)] += 1
        if spot:
            seen("spot", spot, r)
            pv[("spot_map" if r["func"] == "埋め込みMAP利用" else "spot_page", spot, day)] += 1
        flow = inflow_of(r)
        if flow:
            has_source.add(r["user_pseudo_id"])
            seen("inflow_group", flow[0], r)
            seen("inflow", flow[0] + "｜" + flow[1], r)
    for r in pub:
        if r["user_pseudo_id"] not in has_source:
            seen("inflow_group", "記録なし（直接アクセスなど）", r)
    # users：1行＝1項目。days は「mask:端末数」を空白でつないだもの
    write("users", ["dim", "key", "days"],
          [(dim, key, " ".join(f"{m}:{n}" for m, n in sorted(Counter(devices.values()).items()))) for (dim, key), devices in masks.items()])
    # pv：1行＝1項目。日付の列に、その日の閲覧数
    write("pv", ["dim", "key", *DAYS], [(dim, key, *(pv[(dim, key, d)] for d in DAYS)) for dim, key in dict.fromkeys(k[:2] for k in pv)])

    # --- 日別の件数（利用者以外） ---
    day_of = lambda v: v[:10]
    this_year = {d["artwork_id"] for d in drops}
    likes_pub = [x for x in likes if x["inspiration_account_id"] not in op_acc and not is_true(x["inspiration_account_is_operation_member"])]
    likes_now = [x for x in likes_pub if x["artwork_id"] in this_year]
    drops_pub = [x for x in drops if x["account_id"] not in op_acc and not is_true(x["is_operation_member"])]
    stamps_pub = [x for x in stamps if x["action_account_id"] not in op_acc and not is_true(x["action_account_is_operation_member"])]
    joined = [u for u in users if u["inflow_event_id"] == EVENT and day_of(u["created_at"]) in BIT and u["account_id"] not in op_acc]

    def daily(rows_, at, acc):
        n, who = Counter(), defaultdict(set)
        for x in rows_:
            n[day_of(x[at])] += 1
            who[day_of(x[at])].add(x[acc])
        return n, who

    post_n, post_w = daily(drops_pub, "post_dated_at", "account_id")
    stamp_n, stamp_w = daily(stamps_pub, "action_occurred_at", "action_account_id")
    like_n, _ = daily(likes_now, "inspiration_occurred_at", "inspiration_account_id")
    join_n, _ = daily(joined, "created_at", "account_id")
    write("daily", ["date", "signup", "posts", "posters", "stamps", "stampers", "likes"],
          [(d, join_n[d], post_n[d], len(post_w[d]), stamp_n[d], len(stamp_w[d]), like_n[d]) for d in DAYS])

    # --- 会員登録（属性） ---
    def age(v):
        m = re.match(r"(\d+)代", v or "")
        return v if m and 10 <= int(m[1]) < 100 else "未回答・不明"   # 0代・100代以上は初期値のままとみられる

    kind_acc = lambda a: "運営" if a in op_acc else "出展者など" if a in official else "一般"
    write("signup", ["date", "gender", "age", "kind", "count"],
          [(*k, n) for k, n in sorted(Counter((day_of(u["created_at"]), u["gender"] or "無回答", age(u["age_group"]), kind_acc(u["account_id"]))
                                              for u in joined).items())])

    # --- 投稿（IDは出さない。非公開（open_range が 1 以外）の投稿は、件数にだけ含める） ---
    post_pv = Counter(r["artwork_id_extracted_from_page_location"] for r in ga_all if not r["op"])
    like_by = Counter(x["artwork_id"] for x in likes_now)
    visible = sorted((d for d in drops_pub if d["open_range"] == "1" and not is_true(d["artwork_is_deleted"])), key=lambda d: d["post_dated_at"])
    # text は DROP_Viewer と同じくフレーズ（word1〜5）ごとに分け、タブでつなぐ
    phrases = lambda d: [w for w in (" ".join(d[f"word{i}"].split()) for i in range(1, 6)) if w] or [" ".join(d["sentence"].split())]
    write("posts", ["no", "at", "account", "kind", "spot", "text", "image", "thumb", "lat", "lng", "likes", "pv"],
          [(i, d["post_dated_at"][:16].replace("T", " "), d["account_name"].strip(), kind_acc(d["account_id"]),
            spot_name(names, fallback, d["event_id"]) if d["event_id"] else "", "\t".join(phrases(d)),
            d["image_file_path"], d["image_file_path_thumbnail"], d["latitude"], d["longitude"],
            like_by[d["artwork_id"]], post_pv[d["artwork_id"]]) for i, d in enumerate(visible, 1)])

    # --- スタンプ（スポット別） ---
    st_n, st_w = Counter(), defaultdict(set)
    for x in stamps_pub:
        n = spot_name(names, {x["event_id"]: x["event_name"]}, x["event_id"])
        st_n[n] += 1
        st_w[n].add(x["action_account_id"])
    write("stamps", ["spot", "stamps", "stampers"], [(k, n, len(st_w[k])) for k, n in st_n.most_common()])
    write("stamp_per_user", ["stamps", "accounts"],
          sorted(Counter(Counter(x["action_account_id"] for x in stamps_pub).values()).items()))

    # --- user_id 単位の集計（対面参加者の比較、画面ごとの人数） ---
    add_uid(ga, ga_all)
    acc_count = defaultdict(Counter)
    for r in ga:
        if r["account_id"]:
            acc_count[r["uid"]][r["account_id"]] += 1
    u2a = {u: c.most_common(1)[0][0] for u, c in acc_count.items()}
    op_uid = {r["uid"] for r in ga if r["op"]} | {r["user_id"] for r in ga_all if r["op"] and r["user_id"]}

    def kind_uid(u):
        return "運営" if u in op_uid else kind_acc(u2a.get(u))

    by = defaultdict(list)
    for r in ga:
        by[r["uid"]].append(r)
    people = {}
    for u, rs in by.items():
        fc = Counter(r["func"] for r in rs)
        people[u] = {"pv": len(rs), "days": len({r["event_date_jp"] for r in rs}), "func": fc,
                     "sessions": len({r["ga_session_id"] for r in rs}), "spots": len({r["any_spot"] for r in rs} - {""}),
                     "dev": {r["category"] for r in rs}, "kind": kind_uid(u), "acc": u2a.get(u), "map_only": u.startswith("MAP_"),
                     "main": any(r["event_date_jp"] in MAIN_DAYS and r["category"] == "mobile" and r["collab_event_name"] == EVENT for r in rs)}
    test_qr = {r["uid"] for r in ga if QR_ID in r["page_location"] and r["event_date_jp"] == QR_TEST_DAY}
    stamp_acc = {x["action_account_id"] for x in stamps_pub}
    pc_only = {u for u in listed if u in people and people[u]["dev"] == {"desktop"}}
    phone = {u for u in listed if u in people} - pc_only - test_qr
    general = {u for u, p in people.items() if p["kind"] == "一般"}
    known = {u for u in general if not people[u]["map_only"]}
    others = {u for u in known - listed if people[u]["main"]}
    groups = [phone, others, {u for u in general - listed if people[u]["main"]}, {u for u in known if people[u]["acc"] in stamp_acc}]

    share = lambda test: lambda g: sum(map(test, g)) / len(g)
    metrics = [("人数", "int", len), ("PVの中央値", "num", lambda g: median(p["pv"] for p in g)),
               ("PVの平均", "num", lambda g: mean(p["pv"] for p in g)),
               ("訪問回数の平均", "num", lambda g: mean(p["sessions"] for p in g)),
               ("見たスポット数の平均", "num", lambda g: mean(p["spots"] for p in g)),
               ("1ページだけで終わった人", "pct", share(lambda p: p["pv"] == 1)),
               ("2日以上利用した人", "pct", share(lambda p: p["days"] >= 2)),
               ("ログインした人", "pct", share(lambda p: bool(p["acc"])))]
    metrics += [(f + "をした人" if f.endswith("閲覧") else f.replace("利用", "") + "を使った人" if f.endswith("利用") else f + "を見た人",
                 "pct", share(lambda p, f=f: p["func"][f] > 0))
                for f in ("スポット閲覧", "埋め込みMAP利用", "MAP利用", "DROPS閲覧", "TOP", "遊び方")]
    data = [[people[u] for u in g] for g in groups]
    write("compare", ["label", "format", "phone", "others", "others_with_map", "stampers"],
          [(label, fmt, *(round(f(g), 4) for g in data)) for label, fmt, f in metrics])
    write("listed", ["label", "count"], [("スマホで閲覧", len(phone)), ("10/21にアクセス", len((listed & test_qr) - pc_only)), ("PCだけで1ページ閲覧", len(pc_only))])

    step_of = defaultdict(set)
    for r in ga:
        if r["uid"] in known:
            title = r["page_location_display_page_name"].split(" | ")[0]
            step_of[("signup", title)].add(r["uid"])
            m = re.search(r"STEP(\d)", r["page_location_display_page_name"])
            if m and r["func"] == "投稿画面":
                step_of[("post", m[1])].add(r["uid"])
    write("funnel", ["funnel", "label", "users"],
          [("signup", label, len(step_of[("signup", t)])) for t, label in
           (("新規会員登録", "登録ページ"), ("新規会員登録：認証コード入力", "認証コードの入力"), ("新規会員登録：完了", "登録完了"))]
          + [("post", label, len(step_of[("post", s)])) for s, label in
             (("1", "写真選択"), ("2", "文字入力"), ("3", "詳細入力"), ("4", "投稿完了"))])

    # --- そのほか ---
    total = {"start": DAYS[0], "end": DAYS[-1], "event_days": "|".join(sorted(MAIN_DAYS)),
             "data_at": datetime.fromtimestamp((src / "mart_ga.csv").stat().st_mtime).strftime("%Y-%m-%d %H:%M"),
             "built_at": datetime.now().strftime("%Y-%m-%d %H:%M"),
             "signup": len(joined), "posts": len(drops_pub), "posters": len({d["account_id"] for d in drops_pub}),
             "posts_hidden": len(drops_pub) - len(visible), "stamps": len(stamps_pub), "stampers": len(stamp_acc),
             "likes": len(likes_now), "likes_past": len(likes_pub) - len(likes_now)}
    write("meta", ["key", "value"], total.items())

    # --- 検算用（画面には出さない） ---
    check = {"mart_ga 全PV": len(ga_all), "/collab/ PV（運営を含む）": len(ga), "/collab/ PV（運営を除く）": len(pub),
             "スポットPV（運営を含む）": sum(1 for r in ga if r["eid"]), "利用者（端末）": len(masks[("all", "all")]),
             "対面参加者以外の一般（user_id）": len(known - listed), "対面参加者リスト": len(listed & set(people)),
             "スポットPV（運営を除く）": sum(1 for r in pub if r["eid"]),
             "投稿の閲覧PV（運営を除く）": sum(1 for r in ga_all if not r["op"] and r["artwork_id_extracted_from_page_location"] in this_year),
             "埋め込みMAPを使った一般": sum(1 for u in general if people[u]["func"]["埋め込みMAP利用"]),
             "　うち埋め込みMAPだけ": sum(1 for u in general if people[u]["func"]["埋め込みMAP利用"] == people[u]["pv"]),
             "　うちMAPも使った人": sum(1 for u in general if people[u]["func"]["埋め込みMAP利用"] and people[u]["func"]["MAP利用"]),
             "埋め込みMAPだけの一般（端末）": len(general - known), "投稿の閲覧PV（運営を含む）":
             sum(1 for r in ga_all if r["artwork_id_extracted_from_page_location"] in this_year),
             **{f: n for f, n in Counter(r["func"] for r in ga).items()}}
    verify(out, users, ga_all)
    return written, check, total


def add_uid(ga, ga_all):
    """埋め込みMAPの閲覧には user_id がない。同じ端末の /collab/ の記録のうち、時刻が最も近いものから補う。"""
    by_session, by_device = defaultdict(list), defaultdict(list)
    for r in ga:   # ga は時刻順
        if r["user_id"]:
            by_session[(r["user_pseudo_id"], r["ga_session_id"])].append((r["t"], r["user_id"]))
            by_device[r["user_pseudo_id"]].append((r["t"], r["user_id"]))
    for r in ga:
        near = by_session.get((r["user_pseudo_id"], r["ga_session_id"])) or by_device.get(r["user_pseudo_id"])
        if r["user_id"]:
            r["uid"] = r["user_id"]
        elif near:
            i = bisect_left(near, r["t"], key=lambda x: x[0])
            r["uid"] = min(near[max(0, i - 1):i + 1], key=lambda x: abs(x[0] - r["t"]))[1]
        else:
            r["uid"] = "MAP_" + r["user_pseudo_id"]


def verify(out, users, ga_all):
    """IDやメールアドレスが出力に混ざっていないか調べる。"""
    secret = {u["account_id"] for u in users} | {r["user_id"] for r in ga_all} | {r["user_pseudo_id"] for r in ga_all}
    secret.discard("")
    for p in out.glob("dash_*.csv"):
        with open(p, encoding="utf-8", newline="") as f:
            for line in csv.reader(f):
                for cell in line:
                    if cell in secret or re.search(r"[\w.+-]+@[\w-]+\.\w", cell):
                        raise SystemExit(f"{p.name} にIDかメールアドレスが含まれています。出力を使わないでください")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    sys.stdout.reconfigure(encoding="utf-8")
    source, target = Path(sys.argv[1]), Path(sys.argv[2])
    target.mkdir(parents=True, exist_ok=True)
    tables, checks, totals = build(source, target)
    print("## 出力（行数）", *(f"dash_{k}.csv\t{v}" for k, v in tables.items()), sep="\n")
    print("## 検算用", *(f"{k}\t{v}" for k, v in {**checks, **totals}.items()), sep="\n")
