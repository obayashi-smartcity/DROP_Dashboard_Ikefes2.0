"""ダッシュボード表示用の小さい集計CSV（dash_*.csv）を作る。

使い方（Python 3.12。追加のインストールは不要）：
    py -3.12 tools/build_data.py <元データのフォルダー> <出力フォルダー> --clicks <CSV> --pins <CSV> --first-visits <CSV> --past-ga <CSV> --past-marts <フォルダー> [ほかのオプション]

元データのフォルダー：mart_ga / mart_user / mart_drop / mart_inspiration / mart_stamp の各CSV、対面参加者リスト（イベント参加user_id.txt）、データ連携Excel、アンケート分析用Excel
- --ga：mart_ga の CSV（page_view と first_visit の行が必要。省くと、元データのフォルダーの mart_ga.csv）
- --survey：アンケート分析用の Excel（省くと、元データのフォルダーから探す）
- --users：mart_user の CSV（省くと、元データのフォルダーの mart_user.csv）
- --moved：アカウントの移行先と、元のアカウントの組（new_account_id, old_account_id の CSV）。restore_accounts を参照
- --clicks：埋め込みMAPの read_more_click の CSV（リンク先を切り替える前の分も入れる）
- --pins：埋め込みMAPの pin_click（ピンを押した記録）の CSV
- --first-visits：会員が使った端末の、9/25 より前の first_visit の CSV（会員の「最初に開いたページ」だけに使う）
- --past-ga：昨年の建物ホストの投稿の、昨年の閲覧の CSV
- --past-marts：昨年の投稿も入った mart_drop.csv と mart_inspiration.csv のフォルダー

- 出力した dash_*.csv を Drive のフォルダーに置くと、GAS がそのまま画面に返す。
- dash_kpi.csv・dash_tableau.csv・dash_notes.csv は手書きの表で、ここでは作らない（上書きもしない）。
- list_*.csv は、画面の人数や閲覧数を Excel のフィルターで確かめるための明細。画面では読まない。
- 出力には user_id・account_id・端末ID・メールアドレスを入れない（最後に検査し、あれば止める）。
- ニックネームは、投稿の一覧（dash_posts.csv、dash_past_hosts.csv）の account 列と、会員の一覧（dash_people.csv）の name 列にだけ入れる。
  会員は連番 p で表し、ほかの表とは p でつなぐ（元のIDには戻せない）。
- このリポジトリは公開されるので、集計結果の数字や元データをこのファイルに書かない。

表を増やすとき：build() の中で write("名前", 見出し, 行) を1つ足す。GAS の変更は不要。
"""
import argparse
import csv
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from bisect import bisect_left
from collections import Counter, defaultdict
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from statistics import mean, median
from urllib.parse import parse_qs, urlsplit

EVENT = "ikefes-2026"
START, END = date(2026, 10, 19), date(2026, 10, 31)   # みんまちDROPの期間
MAP_START = date(2026, 9, 25)               # 埋め込みMAPを公開した日。埋め込みMAPは、この日から END までを数える
MAIN_DAYS = {"2026-10-24", "2026-10-25"}   # イケフェスの開催日（土日）
SPOT_PREFIX = "EV0101"                      # 今年のイケフェスのスポット
QR_ID = "ikefes_y26c13s22"                  # 現地案内用QRの utm_id
QR_TEST_DAY = "2026-10-21"                  # 開催前にQRのURLが開かれた日
DROP_DAYS = [(START + timedelta(n)).isoformat() for n in range((END - START).days + 1)]
EARLY = [(MAP_START + timedelta(n)).isoformat() for n in range((START - MAP_START).days)]   # 埋め込みMAPだけを数える日（9/25〜10/18）
DAYS = [*EARLY, *DROP_DAYS]
BIT = {d: 1 << i for i, d in enumerate([*DROP_DAYS, *EARLY])}   # 10/19 が1ビット目。9/25〜10/18 は、10/31 の後ろに続ける
MAP_SPOT, MAP_TOP = "マップ内スポット情報", "埋め込みMAPそのもの"   # 埋め込みMAPの開き方。URL に event_id があるかで分ける
MAP_FUNCS = (MAP_SPOT, MAP_TOP)
SPOT_PAGE, SPOT_LIST = "スポット閲覧", "スポット一覧"   # /collab/event/ の下のページ。閲覧はスポットの詳細ページ（URL にスポットの ID が付く）、一覧は ID の付かないページ（TOP、絞り込みの結果、注目スポット）
FUNCS = [SPOT_PAGE, SPOT_LIST, *MAP_FUNCS, "MAP画面", "DROPS閲覧", "TOP", "遊び方", "投稿画面",
         "ログイン・会員登録", "マイページ", "ドロップレンズ", "特典応募の案内", "イケフェスのその他案内", "その他"]
DEVICE = {"mobile": "スマホ", "desktop": "PC", "tablet": "タブレット"}
MOVED, NOT_MOVED = "埋め込みMAPから移動した人", "移動していない人"   # みんまちDROPの利用者を2つに分ける（期間中に一度でも移動したか）
MAP, DROP = "埋め込みMAP", "みんまちDROP"    # 同じドメインだが、別々のサイトとして数える。みんまちDROPは、埋め込みMAP以外のすべてのページ
MAP_URL = "/collab/upload/map/ikefes-2026/"
LINK_SWITCHED = datetime(2026, 10, 19, 11, 13)   # 埋め込みMAPのリンク先が、ComingSoonページからスポット詳細に変わった時刻
# 「公式認定ユーザー」に載っていないが、建物ホストとして数えるアカウントのニックネーム（完全一致。依頼による追加）
EXTRA_HOSTS = ("大建設計大阪ビル", "大阪府立国際会議場", "安井建築設計事務所", "グランドサロン十三")
PAST_TENANT = "ikefes_host"                  # 昨年の建物ホストの投稿
PAST_START, PAST_END = "2025-10-17", "2025-10-31"   # 昨年と比べる期間
SIGNUP_FROM = {EVENT: "イケフェス", "nakanoshima": "中之島版"}   # 登録したイベント（inflow_event_id）の表示名
DIRECT = "直接追加"                          # 会員登録の手続きを通さず、データベースに直接追加した建物ホスト。登録日はないが、期間中の登録に数える
# 利用者の新規・既存（その端末を初めて使った時期）
NEW, NEW_EARLY, OLD, UNKNOWN = "新規（10/19以降）", "新規（9/25〜10/18）", "既存（9/24以前）", "判定できず"
# 端末の使い始め方（その端末の first_visit で決める）
START_MAP, START_MAP_EARLY = "最初に埋め込みMAPを開いた（10/19以降）", "最初に埋め込みMAPを開いた（9/25〜10/18）"
START_DROP, START_TWICE = "最初にみんまちDROPを開いた", "埋め込みMAPから別のタブで開いた（重複）"
START_LOCATION, START_OTHER = "位置情報設定ページから記録が始まった", "最初にほかのイベントのページを開いた"
START_BEFORE, START_NONE = "9/24以前から利用", "初回の記録がない"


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
        has_shared = "xl/sharedStrings.xml" in z.namelist()   # 文字をセルに直接持つ形式（inlineStr）にはない
        for _, el in ET.iterparse(z.open("xl/sharedStrings.xml")) if has_shared else ():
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
                    v, inline = el.find(ns + "v"), el.find(ns + "is")
                    if col in cols and inline is not None:
                        rows[int(row)][col] = "".join(t.text or "" for t in inline.iter(ns + "t"))
                    elif col in cols and v is not None and v.text:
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
        return SPOT_PAGE if re.match(r"/collab/event/EV\d", path) else SPOT_LIST
    if path.startswith("/collab/map/"):
        return "MAP画面"
    if path.startswith(MAP_URL):
        return MAP_SPOT if re.search(r"\bevent_id=EV\d", query, re.I) else MAP_TOP   # スポットの ID の形でない event_id（URL の誤り）は、指定なしと同じに扱う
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


NOT_MAP = "埋め込みMAP以外"
YODOYABASHI_QUESTION = "日本生命淀屋橋ビル"   # 特典応募時の「案内や体験に参加しましたか」
DUPLICATE = "集計対象外（重複）"   # 同じ人が別タブで2回目の新規として数えられた分（dbt の流入分類ルール）


def landing_of(r, spot):
    """最初に開いたページ（着地先）の区分と名前。r は first_visit の行。

    投稿の詳細やマイページは、ページ名に投稿の文章が入る（非公開の投稿もありうる）ので、ページの種類だけにする。
    """
    u = urlsplit(r["page_location"])
    query = u.query.replace("&amp;", "&")
    func = func_of(u.path, query)
    eid = r["event_id_extracted_from_page_location"] or (parse_qs(query).get("event_id") or [""])[0].upper()   # URL に小文字で書かれた event_id は、元の列では空になっている
    if func in MAP_FUNCS:
        return (MAP_SPOT, f"埋め込みMAP：{spot(eid)}") if func == MAP_SPOT else (MAP_TOP, MAP_TOP)
    if func == SPOT_PAGE and eid:
        return NOT_MAP, f"スポット詳細：{spot(eid)}"
    kind = r["page_location_display_page_name_grop"]
    if kind in ("DROPS詳細", "マイページ"):
        return NOT_MAP, kind
    return NOT_MAP, re.split(r"\s[|｜]\s", r["page_location_display_page_name"])[0].replace(f"({EVENT})", "").strip() or "その他"


def first_page_of(r, spot):
    """会員が最初に開いたページの名前。ほかのイベントのページには、どのイベントかを添える。r は first_visit の行。"""
    path = urlsplit(r["page_location"]).path
    if "/location-permissions/" in path:
        return "位置情報設定ページ"
    if r["collab_event_name"] == EVENT or path.startswith(MAP_URL):
        return landing_of(r, spot)[1]
    kind = r["page_location_display_page_name_grop"]
    name = kind if kind in ("DROPS詳細", "マイページ") else re.split(r"\s[|｜]\s|\(", r["page_location_display_page_name"])[0].strip() or "その他"
    return f"{name}（{'中之島版' if path.startswith('/nakanoshima/') else 'イベント共通のページ' if path == '/' else 'ほかのイベント'}）"


def short_id(v):
    """端末IDを、mart_ga の CSV と同じ10桁に丸める（BigQuery から文字列で取り出した CSV は、桁がすべて残っている）。"""
    digits = 10 - len(v.split(".")[0])
    text = format(Decimal(v).quantize(Decimal(1).scaleb(-digits), ROUND_HALF_UP), "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def referrer_of(url):
    """どのサイトから開いたか（参照元）の種類。"""
    host = urlsplit(url).netloc.lower()
    for name, pattern in (("記録なし", r"^$"), ("イケフェス公式サイト", r"(^|\.)ikenchiku\.jp$"), ("検索", r"(^|\.)(google|yahoo|bing|duckduckgo)\."),
                          ("SNS", r"(^|\.)(facebook\.com|instagram\.com|threads\.net|x\.com|twitter\.com|t\.co|line\.me)$"), (DROP, r"^drop\.machiapps\.com$")):
        if re.search(pattern, host):
            return name
    return "そのほかのサイト"


def read_survey(path):
    """アンケート分析用Excelから、設問の一覧と回答を読む。

    設問：[(アンケート, 設問番号, 設問文, 単一/複数, [選択肢])]、回答：[(account_id, アンケート, 設問番号, 答え)]（複数選択は1つずつ）
    """
    book = read_xlsx(path, {"カンマ区切り": set("ABCDEFGHIJKLMNOPQRSTUVWXYZ"), "設問マスター": set("ABCDEF")})
    items = {}
    for n, r in sorted(book["設問マスター"].items()):
        if r.get("A") in ("会員登録時", "特典応募時"):
            text = r["C"].strip().splitlines()[0].strip()   # 2行目からは補足（表によって書き方が違う）
            items.setdefault(text, (r["A"], int(r["B"]), text, r["D"], []))[4].append(" ".join(r["F"].split()))
    sheet = book["カンマ区切り"]
    col = {name.strip().splitlines()[0].strip(): c for c, name in sheet[2].items() if name.strip()}
    where = {text: col[text] for text in items}   # 設問の列がなければ KeyError で止まる
    answers = []
    for n, r in sorted(sheet.items()):
        if n <= 2 or not r.get(col["結合Account_ID"]):
            continue
        for text, (kind, q, _, _, _) in items.items():
            for a in (r.get(where[text]) or "").split(", "):
                if a.strip():
                    answers.append((r[col["結合Account_ID"]].strip(), kind, q, " ".join(a.split())))
    return list(items.values()), answers


def restore_accounts(users, moved_file, *tables):
    """アカウントの移行で新しいアカウントに移った記録を、期間中に使っていた元のアカウントに戻す（移行先のアカウントは画面に出さない）。

    対応表（new_account_id, old_account_id）は ID を含むので、このリポジトリには置かない。ID は完全に一致するものだけをつなぐ。
    """
    by_id = {u["account_id"]: u for u in users}
    pairs = [(r["new_account_id"].strip(), r["old_account_id"].strip()) for r in read_csv(moved_file)] if moved_file else []
    moved = dict(pairs)
    late = {a for a, u in by_id.items() if u["created_at"][:10] > DAYS[-1] and not is_true(u["is_operation_member"])}
    if len(moved) != len(pairs) or any(new not in by_id or old not in by_id or old in late or old in moved for new, old in pairs):
        raise SystemExit("アカウントの対応表に、同じ移行先が2回あるか、mart_user にいない、または期間のあとに登録した元のアカウントの行があります")
    for rows, col, name in tables:
        for r in rows:
            if r[col] in moved:
                r[col] = moved[r[col]]
                if name:
                    r[name] = by_id[r[col]]["account_name"]
    left = {r[col] for rows, col, _ in tables for r in rows} & late
    if left:
        raise SystemExit(f"期間のあとに登録したアカウントの記録が {len(left)}人分あります。アカウントの対応表（--moved）に足してください")


def spot_name(names, fallback, eid):
    return names.get(eid) or fallback.get(eid) or "（名称不明）"


# ---- 集計 ----

def build(src, out, ga_file, survey_file, user_file, moved_file, clicks_file, pins_file, first_file, past_ga_file, past_marts):
    ga_rows = read_csv(ga_file)
    if missing := set(DAYS) - {r["event_date_jp"] for r in ga_rows}:
        raise SystemExit(f"{ga_file.name} に、記録のない日があります：{'、'.join(sorted(missing))}。{DAYS[0]} から取り出してください")
    early = lambda r: r["event_date_jp"] in EARLY
    on_map_page = lambda r: urlsplit(r["page_location"]).path.startswith(MAP_URL)
    # 10/18 までは、埋め込みMAPの閲覧だけを数える（みんまちDROPは 10/19 から）
    ga_all = [r for r in ga_rows if r["event_name"] == "page_view" and (not early(r) or on_map_page(r))]
    # 期間中の first_visit のすべて（ほかのイベントのページから始めた人も含む）。まれに2回記録された端末があり、そのときは 10/19 以降の記録を使う（期間を「10/19以降」にした数字を、9/25 からの分を足しても変えないため）
    began = sorted((r for r in ga_rows if r["event_name"] == "first_visit" and r["event_date_jp"] in BIT and not is_true(r["is_operation_member"])),
                   key=lambda r: (early(r), to_time(r["event_date_time_jp"])))
    started = {r["user_pseudo_id"] for r in began if not early(r)}
    started_early = {r["user_pseudo_id"] for r in began} - started
    # 流入分析の対象。10/18 までの埋め込みMAPは、元データではほかのイベントの分になっているので、ページで選ぶ
    visits = [r for r in began if (on_map_page(r) if early(r) else r["collab_event_name"] == EVENT)]
    if not visits or not all(r["inflow_category"] for r in visits):
        raise SystemExit(f"{ga_file.name} に first_visit の行がないか、流入の区分が空の行があります。取り出し直してください")
    before = [r for r in read_csv(first_file) if r["event_date_jp"] < DAYS[0] and not is_true(r["is_operation_member"])]
    for r in before:
        r["user_pseudo_id"] = short_id(r["user_pseudo_id"])
    if not {r["user_pseudo_id"] for r in before} <= {r["user_pseudo_id"] for r in ga_rows}:
        raise SystemExit(f"{first_file.name} の端末が {ga_file.name} とつながりません。端末の ID の桁を確かめてください")
    users, drops, likes, stamps = map(read_csv, (user_file, *(src / f"mart_{n}.csv" for n in ("drop", "inspiration", "stamp"))))
    # ほかのイベントの記録が入ったファイルでも、このイベントの分だけを数える
    drops, likes, stamps = ([r for r in rows if r[col] == EVENT] for rows, col in (
        (drops, "post_collab_event_name"), (likes, "inspiration_collab_event_name"), (stamps, "collab_event_name")))
    restore_accounts(users, moved_file, (drops, "account_id", "account_name"), (likes, "inspiration_account_id", None), (stamps, "action_account_id", None))
    listed = set((src / "イベント参加user_id.txt").read_text(encoding="utf-8-sig").split())
    book = read_xlsx(next(src.glob("*データ連携.xlsx")), {"イベント一覧": {"A", "E", "H", "DN"}, "公式認定ユーザー": {"A"}})
    official = {r["A"] for n, r in book["公式認定ユーザー"].items() if n >= 6 and r.get("A")}
    extra = {u["account_id"]: u["account_name"].strip() for u in users if u["account_name"].strip() in EXTRA_HOSTS}
    if missing := set(EXTRA_HOSTS) - set(extra.values()):
        raise SystemExit(f"{user_file.name} に、建物ホストに加えるアカウントがありません：{'、'.join(sorted(missing))}")
    official |= extra.keys()
    names = {r["A"]: re.sub(r"\s+", " ", r["E"]).strip() for n, r in book["イベント一覧"].items()
             if n >= 6 and r.get("A") and r.get("E")}
    op_acc = {u["account_id"] for u in users if is_true(u["is_operation_member"])}

    written = {}

    def write(name, header, rows, prefix="dash_"):
        rows = [list(r) for r in rows]
        with open(out / f"{prefix}{name}.csv", "w", encoding="utf-8-sig", newline="") as f:   # BOM 付き（Excel で文字化けしない。GAS は読むときに BOM を除く）
            w = csv.writer(f)
            w.writerow(header)
            w.writerows(rows)
        written[prefix + name] = len(rows)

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
        r["any_spot"] = eid if r["func"] in (SPOT_PAGE, *MAP_FUNCS) else ""
        # スポット別に数えるときのID。埋め込みMAPの URL に小文字で書かれた event_id は、元の列では空になっているので補う
        r["spot_id"] = r["eid"] or (parse_qs(r["query"])["event_id"][0].upper() if r["func"] == MAP_SPOT and not eid else "")
        if r["func"] not in (SPOT_PAGE, MAP_SPOT):
            r["spot_id"] = ""   # スポット別に数えるのは、スポット詳細と、スポットを指定して開いた埋め込みMAPだけ（投稿一覧をスポットで絞ったページは入れない）
    pub = [r for r in ga if not r["op"]]   # 運営を除いた閲覧。利用者数は端末（user_pseudo_id）で数える

    # --- 期間で絞り込める利用者数：「どの日に来たか」の組み合わせごとの端末数 ---
    # mask は日ごとのビット（1日目=1、2日目=2、3日目=4…）。画面側で期間と重なる mask の端末数を足す
    masks = defaultdict(lambda: defaultdict(int))
    pv = Counter()

    # 流入（first_visit。1端末1回。区分は dbt で付いた値をそのまま使う）
    first = {}
    for r in visits:   # began と同じ並び
        first.setdefault(r["user_pseudo_id"], r)
    # 埋め込みMAPから別タブで開き、同じ人がもう1台の端末として記録された分。人数には入れず、閲覧数には入れる
    # 判定に使うのは、イケフェスの分とされた first_visit だけ。ほかのイベントの分（位置情報設定ページ）にも「重複」の端末があるが、同じ人かを確かめられないため、人数に入れる（依頼者の判断）
    twice = {d for d, r in first.items() if r["inflow_category"] == DUPLICATE}
    other = {}   # 流入分析の対象の first_visit がない端末の、ほかの first_visit
    for r in began:
        if r["user_pseudo_id"] not in first:
            other.setdefault(r["user_pseudo_id"], r)

    def seen(dim, key, r, with_twice=False):
        """人数に入れる。重複の端末は、合計と埋め込みMAPには入れず、みんまちDROPの人数（with_twice）には入れる。

        こうすると、どの期間でも「合計＝埋め込みMAP＋みんまちDROP−両方」になる（重複の端末は「両方」に入る）。
        """
        if with_twice or r["user_pseudo_id"] not in twice:
            masks[(dim, key)][r["user_pseudo_id"]] |= BIT[r["event_date_jp"]]

    def visitor(d):
        """その端末を初めて使った時期。新規は、10/19以降と 9/25〜10/18 に分ける。"""
        if d in started:
            return NEW
        if d in started_early:
            return NEW_EARLY
        if not first_touch.get(d):
            return UNKNOWN
        day = (datetime(1970, 1, 1) + timedelta(hours=9, microseconds=int(float(first_touch[d])))).date()
        return NEW if day >= START else NEW_EARLY if day >= MAP_START else OLD

    def start_of(d):
        """この端末の使い始め方。埋め込みMAPの利用者と、流入分析の人数の差を説明するために使う。"""
        if d in first:
            return START_TWICE if d in twice else START_DROP if landing_of(first[d], str)[0] == NOT_MAP else START_MAP_EARLY if early(first[d]) else START_MAP
        if d in other:
            path = urlsplit(other[d]["page_location"]).path
            return START_LOCATION if "/location-permissions/" in path else START_DROP if early(other[d]) and path.startswith("/collab/") else START_OTHER
        return START_BEFORE if visitor(d) == OLD else START_NONE

    first_touch = {}
    for r in pub:
        first_touch[r["user_pseudo_id"]] = first_touch.get(r["user_pseudo_id"]) or r["user_first_touch_timestamp"]
    logged_in = {r["user_pseudo_id"] for r in pub if r["account_id"]}
    moved_at = {}   # 埋め込みMAPのリンクから、みんまちDROPに移った端末と、最初に移った時刻
    for r in pub:   # pub は時刻順
        r["from_map"] = r["func"] not in MAP_FUNCS and MAP_URL in r["page_referrer"]
        if r["from_map"]:
            moved_at.setdefault(r["user_pseudo_id"], r["t"])
    starts = {d: start_of(d) for d in {r["user_pseudo_id"] for r in pub} | first.keys()}
    hours = defaultdict(lambda: [0, set()])   # 日・時・サイトごとの、閲覧数と利用者
    for r in pub:
        day, device, on_map = r["event_date_jp"], DEVICE.get(r["category"], "その他"), r["func"] in MAP_FUNCS
        site = MAP if on_map else DROP
        came_from = MOVED if r["user_pseudo_id"] in moved_at else NOT_MOVED
        spot = spot_name(names, fallback, r["spot_id"]) if r["spot_id"] else ""
        kind = visitor(r["user_pseudo_id"])
        for dim, key, with_twice in (("all", "all", False), ("device", device, False), ("visitor", kind, False),
                                     ("login", "ログインあり" if r["user_pseudo_id"] in logged_in else "ログインなし", False),
                                     ("site", site, not on_map), ("site_device", site + "|" + device, not on_map), ("site_visitor", site + "|" + kind, not on_map),
                                     ("func", r["func"], not on_map), ("func_device", r["func"] + "|" + device, not on_map),
                                     *([("spot_map" if on_map else "spot_page", spot, not on_map)] if spot else []),
                                     # 埋め込みMAPは、ピンを押しても URL が変わらない。スポット付きの URL は、公式ページの各スポットへのリンクから開いたもの
                                     *([("moved", "all", True)] if r["from_map"] else []), *([("moved_spot", spot, True)] if r["from_map"] and spot else []),
                                     # みんまちDROPの利用者を、埋め込みMAPから移動したかで分けた、すべての閲覧
                                     *([("map_start", starts[r["user_pseudo_id"]], False)] if on_map else [("from", came_from, True), ("from_func", came_from + "|" + r["func"], True)]),
                                     *([("drops_page", "投稿の詳細" if r["artwork_id_extracted_from_page_location"] else "投稿一覧", True)] if r["func"] == "DROPS閲覧" else [])):
            seen(dim, key, r, with_twice)
            pv[(dim, key, day)] += 1
        for key in ("合計", site):
            cell = hours[day, r["t"].hour, key]
            cell[0] += 1
            if key == DROP or r["user_pseudo_id"] not in twice:   # 人数の数え方は seen と同じ
                cell[1].add(r["user_pseudo_id"])
    # 日と時刻ごとの利用。users はその1時間に使った端末の数（時刻をまたいで足すと、同じ人を重ねて数える）
    write("hours", ["date", "hour", "site", "users", "pv"], [(d, hour, key, len(who), n) for (d, hour, key), (n, who) in sorted(hours.items())])
    # 今年のスポット（掲載中のもの）とエリア。エリアは、埋め込みMAPの分け方
    write("spots", ["spot", "area"], [(names[r["A"]], re.sub(r"^[Ⅰ-Ⅻ]\s*", "", r["DN"]).strip()) for n, r in sorted(book["イベント一覧"].items())
                                      if n >= 6 and r.get("A", "").startswith(SPOT_PREFIX) and r.get("H") == "④掲載内容確定" and r.get("DN")])
    # 埋め込みMAPの中でピンを押した記録。ページの閲覧ではないので、閲覧数や利用者には足さず、別の項目にする
    pins = [r for r in read_csv(pins_file) if not is_true(r["is_operation_member"]) and r["event_date_jp"] in BIT]
    if {r["event_date_jp"] for r in pins} != set(DAYS) or any(not r["click_event_id"] for r in pins):
        raise SystemExit(f"{pins_file.name} に記録のない日があるか、click_event_id が空の行があります。{DAYS[0]} から取り出し直してください")
    for r in pins:
        u = urlsplit(r["page_location"])
        r["func"], r["spot"] = func_of(u.path, u.query), spot_name(names, fallback, r["click_event_id"])   # func は、押したときの地図の開き方
        for dim, key in (("pin", "all"), ("pin", r["func"]), ("pin_spot", r["spot"]), ("pin_func_spot", r["func"] + "|" + r["spot"])):
            seen(dim, key, r)
            pv[(dim, key, r["event_date_jp"])] += 1
    # users：1行＝1項目。days は「mask:端末数」を空白でつないだもの
    write("users", ["dim", "key", "days"],
          [(dim, key, " ".join(f"{m}:{n}" for m, n in sorted(Counter(devices.values()).items()))) for (dim, key), devices in masks.items()])
    # pv：1行＝1項目。日付の列に、その日の閲覧数
    write("pv", ["dim", "key", *DAYS], [(dim, key, *(pv[(dim, key, d)] for d in DAYS)) for dim, key in dict.fromkeys(k[:2] for k in pv)])

    # --- 流入 ---
    for r in first.values():
        r["entry"], r["landing"] = landing_of(r, lambda eid: spot_name(names, fallback, eid))
        r["referrer"] = "" if r["entry"] == NOT_MAP else referrer_of(r["page_referrer"])   # 埋め込みMAPは流入の種類が1つなので、参照元も分ける
    write("inflow", ["date", "category", "source", "entry", "landing", "referrer", "users"],
          [(*k, n) for k, n in sorted(Counter(tuple(r[c] for c in ("event_date_jp", "inflow_category", "source_description", "entry", "landing", "referrer")) for r in first.values()).items())])
    write_devices(lambda name, *rest: write(name, *rest, prefix="list_"), pub, pins, first, twice, logged_in, moved_at, visitor, lambda d: starts.get(d) or start_of(d),
                  lambda r: spot_name(names, fallback, r["spot_id"]) if r["spot_id"] else "")

    # --- 埋め込みMAPの「Read more」のクリック（リンク先ごと） ---
    clicks = [r for r in read_csv(clicks_file) if not is_true(r["is_operation_member"]) and r["event_date_jp"] in BIT]
    if not any(to_time(r["event_date_time_jp"]) < LINK_SWITCHED for r in clicks):
        raise SystemExit(f"{clicks_file.name} に、リンク先を切り替える前のクリックがありません。取り出し直してください")
    groups_clicks = defaultdict(list)
    for r in clicks:
        link = "ComingSoonページ" if to_time(r["event_date_time_jp"]) < LINK_SWITCHED else "スポット詳細"
        for kind, key in (("合計", ""), ("日", r["event_date_jp"]), ("スポット", spot_name(names, fallback, r["click_event_id"]))):
            groups_clicks[link, kind, key].append(r["user_pseudo_id"])
    # kind ごとに clicks を足すと、合計の行と同じになる（users は重なるので足せない）
    write("map_clicks", ["link", "kind", "key", "clicks", "users"], [(*k, len(v), len(set(v))) for k, v in sorted(groups_clicks.items())])

    # --- 日別の件数（利用者以外） ---
    day_of = lambda v: v[:10]
    this_year = {d["artwork_id"] for d in drops}
    likes_pub = [x for x in likes if x["inspiration_account_id"] not in op_acc and not is_true(x["inspiration_account_is_operation_member"])]
    likes_now = [x for x in likes_pub if x["artwork_id"] in this_year]
    drops_pub = [x for x in drops if x["account_id"] not in op_acc and not is_true(x["is_operation_member"])]
    stamps_pub = [x for x in stamps if x["action_account_id"] not in op_acc and not is_true(x["action_account_is_operation_member"])]
    items, answers = read_survey(survey_file)
    answers = [a for a in answers if a[0] not in op_acc]
    # データベースに直接追加した建物ホスト。mart_user にいないので、投稿の記録から会員に加える（登録日・性別・年代は空）
    known = {u["account_id"] for u in users}
    direct = {d["account_id"]: d["account_name"] for d in drops_pub if d["account_id"] in official - known}
    users = [*users, *({**dict.fromkeys(users[0], ""), "account_id": a, "account_name": name} for a, name in direct.items())]
    # 期間中に登録した人。ほかのイベントから登録した人は、イケフェスを使った記録があるときに入れる
    active = {r["account_id"] for r in pub} | {d["account_id"] for d in drops_pub} | {x["action_account_id"] for x in stamps_pub} \
        | {x["inspiration_account_id"] for x in likes_now} | {a[0] for a in answers}
    joined = [u for u in users if u["account_id"] in direct or day_of(u["created_at"]) in DROP_DAYS and u["account_id"] not in op_acc and (u["inflow_event_id"] == EVENT or u["account_id"] in active)]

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
          [(d, join_n[d], post_n[d], len(post_w[d]), stamp_n[d], len(stamp_w[d]), like_n[d]) for d in DROP_DAYS])

    # --- 会員登録（属性） ---
    def age(v):
        m = re.match(r"(\d+)代", v or "")
        return v if m and 10 <= int(m[1]) < 100 else "未回答・不明"   # 0代・100代以上は初期値のままとみられる

    kind_acc = lambda a: "運営" if a in op_acc else "建物ホスト" if a in official else "一般"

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

    write_past_posts(write, past_marts, past_ga_file, [r for r in ga_all if not r["op"] and r["event_date_jp"] in DROP_DAYS], op_acc, phrases,
                     {d["artwork_id"] for d in visible if kind_acc(d["account_id"]) == "建物ホスト"}, likes_now, lambda eid: spot_name(names, fallback, eid) if eid else "")

    # --- スタンプ（スポット別） ---
    st_n, st_w = Counter(), defaultdict(set)
    for x in stamps_pub:
        n = spot_name(names, {x["event_id"]: x["event_name"]}, x["event_id"])
        st_n[n] += 1
        st_w[n].add(x["action_account_id"])
    write("stamps", ["spot", "stamps", "stampers"], [(k, n, len(st_w[k])) for k, n in st_n.most_common()])
    write("stamp_per_user", ["stamps", "accounts"],
          sorted(Counter(Counter(x["action_account_id"] for x in stamps_pub).values()).items()))

    # --- user_id 単位の集計（対面参加者の比較） ---
    ga = [r for r in ga if not early(r)]   # 対面参加者との比較は、埋め込みMAPも 10/19 以降だけ（対面のイベントがあった期間にそろえる）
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
    general_known = {u for u in general if not people[u]["map_only"]}
    others = {u for u in general_known - listed if people[u]["main"]}
    dup_uid = {u for u in people if {r["user_pseudo_id"] for r in by[u]} <= twice}   # 重複の端末だけの人
    groups = [[people[u] for u in g] for g in (listed & set(people), others - dup_uid)]   # 列名の phone は前の版の名残。中身は対面参加者リストの全員

    # 比較の明細（1行＝1人）。この表を絞り込むと、下の compare と同じ数字になる
    funcs = [f for f, _ in Counter(r["func"] for r in ga).most_common()]
    write("compare", ["番号", "グループ", "重複", "閲覧数", "訪問回数", "見たスポット数", "利用した日数", "1ページだけ", "ログイン", *funcs],
          [(i, g, "重複" if u in dup_uid else "", p["pv"], p["sessions"], p["spots"], p["days"], "はい" if p["pv"] == 1 else "", "あり" if p["acc"] else "なし", *(p["func"][f] for f in funcs))
           for i, (g, u, p) in enumerate(((g, u, people[u]) for g, us in (("対面参加者", listed & set(people)), ("それ以外の人", others)) for u in sorted(us, key=lambda u: (by[u][0]["t"], u))), 1)],
          prefix="list_")

    # format が share の行は人数（画面側で「人数」の行で割る）。num は1人あたりの値
    count = lambda test: lambda g: sum(map(test, g))
    metrics = [("", "人数", "int", len), ("1人あたり", "閲覧数（中央値）", "num", lambda g: median(p["pv"] for p in g)),
               ("1人あたり", "閲覧数（平均）", "num", lambda g: mean(p["pv"] for p in g)),
               ("1人あたり", "訪問回数（平均）", "num", lambda g: mean(p["sessions"] for p in g)),
               ("1人あたり", "見たスポット数（平均）", "num", lambda g: mean(p["spots"] for p in g)),
               ("使い方", "2日以上利用した", "share", count(lambda p: p["days"] >= 2)),
               ("使い方", "1ページだけで終わった", "share", count(lambda p: p["pv"] == 1)),
               ("使い方", "ログインした", "share", count(lambda p: bool(p["acc"])))]
    metrics += [("使った機能", label, "share", count(lambda p, fs=fs: any(p["func"][f] for f in fs)))
                for fs, label in (((SPOT_PAGE,), SPOT_PAGE), (MAP_FUNCS, "埋め込みMAP"), (("MAP画面",), "MAP画面"),
                                  (("DROPS閲覧",), "DROPS閲覧"), (("TOP",), "TOP"), (("遊び方",), "遊び方"))]
    write("compare", ["group", "label", "format", "phone", "others"],
          [(group, label, fmt, *(round(f(g), 4) for g in groups)) for group, label, fmt, f in metrics])
    write("listed", ["label", "count"], [("スマホで閲覧", len(phone)), ("10/21にアクセス", len((listed & test_qr) - pc_only)), ("PCだけで1ページ閲覧", len(pc_only))])

    # --- 会員ごとの明細（画面の数字を押したときに出す） ---
    write("survey_items", ["survey", "q", "question", "type", "options"], [(*i[:4], "\t".join(i[4])) for i in items])
    people_no = write_people(write, users, drops_pub, stamps_pub, likes_now, joined, pub, first, started, moved_at, items, answers, visible, kind_acc, age,
                             lambda eid, name="": spot_name(names, {**fallback, eid: fallback.get(eid) or name}, eid) if eid else "", [*began, *before])
    write("signup", ["date", "gender", "age", "kind", "first_site", "count"],
          [(*k, n) for k, n in sorted(Counter((day_of(u["created_at"]), u["gender"] or "無回答", age(u["age_group"]), kind_acc(u["account_id"]), people_no[u["account_id"]]["first_site"])
                                              for u in joined).items())])
    # question から後ろは、CSV を直接絞り込むための列
    text = {(i[0], i[1]): i[2] for i in items}
    write("survey", ["p", "survey", "q", "answer", "question", "kind", "when", "gender", "age", "yodoyabashi"],
          [(people_no[a]["p"], kind, q, v, text[kind, q], *(people_no[a][c] for c in ("kind", "when", "gender", "age", "yodoyabashi"))) for a, kind, q, v in answers])
    # 対面参加者リストの人。アカウントとつながらないので、名前はなく、登録・投稿・スタンプは確かめられない
    label = lambda u: "PCだけで1ページ閲覧" if u in pc_only else "10/21にアクセス" if u in test_qr else "スマホで閲覧"
    seen_listed = sorted((u for u in listed if u in people), key=lambda u: (label(u) != "スマホで閲覧", label(u), -people[u]["pv"], by[u][0]["t"]))
    write("listed_people", ["no", "group", "device", "dates", "pv", "sessions", "spots", "funcs"],
          [(i, label(u), "・".join(sorted(DEVICE.get(d, "その他") for d in people[u]["dev"])), " ".join(sorted({r["event_date_jp"] for r in by[u]})),
            people[u]["pv"], people[u]["sessions"], people[u]["spots"], pack(people[u]["func"])) for i, u in enumerate(seen_listed, 1)])
    # その人の動き（1行＝1回の閲覧）。no は listed_people と同じ番号
    write("listed_log", ["no", "at", "device", "func", "page", "source"],
          [(i, r["t"].strftime("%Y-%m-%d %H:%M:%S"), DEVICE.get(r["category"], "その他"), r["func"], landing_of(r, lambda eid: spot_name(names, fallback, eid))[1], r["source_description"].strip())
           for i, u in enumerate(seen_listed, 1) for r in sorted(by[u], key=lambda r: r["t"])])

    # --- そのほか ---
    # start はみんまちDROP、start_map は埋め込みMAPの期間の始まり
    total = {"start": DROP_DAYS[0], "start_map": DAYS[0], "end": DAYS[-1], "event_days": "|".join(sorted(MAIN_DAYS)),
             "data_at": datetime.fromtimestamp(min(p.stat().st_mtime for p in (ga_file, user_file, clicks_file, pins_file, *(src / f"mart_{n}.csv" for n in ("drop", "inspiration", "stamp"))))).strftime("%Y-%m-%d %H:%M"),   # 一番古い元データの日時
             "built_at": datetime.now().strftime("%Y-%m-%d %H:%M"),
             "signup": len(joined), "posts": len(drops_pub), "posters": len({d["account_id"] for d in drops_pub}),
             "posts_hidden": len(drops_pub) - len(visible), "stamps": len(stamps_pub), "stampers": len(stamp_acc),
             "likes": len(likes_now)}
    write("meta", ["key", "value"], total.items())

    # --- 検算用（画面には出さない） ---
    on_map = lambda p: sum(p["func"][f] for f in MAP_FUNCS)
    check = {"使った mart_ga": ga_file.name, "使った mart_user": user_file.name, "昨年の投稿へのいいね！": len(likes_pub) - len(likes_now),
             "新規（重複を除く）": sum(r["inflow_category"] != DUPLICATE for r in first.values()),
             "新規（重複）": sum(r["inflow_category"] == DUPLICATE for r in first.values()),
             "mart_ga 全PV": len(ga_all), "/collab/ PV（10/19以降、運営を含む）": len(ga), "/collab/ PV（運営を除く）": len(pub),
             "スポットPV（10/19以降、運営を含む）": sum(1 for r in ga if r["eid"]), "利用者（端末）": len(masks[("all", "all")]), "　埋め込みMAP": len(masks[("site", MAP)]), "　みんまちDROP": len(masks[("site", DROP)]),
             "　両方": len(masks[("site", MAP)]) + len(masks[("site", DROP)]) - len(masks[("all", "all")]), "埋め込みMAPから移動した人": len(masks[("moved", "all")]),
             **{f"利用者：{k}": len(masks[("visitor", k)]) for k in (NEW, NEW_EARLY, OLD, UNKNOWN)},
             **{f"10/18まで：{k}": sum(1 for m in masks[dim].values() if m & sum(BIT[d] for d in EARLY)) for k, dim in (("埋め込みMAP", ("site", MAP)), ("ピンを押した人", ("pin", "all")))},
             **{f"10/19以降：{k}": sum(1 for m in masks[dim].values() if m & sum(BIT[d] for d in DROP_DAYS)) for k, dim in (("利用者", ("all", "all")), ("埋め込みMAP", ("site", MAP)), ("ピンを押した人", ("pin", "all")))},
             **{f"クリック：{k[0]}": f"{len(v)}回 {len(set(v))}人" for k, v in sorted(groups_clicks.items()) if k[1] == "合計"},
             "ピンを押した": f"{len(pins)}回 {len(masks[('pin', 'all')])}人（重複の端末を除く）",
             "対面参加者以外の一般（user_id）": len(general_known - listed), "対面参加者リスト": len(listed & set(people)),
             "スポットPV（運営を除く）": sum(1 for r in pub if r["eid"]),
             "投稿の閲覧PV（運営を除く）": sum(1 for r in ga_all if not r["op"] and r["artwork_id_extracted_from_page_location"] in this_year),
             "埋め込みMAPを使った一般": sum(1 for u in general if on_map(people[u])),
             "　うち埋め込みMAPだけ": sum(1 for u in general if on_map(people[u]) == people[u]["pv"]),
             "　うちMAP画面も使った人": sum(1 for u in general if on_map(people[u]) and people[u]["func"]["MAP画面"]),
             "データベースに直接追加した建物ホスト": len(direct), "埋め込みMAPだけの一般（端末）": len(general - general_known), "投稿の閲覧PV（運営を含む）":
             sum(1 for r in ga_all if r["artwork_id_extracted_from_page_location"] in this_year),
             **{f: n for f, n in Counter(r["func"] for r in ga).items()}}
    verify(out, users, [*ga_rows, *clicks, *pins, *before, *read_csv(past_ga_file)])
    return written, check, total


def pack(counter):
    """{項目: 数} を「項目:数」をタブでつないだ1つの文字列にする（多い順）。"""
    return "\t".join(f"{k}:{n}" for k, n in counter.most_common())


def write_people(write, users, drops, stamps, likes, joined, pub, first, started, moved_at, items, answers, visible, kind_acc, age, spot, first_visits):
    """期間中に、ログイン・登録・投稿・スタンプ・いいね！・アンケート回答のどれかをした会員（運営を除く）の表を書く。

    people：会員の一覧。visits：日ごとの閲覧。actions：投稿・スタンプ・いいね！の1件ずつ。{account_id: people の1行} を返す。
    """
    by_acc = {u["account_id"]: u for u in users}
    new = {u["account_id"] for u in joined}
    devices, views = defaultdict(Counter), defaultdict(lambda: defaultdict(Counter))
    for r in pub:
        if r["account_id"]:
            devices[r["account_id"]][r["user_pseudo_id"]] += 1
            views[r["account_id"]][r["event_date_jp"]][r["func"]] += 1
    post_name = {d["account_id"]: d["account_name"].strip() for d in drops}   # mart_user にいない人の名前
    acts = [("投稿", d["account_id"], d["post_dated_at"], spot(d["event_id"]), d["artwork_id"]) for d in drops]
    acts += [("スタンプ", x["action_account_id"], x["action_occurred_at"], spot(x["event_id"], x["event_name"]), "") for x in stamps]
    acts += [("いいね！", x["inspiration_account_id"], x["inspiration_occurred_at"], "", x["artwork_id"]) for x in likes]
    first_act = {}
    for _, a, at, *_ in acts:
        first_act[a] = min(at[:10], first_act.get(a, "9"))

    def when(a):
        """新規＝期間中に登録（登録者の数と同じ）。既存＝期間の前に登録。"""
        at = by_acc.get(a, {}).get("created_at", "")[:10]
        if a not in new and not "" < at < DROP_DAYS[0]:
            raise SystemExit("mart_user にいないか、期間のあとに登録した会員の記録があります。アカウントの対応表と、公式認定ユーザーを確かめてください")
        return "新規" if a in new else "既存"

    def visit(a):
        """この人の端末の、最初の流入（期間中に初めて来た人だけにある）。"""
        rows = [first[d] for d in devices.get(a, ()) if d in first and first[d]["inflow_category"] != DUPLICATE]
        r = min(rows, key=lambda r: to_time(r["event_date_time_jp"]), default=None)
        return (r["inflow_category"], r["source_description"], r["entry"]) if r else ("", "", "")

    began = defaultdict(list)   # 端末ごとの first_visit のすべて（9/24 以前と、ほかのイベントの分も含む）
    for r in first_visits:
        began[r["user_pseudo_id"]].append(r)
    first_drop = {}   # 端末ごとの、期間中にみんまちDROPで最初に開いたページ
    for r in pub:   # pub は時刻順
        if r["func"] not in MAP_FUNCS:
            first_drop.setdefault(r["user_pseudo_id"], r)

    def landing(a):
        """この人が最初に開いたページと時刻、みんまちDROPで最初に開いたページと時刻。

        最初に開いたページは、流入分析に入る first_visit（visit と同じもの）を使い、なければ、ほかの first_visit（重複より、重複でないものを先に）の最も早いもの。
        """
        mine = devices.get(a, ())
        if not mine:
            return ("ログイン記録なし", "", "ログイン記録なし", "")
        at = lambda r: to_time(r["event_date_time_jp"])
        counted = [first[d] for d in mine if d in first and first[d]["inflow_category"] != DUPLICATE]
        every = [r for d in mine for r in began[d]]
        r = min(counted or [r for r in every if r["inflow_category"] != DUPLICATE] or every, key=at, default=None)
        s = min((first_drop[d] for d in mine if d in first_drop), key=at, default=None)
        return (*((first_page_of(r, spot), at(r).strftime("%Y-%m-%d %H:%M")) if r else ("初回の記録なし", "")), *((landing_of(s, spot)[1], at(s).strftime("%Y-%m-%d %H:%M")) if s else ("記録なし", "")))

    def first_site(a):
        """初回の着地先（この人がログインした端末の first_visit で、最初に開いたページのサイト）。端末が複数あるときは、期間中の最も早いもの。"""
        mine = devices.get(a, ())
        if not mine:
            return "ログイン記録なし"
        if visit(a)[0]:
            return MAP if visit(a)[2] in MAP_FUNCS else DROP
        if any(d in first for d in mine):
            return MAP   # 重複の端末。GA の着地先はみんまちDROPだが、埋め込みMAPから別のタブで開いたもの
        # ほかのイベント（中之島版など）のページから始めた人は、みんまちDROPに入れる
        return DROP if any(d in started for d in mine) else "既存ユーザー（期間前から利用）"

    def moved(a):
        """埋め込みMAPから、みんまちDROPに移動したか（この人がログインした端末の記録）。新規の会員は、登録の前か後かも分ける。"""
        times = [moved_at[d] for d in devices.get(a, ()) if d in moved_at]
        if not times:
            return ("なし", "") if a in devices else ("記録なし", "")
        return "あり", "" if a not in new else "登録の前" if min(times) < to_time(by_acc[a]["created_at"]) else "登録の後"

    order = lambda a: (by_acc.get(a, {}).get("created_at") or "9", first_act.get(a, "9"), a)
    everyone = sorted({*devices, *new, *(x[1] for x in acts), *(x[0] for x in answers)}, key=order)
    no = {a: i for i, a in enumerate(everyone, 1)}
    name = {a: " ".join((by_acc.get(a, {}).get("account_name") or post_name.get(a) or "").split()) or "（名前なし）" for a in everyone}
    same, nth = Counter(name.values()), Counter()
    def said(question):
        """設問文に question を含む設問への答え（1人1つ）。{account_id: 答え}"""
        q = {(i[0], i[1]) for i in items if question in i[2]}
        return {a: v for a, kind, n, v in answers if (kind, n) in q}

    # login から後ろは、この CSV を直接分析するための列（画面では使わない）。login・posts・stamps・prize で、画面の人数を再現できる
    # inflow・source・entry は、流入分析に入る人だけにある。landing は、入らない人にも、最初に開いたページを入れる
    head = ["p", "name", "dup", "kind", "when", "joined", "gender", "age", "inflow", "source", "entry", "landing", "landing_at", "landing_drop", "landing_drop_at",
            "login", "posts", "stamps", "prize", "onsite_survey", "yodoyabashi", "signup_from", "first_site",
            "moved", "moved_when", "likes", "pv"]
    done = Counter((t, a) for t, a, *_ in acts)
    applied = {a for a, kind, *_ in answers if kind == "特典応募時"}
    yes = lambda v: "あり" if v else "なし"
    yodoyabashi = said(YODOYABASHI_QUESTION)
    rows = []
    for a in everyone:
        nth[name[a]] += 1
        u = by_acc.get(a, {})
        w = when(a)
        rows.append((no[a], name[a], nth[name[a]] if same[name[a]] > 1 else "", kind_acc(a), w, u["created_at"][:10],
                     u.get("gender") or "無回答", age(u.get("age_group")), *visit(a), *landing(a),
                     yes(a in views), done["投稿", a], done["スタンプ", a], yes(a in applied), "対面参加" if yodoyabashi.get(a) == "体験した" else "", yodoyabashi.get(a, ""),
                     "" if w != "新規" else SIGNUP_FROM.get(u["inflow_event_id"], u["inflow_event_id"] or "不明") if u["created_at"] else DIRECT, first_site(a),
                     *moved(a), done["いいね！", a], sum(sum(c.values()) for c in views[a].values()) if a in views else 0))
    # dup：同じ名前の人がいるときだけ、登録が早い順の番号
    write("people", head, rows)
    write("visits", ["p", "date", "pv", "funcs"], [(no[a], d, sum(c.values()), pack(c)) for a in everyone for d, c in sorted(views[a].items())])
    # no：dash_posts.csv の番号。非公開の投稿は空にする
    post_no = {d["artwork_id"]: i for i, d in enumerate(visible, 1)}
    # open から後ろは、CSV を直接絞り込むための列
    write("actions", ["type", "p", "at", "spot", "no", "open", "date", "kind", "when"],
          [(t, no[a], at[:16].replace("T", " "), place, post_no.get(art, ""), "" if t == "スタンプ" else "公開" if art in post_no else "非公開", at[:10], kind_acc(a), when(a))
           for t, a, at, place, art in sorted(acts, key=lambda x: (x[0], x[2]))])
    return {a: dict(zip(head, r)) for a, r in zip(everyone, rows)}


def write_devices(write, pub, pins, first, twice, logged_in, moved_at, visitor, start_of, spot):
    """利用者（端末）の明細を書く。行を絞り込んで数えると画面の人数に、閲覧数を合計すると画面の閲覧数になる。

    devices：1行＝1端末。views：1行＝1端末の1項目（サイト、機能、端末の種類、スポット、移動、ピン）。どちらも画面では読まない（GAS は dash_ で始まる表だけを返す）。
    """
    before, after = [d for d in DROP_DAYS if d < min(MAIN_DAYS)], [d for d in DAYS if d > max(MAIN_DAYS)]
    spans = [DAYS, EARLY, DROP_DAYS, before, sorted(MAIN_DAYS), after, *([d] for d in DAYS)]
    span_head = ["閲覧数", "10/18まで", "10/19以降", "開催前", "開催日", "開催後", *DAYS]   # 画面の期間のボタンと同じ分け方（開催前は 10/19〜10/23）
    total = lambda c: [sum(c[d] for d in days) for days in spans]
    all_pv, item_pv, kinds, sites, not_counted = defaultdict(Counter), defaultdict(Counter), defaultdict(set), defaultdict(set), set()
    for r in pub:
        d, day, name, device = r["user_pseudo_id"], r["event_date_jp"], spot(r), DEVICE.get(r["category"], "その他")
        site = MAP if r["func"] in MAP_FUNCS else DROP
        kinds[d].add(device)
        sites[d].add(site)
        all_pv[d][day] += 1
        for key in (("端末", device), ("サイト", site), ("機能", r["func"]), (f"端末（{site}）", device), *([(f"スポット（{site}）", name)] if name else []),
                    *([("埋め込みMAPからの移動", "すべて")] if r["from_map"] else []), *([("埋め込みMAPからの移動先", name)] if r["from_map"] and name else [])):
            item_pv[(d, *key)][day] += 1
            if d in twice and (site == MAP or key[0] == "端末"):
                not_counted.add((d, *key))   # 重複の端末は、みんまちDROPの人数だけに入れる
    for r in pins:
        d = r["user_pseudo_id"]
        kinds[d].add(DEVICE.get(r["category"], "その他"))
        for key in (("ピンを押した", "すべて"), ("ピンを押した（地図の開き方）", r["func"]), ("ピンを押したスポット", r["spot"]), (f"ピンを押したスポット（{r['func']}）", r["spot"])):
            item_pv[(d, *key)][r["event_date_jp"]] += 1
            if d in twice:
                not_counted.add((d, *key))
    everyone = sorted({*all_pv, *first, *(r["user_pseudo_id"] for r in pins)}, key=lambda d: (min(all_pv[d], default="9") if d in all_pv else "9", d))
    no = {d: i for i, d in enumerate(everyone, 1)}
    who = lambda d: (no[d], "重複" if d in twice else "", "・".join(sorted(kinds[d])), "あり" if d in logged_in else "なし", "あり" if d in moved_at else "")
    yes = lambda v: "はい" if v else ""

    def came(d):
        r = first.get(d)
        if not r or d in twice:
            return ("",) * 7
        return ("はい", *(r[c] for c in ("event_date_jp", "inflow_category", "source_description", "entry", "landing", "referrer")))

    write("devices", ["端末番号", "重複", "端末", "ログイン", "埋め込みMAPから移動", "利用者に数える", "埋め込みMAPに数える", "みんまちDROPに数える", "両方に数える", "新規・既存", "使い始め", *span_head,
                      "新しい利用者に数える", "流入日", "流入の種類", "流入元", "着地先の区分", "着地先", "参照元"],
          [(*who(d), yes(d in all_pv and d not in twice), yes(MAP in sites[d] and d not in twice), yes(DROP in sites[d]), yes(len(sites[d]) == 2 or (d in twice and DROP in sites[d])),
            visitor(d) if d in all_pv else "", start_of(d), *total(all_pv[d]), *came(d)) for d in everyone])
    write("views", ["端末番号", "重複", "端末", "ログイン", "埋め込みMAPから移動", "種別", "項目", "人数に数える", *span_head],
          [(*who(d), kind, item, yes((d, kind, item) not in not_counted), *total(c)) for (d, kind, item), c in sorted(item_pv.items(), key=lambda x: (x[0][1], x[0][2], no[x[0][0]]))])


def write_past_posts(write, marts, past_ga_file, ga, op_acc, phrases, new_ids, new_likes, spot):
    """昨年の建物ホストの投稿の、昨年と今年の閲覧といいね！と、今年の建物ホストの投稿（new_ids）の今年の分を書く。運営は除く。

    past_hosts：1行＝昨年の1投稿。past_hosts_total：全体の件数と人数（y2025＝昨年の投稿の昨年分、y2026＝昨年の投稿の今年分、new2026＝今年の投稿の今年分）。
    past_hosts_views：日ごとの閲覧。
    """
    posts = sorted((d for d in read_csv(marts / "mart_drop.csv") if d["tenant"] == PAST_TENANT and d["open_range"] == "1" and not is_true(d["artwork_is_deleted"])),
                   key=lambda d: (d["post_dated_at"], d["artwork_id"]))
    ids = {d["artwork_id"] for d in posts}
    if not ids:
        raise SystemExit(f"{marts} の mart_drop.csv に、昨年の建物ホストの投稿（tenant が {PAST_TENANT}）がありません")
    # それぞれ（投稿, 人, 日）の並びにそろえる
    past_ga = [(r["artwork_id"], r["user_pseudo_id"], r["event_date_jp"]) for r in read_csv(past_ga_file)
               if r["artwork_id"] in ids and PAST_START <= r["event_date_jp"] <= PAST_END and not is_true(r["is_operation_member"])]
    now_ga, new_ga = ([(r["artwork_id_extracted_from_page_location"], r["user_pseudo_id"], r["event_date_jp"]) for r in ga if r["artwork_id_extracted_from_page_location"] in s] for s in (ids, new_ids))
    new_liked = [(x["artwork_id"], x["inspiration_account_id"], x["inspiration_occurred_at"][:10]) for x in new_likes if x["artwork_id"] in new_ids]
    likes = [(x["artwork_id"], x["inspiration_account_id"], x["inspiration_occurred_at"][:10]) for x in read_csv(marts / "mart_inspiration.csv")
             if x["artwork_id"] in ids and not is_true(x["inspiration_account_is_operation_member"]) and x["inspiration_account_id"] not in op_acc]
    past_likes, now_likes = [x for x in likes if PAST_START <= x[2] <= PAST_END], [x for x in likes if DROP_DAYS[0] <= x[2] <= DROP_DAYS[-1]]
    sets = [past_ga, past_likes, now_ga, now_likes]
    by_post = [defaultdict(list) for _ in sets]
    for rows, m in zip(sets, by_post):
        for x in rows:
            m[x[0]].append(x[1])
    write("past_hosts", ["no", "at", "account", "spot", "text", "image", "thumb", *(f"{k}_{y}" for y in ("2025", "2026") for k in ("pv", "viewers", "likes", "likers"))],
          [(i, d["post_dated_at"][:16].replace("T", " "), d["account_name"].strip(), spot(d["event_id"]), "\t".join(phrases(d)), d["image_file_path"], d["image_file_path_thumbnail"],
            *(f(m[d["artwork_id"]]) for m in by_post for f in (len, lambda v: len(set(v))))) for i, d in enumerate(posts, 1)])
    most = lambda rows: max(Counter(x[1] for x in rows).values(), default=0)
    lines = [(label, unit, *map(f, rows)) for rows, items in (((past_ga, now_ga, new_ga), (("閲覧", "回", len), ("見た人", "人", lambda v: len({x[1] for x in v})), ("見られた投稿", "件", lambda v: len({x[0] for x in v})))),
                                                             ((past_likes, now_likes, new_liked), (("いいね！", "件", len), ("いいね！した人", "人", lambda v: len({x[1] for x in v})),
                                                                                        ("いいね！された投稿", "件", lambda v: len({x[0] for x in v})), ("1人が付けた最多のいいね！", "件", most))))
             for label, unit, f in items]
    days = lambda a, b: (date.fromisoformat(b) - date.fromisoformat(a)).days + 1
    write("past_hosts_total", ["label", "unit", "y2025", "y2026", "new2026"], [("投稿", "件", len(posts), len(posts), len(new_ids)), ("開始日", "", PAST_START, DROP_DAYS[0], DROP_DAYS[0]), ("終了日", "", PAST_END, DROP_DAYS[-1], DROP_DAYS[-1]),
                                                                     ("日数", "日", days(PAST_START, PAST_END), len(DROP_DAYS), len(DROP_DAYS)), *lines])
    write("past_hosts_views", ["posts", "date", "views"], [(name, d, n) for name, rows in (("昨年の投稿", [*past_ga, *now_ga]), ("今年の投稿", new_ga)) for d, n in sorted(Counter(x[2] for x in rows).items())])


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
    secret = {u["account_id"] for u in users} | {r["user_id"] for r in ga_all if "user_id" in r} | {r["user_pseudo_id"] for r in ga_all}
    secret.discard("")
    for p in [*out.glob("dash_*.csv"), *out.glob("list_*.csv")]:
        with open(p, encoding="utf-8-sig", newline="") as f:
            rows = csv.reader(f)
            header = next(rows)
            for line in rows:
                for col, cell in zip(header, line):
                    # ニックネームがメールアドレスの形でも、本人が付けた名前としてそのまま出す
                    mail = col not in ("name", "account") and re.search(r"[\w.+-]+@[\w-]+\.\w", cell)
                    if cell in secret or mail:
                        raise SystemExit(f"{p.name} にIDかメールアドレスが含まれています。出力を使わないでください")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description="ダッシュボード表示用の CSV を作る。詳しくは README.md を参照")
    parser.add_argument("source", type=Path, help="元データのフォルダー")
    parser.add_argument("target", type=Path, help="出力フォルダー")
    for option, needed, text in (("ga", False, "mart_ga の CSV"), ("survey", False, "アンケート分析用の Excel"), ("users", False, "mart_user の CSV"), ("moved", False, "アカウントの対応表"),
                                 ("clicks", True, "read_more_click の CSV"), ("pins", True, "pin_click の CSV"), ("first-visits", True, "会員が使った端末の、9/25 より前の first_visit の CSV"), ("past-ga", True, "昨年の建物ホストの投稿の、昨年の閲覧の CSV"), ("past-marts", True, "昨年の投稿も入った mart_drop と mart_inspiration のフォルダー")):
        parser.add_argument("--" + option, type=Path, required=needed, help=text)
    a = parser.parse_args()
    survey = a.survey or next(a.source.glob("*アンケート分析用*.xlsx"), None)
    if not survey:
        raise SystemExit("アンケート分析用の Excel が見つかりません。--survey で指定してください")
    a.target.mkdir(parents=True, exist_ok=True)
    tables, checks, totals = build(a.source, a.target, a.ga or a.source / "mart_ga.csv", survey, a.users or a.source / "mart_user.csv", a.moved, a.clicks, a.pins, a.first_visits, a.past_ga, a.past_marts)
    print("## 出力（行数）", *(f"{k}.csv\t{v}" for k, v in tables.items()), sep="\n")
    print("## 検算用", *(f"{k}\t{v}" for k, v in {**checks, **totals}.items()), sep="\n")
