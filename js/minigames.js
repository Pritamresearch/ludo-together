// Mini-Games Hub Suite: Tic-Tac-Toe, Connect 4, and Memory Match
// All 3 games support both Pass & Play and real-time Online sync.

const MEMORY_EMOJIS = ["🌹", "☕", "🌙", "🦋", "🍓", "🎵", "✨", "💎"];

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// ============================================================
// 1. Tic-Tac-Toe
// ============================================================
export class TicTacToeGame {
  constructor(container, hooks) {
    this.el = container;
    this.hooks = hooks;
    this.board = Array(9).fill(null);
    this.turn = 0;
    this.winner = null;
    this.winLine = [];
    this.draw = false;
    this.scores = [0, 0];
    this.starter = 0;
  }

  reset({ starter = null, broadcast = true } = {}) {
    if (starter !== null) this.starter = starter;
    this.board = Array(9).fill(null);
    this.turn = this.starter;
    this.winner = null;
    this.winLine = [];
    this.draw = false;
    this.render();
    if (broadcast) {
      this.hooks.send({ type: "mg-ttt-reset", starter: this.starter });
    }
  }

  checkWin() {
    const lines = [
      [0, 1, 2], [3, 4, 5], [6, 7, 8],
      [0, 3, 6], [1, 4, 7], [2, 5, 8],
      [0, 4, 8], [2, 4, 6],
    ];
    for (const line of lines) {
      const [a, b, c] = line;
      if (this.board[a] !== null && this.board[a] === this.board[b] && this.board[a] === this.board[c]) {
        return { winner: this.board[a], line };
      }
    }
    return null;
  }

  makeMove(index, { remote = false } = {}) {
    if (this.winner !== null || this.draw) return;
    if (this.board[index] !== null) return;
    if (!remote && !this.hooks.canAct(this.turn)) return;

    const pid = this.turn;
    this.board[index] = pid;
    this.hooks.sound("hop", index);
    this.hooks.vibrate(14);

    if (!remote) {
      this.hooks.send({ type: "mg-ttt-move", index });
    }

    const res = this.checkWin();
    if (res) {
      this.winner = res.winner;
      this.winLine = res.line;
      this.scores[res.winner] += 1;
      this.hooks.sound("win");
      this.hooks.vibrate([30, 40, 60]);
      this.hooks.onWin(res.winner);
    } else if (this.board.every((cell) => cell !== null)) {
      this.draw = true;
      this.hooks.sound("nope");
    } else {
      this.turn = 1 - this.turn;
    }

    this.render();
  }

  handleRemote(msg) {
    if (msg.type === "mg-ttt-move") {
      this.makeMove(msg.index, { remote: true });
    } else if (msg.type === "mg-ttt-reset") {
      this.reset({ starter: msg.starter ?? 0, broadcast: false });
    }
  }

  render() {
    const players = this.hooks.getPlayers();
    const myTurn = this.winner === null && !this.draw && this.hooks.canAct(this.turn);
    let statusText = `${players[this.turn].name}'s turn`;
    if (this.winner !== null) statusText = `${players[this.winner].name} wins! 🎉`;
    else if (this.draw) statusText = "It's a draw! 🤝";
    else if (!myTurn && this.hooks.isOnline()) statusText = `Waiting for ${players[this.turn].name}…`;

    this.el.innerHTML = `
      <div class="mg-wrap">
        <div class="mg-scoreboard">
          <div class="mg-player ${this.turn === 0 && this.winner === null && !this.draw ? "active p0" : ""}">
            <span>${players[0].avatar}</span>
            <strong>${players[0].name}</strong>
            <span class="mg-symbol s0">✕</span>
            <span class="mg-pts">${this.scores[0]}</span>
          </div>
          <div class="mg-player ${this.turn === 1 && this.winner === null && !this.draw ? "active p1" : ""}">
            <span>${players[1].avatar}</span>
            <strong>${players[1].name}</strong>
            <span class="mg-symbol s1">○</span>
            <span class="mg-pts">${this.scores[1]}</span>
          </div>
        </div>

        <div class="mg-status">${statusText}</div>

        <div class="ttt-grid">
          ${this.board
            .map((val, i) => {
              const mark = val === 0 ? "✕" : val === 1 ? "○" : "";
              const cls = [
                "ttt-cell",
                val === 0 ? "p0" : val === 1 ? "p1" : "",
                this.winLine.includes(i) ? "win" : "",
              ].join(" ");
              const disabled = val !== null || this.winner !== null || this.draw || !myTurn;
              return `<button type="button" class="${cls}" data-idx="${i}" ${disabled ? "disabled" : ""} aria-label="Cell ${i + 1}">${mark}</button>`;
            })
            .join("")}
        </div>

        <div class="mg-actions">
          <button type="button" class="ghost-btn compact" data-action="hub">
            ← All Games
          </button>
          <button type="button" class="primary-btn compact" data-action="rematch">
            ↻ New Round
          </button>
        </div>
      </div>
    `;

    this.el.querySelectorAll(".ttt-cell").forEach((btn) => {
      btn.addEventListener("click", () => this.makeMove(Number(btn.dataset.idx)));
    });
    this.el.querySelector('[data-action="hub"]').addEventListener("click", () => {
      this.hooks.onBackToHub?.();
    });
    this.el.querySelector('[data-action="rematch"]').addEventListener("click", () => {
      this.starter = 1 - this.starter;
      this.reset({ starter: this.starter, broadcast: true });
    });
  }
}

// ============================================================
// 2. Connect 4 (7 columns × 6 rows)
// ============================================================
const C4_ROWS = 6;
const C4_COLS = 7;

export class Connect4Game {
  constructor(container, hooks) {
    this.el = container;
    this.hooks = hooks;
    this.grid = this.emptyGrid();
    this.turn = 0;
    this.winner = null;
    this.winCells = [];
    this.draw = false;
    this.scores = [0, 0];
    this.starter = 0;
    this.lastDrop = null;
  }

  emptyGrid() {
    return Array.from({ length: C4_ROWS }, () => Array(C4_COLS).fill(null));
  }

  reset({ starter = null, broadcast = true } = {}) {
    if (starter !== null) this.starter = starter;
    this.grid = this.emptyGrid();
    this.turn = this.starter;
    this.winner = null;
    this.winCells = [];
    this.draw = false;
    this.lastDrop = null;
    this.render();
    if (broadcast) {
      this.hooks.send({ type: "mg-c4-reset", starter: this.starter });
    }
  }

  findRow(col) {
    for (let r = C4_ROWS - 1; r >= 0; r--) {
      if (this.grid[r][col] === null) return r;
    }
    return -1;
  }

  checkWin(row, col, pid) {
    const dirs = [
      [0, 1],
      [1, 0],
      [1, 1],
      [1, -1],
    ];
    for (const [dr, dc] of dirs) {
      const cells = [[row, col]];
      for (const sign of [-1, 1]) {
        let r = row + dr * sign;
        let c = col + dc * sign;
        while (r >= 0 && r < C4_ROWS && c >= 0 && c < C4_COLS && this.grid[r][c] === pid) {
          cells.push([r, c]);
          r += dr * sign;
          c += dc * sign;
        }
      }
      if (cells.length >= 4) return cells;
    }
    return null;
  }

  dropDisc(col, { remote = false } = {}) {
    if (this.winner !== null || this.draw) return;
    if (!remote && !this.hooks.canAct(this.turn)) return;
    const row = this.findRow(col);
    if (row === -1) return;

    const pid = this.turn;
    this.grid[row][col] = pid;
    this.lastDrop = `${row}-${col}`;
    this.hooks.sound("hop", row);
    this.hooks.vibrate(14);

    if (!remote) {
      this.hooks.send({ type: "mg-c4-move", col });
    }

    const winCells = this.checkWin(row, col, pid);
    if (winCells) {
      this.winner = pid;
      this.winCells = winCells.map(([r, c]) => `${r}-${c}`);
      this.scores[pid] += 1;
      this.hooks.sound("win");
      this.hooks.vibrate([30, 40, 60]);
      this.hooks.onWin(pid);
    } else if (this.grid[0].every((cell) => cell !== null)) {
      this.draw = true;
      this.hooks.sound("nope");
    } else {
      this.turn = 1 - this.turn;
    }

    this.render();
  }

  handleRemote(msg) {
    if (msg.type === "mg-c4-move") {
      this.dropDisc(msg.col, { remote: true });
    } else if (msg.type === "mg-c4-reset") {
      this.reset({ starter: msg.starter ?? 0, broadcast: false });
    }
  }

  render() {
    const players = this.hooks.getPlayers();
    const myTurn = this.winner === null && !this.draw && this.hooks.canAct(this.turn);
    let statusText = `${players[this.turn].name}'s turn — tap a column`;
    if (this.winner !== null) statusText = `${players[this.winner].name} connects 4! 🎉`;
    else if (this.draw) statusText = "Board full — it's a draw! 🤝";
    else if (!myTurn && this.hooks.isOnline()) statusText = `Waiting for ${players[this.turn].name}…`;

    let cellsHtml = "";
    for (let r = 0; r < C4_ROWS; r++) {
      for (let c = 0; c < C4_COLS; c++) {
        const val = this.grid[r][c];
        const key = `${r}-${c}`;
        const cls = [
          "c4-disc",
          val === 0 ? "p0" : val === 1 ? "p1" : "empty",
          this.winCells.includes(key) ? "win" : "",
          this.lastDrop === key ? "drop" : "",
        ].join(" ");
        const full = this.grid[0][c] !== null;
        cellsHtml += `<button type="button" class="c4-slot" data-col="${c}" ${full || !myTurn || this.winner !== null || this.draw ? "disabled" : ""} aria-label="Column ${c + 1}"><span class="${cls}"></span></button>`;
      }
    }

    this.el.innerHTML = `
      <div class="mg-wrap">
        <div class="mg-scoreboard">
          <div class="mg-player ${this.turn === 0 && this.winner === null && !this.draw ? "active p0" : ""}">
            <span>${players[0].avatar}</span>
            <strong>${players[0].name}</strong>
            <span class="c4-dot p0"></span>
            <span class="mg-pts">${this.scores[0]}</span>
          </div>
          <div class="mg-player ${this.turn === 1 && this.winner === null && !this.draw ? "active p1" : ""}">
            <span>${players[1].avatar}</span>
            <strong>${players[1].name}</strong>
            <span class="c4-dot p1"></span>
            <span class="mg-pts">${this.scores[1]}</span>
          </div>
        </div>

        <div class="mg-status">${statusText}</div>

        <div class="c4-board">${cellsHtml}</div>

        <div class="mg-actions">
          <button type="button" class="ghost-btn compact" data-action="hub">
            ← All Games
          </button>
          <button type="button" class="primary-btn compact" data-action="rematch">
            ↻ New Round
          </button>
        </div>
      </div>
    `;

    this.el.querySelectorAll(".c4-slot").forEach((btn) => {
      btn.addEventListener("click", () => this.dropDisc(Number(btn.dataset.col)));
    });
    this.el.querySelector('[data-action="hub"]').addEventListener("click", () => {
      this.hooks.onBackToHub?.();
    });
    this.el.querySelector('[data-action="rematch"]').addEventListener("click", () => {
      this.starter = 1 - this.starter;
      this.reset({ starter: this.starter, broadcast: true });
    });
  }
}

// ============================================================
// 3. Memory Match (4×4 Cozy Pairs)
// ============================================================
export class MemoryMatchGame {
  constructor(container, hooks) {
    this.el = container;
    this.hooks = hooks;
    this.cards = [];
    this.flipped = [];
    this.matched = new Set();
    this.pairs = [0, 0];
    this.scores = [0, 0];
    this.turn = 0;
    this.winner = null;
    this.draw = false;
    this.locked = false;
    this.starter = 0;
  }

  reset({ starter = null, deck = null, broadcast = true } = {}) {
    if (starter !== null) this.starter = starter;
    this.cards = deck || shuffle([...MEMORY_EMOJIS, ...MEMORY_EMOJIS]);
    this.flipped = [];
    this.matched = new Set();
    this.pairs = [0, 0];
    this.turn = this.starter;
    this.winner = null;
    this.draw = false;
    this.locked = false;
    this.render();
    if (broadcast) {
      this.hooks.send({ type: "mg-mem-reset", starter: this.starter, deck: this.cards });
    }
  }

  flipCard(index, { remote = false } = {}) {
    if (this.locked || this.winner !== null || this.draw) return;
    if (this.matched.has(index) || this.flipped.includes(index)) return;
    if (!remote && !this.hooks.canAct(this.turn)) return;

    this.flipped.push(index);
    this.hooks.sound("hop", index % 6);
    this.hooks.vibrate(12);

    if (!remote) {
      this.hooks.send({ type: "mg-mem-flip", index });
    }

    this.render();

    if (this.flipped.length === 2) {
      this.locked = true;
      const [a, b] = this.flipped;
      const isMatch = this.cards[a] === this.cards[b];

      setTimeout(() => {
        if (isMatch) {
          this.matched.add(a);
          this.matched.add(b);
          this.pairs[this.turn] += 1;
          this.hooks.sound("heart");
          this.hooks.vibrate([20, 25]);
          if (this.matched.size === this.cards.length) {
            if (this.pairs[0] > this.pairs[1]) {
              this.winner = 0;
              this.scores[0] += 1;
              this.hooks.sound("win");
              this.hooks.onWin(0);
            } else if (this.pairs[1] > this.pairs[0]) {
              this.winner = 1;
              this.scores[1] += 1;
              this.hooks.sound("win");
              this.hooks.onWin(1);
            } else {
              this.draw = true;
              this.hooks.sound("nope");
            }
          }
          // Match keeps turn!
        } else {
          this.hooks.sound("nope");
          this.turn = 1 - this.turn;
        }
        this.flipped = [];
        this.locked = false;
        this.render();
      }, isMatch ? 520 : 880);
    }
  }

  handleRemote(msg) {
    if (msg.type === "mg-mem-flip") {
      this.flipCard(msg.index, { remote: true });
    } else if (msg.type === "mg-mem-reset") {
      this.reset({ starter: msg.starter ?? 0, deck: msg.deck, broadcast: false });
    }
  }

  render() {
    const players = this.hooks.getPlayers();
    const myTurn = !this.locked && this.winner === null && !this.draw && this.hooks.canAct(this.turn);
    let statusText = `${players[this.turn].name}'s turn — find a pair!`;
    if (this.winner !== null) statusText = `${players[this.winner].name} found the most pairs! 🎉`;
    else if (this.draw) statusText = "4–4 tie! Rematch? 🤝";
    else if (!this.hooks.canAct(this.turn) && this.hooks.isOnline()) {
      statusText = `Waiting for ${players[this.turn].name}…`;
    }

    this.el.innerHTML = `
      <div class="mg-wrap">
        <div class="mg-scoreboard">
          <div class="mg-player ${this.turn === 0 && this.winner === null && !this.draw ? "active p0" : ""}">
            <span>${players[0].avatar}</span>
            <strong>${players[0].name}</strong>
            <span class="mg-pts">${this.pairs[0]} pairs</span>
          </div>
          <div class="mg-player ${this.turn === 1 && this.winner === null && !this.draw ? "active p1" : ""}">
            <span>${players[1].avatar}</span>
            <strong>${players[1].name}</strong>
            <span class="mg-pts">${this.pairs[1]} pairs</span>
          </div>
        </div>

        <div class="mg-status">${statusText}</div>

        <div class="mem-grid">
          ${this.cards
            .map((emoji, i) => {
              const isMatched = this.matched.has(i);
              const isOpen = isMatched || this.flipped.includes(i);
              const disabled = isOpen || !myTurn;
              return `
                <button
                  type="button"
                  class="mem-card ${isOpen ? "open" : ""} ${isMatched ? "matched" : ""}"
                  data-idx="${i}"
                  ${disabled ? "disabled" : ""}
                  aria-label="Card ${i + 1}"
                >
                  <span class="mem-front">♥</span>
                  <span class="mem-back">${emoji}</span>
                </button>
              `;
            })
            .join("")}
        </div>

        <div class="mg-actions">
          <button type="button" class="ghost-btn compact" data-action="hub">
            ← All Games
          </button>
          <button type="button" class="primary-btn compact" data-action="rematch">
            ↻ Shuffle New Deck
          </button>
        </div>
      </div>
    `;

    this.el.querySelectorAll(".mem-card").forEach((btn) => {
      btn.addEventListener("click", () => this.flipCard(Number(btn.dataset.idx)));
    });
    this.el.querySelector('[data-action="hub"]').addEventListener("click", () => {
      this.hooks.onBackToHub?.();
    });
    this.el.querySelector('[data-action="rematch"]').addEventListener("click", () => {
      this.starter = 1 - this.starter;
      this.reset({ starter: this.starter, broadcast: true });
    });
  }
}
