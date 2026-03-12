// Demo Trading Terminal — Client-side Application
(function() {
  'use strict';

  // === State ===
  const S = {
    ws: null,
    wsOk: false,
    tokens: [],
    signals: [],
    wallet: null,
    activity: [],
    moneyBuilder: { active: false },
    selectedToken: null,
    tradeSide: 'buy', // 'buy' or 'sell'
    rightTab: 'positions',
    priceHistory: [], // rolling price points for chart
    chartAnimId: null
  };

  // === WebSocket ===
  function wsConnect() {
    const url = `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}`;
    S.ws = new WebSocket(url);

    S.ws.onopen = () => {
      S.wsOk = true;
      wsStatus(true);
      // Request demo state
      wsSend({ action: 'demo-init' });
    };

    S.ws.onclose = () => {
      S.wsOk = false;
      wsStatus(false);
      setTimeout(wsConnect, 3000);
    };

    S.ws.onerror = () => {};

    S.ws.onmessage = (e) => {
      try { handleMessage(JSON.parse(e.data)); } catch {}
    };
  }

  function wsSend(data) {
    if (S.ws && S.wsOk) S.ws.send(JSON.stringify(data));
  }

  function handleMessage(m) {
    switch (m.type) {
      case 'demo-init':
        applyFullState(m.data);
        break;
      case 'demo-update':
        applyFullState(m.data);
        break;
      case 'demo-activity':
        S.activity.unshift(m.data);
        if (S.activity.length > 200) S.activity.length = 200;
        renderActivity();
        break;
      case 'demo-trade':
        // Trade event — data already included in next demo-update
        break;
      case 'demo-trade-result':
        // Individual trade result
        break;
      case 'demo-reset':
        S.activity = [];
        S.selectedToken = null;
        showNoToken();
        break;
      case 'demo-money-builder':
        S.moneyBuilder.active = m.data.active;
        renderMoneyBuilder();
        break;
      // Also listen for the main agent's data streams to populate tokens
      case 'init':
        // We get tokens from our own demo executor, but might also get agent data
        break;
    }
  }

  function applyFullState(data) {
    if (!data) return;
    S.wallet = data.wallet || S.wallet;
    S.tokens = data.tokens || S.tokens;
    S.signals = data.signals || S.signals;
    S.activity = data.activity || S.activity;
    S.moneyBuilder = data.moneyBuilder || S.moneyBuilder;
    renderAll();
  }

  // === Renderers ===
  function renderAll() {
    renderWallet();
    renderTokenList();
    renderPositions();
    renderHistory();
    renderActivity();
    renderMoneyBuilder();
    renderPipeline();
    updateTradeForm();
    if (S.selectedToken) updateTokenDetail();
  }

  // Wallet strip in header
  function renderWallet() {
    if (!S.wallet) return;
    setText('w-balance', S.wallet.balance.toFixed(4) + ' SOL');
    setText('w-total', '$' + (S.wallet.totalValueUsd || 0).toFixed(2));
    setText('w-positions', S.wallet.openPositions || 0);
    setText('w-winrate', S.wallet.stats?.winRate || '—');

    const pnl = S.wallet.totalPnlUsd || 0;
    const pnlEl = document.getElementById('w-pnl');
    if (pnlEl) {
      pnlEl.textContent = (pnl >= 0 ? '+' : '') + '$' + Math.abs(pnl).toFixed(2);
      pnlEl.className = 'wallet-metric-value ' + (pnl > 0 ? 'positive' : pnl < 0 ? 'negative' : '');
    }
  }

  // Token list (left panel)
  function renderTokenList() {
    const container = document.getElementById('token-list');
    if (!container) return;

    const q = (document.getElementById('token-search')?.value || '').toLowerCase();
    let list = S.tokens;
    if (q) list = list.filter(t => (t.name || '').toLowerCase().includes(q) || (t.symbol || '').toLowerCase().includes(q));

    setText('token-count', list.length + ' tokens');

    if (!list.length) {
      container.innerHTML = '<div class="token-empty">Scanning for tokens…</div>';
      return;
    }

    // Build signal map for badges
    const signalMap = new Map();
    for (const sig of S.signals) {
      if (sig.address) signalMap.set(sig.address, sig);
    }

    container.innerHTML = list.slice(0, 50).map(t => {
      const p1h = t.priceChange1h || 0;
      const isSelected = S.selectedToken?.address === t.address;
      const sig = signalMap.get(t.address);
      const sigBadge = sig?.signal === 'BUY' ? '<span class="token-signal-badge buy">BUY</span>' :
                        sig?.signal === 'WATCH' ? '<span class="token-signal-badge watch">WATCH</span>' : '';

      return `<div class="token-item${isSelected ? ' selected' : ''}" data-addr="${t.address}" onclick="demoApp.selectToken('${t.address}')">
        <div class="token-item-icon">${t.icon ? `<img src="${t.icon}" onerror="this.parentElement.textContent='🪙'">` : '🪙'}</div>
        <div class="token-item-info">
          <div class="token-item-sym">${esc(t.symbol || '???')} ${sigBadge}</div>
          <div class="token-item-name">${esc((t.name || '').slice(0, 20))}</div>
        </div>
        <div class="token-item-price">
          <div class="token-item-price-val">${fmtPrice(t.priceUsd)}</div>
          <div class="token-item-change ${p1h >= 0 ? 'positive' : 'negative'}">${fmtPct(p1h)}</div>
        </div>
        <div class="token-item-meta">
          <span>${fmtK(t.liquidity)}</span>
        </div>
      </div>`;
    }).join('');
  }

  // Positions (right panel)
  function renderPositions() {
    const container = document.getElementById('position-list');
    if (!container) return;

    const positions = S.wallet?.positions || [];
    if (!positions.length) {
      container.innerHTML = '<div class="position-empty">No open positions</div>';
      return;
    }

    container.innerHTML = positions.map(p => {
      const pnl = p.pnlPercent || 0;
      const pnlUsd = p.pnlUsd || 0;
      const held = fmtDuration(Date.now() - (p.entryTime || Date.now()));
      return `<div class="position-item">
        <div class="pos-top">
          <span class="pos-sym">${esc(p.symbol || '???')}</span>
          <span class="pos-pnl ${pnl >= 0 ? 'positive' : 'negative'}">${pnl >= 0 ? '+' : ''}${pnl.toFixed(2)}%</span>
        </div>
        <div class="pos-bottom">
          <span class="pos-details">${p.amountSol?.toFixed(3)} SOL · ${fmtPrice(p.entryPrice)} → ${fmtPrice(p.currentPrice)}</span>
          <button class="btn-pos-sell" onclick="demoApp.sell('${p.address}')">SELL</button>
        </div>
        <div class="pos-bottom">
          <span style="color:${pnlUsd >= 0 ? 'var(--green)' : 'var(--red)'}">${pnlUsd >= 0 ? '+' : ''}$${Math.abs(pnlUsd).toFixed(4)}</span>
          <span>${held}</span>
        </div>
      </div>`;
    }).join('');
  }

  // Trade history
  function renderHistory() {
    const container = document.getElementById('trade-history-list');
    if (!container) return;

    const trades = S.wallet?.tradeHistory || [];
    if (!trades.length) {
      container.innerHTML = '<div class="position-empty">No trades yet</div>';
      return;
    }

    container.innerHTML = trades.slice().reverse().map(t => {
      const time = new Date(t.timestamp).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit' });
      const pnl = t.type === 'SELL' ? `${t.pnlPercent >= 0 ? '+' : ''}${t.pnlPercent?.toFixed(1)}%` : '';
      return `<div class="trade-item">
        <span class="trade-badge ${t.type === 'BUY' ? 'buy' : 'sell'}">${t.type}</span>
        <span class="trade-sym">${esc(t.symbol || '???')}</span>
        <span class="trade-detail">${t.type === 'SELL' ? `<span class="${(t.pnlPercent || 0) >= 0 ? 'positive' : 'negative'}">${pnl}</span>` : fmtPrice(t.entryPrice)}</span>
        <span class="trade-time">${time}</span>
      </div>`;
    }).join('');
  }

  // Activity feed
  function renderActivity() {
    const container = document.getElementById('activity-list');
    if (!container) return;

    if (!S.activity.length) {
      container.innerHTML = '<div class="activity-empty">Waiting for activity…</div>';
      return;
    }

    container.innerHTML = S.activity.slice(0, 80).map(a => {
      const t = new Date(a.timestamp).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
      return `<div class="act-item">
        <span class="act-time">${t}</span>
        <span class="act-tag ${a.type}">${a.type}</span>
        <span class="act-msg">${esc(a.message)}</span>
      </div>`;
    }).join('');
  }

  // Money builder controls
  function renderMoneyBuilder() {
    const toggle = document.getElementById('mb-toggle');
    const status = document.getElementById('mb-status');
    const active = S.moneyBuilder?.active || false;

    if (toggle) toggle.className = 'mb-toggle' + (active ? ' active' : '');
    if (status) {
      status.textContent = active ? 'ACTIVE' : 'IDLE';
      status.className = 'mb-status ' + (active ? 'active' : 'idle');
    }

    // Stats
    const buySignals = S.signals.filter(s => s.signal === 'BUY').length;
    const autoTrades = (S.wallet?.tradeHistory || []).filter(t => t.reason && t.reason !== 'manual').length;
    setText('mb-scanned', S.tokens.length);
    setText('mb-signals', S.signals.length);
    setText('mb-trades', autoTrades);
  }

  // Pipeline strip
  function renderPipeline() {
    const discovered = S.tokens.length;
    const signals = S.signals.length;
    const buySignals = S.signals.filter(s => s.signal === 'BUY').length;
    const trades = S.wallet?.stats?.totalTrades || 0;
    const pnl = S.wallet?.totalPnlUsd || 0;

    setText('pipe-scan-n', discovered);
    setText('pipe-analyze-n', signals);
    setText('pipe-signal-n', buySignals);
    setText('pipe-trade-n', trades);
    setText('pipe-profit-n', (pnl >= 0 ? '+' : '') + '$' + Math.abs(pnl).toFixed(2));

    const steps = ['scan', 'analyze', 'signal', 'trade', 'profit'];
    const counts = [discovered, signals, buySignals, trades, pnl !== 0 ? 1 : 0];
    steps.forEach((step, i) => {
      const el = document.getElementById('pipe-' + step);
      if (el) el.classList.toggle('active', counts[i] > 0);
    });
  }

  // === Live Chart Animation ===
  let chartPhase = 0;

  function startChartAnimation() {
    if (S.chartAnimId) clearInterval(S.chartAnimId);
    S.chartAnimId = setInterval(drawLiveChart, 1000); // Update chart every second
    drawLiveChart(); // Draw immediately
  }

  function stopChartAnimation() {
    if (S.chartAnimId) { clearInterval(S.chartAnimId); S.chartAnimId = null; }
  }

  // === Token Selection & Trading ===
  function selectToken(address) {
    const token = S.tokens.find(t => t.address === address);
    if (!token) return;

    S.selectedToken = token;
    document.getElementById('no-token-view').style.display = 'none';
    document.getElementById('token-view').style.display = 'flex';
    updateTokenDetail();
    renderTokenList(); // Highlight selected
    updateTradeForm();
    // Initialize price history and start live chart
    if (S.priceHistory.length === 0 || S.priceHistory[0]?.address !== token.address) {
      S.priceHistory = [{ price: token.priceUsd || 0, time: Date.now(), address: token.address }];
    }
    startChartAnimation();
  }

  function updateTokenDetail() {
    const t = S.selectedToken;
    if (!t) return;

    const iconEl = document.getElementById('td-icon');
    if (iconEl) iconEl.innerHTML = t.icon ? `<img src="${t.icon}" onerror="this.textContent='🪙'" style="width:100%;height:100%;object-fit:cover;border-radius:50%">` : '🪙';

    setText('td-symbol', t.symbol || '???');
    setText('td-name', (t.name || 'Unknown') + (t.dex ? ` · ${t.dex}` : ''));
    setText('td-price', fmtPrice(t.priceUsd));

    const p1h = t.priceChange1h || 0;
    const changeEl = document.getElementById('td-change');
    if (changeEl) {
      changeEl.textContent = fmtPct(p1h) + ' (1h)';
      changeEl.className = 'token-detail-change ' + (p1h >= 0 ? 'positive' : 'negative');
    }

    setText('td-liq', fmtK(t.liquidity));
    setText('td-vol', fmtK(t.volume24h));
    setText('td-mcap', fmtK(t.fdv));

    const txns = t.txns1h || { buys: 0, sells: 0 };
    setText('td-txns', `${txns.buys || 0} / ${txns.sells || 0}`);

    setText('chart-big', fmtPrice(t.priceUsd));
  }

  function updateTradeForm() {
    const bal = S.wallet?.balance || 0;
    setText('trade-avail', bal.toFixed(4) + ' SOL');

    const amount = parseFloat(document.getElementById('trade-amount')?.value) || 0;
    const solPrice = S.wallet?.solPrice || 150;
    setText('trade-est', '~$' + (amount * solPrice).toFixed(2));

    const btn = document.getElementById('btn-execute');
    if (!btn) return;

    const hasPosition = S.selectedToken && S.wallet?.positions?.some(p => p.address === S.selectedToken.address);

    if (S.tradeSide === 'buy') {
      btn.textContent = 'BUY';
      btn.className = 'btn-execute buy-btn';
      btn.disabled = !S.selectedToken || amount > bal || amount <= 0 || hasPosition;
    } else {
      btn.textContent = 'SELL';
      btn.className = 'btn-execute sell-btn';
      btn.disabled = !S.selectedToken || !hasPosition;
    }
  }

  function showNoToken() {
    document.getElementById('no-token-view').style.display = 'flex';
    document.getElementById('token-view').style.display = 'none';
    S.selectedToken = null;
  }

  // Live chart with rolling price data
  function drawLiveChart() {
    const canvas = document.getElementById('spark-canvas');
    if (!canvas || !S.selectedToken) return;

    const ctx = canvas.getContext('2d');
    const rect = canvas.parentElement.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = rect.height;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Add a new price point with micro-fluctuation to simulate live movement
    const basePrice = S.selectedToken.priceUsd || 0;
    if (basePrice > 0) {
      const jitter = basePrice * (Math.random() - 0.5) * 0.004; // ±0.2% micro-movement
      chartPhase += 0.1;
      const wave = basePrice * Math.sin(chartPhase * 0.3) * 0.001; // gentle sine wave
      S.priceHistory.push({
        price: basePrice + jitter + wave,
        time: Date.now(),
        address: S.selectedToken.address
      });
    }

    // Keep last 120 points (~2 minutes at 1fps)
    if (S.priceHistory.length > 120) S.priceHistory = S.priceHistory.slice(-120);

    const data = S.priceHistory.filter(p => p.address === S.selectedToken?.address);
    if (data.length < 2) return;

    // Find min/max for scaling
    const prices = data.map(d => d.price);
    const minP = Math.min(...prices);
    const maxP = Math.max(...prices);
    const range = maxP - minP || minP * 0.01 || 0.000001;
    const padding = 40;

    // Determine color from first to last price
    const firstPrice = data[0].price;
    const lastPrice = data[data.length - 1].price;
    const isUp = lastPrice >= firstPrice;
    const color = isUp ? '#00e68a' : '#ff4757';
    const fillColor = isUp ? 'rgba(0, 230, 138, 0.08)' : 'rgba(255, 71, 87, 0.08)';

    // Draw the line
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();

    const points = [];
    for (let i = 0; i < data.length; i++) {
      const x = (i / (data.length - 1)) * w;
      const y = padding + ((maxP - data[i].price) / range) * (h - padding * 2);
      points.push({ x, y });
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Draw glowing dot at the last point
    const last = points[points.length - 1];
    ctx.beginPath();
    ctx.arc(last.x, last.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(last.x, last.y, 8, 0, Math.PI * 2);
    ctx.fillStyle = isUp ? 'rgba(0, 230, 138, 0.2)' : 'rgba(255, 71, 87, 0.2)';
    ctx.fill();

    // Fill area under the line
    ctx.beginPath();
    for (let i = 0; i < points.length; i++) {
      if (i === 0) ctx.moveTo(points[i].x, points[i].y);
      else ctx.lineTo(points[i].x, points[i].y);
    }
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();

    // Draw horizontal price line
    ctx.strokeStyle = isUp ? 'rgba(0, 230, 138, 0.15)' : 'rgba(255, 71, 87, 0.15)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, last.y);
    ctx.lineTo(w, last.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // Update the big price display with the latest
    if (S.selectedToken) {
      setText('chart-big', fmtPrice(lastPrice));
    }
  }

  // === Event Handlers ===

  // Money Builder toggle
  document.getElementById('mb-toggle')?.addEventListener('click', () => {
    const active = S.moneyBuilder?.active || false;
    wsSend({ action: active ? 'demo-money-builder-stop' : 'demo-money-builder-start' });
  });

  // Reset
  document.getElementById('btn-reset')?.addEventListener('click', () => {
    if (confirm('Reset demo wallet? All positions and history will be cleared.')) {
      wsSend({ action: 'demo-reset' });
    }
  });

  // Trade tabs
  document.getElementById('tab-buy')?.addEventListener('click', () => {
    S.tradeSide = 'buy';
    document.getElementById('tab-buy').className = 'trade-tab active-buy';
    document.getElementById('tab-sell').className = 'trade-tab';
    updateTradeForm();
  });

  document.getElementById('tab-sell')?.addEventListener('click', () => {
    S.tradeSide = 'sell';
    document.getElementById('tab-sell').className = 'trade-tab active-sell';
    document.getElementById('tab-buy').className = 'trade-tab';
    updateTradeForm();
  });

  // Amount presets
  document.querySelectorAll('.trade-preset').forEach(btn => {
    btn.addEventListener('click', () => {
      const input = document.getElementById('trade-amount');
      if (input) input.value = btn.dataset.val;
      updateTradeForm();
    });
  });

  // Amount input change
  document.getElementById('trade-amount')?.addEventListener('input', updateTradeForm);

  // Execute trade
  document.getElementById('btn-execute')?.addEventListener('click', () => {
    if (!S.selectedToken) return;

    if (S.tradeSide === 'buy') {
      const amount = parseFloat(document.getElementById('trade-amount')?.value) || 0;
      wsSend({ action: 'demo-buy', address: S.selectedToken.address, amount });
    } else {
      wsSend({ action: 'demo-sell', address: S.selectedToken.address });
    }
  });

  // Right panel tabs
  document.querySelectorAll('.right-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.right-tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      document.querySelectorAll('.right-section').forEach(s => s.classList.remove('active'));
      document.getElementById('section-' + btn.dataset.section)?.classList.add('active');
    });
  });

  // Token search
  document.getElementById('token-search')?.addEventListener('input', renderTokenList);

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
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(1) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n.toFixed(0);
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

  // === Public API ===
  window.demoApp = {
    selectToken,
    sell: (addr) => wsSend({ action: 'demo-sell', address: addr }),
    buy: (addr, amt) => wsSend({ action: 'demo-buy', address: addr, amount: amt })
  };

  // Fallback polling (if WS is down)
  setInterval(async () => {
    if (S.wsOk) return;
    try {
      const res = await fetch('/api/demo/state');
      const data = await res.json();
      if (data.success && data.data) applyFullState(data.data);
    } catch {}
  }, 15000);

  // Connect
  wsConnect();
})();
