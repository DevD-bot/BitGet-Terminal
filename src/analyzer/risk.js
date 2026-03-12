// Risk Analyzer — Security audit + heuristic scoring for Solana tokens

import BitgetBridge from '../trader/bitget-bridge.js';

class RiskAnalyzer {
  constructor(config = {}) {
    this.bridge = new BitgetBridge();
    this.minLiquidity = config.minLiquidity || 5000;
    this.cache = new Map(); // address -> {score, timestamp}
    this.cacheTTL = 5 * 60 * 1000; // 5 minute cache
  }

  // Full risk analysis for a token
  async analyze(token) {
    const addr = token.address;
    
    // Check cache
    const cached = this.cache.get(addr);
    if (cached && Date.now() - cached.timestamp < this.cacheTTL) {
      return cached.result;
    }

    const checks = {
      liquidity: this._checkLiquidity(token),
      volume: this._checkVolume(token),
      age: this._checkAge(token),
      buySellBalance: this._checkBuySellBalance(token),
      priceStability: this._checkPriceStability(token),
      marketCap: this._checkMarketCap(token),
      securityAudit: { score: 0, maxScore: 25, details: 'Pending...' }
    };

    // Try Bitget security audit (async)
    try {
      const audit = await this.bridge.securityAudit(addr);
      checks.securityAudit = this._parseSecurityAudit(audit);
    } catch (err) {
      console.error(`[Risk] Security audit failed for ${addr}:`, err.message);
      checks.securityAudit = { score: 10, maxScore: 25, details: 'Audit unavailable — moderate caution' };
    }

    // Calculate total score
    const totalScore = Object.values(checks).reduce((sum, c) => sum + c.score, 0);
    const maxPossible = Object.values(checks).reduce((sum, c) => sum + c.maxScore, 0);
    const normalizedScore = Math.round((totalScore / maxPossible) * 100);

    // Generate signal
    let signal = 'AVOID';
    if (normalizedScore >= 70) signal = 'BUY';
    else if (normalizedScore >= 50) signal = 'WATCH';

    const result = {
      address: addr,
      symbol: token.symbol || '???',
      name: token.name || 'Unknown',
      riskScore: normalizedScore,
      signal,
      checks,
      analyzedAt: Date.now()
    };

    // Cache result
    this.cache.set(addr, { result, timestamp: Date.now() });

    return result;
  }

  // Liquidity check (0-20 points)
  _checkLiquidity(token) {
    const liq = token.liquidity || 0;
    let score = 0;
    let details = '';
    
    if (liq >= 100000) { score = 20; details = `$${(liq/1000).toFixed(0)}K — Excellent`; }
    else if (liq >= 50000) { score = 17; details = `$${(liq/1000).toFixed(0)}K — Very good`; }
    else if (liq >= 20000) { score = 14; details = `$${(liq/1000).toFixed(0)}K — Good`; }
    else if (liq >= 10000) { score = 10; details = `$${(liq/1000).toFixed(0)}K — Acceptable`; }
    else if (liq >= 5000) { score = 6; details = `$${(liq/1000).toFixed(1)}K — Low`; }
    else { score = 0; details = `$${liq.toFixed(0)} — Dangerously low`; }
    
    return { score, maxScore: 20, details };
  }

  // Volume check (0-15 points)
  _checkVolume(token) {
    const vol24h = token.volume24h || 0;
    let score = 0;
    let details = '';
    
    if (vol24h >= 100000) { score = 15; details = `$${(vol24h/1000).toFixed(0)}K — High volume`; }
    else if (vol24h >= 50000) { score = 12; details = `$${(vol24h/1000).toFixed(0)}K — Good volume`; }
    else if (vol24h >= 10000) { score = 9; details = `$${(vol24h/1000).toFixed(0)}K — Moderate`; }
    else if (vol24h >= 1000) { score = 5; details = `$${(vol24h/1000).toFixed(1)}K — Low`; }
    else { score = 0; details = `$${vol24h.toFixed(0)} — Very low`; }
    
    return { score, maxScore: 15, details };
  }

  // Age check (0-10 points) — too new is risky, sweet spot is 1h - 7d
  _checkAge(token) {
    if (!token.pairCreatedAt) return { score: 5, maxScore: 10, details: 'Unknown age' };
    
    const ageMs = Date.now() - token.pairCreatedAt;
    const ageHours = ageMs / (1000 * 60 * 60);
    let score = 0;
    let details = '';
    
    if (ageHours < 0.5) { score = 2; details = `${(ageHours*60).toFixed(0)}m — Very new, high risk`; }
    else if (ageHours < 6) { score = 7; details = `${ageHours.toFixed(1)}h — Early, good potential`; }
    else if (ageHours < 24) { score = 10; details = `${ageHours.toFixed(0)}h — Sweet spot`; }
    else if (ageHours < 168) { score = 8; details = `${(ageHours/24).toFixed(1)}d — Established`; }
    else { score = 4; details = `${(ageHours/24).toFixed(0)}d — Older token`; }
    
    return { score, maxScore: 10, details };
  }

  // Buy/sell balance (0-10 points)
  _checkBuySellBalance(token) {
    const txns = token.txns1h || { buys: 0, sells: 0 };
    const total = (txns.buys || 0) + (txns.sells || 0);
    
    if (total < 3) return { score: 3, maxScore: 10, details: 'Too few transactions' };
    
    const buyRatio = (txns.buys || 0) / total;
    let score = 0;
    let details = '';
    
    if (buyRatio > 0.7) { score = 10; details = `${(buyRatio*100).toFixed(0)}% buys — Strong buying`; }
    else if (buyRatio > 0.6) { score = 8; details = `${(buyRatio*100).toFixed(0)}% buys — Bullish`; }
    else if (buyRatio > 0.5) { score = 6; details = `${(buyRatio*100).toFixed(0)}% buys — Balanced`; }
    else if (buyRatio > 0.4) { score = 3; details = `${(buyRatio*100).toFixed(0)}% buys — Bearish`; }
    else { score = 0; details = `${(buyRatio*100).toFixed(0)}% buys — Heavy selling`; }
    
    return { score, maxScore: 10, details };
  }

  // Price stability (0-10 points) — moderate change is good, extreme is risky
  _checkPriceStability(token) {
    const p1h = Math.abs(token.priceChange1h || 0);
    const p24h = Math.abs(token.priceChange24h || 0);
    let score = 0;
    let details = '';
    
    // Moderate positive change is ideal
    if (p1h < 5 && p24h < 20) { score = 10; details = 'Stable — low volatility'; }
    else if (p1h < 15 && p24h < 50) { score = 8; details = 'Moderate movement'; }
    else if (p1h < 30 && p24h < 100) { score = 5; details = 'Volatile — be cautious'; }
    else { score = 2; details = 'Extreme volatility — high risk'; }
    
    return { score, maxScore: 10, details };
  }

  // Market cap check (0-10 points)
  _checkMarketCap(token) {
    const fdv = token.fdv || 0;
    let score = 0;
    let details = '';
    
    if (fdv >= 100000 && fdv <= 5000000) { score = 10; details = `$${(fdv/1000).toFixed(0)}K FDV — Sweet spot`; }
    else if (fdv >= 50000 && fdv < 100000) { score = 7; details = `$${(fdv/1000).toFixed(0)}K FDV — Very early`; }
    else if (fdv > 5000000 && fdv <= 20000000) { score = 6; details = `$${(fdv/1000000).toFixed(1)}M FDV — Mid cap`; }
    else if (fdv > 20000000) { score = 3; details = `$${(fdv/1000000).toFixed(0)}M FDV — Large, limited upside`; }
    else { score = 2; details = fdv > 0 ? `$${fdv.toFixed(0)} FDV — Micro` : 'Unknown FDV'; }
    
    return { score, maxScore: 10, details };
  }

  // Parse Bitget security audit result
  _parseSecurityAudit(audit) {
    if (!audit || audit.error) {
      return { score: 10, maxScore: 25, details: 'Audit not available' };
    }

    let score = 25; // Start with full marks, deduct for issues
    const issues = [];

    // Check for common red flags in audit data
    const data = audit.data || audit;
    
    if (data.is_honeypot === true || data.isHoneypot === true) {
      score -= 25;
      issues.push('HONEYPOT DETECTED');
    }
    
    if (data.is_open_source === false || data.isOpenSource === false) {
      score -= 5;
      issues.push('Not open source');
    }
    
    if (data.is_proxy === true || data.isProxy === true) {
      score -= 5;
      issues.push('Proxy contract');
    }
    
    if (data.can_take_back_ownership === true) {
      score -= 5;
      issues.push('Owner can reclaim');
    }
    
    if (data.owner_change_balance === true) {
      score -= 8;
      issues.push('Owner can change balances');
    }
    
    if (data.hidden_owner === true) {
      score -= 5;
      issues.push('Hidden owner');
    }
    
    if (data.selfdestruct === true) {
      score -= 10;
      issues.push('Has self-destruct');
    }

    const details = issues.length > 0 
      ? `⚠️ ${issues.join(', ')}`
      : '✅ No major issues found';

    return { score: Math.max(0, score), maxScore: 25, details };
  }
}

export default RiskAnalyzer;
