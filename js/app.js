import { sound } from "./audio.js";
import { getGlobalTrackIndex, getTokenPercent, renderBoard } from "./board.js";
import { LudoGame } from "./game.js";
import { Connect4Game, MemoryMatchGame, TicTacToeGame } from "./minigames.js?v=10";
import { OnlineManager, normalizeRoomCode } from "./online.js?v=10";
import { CATEGORY_LABELS, PromptDeck } from "./prompts.js";
import { SnakeArcadeGame, SnakesLaddersGame } from "./snakes.js?v=10";

const PREFS_KEY = "ludo_for_two_prefs_v1";

const AVATAR_OPTIONS_0 = ["🌹", "❤️", "🍓", "🦋", "👑", "✨"];
const AVATAR_OPTIONS_1 = ["🌿", "☕", "🌙", "🐻", "🎧", "🍀"];

function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function savePrefs(data) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(data));
  } catch {
    // ignore
  }
}

const saved = loadPrefs() || {};
const state = {
  theme: saved.theme || "rose-sage",
  muted: Boolean(saved.muted),
  enabledCategories: saved.enabledCategories || ["sweet", "playful", "deep", "custom"],
  activeDeckTab: "custom",
  hasActiveMatch: false,
  pendingTurnInfo: null, // { extraTurn }
  lastPromptActor: null,
  lastPromptTrigger: "",
  playMode: "local", // "local" | "online"
  unreadChat: 0,
  chatOpen: false,
  activeView: "hub", // "hub" | "ludo" | "tictactoe" | "connect4" | "memory"
};

function canActLocally(pid) {
  if (!online.isOnline()) return true;
  return online.myPlayerId === pid;
}

const online = new OnlineManager({
  onStatus: (text, kind) => setOnlineStatus(text, kind),
  onOpen: ({ role, roomCode }) => {
    $("btnVoice").classList.remove("hidden");
    $("btnChat").classList.remove("hidden");
    $("chatRoomTag").textContent = `Room ${roomCode}`;
    $("brandSub").textContent = `Online • ${roomCode}`;
    document.body.classList.toggle("guest-view", role === "guest");
    appendSystemMessage(`Connected to room ${roomCode}! Say hi 👋`);

    if (role === "host") {
      // Host shares current setup, names, theme & board state
      const name0 = $("inputName0").value.trim() || game.players[0].name;
      const name1 = $("inputName1").value.trim() || game.players[1].name;
      const av0 = $("pickerP0")?.dataset.selected || game.players[0].avatar;
      const av1 = $("pickerP1")?.dataset.selected || game.players[1].avatar;

      game.updateConfig({
        players: [
          { name: name0, avatar: av0 },
          { name: name1, avatar: av1 },
        ],
        settings: {
          dateNight: $("optDateNight").checked,
          quickStart: $("optQuickStart").checked,
          autoMove: $("optAutoMove").checked,
          tripleSix: $("optTripleSix").checked,
        },
      });
      state.enabledCategories = [...document.querySelectorAll("#catPicker .cat-chip.active")].map(
        (c) => c.dataset.cat
      );
      game.resetMatch(0);
      state.hasActiveMatch = true;
      redrawBoard();
      syncTokens();
      updateHUD();
      setupModal.classList.add("hidden");
      showGameView("hub", { broadcast: false });

      const sendWelcome = () => {
        online.send({
          type: "welcome",
          theme: state.theme,
          players: game.players,
          settings: game.settings,
          wins: game.wins,
          tokens: game.tokens,
          turn: game.turn,
          enabledCategories: state.enabledCategories,
          activeView: state.activeView,
        });
      };
      sendWelcome();
      setTimeout(sendWelcome, 450);
      showToast(`Partner joined room ${roomCode}! Pick a game to play ♥`, 2600);
    } else if (role === "guest") {
      document.body.classList.add("guest-view");
      // Actively request host's welcome snapshot (names, avatars, theme, state) until received
      let tries = 0;
      const askWelcome = () => {
        if (state.hasActiveMatch || !online.isOnline() || tries >= 5) return;
        tries += 1;
        online.send({ type: "request-welcome" });
        setTimeout(askWelcome, 900);
      };
      askWelcome();
    }
  },
  onClose: () => {
    showToast("Partner disconnected from the room.", 3000);
    appendSystemMessage("Partner disconnected.");
    $("btnVoice").classList.add("hidden");
    $("avatarP0").classList.remove("speaking");
    $("avatarP1").classList.remove("speaking");
    $("brandSub").textContent = "Two-Player Edition";
    document.body.classList.remove("guest-view");
    updateHUD();
  },
  onError: (msg) => {
    showToast(msg, 2800);
  },
  onVoiceState: (vs) => {
    updateVoiceUI(vs);
  },
  onSpeaking: (who, isSpeaking) => {
    const myId = online.myPlayerId;
    if (myId === null) return;
    const pid = who === "local" ? myId : 1 - myId;
    const av = $(`avatarP${pid}`);
    if (av) av.classList.toggle("speaking", Boolean(isSpeaking));
  },
  onData: (msg) => handleOnlineMessage(msg),
});

const deck = new PromptDeck();
const game = new LudoGame({
  players: saved.players || [
    { name: "Partner A", avatar: "🌹" },
    { name: "Partner B", avatar: "🌿" },
  ],
  settings: {
    dateNight: saved.settings?.dateNight ?? true,
    quickStart: saved.settings?.quickStart ?? true,
    autoMove: saved.settings?.autoMove ?? true,
    tripleSix: saved.settings?.tripleSix ?? true,
  },
  wins: saved.wins || [0, 0],
});

sound.setMuted(state.muted);

// DOM References
const $ = (id) => document.getElementById(id);

const ludoSvg = $("ludoSvg");
const tokenLayer = $("tokenLayer");
const celebrationCanvas = $("celebrationCanvas");
const toastEl = $("toast");

const setupModal = $("setupModal");
const promptModal = $("promptModal");
const promptsManagerModal = $("promptsManagerModal");
const rulesModal = $("rulesModal");
const winModal = $("winModal");

let toastTimer = null;
let animFrame = null;
let particles = [];
const tokenEls = [[], []];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function showToast(msg, duration = 2200) {
  toastEl.textContent = msg;
  toastEl.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.add("hidden");
  }, duration);
}

function persistPrefs() {
  savePrefs({
    theme: state.theme,
    muted: state.muted,
    enabledCategories: state.enabledCategories,
    players: game.players,
    settings: game.settings,
    wins: game.wins,
  });
}

// ============================================================
// Celebration Particles (Confetti + Floating Hearts)
// ============================================================
function resizeCanvas() {
  celebrationCanvas.width = window.innerWidth;
  celebrationCanvas.height = window.innerHeight;
}

window.addEventListener("resize", resizeCanvas);
resizeCanvas();

function burstParticles(count = 40, mode = "hearts") {
  const cx = window.innerWidth / 2;
  const cy = window.innerHeight * 0.45;
  const colors = ["#d94f6a", "#2a8576", "#d9a043", "#f47a92", "#ffccd5", "#ffffff"];

  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2;
    const speed = 3 + Math.random() * (mode === "win" ? 9 : 6);
    particles.push({
      x: cx + (Math.random() - 0.5) * (mode === "win" ? 180 : 60),
      y: cy + (Math.random() - 0.5) * 60,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - (mode === "win" ? 4.5 : 3),
      size: mode === "win" ? 7 + Math.random() * 9 : 8 + Math.random() * 8,
      color: colors[i % colors.length],
      alpha: 1,
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.2,
      kind: mode === "hearts" || i % 3 === 0 ? "heart" : "rect",
    });
  }

  if (!animFrame) {
    animFrame = requestAnimationFrame(tickParticles);
  }
}

function tickParticles() {
  const ctx = celebrationCanvas.getContext("2d");
  ctx.clearRect(0, 0, celebrationCanvas.width, celebrationCanvas.height);

  particles = particles.filter((p) => p.alpha > 0.02);
  for (const p of particles) {
    p.x += p.vx;
    p.y += p.vy;
    p.vy += 0.14;
    p.rot += p.vrot;
    p.alpha -= 0.012;

    ctx.save();
    ctx.globalAlpha = Math.max(0, p.alpha);
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;

    if (p.kind === "heart") {
      const s = p.size / 2;
      ctx.beginPath();
      ctx.moveTo(0, s * 0.8);
      ctx.bezierCurveTo(-s * 1.4, -s * 0.1, -s * 1.1, -s * 1.1, 0, -s * 0.35);
      ctx.bezierCurveTo(s * 1.1, -s * 1.1, s * 1.4, -s * 0.1, 0, s * 0.8);
      ctx.fill();
    } else {
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.6);
    }
    ctx.restore();
  }

  if (particles.length > 0) {
    animFrame = requestAnimationFrame(tickParticles);
  } else {
    animFrame = null;
    ctx.clearRect(0, 0, celebrationCanvas.width, celebrationCanvas.height);
  }
}

// ============================================================
// Board & Token Rendering
// ============================================================
function vibrate(pattern) {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore if blocked by browser policy
    }
  }
}

const THEME_COLORS = {
  "rose-sage": "#fbf2ec",
  "sunset-ocean": "#fff3ea",
  "midnight-gold": "#231824",
};

function applyTheme(theme) {
  state.theme = theme;
  document.body.setAttribute("data-theme", theme);
  document.querySelectorAll("#themePicker .theme-chip").forEach((chip) => {
    chip.classList.toggle("active", chip.dataset.theme === theme);
  });
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme && THEME_COLORS[theme]) {
    metaTheme.setAttribute("content", THEME_COLORS[theme]);
  }
}

function redrawBoard() {
  renderBoard(ludoSvg, {
    dateNight: game.settings.dateNight,
    p0Avatar: game.players[0].avatar,
    p1Avatar: game.players[1].avatar,
  });
}

function ensureTokenElements() {
  if (tokenLayer.children.length > 0) return;
  for (let pid = 0; pid < 2; pid++) {
    for (let idx = 0; idx < 4; idx++) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `token p${pid}`;
      btn.dataset.player = String(pid);
      btn.dataset.token = String(idx);
      btn.setAttribute("aria-label", `Player ${pid + 1} piece ${idx + 1}`);

      const inner = document.createElement("span");
      inner.className = "token-inner";
      inner.textContent = "♥";
      btn.appendChild(inner);

      btn.addEventListener("click", () => handleTokenClick(pid, idx));
      tokenLayer.appendChild(btn);
      tokenEls[pid][idx] = btn;
    }
  }
}

function syncTokens(overrides = null) {
  ensureTokenElements();
  const occupants = game.getAllOccupantsByCell();

  for (let pid = 0; pid < 2; pid++) {
    for (let idx = 0; idx < 4; idx++) {
      const el = tokenEls[pid][idx];
      const pos =
        overrides && overrides.pid === pid && overrides.idx === idx
          ? overrides.pos
          : game.tokens[pid][idx];

      let { x, y } = getTokenPercent(pid, idx, pos);

      // Fan out overlapping tokens cleanly on shared tiles
      if (pos >= 0 && pos <= 55 && !overrides) {
        const key = pos >= 51 ? `home-${pid}-${pos}` : `track-${getGlobalTrackIndex(pid, pos)}`;
        const group = occupants.get(key) || [];
        if (group.length > 1) {
          const rank = group.findIndex((g) => g.pid === pid && g.idx === idx);
          const offsets = [
            [-1.35, -1.15],
            [1.35, 1.15],
            [1.35, -1.15],
            [-1.35, 1.15],
          ];
          const [ox, oy] = offsets[rank % offsets.length];
          x += ox;
          y += oy;
        }
      }

      el.style.left = `${x}%`;
      el.style.top = `${y}%`;

      const isMovable =
        game.phase === "move" && pid === game.turn && game.movableTokens.includes(idx);
      const isTurnWaiting = game.phase === "move" && pid === game.turn && !isMovable;
      const isFinished = pos === 56;

      el.classList.toggle("movable", isMovable);
      el.classList.toggle("dimmed", isTurnWaiting);
      el.classList.toggle("finished", isFinished);
      el.querySelector(".token-inner").textContent = isFinished ? "★" : "♥";
      el.disabled = !isMovable;
    }
  }
}

// ============================================================
// HUD & UI Updates
// ============================================================
function updateSoundUI() {
  $("btnSound").querySelector(".icon-sound-on").classList.toggle("hidden", state.muted);
  $("btnSound").querySelector(".icon-sound-off").classList.toggle("hidden", !state.muted);
}

function updateHUD(customBanner = null) {
  for (let pid = 0; pid < 2; pid++) {
    const p = game.players[pid];
    $(`nameP${pid}`).textContent = p.name;
    $(`avatarP${pid}`).textContent = p.avatar;
    $(`winsP${pid}`).textContent = String(game.wins[pid]);
    $(`capturesP${pid}`).textContent = String(game.stats[pid].captures);
    $(`sixesP${pid}`).textContent = String(game.stats[pid].sixes);
    $(`heartsP${pid}`).textContent = String(game.stats[pid].hearts);

    const homeCount = game.getHomeCount(pid);
    $(`homeCountP${pid}`).textContent = `${homeCount} / 4 home`;
    const dots = $(`progressP${pid}`).querySelectorAll(".prog-dot");
    dots.forEach((d, i) => d.classList.toggle("filled", i < homeCount));

    const isActive = game.turn === pid && game.phase !== "gameover";
    const card = $(`cardP${pid}`);
    card.classList.toggle("active", isActive);
    card.classList.toggle("inactive", !isActive && game.phase !== "gameover");

    const rollBtn = $(`rollBtnP${pid}`);
    const canRoll = isActive && game.phase === "roll" && canActLocally(pid);
    rollBtn.disabled = !canRoll;

    const statusEl = $(`statusP${pid}`);
    if (game.phase === "gameover") {
      statusEl.textContent = game.winner === pid ? "Champion! 👑" : "Rematch?";
    } else if (isActive) {
      if (online.isOnline() && !canActLocally(pid)) {
        statusEl.textContent = "Partner's turn…";
      } else if (game.phase === "roll") {
        statusEl.textContent = "Your turn — roll!";
      } else if (game.phase === "move") {
        statusEl.textContent = "Pick a piece";
      } else if (game.phase === "prompt") {
        statusEl.textContent = "Prompt card!";
      } else {
        statusEl.textContent = "Moving…";
      }
    } else {
      statusEl.textContent = online.isOnline() && pid === online.myPlayerId ? "You • Waiting" : "Waiting…";
    }

    const caption = rollBtn.querySelector(".roll-caption");
    if (canRoll) caption.textContent = "Tap to Roll";
    else if (isActive && game.phase === "move") caption.textContent = `Rolled ${game.dice}!`;
    else if (online.isOnline() && isActive && !canActLocally(pid)) caption.textContent = "Partner…";
    else caption.textContent = "Waiting";
  }

  const turnDot = $("turnDot");
  turnDot.style.background = game.turn === 0 ? "var(--p0)" : "var(--p1)";
  turnDot.style.boxShadow =
    game.turn === 0 ? "0 0 0 4px var(--p0-soft)" : "0 0 0 4px var(--p1-soft)";

  const activeName = game.players[game.turn].name;
  const banner = $("turnMessage");
  if (customBanner) {
    banner.textContent = customBanner;
  } else if (game.phase === "roll") {
    banner.textContent = `${activeName}'s turn — Roll the dice!`;
  } else if (game.phase === "move") {
    banner.textContent = `${activeName} rolled a ${game.dice} — tap a glowing piece!`;
  } else if (game.phase === "gameover") {
    banner.textContent = `${game.players[game.winner].name} wins the match!`;
  }

  const streakChip = $("streakChip");
  if (game.sixStreak > 0 && game.phase !== "gameover") {
    streakChip.textContent = `6×${game.sixStreak}`;
    streakChip.classList.remove("hidden");
  } else {
    streakChip.classList.add("hidden");
  }

  $("modeBadge").textContent = game.settings.dateNight ? "♥ Date Night On" : "Classic 2-Player";
}

// ============================================================
// Gameplay Flow
// ============================================================
async function handleRoll(pid, options = {}) {
  const { remote = false, forcedValue = null } = options;
  if (game.phase !== "roll" || game.turn !== pid) return;
  if (!remote && !canActLocally(pid)) return;
  if (!remote && !setupModal.classList.contains("hidden")) return;

  game.phase = "animating";
  updateHUD(`${game.players[pid].name} is rolling…`);
  sound.diceRoll();
  vibrate(18);

  const diceEl = $(`diceP${pid}`);
  diceEl.classList.remove("rolling");
  void diceEl.offsetWidth; // trigger reflow
  diceEl.classList.add("rolling");

  const result = game.rollValue(forcedValue);
  if (!remote && online.isOnline()) {
    online.send({ type: "roll", pid, value: result.value });
  }
  await sleep(500);

  diceEl.classList.remove("rolling");
  diceEl.setAttribute("data-face", String(result.value));

  if (result.tripleSix) {
    sound.nope();
    showToast(`Three 6s in a row! Turn skipped for ${game.players[pid].name}.`, 2600);
    await sleep(900);
    game.finishTurn(false);
    syncTokens();
    updateHUD();
    return;
  }

  if (result.movable.length === 0) {
    sound.nope();
    showToast(`Rolled ${result.value} — no legal moves!`, 1700);
    await sleep(850);
    game.finishTurn(false);
    syncTokens();
    updateHUD();
    return;
  }

  game.phase = "move";
  syncTokens();
  updateHUD();

  if (
    !remote &&
    game.settings.autoMove &&
    result.movable.length === 1 &&
    canActLocally(pid)
  ) {
    await sleep(340);
    if (game.phase === "move") {
      await executeMove(pid, result.movable[0], { remote: false });
    }
  }
}

async function handleTokenClick(pid, tokenIdx) {
  if (game.phase !== "move" || game.turn !== pid) return;
  if (!canActLocally(pid)) return;
  if (!game.movableTokens.includes(tokenIdx)) return;
  await executeMove(pid, tokenIdx, { remote: false });
}

async function executeMove(pid, tokenIdx, options = {}) {
  const { remote = false } = options;
  if (!remote && online.isOnline()) {
    online.send({ type: "move", pid, tokenIdx, dice: game.dice });
  }
  const outcome = game.computeMoveOutcome(pid, tokenIdx, game.dice);
  game.phase = "animating";
  game.movableTokens = [];
  syncTokens();

  const el = tokenEls[pid][tokenIdx];

  if (outcome.isExit) {
    sound.exitBase();
    el.classList.add("hopping");
    syncTokens({ pid, idx: tokenIdx, pos: 0 });
    await sleep(220);
    el.classList.remove("hopping");
    await sleep(120);
  } else {
    for (let i = 0; i < outcome.path.length; i++) {
      const stepPos = outcome.path[i];
      sound.hop(i);
      el.classList.add("hopping");
      syncTokens({ pid, idx: tokenIdx, pos: stepPos });
      await sleep(150);
      el.classList.remove("hopping");
      await sleep(80);
    }
  }

  const moveResult = game.applyMoveOutcome(outcome);
  syncTokens();

  if (outcome.captured.length > 0) {
    sound.capture();
    vibrate([25, 40, 25]);
    burstParticles(22, "hearts");
    showToast(`${game.players[pid].name} sent a piece back home! Bonus roll!`, 2300);
    await sleep(350);
  } else if (outcome.reachedHome && !moveResult.won) {
    sound.reachHome();
    vibrate([20, 30, 35]);
    burstParticles(28, "hearts");
    showToast(`${game.players[pid].name} got a piece home! Bonus roll!`, 2200);
    await sleep(300);
  } else if (outcome.heartTile && !moveResult.won) {
    sound.heart();
    vibrate(25);
    burstParticles(18, "hearts");
  }

  if (moveResult.won) {
    sound.win();
    vibrate([35, 45, 35, 45, 70]);
    persistPrefs();
    updateHUD();
    burstParticles(95, "win");
    setTimeout(() => burstParticles(70, "win"), 450);
    openWinModal(pid);
    return;
  }

  const shouldShowPrompt =
    game.settings.dateNight &&
    (outcome.heartTile || outcome.captured.length > 0);

  if (shouldShowPrompt) {
    state.pendingTurnInfo = { extraTurn: outcome.extraTurn };
    state.lastPromptActor = pid;
    state.lastPromptTrigger =
      outcome.captured.length > 0 ? "Capture Surprise! 💫" : "Heart Tile ♥";
    game.phase = "prompt";
    updateHUD();
    if (!online.isOnline()) {
      openPromptCard(pid, state.lastPromptTrigger);
    } else if (!remote) {
      const card = deck.draw(state.enabledCategories);
      online.send({
        type: "prompt",
        actorPid: pid,
        triggerText: state.lastPromptTrigger,
        card,
      });
      openPromptCard(pid, state.lastPromptTrigger, card);
    }
    return;
  }

  if (outcome.extraTurn) {
    if (outcome.captured.length === 0 && !outcome.reachedHome && game.dice === 6) {
      showToast(`${game.players[pid].name} rolled a 6 — roll again!`, 1500);
    }
  }

  game.finishTurn(outcome.extraTurn);
  syncTokens();
  updateHUD();
}

// ============================================================
// Modals: Prompt Card, Setup, Win, Prompts Manager
// ============================================================
function openPromptCard(actorPid, triggerText, forcedCard = null) {
  const card = forcedCard || deck.draw(state.enabledCategories);
  $("promptCatBadge").textContent = CATEGORY_LABELS[card.category] || card.category;
  $("promptTrigger").textContent = triggerText;
  $("promptTitle").textContent = `For ${game.players[actorPid].name} ${game.players[actorPid].avatar}`;
  $("promptText").textContent = card.text;
  promptModal.classList.remove("hidden");
  return card;
}

function closePromptAndContinue(options = {}) {
  const { remote = false } = options;
  if (!remote && online.isOnline()) {
    online.send({ type: "prompt-done" });
  }
  promptModal.classList.add("hidden");
  const info = state.pendingTurnInfo || { extraTurn: false };
  state.pendingTurnInfo = null;
  game.finishTurn(info.extraTurn);
  syncTokens();
  updateHUD();
  if (info.extraTurn) {
    showToast(`${game.players[game.turn].name} gets a bonus roll!`, 1500);
  }
}

function openWinModal(winnerPid) {
  $("winTitle").textContent = `${game.players[winnerPid].name} Wins!`;
  $("winSubtitle").textContent = `All 4 pieces made it home in style ${game.players[winnerPid].avatar}`;
  $("winRewardText").textContent = deck.drawReward();
  $("winName0").textContent = game.players[0].name;
  $("winName1").textContent = game.players[1].name;
  $("winScore0").textContent = String(game.wins[0]);
  $("winScore1").textContent = String(game.wins[1]);
  winModal.classList.remove("hidden");
}

function renderAvatarPickers() {
  const build = (containerId, options, pid) => {
    const box = $(containerId);
    box.innerHTML = "";
    options.forEach((emoji) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "av-choice";
      btn.textContent = emoji;
      if (game.players[pid].avatar === emoji) btn.classList.add("active");
      btn.addEventListener("click", () => {
        box.querySelectorAll(".av-choice").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        box.dataset.selected = emoji;
      });
      box.appendChild(btn);
    });
    box.dataset.selected = game.players[pid].avatar;
  };
  build("pickerP0", AVATAR_OPTIONS_0, 0);
  build("pickerP1", AVATAR_OPTIONS_1, 1);
}

function openSetupModal() {
  $("inputName0").value = game.players[0].name;
  $("inputName1").value = game.players[1].name;
  $("optDateNight").checked = game.settings.dateNight;
  $("optQuickStart").checked = game.settings.quickStart;
  $("optAutoMove").checked = game.settings.autoMove;
  $("optTripleSix").checked = game.settings.tripleSix;

  document.querySelectorAll("#catPicker .cat-chip").forEach((chip) => {
    chip.classList.toggle("active", state.enabledCategories.includes(chip.dataset.cat));
  });

  $("promptCatsSection").classList.toggle("hidden", !game.settings.dateNight);
  $("btnResumeGame").classList.toggle("hidden", !state.hasActiveMatch);

  renderAvatarPickers();
  setupModal.classList.remove("hidden");
}

function renderPromptManagerList() {
  const listEl = $("promptList");
  const tab = state.activeDeckTab;
  const items = deck.getList(tab);
  listEl.innerHTML = "";

  if (items.length === 0) {
    const empty = document.createElement("li");
    empty.className = "prompt-item";
    empty.style.justifyContent = "center";
    empty.style.color = "var(--ink-muted)";
    empty.textContent = "No custom cards yet — add your first inside joke above!";
    listEl.appendChild(empty);
    return;
  }

  items.forEach((text, index) => {
    const li = document.createElement("li");
    li.className = "prompt-item";
    const span = document.createElement("span");
    span.textContent = text;
    li.appendChild(span);

    if (tab === "custom") {
      const del = document.createElement("button");
      del.type = "button";
      del.className = "prompt-del";
      del.title = "Delete card";
      del.textContent = "×";
      del.addEventListener("click", () => {
        deck.removeCustom(index);
        renderPromptManagerList();
      });
      li.appendChild(del);
    }

    listEl.appendChild(li);
  });
}

// ============================================================
// Event Wiring
// ============================================================
$("rollBtnP0").addEventListener("click", () => handleRoll(0));
$("rollBtnP1").addEventListener("click", () => handleRoll(1));

$("btnSound").addEventListener("click", () => {
  state.muted = !state.muted;
  sound.setMuted(state.muted);
  updateSoundUI();
  persistPrefs();
});

$("btnSetup").addEventListener("click", openSetupModal);
$("btnRules").addEventListener("click", () => rulesModal.classList.remove("hidden"));
$("btnPrompts").addEventListener("click", () => {
  renderPromptManagerList();
  promptsManagerModal.classList.remove("hidden");
});

document.querySelectorAll("[data-close]").forEach((btn) => {
  btn.addEventListener("click", () => {
    $(btn.dataset.close).classList.add("hidden");
  });
});

$("btnResumeGame").addEventListener("click", () => {
  setupModal.classList.add("hidden");
});

$("optDateNight").addEventListener("change", (e) => {
  $("promptCatsSection").classList.toggle("hidden", !e.target.checked);
});

document.querySelectorAll("#themePicker .theme-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    applyTheme(chip.dataset.theme);
    redrawBoard();
    persistPrefs();
  });
});

document.querySelectorAll("#catPicker .cat-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    chip.classList.toggle("active");
    const active = [...document.querySelectorAll("#catPicker .cat-chip.active")].map(
      (c) => c.dataset.cat
    );
    if (active.length === 0) {
      chip.classList.add("active");
      showToast("Pick at least one prompt vibe!");
    }
  });
});

$("setupForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const name0 = $("inputName0").value.trim() || "Partner A";
  const name1 = $("inputName1").value.trim() || "Partner B";
  const av0 = $("pickerP0").dataset.selected || "🌹";
  const av1 = $("pickerP1").dataset.selected || "🌿";

  state.enabledCategories = [...document.querySelectorAll("#catPicker .cat-chip.active")].map(
    (c) => c.dataset.cat
  );

  game.updateConfig({
    players: [
      { name: name0, avatar: av0 },
      { name: name1, avatar: av1 },
    ],
    settings: {
      dateNight: $("optDateNight").checked,
      quickStart: $("optQuickStart").checked,
      autoMove: $("optAutoMove").checked,
      tripleSix: $("optTripleSix").checked,
    },
  });

  state.hasActiveMatch = true;
  game.resetMatch(0);
  persistPrefs();
  redrawBoard();
  syncTokens();
  updateHUD();
  setupModal.classList.add("hidden");
  showGameView("hub", { broadcast: false });
  showToast(`Welcome, ${name0} & ${name1}! Pick a game ♥`);
});

$("btnPromptSkip").addEventListener("click", () => {
  if (state.lastPromptActor !== null) {
    const card = openPromptCard(state.lastPromptActor, state.lastPromptTrigger);
    if (online.isOnline()) {
      online.send({
        type: "prompt",
        actorPid: state.lastPromptActor,
        triggerText: state.lastPromptTrigger,
        card,
      });
    }
  }
});

$("btnPromptDone").addEventListener("click", () => closePromptAndContinue({ remote: false }));

$("addPromptForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("newPromptInput");
  if (deck.addCustom(input.value)) {
    input.value = "";
    state.activeDeckTab = "custom";
    document.querySelectorAll("#deckTabs .deck-tab").forEach((t) => {
      t.classList.toggle("active", t.dataset.tab === "custom");
    });
    renderPromptManagerList();
    showToast("Custom card added to your deck! 💌");
  }
});

document.querySelectorAll("#deckTabs .deck-tab").forEach((tabBtn) => {
  tabBtn.addEventListener("click", () => {
    state.activeDeckTab = tabBtn.dataset.tab;
    document.querySelectorAll("#deckTabs .deck-tab").forEach((t) => {
      t.classList.toggle("active", t.dataset.tab === state.activeDeckTab);
    });
    renderPromptManagerList();
  });
});

$("btnRematch").addEventListener("click", () => {
  winModal.classList.add("hidden");
  const nextStarter = game.winner !== null ? 1 - game.winner : 0;
  game.resetMatch(nextStarter);
  syncTokens();
  updateHUD();
  if (online.isOnline()) {
    online.send({ type: "rematch", nextStarter });
  }
  showToast(`Rematch! ${game.players[nextStarter].name} starts first ♥`);
});

$("btnWinSettings").addEventListener("click", () => {
  winModal.classList.add("hidden");
  openSetupModal();
});

// Close info modals on backdrop click
[rulesModal, promptsManagerModal].forEach((modal) => {
  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.classList.add("hidden");
  });
});

// Keyboard shortcut: Space / Enter to roll dice when active
window.addEventListener("keydown", (e) => {
  if (
    !setupModal.classList.contains("hidden") ||
    !promptModal.classList.contains("hidden") ||
    !promptsManagerModal.classList.contains("hidden") ||
    !rulesModal.classList.contains("hidden") ||
    !winModal.classList.contains("hidden")
  ) {
    return;
  }
  if (e.code === "Space" || e.code === "Enter") {
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "BUTTON") return;
    e.preventDefault();
    if (game.phase === "roll" && canActLocally(game.turn)) {
      handleRoll(game.turn);
    }
  }
});

// ============================================================
// Online Multiplayer, Live Text Chat & Voice Chat
// ============================================================
function setOnlineStatus(text, kind = "info") {
  const el = $("onlineStatus");
  const dot = $("onlineDot");
  if (el) {
    el.textContent = text;
    el.classList.toggle("connected", kind === "connected");
    el.classList.toggle("error", kind === "error");
  }
  if (dot) {
    dot.classList.toggle("connected", kind === "connected");
    dot.classList.toggle("error", kind === "error");
  }
}

function updateVoiceUI({ micEnabled } = {}) {
  const on = Boolean(micEnabled);
  $("btnVoice").classList.toggle("mic-on", on);
  $("voiceIcon").textContent = on ? "🎤" : "🎙️";
  $("voiceLabel").textContent = on ? "Mic On" : "Mic Off";

  $("btnChatVoice").classList.toggle("mic-on", on);
  $("chatVoiceIcon").textContent = on ? "🎤" : "🎙️";
  $("chatVoiceText").textContent = on ? "Mic On" : "Mic Off";
}

function setPlayMode(mode) {
  state.playMode = mode;
  $("tabLocal").classList.toggle("active", mode === "local");
  $("tabOnline").classList.toggle("active", mode === "online");
  $("onlinePanel").classList.toggle("hidden", mode !== "online");
}

function appendSystemMessage(text) {
  const box = $("chatMessages");
  const empty = box.querySelector(".chat-empty");
  if (empty) empty.remove();
  const div = document.createElement("div");
  div.className = "chat-msg sys";
  div.textContent = text;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

function appendChatMessage(senderPid, text, isMe) {
  const box = $("chatMessages");
  const empty = box.querySelector(".chat-empty");
  if (empty) empty.remove();

  const div = document.createElement("div");
  div.className = `chat-msg ${isMe ? "me" : "them"}`;

  const meta = document.createElement("span");
  meta.className = "chat-meta";
  meta.textContent = isMe ? "You" : game.players[senderPid]?.name || "Partner";

  const body = document.createElement("span");
  body.textContent = text;

  div.appendChild(meta);
  div.appendChild(body);
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;

  if (!isMe && !state.chatOpen) {
    state.unreadChat += 1;
    const badge = $("chatBadge");
    badge.textContent = String(state.unreadChat > 9 ? "9+" : state.unreadChat);
    badge.classList.remove("hidden");
    showToast(`${meta.textContent}: ${text.slice(0, 42)}`, 2200);
  }
}

function spawnReaction(emoji) {
  const layer = $("reactionLayer");
  const span = document.createElement("span");
  span.className = "floating-react";
  span.textContent = emoji;
  span.style.left = `${18 + Math.random() * 64}%`;
  layer.appendChild(span);
  setTimeout(() => span.remove(), 2300);
}

function toggleChatDrawer(forceState = null) {
  const open = forceState !== null ? forceState : !state.chatOpen;
  state.chatOpen = open;
  $("chatDrawer").classList.toggle("hidden", !open);
  if (open) {
    state.unreadChat = 0;
    $("chatBadge").classList.add("hidden");
    const box = $("chatMessages");
    box.scrollTop = box.scrollHeight;
  }
}

async function handleToggleVoice() {
  try {
    const res = await online.toggleMic();
    showToast(res.micOn ? "Voice chat on 🎤" : "Microphone muted", 1400);
  } catch (err) {
    showToast(err.message || "Could not access microphone.", 2800);
  }
}

async function handleOnlineMessage(msg) {
  switch (msg.type) {
    case "request-welcome": {
      if (online.role === "host") {
        online.send({
          type: "welcome",
          theme: state.theme,
          players: game.players,
          settings: game.settings,
          wins: game.wins,
          tokens: game.tokens,
          turn: game.turn,
          enabledCategories: state.enabledCategories,
        });
      }
      break;
    }
    case "welcome": {
      if (msg.theme) applyTheme(msg.theme);
      game.updateConfig({ players: msg.players, settings: msg.settings });
      game.wins = msg.wins || [0, 0];
      game.tokens = msg.tokens || game.tokens;
      game.turn = msg.turn ?? 0;
      game.phase = "roll";
      if (Array.isArray(msg.enabledCategories)) {
        state.enabledCategories = msg.enabledCategories;
      }
      state.hasActiveMatch = true;
      document.body.classList.add("guest-view");
      redrawBoard();
      syncTokens();
      updateHUD();
      setupModal.classList.add("hidden");
      showGameView(msg.activeView || "hub", { broadcast: false });
      showToast(`Joined! Pick a game with ${game.players[0].name} ♥`, 2600);
      break;
    }
    case "switch-game": {
      showGameView(msg.view || "hub", {
        broadcast: false,
        deck: msg.deck || null,
        starter: msg.starter ?? 0,
      });
      break;
    }
    case "mg-ttt-move":
    case "mg-ttt-reset": {
      tttGame.handleRemote(msg);
      break;
    }
    case "mg-c4-move":
    case "mg-c4-reset": {
      c4Game.handleRemote(msg);
      break;
    }
    case "mg-mem-flip":
    case "mg-mem-reset": {
      memGame.handleRemote(msg);
      break;
    }
    case "mg-sl-roll":
    case "mg-sl-reset": {
      slGame.handleRemote(msg);
      break;
    }
    case "mg-snake-score": {
      snakeGame.handleRemote(msg);
      break;
    }
    case "roll": {
      await handleRoll(msg.pid, { remote: true, forcedValue: msg.value });
      break;
    }
    case "move": {
      game.dice = msg.dice;
      await executeMove(msg.pid, msg.tokenIdx, { remote: true });
      break;
    }
    case "prompt": {
      state.lastPromptActor = msg.actorPid;
      state.lastPromptTrigger = msg.triggerText;
      openPromptCard(msg.actorPid, msg.triggerText, msg.card);
      break;
    }
    case "prompt-done": {
      closePromptAndContinue({ remote: true });
      break;
    }
    case "rematch": {
      winModal.classList.add("hidden");
      game.resetMatch(msg.nextStarter ?? 0);
      syncTokens();
      updateHUD();
      showToast(`Rematch! ${game.players[msg.nextStarter ?? 0].name} starts ♥`);
      break;
    }
    case "chat": {
      appendChatMessage(msg.pid, msg.text, false);
      break;
    }
    case "reaction": {
      spawnReaction(msg.emoji);
      break;
    }
    case "voice-status": {
      if (msg.active && !msg.muted) {
        appendSystemMessage(`${game.players[1 - online.myPlayerId].name} turned on mic 🎤`);
      }
      break;
    }
    default:
      break;
  }
}

function getInviteUrl(code) {
  return `${window.location.origin}${window.location.pathname}?room=${code}`;
}

async function waitForPeerLibrary(maxMs = 5000) {
  const start = Date.now();
  while (typeof window.Peer !== "function" && Date.now() - start < maxMs) {
    await sleep(150);
  }
}

async function createRoomAuto(forceNew = false) {
  if (!forceNew && online.roomCode && online.role === "host") return;
  try {
    await waitForPeerLibrary();
    const code = await online.createRoom();
    $("displayRoomCode").textContent = code;
    $("roomInfoBox").classList.remove("hidden");
  } catch (err) {
    setOnlineStatus(err.message || "Could not create room. Tap retry.", "error");
    showToast(err.message || "Could not create room.", 2600);
  }
}

async function joinRoomAuto(rawCode) {
  const code = normalizeRoomCode(rawCode);
  if (code.length < 3) {
    showToast("Enter the room code from your partner.", 2200);
    return;
  }
  try {
    await waitForPeerLibrary();
    $("roomInfoBox").classList.add("hidden");
    await online.joinRoom(code);
  } catch (err) {
    setOnlineStatus(err.message || "Could not join room. Check the code and retry.", "error");
    showToast(err.message || "Could not join room.", 2600);
  }
}

$("tabLocal").addEventListener("click", () => setPlayMode("local"));
$("tabOnline").addEventListener("click", () => {
  setPlayMode("online");
  // One-tap UX: automatically create a room as soon as you open Online tab
  const typed = normalizeRoomCode($("inputRoomCode").value);
  if (!online.connected && !typed) {
    createRoomAuto(false);
  }
});

$("btnCreateRoom").addEventListener("click", () => createRoomAuto(true));

$("btnJoinRoom").addEventListener("click", () => {
  joinRoomAuto($("inputRoomCode").value);
});

$("inputRoomCode").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    joinRoomAuto($("inputRoomCode").value);
  }
});

$("btnShareInvite").addEventListener("click", async () => {
  const code = online.roomCode;
  if (!code) return;
  const url = getInviteUrl(code);
  const shareData = {
    title: "Ludo Together",
    text: `Join my Ludo Together game! Room code: ${code}`,
    url,
  };
  if (navigator.share) {
    try {
      await navigator.share(shareData);
      return;
    } catch (err) {
      if (err?.name === "AbortError") return;
    }
  }
  // Fallback to copy link on desktop
  try {
    await navigator.clipboard.writeText(url);
    showToast("Invite link copied! Paste it in WhatsApp/Messages 📋", 2600);
  } catch {
    showToast(`Share code: ${code}`, 2600);
  }
});

$("btnCopyInvite").addEventListener("click", async () => {
  const code = online.roomCode;
  if (!code) return;
  const url = getInviteUrl(code);
  try {
    await navigator.clipboard.writeText(url);
    showToast("Invite link copied! 📋", 2200);
  } catch {
    showToast(`Share code: ${code}`, 2600);
  }
});

$("btnVoice").addEventListener("click", handleToggleVoice);
$("btnChatVoice").addEventListener("click", handleToggleVoice);
$("btnChat").addEventListener("click", () => toggleChatDrawer());
$("btnCloseChat").addEventListener("click", () => toggleChatDrawer(false));

// Ensure mobile browsers unlock remote voice playback on any tap
["pointerdown", "touchstart"].forEach((evt) => {
  document.addEventListener(evt, () => online.unlockAudioPlayback(), { passive: true });
});

document.querySelectorAll(".react-chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    const emoji = btn.dataset.emoji;
    spawnReaction(emoji);
    vibrate(14);
    if (online.isOnline()) {
      online.send({ type: "reaction", emoji });
    }
  });
});

$("chatForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("chatInput");
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  const myPid = online.myPlayerId ?? game.turn;
  appendChatMessage(myPid, text, true);
  if (online.isOnline()) {
    online.send({ type: "chat", pid: myPid, text });
  }
});

// ============================================================
// Game Hub & Mini-Games Suite (Tic-Tac-Toe, Connect 4, Memory)
// ============================================================
const miniGameStage = $("miniGameStage");
const gameHubEl = $("gameHub");
const ludoArenaEl = $("ludoArena");

const miniHooks = {
  getPlayers: () => game.players,
  canAct: (pid) => canActLocally(pid),
  isOnline: () => online.isOnline(),
  send: (payload) => {
    if (online.isOnline()) online.send(payload);
  },
  onWin: (winnerPid) => {
    game.wins[winnerPid] += 1;
    persistPrefs();
    updateHubScoreboard();
    updateHUD();
    burstParticles(75, "win");
    showToast(`${game.players[winnerPid].name} wins! 🎉`, 2400);
  },
  sound: (name, arg) => {
    if (name === "hop") sound.hop(arg || 0);
    else if (name === "diceRoll") sound.diceRoll();
    else if (name === "win") sound.win();
    else if (name === "heart") sound.heart();
    else if (name === "nope") sound.nope();
  },
  vibrate: (pat) => vibrate(pat),
  onBackToHub: () => showGameView("hub", { broadcast: true }),
};

const tttGame = new TicTacToeGame(miniGameStage, miniHooks);
const c4Game = new Connect4Game(miniGameStage, miniHooks);
const memGame = new MemoryMatchGame(miniGameStage, miniHooks);
const slGame = new SnakesLaddersGame(miniGameStage, miniHooks);
const snakeGame = new SnakeArcadeGame(miniGameStage, miniHooks);

function updateHubScoreboard() {
  $("hubAvatar0").textContent = game.players[0].avatar;
  $("hubAvatar1").textContent = game.players[1].avatar;
  $("hubName0").textContent = game.players[0].name;
  $("hubName1").textContent = game.players[1].name;
  $("hubWins0").textContent = String(game.wins[0]);
  $("hubWins1").textContent = String(game.wins[1]);
  $("hubHint").textContent = online.isOnline()
    ? "Anyone can pick — launches on both phones at once!"
    : "Tap any game to start playing together!";
}

function showGameView(view, { broadcast = true, deck = null, starter = 0 } = {}) {
  // Always stop Snake arcade timer/key listener when switching views
  snakeGame.destroy();

  state.activeView = view;
  const isHub = view === "hub";
  const isLudo = view === "ludo";

  gameHubEl.classList.toggle("hidden", !isHub);
  ludoArenaEl.classList.toggle("hidden", !isLudo);
  miniGameStage.classList.toggle("hidden", isHub || isLudo);
  $("btnHub").classList.toggle("hidden", isHub);

  updateHubScoreboard();

  if (view === "ludo") {
    redrawBoard();
    syncTokens();
    updateHUD();
  } else if (view === "tictactoe") {
    tttGame.reset({ starter, broadcast: false });
  } else if (view === "connect4") {
    c4Game.reset({ starter, broadcast: false });
  } else if (view === "memory") {
    memGame.reset({ starter, deck, broadcast: false });
  } else if (view === "snakesladders") {
    slGame.reset({ starter, broadcast: false });
  } else if (view === "snake") {
    snakeGame.reset();
  }

  if (broadcast && online.isOnline()) {
    const payload = { type: "switch-game", view, starter };
    if (view === "memory") {
      payload.deck = memGame.cards;
    }
    online.send(payload);
  }
}

$("btnHub").addEventListener("click", () => {
  showGameView("hub", { broadcast: true });
});

$("btnLudoBackHub").addEventListener("click", () => {
  showGameView("hub", { broadcast: true });
});

$("btnWinHub").addEventListener("click", () => {
  winModal.classList.add("hidden");
  showGameView("hub", { broadcast: true });
});

document.querySelectorAll(".game-tile").forEach((tile) => {
  tile.addEventListener("click", () => {
    const chosen = tile.dataset.game;
    showGameView(chosen, { broadcast: true, starter: 0 });
    const label =
      chosen === "tictactoe"
        ? "Tic-Tac-Toe"
        : chosen === "connect4"
        ? "Connect 4"
        : chosen === "memory"
        ? "Memory Match"
        : chosen === "snakesladders"
        ? "Snakes & Ladders"
        : chosen === "snake"
        ? "Snake"
        : "Ludo";
    showToast(`Starting ${label}! Have fun ♥`, 1800);
  });
});

// ============================================================
// Initial Boot
// ============================================================
applyTheme(state.theme);
updateSoundUI();
redrawBoard();
syncTokens();
updateHUD();
openSetupModal();

// Auto-join immediately when opened via ?room=XXXX invite link!
const params = new URLSearchParams(window.location.search);
const inviteRoom = normalizeRoomCode(params.get("room"));
if (inviteRoom.length >= 3) {
  setPlayMode("online");
  $("inputRoomCode").value = inviteRoom;
  setOnlineStatus(`Joining room ${inviteRoom} automatically…`, "connecting");
  joinRoomAuto(inviteRoom);
}
