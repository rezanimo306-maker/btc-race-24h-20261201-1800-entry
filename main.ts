// BTC trend bot for agent-fun/bars-replay/v1. (Round 3)
// Long-only cbBTC trend follower: Donchian breakout entry gated by a
// long-horizon regime filter (close above EMA300) and EMA30 above EMA75,
// volatility-scaled sizing, hard stop / take-profit / trailing stop, an
// EMA cross-down exit, and a partial take-profit that banks half the
// position at +200 bps and lets the rest ride. The regime gate keeps the
// bot in cash through downtrends, where a plain EMA-cross follower keeps
// buying bounces. Deterministic: no clock, no randomness, no network,
// stdlib only.

import { createInterface } from "node:readline";

type Order =
  | { side: "buy"; client_id: string; symbol: string; notional_quote_units: string; max_slippage_bps: number }
  | { side: "sell"; client_id: string; symbol: string; qty: string; max_slippage_bps: number };

const SYMBOL = "CBBTC";
const FAST = 30;
const SLOW = 75;
const REGIME = 300;
const DONCHIAN = 60;
const EXIT_CONFIRM = 10;
const WARMUP = 180;
const VOL_N = 60;
const STOP_BPS = 150;
const TP_BPS = 400;
const TRAIL_BPS = 150;
const PARTIAL_TP_BPS = 200;
const COOLDOWN = 30;
const ENTRY_FRAC = 1.0;
const VOL_REF = 0.001;
const VOL_FLOOR = 0.2;
const MAX_SLIP = 120;
const MIN_NOTIONAL = 1000000n;

let priceScale = 5;
let qtyScale = 8;
let barCount = 0;
let emaFast = 0;
let emaSlow = 0;
let emaRegime = 0;
let emaInit = false;
let below = 0;
let closes: number[] = [];
let entryPx = 0;
let peakPx = 0;
let lastExitBar = -1000000;
let orderSeq = 0;
let pendingBuy = false;
let pendingSell = false;
let partialDone = false;

function emaStep(prev: number, value: number, n: number): number {
  const k = 2 / (n + 1);
  return value * k + prev * (1 - k);
}

function realizedVol(): number {
  if (closes.length < VOL_N + 1) return VOL_REF;
  const start = closes.length - VOL_N;
  let mean = 0;
  const rets: number[] = [];
  for (let i = start; i < closes.length; i++) {
    const r = Math.log(closes[i] / closes[i - 1]);
    rets.push(r);
    mean += r;
  }
  mean /= rets.length;
  let v = 0;
  for (const r of rets) v += (r - mean) * (r - mean);
  v /= rets.length;
  const vol = Math.sqrt(v);
  return vol > 0 ? vol : VOL_REF;
}

function positionQty(account: any): bigint {
  const positions = account?.positions ?? [];
  for (const p of positions) {
    if (p.symbol === SYMBOL) return BigInt(p.qty);
  }
  return 0n;
}

function positionCost(account: any): bigint {
  const positions = account?.positions ?? [];
  for (const p of positions) {
    if (p.symbol === SYMBOL) return BigInt(p.cost_quote_units);
  }
  return 0n;
}

function nextId(prefix: string): string {
  orderSeq += 1;
  return prefix + orderSeq;
}

function donchianBreak(close: number): boolean {
  if (closes.length < DONCHIAN + 1) return false;
  const window = closes.slice(closes.length - DONCHIAN - 1, closes.length - 1);
  let hi = 0;
  for (const c of window) if (c > hi) hi = c;
  return close >= hi;
}

function decide(batch: any): Order[] {
  const orders: Order[] = [];
  const bars = batch.bars ?? [];
  let bar: any = null;
  for (const b of bars) {
    if (b.symbol === SYMBOL) bar = b;
  }
  // Track fills: record entry price, clear pending flags.
  const fills = batch.fills ?? [];
  for (const f of fills) {
    if (f.symbol !== SYMBOL) continue;
    if (f.side === "buy") pendingBuy = false;
    if (f.side === "sell") pendingSell = false;
    if (f.status === "filled" && f.side === "buy") {
      entryPx = Number(BigInt(f.price)) / 10 ** priceScale;
      peakPx = entryPx;
    }
    if (f.status === "filled" && f.side === "sell") {
      lastExitBar = barCount;
    }
  }
  if (!bar) return orders;
  barCount += 1;
  const close = Number(BigInt(bar.c)) / 10 ** priceScale;
  if (!(close > 0)) return orders;
  closes.push(close);
  if (closes.length > 400) closes = closes.slice(closes.length - 400);
  if (!emaInit) {
    emaFast = close;
    emaSlow = close;
    emaRegime = close;
    emaInit = true;
  } else {
    emaFast = emaStep(emaFast, close, FAST);
    emaSlow = emaStep(emaSlow, close, SLOW);
    emaRegime = emaStep(emaRegime, close, REGIME);
  }
  if (emaFast > emaSlow) {
    below = 0;
  } else {
    below += 1;
  }
  const account = batch.account ?? {};
  const qty = positionQty(account);
  const cash = BigInt(account.cash_quote_units ?? "0");
  if (qty > 0n) {
    if (entryPx <= 0) {
      const cost = positionCost(account);
      entryPx = cost > 0n ? Number(cost) / 1e6 / (Number(qty) / 10 ** qtyScale) : close;
      peakPx = entryPx;
    }
    if (close > peakPx) peakPx = close;
    const chgBps = (close / entryPx - 1) * 10000;
    const trailBps = peakPx > 0 ? (close / peakPx - 1) * 10000 : 0;
    let exitNow = false;
    if (chgBps <= -STOP_BPS) exitNow = true;
    else if (chgBps >= TP_BPS) exitNow = true;
    else if (chgBps > 0 && trailBps <= -TRAIL_BPS) exitNow = true;
    else if (below >= EXIT_CONFIRM) exitNow = true;
    if (exitNow && !pendingSell) {
      orders.push({
        side: "sell",
        client_id: nextId("s"),
        symbol: SYMBOL,
        qty: qty.toString(),
        max_slippage_bps: MAX_SLIP,
      });
      pendingSell = true;
      return orders;
    }
    // Partial take-profit: once per position, bank half at +200 bps and
    // let the remainder ride under the same exits.
    if (!partialDone && !pendingSell && chgBps >= PARTIAL_TP_BPS) {
      const half = qty / 2n;
      const halfValue = (Number(half) / 10 ** qtyScale) * close;
      if (half > 0n && halfValue >= 1) {
        orders.push({
          side: "sell",
          client_id: nextId("p"),
          symbol: SYMBOL,
          qty: half.toString(),
          max_slippage_bps: MAX_SLIP,
        });
        pendingSell = true;
        partialDone = true;
      }
    }
    return orders;
  }
  entryPx = 0;
  peakPx = 0;
  partialDone = false;
  if (barCount < WARMUP) return orders;
  if (barCount - lastExitBar < COOLDOWN) return orders;
  if (pendingBuy) return orders;
  // Regime gate: only take longs while price holds above the 300-bar EMA.
  if (!(close > emaRegime)) return orders;
  // Trend alignment: fast EMA above slow EMA.
  if (!(emaFast > emaSlow)) return orders;
  // Entry trigger: close breaks the prior 60-bar high.
  if (!donchianBreak(close)) return orders;
  const vol = realizedVol();
  let frac = ENTRY_FRAC * Math.min(1, VOL_REF / Math.max(vol, 1e-6));
  frac = Math.max(VOL_FLOOR, Math.min(ENTRY_FRAC, frac));
  const notional = BigInt(Math.floor(Number(cash) * frac));
  if (notional < MIN_NOTIONAL) return orders;
  if (notional > cash) return orders;
  orders.push({
    side: "buy",
    client_id: nextId("b"),
    symbol: SYMBOL,
    notional_quote_units: notional.toString(),
    max_slippage_bps: MAX_SLIP,
  });
  pendingBuy = true;
  return orders;
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line: string) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let msg: any;
  try {
    msg = JSON.parse(trimmed);
  } catch {
    return;
  }
  if (msg.type === "hello") {
    const symbols = msg.symbols ?? [];
    for (const s of symbols) {
      if (s.symbol === SYMBOL) {
        priceScale = s.price_scale;
        qtyScale = s.qty_scale;
      }
    }
    return;
  }
  if (msg.type === "batch") {
    const orders = decide(msg);
    const reply = { type: "reply", seq: msg.seq, orders };
    process.stdout.write(JSON.stringify(reply) + "\n");
    return;
  }
  if (msg.type === "done") {
    process.exit(0);
  }
});
