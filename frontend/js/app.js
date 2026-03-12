// SolAlpha Trading Terminal — Dashboard Application
(function() {
  'use strict';

  const S = {
    tokens: [], signals: [], trades: [],
    portfolio: { openPositions: 0, totalValue: 0, totalPnlUsd: 0, positions: [] },
    activity: [], stats: null, ws: null, wsOk: false, tab: 'discover'
  };

  // === WebSocket ===
  function wsConnect() {
    const url = `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}`;
    S.ws = new WebSocket(url);
    S.ws.onopen = () => { S.wsOk = true; wsStatus(true); agentPill(true, 'Connected'); };
    S.ws.onclose = () => { S.wsOk = false; wsStatus(false); agentPill(false, 'Offline'); setTimeout(wsConnect, 3000); };
    S.ws.onerror = () => {};
    S.ws.onmessage = e => { try { handle(JSON.parse(e.data)); } catch {} };
  }

  function handle(m) {
    switch (m.type) {
      case 'init':
        S.tokens = m.data.tokens || [];
        S.signals = m.data.signals || [];
        S.portfolio = m.data.portfolio || S.portfolio;
        S.stats = m.data.stats || null;
        S.activity = m.data.activity || [];
        renderAll();
        break;
      case 'tokens': S.tokens = m.data || []; renderTokens(); break;
      case 'signals': S.signals = m.data || []; renderSignals(); updateMetrics(); break;
      case 'portfolio': S.portfolio = m.data || S.portfolio; renderPositions(); updateMetrics(); break;
      case 'stats': S.stats = m.data || null; updateMetrics(); break;
      case 'activity': S.activity.unshift(m.data); if (S.activity.length > 150) S.activity.length = 150; renderActivity(); break;
      case 'trades': S.trades = m.data || []; renderHistory(); break;
      case 'trade-result': break;
    }
  }

  // === Renderers ===
  function renderAll() { updateMetrics(); renderTokens(); renderSignals(); renderPositions(); renderHistory(); renderActivity(); }

  function updateMetrics() {
    if (!S.stats) return;
    const { agent, trading, portfolio } = S.stats;
    const pnl = trading.totalPnlUsd || 0;
    const el = document.getElementById('m-pnl');
    if (el) {
      el.textContent = (pnl >= 0 ? '+' : '') + '$' + Math.abs(pnl).toFixed(2);
      el.className = 'metric-value ' + (pnl > 0 ? 'positive' : pnl < 0 ? 'negative' : 'neutral');
    }
    setText('m-positions', portfolio.openPositions || 0);
    setText('m-winrate', trading.winRate || '—');
    setText('m-discovered', agent.totalTokensDiscovered || 0);
    setText('m-signals', agent.activeSignals || 0);
    const btn = document.getElementById('btn-toggle');
    if (btn) btn.textContent = agent.isRunning ? 'Stop' : 'Start';
    if (agent.isRunning) agentPill(true, 'Running');

    // Update AMG badge
    const amgStatus = document.getElementById('amg-status');
    if (amgStatus) amgStatus.textContent = agent.isRunning ? 'ACTIVE' : 'IDLE';

    // Update pipeline strip
    const discovered = agent.totalTokensDiscovered || 0;
    const signals = agent.activeSignals || 0;
    const buySignals = S.signals.filter(s => s.signal === 'BUY').length;
    const trades = trading.totalTrades || 0;
    const profitVal = pnl;

    setText('pipe-scan-n', discovered);
    setText('pipe-analyze-n', signals);
    setText('pipe-signal-n', buySignals);
    setText('pipe-trade-n', trades);
    setText('pipe-profit-n', (profitVal >= 0 ? '+' : '') + '$' + Math.abs(profitVal).toFixed(2));

    // Light up active pipeline steps
    const steps = ['scan', 'analyze', 'signal', 'trade', 'profit'];
    const counts = [discovered, signals, buySignals, trades, profitVal !== 0 ? 1 : 0];
    steps.forEach((step, i) => {
      const el = document.getElementById('pipe-' + step);
      if (el) el.classList.toggle('active', counts[i] > 0);
    });
  }

  // --- Tokens Table ---
  function renderTokens() {
    const body = document.getElementById('tokens-body');
    if (!body) return;
    const q = (document.getElementById('search-tokens')?.value || '').toLowerCase();
    let list = S.tokens;
    if (q) list = list.filter(t => (t.name||'').toLowerCase().includes(q) || (t.symbol||'').toLowerCase().includes(q));
    setText('token-count', list.length + ' tokens');
    if (!list.length) { body.innerHTML = '<tr class="row-empty"><td colspan="11">Scanning…</td></tr>'; return; }
    body.innerHTML = list.slice(0, 50).map((t, i) => {
      const p1h = t.priceChange1h || 0;
      const p24h = t.priceChange24h || 0;
      const txns = t.txns1h || { buys: 0, sells: 0 };
      return `<tr>
        <td class="col-rank">${i + 1}</td>
        <td><div class="cell-token">
          <div class="token-icon-sm">${t.icon ? `<img src="${t.icon}" onerror="this.parentElement.textContent='🪙'">` : '🪙'}</div>
          <div><div class="token-sym">${esc(t.symbol || '???')}</div><div class="token-name-sub">${esc((t.name || '').slice(0, 16))}</div></div>
        </div></td>
        <td class="col-price">${fmtPrice(t.priceUsd)}</td>
        <td class="col-change ${p1h >= 0 ? 'val-positive' : 'val-negative'}">${fmtPct(p1h)}</td>
        <td class="col-change ${p24h >= 0 ? 'val-positive' : 'val-negative'}">${fmtPct(p24h)}</td>
        <td class="col-num">${fmtK(t.liquidity)}</td>
        <td class="col-num">${fmtK(t.volume24h)}</td>
        <td class="col-num">${fmtK(t.fdv)}</td>
        <td class="col-num"><span class="val-positive">${txns.buys||0}</span>/<span class="val-negative">${txns.sells||0}</span></td>
        <td class="col-age">${fmtAge(t.pairCreatedAt)}</td>
        <td class="col-link"><a class="link-ext" href="https://dexscreener.com/solana/${t.address}" target="_blank" rel="noopener">↗</a></td>
      </tr>`;
    }).join('');
  }

  // --- Signals Table ---
  function renderSignals() {
    const body = document.getElementById('signals-body');
    if (!body) return;
    const f = document.getElementById('filter-signal')?.value || 'all';
    let list = f === 'all' ? S.signals : S.signals.filter(s => s.signal === f);
    setText('signal-count', list.length + ' signals');
    if (!list.length) { body.innerHTML = '<tr class="row-empty"><td colspan="11">Analyzing…</td></tr>'; return; }
    body.innerHTML = list.map((s, i) => {
      const t = s.token || {};
      const p1h = t.priceChange1h || 0;
      const sigClass = s.signal === 'BUY' ? 'sig-buy' : s.signal === 'WATCH' ? 'sig-watch' : 'sig-avoid';
      const risk = s.riskScore || 0;
      const trend = s.trendingScore || 0;
      const combo = s.combinedScore || 0;
      const checks = s.checks || {};
      return `<tr>
        <td class="col-rank">${i + 1}</td>
        <td class="col-signal"><span class="sig-badge ${sigClass}">${s.signal}</span></td>
        <td><div class="cell-token">
          <div class="token-sym">${esc(s.symbol || '???')}</div>
        </div></td>
        <td class="col-price">${fmtPrice(t.priceUsd)}</td>
        <td class="col-change ${p1h >= 0 ? 'val-positive' : 'val-negative'}">${fmtPct(p1h)}</td>
        <td class="col-score">${scoreCell(risk)}</td>
        <td class="col-score">${scoreCell(trend)}</td>
        <td class="col-score">${scoreCell(combo)}</td>
        <td class="col-num">${fmtK(t.liquidity)}</td>
        <td class="col-checks">${checksHTML(checks)}</td>
        <td class="col-action">${s.signal === 'BUY' ? `<button class="btn-trade buy" onclick="solalpha.buy('${s.address}')">Buy</button>` : ''}</td>
      </tr>`;
    }).join('');
  }

  function scoreCell(v) {
    const c = v >= 70 ? 'var(--green)' : v >= 50 ? 'var(--yellow)' : 'var(--red)';
    return `<div class="score-mini"><div class="score-bar-mini"><div class="score-fill-mini" style="width:${Math.min(100,v)}%;background:${c}"></div></div><span class="score-num">${v}</span></div>`;
  }

  function checksHTML(checks) {
    if (!checks || !Object.keys(checks).length) return '<span class="check-tag">—</span>';
    const tags = [];
    const c = checks;
    if (c.liquidity) tags.push(ctag('LIQ', c.liquidity));
    if (c.volume) tags.push(ctag('VOL', c.volume));
    if (c.buySellBalance) tags.push(ctag('B/S', c.buySellBalance));
    if (c.securityAudit) tags.push(ctag('SEC', c.securityAudit));
    return `<div class="checks-row">${tags.join('')}</div>`;
  }

  function ctag(label, check) {
    const ratio = check.maxScore > 0 ? check.score / check.maxScore : 0;
    const cls = ratio >= 0.7 ? 'pass' : ratio >= 0.4 ? 'warn' : 'fail';
    return `<span class="check-tag ${cls}" title="${check.details || ''}">${label}:${check.score}/${check.maxScore}</span>`;
  }

  // --- Positions Table ---
  function renderPositions() {
    const body = document.getElementById('positions-body');
    if (!body) return;
    const pos = S.portfolio.positions || [];
    setText('pos-count', pos.length + ' open');
    if (!pos.length) { body.innerHTML = '<tr class="row-empty"><td colspan="8">No open positions</td></tr>'; return; }
    body.innerHTML = pos.map(p => {
      const pnl = p.pnlPercent || 0;
      const pnlUsd = p.pnlUsd || 0;
      const held = Date.now() - (p.entryTime || Date.now());
      return `<tr>
        <td><div class="cell-token"><span class="token-sym">${esc(p.symbol || '???')}</span></div></td>
        <td class="col-price">${fmtPrice(p.entryPrice)}</td>
        <td class="col-price">${fmtPrice(p.currentPrice)}</td>
        <td class="col-num">${p.amount} SOL</td>
        <td class="col-change ${pnl >= 0 ? 'val-positive' : 'val-negative'}">${fmtPct(pnl)}</td>
        <td class="col-num ${pnlUsd >= 0 ? 'val-positive' : 'val-negative'}">${pnlUsd >= 0 ? '+' : ''}$${Math.abs(pnlUsd).toFixed(4)}</td>
        <td class="col-age">${fmtDuration(held)}</td>
        <td class="col-action"><button class="btn-trade sell" onclick="solalpha.sell('${p.address}')">Sell</button></td>
      </tr>`;
    }).join('');
  }

  // --- History Table ---
  function renderHistory() {
    const body = document.getElementById('history-body');
    if (!body) return;
    setText('trade-count', S.trades.length + ' trades');
    if (!S.trades.length) { body.innerHTML = '<tr class="row-empty"><td colspan="7">No trades yet</td></tr>'; return; }
    body.innerHTML = S.trades.map(t => {
      const cls = t.type === 'BUY' ? 'sig-buy' : 'sig-sell';
      const pnl = t.pnlPercent || 0;
      const pnlUsd = t.pnlUsd || 0;
      return `<tr>
        <td class="col-age">${new Date(t.timestamp).toLocaleTimeString('en', {hour:'2-digit',minute:'2-digit'})}</td>
        <td class="col-signal"><span class="sig-badge ${cls}">${t.type}</span></td>
        <td><span class="token-sym">${esc(t.symbol || '???')}</span></td>
        <td class="col-price">${fmtPrice(t.entryPrice || t.exitPrice || 0)}</td>
        <td class="col-change ${pnl >= 0 ? 'val-positive' : 'val-negative'}">${t.type === 'SELL' ? fmtPct(pnl) : '—'}</td>
        <td class="col-num ${pnlUsd >= 0 ? 'val-positive' : 'val-negative'}">${t.type === 'SELL' ? ((pnlUsd >= 0 ? '+' : '') + '$' + Math.abs(pnlUsd).toFixed(4)) : '—'}</td>
        <td>${esc(t.reason || '')}</td>
      </tr>`;
    }).join('');
  }

  // --- Activity Feed ---
  function renderActivity() {
    const el = document.getElementById('activity-feed');
    if (!el) return;
    const f = document.getElementById('filter-activity')?.value || 'all';
    let list = f === 'all' ? S.activity : S.activity.filter(a => a.type === f);
    if (!list.length) { el.innerHTML = '<div class="activity-empty">Waiting for agent…</div>'; return; }
    el.innerHTML = list.slice(0, 80).map(a => {
      const t = new Date(a.timestamp).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
      return `<div class="act-item">
        <span class="act-time">${t}</span>
        <span class="act-tag ${a.type}">${a.type}</span>
        <span class="act-msg">${esc(a.message)}</span>
      </div>`;
    }).join('');
  }

  // === Helpers ===
  function setText(id, v) { const e = document.getElementById(id); if (e) e.textContent = v; }
  function esc(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }
  function fmtPct(v) { return (v >= 0 ? '+' : '') + v.toFixed(1) + '%'; }
  function fmtPrice(p) {
    if (!p || p === 0) return '$0';
    if (p < 0.000001) return '$' + p.toExponential(2);
    if (p < 0.01) return '$' + p.toFixed(8);
    if (p < 1) return '$' + p.toFixed(4);
    if (p < 10000) return '$' + p.toFixed(2);
    return '$' + p.toLocaleString('en', { maximumFractionDigits: 0 });
  }
  function fmtK(n) {
    if (!n) return '—';
    if (n >= 1e9) return '$' + (n/1e9).toFixed(1) + 'B';
    if (n >= 1e6) return '$' + (n/1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n/1e3).toFixed(1) + 'K';
    return '$' + n.toFixed(0);
  }
  function fmtAge(ts) {
    if (!ts) return '—';
    const ms = Date.now() - ts;
    return fmtDuration(ms);
  }
  function fmtDuration(ms) {
    const s = ms / 1000;
    if (s < 60) return Math.floor(s) + 's';
    if (s < 3600) return Math.floor(s / 60) + 'm';
    if (s < 86400) return (s / 3600).toFixed(1) + 'h';
    return (s / 86400).toFixed(1) + 'd';
  }

  function wsStatus(ok) {
    const d = document.getElementById('ws-dot');
    const l = document.getElementById('ws-label');
    if (d) d.className = 'ws-dot ' + (ok ? 'connected' : 'disconnected');
    if (l) l.textContent = ok ? 'Live' : 'Offline';
  }

  function agentPill(on, label) {
    const el = document.getElementById('agent-pill');
    if (el) {
      el.className = 'agent-pill' + (on ? ' online' : '');
      el.querySelector('.agent-label').textContent = label;
    }
  }

  // === Events ===
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      document.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
      document.getElementById('panel-' + btn.dataset.tab)?.classList.add('active');
      S.tab = btn.dataset.tab;
      renderAll();
    });
  });

  document.getElementById('btn-toggle')?.addEventListener('click', async () => {
    const running = S.stats?.agent?.isRunning;
    await fetch(running ? '/api/agent/stop' : '/api/agent/start', { method: 'POST' });
  });

  document.getElementById('search-tokens')?.addEventListener('input', renderTokens);
  document.getElementById('filter-signal')?.addEventListener('change', renderSignals);
  document.getElementById('filter-activity')?.addEventListener('change', renderActivity);

  // === Public API ===
  window.solalpha = {
    buy: addr => { if (S.ws && S.wsOk) S.ws.send(JSON.stringify({ action: 'manual-buy', address: addr })); },
    sell: addr => { if (S.ws && S.wsOk) S.ws.send(JSON.stringify({ action: 'manual-sell', address: addr })); }
  };

  // Fallback polling
  setInterval(async () => {
    if (S.wsOk) return;
    try {
      const [t, s, p, st, a] = await Promise.all([
        fetch('/api/tokens').then(r=>r.json()), fetch('/api/signals').then(r=>r.json()),
        fetch('/api/portfolio').then(r=>r.json()), fetch('/api/stats').then(r=>r.json()),
        fetch('/api/activity').then(r=>r.json())
      ]);
      S.tokens = t.data||[]; S.signals = s.data||[]; S.portfolio = p.data||S.portfolio;
      S.stats = st.data||null; S.activity = a.data||[]; renderAll();
    } catch {}
  }, 30000);

  wsConnect();
})();
