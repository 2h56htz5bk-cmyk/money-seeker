/* Chud Seeker chart page: real candles (data/candles/*.json) + demo GEX bubbles (data/levels.json). */
(function () {
  "use strict";
  var LWC = LightweightCharts;
  var $ = function (id) { return document.getElementById(id); };
  var UP = "#5f8ec9", DOWN = "#d5d6da";
  var TICKERS = ["SPX", "SPY", "QQQ"], TFS = [1, 3, 5, 15];
  var st = { t: "SPY", tf: 3, bub: true, lvl: true };
  var manual = null, candles = {}, levels = null, chart, cs, e9, e21, overlay, lines = [], pmLine = null, off = 0, cur = null;

  // Seconds to add so the UTC time axis reads America/New_York.
  function etOffset(unix) {
    var p = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(new Date(unix * 1000)), o = {};
    p.forEach(function (x) { o[x.type] = +x.value; });
    return Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute, o.second) / 1000 - unix;
  }

  function aggregate(bars, m) {
    if (m === 1) return bars.slice();
    var out = [], day0 = null, lastDay = null, cur2 = null, bucketKey = null;
    bars.forEach(function (b) {
      var day = Math.floor((b.time + off) / 86400);
      if (day !== lastDay) { lastDay = day; day0 = b.time; bucketKey = null; }
      var k = Math.floor((b.time - day0) / (m * 60));
      if (k !== bucketKey || !cur2) {
        bucketKey = k; cur2 = { time: day0 + k * m * 60, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume };
        out.push(cur2);
      } else {
        cur2.high = Math.max(cur2.high, b.high); cur2.low = Math.min(cur2.low, b.low); cur2.close = b.close; cur2.volume += b.volume;
      }
    });
    return out;
  }

  function ema(data, n) {
    var k = 2 / (n + 1), prev = null, out = [];
    data.forEach(function (c, i) {
      prev = prev == null ? c.close : c.close * k + prev * (1 - k);
      if (i >= n - 1) out.push({ time: c.time + off, value: prev });
    });
    return out;
  }

  function fmt(v) { return v == null ? "—" : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function etStamp(unix) {
    return new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(unix * 1000)) + " ET";
  }

  function makeChart() {
    chart = LWC.createChart($("chart"), {
      layout: { background: { type: LWC.ColorType.Solid, color: "rgba(0,0,0,0)" }, textColor: "#8b8f9a", fontFamily: '"JetBrains Mono",ui-monospace,Menlo,Consolas,monospace', fontSize: 11 },
      grid: { vertLines: { color: "rgba(255,255,255,0.035)" }, horzLines: { color: "rgba(255,255,255,0.045)" } },
      crosshair: { mode: LWC.CrosshairMode.Normal, vertLine: { color: "rgba(160,165,180,.45)", width: 1, style: LWC.LineStyle.Dashed, labelBackgroundColor: "#2b2f3a" }, horzLine: { color: "rgba(160,165,180,.45)", width: 1, style: LWC.LineStyle.Dashed, labelBackgroundColor: "#2b2f3a" } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0, bottom: 0 }, minimumWidth: 58 },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 9, barSpacing: 9, minBarSpacing: 1.5, fixLeftEdge: true },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: { time: true, price: false }, axisDoubleClickReset: { time: true, price: false } },
      autoSize: true,
    });
    cs = chart.addCandlestickSeries({ upColor: UP, downColor: DOWN, borderUpColor: UP, borderDownColor: DOWN, wickUpColor: UP, wickDownColor: DOWN, borderVisible: false, priceLineVisible: false, priceLineColor: "#dfe1e6", priceFormat: { type: "price", precision: 2, minMove: 0.01 },
      autoscaleInfoProvider: function (orig) {
        if (manual) return { priceRange: { minValue: manual.lo, maxValue: manual.hi } };
        var r = orig(); if (!r) return r;
        var sp = (r.priceRange.maxValue - r.priceRange.minValue) || r.priceRange.maxValue * 0.002;
        r.priceRange.maxValue += sp * 0.1; r.priceRange.minValue -= sp * 0.09; return r;
      } });
    var lo = { lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false, priceFormat: { type: "price", precision: 2, minMove: 0.01 } };
    e9 = chart.addLineSeries(Object.assign({ color: "#4f8dff" }, lo));
    e21 = chart.addLineSeries(Object.assign({ color: "#ec6a96" }, lo));
    window.__chart = { chart: chart, cs: null };
    var ab = document.getElementById("btn-auto");
    window.__chart.cs = cs; window.__chart.getManual = function () { return manual; };
    function setManual(m) { manual = m; chart.applyOptions({}); if (overlay) overlay.redraw(); }
    window.__chart.setManual = setManual;
    if (ab) ab.onclick = function () { setManual(null); };
    // TradingView-style vertical control. Lightweight Charts only pans vertically with autoscale off, so we own the manual price range:
    // drag in the plot = pan up/down, drag the price axis = stretch/squeeze, double-tap the axis or press "A" = autoscale again.
    (function () {
      var el = $("chart"), g = null, downs = 0, lastAxisTap = 0;
      el.addEventListener("pointerdown", function (e) {
        downs++; if (downs > 1) { g = null; return; }
        if (e.pointerType === "mouse" && e.button !== 0) return;
        var r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, H = chart.paneSize().height, aw = chart.priceScale("right").width();
        if (y > H) return;
        var hi = cs.coordinateToPrice(0), lo = cs.coordinateToPrice(H); if (hi == null || lo == null || !(hi > lo)) return;
        var axis = x > el.clientWidth - aw;
        if (axis) { var now = performance.now(); if (now - lastAxisTap < 380) { setManual(null); lastAxisTap = 0; return; } lastAxisTap = now; }
        g = { x: x, y: y, lo: lo, hi: hi, H: H, axis: axis, active: false };
      }, true);
      window.addEventListener("pointermove", function (e) {
        if (!g) return; var r = el.getBoundingClientRect(), dx = e.clientX - r.left - g.x, dy = e.clientY - r.top - g.y;
        if (g.axis) { if (Math.abs(dy) < 3) return; var c0 = (g.hi + g.lo) / 2, h0 = (g.hi - g.lo) / 2, h1 = h0 * Math.exp(dy / (g.H * 0.45)); setManual({ lo: c0 - h1, hi: c0 + h1 }); return; }
        if (!g.active && Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx) * 0.35) g.active = true;
        if (g.active) { var dp = (dy / g.H) * (g.hi - g.lo); setManual({ lo: g.lo + dp, hi: g.hi + dp }); }
      }, true);
      var up = function () { downs = Math.max(0, downs - 1); g = null; };
      window.addEventListener("pointerup", up, true); window.addEventListener("pointercancel", up, true);
    })();
    overlay = GexBubbles.create({ chart: chart, series: cs, container: $("chart"), timeOffset: 0 });
    chart.subscribeCrosshairMove(function (p) {
      var d = p && p.seriesData && p.seriesData.get(cs);
      $("lg-ohlc").textContent = d ? "O " + fmt(d.open) + "  H " + fmt(d.high) + "  L " + fmt(d.low) + "  C " + fmt(d.close) : "";
    });
  }

  function setLines() {
    lines.forEach(function (l) { cs.removePriceLine(l); }); lines = [];
    if (!st.lvl || !levels) return;
    var r = levels.tickers[st.t], add = function (p, c, t) { if (p == null) return; lines.push(cs.createPriceLine({ price: p, color: c, lineWidth: 1, lineStyle: LWC.LineStyle.Dashed, axisLabelVisible: true, title: t || "" })); };
    // Axis price tags only (no in-pane titles) so they never collide with the bubble tags.
    add(r.king, "#ffcc33");
    if (r.call_wall !== r.king) add(r.call_wall, "#22c55e");
    if (r.put_wall !== r.king) add(r.put_wall, "#ef4444");
    add(r.flip, "#8b5cf6");
    (r.chud_nodes || []).forEach(function (n) { add(n, "#e5e7eb"); });
  }

  function load() {
    var bars = candles[st.t];
    if (!bars || !levels) return;
    var meta = bars.meta, data = aggregate(bars.bars, st.tf);
    off = etOffset(data[0].time);
    var shifted = data.map(function (c) { return { time: c.time + off, open: c.open, high: c.high, low: c.low, close: c.close }; });
    cs.setData(shifted); e9.setData(ema(data, 9)); e21.setData(ema(data, 21));
    var r = levels.tickers[st.t];
    overlay.setData({ snapshots: r.snapshots.map(function (s) { return { time: s.time + off, strikes: s.strikes }; }), spot: r.spot, marks: [] });
    setLines();
    if (pmLine) { cs.removePriceLine(pmLine); pmLine = null; }
    var days = Object.keys(meta.premarket_low || {}).sort(), pm = days.length ? meta.premarket_low[days[days.length - 1]] : null;
    if (pm != null) pmLine = cs.createPriceLine({ price: pm, color: "#2dd4bf", lineWidth: 1, lineStyle: LWC.LineStyle.Solid, axisLabelVisible: true, title: "" });
    overlay.setData({ snapshots: r.snapshots.map(function (s) { return { time: s.time + off, strikes: s.strikes }; }), spot: r.spot, marks: pm != null ? [{ price: pm, label: "Premarket Low", color: "#2dd4bf" }] : [] });
    var last = data[data.length - 1];
    cur = last;
    var w = $("chart").clientWidth, want = Math.max(36, Math.min(Math.floor(w / 7), 400));
    var n = shifted.length, perDay = Math.round(390 / st.tf);
    want = Math.min(want, perDay + 2);
    manual = null;
    chart.timeScale().setVisibleLogicalRange({ from: n - want, to: n + 15 });
    $("lg-sym").textContent = st.t; $("lg-tf").textContent = st.tf + "m"; $("lg-px").textContent = fmt(last.close);
    $("hd-title").textContent = st.t + " " + st.tf + "m GEX " + fmt(last.close);
    $("hd-time").textContent = etStamp(last.time + st.tf * 60 - 60 >= last.time ? last.time + (st.tf - 1) * 60 : last.time);
    document.title = "Chud Seeker · " + st.t + " " + st.tf + "m GEX chart";
    document.querySelectorAll("#tabs button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.t === st.t); });
    document.querySelectorAll("#tfs button").forEach(function (b) { b.setAttribute("aria-pressed", +b.dataset.tf === st.tf); });
    overlay.redraw();
  }

  function init() {
    var h = (location.hash || "").replace("#", "").toUpperCase();
    if (TICKERS.indexOf(h) > -1) st.t = h;
    var tf = +new URLSearchParams(location.search).get("tf");
    if (TFS.indexOf(tf) > -1) st.tf = tf;
    makeChart();
    document.querySelectorAll("#tabs button").forEach(function (b) { b.onclick = function () { st.t = b.dataset.t; history.replaceState(null, "", "#" + st.t); load(); }; });
    document.querySelectorAll("#tfs button").forEach(function (b) { b.onclick = function () { st.tf = +b.dataset.tf; load(); }; });
    $("tg-bub").onclick = function () { st.bub = !st.bub; this.setAttribute("aria-pressed", st.bub); overlay.setOptions({ bubbles: st.bub, tags: st.bub }); };
    $("tg-lvl").onclick = function () { st.lvl = !st.lvl; this.setAttribute("aria-pressed", st.lvl); setLines(); };
    Promise.all([fetch("data/levels.json").then(function (r) { return r.json(); })].concat(TICKERS.map(function (t) {
      return fetch("data/candles/" + t + ".json").then(function (r) { return r.json(); }).then(function (j) { candles[t] = { bars: j.bars, meta: j }; });
    }))).then(function (res) { levels = res[0]; load(); })
      .catch(function () { $("stage").insertAdjacentHTML("beforeend", '<div class="err">Chart data could not be loaded. Please refresh.</div>'); });
  }
  init();
})();
