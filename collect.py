"""JGVE Clips: Twitchから既存クリップを集め、公開用の dist/ を作る。

必要な環境変数: TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET
途中で1人でも取得に失敗したら全体を止める（古いサイトがそのまま残る）。
標準ライブラリだけで動く。
"""
import json, os, re, shutil, sys, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timedelta, timezone
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DIST = ROOT / "dist"
API = "https://api.twitch.tv/helix/"
KEEP_TOP, KEEP_NEW = 700, 500      # 1人あたり: 再生数の上位 + 新しい順
FMT = "%Y-%m-%dT%H:%M:%SZ"
STRIP = "https://jgve.net/images/alljgvemembers.png"


def load(name):
    return json.loads((ROOT / "config" / name).read_text(encoding="utf-8"))


def request(url, headers=None, data=None):
    for n in range(5):
        try:
            req = urllib.request.Request(url, data=data, headers={"User-Agent": "jgve-clips", **(headers or {})})
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504) or n == 4:
                raise
        except (urllib.error.URLError, TimeoutError):
            if n == 4:
                raise
        time.sleep(2 ** n * 2)


class Twitch:
    def __init__(self, cid, secret):
        body = urllib.parse.urlencode({"client_id": cid, "client_secret": secret,
                                       "grant_type": "client_credentials"}).encode()
        tok = json.loads(request("https://id.twitch.tv/oauth2/token", data=body))["access_token"]
        self.h = {"Client-Id": cid, "Authorization": "Bearer " + tok}

    def get(self, path, params):
        return json.loads(request(API + path + "?" + urllib.parse.urlencode(params), self.h))

    def window(self, uid, a, b):
        out, cur = [], None
        while True:
            p = [("broadcaster_id", uid), ("first", 100),
                 ("started_at", a.strftime(FMT)), ("ended_at", b.strftime(FMT))]
            if cur:
                p.append(("after", cur))
            r = self.get("clips", p)
            out += r["data"]
            cur = r.get("pagination", {}).get("cursor")
            if not cur or not r["data"]:
                return out

    def clips(self, uid, a, b):
        """1回の検索は約1,000件が上限。近づいたら期間を半分に割って取り直す"""
        got = self.window(uid, a, b)
        if len(got) >= 900 and b - a > timedelta(hours=2):
            mid = a + (b - a) / 2
            got = self.clips(uid, a, mid) + self.clips(uid, mid, b)
        return list({c["id"]: c for c in got}.values())

    def by_ids(self, path, key, ids):
        out = []
        for i in range(0, len(ids), 100):
            out += self.get(path, [(key, x) for x in ids[i:i + 100]])["data"]
        return out


def categories(title, game, login, members):
    t, g, k = title.lower(), game.lower(), []
    if re.search(r"karaoke|\bsing(s|ing)?\b|\bsong\b|歌", t) or g in ("music", "singing", "karaoke"):
        k.append("sing")
    if g in ("art", "makers & crafting") or re.search(r"\bdrawing\b|お絵", t):
        k.append("art")
    if g in ("food & drink",) or re.search(r"\bcook(s|ing)?\b|料理", t):
        k.append("food")
    if g in ("just chatting", "talk shows & podcasts", "irl", "asmr", "travel & outdoors"):
        k.append("talk")
    for m in members:
        if m["login"] != login and any(
                re.search(r"(?<![a-z0-9])" + re.escape(a) + r"(?![a-z0-9])", t)
                for a in m["alias"] + [m["login"], m["jp"].lower()]):
            k.append("collab")
            break
    return k if set(k) - {"collab"} else ["game"] + k if game else k


def shape(raw, m, games, members, tags, hidden):
    """APIの1件を公開用の短い形に直す。隠すものは None"""
    title = raw["title"].strip() or "Untitled"
    if (raw["id"] in hidden["clips"]
            or raw["creator_name"].lower() in [x.lower() for x in hidden["creators"]]
            or any(w.lower() in title.lower() for w in hidden["title_words"] if w)):
        return None
    game = games.get(raw["game_id"], "")
    return {"i": raw["id"], "m": m["login"], "t": title, "d": raw["created_at"],
            "s": round(raw["duration"]), "v": raw["view_count"], "g": game,
            "h": raw["thumbnail_url"], "c": raw["creator_name"],
            "k": tags.get(raw["id"]) or categories(title, game, m["login"], members)}


def trim(clips):
    top = sorted(clips, key=lambda c: -c["v"])
    for n, c in enumerate(top):
        c["r"] = n + 1                     # そのメンバーの中での順位
    new = sorted(clips, key=lambda c: c["d"], reverse=True)
    keep = {c["i"]: c for c in top[:KEEP_TOP] + new[:KEEP_NEW]}
    return sorted(keep.values(), key=lambda c: c["d"], reverse=True)


def home_pool(clips, now):
    month = (now - timedelta(days=30)).strftime(FMT)
    top = sorted(clips, key=lambda c: c["r"])
    recent = [c for c in top if c["d"] > month]
    year = [c for c in top if c["d"] > (now - timedelta(days=365)).strftime(FMT)]
    return {c["i"]: c for c in clips[:15] + top[:25] + year[:40] + recent[:8]}


def dump(path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def local_image(name):
    """site/assets/ に置いた画像があればその場所を返す"""
    for e in (".png", ".webp", ".jpg"):
        if (DIST / "assets" / (name + e)).exists():
            return "assets/" + name + e
    return ""


def fetch_image(url, name):
    """公式サイトなどの画像を手元に複製。だめなら元のURLをそのまま使う"""
    ext = Path(urllib.parse.urlparse(url).path).suffix or ".png"
    dest = DIST / "assets" / (name + ext)
    if local_image(name):                  # site/assets/ に置いた画像を最優先
        return local_image(name)
    try:
        data = request(url)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        return "assets/" + name + ext
    except Exception as e:
        print(f"  [!] 画像を複製できません {url}: {e}")
        return url


def build(members, clips, total, base, now):
    """clips: {login: [...]}。site/ と合わせて dist/ を作る"""
    if DIST.exists():
        shutil.rmtree(DIST)
    shutil.copytree(ROOT / "site", DIST)
    pub = []
    for m in members:
        icon = fetch_image(m["icon"] or m.get("avatar", ""), "members/" + m["login"])
        pub.append({k: m.get(k, "") for k in ("login", "name", "jp", "tag", "color", "strip", "youtube")}
                   | {"icon": icon, "chibi": local_image("chibi/" + m["login"]), "count": total[m["login"]]})
        dump(DIST / "data" / (m["login"] + ".json"), clips[m["login"]])
    home = {}
    for m in members:
        home |= home_pool(clips[m["login"]], now)
    dump(DIST / "data" / "home.json", {
        "updated": now.strftime(FMT), "members": pub, "clips": list(home.values()),
        "strip": fetch_image(STRIP, "strip"), "total": sum(total.values())})
    page = (DIST / "index.html").read_text(encoding="utf-8")
    ver = now.strftime("%Y%m%d%H%M")

    def render(title, desc, path, up, login=""):
        s = page
        for k, v in {"__TITLE__": title, "__DESC__": desc, "__URL__": base + path, "__BASE__": base,
                     "__UP__": up, "__MEMBER__": login, "__VER__": ver}.items():
            s = s.replace(k, escape(v))
        return s

    (DIST / "index.html").write_text(render(
        "JGVE Clips", "The best moments from Japanese Girl Vtubers in English, all in one place.",
        "/", "./"), encoding="utf-8")
    for m in members:
        p = DIST / "m" / m["login"] / "index.html"
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(render(f"{m['name']} | JGVE Clips", f"Clips of {m['name']} ({m['jp']}) from JGVE.",
                            f"/m/{m['login']}/", "../../", m["login"]), encoding="utf-8")
    (DIST / ".nojekyll").touch()


def main():
    cid, sec = os.environ.get("TWITCH_CLIENT_ID"), os.environ.get("TWITCH_CLIENT_SECRET")
    if not cid or not sec:
        sys.exit("TWITCH_CLIENT_ID と TWITCH_CLIENT_SECRET が設定されていません")
    hidden, tags = load("hidden.json"), load("tags.json")
    members = [m for m in load("members.json") if m["login"] not in hidden["members"]]
    tw, now = Twitch(cid.strip(), sec.strip()), datetime.now(timezone.utc)
    users = {u["login"]: u for u in tw.by_ids("users", "login", [m["login"] for m in members])}
    missing = [m["login"] for m in members if m["login"] not in users]
    if missing:
        sys.exit("Twitchで見つからないメンバー（名前の変更など）: " + ", ".join(missing))
    raw = {}
    for m in members:
        u = users[m["login"]]
        m["avatar"] = u["profile_image_url"]
        start = datetime.strptime(u["created_at"][:19] + "Z", FMT).replace(tzinfo=timezone.utc)
        raw[m["login"]] = tw.clips(u["id"], start, now)
        print(f"{m['name']:<16} {len(raw[m['login']]):>6} 件")
    if not any(raw.values()):
        sys.exit("クリップが1件も取れませんでした。更新を中止します")
    ids = sorted({c["game_id"] for cs in raw.values() for c in cs if c["game_id"]})
    games = {g["id"]: g["name"] for g in tw.by_ids("games", "id", ids)}
    clips, total = {}, {}
    for m in members:
        cs = [c for c in (shape(r, m, games, members, tags, hidden) for r in raw[m["login"]]) if c]
        total[m["login"]], clips[m["login"]] = len(cs), trim(cs)
    build(members, clips, total, os.environ.get("SITE_URL", "").rstrip("/"), now)
    # 週1回だけ件数を記録する。履歴を残すのと、GitHubの自動停止（60日無活動）を防ぐため
    hist = ROOT / "history.csv"
    week = now.strftime("%G-W%V")
    old = hist.read_text(encoding="utf-8") if hist.exists() else "week," + ",".join(total) + "\n"
    if week not in old:
        hist.write_text(old + week + "," + ",".join(map(str, total.values())) + "\n", encoding="utf-8")
    print("合計", sum(total.values()), "件 → dist/")


if __name__ == "__main__":
    main()
