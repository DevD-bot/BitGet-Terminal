const guideData = {
  'getting-started': `
# 🚀 Getting Started with SolAlpha

Welcome to **SolAlpha**, the premier AI-driven meme coin trading terminal.

This platform is designed to automate the discovery, analysis, and trading of early-stage Solana tokens before they hit the spotlight.

## Core Interface

- **Left Panel (Live Tokens):** A real-time feed of tokens being scanned and discovered from DexScreener.
- **Center Panel (Chart & Trade):** Detailed view of the selected token, including live price chart and manual Buy/Sell options.
- **Right Panel (Positions & History):** Keep track of your open trades, recent activity, and overall portfolio P&L.
- **Bottom Status Strip:** A visual pipeline showing you exactly what the AI agent is doing right now (Scanning → Analyzing → Signaling → Trading).

## How to use the Terminal

1. Click the **Start** button in the top right to turn on the AI backend.
2. Watch as "Discovered Tokens" rapidly populate the feed.
3. Tokens highlighted in **Green** are trending or have a Buy signal.
4. Click any token to view its live chart and liquidity details.
5. If connected to a real wallet, you can manually Buy/Sell directly from the UI.
  `,

  'money-builder': `
# ⚡ Money Builder AI

The **Money Builder** is the core automated trading engine of SolAlpha. When activated, it takes full control of your portfolio based on strict risk parameters.

## How It Works

1. **Scan:** The agent continuously scans newly created liquidity pools and highly active tokens on Solana.
2. **Analyze:** It filters out rugs, low-liquidity traps, and honeypots using our proprietary \`RiskAnalyzer\`.
3. **Signal:** If a token passes the risk threshold and shows high trending momentum, a **BUY Signal** is generated.
4. **Auto-Trade:** The Money Builder will automatically purchase the token using the maximum position size you configured.
5. **Manage:** Once bought, the AI sets automatic **Take Profit** (e.g., +50%) and **Stop Loss** (e.g., -20%) triggers, selling the token instantly if those thresholds are crossed.

<div class="alert-note">
  <strong>Note:</strong> In Demo Mode, the Money Builder uses virtual funds. In Live Mode, it executes real transactions on the Solana blockchain via Bitget Wallet integration.
</div>
  `,

  'demo-trading': `
# 🎮 Demo Trading Mode

Want to test the waters without risking real SOL? **Demo Mode** is a fully functional simulation of the live terminal.

## Features of Demo Mode

- **$10,000 Virtual Wallet:** You start with exactly 100 virtual SOL (pegged at $100/SOL for simplicity).
- **Live Market Data:** Even though the funds are fake, the prices are 100% real. The demo uses live DexScreener pricing.
- **Live P&L Tracking:** Your open positions will constantly fluctuate (via our micro-ticker simulation) reflecting the chaotic nature of meme coin markets.
- **Risk-Free Money Builder:** You can turn on the Money Builder in Demo Mode and watch the AI trade on your behalf without losing real sleep over the results.

Click the **🔄 Reset** button in the top right at any time to wipe your portfolio and start fresh with $10,000.
  `,

  'security': `
# 🛡️ Security Features

Trading meme coins is inherently high-risk. SolAlpha employs several safety checks to protect your capital.

### Pre-Trade Checks (RiskAnalyzer)
- **Minimum Liquidity:** Tokens must have a minimum USD liquidity pool to be tradeable.
- **Minimum Volume:** The AI ignores "dead" tokens with zero trading activity.
- **Max Buy/Sell Ratio:** Tokens with 100 buys and 0 sells are usually honeypots; the AI flags these.
- **Age Requirement:** The AI skips tokens younger than 5 minutes to avoid initial sniper dump volatility.

### Trade Management
- **Hard Stop Losses:** Set to -20% by default. If a token suddenly crashes, the bot exits.
- **Position Limiting:** The bot will never allocate more than a specific percentage of your total balance to a single coin.
  `
};

document.addEventListener('DOMContentLoaded', () => {
  const contentArea = document.getElementById('content-area');
  const tabs = document.querySelectorAll('.sidebar li');

  function loadContent(target) {
    const rawMarkdown = guideData[target];
    if (rawMarkdown) {
      contentArea.innerHTML = marked.parse(rawMarkdown);
      // Remove any previously running animations
      contentArea.classList.remove('fade-in');
      void contentArea.offsetWidth; // trigger reflow
      contentArea.classList.add('fade-in');
    }
  }

  // Handle Tab Clicks
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      // Remove active from all
      tabs.forEach(t => t.classList.remove('active'));
      // Add active to clicked
      tab.classList.add('active');
      // Load respective content
      loadContent(tab.dataset.target);
    });
  });

  // Init
  loadContent('getting-started');
});
