# Blue Devils (Brampton True North Hockey) — Stats Hub & Historical Archive (2010–2027)

Complete historical and current team stats, division standings, division leaders, full box-score game logs, playoff results, and a **zero-server static web dashboard** for the **Blue Devils** (905 - Wednesday, Brampton True North Hockey League).

## Live Dashboard Features (`docs/`)
- **Overview:** All-time Regular Season vs. Playoff KPIs, Championships/Finals/1st-Place banners, Winter 2026-27 live status, season-by-season trend chart, top goal/assist chemistry duos, and full 2010–2027 timeline.
- **Regular Season vs. Playoffs:** Dedicated side-by-side team comparison (all-time & 2024+ box-score era), Playoff Skater & Goalie Box-Score leaderboards with **Clutch Δ (Playoff PPG vs. 2024+ Regular PPG)**, clickable playoff box-score games, and full 2010–2026 playoff history.
- **Leaderboards:** Sortable/searchable Career Skaters (Regular & Playoffs 2024+), Career Goalies, and Single-Season Records.
- **Player Profiles:** Click any Blue Devils player to see career splits, season-by-season chart & table, top chemistry linemates, milestones, and clickable Regular + Playoff game logs.
- **Season Explorer & Box Scores:** Pick any of the 31 Blue Devils seasons to view standings, roster, goalies, division leaders, playoff bracket/RR, and click any of the **526 games** for the complete box score (period scoring, penalties, goalies, refs, and both rosters).
- **Rivalries & Opponent Player Leaderboard:** Head-to-head team record (All / Regular / Playoffs) + **Opponent Player Leaderboard ("Blue Devils Killers")** compiled from all 526 box scores, with clickable game logs vs. the Blue Devils.
- **Splits (Rink & Home/Away):** Record by Rink (`Tire World - Gold`, `Blue Rink`, `Red Rink`, `Spectator`, `Ford PC 3`), Home vs. Away splits (Regular / Playoffs / Combined), Summer vs. Winter, Start-Time slots, and Period-by-Period scoring.

## Preview Locally

```bash
python3 -m http.server 8000 --directory docs
```

Then open `http://localhost:8000` in your browser.

## Share With Teammates (Free, No Webserver)

### Option A: GitHub Pages *(Recommended — includes Thursday auto-refresh)*
1. Create a GitHub repository and push this folder (`git init && git add . && git commit -m "Initial Blue Devils stats hub" && git push`).
2. In your GitHub repo go to **Settings → Pages → Build and deployment**:
   - **Source:** Deploy from a branch
   - **Branch:** `main` → **`/docs`** → Save.
3. Share your live link (`https://<your-username>.github.io/<repo-name>/`) with your team!
4. `.github/workflows/update-stats.yml` automatically refreshes Winter 2026-27 every Thursday morning after Wednesday games (or anytime manually under the **Actions** tab).

### Option B: Netlify Drop / Cloudflare Pages
- Drag and drop the `docs/` folder directly onto [app.netlify.com/drop](https://app.netlify.com/drop) or connect to Cloudflare Pages with publish directory `docs` — instant shareable URL, zero server.

## Coverage — 34 Seasons Checked (Summer 2010 – Winter 2026-27)

| Era | Source Website | Seasons | Box Scores |
|---|---|---|---|
| **Summer 2010 – Winter 2023-24** (`201005`–`202309`) | `histroricalstats.truenorthhockey.com` (`stats_id=2`) | 24 played, 1 COVID-cancelled (`202009`), 3 absent (`201809`, `202005`, `202105`) | 419 regular-season game sheets |
| **Summer 2024 – Winter 2026-27** (`202405`–`202609`) | `truenorthhockey.com` (905 Wednesday) | 5 completed + 1 in progress (`202609`, `divteamID=1151`) | 92 regular-season + 15 playoff game sheets |
| **Total** | Both sites unified | **30 active seasons** (31 season folders + 3 absent) | **526 full box-score game sheets** |

## Refreshing the Current Season Locally

```bash
python3 scripts/scrape_current.py fetch --current-only --refresh-current
python3 scripts/scrape_current.py parse
python3 scripts/build_database.py
python3 scripts/export_dashboard_data.py
```
