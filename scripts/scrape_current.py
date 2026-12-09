#!/usr/bin/env python3
"""
Scraper, archiver, and parser for Brampton True North Hockey (Blue Devils)
current website (Summer 2024 through Winter 2026-27+).

Usage:
  python3 scripts/scrape_current.py fetch [--force] [--workers 6]
  python3 scripts/scrape_current.py parse
"""

import argparse
import concurrent.futures
import csv
import datetime as dt
import json
import re
import sys
import time
from pathlib import Path

import requests
from bs4 import BeautifulSoup

BASE_URL = "https://truenorthhockey.com"
ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
SEASONS_DIR = DATA_DIR / "seasons"
MANIFEST_PATH = DATA_DIR / "current_fetch_manifest.json"

USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"

# Known Blue Devils seasons discovered on truenorthhockey.com (905 Wednesday)
KNOWN_SEASONS = [
    {"season_id": "202405", "divGroupId": 6,  "divinstanceID": 31,  "divteamID": 9},
    {"season_id": "202409", "divGroupId": 14, "divinstanceID": 76,  "divteamID": 220},
    {"season_id": "202505", "divGroupId": 24, "divinstanceID": 123, "divteamID": 477},
    {"season_id": "202509", "divGroupId": 31, "divinstanceID": 165, "divteamID": 669},
    {"season_id": "202605", "divGroupId": 46, "divinstanceID": 213, "divteamID": 948},
    {"season_id": "202609", "divGroupId": 59, "divinstanceID": 267, "divteamID": 1151, "in_progress": True},
]


def season_slug(season_id: str) -> tuple[str, str, int, str]:
    year = int(season_id[:4])
    code = season_id[4:]
    if code == "05":
        return f"{season_id}_summer_{year}", f"Summer {year}", year, "summer"
    elif code == "09":
        next_yy = str(year + 1)[-2:]
        return f"{season_id}_winter_{year}-{next_yy}", f"Winter {year}-{next_yy}", year, "winter"
    raise ValueError(f"Unknown season_id: {season_id}")


def clean_text(s: str | None) -> str:
    if not s:
        return ""
    return re.sub(r"\s+", " ", s.replace("\xa0", " ")).strip()


def to_int(val) -> int | None:
    if val is None:
        return None
    if isinstance(val, int):
        return val
    s = clean_text(str(val))
    if not s or s == "-":
        return None
    m = re.match(r"^-?\d+", s)
    return int(m.group(0)) if m else None


def to_float(val) -> float | None:
    if val is None:
        return None
    if isinstance(val, (int, float)):
        return float(val)
    s = clean_text(str(val))
    if not s or s == "-":
        return None
    try:
        return float(s)
    except ValueError:
        return None


def write_json(path: Path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def write_csv(path: Path, fieldnames: list[str], rows: list[dict]):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames, extrasaction="ignore")
        w.writeheader()
        for r in rows:
            w.writerow(r)


def make_session() -> requests.Session:
    s = requests.Session()
    s.headers.update({"User-Agent": USER_AGENT})
    return s


def fetch_html(session: requests.Session, url: str, dest: Path, force: bool = False, retries: int = 3) -> tuple[bool, int]:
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
    raise RuntimeError(f"Failed GET {url}: {last_err}")


def fetch_awe_grid(session: requests.Session, url: str, params: dict, dest: Path, force: bool = False, retries: int = 3) -> list[dict]:
    """Fetch all pages of an ASP.NET Awesome grid endpoint and save combined payload."""
    if dest.exists() and dest.stat().st_size > 20 and not force:
        return json.loads(dest.read_text(encoding="utf-8")).get("items", [])

    all_items = []
    page = 1
    page_size = params.get("pageSize", 200)
    while True:
        payload = {**params, "pageSize": page_size, "page": page}
        last_err = None
        data = None
        for attempt in range(1, retries + 1):
            try:
                r = session.post(url, data=payload, timeout=30)
                r.raise_for_status()
                data = r.json()
                break
            except Exception as e:
                last_err = e
                time.sleep(1.0 * attempt)
        if data is None:
            raise RuntimeError(f"Failed POST {url} page {page}: {last_err}")
        items = data.get("dt", {}).get("it", []) or []
        all_items.extend(items)
        pc = data.get("pc", 1) or 1
        if page >= pc or not items:
            break
        page += 1
        time.sleep(0.05)

    write_json(dest, {"url": url, "params": params, "count": len(all_items), "items": all_items})
    return all_items


def extract_playoff_bd_game_ids(playoff_html: str) -> list[int]:
    """Extract all BoxScore gameIds from playoff.html that involve Blue Devils."""
    soup = BeautifulSoup(playoff_html, "lxml")
    cards = [d for d in soup.find_all("div") if d.find("div", class_="border-top", recursive=False)]
    gids = []
    seen = set()
    for c in cards:
        txt = c.get_text(" ", strip=True).lower()
        if "blue devil" not in txt:
            continue
        a = c.find("a", href=re.compile(r"BoxScore\?gameId=\d+", re.I))
        if a:
            gid = int(re.search(r"gameId=(\d+)", a["href"], re.I).group(1))
            if gid not in seen:
                seen.add(gid)
                gids.append(gid)
    return gids


def cmd_fetch(args):
    session = make_session()
    manifest = []
    boxscore_tasks = []

    existing_manifest = {}
    if MANIFEST_PATH.exists():
        for em in json.loads(MANIFEST_PATH.read_text(encoding="utf-8")):
            existing_manifest[em["season_id"]] = em

    for item in KNOWN_SEASONS:
        sid = item["season_id"]
        if args.season and args.season != "all" and sid != args.season:
            continue
        if args.current_only and not args.season and not item.get("in_progress"):
            continue

        dir_name, label, year, term = season_slug(sid)
        sdir = SEASONS_DIR / dir_name
        raw_dir = sdir / "raw_html"
        api_dir = sdir / "raw_api"
        gs_dir = raw_dir / "gamesheets"
        gs_dir.mkdir(parents=True, exist_ok=True)
        api_dir.mkdir(parents=True, exist_ok=True)

        force_this = args.force or bool(args.season) or (args.refresh_current and item.get("in_progress"))
        tid = item["divteamID"]
        did = item["divinstanceID"]
        gid_grp = item["divGroupId"]

        team_url = f"{BASE_URL}/Stats/StatsTeamStats?divteamID={tid}"
        div_url = f"{BASE_URL}/Stats/StatsDivisionStats?divinstanceID={did}"
        grp_url = f"{BASE_URL}/Stats/StatsDivisionGroupStats?divGroupId={gid_grp}"
        po_url = f"{BASE_URL}/Schedule/PlayoffSchedule?divisionInstanceId={did}"

        fetch_html(session, team_url, raw_dir / "team.html", force=force_this)
        fetch_html(session, div_url, raw_dir / "division.html", force=force_this)
        fetch_html(session, grp_url, raw_dir / "div_group.html", force=force_this)

        team_html = (raw_dir / "team.html").read_text(encoding="utf-8")
        has_playoff_link = f"PlayoffSchedule?divisionInstanceId={did}" in team_html
        po_game_ids = []
        if has_playoff_link:
            fetch_html(session, po_url, raw_dir / "playoff.html", force=force_this)
            po_game_ids = extract_playoff_bd_game_ids((raw_dir / "playoff.html").read_text(encoding="utf-8"))

        # Fetch all AWE JSON grids (with exact ASP.NET Awesome sort parameters!)
        sched_items = fetch_awe_grid(
            session, f"{BASE_URL}/Schedule/GetTeamScheduleGrid",
            {"divteamID": tid, "pageSize": 200, "sortNames": ["gameOrder"], "sortDirections": ["asc"]},
            api_dir / "team_schedule.json", force=force_this,
        )
        fetch_awe_grid(
            session, f"{BASE_URL}/Stats/GetTeamPlayerStatsGrid",
            {"divteamID": tid, "pageSize": 200, "sortNames": ["points", "goals", "gamesPlayed"], "sortDirections": ["desc", "desc", "desc"]},
            api_dir / "team_players.json", force=force_this,
        )
        fetch_awe_grid(
            session, f"{BASE_URL}/Stats/GetGoalieStatsGrid",
            {"divteamID": tid, "pageSize": 200},
            api_dir / "team_goalies.json", force=force_this,
        )
        fetch_awe_grid(
            session, f"{BASE_URL}/Stats/GetDivisionStatsGrid",
            {"divinstanceID": did, "pageSize": 200, "sortNames": ["position"], "sortDirections": ["asc"]},
            api_dir / "division_standings.json", force=force_this,
        )
        fetch_awe_grid(
            session, f"{BASE_URL}/Schedule/GetDivisionScheduleGrid",
            {"divinstanceID": did, "pageSize": 500, "sortNames": ["gameOrder"], "sortDirections": ["asc"]},
            api_dir / "division_schedule.json", force=force_this,
        )
        fetch_awe_grid(
            session, f"{BASE_URL}/Stats/GetDivisionPlayerStatsGrid",
            {"divinstanceID": did, "pageSize": 200, "sortNames": ["points", "pim", "goals", "assists"], "sortDirections": ["desc", "asc", "desc", "desc"]},
            api_dir / "division_players.json", force=force_this,
        )
        fetch_awe_grid(
            session, f"{BASE_URL}/Stats/GetDivisionGoalieStatsGrid",
            {"divinstanceID": did, "pageSize": 200, "sortNames": ["gaa"], "sortDirections": ["asc"]},
            api_dir / "division_goalies.json", force=force_this,
        )
        fetch_awe_grid(
            session, f"{BASE_URL}/Stats/GetDivisionPenaltyStatsGrid",
            {"divinstanceID": did, "pageSize": 200, "sortNames": ["pim"], "sortDirections": ["desc"]},
            api_dir / "division_penalties.json", force=force_this,
        )

        # Collect played regular-season & playoff BoxScore game IDs
        reg_game_ids = [
            g["id"] for g in sched_items
            if g.get("id") and g.get("homeScore") is not None and g.get("awayScore") is not None
        ]
        for game_id in reg_game_ids + po_game_ids:
            dest = gs_dir / f"{game_id}.html"
            if force_this or not (dest.exists() and dest.stat().st_size > 500):
                boxscore_tasks.append((sid, game_id, f"{BASE_URL}/Game/BoxScore?gameId={game_id}", dest))

        entry = {
            "season_id": sid,
            "dir_name": dir_name,
            "label": label,
            "year": year,
            "term": term,
            "source_site": "current_tnhl",
            "in_progress": bool(item.get("in_progress", False)),
            "divGroupId": gid_grp,
            "divinstanceID": did,
            "divteamID": tid,
            "has_playoff": has_playoff_link,
            "reg_games_played": len(reg_game_ids),
            "playoff_bd_games": len(po_game_ids),
            "team_url": team_url,
            "division_url": div_url,
            "div_group_url": grp_url,
            "playoff_url": po_url if has_playoff_link else None,
        }
        manifest.append(entry)
        existing_manifest[sid] = entry
        write_json(sdir / "source_manifest.json", entry)
        print(f"[{sid}] {label:16s} -> divteamID={tid} divinstanceID={did} | reg_gs={len(reg_game_ids)} po_gs={len(po_game_ids)}")

    merged_manifest = [existing_manifest[k] for k in sorted(existing_manifest.keys())]
    write_json(MANIFEST_PATH, merged_manifest)

    print(f"\nBox scores to fetch now: {len(boxscore_tasks)}")
    if not boxscore_tasks:
        return

    def worker(task):
        sid, gid, url, dest = task
        s = make_session()
        fetched, nbytes = fetch_html(s, url, dest, force=True)
        if fetched:
            time.sleep(0.05)
        return sid, gid, nbytes

    done = 0
    errors = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as ex:
        futs = {ex.submit(worker, t): t for t in boxscore_tasks}
        for fut in concurrent.futures.as_completed(futs):
            t = futs[fut]
            try:
                sid, gid, nbytes = fut.result()
                done += 1
                if done % 25 == 0 or done == len(boxscore_tasks):
                    print(f"  Fetched {done}/{len(boxscore_tasks)} box scores (last: {sid} game {gid}, {nbytes}B)")
            except Exception as e:
                errors.append((t[0], t[1], str(e)))
                print(f"  ERROR {t[0]} game {t[1]}: {e}", file=sys.stderr)

    print(f"Done fetch: {done} box scores succeeded, {len(errors)} errors.")
    if errors:
        sys.exit(1)


# ---------------------------------------------------------------------------
# Offline parsing
# ---------------------------------------------------------------------------

def infer_schedule_date_iso(date_raw: str, season_id: str) -> str | None:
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


def parse_boxscore_date_iso(date_str: str) -> str | None:
    s = clean_text(date_str)
    if not s:
        return None
    for fmt in ("%A, %B %d, %Y", "%A %B %d, %Y", "%A, %b %d, %Y", "%B %d, %Y", "%b %d, %Y"):
        try:
            return dt.datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            pass
    return None


def _norm_jersey(j: str | None) -> str:
    return clean_text(j).upper()


def _resolve_jersey(jmap: dict, jersey: str | None) -> str | None:
    key = _norm_jersey(jersey)
    if not key:
        return None
    if key in jmap:
        return jmap[key]
    if key.isdigit() and key != "00":
        stripped = str(int(key))
        if stripped in jmap:
            return jmap[stripped]
    return None


def parse_new_boxscore_html(html: str, game_id: int) -> dict:
    # Strip huge base64 data URIs before parsing for speed
    html_clean = re.sub(r"data:image/[^\"']+", "IMG", html)
    soup = BeautifulSoup(html_clean, "lxml")

    # Banner
    league_banner = ""
    std_hdr = soup.find("table", id="StdHeader")
    if std_hdr:
        inner_t = std_hdr.find("table")
        if inner_t:
            league_banner = clean_text(inner_t.get_text(" "))

    # Scores
    home_t = soup.find("table", id="HomeTable")
    vis_t = soup.find("table", id="VisitorTable")
    home_score = to_int(home_t.get_text(" ")) if home_t else None
    away_score = to_int(vis_t.get_text(" ")) if vis_t else None

    # GameInfoTable rows
    date_raw = time_raw = rink = status = ""
    ref1 = ref2 = None
    info_t = soup.find("table", id="GameInfoTable")
    if info_t:
        info_lines = [clean_text(tr.get_text(" ")) for tr in info_t.find_all("tr")]
        info_lines = [x for x in info_lines if x and x.lower() != "game sheet"]
        for line in info_lines:
            if line.lower().startswith("ref:"):
                refs = re.findall(r"Ref:\s*([A-Za-z0-9\-]+)", line, re.I)
                if len(refs) >= 1:
                    ref1 = refs[0]
                if len(refs) >= 2:
                    ref2 = refs[1]
            elif any(d in line for d in ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]) and re.search(r"\d{4}", line):
                date_raw = line
            elif re.match(r"^\d{1,2}:\d{2}\s*(AM|PM)$", line, re.I):
                time_raw = line
            elif "final" in line.lower() or "finished" in line.lower() or "forfeit" in line.lower() or "progress" in line.lower():
                status = line
            elif not rink:
                rink = line

    # Team names row: table directly containing 2 tds right before PLAYER / GAME SUMMARY
    home_team = away_team = ""
    home_goalie = away_goalie = None
    all_tables = soup.find_all("table")
    for i, t in enumerate(all_tables):
        txt = clean_text(t.get_text(" "))
        if txt == "PLAYER / GAME SUMMARY":
            if i > 0:
                prev_tds = all_tables[i - 1].find_all("td")
                if len(prev_tds) == 2:
                    home_team = clean_text(prev_tds[0].get_text(" "))
                    away_team = clean_text(prev_tds[1].get_text(" "))
            if i + 1 < len(all_tables):
                first_tr = all_tables[i + 1].find("tr")
                if first_tr:
                    gtds = first_tr.find_all("td", recursive=False)
                    if len(gtds) >= 2:
                        hg = clean_text(gtds[0].get_text(" "))
                        ag = clean_text(gtds[1].get_text(" "))
                        home_goalie = re.sub(r"^Goalie:\s*", "", hg, flags=re.I).strip() or None
                        away_goalie = re.sub(r"^Goalie:\s*", "", ag, flags=re.I).strip() or None
            break

    # Find roster, scoring, and penalty leaf tables by exact header signature
    roster_tables = []
    scoring_tables = []
    penalty_tables = []
    for t in all_tables:
        if t.find("table"):  # skip wrapper tables
            continue
        first_tr = t.find("tr")
        if not first_tr:
            continue
        hdr = [clean_text(c.get_text(" ")) for c in first_tr.find_all(["th", "td"])]
        if hdr == ["#", "Name", "Goals", "Assists", "Points", "PIM"]:
            roster_tables.append(t)
        elif hdr == ["Per", "Time", "Goal", "Assist #1", "Assist #2"]:
            scoring_tables.append(t)
        elif hdr == ["Per", "Time", "Player", "PIM", "Penalty"]:
            penalty_tables.append(t)

    def parse_roster_t(t) -> list[dict]:
        if t is None:
            return []
        rows = []
        for tr in t.find_all("tr")[1:]:
            tds = tr.find_all("td")
            if len(tds) != 6:
                continue
            j = clean_text(tds[0].get_text(" "))
            name = clean_text(tds[1].get_text(" "))
            if not j and not name:
                continue
            rows.append({
                "jersey": j,
                "player_name": name,
                "g": to_int(tds[2].get_text(" ")) or 0,
                "a": to_int(tds[3].get_text(" ")) or 0,
                "pts": to_int(tds[4].get_text(" ")) or 0,
                "pim": to_int(tds[5].get_text(" ")) or 0,
            })
        return rows

    home_roster = parse_roster_t(roster_tables[0] if len(roster_tables) > 0 else None)
    away_roster = parse_roster_t(roster_tables[1] if len(roster_tables) > 1 else None)
    home_jmap = {_norm_jersey(p["jersey"]): p["player_name"] for p in home_roster if p["jersey"]}
    away_jmap = {_norm_jersey(p["jersey"]): p["player_name"] for p in away_roster if p["jersey"]}

    def parse_scoring_t(t, jmap: dict) -> list[dict]:
        if t is None:
            return []
        rows = []
        for tr in t.find_all("tr")[1:]:
            tds = tr.find_all("td")
            if len(tds) != 5:
                continue
            per = clean_text(tds[0].get_text(" "))
            tm = clean_text(tds[1].get_text(" "))
            sj = clean_text(tds[2].get_text(" "))
            a1 = clean_text(tds[3].get_text(" ")) or None
            a2 = clean_text(tds[4].get_text(" ")) or None
            if not per and not tm and not sj:
                continue
            rows.append({
                "period": per,
                "time_remaining": tm,
                "scorer_jersey": sj,
                "assist1_jersey": a1,
                "assist2_jersey": a2,
                "scorer_name": _resolve_jersey(jmap, sj),
                "assist1_name": _resolve_jersey(jmap, a1) if a1 else None,
                "assist2_name": _resolve_jersey(jmap, a2) if a2 else None,
            })
        return rows

    def parse_penalty_t(t, jmap: dict) -> list[dict]:
        if t is None:
            return []
        rows = []
        for tr in t.find_all("tr")[1:]:
            tds = tr.find_all("td")
            if len(tds) != 5:
                continue
            per = clean_text(tds[0].get_text(" "))
            tm = clean_text(tds[1].get_text(" "))
            pj = clean_text(tds[2].get_text(" "))
            pim = to_int(tds[3].get_text(" "))
            inf = clean_text(tds[4].get_text(" "))
            if not per and not tm and not pj and not inf:
                continue
            rows.append({
                "period": per,
                "time_remaining": tm,
                "player_jersey": pj,
                "player_name": _resolve_jersey(jmap, pj),
                "pim": pim or 0,
                "infraction": inf,
            })
        return rows

    return {
        "game_id": game_id,
        "league_banner": league_banner,
        "date_raw": date_raw,
        "date_iso": parse_boxscore_date_iso(date_raw),
        "time_raw": time_raw,
        "rink": rink,
        "status": status or "Final",
        "ref1": ref1,
        "ref2": ref2,
        "home_team": home_team,
        "home_score": home_score,
        "home_goalie": home_goalie,
        "away_team": away_team,
        "away_score": away_score,
        "away_goalie": away_goalie,
        "home_roster": home_roster,
        "away_roster": away_roster,
        "home_scoring": parse_scoring_t(scoring_tables[0] if len(scoring_tables) > 0 else None, home_jmap),
        "away_scoring": parse_scoring_t(scoring_tables[1] if len(scoring_tables) > 1 else None, away_jmap),
        "home_penalties": parse_penalty_t(penalty_tables[0] if len(penalty_tables) > 0 else None, home_jmap),
        "away_penalties": parse_penalty_t(penalty_tables[1] if len(penalty_tables) > 1 else None, away_jmap),
    }


def _compute_bd_result(bd_score: int | None, opp_score: int | None, is_ot: bool = False) -> str | None:
    if bd_score is None or opp_score is None:
        return None
    if bd_score > opp_score:
        return "W"
    if bd_score < opp_score:
        return "OTL" if is_ot else "L"
    return "T"


def parse_new_playoff_html(path: Path, season_id: str, team_name_to_id: dict[str, int], bd_team_id: int) -> dict:
    if not path.exists():
        return {
            "format": "none",
            "title": "",
            "groups_standings": {},
            "games": [],
            "blue_devils_games": [],
            "blue_devils_record": {"gp": 0, "w": 0, "l": 0, "otl": 0, "t": 0, "gf": 0, "ga": 0},
        }

    soup = BeautifulSoup(path.read_text(encoding="utf-8"), "lxml")
    h1s = [clean_text(h.get_text(" ")) for h in soup.find_all("h1")]
    title = " - ".join(h1s)

    # Check Round Robin standings tables
    groups_standings = {}
    st_tables = soup.find_all("table", class_="stats-table")
    is_rr = len(st_tables) > 0
    for idx, t in enumerate(st_tables):
        h4 = t.find_previous("h4")
        gname = clean_text(h4.get_text(" ")) if h4 else f"Group {chr(65 + idx)}"
        gname = gname.replace(" Round Robin Standings", "").strip()
        rows = []
        for tr in t.find_all("tr")[1:]:
            tds = tr.find_all("td")
            if len(tds) < 10:
                continue
            tname = clean_text(tds[1].get_text(" "))
            tid = team_name_to_id.get(tname.lower())
            rows.append({
                "season_id": season_id,
                "group_name": gname,
                "pos": to_int(tds[0].get_text(" ")),
                "team_id": tid,
                "team_name": tname,
                "is_blue_devils": (tid == bd_team_id) or ("blue devil" in tname.lower()),
                "gp": to_int(tds[2].get_text(" ")),
                "w": to_int(tds[3].get_text(" ")),
                "l": to_int(tds[4].get_text(" ")),
                "otl": to_int(tds[5].get_text(" ")),
                "pts": to_int(tds[6].get_text(" ")),
                "gf": to_int(tds[7].get_text(" ")),
                "ga": to_int(tds[8].get_text(" ")),
                "pim": None,
                "diff": to_int(tds[9].get_text(" ")),
            })
        groups_standings[gname] = rows

    cards = [d for d in soup.find_all("div") if d.find("div", class_="border-top", recursive=False)]
    total_cards = len(cards)
    po_format = "round_robin" if is_rr else "lose2"

    games = []
    for idx, c in enumerate(cards):
        rows = c.find_all("div", class_="row", recursive=False)
        if len(rows) < 5:
            continue
        r0 = [clean_text(x.get_text(" ")) for x in rows[0].find_all("div", recursive=False)]
        r1 = [clean_text(x.get_text(" ")) for x in rows[1].find_all("div", recursive=False)]
        r2 = [clean_text(x.get_text(" ")) for x in rows[2].find_all("div", recursive=False)]
        r3 = [clean_text(x.get_text(" ")) for x in rows[3].find_all("div", recursive=False)]
        r4 = [clean_text(x.get_text(" ")) for x in rows[4].find_all("div", recursive=False)]
        r5 = [clean_text(x.get_text(" ")) for x in rows[5].find_all("div", recursive=False)] if len(rows) > 5 else [""]

        home_team = r0[0] if len(r0) > 0 else ""
        home_score = to_int(r0[1]) if len(r0) > 1 else None
        home_seed = r1[0] if r1 else ""
        date_raw = r2[0] if len(r2) > 0 else ""
        ot_flag_txt = r2[1] if len(r2) > 1 else ""
        slot_txt = r2[2] if len(r2) > 2 else ""
        rink = r3[0] if r3 else ""
        away_team = r4[0] if len(r4) > 0 else ""
        away_score = to_int(r4[1]) if len(r4) > 1 else None
        away_seed = r5[0] if r5 else ""

        is_ot = "ot" in ot_flag_txt.lower() or "so" in ot_flag_txt.lower()
        a = c.find("a", href=re.compile(r"BoxScore\?gameId=\d+", re.I))
        game_id = int(re.search(r"gameId=(\d+)", a["href"], re.I).group(1)) if a else None

        gnum_m = re.search(r"\d+", slot_txt)
        gnum = int(gnum_m.group(0)) if gnum_m else (idx + 1)

        # Determine exact bracket / stage from game number & format
        if is_rr:
            if gnum in (1, 3, 5):
                stage = "Group A Round Robin"
            elif gnum in (2, 4, 6):
                stage = "Group B Round Robin"
            elif gnum in (7, 8):
                stage = "Semi-Final"
            elif gnum == 9:
                stage = "Final"
            else:
                stage = "Playoff"
        else:
            if total_cards <= 6:
                bracket = "Main Bracket"
                local_g = gnum
            else:
                bracket = "A Division" if gnum <= 6 else "B Division"
                local_g = gnum if gnum <= 6 else gnum - 6
            rnd_map = {1: "Round 1", 2: "Round 1", 3: "Round 2", 4: "Round 2", 5: "Semi-Final", 6: "Final"}
            stage = f"{bracket} - {rnd_map.get(local_g, 'Playoff')}"

        home_id = team_name_to_id.get(home_team.lower())
        away_id = team_name_to_id.get(away_team.lower())
        bd_home = (home_id == bd_team_id) or ("blue devil" in home_team.lower())
        bd_away = (away_id == bd_team_id) or ("blue devil" in away_team.lower())
        involves_bd = bd_home or bd_away
        bd_res = _compute_bd_result(home_score, away_score, is_ot) if bd_home else (_compute_bd_result(away_score, home_score, is_ot) if bd_away else None)

        games.append({
            "season_id": season_id,
            "game_id": game_id,
            "playoff_format": po_format,
            "bracket_or_stage": stage,
            "game_slot": slot_txt or f"G{gnum}",
            "game_number": gnum,
            "date_raw": date_raw,
            "date_iso": infer_schedule_date_iso(date_raw.rsplit(" ", 1)[0] if " " in date_raw and ":" in date_raw else date_raw, season_id),
            "rink": rink,
            "home_team_id": home_id,
            "home_team": home_team,
            "home_score": home_score,
            "away_team_id": away_id,
            "away_team": away_team,
            "away_score": away_score,
            "is_ot": is_ot,
            "matchup_label": " vs ".join([x for x in [home_seed, away_seed] if x]),
            "involves_blue_devils": involves_bd,
            "bd_result": bd_res,
        })

    bd_games = [g for g in games if g["involves_blue_devils"] and g["home_score"] is not None and g["away_score"] is not None]
    w = sum(1 for g in bd_games if g["bd_result"] == "W")
    l = sum(1 for g in bd_games if g["bd_result"] == "L")
    otl = sum(1 for g in bd_games if g["bd_result"] == "OTL")
    t = sum(1 for g in bd_games if g["bd_result"] == "T")
    gf = sum((g["home_score"] if (g["home_team_id"] == bd_team_id or "blue devil" in g["home_team"].lower()) else g["away_score"]) for g in bd_games)
    ga = sum((g["away_score"] if (g["home_team_id"] == bd_team_id or "blue devil" in g["home_team"].lower()) else g["home_score"]) for g in bd_games)

    return {
        "format": po_format,
        "title": title,
        "groups_standings": groups_standings,
        "games": games,
        "blue_devils_games": bd_games,
        "blue_devils_record": {"gp": len(bd_games), "w": w, "l": l, "otl": otl, "t": t, "gf": gf, "ga": ga},
    }


def cmd_parse(args):
    if not MANIFEST_PATH.exists():
        print("Run `scrape_current.py fetch` first.", file=sys.stderr)
        sys.exit(1)
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))

    for m in manifest:
        sid = m["season_id"]
        sdir = SEASONS_DIR / m["dir_name"]
        raw_dir = sdir / "raw_html"
        api_dir = sdir / "raw_api"
        bd_team_id = m["divteamID"]

        # Extract season heading & division name from team.html
        tsoup = BeautifulSoup((raw_dir / "team.html").read_text(encoding="utf-8"), "lxml")
        h3s = [clean_text(h.get_text(" ")) for h in tsoup.find_all("h3")]
        site_season_label = h3s[0] if len(h3s) > 0 else m["label"]
        league_div_line = h3s[1] if len(h3s) > 1 else ""
        # e.g. "905 Wednesday - Recreational Group 3"
        league = "905"
        day_of_week = "Wednesday"
        division_name = league_div_line
        if " - " in league_div_line:
            left, division_name = [x.strip() for x in league_div_line.split(" - ", 1)]
            parts = left.split(" ", 1)
            league = parts[0]
            day_of_week = parts[1] if len(parts) > 1 else "Wednesday"

        # Load raw API payloads
        sched_raw = json.loads((api_dir / "team_schedule.json").read_text(encoding="utf-8"))["items"]
        players_raw = json.loads((api_dir / "team_players.json").read_text(encoding="utf-8"))["items"]
        goalies_raw = json.loads((api_dir / "team_goalies.json").read_text(encoding="utf-8"))["items"]
        standings_raw = json.loads((api_dir / "division_standings.json").read_text(encoding="utf-8"))["items"]
        div_sched_raw = json.loads((api_dir / "division_schedule.json").read_text(encoding="utf-8"))["items"]
        div_pl_raw = json.loads((api_dir / "division_players.json").read_text(encoding="utf-8"))["items"]
        div_gl_raw = json.loads((api_dir / "division_goalies.json").read_text(encoding="utf-8"))["items"]
        div_pn_raw = json.loads((api_dir / "division_penalties.json").read_text(encoding="utf-8"))["items"]

        # Normalize skaters
        skaters = [{
            "season_id": sid,
            "team_id": bd_team_id,
            "jersey": clean_text(str(p.get("number") or "")),
            "player_name": clean_text(p.get("name")),
            "gp": to_int(p.get("gamesPlayed")),
            "g": to_int(p.get("goals")),
            "a": to_int(p.get("assists")),
            "pts": to_int(p.get("points")),
            "pim": to_int(p.get("pim")),
        } for p in players_raw]
        skaters.sort(key=lambda x: (-(x["pts"] or 0), -(x["g"] or 0), x["player_name"]))

        # Normalize goalies
        goalies = [{
            "season_id": sid,
            "team_id": bd_team_id,
            "jersey": clean_text(str(g.get("number") or "G")),
            "player_name": clean_text(g.get("name")),
            "gp": to_int(g.get("gamesPlayed")),
            "ga": to_int(g.get("goalsAgainst")),
            "gaa": to_float(g.get("gaa")),
            "sho": to_int(g.get("so")),
        } for g in goalies_raw]

        # Normalize standings
        standings = []
        team_name_to_id = {}
        for r in standings_raw:
            tname = clean_text(r.get("teamName"))
            tid = to_int(r.get("id"))
            if tname and tid is not None:
                team_name_to_id[tname.lower()] = tid
            standings.append({
                "season_id": sid,
                "pos": to_int(r.get("position")),
                "team_id": tid,
                "team_name": tname,
                "is_blue_devils": (tid == bd_team_id) or ("blue devil" in tname.lower()),
                "gp": to_int(r.get("gamesPlayed")),
                "w": to_int(r.get("wins")),
                "l": to_int(r.get("losses")),
                "t": to_int(r.get("ties")),
                "gf": to_int(r.get("goalsFor")),
                "ga": to_int(r.get("goalsAgainst")),
                "pts": to_int(r.get("points")),
                "pim": to_int(r.get("pim")),
                "diff": to_int(r.get("diff")),
            })
        standings.sort(key=lambda x: (x["pos"] or 999))

        # Division leaders
        div_leaders = {
            "skaters": [{
                "season_id": sid,
                "pos": idx + 1,
                "player_name": clean_text(p.get("name")),
                "jersey": clean_text(str(p.get("number") or "")),
                "team_id": to_int(p.get("divteamID")),
                "team_name": clean_text(p.get("team") or p.get("teamName")),
                "gp": to_int(p.get("gamesPlayed")),
                "g": to_int(p.get("goals")),
                "a": to_int(p.get("assists")),
                "pts": to_int(p.get("points")),
                "pim": to_int(p.get("pim")),
            } for idx, p in enumerate(div_pl_raw)],
            "goalies": [{
                "season_id": sid,
                "pos": idx + 1,
                "player_name": clean_text(g.get("name")),
                "jersey": clean_text(str(g.get("number") or "G")),
                "team_id": to_int(g.get("divteamID")),
                "team_name": clean_text(g.get("team") or g.get("teamName")),
                "gp": to_int(g.get("gamesPlayed")),
                "ga": to_int(g.get("goalsAgainst")),
                "gaa": to_float(g.get("gaa")),
                "sho": to_int(g.get("so")),
            } for idx, g in enumerate(div_gl_raw)],
            "penalties": [{
                "season_id": sid,
                "pos": idx + 1,
                "player_name": clean_text(p.get("name")),
                "jersey": clean_text(str(p.get("number") or "")),
                "team_id": to_int(p.get("divteamID")),
                "team_name": clean_text(p.get("team") or p.get("teamName")),
                "gp": to_int(p.get("gamesPlayed")),
                "pim": to_int(p.get("pim")),
            } for idx, p in enumerate(div_pn_raw)],
        }

        # Division schedule (sort chronologically by gameOrder asc)
        div_sched_sorted = sorted(div_sched_raw, key=lambda x: (x.get("gameOrder") or 0, x.get("id") or 0))
        div_schedule = [{
            "season_id": sid,
            "game_id": to_int(g.get("id")),
            "date_raw": clean_text(g.get("gameDate")),
            "date_iso": infer_schedule_date_iso(g.get("gameDate") or "", sid),
            "time_raw": clean_text(g.get("gameTime")),
            "rink": clean_text(g.get("rinkName")),
            "home_team_id": to_int(g.get("homeTeamID")),
            "home_team": clean_text(g.get("homeTeamName")),
            "home_score": to_int(g.get("homeScore")),
            "away_team_id": to_int(g.get("awayTeamID")),
            "away_team": clean_text(g.get("awayTeamName")),
            "away_score": to_int(g.get("awayScore")),
            "status": "Final" if g.get("homeScore") is not None else ("Bye Week" if "bye" in (g.get("rinkName") or "").lower() else "Scheduled"),
        } for g in div_sched_sorted]

        # Regular-season Blue Devils game logs (chronological order)
        sched_sorted = sorted(sched_raw, key=lambda x: (x.get("gameOrder") or 0, x.get("id") or 0))
        game_logs = []
        game_logs_flat = []
        player_game_logs_flat = []
        reg_gs_count = 0

        for sc in sched_sorted:
            gid = to_int(sc.get("id"))
            gs_path = raw_dir / "gamesheets" / f"{gid}.html" if gid else None
            gs = parse_new_boxscore_html(gs_path.read_text(encoding="utf-8"), gid) if (gs_path and gs_path.exists()) else None
            if gs:
                reg_gs_count += 1

            rink_raw = clean_text(sc.get("rinkName"))
            is_bye = "bye" in rink_raw.lower()
            home_id = to_int(sc.get("homeTeamID"))
            away_id = to_int(sc.get("awayTeamID"))
            home_team = clean_text(sc.get("homeTeamName")) or (gs["home_team"] if gs else "")
            away_team = clean_text(sc.get("awayTeamName")) or (gs["away_team"] if gs else "")
            is_bd_home = (home_id == bd_team_id) or ("blue devil" in home_team.lower())

            home_score = gs["home_score"] if (gs and gs["home_score"] is not None) else to_int(sc.get("homeScore"))
            away_score = gs["away_score"] if (gs and gs["away_score"] is not None) else to_int(sc.get("awayScore"))
            opp_id = away_id if is_bd_home else home_id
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
                result = "SCHEDULED" if m.get("in_progress") else "UNPLAYED"
                status = "Scheduled" if m.get("in_progress") else "Unplayed/Cancelled"

            date_iso = (gs["date_iso"] if gs and gs["date_iso"] else infer_schedule_date_iso(sc.get("gameDate") or "", sid))
            date_raw = (gs["date_raw"] if gs and gs["date_raw"] else clean_text(sc.get("gameDate")))
            time_raw = (gs["time_raw"] if gs and gs["time_raw"] else clean_text(sc.get("gameTime")))
            rink = (gs["rink"] if gs and gs["rink"] else rink_raw)
            home_goalie = gs["home_goalie"] if gs else None
            away_goalie = gs["away_goalie"] if gs else None
            bd_goalie = home_goalie if is_bd_home else away_goalie

            full_game = {
                "game_id": gid,
                "season_id": sid,
                "game_type": "regular",
                "date_iso": date_iso,
                "date_raw": date_raw,
                "time_raw": time_raw,
                "rink": rink,
                "status": status,
                "league_banner": gs["league_banner"] if gs else None,
                "ref1": gs["ref1"] if gs else None,
                "ref2": gs["ref2"] if gs else None,
                "home_team_id": home_id,
                "home_team": home_team,
                "home_score": home_score,
                "away_team_id": away_id,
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
            game_logs_flat.append({k: full_game[k] for k in [
                "game_id", "season_id", "date_iso", "date_raw", "time_raw", "rink", "status",
                "home_team_id", "home_team", "home_score", "away_team_id", "away_team", "away_score",
                "is_blue_devils_home", "opponent_id", "opponent_name", "bd_score", "opp_score",
                "result", "bd_goalie", "home_goalie", "away_goalie", "ref1", "ref2", "has_gamesheet"
            ]})

            if gs is not None:
                bd_roster = gs["home_roster"] if is_bd_home else gs["away_roster"]
                for p in bd_roster:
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

        # Playoffs + Playoff Box Scores!
        po_data = parse_new_playoff_html(raw_dir / "playoff.html", sid, team_name_to_id, bd_team_id)
        po_game_logs = []
        po_player_logs_flat = []
        po_gs_count = 0

        for pg in po_data["blue_devils_games"]:
            gid = pg.get("game_id")
            gs_path = raw_dir / "gamesheets" / f"{gid}.html" if gid else None
            gs = parse_new_boxscore_html(gs_path.read_text(encoding="utf-8"), gid) if (gs_path and gs_path.exists()) else None
            pg["has_gamesheet"] = gs is not None
            if gs is None:
                continue
            po_gs_count += 1
            # Trust BoxScore's home/away orientation for roster/scoring/penalties!
            is_bd_home = "blue devil" in gs["home_team"].lower()
            opp_name = gs["away_team"] if is_bd_home else gs["home_team"]
            opp_id = team_name_to_id.get(opp_name.lower())
            bd_score = gs["home_score"] if is_bd_home else gs["away_score"]
            opp_score = gs["away_score"] if is_bd_home else gs["home_score"]
            res = _compute_bd_result(bd_score, opp_score, pg["is_ot"])

            po_full = {
                "game_id": gid,
                "season_id": sid,
                "game_type": "playoff",
                "bracket_or_stage": pg["bracket_or_stage"],
                "game_slot": pg["game_slot"],
                "is_ot": pg["is_ot"],
                "date_iso": gs["date_iso"] or pg["date_iso"],
                "date_raw": gs["date_raw"] or pg["date_raw"],
                "time_raw": gs["time_raw"],
                "rink": gs["rink"] or pg["rink"],
                "status": gs["status"],
                "league_banner": gs["league_banner"],
                "ref1": gs["ref1"],
                "ref2": gs["ref2"],
                "home_team_id": team_name_to_id.get(gs["home_team"].lower()),
                "home_team": gs["home_team"],
                "home_score": gs["home_score"],
                "away_team_id": team_name_to_id.get(gs["away_team"].lower()),
                "away_team": gs["away_team"],
                "away_score": gs["away_score"],
                "is_blue_devils_home": is_bd_home,
                "opponent_id": opp_id,
                "opponent_name": opp_name,
                "bd_score": bd_score,
                "opp_score": opp_score,
                "result": res,
                "home_goalie": gs["home_goalie"],
                "away_goalie": gs["away_goalie"],
                "bd_goalie": gs["home_goalie"] if is_bd_home else gs["away_goalie"],
                "has_gamesheet": True,
                "home_roster": gs["home_roster"],
                "away_roster": gs["away_roster"],
                "home_scoring": gs["home_scoring"],
                "away_scoring": gs["away_scoring"],
                "home_penalties": gs["home_penalties"],
                "away_penalties": gs["away_penalties"],
            }
            po_game_logs.append(po_full)
            bd_roster = gs["home_roster"] if is_bd_home else gs["away_roster"]
            for p in bd_roster:
                po_player_logs_flat.append({
                    "game_id": gid,
                    "season_id": sid,
                    "bracket_or_stage": pg["bracket_or_stage"],
                    "date_iso": po_full["date_iso"],
                    "opponent_name": opp_name,
                    "result": res,
                    "jersey": p["jersey"],
                    "player_name": p["player_name"],
                    "g": p["g"],
                    "a": p["a"],
                    "pts": p["pts"],
                    "pim": p["pim"],
                })

        bd_st = next((r for r in standings if r["is_blue_devils"]), None)
        season_status = "in_progress" if m.get("in_progress") else ("played" if (bd_st and (bd_st["gp"] or 0) > 0) else "cancelled_no_games")

        metadata = {
            "season_id": sid,
            "dir_name": m["dir_name"],
            "label": m["label"],
            "site_season_label": site_season_label,
            "year": m["year"],
            "term": m["term"],
            "source_site": "current_tnhl",
            "status": season_status,
            "league": league,
            "day_of_week": day_of_week,
            "division_id": m["divinstanceID"],
            "division_group_id": m["divGroupId"],
            "division_name": division_name,
            "team_id": bd_team_id,
            "team_name": "Blue Devils",
            "playoff_format": po_data["format"],
            "regular_season_record": {
                "standing_pos": bd_st["pos"] if bd_st else None,
                "division_teams": len(standings),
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
            "gamesheets_count": reg_gs_count,
            "playoff_gamesheets_count": po_gs_count,
            "playoff_record": po_data["blue_devils_record"],
            "source_urls": {
                "stats": m.get("div_group_url"),
                "team": m.get("team_url"),
                "division": m.get("division_url"),
                "playoff": m.get("playoff_url"),
            },
        }

        write_json(sdir / "metadata.json", metadata)
        write_json(sdir / "team_roster_stats.json", skaters)
        write_csv(sdir / "team_roster_stats.csv", ["season_id", "team_id", "jersey", "player_name", "gp", "g", "a", "pts", "pim"], skaters)
        write_json(sdir / "team_goalie_stats.json", goalies)
        write_csv(sdir / "team_goalie_stats.csv", ["season_id", "team_id", "jersey", "player_name", "gp", "ga", "gaa", "sho"], goalies)
        write_json(sdir / "standings.json", standings)
        write_csv(sdir / "standings.csv", ["season_id", "pos", "team_id", "team_name", "is_blue_devils", "gp", "w", "l", "t", "gf", "ga", "pts", "pim", "diff"], standings)
        write_json(sdir / "division_leaders.json", div_leaders)
        write_json(sdir / "division_schedule.json", div_schedule)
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
            "season_id", "game_id", "playoff_format", "bracket_or_stage", "game_slot", "date_raw", "rink",
            "home_team_id", "home_team", "home_score", "away_team_id", "away_team", "away_score",
            "is_ot", "matchup_label", "involves_blue_devils", "bd_result"
        ], po_data["games"])

        write_json(sdir / "playoff_game_logs.json", po_game_logs)
        write_csv(sdir / "playoff_player_game_logs.csv", [
            "game_id", "season_id", "bracket_or_stage", "date_iso", "opponent_name", "result",
            "jersey", "player_name", "g", "a", "pts", "pim"
        ], po_player_logs_flat)

        print(f"Parsed [{sid}] {m['label']:15s} | {division_name:22s} | reg_gs={reg_gs_count:2d} | po_gs={po_gs_count:2d}")


def main():
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)

    p_f = sub.add_parser("fetch")
    p_f.add_argument("--force", action="store_true", help="Force re-fetch & overwrite all cached files")
    p_f.add_argument("--current-only", action="store_true", help="Only fetch the season marked in_progress")
    p_f.add_argument("--refresh-current", action="store_true", help="Force re-fetch & overwrite the in_progress season (all grids + all box scores)")
    p_f.add_argument("--season", type=str, default=None, help="Force re-fetch & overwrite a specific season_id (e.g. 202609) or 'all'")
    p_f.add_argument("--workers", type=int, default=6)
    p_f.set_defaults(func=cmd_fetch)

    p_p = sub.add_parser("parse")
    p_p.set_defaults(func=cmd_parse)

    args = p.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
