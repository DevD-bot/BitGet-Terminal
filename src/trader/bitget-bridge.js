// Bitget Wallet API Bridge — Node.js ↔ Python (official SDK)
// Uses the official bitget-wallet-skill bitget_api.py CLI

import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SCRIPTS_DIR = path.resolve(__dirname, '../../scripts');

class BitgetBridge {
  constructor() {
    this.pythonCmd = 'python';
    this.scriptPath = path.join(SCRIPTS_DIR, 'bitget_api.py');
    this.timeout = 30000;
  }

  // Execute bitget_api.py CLI and return parsed JSON
  async _exec(args) {
    return new Promise((resolve, reject) => {
      const proc = spawn(this.pythonCmd, [this.scriptPath, ...args], {
        cwd: SCRIPTS_DIR,
        timeout: this.timeout,
        env: { ...process.env }
      });

      let stdout = '';
      let stderr = '';

      proc.stdout.on('data', (data) => { stdout += data.toString(); });
      proc.stderr.on('data', (data) => { stderr += data.toString(); });

      proc.on('close', (code) => {
        if (code !== 0) {
          // Try to parse stdout anyway
          try {
            const result = JSON.parse(stdout.trim());
            resolve(result);
          } catch {
            reject(new Error(`BGW command failed (code ${code}): ${stderr.slice(0, 300)}`));
          }
          return;
        }

        try {
          const trimmed = stdout.trim();
          if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            resolve(JSON.parse(trimmed));
          } else {
            // Find JSON in output
            const lines = trimmed.split('\n');
            for (const line of lines.reverse()) {
              try {
                if (line.trim().startsWith('{') || line.trim().startsWith('[')) {
                  resolve(JSON.parse(line.trim()));
                  return;
                }
              } catch { /* continue */ }
            }
            resolve({ raw: trimmed });
          }
        } catch {
          resolve({ raw: stdout.trim() });
        }
      });

      proc.on('error', (err) => {
        if (err.code === 'ENOENT' && this.pythonCmd === 'python') {
          this.pythonCmd = 'python3';
          this._exec(args).then(resolve).catch(reject);
        } else {
          reject(err);
        }
      });
    });
  }

  // Get token info (uses batchGetBaseInfo under the hood)
  async getTokenInfo(contractAddress) {
    console.log(`[BGW] Getting info for ${contractAddress}`);
    return this._exec([
      'token-info',
      '--chain', '501',
      '--contract', contractAddress
    ]);
  }

  // Get token price
  async getTokenPrice(contractAddress = '') {
    console.log(`[BGW] Getting price for ${contractAddress || 'SOL'}`);
    const addr = contractAddress || 'So11111111111111111111111111111111111111112';
    return this._exec([
      'token-price',
      '--chain', '501',
      '--contract', addr
    ]);
  }

  // Security audit
  async securityAudit(contractAddress) {
    console.log(`[BGW] Security audit for ${contractAddress}`);
    return this._exec([
      'security',
      '--chain', '501',
      '--contract', contractAddress
    ]);
  }

  // Get swap quote (SOL → Token or Token → SOL)
  async swapQuote(fromContract, toContract, amount) {
    const solAddr = 'So11111111111111111111111111111111111111112';
    const from = fromContract || solAddr;
    const to = toContract || solAddr;
    console.log(`[BGW] Swap quote: ${amount} from ${from.slice(0,8)}... → ${to.slice(0,8)}...`);
    return this._exec([
      'swap-quote',
      '--from-chain', '501',
      '--from-contract', from,
      '--to-contract', to,
      '--amount', amount.toString()
    ]);
  }

  // Order Mode — Get swap price (gasless, cross-chain)
  async orderQuote(fromContract, toContract, amount, fromAddress, toAddress) {
    const solAddr = 'So11111111111111111111111111111111111111112';
    console.log(`[BGW] Order quote: ${amount}`);
    return this._exec([
      'order-quote',
      '--from-chain', '501',
      '--from-contract', fromContract || solAddr,
      '--to-chain', '501',
      '--to-contract', toContract || solAddr,
      '--amount', amount.toString(),
      '--from-address', fromAddress
    ]);
  }

  // Order Mode — Create order
  async orderCreate(fromContract, toContract, amount, fromAddress, toAddress, market, slippage = 1) {
    const solAddr = 'So11111111111111111111111111111111111111112';
    const args = [
      'order-create',
      '--from-chain', '501',
      '--from-contract', fromContract || solAddr,
      '--to-chain', '501',
      '--to-contract', toContract || solAddr,
      '--amount', amount.toString(),
      '--from-address', fromAddress,
      '--to-address', toAddress || fromAddress,
      '--market', market
    ];
    if (slippage) args.push('--slippage', slippage.toString());
    console.log(`[BGW] Order create: ${amount}`);
    return this._exec(args);
  }

  // Order Mode — Submit signed order
  async orderSubmit(orderId, signedTxs) {
    console.log(`[BGW] Order submit: ${orderId}`);
    const args = [
      'order-submit',
      '--order-id', orderId,
      '--signed-txs', ...signedTxs
    ];
    return this._exec(args);
  }

  // Order Mode — Check order status
  async orderStatus(orderId) {
    return this._exec([
      'order-status',
      '--order-id', orderId
    ]);
  }

  // Get rankings
  async getRankings(name = 'topGainers') {
    return this._exec([
      'rankings',
      '--name', name
    ]);
  }

  // Get K-line data
  async getKline(contractAddress, period = '1h') {
    return this._exec([
      'kline',
      '--chain', '501',
      '--contract', contractAddress,
      '--period', period
    ]);
  }

  // Get liquidity
  async getLiquidity(contractAddress) {
    return this._exec([
      'liquidity',
      '--chain', '501',
      '--contract', contractAddress
    ]);
  }

  // Test connection
  async testConnection() {
    try {
      const result = await this.getTokenPrice('');
      console.log('[BGW] Connection test:', result?.price ? 'OK' : 'No data');
      return { success: true, data: result };
    } catch (err) {
      console.error('[BGW] Connection test failed:', err.message);
      return { success: false, error: err.message };
    }
  }
}

export default BitgetBridge;
