// Exact 15x15 Ludo Board Geometry & Cozy Two-Player SVG Renderer

export const CELL = 40;
export const BOARD_SIZE = 600;

// 52-square clockwise outer track (grid coordinates [col, row])
export const TRACK = [
  [6, 13], [6, 12], [6, 11], [6, 10], [6, 9],
  [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  [0, 7],
  [0, 6], [1, 6], [2, 6], [3, 6], [4, 6], [5, 6],
  [6, 5], [6, 4], [6, 3], [6, 2], [6, 1], [6, 0],
  [7, 0],
  [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5],
  [9, 6], [10, 6], [11, 6], [12, 6], [13, 6], [14, 6],
  [14, 7],
  [14, 8], [13, 8], [12, 8], [11, 8], [10, 8], [9, 8],
  [8, 9], [8, 10], [8, 11], [8, 12], [8, 13], [8, 14],
  [7, 14],
  [6, 14],
];

// Diagonal 2-player setup: P0 (Bottom-Left) & P1 (Top-Right)
export const START_INDEX = [0, 26];
export const SAFE_INDICES = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
export const STAR_INDICES = new Set([8, 21, 34, 47]);
export const HEART_INDICES = new Set([3, 11, 16, 29, 37, 42]);

// Home stretches: steps 51..55 (5 colored tiles), step 56 = finished home center
export const HOME_LANES = {
  0: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
  1: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
};

// Base parking slots in grid coordinates (fractional center inside each 6x6 corner)
export const BASE_SLOTS = {
  0: [
    [1.8, 10.8],
    [4.2, 10.8],
    [1.8, 13.2],
    [4.2, 13.2],
  ],
  1: [
    [10.8, 1.8],
    [13.2, 1.8],
    [10.8, 4.2],
    [13.2, 4.2],
  ],
};

// Finished token cluster positions inside each player's center home triangle
export const FINISH_SLOTS = {
  0: [
    [6.65, 8.22],
    [7.35, 8.22],
    [6.95, 7.62],
    [7.05, 8.62],
  ],
  1: [
    [6.65, 5.78],
    [7.35, 5.78],
    [6.95, 6.38],
    [7.05, 5.38],
  ],
};

export function cellToPercent(col, row) {
  return {
    x: ((col + 0.5) / 15) * 100,
    y: ((row + 0.5) / 15) * 100,
  };
}

export function pointToPercent(colFloat, rowFloat) {
  return {
    x: (colFloat / 15) * 100,
    y: (rowFloat / 15) * 100,
  };
}

export function getTokenPercent(playerId, tokenIndex, progress) {
  if (progress === -1) {
    const [cx, cy] = BASE_SLOTS[playerId][tokenIndex];
    return pointToPercent(cx, cy);
  }
  if (progress === 56) {
    const [cx, cy] = FINISH_SLOTS[playerId][tokenIndex];
    return pointToPercent(cx, cy);
  }
  if (progress >= 51) {
    const laneIdx = progress - 51;
    const [col, row] = HOME_LANES[playerId][laneIdx];
    return cellToPercent(col, row);
  }
  const trackIdx = (START_INDEX[playerId] + progress) % 52;
  const [col, row] = TRACK[trackIdx];
  return cellToPercent(col, row);
}

export function getGlobalTrackIndex(playerId, progress) {
  if (progress < 0 || progress > 50) return null;
  return (START_INDEX[playerId] + progress) % 52;
}

function el(tag, attrs = {}) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

function drawHeartPath(cx, cy, size, fill, opacity = 1) {
  const s = size / 2;
  const d = `M ${cx} ${cy + s * 0.85}
    C ${cx - s * 1.4} ${cy - s * 0.05}, ${cx - s * 1.1} ${cy - s * 1.1}, ${cx} ${cy - s * 0.35}
    C ${cx + s * 1.1} ${cy - s * 1.1}, ${cx + s * 1.4} ${cy - s * 0.05}, ${cx} ${cy + s * 0.85} Z`;
  return el("path", { d, fill, opacity });
}

function drawStar(cx, cy, outerR, innerR, fill) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    pts.push(`${(cx + Math.cos(angle) * r).toFixed(1)},${(cy + Math.sin(angle) * r).toFixed(1)}`);
  }
  return el("polygon", { points: pts.join(" "), fill });
}

export function renderBoard(svg, options = {}) {
  const { dateNight = true, p0Avatar = "🌹", p1Avatar = "🌿" } = options;
  svg.innerHTML = "";

  // Soft board background
  svg.appendChild(
    el("rect", { x: 0, y: 0, width: BOARD_SIZE, height: BOARD_SIZE, fill: "var(--board-bg)" })
  );

  // Subtle decorative inactive corners (Top-Left & Bottom-Right)
  const drawDecorCorner = (x, y, bgVar, caption, icon) => {
    const g = el("g");
    g.appendChild(el("rect", { x, y, width: 240, height: 240, fill: bgVar }));
    g.appendChild(
      el("rect", {
        x: x + 18,
        y: y + 18,
        width: 204,
        height: 204,
        rx: 28,
        fill: "#ffffff",
        "fill-opacity": "0.52",
        stroke: "var(--tile-border)",
        "stroke-width": 1.5,
        "stroke-dasharray": "6 6",
      })
    );
    // Decorative rings + heart motif
    g.appendChild(
      el("circle", {
        cx: x + 120,
        cy: y + 112,
        r: 48,
        fill: "none",
        stroke: "var(--tile-border)",
        "stroke-width": 1.5,
      })
    );
    g.appendChild(drawHeartPath(x + 120, y + 112, 40, "var(--p0)", 0.14));
    const iconTxt = el("text", {
      x: x + 120,
      y: y + 120,
      "text-anchor": "middle",
      "font-size": 28,
      opacity: 0.72,
    });
    iconTxt.textContent = icon;
    g.appendChild(iconTxt);

    const lbl = el("text", {
      x: x + 120,
      y: y + 186,
      "text-anchor": "middle",
      "font-family": "var(--font-display)",
      "font-size": 14,
      "font-weight": 600,
      fill: "var(--ink-muted)",
      opacity: 0.78,
    });
    lbl.textContent = caption;
    g.appendChild(lbl);
    svg.appendChild(g);
  };

  drawDecorCorner(0, 0, "var(--decor-1)", "Together", "☕");
  drawDecorCorner(360, 360, "var(--decor-2)", "Date Night", "✨");

  // Active Player Base Yards
  const drawPlayerBase = (x, y, playerId, colorVar, softVar, avatar) => {
    const g = el("g");
    g.appendChild(el("rect", { x, y, width: 240, height: 240, fill: colorVar }));
    g.appendChild(
      el("rect", {
        x: x + 20,
        y: y + 20,
        width: 200,
        height: 200,
        rx: 28,
        fill: "#fffdf9",
        stroke: softVar,
        "stroke-width": 3,
      })
    );

    // Subtle avatar watermark in center of base
    const wm = el("text", {
      x: x + 120,
      y: y + 128,
      "text-anchor": "middle",
      "font-size": 24,
      opacity: 0.25,
    });
    wm.textContent = avatar;
    g.appendChild(wm);

    // 4 token parking pads
    BASE_SLOTS[playerId].forEach(([cx, cy]) => {
      const px = cx * CELL;
      const py = cy * CELL;
      g.appendChild(
        el("circle", {
          cx: px,
          cy: py,
          r: 25,
          fill: softVar,
          stroke: colorVar,
          "stroke-width": 2,
          "stroke-opacity": 0.45,
        })
      );
      g.appendChild(
        el("circle", {
          cx: px,
          cy: py,
          r: 17,
          fill: "#ffffff",
          "fill-opacity": 0.78,
        })
      );
    });

    svg.appendChild(g);
  };

  drawPlayerBase(0, 360, 0, "var(--p0)", "var(--p0-soft)", p0Avatar);
  drawPlayerBase(360, 0, 1, "var(--p1)", "var(--p1-soft)", p1Avatar);

  // Outer 52-square track
  TRACK.forEach(([col, row], idx) => {
    const x = col * CELL;
    const y = row * CELL;
    let fill = "#fffdf9";

    if (idx === START_INDEX[0]) fill = "var(--p0)";
    else if (idx === START_INDEX[1]) fill = "var(--p1)";
    else if (STAR_INDICES.has(idx)) fill = "var(--safe-bg)";
    else if (dateNight && HEART_INDICES.has(idx)) fill = "var(--heart-tile-bg)";

    svg.appendChild(
      el("rect", {
        x: x + 1,
        y: y + 1,
        width: CELL - 2,
        height: CELL - 2,
        rx: 6,
        fill,
        stroke: "var(--tile-border)",
        "stroke-width": 1.1,
      })
    );

    const cx = x + CELL / 2;
    const cy = y + CELL / 2;

    if (idx === START_INDEX[0]) {
      // Arrow pointing up
      const arrow = el("path", {
        d: `M ${cx} ${cy - 9} L ${cx + 8} ${cy + 5} L ${cx - 8} ${cy + 5} Z`,
        fill: "#ffffff",
        opacity: 0.92,
      });
      svg.appendChild(arrow);
    } else if (idx === START_INDEX[1]) {
      // Arrow pointing down
      const arrow = el("path", {
        d: `M ${cx} ${cy + 9} L ${cx + 8} ${cy - 5} L ${cx - 8} ${cy - 5} Z`,
        fill: "#ffffff",
        opacity: 0.92,
      });
      svg.appendChild(arrow);
    } else if (STAR_INDICES.has(idx)) {
      svg.appendChild(drawStar(cx, cy, 11, 5, "var(--star-color)"));
    } else if (idx === 13 || idx === 39) {
      // Neutral safe rings on the other two traditional start squares
      svg.appendChild(
        el("circle", {
          cx,
          cy,
          r: 8,
          fill: "none",
          stroke: "var(--ink-muted)",
          "stroke-width": 1.8,
          opacity: 0.35,
        })
      );
      svg.appendChild(
        el("circle", {
          cx,
          cy,
          r: 3,
          fill: "var(--ink-muted)",
          opacity: 0.35,
        })
      );
    } else if (dateNight && HEART_INDICES.has(idx)) {
      svg.appendChild(drawHeartPath(cx, cy, 18, "var(--p0)", 0.85));
    }
  });

  // Home Stretch Lanes
  Object.entries(HOME_LANES).forEach(([pid, cells]) => {
    const color = pid === "0" ? "var(--p0)" : "var(--p1)";
    cells.forEach(([col, row], step) => {
      const x = col * CELL;
      const y = row * CELL;
      svg.appendChild(
        el("rect", {
          x: x + 1,
          y: y + 1,
          width: CELL - 2,
          height: CELL - 2,
          rx: 6,
          fill: color,
          "fill-opacity": 0.78 + step * 0.045,
          stroke: "#ffffff",
          "stroke-width": 1.4,
        })
      );
      // Little chevron hint pointing toward center
      const cx = x + CELL / 2;
      const cy = y + CELL / 2;
      const dir = pid === "0" ? -1 : 1;
      svg.appendChild(
        el("path", {
          d: `M ${cx - 5} ${cy - dir * 3} L ${cx} ${cy + dir * 3} L ${cx + 5} ${cy - dir * 3}`,
          fill: "none",
          stroke: "#ffffff",
          "stroke-width": 2,
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
          opacity: 0.55,
        })
      );
    });
  });

  // Subtle entry arrows at track bend into home lane
  svg.appendChild(
    el("path", {
      d: `M ${7 * CELL + 20} ${14 * CELL + 10} L ${7 * CELL + 27} ${14 * CELL + 24} L ${7 * CELL + 13} ${14 * CELL + 24} Z`,
      fill: "var(--p0)",
      opacity: 0.85,
    })
  );
  svg.appendChild(
    el("path", {
      d: `M ${7 * CELL + 20} ${0 * CELL + 30} L ${7 * CELL + 27} ${0 * CELL + 16} L ${7 * CELL + 13} ${0 * CELL + 16} Z`,
      fill: "var(--p1)",
      opacity: 0.85,
    })
  );

  // Center 3x3 Home Goal Zone
  const centerGroup = el("g");
  centerGroup.appendChild(
    el("rect", {
      x: 240,
      y: 240,
      width: 120,
      height: 120,
      fill: "#fffdf9",
      stroke: "var(--tile-border)",
      "stroke-width": 1.5,
    })
  );
  // Top triangle (Player 1)
  centerGroup.appendChild(
    el("polygon", {
      points: "240,240 360,240 300,300",
      fill: "var(--p1)",
    })
  );
  // Bottom triangle (Player 0)
  centerGroup.appendChild(
    el("polygon", {
      points: "240,360 360,360 300,300",
      fill: "var(--p0)",
    })
  );
  // Left decorative triangle
  centerGroup.appendChild(
    el("polygon", {
      points: "240,240 240,360 300,300",
      fill: "var(--decor-1)",
    })
  );
  // Right decorative triangle
  centerGroup.appendChild(
    el("polygon", {
      points: "360,240 360,360 300,300",
      fill: "var(--decor-2)",
    })
  );
  // Center heart medallion
  centerGroup.appendChild(
    el("circle", {
      cx: 300,
      cy: 300,
      r: 22,
      fill: "#fffdf9",
      stroke: "var(--accent-gold)",
      "stroke-width": 2.5,
    })
  );
  centerGroup.appendChild(drawHeartPath(300, 300, 22, "var(--p0)", 0.95));
  svg.appendChild(centerGroup);
}
