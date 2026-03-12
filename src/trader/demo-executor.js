// Demo Executor — Orchestrates demo trading with Money Builder auto-trade
// Uses live DexScreener data but only trades with the virtual DemoWallet.

import DemoWallet from './demo-wallet.js';
import DexScreenerScanner from '../scanner/dexscreener.js';
import TrendingTracker from '../scanner/trending.js';
import RiskAnalyzer from '../analyzer/risk.js';

class DemoExecutor {
  constructor(config = {}) {
    this.wallet = new DemoWallet({
      initialBalance: config.initialBalance || 100,
      solPriceUsd: config.solPriceUsd || 100
    });

    this.scanner = new DexScreenerScanner();
    this.trending = new TrendingTracker();
    this.analyzer = new RiskAnalyzer(config);

    this.config = {
      maxPositionSol: config.maxPositionSol || 0.5,
      takeProfitPercent: config.takeProfitPercent || 50,
      stopLossPercent: config.stopLossPercent || 20,
      maxPositions: config.maxPositions || 5,
      scanInterval: config.scanInterval || 30000,
      tradeInterval: config.tradeInterval || 45000,
      minRiskScore: config.minRiskScore || 55,
      maxAnalyzePerCycle: config.maxAnalyzePerCycle || 5
    };

    // State
    this.isScanning = false;
    this.moneyBuilderActive = false;
    this.scanTimer = null;
    this.tradeTimer = null;
    this.priceTimer = null;
    this.tickTimer = null;
    this.activityLog = [];
    this.signals = new Map();
    this.cooldowns = new Map();
    this.cycleCount = 0;
    this.listeners = new Map();
  }

  // Start scanning for tokens (always runs for the token list)
  startScanning() {
    if (this.isScanning) return;
    this.isScanning = true;
    this._log('🔍 Demo scanner started — Live token feed active', 'system');

    // Initial scan
    this._runScanCycle();

    // Continuous scanning
    this.scanTimer = setInterval(() => this._runScanCycle(), this.config.scanInterval);

    // Price updates for open positions from DexScreener
    this.priceTimer = setInterval(() => this._updatePositionPrices(), 15000);

    // Live P&L Micro-ticks to simulate high-frequency trading feel
    this.tickTimer = setInterval(() => {
      if (this.wallet.tick()) {
        this._emitUpdate();
      }
    }, 2000);
  }

  stopScanning() {
    this.isScanning = false;
    if (this.scanTimer) { clearInterval(this.scanTimer); this.scanTimer = null; }
    if (this.priceTimer) { clearInterval(this.priceTimer); this.priceTimer = null; }
    if (this.tickTimer) { clearInterval(this.tickTimer); this.tickTimer = null; }
    this._log('⏹️ Demo scanner stopped', 'system');
  }

  // Money Builder — Auto-trade mode
  startMoneyBuilder() {
    if (this.moneyBuilderActive) return;
    this.moneyBuilderActive = true;
    this._log('💰 Money Builder ACTIVATED — Auto-trading with virtual funds', 'money-builder');

    // Make sure scanning is running
    if (!this.isScanning) this.startScanning();

    // Start trade cycles
    this.tradeTimer = setInterval(() => this._runTradeCycle(), this.config.tradeInterval);
    // Run one immediately
    setTimeout(() => this._runTradeCycle(), 3000);

    this._emit('money-builder-status', { active: true });
  }

  stopMoneyBuilder() {
    this.moneyBuilderActive = false;
    if (this.tradeTimer) { clearInterval(this.tradeTimer); this.tradeTimer = null; }
    this._log('⏹️ Money Builder stopped', 'money-builder');
    this._emit('money-builder-status', { active: false });
  }

  // Manual demo buy
  manualBuy(tokenAddress, amountSol) {
    const amount = amountSol || this.config.maxPositionSol;

    // Find token in discovered list or signals
    let token = null;
    const signal = this.signals.get(tokenAddress);
    if (signal && signal.token) {
      token = signal.token;
    } else {
      const allTokens = this.scanner.getDiscoveredTokens();
      token = allTokens.find(t => t.address === tokenAddress);
    }

    if (!token) return { success: false, reason: 'Token not found — wait for next scan' };

    const result = this.wallet.buy(token, amount);
    if (result.success) {
      this._log(`✅ DEMO BUY: ${token.symbol} | ${amount} SOL @ $${token.priceUsd?.toFixed(8)}`, 'trade');
      this._emit('demo-trade', result);
      this._emitUpdate();
    } else {
      this._log(`⚠️ Buy failed: ${result.reason}`, 'trade');
    }
    return result;
  }

  // Manual demo sell
  manualSell(tokenAddress) {
    const result = this.wallet.sell(tokenAddress, 'manual');
    if (result.success) {
      const pnlSign = result.pnlPercent >= 0 ? '📈' : '📉';
      this._log(`${pnlSign} DEMO SELL | P&L: ${result.pnlPercent >= 0 ? '+' : ''}${result.pnlPercent.toFixed(2)}% ($${result.pnlUsd.toFixed(4)}) | ${result.reason}`, 'trade');
      this._emit('demo-trade', result);
      this._emitUpdate();
    } else {
      this._log(`⚠️ Sell failed: ${result.reason}`, 'trade');
    }
    return result;
  }

  // Reset the demo wallet
  resetWallet() {
    this.stopMoneyBuilder();
    this.signals.clear();
    this.cooldowns.clear();
    this.activityLog = [];
    const state = this.wallet.reset();
    this._log('🔄 Demo wallet reset — Starting fresh!', 'system');
    this._emitUpdate();
    return state;
  }

  // Get full state for API/WS
  getFullState() {
    const walletState = this.wallet.getState();
    return {
      wallet: walletState,
      tokens: this.scanner.getDiscoveredTokens().slice(0, 50),
      signals: Array.from(this.signals.values())
        .sort((a, b) => b.combinedScore - a.combinedScore)
        .slice(0, 30),
      activity: this.activityLog.slice(-80).reverse(),
      moneyBuilder: {
        active: this.moneyBuilderActive,
        config: this.config
      },
      scanning: this.isScanning,
      cycleCount: this.cycleCount
    };
  }

  // === Internal cycles ===

  async _runScanCycle() {
    this.cycleCount++;
    this._log(`🔍 Scan cycle #${this.cycleCount}...`, 'scan');

    try {
      // Scan tokens
      const newTokens = await this.scanner.scan();
      const allTokens = this.scanner.getDiscoveredTokens();
      const top = this.trending.getTopTrending(allTokens, 20);

      for (const token of top) {
        this.trending.track(token);
      }

      // Analyze top candidates
      const toAnalyze = top
        .filter(t => !this.signals.has(t.address) || this._isSignalStale(t.address))
        .slice(0, this.config.maxAnalyzePerCycle);

      for (const token of toAnalyze) {
        try {
          const analysis = await this.analyzer.analyze(token);
          const trendScore = this.trending.calculateTrendingScore(token);

          const signal = {
            ...analysis,
            trendingScore: trendScore,
            combinedScore: Math.round((analysis.riskScore * 0.6) + (trendScore * 0.4)),
            token,
            updatedAt: Date.now()
          };

          this.signals.set(token.address, signal);

          if (signal.signal === 'BUY') {
            this._log(`🟢 BUY signal: ${token.symbol} | Score: ${signal.combinedScore}`, 'signal');
          }
        } catch (err) {
          console.error(`[Demo] Analysis failed for ${token.symbol}:`, err.message);
        }
      }

      this._log(`📊 Scan done: ${newTokens.length} new, ${top.length} trending, ${toAnalyze.length} analyzed`, 'scan');
      this._emit('demo-scan', { newTokens: newTokens.length, trending: top.length });
      this._emitUpdate();

    } catch (err) {
      console.error('[Demo] Scan error:', err.message);
      this._log(`❌ Scan error: ${err.message}`, 'error');
    }
  }

  async _runTradeCycle() {
    if (!this.moneyBuilderActive) return;

    try {
      // 1. Update position prices
      await this._updatePositionPrices();

      // 2. Check TP/SL for all positions
      for (const pos of this.wallet.getPositions()) {
        if (pos.pnlPercent >= this.config.takeProfitPercent) {
          const result = this.wallet.sell(pos.address, `Take profit (+${pos.pnlPercent.toFixed(1)}%)`);
          if (result.success) {
            this._log(`📈 TP hit! Sold ${pos.symbol} at +${pos.pnlPercent.toFixed(1)}%`, 'money-builder');
            this._emit('demo-trade', result);
          }
        } else if (pos.pnlPercent <= -this.config.stopLossPercent) {
          const result = this.wallet.sell(pos.address, `Stop loss (${pos.pnlPercent.toFixed(1)}%)`);
          if (result.success) {
            this._log(`📉 SL hit! Sold ${pos.symbol} at ${pos.pnlPercent.toFixed(1)}%`, 'money-builder');
            this._emit('demo-trade', result);
          }
        }
      }

      // 3. Look for new buys
      const currentPositionCount = this.wallet.positions.size;
      if (currentPositionCount < this.config.maxPositions) {
        const buySignals = Array.from(this.signals.values())
          .filter(s =>
            s.signal === 'BUY' &&
            s.combinedScore >= this.config.minRiskScore &&
            !this.wallet.positions.has(s.address) &&
            !this._isOnCooldown(s.address)
          )
          .sort((a, b) => b.combinedScore - a.combinedScore);

        if (buySignals.length > 0) {
          const best = buySignals[0];
          const amount = Math.min(this.config.maxPositionSol, this.wallet.balance * 0.3); // Max 30% of balance per trade

          if (amount >= 0.01) {
            this._log(`💰 Money Builder: Buying ${best.symbol} | Score: ${best.combinedScore}`, 'money-builder');
            const result = this.wallet.buy(best.token, amount);

            if (result.success) {
              this._log(`✅ Auto-bought ${best.symbol} @ $${best.token.priceUsd?.toFixed(8)} for ${amount.toFixed(4)} SOL`, 'money-builder');
              this.cooldowns.set(best.address, Date.now());
              this._emit('demo-trade', result);
            } else {
              this._log(`⚠️ Auto-buy failed: ${result.reason}`, 'money-builder');
            }
          }
        }
      }

      this._emitUpdate();

    } catch (err) {
      console.error('[Demo] Trade cycle error:', err.message);
      this._log(`❌ Trade error: ${err.message}`, 'error');
    }
  }

  async _updatePositionPrices() {
    const positions = this.wallet.getPositions();
    if (positions.length === 0) return;

    const tokenDataMap = new Map();

    // Get fresh prices from DexScreener
    for (const pos of positions) {
      try {
        const pools = await this.scanner.getTokenPools(pos.address);
        if (pools.length > 0) {
          const bestPool = pools.sort((a, b) => (b.liquidity || 0) - (a.liquidity || 0))[0];
          tokenDataMap.set(pos.address, bestPool);
        }
      } catch { /* skip */ }
    }

    this.wallet.updatePrices(tokenDataMap);
    this._emitUpdate();
  }

  _isSignalStale(address) {
    const signal = this.signals.get(address);
    return !signal || Date.now() - signal.updatedAt > 5 * 60 * 1000;
  }

  _isOnCooldown(address) {
    const ts = this.cooldowns.get(address);
    if (!ts) return false;
    return Date.now() - ts < 600000; // 10 minute cooldown for demo
  }

  // Update config
  updateConfig(newConfig) {
    Object.assign(this.config, newConfig);
    this._log(`⚙️ Config updated`, 'system');
  }

  // Logging
  _log(message, type = 'info') {
    const entry = { message, type, timestamp: Date.now(), time: new Date().toISOString() };
    this.activityLog.push(entry);
    if (this.activityLog.length > 300) this.activityLog = this.activityLog.slice(-300);
    console.log(`[Demo] ${message}`);
    this._emit('demo-activity', entry);
  }

  // Events
  on(event, callback) {
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event).push(callback);
  }

  _emit(event, data) {
    const callbacks = this.listeners.get(event) || [];
    for (const cb of callbacks) {
      try { cb(data); } catch { /* ignore */ }
    }
  }

  _emitUpdate() {
    this._emit('demo-update', this.getFullState());
  }
}

export default DemoExecutor;
