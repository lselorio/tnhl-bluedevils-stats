#!/usr/bin/env python3
"""
Scraper, archiver, and parser for Brampton True North Hockey (Blue Devils)
historical stats (Summer 2010 through Winter 2023-24).

Usage:
  python3 scripts/scrape_historical.py fetch-seasons
  python3 scripts/scrape_historical.py fetch-gamesheets
  python3 scripts/scrape_historical.py parse
"""

import argparse
import concurrent.futures
import csv
import datetime as dt
import json
import re
import sqlite3
import sys
import time
from pathlib import Path
from urllib.parse import urljoin

import requests
from bs4 import BeautifulSoup

BASE_URL = "https://histroricalstats.truenorthhockey.com"
ASP_BASE = f"{BASE_URL}/asp_pages/"
STATS_ID = 2
START_YEAR = 2010
END_YEAR = 2023  # inclusive: 201005 .. 202309

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
SEASONS_DIR = DATA_DIR / "seasons"
RAW_INDEX_DIR = DATA_DIR / "raw_stats_index"
DB_PATH = DATA_DIR / "bluedevils_historical.sqlite"

USER_AGENT = "Mozilla/5.0 (compatible; BlueDevilsStatsArchiver/1.0)"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def season_slug(season_id: str) -> tuple[str, str, int, str]:
    """Return (dir_name, human_label, year, term) for a season_id like '201005' or '202309'."""
    year = int(season_id[:4])
    code = season_id[4:]
    if code == "05":
        term = "summer"
        label = f"Summer {year}"
        dir_name = f"{season_id}_summer_{year}"
    elif code == "09":
        term = "winter"
        next_yy = str(year + 1)[-2:]
        label = f"Winter {year}-{next_yy}"
        dir_name = f"{season_id}_winter_{year}-{next_yy}"
    else:
        raise ValueError(f"Unknown season_id format: {season_id}")
    return dir_name, label, year, term


def iter_season_ids():
    for year in range(START_YEAR, END_YEAR + 1):
        for suffix in ("05", "09"):
            yield f"{year}{suffix}"


def clean_text(s: str | None) -> str:
    if not s:
        return ""
    return re.sub(r"\s+", " ", s.replace("\xa0", " ")).strip()


def to_int(val: str | None) -> int | None:
    s = clean_text(val)
    if not s or s == "-":
        return None
    m = re.match(r"^-?\d+", s)
    return int(m.group(0)) if m else None


def to_float(val: str | None) -> float | None:
    s = clean_text(val)
    if not s or s == "-":
        return None
    try:
        return float(s)
    except ValueError:
        return None


def parse_score_and_ot(val: str | None) -> tuple[int | None, bool]:
    s = clean_text(val)
    if not s:
        return None, False
    is_ot = "ot" in s.lower() or "so" in s.lower()
    m = re.search(r"-?\d+", s)
    return (int(m.group(0)) if m else None), is_ot


def extract_team_id(tag) -> int | None:
    if tag is None:
        return None
    a = tag if tag.name == "a" else tag.find("a", href=True)
    if not a or not a.get("href"):
        return None
    m = re.search(r"team_id=(\d+)", a["href"], re.I)
    return int(m.group(1)) if m else None


def extract_game_id(tag) -> int | None:
    if tag is None:
        return None
    for a in tag.find_all("a", href=True):
        m = re.search(r"gameid=(\d+)", a["href"], re.I)
        if m:
            return int(m.group(1))
    return None


def parse_gamesheet_date_iso(date_str: str) -> str | None:
    """Parse 'Wednesday Sep 20, 2023' -> '2023-09-20'."""
    s = clean_text(date_str)
    if not s:
        return None
    for fmt in ("%A %b %d, %Y", "%a %b %d, %Y", "%b %d, %Y", "%B %d, %Y", "%A %B %d, %Y"):
        try:
            return dt.datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            pass
    return None


def infer_schedule_date_iso(date_raw: str, season_id: str) -> str | None:
    """Infer YYYY-MM-DD from 'Sep 20' + season_id (e.g. 202309 -> Sep-Dec 2023, Jan-Apr 2024)."""
    s = clean_text(date_raw)
    if not s:
        return None
    base_year = int(season_id[:4])
    term = season_id[4:]
    for fmt in ("%b %d", "%B %d"):
        try:
            parsed = dt.datetime.strptime(s, fmt)
            month = parsed.month
            year = base_year + 1 if (term == "09" and month <= 6) else base_year
            return f"{year:04d}-{month:02d}-{parsed.day:02d}"
        except ValueError:
            pass
    return None


def write_csv(path: Path, fieldnames: list[str], rows: list[dict]):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames, extrasaction="ignore")
        w.writeheader()
        for r in rows:
            w.writerow(r)


def write_json(path: Path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


# ---------------------------------------------------------------------------
# Fetching commands
# ---------------------------------------------------------------------------

def make_session() -> requests.Session:
    s = requests.Session()
    s.headers.update({"User-Agent": USER_AGENT})
    return s


def fetch_url(session: requests.Session, url: str, dest: Path, force: bool = False, retries: int = 3) -> tuple[bool, int]:
    """Fetch url to dest if not already cached. Returns (fetched_from_network, byte_len)."""
    if dest.exists() and dest.stat().st_size > 200 and not force:
        return False, dest.stat().st_size
    dest.parent.mkdir(parents=True, exist_ok=True)
    last_err = None
    for attempt in range(1, retries + 1):
        try:
            r = session.get(url, timeout=30)
            r.raise_for_status()
            dest.write_text(r.text, encoding="utf-8")
            return True, len(r.text)
        except Exception as e:
            last_err = e
            time.sleep(1.0 * attempt)
    raise RuntimeError(f"Failed to fetch {url} after {retries} retries: {last_err}")


def extract_bluedevils_from_stats_html(html: str, season_id: str) -> dict | None:
    """Find Blue Devils entry on Stats.aspx HTML."""
    soup = BeautifulSoup(html, "lxml")
    h4 = soup.find("h4")
    site_season_label = clean_text(h4.get_text(" ")) if h4 else None

    matches = []
    for a in soup.find_all("a", href=True):
        href = a["href"]
        if "Team.aspx?team_id=" not in href:
            continue
        team_name = clean_text(a.get_text(" "))
        if "blue devil" not in team_name.lower():
            continue
        tid_m = re.search(r"team_id=(\d+)", href)
        if not tid_m:
            continue
        team_id = int(tid_m.group(1))
        logo_img = a.find("img")
        logo_src = logo_img.get("src") if logo_img else None

        panel = a.find_parent("div", id=re.compile(r"PanelMain"))
        div_id = None
        div_name = None
        playoff_href = None
        if panel:
            sp = panel.find("span", id=re.compile(r"LabelDivisionName"))
            if sp:
                div_name = clean_text(sp.get_text(" "))
            for pa in panel.find_all("a", href=True):
                ph = pa["href"]
                if "Division.aspx?division_id=" in ph:
                    dm = re.search(r"division_id=(\d+)", ph)
                    if dm:
                        div_id = int(dm.group(1))
                elif "Playoff" in ph:
                    playoff_href = ph

        matches.append({
            "season_id": season_id,
            "site_season_label": site_season_label,
            "team_name": team_name,
            "team_id": team_id,
            "logo_src": logo_src,
            "division_id": div_id,
            "division_name": div_name,
            "team_url": urljoin(BASE_URL, href),
            "division_url": f"{ASP_BASE}Division.aspx?division_id={div_id}" if div_id else None,
            "playoff_url": urljoin(BASE_URL, playoff_href) if playoff_href else None,
        })

    if not matches:
        return None
    if len(matches) > 1:
        print(f"WARNING: Multiple Blue Devils matches in {season_id}: {matches}", file=sys.stderr)
    return matches[0]


def cmd_fetch_seasons(args):
    RAW_INDEX_DIR.mkdir(parents=True, exist_ok=True)
    SEASONS_DIR.mkdir(parents=True, exist_ok=True)
    session = make_session()

    manifest = []
    for sid in iter_season_ids():
        dir_name, label, year, term = season_slug(sid)
        stats_url = f"{ASP_BASE}Stats.aspx?season_id={sid}&stats_id={STATS_ID}"
        stats_dest = RAW_INDEX_DIR / f"stats_{sid}.html"
        fetched, _ = fetch_url(session, stats_url, stats_dest, force=args.force)
        if fetched:
            time.sleep(0.1)

        html = stats_dest.read_text(encoding="utf-8")
        info = extract_bluedevils_from_stats_html(html, sid)
        if not info:
            soup = BeautifulSoup(html, "lxml")
            h4 = soup.find("h4")
            site_label = clean_text(h4.get_text(" ")) if h4 else None
            print(f"[{sid}] {label:16s} -> NOT FOUND (site label: {site_label})")
            manifest.append({
                "season_id": sid,
                "dir_name": None,
                "label": label,
                "site_season_label": site_label,
                "year": year,
                "term": term,
                "status": "not_found",
                "stats_url": stats_url,
            })
            continue

        sdir = SEASONS_DIR / dir_name
        raw_dir = sdir / "raw_html"
        raw_dir.mkdir(parents=True, exist_ok=True)

        f1, _ = fetch_url(session, info["team_url"], raw_dir / "team.html", force=args.force)
        if f1:
            time.sleep(0.1)

        if info["division_url"]:
            f2, _ = fetch_url(session, info["division_url"], raw_dir / "division.html", force=args.force)
            if f2:
                time.sleep(0.1)

        if info["playoff_url"]:
            f3, _ = fetch_url(session, info["playoff_url"], raw_dir / "playoff.html", force=args.force)
            if f3:
                time.sleep(0.1)

        playoff_type = None
        if info["playoff_url"]:
            if "PlayoffLose2" in info["playoff_url"]:
                playoff_type = "lose2"
            elif "PlayoffRR" in info["playoff_url"]:
                playoff_type = "round_robin"
            else:
                playoff_type = "other"

        entry = {
            "season_id": sid,
            "dir_name": dir_name,
            "label": label,
            "year": year,
            "term": term,
            "status": "found",
            "stats_url": stats_url,
            "playoff_type": playoff_type,
            **info,
        }
        manifest.append(entry)
        write_json(sdir / "source_manifest.json", entry)
        print(f"[{sid}] {label:16s} -> team={info['team_id']} div={info['division_id']} ({info['division_name']}) playoff={playoff_type}")

    write_json(DATA_DIR / "fetch_manifest.json", manifest)
    found_cnt = sum(1 for m in manifest if m["status"] == "found")
    print(f"\nDone fetch-seasons: {found_cnt}/{len(manifest)} seasons found for Blue Devils.")


def extract_game_ids_from_team_html(html: str) -> list[int]:
    soup = BeautifulSoup(html, "lxml")
    table = soup.find("table", id="ContentPlaceHolder2_GridViewScheduleScore")
    if not table:
        return []
    gids = []
    seen = set()
    for a in table.find_all("a", href=True):
        m = re.search(r"gameid=(\d+)", a["href"], re.I)
        if m:
            gid = int(m.group(1))
            if gid not in seen:
                seen.add(gid)
                gids.append(gid)
    return gids


def cmd_fetch_gamesheets(args):
    manifest_path = DATA_DIR / "fetch_manifest.json"
    if not manifest_path.exists():
        print("Run fetch-seasons first.", file=sys.stderr)
        sys.exit(1)
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    tasks = []
    for m in manifest:
        if m["status"] != "found":
            continue
        sdir = SEASONS_DIR / m["dir_name"]
        team_html = (sdir / "raw_html" / "team.html").read_text(encoding="utf-8")
        gids = extract_game_ids_from_team_html(team_html)
        gs_dir = sdir / "raw_html" / "gamesheets"
        gs_dir.mkdir(parents=True, exist_ok=True)
        for gid in gids:
            url = f"{ASP_BASE}tnhcGameSheetPrint.aspx?gameid={gid}"
            dest = gs_dir / f"{gid}.html"
            if args.force or not (dest.exists() and dest.stat().st_size > 200):
                tasks.append((m["season_id"], gid, url, dest))

    total_gids = sum(
        len(extract_game_ids_from_team_html((SEASONS_DIR / m["dir_name"] / "raw_html" / "team.html").read_text(encoding="utf-8")))
        for m in manifest if m["status"] == "found"
    )
    print(f"Total Blue Devils game sheets across all seasons: {total_gids} (to fetch now: {len(tasks)})")
    if not tasks:
        return

    def worker(item):
        sid, gid, url, dest = item
        s = make_session()
        fetched, nbytes = fetch_url(s, url, dest, force=args.force)
        if fetched:
            time.sleep(0.08)
        return sid, gid, nbytes

    done = 0
    errors = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as ex:
        futs = {ex.submit(worker, t): t for t in tasks}
        for fut in concurrent.futures.as_completed(futs):
            t = futs[fut]
            try:
                sid, gid, nbytes = fut.result()
                done += 1
                if done % 50 == 0 or done == len(tasks):
                    print(f"  Fetched {done}/{len(tasks)} game sheets (last: {sid} game {gid}, {nbytes}B)")
            except Exception as e:
                errors.append((t[0], t[1], str(e)))
                print(f"  ERROR {t[0]} game {t[1]}: {e}", file=sys.stderr)

    print(f"Done fetch-gamesheets: {done} succeeded, {len(errors)} errors.")
    if errors:
        sys.exit(1)


# ---------------------------------------------------------------------------
# Parsing functions (100% offline from raw_html/)
# ---------------------------------------------------------------------------

def parse_team_page(html: str, season_id: str, bd_team_id: int) -> dict:
    soup = BeautifulSoup(html, "lxml")

    # League & Day of week from first <h3>, e.g. "905 - Wednesday | Recreational Group 4"
    league = None
    day_of_week = None
    h3 = soup.find("h3")
    if h3:
        h3_txt = clean_text(h3.get_text(" "))
        left = h3_txt.split("|")[0].strip()
        if " - " in left:
            league, day_of_week = [x.strip() for x in left.split(" - ", 1)]
        else:
            league = left

    # Skaters
    skaters = []
    t_pl = soup.find("table", id="ContentPlaceHolder2_GridViewPlayer")
    if t_pl:
        for tr in t_pl.find_all("tr")[1:]:
            tds = tr.find_all("td")
            if len(tds) < 7:
                continue
            skaters.append({
                "season_id": season_id,
                "team_id": bd_team_id,
                "jersey": clean_text(tds[0].get_text(" ")),
                "player_name": clean_text(tds[1].get_text(" ")),
                "gp": to_int(tds[2].get_text(" ")),
                "g": to_int(tds[3].get_text(" ")),
                "a": to_int(tds[4].get_text(" ")),
                "pts": to_int(tds[5].get_text(" ")),
                "pim": to_int(tds[6].get_text(" ")),
            })

    # Goalies
    goalies = []
    t_g = soup.find("table", id="ContentPlaceHolder2_GridViewGoaltender")
    if t_g:
        for tr in t_g.find_all("tr")[1:]:
            tds = tr.find_all("td")
            if len(tds) < 6:
                continue
            goalies.append({
                "season_id": season_id,
                "team_id": bd_team_id,
                "jersey": clean_text(tds[0].get_text(" ")),
                "player_name": clean_text(tds[1].get_text(" ")),
                "gp": to_int(tds[2].get_text(" ")),
                "ga": to_int(tds[3].get_text(" ")),
                "gaa": to_float(tds[4].get_text(" ")),
                "sho": to_int(tds[5].get_text(" ")),
            })

    # Standings
    standings = []
    t_st = soup.find("table", id="ContentPlaceHolder2_GridViewTeamPos")
    if t_st:
        for tr in t_st.find_all("tr")[1:]:
            tds = tr.find_all("td")
            if len(tds) < 10:
                continue
            tid = extract_team_id(tds[1])
            tname = clean_text(tds[1].get_text(" "))
            gf = to_int(tds[6].get_text(" "))
            ga = to_int(tds[7].get_text(" "))
            diff = to_int(tds[10].get_text(" ")) if len(tds) > 10 else (gf - ga if gf is not None and ga is not None else None)
            standings.append({
                "season_id": season_id,
                "pos": to_int(tds[0].get_text(" ")),
                "team_id": tid,
                "team_name": tname,
                "is_blue_devils": (tid == bd_team_id) or ("blue devil" in tname.lower()),
                "gp": to_int(tds[2].get_text(" ")),
                "w": to_int(tds[3].get_text(" ")),
                "l": to_int(tds[4].get_text(" ")),
                "t": to_int(tds[5].get_text(" ")),
                "gf": gf,
                "ga": ga,
                "pts": to_int(tds[8].get_text(" ")),
                "pim": to_int(tds[9].get_text(" ")),
                "diff": diff,
            })

    # Team Schedule
    schedule = []
    t_sc = soup.find("table", id="ContentPlaceHolder2_GridViewScheduleScore")
    if t_sc:
        for tr in t_sc.find_all("tr")[1:]:
            tds = tr.find_all("td")
            if len(tds) < 7:
                continue
            date_raw = clean_text(tds[0].get_text(" "))
            time_raw = clean_text(tds[1].get_text(" "))
            rink = clean_text(tds[2].get_text(" "))
            home_id = extract_team_id(tds[3])
            home_team = clean_text(tds[3].get_text(" "))
            home_score = to_int(tds[4].get_text(" "))
            away_id = extract_team_id(tds[5])
            away_team = clean_text(tds[5].get_text(" "))
            away_score = to_int(tds[6].get_text(" "))
            gid = extract_game_id(tr)
            schedule.append({
                "game_id": gid,
                "season_id": season_id,
                "date_raw": date_raw,
                "date_iso": infer_schedule_date_iso(date_raw, season_id),
                "time_raw": time_raw,
                "rink": rink,
                "home_team_id": home_id,
                "home_team": home_team,
                "home_score": home_score,
                "away_team_id": away_id,
                "away_team": away_team,
                "away_score": away_score,
            })

    return {
        "league": league,
        "day_of_week": day_of_week,
        "skaters": skaters,
        "goalies": goalies,
        "standings": standings,
        "schedule": schedule,
    }


def parse_division_page(html: str, season_id: str) -> dict:
    soup = BeautifulSoup(html, "lxml")

    # Division schedule
    div_schedule = []
    t_sc = soup.find("table", id="ContentPlaceHolder2_GridViewScheduleScore")
    if t_sc:
        for tr in t_sc.find_all("tr")[1:]:
            tds = tr.find_all("td")
            if len(tds) < 7:
                continue
            date_raw = clean_text(tds[0].get_text(" "))
            div_schedule.append({
                "season_id": season_id,
                "game_id": extract_game_id(tr),
                "date_raw": date_raw,
                "date_iso": infer_schedule_date_iso(date_raw, season_id),
                "time_raw": clean_text(tds[1].get_text(" ")),
                "rink": clean_text(tds[2].get_text(" ")),
                "home_team_id": extract_team_id(tds[3]),
                "home_team": clean_text(tds[3].get_text(" ")),
                "home_score": to_int(tds[4].get_text(" ")),
                "away_team_id": extract_team_id(tds[5]),
                "away_team": clean_text(tds[5].get_text(" ")),
                "away_score": to_int(tds[6].get_text(" ")),
                "status": clean_text(tds[7].get_text(" ")) if len(tds) > 7 else None,
            })

    # Division scoring leaders
    skater_leaders = []
    t_pl = soup.find("table", id="ContentPlaceHolder2_GridViewPlayer")
    if t_pl:
        for tr in t_pl.find_all("tr")[1:]:
            tds = tr.find_all("td")
            if len(tds) < 9:
                continue
            skater_leaders.append({
                "season_id": season_id,
                "pos": to_int(tds[0].get_text(" ")),
                "player_name": clean_text(tds[1].get_text(" ")),
                "jersey": clean_text(tds[2].get_text(" ")),
                "team_id": extract_team_id(tds[3]),
                "team_name": clean_text(tds[3].get_text(" ")),
                "gp": to_int(tds[4].get_text(" ")),
                "g": to_int(tds[5].get_text(" ")),
                "a": to_int(tds[6].get_text(" ")),
                "pts": to_int(tds[7].get_text(" ")),
                "pim": to_int(tds[8].get_text(" ")),
            })

    # Division goalie leaders
    goalie_leaders = []
    t_g = soup.find("table", id="ContentPlaceHolder2_GridViewGoalie")
    if t_g:
        for tr in t_g.find_all("tr")[1:]:
            tds = tr.find_all("td")
            if len(tds) < 8:
                continue
            goalie_leaders.append({
                "season_id": season_id,
                "pos": to_int(tds[0].get_text(" ")),
                "player_name": clean_text(tds[1].get_text(" ")),
                "jersey": clean_text(tds[2].get_text(" ")),
                "team_id": extract_team_id(tds[3]),
                "team_name": clean_text(tds[3].get_text(" ")),
                "gp": to_int(tds[4].get_text(" ")),
                "ga": to_int(tds[5].get_text(" ")),
                "gaa": to_float(tds[6].get_text(" ")),
                "sho": to_int(tds[7].get_text(" ")),
            })

    # Division penalty leaders
    penalty_leaders = []
    t_pn = soup.find("table", id="ContentPlaceHolder2_GridViewPNLT")
    if t_pn:
        for tr in t_pn.find_all("tr")[1:]:
            tds = tr.find_all("td")
            if len(tds) < 6:
                continue
            penalty_leaders.append({
                "season_id": season_id,
                "pos": to_int(tds[0].get_text(" ")),
                "player_name": clean_text(tds[1].get_text(" ")),
                "jersey": clean_text(tds[2].get_text(" ")),
                "team_id": extract_team_id(tds[3]),
                "team_name": clean_text(tds[3].get_text(" ")),
                "gp": to_int(tds[4].get_text(" ")),
                "pim": to_int(tds[5].get_text(" ")),
            })

    return {
        "schedule": div_schedule,
        "leaders": {
            "skaters": skater_leaders,
            "goalies": goalie_leaders,
            "penalties": penalty_leaders,
        },
    }


def _strip_prefix(text: str, prefix: str) -> str:
    t = clean_text(text)
    if t.lower().startswith(prefix.lower()):
        return t[len(prefix):].strip()
    return t


def _norm_jersey(j: str | None) -> str:
    return clean_text(j).upper()


def parse_gamesheet_html(html: str, game_id: int) -> dict:
    soup = BeautifulSoup(html, "lxml")

    def get_id_text(eid: str) -> str:
        el = soup.find(id=eid)
        return clean_text(el.get_text(" ")) if el else ""

    date_raw = get_id_text("lblGameDate")
    home_team = _strip_prefix(get_id_text("lblHomeTeamName"), "Home:")
    away_team = _strip_prefix(get_id_text("lblVisitorTeamName"), "Away:")
    home_goalie = _strip_prefix(get_id_text("lblHomeGoalie"), "Goalie:") or None
    away_goalie = _strip_prefix(get_id_text("lblVisitorGoalie"), "Goalie:") or None
    ref1 = _strip_prefix(get_id_text("lblReferee1"), "Ref:") or None
    ref2 = _strip_prefix(get_id_text("lblReferee2"), "Ref:") or None

    def parse_roster(tid: str) -> list[dict]:
        t = soup.find("table", id=tid)
        if not t:
            return []
        rows = []
        for tr in t.find_all("tr"):
            tds = tr.find_all("td")
            if len(tds) != 6:
                continue
            first = clean_text(tds[0].get_text(" "))
            second = clean_text(tds[1].get_text(" "))
            if first == "#" and second == "Name":
                continue
            if not first and not second:
                continue
            rows.append({
                "jersey": first,
                "player_name": second,
                "g": to_int(tds[2].get_text(" ")) or 0,
                "a": to_int(tds[3].get_text(" ")) or 0,
                "pts": to_int(tds[4].get_text(" ")) or 0,
                "pim": to_int(tds[5].get_text(" ")) or 0,
            })
        return rows

    home_roster = parse_roster("grdHomeRoster")
    away_roster = parse_roster("grdVisitorRoster")

    home_jmap = {_norm_jersey(p["jersey"]): p["player_name"] for p in home_roster if p["jersey"]}
    away_jmap = {_norm_jersey(p["jersey"]): p["player_name"] for p in away_roster if p["jersey"]}

    def resolve_jersey(jmap: dict, jersey: str) -> str | None:
        key = _norm_jersey(jersey)
        if not key:
            return None
        if key in jmap:
            return jmap[key]
        # Try stripping leading zeros if numeric (e.g. '08' vs '8'), except '00' vs '0'
        if key.isdigit() and key != "00":
            stripped = str(int(key))
            if stripped in jmap:
                return jmap[stripped]
        return None

    def parse_scoring(tid: str, jmap: dict) -> list[dict]:
        t = soup.find("table", id=tid)
        if not t:
            return []
        rows = []
        for tr in t.find_all("tr"):
            tds = tr.find_all("td")
            if len(tds) != 5:
                continue
            c0 = clean_text(tds[0].get_text(" "))
            c1 = clean_text(tds[1].get_text(" "))
            if c0 == "Per" and c1 == "Time":
                continue
            scorer_j = clean_text(tds[2].get_text(" "))
            a1_j = clean_text(tds[3].get_text(" ")) or None
            a2_j = clean_text(tds[4].get_text(" ")) or None
            if not c0 and not c1 and not scorer_j:
                continue
            rows.append({
                "period": c0,
                "time_remaining": c1,
                "scorer_jersey": scorer_j,
                "assist1_jersey": a1_j,
                "assist2_jersey": a2_j,
                "scorer_name": resolve_jersey(jmap, scorer_j),
                "assist1_name": resolve_jersey(jmap, a1_j) if a1_j else None,
                "assist2_name": resolve_jersey(jmap, a2_j) if a2_j else None,
            })
        return rows

    def parse_penalties(tid: str, jmap: dict) -> list[dict]:
        t = soup.find("table", id=tid)
        if not t:
            return []
        rows = []
        for tr in t.find_all("tr"):
            tds = tr.find_all("td")
            if len(tds) != 5:
                continue
            c0 = clean_text(tds[0].get_text(" "))
            c1 = clean_text(tds[1].get_text(" "))
            if c0 == "Per" and c1 == "Time":
                continue
            pj = clean_text(tds[2].get_text(" "))
            pim_val = to_int(tds[3].get_text(" "))
            infraction = clean_text(tds[4].get_text(" "))
            if not c0 and not c1 and not pj and not infraction:
                continue
            rows.append({
                "period": c0,
                "time_remaining": c1,
                "player_jersey": pj,
                "player_name": resolve_jersey(jmap, pj),
                "pim": pim_val or 0,
                "infraction": infraction,
            })
        return rows

    return {
        "game_id": game_id,
        "league_banner": get_id_text("lblLeague"),
        "date_raw": date_raw,
        "date_iso": parse_gamesheet_date_iso(date_raw),
        "time_raw": get_id_text("lblScheduleTime"),
        "rink": get_id_text("lblLocation"),
        "status": get_id_text("lblGameStatus"),
        "ref1": ref1,
        "ref2": ref2,
        "home_team": home_team,
        "home_score": to_int(get_id_text("lblHomeScore")),
        "home_goalie": home_goalie,
        "away_team": away_team,
        "away_score": to_int(get_id_text("lblVisitorScore")),
        "away_goalie": away_goalie,
        "home_roster": home_roster,
        "away_roster": away_roster,
        "home_scoring": parse_scoring("grdHomeScoring", home_jmap),
        "away_scoring": parse_scoring("grdVisitorScoring", away_jmap),
        "home_penalties": parse_penalties("grdHomePenalties", home_jmap),
        "away_penalties": parse_penalties("grdVisitorPenalties", away_jmap),
    }


def _compute_bd_result(bd_score: int | None, opp_score: int | None, is_ot: bool = False) -> str | None:
    if bd_score is None or opp_score is None:
        return None
    if bd_score > opp_score:
        return "W"
    if bd_score < opp_score:
        return "OTL" if is_ot else "L"
    return "T"


def parse_playoff_rr(soup: BeautifulSoup, season_id: str, bd_team_id: int) -> dict:
    title_el = soup.find(id="ContentPlaceHolder2_LabelDivisionName")
    title = clean_text(title_el.get_text(" ")) if title_el else ""

    groups_standings = {}
    for gname, tid in [("Group A", "ContentPlaceHolder2_GridViewGroupAStanding"),
                       ("Group B", "ContentPlaceHolder2_GridViewGroupBStanding")]:
        t = soup.find("table", id=tid)
        if not t:
            continue
        rows = []
        for tr in t.find_all("tr")[1:]:
            tds = tr.find_all("td")
            if len(tds) < 10:
                continue
            team_id = extract_team_id(tds[1])
            team_name = clean_text(tds[1].get_text(" "))
            gf = to_int(tds[6].get_text(" "))
            ga = to_int(tds[7].get_text(" "))
            diff = to_int(tds[10].get_text(" ")) if len(tds) > 10 else (gf - ga if gf is not None and ga is not None else None)
            rows.append({
                "season_id": season_id,
                "group_name": gname,
                "pos": to_int(tds[0].get_text(" ")),
                "team_id": team_id,
                "team_name": team_name,
                "is_blue_devils": (team_id == bd_team_id) or ("blue devil" in team_name.lower()),
                "gp": to_int(tds[2].get_text(" ")),
                "w": to_int(tds[3].get_text(" ")),
                "l": to_int(tds[4].get_text(" ")),
                "otl": to_int(tds[5].get_text(" ")),
                "gf": gf,
                "ga": ga,
                "pts": to_int(tds[8].get_text(" ")),
                "pim": to_int(tds[9].get_text(" ")),
                "diff": diff,
            })
        groups_standings[gname] = rows

    slot_meta = {
        "1A": ("Group A Round Robin", "1A"),
        "1B": ("Group A Round Robin", "1B"),
        "1C": ("Group A Round Robin", "1C"),
        "2A": ("Group B Round Robin", "2A"),
        "2B": ("Group B Round Robin", "2B"),
        "2C": ("Group B Round Robin", "2C"),
        "Semi1": ("Semi-Final", "Semi 1"),
        "Semi2": ("Semi-Final", "Semi 2"),
        "Final": ("Final", "Final"),
    }

    games = []
    for div in soup.find_all("div", id=re.compile(r"ContentPlaceHolder2_WebUserControlRRCell(.+)_PanelTeams")):
        m = re.search(r"WebUserControlRRCell(.+)_PanelTeams", div["id"])
        if not m:
            continue
        code = m.group(1)
        prefix = f"ContentPlaceHolder2_WebUserControlRRCell{code}_"
        stage, slot = slot_meta.get(code, ("Playoff", code))

        hl_home = soup.find(id=f"{prefix}HyperLinkHomeTeam")
        hl_away = soup.find(id=f"{prefix}HyperLinkAwayTeam")
        sc_home = soup.find(id=f"{prefix}LabelHomeScore")
        sc_away = soup.find(id=f"{prefix}LabelAwayScore")
        lbl_place = soup.find(id=f"{prefix}LabelPlace")
        lbl_dt = soup.find(id=f"{prefix}LabelDateTime")
        lbl_rink = soup.find(id=f"{prefix}LabelRink")

        home_team = clean_text(hl_home.get_text(" ")) if hl_home else ""
        away_team = clean_text(hl_away.get_text(" ")) if hl_away else ""
        home_id = extract_team_id(hl_home)
        away_id = extract_team_id(hl_away)
        hs, hs_ot = parse_score_and_ot(sc_home.get_text(" ") if sc_home else "")
        as_, as_ot = parse_score_and_ot(sc_away.get_text(" ") if sc_away else "")
        is_ot = hs_ot or as_ot

        bd_home = (home_id == bd_team_id) or ("blue devil" in home_team.lower())
        bd_away = (away_id == bd_team_id) or ("blue devil" in away_team.lower())
        involves_bd = bd_home or bd_away
        bd_res = None
        if bd_home:
            bd_res = _compute_bd_result(hs, as_, is_ot)
        elif bd_away:
            bd_res = _compute_bd_result(as_, hs, is_ot)

        games.append({
            "season_id": season_id,
            "playoff_format": "round_robin",
            "bracket_or_stage": stage,
            "game_slot": slot,
            "date_raw": clean_text(lbl_dt.get_text(" ")) if lbl_dt else "",
            "rink": clean_text(lbl_rink.get_text(" ")) if lbl_rink else "",
            "home_team_id": home_id,
            "home_team": home_team,
            "home_score": hs,
            "away_team_id": away_id,
            "away_team": away_team,
            "away_score": as_,
            "is_ot": is_ot,
            "matchup_label": clean_text(lbl_place.get_text(" ")) if lbl_place else "",
            "involves_blue_devils": involves_bd,
            "bd_result": bd_res,
        })

    return {
        "format": "round_robin",
        "title": title,
        "groups_standings": groups_standings,
        "games": games,
    }


def _extract_lose2_team_cell(td) -> tuple[int | None, str, str]:
    """Parse a team cell like '<a href=...>Blue Devils</a><br/>(6th Place)' -> (team_id, team_name, seed_label)."""
    tid = extract_team_id(td)
    a = td.find("a")
    full_txt = clean_text(td.get_text(" "))
    if a:
        team_name = clean_text(a.get_text(" "))
        seed_label = clean_text(full_txt.replace(team_name, "", 1))
    else:
        # Placeholder slot like "(Loser 6 if 1st loss)" or "Angry Pirates Winner"
        team_name = ""
        seed_label = full_txt
    return tid, team_name, seed_label


def parse_playoff_lose2(soup: BeautifulSoup, season_id: str, bd_team_id: int) -> dict:
    title_el = soup.find(id="ContentPlaceHolder2_LabelDivisionName")
    title = clean_text(title_el.get_text(" ")) if title_el else ""

    brackets = []
    all_games = []

    for pid, default_label in [("ContentPlaceHolder2_PanelGroup1", "Main Bracket"),
                               ("ContentPlaceHolder2_PanelGroup2", "B Division")]:
        panel = soup.find(id=pid)
        if not panel:
            continue
        lbl_span = panel.find("span", id=re.compile(r"LabelDivision[AB]"))
        bracket_name = clean_text(lbl_span.get_text(" ")) if lbl_span else default_label
        table = panel.find("table")
        if not table:
            continue

        headers = [clean_text(th.get_text(" ")) for th in table.find_all("th")]
        tbody = table.find("tbody") or table
        trs = tbody.find_all("tr")
        grid = [tr.find_all("td") for tr in trs]

        def cell_at(r: int, c: int):
            if 0 <= r < len(grid) and 0 <= c < len(grid[r]):
                return grid[r][c]
            return None

        bracket_games = []
        for r, row in enumerate(grid):
            for c, td in enumerate(row):
                # Game number cell has <span style="...border-style: solid...">N</span>
                sp = td.find("span", style=re.compile(r"border", re.I))
                if not sp:
                    continue
                gnum = clean_text(sp.get_text(" "))
                if not gnum.isdigit():
                    continue
                if c == 0:
                    continue

                info_td = cell_at(r, c - 1)
                date_raw = ""
                rink = ""
                if info_td:
                    parts = [clean_text(x) for x in info_td.stripped_strings]
                    if len(parts) >= 2:
                        date_raw, rink = parts[0], " ".join(parts[1:])
                    elif len(parts) == 1:
                        date_raw = parts[0]

                # Find nearest team cell above r in col c-1 (must have <p> or <a> or non-empty text with score div in col c)
                top_r = None
                for rr in range(r - 1, -1, -1):
                    t_td = cell_at(rr, c - 1)
                    s_td = cell_at(rr, c)
                    if t_td and clean_text(t_td.get_text(" ")) and s_td and s_td.find("div"):
                        top_r = rr
                        break
                    # Also handle "if needed" unplayed Game 7/13 slots without a <div>
                    if t_td and clean_text(t_td.get_text(" ")) and (t_td.find("p") or "(" in t_td.get_text()):
                        if not (s_td and s_td.find("span", style=re.compile(r"border", re.I))):
                            top_r = rr
                            break

                bot_r = None
                for rr in range(r + 1, len(grid)):
                    t_td = cell_at(rr, c - 1)
                    s_td = cell_at(rr, c)
                    if t_td and clean_text(t_td.get_text(" ")) and s_td and s_td.find("div"):
                        bot_r = rr
                        break
                    if t_td and clean_text(t_td.get_text(" ")) and (t_td.find("p") or "(" in t_td.get_text() or "winner" in t_td.get_text().lower()):
                        if not (s_td and s_td.find("span", style=re.compile(r"border", re.I))):
                            bot_r = rr
                            break

                t1_id, t1_name, t1_seed = _extract_lose2_team_cell(cell_at(top_r, c - 1)) if top_r is not None else (None, "", "")
                t2_id, t2_name, t2_seed = _extract_lose2_team_cell(cell_at(bot_r, c - 1)) if bot_r is not None else (None, "", "")

                s1_td = cell_at(top_r, c) if top_r is not None else None
                s2_td = cell_at(bot_r, c) if bot_r is not None else None
                s1, s1_ot = parse_score_and_ot(s1_td.get_text(" ") if s1_td else "")
                s2, s2_ot = parse_score_and_ot(s2_td.get_text(" ") if s2_td else "")
                is_ot = s1_ot or s2_ot

                round_idx = (c - 1) // 2
                round_label = headers[round_idx] if round_idx < len(headers) else f"Round {round_idx + 1}"

                bd_t1 = (t1_id == bd_team_id) or ("blue devil" in t1_name.lower())
                bd_t2 = (t2_id == bd_team_id) or ("blue devil" in t2_name.lower())
                involves_bd = bd_t1 or bd_t2
                bd_res = None
                if bd_t1:
                    bd_res = _compute_bd_result(s1, s2, is_ot)
                elif bd_t2:
                    bd_res = _compute_bd_result(s2, s1, is_ot)

                # Skip unplayed "if needed" placeholder games where neither score nor team link exists
                played = (s1 is not None and s2 is not None)
                matchup_label = " vs ".join([x for x in [t1_seed, t2_seed] if x])

                game_obj = {
                    "season_id": season_id,
                    "playoff_format": "lose2",
                    "bracket_or_stage": f"{bracket_name} - {round_label}",
                    "game_slot": f"Game {gnum}",
                    "game_number": int(gnum),
                    "date_raw": date_raw,
                    "rink": rink,
                    "home_team_id": t1_id,
                    "home_team": t1_name,
                    "home_score": s1,
                    "away_team_id": t2_id,
                    "away_team": t2_name,
                    "away_score": s2,
                    "is_ot": is_ot,
                    "played": played,
                    "matchup_label": matchup_label,
                    "involves_blue_devils": involves_bd,
                    "bd_result": bd_res,
                }
                bracket_games.append(game_obj)

        bracket_games.sort(key=lambda g: g["game_number"])
        brackets.append({
            "bracket_name": bracket_name,
            "rounds": headers,
            "games": bracket_games,
        })
        all_games.extend(bracket_games)

    return {
        "format": "lose2",
        "title": title,
        "brackets": brackets,
        "games": all_games,
    }


def parse_playoff_page(path: Path, playoff_type: str | None, season_id: str, bd_team_id: int) -> dict:
    if not playoff_type or not path.exists():
        return {
            "format": "none",
            "title": "",
            "games": [],
            "blue_devils_games": [],
            "blue_devils_record": {"gp": 0, "w": 0, "l": 0, "otl": 0, "t": 0, "gf": 0, "ga": 0},
        }
    soup = BeautifulSoup(path.read_text(encoding="utf-8"), "lxml")
    if playoff_type == "round_robin":
        res = parse_playoff_rr(soup, season_id, bd_team_id)
    elif playoff_type == "lose2":
        res = parse_playoff_lose2(soup, season_id, bd_team_id)
    else:
        res = {"format": playoff_type, "title": "", "games": []}

    bd_games = [g for g in res["games"] if g["involves_blue_devils"] and g["home_score"] is not None and g["away_score"] is not None]
    w = sum(1 for g in bd_games if g["bd_result"] == "W")
    l = sum(1 for g in bd_games if g["bd_result"] == "L")
    otl = sum(1 for g in bd_games if g["bd_result"] == "OTL")
    t = sum(1 for g in bd_games if g["bd_result"] == "T")
    gf = 0
    ga = 0
    for g in bd_games:
        bd_home = (g["home_team_id"] == bd_team_id) or ("blue devil" in g["home_team"].lower())
        gf += g["home_score"] if bd_home else g["away_score"]
        ga += g["away_score"] if bd_home else g["home_score"]

    res["blue_devils_games"] = bd_games
    res["blue_devils_record"] = {"gp": len(bd_games), "w": w, "l": l, "otl": otl, "t": t, "gf": gf, "ga": ga}
    return res


# ---------------------------------------------------------------------------
# SQLite database builder
# ---------------------------------------------------------------------------

SCHEMA_SQL = """
PRAGMA foreign_keys = OFF;

DROP VIEW IF EXISTS v_player_career_stats;
DROP VIEW IF EXISTS v_goalie_career_stats;
DROP VIEW IF EXISTS v_opponent_h2h;
DROP VIEW IF EXISTS v_season_summary;

DROP TABLE IF EXISTS playoff_games;
DROP TABLE IF EXISTS playoff_standings;
DROP TABLE IF EXISTS game_penalties;
DROP TABLE IF EXISTS game_goals;
DROP TABLE IF EXISTS game_player_stats;
DROP TABLE IF EXISTS games;
DROP TABLE IF EXISTS division_schedule;
DROP TABLE IF EXISTS division_leaders;
DROP TABLE IF EXISTS goalie_season_stats;
DROP TABLE IF EXISTS player_season_stats;
DROP TABLE IF EXISTS standings;
DROP TABLE IF EXISTS seasons;

CREATE TABLE seasons (
    season_id TEXT PRIMARY KEY,
    dir_name TEXT,
    label TEXT NOT NULL,
    site_season_label TEXT,
    year INTEGER NOT NULL,
    term TEXT NOT NULL,
    source_site TEXT NOT NULL,
    status TEXT NOT NULL,
    league TEXT,
    day_of_week TEXT,
    division_id INTEGER,
    division_name TEXT,
    team_id INTEGER,
    team_name TEXT,
    playoff_format TEXT,
    standing_pos INTEGER,
    division_teams INTEGER,
    gp INTEGER,
    w INTEGER,
    l INTEGER,
    t INTEGER,
    gf INTEGER,
    ga INTEGER,
    pts INTEGER,
    pim INTEGER,
    diff INTEGER,
    gamesheets_count INTEGER,
    playoff_gp INTEGER,
    playoff_w INTEGER,
    playoff_l INTEGER,
    playoff_otl INTEGER,
    playoff_t INTEGER,
    playoff_gf INTEGER,
    playoff_ga INTEGER,
    stats_url TEXT,
    team_url TEXT,
    division_url TEXT,
    playoff_url TEXT
);

CREATE TABLE standings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    season_id TEXT NOT NULL,
    pos INTEGER,
    team_id INTEGER,
    team_name TEXT NOT NULL,
    is_blue_devils INTEGER NOT NULL,
    gp INTEGER,
    w INTEGER,
    l INTEGER,
    t INTEGER,
    gf INTEGER,
    ga INTEGER,
    pts INTEGER,
    pim INTEGER,
    diff INTEGER
);
CREATE INDEX idx_standings_season ON standings(season_id);

CREATE TABLE player_season_stats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    season_id TEXT NOT NULL,
    team_id INTEGER,
    jersey TEXT,
    player_name TEXT NOT NULL,
    gp INTEGER,
    g INTEGER,
    a INTEGER,
    pts INTEGER,
    pim INTEGER
);
CREATE INDEX idx_player_season_name ON player_season_stats(player_name);
CREATE INDEX idx_player_season_sid ON player_season_stats(season_id);

CREATE TABLE goalie_season_stats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    season_id TEXT NOT NULL,
    team_id INTEGER,
    jersey TEXT,
    player_name TEXT NOT NULL,
    gp INTEGER,
    ga INTEGER,
    gaa REAL,
    sho INTEGER
);
CREATE INDEX idx_goalie_season_name ON goalie_season_stats(player_name);

CREATE TABLE division_leaders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    season_id TEXT NOT NULL,
    category TEXT NOT NULL,
    pos INTEGER,
    jersey TEXT,
    player_name TEXT NOT NULL,
    team_id INTEGER,
    team_name TEXT,
    gp INTEGER,
    g INTEGER,
    a INTEGER,
    pts INTEGER,
    pim INTEGER,
    ga INTEGER,
    gaa REAL,
    sho INTEGER
);
CREATE INDEX idx_div_leaders_sid ON division_leaders(season_id, category);

CREATE TABLE division_schedule (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    season_id TEXT NOT NULL,
    game_id INTEGER,
    date_iso TEXT,
    date_raw TEXT,
    time_raw TEXT,
    rink TEXT,
    home_team_id INTEGER,
    home_team TEXT,
    home_score INTEGER,
    away_team_id INTEGER,
    away_team TEXT,
    away_score INTEGER,
    status TEXT
);
CREATE INDEX idx_div_sched_sid ON division_schedule(season_id);

CREATE TABLE games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER,
    season_id TEXT NOT NULL,
    date_iso TEXT,
    date_raw TEXT,
    time_raw TEXT,
    rink TEXT,
    status TEXT,
    league_banner TEXT,
    ref1 TEXT,
    ref2 TEXT,
    home_team_id INTEGER,
    home_team TEXT,
    home_score INTEGER,
    away_team_id INTEGER,
    away_team TEXT,
    away_score INTEGER,
    is_blue_devils_home INTEGER,
    opponent_id INTEGER,
    opponent_name TEXT,
    bd_score INTEGER,
    opp_score INTEGER,
    result TEXT,
    home_goalie TEXT,
    away_goalie TEXT,
    bd_goalie TEXT,
    has_gamesheet INTEGER NOT NULL
);
CREATE INDEX idx_games_sid ON games(season_id);
CREATE INDEX idx_games_gid ON games(game_id);
CREATE INDEX idx_games_opp ON games(opponent_name);

CREATE TABLE game_player_stats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    season_id TEXT NOT NULL,
    date_iso TEXT,
    side TEXT NOT NULL,
    team_name TEXT,
    is_blue_devils INTEGER NOT NULL,
    jersey TEXT,
    player_name TEXT NOT NULL,
    g INTEGER,
    a INTEGER,
    pts INTEGER,
    pim INTEGER
);
CREATE INDEX idx_gps_game ON game_player_stats(game_id);
CREATE INDEX idx_gps_player ON game_player_stats(player_name, is_blue_devils);

CREATE TABLE game_goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    season_id TEXT NOT NULL,
    side TEXT NOT NULL,
    team_name TEXT,
    is_blue_devils INTEGER NOT NULL,
    period TEXT,
    time_remaining TEXT,
    scorer_jersey TEXT,
    assist1_jersey TEXT,
    assist2_jersey TEXT,
    scorer_name TEXT,
    assist1_name TEXT,
    assist2_name TEXT
);
CREATE INDEX idx_goals_game ON game_goals(game_id);
CREATE INDEX idx_goals_scorer ON game_goals(scorer_name, is_blue_devils);

CREATE TABLE game_penalties (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    season_id TEXT NOT NULL,
    side TEXT NOT NULL,
    team_name TEXT,
    is_blue_devils INTEGER NOT NULL,
    period TEXT,
    time_remaining TEXT,
    player_jersey TEXT,
    player_name TEXT,
    pim INTEGER,
    infraction TEXT
);
CREATE INDEX idx_pen_game ON game_penalties(game_id);

CREATE TABLE playoff_standings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    season_id TEXT NOT NULL,
    group_name TEXT,
    pos INTEGER,
    team_id INTEGER,
    team_name TEXT,
    is_blue_devils INTEGER NOT NULL,
    gp INTEGER,
    w INTEGER,
    l INTEGER,
    otl INTEGER,
    gf INTEGER,
    ga INTEGER,
    pts INTEGER,
    pim INTEGER,
    diff INTEGER
);
CREATE INDEX idx_po_stand_sid ON playoff_standings(season_id);

CREATE TABLE playoff_games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    season_id TEXT NOT NULL,
    playoff_format TEXT,
    bracket_or_stage TEXT,
    game_slot TEXT,
    date_raw TEXT,
    rink TEXT,
    home_team_id INTEGER,
    home_team TEXT,
    home_score INTEGER,
    away_team_id INTEGER,
    away_team TEXT,
    away_score INTEGER,
    is_ot INTEGER NOT NULL,
    matchup_label TEXT,
    involves_blue_devils INTEGER NOT NULL,
    bd_result TEXT
);
CREATE INDEX idx_po_games_sid ON playoff_games(season_id);

CREATE VIEW v_player_career_stats AS
SELECT
    player_name,
    COUNT(DISTINCT season_id) AS seasons,
    MIN(season_id) AS first_season,
    MAX(season_id) AS last_season,
    SUM(COALESCE(gp, 0)) AS gp,
    SUM(COALESCE(g, 0)) AS g,
    SUM(COALESCE(a, 0)) AS a,
    SUM(COALESCE(pts, 0)) AS pts,
    SUM(COALESCE(pim, 0)) AS pim,
    ROUND(CAST(SUM(COALESCE(pts, 0)) AS REAL) / NULLIF(SUM(COALESCE(gp, 0)), 0), 3) AS ppg
FROM player_season_stats
WHERE COALESCE(gp, 0) > 0
GROUP BY player_name
ORDER BY pts DESC, g DESC;

CREATE VIEW v_goalie_career_stats AS
SELECT
    player_name,
    COUNT(DISTINCT season_id) AS seasons,
    MIN(season_id) AS first_season,
    MAX(season_id) AS last_season,
    SUM(COALESCE(gp, 0)) AS gp,
    SUM(COALESCE(ga, 0)) AS ga,
    ROUND(CAST(SUM(COALESCE(ga, 0)) AS REAL) / NULLIF(SUM(COALESCE(gp, 0)), 0), 3) AS gaa,
    SUM(COALESCE(sho, 0)) AS sho
FROM goalie_season_stats
WHERE COALESCE(gp, 0) > 0
GROUP BY player_name
ORDER BY gp DESC, gaa ASC;

CREATE VIEW v_opponent_h2h AS
SELECT
    opponent_name,
    COUNT(*) AS gp,
    SUM(CASE WHEN result = 'W' THEN 1 ELSE 0 END) AS w,
    SUM(CASE WHEN result = 'L' THEN 1 ELSE 0 END) AS l,
    SUM(CASE WHEN result = 'T' THEN 1 ELSE 0 END) AS t,
    SUM(COALESCE(bd_score, 0)) AS gf,
    SUM(COALESCE(opp_score, 0)) AS ga,
    SUM(COALESCE(bd_score, 0)) - SUM(COALESCE(opp_score, 0)) AS diff
FROM games
WHERE result IN ('W', 'L', 'T')
GROUP BY opponent_name
ORDER BY gp DESC, w DESC;

CREATE VIEW v_season_summary AS
SELECT
    season_id, label, division_name, status,
    standing_pos, division_teams,
    gp, w, l, t, gf, ga, pts, diff, pim,
    playoff_format, playoff_gp, playoff_w, playoff_l, playoff_otl, playoff_gf, playoff_ga
FROM seasons
ORDER BY season_id;
"""


def cmd_parse(args):
    manifest_path = DATA_DIR / "fetch_manifest.json"
    if not manifest_path.exists():
        print("Run fetch-seasons first.", file=sys.stderr)
        sys.exit(1)
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    if DB_PATH.exists():
        DB_PATH.unlink()
    conn = sqlite3.connect(DB_PATH)
    conn.executescript(SCHEMA_SQL)
    cur = conn.cursor()

    seasons_index = []

    for m in manifest:
        sid = m["season_id"]
        if m["status"] != "found":
            row = {
                "season_id": sid,
                "dir_name": None,
                "label": m["label"],
                "site_season_label": m.get("site_season_label"),
                "year": m["year"],
                "term": m["term"],
                "source_site": "historical_tnhl",
                "status": "not_found",
                "league": None,
                "day_of_week": None,
                "division_id": None,
                "division_name": None,
                "team_id": None,
                "team_name": None,
                "playoff_format": None,
                "standing_pos": None,
                "division_teams": None,
                "gp": None, "w": None, "l": None, "t": None,
                "gf": None, "ga": None, "pts": None, "pim": None, "diff": None,
                "gamesheets_count": 0,
                "playoff_gp": 0, "playoff_w": 0, "playoff_l": 0, "playoff_otl": 0, "playoff_t": 0,
                "playoff_gf": 0, "playoff_ga": 0,
                "stats_url": m.get("stats_url"),
                "team_url": None, "division_url": None, "playoff_url": None,
            }
            seasons_index.append(row)
            cur.execute(
                """INSERT INTO seasons VALUES (
                    :season_id, :dir_name, :label, :site_season_label, :year, :term, :source_site,
                    :status, :league, :day_of_week, :division_id, :division_name, :team_id, :team_name,
                    :playoff_format, :standing_pos, :division_teams, :gp, :w, :l, :t, :gf, :ga, :pts,
                    :pim, :diff, :gamesheets_count, :playoff_gp, :playoff_w, :playoff_l, :playoff_otl,
                    :playoff_t, :playoff_gf, :playoff_ga, :stats_url, :team_url, :division_url, :playoff_url
                )""",
                row,
            )
            continue

        sdir = SEASONS_DIR / m["dir_name"]
        raw_dir = sdir / "raw_html"
        bd_team_id = m["team_id"]

        team_data = parse_team_page((raw_dir / "team.html").read_text(encoding="utf-8"), sid, bd_team_id)
        div_data = parse_division_page((raw_dir / "division.html").read_text(encoding="utf-8"), sid)
        po_data = parse_playoff_page(raw_dir / "playoff.html", m.get("playoff_type"), sid, bd_team_id)

        # Enrich schedule with game sheets
        game_logs = []
        game_logs_flat = []
        player_game_logs_flat = []
        gs_count = 0

        for sched in team_data["schedule"]:
            gid = sched["game_id"]
            gs = None
            if gid is not None:
                gs_path = raw_dir / "gamesheets" / f"{gid}.html"
                if gs_path.exists():
                    gs = parse_gamesheet_html(gs_path.read_text(encoding="utf-8"), gid)
                    gs_count += 1

            is_bye = ("bye" in (sched["rink"] or "").lower())
            is_bd_home = (sched["home_team_id"] == bd_team_id) or ("blue devil" in sched["home_team"].lower())

            home_score = gs["home_score"] if (gs and gs["home_score"] is not None) else sched["home_score"]
            away_score = gs["away_score"] if (gs and gs["away_score"] is not None) else sched["away_score"]
            home_team = sched["home_team"] or (gs["home_team"] if gs else "")
            away_team = sched["away_team"] or (gs["away_team"] if gs else "")

            opp_id = sched["away_team_id"] if is_bd_home else sched["home_team_id"]
            opp_name = away_team if is_bd_home else home_team
            bd_score = home_score if is_bd_home else away_score
            opp_score = away_score if is_bd_home else home_score

            if is_bye:
                result = "BYE"
                status = "Bye Week"
            elif bd_score is not None and opp_score is not None:
                result = _compute_bd_result(bd_score, opp_score)
                status = gs["status"] if gs else "Final"
            else:
                result = "UNPLAYED"
                status = "Unplayed/Cancelled"

            date_iso = (gs["date_iso"] if gs and gs["date_iso"] else sched["date_iso"])
            date_raw = (gs["date_raw"] if gs and gs["date_raw"] else sched["date_raw"])
            time_raw = (gs["time_raw"] if gs and gs["time_raw"] else sched["time_raw"])
            rink = (gs["rink"] if gs and gs["rink"] else sched["rink"])
            home_goalie = gs["home_goalie"] if gs else None
            away_goalie = gs["away_goalie"] if gs else None
            bd_goalie = home_goalie if is_bd_home else away_goalie

            full_game = {
                "game_id": gid,
                "season_id": sid,
                "date_iso": date_iso,
                "date_raw": date_raw,
                "time_raw": time_raw,
                "rink": rink,
                "status": status,
                "league_banner": gs["league_banner"] if gs else None,
                "ref1": gs["ref1"] if gs else None,
                "ref2": gs["ref2"] if gs else None,
                "home_team_id": sched["home_team_id"],
                "home_team": home_team,
                "home_score": home_score,
                "away_team_id": sched["away_team_id"],
                "away_team": away_team,
                "away_score": away_score,
                "is_blue_devils_home": is_bd_home,
                "opponent_id": opp_id,
                "opponent_name": opp_name,
                "bd_score": bd_score,
                "opp_score": opp_score,
                "result": result,
                "home_goalie": home_goalie,
                "away_goalie": away_goalie,
                "bd_goalie": bd_goalie,
                "has_gamesheet": gs is not None,
                "home_roster": gs["home_roster"] if gs else [],
                "away_roster": gs["away_roster"] if gs else [],
                "home_scoring": gs["home_scoring"] if gs else [],
                "away_scoring": gs["away_scoring"] if gs else [],
                "home_penalties": gs["home_penalties"] if gs else [],
                "away_penalties": gs["away_penalties"] if gs else [],
            }
            game_logs.append(full_game)

            flat_game = {k: full_game[k] for k in [
                "game_id", "season_id", "date_iso", "date_raw", "time_raw", "rink", "status",
                "home_team_id", "home_team", "home_score", "away_team_id", "away_team", "away_score",
                "is_blue_devils_home", "opponent_id", "opponent_name", "bd_score", "opp_score",
                "result", "bd_goalie", "home_goalie", "away_goalie", "ref1", "ref2", "has_gamesheet"
            ]}
            game_logs_flat.append(flat_game)

            # Insert game into SQLite
            cur.execute(
                """INSERT INTO games (
                    game_id, season_id, date_iso, date_raw, time_raw, rink, status, league_banner,
                    ref1, ref2, home_team_id, home_team, home_score, away_team_id, away_team, away_score,
                    is_blue_devils_home, opponent_id, opponent_name, bd_score, opp_score, result,
                    home_goalie, away_goalie, bd_goalie, has_gamesheet
                ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (
                    gid, sid, date_iso, date_raw, time_raw, rink, status, full_game["league_banner"],
                    full_game["ref1"], full_game["ref2"], sched["home_team_id"], home_team, home_score,
                    sched["away_team_id"], away_team, away_score, int(is_bd_home), opp_id, opp_name,
                    bd_score, opp_score, result, home_goalie, away_goalie, bd_goalie, int(gs is not None)
                ),
            )

            if gs is not None:
                for side, roster, scoring, penalties, tname, is_bd in [
                    ("home", gs["home_roster"], gs["home_scoring"], gs["home_penalties"], home_team, is_bd_home),
                    ("away", gs["away_roster"], gs["away_scoring"], gs["away_penalties"], away_team, not is_bd_home),
                ]:
                    for p in roster:
                        cur.execute(
                            """INSERT INTO game_player_stats
                            (game_id, season_id, date_iso, side, team_name, is_blue_devils, jersey, player_name, g, a, pts, pim)
                            VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
                            (gid, sid, date_iso, side, tname, int(is_bd), p["jersey"], p["player_name"], p["g"], p["a"], p["pts"], p["pim"]),
                        )
                        if is_bd:
                            player_game_logs_flat.append({
                                "game_id": gid,
                                "season_id": sid,
                                "date_iso": date_iso,
                                "opponent_name": opp_name,
                                "result": result,
                                "jersey": p["jersey"],
                                "player_name": p["player_name"],
                                "g": p["g"],
                                "a": p["a"],
                                "pts": p["pts"],
                                "pim": p["pim"],
                            })
                    for gl in scoring:
                        cur.execute(
                            """INSERT INTO game_goals
                            (game_id, season_id, side, team_name, is_blue_devils, period, time_remaining,
                             scorer_jersey, assist1_jersey, assist2_jersey, scorer_name, assist1_name, assist2_name)
                            VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                            (gid, sid, side, tname, int(is_bd), gl["period"], gl["time_remaining"],
                             gl["scorer_jersey"], gl["assist1_jersey"], gl["assist2_jersey"],
                             gl["scorer_name"], gl["assist1_name"], gl["assist2_name"]),
                        )
                    for pn in penalties:
                        cur.execute(
                            """INSERT INTO game_penalties
                            (game_id, season_id, side, team_name, is_blue_devils, period, time_remaining,
                             player_jersey, player_name, pim, infraction)
                            VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                            (gid, sid, side, tname, int(is_bd), pn["period"], pn["time_remaining"],
                             pn["player_jersey"], pn["player_name"], pn["pim"], pn["infraction"]),
                        )

        # Find Blue Devils standing row
        bd_st = next((r for r in team_data["standings"] if r["is_blue_devils"]), None)
        po_rec = po_data["blue_devils_record"]
        season_status = "played" if (bd_st and (bd_st["gp"] or 0) > 0) else "cancelled_no_games"

        metadata = {
            "season_id": sid,
            "dir_name": m["dir_name"],
            "label": m["label"],
            "site_season_label": m.get("site_season_label"),
            "year": m["year"],
            "term": m["term"],
            "source_site": "historical_tnhl",
            "status": season_status,
            "league": team_data["league"],
            "day_of_week": team_data["day_of_week"],
            "division_id": m["division_id"],
            "division_name": m["division_name"],
            "team_id": bd_team_id,
            "team_name": m["team_name"],
            "logo_src": m.get("logo_src"),
            "playoff_format": po_data["format"],
            "regular_season_record": {
                "standing_pos": bd_st["pos"] if bd_st else None,
                "division_teams": len(team_data["standings"]) if team_data["standings"] else 0,
                "gp": bd_st["gp"] if bd_st else 0,
                "w": bd_st["w"] if bd_st else 0,
                "l": bd_st["l"] if bd_st else 0,
                "t": bd_st["t"] if bd_st else 0,
                "gf": bd_st["gf"] if bd_st else 0,
                "ga": bd_st["ga"] if bd_st else 0,
                "pts": bd_st["pts"] if bd_st else 0,
                "pim": bd_st["pim"] if bd_st else 0,
                "diff": bd_st["diff"] if bd_st else 0,
            },
            "gamesheets_count": gs_count,
            "playoff_record": po_rec,
            "source_urls": {
                "stats": m.get("stats_url"),
                "team": m.get("team_url"),
                "division": m.get("division_url"),
                "playoff": m.get("playoff_url"),
            },
        }

        # Write per-season JSON & CSV files
        write_json(sdir / "metadata.json", metadata)
        write_json(sdir / "team_roster_stats.json", team_data["skaters"])
        write_csv(sdir / "team_roster_stats.csv",
                  ["season_id", "team_id", "jersey", "player_name", "gp", "g", "a", "pts", "pim"],
                  team_data["skaters"])

        write_json(sdir / "team_goalie_stats.json", team_data["goalies"])
        write_csv(sdir / "team_goalie_stats.csv",
                  ["season_id", "team_id", "jersey", "player_name", "gp", "ga", "gaa", "sho"],
                  team_data["goalies"])

        write_json(sdir / "standings.json", team_data["standings"])
        write_csv(sdir / "standings.csv",
                  ["season_id", "pos", "team_id", "team_name", "is_blue_devils", "gp", "w", "l", "t", "gf", "ga", "pts", "pim", "diff"],
                  team_data["standings"])

        write_json(sdir / "division_leaders.json", div_data["leaders"])
        write_json(sdir / "division_schedule.json", div_data["schedule"])

        write_json(sdir / "game_logs.json", game_logs)
        write_csv(sdir / "game_logs.csv", [
            "game_id", "season_id", "date_iso", "date_raw", "time_raw", "rink", "status",
            "home_team_id", "home_team", "home_score", "away_team_id", "away_team", "away_score",
            "is_blue_devils_home", "opponent_id", "opponent_name", "bd_score", "opp_score",
            "result", "bd_goalie", "home_goalie", "away_goalie", "ref1", "ref2", "has_gamesheet"
        ], game_logs_flat)

        write_csv(sdir / "player_game_logs.csv", [
            "game_id", "season_id", "date_iso", "opponent_name", "result",
            "jersey", "player_name", "g", "a", "pts", "pim"
        ], player_game_logs_flat)

        write_json(sdir / "playoff_results.json", po_data)
        write_csv(sdir / "playoff_games.csv", [
            "season_id", "playoff_format", "bracket_or_stage", "game_slot", "date_raw", "rink",
            "home_team_id", "home_team", "home_score", "away_team_id", "away_team", "away_score",
            "is_ot", "matchup_label", "involves_blue_devils", "bd_result"
        ], po_data["games"])

        # Insert per-season summary & relational rows into SQLite
        idx_row = {
            "season_id": sid,
            "dir_name": m["dir_name"],
            "label": m["label"],
            "site_season_label": m.get("site_season_label"),
            "year": m["year"],
            "term": m["term"],
            "source_site": "historical_tnhl",
            "status": season_status,
            "league": team_data["league"],
            "day_of_week": team_data["day_of_week"],
            "division_id": m["division_id"],
            "division_name": m["division_name"],
            "team_id": bd_team_id,
            "team_name": m["team_name"],
            "playoff_format": po_data["format"],
            "standing_pos": bd_st["pos"] if bd_st else None,
            "division_teams": len(team_data["standings"]) if team_data["standings"] else 0,
            "gp": bd_st["gp"] if bd_st else 0,
            "w": bd_st["w"] if bd_st else 0,
            "l": bd_st["l"] if bd_st else 0,
            "t": bd_st["t"] if bd_st else 0,
            "gf": bd_st["gf"] if bd_st else 0,
            "ga": bd_st["ga"] if bd_st else 0,
            "pts": bd_st["pts"] if bd_st else 0,
            "pim": bd_st["pim"] if bd_st else 0,
            "diff": bd_st["diff"] if bd_st else 0,
            "gamesheets_count": gs_count,
            "playoff_gp": po_rec["gp"],
            "playoff_w": po_rec["w"],
            "playoff_l": po_rec["l"],
            "playoff_otl": po_rec["otl"],
            "playoff_t": po_rec["t"],
            "playoff_gf": po_rec["gf"],
            "playoff_ga": po_rec["ga"],
            "stats_url": m.get("stats_url"),
            "team_url": m.get("team_url"),
            "division_url": m.get("division_url"),
            "playoff_url": m.get("playoff_url"),
        }
        seasons_index.append(idx_row)
        cur.execute(
            """INSERT INTO seasons VALUES (
                :season_id, :dir_name, :label, :site_season_label, :year, :term, :source_site,
                :status, :league, :day_of_week, :division_id, :division_name, :team_id, :team_name,
                :playoff_format, :standing_pos, :division_teams, :gp, :w, :l, :t, :gf, :ga, :pts,
                :pim, :diff, :gamesheets_count, :playoff_gp, :playoff_w, :playoff_l, :playoff_otl,
                :playoff_t, :playoff_gf, :playoff_ga, :stats_url, :team_url, :division_url, :playoff_url
            )""",
            idx_row,
        )

        for r in team_data["standings"]:
            cur.execute(
                """INSERT INTO standings (season_id, pos, team_id, team_name, is_blue_devils, gp, w, l, t, gf, ga, pts, pim, diff)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (sid, r["pos"], r["team_id"], r["team_name"], int(r["is_blue_devils"]),
                 r["gp"], r["w"], r["l"], r["t"], r["gf"], r["ga"], r["pts"], r["pim"], r["diff"]),
            )
        for p in team_data["skaters"]:
            cur.execute(
                """INSERT INTO player_season_stats (season_id, team_id, jersey, player_name, gp, g, a, pts, pim)
                VALUES (?,?,?,?,?,?,?,?,?)""",
                (sid, bd_team_id, p["jersey"], p["player_name"], p["gp"], p["g"], p["a"], p["pts"], p["pim"]),
            )
        for g in team_data["goalies"]:
            cur.execute(
                """INSERT INTO goalie_season_stats (season_id, team_id, jersey, player_name, gp, ga, gaa, sho)
                VALUES (?,?,?,?,?,?,?,?)""",
                (sid, bd_team_id, g["jersey"], g["player_name"], g["gp"], g["ga"], g["gaa"], g["sho"]),
            )
        for p in div_data["leaders"]["skaters"]:
            cur.execute(
                """INSERT INTO division_leaders (season_id, category, pos, jersey, player_name, team_id, team_name, gp, g, a, pts, pim)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
                (sid, "skaters", p["pos"], p["jersey"], p["player_name"], p["team_id"], p["team_name"],
                 p["gp"], p["g"], p["a"], p["pts"], p["pim"]),
            )
        for g in div_data["leaders"]["goalies"]:
            cur.execute(
                """INSERT INTO division_leaders (season_id, category, pos, jersey, player_name, team_id, team_name, gp, ga, gaa, sho)
                VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                (sid, "goalies", g["pos"], g["jersey"], g["player_name"], g["team_id"], g["team_name"],
                 g["gp"], g["ga"], g["gaa"], g["sho"]),
            )
        for pn in div_data["leaders"]["penalties"]:
            cur.execute(
                """INSERT INTO division_leaders (season_id, category, pos, jersey, player_name, team_id, team_name, gp, pim)
                VALUES (?,?,?,?,?,?,?,?,?)""",
                (sid, "penalties", pn["pos"], pn["jersey"], pn["player_name"], pn["team_id"], pn["team_name"],
                 pn["gp"], pn["pim"]),
            )
        for ds in div_data["schedule"]:
            cur.execute(
                """INSERT INTO division_schedule (season_id, game_id, date_iso, date_raw, time_raw, rink,
                    home_team_id, home_team, home_score, away_team_id, away_team, away_score, status)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (sid, ds["game_id"], ds["date_iso"], ds["date_raw"], ds["time_raw"], ds["rink"],
                 ds["home_team_id"], ds["home_team"], ds["home_score"], ds["away_team_id"], ds["away_team"],
                 ds["away_score"], ds["status"]),
            )
        for gname, rows in po_data.get("groups_standings", {}).items():
            for r in rows:
                cur.execute(
                    """INSERT INTO playoff_standings (season_id, group_name, pos, team_id, team_name, is_blue_devils,
                        gp, w, l, otl, gf, ga, pts, pim, diff)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (sid, gname, r["pos"], r["team_id"], r["team_name"], int(r["is_blue_devils"]),
                     r["gp"], r["w"], r["l"], r["otl"], r["gf"], r["ga"], r["pts"], r["pim"], r["diff"]),
                )
        for pg in po_data["games"]:
            cur.execute(
                """INSERT INTO playoff_games (season_id, playoff_format, bracket_or_stage, game_slot, date_raw, rink,
                    home_team_id, home_team, home_score, away_team_id, away_team, away_score, is_ot,
                    matchup_label, involves_blue_devils, bd_result)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (sid, pg["playoff_format"], pg["bracket_or_stage"], pg["game_slot"], pg["date_raw"], pg["rink"],
                 pg["home_team_id"], pg["home_team"], pg["home_score"], pg["away_team_id"], pg["away_team"],
                 pg["away_score"], int(pg["is_ot"]), pg["matchup_label"], int(pg["involves_blue_devils"]), pg["bd_result"]),
            )

    conn.commit()
    conn.close()

    # Write master seasons_index JSON & CSV
    write_json(DATA_DIR / "seasons_index.json", seasons_index)
    write_csv(DATA_DIR / "seasons_index.csv", list(seasons_index[0].keys()), seasons_index)
    print(f"Parsed {len(seasons_index)} seasons -> {DB_PATH}")


def main():
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)

    p_fs = sub.add_parser("fetch-seasons")
    p_fs.add_argument("--force", action="store_true")
    p_fs.set_defaults(func=cmd_fetch_seasons)

    p_fg = sub.add_parser("fetch-gamesheets")
    p_fg.add_argument("--force", action="store_true")
    p_fg.add_argument("--workers", type=int, default=4)
    p_fg.set_defaults(func=cmd_fetch_gamesheets)

    p_pa = sub.add_parser("parse")
    p_pa.set_defaults(func=cmd_parse)

    args = p.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
