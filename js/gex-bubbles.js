/*!
 * Chud Seeker GEX bubbles: reusable renderer for TradingView Lightweight Charts v4.
 *
 * Draws horizontal rows of glowing ellipses ("bubbles") at the significant
 * strikes of each time bucket, BEHIND the candles, plus right-side tags
 * ("King $15.8M" and amber strength %).
 *
 * Mount: <div class="stage" style="position:relative">
 *          <div id="chart" style="position:absolute;inset:0"></div>   <- LWC goes here,
 *        </div>                                                          background transparent
 * The overlay inserts its own <canvas> as the first child of the container's
 * parent (z-index 0) and lifts the container to z-index 1.
 *
 * const overlay = GexBubbles.create({ chart, series, container, timeOffset });
 * overlay.setData({ snapshots, spot, marks: [{price,label,color}] });  // schema: README.md
 * overlay.setOptions({ bubbles: true, tags: true });
 * overlay.redraw(); overlay.destroy();
 *
 * Data: snapshots = [{ time: unixSeconds, strikes: [{ strike, gex }] }]
 *   - only SIGNIFICANT strikes need be listed; rows appear/disappear over time
 *   - gex > 0 => amber/gold, gex < 0 => purple; the largest |gex| strike in a
 *     snapshot is the King (bright gold, glow, biggest)
 *   - `timeOffset` (seconds) is added to every snapshot time so it lines up with
 *     the candle times you gave the chart (e.g. -18000 to show ET on a UTC axis)
 */
(function (global) {
  "use strict";

  var COLORS = {
    king: "255,204,51",     // bright gold
    pos: "196,150,48",      // dim amber
    neg: "139,92,246",      // violet
    tagAmber: "#e0a526",
    tagKing: "#ffffff",
  };

  function formatMoney(v) {
    var a = Math.abs(v);
    if (a >= 1e9) return "$" + (a / 1e9).toFixed(1) + "B";
    if (a >= 1e6) return "$" + (a / 1e6).toFixed(1) + "M";
    if (a >= 1e3) return "$" + (a / 1e3).toFixed(0) + "K";
    return "$" + a.toFixed(0);
  }

  /** King / walls / flip / chud nodes derived from one snapshot (same rules as the demo generator). */
  function deriveLevels(snapshot, spot, step) {
    var st = (snapshot && snapshot.strikes) || [];
    if (!st.length) return null;
    var king = st.reduce(function (m, r) { return Math.abs(r.gex) > Math.abs(m.gex) ? r : m; });
    var pos = st.filter(function (r) { return r.gex > 0 && r.strike !== king.strike; })
      .sort(function (a, b) { return b.gex - a.gex; });
    var neg = st.filter(function (r) { return r.gex < 0; });
    var above = st.filter(function (r) { return r.gex > 0 && r.strike > spot; });
    var below = neg.filter(function (r) { return r.strike < spot; });
    var best = function (arr, sign) { return arr.reduce(function (m, r) { return sign * r.gex > sign * m.gex ? r : m; }); };
    var call = above.length ? best(above, 1).strike : king.strike;
    var put = below.length ? best(below, -1).strike : (neg.length ? best(neg, -1).strike : king.strike);
    var flip = Math.round((put + king.strike) / 2 / (step || 1)) * (step || 1);
    return {
      king: king.strike, call_wall: call, put_wall: put, flip: flip,
      chud_nodes: pos.map(function (r) { return r.strike; }).filter(function (s) { return s !== call && s !== flip; }).slice(0, 2),
    };
  }

  function create(opts) {
    var chart = opts.chart, series = opts.series, container = opts.container;
    var timeOffset = opts.timeOffset || 0;
    var state = { bubbles: true, tags: true };
    var snaps = [], marks = [], tagYs = [], maxAbs = 1, raf = 0, destroyed = false;
    var canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:0";
    var host = container.parentElement;
    if (getComputedStyle(host).position === "static") host.style.position = "relative";
    container.style.zIndex = "1";
    host.insertBefore(canvas, host.firstChild);

    function schedule() {
      if (destroyed || raf) return;
      raf = requestAnimationFrame(function () { raf = 0; draw(); });
    }

    function pane() {
      var w = container.clientWidth, h = container.clientHeight;
      var pw = 0, th = 0;
      try { pw = chart.priceScale("right").width(); } catch (e) {}
      try { th = chart.timeScale().height(); } catch (e) {}
      return { w: w, h: h, pw: w - pw, ph: h - th };
    }

    function ellipse(ctx, x, y, rx, ry) {
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    }

    function draw() {
      if (destroyed) return;
      var p = pane();
      var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      if (canvas.width !== Math.round(p.w * dpr) || canvas.height !== Math.round(p.h * dpr)) {
        canvas.width = Math.round(p.w * dpr); canvas.height = Math.round(p.h * dpr);
      }
      var ctx = canvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, p.w, p.h);
      if (!snaps.length || p.pw < 10 || p.ph < 10) return;

      var ts = chart.timeScale();
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, p.pw, p.ph); ctx.clip();

      // Visible snapshots only, thinned so neighbouring ellipses overlap ~15%.
      var xs = [], i, x;
      for (i = 0; i < snaps.length; i++) {
        x = ts.timeToCoordinate(snaps[i].time + timeOffset);
        xs.push(x);
      }
      var gap = null;
      for (i = 1; i < xs.length; i++) {
        if (xs[i] != null && xs[i - 1] != null && xs[i] !== xs[i - 1]) { gap = Math.abs(xs[i] - xs[i - 1]); break; }
      }
      if (gap == null) gap = 6;
      var minGap = Math.max(gap, 9);
      var step = Math.max(1, Math.ceil(minGap / gap - 1e-6));
      var rx = Math.max(3, Math.min(minGap * 0.55, 15));
      var maxRy = Math.max(6, Math.min(15, p.ph * 0.02));
      var minRy = Math.max(1.5, maxRy * 0.2);

      var latest = -1;
      tagYs = [];
      if (state.bubbles) {
        var kingPass = [];
        for (i = 0; i < snaps.length; i += step) {
          x = xs[i];
          if (x == null || x < -rx * 2 || x > p.pw + rx * 2) continue;
          var st = snaps[i].strikes, kmax = 0, kidx = -1, j;
          for (j = 0; j < st.length; j++) { var a = Math.abs(st[j].gex); if (a > kmax) { kmax = a; kidx = j; } }
          for (j = 0; j < st.length; j++) {
            var y = series.priceToCoordinate(st[j].strike);
            if (y == null || y < -20 || y > p.ph + 20) continue;
            var g = st[j].gex, f = Math.sqrt(Math.abs(g) / maxAbs);
            var ry = minRy + (maxRy - minRy) * Math.min(1, f);
            if (j === kidx) { kingPass.push([x, y, ry * 1.1]); continue; }
            ctx.fillStyle = "rgba(" + (g > 0 ? COLORS.pos : COLORS.neg) + "," + (0.38 + 0.4 * f).toFixed(2) + ")";
            ellipse(ctx, x, y, rx, ry); ctx.fill();
          }
        }
        // King row: glow pass then crisp pass
        if (kingPass.length) {
          ctx.save();
          ctx.shadowColor = "rgba(" + COLORS.king + ",0.95)";
          ctx.shadowBlur = 16;
          ctx.fillStyle = "rgba(" + COLORS.king + ",0.92)";
          for (i = 0; i < kingPass.length; i++) { ellipse(ctx, kingPass[i][0], kingPass[i][1], rx, kingPass[i][2]); ctx.fill(); }
          ctx.restore();
          ctx.fillStyle = "rgba(255,226,120,0.55)";
          for (i = 0; i < kingPass.length; i++) { ellipse(ctx, kingPass[i][0], kingPass[i][1], rx * 0.8, kingPass[i][2] * 0.55); ctx.fill(); }
        }
      }

      // Right-side tags from the newest snapshot that is on screen.
      if (state.tags) {
        for (i = snaps.length - 1; i >= 0; i--) {
          if (xs[i] != null && xs[i] <= p.pw + 2) { latest = i; break; }
        }
        if (latest >= 0) {
          var rows = snaps[latest].strikes.slice().sort(function (a, b) { return Math.abs(b.gex) - Math.abs(a.gex); });
          if (rows.length) {
            var kingAbs = Math.abs(rows[0].gex), usedY = [];
            ctx.textBaseline = "middle"; ctx.textAlign = "left";
            var tx0 = xs[latest] + rx + 8;
            for (var r = 0; r < rows.length; r++) {
              var ty = series.priceToCoordinate(rows[r].strike);
              if (ty == null || ty < 6 || ty > p.ph - 6) continue;
              var pct = Math.round(Math.abs(rows[r].gex) / kingAbs * 100);
              if (r > 0 && (pct < 50 || rows[r].gex < 0)) continue;
              if (usedY.some(function (u) { return Math.abs(u - ty) < 13; })) continue;
              usedY.push(ty); tagYs.push(ty);
              if (r === 0) {
                ctx.font = "700 11px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";
                ctx.fillStyle = COLORS.tagKing;
                var kt = "King " + formatMoney(rows[r].gex);
                ctx.fillText(kt, Math.min(tx0, p.pw - ctx.measureText(kt).width - 6), ty);
              } else {
                ctx.font = "600 10px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";
                ctx.fillStyle = COLORS.tagAmber;
                ctx.fillText(pct + "%", Math.min(tx0, p.pw - 34), ty);
              }
            }
          }
        }
      }
      // Extra labelled marks (e.g. Premarket Low): small coloured text just above the line, right side.
      ctx.font = "600 10px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace";
      ctx.textAlign = "right"; ctx.textBaseline = "alphabetic";
      marks.forEach(function (m) {
        var my = series.priceToCoordinate(m.price);
        if (my == null || my < 12 || my > p.ph) return;
        ctx.fillStyle = m.color || "#2dd4bf";
        var below = tagYs.some(function (u) { return Math.abs(u - (my - 9)) < 12; });
        ctx.fillText(m.label, p.pw - 8, below ? my + 13 : my - 5);
      });
      ctx.restore();
    }

    // The price scale autoscales AFTER the visible range changes, with no event of its own.
    // So after any change (and during pointer/wheel interaction) watch the price->pixel
    // mapping for a short window and redraw only when it actually moved.
    var sig = "", watchUntil = 0, watching = false;
    function signature() {
      var ts = chart.timeScale(), a = series.coordinateToPrice(0), b = series.coordinateToPrice(container.clientHeight - 1);
      var r = ts.getVisibleLogicalRange();
      return a + "|" + b + "|" + (r ? r.from + ":" + r.to : "") + "|" + container.clientWidth + "x" + container.clientHeight;
    }
    function watch(ms) {
      watchUntil = Math.max(watchUntil, performance.now() + ms);
      if (watching || destroyed) return;
      watching = true;
      (function tick() {
        if (destroyed) return;
        var s2 = signature();
        if (s2 !== sig) { sig = s2; draw(); }
        if (performance.now() < watchUntil) requestAnimationFrame(tick); else watching = false;
      })();
    }
    function onRange() { schedule(); watch(250); }
    ["pointerdown", "pointermove", "pointerup", "wheel", "touchmove"].forEach(function (ev) {
      container.addEventListener(ev, function () { watch(350); }, { passive: true });
    });
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);
    var ro = new ResizeObserver(schedule); ro.observe(container);

    return {
      setData: function (d) {
        snaps = (d && d.snapshots) || [];
        marks = (d && d.marks) || [];
        maxAbs = 1;
        snaps.forEach(function (s) { s.strikes.forEach(function (r) { if (Math.abs(r.gex) > maxAbs) maxAbs = Math.abs(r.gex); }); });
        schedule(); watch(1500);
      },
      setOptions: function (o) { for (var k in o) state[k] = o[k]; schedule(); },
      redraw: function () { schedule(); watch(1000); },
      destroy: function () {
        destroyed = true; if (raf) cancelAnimationFrame(raf);
        try { chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange); } catch (e) {}
        ro.disconnect(); canvas.remove();
      },
      canvas: canvas,
    };
  }

  global.GexBubbles = { create: create, deriveLevels: deriveLevels, formatMoney: formatMoney, COLORS: COLORS };
})(typeof window !== "undefined" ? window : globalThis);
