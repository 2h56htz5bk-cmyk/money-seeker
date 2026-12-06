/**
 * Chud Seeker GEX bubble overlay
 * Reusable with any Lightweight Charts v4 instance (public demo or a
 * later private real-data page). Draws Skylit-style GEX bubbles plus
 * labeled King / Call Wall / Put Wall / Flip / Chud Node markers.
 *
 * Usage:
 *   const overlay = createGexBubbleOverlay({ chart, series, container });
 *   overlay.setData({
 *     strikes: [{ strike, gex }],
 *     snapshots: [{ time, strikes: [{ strike, gex }] }], // optional, time = unix seconds
 *     levels: { king, call_wall, put_wall, flip, chud_nodes: [] },
 *     lastTime: 1733328000
 *   });
 *   overlay.destroy();
 */
(function (global) {
  "use strict";

  var COLORS = {
    pos: "#22c55e",
    neg: "#ef4444",
    king: "#fde047",
    call: "#22c55e",
    put: "#ef4444",
    flip: "#8b5cf6",
    chud: "#e5e7eb",
    pillFgDark: "#0a0d14",
    pillFgLight: "#ffffff",
  };

  function paneCell(container) {
    var tds = container.querySelectorAll("table tr:first-child td");
    var best = null;
    var bestW = 0;
    for (var i = 0; i < tds.length; i++) {
      var w = tds[i].clientWidth;
      if (w > bestW) {
        bestW = w;
        best = tds[i];
      }
    }
    return best || container;
  }

  function createGexBubbleOverlay(opts) {
    var chart = opts.chart;
    var series = opts.series;
    var container = opts.container;
    var payload = null;
    var priceLines = [];
    var canvas = document.createElement("canvas");
    var ro = null;
    var raf = 0;
    var destroyed = false;

    canvas.className = "gex-bubble-overlay";
    canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:5;";
    canvas.setAttribute("aria-hidden", "true");

    function attachCanvas() {
      var pane = paneCell(container);
      if (getComputedStyle(pane).position === "static") {
        pane.style.position = "relative";
      }
      if (canvas.parentNode !== pane) {
        pane.appendChild(canvas);
      }
      return pane;
    }

    function schedule() {
      if (destroyed) return;
      if (raf) cancelAnimationFrame(raf);
      raf = requestAnimationFrame(function () {
        raf = 0;
        draw();
      });
    }

    function clearPriceLines() {
      priceLines.forEach(function (line) {
        try { series.removePriceLine(line); } catch (e) {}
      });
      priceLines = [];
    }

    function addPriceLine(price, color, title, dashed) {
      if (price == null || !isFinite(price)) return;
      var line = series.createPriceLine({
        price: price,
        color: color,
        lineWidth: 2,
        lineStyle: dashed
          ? LightweightCharts.LineStyle.Dashed
          : LightweightCharts.LineStyle.Solid,
        axisLabelVisible: true,
        title: title,
      });
      priceLines.push(line);
    }

    function applyPriceLines(levels) {
      clearPriceLines();
      if (!levels) return;
      var king = levels.king;
      var callWall = levels.call_wall;
      var putWall = levels.put_wall;
      var flip = levels.flip;
      var chuds = levels.chud_nodes || [];
      var kingIsCall = king != null && callWall != null && Number(king) === Number(callWall);
      var kingIsPut = king != null && putWall != null && Number(king) === Number(putWall);
      if (king != null) {
        var kTitle = kingIsCall ? "King · Call Wall" : kingIsPut ? "King · Put Wall" : "King";
        addPriceLine(king, COLORS.king, kTitle, false);
      }
      if (callWall != null && !kingIsCall) addPriceLine(callWall, COLORS.call, "Call Wall", false);
      if (putWall != null && !kingIsPut) addPriceLine(putWall, COLORS.put, "Put Wall", false);
      if (flip != null) addPriceLine(flip, COLORS.flip, "Flip", true);
      chuds.forEach(function (n) {
        if (n != null) addPriceLine(n, COLORS.chud, "Chud Node", true);
      });
    }

    function levelItems(levels) {
      if (!levels) return [];
      var king = levels.king;
      var callWall = levels.call_wall;
      var putWall = levels.put_wall;
      var items = [];
      var kingIsCall = king != null && callWall != null && Number(king) === Number(callWall);
      var kingIsPut = king != null && putWall != null && Number(king) === Number(putWall);
      if (king != null) {
        items.push({
          price: king,
          color: COLORS.king,
          fg: COLORS.pillFgDark,
          label: kingIsCall ? "KING · CALL WALL" : kingIsPut ? "KING · PUT WALL" : "KING",
          style: "solid",
          width: 2,
        });
      }
      if (callWall != null && !kingIsCall) {
        items.push({ price: callWall, color: COLORS.call, fg: COLORS.pillFgDark, label: "CALL WALL", style: "solid", width: 2 });
      }
      if (putWall != null && !kingIsPut) {
        items.push({ price: putWall, color: COLORS.put, fg: COLORS.pillFgLight, label: "PUT WALL", style: "solid", width: 2 });
      }
      if (levels.flip != null) {
        items.push({ price: levels.flip, color: COLORS.flip, fg: COLORS.pillFgLight, label: "FLIP", style: "dash", width: 2 });
      }
      (levels.chud_nodes || []).forEach(function (n) {
        if (n != null) {
          items.push({ price: n, color: COLORS.chud, fg: COLORS.pillFgDark, label: "CHUD NODE", style: "dot", width: 1 });
        }
      });
      return items;
    }

    function drawLine(ctx, y, w, color, style, width) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width || 2;
      ctx.globalAlpha = 0.95;
      if (style === "dash") ctx.setLineDash([6, 5]);
      else if (style === "dot") ctx.setLineDash([2, 4]);
      else ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
      ctx.stroke();
      ctx.restore();
    }

    function drawPill(ctx, x, y, text, bg, fg) {
      ctx.font = "700 10px Inter, ui-sans-serif, system-ui, sans-serif";
      var padX = 6;
      var h = 16;
      var tw = ctx.measureText(text).width;
      var w = tw + padX * 2;
      var left = x - w;
      var top = y - h / 2;
      ctx.save();
      ctx.beginPath();
      var r = 4;
      ctx.moveTo(left + r, top);
      ctx.arcTo(left + w, top, left + w, top + h, r);
      ctx.arcTo(left + w, top + h, left, top + h, r);
      ctx.arcTo(left, top + h, left, top, r);
      ctx.arcTo(left, top, left + w, top, r);
      ctx.closePath();
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.fillStyle = fg;
      ctx.textBaseline = "middle";
      ctx.fillText(text, left + padX, y + 0.5);
      ctx.restore();
      return { left: left, top: top, w: w, h: h };
    }

    function draw() {
      if (destroyed || !payload) return;
      var pane = attachCanvas();
      var width = pane.clientWidth;
      var height = pane.clientHeight;
      if (width < 2 || height < 2) return;

      var dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = width + "px";
      canvas.style.height = height + "px";
      var ctx = canvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      var timeScale = chart.timeScale();
      var snapshots = (payload.snapshots && payload.snapshots.length)
        ? payload.snapshots
        : [{ time: payload.lastTime, strikes: payload.strikes || [] }];

      var maxAbs = 0;
      snapshots.forEach(function (snap) {
        (snap.strikes || []).forEach(function (s) {
          var a = Math.abs(s.gex);
          if (a > maxAbs) maxAbs = a;
        });
      });
      if (maxAbs <= 0) maxAbs = 1;

      var n = snapshots.length;
      var latestIdx = n - 1;
      var minColGap = 24;
      var lastX = null;

      for (var i = 0; i < n; i++) {
        var snap = snapshots[i];
        var x = timeScale.timeToCoordinate(snap.time);
        if (x == null || x < -40 || x > width + 40) continue;
        if (lastX != null && i !== latestIdx && Math.abs(x - lastX) < minColGap) continue;
        lastX = x;

        var isLatest = i === latestIdx;
        var maxR = isLatest ? Math.min(28, Math.max(14, width * 0.045)) : Math.min(16, Math.max(8, width * 0.025));
        var minR = isLatest ? 2.5 : 1.6;
        var alpha = isLatest ? 0.82 : 0.28 + 0.28 * (i / Math.max(n - 1, 1));

        (snap.strikes || []).forEach(function (s) {
          var y = series.priceToCoordinate(s.strike);
          if (y == null || y < -20 || y > height + 20) return;
          var abs = Math.abs(s.gex);
          if (!isLatest && abs < maxAbs * 0.04) return;
          var r = minR + (maxR - minR) * Math.sqrt(abs / maxAbs);
          var color = s.gex >= 0 ? COLORS.pos : COLORS.neg;
          ctx.save();
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.globalAlpha = alpha * 0.35;
          ctx.fill();
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.globalAlpha = alpha;
          ctx.fill();
          ctx.lineWidth = isLatest ? 1.25 : 0.75;
          ctx.strokeStyle = "#ffffff";
          ctx.globalAlpha = isLatest ? 0.45 : 0.2;
          ctx.stroke();
          if (isLatest && r > 8) {
            ctx.globalAlpha = 0.35;
            ctx.strokeStyle = color;
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.arc(x, y, r + 1.5, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();
        });
      }

      // Level lines + pills on top of bubbles
      var items = levelItems(payload.levels);
      var used = [];
      items.forEach(function (item) {
        var y = series.priceToCoordinate(item.price);
        if (y == null || y < 2 || y > height - 2) return;
        // Nudge overlapping pills
        var ny = y;
        used.forEach(function (uy) {
          if (Math.abs(ny - uy) < 16) ny = uy < ny ? uy + 16 : uy - 16;
        });
        used.push(ny);
        drawLine(ctx, y, width, item.color, item.style, item.width);
        var text = item.label + "  " + formatLevel(item.price);
        drawPill(ctx, width - 6, ny, text, item.color, item.fg);
      });
    }

    function formatLevel(p) {
      if (Math.abs(p - Math.round(p)) < 1e-6) return String(Math.round(p));
      return String(Math.round(p * 100) / 100);
    }

    function onRange() { schedule(); }

    attachCanvas();
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);
    chart.timeScale().subscribeVisibleTimeRangeChange(onRange);
    ro = new ResizeObserver(schedule);
    ro.observe(container);

    return {
      setData: function (next) {
        payload = next || null;
        applyPriceLines(payload && payload.levels);
        schedule();
      },
      redraw: schedule,
      destroy: function () {
        destroyed = true;
        if (raf) cancelAnimationFrame(raf);
        try { chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange); } catch (e) {}
        try { chart.timeScale().unsubscribeVisibleTimeRangeChange(onRange); } catch (e) {}
        if (ro) ro.disconnect();
        clearPriceLines();
        if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      },
      canvas: canvas,
      colors: COLORS,
    };
  }

  global.createGexBubbleOverlay = createGexBubbleOverlay;
  global.GEX_BUBBLE_COLORS = COLORS;
})(typeof window !== "undefined" ? window : globalThis);
