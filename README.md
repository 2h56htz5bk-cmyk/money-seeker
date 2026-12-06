# Chud Seeker site

Static GitHub Pages site (no build step).

- `index.html` landing page, links to the chart.
- `chart.html` full-screen GEX chart (`js/chart-page.js`).
- `js/gex-bubbles.js` **reusable** bubble renderer for TradingView Lightweight Charts v4.
- `data/candles/{SPX,SPY,QQQ}.json` real 1-minute candles (see below).
- `data/levels.json` DEMO GEX snapshots (synthetic; not live, not vendor data).

## Candle data
Source: Yahoo Finance chart API (`query1.finance.yahoo.com/v8/finance/chart/{SPY,QQQ,^GSPC}`, `interval=1m`),
fetched Sun Dec 6 2026. Sessions: Thu Dec 3 and Fri Dec 4, 2026, regular hours 09:30-15:59 ET. The
zero-volume 16:00 closing print is dropped. `premarket_low` is the 04:00-09:29 ET low per day (SPY/QQQ only;
Yahoo has no index premarket for ^GSPC). The page aggregates 1m into 3m/5m/15m in the browser.
```
{ symbol, yahoo_symbol, source, fetched, timezone, sessions:[...], premarket_low:{date:price}, bars:[{time(unix s, UTC), open, high, low, close, volume}] }
```

## GEX data schema (`data/levels.json`, schema_version 2)
Compatible with the earlier file: `ticker, timestamp, spot, king, call_wall, put_wall, flip, chud_nodes[], strikes[], snapshots[]`.
Changes: `price_series` moved out to `data/candles/`; `snapshots` now list only SIGNIFICANT strikes per bucket
(rows appear/disappear), every 3 minutes; `strike_step` added; top-level `demo: true`.
```
tickers.SPY = {
  ticker, demo, timestamp (ISO), spot, strike_step, king, call_wall, put_wall, flip, chud_nodes:[...],
  strikes:[{strike, gex}],                       // latest snapshot
  snapshots:[{ time (unix s), strikes:[{strike, gex}] }]   // gex in dollars, + = call side, - = put side
}
```
King of a snapshot = strike with the largest |gex|. `GexBubbles.deriveLevels(snapshot, spot, step)` derives
king/call/put/flip/chud from a snapshot with the same rules the demo generator uses.

## Reusing `gex-bubbles.js` (e.g. a private real-data page)
```html
<div class="stage" style="position:relative"><div id="chart" style="position:absolute;inset:0"></div></div>
<script src="https://unpkg.com/lightweight-charts@4.2.3/dist/lightweight-charts.standalone.production.js"></script>
<script src="js/gex-bubbles.js"></script>
```
```js
const chart = LightweightCharts.createChart(el, { layout:{ background:{ type:'Solid', color:'rgba(0,0,0,0)' } }, autoSize:true, /* ... */ });
const series = chart.addCandlestickSeries({ priceLineVisible:false });
const overlay = GexBubbles.create({ chart, series, container: el, timeOffset: 0 });
overlay.setData({ snapshots, spot, marks:[{ price, label:'Premarket Low', color:'#2dd4bf' }] });
overlay.setOptions({ bubbles:true, tags:true });
```
The chart background MUST be transparent: the overlay canvas sits behind the chart canvases so bubbles draw behind
the candles. `timeOffset` is added to snapshot times to match the candle times you pass to the chart (this site
shifts by the ET offset so the UTC axis reads Eastern). The overlay redraws via requestAnimationFrame on
visible-range changes and re-checks the price-scale mapping briefly after changes/interaction.

## Notes
- Do not publish live vendor-derived GEX (e.g. Theta Data personal plan forbids redistribution/derived works)
  from this public repo. The demo levels here are synthetic.
- Charts by TradingView Lightweight Charts (Apache-2.0, attribution logo kept).
