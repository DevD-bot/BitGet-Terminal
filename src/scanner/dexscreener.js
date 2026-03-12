// DexScreener API Client — Token Discovery for Solana
// Free API, no auth required, 300 req/min for search endpoints

const BASE_URL = 'https://api.dexscreener.com';

class DexScreenerScanner {
  constructor() {
    this.seenTokens = new Map(); // address -> timestamp
    this.discoveredTokens = [];
    this.maxHistory = 500;
  }

  // Get latest token profiles across all chains, filter to Solana
  async getLatestTokens() {
    try {
      const res = await fetch(`${BASE_URL}/token-profiles/latest/v1`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      
      // Filter Solana tokens only
      const solanaTokens = (data || []).filter(t => 
        t.chainId === 'solana'
      );
      
      return solanaTokens.map(t => ({
        address: t.tokenAddress,
        chainId: t.chainId,
        icon: t.icon || null,
        description: t.description || '',
        url: t.url || '',
        links: t.links || [],
        source: 'token-profiles'
      }));
    } catch (err) {
      console.error('[Scanner] getLatestTokens error:', err.message);
      return [];
    }
  }

  // Get tokens with most active boosts (promoted tokens — often high attention)
  async getBoostedTokens() {
    try {
      const res = await fetch(`${BASE_URL}/token-boosts/top/v1`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      
      const solanaTokens = (data || []).filter(t => 
        t.chainId === 'solana'
      );
      
      return solanaTokens.map(t => ({
        address: t.tokenAddress,
        chainId: t.chainId,
        amount: t.amount || 0,
        totalAmount: t.totalAmount || 0,
        icon: t.icon || null,
        description: t.description || '',
        url: t.url || '',
        source: 'boosted'
      }));
    } catch (err) {
      console.error('[Scanner] getBoostedTokens error:', err.message);
      return [];
    }
  }

  // Search for specific pairs on Solana
  async searchPairs(query) {
    try {
      const res = await fetch(`${BASE_URL}/latest/dex/search?q=${encodeURIComponent(query)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      
      const solPairs = (data.pairs || []).filter(p => 
        p.chainId === 'solana'
      );
      
      return solPairs.map(p => this._parsePairData(p));
    } catch (err) {
      console.error('[Scanner] searchPairs error:', err.message);
      return [];
    }
  }

  // Get pools for a specific token address
  async getTokenPools(tokenAddress) {
    try {
      const res = await fetch(`${BASE_URL}/token-pairs/v1/solana/${tokenAddress}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return (data.pairs || data || []).map(p => this._parsePairData(p));
    } catch (err) {
      console.error('[Scanner] getTokenPools error:', err.message);
      return [];
    }
  }

  // Get pair data by address
  async getPairByAddress(pairAddress) {
    try {
      const res = await fetch(`${BASE_URL}/latest/dex/pairs/solana/${pairAddress}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.pairs && data.pairs.length > 0) {
        return this._parsePairData(data.pairs[0]);
      }
      return null;
    } catch (err) {
      console.error('[Scanner] getPairByAddress error:', err.message);
      return null;
    }
  }

  // Get multiple tokens by addresses (up to 30)
  async getTokensByAddresses(addresses) {
    try {
      const addrStr = addresses.slice(0, 30).join(',');
      const res = await fetch(`${BASE_URL}/tokens/v1/solana/${addrStr}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      return (data || []).map(p => this._parsePairData(p));
    } catch (err) {
      console.error('[Scanner] getTokensByAddresses error:', err.message);
      return [];
    }
  }

  // Main scan loop — discover new tokens
  async scan() {
    const [latestTokens, boostedTokens] = await Promise.all([
      this.getLatestTokens(),
      this.getBoostedTokens()
    ]);

    const allTokenAddresses = new Set();
    const newDiscoveries = [];

    // Combine all token sources
    const allSources = [...latestTokens, ...boostedTokens];
    
    for (const token of allSources) {
      if (!token.address || allTokenAddresses.has(token.address)) continue;
      allTokenAddresses.add(token.address);
      
      // Check if we've seen this token before
      if (!this.seenTokens.has(token.address)) {
        this.seenTokens.set(token.address, Date.now());
        newDiscoveries.push(token);
      }
    }

    // Enrich new discoveries with pool data
    const enrichedDiscoveries = [];
    for (const token of newDiscoveries.slice(0, 10)) { // Limit to 10 per scan to avoid rate limits
      const pools = await this.getTokenPools(token.address);
      if (pools.length > 0) {
        const bestPool = pools.sort((a, b) => (b.liquidity || 0) - (a.liquidity || 0))[0];
        enrichedDiscoveries.push({
          ...token,
          ...bestPool,
          discoveredAt: Date.now()
        });
      } else {
        enrichedDiscoveries.push({
          ...token,
          discoveredAt: Date.now()
        });
      }
    }

    // Add to history, keep only most recent
    this.discoveredTokens = [...enrichedDiscoveries, ...this.discoveredTokens].slice(0, this.maxHistory);
    
    console.log(`[Scanner] Found ${newDiscoveries.length} new tokens, ${enrichedDiscoveries.length} enriched`);
    return enrichedDiscoveries;
  }

  // Parse pair data from DexScreener response
  _parsePairData(pair) {
    return {
      address: pair.baseToken?.address || pair.tokenAddress || '',
      pairAddress: pair.pairAddress || '',
      name: pair.baseToken?.name || pair.name || 'Unknown',
      symbol: pair.baseToken?.symbol || pair.symbol || '???',
      chainId: pair.chainId || 'solana',
      dex: pair.dexId || '',
      
      // Price data
      priceUsd: parseFloat(pair.priceUsd) || 0,
      priceNative: parseFloat(pair.priceNative) || 0,
      priceChange5m: pair.priceChange?.m5 || 0,
      priceChange1h: pair.priceChange?.h1 || 0,
      priceChange6h: pair.priceChange?.h6 || 0,
      priceChange24h: pair.priceChange?.h24 || 0,
      
      // Volume
      volume5m: pair.volume?.m5 || 0,
      volume1h: pair.volume?.h1 || 0,
      volume6h: pair.volume?.h6 || 0,
      volume24h: pair.volume?.h24 || 0,
      
      // Liquidity
      liquidity: pair.liquidity?.usd || 0,
      liquidityBase: pair.liquidity?.base || 0,
      liquidityQuote: pair.liquidity?.quote || 0,
      
      // Transactions
      txns5m: pair.txns?.m5 || { buys: 0, sells: 0 },
      txns1h: pair.txns?.h1 || { buys: 0, sells: 0 },
      txns24h: pair.txns?.h24 || { buys: 0, sells: 0 },
      
      // Market cap
      fdv: pair.fdv || 0,
      marketCap: pair.marketCap || 0,
      
      // Meta
      pairCreatedAt: pair.pairCreatedAt || null,
      url: pair.url || `https://dexscreener.com/solana/${pair.baseToken?.address || ''}`,
      
      // Socials  
      info: pair.info || {},
      boosts: pair.boosts || {}
    };
  }

  // Get all discovered tokens
  getDiscoveredTokens() {
    return this.discoveredTokens;
  }

  // Clear old seen tokens (older than 24h)
  pruneSeenTokens() {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    for (const [addr, ts] of this.seenTokens.entries()) {
      if (ts < cutoff) this.seenTokens.delete(addr);
    }
  }
}

export default DexScreenerScanner;
