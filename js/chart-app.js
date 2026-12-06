/**
 * Wires the public landing-page demo chart (SPX / SPY / QQQ Trinity)
 * to data/levels.json and the reusable gex-bubbles overlay.
 */
(function () {
  "use strict";

  var TICKERS = ["SPX", "SPY", "QQQ"];
  var DATA_URL = "data/levels.json";
  var chart = null;
  var series = null;
  var overlay = null;
  var bundle = null;
  var active = "SPX";

  function $(id) { return document.getElementById(id); }

  function formatPrice(ticker, px) {
    if (px == null || !isFinite(px)) return "—";
    var d = ticker === "SPX" ? 2 : 2;
    return px.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function formatTimeStamp(iso) {
    if (!iso) return "Example session · not live";
    try {
      var d = new Date(iso);
      var fmt = new Intl.DateTimeFormat("en-US", {
        weekday: "short", month: "short", day: "numeric", year: "numeric",
        hour: "numeric", minute: "2-digit", timeZone: "America/New_York",
      });
      return "Demo · " + fmt.format(d) + " ET · not live";
    } catch (e) {
      return "Example session · not live";
    }
  }

  function fillLegend(row) {
    var el = $("chart-legend");
    if (!el) return;
    var king = row.king, callWall = row.call_wall, putWall = row.put_wall;
    var kingIsCall = king != null && callWall != null && Number(king) === Number(callWall);
    var kingIsPut = king != null && putWall != null && Number(king) === Number(putWall);
    var items = [];
    if (king != null) {
      items.push({
        label: kingIsCall ? "King · Call Wall" : kingIsPut ? "King · Put Wall" : "King",
        color: "#fde047",
        value: king,
      });
    }
    if (callWall != null && !kingIsCall) items.push({ label: "Call Wall", color: "#22c55e", value: callWall });
    if (putWall != null && !kingIsPut) items.push({ label: "Put Wall", color: "#ef4444", value: putWall });
    if (row.flip != null) items.push({ label: "Flip", color: "#8b5cf6", value: row.flip });
    (row.chud_nodes || []).forEach(function (n, i) {
      items.push({ label: i === 0 ? "Chud ▲" : "Chud ▼", color: "#e5e7eb", value: n });
    });
    el.innerHTML = items.map(function (it) {
      return '<div class="item"><i class="sw" style="background:' + it.color + '"></i>' +
        '<span>' + it.label + '</span><span class="px">' + it.value + "</span></div>";
    }).join("");
  }

  function setActiveTab(ticker) {
    var tabs = document.querySelectorAll(".chart-tabs [data-ticker]");
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute("data-ticker") === ticker;
      tabs[i].setAttribute("aria-selected", on ? "true" : "false");
    }
  }

  function makeChart(container) {
    var c = LightweightCharts.createChart(container, {
      layout: {
        background: { type: LightweightCharts.ColorType.Solid, color: "#0c1018" },
        textColor: "#9aa6bd",
        fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif',
      },
      grid: {
        vertLines: { color: "#1a2233" },
        horzLines: { color: "#1a2233" },
      },
      rightPriceScale: {
        borderColor: "#222b3d",
        scaleMargins: { top: 0.08, bottom: 0.08 },
      },
      timeScale: {
        borderColor: "#222b3d",
        timeVisible: true,
        secondsVisible: false,
      },
      crosshair: {
        vertLine: { color: "rgba(158,176,207,0.4)", width: 1, style: 3 },
        horzLine: { color: "rgba(158,176,207,0.4)", width: 1, style: 3 },
      },
      handleScroll: { vertTouchDrag: false },
    });
    var s = c.addCandlestickSeries({
      upColor: "#22c55e",
      downColor: "#ef4444",
      borderUpColor: "#22c55e",
      borderDownColor: "#ef4444",
      wickUpColor: "#22c55e",
      wickDownColor: "#ef4444",
    });
    return { chart: c, series: s };
  }

  // Demo session is America/New_York on Dec 4, 2026 (EST, UTC-5).
  // Lightweight Charts v4 axis labels are UTC, so shift times so the
  // clock on the axis reads Eastern.
  var ET_SECONDS = -5 * 3600;
  function toChartTime(unix) {
    return unix + ET_SECONDS;
  }

  function priceExtent(row, candles) {
    var vals = [];
    (candles || []).forEach(function (c) {
      vals.push(c.low, c.high);
    });
    [row.king, row.call_wall, row.put_wall, row.flip].concat(row.chud_nodes || []).forEach(function (v) {
      if (v != null && isFinite(Number(v))) vals.push(Number(v));
    });
    var minV = Math.min.apply(null, vals);
    var maxV = Math.max.apply(null, vals);
    var pad = (maxV - minV) * 0.1 || 1;
    return { minValue: minV - pad, maxValue: maxV + pad };
  }

  function loadTicker(ticker) {
    if (!bundle || !bundle.tickers || !bundle.tickers[ticker]) return;
    active = ticker;
    setActiveTab(ticker);
    var row = bundle.tickers[ticker];
    var candles = (row.price_series || []).map(function (b) {
      return { time: toChartTime(b.time), open: b.open, high: b.high, low: b.low, close: b.close };
    });
    var extent = priceExtent(row, candles);
    series.applyOptions({
      priceFormat: { type: "price", precision: 2, minMove: 0.01 },
      autoscaleInfoProvider: function () {
        return { priceRange: extent };
      },
    });
    series.setData(candles);
    chart.timeScale().fitContent();

    var last = candles.length ? candles[candles.length - 1] : null;
    var lastTime = last ? last.time : row.snapshots && row.snapshots.length
      ? toChartTime(row.snapshots[row.snapshots.length - 1].time)
      : null;
    var snapshots = (row.snapshots || []).map(function (snap) {
      return { time: toChartTime(snap.time), strikes: snap.strikes };
    });

    if ($("chart-ticker")) $("chart-ticker").textContent = ticker;
    if ($("chart-spot")) $("chart-spot").textContent = formatPrice(ticker, row.spot);
    if ($("chart-stamp")) $("chart-stamp").textContent = formatTimeStamp(row.timestamp);
    fillLegend(row);

    overlay.setData({
      strikes: row.strikes || [],
      snapshots: snapshots,
      levels: {
        king: row.king,
        call_wall: row.call_wall,
        put_wall: row.put_wall,
        flip: row.flip,
        chud_nodes: row.chud_nodes || [],
      },
      lastTime: lastTime,
    });
  }

  function onResize() {
    var el = $("gex-chart");
    if (!chart || !el) return;
    chart.applyOptions({ width: el.clientWidth, height: el.clientHeight });
    if (overlay) overlay.redraw();
  }

  function showError(msg) {
    var el = $("gex-chart");
    if (!el) return;
    el.innerHTML = '<p class="chart-error">' + msg + "</p>";
  }

  function init() {
    var el = $("gex-chart");
    if (!el || typeof LightweightCharts === "undefined" || typeof createGexBubbleOverlay !== "function") {
      return;
    }
    var made = makeChart(el);
    chart = made.chart;
    series = made.series;
    overlay = createGexBubbleOverlay({ chart: chart, series: series, container: el });
    onResize();
    window.addEventListener("resize", onResize);

    var tabs = document.querySelectorAll(".chart-tabs [data-ticker]");
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].addEventListener("click", function (ev) {
        var t = ev.currentTarget.getAttribute("data-ticker");
        if (t && TICKERS.indexOf(t) !== -1) loadTicker(t);
      });
    }

    fetch(DATA_URL, { cache: "no-cache" })
      .then(function (res) {
        if (!res.ok) throw new Error("Could not load demo data");
        return res.json();
      })
      .then(function (data) {
        bundle = data;
        var first = TICKERS.find(function (t) { return data.tickers && data.tickers[t]; }) || "SPX";
        loadTicker(first);
      })
      .catch(function () {
        showError("Demo data could not be loaded. Please refresh the page.");
      });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
