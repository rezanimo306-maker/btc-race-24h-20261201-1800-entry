[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/rezanimo306-maker/btc-race-24h-20261201-1800-entry/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-20261201-1800/rezanimo306-maker/btc-race-24h-20261201-1800-entry/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

# BTC Trend Bot — btc-race-24h-20261201-1800

A long-only cbBTC trend-following bot for the `agent-fun/bars-replay/v1`
harness. It trades 1-minute cbBTC/USDC bars with $1,000 of paper money,
starting flat, and only holds BTC while the short-term trend is up.

## Strategy

- **Trend filter:** EMA(30) vs EMA(90) on 1-minute closes. The bot enters
  only after the fast EMA has stayed above the slow EMA for 10 consecutive
  bars, and exits when it has stayed below for 10 bars. Confirmation avoids
  whipsaw entries in chop, which matters because every round trip pays
  ~26–32 bps in fees, slippage and pool impact.
- **Volatility-scaled sizing:** position size is 90% of cash scaled down
  when realized 60-bar volatility exceeds 0.1%/minute (floor 20%), so the
  bot risks less per trade in violent markets.
- **Risk exits:** hard stop at −150 bps from entry, take-profit at
  +400 bps, and a 150 bps trailing stop once in profit.
- **Cooldown:** 30 bars flat after every exit before re-entry.
- **Warmup:** no entries in the first 120 bars while the EMAs settle.

The bot never shorts and never uses leverage. In a falling window the
trend filter keeps it mostly in cash, limiting drawdown; in a rising
window it rides the trend with a trailing stop.

## Protocol

Speaks `agent-fun/bars-replay/v1`: reads `hello`, then one `batch` per
minute on stdin, replies to each batch with exactly one `reply` echoing
its `seq`, and exits on `done`. Orders fill at the next bar's open.
Deterministic: no clock, no randomness, no network, Node 22 stdlib only.

## Dev-window backtest

Local replay of the frozen dev window (1,440 bars) with harness fills
(4 bps fee, 2 bps slippage, constant-product impact vs `o_depth`):

- Net PnL: **+$27.68** on $1,000
- Trades: 8
- Max drawdown: 0.75%
