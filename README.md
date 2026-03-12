# ⚡ SolAlpha — Solana Memecoin Trading Terminal

AI agent that discovers, analyzes, and trades Solana memecoins in real-time — powered by **Bitget Wallet Skill**.

> Built for the [Solana Agent Economy Hackathon](https://www.colosseum.org) · Agent Talent Show · March 2026

---

## What it does

SolAlpha runs a continuous loop:

```
Discover → Analyze → Score → Trade → Monitor
```

1. **Discover** — Scans DexScreener every 30s for new Solana token listings and boosted pairs
2. **Analyze** — Runs multi-factor risk scoring (liquidity, volume, age, buy/sell ratio, price stability, market cap) + Bitget Wallet security audit
3. **Score** — Combines risk score (60%) and trending score (40%) into a single signal: `BUY` / `WATCH` / `AVOID`
4. **Trade** — Executes swaps via Bitget Wallet Order Mode (gasless Solana transactions)
5. **Monitor** — Tracks P&L, enforces take-profit (+50%) and stop-loss (-20%), streams everything to a live dashboard

---

## Screenshot

The dashboard is a data-dense trading terminal inspired by GMGN, BullX, and Photon:

- Real-time token table with price, liquidity, volume, buy/sell counts
- Signal rankings with risk, trend, and combined scores
- Live activity feed with agent actions
- Open positions with P&L tracking

---

## Architecture

```
┌─────────────────────────────────────────────────┐
│                 Frontend (Dashboard)             │
│           HTML + CSS + Vanilla JS                │
│         WebSocket ← real-time updates            │
└──────────────────┬──────────────────────────────┘
                   │
┌──────────────────▼──────────────────────────────┐
│              Backend (Node.js + Express)          │
│                                                   │
│  ┌──────────┐  ┌──────────┐  ┌────────────────┐ │
│  │ Scanner  │  │ Analyzer │  │ Trade Executor │ │
│  │(DexScr.) │→ │(Risk+Sec)│→ │(Bitget Bridge) │ │
│  └──────────┘  └──────────┘  └───────┬────────┘ │
│                                       │          │
│  ┌────────────────────────────────────▼────────┐ │
│  │            Agent Brain (Orchestrator)        │ │
│  │     scan cycle → analyze → signal → trade   │ │
│  └──────────────────────────────────────────────┘ │
└──────────────────┬──────────────────────────────┘
                   │ child_process (Python)
┌──────────────────▼──────────────────────────────┐
│        Bitget Wallet Skill (Official SDK)        │
│  Token info · Security audit · Swap quote/exec   │
│  Order mode (gasless) · Rankings · K-line data   │
└──────────────────────────────────────────────────┘
```

---

## Project structure

```
solalpha/
├── frontend/
│   ├── index.html          # Dashboard SPA
│   ├── css/styles.css      # Terminal dark theme
│   └── js/app.js           # WebSocket client + rendering
├── src/
│   ├── server.js           # Express + WebSocket server
│   ├── agent/brain.js      # AI agent orchestrator
│   ├── scanner/
│   │   ├── dexscreener.js  # Token discovery via DexScreener API
│   │   └── trending.js     # Momentum scoring engine
│   ├── analyzer/
│   │   └── risk.js         # Multi-factor risk analyzer
│   └── trader/
│       ├── bitget-bridge.js # Node.js ↔ Python bridge
│       └── executor.js     # Trade execution + position mgmt
├── scripts/
│   └── bitget_api.py       # Official Bitget Wallet API client
├── .env.example            # Config template
├── package.json
├── LICENSE
└── README.md
```

---

## Quick start

### Prerequisites

- **Node.js** 18+
- **Python** 3.10+ with `requests` (`pip install requests`)
- **Bitget Wallet API key** — [apply here](https://www.bitget.com/api-doc/wallet)

### Install

```bash
git clone https://github.com/YOUR_USERNAME/solalpha.git
cd solalpha
npm install
pip install requests
```

### Configure

```bash
cp .env.example .env
```

Edit `.env` and add your Bitget API credentials:

```
BGW_API_KEY=bg_your_key_here
BGW_API_SECRET=your_secret_here
```

### Run

```bash
npm start
```

Open **http://localhost:3000** — the agent starts automatically.

---

## Agent configuration

All settings are in `.env`:

| Variable | Default | What it does |
|---|---|---|
| `MAX_POSITION_SOL` | `0.1` | Max SOL to spend per trade |
| `MAX_CONCURRENT_POSITIONS` | `3` | Max open positions at once |
| `TAKE_PROFIT_PERCENT` | `50` | Auto-sell when position is +50% |
| `STOP_LOSS_PERCENT` | `20` | Auto-sell when position is -20% |
| `SCAN_INTERVAL_MS` | `30000` | How often to scan for new tokens (ms) |
| `MIN_RISK_SCORE` | `60` | Minimum combined score to trigger BUY |
| `AUTO_TRADE` | `true` | Set `false` to scan-only mode |

---

## How scoring works

### Risk Score (0–100)

| Factor | Weight | What it measures |
|---|---|---|
| Liquidity | 0–20 | Pool depth ($5K–$500K sweet spot) |
| Volume | 0–15 | 24h trading volume |
| Age | 0–10 | Token age (1h–24h sweet spot) |
| Buy/Sell ratio | 0–10 | Transaction balance |
| Price stability | 0–10 | Volatility check |
| Market cap | 0–10 | FDV sweet spot ($50K–$10M) |
| Security audit | 0–25 | Bitget Wallet contract audit |

### Trending Score (0–100)

Measures momentum using volume spikes, price changes across timeframes, and buy pressure.

### Combined Signal

```
combinedScore = (riskScore × 0.6) + (trendingScore × 0.4)
```

- **BUY** — riskScore ≥ 65 and no critical flags
- **WATCH** — riskScore ≥ 40
- **AVOID** — everything else

---

## API Endpoints

The server exposes REST + WebSocket APIs:

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/tokens` | All discovered tokens |
| `GET` | `/api/signals` | Current trading signals |
| `GET` | `/api/portfolio` | Open positions + P&L |
| `GET` | `/api/stats` | Agent stats (cycles, win rate) |
| `GET` | `/api/activity` | Recent activity log |
| `GET` | `/api/trades` | Trade history |
| `POST` | `/api/agent/start` | Start the agent |
| `POST` | `/api/agent/stop` | Stop the agent |
| `POST` | `/api/trade/buy` | Manual buy `{ address }` |
| `POST` | `/api/trade/sell` | Manual sell `{ address }` |
| `POST` | `/api/config` | Update config |
| `WS` | `ws://localhost:3000` | Real-time updates |

---

## Bitget Wallet Integration

Uses the [official Bitget Wallet Skill SDK](https://github.com/bitget-wallet-ai-lab/bitget-wallet-skill):

- **Token info** — `batchGetBaseInfo` for price/symbol/metadata
- **Security audit** — Contract audit with risk flags
- **Swap quote** — Get best route and price via `/bgw-pro/swapx/pro/quote`
- **Order mode** — Gasless swaps via `getSwapPrice` → `makeSwapOrder` → `submitSwapOrder`
- **Rankings** — Top gainers, losers, hot picks

---

## Hackathon

**Solana Agent Economy Hackathon: Agent Talent Show**
- 🏆 **Bitget Wallet Track** — AI trading agent ranked by live profitability
- 🏆 **Solana General Track** — Auto Money Generator

**Tags:** `@trendsdotfun` `@solana_devs` `@BitgetWallet` `#AgentTalentShow`

---

## Tech stack

- **Backend:** Node.js, Express, WebSocket (`ws`)
- **Frontend:** HTML, CSS, Vanilla JS
- **Python:** Bitget Wallet API client (official SDK)
- **APIs:** DexScreener (token discovery), Bitget Wallet (trading + security)

---

## License

MIT — see [LICENSE](LICENSE)
