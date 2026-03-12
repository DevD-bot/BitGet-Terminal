// Agent Brain — Main AI logic that orchestrates scanning, analysis, and trading

import DexScreenerScanner from '../scanner/dexscreener.js';
import TrendingTracker from '../scanner/trending.js';
import RiskAnalyzer from '../analyzer/risk.js';
import TradeExecutor from '../trader/executor.js';

class AgentBrain {
  constructor(config = {}) {
    this.scanner = new DexScreenerScanner();
    this.trending = new TrendingTracker();
    this.analyzer = new RiskAnalyzer(config);
    this.executor = new TradeExecutor(config);
    
    this.config = {
      scanInterval: config.scanInterval || 30000,
      tradeInterval: config.tradeInterval || 60000,
      minRiskScore: config.minRiskScore || 60,
      cooldownMs: config.cooldownMs || 3600000, // 1hr cooldown per token
      maxAnalyzePerCycle: config.maxAnalyzePerCycle || 5,
      autoTrade: config.autoTrade !== false, // Enable auto-trading by default
      ...config
    };

    // Agent state
    this.isRunning = false;
    this.scanTimer = null;
    this.tradeTimer = null;
    this.activityLog = [];
    this.signals = new Map(); // address -> signal data
    this.cooldowns = new Map(); // address -> timestamp
    this.cycleCount = 0;
    
    // Event listeners
    this.listeners = new Map();
  }

  // Start the agent
  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this._log('🚀 Agent started', 'system');
    
    // Initial scan
    this._runScanCycle();
    
    // Set up intervals
    this.scanTimer = setInterval(() => this._runScanCycle(), this.config.scanInterval);
    this.tradeTimer = setInterval(() => this._runTradeCycle(), this.config.tradeInterval);
  }

  // Stop the agent
  stop() {
    this.isRunning = false;
    if (this.scanTimer) clearInterval(this.scanTimer);
    if (this.tradeTimer) clearInterval(this.tradeTimer);
    this._log('⏹️ Agent stopped', 'system');
  }

  // Main scan cycle — discover and analyze tokens
  async _runScanCycle() {
    this.cycleCount++;
    this._log(`🔍 Scan cycle #${this.cycleCount} starting...`, 'scan');
    
    try {
      // 1. Scan for new tokens
      const newTokens = await this.scanner.scan();
      
      // 2. Get all discovered tokens and rank by trending score
      const allTokens = this.scanner.getDiscoveredTokens();
      const trending = this.trending.getTopTrending(allTokens, 20);
      
      // 3. Track trending data
      for (const token of trending) {
        this.trending.track(token);
      }

      // 4. Analyze top candidates
      const toAnalyze = trending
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
            this._log(`🟢 BUY signal: ${token.symbol} | Risk: ${analysis.riskScore} | Trend: ${trendScore} | Combined: ${signal.combinedScore}`, 'signal');
          } else if (signal.signal === 'WATCH') {
            this._log(`🟡 WATCH: ${token.symbol} | Risk: ${analysis.riskScore} | Trend: ${trendScore}`, 'signal');
          }
        } catch (err) {
          console.error(`[Brain] Analysis failed for ${token.symbol}:`, err.message);
        }
      }

      this._log(`📊 Scan complete: ${newTokens.length} new, ${trending.length} trending, ${toAnalyze.length} analyzed`, 'scan');
      this._emit('scan-complete', { newTokens: newTokens.length, trending: trending.length });
      
    } catch (err) {
      console.error('[Brain] Scan cycle error:', err.message);
      this._log(`❌ Scan error: ${err.message}`, 'error');
    }
  }

  // Trade cycle — execute trades based on signals
  async _runTradeCycle() {
    if (!this.config.autoTrade) return;
    
    try {
      // 1. Update existing positions with latest prices
      const tokenDataMap = new Map();
      for (const [addr, signal] of this.signals.entries()) {
        if (signal.token) {
          tokenDataMap.set(addr, signal.token);
        }
      }
      
      // Refresh price data for open positions
      const positions = this.executor.getPositions();
      for (const pos of positions) {
        try {
          const pools = await this.scanner.getTokenPools(pos.address);
          if (pools.length > 0) {
            const bestPool = pools.sort((a, b) => (b.liquidity || 0) - (a.liquidity || 0))[0];
            tokenDataMap.set(pos.address, bestPool);
          }
        } catch { /* skip */ }
      }
      
      const actions = await this.executor.updatePositions(tokenDataMap);
      for (const action of actions) {
        if (action.type === 'SELL_TP') {
          this._log(`📈 Take profit on ${action.addr.slice(0,8)}...!`, 'trade');
        } else if (action.type === 'SELL_SL') {
          this._log(`📉 Stop loss on ${action.addr.slice(0,8)}...`, 'trade');
        }
      }

      // 2. Look for new buy opportunities
      const buySignals = Array.from(this.signals.values())
        .filter(s => 
          s.signal === 'BUY' &&
          s.combinedScore >= this.config.minRiskScore &&
          !this.executor.positions.has(s.address) &&
          !this._isOnCooldown(s.address)
        )
        .sort((a, b) => b.combinedScore - a.combinedScore);

      // Execute top buy signal
      if (buySignals.length > 0 && this.executor.positions.size < this.executor.maxConcurrentPositions) {
        const best = buySignals[0];
        this._log(`💰 Executing BUY: ${best.symbol} | Score: ${best.combinedScore}`, 'trade');
        
        const result = await this.executor.buy(best.token, best);
        if (result.success) {
          this._log(`✅ Bought ${best.symbol} @ $${best.token.priceUsd?.toFixed(8)}`, 'trade');
          this.cooldowns.set(best.address, Date.now());
        } else {
          this._log(`⚠️ Buy failed: ${result.reason}`, 'trade');
        }
      }

      this._emit('trade-cycle', { actions, buySignals: buySignals.length });
      
    } catch (err) {
      console.error('[Brain] Trade cycle error:', err.message);
      this._log(`❌ Trade error: ${err.message}`, 'error');
    }
  }

  // Check if a signal is stale (older than 5 minutes)
  _isSignalStale(address) {
    const signal = this.signals.get(address);
    return !signal || Date.now() - signal.updatedAt > 5 * 60 * 1000;
  }

  // Check if token is on trade cooldown
  _isOnCooldown(address) {
    const cooldownUntil = this.cooldowns.get(address);
    if (!cooldownUntil) return false;
    return Date.now() - cooldownUntil < this.config.cooldownMs;
  }

  // Log activity
  _log(message, type = 'info') {
    const entry = {
      message,
      type,
      timestamp: Date.now(),
      time: new Date().toISOString()
    };
    this.activityLog.push(entry);
    
    // Keep last 200 entries
    if (this.activityLog.length > 200) {
      this.activityLog = this.activityLog.slice(-200);
    }
    
    console.log(`[Agent] ${message}`);
    this._emit('activity', entry);
  }

  // Event system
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

  // === API Methods ===

  getTokens() {
    return this.scanner.getDiscoveredTokens().slice(0, 50);
  }

  getSignals() {
    return Array.from(this.signals.values())
      .sort((a, b) => b.combinedScore - a.combinedScore)
      .slice(0, 30);
  }

  getPortfolio() {
    return this.executor.getPortfolioSummary();
  }

  getActivity() {
    return this.activityLog.slice(-50).reverse();
  }

  getStats() {
    return {
      agent: {
        isRunning: this.isRunning,
        cycleCount: this.cycleCount,
        totalTokensDiscovered: this.scanner.seenTokens.size,
        activeSignals: this.signals.size,
        autoTrade: this.config.autoTrade
      },
      trading: this.executor.getStats(),
      portfolio: this.executor.getPortfolioSummary()
    };
  }

  getTradeHistory() {
    return this.executor.getTradeHistory();
  }

  // Manual trade
  async manualBuy(tokenAddress) {
    const signal = this.signals.get(tokenAddress);
    if (!signal) return { success: false, reason: 'No signal data for this token' };
    return this.executor.buy(signal.token, signal);
  }

  async manualSell(tokenAddress) {
    return this.executor.sell(tokenAddress, 'manual');
  }

  // Update config
  updateConfig(newConfig) {
    Object.assign(this.config, newConfig);
    if (newConfig.maxPositionSol) this.executor.maxPositionSol = newConfig.maxPositionSol;
    if (newConfig.takeProfitPercent) this.executor.takeProfitPercent = newConfig.takeProfitPercent;
    if (newConfig.stopLossPercent) this.executor.stopLossPercent = newConfig.stopLossPercent;
    this._log(`⚙️ Config updated: ${JSON.stringify(newConfig)}`, 'system');
  }
}

export default AgentBrain;
