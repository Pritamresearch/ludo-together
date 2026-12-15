// Pure 2-Player Ludo Rules Engine

import { HEART_INDICES, SAFE_INDICES, getGlobalTrackIndex } from "./board.js";

export class LudoGame {
  constructor(config = {}) {
    this.wins = config.wins || [0, 0];
    this.settings = {
      dateNight: true,
      quickStart: true,
      autoMove: true,
      tripleSix: true,
      ...config.settings,
    };
    this.players = config.players || [
      { name: "Partner A", avatar: "🌹" },
      { name: "Partner B", avatar: "🌿" },
    ];
    this.resetMatch(0);
  }

  resetMatch(startingPlayer = 0) {
    this.turn = startingPlayer;
    this.phase = "roll"; // "roll" | "move" | "animating" | "prompt" | "gameover"
    this.dice = 1;
    this.sixStreak = 0;
    this.winner = null;
    this.movableTokens = [];
    this.tokens = [
      this.settings.quickStart ? [0, -1, -1, -1] : [-1, -1, -1, -1],
      this.settings.quickStart ? [0, -1, -1, -1] : [-1, -1, -1, -1],
    ];
    this.stats = [
      { captures: 0, sixes: 0, hearts: 0 },
      { captures: 0, sixes: 0, hearts: 0 },
    ];
  }

  updateConfig({ players, settings }) {
    if (players) this.players = players;
    if (settings) this.settings = { ...this.settings, ...settings };
  }

  rollValue(forcedValue = null) {
    const value =
      typeof forcedValue === "number" && forcedValue >= 1 && forcedValue <= 6
        ? forcedValue
        : Math.floor(Math.random() * 6) + 1;

    this.dice = value;
    if (value === 6) {
      this.stats[this.turn].sixes += 1;
      this.sixStreak += 1;
    } else {
      this.sixStreak = 0;
    }

    if (this.settings.tripleSix && this.sixStreak >= 3) {
      this.movableTokens = [];
      return { value, tripleSix: true, movable: [] };
    }

    const movable = this.getMovableTokens(this.turn, value);
    this.movableTokens = movable;
    return { value, tripleSix: false, movable };
  }

  getMovableTokens(playerId, diceVal) {
    const list = [];
    this.tokens[playerId].forEach((pos, idx) => {
      if (pos === -1) {
        if (diceVal === 6) list.push(idx);
      } else if (pos < 56 && pos + diceVal <= 56) {
        list.push(idx);
      }
    });
    return list;
  }

  computeMoveOutcome(playerId, tokenIdx, diceVal) {
    const from = this.tokens[playerId][tokenIdx];
    const isExit = from === -1;
    const to = isExit ? 0 : from + diceVal;
    const path = [];

    if (isExit) {
      path.push(0);
    } else {
      for (let step = from + 1; step <= to; step++) {
        path.push(step);
      }
    }

    const globalIdx = getGlobalTrackIndex(playerId, to);
    const opponent = 1 - playerId;
    const captured = [];

    if (globalIdx !== null && !SAFE_INDICES.has(globalIdx)) {
      const oppOnTile = [];
      this.tokens[opponent].forEach((oppPos, oppIdx) => {
        if (getGlobalTrackIndex(opponent, oppPos) === globalIdx) {
          oppOnTile.push(oppIdx);
        }
      });
      // Safe pair: 2+ opponent tokens on the same square protect each other
      if (oppOnTile.length === 1) {
        captured.push(oppOnTile[0]);
      }
    }

    const reachedHome = to === 56;
    const heartTile =
      this.settings.dateNight && globalIdx !== null && HEART_INDICES.has(globalIdx);
    const extraTurn = diceVal === 6 || captured.length > 0 || reachedHome;

    return {
      playerId,
      tokenIdx,
      from,
      to,
      isExit,
      path,
      globalIdx,
      captured,
      reachedHome,
      heartTile,
      extraTurn,
    };
  }

  applyMoveOutcome(outcome) {
    const { playerId, tokenIdx, to, captured, reachedHome, heartTile } = outcome;
    const opponent = 1 - playerId;
    this.tokens[playerId][tokenIdx] = to;

    if (captured.length > 0) {
      captured.forEach((oppIdx) => {
        this.tokens[opponent][oppIdx] = -1;
      });
      this.stats[playerId].captures += captured.length;
    }

    if (heartTile) {
      this.stats[playerId].hearts += 1;
    }

    const finishedCount = this.tokens[playerId].filter((p) => p === 56).length;
    if (finishedCount === 4) {
      this.winner = playerId;
      this.wins[playerId] += 1;
      this.phase = "gameover";
      this.movableTokens = [];
      return { won: true, finishedCount };
    }

    this.movableTokens = [];
    return { won: false, finishedCount, reachedHome };
  }

  finishTurn(extraTurn) {
    if (this.phase === "gameover") return;
    if (extraTurn) {
      this.phase = "roll";
    } else {
      this.turn = 1 - this.turn;
      this.sixStreak = 0;
      this.phase = "roll";
    }
  }

  getHomeCount(playerId) {
    return this.tokens[playerId].filter((p) => p === 56).length;
  }

  getAllOccupantsByCell() {
    // Used to fan out overlapping tokens cleanly on the same board square
    const map = new Map();
    for (let pid = 0; pid < 2; pid++) {
      for (let idx = 0; idx < 4; idx++) {
        const pos = this.tokens[pid][idx];
        if (pos === -1 || pos === 56) continue;
        let key;
        if (pos >= 51) {
          key = `home-${pid}-${pos}`;
        } else {
          key = `track-${getGlobalTrackIndex(pid, pos)}`;
        }
        if (!map.has(key)) map.set(key, []);
        map.get(key).push({ pid, idx, pos });
      }
    }
    return map;
  }
}
