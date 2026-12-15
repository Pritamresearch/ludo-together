// Curated Prompt Deck (Sweet, Playful, Deep + Custom localStorage deck)

const STORAGE_KEY = "ludo_for_two_custom_prompts_v1";

export const DEFAULT_PROMPTS = {
  sweet: [
    "Give your partner a genuine 10-second hug before rolling again.",
    "Name one tiny habit of your partner's that always makes you smile.",
    "Whisper your favorite memory from the last month.",
    "Hold hands until the end of your partner's next turn.",
    "Give your partner a forehead kiss or a slow cheek kiss.",
    "Say three words that describe how you feel when you're together.",
    "Give your partner a 15-second shoulder or hand massage.",
    "Tell your partner something they handled really well recently.",
    "Pick one song that reminds you of your partner.",
    "Trade a sweet compliment you've never said out loud before.",
    "Slow-dance together for 20 seconds (imaginary music totally counts!).",
    "Share the moment you first realized you really liked them.",
  ],
  playful: [
    "Do your best dramatic impression of your partner celebrating a win.",
    "Staring contest for 15 seconds — whoever laughs first owes a snack!",
    "Pick a silly nickname for your partner to use for the rest of the game.",
    "Let your partner choose the background song right now.",
    "Talk in a posh accent for your next two turns.",
    "High-five, fist-bump, and invent a secret handshake right now.",
    "Let your partner ask you any playful 'Would You Rather' question.",
    "Give your partner a theatrical compliment like you're in a rom-com.",
    "Let your partner choose your victory dance if you win this round.",
    "Tell a cheesy pickup line while keeping a completely straight face.",
    "Swap seats or switch pillows — lucky chair test!",
    "Make a heart together with your hands and take a mental snapshot.",
  ],
  deep: [
    "What is a dream trip or weekend getaway you'd love us to plan next?",
    "When do you feel most loved and supported by me?",
    "What's one small ritual you'd love us to do together every week?",
    "What's a memory of us that you never want to forget?",
    "What's something new you'd love to try together this year?",
    "What part of your day gets better just because you know you'll see me?",
    "What's one thing you're grateful for about us right now?",
    "If we could freeze one ordinary afternoon together forever, which one?",
    "What's a goal of yours that you'd love me to cheer you on for?",
    "Describe our relationship in the title of a cozy movie.",
  ],
};

export const WINNER_REWARDS = [
  "Winner picks the next movie AND gets full control of the snacks.",
  "Winner gets a cozy 5-minute back or foot rub — no skipping!",
  "Winner chooses tomorrow's breakfast, coffee order, or dessert.",
  "Winner picks the music playlist for the rest of the evening.",
  "Winner gets a planned mini-date surprise chosen by the runner-up.",
  "Winner claims the best spot on the couch tonight!",
];

export const CATEGORY_LABELS = {
  sweet: "🥰 Sweet",
  playful: "😄 Playful",
  deep: "🌙 Deep",
  custom: "✨ Custom",
};

export function loadCustomPrompts() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string" && x.trim()) : [];
  } catch {
    return [];
  }
}

export function saveCustomPrompts(list) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

export class PromptDeck {
  constructor() {
    this.custom = loadCustomPrompts();
    this.recent = new Set();
  }

  getList(category) {
    if (category === "custom") return this.custom;
    return DEFAULT_PROMPTS[category] || [];
  }

  addCustom(text) {
    const clean = text.trim();
    if (!clean) return false;
    this.custom.unshift(clean);
    saveCustomPrompts(this.custom);
    return true;
  }

  removeCustom(index) {
    if (index < 0 || index >= this.custom.length) return;
    this.custom.splice(index, 1);
    saveCustomPrompts(this.custom);
  }

  draw(enabledCategories = ["sweet", "playful", "deep", "custom"]) {
    const pool = [];
    for (const cat of enabledCategories) {
      const items = this.getList(cat);
      items.forEach((text) => pool.push({ category: cat, text }));
    }
    if (pool.length === 0) {
      // Fallback to sweet if custom-only is empty
      DEFAULT_PROMPTS.sweet.forEach((text) => pool.push({ category: "sweet", text }));
    }

    const fresh = pool.filter((item) => !this.recent.has(item.text));
    const source = fresh.length > 0 ? fresh : pool;
    if (fresh.length === 0) {
      this.recent.clear();
    }

    const picked = source[Math.floor(Math.random() * source.length)];
    this.recent.add(picked.text);
    if (this.recent.size > Math.min(20, pool.length - 1)) {
      const first = this.recent.values().next().value;
      this.recent.delete(first);
    }
    return picked;
  }

  drawReward() {
    return WINNER_REWARDS[Math.floor(Math.random() * WINNER_REWARDS.length)];
  }
}
