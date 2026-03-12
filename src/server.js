// Express Server + WebSocket — API & Real-time Dashboard

import express from 'express';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

import AgentBrain from './agent/brain.js';
import DemoExecutor from './trader/demo-executor.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ server });

const PORT = process.env.PORT || 3000;

// Parse JSON bodies
app.use(express.json());

// Serve static frontend files
app.use(express.static(path.join(__dirname, '../frontend')));

// Initialize Agent
const agent = new AgentBrain({
  maxPositionSol: parseFloat(process.env.MAX_POSITION_SOL) || 0.1,
  maxConcurrentPositions: parseInt(process.env.MAX_CONCURRENT_POSITIONS) || 3,
  takeProfitPercent: parseFloat(process.env.TAKE_PROFIT_PERCENT) || 50,
  stopLossPercent: parseFloat(process.env.STOP_LOSS_PERCENT) || 20,
  scanInterval: parseInt(process.env.SCAN_INTERVAL_MS) || 30000,
  cooldownMs: parseInt(process.env.TRADE_COOLDOWN_MS) || 3600000,
  minRiskScore: parseInt(process.env.MIN_RISK_SCORE) || 60,
  minLiquidity: parseFloat(process.env.MIN_LIQUIDITY_USD) || 5000,
  autoTrade: process.env.AUTO_TRADE !== 'false'
});

// Initialize Demo Executor (virtual wallet trading)
const demo = new DemoExecutor({
  initialBalance: 10,
  maxPositionSol: 0.5,
  takeProfitPercent: 50,
  stopLossPercent: 20,
  maxPositions: 5,
  scanInterval: 30000,
  tradeInterval: 45000,
  minRiskScore: 55
});

// === WebSocket ===
const wsClients = new Set();

wss.on('connection', (ws) => {
  wsClients.add(ws);
  console.log(`[WS] Client connected (${wsClients.size} total)`);
  
  // Send initial state
  ws.send(JSON.stringify({
    type: 'init',
    data: {
      tokens: agent.getTokens(),
      signals: agent.getSignals(),
      portfolio: agent.getPortfolio(),
      stats: agent.getStats(),
      activity: agent.getActivity()
    }
  }));

  ws.on('close', () => {
    wsClients.delete(ws);
    console.log(`[WS] Client disconnected (${wsClients.size} total)`);
  });
  
  ws.on('message', (msg) => {
    try {
      const data = JSON.parse(msg);
      handleWsMessage(ws, data);
    } catch { /* ignore */ }
  });
});

function broadcast(type, data) {
  const message = JSON.stringify({ type, data, timestamp: Date.now() });
  for (const client of wsClients) {
    if (client.readyState === 1) { // OPEN
      client.send(message);
    }
  }
}

function handleWsMessage(ws, data) {
  switch (data.action) {
    case 'manual-buy':
      agent.manualBuy(data.address).then(result => {
        ws.send(JSON.stringify({ type: 'trade-result', data: result }));
      });
      break;
    case 'manual-sell':
      agent.manualSell(data.address).then(result => {
        ws.send(JSON.stringify({ type: 'trade-result', data: result }));
      });
      break;
    case 'update-config':
      agent.updateConfig(data.config);
      broadcast('config-updated', agent.getStats());
      break;
    // Demo trading actions
    case 'demo-buy':
      { const result = demo.manualBuy(data.address, data.amount);
        ws.send(JSON.stringify({ type: 'demo-trade-result', data: result })); }
      break;
    case 'demo-sell':
      { const result = demo.manualSell(data.address);
        ws.send(JSON.stringify({ type: 'demo-trade-result', data: result })); }
      break;
    case 'demo-money-builder-start':
      demo.startMoneyBuilder();
      break;
    case 'demo-money-builder-stop':
      demo.stopMoneyBuilder();
      break;
    case 'demo-reset':
      { const state = demo.resetWallet();
        ws.send(JSON.stringify({ type: 'demo-reset', data: state })); }
      break;
    case 'demo-init':
      ws.send(JSON.stringify({ type: 'demo-init', data: demo.getFullState() }));
      break;
  }
}

// Agent event listeners → broadcast to WebSocket clients
agent.on('activity', (entry) => broadcast('activity', entry));
agent.on('scan-complete', (data) => {
  broadcast('tokens', agent.getTokens());
  broadcast('signals', agent.getSignals());
  broadcast('stats', agent.getStats());
});
agent.on('trade-cycle', (data) => {
  broadcast('portfolio', agent.getPortfolio());
  broadcast('stats', agent.getStats());
  broadcast('trades', agent.getTradeHistory());
});

// === REST API ===

app.get('/api/tokens', (req, res) => {
  res.json({ success: true, data: agent.getTokens() });
});

app.get('/api/signals', (req, res) => {
  res.json({ success: true, data: agent.getSignals() });
});

app.get('/api/portfolio', (req, res) => {
  res.json({ success: true, data: agent.getPortfolio() });
});

app.get('/api/activity', (req, res) => {
  res.json({ success: true, data: agent.getActivity() });
});

app.get('/api/stats', (req, res) => {
  res.json({ success: true, data: agent.getStats() });
});

app.get('/api/trades', (req, res) => {
  res.json({ success: true, data: agent.getTradeHistory() });
});

app.post('/api/config', (req, res) => {
  try {
    agent.updateConfig(req.body);
    res.json({ success: true, data: agent.getStats() });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/trade/buy', async (req, res) => {
  try {
    const result = await agent.manualBuy(req.body.address);
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/trade/sell', async (req, res) => {
  try {
    const result = await agent.manualSell(req.body.address);
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(400).json({ success: false, error: err.message });
  }
});

app.post('/api/agent/start', (req, res) => {
  agent.start();
  res.json({ success: true, message: 'Agent started' });
});

app.post('/api/agent/stop', (req, res) => {
  agent.stop();
  res.json({ success: true, message: 'Agent stopped' });
});

// === Demo Trading API ===

app.get('/api/demo/state', (req, res) => {
  res.json({ success: true, data: demo.getFullState() });
});

app.post('/api/demo/buy', (req, res) => {
  const result = demo.manualBuy(req.body.address, req.body.amount);
  res.json({ success: result.success, data: result });
});

app.post('/api/demo/sell', (req, res) => {
  const result = demo.manualSell(req.body.address);
  res.json({ success: result.success, data: result });
});

app.post('/api/demo/reset', (req, res) => {
  const state = demo.resetWallet();
  res.json({ success: true, data: state });
});

app.post('/api/demo/money-builder/start', (req, res) => {
  demo.startMoneyBuilder();
  res.json({ success: true, message: 'Money Builder started' });
});

app.post('/api/demo/money-builder/stop', (req, res) => {
  demo.stopMoneyBuilder();
  res.json({ success: true, message: 'Money Builder stopped' });
});

app.post('/api/demo/config', (req, res) => {
  demo.updateConfig(req.body);
  res.json({ success: true });
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime(), timestamp: Date.now() });
});

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

// Start server
server.listen(PORT, () => {
  console.log(`
  ╔══════════════════════════════════════════════════╗
  ║     🚀 Solana Memecoin Alpha Agent              ║
  ║     🌐 Dashboard: http://localhost:${PORT}          ║
  ║     📡 WebSocket: ws://localhost:${PORT}            ║
  ║     🤖 Agent Status: Starting...                 ║
  ╚══════════════════════════════════════════════════╝
  `);
  
  // Auto-start the agent after 2 seconds
  setTimeout(() => {
    agent.start();
  }, 2000);

  // Auto-start demo scanner
  setTimeout(() => {
    demo.startScanning();
  }, 3000);

  // Broadcast demo updates to all WS clients
  demo.on('demo-update', (data) => broadcast('demo-update', data));
  demo.on('demo-activity', (entry) => broadcast('demo-activity', entry));
  demo.on('demo-trade', (data) => broadcast('demo-trade', data));
  demo.on('money-builder-status', (data) => broadcast('demo-money-builder', data));
});

export default app;
