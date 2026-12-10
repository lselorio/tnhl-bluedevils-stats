#!/usr/bin/env python3
"""
Unified offline database & master index builder for Blue Devils stats
(Summer 2010 through Winter 2026-27+, combining historical_tnhl + current_tnhl).

Reads per-season JSON files under data/seasons/*/ and builds:
  - data/bluedevils.sqlite
  - data/seasons_index.json
  - data/seasons_index.csv

Usage:
  python3 scripts/build_database.py
"""

import csv
import json
import re
import sqlite3
from collections import defaultdict
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
SEASONS_DIR = DATA_DIR / "seasons"
DB_PATH = DATA_DIR / "bluedevils.sqlite"


SCHEMA_SQL = """
PRAGMA foreign_keys = OFF;

DROP VIEW IF EXISTS v_player_career_stats;
DROP VIEW IF EXISTS v_player_playoff_boxscore_stats;
DROP VIEW IF EXISTS v_goalie_career_stats;
DROP VIEW IF EXISTS v_opponent_h2h;
DROP VIEW IF EXISTS v_opponent_h2h_playoffs;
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
    playoff_gamesheets_count INTEGER,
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
    game_type TEXT NOT NULL,
    bracket_or_stage TEXT,
    is_ot INTEGER NOT NULL DEFAULT 0,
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
CREATE INDEX idx_games_sid ON games(season_id, game_type);
CREATE INDEX idx_games_gid ON games(game_id);
CREATE INDEX idx_games_opp ON games(opponent_name);

CREATE TABLE game_player_stats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    season_id TEXT NOT NULL,
    game_type TEXT NOT NULL,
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
CREATE INDEX idx_gps_player ON game_player_stats(player_name, is_blue_devils, game_type);

CREATE TABLE game_goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    season_id TEXT NOT NULL,
    game_type TEXT NOT NULL,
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
CREATE INDEX idx_goals_scorer ON game_goals(scorer_name, is_blue_devils, game_type);

CREATE TABLE game_penalties (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    season_id TEXT NOT NULL,
    game_type TEXT NOT NULL,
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
    game_id INTEGER,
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
    bd_result TEXT,
    has_gamesheet INTEGER NOT NULL DEFAULT 0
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

CREATE VIEW v_player_playoff_boxscore_stats AS
SELECT
    player_name,
    COUNT(DISTINCT season_id) AS seasons,
    COUNT(*) AS gp,
    SUM(COALESCE(g, 0)) AS g,
    SUM(COALESCE(a, 0)) AS a,
    SUM(COALESCE(pts, 0)) AS pts,
    SUM(COALESCE(pim, 0)) AS pim,
    ROUND(CAST(SUM(COALESCE(pts, 0)) AS REAL) / NULLIF(COUNT(*), 0), 3) AS ppg
FROM game_player_stats
WHERE is_blue_devils = 1 AND game_type = 'playoff'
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
WHERE game_type = 'regular' AND result IN ('W', 'L', 'T')
GROUP BY opponent_name
ORDER BY gp DESC, w DESC;

CREATE VIEW v_opponent_h2h_playoffs AS
SELECT
    CASE WHEN lower(home_team) LIKE '%blue devil%' THEN away_team ELSE home_team END AS opponent_name,
    COUNT(*) AS gp,
    SUM(CASE WHEN bd_result = 'W' THEN 1 ELSE 0 END) AS w,
    SUM(CASE WHEN bd_result = 'L' THEN 1 ELSE 0 END) AS l,
    SUM(CASE WHEN bd_result = 'OTL' THEN 1 ELSE 0 END) AS otl,
    SUM(CASE WHEN lower(home_team) LIKE '%blue devil%' THEN COALESCE(home_score,0) ELSE COALESCE(away_score,0) END) AS gf,
    SUM(CASE WHEN lower(home_team) LIKE '%blue devil%' THEN COALESCE(away_score,0) ELSE COALESCE(home_score,0) END) AS ga
FROM playoff_games
WHERE involves_blue_devils = 1 AND home_score IS NOT NULL AND away_score IS NOT NULL
GROUP BY opponent_name
ORDER BY gp DESC, w DESC;

CREATE VIEW v_season_summary AS
SELECT
    season_id, label, source_site, division_name, status,
    standing_pos, division_teams,
    gp, w, l, t, gf, ga, pts, diff, pim,
    gamesheets_count, playoff_gamesheets_count,
    playoff_format, playoff_gp, playoff_w, playoff_l, playoff_otl, playoff_gf, playoff_ga
FROM seasons
ORDER BY season_id;
"""


# Players who have ONLY ever played goal for the Blue Devils (never skated out).
# If they appear on the BD game-sheet roster, credit them as the BD goalie even if
# the scorekeeper left the goalie slot as Default Goal/Goalie or mis-selected #00.
PURE_GOALIES: set[str] = {"Chad Pettitt"}

# Explicit canonical aliases (lowercase cleaned key -> canonical display name)
# for confirmed spelling typos, spacing differences, and nicknames on the same player.
NAME_ALIASES: dict[str, str] = {
    # Blue Devils confirmed aliases
    "anthony di battista": "Anthony DiBattista",
    "chris krokick": "Chris Krolick",
    "mike aberdein": "Michael Aberdein",
    "tony persaud": "Anthony Persaud",
    "gary chang": "Gary Chang",
    # Opponent confirmed same-team / same-jersey duplicates & typos
    "christopher w seaton": "Chris Seaton",
    "christoper w seaton": "Chris Seaton",
    "ricky di giovanni": "Ricky DiGiovanni",
    "fernando di giovanni": "Fernando DiGiovanni",
    "franco digiovanni": "Frank DiGiovanni",
    "frank digiovanni": "Frank DiGiovanni",
    "mark hudson": "Mark Hudon",
    "tom huschlt": "Tom Huschilt",
    "alex trracey": "Alex Tracey",
    "alexander wilbur": "Alex Wilbur",
    "jean alain lising": "Jean-Alain Lising",
    "matthew fernandes": "Matt Fernandes",
    "raj randhawa": "Rajveer Randhawa",
    "bill ford": "William Ford",
    "steve medeiros": "Steven Medeiros",
    "cam fraser": "Campbell Fraser",
    "robert ford": "Rob Ford",
    "tedy agnolon": "Ted Agnolon",
    "david gallany": "David Gallant",
    "joe dasilva": "Jose DaSilva",
    "lennie courneyea": "Leonard Courneyea",
    "paddy obrien": "Paddy O'Brien",
    "chuck mason": "Charles Mason",
    "matt lane": "Matthew Lane",
    "michael klaas": "Mike Klaas",
    "rich height": "Richard Height",
    "lawrence gilbert": "Lorne Gilbert",
    "mike rosada": "Michael Rosada",
    "sarvejt nagi": "Sarvejit Nagi",
    "jeffrey leung": "Jeff Leung",
    "joshua matier": "Josh Matier",
    "manav greawl": "Manav Grewal",
    "wesley hutton": "Wes Hutton",
    "zachary payne": "Zack Payne",
    "dave frade": "David Frade",
    "gordon hill": "Gord Hill",
    "ted gonsalves": "Tedlyn Gonsalves",
    "dave kang": "David Kang",
    "david maackay": "David Mackay",
    "jeffrey dunmall": "Jeff Dunmall",
    "mike kinchsular": "Michael Kinchsular",
    "jason lockmam": "Jason Lockman",
    "michael fyfe": "Mike Fyfe",
    "mike goharty": "Mike Gogarty",
    "norman panou": "Norm Panou",
    "adrian macmillian": "Adrian MacMillan",
    "brata eisfeld": "Beata Eisfeld",
    "kev kwok": "Kevin Kwok",
    "steven lambie": "Steve Lambie",
    "tim chung": "Timothy Chung",
    "timoithy chung": "Timothy Chung",
    "jaamrrod bourgeois": "Jarrod Bourgeois",
    "roberrt wagner": "Robert Wagner",
    "riichard hunt": "Richard Hunt",
    # Confirmed rare-name cross-team opponent aliases
    "christopher compierchio": "Chris Compierchio",
    "sylvain cole": "Syl Cole",
    "j paul barbosa": "Paul Barbosa",
}


def strip_sub_suffix(name: str | None) -> str | None:
    if name is None:
        return None
    s = re.sub(r"\s+", " ", name.replace("\xa0", " ")).strip()
    if not s:
        return s
    # Keep placeholder goalies untouched
    if "default goal" in s.lower():
        return s
    # Strip trailing "- SUB", "- Sub", "(Sub)", "SUB", "- Goalie", "( Goalie )"
    s = re.sub(r"\s*(?:[-–]\s*|\(\s*)(?:sub|goalie)\s*\)?\s*$", "", s, flags=re.I).strip()
    s = re.sub(r"\s+\bsub\b\s*$", "", s, flags=re.I).strip()
    s = re.sub(r"\s+", " ", s).strip()
    return s


def build_canonical_name_map(season_dirs: dict) -> dict[str, str]:
    """Scan all season JSONs to pick the best proper-cased canonical name per lowercase key."""
    counts = defaultdict(lambda: defaultdict(int))

    def record(raw: str | None):
        cleaned = strip_sub_suffix(raw)
        if not cleaned:
            return
        low = cleaned.lower()
        if low in NAME_ALIASES:
            cleaned = NAME_ALIASES[low]
            low = cleaned.lower()
        counts[low][cleaned] += 1

    for _, (sdir, _) in season_dirs.items():
        for fn in ("team_roster_stats.json", "team_goalie_stats.json"):
            for r in json.loads((sdir / fn).read_text(encoding="utf-8")):
                record(r.get("player_name"))
        leaders = json.loads((sdir / "division_leaders.json").read_text(encoding="utf-8"))
        for cat in ("skaters", "goalies", "penalties"):
            for r in leaders.get(cat, []):
                record(r.get("player_name"))
        for fn in ("game_logs.json", "playoff_game_logs.json"):
            p = sdir / fn
            if not p.exists():
                continue
            for g in json.loads(p.read_text(encoding="utf-8")):
                record(g.get("home_goalie"))
                record(g.get("away_goalie"))
                record(g.get("bd_goalie"))
                for side in ("home_roster", "away_roster"):
                    for pl in g.get(side, []):
                        record(pl.get("player_name"))
                for side in ("home_scoring", "away_scoring"):
                    for gl in g.get(side, []):
                        record(gl.get("scorer_name"))
                        record(gl.get("assist1_name"))
                        record(gl.get("assist2_name"))
                for side in ("home_penalties", "away_penalties"):
                    for pn in g.get(side, []):
                        record(pn.get("player_name"))

    canon_map = {}
    for low_key, variants in counts.items():
        def rank(item):
            name, cnt = item
            # Prefer proper mixed case (neither all-lower nor all-upper, and every word capitalized if possible)
            is_mixed = (not name.islower()) and (not name.isupper())
            words = name.split()
            all_cap_start = all(w[0].isupper() for w in words if w and w[0].isalpha())
            return (1 if is_mixed else 0, 1 if all_cap_start else 0, cnt)
        best = max(variants.items(), key=rank)[0]
        if best.islower() or best.isupper():
            best = best.title()
        canon_map[low_key] = best
    for alias_low, target in NAME_ALIASES.items():
        canon_map[alias_low] = canon_map.get(target.lower(), target)
    return canon_map


def canon_name(name: str | None, canon_map: dict[str, str]) -> str | None:
    cleaned = strip_sub_suffix(name)
    if not cleaned:
        return cleaned
    low = cleaned.lower()
    if low in NAME_ALIASES:
        target = NAME_ALIASES[low]
        return canon_map.get(target.lower(), target)
    return canon_map.get(low, cleaned)


def insert_game_and_details(cur, g: dict, game_type: str, canon_map: dict[str, str]):
    is_bd_home = bool(g.get("is_blue_devils_home"))
    home_goalie = canon_name(g.get("home_goalie"), canon_map)
    away_goalie = canon_name(g.get("away_goalie"), canon_map)
    bd_goalie = canon_name(g.get("bd_goalie"), canon_map)

    if g.get("has_gamesheet"):
        bd_roster = g.get("home_roster", []) if is_bd_home else g.get("away_roster", [])
        for p in bd_roster:
            cname = canon_name(p.get("player_name"), canon_map)
            if cname in PURE_GOALIES:
                bd_goalie = cname
                if is_bd_home:
                    home_goalie = cname
                else:
                    away_goalie = cname
                break

    cur.execute(
        """INSERT INTO games (
            game_id, season_id, game_type, bracket_or_stage, is_ot, date_iso, date_raw, time_raw,
            rink, status, league_banner, ref1, ref2, home_team_id, home_team, home_score,
            away_team_id, away_team, away_score, is_blue_devils_home, opponent_id, opponent_name,
            bd_score, opp_score, result, home_goalie, away_goalie, bd_goalie, has_gamesheet
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (
            g.get("game_id"), g["season_id"], game_type, g.get("bracket_or_stage"), int(bool(g.get("is_ot"))),
            g.get("date_iso"), g.get("date_raw"), g.get("time_raw"), g.get("rink"), g.get("status"),
            g.get("league_banner"), g.get("ref1"), g.get("ref2"), g.get("home_team_id"), g.get("home_team"),
            g.get("home_score"), g.get("away_team_id"), g.get("away_team"), g.get("away_score"),
            int(is_bd_home), g.get("opponent_id"), g.get("opponent_name"),
            g.get("bd_score"), g.get("opp_score"), g.get("result"),
            home_goalie,
            away_goalie,
            bd_goalie,
            int(bool(g.get("has_gamesheet"))),
        ),
    )

    if not g.get("has_gamesheet"):
        return

    gid = g["game_id"]
    sid = g["season_id"]
    date_iso = g.get("date_iso")

    for side, roster, scoring, penalties, tname, is_bd in [
        ("home", g.get("home_roster", []), g.get("home_scoring", []), g.get("home_penalties", []), g.get("home_team"), is_bd_home),
        ("away", g.get("away_roster", []), g.get("away_scoring", []), g.get("away_penalties", []), g.get("away_team"), not is_bd_home),
    ]:
        for p in roster:
            cur.execute(
                """INSERT INTO game_player_stats
                (game_id, season_id, game_type, date_iso, side, team_name, is_blue_devils, jersey, player_name, g, a, pts, pim)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (gid, sid, game_type, date_iso, side, tname, int(is_bd), p["jersey"], canon_name(p["player_name"], canon_map), p["g"], p["a"], p["pts"], p["pim"]),
            )
        for gl in scoring:
            cur.execute(
                """INSERT INTO game_goals
                (game_id, season_id, game_type, side, team_name, is_blue_devils, period, time_remaining,
                 scorer_jersey, assist1_jersey, assist2_jersey, scorer_name, assist1_name, assist2_name)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (gid, sid, game_type, side, tname, int(is_bd), gl["period"], gl["time_remaining"],
                 gl["scorer_jersey"], gl["assist1_jersey"], gl["assist2_jersey"],
                 canon_name(gl["scorer_name"], canon_map),
                 canon_name(gl["assist1_name"], canon_map),
                 canon_name(gl["assist2_name"], canon_map)),
            )
        for pn in penalties:
            cur.execute(
                """INSERT INTO game_penalties
                (game_id, season_id, game_type, side, team_name, is_blue_devils, period, time_remaining,
                 player_jersey, player_name, pim, infraction)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
                (gid, sid, game_type, side, tname, int(is_bd), pn["period"], pn["time_remaining"],
                 pn["player_jersey"], canon_name(pn["player_name"], canon_map), pn["pim"], pn["infraction"]),
            )


def main():
    if DB_PATH.exists():
        DB_PATH.unlink()
    conn = sqlite3.connect(DB_PATH)
    conn.executescript(SCHEMA_SQL)
    cur = conn.cursor()

    # Collect not_found seasons from historical fetch_manifest.json
    not_found_by_sid = {}
    hist_manifest_path = DATA_DIR / "fetch_manifest.json"
    if hist_manifest_path.exists():
        for m in json.loads(hist_manifest_path.read_text(encoding="utf-8")):
            if m.get("status") != "found":
                not_found_by_sid[m["season_id"]] = m

    # Collect all parsed season directories
    season_dirs = {}
    for sdir in sorted(SEASONS_DIR.iterdir()):
        meta_path = sdir / "metadata.json"
        if sdir.is_dir() and meta_path.exists():
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            season_dirs[meta["season_id"]] = (sdir, meta)

    all_sids = sorted(set(not_found_by_sid.keys()) | set(season_dirs.keys()))
    canon_map = build_canonical_name_map(season_dirs)
    seasons_index = []

    for sid in all_sids:
        if sid not in season_dirs:
            m = not_found_by_sid[sid]
            row = {
                "season_id": sid,
                "dir_name": None,
                "label": m["label"],
                "site_season_label": m.get("site_season_label"),
                "year": m["year"],
                "term": m["term"],
                "source_site": "historical_tnhl",
                "status": "not_found",
                "league": None, "day_of_week": None, "division_id": None, "division_name": None,
                "team_id": None, "team_name": None, "playoff_format": None,
                "standing_pos": None, "division_teams": None,
                "gp": None, "w": None, "l": None, "t": None, "gf": None, "ga": None, "pts": None, "pim": None, "diff": None,
                "gamesheets_count": 0, "playoff_gamesheets_count": 0,
                "playoff_gp": 0, "playoff_w": 0, "playoff_l": 0, "playoff_otl": 0, "playoff_t": 0, "playoff_gf": 0, "playoff_ga": 0,
                "stats_url": m.get("stats_url"), "team_url": None, "division_url": None, "playoff_url": None,
            }
            seasons_index.append(row)
            cur.execute(
                """INSERT INTO seasons VALUES (
                    :season_id, :dir_name, :label, :site_season_label, :year, :term, :source_site,
                    :status, :league, :day_of_week, :division_id, :division_name, :team_id, :team_name,
                    :playoff_format, :standing_pos, :division_teams, :gp, :w, :l, :t, :gf, :ga, :pts,
                    :pim, :diff, :gamesheets_count, :playoff_gamesheets_count, :playoff_gp, :playoff_w,
                    :playoff_l, :playoff_otl, :playoff_t, :playoff_gf, :playoff_ga, :stats_url,
                    :team_url, :division_url, :playoff_url
                )""",
                row,
            )
            continue

        sdir, meta = season_dirs[sid]
        rec = meta.get("regular_season_record", {})
        po_rec = meta.get("playoff_record", {})
        urls = meta.get("source_urls", {})

        row = {
            "season_id": sid,
            "dir_name": meta["dir_name"],
            "label": meta["label"],
            "site_season_label": meta.get("site_season_label"),
            "year": meta["year"],
            "term": meta["term"],
            "source_site": meta["source_site"],
            "status": meta["status"],
            "league": meta.get("league"),
            "day_of_week": meta.get("day_of_week"),
            "division_id": meta.get("division_id"),
            "division_name": meta.get("division_name"),
            "team_id": meta.get("team_id"),
            "team_name": meta.get("team_name"),
            "playoff_format": meta.get("playoff_format"),
            "standing_pos": rec.get("standing_pos"),
            "division_teams": rec.get("division_teams"),
            "gp": rec.get("gp"), "w": rec.get("w"), "l": rec.get("l"), "t": rec.get("t"),
            "gf": rec.get("gf"), "ga": rec.get("ga"), "pts": rec.get("pts"), "pim": rec.get("pim"), "diff": rec.get("diff"),
            "gamesheets_count": meta.get("gamesheets_count", 0),
            "playoff_gamesheets_count": meta.get("playoff_gamesheets_count", 0),
            "playoff_gp": po_rec.get("gp", 0), "playoff_w": po_rec.get("w", 0), "playoff_l": po_rec.get("l", 0),
            "playoff_otl": po_rec.get("otl", 0), "playoff_t": po_rec.get("t", 0),
            "playoff_gf": po_rec.get("gf", 0), "playoff_ga": po_rec.get("ga", 0),
            "stats_url": urls.get("stats"), "team_url": urls.get("team"),
            "division_url": urls.get("division"), "playoff_url": urls.get("playoff"),
        }
        seasons_index.append(row)
        cur.execute(
            """INSERT INTO seasons VALUES (
                :season_id, :dir_name, :label, :site_season_label, :year, :term, :source_site,
                :status, :league, :day_of_week, :division_id, :division_name, :team_id, :team_name,
                :playoff_format, :standing_pos, :division_teams, :gp, :w, :l, :t, :gf, :ga, :pts,
                :pim, :diff, :gamesheets_count, :playoff_gamesheets_count, :playoff_gp, :playoff_w,
                :playoff_l, :playoff_otl, :playoff_t, :playoff_gf, :playoff_ga, :stats_url,
                :team_url, :division_url, :playoff_url
            )""",
            row,
        )

        # Standings
        for r in json.loads((sdir / "standings.json").read_text(encoding="utf-8")):
            cur.execute(
                """INSERT INTO standings (season_id, pos, team_id, team_name, is_blue_devils, gp, w, l, t, gf, ga, pts, pim, diff)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (sid, r["pos"], r["team_id"], r["team_name"], int(bool(r["is_blue_devils"])),
                 r["gp"], r["w"], r["l"], r["t"], r["gf"], r["ga"], r["pts"], r["pim"], r["diff"]),
            )

        # Roster & Goalie stats (with canonical player names; merge any same-season SUB/case duplicates)
        merged_skaters = {}
        for p in json.loads((sdir / "team_roster_stats.json").read_text(encoding="utf-8")):
            cname = canon_name(p["player_name"], canon_map)
            if cname not in merged_skaters:
                merged_skaters[cname] = {
                    "team_id": p["team_id"],
                    "jersey": p["jersey"],
                    "player_name": cname,
                    "gp": p["gp"] or 0,
                    "g": p["g"] or 0,
                    "a": p["a"] or 0,
                    "pts": p["pts"] or 0,
                    "pim": p["pim"] or 0,
                }
            else:
                m = merged_skaters[cname]
                if not m["jersey"] and p["jersey"]:
                    m["jersey"] = p["jersey"]
                m["gp"] += p["gp"] or 0
                m["g"] += p["g"] or 0
                m["a"] += p["a"] or 0
                m["pts"] += p["pts"] or 0
                m["pim"] += p["pim"] or 0
        for m in merged_skaters.values():
            cur.execute(
                """INSERT INTO player_season_stats (season_id, team_id, jersey, player_name, gp, g, a, pts, pim)
                VALUES (?,?,?,?,?,?,?,?,?)""",
                (sid, m["team_id"], m["jersey"], m["player_name"], m["gp"], m["g"], m["a"], m["pts"], m["pim"]),
            )

        merged_goalies = {}
        for g in json.loads((sdir / "team_goalie_stats.json").read_text(encoding="utf-8")):
            cname = canon_name(g["player_name"], canon_map)
            if cname not in merged_goalies:
                merged_goalies[cname] = {
                    "team_id": g["team_id"],
                    "jersey": g["jersey"],
                    "player_name": cname,
                    "gp": g["gp"] or 0,
                    "ga": g["ga"] or 0,
                    "gaa": g["gaa"],
                    "sho": g["sho"] or 0,
                }
            else:
                m = merged_goalies[cname]
                if not m["jersey"] and g["jersey"]:
                    m["jersey"] = g["jersey"]
                m["gp"] += g["gp"] or 0
                m["ga"] += g["ga"] or 0
                m["sho"] += g["sho"] or 0
                m["gaa"] = round(m["ga"] / m["gp"], 2) if m["gp"] else None
        for m in merged_goalies.values():
            cur.execute(
                """INSERT INTO goalie_season_stats (season_id, team_id, jersey, player_name, gp, ga, gaa, sho)
                VALUES (?,?,?,?,?,?,?,?)""",
                (sid, m["team_id"], m["jersey"], m["player_name"], m["gp"], m["ga"], m["gaa"], m["sho"]),
            )

        # Division leaders & schedule
        leaders = json.loads((sdir / "division_leaders.json").read_text(encoding="utf-8"))
        for p in leaders.get("skaters", []):
            cur.execute(
                """INSERT INTO division_leaders (season_id, category, pos, jersey, player_name, team_id, team_name, gp, g, a, pts, pim)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""",
                (sid, "skaters", p["pos"], p["jersey"], canon_name(p["player_name"], canon_map), p["team_id"], p["team_name"],
                 p["gp"], p["g"], p["a"], p["pts"], p["pim"]),
            )
        for g in leaders.get("goalies", []):
            cur.execute(
                """INSERT INTO division_leaders (season_id, category, pos, jersey, player_name, team_id, team_name, gp, ga, gaa, sho)
                VALUES (?,?,?,?,?,?,?,?,?,?,?)""",
                (sid, "goalies", g["pos"], g["jersey"], canon_name(g["player_name"], canon_map), g["team_id"], g["team_name"],
                 g["gp"], g["ga"], g["gaa"], g["sho"]),
            )
        for pn in leaders.get("penalties", []):
            cur.execute(
                """INSERT INTO division_leaders (season_id, category, pos, jersey, player_name, team_id, team_name, gp, pim)
                VALUES (?,?,?,?,?,?,?,?,?)""",
                (sid, "penalties", pn["pos"], pn["jersey"], canon_name(pn["player_name"], canon_map), pn["team_id"], pn["team_name"],
                 pn["gp"], pn["pim"]),
            )
        for ds in json.loads((sdir / "division_schedule.json").read_text(encoding="utf-8")):
            cur.execute(
                """INSERT INTO division_schedule (season_id, game_id, date_iso, date_raw, time_raw, rink,
                    home_team_id, home_team, home_score, away_team_id, away_team, away_score, status)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (sid, ds["game_id"], ds["date_iso"], ds["date_raw"], ds["time_raw"], ds["rink"],
                 ds["home_team_id"], ds["home_team"], ds["home_score"], ds["away_team_id"], ds["away_team"],
                 ds["away_score"], ds["status"]),
            )

        # Regular-season game logs
        for g in json.loads((sdir / "game_logs.json").read_text(encoding="utf-8")):
            insert_game_and_details(cur, g, "regular", canon_map)

        # Reconcile goalie_season_stats for PURE_GOALIES whenever a regular-season game
        # was reassigned from Default Goal/Goalie (or mis-assigned) to them.
        for pg_name in PURE_GOALIES:
            row_gm = cur.execute(
                """SELECT COUNT(*) AS gp,
                          COALESCE(SUM(opp_score), 0) AS ga,
                          COALESCE(SUM(CASE WHEN opp_score = 0 THEN 1 ELSE 0 END), 0) AS sho
                   FROM games
                   WHERE season_id = ? AND game_type = 'regular'
                     AND bd_goalie = ? AND result IN ('W', 'L', 'T')""",
                (sid, pg_name),
            ).fetchone()
            gm_gp, gm_ga, gm_sho = row_gm[0], row_gm[1], row_gm[2]
            if gm_gp > 0:
                existing = cur.execute(
                    "SELECT id, gp FROM goalie_season_stats WHERE season_id = ? AND player_name = ?",
                    (sid, pg_name),
                ).fetchone()
                gm_gaa = round(gm_ga / gm_gp, 3)
                if existing:
                    if gm_gp > (existing[1] or 0):
                        cur.execute(
                            "UPDATE goalie_season_stats SET gp = ?, ga = ?, gaa = ?, sho = ? WHERE id = ?",
                            (gm_gp, gm_ga, gm_gaa, gm_sho, existing[0]),
                        )
                else:
                    cur.execute(
                        """INSERT INTO goalie_season_stats (season_id, team_id, jersey, player_name, gp, ga, gaa, sho)
                           VALUES (?, ?, '1', ?, ?, ?, ?, ?)""",
                        (sid, meta.get("team_id"), pg_name, gm_gp, gm_ga, gm_gaa, gm_sho),
                    )

        # Playoff standings & games
        po = json.loads((sdir / "playoff_results.json").read_text(encoding="utf-8"))
        for gname, rows in po.get("groups_standings", {}).items():
            for r in rows:
                cur.execute(
                    """INSERT INTO playoff_standings (season_id, group_name, pos, team_id, team_name, is_blue_devils,
                        gp, w, l, otl, gf, ga, pts, pim, diff)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                    (sid, gname, r["pos"], r["team_id"], r["team_name"], int(bool(r["is_blue_devils"])),
                     r["gp"], r["w"], r["l"], r["otl"], r["gf"], r["ga"], r["pts"], r.get("pim"), r["diff"]),
                )
        for pg in po.get("games", []):
            cur.execute(
                """INSERT INTO playoff_games (season_id, game_id, playoff_format, bracket_or_stage, game_slot,
                    date_raw, rink, home_team_id, home_team, home_score, away_team_id, away_team, away_score,
                    is_ot, matchup_label, involves_blue_devils, bd_result, has_gamesheet)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (sid, pg.get("game_id"), pg["playoff_format"], pg["bracket_or_stage"], pg["game_slot"],
                 pg["date_raw"], pg["rink"], pg["home_team_id"], pg["home_team"], pg["home_score"],
                 pg["away_team_id"], pg["away_team"], pg["away_score"], int(bool(pg["is_ot"])),
                 pg["matchup_label"], int(bool(pg["involves_blue_devils"])), pg["bd_result"],
                 int(bool(pg.get("has_gamesheet", False)))),
            )

        # Playoff game logs (with box scores, on current_tnhl seasons!)
        po_logs_path = sdir / "playoff_game_logs.json"
        if po_logs_path.exists():
            for pg in json.loads(po_logs_path.read_text(encoding="utf-8")):
                insert_game_and_details(cur, pg, "playoff", canon_map)

    conn.commit()
    conn.close()

    # Write unified seasons_index.json & .csv
    (DATA_DIR / "seasons_index.json").write_text(json.dumps(seasons_index, indent=2, ensure_ascii=False), encoding="utf-8")
    with (DATA_DIR / "seasons_index.csv").open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(seasons_index[0].keys()), extrasaction="ignore")
        w.writeheader()
        for r in seasons_index:
            w.writerow(r)

    print(f"Built unified database {DB_PATH} covering {len(seasons_index)} seasons ({all_sids[0]} .. {all_sids[-1]}).")


if __name__ == "__main__":
    main()
