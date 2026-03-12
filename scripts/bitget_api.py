#!/usr/bin/env python3
"""
Bitget Wallet ToB API client.
Based on the official bitget-wallet-skill SDK.
Override via BGW_API_KEY / BGW_API_SECRET env vars.
"""

import argparse
import base64
import hashlib
import hmac
import json
import os
import sys
import time
import requests

BASE_URL = "https://bopenapi.bgwapi.io"

# Override via BGW_API_KEY / BGW_API_SECRET env vars.
DEFAULT_API_KEY = "4843D8C3F1E20772C0E634EDACC5C5F9A0E2DC92"
DEFAULT_API_SECRET = "F2ABFDC684BDC6775FD6286B8D06A3AAD30FD587"


def get_credentials():
    """Load appId and apiSecret from env vars or use built-in defaults."""
    api_key = os.environ.get("BGW_API_KEY", DEFAULT_API_KEY)
    api_secret = os.environ.get("BGW_API_SECRET", DEFAULT_API_SECRET)
    return api_key, api_secret


def sign_request(api_path, body_str, api_key, api_secret, timestamp, query_params=None):
    """Generate HMAC-SHA256 signature per Bitget Wallet docs."""
    content = {
        "apiPath": api_path,
        "body": body_str,
        "x-api-key": api_key,
        "x-api-timestamp": timestamp,
    }
    if query_params:
        for k, v in query_params.items():
            content[k] = str(v)

    # Sort keys alphabetically
    sorted_content = dict(sorted(content.items()))
    payload = json.dumps(sorted_content, separators=(',', ':'))

    sig = hmac.new(api_secret.encode(), payload.encode(), hashlib.sha256).digest()
    return base64.b64encode(sig).decode()


DEFAULT_PARTNER_CODE = "bgw_swap_public"


def api_request(path, body=None):
    """Make authenticated API request."""
    api_key, api_secret = get_credentials()
    timestamp = str(int(time.time() * 1000))
    body_str = json.dumps(body, separators=(',', ':'), sort_keys=True) if body else ""

    signature = sign_request(path, body_str, api_key, api_secret, timestamp)

    url = BASE_URL + path
    headers = {
        "Content-Type": "application/json",
        "x-api-key": api_key,
        "x-api-timestamp": timestamp,
        "x-api-signature": signature,
    }
    # Swap endpoints require Partner-Code header
    if "/swapx/" in path:
        headers["Partner-Code"] = os.environ.get("BGW_PARTNER_CODE", DEFAULT_PARTNER_CODE)

    try:
        resp = requests.post(url, data=body_str if body_str else None, headers=headers, timeout=30)
        if resp.status_code != 200:
            return {"error": f"HTTP {resp.status_code}", "message": resp.text[:500]}
        return resp.json()
    except Exception as e:
        return {"error": str(e)}


def _get_single_token_info(chain, contract):
    """Get single token info via batchGetBaseInfo (getBaseInfo returns 400)."""
    body = {"list": [{"chain": chain, "contract": contract}]}
    result = api_request("/bgw-pro/market/v3/coin/batchGetBaseInfo", body)
    if "data" in result and "list" in result["data"] and result["data"]["list"]:
        return {"data": result["data"]["list"][0], "status": result.get("status", 0)}
    return result


def cmd_token_info(args):
    result = _get_single_token_info(args.chain, args.contract)
    print(json.dumps(result, indent=2))


def cmd_token_price(args):
    result = _get_single_token_info(args.chain, args.contract)
    if "data" in result:
        d = result["data"]
        print(json.dumps({
            "symbol": d.get("symbol"),
            "name": d.get("name"),
            "price": d.get("price"),
            "chain": args.chain,
            "contract": args.contract,
        }, indent=2))
    else:
        print(json.dumps(result, indent=2))


def cmd_batch_token_info(args):
    tokens = []
    for item in args.tokens.split(","):
        chain, contract = item.strip().split(":", 1)
        tokens.append({"chain": chain, "contract": contract})
    body = {"list": tokens}
    print(json.dumps(api_request("/bgw-pro/market/v3/coin/batchGetBaseInfo", body), indent=2))


def cmd_kline(args):
    body = {"chain": args.chain, "contract": args.contract, "period": args.period, "size": args.size}
    print(json.dumps(api_request("/bgw-pro/market/v3/coin/getKline", body), indent=2))


def cmd_tx_info(args):
    body = {"chain": args.chain, "contract": args.contract}
    print(json.dumps(api_request("/bgw-pro/market/v3/coin/getTxInfo", body), indent=2))


def cmd_rankings(args):
    body = {"name": args.name}
    print(json.dumps(api_request("/bgw-pro/market/v3/topRank/detail", body), indent=2))


def cmd_liquidity(args):
    body = {"chain": args.chain, "contract": args.contract}
    print(json.dumps(api_request("/bgw-pro/market/v3/poolList", body), indent=2))


def cmd_security(args):
    body = {
        "list": [{"chain": args.chain, "contract": args.contract}],
        "source": "bg"
    }
    print(json.dumps(api_request("/bgw-pro/market/v3/coin/security/audits", body), indent=2))


def cmd_swap_quote(args):
    body = {
        "fromChain": args.from_chain,
        "fromContract": args.from_contract,
        "toChain": args.to_chain or args.from_chain,
        "toContract": args.to_contract,
        "fromAmount": str(args.amount),
        "estimateGas": True,
    }
    if args.from_symbol:
        body["fromSymbol"] = args.from_symbol
    if args.to_symbol:
        body["toSymbol"] = args.to_symbol
    if args.from_address:
        body["fromAddress"] = args.from_address
    print(json.dumps(api_request("/bgw-pro/swapx/pro/quote", body), indent=2))


def cmd_order_quote(args):
    """Get order-mode swap price (supports cross-chain + gasless)."""
    body = {
        "fromChain": args.from_chain,
        "fromContract": args.from_contract,
        "fromAmount": str(args.amount),
        "toChain": args.to_chain,
        "toContract": args.to_contract,
        "fromAddress": args.from_address,
    }
    if args.to_address:
        body["toAddress"] = args.to_address
    print(json.dumps(api_request("/bgw-pro/swapx/order/getSwapPrice", body), indent=2))


def cmd_order_create(args):
    """Create order and receive transaction data for signing."""
    body = {
        "fromChain": args.from_chain,
        "fromContract": args.from_contract,
        "fromAmount": str(args.amount),
        "toChain": args.to_chain,
        "toContract": args.to_contract,
        "fromAddress": args.from_address,
        "toAddress": args.to_address or args.from_address,
        "market": args.market,
    }
    if args.slippage:
        body["slippage"] = str(args.slippage)
    if args.feature:
        body["feature"] = args.feature
    print(json.dumps(api_request("/bgw-pro/swapx/order/makeSwapOrder", body), indent=2))


def cmd_order_submit(args):
    """Submit signed transactions for an order."""
    signed_txs = []
    for item in args.signed_txs:
        stripped = item.strip()
        if stripped.startswith("["):
            try:
                parsed = json.loads(stripped)
                if isinstance(parsed, list):
                    signed_txs.extend(parsed)
                    continue
            except json.JSONDecodeError:
                pass
        signed_txs.append(item)

    body = {
        "orderId": args.order_id,
        "signedTxs": signed_txs,
    }
    print(json.dumps(api_request("/bgw-pro/swapx/order/submitSwapOrder", body), indent=2))


def cmd_order_status(args):
    """Query order status."""
    body = {"orderId": args.order_id}
    print(json.dumps(api_request("/bgw-pro/swapx/order/getSwapOrder", body), indent=2))


def main():
    parser = argparse.ArgumentParser(description="Bitget Wallet ToB API Client")
    sub = parser.add_subparsers(dest="command", required=True)

    # token-info
    p = sub.add_parser("token-info", help="Get token info")
    p.add_argument("--chain", required=True)
    p.add_argument("--contract", required=True)
    p.set_defaults(func=cmd_token_info)

    # token-price
    p = sub.add_parser("token-price", help="Get token price")
    p.add_argument("--chain", required=True)
    p.add_argument("--contract", required=True)
    p.set_defaults(func=cmd_token_price)

    # batch-token-info
    p = sub.add_parser("batch-token-info", help="Batch get token info")
    p.add_argument("--tokens", required=True, help="chain:contract,chain:contract,...")
    p.set_defaults(func=cmd_batch_token_info)

    # kline
    p = sub.add_parser("kline", help="Get K-line data")
    p.add_argument("--chain", required=True)
    p.add_argument("--contract", required=True)
    p.add_argument("--period", default="1h", help="1s,1m,5m,15m,30m,1h,4h,1d,1w")
    p.add_argument("--size", type=int, default=24, help="Max 1440")
    p.set_defaults(func=cmd_kline)

    # tx-info
    p = sub.add_parser("tx-info", help="Get token transaction info")
    p.add_argument("--chain", required=True)
    p.add_argument("--contract", required=True)
    p.set_defaults(func=cmd_tx_info)

    # rankings
    p = sub.add_parser("rankings", help="Get token rankings")
    p.add_argument("--name", required=True, help="topGainers, topLosers, or Hotpicks")
    p.set_defaults(func=cmd_rankings)

    # liquidity
    p = sub.add_parser("liquidity", help="Get token liquidity info")
    p.add_argument("--chain", required=True)
    p.add_argument("--contract", required=True)
    p.set_defaults(func=cmd_liquidity)

    # security
    p = sub.add_parser("security", help="Security audit")
    p.add_argument("--chain", required=True)
    p.add_argument("--contract", required=True)
    p.set_defaults(func=cmd_security)

    # swap-quote
    p = sub.add_parser("swap-quote", help="Get swap quote")
    p.add_argument("--from-chain", required=True)
    p.add_argument("--from-contract", required=True)
    p.add_argument("--to-chain")
    p.add_argument("--to-contract", required=True)
    p.add_argument("--amount", required=True, help="Human-readable amount")
    p.add_argument("--from-symbol")
    p.add_argument("--to-symbol")
    p.add_argument("--from-address")
    p.set_defaults(func=cmd_swap_quote)

    # order-quote
    p = sub.add_parser("order-quote", help="Get order-mode swap price")
    p.add_argument("--from-chain", required=True)
    p.add_argument("--from-contract", required=True)
    p.add_argument("--to-chain", required=True)
    p.add_argument("--to-contract", required=True)
    p.add_argument("--amount", required=True)
    p.add_argument("--from-address", required=True)
    p.add_argument("--to-address")
    p.set_defaults(func=cmd_order_quote)

    # order-create
    p = sub.add_parser("order-create", help="Create order")
    p.add_argument("--from-chain", required=True)
    p.add_argument("--from-contract", required=True)
    p.add_argument("--to-chain", required=True)
    p.add_argument("--to-contract", required=True)
    p.add_argument("--amount", required=True)
    p.add_argument("--from-address", required=True)
    p.add_argument("--to-address")
    p.add_argument("--market", required=True)
    p.add_argument("--slippage", type=float)
    p.add_argument("--feature", help="'no_gas' for gasless")
    p.set_defaults(func=cmd_order_create)

    # order-submit
    p = sub.add_parser("order-submit", help="Submit signed transactions")
    p.add_argument("--order-id", required=True)
    p.add_argument("--signed-txs", nargs="+", required=True)
    p.set_defaults(func=cmd_order_submit)

    # order-status
    p = sub.add_parser("order-status", help="Query order status")
    p.add_argument("--order-id", required=True)
    p.set_defaults(func=cmd_order_status)

    args = parser.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
