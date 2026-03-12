// Trending Tracker — Identifies momentum and trending patterns

class TrendingTracker {
  constructor() {
    this.priceHistory = new Map();  // address -> [{price, timestamp}]
    this.volumeHistory = new Map(); // address -> [{volume, timestamp}]
    this.trendingScores = new Map();
    this.maxDataPoints = 100;
  }

  // Update tracking data for a token
  track(token) {
    const addr = token.address;
    if (!addr) return;
    
    const now = Date.now();
    
    // Track price
    if (!this.priceHistory.has(addr)) this.priceHistory.set(addr, []);
    const prices = this.priceHistory.get(addr);
    prices.push({ price: token.priceUsd || 0, timestamp: now });
    if (prices.length > this.maxDataPoints) prices.shift();
    
    // Track volume
    if (!this.volumeHistory.has(addr)) this.volumeHistory.set(addr, []);
    const volumes = this.volumeHistory.get(addr);
    volumes.push({ volume: token.volume1h || 0, timestamp: now });
    if (volumes.length > this.maxDataPoints) volumes.shift();
  }

  // Calculate trending score (0-100)
  calculateTrendingScore(token) {
    let score = 0;
    
    // 1. Volume spike detection (0-30 points)
    const volumeScore = this._volumeScore(token);
    score += volumeScore;
    
    // 2. Price momentum (0-25 points)
    const momentumScore = this._momentumScore(token);
    score += momentumScore;
    
    // 3. Buy/sell ratio (0-20 points)
    const buySellScore = this._buySellRatioScore(token);
    score += buySellScore;
    
    // 4. Recency bonus (0-15 points, newer = better)
    const recencyScore = this._recencyScore(token);
    score += recencyScore;
    
    // 5. Market cap sweet spot (0-10 points)
    const mcapScore = this._mcapScore(token);
    score += mcapScore;
    
    const totalScore = Math.min(100, Math.max(0, Math.round(score)));
    
    this.trendingScores.set(token.address, {
      total: totalScore,
      volume: volumeScore,
      momentum: momentumScore,
      buySell: buySellScore,
      recency: recencyScore,
      mcap: mcapScore,
      calculatedAt: Date.now()
    });
    
    return totalScore;
  }

  // Volume relative to liquidity — high volume/liquidity ratio = exciting
  _volumeScore(token) {
    const vol24h = token.volume24h || 0;
    const liq = token.liquidity || 1;
    const ratio = vol24h / liq;
    
    // ratio > 5x liquidity = very active
    if (ratio > 10) return 30;
    if (ratio > 5) return 25;
    if (ratio > 2) return 20;
    if (ratio > 1) return 15;
    if (ratio > 0.5) return 10;
    if (ratio > 0.1) return 5;
    return 0;
  }

  // Price momentum across timeframes
  _momentumScore(token) {
    let score = 0;
    
    // Short-term momentum (5m, 1h) weighted higher
    const p5m = token.priceChange5m || 0;
    const p1h = token.priceChange1h || 0;
    const p6h = token.priceChange6h || 0;
    const p24h = token.priceChange24h || 0;
    
    // Positive momentum across multiple timeframes is strongest
    if (p5m > 5) score += 8;
    else if (p5m > 0) score += 4;
    
    if (p1h > 10) score += 7;
    else if (p1h > 0) score += 3;
    
    if (p6h > 20) score += 5;
    else if (p6h > 0) score += 2;
    
    if (p24h > 50) score += 5;
    else if (p24h > 0) score += 2;
    
    return Math.min(25, score);
  }

  // More buys than sells = bullish
  _buySellRatioScore(token) {
    const txns1h = token.txns1h || { buys: 0, sells: 0 };
    const totalTxns = (txns1h.buys || 0) + (txns1h.sells || 0);
    
    if (totalTxns < 5) return 0; // Too few transactions
    
    const buyRatio = (txns1h.buys || 0) / totalTxns;
    
    if (buyRatio > 0.8) return 20;  // Overwhelmingly buying
    if (buyRatio > 0.7) return 15;
    if (buyRatio > 0.6) return 10;
    if (buyRatio > 0.5) return 5;
    return 0; // More selling
  }

  // Newer tokens get a recency boost
  _recencyScore(token) {
    if (!token.pairCreatedAt) return 5; // Unknown age, small bonus
    
    const ageMs = Date.now() - token.pairCreatedAt;
    const ageHours = ageMs / (1000 * 60 * 60);
    
    if (ageHours < 1) return 15;     // Under 1 hour old
    if (ageHours < 6) return 12;     // Under 6 hours
    if (ageHours < 24) return 10;    // Under 1 day
    if (ageHours < 72) return 7;     // Under 3 days
    if (ageHours < 168) return 4;    // Under 1 week
    return 0;
  }

  // Sweet spot market cap: not too small (scam), not too big (missed it)
  _mcapScore(token) {
    const fdv = token.fdv || 0;
    
    if (fdv >= 50000 && fdv <= 500000) return 10;   // $50K - $500K sweet spot
    if (fdv >= 500000 && fdv <= 2000000) return 7;  // $500K - $2M still good
    if (fdv >= 10000 && fdv < 50000) return 5;      // Very early
    if (fdv > 2000000 && fdv <= 10000000) return 3; // Getting big
    return 0;
  }

  // Get breakdown for a token
  getScoreBreakdown(address) {
    return this.trendingScores.get(address) || null;
  }

  // Rank all tracked tokens by trending score
  getTopTrending(tokens, limit = 20) {
    const scored = tokens.map(t => ({
      ...t,
      trendingScore: this.calculateTrendingScore(t)
    }));
    
    return scored
      .sort((a, b) => b.trendingScore - a.trendingScore)
      .slice(0, limit);
  }

  // Get price sparkline data for a token
  getPriceHistory(address) {
    return this.priceHistory.get(address) || [];
  }
}

export default TrendingTracker;
