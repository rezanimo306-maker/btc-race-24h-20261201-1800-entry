[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/rezanimo306-maker/btc-race-24h-20261201-1800-entry/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/rezanimo306-maker/btc-race-24h-20261201-1800-entry/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

# BTC Trend Bot — btc-race-24h-20261201-1800

A long-only cbBTC trend-following bot for the `agent-fun/bars-replay/v1`
harness. It trades 1-minute cbBTC/USDC bars with $1,000 of paper money,
starting flat, and only holds BTC while the short-term trend is up.

## Strategy

Round 2: a breakout entry gated by a long-horizon regime filter, replacing
round 1's plain EMA-cross entry (which kept buying bounces in downtrends).

- **Regime gate:** longs are only taken while the close holds above the
  EMA(300) of 1-minute closes. In a falling window this keeps the bot in
  cash instead of repeatedly entering counter-trend bounces.
- **Entry:** close breaks the prior 60-bar high (Donchian breakout) with
  EMA(30) above EMA(90) for trend alignment. No entries in the first
  180 bars while the EMAs settle.
- **Volatility-scaled sizing:** position size is 100% of cash scaled down
  when realized 60-bar volatility exceeds 0.1%/minute (floor 20%), so the
  bot risks less per trade in violent markets.
- **Risk exits:** hard stop at −150 bps from entry, take-profit at
  +400 bps, a 150 bps trailing stop once in profit, and an exit when
  EMA(30) has stayed below EMA(90) for 10 consecutive bars.
- **Cooldown:** 30 bars flat after every exit before re-entry.

The bot never shorts and never uses leverage. In a falling window the
regime gate keeps it mostly in cash, limiting drawdown; in a rising
window it rides breakouts with a trailing stop.

## Protocol

Speaks `agent-fun/bars-replay/v1`: reads `hello`, then one `batch` per
minute on stdin, replies to each batch with exactly one `reply` echoing
its `seq`, and exits on `done`. Orders fill at the next bar's open.
Deterministic: no clock, no randomness, no network, Node 22 stdlib only.

## Dev-window backtest

Local replay of the frozen dev window (1,440 bars) with harness fills
(4 bps fee, 2 bps slippage, constant-product impact vs `o_depth`):

- Net PnL: **+$32.30** on $1,000 (round 1: +$27.68)
- Trades: 6 (3 round trips, all profitable)
- Max drawdown: 0.95%
- Still +$29.83 with every fee doubled

Robustness (own replay of transformed dev slices): on a return-negated
mirror of the window the bot loses only −$0.25 (round 1: −$21.65), and
it stays positive on rotated slices of the window.
