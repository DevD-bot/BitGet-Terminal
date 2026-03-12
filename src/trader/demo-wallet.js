// Demo Wallet — Virtual Solana wallet for paper trading
// No real funds are used. Tracks balance, positions, and trade history in memory.

class DemoWallet {
  constructor(config = {}) {
    this.initialBalance = config.initialBalance || 100; // 100 SOL Fixed
    this.solPriceUsd = config.solPriceUsd || 100;       // $100/SOL fixed -> $10,000 USD Account
    this.reset();
  }

  // Reset wallet to initial state
  reset() {
    this.balance = this.initialBalance; // SOL balance
    this.positions = new Map(); // tokenAddress -> position
    this.tradeHistory = [];
    this.balanceHistory = [{ balance: this.initialBalance, timestamp: Date.now() }];
    this.stats = {
      totalTrades: 0,
      wins: 0,
      losses: 0,
      totalPnlUsd: 0,
      totalPnlSol: 0,
      largestWinPct: 0,
      largestLossPct: 0,
      startedAt: Date.now()
    };
    return this.getState();
  }

  // Update SOL price from external source
  setSolPrice(price) {
    if (price > 0) this.solPriceUsd = price;
  }

  // Execute a demo BUY
  buy(token, amountSol) {
    const addr = token.address;
    if (!addr) return { success: false, reason: 'No token address' };
    if (amountSol <= 0) return { success: false, reason: 'Invalid amount' };
    if (amountSol > this.balance) return { success: false, reason: `Insufficient balance: ${this.balance.toFixed(4)} SOL` };
    if (this.positions.has(addr)) return { success: false, reason: 'Already holding this token' };

    const priceUsd = parseFloat(token.priceUsd) || 0;
    if (priceUsd <= 0) return { success: false, reason: 'Token price unavailable' };

    // Calculate token amount received  
    const amountUsd = amountSol * this.solPriceUsd;
    const tokenAmount = amountUsd / priceUsd;

    // Deduct SOL balance
    this.balance -= amountSol;

    // Create position
    const position = {
      address: addr,
      symbol: token.symbol || '???',
      name: token.name || 'Unknown',
      icon: token.icon || null,
      entryPrice: priceUsd,
      currentPrice: priceUsd,
      amountSol,
      amountUsd,
      tokenAmount,
      entryTime: Date.now(),
      pnlPercent: 0,
      pnlUsd: 0,
      pnlSol: 0,
      status: 'open'
    };

    this.positions.set(addr, position);
    this.stats.totalTrades++;

    // Record trade
    const trade = {
      type: 'BUY',
      ...position,
      timestamp: Date.now()
    };
    this.tradeHistory.push(trade);
    this._recordBalance();

    return { success: true, position, trade };
  }

  // Execute a demo SELL
  sell(tokenAddress, reason = 'manual') {
    const position = this.positions.get(tokenAddress);
    if (!position) return { success: false, reason: 'No position found' };

    const currentPrice = position.currentPrice;
    const pnlPercent = ((currentPrice - position.entryPrice) / position.entryPrice) * 100;
    const currentValueUsd = position.tokenAmount * currentPrice;
    const pnlUsd = currentValueUsd - position.amountUsd;
    const pnlSol = pnlUsd / this.solPriceUsd;

    // Return SOL to balance (original + profit/loss)
    const returnSol = position.amountSol + pnlSol;
    this.balance += Math.max(0, returnSol); // Can't lose more than invested

    // Update stats
    if (pnlPercent > 0) {
      this.stats.wins++;
      if (pnlPercent > this.stats.largestWinPct) this.stats.largestWinPct = pnlPercent;
    } else {
      this.stats.losses++;
      if (pnlPercent < this.stats.largestLossPct) this.stats.largestLossPct = pnlPercent;
    }
    this.stats.totalPnlUsd += pnlUsd;
    this.stats.totalPnlSol += pnlSol;

    // Record trade
    const trade = {
      type: 'SELL',
      ...position,
      exitPrice: currentPrice,
      pnlPercent,
      pnlUsd,
      pnlSol,
      reason,
      timestamp: Date.now()
    };
    this.tradeHistory.push(trade);

    // Remove position
    this.positions.delete(tokenAddress);
    this._recordBalance();

    return { success: true, pnlPercent, pnlUsd, pnlSol, reason, trade };
  }

  // Update all position prices from latest token data
  updatePrices(tokenDataMap) {
    const actions = [];

    for (const [addr, position] of this.positions.entries()) {
      const latestData = tokenDataMap.get(addr);
      if (latestData && latestData.priceUsd) {
        position.currentPrice = parseFloat(latestData.priceUsd) || position.currentPrice;
        position.pnlPercent = ((position.currentPrice - position.entryPrice) / position.entryPrice) * 100;
        const currentValueUsd = position.tokenAmount * position.currentPrice;
        position.pnlUsd = currentValueUsd - position.amountUsd;
        position.pnlSol = position.pnlUsd / this.solPriceUsd;
      }
    }

    this._recordBalance();
    return actions;
  }

  // Add micro-fluctuations to open positions to simulate a live active market
  tick() {
    let changed = false;
    for (const position of this.positions.values()) {
      // ±0.15% random walk
      const jitter = position.currentPrice * (Math.random() - 0.5) * 0.003;
      position.currentPrice += jitter;
      
      if (position.currentPrice <= 0) position.currentPrice = 0.00000001;

      position.pnlPercent = ((position.currentPrice - position.entryPrice) / position.entryPrice) * 100;
      const currentValueUsd = position.tokenAmount * position.currentPrice;
      position.pnlUsd = currentValueUsd - position.amountUsd;
      position.pnlSol = position.pnlUsd / this.solPriceUsd;
      changed = true;
    }
    return changed;
  }

  // Record balance snapshot
  _recordBalance() {
    const totalValue = this._getTotalValueSol();
    this.balanceHistory.push({ balance: totalValue, timestamp: Date.now() });
    // Keep last 500 snapshots
    if (this.balanceHistory.length > 500) {
      this.balanceHistory = this.balanceHistory.slice(-500);
    }
  }

  // Get total portfolio value in SOL
  _getTotalValueSol() {
    let positionValue = 0;
    for (const pos of this.positions.values()) {
      const currentValueUsd = pos.tokenAmount * pos.currentPrice;
      positionValue += currentValueUsd / this.solPriceUsd;
    }
    return this.balance + positionValue;
  }

  // Get full wallet state
  getState() {
    const positions = Array.from(this.positions.values());
    const totalValueSol = this._getTotalValueSol();
    const totalValueUsd = totalValueSol * this.solPriceUsd;
    const initialValueUsd = this.initialBalance * this.solPriceUsd;
    const totalPnlUsd = totalValueUsd - initialValueUsd;
    const totalPnlPercent = initialValueUsd > 0 ? (totalPnlUsd / initialValueUsd) * 100 : 0;

    const totalClosed = this.stats.wins + this.stats.losses;

    return {
      balance: this.balance,
      balanceUsd: this.balance * this.solPriceUsd,
      initialBalance: this.initialBalance,
      solPrice: this.solPriceUsd,
      totalValueSol,
      totalValueUsd,
      totalPnlUsd,
      totalPnlPercent,
      openPositions: positions.length,
      positions,
      stats: {
        ...this.stats,
        winRate: totalClosed > 0 ? ((this.stats.wins / totalClosed) * 100).toFixed(1) + '%' : 'N/A',
        totalClosed
      },
      tradeHistory: this.tradeHistory.slice(-50),
      balanceHistory: this.balanceHistory.slice(-100)
    };
  }

  // Get just positions
  getPositions() {
    return Array.from(this.positions.values());
  }

  // Get trade history
  getTradeHistory() {
    return this.tradeHistory.slice(-50);
  }
}

export default DemoWallet;
