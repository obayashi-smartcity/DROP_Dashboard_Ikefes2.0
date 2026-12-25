"""表示用CSVの数字が、互いに合っているか、明細（list_*.csv）を絞り込んだ値と合っているかを調べる。

使い方（Python 3.12。追加のインストールは不要）：
    py -3.12 tools/check_data.py [CSV のフォルダー]

- フォルダーを省くと .memo/03_表示用データ を使う。build_data.py を実行したあと、CSV を Drive に置く前に使う。
- 1つでも合わなければ、内容を表示して終了コード 1 で終わる。合わないまま公開しない。
- 数字の意味は docs/metrics.md、列の意味は docs/data-dictionary.md を参照。
"""
import csv
import re
import sys
from collections import Counter, defaultdict
from functools import lru_cache
from pathlib import Path
from statistics import mean, median

ROOT = Path(__file__).resolve().parent.parent
MAP, DROP = "埋め込みMAP", "みんまちDROP"
MAP_FUNCS = ("マップ内スポット情報", "埋め込みMAPそのもの")
MOVED, NOT_MOVED = "埋め込みMAPから移動した人", "移動していない人"
VISITORS = ("新規（10/19以降）", "新規（9/25〜10/18）", "既存（9/24以前）", "判定できず")
START_MAP = ("最初に埋め込みMAPを開いた（10/19以降）", "最初に埋め込みMAPを開いた（9/25〜10/18）")
DIRECT = "直接追加"   # 会員登録の手続きを通さず、データベースに直接追加した建物ホスト。登録日がない
DUPLICATE = "集計対象外（重複）"

folder = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / ".memo/03_表示用データ"
matched, wrong = Counter(), []
if not (folder / "dash_meta.csv").exists():
    raise SystemExit(f"表示用CSVがありません：{folder}\nリポジトリには入っていないので、前任者から受け取って置いてください（docs/handover.md の「受け取るもの」）")


def same(group, what, got, want):
    """got と want が同じなら数え、違えば控える。group は、結果をまとめて表示するときの名前。"""
    if got == want:
        matched[group] += 1
    else:
        wrong.append((group, what, got, want))


def load(name):
    with open(folder / f"{name}.csv", encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def total(rows, col):
    return sum(int(r[col] or 0) for r in rows)


meta = {r["key"]: r["value"] for r in load("dash_meta")}
pv_rows = load("dash_pv")
DAYS = [c for c in pv_rows[0] if re.fullmatch(r"\d{4}-\d\d-\d\d", c)]
MAIN = meta["event_days"].split("|")
DROP_DAYS, EARLY = [d for d in DAYS if d >= meta["start"]], [d for d in DAYS if d < meta["start"]]   # みんまちDROPの期間と、埋め込みMAPだけの期間
USERS = {(r["dim"], r["key"]): [tuple(map(int, x.split(":"))) for x in r["days"].split()] for r in load("dash_users")}
VIEWS = {(r["dim"], r["key"]): [int(r[d]) for d in DAYS] for r in pv_rows}
KEYS = defaultdict(list)
for _dim, _key in VIEWS:
    KEYS[_dim].append(_key)
SPANS = {"閲覧数": DAYS, "10/18まで": EARLY, "10/19以降": DROP_DAYS, "開催前": [d for d in DROP_DAYS if d < min(MAIN)], "開催日": MAIN, "開催後": [d for d in DAYS if d > max(MAIN)], **{d: [d] for d in DAYS}}
BITS = [1 << i for i in (*(len(DROP_DAYS) + j for j in range(len(EARLY))), *range(len(DROP_DAYS)))]   # DAYS と同じ並び。mask は 10/19 が1ビット目で、9/25〜10/18 は 10/31 の後ろに続く


@lru_cache(None)
def first_days(dim, key):
    """開始日ごとに「その日以降で、最初に来た日」ごとの人数を、早い日から積み上げた表。どの期間の人数も、1回で引ける。"""
    table = [[0] * len(DAYS) for _ in DAYS]
    for m, n in USERS.get((dim, key), ()):
        came = None
        for i in range(len(DAYS) - 1, -1, -1):
            if m & BITS[i]:
                came = i
            if came is not None:
                table[i][came] += n
    return [[sum(row[:j + 1]) for j in range(len(row))] for row in table]


@lru_cache(None)
def running(dim, key):
    """閲覧数を、最初の日から積み上げたもの。"""
    out = [0]
    for n in VIEWS.get((dim, key), [0] * len(DAYS)):
        out.append(out[-1] + n)
    return out


AT = {d: i for i, d in enumerate(DAYS)}


def users(dim, key, days):
    """続いた日の期間の人数（重複なし）。画面の userCounter と同じ数になる。"""
    return first_days(dim, key)[AT[days[0]]][AT[days[-1]]]


def views(dim, key, days):
    return running(dim, key)[AT[days[-1]] + 1] - running(dim, key)[AT[days[0]]]


def keys(dim):
    return KEYS[dim]


def check_periods():
    """選べるすべての期間（開始日と終了日の組み合わせ）で、足し引きが合うか。"""
    for (dim, key), masks in USERS.items():   # 表を引く計算が、mask を1つずつ調べる計算と同じか
        for span, days in SPANS.items():
            if len(days) > 1:
                mask = sum(BITS[AT[d]] for d in days)
                same("人数の計算", (dim, key, span), users(dim, key, days), sum(n for m, n in masks if m & mask))
    same("みんまちDROPは、10/18 までの記録がない", "", (users("site", DROP, EARLY), views("site", DROP, EARLY)), (0, 0))
    same("10/18 までは、利用者＝埋め込みMAP", "", users("all", "all", EARLY), users("site", MAP, EARLY))
    for i in range(len(DAYS)):
        for j in range(i, len(DAYS)):
            days, at = DAYS[i:j + 1], f"{DAYS[i]}〜{DAYS[j]}"
            u, v = (lambda d, k: users(d, k, days)), (lambda d, k: views(d, k, days))
            everyone = u("all", "all")
            both = u("site", DROP) + u("site", MAP) - everyone
            same("期間：利用者＝新規＋既存＋判定できず", at, sum(u("visitor", x) for x in VISITORS), everyone)
            same("期間：利用者＝ログインあり＋なし", at, u("login", "ログインあり") + u("login", "ログインなし"), everyone)
            same("期間：両方は0以上で、どちらのサイトの人数も超えない", at, 0 <= both <= min(u("site", DROP), u("site", MAP)), True)
            by_kind = [u("site_visitor", f"{DROP}|{x}") + u("site_visitor", f"{MAP}|{x}") - u("visitor", x) for x in VISITORS]
            same("期間：両方＝新規・既存・判定できずの両方の合計", at, (sum(by_kind), min(by_kind) >= 0), (both, True))
            same("期間：閲覧＝サイトの合計", at, v("site", DROP) + v("site", MAP), v("all", "all"))
            for site in (DROP, MAP):
                same("期間：サイトの人数＝新規＋既存＋判定できず", (at, site), sum(u("site_visitor", f"{site}|{x}") for x in VISITORS), u("site", site))
                same("期間：サイトの閲覧＝機能の合計", (at, site), sum(v("func", k) for k in keys("func") if (k in MAP_FUNCS) == (site == MAP)), v("site", site))
            for whole, part in ((("func", MAP_FUNCS[0]), "spot_map"), (("pin", "all"), "pin_spot"), (("moved", "all"), "moved_spot")):
                same("期間：合計＝スポット別の合計（閲覧・回数）", (at, part), sum(v(part, k) for k in keys(part)), v(*whole))
            same("期間：DROPS閲覧＝投稿一覧＋投稿の詳細（閲覧）", at, sum(v("drops_page", k) for k in keys("drops_page")), v("func", "DROPS閲覧"))
            same("期間：移動した人・閲覧は、スポット閲覧を超えない", at, u("moved", "all") <= u("func", "スポット閲覧") and v("moved", "all") <= v("func", "スポット閲覧"), True)
            same("期間：スポット別に数える閲覧は、スポット閲覧を超えない", at, sum(v("spot_page", k) for k in keys("spot_page")) <= v("func", "スポット閲覧"), True)
            same("期間：埋め込みMAP＝使い始め方の合計", at, (sum(u("map_start", k) for k in keys("map_start")), sum(v("map_start", k) for k in keys("map_start"))), (u("site", MAP), v("site", MAP)))
            same("期間：みんまちDROP＝移動した人＋していない人", at, u("from", MOVED) + u("from", NOT_MOVED), u("site", DROP))


def check_lists():
    """明細を絞り込んで数えた値が、dash_users・dash_pv と同じか。"""
    devices = load("list_devices")
    found = defaultdict(lambda: [0, 0])   # {(種別, 項目, 期間): [人数, 閲覧数]}
    moved_func, map_start = defaultdict(lambda: [0, 0]), defaultdict(lambda: [0, 0])
    start = {r["端末番号"]: r["使い始め"] for r in devices}
    with open(folder / "list_views.csv", encoding="utf-8-sig", newline="") as f:   # 大きいので、1行ずつ読む
        for r in csv.DictReader(f):
            counted = r["人数に数える"] == "はい"
            for span in SPANS:
                if r[span] != "0":
                    n = int(r[span])
                    cell = found[r["種別"], r["項目"], span]
                    cell[0] += counted
                    cell[1] += n
                    if (r["種別"], r["項目"]) == ("サイト", MAP):
                        cell = map_start[start[r["端末番号"]], span]
                        cell[0] += counted
                        cell[1] += n
            if r["種別"] == "機能" and r["項目"] not in MAP_FUNCS:
                cell = moved_func[(MOVED if r["埋め込みMAPから移動"] == "あり" else NOT_MOVED) + "|" + r["項目"]]
                cell[0] += counted
                cell[1] += int(r["閲覧数"])
    column = {"site": lambda k: ("サイト", k), "func": lambda k: ("機能", k), "device": lambda k: ("端末", k), "site_device": lambda k: (f"端末（{k.split('|')[0]}）", k.split("|")[1]),
              "spot_page": lambda k: (f"スポット（{DROP}）", k), "spot_map": lambda k: (f"スポット（{MAP}）", k), "moved": lambda k: ("埋め込みMAPからの移動", "すべて"),
              "moved_spot": lambda k: ("埋め込みMAPからの移動先", k), "pin_spot": lambda k: ("ピンを押したスポット", k),
              "pin": lambda k: ("ピンを押した", "すべて") if k == "all" else ("ピンを押した（地図の開き方）", k), "pin_func_spot": lambda k: (f"ピンを押したスポット（{k.split('|')[0]}）", k.split("|")[1])}
    for span, days in SPANS.items():
        came = [r for r in devices if int(r[span])]
        counted = [r for r in came if r["利用者に数える"] == "はい"]
        same("明細：利用者", span, len(counted), users("all", "all", days))
        same("明細：閲覧数", span, total(devices, span), views("all", "all", days))
        for kind in VISITORS:
            same("明細：新規・既存", (span, kind), sum(r["新規・既存"] == kind for r in counted), users("visitor", kind, days))
        for login in ("あり", "なし"):
            same("明細：ログイン", (span, login), sum(r["ログイン"] == login for r in counted), users("login", "ログイン" + login, days))
        for dim, key in USERS:
            if dim in column:
                same(f"明細：{dim}", (span, key), found[(*column[dim](key), span)], [users(dim, key, days), views(dim, key, days)])
    for col, dim, key in (("みんまちDROPに数える", "site", DROP), ("埋め込みMAPに数える", "site", MAP)):
        same("明細：サイト", key, sum(r[col] == "はい" for r in devices), users(dim, key, DAYS))
    same("明細：両方", "", sum(r["両方に数える"] == "はい" for r in devices), users("site", DROP, DAYS) + users("site", MAP, DAYS) - users("all", "all", DAYS))
    for key, mark in ((MOVED, "あり"), (NOT_MOVED, "")):
        same("明細：from", key, sum(r["みんまちDROPに数える"] == "はい" and r["埋め込みMAPから移動"] == mark for r in devices), users("from", key, DAYS))
    for key, cell in moved_func.items():
        same("明細：from_func", key, cell, [users("from_func", key, DAYS), views("from_func", key, DAYS)])
    for key in keys("map_start"):
        same("明細：埋め込みMAPの使い始め方", key, sum(r["使い始め"] == key and r["埋め込みMAPに数える"] == "はい" for r in devices), users("map_start", key, DAYS))
        for span, days in SPANS.items():
            same("明細：map_start", (span, key), map_start[key, span], [users("map_start", key, days), views("map_start", key, days)])
    new = [r for r in devices if r["新しい利用者に数える"] == "はい"]
    # 流入分析の「埋め込みMAP」の人数＝最初に埋め込みMAPを開いた人のうち、期間中に埋め込みMAPの閲覧がある人＋閲覧の記録が残っていない人
    by_map = [r for r in new if r["着地先の区分"] != "埋め込みMAP以外"]
    for name, test in zip(START_MAP, (lambda r: r["流入日"] >= meta["start"], lambda r: r["流入日"] < meta["start"])):
        same("明細：最初に埋め込みMAPを開いた人", "流入分析と、使い始め方の列：" + name, {r["端末番号"] for r in by_map if test(r)}, {r["端末番号"] for r in devices if r["使い始め"] == name})
    same("明細：10/18 までの流入は、埋め込みMAPだけ", "", {r["着地先の区分"] for r in new if r["流入日"] < meta["start"]} <= set(MAP_FUNCS), True)
    inflow = [r for r in load("dash_inflow") if r["category"] != DUPLICATE]
    for col, name in (("date", "流入日"), ("category", "流入の種類"), ("source", "流入元"), ("entry", "着地先の区分"), ("landing", "着地先"), ("referrer", "参照元")):
        count = Counter()
        for r in inflow:
            count[r[col]] += int(r["users"])
        same("明細：新しい利用者（dash_inflow）", col, count, Counter(r[name] for r in new))


def check_other_views():
    """時間帯・投稿のページ・スポット・クリックの表。"""
    hours = load("dash_hours")
    for site, key in (("合計", ("all", "all")), (DROP, ("site", DROP)), (MAP, ("site", MAP))):
        for d in DAYS:
            same("時間帯の閲覧の合計", (site, d), total([r for r in hours if r["site"] == site and r["date"] == d], "pv"), views(*key, [d]))
    listed = {r["spot"] for r in load("dash_spots")}
    for dim in ("spot_page", "spot_map", "pin_spot"):
        same("閲覧のあるスポットは、掲載中のスポットの中にある", dim, sorted(set(keys(dim)) - listed), [])
    clicks = load("dash_map_clicks")
    same("クリックの日は、期間の中", "", {r["key"] for r in clicks if r["kind"] == "日"} <= set(DAYS), True)
    for link in sorted({r["link"] for r in clicks}):
        by = {kind: total([r for r in clicks if r["link"] == link and r["kind"] == kind], "clicks") for kind in ("合計", "日", "スポット")}
        same("クリックの合計＝日別＝スポット別", link, len(set(by.values())), 1)


def check_members():
    """会員・登録・投稿・スタンプ・いいね！・アンケート。"""
    people, actions, daily, posts = load("dash_people"), load("dash_actions"), load("dash_daily"), load("dash_posts")
    by_p = {r["p"]: r for r in people}
    new = [r for r in people if r["when"] == "新規"]
    signup = load("dash_signup")
    same("登録", "meta", len(new), int(meta["signup"]))
    undated = [r for r in new if not r["joined"]]   # 登録日のない人。合計には入れ、日別には入れない
    same("登録", "登録日がないのは、直接追加した建物ホストだけ", [r["p"] for r in undated], [r["p"] for r in people if r["signup_from"] == DIRECT and r["kind"] == "建物ホスト"])
    same("登録", "日別の合計＋登録日のない人", total(daily, "signup") + len(undated), int(meta["signup"]))
    same("登録", "dash_signup の登録日のない人", total([r for r in signup if not r["date"]], "count"), len(undated))
    same("登録", "新規と既存のほかはない", {r["when"] for r in people} <= {"新規", "既存"}, True)
    same("登録", "dash_signup", total(signup, "count"), len(new))
    for col in ("gender", "age", "kind", "first_site"):
        count = Counter()
        for r in signup:
            count[r[col]] += int(r["count"])
        same("登録", col, count, Counter(r[col] for r in new))
    for r in daily:
        same("日別の登録", r["date"], sum(p["joined"] == r["date"] for p in new), int(r["signup"]))
    for kind, col, who in (("投稿", "posts", "posters"), ("スタンプ", "stamps", "stampers"), ("いいね！", "likes", None)):
        rows = [r for r in actions if r["type"] == kind]
        same("件数", kind, len(rows), int(meta[col]))
        same("件数", kind + "：会員の一覧", total(people, col), int(meta[col]))
        same("件数", kind + "：日別の合計（違うときは、期間の外の記録が混ざっている）", total(daily, col), int(meta[col]))
        for d in daily:
            same("日別の件数", (kind, d["date"]), sum(r["date"] == d["date"] for r in rows), int(d[col]))
        if who:
            same("人数", kind, len({r["p"] for r in rows}), int(meta[who]))
            same("人数", kind + "：会員の一覧", sum(int(p[col]) > 0 for p in people), int(meta[who]))
    same("投稿＝公開＋非公開", "", len(posts) + int(meta["posts_hidden"]), int(meta["posts"]))
    same("公開の投稿の番号は、actions とつながる", "", {r["no"] for r in actions if r["type"] == "投稿" and r["no"]}, {r["no"] for r in posts})
    same("投稿のいいね！の合計（公開分）", "", total(posts, "likes"), sum(r["type"] == "いいね！" and r["no"] != "" for r in actions))
    same("スタンプ", "スポット別", total(load("dash_stamps"), "stamps"), int(meta["stamps"]))
    per = load("dash_stamp_per_user")
    same("スタンプ", "1人が押した数", sum(int(r["stamps"]) * int(r["accounts"]) for r in per), int(meta["stamps"]))
    same("スタンプ", "押した人", total(per, "accounts"), int(meta["stampers"]))
    visits = Counter()
    for r in load("dash_visits"):
        visits[r["p"]] += int(r["pv"])
    same("ログイン中の閲覧", "人ごとの合計", {p["p"]: int(p["pv"]) for p in people if int(p["pv"])}, dict(visits))
    same("ログイン中の閲覧", "login の列", {p["p"] for p in people if p["login"] == "あり"}, set(visits))
    same("最初に開いたページ", "空欄がない", [p["p"] for p in people if not (p["landing"] and p["landing_drop"])], [])
    for col in ("landing", "landing_drop"):
        same("最初に開いたページ", col + "：ログイン記録なし", {p["p"] for p in people if p[col] == "ログイン記録なし"}, {p["p"] for p in people if p["login"] != "あり"})
    same("最初に開いたページ", "みんまちDROPの時刻は、期間の中", all(meta["start"] <= p["landing_drop_at"][:10] <= meta["end"] for p in people if p["login"] == "あり"), True)
    same("最初に開いたページ", "流入分析に入る人の時刻は、期間の中", all(DAYS[0] <= p["landing_at"][:10] <= meta["end"] for p in people if p["inflow"]), True)
    same("初回の着地先", "ログイン記録なし", {p["p"] for p in people if p["first_site"] == "ログイン記録なし"}, {p["p"] for p in people if p["login"] != "あり"})
    survey = load("dash_survey")
    same("アンケート", "特典応募の印", {r["p"] for r in survey if r["survey"] == "特典応募時"}, {p["p"] for p in people if p["prize"] == "あり"})
    for name, rows, cols in (("dash_actions", actions, ("kind", "when")), ("dash_survey", survey, ("kind", "when", "gender", "age", "yodoyabashi"))):
        for col in cols:
            same("絞り込み用の列は、会員の一覧と同じ", (name, col), [r[col] for r in rows], [by_p[r["p"]][col] for r in rows])


def check_past_posts():
    """昨年の建物ホストの投稿の、投稿ごと・全体・日別の3つの表。"""
    past, daily = load("dash_past_hosts"), load("dash_past_hosts_views")
    whole = {r["label"]: r for r in load("dash_past_hosts_total")}
    for year in ("2025", "2026"):
        for label, col in (("閲覧", "pv"), ("いいね！", "likes")):
            same("昨年の投稿", (year, label), total(past, f"{col}_{year}"), int(whole[label]["y" + year]))
        for label, col in (("見られた投稿", "pv"), ("いいね！された投稿", "likes")):
            same("昨年の投稿", (year, label), sum(int(r[f"{col}_{year}"]) > 0 for r in past), int(whole[label]["y" + year]))
        same("昨年の投稿", (year, "日別"), total([r for r in daily if r["posts"] == "昨年の投稿" and r["date"][:4] == year], "views"), int(whole["閲覧"]["y" + year]))
    host = [r for r in load("dash_posts") if r["kind"] == "建物ホスト"]
    likes = [r for r in load("dash_actions") if r["type"] == "いいね！" and r["no"] in {x["no"] for x in host}]
    got = {"投稿": len(host), "閲覧": total(host, "pv"), "見られた投稿": sum(int(r["pv"]) > 0 for r in host), "いいね！": total(host, "likes"),
           "いいね！された投稿": sum(int(r["likes"]) > 0 for r in host), "いいね！した人": len({r["p"] for r in likes}), "1人が付けた最多のいいね！": max(Counter(r["p"] for r in likes).values(), default=0)}
    for label, n in got.items():
        same("今年の建物ホストの投稿", label, n, int(whole[label]["new2026"]))
    same("今年の建物ホストの投稿", "日別", total([r for r in daily if r["posts"] == "今年の投稿"], "views"), got["閲覧"])


def check_compare():
    """対面参加者の比較。"""
    rows = load("list_compare")
    groups = {"phone": [r for r in rows if r["グループ"] == "対面参加者"], "others": [r for r in rows if r["グループ"] == "それ以外の人" and not r["重複"]]}
    func = {"埋め込みMAP": MAP_FUNCS}
    for r in load("dash_compare"):
        for side, g in groups.items():
            nums = lambda col: [int(x[col]) for x in g]
            label = r["label"]
            got = {"人数": lambda: len(g), "閲覧数（中央値）": lambda: median(nums("閲覧数")), "閲覧数（平均）": lambda: mean(nums("閲覧数")), "訪問回数（平均）": lambda: mean(nums("訪問回数")),
                   "見たスポット数（平均）": lambda: mean(nums("見たスポット数")), "2日以上利用した": lambda: sum(n >= 2 for n in nums("利用した日数")),
                   "1ページだけで終わった": lambda: sum(x["1ページだけ"] == "はい" for x in g), "ログインした": lambda: sum(x["ログイン"] == "あり" for x in g)
                   }.get(label, lambda: sum(any(int(x[f]) for f in func.get(label, (label,))) for x in g))()
            same("対面参加者の比較", (label, side), round(float(got), 4), round(float(r[side]), 4))
    people = load("dash_listed_people")
    same("対面参加者リスト", "内訳", {r["label"]: int(r["count"]) for r in load("dash_listed") if int(r["count"])}, dict(Counter(r["group"] for r in people)))
    same("対面参加者リスト", "1回ごとの閲覧", Counter(r["no"] for r in load("dash_listed_log")), Counter({r["no"]: int(r["pv"]) for r in people}))


def check_kpi():
    """手書きの dash_kpi.csv が、画面にある計算と、アンケートの選択肢を指しているか。"""
    code = (ROOT / "assets/kpi.js").read_text(encoding="utf-8")
    options = "\n".join(r["options"] for r in load("dash_survey_items"))
    for r in load("dash_kpi"):
        if r["calc"]:
            same("KPIの計算の名前が kpi.js にある", r["calc"], f'"{r["calc"]}":' in code, True)
        if r["segment"]:
            same("KPIの対象者の名前が kpi.js にある", r["segment"], f'"{r["segment"]}":' in code, True)
        if r["arg"]:
            same("KPIの選択肢がアンケートにある", r["arg"], r["arg"] in options, True)


def check_handwritten():
    """手書きの表（dash_tableau.csv、dash_notes.csv）の数字が、いまの CSV と合うか。どの表も、列の数がそろっているか。"""
    for f in sorted(folder.glob("dash_*.csv")):
        with open(f, encoding="utf-8-sig", newline="") as fh:
            width = {len(r) for r in csv.reader(fh) if r}
        same("列の数がそろっている（文の中の半角カンマなど）", f.name, len(width), 1)
    table = {r["item"]: r["dashboard"] for r in load("dash_tableau")}
    for item, n in {"利用者": users("all", "all", DROP_DAYS), "ページ全体の閲覧数": views("all", "all", DROP_DAYS), "いいね！": meta["likes"], "投稿": meta["posts"], "スタンプ": meta["stamps"], "期間中の新規会員": meta["signup"]}.items():
        same("Tableauの表の「この画面」", item, table.get(item), str(n))
    listed = {r["label"]: int(r["count"]) for r in load("dash_listed")}
    lead, everyone = {r["key"]: r["text"] for r in load("dash_notes")}["compare_lead"], sum(listed.values())
    for word, n in ((r"対面参加者は(\d+)人", everyone), (r"約(\d+)ポイント", round(100 / everyone)), (r"のうち(\d+)人はPC", next((n for k, n in listed.items() if k.startswith("PCだけ")), None))):
        same("対面参加者の注記の人数", word, [int(x) for x in re.findall(word, lead)], [n])


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    for check in (check_periods, check_lists, check_other_views, check_members, check_past_posts, check_compare, check_kpi, check_handwritten):
        check()
    for group, n in matched.items():
        print(f"OK\t{n}\t{group}")
    for group, what, got, want in wrong:
        print(f"NG\t{group}\t{what}\t{str(got)[:200]}\t≠\t{str(want)[:200]}")
    print(f"一致 {sum(matched.values())}件、不一致 {len(wrong)}件")
    sys.exit(bool(wrong))
