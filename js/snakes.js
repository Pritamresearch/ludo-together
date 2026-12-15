// Snakes & Ladders (2-Player Turn-Based) + Snake Arcade (Live Score Challenge)

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ============================================================
// 1. Snakes & Ladders (10x10 SVG Board)
// ============================================================
const LADDERS = {
  4: 25,
  13: 46,
  21: 42,
  33: 49,
  44: 65,
  57: 78,
  62: 81,
  74: 92,
};

const SNAKES = {
  27: 7,
  38: 15,
  52: 31,
  66: 45,
  79: 58,
  89: 68,
  96: 76,
  99: 54,
};

function sqToCell(sq) {
  // 1 = bottom-left (col 0, row 9), 100 = top-left (col 0, row 0)
  const zero = sq - 1;
  const rowFromBottom = Math.floor(zero / 10);
  const colRaw = zero % 10;
  const col = rowFromBottom % 2 === 0 ? colRaw : 9 - colRaw;
  const row = 9 - rowFromBottom;
  return { col, row };
}

function sqCenter(sq, cell = 40) {
  const { col, row } = sqToCell(sq);
  return { x: col * cell + cell / 2, y: row * cell + cell / 2 };
}

function buildSnakesLaddersSvg() {
  const cell = 40;
  const size = 400;
  let out = `<svg viewBox="0 0 ${size} ${size}" class="sl-svg" aria-label="Snakes and Ladders board">`;

  // Checkerboard tiles 1..100
  for (let sq = 1; sq <= 100; sq++) {
    const { col, row } = sqToCell(sq);
    const x = col * cell;
    const y = row * cell;
    const isAlt = (col + row) % 2 === 0;
    let fill = isAlt ? "#fffdf9" : "var(--surface-soft)";
    if (sq === 100) fill = "#ffe8b3";
    else if (LADDERS[sq]) fill = "#e2f4ee";
    else if (SNAKES[sq]) fill = "#fde5ea";

    out += `<rect x="${x}" y="${y}" width="${cell}" height="${cell}" fill="${fill}" stroke="var(--tile-border)" stroke-width="0.8" />`;
    out += `<text x="${x + 4}" y="${y + 11}" font-size="9" font-weight="700" fill="var(--ink-muted)" opacity="0.72">${sq}</text>`;
    if (sq === 100) {
      out += `<text x="${x + 20}" y="${y + 28}" text-anchor="middle" font-size="16">👑</text>`;
    }
  }

  // Ladders (warm wooden rails + rungs)
  for (const [startStr, end] of Object.entries(LADDERS)) {
    const start = Number(startStr);
    const a = sqCenter(start, cell);
    const b = sqCenter(end, cell);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const nx = (-dy / len) * 5.5;
    const ny = (dx / len) * 5.5;

    // Rails
    out += `<line x1="${(a.x + nx).toFixed(1)}" y1="${(a.y + ny).toFixed(1)}" x2="${(b.x + nx).toFixed(1)}" y2="${(b.y + ny).toFixed(1)}" stroke="#8d5e34" stroke-width="3.2" stroke-linecap="round" opacity="0.9"/>`;
    out += `<line x1="${(a.x - nx).toFixed(1)}" y1="${(a.y - ny).toFixed(1)}" x2="${(b.x - nx).toFixed(1)}" y2="${(b.y - ny).toFixed(1)}" stroke="#8d5e34" stroke-width="3.2" stroke-linecap="round" opacity="0.9"/>`;

    // Rungs
    const steps = Math.max(3, Math.floor(len / 18));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const rx = a.x + dx * t;
      const ry = a.y + dy * t;
      out += `<line x1="${(rx + nx).toFixed(1)}" y1="${(ry + ny).toFixed(1)}" x2="${(rx - nx).toFixed(1)}" y2="${(ry - ny).toFixed(1)}" stroke="#b8844f" stroke-width="2.2" stroke-linecap="round"/>`;
    }
  }

  // Snakes (curvy smooth Bezier body + cute eyes)
  const snakeColors = ["#d94f6a", "#2a8576", "#c46848", "#8f5d9c"];
  let sIdx = 0;
  for (const [headStr, tail] of Object.entries(SNAKES)) {
    const head = Number(headStr);
    const a = sqCenter(head, cell);
    const b = sqCenter(tail, cell);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const mid1x = a.x + dx * 0.33 + (sIdx % 2 === 0 ? 18 : -18);
    const mid1y = a.y + dy * 0.33;
    const mid2x = a.x + dx * 0.66 + (sIdx % 2 === 0 ? -18 : 18);
    const mid2y = a.y + dy * 0.66;
    const color = snakeColors[sIdx % snakeColors.length];
    sIdx += 1;

    const d = `M ${a.x} ${a.y} C ${mid1x} ${mid1y}, ${mid2x} ${mid2y}, ${b.x} ${b.y}`;
    out += `<path d="${d}" fill="none" stroke="#ffffff" stroke-width="8.5" stroke-linecap="round" opacity="0.72"/>`;
    out += `<path d="${d}" fill="none" stroke="${color}" stroke-width="5.8" stroke-linecap="round"/>`;
    out += `<path d="${d}" fill="none" stroke="#ffffff" stroke-width="1.4" stroke-dasharray="3 7" stroke-linecap="round" opacity="0.65"/>`;
    // Head
    out += `<circle cx="${a.x}" cy="${a.y}" r="6.8" fill="${color}" stroke="#fff" stroke-width="1.5"/>`;
    out += `<circle cx="${a.x - 2.1}" cy="${a.y - 1.5}" r="1.4" fill="#fff"/>`;
    out += `<circle cx="${a.x + 2.1}" cy="${a.y - 1.5}" r="1.4" fill="#fff"/>`;
  }

  out += `</svg>`;
  return out;
}

export class SnakesLaddersGame {
  constructor(container, hooks) {
    this.el = container;
    this.hooks = hooks;
    this.positions = [1, 1];
    this.turn = 0;
    this.dice = 1;
    this.busy = false;
    this.winner = null;
    this.scores = [0, 0];
    this.starter = 0;
    this.statusNote = "";
  }

  reset({ starter = null, broadcast = true } = {}) {
    if (starter !== null) this.starter = starter;
    this.positions = [1, 1];
    this.turn = this.starter;
    this.dice = 1;
    this.busy = false;
    this.winner = null;
    this.statusNote = "";
    this.render();
    if (broadcast) {
      this.hooks.send({ type: "mg-sl-reset", starter: this.starter });
    }
  }

  async rollDice({ remote = false, forcedValue = null } = {}) {
    if (this.busy || this.winner !== null) return;
    const pid = this.turn;
    if (!remote && !this.hooks.canAct(pid)) return;

    this.busy = true;
    const val = forcedValue ?? Math.floor(Math.random() * 6) + 1;
    this.dice = val;
    this.statusNote = `${this.hooks.getPlayers()[pid].name} rolled ${val}!`;
    this.hooks.sound("diceRoll");
    this.hooks.vibrate(16);

    if (!remote) {
      this.hooks.send({ type: "mg-sl-roll", value: val });
    }

    this.render();
    await sleep(340);

    const start = this.positions[pid];
    let target = start + val;

    if (target > 100) {
      this.hooks.sound("nope");
      this.statusNote = `Need exact ${100 - start} to win!`;
      this.turn = 1 - pid;
      this.busy = false;
      this.render();
      return;
    }

    // Smooth step-by-step hop
    for (let step = start + 1; step <= target; step++) {
      this.positions[pid] = step;
      this.hooks.sound("hop", step % 6);
      this.updateTokensOnly();
      await sleep(110);
    }

    // Ladder climb?
    if (LADDERS[target]) {
      const top = LADDERS[target];
      this.statusNote = `Ladder! ${target} → ${top} 🪜`;
      this.hooks.sound("heart");
      this.hooks.vibrate([18, 25]);
      this.updateStatusOnly();
      await sleep(240);
      this.positions[pid] = top;
      target = top;
      this.updateTokensOnly();
      await sleep(220);
    } else if (SNAKES[target]) {
      const tail = SNAKES[target];
      this.statusNote = `Oops! Snake ${target} → ${tail} 🐍`;
      this.hooks.sound("nope");
      this.hooks.vibrate([25, 35, 25]);
      this.updateStatusOnly();
      await sleep(240);
      this.positions[pid] = tail;
      target = tail;
      this.updateTokensOnly();
      await sleep(220);
    }

    if (target === 100) {
      this.winner = pid;
      this.scores[pid] += 1;
      this.statusNote = `${this.hooks.getPlayers()[pid].name} reached 100! 👑`;
      this.hooks.sound("win");
      this.hooks.vibrate([30, 40, 60]);
      this.hooks.onWin(pid);
      this.busy = false;
      this.render();
      return;
    }

    if (val === 6) {
      this.statusNote = `${this.hooks.getPlayers()[pid].name} rolled 6 — roll again!`;
    } else {
      this.turn = 1 - pid;
      this.statusNote = "";
    }

    this.busy = false;
    this.render();
  }

  handleRemote(msg) {
    if (msg.type === "mg-sl-roll") {
      this.rollDice({ remote: true, forcedValue: msg.value });
    } else if (msg.type === "mg-sl-reset") {
      this.reset({ starter: msg.starter ?? 0, broadcast: false });
    }
  }

  updateStatusOnly() {
    const el = this.el.querySelector(".mg-status");
    if (el) el.textContent = this.statusNote;
  }

  updateTokensOnly() {
    for (let pid = 0; pid < 2; pid++) {
      const token = this.el.querySelector(`.sl-token.p${pid}`);
      if (!token) continue;
      const { col, row } = sqToCell(this.positions[pid]);
      const same = this.positions[0] === this.positions[1];
      const offsetX = same ? (pid === 0 ? -1.8 : 1.8) : 0;
      token.style.left = `${(col + 0.5) * 10 + offsetX}%`;
      token.style.top = `${(row + 0.5) * 10}%`;
    }
  }

  render() {
    const players = this.hooks.getPlayers();
    const myTurn = !this.busy && this.winner === null && this.hooks.canAct(this.turn);
    const defaultStatus =
      this.winner !== null
        ? `${players[this.winner].name} wins! 👑`
        : !myTurn && this.hooks.isOnline() && !this.busy
        ? `Waiting for ${players[this.turn].name}…`
        : `${players[this.turn].name}'s turn — tap Roll!`;

    const diceFaces = ["", "⚀", "⚁", "⚂", "⚃", "⚄", "⚅"];

    this.el.innerHTML = `
      <div class="mg-wrap sl-wrap">
        <div class="mg-scoreboard">
          <div class="mg-player ${this.turn === 0 && this.winner === null ? "active p0" : ""}">
            <span>${players[0].avatar}</span>
            <strong>${players[0].name}</strong>
            <span class="mg-pts">#${this.positions[0]}</span>
          </div>
          <div class="mg-player ${this.turn === 1 && this.winner === null ? "active p1" : ""}">
            <span>${players[1].avatar}</span>
            <strong>${players[1].name}</strong>
            <span class="mg-pts">#${this.positions[1]}</span>
          </div>
        </div>

        <div class="mg-status">${this.statusNote || defaultStatus}</div>

        <div class="sl-board">
          ${buildSnakesLaddersSvg()}
          <div class="sl-token p0"><span>♥</span></div>
          <div class="sl-token p1"><span>★</span></div>
        </div>

        <div class="mg-actions sl-actions">
          <button type="button" class="ghost-btn compact" data-action="hub">
            ← All Games
          </button>
          <button type="button" class="primary-btn compact sl-roll-btn" data-action="roll" ${!myTurn ? "disabled" : ""}>
            <span class="sl-die">${diceFaces[this.dice]}</span>
            <span>Roll (${this.dice})</span>
          </button>
          <button type="button" class="ghost-btn compact" data-action="rematch" title="New game">
            ↻
          </button>
        </div>
      </div>
    `;

    this.updateTokensOnly();

    this.el.querySelector('[data-action="hub"]').addEventListener("click", () => {
      this.hooks.onBackToHub?.();
    });
    this.el.querySelector('[data-action="roll"]').addEventListener("click", () => {
      this.rollDice();
    });
    this.el.querySelector('[data-action="rematch"]').addEventListener("click", () => {
      this.starter = 1 - this.starter;
      this.reset({ starter: this.starter, broadcast: true });
    });
  }
}

// ============================================================
// 2. Classic Snake Arcade (Mobile Swipe + D-Pad + Live Score Sync)
// ============================================================
const SNAKE_GRID = 16;

export class SnakeArcadeGame {
  constructor(container, hooks) {
    this.el = container;
    this.hooks = hooks;
    this.timer = null;
    this.snake = [];
    this.dir = { x: 1, y: 0 };
    this.nextDir = { x: 1, y: 0 };
    this.food = { x: 11, y: 8 };
    this.score = 0;
    this.best = this.loadBest();
    this.partnerScore = 0;
    this.partnerBest = 0;
    this.running = false;
    this.gameOver = false;
    this.touchStart = null;
    this.boundKey = (e) => this.handleKey(e);
  }

  loadBest() {
    try {
      return Number(localStorage.getItem("ludo_together_snake_best_v1")) || 0;
    } catch {
      return 0;
    }
  }

  saveBest(val) {
    try {
      localStorage.setItem("ludo_together_snake_best_v1", String(val));
    } catch {
      // ignore
    }
  }

  destroy() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
    window.removeEventListener("keydown", this.boundKey);
  }

  reset() {
    this.destroy();
    this.snake = [
      { x: 5, y: 8 },
      { x: 4, y: 8 },
      { x: 3, y: 8 },
    ];
    this.dir = { x: 1, y: 0 };
    this.nextDir = { x: 1, y: 0 };
    this.score = 0;
    this.gameOver = false;
    this.running = false;
    this.spawnFood();
    this.render();
    this.draw();
    window.addEventListener("keydown", this.boundKey);
  }

  start() {
    if (this.running || this.gameOver) return;
    this.running = true;
    this.updateUI();
    this.restartLoop();
  }

  restartLoop() {
    if (this.timer) clearInterval(this.timer);
    const speedMs = Math.max(92, 168 - Math.floor(this.score / 3) * 8);
    this.timer = setInterval(() => this.tick(), speedMs);
  }

  spawnFood() {
    const occupied = new Set(this.snake.map((s) => `${s.x},${s.y}`));
    const open = [];
    for (let y = 0; y < SNAKE_GRID; y++) {
      for (let x = 0; x < SNAKE_GRID; x++) {
        if (!occupied.has(`${x},${y}`)) open.push({ x, y });
      }
    }
    if (open.length > 0) {
      this.food = open[Math.floor(Math.random() * open.length)];
    }
  }

  setDirection(nx, ny) {
    // Prevent 180-degree instant self-collision
    if (nx === -this.dir.x && ny === -this.dir.y) return;
    this.nextDir = { x: nx, y: ny };
    if (!this.running && !this.gameOver) {
      this.start();
    }
  }

  handleKey(e) {
    const map = {
      ArrowUp: [0, -1],
      KeyW: [0, -1],
      ArrowDown: [0, 1],
      KeyS: [0, 1],
      ArrowLeft: [-1, 0],
      KeyA: [-1, 0],
      ArrowRight: [1, 0],
      KeyD: [1, 0],
    };
    const d = map[e.code];
    if (!d) return;
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    e.preventDefault();
    this.setDirection(d[0], d[1]);
  }

  tick() {
    if (!this.running || this.gameOver) return;
    this.dir = { ...this.nextDir };
    const head = this.snake[0];
    const next = { x: head.x + this.dir.x, y: head.y + this.dir.y };

    // Wall or self collision
    const hitWall = next.x < 0 || next.x >= SNAKE_GRID || next.y < 0 || next.y >= SNAKE_GRID;
    const hitSelf = this.snake.some((seg) => seg.x === next.x && seg.y === next.y);
    if (hitWall || hitSelf) {
      this.gameOver = true;
      this.running = false;
      clearInterval(this.timer);
      this.timer = null;
      this.hooks.sound("nope");
      this.hooks.vibrate([30, 40, 30]);
      this.updateUI();
      this.draw();
      return;
    }

    this.snake.unshift(next);
    if (next.x === this.food.x && next.y === this.food.y) {
      this.score += 1;
      if (this.score > this.best) {
        this.best = this.score;
        this.saveBest(this.best);
      }
      this.hooks.sound("hop", this.score % 6);
      this.hooks.vibrate(14);
      this.spawnFood();
      this.restartLoop();
      this.hooks.send({
        type: "mg-snake-score",
        score: this.score,
        best: this.best,
      });
      this.updateUI();
    } else {
      this.snake.pop();
    }

    this.draw();
  }

  handleRemote(msg) {
    if (msg.type === "mg-snake-score") {
      this.partnerScore = msg.score ?? 0;
      this.partnerBest = msg.best ?? this.partnerBest;
      this.updateUI();
    }
  }

  draw() {
    const canvas = this.el.querySelector("#snakeCanvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const size = canvas.width;
    const cell = size / SNAKE_GRID;

    // Soft checkered background
    for (let y = 0; y < SNAKE_GRID; y++) {
      for (let x = 0; x < SNAKE_GRID; x++) {
        ctx.fillStyle = (x + y) % 2 === 0 ? "#fbf5ee" : "#f3e9df";
        ctx.fillRect(x * cell, y * cell, cell, cell);
      }
    }

    // Food (glowing berry)
    const fx = this.food.x * cell + cell / 2;
    const fy = this.food.y * cell + cell / 2;
    ctx.fillStyle = "rgba(217, 79, 106, 0.25)";
    ctx.beginPath();
    ctx.arc(fx, fy, cell * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#d94f6a";
    ctx.beginPath();
    ctx.arc(fx, fy, cell * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2a8576";
    ctx.fillRect(fx - 1.5, fy - cell * 0.45, 3, 5);

    // Snake segments
    this.snake.forEach((seg, idx) => {
      const px = seg.x * cell + 1.5;
      const py = seg.y * cell + 1.5;
      const s = cell - 3;
      ctx.fillStyle = idx === 0 ? "#1d5f54" : idx % 2 === 0 ? "#2a8576" : "#3a9c8b";
      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(px, py, s, s, idx === 0 ? 7 : 5);
      } else {
        ctx.rect(px, py, s, s);
      }
      ctx.fill();

      // Cute eyes on head
      if (idx === 0) {
        ctx.fillStyle = "#fff";
        const cx = seg.x * cell + cell / 2;
        const cy = seg.y * cell + cell / 2;
        const ex = this.dir.x * 4;
        const ey = this.dir.y * 4;
        const ox = this.dir.y !== 0 ? 4 : 0;
        const oy = this.dir.x !== 0 ? 4 : 0;
        ctx.beginPath();
        ctx.arc(cx + ex - ox, cy + ey - oy, 2.2, 0, Math.PI * 2);
        ctx.arc(cx + ex + ox, cy + ey + oy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    if (this.gameOver) {
      ctx.fillStyle = "rgba(44, 33, 35, 0.56)";
      ctx.fillRect(0, 0, size, size);
      ctx.fillStyle = "#fff";
      ctx.font = "700 24px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`Game Over! Score: ${this.score}`, size / 2, size / 2 - 6);
      ctx.font = "600 13px sans-serif";
      ctx.fillText("Tap Play Again below", size / 2, size / 2 + 20);
    }
  }

  updateUI() {
    const scoreEl = this.el.querySelector("#snakeMyScore");
    const bestEl = this.el.querySelector("#snakeMyBest");
    const pEl = this.el.querySelector("#snakePartnerScore");
    const statusEl = this.el.querySelector(".mg-status");
    const startBtn = this.el.querySelector('[data-action="start"]');
    if (scoreEl) scoreEl.textContent = String(this.score);
    if (bestEl) bestEl.textContent = `Best ${this.best}`;
    if (pEl) pEl.textContent = `${this.partnerScore} (Best ${this.partnerBest})`;
    if (statusEl) {
      if (this.gameOver) statusEl.textContent = `Score: ${this.score} — beat ${this.best}!`;
      else if (this.running) statusEl.textContent = "Swipe or use arrows!";
      else statusEl.textContent = "Tap any arrow or swipe to start!";
    }
    if (startBtn) {
      startBtn.textContent = this.gameOver ? "↻ Play Again" : this.running ? "↻ Restart" : "▶ Start";
    }
  }

  render() {
    const isOnline = this.hooks.isOnline();
    this.el.innerHTML = `
      <div class="mg-wrap snake-wrap">
        <div class="mg-scoreboard">
          <div class="mg-player active p1">
            <span>🐍</span>
            <strong>You</strong>
            <span class="mg-pts" id="snakeMyScore">${this.score}</span>
          </div>
          <div class="mg-player">
            <span>${isOnline ? "🎮" : "🏆"}</span>
            <strong>${isOnline ? "Partner" : "High Score"}</strong>
            <span class="mg-pts" id="${isOnline ? "snakePartnerScore" : "snakeMyBest"}">${isOnline ? `${this.partnerScore} (Best ${this.partnerBest})` : `Best ${this.best}`}</span>
          </div>
        </div>

        <div class="mg-status">Tap any arrow or swipe to start!</div>

        <canvas id="snakeCanvas" class="snake-canvas" width="320" height="320"></canvas>

        <div class="snake-dpad" aria-label="Snake controls">
          <button type="button" class="dpad-btn up" data-dir="0,-1" aria-label="Up">▲</button>
          <button type="button" class="dpad-btn left" data-dir="-1,0" aria-label="Left">◀</button>
          <button type="button" class="dpad-btn right" data-dir="1,0" aria-label="Right">▶</button>
          <button type="button" class="dpad-btn down" data-dir="0,1" aria-label="Down">▼</button>
        </div>

        <div class="mg-actions">
          <button type="button" class="ghost-btn compact" data-action="hub">
            ← All Games
          </button>
          <button type="button" class="primary-btn compact" data-action="start">
            ▶ Start
          </button>
        </div>
      </div>
    `;

    const canvas = this.el.querySelector("#snakeCanvas");
    canvas.addEventListener(
      "touchstart",
      (e) => {
        const t = e.touches[0];
        this.touchStart = { x: t.clientX, y: t.clientY };
      },
      { passive: true }
    );
    canvas.addEventListener(
      "touchend",
      (e) => {
        if (!this.touchStart) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - this.touchStart.x;
        const dy = t.clientY - this.touchStart.y;
        this.touchStart = null;
        if (Math.hypot(dx, dy) < 18) return;
        if (Math.abs(dx) > Math.abs(dy)) {
          this.setDirection(dx > 0 ? 1 : -1, 0);
        } else {
          this.setDirection(0, dy > 0 ? 1 : -1);
        }
      },
      { passive: true }
    );

    this.el.querySelectorAll(".dpad-btn").forEach((btn) => {
      btn.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        const [x, y] = btn.dataset.dir.split(",").map(Number);
        this.setDirection(x, y);
      });
    });

    this.el.querySelector('[data-action="hub"]').addEventListener("click", () => {
      this.destroy();
      this.hooks.onBackToHub?.();
    });
    this.el.querySelector('[data-action="start"]').addEventListener("click", () => {
      if (this.gameOver || this.running) {
        this.reset();
        this.start();
      } else {
        this.start();
      }
    });
  }
}
