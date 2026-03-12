// Trade Executor — Executes trades via Bitget Wallet Order Mode

import BitgetBridge from './bitget-bridge.js';

class TradeExecutor {
  constructor(config = {}) {
    this.bridge = new BitgetBridge();
    this.maxPositionSol = config.maxPositionSol || 0.1;
    this.takeProfitPercent = config.takeProfitPercent || 50;
    this.stopLossPercent = config.stopLossPercent || 20;
    this.maxConcurrentPositions = config.maxConcurrentPositions || 3;
    
    // Track positions
    this.positions = new Map(); // address -> position data
    this.tradeHistory = [];
    this.pendingOrders = new Map();
    
    // Stats
    this.stats = {
      totalTrades: 0,
      wins: 0,
      losses: 0,
      totalPnlUsd: 0,
      totalPnlPercent: 0,
      largestWin: 0,
      largestLoss: 0
    };
  }

  // Execute a BUY trade
  async buy(token, signalData) {
    const addr = token.address;
    
    // Check if we already have a position
    if (this.positions.has(addr)) {
      console.log(`[Trader] Already have position in ${token.symbol}`);
      return { success: false, reason: 'Already holding position' };
    }

    // Check max positions
    if (this.positions.size >= this.maxConcurrentPositions) {
      console.log(`[Trader] Max positions reached (${this.positions.size}/${this.maxConcurrentPositions})`);
      return { success: false, reason: 'Max positions reached' };
    }

    try {
      // Step 1: Get swap quote (SOL → Token)
      const quote = await this.bridge.swapQuote(
        '', // SOL native (empty string)
        addr,
        this.maxPositionSol
      );

      if (!quote || quote.error) {
        return { success: false, reason: `Swap quote failed: ${quote?.error || 'Unknown'}` };
      }

      // Step 2: Record the position (in demo mode, we simulate the trade)
      const entryPrice = token.priceUsd || 0;
      const position = {
        address: addr,
        symbol: token.symbol,
        name: token.name,
        entryPrice,
        currentPrice: entryPrice,
        amount: this.maxPositionSol,
        amountUsd: this.maxPositionSol * (await this._getSolPrice()),
        tokenAmount: quote.toAmount || (this.maxPositionSol / entryPrice),
        entryTime: Date.now(),
        signal: signalData,
        pnlPercent: 0,
        pnlUsd: 0,
        status: 'open',
        quoteData: quote
      };

      this.positions.set(addr, position);
      this.stats.totalTrades++;

      console.log(`[Trader] ✅ BUY ${token.symbol} @ $${entryPrice.toFixed(8)} | ${this.maxPositionSol} SOL`);

      this.tradeHistory.push({
        type: 'BUY',
        ...position,
        timestamp: Date.now()
      });

      return { success: true, position };
    } catch (err) {
      console.error(`[Trader] Buy failed for ${token.symbol}:`, err.message);
      return { success: false, reason: err.message };
    }
  }

  // Execute a SELL trade
  async sell(addr, reason = 'manual') {
    const position = this.positions.get(addr);
    if (!position) {
      return { success: false, reason: 'No position found' };
    }

    try {
      const currentPrice = position.currentPrice;
      const pnlPercent = ((currentPrice - position.entryPrice) / position.entryPrice) * 100;
      const pnlUsd = position.amountUsd * (pnlPercent / 100);

      // Update stats
      if (pnlPercent > 0) {
        this.stats.wins++;
        if (pnlPercent > this.stats.largestWin) this.stats.largestWin = pnlPercent;
      } else {
        this.stats.losses++;
        if (pnlPercent < this.stats.largestLoss) this.stats.largestLoss = pnlPercent;
      }
      this.stats.totalPnlUsd += pnlUsd;

      console.log(`[Trader] ${pnlPercent >= 0 ? '📈' : '📉'} SELL ${position.symbol} @ $${currentPrice.toFixed(8)} | PnL: ${pnlPercent >= 0 ? '+' : ''}${pnlPercent.toFixed(2)}% ($${pnlUsd.toFixed(4)}) | Reason: ${reason}`);

      this.tradeHistory.push({
        type: 'SELL',
        ...position,
        exitPrice: currentPrice,
        pnlPercent,
        pnlUsd,
        reason,
        timestamp: Date.now()
      });

      this.positions.delete(addr);
      return { success: true, pnlPercent, pnlUsd, reason };
    } catch (err) {
      console.error(`[Trader] Sell failed for ${position.symbol}:`, err.message);
      return { success: false, reason: err.message };
    }
  }

  // Update all position prices and check TP/SL
  async updatePositions(tokenDataMap) {
    const actions = [];
    
    for (const [addr, position] of this.positions.entries()) {
      const latestData = tokenDataMap.get(addr);
      if (latestData && latestData.priceUsd) {
        position.currentPrice = latestData.priceUsd;
        position.pnlPercent = ((position.currentPrice - position.entryPrice) / position.entryPrice) * 100;
        position.pnlUsd = position.amountUsd * (position.pnlPercent / 100);
      }

      // Check take profit
      if (position.pnlPercent >= this.takeProfitPercent) {
        const result = await this.sell(addr, `Take profit (+${position.pnlPercent.toFixed(1)}%)`);
        actions.push({ type: 'SELL_TP', addr, result });
      }
      // Check stop loss
      else if (position.pnlPercent <= -this.stopLossPercent) {
        const result = await this.sell(addr, `Stop loss (${position.pnlPercent.toFixed(1)}%)`);
        actions.push({ type: 'SELL_SL', addr, result });
      }
    }

    return actions;
  }

  // Get SOL price in USD
  async _getSolPrice() {
    try {
      const result = await this.bridge.getTokenPrice('');
      if (result && result.data) {
        return parseFloat(result.data.price || result.data.priceUsd) || 150;
      }
      return 150; // Fallback
    } catch {
      return 150; // Fallback SOL price
    }
  }

  // Get all open positions
  getPositions() {
    return Array.from(this.positions.values());
  }

  // Get total portfolio value and P&L
  getPortfolioSummary() {
    let totalValue = 0;
    let totalPnlPercent = 0;
    let totalPnlUsd = 0;
    const positions = this.getPositions();
    
    for (const pos of positions) {
      totalValue += pos.amountUsd + (pos.pnlUsd || 0);
      totalPnlPercent += pos.pnlPercent || 0;
      totalPnlUsd += pos.pnlUsd || 0;
    }

    return {
      openPositions: positions.length,
      totalValue,
      totalPnlUsd,
      avgPnlPercent: positions.length > 0 ? totalPnlPercent / positions.length : 0,
      positions
    };
  }

  // Get stats
  getStats() {
    const totalClosed = this.stats.wins + this.stats.losses;
    return {
      ...this.stats,
      winRate: totalClosed > 0 ? ((this.stats.wins / totalClosed) * 100).toFixed(1) + '%' : 'N/A',
      totalClosed,
      openPositions: this.positions.size
    };
  }

  // Get trade history
  getTradeHistory() {
    return this.tradeHistory.slice(-50); // Last 50 trades
  }
}

export default TradeExecutor;
