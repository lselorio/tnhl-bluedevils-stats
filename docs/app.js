(() => {
  'use strict';

  // ---- State & Caches ----
  const state = {
    core: null,
    playersDetail: null,
    opponentsDetail: null,
    seasonCache: new Map(),
    charts: new Map(),
    activeTab: 'overview',
    selectedSeasonId: '202609',
    // Filter states
    overviewChartMode: 'regular', // 'regular' | 'playoffs'
    lbSubTab: 'skaters_reg',      // 'skaters_reg' | 'skaters_po' | 'goalies' | 'single_season'
    lbSearch: '',
    lbMinGp: 1,
    lbSort: { col: 'pts', dir: 'desc' },
    singleSeasonTerm: 'winter',   // 'winter' | 'summer' | 'all'
    rivSubTab: 'teams',           // 'teams' | 'opp_players'
    rivMode: 'all',               // 'all' | 'regular' | 'playoffs'
    rivSearch: '',
    rivMinGp: 1,
    rivSort: { col: 'gp', dir: 'desc' },
    oppPlayerSort: { col: 'pts', dir: 'desc' },
    oppGoalieSort: { col: 'gp', dir: 'desc' },
    splitsMode: 'regular',        // 'all' | 'regular' | 'playoffs_all' | 'playoffs_boxscore'
    splitsTimeView: 'hour',       // 'hour' | 'exact' | 'bucket'
    heatmapMetric: 'diff',        // 'diff' | 'gf' | 'ga'
    refMinGp: 1,
    refSort: { col: 'gp', dir: 'desc' },
    yearSort: { col: 'year', dir: 'desc' },
    bestGamesMode: 'all',         // 'all' | 'regular' | 'playoffs'
    bgHtPlayer: '',
    goalieHistMode: 'regular',    // 'regular' | 'playoffs' | 'all'
    mercyMode: 'all',             // 'all' | 'regular' | 'playoffs'
    streaksMode: 'regular',       // 'regular' | 'all'
    penaltiesMode: 'all',         // 'all' | 'regular' | 'playoffs'
    stMode: 'regular',            // 'regular' | 'playoffs' | 'all'
    stSeasonSort: { col: 'season_id', dir: 'desc' },
    stPlayerSort: { col: 'st_pts', dir: 'desc' },
    msShowAll: false,
    clutchMode: 'regular',        // 'regular' | 'playoffs' | 'all'
    clutchSort: { col: 'p3', dir: 'desc' },
    impactMinGp: 20,
    impactSort: { col: 'delta_pts_pct', dir: 'desc' },
    upcomingIdx: 0,
    paceScope: 'all',             // 'all' | 'same_term'
    pacePlayerMetric: 'points',   // 'points' | 'goals'
    timelineTerm: 'all',          // 'all' | 'winter' | 'summer'
    timelineSort: { col: 'season_id', dir: 'desc' },
    seRosterSort: { col: 'pts', dir: 'desc' },
    jerseySort: { col: 'pts', dir: 'desc' },
  };

  // ---- Utilities ----
  const esc = (s) => {
    if (s == null) return '';
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  };

  const fmtDiff = (n) => {
    if (n == null) return '—';
    const cls = n > 0 ? 'pos-diff' : n < 0 ? 'neg-diff' : '';
    const sign = n > 0 ? '+' : '';
    return `<span class="${cls}">${sign}${n}</span>`;
  };

  const fmtRec = (r, includeOtl = false) => {
    if (!r) return '—';
    if (includeOtl) return `${r.w}-${r.l}-${r.otl || 0}`;
    if (r.otl) return `${r.w}-${r.l}-${r.t || 0}-${r.otl}`;
    return `${r.w}-${r.l}-${r.t || 0}`;
  };

  const resultBadge = (res) => {
    if (!res) return '<span class="badge badge-muted">—</span>';
    const r = res.toUpperCase();
    if (r === 'W') return '<span class="badge badge-w">W</span>';
    if (r === 'L') return '<span class="badge badge-l">L</span>';
    if (r === 'T') return '<span class="badge badge-t">T</span>';
    if (r === 'OTL') return '<span class="badge badge-otl">OTL</span>';
    return `<span class="badge badge-muted">${esc(res)}</span>`;
  };

  const finishBadge = (finish) => {
    if (!finish || finish === '—') return '<span class="badge badge-muted">—</span>';
    if (finish.includes('Champs') || finish === 'Champions') return `<span class="badge badge-gold">🏆 ${esc(finish)}</span>`;
    if (finish.includes('Finalist')) return `<span class="badge badge-blue">🥈 ${esc(finish)}</span>`;
    if (finish === 'In Progress') return `<span class="badge badge-w">Live</span>`;
    return `<span class="badge badge-muted">${esc(finish)}</span>`;
  };

  const seasonLabel = (sid) => {
    if (!sid || !state.core) return sid || '—';
    const found = state.core.seasons.find((s) => s.season_id === sid);
    return found ? found.label : sid;
  };

  const shortSeason = (lbl) => String(lbl || '').replace(/^(?:Winter|Summer)\s+/i, '');
  const shortDiv = (d) => String(d || '').replace(/Recreational\s+Group\s*/i, 'RG ');
  const shortRink = (r) => String(r || '').replace(/^Tire World\s*-\s*/i, '').replace(/\s+Rink$/i, '');

  const destroyChart = (key) => {
    const ch = state.charts.get(key);
    if (ch) {
      ch.destroy();
      state.charts.delete(key);
    }
  };

  const makeChart = (key, canvasId, config) => {
    destroyChart(key);
    if (typeof Chart === 'undefined') return;
    const el = document.getElementById(canvasId);
    if (!el) return;
    const ch = new Chart(el.getContext('2d'), config);
    state.charts.set(key, ch);
  };

  const chartDefaults = {
    gridColor: 'rgba(43, 66, 109, 0.45)',
    tickColor: '#8ea3c7',
  };

  function renderGoalieHistChart(chartKey, canvasId, hist) {
    if (!hist || !hist.buckets || !hist.buckets.length) {
      destroyChart(chartKey);
      return;
    }
    const b = hist.buckets;
    makeChart(chartKey, canvasId, {
      type: 'bar',
      data: {
        labels: b.map((x) => `${x.ga} GA`),
        datasets: [
          { label: 'Wins', data: b.map((x) => x.w), backgroundColor: '#10b981', borderRadius: 3 },
          { label: 'Ties / OTL', data: b.map((x) => x.t), backgroundColor: '#94a3b8', borderRadius: 3 },
          { label: 'Losses', data: b.map((x) => x.l), backgroundColor: '#ef4444', borderRadius: 3 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { color: '#cbd5e1' } },
          tooltip: {
            callbacks: {
              footer: (items) => {
                const idx = items[0].dataIndex;
                const row = b[idx];
                return `Total: ${row.gp} GP (${row.w}-${row.l}-${row.t})`;
              },
            },
          },
        },
        scales: {
          x: { stacked: true, ticks: { color: chartDefaults.tickColor }, grid: { color: 'transparent' } },
          y: { stacked: true, beginAtZero: true, title: { display: true, text: 'Games', color: '#8ea3c7' }, ticks: { color: chartDefaults.tickColor }, grid: { color: chartDefaults.gridColor } },
        },
      },
    });
  }

  function goalieHistBlockHtml(goalieName, hist, prefix, mode) {
    if (!hist || !hist.total_gp) {
      return `<p style="color:var(--text-dim);font-size:12px">No box-score starts recorded for ${esc(goalieName)} in this category.</p>`;
    }
    return `
      <div class="compare-box mb-16">
        <div class="compare-side accent-green">
          <div class="compare-head">3 or Fewer Goals Allowed (0–3 GA)</div>
          <div class="compare-rec" style="font-size:24px">${hist.le3.w}-${hist.le3.l}-${hist.le3.t} <span style="font-size:15px;color:#34d399">(${hist.le3.pts_pct}%)</span></div>
          <div class="compare-metrics"><span>Starts: <strong>${hist.le3.gp}</strong> (${((hist.le3.gp / hist.total_gp) * 100).toFixed(1)}% of games)</span></div>
        </div>
        <div class="compare-side accent-gold">
          <div class="compare-head">4 or More Goals Allowed (4+ GA)</div>
          <div class="compare-rec" style="font-size:24px">${hist.ge4.w}-${hist.ge4.l}-${hist.ge4.t} <span style="font-size:15px;color:#f87171">(${hist.ge4.pts_pct}%)</span></div>
          <div class="compare-metrics"><span>Starts: <strong>${hist.ge4.gp}</strong> (${((hist.ge4.gp / hist.total_gp) * 100).toFixed(1)}% of games)</span></div>
        </div>
      </div>
      <div class="chart-box short mb-16">
        <canvas id="${prefix}-canvas"></canvas>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Goals Allowed</th>
              ${hist.buckets.map((x) => `<th class="num">${x.ga} GA</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Games</strong></td>
              ${hist.buckets.map((x) => `<td class="num"><strong>${x.gp}</strong></td>`).join('')}
            </tr>
            <tr>
              <td style="color:#34d399">Wins</td>
              ${hist.buckets.map((x) => `<td class="num" style="color:#34d399">${x.w}</td>`).join('')}
            </tr>
            <tr>
              <td style="color:#f87171">Losses</td>
              ${hist.buckets.map((x) => `<td class="num" style="color:#f87171">${x.l}</td>`).join('')}
            </tr>
            <tr>
              <td style="color:var(--text-muted)">Ties/OTL</td>
              ${hist.buckets.map((x) => `<td class="num">${x.t}</td>`).join('')}
            </tr>
          </tbody>
        </table>
      </div>
    `;
  }

  // ---- Data Loaders ----
  const dataVer = () => (state.core && state.core.generated_at ? `?v=${encodeURIComponent(state.core.generated_at)}` : '');

  async function loadCore() {
    const res = await fetch('data/core.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('Failed to load core.json');
    state.core = await res.json();
  }

  async function loadSeason(seasonId) {
    if (state.seasonCache.has(seasonId)) return state.seasonCache.get(seasonId);
    const res = await fetch(`data/seasons/${seasonId}.json${dataVer()}`, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`Failed to load season ${seasonId}`);
    const data = await res.json();
    state.seasonCache.set(seasonId, data);
    return data;
  }

  async function loadPlayersDetail() {
    if (state.playersDetail) return state.playersDetail;
    const res = await fetch(`data/players_detail.json${dataVer()}`, { cache: 'no-cache' });
    if (!res.ok) throw new Error('Failed to load players_detail.json');
    state.playersDetail = await res.json();
    return state.playersDetail;
  }

  async function loadOpponentsDetail() {
    if (state.opponentsDetail) return state.opponentsDetail;
    const res = await fetch(`data/opponents_detail.json${dataVer()}`, { cache: 'no-cache' });
    if (!res.ok) throw new Error('Failed to load opponents_detail.json');
    state.opponentsDetail = await res.json();
    return state.opponentsDetail;
  }

  function applyStickyColumns(root) {
    if (!root) return;
    root.querySelectorAll('table.data-table').forEach((tbl) => {
      const ths = tbl.querySelectorAll('thead th');
      if (ths.length >= 5) {
        const firstTxt = (ths[0].textContent || '').trim().toLowerCase();
        const idx = (firstTxt === '#' || firstTxt === 'pos') && ths.length > 1 ? 1 : 0;
        ths[idx].classList.add('col-sticky');
        tbl.querySelectorAll('tbody tr').forEach((tr) => {
          const td = tr.children[idx];
          if (td && !td.hasAttribute('colspan')) td.classList.add('col-sticky');
        });
      }
    });
    // Mark horizontally & vertically overflowing table wrappers and attach Expand/Collapse toggles
    const updateScrollHints = () => {
      const wraps = (root.classList && root.classList.contains('table-wrap'))
        ? [root]
        : Array.from(root.querySelectorAll('.table-wrap'));
      wraps.forEach((wrap) => {
        const canScrollX = wrap.scrollWidth > wrap.clientWidth + 2;
        wrap.classList.toggle('is-scrollable', canScrollX);
        if (canScrollX) {
          wrap.classList.toggle('at-end', wrap.scrollLeft + wrap.clientWidth >= wrap.scrollWidth - 4);
          wrap.classList.toggle('is-scrolled', wrap.scrollLeft > 12);
        } else {
          wrap.classList.remove('at-end', 'is-scrolled');
        }

        const isExp = wrap.classList.contains('is-expanded');
        const canScrollY = !isExp && (wrap.scrollHeight > wrap.clientHeight + 24);
        wrap.classList.toggle('is-v-scrollable', canScrollY);
        const atBottom = !canScrollY || (wrap.scrollTop + wrap.clientHeight >= wrap.scrollHeight - 4);
        wrap.classList.toggle('at-bottom', atBottom);

        const nextEl = wrap.nextElementSibling;
        let bar = (nextEl && nextEl.classList.contains('table-expand-bar')) ? nextEl : null;
        const rowCount = wrap.querySelectorAll('tbody tr').length;

        if (canScrollY || isExp) {
          if (!bar && wrap.parentElement) {
            bar = document.createElement('div');
            bar.className = 'table-expand-bar';
            if (wrap.classList.contains('mb-24')) bar.classList.add('mb-24');
            else if (wrap.classList.contains('mb-16')) bar.classList.add('mb-16');
            bar.innerHTML = '<span class="table-expand-meta"></span><button type="button" class="table-expand-btn"></button>';
            wrap.insertAdjacentElement('afterend', bar);
            const btn = bar.querySelector('.table-expand-btn');
            btn.addEventListener('click', () => {
              const nowExp = wrap.classList.toggle('is-expanded');
              if (!nowExp) {
                wrap.scrollTop = 0;
                const rect = wrap.getBoundingClientRect();
                if (rect.top < 0) wrap.scrollIntoView({ block: 'nearest' });
              }
              requestAnimationFrame(() => applyStickyColumns(wrap));
            });
          }
          if (bar) {
            wrap.classList.add('has-expand-bar');
            bar.classList.toggle('is-expanded-bar', isExp);
            bar.classList.toggle('at-bottom-bar', atBottom);
            const meta = bar.querySelector('.table-expand-meta');
            const btn = bar.querySelector('.table-expand-btn');
            if (meta) meta.textContent = isExp ? `Showing all ${rowCount} rows` : `Scroll table for more • ${rowCount} rows`;
            if (btn) btn.textContent = isExp ? 'Collapse ▴' : `Expand all (${rowCount}) ▾`;
          }
        } else {
          wrap.classList.remove('has-expand-bar');
          if (bar) bar.remove();
        }

        if (!wrap.dataset.scrollBound) {
          wrap.dataset.scrollBound = '1';
          wrap.addEventListener('scroll', () => {
            if (wrap.classList.contains('is-scrollable')) {
              wrap.classList.toggle('at-end', wrap.scrollLeft + wrap.clientWidth >= wrap.scrollWidth - 4);
              wrap.classList.toggle('is-scrolled', wrap.scrollLeft > 12);
            }
            if (wrap.classList.contains('is-v-scrollable')) {
              const bot = wrap.scrollTop + wrap.clientHeight >= wrap.scrollHeight - 4;
              wrap.classList.toggle('at-bottom', bot);
              const nEl = wrap.nextElementSibling;
              if (nEl && nEl.classList.contains('table-expand-bar')) {
                nEl.classList.toggle('at-bottom-bar', bot);
              }
            }
          }, { passive: true });
        }
      });
    };
    requestAnimationFrame(updateScrollHints);
  }

  let _resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(_resizeTimer);
    _resizeTimer = setTimeout(() => {
      const panel = document.getElementById(`tab-${state.activeTab}`);
      if (panel) applyStickyColumns(panel);
      const modalBackdrop = document.getElementById('modal-backdrop');
      if (modalBackdrop && !modalBackdrop.classList.contains('hidden')) {
        applyStickyColumns(document.getElementById('modal-body'));
      }
    }, 180);
  }, { passive: true });

  // ---- Navigation & Routing ----
  function switchTab(tab, seasonId = null) {
    state.activeTab = tab;
    if (seasonId) state.selectedSeasonId = seasonId;

    let activeNavBtn = null;
    document.querySelectorAll('.nav-btn').forEach((b) => {
      const isAct = b.dataset.tab === tab;
      b.classList.toggle('active', isAct);
      if (isAct) activeNavBtn = b;
    });
    if (activeNavBtn && activeNavBtn.scrollIntoView) {
      activeNavBtn.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    }
    document.querySelectorAll('.tab-panel').forEach((p) => {
      p.classList.toggle('hidden', p.id !== `tab-${tab}`);
    });

    const newHash = tab === 'season' ? `#season/${state.selectedSeasonId}` : `#${tab}`;
    if (window.location.hash !== newHash) {
      history.replaceState(null, '', newHash);
    }

    renderActiveTab();
  }

  function renderActiveTab() {
    if (!state.core) return;
    switch (state.activeTab) {
      case 'overview': renderOverview(); break;
      case 'playoffs': renderPlayoffs(); break;
      case 'leaderboards': renderLeaderboards(); break;
      case 'goaltending': renderGoaltending(); break;
      case 'bestgames': renderBestGames(); break;
      case 'mercy': renderMercy(); break;
      case 'penalties': renderPenalties(); break;
      case 'specialteams': renderSpecialTeams(); break;
      case 'season': renderSeasonExplorer(); break;
      case 'rivalries': renderRivalries(); break;
      case 'splits': renderSplits(); break;
    }
    applyStickyColumns(document.getElementById(`tab-${state.activeTab}`));
  }

  function parseHash() {
    const h = (window.location.hash || '#overview').replace(/^#/, '');
    if (h.startsWith('season/')) {
      const sid = h.split('/')[1];
      return { tab: 'season', seasonId: sid || '202609' };
    }
    const valid = ['overview', 'playoffs', 'leaderboards', 'goaltending', 'bestgames', 'mercy', 'penalties', 'specialteams', 'season', 'rivalries', 'splits'];
    return { tab: valid.includes(h) ? h : 'overview', seasonId: null };
  }

  const ordinal = (n) => {
    if (!n) return '—';
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  };

  // ---- Header Meta ----
  function renderHeaderMeta() {
    const cur = state.core.seasons.find((s) => s.status === 'in_progress');
    const cov = state.core.coverage;
    const el = document.getElementById('header-meta');
    el.innerHTML = `
      ${cur ? `<button class="live-pill" id="jump-current-season"><span class="live-dot"></span>${esc(cur.label)}: ${cur.w}-${cur.l}-${cur.t} (${ordinal(cur.standing_pos)})</button>` : ''}
      <span class="badge badge-blue">${cov.active_seasons} Seasons • ${cov.total_boxscores} Box Scores</span>
      <span class="badge badge-muted" title="Last data refresh">Updated ${esc(state.core.generated_at)}</span>
    `;
    const btn = document.getElementById('jump-current-season');
    if (btn && cur) btn.addEventListener('click', () => switchTab('season', cur.season_id));
    document.getElementById('footer-updated').textContent = `Last updated: ${state.core.generated_at}`;
  }

  // =========================================================================
  // TAB 1: OVERVIEW
  // =========================================================================
  function renderOverview() {
    const el = document.getElementById('tab-overview');
    const ft = state.core.franchise_totals;
    const reg = ft.regular;
    const po = ft.playoffs_all;
    const b = state.core.banners;
    const cur = state.core.seasons.find((s) => s.status === 'in_progress');
    const activeSeasons = state.core.seasons.filter((s) => s.status === 'played' || s.status === 'in_progress');
    const stData = state.core.streaks && state.core.streaks[state.streaksMode];
    const curStreak = state.core.streaks && state.core.streaks.regular && state.core.streaks.regular.current;

    const renderStreakTable = (catKey, title, rows, color, showRecord) => `
      <div>
        <h4 style="margin:0 0 8px;color:${color}">${title}</h4>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>#</th><th class="num">Streak</th>${showRecord ? '<th class="num">Record</th>' : ''}<th class="num">GF-GA</th><th>Dates</th><th>Season(s)</th></tr>
            </thead>
            <tbody>
              ${rows.map((r, i) => {
                const spanHtml = r.start_season_id === r.end_season_id
                  ? `<button class="link-btn" data-open-season="${r.end_season_id}">${esc(shortSeason(r.end_season))}</button>`
                  : `<button class="link-btn" data-open-season="${r.start_season_id}">${esc(shortSeason(r.start_season))}</button> → <button class="link-btn" data-open-season="${r.end_season_id}">${esc(shortSeason(r.end_season))}</button>`;
                return `<tr class="clickable${r.active ? ' highlight-row' : ''}" data-open-streak="${state.streaksMode}:${catKey}:${i}" title="Click to view all ${r.len} games in this streak">
                  <td class="num">${i + 1}</td>
                  <td class="num"><strong style="color:${color}">${r.len} GP</strong> ${r.active ? '<span class="badge badge-w">ACTIVE</span>' : ''}</td>
                  ${showRecord ? `<td class="num">${r.w}-${r.l}-${r.t}</td>` : ''}
                  <td class="num">${r.gf}-${r.ga}</td>
                  <td style="white-space:nowrap;font-size:12px;color:var(--text-muted)">${esc(r.start_date)} → ${esc(r.end_date)}</td>
                  <td style="font-size:12px">${spanHtml}</td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    el.innerHTML = `
      <div class="section-head">
        <div>
          <h2 class="section-title">Franchise Overview</h2>
          <p class="section-sub">Every Blue Devils season at True North Brampton from Summer 2010 through Winter 2026-27 • <strong>Last updated: ${esc(state.core.generated_at)}</strong></p>
        </div>
      </div>

      <div class="grid grid-4 mb-24">
        <div class="kpi-card">
          <div class="kpi-label">Regular Season All-Time</div>
          <div class="kpi-value">${reg.w}-${reg.l}-${reg.t}</div>
          <div class="kpi-detail">${reg.gp} GP • ${reg.pts_pct}% Pts% • ${reg.gf} GF / ${reg.ga} GA (${fmtDiff(reg.diff)})</div>
        </div>
        <div class="kpi-card gold">
          <div class="kpi-label">Playoffs All-Time (2010–2026)</div>
          <div class="kpi-value">${po.w}-${po.l}${po.otl ? `-${po.otl}` : ''}</div>
          <div class="kpi-detail">${po.gp} GP • ${po.win_pct}% Win% • ${po.gf} GF / ${po.ga} GA (${fmtDiff(po.diff)})</div>
        </div>
        <div class="kpi-card green">
          <div class="kpi-label">${cur ? esc(cur.label) + ' (Current)' : 'Latest Season'}</div>
          <div class="kpi-value">${cur ? `${cur.w}-${cur.l}-${cur.t}` : '—'} ${curStreak && curStreak.len >= 2 ? `<span class="badge ${curStreak.type === 'W' ? 'badge-w' : 'badge-l'}" style="vertical-align:middle;font-size:12px">${curStreak.type}${curStreak.len}</span>` : ''}</div>
          <div class="kpi-detail">${cur ? `${cur.division_name} • Pos ${cur.standing_pos}/${cur.division_teams} • ${cur.gf} GF / ${cur.ga} GA (${fmtDiff(cur.diff)})` : ''}</div>
        </div>
        <div class="kpi-card purple">
          <div class="kpi-label">Trophy Case &amp; Banners</div>
          <div class="kpi-value">${b.championships.length} Titles</div>
          <div class="kpi-detail">${b.finalists.length} Finals Runner-Up • ${b.first_place_regular.length} First-Place Finishes</div>
        </div>
      </div>

      ${(() => {
        const allUp = (cur && state.core.upcoming_games) || [];
        if (!allUp.length) return '';
        let todayIso = '';
        try {
          todayIso = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' }).format(new Date());
        } catch (_e) {
          todayIso = new Date().toISOString().slice(0, 10);
        }
        const futureGames = allUp.filter((g) => g.date_iso >= todayIso);
        if (!futureGames.length) return '';
        if (state.upcomingIdx >= futureGames.length) state.upcomingIdx = 0;
        const ng = futureGames[state.upcomingIdx];
        const ost = ng.opp_standing;
        const oh2h = ng.opp_h2h;
        const topThreat = ng.opp_top_scorer;
        const tv = ng.trivia || {};
        const timeStat = (tv.time_exact && tv.time_exact.gp >= 3) ? tv.time_exact : (tv.time_hour || tv.time_exact);
        const otd = ng.on_this_date || { label: ng.date_short, summary: { gp: 0 }, games: [] };
        const otdSum = otd.summary || { gp: 0 };
        const triviaBox = (lbl, rec, extra = '') => {
          if (!rec || !rec.gp) {
            return `<div class="ng-trivia-box"><div class="ng-trivia-lbl">${esc(lbl)}</div><div class="ng-trivia-val">—</div><div class="ng-trivia-sub">No prior games</div></div>`;
          }
          const col = rec.pts_pct >= 50 ? '#34d399' : rec.pts_pct < 40 ? '#f87171' : 'var(--cyan)';
          return `
            <div class="ng-trivia-box">
              <div class="ng-trivia-lbl">${esc(lbl)}</div>
              <div class="ng-trivia-val" style="color:${col}">${rec.w}-${rec.l}-${rec.t} <span style="font-size:14px;color:var(--text-muted)">(${rec.pts_pct.toFixed(1)}%)</span></div>
              <div class="ng-trivia-sub">${rec.gp} GP • ${rec.gf_pg.toFixed(1)} GF / ${rec.ga_pg.toFixed(1)} GA${extra ? ` • ${extra}` : ''}</div>
            </div>
          `;
        };
        const meetingsHtml = (ng.season_meetings && ng.season_meetings.length)
          ? ng.season_meetings.map((m) => {
              const inner = `${esc(m.d.slice(5))}: ${esc(m.sc)} ${resultBadge(m.res)}`;
              return m.bs
                ? `<button class="link-btn" style="font-size:12px" data-open-game="${m.sid}:${m.gid}:regular">${inner}</button>`
                : `<span>${inner}</span>`;
            }).join(' &nbsp;•&nbsp; ')
          : '<span style="color:var(--text-dim)">First meeting this season</span>';
        return `
          <div class="card next-game-card mb-24">
            <div class="controls-bar" style="margin-bottom:10px">
              <h3 class="card-title" style="margin:0;color:var(--cyan)">
                ${state.upcomingIdx === 0 ? 'Next Up — Upcoming Game Preview' : 'Upcoming Schedule Preview'}
                <small>${esc(ng.season_label)} • ${esc(ng.division_name)}</small>
              </h3>
              <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px">
                <button class="pill-btn" style="border-color:rgba(56,189,248,0.45);color:var(--cyan)" data-open-share-preview="${ng.game_id}" title="Generate shareable WhatsApp preview image">Share Graphic ↗</button>
                ${futureGames.length > 1 ? `
                  <div class="pill-group" id="ov-upcoming-pills">
                    ${futureGames.slice(0, 4).map((ug, idx) => `
                      <button class="pill-btn ${idx === state.upcomingIdx ? 'active' : ''}" data-ug-idx="${idx}">${idx === 0 ? 'Next: ' : ''}${esc(ug.date_short)}</button>
                    `).join('')}
                  </div>
                ` : ''}
              </div>
            </div>

            <div class="ng-hero">
              <div>
                <div class="ng-matchup">
                  ${ng.is_home
                    ? `Blue Devils <span style="color:var(--text-dim);font-weight:600">vs</span> <button class="link-btn" data-open-opp-team="${esc(ng.opponent)}">${esc(ng.opponent)}</button>`
                    : `Blue Devils <span style="color:var(--text-dim);font-weight:600">@</span> <button class="link-btn" data-open-opp-team="${esc(ng.opponent)}">${esc(ng.opponent)}</button>`}
                  <span class="badge ${ng.is_home ? 'badge-blue' : 'badge-muted'}" style="vertical-align:middle;margin-left:6px">${ng.is_home ? 'HOME' : 'AWAY'}</span>
                </div>
                <div class="ng-when">
                  <strong>${esc(ng.date_display)}</strong> • <strong>${esc(ng.time_display)}</strong> • <strong>${esc(ng.rink)}</strong>
                  &nbsp;•&nbsp; <button class="link-btn" style="font-size:12px" data-open-opp-team="${esc(ng.opponent)}">Open ${esc(ng.opponent)} Card →</button>
                </div>
              </div>
              <div class="ng-opp-meta">
                ${ost ? `<span>${esc(ng.opponent)} (${esc(ng.season_label)}): <strong>#${ost.pos}/${ost.teams}</strong> (${ost.w}-${ost.l}-${ost.t}, ${ost.pts} Pts, ${fmtDiff(ost.diff)})</span>` : ''}
                ${oh2h ? `<span>All-Time H2H: <strong>${fmtRec(oh2h)}</strong> (${oh2h.pts_pct.toFixed(1)}%, ${oh2h.gp} GP)</span>` : '<span>All-Time H2H: <strong>First-ever meeting!</strong></span>'}
                ${topThreat ? `<span>Top Threat vs BD: <button class="link-btn" style="font-size:12px" data-open-opp="${esc(topThreat.player_name)}">${esc(topThreat.player_name)}</button> (${topThreat.pts}P in ${topThreat.gp} GP)</span>` : ''}
                <span>This Season: ${meetingsHtml}</span>
              </div>
            </div>

            <div class="ng-trivia-grid">
              ${triviaBox(timeStat ? `At ${timeStat.label}` : `At ${ng.time_display}`, timeStat)}
              ${triviaBox(`At ${ng.rink}`, tv.rink)}
              ${triviaBox(ng.is_home ? 'Home Record (Reg)' : 'Away Record (Reg)', tv.home_away)}
              ${triviaBox(tv.month ? `In ${tv.month.label} (Reg)` : 'Month Record', tv.month)}
            </div>

            <div>
              <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:8px">
                <h4 style="margin:0;font-size:13px;color:var(--gold)">
                  This Week in Blue Devils History — ${esc(otd.label)} <small style="color:var(--text-muted);font-weight:400">(±3 days around ${esc(otd.exact_label || ng.date_short)} • <span style="color:#fbbf24">★</span> = exact date)</small>
                </h4>
                <span style="font-size:12px;color:var(--text-muted)">
                  ${otdSum.gp ? `All-Time (${esc(otd.label)}): <strong style="color:var(--text)">${fmtRec(otdSum)}</strong> (${otdSum.pts_pct.toFixed(1)}% • ${otdSum.gf} GF – ${otdSum.ga} GA)` : `No prior games during ${esc(otd.label)}`}
                  ${(otd.skaters && otd.skaters.length) ? ` &nbsp;•&nbsp; <button class="link-btn" style="font-size:12px" data-open-week-skaters="${ng.game_id}|p">All ${otd.skaters.length} skaters →</button>` : ''}
                </span>
              </div>
              ${(() => {
                const sk = otd.skaters || [];
                if (!sk.length) return '';
                const buildBox = (title, key, col) => {
                  const sorted = sk
                    .filter((r) => (r[key] || 0) > 0)
                    .sort((a, b) => (b[key] - a[key]) || (b.p - a.p) || (b.g - a.g) || a.n.localeCompare(b.n));
                  const top3 = sorted.slice(0, 3);
                  if (!top3.length) return '';
                  const thirdVal = top3.length === 3 ? top3[2][key] : null;
                  const extraList = thirdVal != null ? sorted.slice(3).filter((r) => r[key] === thirdVal) : [];
                  let prevRank = 1;
                  return `
                    <div class="ng-leader-box">
                      <div class="ng-trivia-lbl" style="margin-bottom:4px">${title}</div>
                      ${top3.map((r, i) => {
                        const rk = (i > 0 && r[key] === top3[i - 1][key]) ? prevRank : (i + 1);
                        prevRank = rk;
                        const extraHtml = (i === 2 && extraList.length > 0)
                          ? ` <button class="link-btn" style="font-size:11px;color:var(--text-dim)" title="Also tied at ${thirdVal}: ${esc(extraList.map((e) => e.n).join(', '))}" data-open-week-skaters="${ng.game_id}|${key}">+${extraList.length}</button>`
                          : '';
                        return `
                          <div class="ng-leader-row">
                            <span class="ng-leader-left">
                              <span class="ng-leader-rank">${rk}.</span>
                              <button class="link-btn" style="font-size:12px" data-open-player="${esc(r.n)}">${esc(r.n)}</button>${extraHtml}
                            </span>
                            <span class="ng-leader-val" style="color:${col}">${r[key]}</span>
                          </div>
                        `;
                      }).join('')}
                    </div>
                  `;
                };
                return `
                  <div class="ng-leaders-grid">
                    ${buildBox('Most GP', 'gp', 'var(--text)')}
                    ${buildBox('Most Goals', 'g', '#34d399')}
                    ${buildBox('Most Points', 'p', 'var(--cyan)')}
                  </div>
                `;
              })()}
              ${otd.games.length ? `
                <div class="table-wrap">
                  <table class="data-table">
                    <thead><tr><th>Date</th><th>Opponent</th><th class="num">Result</th><th>Top Scorers</th><th>Rink</th><th>Time</th></tr></thead>
                    <tbody>
                      ${otd.games.map((g) => {
                        const fmtSc = (l) => {
                          const stat = l.g && l.a ? `${l.g}G-${l.a}A` : l.g ? `${l.g}G` : `${l.a}A`;
                          return `<button class="link-btn" style="font-size:12px" data-open-player="${esc(l.n)}">${esc(l.n)}</button> <span style="font-size:11px;color:var(--text-muted)">(${stat})</span>`;
                        };
                        const leadersHtml = (g.leaders && g.leaders.length)
                          ? g.leaders.map(fmtSc).join(', ')
                          : (g.bs ? '<span style="font-size:12px;color:var(--text-dim)">Shut out</span>' : '<span style="color:var(--text-dim)">—</span>');
                        const rowCls = [g.bs ? 'clickable' : '', g.exact ? 'highlight-row' : ''].filter(Boolean).join(' ');
                        return `
                        <tr class="${rowCls}" ${g.bs ? `data-open-game="${g.sid}:${g.gid}:${g.gt === 'P' ? 'playoff' : 'regular'}"` : ''}>
                          <td style="white-space:nowrap">${g.bs ? `<button class="link-btn" data-open-game="${g.sid}:${g.gid}:${g.gt === 'P' ? 'playoff' : 'regular'}">${esc(g.d)}</button>` : esc(g.d)}${g.exact ? ' <span style="color:#fbbf24" title="Exact date match">★</span>' : ''}${g.gt === 'P' ? ' <span class="badge badge-gold">PO</span>' : ''}</td>
                          <td><button class="link-btn" data-open-opp-team="${esc(g.opp)}">${esc(g.opp)}</button></td>
                          <td class="num" style="white-space:nowrap">${esc(g.sc)} ${resultBadge(g.res)}</td>
                          <td style="font-size:12px">${leadersHtml}</td>
                          <td style="font-size:12px;color:var(--text-muted)" title="${esc(g.rk || '')}">${esc(shortRink(g.rk) || '—')}</td>
                          <td style="font-size:12px;color:var(--text-muted);white-space:nowrap">${esc(g.tm || '—')}</td>
                        </tr>
                      `;
                      }).join('')}
                    </tbody>
                  </table>
                </div>
              ` : ''}
            </div>
          </div>
        `;
      })()}

      ${(() => {
        const sp = cur && state.core.season_pace;
        if (!sp || !sp.games_played) return '';
        const hasBothScopes = sp.all && sp.same_term && sp.all.seasons_compared !== sp.same_term.seasons_compared;
        const scopeKey = hasBothScopes ? state.paceScope : 'same_term';
        const sc = sp[scopeKey] || sp.all;
        if (!sc || !sc.cur_team) return '';
        const termLbl = sp.term === 'summer' ? 'Summer' : 'Winter';
        const scopeLbl = scopeKey === 'all' ? `All ${sc.seasons_compared} Seasons` : `${sc.seasons_compared} ${termLbl} Seasons`;
        const ct = sc.cur_team;
        const cg = sc.cur_top_g;
        const cp = sc.cur_top_pts;
        const scale = sp.season_length / sp.games_played;
        const ord = (n) => {
          const s = ['th', 'st', 'nd', 'rd'];
          const v = n % 100;
          return n + (s[(v - 20) % 10] || s[v] || s[0]);
        };
        const teamRankTxt = ct.pts_tied_cnt > 1 ? `T-${ord(ct.pts_tied_rank)}` : ord(ct.rank);
        const pMetric = state.pacePlayerMetric;
        const pRows = pMetric === 'goals' ? sc.players_g_top : sc.players_pts_top;
        return `
          <div class="card mb-24">
            <div class="controls-bar" style="margin-bottom:12px">
              <h3 class="card-title" style="margin:0">
                Season Pace Check — Through Game ${sp.games_played}
                <small>${esc(sp.season_label)} compared to every franchise season after ${sp.games_played} GP (${esc(scopeLbl)})</small>
              </h3>
              ${hasBothScopes ? `
                <div class="pill-group" id="ov-pace-scope-pills">
                  <button class="pill-btn ${scopeKey === 'all' ? 'active' : ''}" data-ps="all">All Seasons (${sp.all.seasons_compared})</button>
                  <button class="pill-btn ${scopeKey === 'same_term' ? 'active' : ''}" data-ps="same_term">${termLbl} Only (${sp.same_term.seasons_compared})</button>
                </div>
              ` : ''}
            </div>

            <div class="grid grid-3 mb-16">
              <div class="kpi-card green">
                <div class="kpi-label">Team Start Through ${sp.games_played} GP</div>
                <div class="kpi-value">${ct.w}-${ct.l}-${ct.t} <span style="font-size:15px;color:var(--cyan)">(${teamRankTxt} in Pts)</span></div>
                <div class="kpi-detail">${ct.pts} Pts • ${sp.season_length}-GP pace: <strong>${Math.round(ct.pts * scale)} Pts</strong>${sp.record_team_pts ? ` (${termLbl} rec: ${sp.record_team_pts.val}, ${esc(sp.record_team_pts.season_label)})` : ''}</div>
              </div>
              <div class="kpi-card gold">
                <div class="kpi-label">Team Goals For Pace (${sp.season_length}-GP)</div>
                <div class="kpi-value">${Math.round(ct.gf * scale)} GF <span style="font-size:15px;color:#fbbf24">(${ct.gf_tied_cnt > 1 ? `T-${ord(ct.gf_rank)}` : ord(ct.gf_rank)} thru G${sp.games_played})</span></div>
                <div class="kpi-detail"><strong>${ct.gf} GF</strong> (${(ct.gf / sp.games_played).toFixed(2)}/G • ${ct.gf_tied_cnt > 1 ? `T-${ord(ct.gf_rank)}` : ord(ct.gf_rank)} of ${sc.seasons_compared})${sp.record_team_gf ? ` • ${termLbl} rec: ${sp.record_team_gf.val} (${esc(sp.record_team_gf.season_label)})` : ''}</div>
              </div>
              <div class="kpi-card">
                <div class="kpi-label">Team Goals Against Pace (${sp.season_length}-GP)</div>
                <div class="kpi-value">${Math.round(ct.ga * scale)} GA <span style="font-size:15px;color:var(--cyan)">(${ct.ga_tied_cnt > 1 ? `T-${ord(ct.ga_rank)}` : ord(ct.ga_rank)} lowest thru G${sp.games_played})</span></div>
                <div class="kpi-detail"><strong>${ct.ga} GA</strong> (${(ct.ga / sp.games_played).toFixed(2)}/G • ${ct.ga_tied_cnt > 1 ? `T-${ord(ct.ga_rank)}` : ord(ct.ga_rank)} best of ${sc.seasons_compared})${sp.record_team_ga ? ` • Best ${termLbl}: ${sp.record_team_ga.val} (${esc(sp.record_team_ga.season_label)})` : ''}</div>
              </div>
            </div>

            <div class="grid grid-2">
              <div>
                <h4 style="margin:0 0 8px;color:var(--cyan);font-size:13px">Best Team Starts Through Game ${sp.games_played}</h4>
                <div class="table-wrap">
                  <table class="data-table">
                    <thead><tr><th class="num">#</th><th>Season</th><th class="num">W-L-T</th><th class="num">Pts</th><th class="num">GF-GA</th><th class="num">Final</th></tr></thead>
                    <tbody>
                      ${sc.team_top.map((r) => `
                        <tr class="clickable ${r.is_cur ? 'highlight-row' : ''}" data-open-season="${r.sid}">
                          <td class="num">${r.rank}</td>
                          <td style="white-space:nowrap"><button class="link-btn" data-open-season="${r.sid}">${esc(shortSeason(r.label))}</button>${r.is_cur ? ' <span class="badge badge-w">LIVE</span>' : ''}</td>
                          <td class="num" style="white-space:nowrap">${r.w}-${r.l}-${r.t}</td>
                          <td class="num"><strong>${r.pts}</strong></td>
                          <td class="num" style="white-space:nowrap">${r.gf}-${r.ga}</td>
                          <td class="num" style="font-size:12px;color:var(--text-muted);white-space:nowrap">${esc(r.final_rec)}</td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <div class="controls-bar" style="margin-bottom:8px">
                  <h4 style="margin:0;color:#fbbf24;font-size:13px">Best Individual Starts Through Team Game ${sp.games_played}</h4>
                  <div class="pill-group" id="ov-pace-metric-pills">
                    <button class="pill-btn ${pMetric === 'points' ? 'active' : ''}" data-pm="points" style="padding:3px 9px;font-size:11px">Points</button>
                    <button class="pill-btn ${pMetric === 'goals' ? 'active' : ''}" data-pm="goals" style="padding:3px 9px;font-size:11px">Goals</button>
                  </div>
                </div>
                <div class="table-wrap">
                  <table class="data-table">
                    <thead><tr><th class="num">#</th><th>Player</th><th>Season</th><th class="num">GP</th><th class="num">G</th><th class="num">A</th><th class="num">Pts</th></tr></thead>
                    <tbody>
                      ${pRows.map((r) => `
                        <tr class="${r.is_cur ? 'highlight-row' : ''}">
                          <td class="num">${pMetric === 'goals' ? r.rank_g : r.rank_pts}</td>
                          <td style="white-space:nowrap"><button class="link-btn" data-open-player="${esc(r.player_name)}">${esc(r.player_name)}</button>${r.is_cur ? ' <span class="badge badge-w">LIVE</span>' : ''}</td>
                          <td style="font-size:12px;color:var(--text-muted);white-space:nowrap"><button class="link-btn" data-open-season="${r.sid}">${esc(shortSeason(r.label))}</button></td>
                          <td class="num">${r.gp}</td>
                          <td class="num">${pMetric === 'goals' ? `<strong style="color:#fbbf24">${r.g}</strong>` : r.g}</td>
                          <td class="num">${r.a}</td>
                          <td class="num">${pMetric === 'points' ? `<strong style="color:var(--cyan)">${r.pts}</strong>` : `<strong>${r.pts}</strong>`}</td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        `;
      })()}

      <div class="card mb-24">
        <h3 class="card-title">Championships, Finals &amp; First-Place Banners <small>Click any banner to open that season</small></h3>
        <div class="banners-row">
          ${b.championships.map((x) => `
            <div class="banner-chip" data-open-season="${x.season_id}">
              <span class="banner-tag">🏆 ${esc(x.title)}</span>
              <span class="banner-season">${esc(x.label)}</span>
              <span class="banner-div">${esc(x.division)}</span>
            </div>
          `).join('')}
          ${b.finalists.map((x) => `
            <div class="banner-chip silver" data-open-season="${x.season_id}">
              <span class="banner-tag">🥈 ${esc(x.title)}</span>
              <span class="banner-season">${esc(x.label)}</span>
              <span class="banner-div">${esc(x.division)}</span>
            </div>
          `).join('')}
          ${b.first_place_regular.map((x) => `
            <div class="banner-chip blue" data-open-season="${x.season_id}">
              <span class="banner-tag">★ 1st Regular Season${x.status === 'in_progress' ? ' (Live)' : ''}</span>
              <span class="banner-season">${esc(x.label)}</span>
              <span class="banner-div">${esc(x.division)} • ${esc(x.record)}</span>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="card mb-24">
        <div class="controls-bar">
          <h3 class="card-title" style="margin:0">Season-by-Season Performance Trend</h3>
          <div class="pill-group" id="ov-chart-pills">
            <button class="pill-btn ${state.overviewChartMode === 'regular' ? 'active' : ''}" data-mode="regular">Regular Season</button>
            <button class="pill-btn ${state.overviewChartMode === 'playoffs' ? 'active' : ''}" data-mode="playoffs">Playoffs</button>
          </div>
        </div>
        <div class="chart-box tall">
          <canvas id="chart-overview-trend"></canvas>
        </div>
      </div>

      <div class="grid grid-2 mb-24">
        <div class="card">
          <h3 class="card-title">Top Blue Devils Chemistry Duos <small>Goal + Assist combos (Winter 2012-13 – Present)</small></h3>
          <div class="duo-list">
            ${state.core.chemistry.slice(0, 12).map((d) => `
              <div class="duo-item">
                <div>
                  <div class="duo-names">
                    <button class="link-btn" data-open-player="${esc(d.p1)}">${esc(d.p1)}</button>
                    <span style="color:var(--text-dim)"> + </span>
                    <button class="link-btn" data-open-player="${esc(d.p2)}">${esc(d.p2)}</button>
                  </div>
                  <div style="font-size:11px;color:var(--text-muted)">${d.primary} primary • ${d.secondary} secondary</div>
                </div>
                <div class="duo-count">${d.total}</div>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="card">
          <h3 class="card-title">Franchise Snapshot &amp; All-Time Leaders <small>Click any player for full profile</small></h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr><th>#</th><th>Player</th><th class="num">Seasons</th><th class="num">GP</th><th class="num">G</th><th class="num">A</th><th class="num">Pts</th><th class="num">PPG</th></tr>
              </thead>
              <tbody>
                ${state.core.skaters_career.slice(0, 10).map((p, i) => `
                  <tr>
                    <td class="num">${i + 1}</td>
                    <td><button class="link-btn" data-open-player="${esc(p.player_name)}">${esc(p.player_name)}</button></td>
                    <td class="num">${p.seasons}</td>
                    <td class="num">${p.gp}</td>
                    <td class="num">${p.g}</td>
                    <td class="num">${p.a}</td>
                    <td class="num"><strong>${p.pts}</strong></td>
                    <td class="num">${p.ppg.toFixed(2)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      ${(() => {
        const mw = state.core.milestones_watch;
        if (!mw || !mw.items || !mw.items.length) return '';
        const items = state.msShowAll ? mw.items : mw.items.slice(0, 12);
        return `
          <div class="card mb-24">
            <div class="controls-bar">
              <h3 class="card-title" style="margin:0">Milestone Watch — ${esc(mw.season_label)} Roster <small>Active players closing in on career regular-season milestones</small></h3>
              ${mw.items.length > 12 ? `<button class="pill-btn" id="ov-ms-toggle">${state.msShowAll ? 'Show Top 12' : `Show All (${mw.items.length})`}</button>` : ''}
            </div>
            <div class="ms-grid">
              ${items.map((m) => `
                <div class="ms-card ${m.remaining <= 3 ? 'hot' : ''}">
                  <div class="ms-top">
                    <button class="link-btn" data-open-player="${esc(m.player_name)}">${esc(m.player_name)}</button>
                    <span class="badge ${m.remaining <= 3 ? 'badge-gold' : 'badge-blue'}">${esc(m.stat)}</span>
                  </div>
                  <div class="ms-meta">
                    <span><strong style="color:var(--text)">${m.current}</strong> / ${m.target}</span>
                    <span style="color:${m.remaining <= 3 ? '#fbbf24' : 'var(--cyan)'};font-weight:700">${m.remaining} away</span>
                  </div>
                  <div class="ms-bar"><div class="ms-fill" style="width:${Math.min(100, m.pct)}%"></div></div>
                </div>
              `).join('')}
            </div>
          </div>
        `;
      })()}

      ${stData ? `
        <div class="card mb-24">
          <div class="controls-bar">
            <h3 class="card-title" style="margin:0">Franchise Streaks (Top 5 All-Time) <small>Click any streak for full game log</small></h3>
            <div class="pill-group" id="ov-streak-pills">
              <button class="pill-btn ${state.streaksMode === 'regular' ? 'active' : ''}" data-sm="regular">Regular Season</button>
              <button class="pill-btn ${state.streaksMode === 'all' ? 'active' : ''}" data-sm="all">All Games (incl. Playoffs)</button>
            </div>
          </div>
          <div class="grid grid-2 mb-16">
            ${renderStreakTable('win', '5 Longest Winning Streaks', stData.win, '#34d399', false)}
            ${renderStreakTable('unbeaten', '5 Longest Unbeaten Streaks (No Losses)', stData.unbeaten, 'var(--cyan)', true)}
          </div>
          <div class="grid grid-2">
            ${renderStreakTable('losing', '5 Longest Losing Streaks', stData.losing, '#f87171', false)}
            ${renderStreakTable('winless', '5 Longest Winless Streaks (No Wins)', stData.winless, 'var(--gold)', true)}
          </div>
        </div>
      ` : ''}

      ${(() => {
        const tlTerm = state.timelineTerm;
        const tlCol = state.timelineSort.col;
        const tlDir = state.timelineSort.dir;
        const showGaps = (tlTerm === 'all' && tlCol === 'season_id');
        const termMatch = (s) => tlTerm === 'all' || (s.term || '').toLowerCase() === tlTerm;
        const rawList = state.core.seasons.filter((s) => {
          const isAct = s.status === 'played' || s.status === 'in_progress';
          if (!isAct) return showGaps;
          return termMatch(s);
        });
        const getVal = (s, col) => {
          if (col === 'season_id') return s.season_id || '';
          if (col === 'division_name') return s.division_name || '';
          if (col === 'pts_pct') return s.gp ? +(((s.w * 2 + s.t) / (s.gp * 2)) * 100).toFixed(2) : -1;
          if (col === 'pp_pct') return s.st_reg ? s.st_reg.pp_pct : -1;
          if (col === 'pk_pct') return s.st_reg ? s.st_reg.pk_pct : -1;
          if (col === 'shg') return s.st_reg ? s.st_reg.shg : -1;
          return s[col] ?? -9999;
        };
        const mul = tlDir === 'asc' ? 1 : -1;
        const sortedList = [...rawList].sort((a, b) => {
          const va = getVal(a, tlCol);
          const vb = getVal(b, tlCol);
          if (typeof va === 'string') return va.localeCompare(String(vb)) * mul;
          if (va !== vb) return (va - vb) * mul;
          return (b.season_id || '').localeCompare(a.season_id || '');
        });
        const activeShown = sortedList.filter((s) => s.status === 'played' || s.status === 'in_progress');
        const tot = activeShown.reduce((acc, s) => {
          acc.gp += s.gp || 0;
          acc.w += s.w || 0;
          acc.l += s.l || 0;
          acc.t += s.t || 0;
          acc.pts += s.pts || 0;
          acc.gf += s.gf || 0;
          acc.ga += s.ga || 0;
          acc.pim += s.pim || 0;
          if (s.st_reg) {
            acc.ppg += s.st_reg.ppg; acc.ppo += s.st_reg.ppo;
            acc.kills += s.st_reg.kills; acc.pko += s.st_reg.pko;
            acc.shg += s.st_reg.shg;
          }
          return acc;
        }, { gp: 0, w: 0, l: 0, t: 0, pts: 0, gf: 0, ga: 0, pim: 0, ppg: 0, ppo: 0, kills: 0, pko: 0, shg: 0 });
        const totPtsPct = tot.gp ? ((tot.w * 2 + tot.t) / (tot.gp * 2)) * 100 : 0;
        const totPpPct = tot.ppo ? (tot.ppg / tot.ppo) * 100 : 0;
        const totPkPct = tot.pko ? (tot.kills / tot.pko) * 100 : 0;
        const thT = (key, label, isNum = true, title = '') => {
          const cls = [isNum ? 'num' : '', 'sortable', tlCol === key ? `sort-${tlDir}` : ''].join(' ');
          return `<th class="${cls}" data-tl-sort="${key}"${title ? ` title="${esc(title)}"` : ''}>${label}</th>`;
        };
        const wCnt = state.core.seasons.filter((s) => (s.status === 'played' || s.status === 'in_progress') && (s.term || '').toLowerCase() === 'winter').length;
        const sCnt = state.core.seasons.filter((s) => (s.status === 'played' || s.status === 'in_progress') && (s.term || '').toLowerCase() === 'summer').length;
        return `
      <div class="card">
        <div class="controls-bar" style="margin-bottom:10px">
          <h3 class="card-title" style="margin:0">Complete Franchise Timeline (2010–2027) <small>Click any column header to sort • Click any season for full stats</small></h3>
          <div class="pill-group" id="ov-tl-term-pills">
            <button class="pill-btn ${tlTerm === 'all' ? 'active' : ''}" data-tlt="all">Overall (${wCnt + sCnt})</button>
            <button class="pill-btn ${tlTerm === 'winter' ? 'active' : ''}" data-tlt="winter">Winter (${wCnt})</button>
            <button class="pill-btn ${tlTerm === 'summer' ? 'active' : ''}" data-tlt="summer">Summer (${sCnt})</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                ${thT('season_id', 'Season', false)}
                ${thT('division_name', 'Division', false)}
                ${thT('standing_pos', 'Pos')}
                ${thT('gp', 'GP')}
                ${thT('w', 'W')}
                ${thT('l', 'L')}
                ${thT('t', 'T')}
                ${thT('pts', 'Pts')}
                ${thT('pts_pct', 'Pts%')}
                ${thT('gf', 'GF')}
                ${thT('ga', 'GA')}
                ${thT('diff', '+/-')}
                ${thT('pim', 'PIM')}
                ${thT('pp_pct', 'PP (Est.)', true, 'Estimated Power Play from timestamps (2012-13+)')}
                ${thT('pk_pct', 'PK (Est.)', true, 'Estimated Penalty Kill from timestamps (2012-13+)')}
                ${thT('shg', 'SHG', true, 'Estimated Shorthanded Goals (2012-13+)')}
                <th class="num">Playoffs</th>
                <th>Playoff Finish</th>
              </tr>
            </thead>
            <tbody>
              ${sortedList.map((s) => {
                const active = s.status === 'played' || s.status === 'in_progress';
                if (!active) {
                  const gapNote = s.season_id === '201809'
                    ? 'Played away from True North (Mississauga — stats not in TNHL archive)'
                    : (s.status === 'cancelled_no_games' || ['202005', '202009', '202105'].includes(s.season_id))
                      ? 'Cancelled (COVID — 0 GP)'
                      : 'Did not play at True North';
                  return `<tr>
                    <td>${esc(shortSeason(s.label))}</td>
                    <td colspan="17" style="color:var(--text-dim)">${gapNote}</td>
                  </tr>`;
                }
                const poRec = s.playoff_gp ? `${s.playoff_w}-${s.playoff_l}${s.playoff_otl ? `-${s.playoff_otl}` : ''}` : '—';
                const ptsPct = s.gp ? (((s.w * 2 + s.t) / (s.gp * 2)) * 100).toFixed(1) : '0.0';
                const sr = s.st_reg;
                const ppCell = sr
                  ? `<span style="color:var(--cyan);font-weight:600">${sr.pp_pct.toFixed(1)}%</span> <span style="font-size:11px;color:var(--text-muted)">(${sr.ppg}/${sr.ppo})</span>`
                  : '<span style="color:var(--text-dim)">—</span>';
                const pkCell = sr
                  ? `<span style="color:#34d399;font-weight:600">${sr.pk_pct.toFixed(1)}%</span> <span style="font-size:11px;color:var(--text-muted)">(${sr.kills}/${sr.pko})</span>`
                  : '<span style="color:var(--text-dim)">—</span>';
                const shgCell = sr
                  ? (sr.shg ? `<strong style="color:#c084fc">${sr.shg}</strong>` : '<span style="color:var(--text-dim)">0</span>')
                  : '<span style="color:var(--text-dim)">—</span>';
                return `<tr class="clickable ${s.status === 'in_progress' ? 'highlight-row' : ''}" data-open-season="${s.season_id}">
                  <td style="white-space:nowrap"><button class="link-btn" data-open-season="${s.season_id}">${esc(shortSeason(s.label))}</button></td>
                  <td style="white-space:nowrap" title="${esc(s.division_name)}">${esc(shortDiv(s.division_name))}</td>
                  <td class="num">${s.standing_pos}/${s.division_teams}</td>
                  <td class="num">${s.gp}</td>
                  <td class="num" style="color:#34d399">${s.w}</td>
                  <td class="num" style="color:#f87171">${s.l}</td>
                  <td class="num">${s.t}</td>
                  <td class="num"><strong>${s.pts}</strong></td>
                  <td class="num">${ptsPct}%</td>
                  <td class="num">${s.gf}</td>
                  <td class="num">${s.ga}</td>
                  <td class="num">${fmtDiff(s.diff)}</td>
                  <td class="num" style="color:var(--gold)">${s.pim ?? '—'}</td>
                  <td class="num" style="white-space:nowrap">${ppCell}</td>
                  <td class="num" style="white-space:nowrap">${pkCell}</td>
                  <td class="num">${shgCell}</td>
                  <td class="num" style="white-space:nowrap">${poRec}</td>
                  <td style="white-space:nowrap">${finishBadge(s.playoff_finish)}</td>
                </tr>`;
              }).join('')}
              ${activeShown.length > 1 ? `
                <tr class="highlight-row">
                  <td colspan="3"><strong>${tlTerm === 'all' ? 'All Played Seasons' : tlTerm === 'winter' ? 'Winter Total' : 'Summer Total'} (${activeShown.length})</strong></td>
                  <td class="num"><strong>${tot.gp}</strong></td>
                  <td class="num"><strong style="color:#34d399">${tot.w}</strong></td>
                  <td class="num"><strong style="color:#f87171">${tot.l}</strong></td>
                  <td class="num"><strong>${tot.t}</strong></td>
                  <td class="num"><strong>${tot.pts}</strong></td>
                  <td class="num"><strong>${totPtsPct.toFixed(1)}%</strong></td>
                  <td class="num"><strong>${tot.gf}</strong></td>
                  <td class="num"><strong>${tot.ga}</strong></td>
                  <td class="num"><strong>${fmtDiff(tot.gf - tot.ga)}</strong></td>
                  <td class="num"><strong style="color:var(--gold)">${tot.pim}</strong></td>
                  <td class="num" style="white-space:nowrap"><strong style="color:var(--cyan)">${totPpPct.toFixed(1)}%</strong> <span style="font-size:11px;color:var(--text-muted)">(${tot.ppg}/${tot.ppo})</span></td>
                  <td class="num" style="white-space:nowrap"><strong style="color:#34d399">${totPkPct.toFixed(1)}%</strong> <span style="font-size:11px;color:var(--text-muted)">(${tot.kills}/${tot.pko})</span></td>
                  <td class="num"><strong style="color:#c084fc">${tot.shg}</strong></td>
                  <td colspan="2"></td>
                </tr>
              ` : ''}
            </tbody>
          </table>
        </div>
      </div>
        `;
      })()}
    `;

    // Wire pills
    el.querySelectorAll('#ov-chart-pills .pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.overviewChartMode = btn.dataset.mode;
        renderOverview();
      });
    });
    el.querySelectorAll('#ov-streak-pills .pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.streaksMode = btn.dataset.sm;
        renderOverview();
      });
    });
    const msBtn = document.getElementById('ov-ms-toggle');
    if (msBtn) {
      msBtn.addEventListener('click', () => {
        state.msShowAll = !state.msShowAll;
        renderOverview();
      });
    }
    el.querySelectorAll('#ov-upcoming-pills .pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.upcomingIdx = parseInt(btn.dataset.ugIdx, 10) || 0;
        renderOverview();
      });
    });
    el.querySelectorAll('#ov-pace-scope-pills .pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.paceScope = btn.dataset.ps;
        renderOverview();
      });
    });
    el.querySelectorAll('#ov-pace-metric-pills .pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.pacePlayerMetric = btn.dataset.pm;
        renderOverview();
      });
    });
    el.querySelectorAll('#ov-tl-term-pills .pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.timelineTerm = btn.dataset.tlt;
        renderOverview();
      });
    });
    el.querySelectorAll('[data-tl-sort]').forEach((h) => {
      h.addEventListener('click', () => {
        const k = h.dataset.tlSort;
        const ascDefault = ['standing_pos', 'ga', 'l', 'division_name'].includes(k);
        state.timelineSort = state.timelineSort.col === k
          ? { col: k, dir: state.timelineSort.dir === 'desc' ? 'asc' : 'desc' }
          : { col: k, dir: ascDefault ? 'asc' : 'desc' };
        renderOverview();
      });
    });
    applyStickyColumns(el);

    // Render Trend Chart
    const labels = activeSeasons.map((s) => s.label.replace('Summer ', 'S').replace('Winter ', 'W'));
    if (state.overviewChartMode === 'regular') {
      const ptsPct = activeSeasons.map((s) => s.gp ? +(((s.w * 2 + s.t) / (s.gp * 2)) * 100).toFixed(1) : 0);
      const gfPg = activeSeasons.map((s) => s.gp ? +(s.gf / s.gp).toFixed(2) : 0);
      const gaPg = activeSeasons.map((s) => s.gp ? +(s.ga / s.gp).toFixed(2) : 0);
      makeChart('ov_trend', 'chart-overview-trend', {
        type: 'bar',
        data: {
          labels,
          datasets: [
            { type: 'line', label: 'Points %', data: ptsPct, yAxisID: 'y1', borderColor: '#38bdf8', backgroundColor: '#38bdf8', tension: 0.25, borderWidth: 2.5, pointRadius: 3 },
            { label: 'GF / Game', data: gfPg, yAxisID: 'y', backgroundColor: 'rgba(16, 185, 129, 0.72)', borderRadius: 4 },
            { label: 'GA / Game', data: gaPg, yAxisID: 'y', backgroundColor: 'rgba(239, 68, 68, 0.62)', borderRadius: 4 },
          ],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: { legend: { labels: { color: '#cbd5e1' } } },
          scales: {
            x: { ticks: { color: chartDefaults.tickColor }, grid: { color: 'transparent' } },
            y: { position: 'left', title: { display: true, text: 'Goals / Game', color: '#8ea3c7' }, ticks: { color: chartDefaults.tickColor }, grid: { color: chartDefaults.gridColor } },
            y1: { position: 'right', min: 0, max: 100, title: { display: true, text: 'Points %', color: '#38bdf8' }, ticks: { color: '#38bdf8' }, grid: { drawOnChartArea: false } },
          },
        },
      });
    } else {
      const poSeasons = activeSeasons.filter((s) => s.playoff_gp > 0);
      const pLabels = poSeasons.map((s) => s.label.replace('Summer ', 'S').replace('Winter ', 'W'));
      makeChart('ov_trend', 'chart-overview-trend', {
        type: 'bar',
        data: {
          labels: pLabels,
          datasets: [
            { label: 'Playoff Wins', data: poSeasons.map((s) => s.playoff_w), backgroundColor: 'rgba(16, 185, 129, 0.8)', borderRadius: 4 },
            { label: 'Playoff Losses/OTL', data: poSeasons.map((s) => s.playoff_l + s.playoff_otl), backgroundColor: 'rgba(239, 68, 68, 0.7)', borderRadius: 4 },
          ],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { labels: { color: '#cbd5e1' } } },
          scales: {
            x: { stacked: true, ticks: { color: chartDefaults.tickColor }, grid: { color: 'transparent' } },
            y: { stacked: true, ticks: { stepSize: 1, color: chartDefaults.tickColor }, grid: { color: chartDefaults.gridColor } },
          },
        },
      });
    }
  }

  // =========================================================================
  // TAB 2: REGULAR SEASON VS. PLAYOFFS
  // =========================================================================
  function renderPlayoffs() {
    const el = document.getElementById('tab-playoffs');
    const ft = state.core.franchise_totals;
    const poSkaters = state.core.skaters_career
      .filter((p) => p.po_gp > 0)
      .sort((a, b) => b.po_pts - a.po_pts || b.po_g - a.po_g);
    const poGoalies = state.core.goalies_career.filter((g) => g.po_gp > 0);
    const poSeasons = [...state.core.seasons]
      .filter((s) => s.status === 'played' && (s.playoff_gp > 0 || s.season_id === '201909'))
      .reverse();

    el.innerHTML = `
      <div class="section-head">
        <div>
          <h2 class="section-title">Regular Season vs. Playoffs</h2>
          <p class="section-sub">All-time comparison (2010–2026) plus deep box-score playoff stats from the last 3 years (Summer 2024 – Summer 2026).</p>
        </div>
      </div>

      <div class="grid grid-2 mb-24">
        <div class="card">
          <h3 class="card-title">All-Time Team Comparison (2010–2026-27)</h3>
          <div class="compare-box">
            <div class="compare-side accent-blue">
              <div class="compare-head">Regular Season (30 Seasons)</div>
              <div class="compare-rec">${ft.regular.w}-${ft.regular.l}-${ft.regular.t}</div>
              <div class="compare-metrics">
                <span>GP: <strong>${ft.regular.gp}</strong></span>
                <span>Pts%: <strong>${ft.regular.pts_pct}%</strong></span>
                <span>GF/G: <strong>${ft.regular.gf_pg}</strong></span>
                <span>GA/G: <strong>${ft.regular.ga_pg}</strong></span>
                <span>Diff: ${fmtDiff(ft.regular.diff)}</span>
              </div>
            </div>
            <div class="compare-side accent-gold">
              <div class="compare-head">Playoffs All-Time (2010–2026)</div>
              <div class="compare-rec">${ft.playoffs_all.w}-${ft.playoffs_all.l}${ft.playoffs_all.otl ? `-${ft.playoffs_all.otl}` : ''}</div>
              <div class="compare-metrics">
                <span>GP: <strong>${ft.playoffs_all.gp}</strong></span>
                <span>Win%: <strong>${ft.playoffs_all.win_pct}%</strong></span>
                <span>GF/G: <strong>${ft.playoffs_all.gf_pg}</strong></span>
                <span>GA/G: <strong>${ft.playoffs_all.ga_pg}</strong></span>
                <span>Diff: ${fmtDiff(ft.playoffs_all.diff)}</span>
              </div>
            </div>
          </div>
        </div>

        <div class="card">
          <h3 class="card-title">Box-Score Playoff Era (Summer 2024 – Summer 2026)</h3>
          <div class="compare-box">
            <div class="compare-side accent-cyan">
              <div class="compare-head">Regular Season (2024–2026-27)</div>
              <div class="compare-rec">${ft.regular_boxscore_era.w}-${ft.regular_boxscore_era.l}-${ft.regular_boxscore_era.t}</div>
              <div class="compare-metrics">
                <span>GP: <strong>${ft.regular_boxscore_era.gp}</strong></span>
                <span>Pts%: <strong>${ft.regular_boxscore_era.pts_pct}%</strong></span>
                <span>GF/G: <strong>${ft.regular_boxscore_era.gf_pg}</strong></span>
                <span>GA/G: <strong>${ft.regular_boxscore_era.ga_pg}</strong></span>
                <span>Diff: ${fmtDiff(ft.regular_boxscore_era.diff)}</span>
              </div>
            </div>
            <div class="compare-side accent-green">
              <div class="compare-head">Playoffs (15 Box-Score Games)</div>
              <div class="compare-rec">${ft.playoffs_boxscore_era.w}-${ft.playoffs_boxscore_era.l}</div>
              <div class="compare-metrics">
                <span>GP: <strong>${ft.playoffs_boxscore_era.gp}</strong></span>
                <span>Win%: <strong>${ft.playoffs_boxscore_era.win_pct}%</strong></span>
                <span>GF/G: <strong>${ft.playoffs_boxscore_era.gf_pg}</strong></span>
                <span>GA/G: <strong>${ft.playoffs_boxscore_era.ga_pg}</strong></span>
                <span>Diff: ${fmtDiff(ft.playoffs_boxscore_era.diff)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="card mb-24">
        <h3 class="card-title">Playoff Skater Stats &amp; Clutch Risers (2024–2026 Box Scores) <small>Comparing Playoff PPG vs 2024+ Regular Season PPG</small></h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>#</th><th>Player</th><th class="num">PO Seasons</th><th class="num">PO GP</th>
                <th class="num">G</th><th class="num">A</th><th class="num">Pts</th><th class="num">PIM</th>
                <th class="num">PO PPG</th><th class="num">2024+ Reg PPG</th><th class="num">Clutch Δ</th>
              </tr>
            </thead>
            <tbody>
              ${poSkaters.map((p, i) => {
                const delta = +(p.po_ppg - p.reg24_ppg).toFixed(2);
                const dCls = delta > 0 ? 'pos-diff' : delta < 0 ? 'neg-diff' : '';
                return `<tr>
                  <td class="num">${i + 1}</td>
                  <td><button class="link-btn" data-open-player="${esc(p.player_name)}">${esc(p.player_name)}</button></td>
                  <td class="num">${p.po_seasons}</td>
                  <td class="num">${p.po_gp}</td>
                  <td class="num">${p.po_g}</td>
                  <td class="num">${p.po_a}</td>
                  <td class="num"><strong>${p.po_pts}</strong></td>
                  <td class="num">${p.po_pim}</td>
                  <td class="num"><strong>${p.po_ppg.toFixed(2)}</strong></td>
                  <td class="num">${p.reg24_ppg.toFixed(2)}</td>
                  <td class="num"><span class="${dCls}">${delta > 0 ? '+' : ''}${delta.toFixed(2)}</span></td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="grid grid-2 mb-24">
        <div class="card">
          <h3 class="card-title">Playoff Box-Score Games (2024–2026) <small>Click any game for full box score</small></h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr><th>Season</th><th>Stage</th><th>Opponent</th><th class="num">Score</th><th class="center">Res</th><th>Rink</th></tr>
              </thead>
              <tbody>
                ${[...state.core.playoff_boxscore_games].reverse().map((g) => `
                  <tr class="clickable" data-open-game="${g.season_id}:${g.game_id}:playoff">
                    <td>${esc(shortSeason(g.season_label))}</td>
                    <td style="font-size:12px">${esc(g.bracket_or_stage)}</td>
                    <td>${g.is_home ? 'vs ' : '@ '}${esc(g.opponent)}</td>
                    <td class="num"><strong>${g.bd_score}-${g.opp_score}</strong>${g.is_ot ? ' OT' : ''}</td>
                    <td class="center">${resultBadge(g.result)}</td>
                    <td style="font-size:12px;color:var(--text-muted)">${esc(g.rink)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h3 class="card-title">Playoff Goalies (All-Time: 2010–2026) <small>Click for game log &amp; histogram</small></h3>
          <div class="table-wrap mb-16">
            <table class="data-table">
              <thead>
                <tr><th>Goalie</th><th class="num">PO GP</th><th class="num">W-L-OTL</th><th class="num">GA</th><th class="num">PO GAA</th><th class="num">ShO</th></tr>
              </thead>
              <tbody>
                ${poGoalies.map((g) => `
                  <tr>
                    <td>
                      <button class="link-btn" data-open-player="${esc(g.player_name)}">${esc(g.player_name)}</button>
                      ${g.is_pre2024_po ? ' <span class="badge badge-muted">2010–23-24</span>' : ' <span class="badge badge-blue">2024+</span>'}
                    </td>
                    <td class="num"><strong>${g.po_gp}</strong></td>
                    <td class="num">${g.po_w}-${g.po_l}${g.po_otl ? `-${g.po_otl}` : ''}</td>
                    <td class="num">${g.po_ga}</td>
                    <td class="num"><strong>${g.po_gaa != null ? g.po_gaa.toFixed(2) : '—'}</strong></td>
                    <td class="num">${g.po_sho}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <h3 class="card-title mt-16">Regular vs. Playoff Goals / Game</h3>
          <div class="chart-box short">
            <canvas id="chart-reg-vs-po"></canvas>
          </div>
        </div>
      </div>

      <div class="card">
        <h3 class="card-title">All-Time Playoff History by Season (2010–2026) <small>Click any season to view bracket &amp; games</small></h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Season</th><th>Division</th><th>Format</th><th class="num">Reg Seed</th><th class="num">PO GP</th><th class="num">PO Record</th><th class="num">PO GF-GA</th><th>Finish</th><th class="num">Box Scores</th></tr>
            </thead>
            <tbody>
              ${poSeasons.map((s) => `
                <tr class="clickable" data-open-season="${s.season_id}">
                  <td><button class="link-btn" data-open-season="${s.season_id}">${esc(shortSeason(s.label))}</button></td>
                  <td title="${esc(s.division_name)}">${esc(shortDiv(s.division_name))}</td>
                  <td>${s.playoff_format === 'round_robin' ? 'Round Robin' : 'Lose 2 Bracket'}</td>
                  <td class="num">${s.standing_pos}/${s.division_teams}</td>
                  <td class="num">${s.playoff_gp}</td>
                  <td class="num">${s.playoff_w}-${s.playoff_l}${s.playoff_otl ? `-${s.playoff_otl}` : ''}</td>
                  <td class="num">${s.playoff_gf}-${s.playoff_ga}</td>
                  <td>${finishBadge(s.playoff_finish)}</td>
                  <td class="num">${s.playoff_gamesheets_count ? `<span class="badge badge-blue">${s.playoff_gamesheets_count} GS</span>` : '<span style="color:var(--text-dim)">—</span>'}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    makeChart('reg_vs_po', 'chart-reg-vs-po', {
      type: 'bar',
      data: {
        labels: ['All-Time Reg', 'All-Time PO', '2024+ Reg', '2024+ PO'],
        datasets: [
          { label: 'GF / Game', data: [ft.regular.gf_pg, ft.playoffs_all.gf_pg, ft.regular_boxscore_era.gf_pg, ft.playoffs_boxscore_era.gf_pg], backgroundColor: '#10b981', borderRadius: 4 },
          { label: 'GA / Game', data: [ft.regular.ga_pg, ft.playoffs_all.ga_pg, ft.regular_boxscore_era.ga_pg, ft.playoffs_boxscore_era.ga_pg], backgroundColor: '#ef4444', borderRadius: 4 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { labels: { color: '#cbd5e1' } } },
        scales: {
          x: { ticks: { color: chartDefaults.tickColor }, grid: { color: 'transparent' } },
          y: { beginAtZero: true, ticks: { color: chartDefaults.tickColor }, grid: { color: chartDefaults.gridColor } },
        },
      },
    });
  }

  // =========================================================================
  // TAB 3: LEADERBOARDS
  // =========================================================================
  function renderLeaderboards() {
    const el = document.getElementById('tab-leaderboards');

    let tableHtml = '';
    if (state.lbSubTab === 'skaters_reg' || state.lbSubTab === 'skaters_po') {
      const isPo = state.lbSubTab === 'skaters_po';
      let rows = state.core.skaters_career.filter((p) => {
        const gp = isPo ? p.po_gp : p.gp;
        if (gp < state.lbMinGp) return false;
        if (state.lbSearch && !p.player_name.toLowerCase().includes(state.lbSearch.toLowerCase())) return false;
        return true;
      });

      const col = state.lbSort.col;
      const dir = state.lbSort.dir === 'asc' ? 1 : -1;
      const getVal = (p, c) => {
        if (isPo) {
          const map = { player_name: p.player_name, seasons: p.po_seasons, gp: p.po_gp, g: p.po_g, a: p.po_a, pts: p.po_pts, ppg: p.po_ppg, pim: p.po_pim, pp_g: p.po_pp_g || 0, sh_g: p.po_sh_g || 0, gwg: p.po_gwg || 0, hat_tricks: p.po_hat_tricks };
          return map[c] ?? 0;
        }
        return p[c] ?? 0;
      };
      rows.sort((a, b) => {
        const va = getVal(a, col), vb = getVal(b, col);
        if (typeof va === 'string') return va.localeCompare(vb) * dir;
        return (va - vb) * dir;
      });

      const th = (key, label, isNum = true) => {
        const cls = [isNum ? 'num' : '', 'sortable', state.lbSort.col === key ? `sort-${state.lbSort.dir}` : ''].join(' ');
        return `<th class="${cls}" data-lb-sort="${key}">${label}</th>`;
      };

      tableHtml = `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th class="hide-mobile">#</th>
                ${th('player_name', 'Player', false)}
                ${th('seasons', 'Ssn')}
                ${th('gp', 'GP')}
                ${th('g', 'G')}
                ${th('a', 'A')}
                ${th('pts', 'Pts')}
                ${th('ppg', 'P/G')}
                ${th('pim', 'PIM')}
                ${th('pp_g', 'PPG*')}
                ${th('sh_g', 'SHG*')}
                ${th('gwg', 'GWG*')}
                ${th('hat_tricks', 'HT')}
                ${!isPo ? th('multi_pt_games', '2+P') : ''}
                ${!isPo ? '<th>Span</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${rows.map((p, i) => {
                const gwgVal = isPo ? (p.po_gwg || 0) : (p.gwg || 0);
                const ppgVal = isPo ? (p.po_pp_g || 0) : (p.pp_g || 0);
                const shgVal = isPo ? (p.po_sh_g || 0) : (p.sh_g || 0);
                const gtCode = isPo ? 'P' : 'R';
                return `
                <tr>
                  <td class="num hide-mobile">${i + 1}</td>
                  <td><button class="link-btn" data-open-player="${esc(p.player_name)}">${esc(p.player_name)}</button></td>
                  <td class="num">${isPo ? p.po_seasons : p.seasons}</td>
                  <td class="num">${isPo ? p.po_gp : p.gp}</td>
                  <td class="num">${isPo ? p.po_g : p.g}</td>
                  <td class="num">${isPo ? p.po_a : p.a}</td>
                  <td class="num"><strong>${isPo ? p.po_pts : p.pts}</strong></td>
                  <td class="num">${(isPo ? p.po_ppg : p.ppg).toFixed(2)}</td>
                  <td class="num">${isPo ? p.po_pim : p.pim}</td>
                  <td class="num">${ppgVal > 0 ? `<button class="link-btn" style="color:var(--cyan)" title="View ${ppgVal} estimated power-play goal${ppgVal === 1 ? '' : 's'}" data-open-st-goal="${esc(p.player_name)}|ppg|${gtCode}|">${ppgVal}</button>` : '—'}</td>
                  <td class="num">${shgVal > 0 ? `<button class="link-btn" style="color:#c084fc" title="View ${shgVal} estimated shorthanded goal${shgVal === 1 ? '' : 's'}" data-open-st-goal="${esc(p.player_name)}|shg|${gtCode}|">${shgVal}</button>` : '—'}</td>
                  <td class="num">${gwgVal > 0 ? `<button class="link-btn" style="color:var(--gold)" title="View ${gwgVal} game-winning goal${gwgVal === 1 ? '' : 's'}" data-open-gwg="${esc(p.player_name)}|${gtCode}">${gwgVal}</button>` : '—'}</td>
                  <td class="num">${(isPo ? p.po_hat_tricks : p.hat_tricks) > 0 ? `<button class="link-btn" style="color:#34d399;font-weight:700" title="View ${isPo ? p.po_hat_tricks : p.hat_tricks} hat trick${(isPo ? p.po_hat_tricks : p.hat_tricks) === 1 ? '' : 's'}" data-open-ht="${esc(p.player_name)}|${isPo ? 'playoffs' : 'regular'}">${isPo ? p.po_hat_tricks : p.hat_tricks}</button>` : '—'}</td>
                  ${!isPo ? `<td class="num">${p.multi_pt_games}</td>` : ''}
                  ${!isPo ? `<td style="font-size:12px;color:var(--text-muted)">${p.first_season ? p.first_season.slice(0, 4) : ''}–${p.last_season ? p.last_season.slice(0, 4) : ''}</td>` : ''}
                </tr>
              `;
              }).join('')}
            </tbody>
          </table>
        </div>
        <p style="margin:8px 0 0;font-size:11px;color:var(--text-dim)">* PPG (Power Play Goals), SHG (Shorthanded Goals), and GWG (Game-Winning Goals) are estimated/tracked from Winter 2012-13 onward (timestamped box scores). Click any count to jump straight to that player's filtered goal log. P/G = Points per Game.</p>
      `;
    } else if (state.lbSubTab === 'goalies') {
      const gMode = state.goalieHistMode; // 'regular' | 'playoffs' | 'all'
      const chadHistAll = state.core.goalie_histograms && state.core.goalie_histograms['Chad Pettitt'];
      const chadHist = chadHistAll ? chadHistAll[gMode] : null;
      const gRows = state.core.goalies_career
        .map((g) => {
          const totGp = (g.gp || 0) + (g.po_gp || 0);
          const totGa = (g.ga || 0) + (g.po_ga || 0);
          const totW = (g.w || 0) + (g.po_w || 0);
          const totL = (g.l || 0) + (g.po_l || 0);
          const totT = (g.t || 0) + (g.po_otl || 0);
          const totSho = (g.sho || 0) + (g.po_sho || 0);
          return { ...g, totGp, totGa, totW, totL, totT, totSho, totGaa: totGp ? totGa / totGp : 0 };
        })
        .filter((g) => (gMode === 'playoffs' ? g.po_gp > 0 : gMode === 'regular' ? g.gp > 0 : true))
        .sort((a, b) => (gMode === 'playoffs' ? b.po_gp - a.po_gp : gMode === 'all' ? b.totGp - a.totGp : b.gp - a.gp));
      const poTotGp = gRows.reduce((s, g) => s + (g.po_gp || 0), 0);
      const poTotW = gRows.reduce((s, g) => s + (g.po_w || 0), 0);
      const poTotL = gRows.reduce((s, g) => s + (g.po_l || 0), 0);
      const poTotOtl = gRows.reduce((s, g) => s + (g.po_otl || 0), 0);
      const poTotGa = gRows.reduce((s, g) => s + (g.po_ga || 0), 0);
      const poTotSho = gRows.reduce((s, g) => s + (g.po_sho || 0), 0);
      const modeTitle = gMode === 'regular' ? 'Regular Season' : gMode === 'playoffs' ? 'Playoffs (All-Time: 2010–2026)' : 'Regular Season + Playoffs';
      tableHtml = `
        <div class="controls-bar" style="margin-bottom:12px">
          <div style="font-size:13px;color:var(--text-muted)">Showing goaltending stats for <strong>${modeTitle}</strong>.</div>
          <div class="pill-group" id="lb-ghist-pills">
            <button class="pill-btn ${gMode === 'regular' ? 'active' : ''}" data-m="regular">Regular Season</button>
            <button class="pill-btn ${gMode === 'playoffs' ? 'active' : ''}" data-m="playoffs">Playoffs</button>
            <button class="pill-btn ${gMode === 'all' ? 'active' : ''}" data-m="all">Both</button>
          </div>
        </div>
        <div class="table-wrap mb-24">
          <table class="data-table">
            <thead>
              <tr>
                <th>Goalie</th>
                ${gMode === 'playoffs' ? `
                  <th class="num">PO Seasons</th><th class="num">PO GP</th><th class="num">PO W-L-OTL</th><th class="num">PO GA</th><th class="num">PO GAA</th><th class="num">ShO</th>
                ` : gMode === 'all' ? `
                  <th class="num">Seasons</th><th class="num">Total GP</th><th class="num">W-L-T</th><th class="num">Total GA</th><th class="num">GAA</th><th class="num">ShO</th><th class="num">Reg / PO Split</th>
                ` : `
                  <th class="num">Seasons</th><th class="num">Reg GP</th><th class="num">Reg W-L-T</th><th class="num">Reg GA</th><th class="num">Reg GAA</th><th class="num">ShO</th>
                `}
              </tr>
            </thead>
            <tbody>
              ${gRows.map((g) => `
                <tr>
                  <td>
                    <button class="link-btn" data-open-player="${esc(g.player_name)}">${esc(g.player_name)}</button>
                    ${g.is_pre2024_po ? ' <span class="badge badge-muted">2010–23-24</span>' : (gMode === 'playoffs' ? ' <span class="badge badge-blue">2024+</span>' : '')}
                  </td>
                  ${gMode === 'playoffs' ? `
                    <td class="num">${g.po_seasons || '—'}</td>
                    <td class="num"><strong>${g.po_gp}</strong></td>
                    <td class="num">${g.po_w}-${g.po_l}${g.po_otl ? `-${g.po_otl}` : ''}</td>
                    <td class="num">${g.po_ga}</td>
                    <td class="num"><strong>${g.po_gaa != null ? g.po_gaa.toFixed(2) : '—'}</strong></td>
                    <td class="num">${g.po_sho}</td>
                  ` : gMode === 'all' ? `
                    <td class="num">${g.is_pre2024_po ? `${g.po_seasons} PO` : g.seasons}</td>
                    <td class="num"><strong>${g.totGp}</strong></td>
                    <td class="num">${g.totW}-${g.totL}-${g.totT}</td>
                    <td class="num">${g.totGa}</td>
                    <td class="num"><strong>${g.totGaa.toFixed(2)}</strong></td>
                    <td class="num">${g.totSho}</td>
                    <td class="num" style="font-size:12px;color:var(--text-muted)">${g.gp} Reg${g.po_gp ? ` + ${g.po_gp} PO` : ''}</td>
                  ` : `
                    <td class="num">${g.seasons}</td>
                    <td class="num"><strong>${g.gp}</strong></td>
                    <td class="num">${g.w}-${g.l}-${g.t}</td>
                    <td class="num">${g.ga}</td>
                    <td class="num"><strong>${g.gaa.toFixed(2)}</strong></td>
                    <td class="num">${g.sho}</td>
                  `}
                </tr>
              `).join('')}
              ${gMode === 'playoffs' && gRows.length > 1 ? `
                <tr class="highlight-row">
                  <td><strong>All-Time Playoffs Total</strong></td>
                  <td class="num">28</td>
                  <td class="num"><strong>${poTotGp}</strong></td>
                  <td class="num"><strong>${poTotW}-${poTotL}${poTotOtl ? `-${poTotOtl}` : ''}</strong></td>
                  <td class="num"><strong>${poTotGa}</strong></td>
                  <td class="num"><strong>${poTotGp ? (poTotGa / poTotGp).toFixed(2) : '—'}</strong></td>
                  <td class="num"><strong>${poTotSho}</strong></td>
                </tr>
              ` : ''}
            </tbody>
          </table>
        </div>
        ${chadHistAll ? `
          <h3 class="card-title" style="margin:0 0 10px">Chad Pettitt — Goals Allowed Histogram <small>${chadHist ? `${chadHist.total_gp} Starts (${modeTitle})` : ''}</small></h3>
          ${goalieHistBlockHtml('Chad Pettitt', chadHist, 'lb-chad-hist', gMode)}
        ` : ''}
      `;
    } else if (state.lbSubTab === 'single_season') {
      const term = state.singleSeasonTerm;
      const ssr = state.core.single_season_records[term];
      const termLabel = term === 'winter' ? 'Winter (22-Game)' : term === 'summer' ? 'Summer (13-Game)' : 'Overall';
      tableHtml = `
        <div class="controls-bar" style="margin-bottom:14px">
          <div style="font-size:13px;color:var(--text-muted)">
            Showing single-season records for <strong>${termLabel}</strong> seasons.
          </div>
          <div class="pill-group" id="lb-ss-term-pills">
            <button class="pill-btn ${term === 'winter' ? 'active' : ''}" data-t="winter">Winter (22-Game)</button>
            <button class="pill-btn ${term === 'summer' ? 'active' : ''}" data-t="summer">Summer (13-Game)</button>
            <button class="pill-btn ${term === 'all' ? 'active' : ''}" data-t="all">Overall</button>
          </div>
        </div>
        <div class="grid grid-2 mb-24">
          <div>
            <h4 style="margin:0 0 10px;color:var(--cyan)">Top ${termLabel} Points</h4>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>#</th><th>Player</th><th>Season</th><th class="num">GP</th><th class="num">G</th><th class="num">A</th><th class="num">Pts</th><th class="num">PPG</th></tr></thead>
                <tbody>
                  ${ssr.points.map((r, i) => `
                    <tr>
                      <td class="num">${i + 1}</td>
                      <td><button class="link-btn" data-open-player="${esc(r.player_name)}">${esc(r.player_name)}</button></td>
                      <td><button class="link-btn" data-open-season="${r.season_id}">${esc(shortSeason(r.season_label))}</button></td>
                      <td class="num">${r.gp}</td>
                      <td class="num">${r.g}</td>
                      <td class="num">${r.a}</td>
                      <td class="num"><strong style="color:var(--cyan)">${r.pts}</strong></td>
                      <td class="num">${r.ppg.toFixed(2)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <h4 style="margin:0 0 10px;color:#34d399">Top ${termLabel} Goals</h4>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>#</th><th>Player</th><th>Season</th><th class="num">GP</th><th class="num">G</th><th class="num">A</th><th class="num">Pts</th></tr></thead>
                <tbody>
                  ${ssr.goals.map((r, i) => `
                    <tr>
                      <td class="num">${i + 1}</td>
                      <td><button class="link-btn" data-open-player="${esc(r.player_name)}">${esc(r.player_name)}</button></td>
                      <td><button class="link-btn" data-open-season="${r.season_id}">${esc(shortSeason(r.season_label))}</button></td>
                      <td class="num">${r.gp}</td>
                      <td class="num"><strong style="color:#34d399">${r.g}</strong></td>
                      <td class="num">${r.a}</td>
                      <td class="num">${r.pts}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        <div class="grid grid-2">
          <div>
            <h4 style="margin:0 0 10px;color:#c084fc">Top ${termLabel} Assists</h4>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>#</th><th>Player</th><th>Season</th><th class="num">GP</th><th class="num">G</th><th class="num">A</th><th class="num">Pts</th></tr></thead>
                <tbody>
                  ${ssr.assists.map((r, i) => `
                    <tr>
                      <td class="num">${i + 1}</td>
                      <td><button class="link-btn" data-open-player="${esc(r.player_name)}">${esc(r.player_name)}</button></td>
                      <td><button class="link-btn" data-open-season="${r.season_id}">${esc(shortSeason(r.season_label))}</button></td>
                      <td class="num">${r.gp}</td>
                      <td class="num">${r.g}</td>
                      <td class="num"><strong style="color:#c084fc">${r.a}</strong></td>
                      <td class="num">${r.pts}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
          <div>
            <h4 style="margin:0 0 10px;color:var(--gold)">Top ${termLabel} Penalty Minutes (PIM)</h4>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>#</th><th>Player</th><th>Season</th><th class="num">GP</th><th class="num">PIM</th><th class="num">Pts</th></tr></thead>
                <tbody>
                  ${ssr.pim.map((r, i) => `
                    <tr>
                      <td class="num">${i + 1}</td>
                      <td><button class="link-btn" data-open-player="${esc(r.player_name)}">${esc(r.player_name)}</button></td>
                      <td><button class="link-btn" data-open-season="${r.season_id}">${esc(shortSeason(r.season_label))}</button></td>
                      <td class="num">${r.gp}</td>
                      <td class="num"><strong style="color:var(--gold)">${r.pim}</strong></td>
                      <td class="num">${r.pts}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        ${(ssr.gwg && ssr.gwg.length) ? `
          <div class="mt-16">
            <h4 style="margin:0 0 10px;color:#fbbf24">Top ${termLabel} Game-Winning Goals (GWG) <small style="color:var(--text-muted);font-weight:400">Winter 2012-13 – Present • Click GWG count for game log</small></h4>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>#</th><th>Player</th><th>Season</th><th class="num">GP</th><th class="num">GWG</th><th class="num">Total G</th><th class="num">Pts</th></tr></thead>
                <tbody>
                  ${ssr.gwg.map((r, i) => `
                    <tr>
                      <td class="num">${i + 1}</td>
                      <td><button class="link-btn" data-open-player="${esc(r.player_name)}">${esc(r.player_name)}</button></td>
                      <td><button class="link-btn" data-open-season="${r.season_id}">${esc(shortSeason(r.season_label))}</button></td>
                      <td class="num">${r.gp}</td>
                      <td class="num"><button class="link-btn" style="color:#fbbf24" title="View ${r.gwg} GWG game${r.gwg === 1 ? '' : 's'} in ${esc(r.season_label)}" data-open-gwg="${esc(r.player_name)}|R|${r.season_id}"><strong>${r.gwg}</strong></button></td>
                      <td class="num">${r.g}</td>
                      <td class="num">${r.pts}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        ` : ''}
      `;
    } else if (state.lbSubTab === 'streaks') {
      const ps = state.core.player_streaks || {};
      const renderPStreakCard = (cat, title, accent, statLabel, rows) => `
        <div>
          <h4 style="margin:0 0 8px;color:${accent}">${title} <small style="color:var(--text-muted);font-weight:400">— click any row for game log</small></h4>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>#</th><th>Player</th><th class="num">Games</th><th class="num">${statLabel}</th><th>Span</th></tr></thead>
              <tbody>
                ${(rows || []).map((r, i) => `
                  <tr class="clickable ${r.active ? 'highlight-row' : ''}" data-open-pstreak="${cat}:${i}">
                    <td class="num">${i + 1}</td>
                    <td style="white-space:nowrap"><button class="link-btn" data-open-player="${esc(r.player_name)}">${esc(r.player_name)}</button>${r.active ? ' <span class="badge badge-w">ACTIVE</span>' : ''}</td>
                    <td class="num"><strong style="color:${accent}">${r.length}</strong></td>
                    <td class="num" style="white-space:nowrap">${cat === 'ironman' ? `${r.g}G ${r.a}A` : `${r.g}G-${r.a}A-${r.pts}P`}</td>
                    <td style="font-size:12px;color:var(--text-muted);white-space:nowrap">${esc(r.start_date)} → ${esc(r.end_date)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
      tableHtml = `
        <p style="font-size:12px;color:var(--text-muted);margin:0 0 14px">Regular-season box scores (2010–2027). Point/Goal/Assist streaks count consecutive games played by the player; Ironman counts consecutive team games without missing a Wednesday.</p>
        <div class="grid grid-2 mb-24">
          ${renderPStreakCard('point', 'Top 10 Point Streaks', 'var(--cyan)', 'G-A-P', ps.point)}
          ${renderPStreakCard('goal', 'Top 10 Goal Streaks', '#fbbf24', 'G-A-P', ps.goal)}
        </div>
        <div class="grid grid-2">
          ${renderPStreakCard('assist', 'Top 10 Assist Streaks', '#c084fc', 'G-A-P', ps.assist)}
          ${renderPStreakCard('ironman', 'Top 10 Ironman Streaks (Consecutive Team Games)', '#34d399', 'Totals', ps.ironman)}
        </div>
      `;
    } else if (state.lbSubTab === 'clutch') {
      const cMode = state.clutchMode;
      const gtCode = cMode === 'regular' ? 'R' : cMode === 'playoffs' ? 'P' : 'all';
      const raw = (state.core.clutch_leaders && state.core.clutch_leaders[cMode]) || [];
      const cDir = state.clutchSort.dir === 'asc' ? 1 : -1;
      const cCol = state.clutchSort.col;
      const rows = [...raw].sort((a, b) => {
        const va = a[cCol] ?? '', vb = b[cCol] ?? '';
        if (typeof va === 'string') return va.localeCompare(String(vb)) * cDir;
        if (va !== vb) return (va - vb) * cDir;
        return (b.p3 - a.p3) || a.player_name.localeCompare(b.player_name);
      });
      const thC = (key, label, isNum = true) => {
        const cls = [isNum ? 'num' : '', 'sortable', cCol === key ? `sort-${state.clutchSort.dir}` : ''].join(' ');
        return `<th class="${cls}" data-clutch-sort="${key}">${label}</th>`;
      };
      const mkBtn = (pname, view, val, color) => val > 0
        ? `<button class="link-btn" style="color:${color};font-weight:700" data-open-st-goal="${esc(pname)}|${view}|${gtCode}|">${val}</button>`
        : '<span style="color:var(--text-dim)">—</span>';
      tableHtml = `
        <div class="controls-bar" style="margin-bottom:12px">
          <div style="font-size:12px;color:var(--text-muted)">Winter 2012-13 – Present (timestamped box scores). Click any count to open that player's filtered clutch goal log.</div>
          <div class="pill-group" id="lb-clutch-pills">
            <button class="pill-btn ${cMode === 'regular' ? 'active' : ''}" data-cm="regular">Regular Season</button>
            <button class="pill-btn ${cMode === 'playoffs' ? 'active' : ''}" data-cm="playoffs">Playoffs (2024+)</button>
            <button class="pill-btn ${cMode === 'all' ? 'active' : ''}" data-cm="all">All Games</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th class="hide-mobile">#</th>
                ${thC('player_name', 'Player', false)}
                ${thC('p3', 'P3 G')}
                ${thC('last2', '≤2m')}
                ${thC('gtg', 'GTG')}
                ${thC('gwg', 'GWG')}
                ${thC('first', '1st G')}
              </tr>
            </thead>
            <tbody>
              ${rows.map((r, i) => `
                <tr>
                  <td class="num hide-mobile">${i + 1}</td>
                  <td><button class="link-btn" data-open-player="${esc(r.player_name)}">${esc(r.player_name)}</button></td>
                  <td class="num">${mkBtn(r.player_name, 'p3', r.p3, 'var(--cyan)')}</td>
                  <td class="num">${mkBtn(r.player_name, 'last2', r.last2, '#f87171')}</td>
                  <td class="num">${mkBtn(r.player_name, 'gtg', r.gtg, '#c084fc')}</td>
                  <td class="num">${r.gwg ? `<button class="link-btn" style="color:var(--gold);font-weight:700" data-open-gwg="${esc(r.player_name)}|${gtCode}">${r.gwg}</button>` : '<span style="color:var(--text-dim)">—</span>'}</td>
                  <td class="num">${mkBtn(r.player_name, 'first', r.first, '#34d399')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    } else if (state.lbSubTab === 'impact') {
      const raw = (state.core.lineup_impact || []).filter((x) => x.with_gp >= state.impactMinGp && x.wo_gp >= 5);
      const iDir = state.impactSort.dir === 'asc' ? 1 : -1;
      const iCol = state.impactSort.col;
      const rows = [...raw].sort((a, b) => {
        const va = a[iCol] ?? -999, vb = b[iCol] ?? -999;
        if (typeof va === 'string') return va.localeCompare(String(vb)) * iDir;
        return (va - vb) * iDir;
      });
      const thI = (key, label, isNum = true) => {
        const cls = [isNum ? 'num' : '', 'sortable', iCol === key ? `sort-${state.impactSort.dir}` : ''].join(' ');
        return `<th class="${cls}" data-impact-sort="${key}">${label}</th>`;
      };
      tableHtml = `
        <div class="controls-bar" style="margin-bottom:12px">
          <div style="font-size:12px;color:var(--text-muted)">Compares Blue Devils' regular-season record <strong>WITH</strong> vs. <strong>WITHOUT</strong> each player strictly across seasons where that player dressed ≥ 2 games (min 5 missed games).</div>
          <select class="select-input" id="lb-impact-mingp">
            <option value="10" ${state.impactMinGp === 10 ? 'selected' : ''}>Min GP: 10+</option>
            <option value="20" ${state.impactMinGp === 20 ? 'selected' : ''}>Min GP: 20+</option>
            <option value="50" ${state.impactMinGp === 50 ? 'selected' : ''}>Min GP: 50+</option>
            <option value="100" ${state.impactMinGp === 100 ? 'selected' : ''}>Min GP: 100+</option>
          </select>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th class="hide-mobile">#</th>
                ${thI('player_name', 'Player', false)}
                ${thI('seasons', 'Ssn')}
                ${thI('with_gp', 'WITH GP')}
                <th>WITH</th>
                ${thI('with_pts_pct', 'WITH%')}
                ${thI('with_diff_pg', 'WITH +/-')}
                ${thI('wo_gp', 'W/O GP')}
                <th>W/O</th>
                ${thI('wo_pts_pct', 'W/O%')}
                ${thI('delta_pts_pct', 'Impact')}
              </tr>
            </thead>
            <tbody>
              ${rows.map((r, i) => `
                <tr>
                  <td class="num hide-mobile">${i + 1}</td>
                  <td><button class="link-btn" data-open-player="${esc(r.player_name)}">${esc(r.player_name)}</button></td>
                  <td class="num">${r.seasons}</td>
                  <td class="num">${r.with_gp}</td>
                  <td style="white-space:nowrap">${r.with_w}-${r.with_l}-${r.with_t}</td>
                  <td class="num"><strong>${r.with_pts_pct.toFixed(1)}%</strong></td>
                  <td class="num">${r.with_diff_pg > 0 ? `<span class="pos-diff">+${r.with_diff_pg.toFixed(2)}</span>` : r.with_diff_pg < 0 ? `<span class="neg-diff">${r.with_diff_pg.toFixed(2)}</span>` : '0.00'}</td>
                  <td class="num">${r.wo_gp}</td>
                  <td style="white-space:nowrap;color:var(--text-muted)">${r.wo_w}-${r.wo_l}-${r.wo_t}</td>
                  <td class="num" style="color:var(--text-muted)">${r.wo_pts_pct.toFixed(1)}%</td>
                  <td class="num"><strong class="${r.delta_pts_pct > 0 ? 'pos-diff' : r.delta_pts_pct < 0 ? 'neg-diff' : ''}">${r.delta_pts_pct > 0 ? `+${r.delta_pts_pct.toFixed(1)}%` : `${r.delta_pts_pct.toFixed(1)}%`}</strong></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    } else if (state.lbSubTab === 'jerseys') {
      const rawJ = state.core.jersey_numbers || [];
      const jCol = state.jerseySort.col;
      const jDir = state.jerseySort.dir === 'asc' ? 1 : -1;
      const rows = [...rawJ].sort((a, b) => {
        const va = a[jCol] ?? 0, vb = b[jCol] ?? 0;
        if (typeof va === 'string') return va.localeCompare(String(vb)) * jDir;
        if (va !== vb) return (va - vb) * jDir;
        return (b.pts - a.pts) || (a.sort_num - b.sort_num);
      });
      const thJ = (key, label, isNum = true) => {
        const cls = [isNum ? 'num' : '', 'sortable', jCol === key ? `sort-${state.jerseySort.dir}` : ''].join(' ');
        return `<th class="${cls}" data-jersey-sort="${key}">${label}</th>`;
      };
      tableHtml = `
        <p style="font-size:12px;color:var(--text-muted);margin:0 0 12px">
          Regular-season stats aggregated by Blue Devils sweater number (Summer 2010 – Winter 2026-27 • ${rawJ.length} jersey numbers). Click any row to see every player who wore that jersey and their stats in it.
        </p>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                ${thJ('sort_num', '#', false)}
                <th>Current / Last</th>
                ${thJ('players_count', 'Players')}
                ${thJ('seasons_count', 'Ssn')}
                ${thJ('gp', 'GP')}
                ${thJ('g', 'G')}
                ${thJ('a', 'A')}
                ${thJ('pts', 'Pts')}
                ${thJ('ppg', 'P/G')}
                ${thJ('pim', 'PIM')}
                <th>Top Scorer</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map((r) => `
                <tr class="clickable" data-open-jersey="${esc(r.jersey)}">
                  <td style="white-space:nowrap"><button class="link-btn" style="font-size:15px;font-weight:800;color:var(--cyan)" data-open-jersey="${esc(r.jersey)}">#${esc(r.jersey)}</button></td>
                  <td style="white-space:nowrap">${r.current_wearer ? `<strong>${esc(r.current_wearer)}</strong> <span class="badge badge-w">26-27</span>` : `<span style="color:var(--text-muted)">${esc(r.last_wearer)}</span>`}</td>
                  <td class="num"><strong>${r.players_count}</strong></td>
                  <td class="num">${r.seasons_count}</td>
                  <td class="num">${r.gp}</td>
                  <td class="num">${r.g}</td>
                  <td class="num">${r.a}</td>
                  <td class="num"><strong style="color:var(--gold)">${r.pts}</strong></td>
                  <td class="num">${r.ppg.toFixed(2)}</td>
                  <td class="num">${r.pim}</td>
                  <td style="font-size:12px;white-space:nowrap">${r.top_scorer ? `<button class="link-btn" data-open-player="${esc(r.top_scorer)}">${esc(r.top_scorer)}</button> <span style="color:var(--text-muted)">(${r.top_scorer_pts}P)</span>` : '—'}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    const showFilters = state.lbSubTab === 'skaters_reg' || state.lbSubTab === 'skaters_po';
    el.innerHTML = `
      <div class="section-head">
        <div>
          <h2 class="section-title">All-Time Blue Devils Leaderboards</h2>
          <p class="section-sub">Click any column header to sort, or click any player name to open their full career profile &amp; game logs.</p>
        </div>
      </div>

      <div class="card">
        <div class="controls-bar">
          <div class="pill-group" id="lb-sub-pills">
            <button class="pill-btn ${state.lbSubTab === 'skaters_reg' ? 'active' : ''}" data-sub="skaters_reg">Career Skaters (Reg)</button>
            <button class="pill-btn ${state.lbSubTab === 'skaters_po' ? 'active' : ''}" data-sub="skaters_po">Playoffs (2024+)</button>
            <button class="pill-btn ${state.lbSubTab === 'goalies' ? 'active' : ''}" data-sub="goalies">Goalies</button>
            <button class="pill-btn ${state.lbSubTab === 'single_season' ? 'active' : ''}" data-sub="single_season">Single-Season</button>
            <button class="pill-btn ${state.lbSubTab === 'streaks' ? 'active' : ''}" data-sub="streaks">Streaks &amp; Ironman</button>
            <button class="pill-btn ${state.lbSubTab === 'clutch' ? 'active' : ''}" data-sub="clutch">Mr. Clutch</button>
            <button class="pill-btn ${state.lbSubTab === 'impact' ? 'active' : ''}" data-sub="impact">Lineup Impact</button>
            <button class="pill-btn ${state.lbSubTab === 'jerseys' ? 'active' : ''}" data-sub="jerseys">By Jersey #</button>
          </div>
          ${showFilters ? `
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              <input class="search-input" id="lb-search" placeholder="Search player..." value="${esc(state.lbSearch)}" />
              <select class="select-input" id="lb-mingp">
                <option value="1" ${state.lbMinGp === 1 ? 'selected' : ''}>Min GP: 1+</option>
                <option value="5" ${state.lbMinGp === 5 ? 'selected' : ''}>Min GP: 5+</option>
                <option value="15" ${state.lbMinGp === 15 ? 'selected' : ''}>Min GP: 15+</option>
                <option value="50" ${state.lbMinGp === 50 ? 'selected' : ''}>Min GP: 50+</option>
                <option value="100" ${state.lbMinGp === 100 ? 'selected' : ''}>Min GP: 100+</option>
              </select>
            </div>
          ` : ''}
        </div>
        ${tableHtml}
      </div>
    `;

    el.querySelectorAll('#lb-sub-pills .pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.lbSubTab = btn.dataset.sub;
        state.lbMinGp = 1;
        state.lbSort = { col: 'pts', dir: 'desc' };
        renderLeaderboards();
      });
    });

    const sInput = document.getElementById('lb-search');
    if (sInput) {
      sInput.addEventListener('input', (e) => {
        state.lbSearch = e.target.value;
        const pos = e.target.selectionStart;
        renderLeaderboards();
        const fresh = document.getElementById('lb-search');
        if (fresh) { fresh.focus(); fresh.setSelectionRange(pos, pos); }
      });
    }
    const mg = document.getElementById('lb-mingp');
    if (mg) {
      mg.addEventListener('change', (e) => {
        state.lbMinGp = parseInt(e.target.value, 10) || 1;
        renderLeaderboards();
      });
    }
    el.querySelectorAll('[data-lb-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const col = th.dataset.lbSort;
        if (state.lbSort.col === col) {
          state.lbSort.dir = state.lbSort.dir === 'desc' ? 'asc' : 'desc';
        } else {
          state.lbSort = { col, dir: col === 'player_name' ? 'asc' : 'desc' };
        }
        renderLeaderboards();
      });
    });

    if (state.lbSubTab === 'single_season') {
      el.querySelectorAll('#lb-ss-term-pills .pill-btn').forEach((b) => {
        b.addEventListener('click', () => {
          state.singleSeasonTerm = b.dataset.t;
          renderLeaderboards();
        });
      });
    }

    if (state.lbSubTab === 'clutch') {
      el.querySelectorAll('#lb-clutch-pills .pill-btn').forEach((b) => {
        b.addEventListener('click', () => {
          state.clutchMode = b.dataset.cm;
          renderLeaderboards();
        });
      });
      el.querySelectorAll('[data-clutch-sort]').forEach((h) => {
        h.addEventListener('click', () => {
          const k = h.dataset.clutchSort;
          state.clutchSort = state.clutchSort.col === k
            ? { col: k, dir: state.clutchSort.dir === 'desc' ? 'asc' : 'desc' }
            : { col: k, dir: k === 'player_name' ? 'asc' : 'desc' };
          renderLeaderboards();
        });
      });
    }

    if (state.lbSubTab === 'impact') {
      const imSel = document.getElementById('lb-impact-mingp');
      if (imSel) {
        imSel.addEventListener('change', (e) => {
          state.impactMinGp = parseInt(e.target.value, 10) || 20;
          renderLeaderboards();
        });
      }
      el.querySelectorAll('[data-impact-sort]').forEach((h) => {
        h.addEventListener('click', () => {
          const k = h.dataset.impactSort;
          state.impactSort = state.impactSort.col === k
            ? { col: k, dir: state.impactSort.dir === 'desc' ? 'asc' : 'desc' }
            : { col: k, dir: k === 'player_name' ? 'asc' : 'desc' };
          renderLeaderboards();
        });
      });
    }

    if (state.lbSubTab === 'jerseys') {
      el.querySelectorAll('[data-jersey-sort]').forEach((h) => {
        h.addEventListener('click', () => {
          const k = h.dataset.jerseySort;
          state.jerseySort = state.jerseySort.col === k
            ? { col: k, dir: state.jerseySort.dir === 'desc' ? 'asc' : 'desc' }
            : { col: k, dir: k === 'sort_num' ? 'asc' : 'desc' };
          renderLeaderboards();
        });
      });
    }

    if (state.lbSubTab === 'goalies') {
      const chadHistAll = state.core.goalie_histograms && state.core.goalie_histograms['Chad Pettitt'];
      if (chadHistAll) {
        renderGoalieHistChart('lb_chad_hist', 'lb-chad-hist-canvas', chadHistAll[state.goalieHistMode]);
        el.querySelectorAll('#lb-ghist-pills .pill-btn').forEach((b) => {
          b.addEventListener('click', () => {
            state.goalieHistMode = b.dataset.m;
            renderLeaderboards();
          });
        });
      }
    }
    applyStickyColumns(el);
  }


  // =========================================================================
  // TAB 3A: GOALTENDING HUB
  // =========================================================================
  function renderGoaltending() {
    const el = document.getElementById('tab-goaltending');
    const mode = state.goalieHistMode; // 'regular' | 'playoffs' | 'all'
    const goalies = state.core.goalies_career || [];
    const histRows = state.core.goalie_season_history || [];
    const shutouts = (state.core.best_games && state.core.best_games[mode] && state.core.best_games[mode].shutouts) || [];
    const chad = goalies.find((g) => g.player_name === 'Chad Pettitt') || goalies[0];
    const chadHistAll = state.core.goalie_histograms && state.core.goalie_histograms['Chad Pettitt'];
    const chadHist = chadHistAll ? chadHistAll[mode] : null;
    const chadTracker = state.core.chad_ga_tracker;

    const modeLabel = mode === 'regular' ? 'Regular Season' : mode === 'playoffs' ? 'Playoffs' : 'Regular + Playoffs';
    const prePo = goalies.find((g) => g.is_pre2024_po);
    const chadGp = chad ? (mode === 'regular' ? chad.gp : mode === 'playoffs' ? chad.po_gp : chad.gp + chad.po_gp) : 0;
    const chadGa = chad ? (mode === 'regular' ? chad.ga : mode === 'playoffs' ? chad.po_ga : chad.ga + chad.po_ga) : 0;
    const chadGaa = chadGp ? (chadGa / chadGp) : 0;
    const chadRec = !chad ? '' : mode === 'regular'
      ? `${chad.seasons} Seasons • ${chad.w}-${chad.l}-${chad.t}`
      : mode === 'playoffs'
        ? `2024+ Box: ${chad.po_w}-${chad.po_l}${prePo ? ` • Pre-24 Playoff Goalie: ${prePo.po_gp} GP` : ''}`
        : `${chad.gp} Reg + ${chad.po_gp} PO (24+) • ${chad.w + chad.po_w}-${chad.l + chad.po_l}-${chad.t}`;

    const gRows = goalies
      .map((g) => {
        const totGp = (g.gp || 0) + (g.po_gp || 0);
        const totGa = (g.ga || 0) + (g.po_ga || 0);
        const totW = (g.w || 0) + (g.po_w || 0);
        const totL = (g.l || 0) + (g.po_l || 0);
        const totT = (g.t || 0) + (g.po_otl || 0);
        const totSho = (g.sho || 0) + (g.po_sho || 0);
        return { ...g, totGp, totGa, totW, totL, totT, totSho, totGaa: totGp ? totGa / totGp : 0 };
      })
      .filter((g) => (mode === 'playoffs' ? g.po_gp > 0 : mode === 'regular' ? g.gp > 0 : true))
      .sort((a, b) => (mode === 'playoffs' ? b.po_gp - a.po_gp : mode === 'all' ? b.totGp - a.totGp : b.gp - a.gp));
    const gtPoTotGp = gRows.reduce((s, g) => s + (g.po_gp || 0), 0);
    const gtPoTotW = gRows.reduce((s, g) => s + (g.po_w || 0), 0);
    const gtPoTotL = gRows.reduce((s, g) => s + (g.po_l || 0), 0);
    const gtPoTotOtl = gRows.reduce((s, g) => s + (g.po_otl || 0), 0);
    const gtPoTotGa = gRows.reduce((s, g) => s + (g.po_ga || 0), 0);
    const gtPoTotSho = gRows.reduce((s, g) => s + (g.po_sho || 0), 0);

    const chadSeasonsChrono = [...histRows]
      .filter((r) => r.player_name === 'Chad Pettitt')
      .reverse();

    el.innerHTML = `
      <div class="section-head">
        <div>
          <h2 class="section-title">Goaltending Hub</h2>
          <p class="section-sub">Career crease stats, Chad Pettitt's goals-allowed histogram, season-by-season GAA progression, and shutouts.</p>
        </div>
        <div class="pill-group" id="gt-mode-pills">
          <button class="pill-btn ${mode === 'regular' ? 'active' : ''}" data-m="regular">Regular Season</button>
          <button class="pill-btn ${mode === 'playoffs' ? 'active' : ''}" data-m="playoffs">Playoffs</button>
          <button class="pill-btn ${mode === 'all' ? 'active' : ''}" data-m="all">Both</button>
        </div>
      </div>

      <div class="grid grid-4 mb-24">
        <div class="kpi-card">
          <div class="kpi-label">Chad Pettitt — Starts (${mode === 'playoffs' ? '2024+ PO' : modeLabel})</div>
          <div class="kpi-value">${chadGp} GP</div>
          <div class="kpi-detail">${chadRec}</div>
        </div>
        <div class="kpi-card gold">
          <div class="kpi-label">${mode === 'playoffs' ? 'All-Time Playoff GAA' : `Chad Pettitt — GAA (${modeLabel})`}</div>
          <div class="kpi-value">${mode === 'playoffs' && gtPoTotGp ? `${(gtPoTotGa / gtPoTotGp).toFixed(2)} GAA` : (chadGp ? `${chadGaa.toFixed(2)} GAA` : '—')}</div>
          <div class="kpi-detail">${mode === 'playoffs' && gtPoTotGp ? `${gtPoTotGa} GA in ${gtPoTotGp} PO games (${gtPoTotW}-${gtPoTotL}-${gtPoTotOtl})` : (chadGp ? `${chadGa} GA across ${chadGp} starts` : '')}</div>
        </div>
        <div class="kpi-card green">
          <div class="kpi-label">Team Shutouts (${modeLabel})</div>
          <div class="kpi-value">${shutouts.length} ShO</div>
          <div class="kpi-detail">Chad: ${shutouts.filter((s) => s.bd_goalie === 'Chad Pettitt').length}${mode !== 'regular' ? ' (incl. 2011 G7 Champs)' : ''} • Others: ${shutouts.filter((s) => s.bd_goalie !== 'Chad Pettitt').length}</div>
        </div>
        <div class="kpi-card purple">
          <div class="kpi-label">Recognized Reg-Season GA</div>
          <div class="kpi-value">${chadTracker ? `#CHAD${chadTracker.current_ga}` : '—'}</div>
          <div class="kpi-detail">${chadTracker ? `Reckoned from 1,999 entering Feb 4, 2026 (+${chadTracker.ga_since_anchor} GA in ${chadTracker.gp_since_anchor} GP since; incl. 2018-19 Mississauga)` : ''}</div>
        </div>
      </div>

      <div class="card mb-24">
        <div class="controls-bar" style="margin-bottom:10px">
          <h3 class="card-title" style="margin:0">Chad Pettitt — Goals Allowed Histogram <small>${chadHist ? `${chadHist.total_gp} Box-Score Starts (${mode === 'playoffs' ? '2024+ PO' : modeLabel})` : ''}</small></h3>
          <div class="pill-group" id="gt-ghist-pills">
            <button class="pill-btn ${mode === 'regular' ? 'active' : ''}" data-m="regular">Regular Season</button>
            <button class="pill-btn ${mode === 'playoffs' ? 'active' : ''}" data-m="playoffs">Playoffs</button>
            <button class="pill-btn ${mode === 'all' ? 'active' : ''}" data-m="all">Both</button>
          </div>
        </div>
        ${goalieHistBlockHtml('Chad Pettitt', chadHist, 'gt-chad-hist', mode)}
      </div>

      <div class="card mb-24">
        <h3 class="card-title">Chad Pettitt — Season-by-Season GAA Trend <small>Regular Season (2010–2026-27)</small></h3>
        <div class="chart-box short">
          <canvas id="chart-chad-gaa-trend"></canvas>
        </div>
      </div>

      <div class="grid grid-2 mb-24">
        <div class="card">
          <h3 class="card-title">All-Time Blue Devils Goalies <small>${modeLabel} • Click any goalie for profile</small></h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Goalie</th>
                  ${mode === 'playoffs' ? `
                    <th class="num">PO GP</th><th class="num">PO W-L-OTL</th><th class="num">PO GA</th><th class="num">GAA</th><th class="num">ShO</th>
                  ` : mode === 'all' ? `
                    <th class="num">Seasons</th><th class="num">Total GP</th><th class="num">W-L-T</th><th class="num">GA</th><th class="num">GAA</th><th class="num">ShO</th><th class="num">Split</th>
                  ` : `
                    <th class="num">Seasons</th><th class="num">Reg GP</th><th class="num">Reg W-L-T</th><th class="num">GA</th><th class="num">GAA</th><th class="num">ShO</th>
                  `}
                </tr>
              </thead>
              <tbody>
                ${gRows.map((g) => `
                  <tr>
                    <td>
                      <button class="link-btn" data-open-player="${esc(g.player_name)}">${esc(g.player_name)}</button>
                      ${g.is_pre2024_po ? ' <span class="badge badge-muted">2010–23-24</span>' : (mode === 'playoffs' ? ' <span class="badge badge-blue">2024+</span>' : '')}
                    </td>
                    ${mode === 'playoffs' ? `
                      <td class="num"><strong>${g.po_gp}</strong></td>
                      <td class="num">${g.po_w}-${g.po_l}${g.po_otl ? `-${g.po_otl}` : ''}</td>
                      <td class="num">${g.po_ga}</td>
                      <td class="num"><strong>${g.po_gaa != null ? g.po_gaa.toFixed(2) : '—'}</strong></td>
                      <td class="num">${g.po_sho}</td>
                    ` : mode === 'all' ? `
                      <td class="num">${g.is_pre2024_po ? `${g.po_seasons} PO` : g.seasons}</td>
                      <td class="num"><strong>${g.totGp}</strong></td>
                      <td class="num">${g.totW}-${g.totL}-${g.totT}</td>
                      <td class="num">${g.totGa}</td>
                      <td class="num"><strong>${g.totGaa.toFixed(2)}</strong></td>
                      <td class="num">${g.totSho}</td>
                      <td class="num" style="font-size:12px;color:var(--text-muted)">${g.gp}${g.po_gp ? `+${g.po_gp}` : ''}</td>
                    ` : `
                      <td class="num">${g.seasons}</td>
                      <td class="num"><strong>${g.gp}</strong></td>
                      <td class="num">${g.w}-${g.l}-${g.t}</td>
                      <td class="num">${g.ga}</td>
                      <td class="num"><strong>${g.gaa.toFixed(2)}</strong></td>
                      <td class="num">${g.sho}</td>
                    `}
                  </tr>
                `).join('')}
                ${mode === 'playoffs' && gRows.length > 1 ? `
                  <tr class="highlight-row">
                    <td><strong>All-Time Playoffs Total</strong></td>
                    <td class="num"><strong>${gtPoTotGp}</strong></td>
                    <td class="num"><strong>${gtPoTotW}-${gtPoTotL}${gtPoTotOtl ? `-${gtPoTotOtl}` : ''}</strong></td>
                    <td class="num"><strong>${gtPoTotGa}</strong></td>
                    <td class="num"><strong>${gtPoTotGp ? (gtPoTotGa / gtPoTotGp).toFixed(2) : '—'}</strong></td>
                    <td class="num"><strong>${gtPoTotSho}</strong></td>
                  </tr>
                ` : ''}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h3 class="card-title">Shutouts — ${modeLabel} (${shutouts.length}) <small>Click any row for box score</small></h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>#</th><th class="num">Score</th><th>Goalie</th><th>Opponent</th><th>Date</th><th>Rink</th></tr></thead>
              <tbody>
                ${shutouts.map((r, i) => `
                  <tr class="clickable" ${r.has_gamesheet ? `data-open-game="${r.season_id}:${r.game_id}:${r.game_type}"` : `data-open-season="${r.season_id}"`}>
                    <td class="num">${i + 1}</td>
                    <td class="num" style="white-space:nowrap"><strong style="color:#34d399">${r.bd_score}-0</strong></td>
                    <td>${r.is_rental
                      ? '<span class="badge badge-muted">Sub / Rental</span>'
                      : `<button class="link-btn" data-open-player="${esc(r.bd_goalie)}">${esc(r.bd_goalie)}</button>`}</td>
                    <td><button class="link-btn" data-open-opp-team="${esc(r.opponent)}">${esc(r.opponent)}</button></td>
                    <td style="white-space:nowrap;font-size:12px;color:var(--text-muted)">${esc(r.date_iso)} ${r.game_type === 'playoff' ? '<span class="badge badge-gold">PO</span>' : ''}</td>
                    <td style="font-size:12px;color:var(--text-muted)">${esc(r.rink)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="card">
        <h3 class="card-title">Season-by-Season Goaltending Log <small>Regular Season (2010–2026-27)</small></h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Season</th><th>Division</th><th>Goalie</th><th class="num">GP</th><th class="num">GA</th><th class="num">GAA</th><th class="num">ShO</th></tr></thead>
            <tbody>
              ${histRows.map((r) => `
                <tr class="clickable" data-open-season="${r.season_id}">
                  <td><button class="link-btn" data-open-season="${r.season_id}">${esc(shortSeason(r.season_label))}</button></td>
                  <td style="font-size:12px;color:var(--text-muted)">${esc(r.division_name)}</td>
                  <td><button class="link-btn" data-open-player="${esc(r.player_name)}">${esc(r.player_name)}</button></td>
                  <td class="num">${r.gp}</td>
                  <td class="num">${r.ga}</td>
                  <td class="num"><strong>${Number(r.gaa).toFixed(2)}</strong></td>
                  <td class="num">${r.sho}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    el.querySelectorAll('#gt-mode-pills .pill-btn, #gt-ghist-pills .pill-btn').forEach((b) => {
      b.addEventListener('click', () => {
        state.goalieHistMode = b.dataset.m;
        renderGoaltending();
      });
    });

    if (chadHistAll) {
      renderGoalieHistChart('gt_chad_hist', 'gt-chad-hist-canvas', chadHist);
    }

    makeChart('chad_gaa_trend', 'chart-chad-gaa-trend', {
      type: 'line',
      data: {
        labels: chadSeasonsChrono.map((r) => r.season_label.replace('Summer ', 'S').replace('Winter ', 'W')),
        datasets: [
          { label: 'GAA', data: chadSeasonsChrono.map((r) => r.gaa), borderColor: '#38bdf8', backgroundColor: 'rgba(56, 189, 248, 0.16)', fill: true, tension: 0.25, borderWidth: 2.5, pointRadius: 3 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: chartDefaults.tickColor }, grid: { color: 'transparent' } },
          y: { beginAtZero: true, title: { display: true, text: 'Goals Against Average (GAA)', color: '#8ea3c7' }, ticks: { color: chartDefaults.tickColor }, grid: { color: chartDefaults.gridColor } },
        },
      },
    });
    applyStickyColumns(el);
  }


  // =========================================================================
  // TAB 3C: MERCY RULE (5+ GOAL WINS & 5+ GOAL LOSSES)
  // =========================================================================
  function renderMercy() {
    const el = document.getElementById('tab-mercy');
    const mode = state.mercyMode;
    const m = state.core.mercy;

    const filterFn = (g) => mode === 'all' || g.game_type === mode;
    const wins = m.wins.filter(filterFn);
    const losses = m.losses.filter(filterFn);

    const regW = m.wins.filter((g) => g.game_type === 'regular').length;
    const regL = m.losses.filter((g) => g.game_type === 'regular').length;
    const poW = m.wins.filter((g) => g.game_type === 'playoff').length;
    const poL = m.losses.filter((g) => g.game_type === 'playoff').length;

    const topVictims = [...m.by_opponent].filter((x) => x.wins > 0).sort((a, b) => b.wins - a.wins || a.losses - b.losses).slice(0, 8);
    const topBullies = [...m.by_opponent].filter((x) => x.losses > 0).sort((a, b) => b.losses - a.losses || a.wins - b.wins).slice(0, 8);

    const renderMercyTable = (rows, isWin) => `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>#</th><th>Date</th><th>Season</th><th>Opponent</th><th class="num">Score</th><th class="num">Margin</th><th>Rink</th><th>Goalie</th>
            </tr>
          </thead>
          <tbody>
            ${rows.length ? rows.map((r, i) => `
              <tr class="clickable" ${r.has_gamesheet ? `data-open-game="${r.season_id}:${r.game_id}:${r.game_type}"` : `data-open-season="${r.season_id}"`}>
                <td class="num">${i + 1}</td>
                <td style="white-space:nowrap;font-size:12px">${esc(r.date_iso)} ${r.game_type === 'playoff' ? '<span class="badge badge-gold">PO</span>' : ''}</td>
                <td><button class="link-btn" data-open-season="${r.season_id}">${esc(shortSeason(r.season_label))}</button></td>
                <td><button class="link-btn" data-open-opp-team="${esc(r.opponent)}">${esc(r.opponent)}</button></td>
                <td class="num" style="white-space:nowrap"><strong>${r.bd_score}-${r.opp_score}</strong></td>
                <td class="num"><strong style="color:${isWin ? '#34d399' : '#f87171'}">${isWin ? `+${r.margin}` : r.margin}</strong></td>
                <td style="font-size:12px;color:var(--text-muted)">${esc(r.rink)}</td>
                <td style="font-size:12px;color:var(--text-muted)">${esc(r.bd_goalie || '—')}</td>
              </tr>
            `).join('') : '<tr><td colspan="8" style="color:var(--text-dim)">No games in this category.</td></tr>'}
          </tbody>
        </table>
      </div>
    `;

    el.innerHTML = `
      <div class="section-head">
        <div>
          <h2 class="section-title">Mercy Rule Tracker (5+ Goal Margin)</h2>
          <p class="section-sub">Every game the Blue Devils won by 5+ goals or lost by 5+ goals across regular season and playoffs (2010–2026-27).</p>
        </div>
        <div class="pill-group" id="mercy-mode-pills">
          <button class="pill-btn ${mode === 'all' ? 'active' : ''}" data-m="all">All Games</button>
          <button class="pill-btn ${mode === 'regular' ? 'active' : ''}" data-m="regular">Regular Season</button>
          <button class="pill-btn ${mode === 'playoff' ? 'active' : ''}" data-m="playoff">Playoffs</button>
        </div>
      </div>

      <div class="grid grid-4 mb-24">
        <div class="kpi-card green">
          <div class="kpi-label">Mercy Wins (Won by 5+)</div>
          <div class="kpi-value" style="color:#34d399">${wins.length}</div>
          <div class="kpi-detail">All-Time: ${regW} Regular • ${poW} Playoffs</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Mercied Losses (Lost by 5+)</div>
          <div class="kpi-value" style="color:#f87171">${losses.length}</div>
          <div class="kpi-detail">All-Time: ${regL} Regular • ${poL} Playoffs</div>
        </div>
        <div class="kpi-card gold">
          <div class="kpi-label">Most Often Mercied By Us</div>
          <div class="kpi-value">${topVictims[0] ? esc(topVictims[0].opponent) : '—'}</div>
          <div class="kpi-detail">${topVictims[0] ? `${topVictims[0].wins} mercy wins vs ${topVictims[0].opponent}` : ''}</div>
        </div>
        <div class="kpi-card purple">
          <div class="kpi-label">Mercied Us Most Often</div>
          <div class="kpi-value">${topBullies[0] ? esc(topBullies[0].opponent) : '—'}</div>
          <div class="kpi-detail">${topBullies[0] ? `${topBullies[0].losses} mercy losses vs ${topBullies[0].opponent}` : ''}</div>
        </div>
      </div>

      <div class="grid grid-2 mb-24">
        <div class="card">
          <h3 class="card-title">Teams We've Mercied Most <small>Click any team for full H2H log</small></h3>
          <div style="display:flex;flex-wrap:wrap;gap:8px">
            ${topVictims.map((x) => `
              <button class="badge badge-w" style="cursor:pointer;padding:5px 10px" data-open-opp-team="${esc(x.opponent)}">${esc(x.opponent)} (${x.wins})</button>
            `).join('')}
          </div>
        </div>
        <div class="card">
          <h3 class="card-title">Teams That Have Mercied Us Most <small>Click any team for full H2H log</small></h3>
          <div style="display:flex;flex-wrap:wrap;gap:8px">
            ${topBullies.map((x) => `
              <button class="badge badge-l" style="cursor:pointer;padding:5px 10px" data-open-opp-team="${esc(x.opponent)}">${esc(x.opponent)} (${x.losses})</button>
            `).join('')}
          </div>
        </div>
      </div>

      <div class="card mb-24">
        <h3 class="card-title" style="color:#34d399">Games Won by 5+ Goals (${wins.length}) <small>Click any row for full box score</small></h3>
        ${renderMercyTable(wins, true)}
      </div>

      <div class="card">
        <h3 class="card-title" style="color:#f87171">Games Lost by 5+ Goals (${losses.length}) <small>Click any row for full box score</small></h3>
        ${renderMercyTable(losses, false)}
      </div>
    `;

    el.querySelectorAll('#mercy-mode-pills .pill-btn').forEach((b) => {
      b.addEventListener('click', () => {
        state.mercyMode = b.dataset.m;
        renderMercy();
      });
    });
    applyStickyColumns(el);
  }


  // =========================================================================
  // TAB 3D: SIN BIN / PENALTIES HUB
  // =========================================================================
  function renderPenalties() {
    const el = document.getElementById('tab-penalties');
    const mode = state.penaltiesMode;
    const data = state.core.penalties[mode];
    const sum = data.summary;
    const topKing = data.leaders[0];

    el.innerHTML = `
      <div class="section-head">
        <div>
          <h2 class="section-title">Sin Bin — Penalty Breakdown</h2>
          <p class="section-sub">100% infraction-level tracking across all 526 Blue Devils box scores (Summer 2010 – Winter 2026-27).</p>
        </div>
        <div class="pill-group" id="pen-mode-pills">
          <button class="pill-btn ${mode === 'all' ? 'active' : ''}" data-m="all">All Games</button>
          <button class="pill-btn ${mode === 'regular' ? 'active' : ''}" data-m="regular">Regular Season</button>
          <button class="pill-btn ${mode === 'playoffs' ? 'active' : ''}" data-m="playoffs">Playoffs (2024+)</button>
        </div>
      </div>

      <div class="grid grid-4 mb-24">
        <div class="kpi-card gold">
          <div class="kpi-label">Blue Devils Penalties</div>
          <div class="kpi-value">${sum.bd_pim} PIM</div>
          <div class="kpi-detail">${sum.bd_calls} calls • ${sum.bd_pim_pg} PIM/G across ${sum.gp} GP</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Opponent Penalties</div>
          <div class="kpi-value">${sum.opp_pim} PIM</div>
          <div class="kpi-detail">${sum.opp_calls} calls • ${sum.opp_pim_pg} PIM/G (${sum.opp_pim > sum.bd_pim ? 'BD cleaner!' : 'Opp cleaner'})</div>
        </div>
        <div class="kpi-card purple">
          <div class="kpi-label">Ejections &amp; Misconducts</div>
          <div class="kpi-value">${sum.ejections} Eject</div>
          <div class="kpi-detail">${sum.misconducts} Misconducts • ${data.majors.length} total major/eject events</div>
        </div>
        <div class="kpi-card green">
          <div class="kpi-label">All-Time Sin Bin Leader</div>
          <div class="kpi-value">${topKing ? esc(topKing.player_name) : '—'}</div>
          <div class="kpi-detail">${topKing ? `${topKing.pim} PIM (${topKing.calls} calls) • Sig: ${esc(topKing.sig_infraction)}` : ''}</div>
        </div>
      </div>

      <div class="card mb-24">
        <h3 class="card-title">Top 12 Infractions — Blue Devils vs. Opponents</h3>
        <div class="chart-box short">
          <canvas id="chart-pen-infs"></canvas>
        </div>
      </div>

      <div class="grid grid-2 mb-24">
        <div class="card">
          <h3 class="card-title">Penalty Breakdown &amp; "King of Each Penalty" <small>Click any player for their Penalty Log</small></h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr><th>Infraction</th><th class="num">BD</th><th class="num">BD PIM</th><th class="num">Opp</th><th>Blue Devils King</th></tr>
              </thead>
              <tbody>
                ${data.by_infraction.filter((x) => x.bd_calls > 0).map((x) => `
                  <tr>
                    <td><strong>${esc(x.infraction)}</strong></td>
                    <td class="num"><strong>${x.bd_calls}</strong></td>
                    <td class="num">${x.bd_pim}</td>
                    <td class="num" style="color:var(--text-muted)">${x.opp_calls}</td>
                    <td>${x.king ? `<button class="link-btn" data-open-player="${esc(x.king)}">${esc(x.king)}</button> <span style="font-size:11px;color:var(--text-muted)">(${x.king_calls}x)</span>` : '—'}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h3 class="card-title">All-Time Sin Bin Leaders <small>With each player's signature penalty</small></h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr><th>#</th><th>Player</th><th class="num">Calls</th><th class="num">PIM</th><th class="num">Eject</th><th>Signature Penalty</th></tr>
              </thead>
              <tbody>
                ${data.leaders.map((l, i) => `
                  <tr>
                    <td class="num">${i + 1}</td>
                    <td><button class="link-btn" data-open-player="${esc(l.player_name)}">${esc(l.player_name)}</button></td>
                    <td class="num">${l.calls}</td>
                    <td class="num"><strong style="color:var(--gold)">${l.pim}</strong></td>
                    <td class="num">${l.ejections || '—'}</td>
                    <td style="font-size:12px;color:var(--text-muted)">${esc(l.sig_infraction)} (${l.sig_calls}x)</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="card">
        <h3 class="card-title">Game Ejections, Misconducts &amp; 4+ Min Penalties (${data.majors.length}) <small>Click any row for box score</small></h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Date</th><th>Player</th><th>Infraction</th><th class="num">PIM</th><th>Per/Time</th><th>Opponent</th><th class="num">Score</th></tr>
            </thead>
            <tbody>
              ${data.majors.length ? data.majors.map((r) => `
                <tr class="clickable" data-open-game="${r.season_id}:${r.game_id}:${r.game_type}">
                  <td style="white-space:nowrap;font-size:12px">${esc(r.date_iso)} ${r.game_type === 'playoff' ? '<span class="badge badge-gold">PO</span>' : ''}</td>
                  <td><button class="link-btn" data-open-player="${esc(r.player_name)}">${esc(r.player_name)}</button></td>
                  <td><span class="badge ${r.infraction.toLowerCase().includes('ejection') || r.infraction.toLowerCase().includes('misconduct') ? 'badge-l' : 'badge-otl'}">${esc(r.infraction)}</span></td>
                  <td class="num"><strong>${r.pim}</strong></td>
                  <td style="white-space:nowrap;font-size:12px;color:var(--text-muted)">${r.period ? `P${esc(r.period)}` : '—'} ${esc(r.time)}</td>
                  <td><button class="link-btn" data-open-opp-team="${esc(r.opponent)}">${esc(r.opponent)}</button></td>
                  <td class="num" style="white-space:nowrap">${esc(r.score)} ${resultBadge(r.result)}</td>
                </tr>
              `).join('') : '<tr><td colspan="7" style="color:var(--text-dim)">No major penalties in this category.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;

    el.querySelectorAll('#pen-mode-pills .pill-btn').forEach((b) => {
      b.addEventListener('click', () => {
        state.penaltiesMode = b.dataset.m;
        renderPenalties();
      });
    });

    const top12 = data.by_infraction.filter((x) => x.bd_calls > 0).slice(0, 12);
    makeChart('pen_infs', 'chart-pen-infs', {
      type: 'bar',
      data: {
        labels: top12.map((x) => x.infraction),
        datasets: [
          { label: 'Blue Devils', data: top12.map((x) => x.bd_calls), backgroundColor: '#3b82f6', borderRadius: 3 },
          { label: 'Opponents', data: top12.map((x) => x.opp_calls), backgroundColor: 'rgba(245, 158, 11, 0.72)', borderRadius: 3 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { labels: { color: '#cbd5e1' } } },
        scales: {
          x: { ticks: { color: chartDefaults.tickColor }, grid: { color: 'transparent' } },
          y: { beginAtZero: true, ticks: { color: chartDefaults.tickColor }, grid: { color: chartDefaults.gridColor } },
        },
      },
    });
    applyStickyColumns(el);
  }


  // =========================================================================
  // TAB 7B: SPECIAL TEAMS (ESTIMATED PP / PK / SHG FROM TIMESTAMPS 2012-13+)
  // =========================================================================
  function renderSpecialTeams() {
    const el = document.getElementById('tab-specialteams');
    const stAll = state.core.special_teams;
    if (!stAll) {
      el.innerHTML = `<div class="card"><p>Special Teams data not available.</p></div>`;
      return;
    }
    const mode = state.stMode;
    const data = stAll[mode] || stAll.regular;
    const sum = data.summary;
    const topLeader = data.skater_leaders[0];
    const gtFilter = mode === 'regular' ? 'R' : mode === 'playoffs' ? 'P' : 'all';

    // Sort season rows
    const sDir = state.stSeasonSort.dir === 'asc' ? 1 : -1;
    const sCol = state.stSeasonSort.col;
    const sortedSeasons = [...data.by_season].sort((a, b) => {
      const va = a[sCol] ?? '';
      const vb = b[sCol] ?? '';
      if (typeof va === 'string') return va.localeCompare(String(vb)) * sDir;
      return (va - vb) * sDir;
    });

    // Sort skater rows
    const pDir = state.stPlayerSort.dir === 'asc' ? 1 : -1;
    const pCol = state.stPlayerSort.col;
    const sortedSkaters = [...data.skater_leaders].sort((a, b) => {
      const va = a[pCol] ?? '';
      const vb = b[pCol] ?? '';
      if (typeof va === 'string') return va.localeCompare(String(vb)) * pDir;
      if (va !== vb) return (va - vb) * pDir;
      return (b.st_pts - a.st_pts) || a.player_name.localeCompare(b.player_name);
    });

    const thS = (key, label, isNum = true) => {
      const cls = [isNum ? 'num' : '', 'sortable', sCol === key ? `sort-${state.stSeasonSort.dir}` : ''].join(' ');
      return `<th class="${cls}" data-sts-sort="${key}">${label}</th>`;
    };
    const thP = (key, label, isNum = true) => {
      const cls = [isNum ? 'num' : '', 'sortable', pCol === key ? `sort-${state.stPlayerSort.dir}` : ''].join(' ');
      return `<th class="${cls}" data-stp-sort="${key}">${label}</th>`;
    };

    el.innerHTML = `
      <div class="section-head">
        <div>
          <h2 class="section-title">Special Teams (Estimated)</h2>
          <p class="section-sub">Power Play, Penalty Kill, and Shorthanded production estimated from game-sheet timestamps (Winter 2012-13 – Winter 2026-27 • 10–10–12 clock, 2:00 stop-time minors).</p>
        </div>
        <div class="pill-group" id="st-mode-pills">
          <button class="pill-btn ${mode === 'regular' ? 'active' : ''}" data-m="regular">Regular Season</button>
          <button class="pill-btn ${mode === 'playoffs' ? 'active' : ''}" data-m="playoffs">Playoffs (2024+)</button>
          <button class="pill-btn ${mode === 'all' ? 'active' : ''}" data-m="all">All Games</button>
        </div>
      </div>

      <div class="grid grid-4 mb-24">
        <div class="kpi-card">
          <div class="kpi-label">Power Play (Est.)</div>
          <div class="kpi-value" style="color:var(--cyan)">${sum.pp_pct.toFixed(1)}%</div>
          <div class="kpi-detail"><strong>${sum.bd_ppg}/${sum.bd_ppo}</strong> • ${sum.bd_pp_min} min • SHGA: ${sum.bd_shga}${sum.five_on_three ? ` • ${sum.five_on_three} 5v3s` : ''}</div>
        </div>
        <div class="kpi-card green">
          <div class="kpi-label">Penalty Kill (Est.)</div>
          <div class="kpi-value">${sum.pk_pct.toFixed(1)}%</div>
          <div class="kpi-detail"><strong>${sum.bd_kills}/${sum.opp_ppo}</strong> (${sum.opp_ppg} PPGA) • ${sum.bd_pk_min} min • <strong style="color:#c084fc">${sum.bd_shg} SHG</strong></div>
        </div>
        <div class="kpi-card gold">
          <div class="kpi-label">Net Special Teams</div>
          <div class="kpi-value">${sum.net_st > 0 ? `+${sum.net_st}` : sum.net_st}</div>
          <div class="kpi-detail">For: ${sum.bd_ppg} PPG + ${sum.bd_shg} SHG (${sum.bd_ppg + sum.bd_shg}) • Against: ${sum.opp_ppg} PPGA + ${sum.bd_shga} SHGA (${sum.opp_ppg + sum.bd_shga})</div>
        </div>
        <div class="kpi-card purple">
          <div class="kpi-label">Special Teams Points Leader</div>
          <div class="kpi-value">${topLeader ? esc(topLeader.player_name) : '—'}</div>
          <div class="kpi-detail">${topLeader ? `${topLeader.st_pts} ST Pts (${topLeader.ppg} PPG, ${topLeader.ppp} PPP • ${topLeader.shg} SHG, ${topLeader.shp} SHP)` : 'No special teams points'}</div>
        </div>
      </div>

      ${data.by_season.length >= 2 ? `
        <div class="card mb-24">
          <h3 class="card-title">Season-by-Season PP% &amp; PK% Trend <small>Hover any season for exact ratios &amp; SHG</small></h3>
          <div class="chart-box short">
            <canvas id="chart-st-trend"></canvas>
          </div>
        </div>
      ` : ''}

      <div class="card mb-24">
        <h3 class="card-title">Team Special Teams by Season <small>PP &amp; PK shown as both ratio and percentage • Click any season to open Season Explorer</small></h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                ${thS('season_id', 'Season', false)}
                ${thS('gp', 'GP')}
                ${thS('ppg', 'PP')}
                ${thS('pp_pct', 'PP%')}
                ${thS('kills', 'PK')}
                ${thS('pk_pct', 'PK%')}
                ${thS('shg', 'SHG')}
                ${thS('shga', 'SHGA')}
                ${thS('net_st', 'Net')}
              </tr>
            </thead>
            <tbody>
              ${sortedSeasons.map((s) => `
                <tr class="clickable" data-open-season="${s.season_id}">
                  <td><button class="link-btn" data-open-season="${s.season_id}">${esc(shortSeason(s.label))}</button></td>
                  <td class="num">${s.gp}</td>
                  <td class="num" style="white-space:nowrap">${s.ppg}/${s.ppo}</td>
                  <td class="num"><strong style="color:var(--cyan)">${s.pp_pct.toFixed(1)}%</strong></td>
                  <td class="num" style="white-space:nowrap">${s.kills}/${s.pko}</td>
                  <td class="num"><strong style="color:#34d399">${s.pk_pct.toFixed(1)}%</strong></td>
                  <td class="num">${s.shg ? `<strong style="color:#c084fc">${s.shg}</strong>` : '<span style="color:var(--text-dim)">0</span>'}</td>
                  <td class="num">${s.shga || '<span style="color:var(--text-dim)">0</span>'}</td>
                  <td class="num">${fmtDiff(s.net_st)}</td>
                </tr>
              `).join('')}
              <tr class="highlight-row">
                <td><strong>Total (${data.by_season.length}s)</strong></td>
                <td class="num"><strong>${sum.gp}</strong></td>
                <td class="num" style="white-space:nowrap"><strong>${sum.bd_ppg}/${sum.bd_ppo}</strong></td>
                <td class="num"><strong style="color:var(--cyan)">${sum.pp_pct.toFixed(1)}%</strong></td>
                <td class="num" style="white-space:nowrap"><strong>${sum.bd_kills}/${sum.opp_ppo}</strong></td>
                <td class="num"><strong style="color:#34d399">${sum.pk_pct.toFixed(1)}%</strong></td>
                <td class="num"><strong style="color:#c084fc">${sum.bd_shg}</strong></td>
                <td class="num"><strong>${sum.bd_shga}</strong></td>
                <td class="num"><strong>${fmtDiff(sum.net_st)}</strong></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="card mb-24">
        <h3 class="card-title">Special Teams Skater Leaders <small>Click any PPG or SHG count to view that player's filtered goal log</small></h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th class="hide-mobile">#</th>
                ${thP('player_name', 'Player', false)}
                ${thP('ppg', 'PPG')}
                ${thP('ppa', 'PPA')}
                ${thP('ppp', 'PPP')}
                ${thP('shg', 'SHG')}
                ${thP('sha', 'SHA')}
                ${thP('shp', 'SHP')}
                ${thP('st_pts', 'ST Pts')}
              </tr>
            </thead>
            <tbody>
              ${sortedSkaters.length ? sortedSkaters.map((p, i) => `
                <tr>
                  <td class="num hide-mobile">${i + 1}</td>
                  <td><button class="link-btn" data-open-player="${esc(p.player_name)}">${esc(p.player_name)}</button></td>
                  <td class="num">${p.ppg ? `<button class="link-btn" style="color:var(--cyan);font-weight:700" title="View ${p.ppg} estimated PP goal${p.ppg === 1 ? '' : 's'}" data-open-st-goal="${esc(p.player_name)}|ppg|${gtFilter}|">${p.ppg}</button>` : '<span style="color:var(--text-dim)">0</span>'}</td>
                  <td class="num">${p.ppa || '<span style="color:var(--text-dim)">0</span>'}</td>
                  <td class="num"><strong>${p.ppp}</strong></td>
                  <td class="num">${p.shg ? `<button class="link-btn" style="color:#c084fc;font-weight:700" title="View ${p.shg} estimated SH goal${p.shg === 1 ? '' : 's'}" data-open-st-goal="${esc(p.player_name)}|shg|${gtFilter}|">${p.shg}</button>` : '<span style="color:var(--text-dim)">0</span>'}</td>
                  <td class="num">${p.sha || '<span style="color:var(--text-dim)">0</span>'}</td>
                  <td class="num"><strong>${p.shp}</strong></td>
                  <td class="num"><strong style="color:var(--gold)">${p.st_pts}</strong></td>
                </tr>
              `).join('') : '<tr><td colspan="9" style="color:var(--text-dim)">No special teams points in this scope.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div class="grid grid-2 mb-24">
        <div class="card">
          <h3 class="card-title">Best Team Power Play Games <small>Click any game for full box score</small></h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Date</th><th>Opponent</th><th class="num">PP</th><th class="num">PP%</th><th class="num">Final</th></tr></thead>
              <tbody>
                ${data.best_pp_games.length ? data.best_pp_games.map((g) => `
                  <tr class="clickable" data-open-game="${g.season_id}:${g.game_id}:${g.game_type}">
                    <td style="white-space:nowrap">${esc(g.date_iso)}</td>
                    <td><button class="link-btn" data-open-opp-team="${esc(g.opponent)}">${esc(g.opponent)}</button></td>
                    <td class="num"><strong style="color:var(--cyan)">${g.ppg}/${g.ppo}</strong></td>
                    <td class="num">${g.pp_pct.toFixed(0)}%</td>
                    <td class="num" style="white-space:nowrap">${esc(g.score)} ${resultBadge(g.result)}</td>
                  </tr>
                `).join('') : '<tr><td colspan="5" style="color:var(--text-dim)">No multi-PPG games in this scope.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h3 class="card-title">Top Single-Season PPG &amp; SHG <small>Click counts for that season's goals</small></h3>
          <div class="grid grid-2">
            <div>
              <h4 style="margin:0 0 8px;color:var(--cyan);font-size:13px">Single-Season PPG</h4>
              <div class="table-wrap">
                <table class="data-table">
                  <thead><tr><th>Player</th><th>Season</th><th class="num">PPG</th></tr></thead>
                  <tbody>
                    ${data.single_season_ppg.slice(0, 8).map((r) => `
                      <tr>
                        <td><button class="link-btn" data-open-player="${esc(r.player_name)}">${esc(r.player_name)}</button></td>
                        <td style="font-size:12px;color:var(--text-muted);white-space:nowrap">${esc(shortSeason(r.season_label))}</td>
                        <td class="num"><button class="link-btn" style="color:var(--cyan);font-weight:700" data-open-st-goal="${esc(r.player_name)}|ppg|${gtFilter}|${r.season_id}">${r.ppg}</button></td>
                      </tr>
                    `).join('') || '<tr><td colspan="3" style="color:var(--text-dim)">—</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>
            <div>
              <h4 style="margin:0 0 8px;color:#c084fc;font-size:13px">Single-Season SHG</h4>
              <div class="table-wrap">
                <table class="data-table">
                  <thead><tr><th>Player</th><th>Season</th><th class="num">SHG</th></tr></thead>
                  <tbody>
                    ${data.single_season_shg.slice(0, 8).map((r) => `
                      <tr>
                        <td><button class="link-btn" data-open-player="${esc(r.player_name)}">${esc(r.player_name)}</button></td>
                        <td style="font-size:12px;color:var(--text-muted);white-space:nowrap">${esc(shortSeason(r.season_label))}</td>
                        <td class="num"><button class="link-btn" style="color:#c084fc;font-weight:700" data-open-st-goal="${esc(r.player_name)}|shg|${gtFilter}|${r.season_id}">${r.shg}</button></td>
                      </tr>
                    `).join('') || '<tr><td colspan="3" style="color:var(--text-dim)">—</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>

      <p style="font-size:12px;color:var(--text-dim);margin:0">
        Note: Special teams metrics are estimated from official game-sheet goal and penalty timestamps (Winter 2012-13 onward; pre-2012-13 sheets did not log timestamps). Coincidental minors cancel, 4-minute double minors expire only the first segment on a PPG, 5-minute majors never expire early, and 10-minute/0-minute misconducts have no manpower effect. Empty-net/extra-attacker situations and rare scorekeeper clock-entry delays are not captured on game sheets.
      </p>
    `;

    el.querySelectorAll('#st-mode-pills .pill-btn').forEach((b) => {
      b.addEventListener('click', () => {
        state.stMode = b.dataset.m;
        renderSpecialTeams();
      });
    });

    el.querySelectorAll('[data-sts-sort]').forEach((h) => {
      h.addEventListener('click', () => {
        const k = h.dataset.stsSort;
        state.stSeasonSort = state.stSeasonSort.col === k
          ? { col: k, dir: state.stSeasonSort.dir === 'desc' ? 'asc' : 'desc' }
          : { col: k, dir: 'desc' };
        renderSpecialTeams();
      });
    });

    el.querySelectorAll('[data-stp-sort]').forEach((h) => {
      h.addEventListener('click', () => {
        const k = h.dataset.stpSort;
        state.stPlayerSort = state.stPlayerSort.col === k
          ? { col: k, dir: state.stPlayerSort.dir === 'desc' ? 'asc' : 'desc' }
          : { col: k, dir: k === 'player_name' ? 'asc' : 'desc' };
        renderSpecialTeams();
      });
    });

    if (data.by_season.length >= 2) {
      const chRows = data.by_season;
      makeChart('st_trend', 'chart-st-trend', {
        type: 'line',
        data: {
          labels: chRows.map((s) => s.label.replace('Summer ', 'S').replace('Winter ', 'W')),
          datasets: [
            {
              label: 'PP%',
              data: chRows.map((s) => s.pp_pct),
              borderColor: '#38bdf8',
              backgroundColor: 'rgba(56, 189, 248, 0.15)',
              borderWidth: 2.5,
              tension: 0.25,
              pointRadius: 3.5,
            },
            {
              label: 'PK%',
              data: chRows.map((s) => s.pk_pct),
              borderColor: '#34d399',
              backgroundColor: 'rgba(52, 211, 153, 0.15)',
              borderWidth: 2.5,
              tension: 0.25,
              pointRadius: 3.5,
            },
          ],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { labels: { color: '#cbd5e1' } },
            tooltip: {
              callbacks: {
                label: (ctx) => {
                  const row = chRows[ctx.dataIndex];
                  if (ctx.datasetIndex === 0) {
                    return `PP%: ${row.pp_pct.toFixed(1)}% (${row.ppg}/${row.ppo})`;
                  }
                  return `PK%: ${row.pk_pct.toFixed(1)}% (${row.kills}/${row.pko}) • ${row.shg} SHG`;
                },
              },
            },
          },
          scales: {
            x: { ticks: { color: chartDefaults.tickColor }, grid: { color: 'transparent' } },
            y: {
              min: 0, max: 100,
              ticks: { color: chartDefaults.tickColor, callback: (v) => `${v}%` },
              grid: { color: chartDefaults.gridColor },
            },
          },
        },
      });
    } else {
      destroyChart('st_trend');
    }

    applyStickyColumns(el);
  }

  // =========================================================================
  // TAB 3B: BEST GAMES OF ALL TIME (SINGLE-GAME INDIVIDUAL & TEAM RECORDS)
  // =========================================================================
  function renderBestGames() {
    const el = document.getElementById('tab-bestgames');
    const mode = state.bestGamesMode;
    const bg = state.core.best_games[mode];

    const topPts = bg.ind_points[0];
    const topG = bg.ind_goals[0];
    const topA = bg.ind_assists[0];
    const topPim = bg.ind_pim[0];
    const topGf = bg.team_gf[0];
    const topGa = bg.team_ga[0];

    const renderIndCard = (title, rows, metricKey, metricLabel, accent = '') => `
      <div class="card">
        <h3 class="card-title">${title} <small>Click any row for full box score</small></h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>#</th><th>Player</th><th class="num">${metricLabel}</th><th class="num">Line</th>
                <th>Opponent</th><th>Date</th><th class="num">Score</th>
              </tr>
            </thead>
            <tbody>
              ${rows.length ? rows.map((r, i) => `
                <tr class="clickable" data-open-game="${r.season_id}:${r.game_id}:${r.game_type}">
                  <td class="num">${i + 1}</td>
                  <td><button class="link-btn" data-open-player="${esc(r.player_name)}">${esc(r.player_name)}</button></td>
                  <td class="num"><strong style="${accent}">${r[metricKey]}</strong></td>
                  <td class="num" style="font-size:12px;color:var(--text-muted)">${r.g}G ${r.a}A${metricKey === 'pim' ? '' : (r.pim ? ` (${r.pim}m)` : '')}</td>
                  <td><button class="link-btn" data-open-opp-team="${esc(r.opponent)}">${esc(r.opponent)}</button></td>
                  <td style="white-space:nowrap;font-size:12px;color:var(--text-muted)">${esc(r.date_iso)} ${r.game_type === 'playoff' ? '<span class="badge badge-gold">PO</span>' : ''}</td>
                  <td class="num" style="white-space:nowrap">${esc(r.score)} ${resultBadge(r.result)}</td>
                </tr>
              `).join('') : '<tr><td colspan="7" style="color:var(--text-dim)">No games in this category.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;

    const renderTeamCard = (title, rows, metricFn, metricLabel, showGoalie = false) => `
      <div class="card">
        <h3 class="card-title">${title} <small>Click any row for full box score</small></h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>#</th><th class="num">${metricLabel}</th><th class="num">Score</th><th class="center">Res</th>
                <th>Opponent</th><th>Date</th><th>${showGoalie ? 'Goalie' : 'Rink'}</th>
              </tr>
            </thead>
            <tbody>
              ${rows.length ? rows.map((r, i) => `
                <tr class="clickable" data-open-game="${r.season_id}:${r.game_id}:${r.game_type}">
                  <td class="num">${i + 1}</td>
                  <td class="num">${metricFn(r)}</td>
                  <td class="num" style="white-space:nowrap"><strong>${r.bd_score}-${r.opp_score}</strong></td>
                  <td class="center">${resultBadge(r.result)}</td>
                  <td><button class="link-btn" data-open-opp-team="${esc(r.opponent)}">${esc(r.opponent)}</button></td>
                  <td style="white-space:nowrap;font-size:12px;color:var(--text-muted)">${esc(r.date_iso)} ${r.game_type === 'playoff' ? '<span class="badge badge-gold">PO</span>' : ''}</td>
                  <td style="font-size:12px;color:var(--text-muted)" title="${esc(showGoalie ? (r.bd_goalie || '') : (r.rink || ''))}">${esc(showGoalie ? (r.bd_goalie || '—') : shortRink(r.rink))}</td>
                </tr>
              `).join('') : '<tr><td colspan="7" style="color:var(--text-dim)">No games in this category.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;

    el.innerHTML = `
      <div class="section-head">
        <div>
          <h2 class="section-title">Best Games of All Time</h2>
          <p class="section-sub">Single-game individual and team records across all 526 archived box scores (2010–2026-27).</p>
        </div>
        <div class="pill-group" id="bg-mode-pills">
          <button class="pill-btn ${mode === 'all' ? 'active' : ''}" data-mode="all">All Games</button>
          <button class="pill-btn ${mode === 'regular' ? 'active' : ''}" data-mode="regular">Regular Season</button>
          <button class="pill-btn ${mode === 'playoffs' ? 'active' : ''}" data-mode="playoffs">Playoffs (2024+)</button>
        </div>
      </div>

      <div class="grid grid-3 mb-24">
        <div class="kpi-card clickable" ${topPts ? `data-open-game="${topPts.season_id}:${topPts.game_id}:${topPts.game_type}" style="cursor:pointer"` : ''}>
          <div class="kpi-label">Single-Game Points Record</div>
          <div class="kpi-value">${topPts ? `${topPts.pts} Pts` : '—'}</div>
          <div class="kpi-detail">${topPts ? `${esc(topPts.player_name)} (${topPts.g}G ${topPts.a}A) vs ${esc(topPts.opponent)} • ${topPts.date_iso}` : ''}</div>
        </div>
        <div class="kpi-card green clickable" ${topG ? `data-open-game="${topG.season_id}:${topG.game_id}:${topG.game_type}" style="cursor:pointer"` : ''}>
          <div class="kpi-label">Single-Game Goals Record</div>
          <div class="kpi-value">${topG ? `${topG.g} Goals` : '—'}</div>
          <div class="kpi-detail">${topG ? `${esc(topG.player_name)} (${topG.g}G ${topG.a}A) vs ${esc(topG.opponent)} • ${topG.date_iso}` : ''}</div>
        </div>
        <div class="kpi-card purple clickable" ${topA ? `data-open-game="${topA.season_id}:${topA.game_id}:${topA.game_type}" style="cursor:pointer"` : ''}>
          <div class="kpi-label">Single-Game Assists Record</div>
          <div class="kpi-value">${topA ? `${topA.a} Assists` : '—'}</div>
          <div class="kpi-detail">${topA ? `${esc(topA.player_name)} (${topA.g}G ${topA.a}A) vs ${esc(topA.opponent)} • ${topA.date_iso}` : ''}</div>
        </div>
        <div class="kpi-card gold clickable" ${topPim ? `data-open-game="${topPim.season_id}:${topPim.game_id}:${topPim.game_type}" style="cursor:pointer"` : ''}>
          <div class="kpi-label">Single-Game PIM Record</div>
          <div class="kpi-value">${topPim ? `${topPim.pim} PIM` : '—'}</div>
          <div class="kpi-detail">${topPim ? `${esc(topPim.player_name)} vs ${esc(topPim.opponent)} • ${topPim.date_iso}` : ''}</div>
        </div>
        <div class="kpi-card green clickable" ${topGf ? `data-open-game="${topGf.season_id}:${topGf.game_id}:${topGf.game_type}" style="cursor:pointer"` : ''}>
          <div class="kpi-label">Most Team Goals For</div>
          <div class="kpi-value">${topGf ? `${topGf.bd_score} GF` : '—'}</div>
          <div class="kpi-detail">${topGf ? `${topGf.bd_score}-${topGf.opp_score} vs ${esc(topGf.opponent)} • ${topGf.date_iso}` : ''}</div>
        </div>
        <div class="kpi-card clickable" ${topGa ? `data-open-game="${topGa.season_id}:${topGa.game_id}:${topGa.game_type}" style="cursor:pointer"` : ''}>
          <div class="kpi-label">Most Team Goals Against</div>
          <div class="kpi-value" style="color:#f87171">${topGa ? `${topGa.opp_score} GA` : '—'}</div>
          <div class="kpi-detail">${topGa ? `${topGa.bd_score}-${topGa.opp_score} vs ${esc(topGa.opponent)} • ${topGa.date_iso}` : ''}</div>
        </div>
      </div>

      <h3 class="section-title mb-16" style="font-size:20px;color:var(--cyan)">Individual Single-Game Performances</h3>
      <div class="grid grid-2 mb-24">
        ${renderIndCard('Most Points in a Game', bg.ind_points, 'pts', 'Pts', 'color:var(--cyan)')}
        ${renderIndCard('Most Goals in a Game', bg.ind_goals, 'g', 'G', 'color:#34d399')}
        ${renderIndCard('Most Assists in a Game', bg.ind_assists, 'a', 'A', 'color:#c084fc')}
        ${renderIndCard('Most Penalty Minutes (PIM) in a Game', bg.ind_pim, 'pim', 'PIM', 'color:var(--gold)')}
      </div>

      <h3 class="section-title mb-16" style="font-size:20px;color:var(--gold)">Team Single-Game Records</h3>
      <div class="grid grid-2 mb-24">
        ${renderTeamCard('Most Goals For (Offensive Explosions)', bg.team_gf, (r) => `<strong style="color:#34d399">${r.bd_score} GF</strong>`, 'GF')}
        ${renderTeamCard('Most Goals Against (Toughest Nights)', bg.team_ga, (r) => `<strong style="color:#f87171">${r.opp_score} GA</strong>`, 'GA', true)}
        ${renderTeamCard('Biggest Blowout Wins (Largest Margin)', bg.team_blowouts, (r) => `<strong style="color:#34d399">+${r.margin}</strong>`, 'Margin')}
        ${renderTeamCard('Highest-Scoring Games (Combined Goals)', bg.team_shootouts, (r) => `<strong style="color:var(--cyan)">${r.total_goals}</strong>`, 'Total G')}
      </div>
      <div class="grid grid-2 mb-24">
        <div class="card">
          <h3 class="card-title">Biggest Comeback Wins (Top 10) <small>Winter 2012-13 – Present • Click for box score</small></h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr><th>#</th><th class="num">Deficit</th><th>Trailed</th><th class="num">Final</th><th>Opponent</th><th>Date</th></tr>
              </thead>
              <tbody>
                ${(bg.comebacks && bg.comebacks.length) ? bg.comebacks.map((r, i) => `
                  <tr class="clickable" data-open-game="${r.season_id}:${r.game_id}:${r.game_type}">
                    <td class="num">${i + 1}</td>
                    <td class="num"><strong style="color:#34d399">Down ${r.deficit}</strong></td>
                    <td style="white-space:nowrap;font-size:12px">${esc(r.peak_score)} <span style="color:var(--text-muted)">(${esc(r.peak_when)})</span></td>
                    <td class="num" style="white-space:nowrap"><strong>${r.bd_score}-${r.opp_score}</strong> ${resultBadge(r.result)}</td>
                    <td><button class="link-btn" data-open-opp-team="${esc(r.opponent)}">${esc(r.opponent)}</button></td>
                    <td style="white-space:nowrap;font-size:12px;color:var(--text-muted)">${esc(r.date_iso)} ${r.game_type === 'playoff' ? '<span class="badge badge-gold">PO</span>' : ''}</td>
                  </tr>
                `).join('') : '<tr><td colspan="6" style="color:var(--text-dim)">No comeback wins in this category.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
        <div class="card">
          <h3 class="card-title">Biggest Blown Leads (Top 10) <small>Winter 2012-13 – Present • Click for box score</small></h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr><th>#</th><th class="num">Lead</th><th>Led</th><th class="num">Final</th><th>Opponent</th><th>Date</th></tr>
              </thead>
              <tbody>
                ${(bg.blown_leads && bg.blown_leads.length) ? bg.blown_leads.map((r, i) => `
                  <tr class="clickable" data-open-game="${r.season_id}:${r.game_id}:${r.game_type}">
                    <td class="num">${i + 1}</td>
                    <td class="num"><strong style="color:#f87171">Up ${r.lead}</strong></td>
                    <td style="white-space:nowrap;font-size:12px">${esc(r.peak_score)} <span style="color:var(--text-muted)">(${esc(r.peak_when)})</span></td>
                    <td class="num" style="white-space:nowrap"><strong>${r.bd_score}-${r.opp_score}</strong> ${resultBadge(r.result)}</td>
                    <td><button class="link-btn" data-open-opp-team="${esc(r.opponent)}">${esc(r.opponent)}</button></td>
                    <td style="white-space:nowrap;font-size:12px;color:var(--text-muted)">${esc(r.date_iso)} ${r.game_type === 'playoff' ? '<span class="badge badge-gold">PO</span>' : ''}</td>
                  </tr>
                `).join('') : '<tr><td colspan="6" style="color:var(--text-dim)">No blown leads in this category.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <div class="grid grid-2 mb-24">
        <div class="card">
          <h3 class="card-title">Latest Comeback Wins (Top 5) <small>Trailed latest in 3rd before tying &amp; winning</small></h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr><th>#</th><th>Trailed Until</th><th>GWG</th><th class="num">Final</th><th>Opponent</th><th>Date</th></tr>
              </thead>
              <tbody>
                ${(bg.latest_comebacks && bg.latest_comebacks.length) ? bg.latest_comebacks.map((r, i) => `
                  <tr class="clickable" data-open-game="${r.season_id}:${r.game_id}:${r.game_type}">
                    <td class="num">${i + 1}</td>
                    <td style="white-space:nowrap"><strong style="color:#34d399">${esc(r.until_when)}</strong> <span style="font-size:12px;color:var(--text-muted)">(${esc(r.trailed_score)})</span></td>
                    <td style="white-space:nowrap;font-size:12px">${esc(r.gwg_when)}${r.gwg_scorer ? ` • <button class="link-btn" data-open-player="${esc(r.gwg_scorer)}">${esc(r.gwg_scorer)}</button>` : ''}</td>
                    <td class="num" style="white-space:nowrap"><strong>${r.bd_score}-${r.opp_score}</strong> ${resultBadge(r.result)}</td>
                    <td><button class="link-btn" data-open-opp-team="${esc(r.opponent)}">${esc(r.opponent)}</button></td>
                    <td style="white-space:nowrap;font-size:12px;color:var(--text-muted)">${esc(r.date_iso)} ${r.game_type === 'playoff' ? '<span class="badge badge-gold">PO</span>' : ''}</td>
                  </tr>
                `).join('') : '<tr><td colspan="6" style="color:var(--text-dim)">No comeback wins in this category.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
        <div class="card">
          <h3 class="card-title">Latest Blown Leads (Top 5) <small>Led latest in 3rd before losing lead &amp; game</small></h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr><th>#</th><th>Led Until</th><th>Opp GWG</th><th class="num">Final</th><th>Opponent</th><th>Date</th></tr>
              </thead>
              <tbody>
                ${(bg.latest_blown_leads && bg.latest_blown_leads.length) ? bg.latest_blown_leads.map((r, i) => `
                  <tr class="clickable" data-open-game="${r.season_id}:${r.game_id}:${r.game_type}">
                    <td class="num">${i + 1}</td>
                    <td style="white-space:nowrap"><strong style="color:#f87171">${esc(r.until_when)}</strong> <span style="font-size:12px;color:var(--text-muted)">(${esc(r.led_score)})</span></td>
                    <td style="white-space:nowrap;font-size:12px">${esc(r.opp_gwg_when)}</td>
                    <td class="num" style="white-space:nowrap"><strong>${r.bd_score}-${r.opp_score}</strong> ${resultBadge(r.result)}</td>
                    <td><button class="link-btn" data-open-opp-team="${esc(r.opponent)}">${esc(r.opponent)}</button></td>
                    <td style="white-space:nowrap;font-size:12px;color:var(--text-muted)">${esc(r.date_iso)} ${r.game_type === 'playoff' ? '<span class="badge badge-gold">PO</span>' : ''}</td>
                  </tr>
                `).join('') : '<tr><td colspan="6" style="color:var(--text-dim)">No blown leads in this category.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <div class="grid grid-2">
        <div class="card">
          <h3 class="card-title">All-Time Shutouts (${(bg.shutouts || []).length}) <small>Includes regular season, playoffs &amp; forfeit markers</small></h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr><th>#</th><th class="num">Score</th><th>Goalie</th><th>Opponent</th><th>Date</th><th>Rink</th></tr>
              </thead>
              <tbody>
                ${(bg.shutouts && bg.shutouts.length) ? bg.shutouts.map((r, i) => `
                  <tr class="clickable" ${r.has_gamesheet ? `data-open-game="${r.season_id}:${r.game_id}:${r.game_type}"` : `data-open-season="${r.season_id}"`}>
                    <td class="num">${i + 1}</td>
                    <td class="num" style="white-space:nowrap"><strong style="color:#34d399">${r.bd_score}-0</strong></td>
                    <td>${r.is_forfeit
                      ? '<span class="badge badge-muted">Forfeit</span>'
                      : (r.is_rental
                        ? '<span class="badge badge-muted">Sub / Rental Goalie</span>'
                        : `<button class="link-btn" data-open-player="${esc(r.bd_goalie)}">${esc(r.bd_goalie)}</button>`)}</td>
                    <td><button class="link-btn" data-open-opp-team="${esc(r.opponent)}">${esc(r.opponent)}</button></td>
                    <td style="white-space:nowrap;font-size:12px;color:var(--text-muted)">${esc(r.date_iso)} ${r.game_type === 'playoff' ? '<span class="badge badge-gold">PO</span>' : ''}</td>
                    <td style="font-size:12px;color:var(--text-muted)">${esc(r.rink)}</td>
                  </tr>
                `).join('') : '<tr><td colspan="6" style="color:var(--text-dim)">No shutouts in this category.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
        ${renderTeamCard('Most Team Penalty Minutes (PIM) in a Game', bg.team_pim, (r) => `<strong style="color:var(--gold)">${r.team_pim}m</strong>`, 'Team PIM')}
      </div>

      ${(() => {
        const allHt = bg.hat_tricks || [];
        const htCounts = {};
        allHt.forEach((r) => { htCounts[r.player_name] = (htCounts[r.player_name] || 0) + 1; });
        const htPlayers = Object.entries(htCounts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
        if (state.bgHtPlayer && !htCounts[state.bgHtPlayer]) state.bgHtPlayer = '';
        const shownHt = state.bgHtPlayer ? allHt.filter((r) => r.player_name === state.bgHtPlayer) : allHt;
        const fourPlus = shownHt.filter((r) => r.g >= 4).length;
        const fivePlus = shownHt.filter((r) => r.g >= 5).length;
        return `
          <div class="card mt-16" style="margin-top:24px">
            <div class="controls-bar" style="margin-bottom:10px">
              <h3 class="card-title" style="margin:0">
                All-Time Blue Devils Hat Tricks (${shownHt.length})
                <small>${fourPlus ? `${fourPlus} four-goal+` : ''}${fivePlus ? ` • ${fivePlus} five-goal+` : ''} • Click any row for full box score</small>
              </h3>
              ${htPlayers.length > 1 ? `
                <select class="select-input" id="bg-ht-player" style="max-width:240px">
                  <option value="">All Players (${allHt.length})</option>
                  ${htPlayers.map(([nm, cnt]) => `<option value="${esc(nm)}" ${state.bgHtPlayer === nm ? 'selected' : ''}>${esc(nm)} (${cnt})</option>`).join('')}
                </select>
              ` : ''}
            </div>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th class="hide-mobile">#</th>
                    <th>Date</th>
                    <th>Player</th>
                    <th class="num">G</th>
                    <th class="num">A</th>
                    <th class="num">Pts</th>
                    <th>Opponent</th>
                    <th class="num">Final</th>
                    <th>Rink</th>
                  </tr>
                </thead>
                <tbody>
                  ${shownHt.length ? shownHt.map((r, i) => {
                    const gCol = r.g >= 5 ? '#fbbf24' : r.g === 4 ? 'var(--cyan)' : '#34d399';
                    return `
                      <tr class="clickable" data-open-game="${r.season_id}:${r.game_id}:${r.game_type}">
                        <td class="num hide-mobile" style="color:var(--text-muted)">${i + 1}</td>
                        <td style="white-space:nowrap;font-size:12px;color:var(--text-muted)">${esc(r.date_iso)}${r.game_type === 'playoff' ? ' <span class="badge badge-gold">PO</span>' : ''}</td>
                        <td style="white-space:nowrap"><button class="link-btn" data-open-player="${esc(r.player_name)}">${esc(r.player_name)}</button></td>
                        <td class="num"><strong style="color:${gCol}">${r.g}G</strong></td>
                        <td class="num">${r.a}</td>
                        <td class="num"><strong>${r.pts}</strong></td>
                        <td><button class="link-btn" data-open-opp-team="${esc(r.opponent)}">${esc(r.opponent)}</button></td>
                        <td class="num" style="white-space:nowrap">${r.bd_score}-${r.opp_score} ${resultBadge(r.result)}</td>
                        <td style="font-size:12px;color:var(--text-muted)" title="${esc(r.rink)}">${esc(shortRink(r.rink) || '—')}</td>
                      </tr>
                    `;
                  }).join('') : '<tr><td colspan="9" style="color:var(--text-dim)">No hat tricks in this category.</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        `;
      })()}
    `;

    el.querySelectorAll('#bg-mode-pills .pill-btn').forEach((b) => {
      b.addEventListener('click', () => {
        state.bestGamesMode = b.dataset.mode;
        renderBestGames();
      });
    });
    const htSel = document.getElementById('bg-ht-player');
    if (htSel) {
      htSel.addEventListener('change', (e) => {
        state.bgHtPlayer = e.target.value;
        renderBestGames();
      });
    }
    applyStickyColumns(el);
  }


  // =========================================================================
  // TAB 4: SEASON EXPLORER
  // =========================================================================
  async function renderSeasonExplorer() {
    const el = document.getElementById('tab-season');
    const available = [...state.core.seasons].filter((s) => s.dir_name).reverse();
    if (!available.some((s) => s.season_id === state.selectedSeasonId)) {
      state.selectedSeasonId = available[0].season_id;
    }

    el.innerHTML = `
      <div class="section-head">
        <div>
          <h2 class="section-title">Season Explorer &amp; Box Scores</h2>
          <p class="section-sub">Inspect standings, team stats, division leaders, playoffs, and click any game for the complete box score.</p>
        </div>
        <select class="select-input" id="season-picker" style="min-width:260px;font-weight:600">
          ${available.map((s) => `<option value="${s.season_id}" ${s.season_id === state.selectedSeasonId ? 'selected' : ''}>${esc(s.label)} — ${esc(s.division_name)} (${s.w}-${s.l}-${s.t})</option>`).join('')}
        </select>
      </div>
      <div id="season-content" class="loading-box"><div class="spinner"></div><p>Loading season data...</p></div>
    `;

    document.getElementById('season-picker').addEventListener('change', (e) => {
      state.selectedSeasonId = e.target.value;
      history.replaceState(null, '', `#season/${state.selectedSeasonId}`);
      renderSeasonExplorer();
    });

    const data = await loadSeason(state.selectedSeasonId);
    const meta = data.metadata;
    const rec = meta.regular_season_record || {};
    const po = data.playoff_results || {};
    const poRec = meta.playoff_record || {};
    const poGsSet = new Set((data.playoff_game_logs || []).map((g) => g.game_id));
    const stInfo = data.special_teams || {};
    const stReg = stInfo.regular;
    const stPo = stInfo.playoffs;

    const container = document.getElementById('season-content');
    container.className = '';
    container.innerHTML = `
      <div class="grid grid-4 mb-24">
        <div class="kpi-card">
          <div class="kpi-label">${esc(meta.label)}</div>
          <div class="kpi-value">${rec.w}-${rec.l}-${rec.t}</div>
          <div class="kpi-detail">${esc(meta.division_name)} • Pos ${rec.standing_pos || '—'}/${rec.division_teams || '—'}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Goals For / Against</div>
          <div class="kpi-value">${rec.gf} - ${rec.ga}</div>
          <div class="kpi-detail">Diff: ${fmtDiff(rec.diff)} • ${rec.pts} Pts • ${rec.pim} PIM</div>
        </div>
        <div class="kpi-card gold">
          <div class="kpi-label">Playoffs (${esc(po.format || 'none')})</div>
          <div class="kpi-value">${poRec.gp ? `${poRec.w}-${poRec.l}${poRec.otl ? `-${poRec.otl}` : ''}` : '—'}</div>
          <div class="kpi-detail">${finishBadge(data.playoff_finish)}</div>
        </div>
        <div class="kpi-card green">
          <div class="kpi-label">Archived Box Scores</div>
          <div class="kpi-value">${(meta.gamesheets_count || 0) + (meta.playoff_gamesheets_count || 0)}</div>
          <div class="kpi-detail">${meta.gamesheets_count || 0} Regular • ${meta.playoff_gamesheets_count || 0} Playoff</div>
        </div>
      </div>

      ${stReg ? `
        <div class="st-strip mb-24">
          <span class="st-strip-title">Est. Special Teams (Reg)</span>
          <span class="st-strip-item">PP: <strong style="color:var(--cyan)">${stReg.pp_pct.toFixed(1)}%</strong> (${stReg.ppg}/${stReg.ppo})</span>
          <span class="st-strip-item">PK: <strong style="color:#34d399">${stReg.pk_pct.toFixed(1)}%</strong> (${stReg.kills}/${stReg.pko})</span>
          <span class="st-strip-item">SHG: <strong style="color:#c084fc">${stReg.shg}</strong></span>
          <span class="st-strip-item">SHGA: <strong>${stReg.shga}</strong></span>
          <span class="st-strip-item">Net ST: <strong>${fmtDiff(stReg.net_st)}</strong></span>
          ${stPo ? `<span class="st-strip-item" style="margin-left:auto;border-left:1px solid var(--border);padding-left:12px"><span style="color:var(--gold);font-weight:700">PO:</span> PP ${stPo.pp_pct.toFixed(1)}% (${stPo.ppg}/${stPo.ppo}) • PK ${stPo.pk_pct.toFixed(1)}% (${stPo.kills}/${stPo.pko}) • SHG ${stPo.shg}</span>` : ''}
        </div>
      ` : ''}

      <div class="grid grid-2 mb-24">
        <div class="card">
          <h3 class="card-title">Division Standings <small>Click any opponent team for H2H game log</small></h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th class="num">Pos</th><th>Team</th><th class="num">GP</th><th class="num">W</th><th class="num">L</th><th class="num">T</th><th class="num">GF</th><th class="num">GA</th><th class="num">Pts</th><th class="num">+/-</th></tr></thead>
              <tbody>
                ${(data.standings || []).map((r) => `
                  <tr class="${r.is_blue_devils ? 'highlight-row' : 'clickable'}" ${!r.is_blue_devils ? `data-open-opp-team="${esc(r.team_name)}"` : ''}>
                    <td class="num">${r.pos}</td>
                    <td>${r.is_blue_devils
                      ? esc(r.team_name)
                      : `<button class="link-btn" data-open-opp-team="${esc(r.team_name)}">${esc(r.team_name)}</button>`}</td>
                    <td class="num">${r.gp}</td>
                    <td class="num">${r.w}</td>
                    <td class="num">${r.l}</td>
                    <td class="num">${r.t}</td>
                    <td class="num">${r.gf}</td>
                    <td class="num">${r.ga}</td>
                    <td class="num"><strong>${r.pts}</strong></td>
                    <td class="num">${fmtDiff(r.diff)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h3 class="card-title">Blue Devils Roster &amp; Goalies <small>Click column headers to sort</small></h3>
          <div class="table-wrap mb-16" id="se-roster-wrap"></div>
          ${(data.goalies && data.goalies.length) ? `
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Goalie</th><th class="num">GP</th><th class="num">GA</th><th class="num">GAA</th><th class="num">ShO</th></tr></thead>
                <tbody>
                  ${data.goalies.map((g) => `
                    <tr>
                      <td><strong>${esc(g.player_name)}</strong></td>
                      <td class="num">${g.gp}</td>
                      <td class="num">${g.ga}</td>
                      <td class="num">${g.gaa != null ? Number(g.gaa).toFixed(2) : '—'}</td>
                      <td class="num">${g.sho}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          ` : ''}
        </div>
      </div>

      ${(po.games && po.games.length) ? `
        <div class="card mb-24">
          <h3 class="card-title">Playoff Results (${po.format === 'round_robin' ? 'Round Robin' : 'Double-Elimination Bracket'}) <small>${poGsSet.size ? 'Click highlighted Blue Devils games for Playoff Box Score' : ''}</small></h3>
          ${po.groups_standings && Object.keys(po.groups_standings).length ? `
            <div class="grid grid-2 mb-16">
              ${Object.entries(po.groups_standings).map(([gname, rows]) => `
                <div>
                  <h4 style="margin:0 0 8px;color:var(--cyan)">${esc(gname)}</h4>
                  <div class="table-wrap">
                    <table class="data-table">
                      <thead><tr><th class="num">Pos</th><th>Team</th><th class="num">GP</th><th class="num">W</th><th class="num">L</th><th class="num">OTL</th><th class="num">GF</th><th class="num">GA</th><th class="num">Pts</th></tr></thead>
                      <tbody>
                        ${rows.map((r) => `
                          <tr class="${r.is_blue_devils ? 'highlight-row' : 'clickable'}" ${!r.is_blue_devils ? `data-open-opp-team="${esc(r.team_name)}"` : ''}>
                            <td class="num">${r.pos}</td><td>${r.is_blue_devils ? esc(r.team_name) : `<button class="link-btn" data-open-opp-team="${esc(r.team_name)}">${esc(r.team_name)}</button>`}</td><td class="num">${r.gp}</td>
                            <td class="num">${r.w}</td><td class="num">${r.l}</td><td class="num">${r.otl}</td>
                            <td class="num">${r.gf}</td><td class="num">${r.ga}</td><td class="num"><strong>${r.pts}</strong></td>
                          </tr>
                        `).join('')}
                      </tbody>
                    </table>
                  </div>
                </div>
              `).join('')}
            </div>
          ` : ''}
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Stage</th><th>Slot</th><th>Date</th><th>Rink</th><th>Matchup</th><th class="num">Score</th><th class="center">BD</th></tr></thead>
              <tbody>
                ${po.games.map((g) => {
                  const hasBs = g.game_id && poGsSet.has(g.game_id);
                  const played = g.home_score != null && g.away_score != null;
                  if (!played && !g.home_team && !g.away_team) return '';
                  return `<tr class="${g.involves_blue_devils ? 'highlight-row' : ''} ${hasBs ? 'clickable' : ''}" ${hasBs ? `data-open-game="${meta.season_id}:${g.game_id}:playoff"` : ''}>
                    <td>${esc(g.bracket_or_stage)}</td>
                    <td>${esc(g.game_slot)}</td>
                    <td style="white-space:nowrap">${esc(g.date_raw)}</td>
                    <td>${esc(g.rink)}</td>
                    <td>${esc(g.home_team || 'TBD')} vs ${esc(g.away_team || 'TBD')}</td>
                    <td class="num">${played ? `<strong>${g.home_score} - ${g.away_score}</strong>${g.is_ot ? ' (OT)' : ''}` : '—'} ${hasBs ? '<span class="badge badge-blue" style="margin-left:4px">Box</span>' : ''}</td>
                    <td class="center">${g.involves_blue_devils ? resultBadge(g.bd_result) : ''}</td>
                  </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}

      <div class="card mb-24">
        <h3 class="card-title">Regular Season Schedule &amp; Game Log <small>Click any played game to open full box score</small></h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Date</th><th>Time</th><th>Rink</th><th>H/A</th><th>Opponent</th><th class="num">Score</th><th class="center">Res</th><th>Goalie</th></tr></thead>
            <tbody>
              ${(data.game_logs || []).map((g) => `
                <tr class="${g.has_gamesheet ? 'clickable' : ''}" ${g.has_gamesheet ? `data-open-game="${meta.season_id}:${g.game_id}:regular"` : ''}>
                  <td style="white-space:nowrap">${esc(g.date_iso || g.date_raw)}</td>
                  <td style="white-space:nowrap;color:var(--text-muted)">${esc(g.time_raw)}</td>
                  <td title="${esc(g.rink || '')}">${esc(shortRink(g.rink))}</td>
                  <td>${g.result === 'BYE' ? '—' : (g.is_blue_devils_home ? '<span class="badge badge-blue">HOME</span>' : '<span class="badge badge-muted">AWAY</span>')}</td>
                  <td><strong>${esc(g.opponent_name)}</strong></td>
                  <td class="num">${g.bd_score != null ? `<strong>${g.bd_score} - ${g.opp_score}</strong>` : '—'}</td>
                  <td class="center">${resultBadge(g.result)}</td>
                  <td style="font-size:12px;color:var(--text-muted)">${esc(g.bd_goalie || '—')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      ${data.division_leaders && data.division_leaders.skaters && data.division_leaders.skaters.length ? `
        <div class="card">
          <h3 class="card-title">Division Scoring Leaders</h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th class="num">Pos</th><th>Player</th><th>Team</th><th class="num">GP</th><th class="num">G</th><th class="num">A</th><th class="num">Pts</th><th class="num">PIM</th></tr></thead>
              <tbody>
                ${data.division_leaders.skaters.slice(0, 15).map((p) => `
                  <tr class="${(p.team_name || '').toLowerCase().includes('blue devil') ? 'highlight-row' : ''}">
                    <td class="num">${p.pos}</td>
                    <td>${(p.team_name || '').toLowerCase().includes('blue devil')
                      ? `<button class="link-btn" data-open-player="${esc(p.player_name)}">${esc(p.player_name)}</button>`
                      : esc(p.player_name)}</td>
                    <td>${esc(p.team_name)}</td>
                    <td class="num">${p.gp}</td>
                    <td class="num">${p.g}</td>
                    <td class="num">${p.a}</td>
                    <td class="num"><strong>${p.pts}</strong></td>
                    <td class="num">${p.pim}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}
    `;
    const renderSeRoster = () => {
      const wrap = document.getElementById('se-roster-wrap');
      if (!wrap) return;
      const col = state.seRosterSort.col;
      const dir = state.seRosterSort.dir === 'asc' ? 1 : -1;
      const enriched = (data.skaters || []).map((p) => ({
        ...p,
        ppg: p.gp ? +(p.pts / p.gp).toFixed(2) : 0,
      }));
      enriched.sort((a, b) => {
        if (col === 'jersey') {
          const na = parseInt(a.jersey, 10), nb = parseInt(b.jersey, 10);
          const va = isNaN(na) ? 9999 : na, vb = isNaN(nb) ? 9999 : nb;
          if (va !== vb) return (va - vb) * dir;
          return (a.player_name || '').localeCompare(b.player_name || '');
        }
        const va = a[col] ?? '', vb = b[col] ?? '';
        if (typeof va === 'string') return va.localeCompare(String(vb)) * dir;
        if (va !== vb) return (va - vb) * dir;
        return (b.pts - a.pts) || (b.g - a.g) || (a.player_name || '').localeCompare(b.player_name || '');
      });
      const thR = (k, lbl, isNum = true) => {
        const cls = [isNum ? 'num' : '', 'sortable', col === k ? `sort-${state.seRosterSort.dir}` : ''].join(' ');
        return `<th class="${cls}" data-ser-sort="${k}">${lbl}</th>`;
      };
      wrap.innerHTML = `
        <table class="data-table">
          <thead>
            <tr>
              ${thR('jersey', '#', false)}
              ${thR('player_name', 'Player', false)}
              ${thR('gp', 'GP')}
              ${thR('g', 'G')}
              ${thR('a', 'A')}
              ${thR('pts', 'Pts')}
              ${thR('ppg', 'P/G')}
              ${thR('pim', 'PIM')}
            </tr>
          </thead>
          <tbody>
            ${enriched.map((p) => `
              <tr>
                <td style="color:var(--text-muted)">${esc(p.jersey)}</td>
                <td><button class="link-btn" data-open-player="${esc(p.player_name)}">${esc(p.player_name)}</button></td>
                <td class="num">${p.gp}</td>
                <td class="num">${p.g}</td>
                <td class="num">${p.a}</td>
                <td class="num"><strong>${p.pts}</strong></td>
                <td class="num" style="color:var(--text-muted)">${p.ppg.toFixed(2)}</td>
                <td class="num">${p.pim}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
      wrap.querySelectorAll('[data-ser-sort]').forEach((h) => {
        h.addEventListener('click', () => {
          const k = h.dataset.serSort;
          const ascDef = k === 'player_name' || k === 'jersey';
          state.seRosterSort = state.seRosterSort.col === k
            ? { col: k, dir: state.seRosterSort.dir === 'desc' ? 'asc' : 'desc' }
            : { col: k, dir: ascDef ? 'asc' : 'desc' };
          renderSeRoster();
        });
      });
      applyStickyColumns(wrap);
    };
    renderSeRoster();
    applyStickyColumns(container);
  }

  // =========================================================================
  // TAB 5: RIVALRIES & OPPONENT PLAYER LEADERBOARD
  // =========================================================================
  function renderRivalries() {
    const el = document.getElementById('tab-rivalries');
    const mode = state.rivMode; // 'all' | 'regular' | 'playoffs'

    let contentHtml = '';
    if (state.rivSubTab === 'teams') {
      let rows = state.core.rivalries
        .map((r) => ({ opponent: r.opponent, ...r[mode] }))
        .filter((r) => r.gp >= state.rivMinGp && (!state.rivSearch || r.opponent.toLowerCase().includes(state.rivSearch.toLowerCase())));

      const col = state.rivSort.col;
      const dir = state.rivSort.dir === 'asc' ? 1 : -1;
      rows.sort((a, b) => {
        const va = a[col] ?? 0, vb = b[col] ?? 0;
        if (typeof va === 'string') return va.localeCompare(vb) * dir;
        return (va - vb) * dir;
      });

      const th = (key, label, isNum = true) => {
        const cls = [isNum ? 'num' : '', 'sortable', state.rivSort.col === key ? `sort-${state.rivSort.dir}` : ''].join(' ');
        return `<th class="${cls}" data-riv-sort="${key}">${label}</th>`;
      };

      contentHtml = `
        <p style="margin:0 0 12px;color:var(--text-muted);font-size:12px">
          Click any opponent team name to view the complete head-to-head game log, top scorers, and box scores.
        </p>
        <div class="chart-box short mb-24">
          <canvas id="chart-top-rivals"></canvas>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>#</th>
                ${th('opponent', 'Opponent Team', false)}
                ${th('gp', 'GP')}
                ${th('w', 'W')}
                ${th('l', 'L')}
                ${th('t', 'T')}
                ${mode !== 'regular' ? th('otl', 'OTL') : ''}
                ${th('pts_pct', 'Pts%')}
                ${th('gf', 'GF')}
                ${th('ga', 'GA')}
                ${th('diff', '+/-')}
              </tr>
            </thead>
            <tbody>
              ${rows.map((r, i) => `
                <tr class="clickable" data-open-opp-team="${esc(r.opponent)}">
                  <td class="num">${i + 1}</td>
                  <td><button class="link-btn" data-open-opp-team="${esc(r.opponent)}">${esc(r.opponent)}</button></td>
                  <td class="num">${r.gp}</td>
                  <td class="num" style="color:#34d399">${r.w}</td>
                  <td class="num" style="color:#f87171">${r.l}</td>
                  <td class="num">${r.t}</td>
                  ${mode !== 'regular' ? `<td class="num">${r.otl}</td>` : ''}
                  <td class="num"><strong>${r.pts_pct.toFixed(1)}%</strong></td>
                  <td class="num">${r.gf}</td>
                  <td class="num">${r.ga}</td>
                  <td class="num">${fmtDiff(r.diff)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    } else if (state.rivSubTab === 'opp_players') {
      // Opponent Player Leaderboard ("Blue Devils Killers")
      let rows = state.core.opponent_players
        .map((p) => ({
          player_name: p.player_name,
          teams_str: p.teams.join(', '),
          seasons: p.seasons,
          ...p[mode],
        }))
        .filter((p) => {
          if (p.gp < state.rivMinGp) return false;
          if (state.rivSearch) {
            const q = state.rivSearch.toLowerCase();
            if (!p.player_name.toLowerCase().includes(q) && !p.teams_str.toLowerCase().includes(q)) return false;
          }
          return true;
        });

      const col = state.oppPlayerSort.col;
      const dir = state.oppPlayerSort.dir === 'asc' ? 1 : -1;
      rows.sort((a, b) => {
        const va = a[col] ?? 0, vb = b[col] ?? 0;
        if (typeof va === 'string') return va.localeCompare(vb) * dir;
        return (va - vb) * dir;
      });

      const th = (key, label, isNum = true) => {
        const cls = [isNum ? 'num' : '', 'sortable', state.oppPlayerSort.col === key ? `sort-${state.oppPlayerSort.dir}` : ''].join(' ');
        return `<th class="${cls}" data-oppl-sort="${key}">${label}</th>`;
      };

      const showAll = !!state.rivSearch || !!state.oppShowAll;
      const visibleRows = showAll ? rows : rows.slice(0, 150);
      contentHtml = `
        <div class="controls-bar" style="margin:0 0 10px">
          <p style="margin:0;color:var(--text-muted);font-size:12px">
            Showing <strong>${visibleRows.length}</strong> of <strong>${rows.length}</strong> opponent skaters across all 526 Blue Devils box scores. Click any player for their full game log.
          </p>
          ${!showAll && rows.length > 150 ? `<button class="pill-btn" id="btn-opp-show-all" style="border:1px solid var(--border-light)">Show all ${rows.length}</button>` : ''}
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th class="hide-mobile">#</th>
                ${th('player_name', 'Opponent', false)}
                <th>Teams</th>
                ${th('gp', 'GP')}
                ${th('g', 'G')}
                ${th('a', 'A')}
                ${th('pts', 'Pts')}
                ${th('ppg', 'P/G')}
                ${th('hat_tricks', 'HT')}
                ${th('pim', 'PIM')}
              </tr>
            </thead>
            <tbody>
              ${visibleRows.map((p, i) => `
                <tr>
                  <td class="num hide-mobile">${i + 1}</td>
                  <td><button class="link-btn" data-open-opp="${esc(p.player_name)}">${esc(p.player_name)}</button></td>
                  <td style="font-size:12px;color:var(--text-muted);max-width:260px">${esc(p.teams_str)}</td>
                  <td class="num">${p.gp}</td>
                  <td class="num">${p.g}</td>
                  <td class="num">${p.a}</td>
                  <td class="num"><strong>${p.pts}</strong></td>
                  <td class="num">${p.ppg.toFixed(2)}</td>
                  <td class="num">${p.hat_tricks || '—'}</td>
                  <td class="num">${p.pim}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    } else {
      // Opponent Goaltender Leaderboard
      let rows = (state.core.opponent_goalies || [])
        .map((g) => ({
          player_name: g.player_name,
          teams_str: g.teams.join(', '),
          seasons: g.seasons,
          ...g[mode],
        }))
        .filter((g) => {
          if (g.gp < state.rivMinGp) return false;
          if (state.rivSearch) {
            const q = state.rivSearch.toLowerCase();
            if (!g.player_name.toLowerCase().includes(q) && !g.teams_str.toLowerCase().includes(q)) return false;
          }
          return true;
        });

      const col = state.oppGoalieSort.col;
      const dir = state.oppGoalieSort.dir === 'asc' ? 1 : -1;
      rows.sort((a, b) => {
        const va = a[col] ?? 0, vb = b[col] ?? 0;
        if (typeof va === 'string') return va.localeCompare(vb) * dir;
        return (va - vb) * dir;
      });

      const th = (key, label, isNum = true) => {
        const cls = [isNum ? 'num' : '', 'sortable', state.oppGoalieSort.col === key ? `sort-${state.oppGoalieSort.dir}` : ''].join(' ');
        return `<th class="${cls}" data-oppg-sort="${key}">${label}</th>`;
      };

      contentHtml = `
        <p style="margin:0 0 12px;color:var(--text-muted);font-size:12px">
          Every opposing goaltender faced across all 526 Blue Devils box scores (excluding unnamed rental placeholders). Click any goalie for their starts vs. Blue Devils.
        </p>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th class="hide-mobile">#</th>
                ${th('player_name', 'Goalie', false)}
                <th>Teams</th>
                ${th('gp', 'GP')}
                ${th('opp_w', 'W')}
                ${th('opp_l', 'L')}
                ${th('opp_t', 'T')}
                ${th('ga', 'GA')}
                ${th('gaa', 'GAA')}
                ${th('sho', 'ShO')}
              </tr>
            </thead>
            <tbody>
              ${rows.map((g, i) => `
                <tr class="clickable" data-open-opp-goalie="${esc(g.player_name)}">
                  <td class="num hide-mobile">${i + 1}</td>
                  <td><button class="link-btn" data-open-opp-goalie="${esc(g.player_name)}">${esc(g.player_name)}</button></td>
                  <td style="font-size:12px;color:var(--text-muted);max-width:240px">${esc(g.teams_str)}</td>
                  <td class="num"><strong>${g.gp}</strong></td>
                  <td class="num" style="color:#f87171">${g.opp_w}</td>
                  <td class="num" style="color:#34d399">${g.opp_l}</td>
                  <td class="num">${g.opp_t}</td>
                  <td class="num">${g.ga}</td>
                  <td class="num"><strong>${g.gaa.toFixed(2)}</strong></td>
                  <td class="num">${g.sho || '—'}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    el.innerHTML = `
      <div class="section-head">
        <div>
          <h2 class="section-title">Rivalries &amp; Opponent Leaderboards</h2>
          <p class="section-sub">Head-to-head team history, top opposing skaters, and opposing goaltenders faced by the Blue Devils.</p>
        </div>
      </div>

      <div class="card">
        <div class="controls-bar">
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            <div class="pill-group" id="riv-sub-pills">
              <button class="pill-btn ${state.rivSubTab === 'teams' ? 'active' : ''}" data-sub="teams">Head-to-Head Teams</button>
              <button class="pill-btn ${state.rivSubTab === 'opp_players' ? 'active' : ''}" data-sub="opp_players">Opponent Skaters</button>
              <button class="pill-btn ${state.rivSubTab === 'opp_goalies' ? 'active' : ''}" data-sub="opp_goalies">Opponent Goalies</button>
            </div>
            <div class="pill-group" id="riv-mode-pills">
              <button class="pill-btn ${mode === 'all' ? 'active' : ''}" data-mode="all">All Games</button>
              <button class="pill-btn ${mode === 'regular' ? 'active' : ''}" data-mode="regular">Regular Season</button>
              <button class="pill-btn ${mode === 'playoffs' ? 'active' : ''}" data-mode="playoffs">Playoffs</button>
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <input class="search-input" id="riv-search" placeholder="${state.rivSubTab === 'teams' ? 'Filter opponent team...' : state.rivSubTab === 'opp_goalies' ? 'Search goalie or team...' : 'Search player or team...'}" value="${esc(state.rivSearch)}" />
            <select class="select-input" id="riv-mingp">
              <option value="1" ${state.rivMinGp === 1 ? 'selected' : ''}>Min GP: 1+</option>
              <option value="3" ${state.rivMinGp === 3 ? 'selected' : ''}>Min GP: 3+</option>
              <option value="5" ${state.rivMinGp === 5 ? 'selected' : ''}>Min GP: 5+</option>
              <option value="10" ${state.rivMinGp === 10 ? 'selected' : ''}>Min GP: 10+</option>
            </select>
          </div>
        </div>
        ${contentHtml}
      </div>
    `;

    el.querySelectorAll('#riv-sub-pills .pill-btn').forEach((b) => {
      b.addEventListener('click', () => {
        state.rivSubTab = b.dataset.sub;
        state.rivSearch = '';
        state.rivMinGp = 1;
        renderRivalries();
      });
    });
    el.querySelectorAll('#riv-mode-pills .pill-btn').forEach((b) => {
      b.addEventListener('click', () => {
        state.rivMode = b.dataset.mode;
        renderRivalries();
      });
    });
    const rSearch = document.getElementById('riv-search');
    if (rSearch) {
      rSearch.addEventListener('input', (e) => {
        state.rivSearch = e.target.value;
        const pos = e.target.selectionStart;
        renderRivalries();
        const fresh = document.getElementById('riv-search');
        if (fresh) { fresh.focus(); fresh.setSelectionRange(pos, pos); }
      });
    }
    const rMin = document.getElementById('riv-mingp');
    if (rMin) {
      rMin.addEventListener('change', (e) => {
        state.rivMinGp = parseInt(e.target.value, 10) || 1;
        renderRivalries();
      });
    }
    el.querySelectorAll('[data-riv-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const col = th.dataset.rivSort;
        state.rivSort = state.rivSort.col === col
          ? { col, dir: state.rivSort.dir === 'desc' ? 'asc' : 'desc' }
          : { col, dir: col === 'opponent' ? 'asc' : 'desc' };
        renderRivalries();
      });
    });
    el.querySelectorAll('[data-oppl-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const col = th.dataset.opplSort;
        state.oppPlayerSort = state.oppPlayerSort.col === col
          ? { col, dir: state.oppPlayerSort.dir === 'desc' ? 'asc' : 'desc' }
          : { col, dir: col === 'player_name' ? 'asc' : 'desc' };
        renderRivalries();
      });
    });
    el.querySelectorAll('[data-oppg-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const col = th.dataset.oppgSort;
        state.oppGoalieSort = state.oppGoalieSort.col === col
          ? { col, dir: state.oppGoalieSort.dir === 'desc' ? 'asc' : 'desc' }
          : { col, dir: (col === 'player_name' || col === 'gaa') ? 'asc' : 'desc' };
        renderRivalries();
      });
    });

    const showAllBtn = document.getElementById('btn-opp-show-all');
    if (showAllBtn) {
      showAllBtn.addEventListener('click', () => {
        state.oppShowAll = true;
        renderRivalries();
      });
    }

    if (state.rivSubTab === 'teams') {
      const top12 = state.core.rivalries
        .map((r) => ({ opponent: r.opponent, ...r[mode] }))
        .filter((r) => r.gp > 0)
        .sort((a, b) => b.gp - a.gp)
        .slice(0, 12);
      makeChart('top_rivals', 'chart-top-rivals', {
        type: 'bar',
        data: {
          labels: top12.map((r) => r.opponent),
          datasets: [
            { label: 'Wins', data: top12.map((r) => r.w), backgroundColor: '#10b981', borderRadius: 3 },
            { label: 'Ties/OTL', data: top12.map((r) => r.t + r.otl), backgroundColor: '#94a3b8', borderRadius: 3 },
            { label: 'Losses', data: top12.map((r) => r.l), backgroundColor: '#ef4444', borderRadius: 3 },
          ],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { labels: { color: '#cbd5e1' } } },
          scales: {
            x: { stacked: true, ticks: { color: chartDefaults.tickColor }, grid: { color: 'transparent' } },
            y: { stacked: true, ticks: { color: chartDefaults.tickColor }, grid: { color: chartDefaults.gridColor } },
          },
        },
      });
    }
    applyStickyColumns(el);
  }


  // =========================================================================
  // TAB 6: SPLITS — RECORD BY RINK & HOME/AWAY (+ TIME, TERM, PERIOD)
  // =========================================================================
  function renderSplits() {
    const el = document.getElementById('tab-splits');
    const sp = state.core.splits;
    const mode = state.splitsMode;
    const ha = sp.home_away[mode];
    const rinks = sp.by_rink[mode] || [];
    const timeKeyMap = { hour: 'by_hour', exact: 'by_exact_time', bucket: 'by_start_time' };
    const timeRows = (sp[timeKeyMap[state.splitsTimeView]] && sp[timeKeyMap[state.splitsTimeView]][mode]) || [];
    const periodKey = mode.startsWith('playoffs') ? 'playoffs' : (mode === 'all' ? 'all' : 'regular');
    const periods = sp.by_period[periodKey] || [];
    const divisions = (sp.by_division && sp.by_division[mode]) || [];
    const months = (sp.by_month && sp.by_month[mode]) || [];
    const yearsChron = (sp.by_year && sp.by_year[mode]) || [];
    const maxYear = yearsChron.length ? yearsChron[yearsChron.length - 1].year : null;
    const yearsSorted = [...yearsChron].sort((a, b) => {
      const col = state.yearSort.col;
      const dir = state.yearSort.dir === 'asc' ? 1 : -1;
      const diff = ((a[col] ?? 0) - (b[col] ?? 0)) * dir;
      return diff !== 0 ? diff : (b.year - a.year);
    });
    const yrTh = (key, label, isNum = true) => {
      const cls = [isNum ? 'num' : '', 'sortable', state.yearSort.col === key ? `sort-${state.yearSort.dir}` : ''].join(' ');
      return `<th class="${cls}" data-yr-sort="${key}">${label}</th>`;
    };
    const margins = (sp.by_margin && sp.by_margin[mode]) || [];
    const sit = sp.period_situational && sp.period_situational[periodKey];
    const hm = sp.goal_heatmap && sp.goal_heatmap[periodKey];
    const hmMetric = state.heatmapMetric;
    const allRefRows = (sp.by_referee && sp.by_referee[periodKey]) || [];
    const refRows = allRefRows
      .filter((r) => r.gp >= state.refMinGp)
      .sort((a, b) => {
        const col = state.refSort.col;
        const dir = state.refSort.dir === 'asc' ? 1 : -1;
        if (col === 'ref') {
          const na = parseInt(a.ref, 10), nb = parseInt(b.ref, 10);
          return (!isNaN(na) && !isNaN(nb) ? na - nb : a.ref.localeCompare(b.ref)) * dir;
        }
        return ((a[col] ?? 0) - (b[col] ?? 0)) * dir;
      });
    const refTh = (key, label, isNum = true) => {
      const cls = [isNum ? 'num' : '', 'sortable', state.refSort.col === key ? `sort-${state.refSort.dir}` : ''].join(' ');
      return `<th class="${cls}" data-ref-sort="${key}">${label}</th>`;
    };
    const renderSitTable = (rows) => `
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Situation</th><th class="num">GP</th><th class="num">Record</th><th class="num">Pts%</th><th class="num">GF-GA</th><th class="num">+/-</th></tr></thead>
          <tbody>
            ${rows.map((r) => {
              const c = r.label === 'Leading' || r.label === 'Scored First' ? '#34d399' : (r.label === 'Trailing' || r.label === 'Allowed First' ? '#f87171' : '#cbd5e1');
              return `<tr>
                <td><strong style="color:${c}">${esc(r.label)}</strong></td>
                <td class="num">${r.gp}</td>
                <td class="num">${fmtRec(r)}</td>
                <td class="num"><strong>${r.pts_pct.toFixed(1)}%</strong></td>
                <td class="num">${r.gf}-${r.ga}</td>
                <td class="num">${fmtDiff(r.diff)}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;

    const modeLabels = {
      all: 'All Games (2010–2026-27)',
      regular: 'Regular Season (2010–2026-27)',
      playoffs_all: 'Playoffs All-Time (2010–2026)',
      playoffs_boxscore: 'Playoffs Box-Score Era (2024–2026)',
    };

    el.innerHTML = `
      <div class="section-head">
        <div>
          <h2 class="section-title">Splits: Rink, Game Time &amp; Home / Away</h2>
          <p class="section-sub">Arena performance at CAA Centre, home-ice splits, record by puck-drop time, and period-by-period goal differential.</p>
        </div>
        <div class="pill-group" id="splits-mode-pills">
          <button class="pill-btn ${mode === 'regular' ? 'active' : ''}" data-mode="regular">Regular Season</button>
          <button class="pill-btn ${mode === 'playoffs_all' ? 'active' : ''}" data-mode="playoffs_all">Playoffs (All)</button>
          <button class="pill-btn ${mode === 'playoffs_boxscore' ? 'active' : ''}" data-mode="playoffs_boxscore">Playoffs (2024+)</button>
          <button class="pill-btn ${mode === 'all' ? 'active' : ''}" data-mode="all">Combined</button>
        </div>
      </div>

      <div class="grid grid-2 mb-24">
        <div class="card">
          <h3 class="card-title">Home vs. Away Split <small>${esc(modeLabels[mode])}</small></h3>
          <div class="compare-box mb-16">
            <div class="compare-side accent-blue">
              <div class="compare-head">Home Ice</div>
              <div class="compare-rec">${fmtRec(ha.home)}</div>
              <div class="compare-metrics">
                <span>GP: <strong>${ha.home.gp}</strong></span>
                <span>Pts%: <strong>${ha.home.pts_pct}%</strong></span>
                <span>GF/G: <strong>${ha.home.gf_pg}</strong></span>
                <span>GA/G: <strong>${ha.home.ga_pg}</strong></span>
                <span>Diff: ${fmtDiff(ha.home.diff)}</span>
              </div>
            </div>
            <div class="compare-side accent-cyan">
              <div class="compare-head">Away / Road</div>
              <div class="compare-rec">${fmtRec(ha.away)}</div>
              <div class="compare-metrics">
                <span>GP: <strong>${ha.away.gp}</strong></span>
                <span>Pts%: <strong>${ha.away.pts_pct}%</strong></span>
                <span>GF/G: <strong>${ha.away.gf_pg}</strong></span>
                <span>GA/G: <strong>${ha.away.ga_pg}</strong></span>
                <span>Diff: ${fmtDiff(ha.away.diff)}</span>
              </div>
            </div>
          </div>
          <div class="chart-box short">
            <canvas id="chart-home-away"></canvas>
          </div>
        </div>

        <div class="card">
          <h3 class="card-title">Record by Rink <small>${esc(modeLabels[mode])}</small></h3>
          <div class="chart-box short mb-16">
            <canvas id="chart-rink-pct"></canvas>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Rink</th><th class="num">GP</th><th class="num">Record</th><th class="num">Pts%</th><th class="num">GF/G</th><th class="num">GA/G</th><th class="num">+/-</th></tr></thead>
              <tbody>
                ${rinks.map((r) => `
                  <tr>
                    <td><strong>${esc(r.label)}</strong></td>
                    <td class="num">${r.gp}</td>
                    <td class="num">${fmtRec(r)}</td>
                    <td class="num"><strong>${r.pts_pct.toFixed(1)}%</strong></td>
                    <td class="num">${r.gf_pg.toFixed(2)}</td>
                    <td class="num">${r.ga_pg.toFixed(2)}</td>
                    <td class="num">${fmtDiff(r.diff)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="card mb-24">
        <div class="controls-bar">
          <h3 class="card-title" style="margin:0">Record by Game Time <small>${esc(modeLabels[mode])}</small></h3>
          <div class="pill-group" id="splits-time-pills">
            <button class="pill-btn ${state.splitsTimeView === 'hour' ? 'active' : ''}" data-tv="hour">By Hour (6–11 PM)</button>
            <button class="pill-btn ${state.splitsTimeView === 'exact' ? 'active' : ''}" data-tv="exact">Exact Start Time</button>
            <button class="pill-btn ${state.splitsTimeView === 'bucket' ? 'active' : ''}" data-tv="bucket">Early / Prime / Late</button>
          </div>
        </div>
        <div class="chart-box short mb-16">
          <canvas id="chart-gametime-pct"></canvas>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Game Time</th><th class="num">GP</th><th class="num">Record</th><th class="num">Pts%</th><th class="num">GF/G</th><th class="num">GA/G</th><th class="num">GF-GA</th><th class="num">+/-</th></tr></thead>
            <tbody>
              ${timeRows.length ? timeRows.map((r) => `
                <tr>
                  <td><strong>${esc(r.label)}</strong></td>
                  <td class="num">${r.gp}</td>
                  <td class="num">${fmtRec(r)}</td>
                  <td class="num"><strong>${r.pts_pct.toFixed(1)}%</strong></td>
                  <td class="num">${r.gf_pg.toFixed(2)}</td>
                  <td class="num">${r.ga_pg.toFixed(2)}</td>
                  <td class="num">${r.gf}-${r.ga}</td>
                  <td class="num">${fmtDiff(r.diff)}</td>
                </tr>
              `).join('') : '<tr><td colspan="8" style="color:var(--text-dim)">No game times recorded for this filter.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div class="grid grid-2 mb-24">
        <div class="card">
          <h3 class="card-title">Summer vs. Winter <small>Regular Season</small></h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Term</th><th class="num">GP</th><th class="num">W-L-T</th><th class="num">Pts%</th><th class="num">GF-GA</th><th class="num">+/-</th></tr></thead>
              <tbody>
                ${sp.by_term.regular.map((r) => `
                  <tr>
                    <td><strong>${esc(r.label)}</strong></td>
                    <td class="num">${r.gp}</td>
                    <td class="num">${fmtRec(r)}</td>
                    <td class="num"><strong>${r.pts_pct.toFixed(1)}%</strong></td>
                    <td class="num">${r.gf}-${r.ga}</td>
                    <td class="num">${fmtDiff(r.diff)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h3 class="card-title">Scoring by Period <small>${periodKey === 'playoffs' ? '2024+ Playoff Box Scores' : 'Winter 2012-13 – Present'}</small></h3>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Period</th><th class="num">GF</th><th class="num">GA</th><th class="num">+/-</th></tr></thead>
              <tbody>
                ${periods.map((p) => `
                  <tr>
                    <td><strong>${esc(p.period)}</strong></td>
                    <td class="num" style="color:#34d399">${p.gf}</td>
                    <td class="num" style="color:#f87171">${p.ga}</td>
                    <td class="num">${fmtDiff(p.diff)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      ${sit ? `
        <div class="card mb-24">
          <h3 class="card-title">
            Record by Period State
            <small>${periodKey === 'playoffs' ? '2024+ Playoff Box Scores' : 'Winter 2012-13 – Present'} (${sit.games_count} games with period-by-period scoring)</small>
          </h3>
          <div class="compare-box mb-16">
            ${sit.first_goal.map((r, idx) => `
              <div class="compare-side ${idx === 0 ? 'accent-green' : 'accent-gold'}">
                <div class="compare-head">When Blue Devils ${esc(r.label)}</div>
                <div class="compare-rec">${fmtRec(r)}</div>
                <div class="compare-metrics">
                  <span>GP: <strong>${r.gp}</strong></span>
                  <span>Pts%: <strong>${r.pts_pct.toFixed(1)}%</strong></span>
                  <span>GF-GA: <strong>${r.gf}-${r.ga}</strong></span>
                  <span>Diff: ${fmtDiff(r.diff)}</span>
                </div>
              </div>
            `).join('')}
          </div>
          <div class="grid grid-2 mb-16">
            <div>
              <h4 style="margin:0 0 8px;color:var(--cyan)">After 1st Period</h4>
              ${renderSitTable(sit.after_1)}
            </div>
            <div>
              <h4 style="margin:0 0 8px;color:var(--cyan)">After 2nd Period</h4>
              ${renderSitTable(sit.after_2)}
            </div>
          </div>
          ${(sit.at_5min && sit.at_2min) ? (() => {
            const b5 = sit.blown_5min || [];
            const bAny5 = sit.blown_any5min || [];
            const c5 = sit.comeback_5min || [];
            const b2 = sit.blown_2min || [];
            const c2 = sit.comeback_2min || [];
            const cntLT = (arr) => {
              const l = arr.filter((x) => x.res === 'L' || x.res === 'OTL').length;
              const t = arr.filter((x) => x.res === 'T').length;
              return `${l}L, ${t}T`;
            };
            const cntWT = (arr) => {
              const w = arr.filter((x) => x.res === 'W').length;
              const t = arr.filter((x) => x.res === 'T').length;
              return `${w}W, ${t}T`;
            };
            return `
              <div class="grid grid-2">
                <div>
                  <h4 style="margin:0 0 8px;color:#fbbf24">With 5:00 Left in 3rd Period</h4>
                  ${renderSitTable(sit.at_5min)}
                  <div style="display:flex;flex-wrap:wrap;gap:6px 12px;margin-top:8px;font-size:12px;color:var(--text-muted)">
                    ${b5.length ? `<button class="link-btn" style="color:#f87171;font-size:12px" data-open-late="${periodKey}:blown_5min">Blew lead at 5:00: <strong>${b5.length}</strong> (${cntLT(b5)}) →</button>` : '<span>0 blown leads at 5:00</span>'}
                    ${bAny5.length > b5.length ? `<button class="link-btn" style="color:#fbbf24;font-size:12px" data-open-late="${periodKey}:blown_any5min">Led any time ≤5:00 &amp; L/T: <strong>${bAny5.length}</strong> (${cntLT(bAny5)}) →</button>` : ''}
                    ${c5.length ? `<button class="link-btn" style="color:#34d399;font-size:12px" data-open-late="${periodKey}:comeback_5min">Trailed at 5:00 &amp; W/T: <strong>${c5.length}</strong> (${cntWT(c5)}) →</button>` : ''}
                  </div>
                </div>
                <div>
                  <h4 style="margin:0 0 8px;color:#fbbf24">With 2:00 Left in 3rd Period</h4>
                  ${renderSitTable(sit.at_2min)}
                  <div style="display:flex;flex-wrap:wrap;gap:6px 12px;margin-top:8px;font-size:12px;color:var(--text-muted)">
                    ${b2.length ? `<button class="link-btn" style="color:#f87171;font-size:12px" data-open-late="${periodKey}:blown_2min">Blew lead at 2:00: <strong>${b2.length}</strong> (${cntLT(b2)}) →</button>` : '<span>0 blown leads at 2:00</span>'}
                    ${c2.length ? `<button class="link-btn" style="color:#34d399;font-size:12px" data-open-late="${periodKey}:comeback_2min">Trailed at 2:00 &amp; W/T: <strong>${c2.length}</strong> (${cntWT(c2)}) →</button>` : ''}
                  </div>
                </div>
              </div>
            `;
          })() : ''}
        </div>
      ` : ''}

      ${hm && hm.buckets && hm.buckets.length ? (() => {
        const bks = hm.buckets;
        const maxAbsDiff = Math.max(1, ...bks.map((b) => Math.abs(b.diff)));
        const maxGf = Math.max(1, ...bks.map((b) => b.gf));
        const minGf = Math.min(...bks.map((b) => b.gf));
        const maxGa = Math.max(1, ...bks.map((b) => b.ga));
        const minGa = Math.min(...bks.map((b) => b.ga));
        const cellStyle = (b) => {
          if (hmMetric === 'diff') {
            const ratio = Math.min(1, Math.abs(b.diff) / maxAbsDiff);
            const alpha = (0.12 + ratio * 0.48).toFixed(2);
            if (b.diff > 0) return `background:rgba(16,185,129,${alpha});border-color:rgba(16,185,129,0.45)`;
            if (b.diff < 0) return `background:rgba(239,68,68,${alpha});border-color:rgba(239,68,68,0.45)`;
            return 'background:rgba(148,163,184,0.12)';
          }
          if (hmMetric === 'gf') {
            const ratio = maxGf === minGf ? 0.5 : (b.gf - minGf) / (maxGf - minGf);
            const alpha = (0.10 + ratio * 0.50).toFixed(2);
            return `background:rgba(56,189,248,${alpha});border-color:rgba(56,189,248,0.4)`;
          }
          const ratio = maxGa === minGa ? 0.5 : (b.ga - minGa) / (maxGa - minGa);
          const alpha = (0.10 + ratio * 0.50).toFixed(2);
          return `background:rgba(249,115,22,${alpha});border-color:rgba(249,115,22,0.45)`;
        };
        const renderHmRow = (pNum, pTitle, pLenLabel) => {
          const rowB = bks.filter((b) => b.period === pNum);
          const cells = [];
          for (let s = 0; s < 6; s++) {
            const b = rowB.find((x) => x.slot === s);
            if (!b) {
              cells.push('<div class="hm-cell empty"></div>');
            } else {
              const mainVal = hmMetric === 'diff'
                ? (b.diff > 0 ? `+${b.diff}` : `${b.diff}`)
                : hmMetric === 'gf' ? `${b.gf} GF` : `${b.ga} GA`;
              const mainColor = hmMetric === 'diff'
                ? (b.diff > 0 ? '#6ee7b7' : b.diff < 0 ? '#fca5a5' : '#e2e8f0')
                : hmMetric === 'gf' ? '#7dd3fc' : '#fdba74';
              cells.push(`
                <div class="hm-cell" style="${cellStyle(b)}" title="${esc(b.label)} (${esc(b.clock)}): ${b.gf} GF, ${b.ga} GA (${b.diff >= 0 ? '+' : ''}${b.diff})">
                  <div class="hm-clock">${esc(b.clock)}</div>
                  <div class="hm-val" style="color:${mainColor}">${mainVal}</div>
                  <div class="hm-sub">${b.gf}–${b.ga}</div>
                </div>
              `);
            }
          }
          return `
            <div class="hm-row">
              <div class="hm-period">${pTitle}<small>${pLenLabel}</small></div>
              ${cells.join('')}
            </div>
          `;
        };
        return `
          <div class="card mb-24">
            <div class="controls-bar" style="margin-bottom:12px">
              <h3 class="card-title" style="margin:0">
                Goal-Timing Heatmap (2-Minute Scoring Flow)
                <small>${periodKey === 'playoffs' ? '2024+ Playoff Box Scores' : 'Winter 2012-13 – Present'} (${hm.games} GP • ${hm.total_gf} GF – ${hm.total_ga} GA)</small>
              </h3>
              <div class="pill-group" id="splits-hm-pills">
                <button class="pill-btn ${hmMetric === 'diff' ? 'active' : ''}" data-hm="diff">Goal Diff (+/-)</button>
                <button class="pill-btn ${hmMetric === 'gf' ? 'active' : ''}" data-hm="gf">Blue Devils GF</button>
                <button class="pill-btn ${hmMetric === 'ga' ? 'active' : ''}" data-hm="ga">Goals Against</button>
              </div>
            </div>
            <div class="hm-wrap mb-16">
              ${renderHmRow(1, 'Period 1', '10:00')}
              ${renderHmRow(2, 'Period 2', '10:00')}
              ${renderHmRow(3, 'Period 3', '12:00')}
            </div>
            <div class="chart-box short">
              <canvas id="chart-goal-heatmap"></canvas>
            </div>
          </div>
        `;
      })() : ''}

      <div class="grid grid-2 mb-24">
        <div class="card">
          <h3 class="card-title">Record by Month <small>${esc(modeLabels[mode])}</small></h3>
          <div class="chart-box short mb-16">
            <canvas id="chart-splits-month"></canvas>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Month</th><th class="num">GP</th><th class="num">Record</th><th class="num">Pts%</th><th class="num">GF/G</th><th class="num">GA/G</th><th class="num">+/-</th></tr></thead>
              <tbody>
                ${months.length ? months.map((r) => `
                  <tr>
                    <td><strong>${esc(r.label)}</strong></td>
                    <td class="num">${r.gp}</td>
                    <td class="num" style="white-space:nowrap">${fmtRec(r)}</td>
                    <td class="num"><strong style="color:${r.pts_pct >= 50 ? '#34d399' : r.pts_pct < 40 ? '#f87171' : 'var(--text)'}">${r.pts_pct.toFixed(1)}%</strong></td>
                    <td class="num">${r.gf_pg.toFixed(2)}</td>
                    <td class="num">${r.ga_pg.toFixed(2)}</td>
                    <td class="num">${fmtDiff(r.diff)}</td>
                  </tr>
                `).join('') : '<tr><td colspan="7" style="color:var(--text-dim)">No monthly data for this filter.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>

        <div class="card">
          <h3 class="card-title">Record by Margin of Victory <small>${esc(modeLabels[mode])}</small></h3>
          <div class="chart-box short mb-16">
            <canvas id="chart-splits-margin"></canvas>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Margin</th><th class="num">GP</th><th class="num">% Gms</th><th class="num">Record</th><th class="num">Pts%</th><th class="num">GF-GA</th><th class="num">+/-</th></tr></thead>
              <tbody>
                ${margins.length ? margins.map((r) => `
                  <tr>
                    <td><strong>${esc(r.label)}</strong></td>
                    <td class="num">${r.gp}</td>
                    <td class="num" style="color:var(--text-muted)">${r.share_pct.toFixed(1)}%</td>
                    <td class="num" style="white-space:nowrap">${fmtRec(r)}</td>
                    <td class="num"><strong style="color:${r.pts_pct >= 50 ? '#34d399' : r.pts_pct < 40 ? '#f87171' : 'var(--text)'}">${r.pts_pct.toFixed(1)}%</strong></td>
                    <td class="num" style="white-space:nowrap">${r.gf}-${r.ga}</td>
                    <td class="num">${fmtDiff(r.diff)}</td>
                  </tr>
                `).join('') : '<tr><td colspan="7" style="color:var(--text-dim)">No margin data for this filter.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div class="card mb-24">
        <h3 class="card-title">
          Record by Calendar Year
          <small>${esc(modeLabels[mode])} • Click column headers to sort</small>
        </h3>
        <div class="chart-box short mb-16">
          <canvas id="chart-splits-year"></canvas>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                ${yrTh('year', 'Year', false)}
                ${yrTh('gp', 'GP')}
                ${yrTh('w', 'W')}
                ${yrTh('l', 'L')}
                ${yrTh('t', 'T')}
                ${yrTh('pts_pct', 'Pts%')}
                ${yrTh('gf', 'GF')}
                ${yrTh('ga', 'GA')}
                ${yrTh('gf_pg', 'GF/G')}
                ${yrTh('ga_pg', 'GA/G')}
                ${yrTh('diff', '+/-')}
              </tr>
            </thead>
            <tbody>
              ${yearsSorted.length ? yearsSorted.map((r) => `
                <tr class="${r.year === maxYear ? 'highlight-row' : ''}">
                  <td><strong>${r.year}</strong></td>
                  <td class="num">${r.gp}</td>
                  <td class="num" style="color:#34d399;font-weight:600">${r.w}</td>
                  <td class="num" style="color:#f87171">${r.l}</td>
                  <td class="num">${r.t + (r.otl || 0)}</td>
                  <td class="num"><strong style="color:${r.pts_pct >= 50 ? '#34d399' : r.pts_pct < 40 ? '#f87171' : 'var(--text)'}">${r.pts_pct.toFixed(1)}%</strong></td>
                  <td class="num">${r.gf}</td>
                  <td class="num">${r.ga}</td>
                  <td class="num">${r.gf_pg.toFixed(2)}</td>
                  <td class="num">${r.ga_pg.toFixed(2)}</td>
                  <td class="num">${fmtDiff(r.diff)}</td>
                </tr>
              `).join('') : '<tr><td colspan="11" style="color:var(--text-dim)">No calendar year data for this filter.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card mb-24">
        <h3 class="card-title">
          Record, PIM &amp; Special Teams by Division
          <small>${esc(modeLabels[mode])}${mode === 'playoffs_all' ? ' • PIM &amp; Special Teams available for 2024+ playoff box scores' : ' • Est. Special Teams from Winter 2012-13+'}</small>
        </h3>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Division</th>
                <th class="num">Ssn</th>
                <th class="num">GP</th>
                <th class="num">Record</th>
                <th class="num">Pts%</th>
                <th class="num">GF</th>
                <th class="num">GA</th>
                <th class="num">+/-</th>
                <th class="num">PIM</th>
                <th class="num">PIM/G</th>
                <th class="num" title="Estimated Power Play (2012-13+)">PP (Est.)</th>
                <th class="num" title="Estimated Penalty Kill (2012-13+)">PK (Est.)</th>
                <th class="num" title="Estimated Shorthanded Goals (2012-13+)">SHG</th>
                <th>Span</th>
              </tr>
            </thead>
            <tbody>
              ${divisions.length ? divisions.map((r) => {
                const st = r.st;
                const ppCell = st
                  ? `<span style="color:var(--cyan);font-weight:600">${st.pp_pct.toFixed(1)}%</span> <span style="font-size:11px;color:var(--text-muted)">(${st.ppg}/${st.ppo})</span>`
                  : '<span style="color:var(--text-dim)">—</span>';
                const pkCell = st
                  ? `<span style="color:#34d399;font-weight:600">${st.pk_pct.toFixed(1)}%</span> <span style="font-size:11px;color:var(--text-muted)">(${st.kills}/${st.pko})</span>`
                  : '<span style="color:var(--text-dim)">—</span>';
                const shgCell = st
                  ? (st.shg ? `<strong style="color:#c084fc">${st.shg}</strong>` : '<span style="color:var(--text-dim)">0</span>')
                  : '<span style="color:var(--text-dim)">—</span>';
                return `
                <tr>
                  <td><strong>${esc(r.label)}</strong></td>
                  <td class="num">${r.seasons}</td>
                  <td class="num">${r.gp}</td>
                  <td class="num">${fmtRec(r)}</td>
                  <td class="num"><strong>${r.pts_pct.toFixed(1)}%</strong></td>
                  <td class="num" style="color:#34d399">${r.gf}</td>
                  <td class="num" style="color:#f87171">${r.ga}</td>
                  <td class="num">${fmtDiff(r.diff)}</td>
                  <td class="num" style="color:var(--gold)">${r.pim != null ? r.pim : '—'}</td>
                  <td class="num">${r.pim_pg != null ? r.pim_pg.toFixed(2) : '—'}</td>
                  <td class="num" style="white-space:nowrap">${ppCell}</td>
                  <td class="num" style="white-space:nowrap">${pkCell}</td>
                  <td class="num">${shgCell}</td>
                  <td style="font-size:12px;color:var(--text-muted);white-space:nowrap">${r.first_season === r.last_season ? r.first_season.slice(0, 4) : `${r.first_season.slice(0, 4)}–${r.last_season.slice(0, 4)}`}</td>
                </tr>
              `;
              }).join('') : '<tr><td colspan="14" style="color:var(--text-dim)">No division data for this filter.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card">
        <div class="controls-bar" style="margin-bottom:10px">
          <h3 class="card-title" style="margin:0">
            Record &amp; PIM by Referee
            <small>${periodKey === 'playoffs' ? '2024+ Playoff Box Scores' : 'Box-Score Era (2010–2026-27)'} • Click any ref for game log</small>
          </h3>
          <div class="pill-group" id="splits-ref-mingp">
            ${[1, 3, 5, 10].map((n) => `<button class="pill-btn ${state.refMinGp === n ? 'active' : ''}" data-mingp="${n}">${n === 1 ? 'All Refs' : `${n}+ GP`}</button>`).join('')}
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                ${refTh('ref', 'Referee', false)}
                ${refTh('gp', 'GP')}
                <th class="num">Record</th>
                ${refTh('pts_pct', 'Pts%')}
                ${refTh('gf', 'GF')}
                ${refTh('ga', 'GA')}
                ${refTh('diff', '+/-')}
                ${refTh('bd_pim', 'BD PIM')}
                ${refTh('bd_pim_pg', 'BD PIM/G')}
                ${refTh('opp_pim', 'Opp PIM')}
                ${refTh('pim_diff', 'PIM Diff')}
                <th>Span</th>
              </tr>
            </thead>
            <tbody>
              ${refRows.length ? refRows.map((r) => `
                <tr class="clickable" data-open-ref="${esc(r.ref)}">
                  <td><button class="link-btn" data-open-ref="${esc(r.ref)}">${esc(r.label)}</button></td>
                  <td class="num"><strong>${r.gp}</strong></td>
                  <td class="num">${fmtRec(r)}</td>
                  <td class="num"><strong>${r.pts_pct.toFixed(1)}%</strong></td>
                  <td class="num" style="color:#34d399">${r.gf}</td>
                  <td class="num" style="color:#f87171">${r.ga}</td>
                  <td class="num">${fmtDiff(r.diff)}</td>
                  <td class="num" style="color:var(--gold)">${r.bd_pim}</td>
                  <td class="num">${r.bd_pim_pg.toFixed(2)}</td>
                  <td class="num">${r.opp_pim}</td>
                  <td class="num" title="Opp PIM minus BD PIM (positive = opponents penalized more)">${fmtDiff(r.pim_diff)}</td>
                  <td style="font-size:12px;color:var(--text-muted);white-space:nowrap">${r.first_season === r.last_season ? r.first_season.slice(0, 4) : `${r.first_season.slice(0, 4)}–${r.last_season.slice(0, 4)}`}</td>
                </tr>
              `).join('') : '<tr><td colspan="12" style="color:var(--text-dim)">No referees match this filter.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;

    el.querySelectorAll('#splits-mode-pills .pill-btn').forEach((b) => {
      b.addEventListener('click', () => {
        state.splitsMode = b.dataset.mode;
        renderSplits();
      });
    });

    el.querySelectorAll('#splits-time-pills .pill-btn').forEach((b) => {
      b.addEventListener('click', () => {
        state.splitsTimeView = b.dataset.tv;
        renderSplits();
      });
    });
    el.querySelectorAll('#splits-hm-pills .pill-btn').forEach((b) => {
      b.addEventListener('click', () => {
        state.heatmapMetric = b.dataset.hm;
        renderSplits();
      });
    });

    el.querySelectorAll('#splits-ref-mingp .pill-btn').forEach((b) => {
      b.addEventListener('click', () => {
        state.refMinGp = Number(b.dataset.mingp);
        renderSplits();
      });
    });

    el.querySelectorAll('[data-yr-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const col = th.dataset.yrSort;
        state.yearSort = state.yearSort.col === col
          ? { col, dir: state.yearSort.dir === 'desc' ? 'asc' : 'desc' }
          : { col, dir: 'desc' };
        renderSplits();
      });
    });

    el.querySelectorAll('[data-ref-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const col = th.dataset.refSort;
        state.refSort = state.refSort.col === col
          ? { col, dir: state.refSort.dir === 'desc' ? 'asc' : 'desc' }
          : { col, dir: col === 'ref' ? 'asc' : 'desc' };
        renderSplits();
      });
    });

    makeChart('gametime_pct', 'chart-gametime-pct', {
      type: 'bar',
      data: {
        labels: timeRows.map((r) => r.label.replace(':00–', '–').replace(':59 PM', ' PM')),
        datasets: [
          {
            label: 'Points %',
            data: timeRows.map((r) => r.pts_pct),
            backgroundColor: timeRows.map((r) => r.pts_pct >= 50 ? '#10b981' : '#3b82f6'),
            borderRadius: 4,
          },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              afterLabel: (ctx) => {
                const r = timeRows[ctx.dataIndex];
                return `${fmtRec(r)} (${r.gp} GP) • GF/G ${r.gf_pg} / GA/G ${r.ga_pg}`;
              },
            },
          },
        },
        scales: {
          x: { ticks: { color: chartDefaults.tickColor }, grid: { color: 'transparent' } },
          y: { min: 0, max: 100, ticks: { color: chartDefaults.tickColor, callback: (v) => v + '%' }, grid: { color: chartDefaults.gridColor } },
        },
      },
    });

    makeChart('home_away', 'chart-home-away', {
      type: 'bar',
      data: {
        labels: ['Home', 'Away'],
        datasets: [
          { label: 'Wins', data: [ha.home.w, ha.away.w], backgroundColor: '#10b981', borderRadius: 4 },
          { label: 'Ties/OTL', data: [ha.home.t + ha.home.otl, ha.away.t + ha.away.otl], backgroundColor: '#94a3b8', borderRadius: 4 },
          { label: 'Losses', data: [ha.home.l, ha.away.l], backgroundColor: '#ef4444', borderRadius: 4 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { labels: { color: '#cbd5e1' } } },
        scales: {
          x: { ticks: { color: chartDefaults.tickColor }, grid: { color: 'transparent' } },
          y: { beginAtZero: true, ticks: { color: chartDefaults.tickColor }, grid: { color: chartDefaults.gridColor } },
        },
      },
    });

    makeChart('rink_pct', 'chart-rink-pct', {
      type: 'bar',
      data: {
        labels: rinks.map((r) => r.label),
        datasets: [
          { label: 'Points %', data: rinks.map((r) => r.pts_pct), backgroundColor: rinks.map((r) => r.pts_pct >= 50 ? '#10b981' : '#3b82f6'), borderRadius: 4 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { display: false } },
        scales: {
          x: { ticks: { color: chartDefaults.tickColor }, grid: { color: 'transparent' } },
          y: { min: 0, max: 100, ticks: { color: chartDefaults.tickColor, callback: (v) => v + '%' }, grid: { color: chartDefaults.gridColor } },
        },
      },
    });

    if (yearsChron.length) {
      makeChart('splits_year', 'chart-splits-year', {
        type: 'bar',
        data: {
          labels: yearsChron.map((r) => String(r.year)),
          datasets: [
            {
              label: 'Points %',
              data: yearsChron.map((r) => r.pts_pct),
              backgroundColor: yearsChron.map((r) => r.pts_pct >= 50 ? '#10b981' : r.pts_pct < 40 ? '#ef4444' : '#38bdf8'),
              borderRadius: 4,
            },
          ],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                afterLabel: (ctx) => {
                  const r = yearsChron[ctx.dataIndex];
                  return `${fmtRec(r)} (${r.gp} GP) • ${r.gf}-${r.ga} (${r.diff >= 0 ? '+' : ''}${r.diff}) • GF/G ${r.gf_pg.toFixed(2)} / GA/G ${r.ga_pg.toFixed(2)}`;
                },
              },
            },
          },
          scales: {
            x: { ticks: { color: chartDefaults.tickColor }, grid: { color: 'transparent' } },
            y: { min: 0, max: 100, ticks: { color: chartDefaults.tickColor, callback: (v) => v + '%' }, grid: { color: chartDefaults.gridColor } },
          },
        },
      });
    } else {
      destroyChart('splits_year');
    }

    if (months.length) {
      makeChart('splits_month', 'chart-splits-month', {
        type: 'bar',
        data: {
          labels: months.map((r) => r.short),
          datasets: [
            {
              label: 'Points %',
              data: months.map((r) => r.pts_pct),
              backgroundColor: months.map((r) => r.pts_pct >= 50 ? '#10b981' : r.pts_pct < 40 ? '#ef4444' : '#38bdf8'),
              borderRadius: 4,
            },
          ],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                afterLabel: (ctx) => {
                  const r = months[ctx.dataIndex];
                  return `${fmtRec(r)} (${r.gp} GP) • GF/G ${r.gf_pg.toFixed(2)} / GA/G ${r.ga_pg.toFixed(2)}`;
                },
              },
            },
          },
          scales: {
            x: { ticks: { color: chartDefaults.tickColor }, grid: { color: 'transparent' } },
            y: { min: 0, max: 100, ticks: { color: chartDefaults.tickColor, callback: (v) => v + '%' }, grid: { color: chartDefaults.gridColor } },
          },
        },
      });
    } else {
      destroyChart('splits_month');
    }

    const decidedMargins = margins.filter((r) => r.short !== 'Tie');
    if (decidedMargins.length) {
      makeChart('splits_margin', 'chart-splits-margin', {
        type: 'bar',
        data: {
          labels: decidedMargins.map((r) => r.short),
          datasets: [
            { label: 'Wins', data: decidedMargins.map((r) => r.w), backgroundColor: '#10b981', borderRadius: 4 },
            { label: 'Losses / OTL', data: decidedMargins.map((r) => r.l + (r.otl || 0)), backgroundColor: '#ef4444', borderRadius: 4 },
          ],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: '#cbd5e1' } },
            tooltip: {
              callbacks: {
                afterBody: (items) => {
                  const r = decidedMargins[items[0].dataIndex];
                  return `Record: ${fmtRec(r)} (${r.pts_pct.toFixed(1)}%) • ${r.share_pct.toFixed(1)}% of games`;
                },
              },
            },
          },
          scales: {
            x: { ticks: { color: chartDefaults.tickColor }, grid: { color: 'transparent' } },
            y: { beginAtZero: true, ticks: { color: chartDefaults.tickColor }, grid: { color: chartDefaults.gridColor } },
          },
        },
      });
    } else {
      destroyChart('splits_margin');
    }

    if (hm && hm.buckets && hm.buckets.length) {
      makeChart('splits_heatmap', 'chart-goal-heatmap', {
        type: 'bar',
        data: {
          labels: hm.buckets.map((b) => b.label),
          datasets: [
            { label: 'Blue Devils GF', data: hm.buckets.map((b) => b.gf), backgroundColor: 'rgba(16, 185, 129, 0.82)', borderRadius: 3 },
            { label: 'Opponent GA', data: hm.buckets.map((b) => b.ga), backgroundColor: 'rgba(239, 68, 68, 0.72)', borderRadius: 3 },
          ],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { labels: { color: '#cbd5e1' } },
            tooltip: {
              callbacks: {
                title: (items) => {
                  const b = hm.buckets[items[0].dataIndex];
                  return `${b.label} (Clock ${b.clock})`;
                },
                afterBody: (items) => {
                  const b = hm.buckets[items[0].dataIndex];
                  return `Goal Diff: ${b.diff > 0 ? '+' : ''}${b.diff}`;
                },
              },
            },
          },
          scales: {
            x: { ticks: { color: chartDefaults.tickColor }, grid: { color: 'transparent' } },
            y: { beginAtZero: true, ticks: { color: chartDefaults.tickColor }, grid: { color: chartDefaults.gridColor } },
          },
        },
      });
    } else {
      destroyChart('splits_heatmap');
    }
    applyStickyColumns(el);
  }


  // =========================================================================
  // MODALS: BOX SCORE & PLAYER PROFILES
  // =========================================================================
  function openModal(titleHtml, bodyHtml) {
    document.getElementById('modal-title-wrap').innerHTML = titleHtml;
    const body = document.getElementById('modal-body');
    body.innerHTML = bodyHtml;
    applyStickyColumns(body);
    document.getElementById('modal-backdrop').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    destroyChart('player_modal');
    destroyChart('pm_goalie_hist');
    document.getElementById('modal-backdrop').classList.add('hidden');
    document.body.style.overflow = '';
  }

  async function openBoxScoreModal(seasonId, gameId, gameType) {
    openModal(
      `<h3 class="modal-title">Loading Box Score...</h3>`,
      `<div class="loading-box"><div class="spinner"></div></div>`
    );
    const data = await loadSeason(seasonId);
    const list = gameType === 'playoff' ? (data.playoff_game_logs || []) : (data.game_logs || []);
    const g = list.find((x) => String(x.game_id) === String(gameId))
      || (data.game_logs || []).find((x) => String(x.game_id) === String(gameId))
      || (data.playoff_game_logs || []).find((x) => String(x.game_id) === String(gameId));

    if (!g) {
      openModal(`<h3 class="modal-title">Box Score Unavailable</h3>`, `<p>No detailed game sheet found for game #${esc(gameId)}.</p>`);
      return;
    }

    const isPo = g.game_type === 'playoff' || gameType === 'playoff';
    const homeIsBd = g.is_blue_devils_home;

    const allGoals = [
      ...(g.home_scoring || []).map((x) => ({ ...x, team: g.home_team, isBd: homeIsBd })),
      ...(g.away_scoring || []).map((x) => ({ ...x, team: g.away_team, isBd: !homeIsBd })),
    ].sort((a, b) => String(a.period).localeCompare(String(b.period)) || String(b.time_remaining).localeCompare(String(a.time_remaining)));

    const allPens = [
      ...(g.home_penalties || []).map((x) => ({ ...x, team: g.home_team, isBd: homeIsBd })),
      ...(g.away_penalties || []).map((x) => ({ ...x, team: g.away_team, isBd: !homeIsBd })),
    ].sort((a, b) => String(a.period).localeCompare(String(b.period)) || String(b.time_remaining).localeCompare(String(a.time_remaining)));

    const renderRosterTable = (roster, isBd) => `
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>#</th><th>Player</th><th class="num">G</th><th class="num">A</th><th class="num">Pts</th><th class="num">PIM</th></tr></thead>
          <tbody>
            ${(roster || []).map((p) => `
              <tr>
                <td style="color:var(--text-muted)">${esc(p.jersey)}</td>
                <td>${isBd
                  ? `<button class="link-btn" data-open-player="${esc(p.player_name)}">${esc(p.player_name)}</button>`
                  : `<button class="link-btn" data-open-opp="${esc(p.player_name)}">${esc(p.player_name)}</button>`}</td>
                <td class="num">${p.g}</td>
                <td class="num">${p.a}</td>
                <td class="num"><strong>${p.pts}</strong></td>
                <td class="num">${p.pim}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;

    const fmtRefLinks = (r1, r2) => {
      const clean = (v) => {
        const s = (v || '').trim();
        if (!s || s === '-') return null;
        return /^\d+$/.test(s) ? String(parseInt(s, 10)) : s;
      };
      const refs = [...new Set([clean(r1), clean(r2)].filter(Boolean))];
      if (!refs.length) return '';
      return ` • Refs: ${refs.map((rf) => `<button class="link-btn" data-open-ref="${esc(rf)}">#${esc(rf)}</button>`).join(', ')}`;
    };
    const sbRefHtml = fmtRefLinks(g.ref1, g.ref2);

    openModal(
      `
        <h3 class="modal-title">${esc(g.home_team)} vs ${esc(g.away_team)} ${isPo ? `<span class="badge badge-gold">PLAYOFFS</span>` : ''}</h3>
        <p class="modal-sub">${esc(seasonLabel(seasonId))} ${g.bracket_or_stage ? `• ${esc(g.bracket_or_stage)}` : ''} • ${esc(g.date_raw || g.date_iso)} ${esc(g.time_raw)} • ${esc(g.rink)}</p>
      `,
      `
        <div class="scoreboard">
          <div class="sb-team">
            <span class="sb-side">Home</span>
            <span class="sb-name ${homeIsBd ? 'bd' : ''}">${esc(g.home_team)}</span>
            <span class="sb-goalie">Goalie: ${esc(g.home_goalie || '—')}</span>
          </div>
          <div>
            <div class="sb-score">${g.home_score} – ${g.away_score}</div>
            <div class="sb-meta">${esc(g.status || 'Final')}${g.is_ot ? ' (OT)' : ''}${sbRefHtml}</div>
          </div>
          <div class="sb-team away">
            <span class="sb-side">Away</span>
            <span class="sb-name ${!homeIsBd ? 'bd' : ''}">${esc(g.away_team)}</span>
            <span class="sb-goalie">Goalie: ${esc(g.away_goalie || '—')}</span>
          </div>
        </div>

        ${g.st ? `
          <div class="st-strip">
            <span class="st-strip-title">Est. Special Teams</span>
            <span class="st-strip-item">Blue Devils PP: <strong style="color:var(--cyan)">${g.st.bd_ppg}/${g.st.bd_ppo}</strong></span>
            <span class="st-strip-item">Opponent PP: <strong>${g.st.opp_ppg}/${g.st.opp_ppo}</strong></span>
            ${(g.st.bd_shg || g.st.opp_shg) ? `<span class="st-strip-item">SHG: <strong style="color:#c084fc">BD ${g.st.bd_shg}</strong> / Opp ${g.st.opp_shg}</span>` : ''}
          </div>
        ` : ''}

        <div class="grid grid-2 mb-16">
          <div>
            <h4 style="margin:0 0 8px;color:var(--cyan)">Scoring Summary (${allGoals.length})</h4>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Per</th><th>Time</th><th>Team</th><th>Goal (Assists)</th></tr></thead>
                <tbody>
                  ${allGoals.length ? allGoals.map((gl) => {
                    const scorer = gl.scorer_name || `#${gl.scorer_jersey}`;
                    const assists = [gl.assist1_name || (gl.assist1_jersey ? `#${gl.assist1_jersey}` : ''), gl.assist2_name || (gl.assist2_jersey ? `#${gl.assist2_jersey}` : '')].filter(Boolean);
                    const noAstLabel = seasonId < '201209' ? '(assists not logged pre-2012-13)' : '(unassisted)';
                    const stBadge = gl.strength === 'PP'
                      ? ` <span class="badge badge-cyan" title="Estimated Power Play (${esc(gl.manpower || 'PP')})">PP</span>`
                      : gl.strength === 'SH'
                        ? ` <span class="badge badge-purple" title="Estimated Shorthanded (${esc(gl.manpower || 'SH')})">SH</span>`
                        : '';
                    return `<tr class="${gl.isBd ? 'highlight-row' : ''}">
                      <td>${gl.period ? `P${esc(gl.period)}` : '—'}</td>
                      <td style="white-space:nowrap">${esc(gl.time_remaining || '—')}</td>
                      <td style="font-size:12px">${esc(gl.team)}</td>
                      <td><strong>${esc(scorer)}</strong>${stBadge}${gl.is_gwg ? ' <span class="badge badge-gold">GWG</span>' : ''}${assists.length ? ` <span style="color:var(--text-muted)">(${esc(assists.join(', '))})</span>` : ` <span style="color:var(--text-dim)">${noAstLabel}</span>`}</td>
                    </tr>`;
                  }).join('') : '<tr><td colspan="4" style="color:var(--text-dim)">No goals recorded</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <h4 style="margin:0 0 8px;color:var(--gold)">Penalties (${allPens.length})</h4>
            <div class="table-wrap">
              <table class="data-table">
                <thead><tr><th>Per</th><th>Time</th><th>Team</th><th>Player</th><th class="num">PIM</th><th>Infraction</th></tr></thead>
                <tbody>
                  ${allPens.length ? allPens.map((pn) => `
                    <tr class="${pn.isBd ? 'highlight-row' : ''}">
                      <td>P${esc(pn.period)}</td>
                      <td style="white-space:nowrap">${esc(pn.time_remaining)}</td>
                      <td style="font-size:12px">${esc(pn.team)}</td>
                      <td>${esc(pn.player_name || `#${pn.player_jersey}`)}</td>
                      <td class="num">${pn.pim}</td>
                      <td style="font-size:12px">${esc(pn.infraction)}</td>
                    </tr>
                  `).join('') : '<tr><td colspan="6" style="color:var(--text-dim)">No penalties called</td></tr>'}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div class="grid grid-2">
          <div>
            <h4 style="margin:0 0 8px">${esc(g.home_team)} Roster</h4>
            ${renderRosterTable(g.home_roster, homeIsBd)}
          </div>
          <div>
            <h4 style="margin:0 0 8px">${esc(g.away_team)} Roster</h4>
            ${renderRosterTable(g.away_roster, !homeIsBd)}
          </div>
        </div>
      `
    );
  }

  async function openPlayerModal(playerName, opts = {}) {
    openModal(
      `<h3 class="modal-title">${esc(playerName)}</h3><p class="modal-sub">Loading career profile...</p>`,
      `<div class="loading-box"><div class="spinner"></div></div>`
    );
    const details = await loadPlayersDetail();
    const pDetail = details.blue_devils[playerName];
    const pCareer = state.core.skaters_career.find((x) => x.player_name === playerName);
    const gCareer = state.core.goalies_career.find((x) => x.player_name === playerName);
    const gHistAll = state.core.goalie_histograms && state.core.goalie_histograms[playerName];
    let pmGoalieHistMode = (gHistAll && gHistAll.regular && gHistAll.regular.total_gp > 0) ? 'regular' : 'all';

    if (!pDetail && !pCareer && !gCareer) {
      openModal(`<h3 class="modal-title">${esc(playerName)}</h3>`, `<p>No detailed stats found.</p>`);
      return;
    }

    const seasons = ((pDetail && pDetail.seasons) || []).map((s) => ({
      ...s,
      term: String(s.season_id).endsWith('05') ? 'summer' : 'winter',
      ppg: s.gp ? +(s.pts / s.gp).toFixed(2) : 0,
    }));
    const linemates = (pDetail && pDetail.linemates) || [];
    const vsOpps = (pDetail && pDetail.vs_opponents) || [];
    const pImpact = (pDetail && pDetail.impact) || null;
    const games = (pDetail && pDetail.games) || [];
    const goals = (pDetail && pDetail.goals) || [];
    const penalties = (pDetail && pDetail.penalties) || [];

    const winterSeasons = seasons.filter((s) => s.term === 'winter');
    const summerSeasons = seasons.filter((s) => s.term === 'summer');

    const sumSeasons = (arr) => {
      const gp = arr.reduce((a, s) => a + (s.gp || 0), 0);
      const g = arr.reduce((a, s) => a + (s.g || 0), 0);
      const ast = arr.reduce((a, s) => a + (s.a || 0), 0);
      const pts = arr.reduce((a, s) => a + (s.pts || 0), 0);
      const pim = arr.reduce((a, s) => a + (s.pim || 0), 0);
      return { n: arr.length, gp, g, a: ast, pts, pim, ppg: gp ? +(pts / gp).toFixed(2) : 0 };
    };
    const wSum = sumSeasons(winterSeasons);
    const sSum = sumSeasons(summerSeasons);

    // Local modal state for sorting & term filtering
    const gwgGoals = goals.filter((g) => g.gwg);
    const ppgGoals = goals.filter((g) => g.st === 'PP');
    const shgGoals = goals.filter((g) => g.st === 'SH');
    const p3Goals = goals.filter((g) => g.sid >= '201209' && g.per === '3');
    const last2Goals = goals.filter((g) => g.l2);
    const gtgGoals = goals.filter((g) => g.gtg);
    const firstGoals = goals.filter((g) => g.fg);
    let pmTerm = 'all'; // 'all' | 'winter' | 'summer'
    let pmSeasonSort = { col: 'season_id', dir: 'desc' };
    let pmOppShowAll = false;
    let pmOppSort = { col: 'pts', dir: 'desc' };
    let pmLogView = opts.view || 'games'; // 'games' | 'goals' | 'gwg' | 'ppg' | 'shg' | 'p3' | 'last2' | 'gtg' | 'first' | 'penalties'
    let pmLogFilter = opts.filter || 'all'; // 'all' | 'R' | 'P'
    let pmSeasonFilter = opts.seasonId || null; // optional season filter (e.g. from Single-Season GWG)
    let pmLogSort = { col: 'd', dir: 'desc' };
    let pmGoalSort = { col: 'n', dir: 'desc' };
    let pmPenSort = { col: 'd', dir: 'desc' };

    const updateSeasonChart = (filteredSeasons) => {
      const chartWrap = document.getElementById('pm-chart-wrap');
      if (!chartWrap) return;
      if (filteredSeasons.length < 2) {
        destroyChart('player_modal');
        chartWrap.classList.add('hidden');
        return;
      }
      chartWrap.classList.remove('hidden');
      const chrono = [...filteredSeasons].sort((a, b) => a.season_id.localeCompare(b.season_id));
      makeChart('player_modal', 'chart-player-modal', {
        type: 'bar',
        data: {
          labels: chrono.map((s) => s.season_label.replace('Summer ', 'S').replace('Winter ', 'W')),
          datasets: [
            { label: 'Goals', data: chrono.map((s) => s.g), backgroundColor: '#38bdf8', borderRadius: 3 },
            { label: 'Assists', data: chrono.map((s) => s.a), backgroundColor: '#2563eb', borderRadius: 3 },
          ],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { labels: { color: '#cbd5e1' } } },
          scales: {
            x: { stacked: true, ticks: { color: chartDefaults.tickColor }, grid: { color: 'transparent' } },
            y: { stacked: true, ticks: { color: chartDefaults.tickColor }, grid: { color: chartDefaults.gridColor } },
          },
        },
      });
    };

    const renderSeasonSection = () => {
      const wrap = document.getElementById('pm-season-table-wrap');
      if (!wrap) return;
      const filtered = pmTerm === 'all' ? seasons : seasons.filter((s) => s.term === pmTerm);
      const dir = pmSeasonSort.dir === 'asc' ? 1 : -1;
      const col = pmSeasonSort.col;
      const sorted = [...filtered].sort((a, b) => {
        const va = a[col] ?? '';
        const vb = b[col] ?? '';
        if (typeof va === 'string') return va.localeCompare(String(vb)) * dir;
        return (va - vb) * dir;
      });
      const tot = sumSeasons(sorted);

      const th = (key, label, isNum = true) => {
        const cls = [isNum ? 'num' : '', 'sortable', pmSeasonSort.col === key ? `sort-${pmSeasonSort.dir}` : ''].join(' ');
        return `<th class="${cls}" data-pms-sort="${key}">${label}</th>`;
      };

      wrap.innerHTML = `
        <table class="data-table">
          <thead>
            <tr>
              ${th('season_id', 'Season', false)}
              ${th('division_name', 'Division', false)}
              <th>#</th>
              ${th('gp', 'GP')}
              ${th('g', 'G')}
              ${th('a', 'A')}
              ${th('pts', 'Pts')}
              ${th('ppg', 'PPG')}
              ${th('pim', 'PIM')}
            </tr>
          </thead>
          <tbody>
            ${sorted.length ? sorted.map((s) => `
              <tr class="clickable" data-open-season="${s.season_id}">
                <td><button class="link-btn" data-open-season="${s.season_id}">${esc(shortSeason(s.season_label))}</button></td>
                <td style="font-size:12px;color:var(--text-muted)">${esc(s.division_name)}</td>
                <td>${esc(s.jersey)}</td>
                <td class="num">${s.gp}</td>
                <td class="num">${s.g}</td>
                <td class="num">${s.a}</td>
                <td class="num"><strong>${s.pts}</strong></td>
                <td class="num">${s.ppg.toFixed(2)}</td>
                <td class="num">${s.pim}</td>
              </tr>
            `).join('') : `<tr><td colspan="9" style="color:var(--text-dim)">No ${pmTerm} seasons played.</td></tr>`}
            ${sorted.length > 1 ? `
              <tr class="highlight-row">
                <td colspan="3"><strong>${pmTerm === 'all' ? 'Overall' : pmTerm === 'winter' ? 'Winter' : 'Summer'} Total (${tot.n} seasons)</strong></td>
                <td class="num"><strong>${tot.gp}</strong></td>
                <td class="num"><strong>${tot.g}</strong></td>
                <td class="num"><strong>${tot.a}</strong></td>
                <td class="num"><strong>${tot.pts}</strong></td>
                <td class="num"><strong>${tot.ppg.toFixed(2)}</strong></td>
                <td class="num"><strong>${tot.pim}</strong></td>
              </tr>
            ` : ''}
          </tbody>
        </table>
      `;

      wrap.querySelectorAll('[data-pms-sort]').forEach((h) => {
        h.addEventListener('click', () => {
          const k = h.dataset.pmsSort;
          pmSeasonSort = pmSeasonSort.col === k
            ? { col: k, dir: pmSeasonSort.dir === 'desc' ? 'asc' : 'desc' }
            : { col: k, dir: k === 'division_name' ? 'asc' : 'desc' };
          renderSeasonSection();
        });
      });

      updateSeasonChart(filtered);
      applyStickyColumns(wrap);
    };

    const renderLogSection = () => {
      const wrap = document.getElementById('pm-log-table-wrap');
      const summaryEl = document.getElementById('pm-goal-summary');
      if (!wrap) return;

      const goalViews = ['goals', 'gwg', 'ppg', 'shg', 'p3', 'last2', 'gtg', 'first'];
      if (goalViews.includes(pmLogView)) {
        const viewMap = {
          goals, gwg: gwgGoals, ppg: ppgGoals, shg: shgGoals,
          p3: p3Goals, last2: last2Goals, gtg: gtgGoals, first: firstGoals,
        };
        const baseGoals = viewMap[pmLogView] || goals;
        let filtered = pmLogFilter === 'all' ? baseGoals : baseGoals.filter((g) => g.gt === pmLogFilter);
        if (pmSeasonFilter) filtered = filtered.filter((g) => g.sid === pmSeasonFilter);
        const dir = pmGoalSort.dir === 'asc' ? 1 : -1;
        const col = pmGoalSort.col;
        const sorted = [...filtered].sort((a, b) => {
          const va = a[col] ?? '';
          const vb = b[col] ?? '';
          if (typeof va === 'string') return va.localeCompare(String(vb)) * dir;
          return (va - vb) * dir;
        });

        if (summaryEl) {
          const p1 = filtered.filter((g) => g.per === '1').length;
          const p2 = filtered.filter((g) => g.per === '2').length;
          const p3 = filtered.filter((g) => g.per === '3').length;
          const ot = filtered.filter((g) => g.per && !['1', '2', '3'].includes(g.per)).length;
          const gwgCnt = filtered.filter((g) => g.gwg).length;
          const ppgCnt = filtered.filter((g) => g.st === 'PP').length;
          const shgCnt = filtered.filter((g) => g.st === 'SH').length;
          const gtgCnt = filtered.filter((g) => g.gtg).length;
          const l2Cnt = filtered.filter((g) => g.l2).length;
          const pre12 = filtered.filter((g) => g.sid < '201209').length;
          const unast = filtered.filter((g) => g.sid >= '201209' && !g.a1 && !g.a2).length;
          const badgeByView = {
            gwg: `<span class="badge badge-gold">GWG: ${filtered.length}</span>`,
            ppg: `<span class="badge badge-cyan">PPG (Est.): ${filtered.length}</span>`,
            shg: `<span class="badge badge-purple">SHG (Est.): ${filtered.length}</span>`,
            p3: `<span class="badge badge-cyan">3rd Period Goals: ${filtered.length}</span>`,
            last2: `<span class="badge badge-l">Final 2 Min Goals: ${filtered.length}</span>`,
            gtg: `<span class="badge badge-purple">Game-Tying Goals: ${filtered.length}</span>`,
            first: `<span class="badge badge-w">Opening Goals (1st): ${filtered.length}</span>`,
          };
          const primaryBadge = badgeByView[pmLogView] || `<span class="badge badge-blue">Total: ${filtered.length} G</span>`;
          summaryEl.classList.remove('hidden');
          summaryEl.innerHTML = `
            ${primaryBadge}
            ${pmLogView === 'goals' && gwgCnt ? `<span class="badge badge-gold">GWG: ${gwgCnt}</span>` : ''}
            ${pmLogView === 'goals' && ppgCnt ? `<span class="badge badge-cyan">PPG: ${ppgCnt}</span>` : ''}
            ${pmLogView === 'goals' && shgCnt ? `<span class="badge badge-purple">SHG: ${shgCnt}</span>` : ''}
            ${pmLogView === 'goals' && gtgCnt ? `<span class="badge badge-purple">GTG: ${gtgCnt}</span>` : ''}
            ${pmLogView === 'goals' && l2Cnt ? `<span class="badge badge-l">Last 2m: ${l2Cnt}</span>` : ''}
            <span class="badge badge-muted">P1: ${p1}</span>
            <span class="badge badge-muted">P2: ${p2}</span>
            <span class="badge badge-muted">P3: ${p3}</span>
            ${ot ? `<span class="badge badge-gold">OT: ${ot}</span>` : ''}
            <span class="badge badge-muted">Unassisted (2012-13+): ${unast}</span>
            ${pre12 ? `<span class="badge badge-muted">Pre-2012-13 (no per/ast): ${pre12}</span>` : ''}
            ${pmSeasonFilter ? `<button class="badge badge-blue" id="pm-clear-season" style="cursor:pointer">Season: ${esc(seasonLabel(pmSeasonFilter))} ×</button>` : ''}
          `;
          const clrBtn = document.getElementById('pm-clear-season');
          if (clrBtn) {
            clrBtn.addEventListener('click', () => {
              pmSeasonFilter = null;
              renderLogSection();
            });
          }
        }

        const th = (key, label, isNum = true) => {
          const cls = [isNum ? 'num' : '', 'sortable', pmGoalSort.col === key ? `sort-${pmGoalSort.dir}` : ''].join(' ');
          return `<th class="${cls}" data-pmg-sort="${key}">${label}</th>`;
        };

        const fmtAssist = (name) => {
          if (!name) return '';
          if (name.startsWith('#')) return esc(name);
          return `<button class="link-btn" data-open-player="${esc(name)}">${esc(name)}</button>`;
        };

        wrap.innerHTML = `
          <table class="data-table">
            <thead>
              <tr>
                ${th('n', '#')}
                ${th('d', 'Date', false)}
                <th>Type</th>
                ${th('opp', 'Opponent', false)}
                ${th('per', 'Per', false)}
                <th>Time</th>
                <th>Assists</th>
                <th class="num">Score</th>
              </tr>
            </thead>
            <tbody>
              ${sorted.length ? sorted.map((g) => {
                const assists = [fmtAssist(g.a1), fmtAssist(g.a2)].filter(Boolean);
                return `
                  <tr class="clickable" data-open-game="${g.sid}:${g.gid}:${g.gt === 'P' ? 'playoff' : 'regular'}">
                    <td class="num" style="color:var(--cyan);white-space:nowrap"><strong>#${g.n}</strong>${g.st === 'PP' ? ' <span class="badge badge-cyan">PP</span>' : g.st === 'SH' ? ' <span class="badge badge-purple">SH</span>' : ''}${g.gwg ? ' <span class="badge badge-gold">GWG</span>' : ''}${g.gtg ? ' <span class="badge badge-purple">GTG</span>' : ''}${g.l2 ? ' <span class="badge badge-l">≤2m</span>' : ''}</td>
                    <td style="white-space:nowrap">${esc(g.d)}</td>
                    <td>${g.gt === 'P' ? '<span class="badge badge-gold">PO</span>' : '<span class="badge badge-muted">Reg</span>'}</td>
                    <td><button class="link-btn" data-open-opp-team="${esc(g.opp)}">${esc(g.opp)}</button></td>
                    <td>${g.per ? `P${esc(g.per)}` : '—'}</td>
                    <td style="white-space:nowrap;color:var(--text-muted)">${esc(g.tm || '—')}</td>
                    <td style="font-size:12px">${assists.length ? assists.join(', ') : (g.sid < '201209' ? '<span style="color:var(--text-dim)">Not logged (pre-2012-13)</span>' : '<span style="color:var(--text-dim)">Unassisted</span>')}</td>
                    <td class="num" style="white-space:nowrap">${esc(g.sc)} ${resultBadge(g.res)}</td>
                  </tr>
                `;
              }).join('') : '<tr><td colspan="8" style="color:var(--text-dim)">No goals in this category.</td></tr>'}
            </tbody>
          </table>
        `;

        wrap.querySelectorAll('[data-pmg-sort]').forEach((h) => {
          h.addEventListener('click', () => {
            const k = h.dataset.pmgSort;
            pmGoalSort = pmGoalSort.col === k
              ? { col: k, dir: pmGoalSort.dir === 'desc' ? 'asc' : 'desc' }
              : { col: k, dir: k === 'opp' || k === 'per' ? 'asc' : 'desc' };
            renderLogSection();
          });
        });
        applyStickyColumns(wrap);
        return;
      }

      if (pmLogView === 'penalties') {
        const filtered = pmLogFilter === 'all' ? penalties : penalties.filter((p) => p.gt === pmLogFilter);
        const dir = pmPenSort.dir === 'asc' ? 1 : -1;
        const col = pmPenSort.col;
        const sorted = [...filtered].sort((a, b) => {
          const va = a[col] ?? '';
          const vb = b[col] ?? '';
          if (typeof va === 'string') return va.localeCompare(String(vb)) * dir;
          return (va - vb) * dir;
        });

        if (summaryEl) {
          const totPim = filtered.reduce((acc, x) => acc + (x.pim || 0), 0);
          const counts = {};
          filtered.forEach((x) => { counts[x.inf] = (counts[x.inf] || 0) + 1; });
          const topInfs = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
          summaryEl.classList.remove('hidden');
          summaryEl.innerHTML = `
            <span class="badge badge-gold">Total: ${filtered.length} calls (${totPim} PIM)</span>
            ${topInfs.map(([k, v]) => `<span class="badge badge-muted">${esc(k)}: ${v}</span>`).join('')}
          `;
        }

        const th = (key, label, isNum = true) => {
          const cls = [isNum ? 'num' : '', 'sortable', pmPenSort.col === key ? `sort-${pmPenSort.dir}` : ''].join(' ');
          return `<th class="${cls}" data-pmp-sort="${key}">${label}</th>`;
        };

        wrap.innerHTML = `
          <table class="data-table">
            <thead>
              <tr>
                ${th('d', 'Date', false)}
                <th>Type</th>
                ${th('opp', 'Opponent', false)}
                ${th('per', 'Per', false)}
                <th>Time</th>
                ${th('inf', 'Infraction', false)}
                ${th('pim', 'PIM')}
                <th class="num">Score</th>
              </tr>
            </thead>
            <tbody>
              ${sorted.length ? sorted.map((p) => `
                <tr class="clickable" data-open-game="${p.sid}:${p.gid}:${p.gt === 'P' ? 'playoff' : 'regular'}">
                  <td style="white-space:nowrap">${esc(p.d)}</td>
                  <td>${p.gt === 'P' ? '<span class="badge badge-gold">PO</span>' : '<span class="badge badge-muted">Reg</span>'}</td>
                  <td><button class="link-btn" data-open-opp-team="${esc(p.opp)}">${esc(p.opp)}</button></td>
                  <td>${p.per ? `P${esc(p.per)}` : '—'}</td>
                  <td style="white-space:nowrap;color:var(--text-muted)">${esc(p.tm || '—')}</td>
                  <td><strong>${esc(p.inf)}</strong></td>
                  <td class="num"><strong style="color:var(--gold)">${p.pim}</strong></td>
                  <td class="num" style="white-space:nowrap">${esc(p.sc)} ${resultBadge(p.res)}</td>
                </tr>
              `).join('') : '<tr><td colspan="8" style="color:var(--text-dim)">No penalties in this category (Lady Byng material!).</td></tr>'}
            </tbody>
          </table>
        `;

        wrap.querySelectorAll('[data-pmp-sort]').forEach((h) => {
          h.addEventListener('click', () => {
            const k = h.dataset.pmpSort;
            pmPenSort = pmPenSort.col === k
              ? { col: k, dir: pmPenSort.dir === 'desc' ? 'asc' : 'desc' }
              : { col: k, dir: (k === 'opp' || k === 'inf' || k === 'per') ? 'asc' : 'desc' };
            renderLogSection();
          });
        });
        applyStickyColumns(wrap);
        return;
      }

      if (summaryEl) summaryEl.classList.add('hidden');
      const filtered = pmLogFilter === 'all' ? games : games.filter((g) => g.gt === pmLogFilter);
      const dir = pmLogSort.dir === 'asc' ? 1 : -1;
      const col = pmLogSort.col;
      const sorted = [...filtered].sort((a, b) => {
        const va = a[col] ?? '';
        const vb = b[col] ?? '';
        if (typeof va === 'string') return va.localeCompare(String(vb)) * dir;
        return (va - vb) * dir;
      });

      const th = (key, label, isNum = true) => {
        const cls = [isNum ? 'num' : '', 'sortable', pmLogSort.col === key ? `sort-${pmLogSort.dir}` : ''].join(' ');
        return `<th class="${cls}" data-pml-sort="${key}">${label}</th>`;
      };

      wrap.innerHTML = `
        <table class="data-table">
          <thead>
            <tr>
              ${th('d', 'Date', false)}
              <th>Type</th>
              ${th('opp', 'Opponent', false)}
              <th class="num">Score</th>
              ${th('g', 'G')}
              ${th('a', 'A')}
              ${th('p', 'Pts')}
              ${th('pim', 'PIM')}
            </tr>
          </thead>
          <tbody>
            ${sorted.length ? sorted.map((g) => `
              <tr class="clickable" ${g.gid ? `data-open-game="${g.sid}:${g.gid}:${g.gt === 'P' ? 'playoff' : 'regular'}"` : `data-open-season="${g.sid}"`}>
                <td style="white-space:nowrap">${esc(g.d)}</td>
                <td>${g.gt === 'P' ? '<span class="badge badge-gold">PO</span>' : '<span class="badge badge-muted">Reg</span>'}</td>
                <td>${esc(g.opp)}</td>
                <td class="num">${esc(g.sc)} ${resultBadge(g.res)}</td>
                <td class="num">${g.g}</td>
                <td class="num">${g.a}</td>
                <td class="num"><strong>${g.p}</strong></td>
                <td class="num">${g.pim}</td>
              </tr>
            `).join('') : '<tr><td colspan="8" style="color:var(--text-dim)">No games in this category.</td></tr>'}
          </tbody>
        </table>
      `;

      wrap.querySelectorAll('[data-pml-sort]').forEach((h) => {
        h.addEventListener('click', () => {
          const k = h.dataset.pmlSort;
          pmLogSort = pmLogSort.col === k
            ? { col: k, dir: pmLogSort.dir === 'desc' ? 'asc' : 'desc' }
            : { col: k, dir: k === 'opp' ? 'asc' : 'desc' };
          renderLogSection();
        });
      });
      applyStickyColumns(wrap);
    };

    const isPrePoGoalie = !!(gCareer && gCareer.is_pre2024_po);
    openModal(
      `
        <h3 class="modal-title">${esc(playerName)}${isPrePoGoalie ? ' <span class="badge badge-gold">2010–2023-24</span>' : ''}</h3>
        <p class="modal-sub">${isPrePoGoalie
          ? `Aggregated Pre-Boxscore Playoff Goaltending • ${gCareer.po_seasons} Playoff Seasons (2010–2023-24) — Mostly Chad Pettitt`
          : `Blue Devils Career Profile • ${pCareer ? `${pCareer.seasons} Seasons (${pCareer.first_season ? pCareer.first_season.slice(0, 4) : ''}–${pCareer.last_season ? pCareer.last_season.slice(0, 4) : ''})` : ''}`}</p>
      `,
      `
        ${isPrePoGoalie ? `
          <div class="grid grid-4 mb-16">
            <div class="kpi-card">
              <div class="kpi-label">Pre-2024 Playoff Games</div>
              <div class="kpi-value">${gCareer.po_gp} GP</div>
              <div class="kpi-detail">${gCareer.po_seasons} Playoff Seasons (2010–2023-24)</div>
            </div>
            <div class="kpi-card gold">
              <div class="kpi-label">Playoff Record</div>
              <div class="kpi-value">${gCareer.po_w}-${gCareer.po_l}-${gCareer.po_otl}</div>
              <div class="kpi-detail">Win%: ${((gCareer.po_w / gCareer.po_gp) * 100).toFixed(1)}%</div>
            </div>
            <div class="kpi-card green">
              <div class="kpi-label">Playoff GAA</div>
              <div class="kpi-value">${gCareer.po_gaa.toFixed(2)} GAA</div>
              <div class="kpi-detail">${gCareer.po_ga} GA across ${gCareer.po_gp} games</div>
            </div>
            <div class="kpi-card purple">
              <div class="kpi-label">Playoff Shutouts</div>
              <div class="kpi-value">${gCareer.po_sho} ShO</div>
              <div class="kpi-detail">2011 Summer G7 Championship (1-0)</div>
            </div>
          </div>
        ` : `
          <div class="grid grid-4 mb-16">
            <div class="kpi-card">
              <div class="kpi-label">Career Regular Season</div>
              <div class="kpi-value">${pCareer ? pCareer.pts : 0} Pts</div>
              <div class="kpi-detail">${pCareer ? `${pCareer.gp} GP • ${pCareer.g}G ${pCareer.a}A • ${pCareer.ppg.toFixed(2)} PPG` : '—'}</div>
            </div>
            <div class="kpi-card gold">
              <div class="kpi-label">Playoffs (2024+ Box)</div>
              <div class="kpi-value">${pCareer && pCareer.po_gp ? `${pCareer.po_pts} Pts` : '—'}</div>
              <div class="kpi-detail">${pCareer && pCareer.po_gp ? `${pCareer.po_gp} GP • ${pCareer.po_g}G ${pCareer.po_a}A • ${pCareer.po_ppg.toFixed(2)} PPG` : 'No 2024+ playoff games'}</div>
            </div>
            <div class="kpi-card green">
              <div class="kpi-label">Milestones</div>
              <div class="kpi-value">${pCareer ? pCareer.hat_tricks : 0} Hat Tricks${gwgGoals.length ? ` • <button class="link-btn" id="pm-jump-gwg" style="color:#fbbf24;font-size:inherit;font-weight:800">${gwgGoals.length} GWG</button>` : ''}</div>
              <div class="kpi-detail">${pCareer ? `${pCareer.multi_pt_games} multi-pt games • Best: ${pCareer.max_pts_game} pts${pCareer.po_gwg ? ` • ${pCareer.po_gwg} PO GWG` : ''}` : ''}</div>
            </div>
            <div class="kpi-card purple">
              <div class="kpi-label">${gCareer ? 'Goaltending' : 'Penalty Minutes'}</div>
              <div class="kpi-value">${gCareer ? `${gCareer.gaa.toFixed(2)} GAA` : `${pCareer ? pCareer.pim : 0} PIM`}</div>
              <div class="kpi-detail">${gCareer ? `${gCareer.gp} GP • ${gCareer.w}-${gCareer.l}-${gCareer.t} • ${gCareer.sho} ShO` : 'Career regular season PIM'}</div>
            </div>
          </div>
        `}

        ${gHistAll && gHistAll.all && gHistAll.all.total_gp > 0 ? `
          <div class="card mb-16" style="background:var(--bg-card)">
            <div class="controls-bar" style="margin-bottom:10px">
              <h4 style="margin:0;color:var(--cyan)" id="pm-ghist-title">Goals Allowed Histogram (${(gHistAll[pmGoalieHistMode] || gHistAll.all).total_gp} Starts)</h4>
              <div class="pill-group" id="pm-ghist-pills">
                <button class="pill-btn ${pmGoalieHistMode === 'regular' ? 'active' : ''}" data-m="regular">Regular</button>
                <button class="pill-btn ${pmGoalieHistMode === 'playoffs' ? 'active' : ''}" data-m="playoffs">Playoffs (24+)</button>
                <button class="pill-btn ${pmGoalieHistMode === 'all' ? 'active' : ''}" data-m="all">Both</button>
              </div>
            </div>
            <div id="pm-ghist-body">${goalieHistBlockHtml(playerName, gHistAll[pmGoalieHistMode] || gHistAll.all, 'pm-ghist', pmGoalieHistMode)}</div>
          </div>
        ` : ''}

        ${(wSum.n > 0 || sSum.n > 0) ? `
          <div class="compare-box mb-16">
            <div class="compare-side accent-blue">
              <div class="compare-head">Winter Seasons (22-Game Format)</div>
              <div class="compare-rec" style="font-size:24px">${wSum.n ? `${wSum.pts} Pts (${wSum.ppg.toFixed(2)} PPG)` : '—'}</div>
              <div class="compare-metrics">
                <span>Seasons: <strong>${wSum.n}</strong></span>
                <span>GP: <strong>${wSum.gp}</strong></span>
                <span>G: <strong>${wSum.g}</strong></span>
                <span>A: <strong>${wSum.a}</strong></span>
                <span>PIM: <strong>${wSum.pim}</strong></span>
              </div>
            </div>
            <div class="compare-side accent-cyan">
              <div class="compare-head">Summer Seasons (13-Game Format)</div>
              <div class="compare-rec" style="font-size:24px">${sSum.n ? `${sSum.pts} Pts (${sSum.ppg.toFixed(2)} PPG)` : '—'}</div>
              <div class="compare-metrics">
                <span>Seasons: <strong>${sSum.n}</strong></span>
                <span>GP: <strong>${sSum.gp}</strong></span>
                <span>G: <strong>${sSum.g}</strong></span>
                <span>A: <strong>${sSum.a}</strong></span>
                <span>PIM: <strong>${sSum.pim}</strong></span>
              </div>
            </div>
          </div>
        ` : ''}

        ${pImpact && pImpact.with_gp >= 5 ? `
          <div class="st-strip mb-16">
            <span class="st-strip-title">Lineup Impact (${pImpact.seasons}s)</span>
            <span class="st-strip-item">WITH: <strong>${pImpact.with_w}-${pImpact.with_l}-${pImpact.with_t}</strong> (${pImpact.with_pts_pct.toFixed(1)}%)</span>
            ${pImpact.wo_gp > 0 ? `<span class="st-strip-item">WITHOUT: <strong>${pImpact.wo_w}-${pImpact.wo_l}-${pImpact.wo_t}</strong> (${pImpact.wo_pts_pct.toFixed(1)}%)</span>` : '<span class="st-strip-item">Never missed a game in those seasons!</span>'}
            ${pImpact.delta_pts_pct != null ? `<span class="st-strip-item">Delta: <strong class="${pImpact.delta_pts_pct > 0 ? 'pos-diff' : pImpact.delta_pts_pct < 0 ? 'neg-diff' : ''}">${pImpact.delta_pts_pct > 0 ? `+${pImpact.delta_pts_pct.toFixed(1)}%` : `${pImpact.delta_pts_pct.toFixed(1)}%`}</strong></span>` : ''}
          </div>
        ` : ''}

        ${linemates.length ? `
          <div class="mb-16">
            <h4 style="margin:0 0 8px;color:var(--cyan)">Top Chemistry Linemates (Winter 2012-13 – Present)</h4>
            <div style="display:flex;flex-wrap:wrap;gap:8px">
              ${linemates.map((lm) => `
                <button class="badge badge-blue" style="cursor:pointer;padding:5px 10px" data-open-player="${esc(lm.name)}">${esc(lm.name)} (${lm.count})</button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${vsOpps.length ? `
          <div class="mb-16">
            <div class="controls-bar" style="margin-bottom:8px">
              <h4 style="margin:0;color:var(--gold)">Favorite Opponents ("Opponent Killer") <small style="color:var(--text-muted);font-weight:400">— click opponent for H2H log</small></h4>
              ${vsOpps.length > 8 ? `<button class="pill-btn" id="pm-opp-toggle">Show All (${vsOpps.length})</button>` : ''}
            </div>
            <div class="table-wrap" id="pm-opp-table-wrap"></div>
          </div>
        ` : ''}

        ${seasons.length > 1 ? `
          <div class="chart-box short mb-16" id="pm-chart-wrap">
            <canvas id="chart-player-modal"></canvas>
          </div>
        ` : ''}

        ${seasons.length ? `
          <div class="controls-bar" style="margin-bottom:8px">
            <h4 style="margin:0">Season-by-Season Regular Stats <small style="color:var(--text-muted);font-weight:400">— click headers to sort</small></h4>
            <div class="pill-group" id="pm-term-filter">
              <button class="pill-btn active" data-t="all">Overall (${seasons.length})</button>
              <button class="pill-btn" data-t="winter">Winter (${winterSeasons.length})</button>
              <button class="pill-btn" data-t="summer">Summer (${summerSeasons.length})</button>
            </div>
          </div>
          <div class="table-wrap mb-16" id="pm-season-table-wrap"></div>
        ` : ''}

        ${(games.length || goals.length || penalties.length) ? `
          <div class="controls-bar" style="margin-bottom:8px" id="pm-log-bar">
            <div class="pill-group" id="pm-log-view">
              <button class="pill-btn ${pmLogView === 'games' ? 'active' : ''}" data-v="games">Game Log (${games.length})</button>
              <button class="pill-btn ${pmLogView === 'goals' ? 'active' : ''}" data-v="goals">Goal Log (${goals.length})</button>
              ${gwgGoals.length ? `<button class="pill-btn ${pmLogView === 'gwg' ? 'active' : ''}" data-v="gwg">GWG Log (${gwgGoals.length})</button>` : ''}
              ${ppgGoals.length ? `<button class="pill-btn ${pmLogView === 'ppg' ? 'active' : ''}" data-v="ppg">PPG Log (${ppgGoals.length})</button>` : ''}
              ${shgGoals.length ? `<button class="pill-btn ${pmLogView === 'shg' ? 'active' : ''}" data-v="shg">SHG Log (${shgGoals.length})</button>` : ''}
              ${gtgGoals.length ? `<button class="pill-btn ${pmLogView === 'gtg' ? 'active' : ''}" data-v="gtg">GTG (${gtgGoals.length})</button>` : ''}
              ${last2Goals.length ? `<button class="pill-btn ${pmLogView === 'last2' ? 'active' : ''}" data-v="last2">Last 2m (${last2Goals.length})</button>` : ''}
              <button class="pill-btn ${pmLogView === 'penalties' ? 'active' : ''}" data-v="penalties">Penalty Log (${penalties.length})</button>
            </div>
            <div class="pill-group" id="pm-log-filter">
              <button class="pill-btn ${pmLogFilter === 'all' ? 'active' : ''}" data-f="all">All</button>
              <button class="pill-btn ${pmLogFilter === 'R' ? 'active' : ''}" data-f="R">Regular</button>
              <button class="pill-btn ${pmLogFilter === 'P' ? 'active' : ''}" data-f="P">Playoffs</button>
            </div>
          </div>
          <div id="pm-goal-summary" class="hidden" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px"></div>
          <div class="table-wrap" id="pm-log-table-wrap"></div>
        ` : ''}
      `
    );

    const tGrp = document.getElementById('pm-term-filter');
    if (tGrp) {
      tGrp.querySelectorAll('.pill-btn').forEach((b) => {
        b.addEventListener('click', () => {
          tGrp.querySelectorAll('.pill-btn').forEach((x) => x.classList.remove('active'));
          b.classList.add('active');
          pmTerm = b.dataset.t;
          renderSeasonSection();
        });
      });
    }

    const vGrp = document.getElementById('pm-log-view');
    if (vGrp) {
      vGrp.querySelectorAll('.pill-btn').forEach((b) => {
        b.addEventListener('click', () => {
          vGrp.querySelectorAll('.pill-btn').forEach((x) => x.classList.remove('active'));
          b.classList.add('active');
          pmLogView = b.dataset.v;
          renderLogSection();
        });
      });
    }

    const fGrp = document.getElementById('pm-log-filter');
    if (fGrp) {
      fGrp.querySelectorAll('.pill-btn').forEach((b) => {
        b.addEventListener('click', () => {
          fGrp.querySelectorAll('.pill-btn').forEach((x) => x.classList.remove('active'));
          b.classList.add('active');
          pmLogFilter = b.dataset.f;
          renderLogSection();
        });
      });
    }

    const renderFavOpps = () => {
      const wrap = document.getElementById('pm-opp-table-wrap');
      if (!wrap || !vsOpps.length) return;
      const oDir = pmOppSort.dir === 'asc' ? 1 : -1;
      const oCol = pmOppSort.col;
      const sorted = [...vsOpps].sort((a, b) => {
        const va = a[oCol] ?? '', vb = b[oCol] ?? '';
        if (typeof va === 'string') return va.localeCompare(String(vb)) * oDir;
        if (va !== vb) return (va - vb) * oDir;
        return (b.pts - a.pts) || (b.g - a.g);
      });
      const shown = pmOppShowAll ? sorted : sorted.slice(0, 8);
      const thO = (k, lbl, isNum = true) => {
        const cls = [isNum ? 'num' : '', 'sortable', oCol === k ? `sort-${pmOppSort.dir}` : ''].join(' ');
        return `<th class="${cls}" data-pmo-sort="${k}">${lbl}</th>`;
      };
      wrap.innerHTML = `
        <table class="data-table">
          <thead><tr>${thO('opp', 'Opponent', false)}${thO('gp', 'GP')}${thO('g', 'G')}${thO('a', 'A')}${thO('pts', 'Pts')}${thO('ppg', 'P/G')}${thO('pim', 'PIM')}</tr></thead>
          <tbody>
            ${shown.map((o) => `
              <tr class="clickable" data-open-opp-team="${esc(o.opp)}">
                <td><button class="link-btn" data-open-opp-team="${esc(o.opp)}">${esc(o.opp)}</button></td>
                <td class="num">${o.gp}</td>
                <td class="num">${o.g}</td>
                <td class="num">${o.a}</td>
                <td class="num"><strong>${o.pts}</strong></td>
                <td class="num" style="color:var(--cyan)">${o.ppg.toFixed(2)}</td>
                <td class="num">${o.pim}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
      wrap.querySelectorAll('[data-pmo-sort]').forEach((h) => {
        h.addEventListener('click', () => {
          const k = h.dataset.pmoSort;
          pmOppSort = pmOppSort.col === k
            ? { col: k, dir: pmOppSort.dir === 'desc' ? 'asc' : 'desc' }
            : { col: k, dir: k === 'opp' ? 'asc' : 'desc' };
          renderFavOpps();
        });
      });
      applyStickyColumns(wrap);
    };
    if (vsOpps.length) {
      renderFavOpps();
      const oppTog = document.getElementById('pm-opp-toggle');
      if (oppTog) {
        oppTog.addEventListener('click', () => {
          pmOppShowAll = !pmOppShowAll;
          oppTog.textContent = pmOppShowAll ? 'Show Top 8' : `Show All (${vsOpps.length})`;
          renderFavOpps();
        });
      }
    }

    if (seasons.length) renderSeasonSection();
    if (games.length || goals.length) renderLogSection();
    const jumpGwgBtn = document.getElementById('pm-jump-gwg');
    if (jumpGwgBtn && vGrp) {
      jumpGwgBtn.addEventListener('click', () => {
        pmLogView = 'gwg';
        pmSeasonFilter = null;
        vGrp.querySelectorAll('.pill-btn').forEach((x) => x.classList.toggle('active', x.dataset.v === 'gwg'));
        renderLogSection();
        const bar = document.getElementById('pm-log-bar');
        if (bar) bar.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
    if (['gwg', 'ppg', 'shg', 'p3', 'last2', 'gtg', 'first'].includes(opts.view)) {
      requestAnimationFrame(() => {
        const bar = document.getElementById('pm-log-bar');
        if (bar) bar.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
    if (gHistAll && gHistAll.all && gHistAll.all.total_gp > 0) {
      renderGoalieHistChart('pm_goalie_hist', 'pm-ghist-canvas', gHistAll[pmGoalieHistMode] || gHistAll.all);
      const ghPills = document.getElementById('pm-ghist-pills');
      if (ghPills) {
        ghPills.querySelectorAll('.pill-btn').forEach((b) => {
          b.addEventListener('click', () => {
            ghPills.querySelectorAll('.pill-btn').forEach((x) => x.classList.remove('active'));
            b.classList.add('active');
            pmGoalieHistMode = b.dataset.m;
            const curH = gHistAll[pmGoalieHistMode];
            const tEl = document.getElementById('pm-ghist-title');
            if (tEl && curH) tEl.textContent = `Goals Allowed Histogram (${curH.total_gp} Starts)`;
            document.getElementById('pm-ghist-body').innerHTML = goalieHistBlockHtml(playerName, curH, 'pm-ghist', pmGoalieHistMode);
            renderGoalieHistChart('pm_goalie_hist', 'pm-ghist-canvas', curH);
          });
        });
      }
    }
  }

  async function openOpponentPlayerModal(playerName) {
    openModal(
      `<h3 class="modal-title">${esc(playerName)}</h3><p class="modal-sub">Loading games vs Blue Devils...</p>`,
      `<div class="loading-box"><div class="spinner"></div></div>`
    );
    const details = await loadPlayersDetail();
    const oppGames = details.opponents[playerName] || [];
    const summary = state.core.opponent_players.find((p) => p.player_name === playerName);

    let oppFilter = 'all';
    let oppSort = { col: 'd', dir: 'desc' };

    const renderOppLog = () => {
      const wrap = document.getElementById('opm-table-wrap');
      if (!wrap) return;
      const filtered = oppFilter === 'all' ? oppGames : oppGames.filter((g) => g.gt === oppFilter);
      const dir = oppSort.dir === 'asc' ? 1 : -1;
      const col = oppSort.col;
      const sorted = [...filtered].sort((a, b) => {
        const va = a[col] ?? '';
        const vb = b[col] ?? '';
        if (typeof va === 'string') return va.localeCompare(String(vb)) * dir;
        return (va - vb) * dir;
      });

      const th = (key, label, isNum = true) => {
        const cls = [isNum ? 'num' : '', 'sortable', oppSort.col === key ? `sort-${oppSort.dir}` : ''].join(' ');
        return `<th class="${cls}" data-opm-sort="${key}">${label}</th>`;
      };

      wrap.innerHTML = `
        <table class="data-table">
          <thead>
            <tr>
              ${th('d', 'Date', false)}
              <th>Type</th>
              ${th('tm', 'Team', false)}
              <th class="num">BD Score</th>
              ${th('g', 'G')}
              ${th('a', 'A')}
              ${th('p', 'Pts')}
              ${th('pim', 'PIM')}
            </tr>
          </thead>
          <tbody>
            ${sorted.length ? sorted.map((g) => `
              <tr class="clickable" data-open-game="${g.sid}:${g.gid}:${g.gt === 'P' ? 'playoff' : 'regular'}">
                <td style="white-space:nowrap">${esc(g.d)}</td>
                <td>${g.gt === 'P' ? '<span class="badge badge-gold">PO</span>' : '<span class="badge badge-muted">Reg</span>'}</td>
                <td>${esc(g.tm)}</td>
                <td class="num">${esc(g.sc)} ${resultBadge(g.res)}</td>
                <td class="num">${g.g}</td>
                <td class="num">${g.a}</td>
                <td class="num"><strong>${g.p}</strong></td>
                <td class="num">${g.pim}</td>
              </tr>
            `).join('') : `<tr><td colspan="8" style="color:var(--text-dim)">${oppGames.length ? 'No games in this category.' : 'Detailed game log available for top 200 opponent players.'}</td></tr>`}
          </tbody>
        </table>
      `;

      wrap.querySelectorAll('[data-opm-sort]').forEach((h) => {
        h.addEventListener('click', () => {
          const k = h.dataset.opmSort;
          oppSort = oppSort.col === k
            ? { col: k, dir: oppSort.dir === 'desc' ? 'asc' : 'desc' }
            : { col: k, dir: k === 'tm' ? 'asc' : 'desc' };
          renderOppLog();
        });
      });
      applyStickyColumns(wrap);
    };

    openModal(
      `
        <h3 class="modal-title">${esc(playerName)} <span class="badge badge-l">OPPONENT</span></h3>
        <p class="modal-sub">Teams vs Blue Devils: ${summary ? esc(summary.teams.join(', ')) : '—'}</p>
      `,
      `
        ${summary ? `
          <div class="grid grid-3 mb-16">
            <div class="kpi-card">
              <div class="kpi-label">All Games vs Blue Devils</div>
              <div class="kpi-value">${summary.all.pts} Pts</div>
              <div class="kpi-detail">${summary.all.gp} GP • ${summary.all.g}G ${summary.all.a}A • ${summary.all.ppg.toFixed(2)} PPG</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Regular Season vs BD</div>
              <div class="kpi-value">${summary.regular.pts} Pts</div>
              <div class="kpi-detail">${summary.regular.gp} GP • ${summary.regular.g}G ${summary.regular.a}A</div>
            </div>
            <div class="kpi-card gold">
              <div class="kpi-label">Playoffs vs BD (2024+)</div>
              <div class="kpi-value">${summary.playoffs.gp ? `${summary.playoffs.pts} Pts` : '—'}</div>
              <div class="kpi-detail">${summary.playoffs.gp ? `${summary.playoffs.gp} GP • ${summary.playoffs.g}G ${summary.playoffs.a}A` : 'No 2024+ playoff games'}</div>
            </div>
          </div>
        ` : ''}
        <div class="controls-bar" style="margin-bottom:8px">
          <h4 style="margin:0">Box Score History vs Blue Devils (${oppGames.length} games) <small style="color:var(--text-muted);font-weight:400">— click headers to sort</small></h4>
          <div class="pill-group" id="opm-filter">
            <button class="pill-btn active" data-f="all">All</button>
            <button class="pill-btn" data-f="R">Regular</button>
            <button class="pill-btn" data-f="P">Playoffs</button>
          </div>
        </div>
        <div class="table-wrap" id="opm-table-wrap"></div>
      `
    );

    const fGrp = document.getElementById('opm-filter');
    if (fGrp) {
      fGrp.querySelectorAll('.pill-btn').forEach((b) => {
        b.addEventListener('click', () => {
          fGrp.querySelectorAll('.pill-btn').forEach((x) => x.classList.remove('active'));
          b.classList.add('active');
          oppFilter = b.dataset.f;
          renderOppLog();
        });
      });
    }
    renderOppLog();
  }

  async function openOpponentGoalieModal(goalieName) {
    openModal(
      `<h3 class="modal-title">${esc(goalieName)}</h3><p class="modal-sub">Loading starts vs Blue Devils...</p>`,
      `<div class="loading-box"><div class="spinner"></div></div>`
    );
    const details = await loadPlayersDetail();
    const games = (details.opponent_goalies && details.opponent_goalies[goalieName]) || [];
    const summary = (state.core.opponent_goalies || []).find((g) => g.player_name === goalieName);

    let gFilter = 'all';
    let gSort = { col: 'd', dir: 'desc' };

    const renderLog = () => {
      const wrap = document.getElementById('ogm-table-wrap');
      if (!wrap) return;
      const filtered = gFilter === 'all' ? games : games.filter((g) => g.gt === gFilter);
      const dir = gSort.dir === 'asc' ? 1 : -1;
      const col = gSort.col;
      const sorted = [...filtered].sort((a, b) => {
        const va = a[col] ?? '';
        const vb = b[col] ?? '';
        if (typeof va === 'string') return va.localeCompare(String(vb)) * dir;
        return (va - vb) * dir;
      });

      const th = (key, label, isNum = true) => {
        const cls = [isNum ? 'num' : '', 'sortable', gSort.col === key ? `sort-${gSort.dir}` : ''].join(' ');
        return `<th class="${cls}" data-ogm-sort="${key}">${label}</th>`;
      };

      wrap.innerHTML = `
        <table class="data-table">
          <thead>
            <tr>
              ${th('d', 'Date', false)}
              <th>Type</th>
              ${th('tm', 'Team', false)}
              <th>Rink</th>
              <th class="num">BD Score</th>
              ${th('ga', 'BD Goals')}
              <th class="center">BD Res</th>
            </tr>
          </thead>
          <tbody>
            ${sorted.length ? sorted.map((g) => `
              <tr class="clickable" data-open-game="${g.sid}:${g.gid}:${g.gt === 'P' ? 'playoff' : 'regular'}">
                <td style="white-space:nowrap">${esc(g.d)}</td>
                <td>${g.gt === 'P' ? '<span class="badge badge-gold">PO</span>' : '<span class="badge badge-muted">Reg</span>'}</td>
                <td><button class="link-btn" data-open-opp-team="${esc(g.tm)}">${esc(g.tm)}</button></td>
                <td style="font-size:12px;color:var(--text-muted)">${esc(g.rk)}</td>
                <td class="num"><strong>${esc(g.sc)}</strong></td>
                <td class="num">${g.ga === 0 ? '<span class="badge badge-l">ShO (0)</span>' : g.ga}</td>
                <td class="center">${resultBadge(g.res)}</td>
              </tr>
            `).join('') : '<tr><td colspan="7" style="color:var(--text-dim)">No starts in this category.</td></tr>'}
          </tbody>
        </table>
      `;

      wrap.querySelectorAll('[data-ogm-sort]').forEach((h) => {
        h.addEventListener('click', () => {
          const k = h.dataset.ogmSort;
          gSort = gSort.col === k
            ? { col: k, dir: gSort.dir === 'desc' ? 'asc' : 'desc' }
            : { col: k, dir: k === 'tm' ? 'asc' : 'desc' };
          renderLog();
        });
      });
      applyStickyColumns(wrap);
    };

    openModal(
      `
        <h3 class="modal-title">${esc(goalieName)} <span class="badge badge-l">OPP GOALIE</span></h3>
        <p class="modal-sub">Teams vs Blue Devils: ${summary ? esc(summary.teams.join(', ')) : '—'}</p>
      `,
      `
        ${summary ? `
          <div class="grid grid-3 mb-16">
            <div class="kpi-card">
              <div class="kpi-label">All Starts vs Blue Devils</div>
              <div class="kpi-value">${summary.all.gaa.toFixed(2)} GAA</div>
              <div class="kpi-detail">${summary.all.gp} GP • Opp ${summary.all.opp_w}-${summary.all.opp_l}-${summary.all.opp_t} • ${summary.all.ga} GA • ${summary.all.sho} ShO</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Regular Season vs BD</div>
              <div class="kpi-value">${summary.regular.gp ? `${summary.regular.gaa.toFixed(2)} GAA` : '—'}</div>
              <div class="kpi-detail">${summary.regular.gp ? `${summary.regular.gp} GP • Opp ${summary.regular.opp_w}-${summary.regular.opp_l}-${summary.regular.opp_t} • ${summary.regular.sho} ShO` : 'No regular-season starts'}</div>
            </div>
            <div class="kpi-card gold">
              <div class="kpi-label">Playoffs vs BD (2024+)</div>
              <div class="kpi-value">${summary.playoffs.gp ? `${summary.playoffs.gaa.toFixed(2)} GAA` : '—'}</div>
              <div class="kpi-detail">${summary.playoffs.gp ? `${summary.playoffs.gp} GP • Opp ${summary.playoffs.opp_w}-${summary.playoffs.opp_l}` : 'No 2024+ playoff starts'}</div>
            </div>
          </div>
        ` : ''}
        <div class="controls-bar" style="margin-bottom:8px">
          <h4 style="margin:0">Starts vs Blue Devils (${games.length} Games) <small style="color:var(--text-muted);font-weight:400">— click row for box score</small></h4>
          <div class="pill-group" id="ogm-filter">
            <button class="pill-btn active" data-f="all">All</button>
            <button class="pill-btn" data-f="R">Regular</button>
            <button class="pill-btn" data-f="P">Playoffs</button>
          </div>
        </div>
        <div class="table-wrap" id="ogm-table-wrap"></div>
      `
    );

    const fGrp = document.getElementById('ogm-filter');
    if (fGrp) {
      fGrp.querySelectorAll('.pill-btn').forEach((b) => {
        b.addEventListener('click', () => {
          fGrp.querySelectorAll('.pill-btn').forEach((x) => x.classList.remove('active'));
          b.classList.add('active');
          gFilter = b.dataset.f;
          renderLog();
        });
      });
    }
    renderLog();
  }

  async function openOpponentTeamModal(teamName) {
    openModal(
      `<h3 class="modal-title">vs. ${esc(teamName)}</h3><p class="modal-sub">Loading head-to-head game log...</p>`,
      `<div class="loading-box"><div class="spinner"></div></div>`
    );
    const allOpp = await loadOpponentsDetail();
    const detail = allOpp[teamName];
    const riv = state.core.rivalries.find((r) => r.opponent === teamName);

    if (!detail || !detail.games || !detail.games.length) {
      openModal(
        `<h3 class="modal-title">vs. ${esc(teamName)}</h3>`,
        `<p style="color:var(--text-muted)">No completed head-to-head games recorded against ${esc(teamName)}.</p>`
      );
      return;
    }

    const games = detail.games;
    const renderRows = (filter) => {
      const list = filter === 'all' ? games : games.filter((g) => g.gt === filter);
      if (!list.length) return `<tr><td colspan="8" style="color:var(--text-dim)">No games in this category.</td></tr>`;
      return list.map((g) => {
        const hasBs = g.bs === 1 && g.gid;
        return `
          <tr class="${hasBs ? 'clickable' : ''}" ${hasBs ? `data-open-game="${g.sid}:${g.gid}:${g.gt === 'P' ? 'playoff' : 'regular'}"` : ''}>
            <td><button class="link-btn" data-open-season="${g.sid}">${esc(shortSeason(g.slbl))}</button></td>
            <td>${g.gt === 'P' ? `<span class="badge badge-gold">PO</span> <span style="font-size:11px;color:var(--text-muted)">${esc(g.st)}</span>` : '<span class="badge badge-muted">Reg</span>'}</td>
            <td style="white-space:nowrap">${esc(g.d)}</td>
            <td style="font-size:12px;color:var(--text-muted)">${esc(g.rk)}</td>
            <td class="center">${g.ha === 'H' ? '<span class="badge badge-blue">H</span>' : '<span class="badge badge-muted">A</span>'}</td>
            <td class="num"><strong>${esc(g.sc)}</strong>${g.ot ? ' OT' : ''} ${hasBs ? '<span class="badge badge-blue" style="margin-left:4px">Box</span>' : ''}</td>
            <td class="center">${resultBadge(g.res)}</td>
            <td style="font-size:12px;color:var(--text-muted)">${esc(g.gl || '—')}</td>
          </tr>
        `;
      }).join('');
    };

    const allRec = riv ? riv.all : null;
    const regRec = riv ? riv.regular : null;
    const poRec = riv ? riv.playoffs : null;

    openModal(
      `
        <h3 class="modal-title">Blue Devils vs. ${esc(teamName)}</h3>
        <p class="modal-sub">All-Time Head-to-Head History (${games.length} Games • 2010–2027)</p>
      `,
      `
        ${riv ? `
          <div class="grid grid-3 mb-16">
            <div class="kpi-card">
              <div class="kpi-label">All-Time Combined</div>
              <div class="kpi-value">${fmtRec(allRec)}</div>
              <div class="kpi-detail">${allRec.gp} GP • ${allRec.pts_pct}% Pts% • ${allRec.gf}-${allRec.ga} (${fmtDiff(allRec.diff)})</div>
            </div>
            <div class="kpi-card green">
              <div class="kpi-label">Regular Season</div>
              <div class="kpi-value">${regRec.gp ? fmtRec(regRec) : '—'}</div>
              <div class="kpi-detail">${regRec.gp ? `${regRec.gp} GP • ${regRec.pts_pct}% Pts% • ${regRec.gf}-${regRec.ga} (${fmtDiff(regRec.diff)})` : 'No regular-season meetings'}</div>
            </div>
            <div class="kpi-card gold">
              <div class="kpi-label">Playoffs</div>
              <div class="kpi-value">${poRec.gp ? fmtRec(poRec, true) : '—'}</div>
              <div class="kpi-detail">${poRec.gp ? `${poRec.gp} GP • ${poRec.win_pct}% Win% • ${poRec.gf}-${poRec.ga} (${fmtDiff(poRec.diff)})` : 'No playoff meetings'}</div>
            </div>
          </div>
        ` : ''}

        ${(detail.top_bd.length || detail.top_opp.length) ? `
          <div class="grid grid-2 mb-16">
            <div class="compare-side accent-blue">
              <div class="compare-head" style="margin-bottom:8px">Top Blue Devils Scorers vs. ${esc(teamName)}</div>
              ${detail.top_bd.length ? detail.top_bd.map((p) => `
                <div style="display:flex;justify-content:space-between;padding:3px 0;font-size:12px">
                  <button class="link-btn" data-open-player="${esc(p.name)}">${esc(p.name)}</button>
                  <span class="num"><strong>${p.pts} Pts</strong> (${p.g}G ${p.a}A in ${p.gp} GP)</span>
                </div>
              `).join('') : '<span style="color:var(--text-dim);font-size:12px">No box score data</span>'}
            </div>
            <div class="compare-side accent-gold">
              <div class="compare-head" style="margin-bottom:8px">Top ${esc(teamName)} Scorers vs. Blue Devils</div>
              ${detail.top_opp.length ? detail.top_opp.map((p) => `
                <div style="display:flex;justify-content:space-between;padding:3px 0;font-size:12px">
                  <button class="link-btn" data-open-opp="${esc(p.name)}">${esc(p.name)}</button>
                  <span class="num"><strong>${p.pts} Pts</strong> (${p.g}G ${p.a}A in ${p.gp} GP)</span>
                </div>
              `).join('') : '<span style="color:var(--text-dim);font-size:12px">No box score data</span>'}
            </div>
          </div>
        ` : ''}

        <div class="controls-bar" style="margin-bottom:8px">
          <h4 style="margin:0">Game Log (${games.length} Games) <small style="color:var(--text-muted);font-weight:400">— click any game with a Box badge for full box score</small></h4>
          <div class="pill-group" id="otm-filter">
            <button class="pill-btn active" data-f="all">All (${games.length})</button>
            <button class="pill-btn" data-f="R">Regular (${games.filter((g) => g.gt === 'R').length})</button>
            <button class="pill-btn" data-f="P">Playoffs (${games.filter((g) => g.gt === 'P').length})</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Season</th><th>Type / Stage</th><th>Date</th><th>Rink</th><th class="center">H/A</th><th class="num">BD Score</th><th class="center">Res</th><th>BD Goalie</th></tr></thead>
            <tbody id="otm-tbody">${renderRows('all')}</tbody>
          </table>
        </div>
      `
    );

    const fGrp = document.getElementById('otm-filter');
    if (fGrp) {
      fGrp.querySelectorAll('.pill-btn').forEach((b) => {
        b.addEventListener('click', () => {
          fGrp.querySelectorAll('.pill-btn').forEach((x) => x.classList.remove('active'));
          b.classList.add('active');
          document.getElementById('otm-tbody').innerHTML = renderRows(b.dataset.f);
        });
      });
    }
  }

  async function openRefereeModal(refNum) {
    openModal(
      `<h3 class="modal-title">Ref #${esc(refNum)}</h3><p class="modal-sub">Loading games officiated...</p>`,
      `<div class="loading-box"><div class="spinner"></div></div>`
    );
    const details = await loadPlayersDetail();
    const games = (details.referees && details.referees[refNum]) || [];
    const byRef = state.core.splits && state.core.splits.by_referee;
    const sumAll = byRef && byRef.all.find((x) => x.ref === refNum);
    const sumReg = byRef && byRef.regular.find((x) => x.ref === refNum);
    const sumPo = byRef && byRef.playoffs.find((x) => x.ref === refNum);

    if (!games.length && !sumAll) {
      openModal(`<h3 class="modal-title">Ref #${esc(refNum)}</h3>`, `<p>No box-score games found for this referee.</p>`);
      return;
    }

    let rfFilter = 'all'; // 'all' | 'R' | 'P'
    let rfSort = { col: 'd', dir: 'desc' };

    const renderRefLog = () => {
      const wrap = document.getElementById('rfm-table');
      if (!wrap) return;
      const filtered = rfFilter === 'all' ? games : games.filter((g) => g.gt === rfFilter);
      const dir = rfSort.dir === 'asc' ? 1 : -1;
      const col = rfSort.col;
      const sorted = [...filtered].sort((a, b) => {
        const va = a[col] ?? '', vb = b[col] ?? '';
        if (typeof va === 'string') return va.localeCompare(String(vb)) * dir;
        return (va - vb) * dir;
      });
      const th = (key, label, isNum = true) => {
        const cls = [isNum ? 'num' : '', 'sortable', rfSort.col === key ? `sort-${rfSort.dir}` : ''].join(' ');
        return `<th class="${cls}" data-rfm-sort="${key}">${label}</th>`;
      };
      wrap.innerHTML = `
        <table class="data-table">
          <thead>
            <tr>
              ${th('d', 'Date', false)}
              <th>Type</th>
              ${th('opp', 'Opponent', false)}
              <th class="num">Score</th>
              ${th('bd_pim', 'BD PIM')}
              ${th('opp_pim', 'Opp PIM')}
              <th>Partner</th>
              ${th('rk', 'Rink', false)}
            </tr>
          </thead>
          <tbody>
            ${sorted.length ? sorted.map((g) => `
              <tr class="clickable" data-open-game="${g.sid}:${g.gid}:${g.gt === 'P' ? 'playoff' : 'regular'}">
                <td style="white-space:nowrap">${esc(g.d)}</td>
                <td>${g.gt === 'P' ? '<span class="badge badge-gold">PO</span>' : '<span class="badge badge-muted">Reg</span>'}</td>
                <td><button class="link-btn" data-open-opp-team="${esc(g.opp)}">${esc(g.opp)}</button></td>
                <td class="num" style="white-space:nowrap"><strong>${esc(g.sc)}</strong> ${resultBadge(g.res)}</td>
                <td class="num" style="color:var(--gold)">${g.bd_pim}</td>
                <td class="num">${g.opp_pim}</td>
                <td>${g.partner ? `<button class="link-btn" data-open-ref="${esc(g.partner)}">#${esc(g.partner)}</button>` : '—'}</td>
                <td style="font-size:12px;color:var(--text-muted)">${esc(g.rk)}</td>
              </tr>
            `).join('') : '<tr><td colspan="8" style="color:var(--text-dim)">No games in this category.</td></tr>'}
          </tbody>
        </table>
      `;
      wrap.querySelectorAll('[data-rfm-sort]').forEach((h) => {
        h.addEventListener('click', () => {
          const k = h.dataset.rfmSort;
          rfSort = rfSort.col === k
            ? { col: k, dir: rfSort.dir === 'desc' ? 'asc' : 'desc' }
            : { col: k, dir: (k === 'opp' || k === 'rk') ? 'asc' : 'desc' };
          renderRefLog();
        });
      });
      applyStickyColumns(wrap);
    };

    openModal(
      `
        <h3 class="modal-title">Ref #${esc(refNum)} <span class="badge badge-blue">OFFICIAL</span></h3>
        <p class="modal-sub">Blue Devils games officiated${sumAll ? ` • ${sumAll.first_season.slice(0, 4)}–${sumAll.last_season.slice(0, 4)}` : ''}</p>
      `,
      `
        ${sumAll ? `
          <div class="grid grid-4 mb-16">
            <div class="kpi-card">
              <div class="kpi-label">All Games Officiated</div>
              <div class="kpi-value">${fmtRec(sumAll)}</div>
              <div class="kpi-detail">${sumAll.gp} GP • ${sumAll.pts_pct.toFixed(1)}% Pts% • ${sumAll.gf}-${sumAll.ga} (${fmtDiff(sumAll.diff)})</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">Regular Season</div>
              <div class="kpi-value">${sumReg ? fmtRec(sumReg) : '—'}</div>
              <div class="kpi-detail">${sumReg ? `${sumReg.gp} GP • ${sumReg.pts_pct.toFixed(1)}% Pts%` : 'No regular-season games'}</div>
            </div>
            <div class="kpi-card gold">
              <div class="kpi-label">Playoffs (2024+)</div>
              <div class="kpi-value">${sumPo ? fmtRec(sumPo) : '—'}</div>
              <div class="kpi-detail">${sumPo ? `${sumPo.gp} GP • ${sumPo.gf}-${sumPo.ga}` : 'No 2024+ playoff games'}</div>
            </div>
            <div class="kpi-card purple">
              <div class="kpi-label">Penalty Balance</div>
              <div class="kpi-value">${sumAll.bd_pim} / ${sumAll.opp_pim}</div>
              <div class="kpi-detail">BD ${sumAll.bd_pim_pg.toFixed(2)} vs Opp ${sumAll.opp_pim_pg.toFixed(2)} PIM/G (${fmtDiff(sumAll.pim_diff)})</div>
            </div>
          </div>
        ` : ''}
        <div class="controls-bar" style="margin-bottom:8px">
          <h4 style="margin:0">Game Log (${games.length} games) <small style="color:var(--text-muted);font-weight:400">— click any game for box score</small></h4>
          <div class="pill-group" id="rfm-filter">
            <button class="pill-btn active" data-f="all">All (${games.length})</button>
            <button class="pill-btn" data-f="R">Regular (${games.filter((x) => x.gt === 'R').length})</button>
            <button class="pill-btn" data-f="P">Playoffs (${games.filter((x) => x.gt === 'P').length})</button>
          </div>
        </div>
        <div class="table-wrap" id="rfm-table"></div>
      `
    );

    renderRefLog();
    const fGrp = document.getElementById('rfm-filter');
    if (fGrp) {
      fGrp.querySelectorAll('.pill-btn').forEach((b) => {
        b.addEventListener('click', () => {
          fGrp.querySelectorAll('.pill-btn').forEach((x) => x.classList.remove('active'));
          b.classList.add('active');
          rfFilter = b.dataset.f;
          renderRefLog();
        });
      });
    }
  }

  function openStreakModal(modeKey, catKey, idx) {
    const bundle = state.core.streaks && state.core.streaks[modeKey];
    const streak = bundle && bundle[catKey] && bundle[catKey][Number(idx)];
    if (!streak) return;
    const titles = {
      win: 'Winning Streak',
      unbeaten: 'Unbeaten Streak',
      losing: 'Losing Streak',
      winless: 'Winless Streak',
    };
    const badgeCls = (catKey === 'win' || catKey === 'unbeaten') ? 'badge-w' : 'badge-l';
    const games = streak.games || [];
    const spanLabel = streak.start_season_id === streak.end_season_id
      ? streak.end_season
      : `${streak.start_season} → ${streak.end_season}`;

    openModal(
      `
        <h3 class="modal-title">${streak.len}-Game ${titles[catKey] || 'Streak'} ${streak.active ? '<span class="badge badge-w">ACTIVE</span>' : `<span class="badge ${badgeCls}">${modeKey === 'all' ? 'ALL GAMES' : 'REGULAR SEASON'}</span>`}</h3>
        <p class="modal-sub">${esc(streak.start_date)} → ${esc(streak.end_date)} • ${esc(spanLabel)}</p>
      `,
      `
        <div class="grid grid-4 mb-16">
          <div class="kpi-card">
            <div class="kpi-label">Streak Length</div>
            <div class="kpi-value">${streak.len} GP</div>
            <div class="kpi-detail">${streak.active ? 'Active streak' : 'Completed streak'}</div>
          </div>
          <div class="kpi-card ${catKey === 'win' || catKey === 'unbeaten' ? 'green' : ''}">
            <div class="kpi-label">Record</div>
            <div class="kpi-value">${streak.w}-${streak.l}-${streak.t}</div>
            <div class="kpi-detail">${(((streak.w * 2 + streak.t) / (streak.len * 2)) * 100).toFixed(1)}% Pts%</div>
          </div>
          <div class="kpi-card gold">
            <div class="kpi-label">Goals For / Against</div>
            <div class="kpi-value">${streak.gf}-${streak.ga}</div>
            <div class="kpi-detail">Diff: ${fmtDiff(streak.diff)} (${(streak.gf / streak.len).toFixed(2)} GF/G)</div>
          </div>
          <div class="kpi-card purple">
            <div class="kpi-label">Season Span</div>
            <div class="kpi-value" style="font-size:20px">${esc(streak.start_season_id === streak.end_season_id ? streak.end_season : `${streak.start_season.slice(0, 11)}…`)}</div>
            <div class="kpi-detail">${esc(streak.start_date)} → ${esc(streak.end_date)}</div>
          </div>
        </div>
        <h4 style="margin:0 0 8px">Games in Streak (${games.length}) <small style="color:var(--text-muted);font-weight:400">— click any game for full box score</small></h4>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>#</th><th>Date</th><th>Season</th><th>Type</th><th>Opponent</th><th class="num">Score</th><th>Goalie</th><th>Rink</th></tr>
            </thead>
            <tbody>
              ${games.length ? games.map((g, i) => `
                <tr class="clickable" ${g.bs ? `data-open-game="${g.sid}:${g.gid}:${g.gt === 'P' ? 'playoff' : 'regular'}"` : `data-open-season="${g.sid}"`}>
                  <td class="num">${i + 1}</td>
                  <td style="white-space:nowrap">${esc(g.d)}</td>
                  <td style="white-space:nowrap"><button class="link-btn" data-open-season="${g.sid}">${esc(shortSeason(g.slbl))}</button></td>
                  <td>${g.gt === 'P' ? '<span class="badge badge-gold">PO</span>' : '<span class="badge badge-muted">Reg</span>'}</td>
                  <td><button class="link-btn" data-open-opp-team="${esc(g.opp)}">${esc(g.opp)}</button></td>
                  <td class="num" style="white-space:nowrap"><strong>${esc(g.sc)}</strong> ${resultBadge(g.res)}</td>
                  <td style="white-space:nowrap">${g.gl && !g.gl.toLowerCase().includes('default') ? `<button class="link-btn" data-open-player="${esc(g.gl)}">${esc(g.gl)}</button>` : (g.gl ? '<span class="badge badge-muted">Rental</span>' : '—')}</td>
                  <td style="font-size:12px;color:var(--text-muted)">${esc(g.rk || '—')}</td>
                </tr>
              `).join('') : '<tr><td colspan="8" style="color:var(--text-dim)">No games recorded.</td></tr>'}
            </tbody>
          </table>
        </div>
      `
    );
  }

  function openPlayerStreakModal(cat, idx) {
    const ps = state.core.player_streaks;
    const item = ps && ps[cat] && ps[cat][Number(idx)];
    if (!item) return;
    const catTitles = {
      point: 'Point Streak',
      goal: 'Goal Streak',
      assist: 'Assist Streak',
      ironman: 'Ironman Streak',
    };
    const title = `${item.player_name} — ${item.length}-Game ${catTitles[cat] || 'Streak'}`;
    const games = item.games || [];
    const span = item.start_season === item.end_season ? item.start_season : `${item.start_season} – ${item.end_season}`;
    openModal(
      `
        <h3 class="modal-title">${esc(title)} ${item.active ? '<span class="badge badge-w">ACTIVE</span>' : ''}</h3>
        <p class="modal-sub">${esc(item.start_date)} → ${esc(item.end_date)} (${esc(span)})</p>
      `,
      `
        <div class="grid grid-4 mb-16">
          <div class="kpi-card">
            <div class="kpi-label">Streak Length</div>
            <div class="kpi-value" style="color:var(--cyan)">${item.length} GP</div>
            <div class="kpi-detail">${item.active ? 'Currently Active!' : 'Regular Season'}</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Goals</div>
            <div class="kpi-value">${item.g}</div>
            <div class="kpi-detail">${(item.g / item.length).toFixed(2)} G/G</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Assists</div>
            <div class="kpi-value">${item.a}</div>
            <div class="kpi-detail">${(item.a / item.length).toFixed(2)} A/G</div>
          </div>
          <div class="kpi-card gold">
            <div class="kpi-label">Total Points</div>
            <div class="kpi-value">${item.pts}</div>
            <div class="kpi-detail">${(item.pts / item.length).toFixed(2)} P/G</div>
          </div>
        </div>
        <h4 style="margin:0 0 8px;color:var(--cyan)">Games in Streak (${games.length}) <small style="color:var(--text-muted);font-weight:400">— click any game for full box score</small></h4>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th class="num">#</th><th>Date</th><th>Opponent</th><th class="num">G</th><th class="num">A</th><th class="num">Pts</th><th class="num">Score</th></tr></thead>
            <tbody>
              ${games.map((g, i) => `
                <tr class="clickable" data-open-game="${g.sid}:${g.gid}:regular">
                  <td class="num" style="color:var(--text-muted)">${i + 1}</td>
                  <td style="white-space:nowrap">${esc(g.d)}</td>
                  <td><button class="link-btn" data-open-opp-team="${esc(g.opp)}">${esc(g.opp)}</button></td>
                  <td class="num">${g.g}</td>
                  <td class="num">${g.a}</td>
                  <td class="num"><strong>${g.p}</strong></td>
                  <td class="num" style="white-space:nowrap">${esc(g.sc)} ${resultBadge(g.res)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `
    );
  }

  function openLateGamesModal(periodKey, listKey) {
    const sit = state.core.splits && state.core.splits.period_situational && state.core.splits.period_situational[periodKey];
    const rows = sit && sit[listKey];
    if (!rows || !rows.length) return;
    const titles = {
      blown_5min: 'Leading With 5:00 Left in P3 — Lost or Tied',
      blown_any5min: 'Led at Any Point in Final 5:00 — Lost or Tied',
      comeback_5min: 'Trailing With 5:00 Left in P3 — Won or Tied',
      blown_2min: 'Leading With 2:00 Left in P3 — Lost or Tied',
      comeback_2min: 'Trailing With 2:00 Left in P3 — Won or Tied',
    };
    const colLbl = listKey.includes('2min') ? 'At 2:00' : 'At 5:00';
    const scopeLbl = periodKey === 'playoffs' ? 'Playoffs (2024+)' : periodKey === 'all' ? 'All Games (2012-13+)' : 'Regular Season (2012-13+)';
    openModal(
      `
        <h3 class="modal-title">${esc(titles[listKey] || 'Late-Game Situations')}</h3>
        <p class="modal-sub">${esc(scopeLbl)} • ${rows.length} game${rows.length === 1 ? '' : 's'} — click any game for full box score</p>
      `,
      `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Date</th><th>Season</th><th>Type</th><th>Opponent</th><th class="num">${colLbl}</th><th class="num">Final</th></tr></thead>
            <tbody>
              ${rows.map((g) => `
                <tr class="clickable" data-open-game="${g.sid}:${g.gid}:${g.gt === 'P' ? 'playoff' : 'regular'}">
                  <td style="white-space:nowrap">${esc(g.d)}</td>
                  <td style="font-size:12px;color:var(--text-muted);white-space:nowrap">${esc(shortSeason(g.slbl))}</td>
                  <td>${g.gt === 'P' ? '<span class="badge badge-gold">PO</span>' : '<span class="badge badge-muted">Reg</span>'}</td>
                  <td><button class="link-btn" data-open-opp-team="${esc(g.opp)}">${esc(g.opp)}</button></td>
                  <td class="num" style="white-space:nowrap"><strong>${esc(g.at)}</strong></td>
                  <td class="num" style="white-space:nowrap">${esc(g.sc)} ${resultBadge(g.res)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `
    );
  }

  function openJerseyModal(jnum) {
    const jList = state.core.jersey_numbers || [];
    const item = jList.find((x) => x.jersey === String(jnum));
    if (!item) return;
    const spanStr = item.first_season.slice(0, 4) === item.last_season.slice(0, 4)
      ? item.first_season.slice(0, 4)
      : `${item.first_season.slice(0, 4)}–${item.last_season.slice(0, 4)}`;
    openModal(
      `
        <h3 class="modal-title">Blue Devils Jersey #${esc(item.jersey)} ${item.current_wearer ? `<span class="badge badge-w">Current: ${esc(item.current_wearer)}</span>` : ''}</h3>
        <p class="modal-sub">${item.players_count} player${item.players_count === 1 ? '' : 's'} • ${item.seasons_count} season${item.seasons_count === 1 ? '' : 's'} (${spanStr}) • Regular Season stats worn in #${esc(item.jersey)}</p>
      `,
      `
        <div class="grid grid-4 mb-16">
          <div class="kpi-card gold">
            <div class="kpi-label">Total Points in #${esc(item.jersey)}</div>
            <div class="kpi-value">${item.pts} Pts</div>
            <div class="kpi-detail">${item.g} G • ${item.a} A • ${item.ppg.toFixed(2)} P/G</div>
          </div>
          <div class="kpi-card">
            <div class="kpi-label">Games &amp; PIM</div>
            <div class="kpi-value">${item.gp} GP</div>
            <div class="kpi-detail">${item.pim} PIM across ${item.seasons_count} seasons</div>
          </div>
          <div class="kpi-card green">
            <div class="kpi-label">Top Scorer in #${esc(item.jersey)}</div>
            <div class="kpi-value" style="font-size:20px">${esc(item.top_scorer || '—')}</div>
            <div class="kpi-detail">${item.top_scorer_pts} Pts while wearing #${esc(item.jersey)}</div>
          </div>
          <div class="kpi-card purple">
            <div class="kpi-label">Most Games in #${esc(item.jersey)}</div>
            <div class="kpi-value" style="font-size:20px">${esc(item.most_gp_player || '—')}</div>
            <div class="kpi-detail">${item.most_gp_val} GP while wearing #${esc(item.jersey)}</div>
          </div>
        </div>

        <h4 style="margin:0 0 8px;color:var(--cyan)">Players Who Wore #${esc(item.jersey)} (${item.wearers.length}) <small style="color:var(--text-muted);font-weight:400">— stats strictly while wearing #${esc(item.jersey)}</small></h4>
        <div class="table-wrap mb-16">
          <table class="data-table">
            <thead><tr><th>Player</th><th>Span</th><th class="num">Seasons</th><th class="num">GP</th><th class="num">G</th><th class="num">A</th><th class="num">Pts</th><th class="num">P/G</th><th class="num">PIM</th></tr></thead>
            <tbody>
              ${item.wearers.map((w) => `
                <tr class="${w.is_current ? 'highlight-row' : ''}">
                  <td style="white-space:nowrap"><button class="link-btn" data-open-player="${esc(w.player_name)}">${esc(w.player_name)}</button>${w.is_current ? ' <span class="badge badge-w">CURRENT</span>' : ''}</td>
                  <td style="font-size:12px;color:var(--text-muted);white-space:nowrap">${w.first_season === w.last_season ? w.first_season.slice(0, 4) : `${w.first_season.slice(0, 4)}–${w.last_season.slice(0, 4)}`}</td>
                  <td class="num">${w.seasons}</td>
                  <td class="num">${w.gp}</td>
                  <td class="num">${w.g}</td>
                  <td class="num">${w.a}</td>
                  <td class="num"><strong style="color:var(--gold)">${w.pts}</strong></td>
                  <td class="num">${w.ppg.toFixed(2)}</td>
                  <td class="num">${w.pim}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <h4 style="margin:0 0 8px;color:var(--gold)">Season-by-Season Lineage of #${esc(item.jersey)} (${item.lineage.length})</h4>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Season</th><th>Player</th><th class="num">GP</th><th class="num">G</th><th class="num">A</th><th class="num">Pts</th><th class="num">PIM</th></tr></thead>
            <tbody>
              ${item.lineage.map((l) => `
                <tr class="${l.is_current ? 'highlight-row' : ''}">
                  <td style="white-space:nowrap"><button class="link-btn" data-open-season="${l.sid}">${esc(shortSeason(l.slbl))}</button></td>
                  <td style="white-space:nowrap"><button class="link-btn" data-open-player="${esc(l.player_name)}">${esc(l.player_name)}</button></td>
                  <td class="num">${l.gp}</td>
                  <td class="num">${l.g}</td>
                  <td class="num">${l.a}</td>
                  <td class="num"><strong>${l.pts}</strong></td>
                  <td class="num">${l.pim}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `
    );
  }

  function buildPreviewWatchFor(ng) {
    const bullets = [];
    const otd = ng.on_this_date || {};
    const otdSum = otd.summary || {};
    if (otdSum.gp > 0) {
      bullets.push({
        tag: `This Week (${otd.label})`,
        text: `All-time ${fmtRec(otdSum)} (${otdSum.pts_pct.toFixed(1)}%) in ${otdSum.gp} GP (${otdSum.gf} GF – ${otdSum.ga} GA)`,
      });
    }

    // Active player streaks
    const ps = state.core.player_streaks || {};
    const actPt = (ps.point || []).filter((s) => s.active);
    const actGl = (ps.goal || []).filter((s) => s.active);
    if (actPt.length) {
      const top = actPt[0];
      const matchGl = actGl.find((g) => g.player_name === top.player_name);
      const glTxt = matchGl ? ` & ${matchGl.length}-gm goal streak` : '';
      bullets.push({
        tag: 'Hot Streak',
        text: `${top.player_name}: ${top.length}-gm pt streak (${top.g}G-${top.a}A)${glTxt}`,
      });
    } else if (actGl.length) {
      const top = actGl[0];
      bullets.push({
        tag: 'Hot Streak',
        text: `${top.player_name}: ${top.length}-gm goal streak (${top.g}G)`,
      });
    }

    // Imminent milestones (including PIM + Chad GA milestones!)
    const chad = state.core.chad_ga_tracker;
    let chadPart = null;
    if (chad && chad.current_ga) {
      const curGa = chad.current_ga;
      const next50 = Math.ceil((curGa + 1) / 50) * 50;
      const remGa = next50 - curGa;
      if (remGa <= 25) {
        chadPart = `#CHAD${curGa} (${remGa} GA to ${next50.toLocaleString()})`;
      }
    }
    const mwItems = (state.core.milestones_watch && state.core.milestones_watch.items) || [];
    const closeMs = mwItems.filter((m) => m.remaining <= 4).slice(0, chadPart ? 3 : 4);
    const msParts = closeMs.map((m) => {
      const first = m.player_name.split(' ')[0];
      const unit = m.stat === 'Goals' ? 'G' : m.stat === 'Assists' ? 'A' : m.stat === 'Points' ? 'Pts' : m.stat === 'PIM' ? 'PIM' : m.stat;
      return `${first} ${m.remaining} ${unit} to ${m.target}`;
    });
    if (chadPart) msParts.push(chadPart);
    if (msParts.length) {
      bullets.push({
        tag: 'Milestones',
        text: msParts.join(' • '),
      });
    }

    // Calendar-year watch (especially late in the year, Nov/Dec)
    const yrNum = ng.date_iso ? Number(ng.date_iso.slice(0, 4)) : null;
    const moNum = ng.date_iso ? Number(ng.date_iso.slice(5, 7)) : null;
    const yrRows = (state.core.splits && state.core.splits.by_year && state.core.splits.by_year.regular) || [];
    const curYr = yrNum ? yrRows.find((r) => r.year === yrNum) : null;
    if (curYr && moNum >= 11) {
      const prevBestGf = Math.max(...yrRows.filter((r) => r.year !== yrNum).map((r) => r.gf), 0);
      const gfDiff = prevBestGf - curYr.gf;
      let extra = '';
      if (gfDiff >= 0 && gfDiff <= 15) extra = ` (${gfDiff + 1}G shy of ${prevBestGf} GF record)`;
      else if (curYr.gf > prevBestGf) extra = ` (franchise-record GF!)`;
      bullets.push({
        tag: `${yrNum} Record`,
        text: `${fmtRec(curYr)} (${curYr.pts_pct.toFixed(1)}%), ${curYr.gf} GF${extra}`,
      });
    }

    return bullets.slice(0, 4);
  }

  function buildPreviewShareText(ng) {
    const bd = ng.bd_standing;
    const opp = ng.opp_standing;
    const h2h = ng.opp_h2h;
    const lines = [
      `GAME DAY — Blue Devils ${ng.is_home ? 'vs.' : '@'} ${ng.opponent}`,
      `${ng.date_display} • ${ng.time_display} • ${ng.rink} (${ng.is_home ? 'Home' : 'Away'})`,
    ];
    if (bd && opp) {
      lines.push(`Standings: #${bd.pos} BD (${bd.w}-${bd.l}-${bd.t}, ${bd.pts} pts) vs #${opp.pos} ${ng.opponent} (${opp.w}-${opp.l}-${opp.t}, ${opp.pts} pts)`);
    }
    if (h2h) {
      const mtgs = (ng.season_meetings || []).map((m) => `${m.sc} ${m.res}`).join(', ');
      lines.push(`H2H: ${fmtRec(h2h)} (${h2h.pts_pct.toFixed(1)}%)${mtgs ? ` • This season: ${mtgs}` : ''}`);
    }
    buildPreviewWatchFor(ng).forEach((b) => lines.push(`${b.tag}: ${b.text}`));
    lines.push('https://lselorio.github.io/tnhl-bluedevils-stats/');
    return lines.join('\n');
  }

  async function renderGamePreviewCanvas(ng) {
    if (document.fonts && document.fonts.ready) {
      try { await document.fonts.ready; } catch (_) {}
    }
    const W = 1080;
    const H = 1350;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    const rrect = (x, y, w, h, r) => {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    };

    const fitText = (text, maxW, fontSpecFn, startPx, minPx = 16) => {
      let sz = startPx;
      while (sz > minPx) {
        ctx.font = fontSpecFn(sz);
        if (ctx.measureText(text).width <= maxW) break;
        sz -= 2;
      }
      ctx.font = fontSpecFn(sz);
      let out = text;
      while (out.length > 4 && ctx.measureText(out).width > maxW) {
        out = out.slice(0, -2) + '…';
      }
      return { text: out, size: sz };
    };

    // 1. Background gradient & subtle top glow
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, '#091429');
    bgGrad.addColorStop(0.5, '#0b1830');
    bgGrad.addColorStop(1, '#060d1b');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const glow = ctx.createRadialGradient(W * 0.5, 160, 20, W * 0.5, 160, 560);
    glow.addColorStop(0, 'rgba(37, 99, 235, 0.28)');
    glow.addColorStop(1, 'rgba(37, 99, 235, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, 650);

    // Outer accent frame
    rrect(18, 18, W - 36, H - 36, 22);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const PAD = 50;
    const CW = W - PAD * 2;

    // 2. Top Header: Logo + GAME DAY PREVIEW + HOME/AWAY pill
    const logoImg = await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = 'assets/bluedevils_logo.png';
    });
    if (logoImg) {
      ctx.drawImage(logoImg, PAD, 46, 86, 86);
    }
    const hdrX = logoImg ? PAD + 104 : PAD;
    ctx.fillStyle = '#38bdf8';
    ctx.font = '800 42px "Barlow Condensed", sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText('GAME DAY PREVIEW', hdrX, 50);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 21px "Inter", sans-serif';
    ctx.fillText(`${(ng.season_label || '').toUpperCase()}  •  ${(ng.division_name || '').toUpperCase()}`, hdrX, 98);

    // HOME / AWAY pill on top right
    const haLabel = ng.is_home ? 'HOME' : 'AWAY';
    const pillW = 116;
    const pillH = 44;
    rrect(W - PAD - pillW, 64, pillW, pillH, 22);
    ctx.fillStyle = ng.is_home ? 'rgba(37, 99, 235, 0.35)' : 'rgba(148, 163, 184, 0.18)';
    ctx.fill();
    ctx.strokeStyle = ng.is_home ? '#38bdf8' : '#64748b';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = ng.is_home ? '#e0f2fe' : '#cbd5e1';
    ctx.font = '800 22px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(haLabel, W - PAD - pillW / 2, 64 + pillH / 2 + 1);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';

    // 3. Hero Matchup Banner
    const heroY = 156;
    const heroH = 186;
    const heroGrad = ctx.createLinearGradient(PAD, heroY, PAD + CW, heroY + heroH);
    heroGrad.addColorStop(0, '#13274d');
    heroGrad.addColorStop(1, '#0c1932');
    rrect(PAD, heroY, CW, heroH, 18);
    ctx.fillStyle = heroGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.38)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Left royal-blue accent bar
    rrect(PAD, heroY, 10, heroH, 5);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();

    const sep = ng.is_home ? 'vs' : '@';
    const matchupStr = `BLUE DEVILS  ${sep}  ${(ng.opponent || '').toUpperCase()}`;
    const fittedMatch = fitText(matchupStr, CW - 64, (s) => `800 ${s}px "Barlow Condensed", sans-serif`, 72, 38);
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.fillText(fittedMatch.text, W / 2, heroY + 32);

    // Date • Time • Rink bar
    const whenStr = `${(ng.date_display || '').toUpperCase()}   •   ${(ng.time_display || '').toUpperCase()}   •   ${(ng.rink || '').toUpperCase()}`;
    const fittedWhen = fitText(whenStr, CW - 56, (s) => `700 ${s}px "Inter", sans-serif`, 25, 16);
    ctx.fillStyle = '#fbbf24';
    ctx.fillText(fittedWhen.text, W / 2, heroY + 126);
    ctx.textAlign = 'left';

    // 4. Tale of the Tape (2 side-by-side boxes)
    const tapeY = 364;
    const tapeH = 166;
    const colGap = 20;
    const colW = (CW - colGap) / 2;

    const drawTapeBox = (x, title, st, accent) => {
      rrect(x, tapeY, colW, tapeH, 16);
      ctx.fillStyle = 'rgba(15, 28, 54, 0.85)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(51, 80, 128, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Top accent strip
      rrect(x, tapeY, colW, 6, 3);
      ctx.fillStyle = accent;
      ctx.fill();

      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 18px "Inter", sans-serif';
      const ftTitle = fitText(title.toUpperCase(), colW - 44, (s) => `700 ${s}px "Inter", sans-serif`, 18, 13);
      ctx.fillText(ftTitle.text, x + 22, tapeY + 22);

      if (st) {
        const recStr = `#${st.pos}/${st.teams}  •  ${st.w}-${st.l}-${st.t}`;
        ctx.fillStyle = '#f8fafc';
        ctx.font = '800 46px "Barlow Condensed", sans-serif';
        ctx.fillText(recStr, x + 22, tapeY + 52);

        const diffSign = st.diff > 0 ? `+${st.diff}` : String(st.diff);
        ctx.fillStyle = '#cbd5e1';
        ctx.font = '600 20px "Inter", sans-serif';
        ctx.fillText(`${st.pts} Pts  •  ${st.gf} GF – ${st.ga} GA (${diffSign})`, x + 22, tapeY + 118);
      } else {
        ctx.fillStyle = '#64748b';
        ctx.font = '600 22px "Inter", sans-serif';
        ctx.fillText('Standings unavailable', x + 22, tapeY + 72);
      }
    };

    drawTapeBox(PAD, 'Blue Devils', ng.bd_standing, '#3b82f6');
    drawTapeBox(PAD + colW + colGap, ng.opponent || 'Opponent', ng.opp_standing, '#38bdf8');

    // 5. Head-to-Head & Season Series Strip
    const h2hY = 552;
    const h2hH = 148;
    rrect(PAD, h2hY, CW, h2hH, 16);
    ctx.fillStyle = 'rgba(13, 24, 46, 0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(51, 80, 128, 0.65)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const oh2h = ng.opp_h2h;
    const h2hTxt = oh2h
      ? `ALL-TIME H2H:  ${fmtRec(oh2h)}  (${oh2h.pts_pct.toFixed(1)}% • ${oh2h.gf}-${oh2h.ga})`
      : 'ALL-TIME H2H:  FIRST-EVER MEETING!';
    const mtgs = ng.season_meetings || [];
    const mtgTxt = mtgs.length
      ? `THIS SEASON:  ${mtgs.map((m) => `${m.d.slice(5)}: ${m.sc} ${m.res}`).join('  •  ')}`
      : 'THIS SEASON:  First meeting';
    const threat = ng.opp_top_scorer;
    const threatTxt = threat
      ? `TOP THREAT VS BD:  ${threat.player_name} — ${threat.pts} Pts (${threat.g}G-${threat.a}A) in ${threat.gp} GP`
      : 'TOP THREAT VS BD:  No prior boxscore history';

    const drawH2hLine = (y, label, val, valCol) => {
      ctx.font = '700 18px "Inter", sans-serif';
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(label, PAD + 24, y);
      const lw = ctx.measureText(label).width + 12;
      const ft = fitText(val, CW - 48 - lw, (s) => `700 ${s}px "Inter", sans-serif`, 21, 15);
      ctx.fillStyle = valCol;
      ctx.fillText(ft.text, PAD + 24 + lw, y - 2);
    };
    drawH2hLine(h2hY + 24, 'ALL-TIME H2H:', oh2h ? `${fmtRec(oh2h)} (${oh2h.pts_pct.toFixed(1)}% • ${oh2h.gf}–${oh2h.ga} GF-GA)` : 'First-ever meeting!', '#f8fafc');
    drawH2hLine(h2hY + 66, 'THIS SEASON:', mtgs.length ? mtgs.map((m) => `${m.d.slice(5)}: ${m.sc} ${m.res}`).join('  •  ') : 'First meeting this season', '#34d399');
    drawH2hLine(h2hY + 108, 'TOP THREAT:', threat ? `${threat.player_name} — ${threat.pts} Pts (${threat.g}G-${threat.a}A) in ${threat.gp} GP` : 'No prior boxscore history', '#fbbf24');

    // 6. 4-Tile Trivia Grid (2x2)
    const tvY = 722;
    const tvH = 100;
    const tvGap = 18;
    const tv = ng.trivia || {};
    const timeStat = tv.time_exact || tv.time_hour;
    const tiles = [
      { lbl: timeStat ? `AT ${timeStat.label}` : `AT ${ng.time_display}`, rec: timeStat },
      { lbl: `AT ${ng.rink}`, rec: tv.rink },
      { lbl: ng.is_home ? 'HOME RECORD (REG)' : 'AWAY RECORD (REG)', rec: tv.home_away },
      { lbl: tv.month ? `IN ${tv.month.label} (REG)` : 'MONTH RECORD', rec: tv.month },
    ];
    tiles.forEach((t, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const tx = PAD + col * (colW + colGap);
      const ty = tvY + row * (tvH + tvGap);
      rrect(tx, ty, colW, tvH, 14);
      ctx.fillStyle = 'rgba(15, 26, 48, 0.85)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(51, 80, 128, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 16px "Inter", sans-serif';
      const ftL = fitText(t.lbl.toUpperCase(), colW - 36, (s) => `700 ${s}px "Inter", sans-serif`, 16, 12);
      ctx.fillText(ftL.text, tx + 20, ty + 14);

      if (t.rec && t.rec.gp) {
        const valCol = t.rec.pts_pct >= 50 ? '#34d399' : t.rec.pts_pct < 40 ? '#f87171' : '#f8fafc';
        ctx.fillStyle = valCol;
        ctx.font = '800 34px "Barlow Condensed", sans-serif';
        ctx.fillText(`${t.rec.w}-${t.rec.l}-${t.rec.t}  (${t.rec.pts_pct.toFixed(1)}%)`, tx + 20, ty + 38);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '500 16px "Inter", sans-serif';
        ctx.fillText(`${t.rec.gp} GP  •  ${t.rec.gf_pg.toFixed(1)} GF / ${t.rec.ga_pg.toFixed(1)} GA`, tx + 20, ty + 74);
      } else {
        ctx.fillStyle = '#64748b';
        ctx.font = '600 22px "Inter", sans-serif';
        ctx.fillText('No prior games', tx + 20, ty + 46);
      }
    });

    // 7. "WATCH FOR" Auto-Generated Storylines Box
    const wfY = 960;
    const wfH = 304;
    rrect(PAD, wfY, CW, wfH, 16);
    ctx.fillStyle = 'rgba(15, 28, 54, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.42)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#fbbf24';
    ctx.font = '800 26px "Barlow Condensed", sans-serif';
    ctx.fillText('WATCH FOR', PAD + 24, wfY + 18);

    const bullets = buildPreviewWatchFor(ng);
    let by = wfY + 62;
    const rowStep = bullets.length <= 3 ? 72 : 58;
    bullets.forEach((b) => {
      // Gold bullet dot
      ctx.beginPath();
      ctx.arc(PAD + 32, by + 13, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#38bdf8';
      ctx.fill();

      const tagStr = `${b.tag}:`;
      ctx.font = '700 20px "Inter", sans-serif';
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(tagStr, PAD + 48, by);
      const tw = ctx.measureText(tagStr).width + 10;

      const ft = fitText(b.text, CW - 76 - tw, (s) => `500 ${s}px "Inter", sans-serif`, 20, 14);
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText(ft.text, PAD + 48 + tw, by);
      by += rowStep;
    });

    // 8. Footer watermark
    ctx.fillStyle = '#64748b';
    ctx.font = '600 18px "Inter", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('BLUE DEVILS STATS HUB   •   lselorio.github.io/tnhl-bluedevils-stats', W / 2, H - 56);
    ctx.textAlign = 'left';

    return canvas;
  }

  async function openSharePreviewModal(gameId) {
    const ng = (state.core.upcoming_games || []).find((g) => String(g.game_id) === String(gameId));
    if (!ng) return;
    openModal(
      `
        <h3 class="modal-title">Shareable Game Preview — ${esc(ng.date_short)}</h3>
        <p class="modal-sub">Blue Devils ${ng.is_home ? 'vs.' : '@'} ${esc(ng.opponent)} • ${esc(ng.time_display)} • ${esc(ng.rink)}</p>
      `,
      `<div style="text-align:center;padding:30px;color:var(--text-muted)">Rendering graphic…</div>`
    );

    const canvas = await renderGamePreviewCanvas(ng);
    const dataUrl = canvas.toDataURL('image/png');
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    const filename = `bluedevils-preview-${ng.date_iso || 'next'}.png`;
    const file = blob ? new File([blob], filename, { type: 'image/png' }) : null;
    const canNativeShare = !!(file && navigator.canShare && navigator.canShare({ files: [file] }));
    const canCopyImg = !!(blob && navigator.clipboard && window.ClipboardItem);

    const body = document.getElementById('modal-body');
    body.innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:center;gap:14px">
        <img src="${dataUrl}" alt="Game Day Preview Graphic" style="max-height:62vh;max-width:100%;width:auto;border-radius:12px;border:1px solid var(--border-light);box-shadow:0 12px 32px rgba(0,0,0,0.45)" />
        <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:8px;width:100%">
          ${canNativeShare ? `<button type="button" class="pill-btn active" id="sp-share-btn" style="padding:8px 16px;font-size:13px">Share to WhatsApp 📤</button>` : ''}
          ${canCopyImg ? `<button type="button" class="pill-btn ${!canNativeShare ? 'active' : ''}" id="sp-copy-img-btn" style="padding:8px 16px;font-size:13px">Copy Image 📋</button>` : ''}
          <button type="button" class="pill-btn" id="sp-dl-btn" style="padding:8px 16px;font-size:13px">Download PNG ⬇</button>
          <button type="button" class="pill-btn" id="sp-copy-txt-btn" style="padding:8px 16px;font-size:13px">Copy Short Text 📝</button>
        </div>
        <div id="sp-status" style="font-size:12px;color:#34d399;min-height:18px"></div>
      </div>
    `;

    const setStatus = (msg, isErr = false) => {
      const st = document.getElementById('sp-status');
      if (st) {
        st.style.color = isErr ? '#f87171' : '#34d399';
        st.textContent = msg;
      }
    };

    const shareBtn = document.getElementById('sp-share-btn');
    if (shareBtn && file) {
      shareBtn.addEventListener('click', async () => {
        try {
          await navigator.share({
            files: [file],
            title: `Blue Devils ${ng.is_home ? 'vs.' : '@'} ${ng.opponent}`,
            text: `Game Day — ${ng.date_display}, ${ng.time_display} @ ${ng.rink}`,
          });
          setStatus('Shared!');
        } catch (err) {
          if (err && err.name !== 'AbortError') setStatus('Share cancelled or unavailable — try Download PNG.', true);
        }
      });
    }

    const copyImgBtn = document.getElementById('sp-copy-img-btn');
    if (copyImgBtn && blob) {
      copyImgBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          setStatus('Image copied to clipboard — paste right into WhatsApp!');
        } catch (_) {
          setStatus('Clipboard image copy blocked by browser — use Download PNG.', true);
        }
      });
    }

    const dlBtn = document.getElementById('sp-dl-btn');
    if (dlBtn) {
      dlBtn.addEventListener('click', () => {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setStatus(`Saved ${filename}`);
      });
    }

    const copyTxtBtn = document.getElementById('sp-copy-txt-btn');
    if (copyTxtBtn) {
      copyTxtBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(buildPreviewShareText(ng));
          setStatus('Short text summary copied to clipboard!');
        } catch (_) {
          setStatus('Could not copy text automatically.', true);
        }
      });
    }
  }

  function openWeekSkatersModal(gameId, sortCol = 'p', sortDir = 'desc') {
    const ug = (state.core.upcoming_games || []).find((g) => String(g.game_id) === String(gameId));
    if (!ug || !ug.on_this_date || !ug.on_this_date.skaters || !ug.on_this_date.skaters.length) return;
    const otd = ug.on_this_date;
    const rows = [...otd.skaters].map((r) => ({ ...r, ppg: r.gp ? r.p / r.gp : 0 }));
    const mult = sortDir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      if (sortCol === 'n') return mult * a.n.localeCompare(b.n);
      const diff = (a[sortCol] - b[sortCol]) * mult;
      return diff !== 0 ? diff : ((b.p - a.p) || (b.g - a.g) || (b.gp - a.gp) || a.n.localeCompare(b.n));
    });
    const thBtn = (col, lbl, cls = 'num') => {
      const active = sortCol === col;
      const arrow = active ? (sortDir === 'desc' ? ' ▼' : ' ▲') : '';
      return `<th class="${cls} sortable ${active ? 'sort-active' : ''}" data-wk-sort="${col}">${lbl}${arrow}</th>`;
    };
    openModal(
      `
        <h3 class="modal-title">This Week in History (${esc(otd.label)}) — All Skaters</h3>
        <p class="modal-sub">${rows.length} Blue Devils players across ${otd.bs_gp || otd.games.length} boxscore game${(otd.bs_gp || otd.games.length) === 1 ? '' : 's'} (incl. goalies) • Click headers to sort</p>
      `,
      `
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th class="num">#</th>
                ${thBtn('n', 'Player', '')}
                ${thBtn('gp', 'GP')}
                ${thBtn('g', 'G')}
                ${thBtn('a', 'A')}
                ${thBtn('p', 'Pts')}
                ${thBtn('ppg', 'P/G')}
                ${thBtn('pim', 'PIM')}
              </tr>
            </thead>
            <tbody>
              ${rows.map((r, i) => `
                <tr>
                  <td class="num" style="color:var(--text-muted)">${i + 1}</td>
                  <td><button class="link-btn" data-open-player="${esc(r.n)}">${esc(r.n)}</button></td>
                  <td class="num">${r.gp}</td>
                  <td class="num" style="${r.g > 0 ? 'color:#34d399;font-weight:600' : 'color:var(--text-dim)'}">${r.g}</td>
                  <td class="num">${r.a}</td>
                  <td class="num"><strong style="color:var(--cyan)">${r.p}</strong></td>
                  <td class="num" style="color:var(--text-muted)">${r.ppg.toFixed(2)}</td>
                  <td class="num" style="color:var(--text-muted)">${r.pim}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `
    );
    document.querySelectorAll('#modal-body [data-wk-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const col = th.dataset.wkSort;
        const nextDir = (col === sortCol && sortDir === 'desc') ? 'asc' : (col === 'n' && col !== sortCol ? 'asc' : 'desc');
        openWeekSkatersModal(gameId, col, nextDir);
      });
    });
  }

  function openHatTricksModal(playerName, scope = 'all') {
    const bg = state.core.best_games && state.core.best_games[scope];
    const rows = ((bg && bg.hat_tricks) || []).filter((r) => r.player_name === playerName);
    if (!rows.length) return;
    const scopeLbl = scope === 'playoffs' ? 'Playoffs (2024+)' : scope === 'regular' ? 'Regular Season' : 'All Games';
    const totG = rows.reduce((s, r) => s + r.g, 0);
    const totP = rows.reduce((s, r) => s + r.pts, 0);
    const maxG = Math.max(...rows.map((r) => r.g));
    openModal(
      `
        <h3 class="modal-title">${esc(playerName)} — Hat Tricks (${rows.length})</h3>
        <p class="modal-sub">${esc(scopeLbl)} • ${totG} Goals, ${totP} Pts across ${rows.length} hat trick${rows.length === 1 ? '' : 's'} (Best: ${maxG}G) • Click any game for box score</p>
      `,
      `
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Date</th><th class="num">G</th><th class="num">A</th><th class="num">Pts</th><th>Opponent</th><th class="num">Final</th><th>Rink</th></tr></thead>
            <tbody>
              ${rows.map((r) => {
                const gCol = r.g >= 5 ? '#fbbf24' : r.g === 4 ? 'var(--cyan)' : '#34d399';
                return `
                  <tr class="clickable" data-open-game="${r.season_id}:${r.game_id}:${r.game_type}">
                    <td style="white-space:nowrap">${esc(r.date_iso)}${r.game_type === 'playoff' ? ' <span class="badge badge-gold">PO</span>' : ''}</td>
                    <td class="num"><strong style="color:${gCol}">${r.g}G</strong></td>
                    <td class="num">${r.a}</td>
                    <td class="num"><strong>${r.pts}</strong></td>
                    <td><button class="link-btn" data-open-opp-team="${esc(r.opponent)}">${esc(r.opponent)}</button></td>
                    <td class="num" style="white-space:nowrap">${r.bd_score}-${r.opp_score} ${resultBadge(r.result)}</td>
                    <td style="font-size:12px;color:var(--text-muted)" title="${esc(r.rink)}">${esc(shortRink(r.rink) || '—')}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `
    );
  }

  // ---- Global Event Delegation ----
  document.addEventListener('click', (e) => {
    const gwgBtn = e.target.closest('[data-open-gwg]');
    if (gwgBtn) {
      e.stopPropagation();
      const [pname, flt, sid] = gwgBtn.dataset.openGwg.split('|');
      openPlayerModal(pname, { view: 'gwg', filter: flt || 'all', seasonId: sid || null });
      return;
    }
    const stGoalBtn = e.target.closest('[data-open-st-goal]');
    if (stGoalBtn) {
      e.stopPropagation();
      const [pname, view, flt, sid] = stGoalBtn.dataset.openStGoal.split('|');
      openPlayerModal(pname, { view: view || 'ppg', filter: flt || 'all', seasonId: sid || null });
      return;
    }
    const playerBtn = e.target.closest('[data-open-player]');
    if (playerBtn) {
      e.stopPropagation();
      openPlayerModal(playerBtn.dataset.openPlayer);
      return;
    }
    const oppTeamBtn = e.target.closest('[data-open-opp-team]');
    if (oppTeamBtn) {
      e.stopPropagation();
      openOpponentTeamModal(oppTeamBtn.dataset.openOppTeam);
      return;
    }
    const oppGoalieBtn = e.target.closest('[data-open-opp-goalie]');
    if (oppGoalieBtn) {
      e.stopPropagation();
      openOpponentGoalieModal(oppGoalieBtn.dataset.openOppGoalie);
      return;
    }
    const oppBtn = e.target.closest('[data-open-opp]');
    if (oppBtn) {
      e.stopPropagation();
      openOpponentPlayerModal(oppBtn.dataset.openOpp);
      return;
    }
    const refBtn = e.target.closest('[data-open-ref]');
    if (refBtn) {
      e.stopPropagation();
      openRefereeModal(refBtn.dataset.openRef);
      return;
    }
    const seasonBtn = e.target.closest('button[data-open-season]');
    if (seasonBtn) {
      e.stopPropagation();
      closeModal();
      switchTab('season', seasonBtn.dataset.openSeason);
      return;
    }
    const streakRow = e.target.closest('[data-open-streak]');
    if (streakRow) {
      const [sm, cat, idx] = streakRow.dataset.openStreak.split(':');
      openStreakModal(sm, cat, idx);
      return;
    }
    const pStreakRow = e.target.closest('[data-open-pstreak]');
    if (pStreakRow) {
      const [cat, idx] = pStreakRow.dataset.openPstreak.split(':');
      openPlayerStreakModal(cat, idx);
      return;
    }
    const lateBtn = e.target.closest('[data-open-late]');
    if (lateBtn) {
      e.stopPropagation();
      const [pk, lk] = lateBtn.dataset.openLate.split(':');
      openLateGamesModal(pk, lk);
      return;
    }
    const jerseyEl = e.target.closest('[data-open-jersey]');
    if (jerseyEl) {
      e.stopPropagation();
      openJerseyModal(jerseyEl.dataset.openJersey);
      return;
    }
    const sharePrevBtn = e.target.closest('[data-open-share-preview]');
    if (sharePrevBtn) {
      e.stopPropagation();
      openSharePreviewModal(sharePrevBtn.dataset.openSharePreview);
      return;
    }
    const wkSkBtn = e.target.closest('[data-open-week-skaters]');
    if (wkSkBtn) {
      e.stopPropagation();
      const [gid, col] = wkSkBtn.dataset.openWeekSkaters.split('|');
      openWeekSkatersModal(gid, col || 'p', 'desc');
      return;
    }
    const htBtn = e.target.closest('[data-open-ht]');
    if (htBtn) {
      e.stopPropagation();
      const [pname, sc] = htBtn.dataset.openHt.split('|');
      openHatTricksModal(pname, sc || 'all');
      return;
    }
    const gameEl = e.target.closest('[data-open-game]');
    if (gameEl) {
      const [sid, gid, gtype] = gameEl.dataset.openGame.split(':');
      openBoxScoreModal(sid, gid, gtype);
      return;
    }
    const seasonEl = e.target.closest('[data-open-season]');
    if (seasonEl) {
      closeModal();
      switchTab('season', seasonEl.dataset.openSeason);
      return;
    }
  });

  // ---- Init ----
  async function init() {
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });
    document.getElementById('brand-home').addEventListener('click', () => switchTab('overview'));
    document.getElementById('modal-close').addEventListener('click', closeModal);
    document.getElementById('modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modal-backdrop') closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });
    window.addEventListener('hashchange', () => {
      const { tab, seasonId } = parseHash();
      switchTab(tab, seasonId);
    });

    // Floating "↑ Tabs" button on mobile after scrolling down
    const topBtn = document.getElementById('mobile-top-btn');
    if (topBtn) {
      const syncTopBtn = () => {
        topBtn.classList.toggle('hidden', window.scrollY < 320);
      };
      window.addEventListener('scroll', syncTopBtn, { passive: true });
      topBtn.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
      syncTopBtn();
    }

    try {
      await loadCore();
      document.getElementById('loading-state').classList.add('hidden');
      renderHeaderMeta();
      const { tab, seasonId } = parseHash();
      switchTab(tab, seasonId);
    } catch (err) {
      document.getElementById('loading-state').innerHTML = `
        <p style="color:#f87171"><strong>Could not load dashboard data.</strong></p>
        <p style="font-size:12px">If opening locally, serve the <code>docs/</code> folder with <code>python3 -m http.server 8000 --directory docs</code> (browsers block fetch() on raw file:// URLs).</p>
        <pre style="font-size:11px;color:#8ea3c7">${esc(err.message)}</pre>
      `;
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
