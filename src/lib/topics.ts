/**
 * The 18 interests Scroll understands. Each maps onto Wikipedia's own
 * `articletopic:` search filter (the ORES topic model), whose bare values
 * (e.g. `space`, `food-and-drink`) work in every edition we support, so a
 * profile is language-independent.
 */

export const TOPICS = [
  { id: "space", search: "space", tile: "Pillars of Creation" },
  { id: "matter", search: "physics|chemistry", tile: "Periodic table" },
  { id: "life", search: "biology|earth-and-environment", tile: "Octopus" },
  { id: "maths", search: "mathematics", tile: "Mandelbrot set" },
  { id: "medicine", search: "medicine-and-health", tile: "Human brain" },
  { id: "tech", search: "technology|computing|engineering", tile: "Antikythera mechanism" },
  { id: "history", search: "history", tile: "Rosetta Stone" },
  { id: "war", search: "military-and-warfare", tile: "Bayeux Tapestry" },
  { id: "politics", search: "politics-and-government|business-and-economics|society", tile: "Palace of Westminster" },
  { id: "food", search: "food-and-drink", tile: "Sushi" },
  { id: "words", search: "literature|linguistics", tile: "Gutenberg Bible" },
  { id: "music", search: "music", tile: "Violin" },
  { id: "screen", search: "films|television", tile: "Metropolis (1927 film)" },
  { id: "games", search: "video-games", tile: "Tetris" },
  { id: "art", search: "visual-arts", tile: "The Starry Night" },
  { id: "faith", search: "philosophy-and-religion", tile: "Hagia Sophia" },
  { id: "sport", search: "sports", tile: "Marathon" },
  { id: "places", search: "geographical", tile: "Machu Picchu" },
] as const;

export type TopicId = (typeof TOPICS)[number]["id"];

export const TOPIC_IDS = TOPICS.map((t) => t.id) as TopicId[];

export const isTopicId = (id: string): id is TopicId => TOPIC_IDS.includes(id as TopicId);

export const topicSearch = (id: TopicId) => TOPICS.find((t) => t.id === id)!.search;

export interface Exemplar {
  /** Locale key suffix under `exemplars.<topic>.<key>`. */
  key: "a" | "b";
  /** English Wikipedia title whose lead image illustrates this prompt. */
  img: string;
}

/**
 * Two vivid, concrete exemplars for every single one of the 18 topics so
 * "This or that" is adaptive to Step 1 picks, covers all 18 topics equally,
 * and feels fresh every time you take or retake the quiz.
 */
export const EXEMPLARS: Record<TopicId, readonly [Exemplar, Exemplar]> = {
  space: [
    { key: "a", img: "Black hole" },
    { key: "b", img: "Voyager 1" },
  ],
  matter: [
    { key: "a", img: "Aurora" },
    { key: "b", img: "Superconductivity" },
  ],
  life: [
    { key: "a", img: "Anglerfish" },
    { key: "b", img: "Redwood National and State Parks" },
  ],
  maths: [
    { key: "a", img: "Riemann hypothesis" },
    { key: "b", img: "Origami" },
  ],
  medicine: [
    { key: "a", img: "Penicillin" },
    { key: "b", img: "Circadian rhythm" },
  ],
  tech: [
    { key: "a", img: "Colossus computer" },
    { key: "b", img: "James Webb Space Telescope" },
  ],
  history: [
    { key: "a", img: "Bodiam Castle" },
    { key: "b", img: "Library of Alexandria" },
  ],
  war: [
    { key: "a", img: "Battle of Hastings" },
    { key: "b", img: "Enigma machine" },
  ],
  politics: [
    { key: "a", img: "Silk Road" },
    { key: "b", img: "Magna Carta" },
  ],
  food: [
    { key: "a", img: "Garum" },
    { key: "b", img: "Sourdough" },
  ],
  words: [
    { key: "a", img: "Linear B" },
    { key: "b", img: "Voynich manuscript" },
  ],
  music: [
    { key: "a", img: "Symphony orchestra" },
    { key: "b", img: "Theremin" },
  ],
  screen: [
    { key: "a", img: "Zoetrope" },
    { key: "b", img: "2001: A Space Odyssey" },
  ],
  games: [
    { key: "a", img: "Arcade cabinet" },
    { key: "b", img: "Go (game)" },
  ],
  art: [
    { key: "a", img: "Mona Lisa" },
    { key: "b", img: "The Great Wave off Kanagawa" },
  ],
  faith: [
    { key: "a", img: "Stoicism" },
    { key: "b", img: "Stonehenge" },
  ],
  sport: [
    { key: "a", img: "Mount Everest" },
    { key: "b", img: "Olympic Games" },
  ],
  places: [
    { key: "a", img: "Kowloon Walled City" },
    { key: "b", img: "Svalbard Global Seed Vault" },
  ],
};

export interface AdaptivePairSide {
  topic: TopicId;
  exemplar: Exemplar;
}

export interface AdaptivePair {
  id: string;
  kind: "rank" | "wildcard";
  a: AdaptivePairSide;
  b: AdaptivePairSide;
}

function pickRandom<T>(list: readonly T[], rng: () => number): T {
  return list[Math.floor(rng() * list.length)];
}

function shuffleWith<T>(items: readonly T[], rng: () => number): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Build 4 adaptive, randomized "This or that?" rounds relative to Step 1 picks:
 * - Rounds 1–2 (and 4 when ≥4 picks): pit picked topics against each other so
 *   Scroll learns your primary vs. secondary tastes.
 * - Round 3: pit one of your picks against a vivid random unpicked wildcard
 *   (never forcing an unwanted-vs-unwanted choice).
 * Left/right order and concrete exemplars are randomized every session.
 */
export function buildAdaptivePairs(picks: readonly TopicId[], rng = Math.random): AdaptivePair[] {
  const validPicks = shuffleWith(picks.filter(isTopicId), rng);
  const unpicked = shuffleWith(
    TOPIC_IDS.filter((id) => !validPicks.includes(id)),
    rng
  );

  const usedExemplar = new Map<TopicId, Set<"a" | "b">>();
  const makeSide = (topic: TopicId): AdaptivePairSide => {
    const seen = usedExemplar.get(topic) ?? new Set<"a" | "b">();
    const choices = EXEMPLARS[topic].filter((ex) => !seen.has(ex.key));
    const exemplar = pickRandom(choices.length ? choices : EXEMPLARS[topic], rng);
    seen.add(exemplar.key);
    usedExemplar.set(topic, seen);
    return { topic, exemplar };
  };

  const makePair = (idx: number, kind: "rank" | "wildcard", t1: TopicId, t2: TopicId): AdaptivePair => {
    const flip = rng() < 0.5;
    const s1 = makeSide(t1);
    const s2 = makeSide(t2);
    return {
      id: `ap-${idx}-${t1}-${t2}`,
      kind,
      a: flip ? s2 : s1,
      b: flip ? s1 : s2,
    };
  };

  const pairs: AdaptivePair[] = [];

  if (validPicks.length >= 2) {
    // Round 1: pick[0] vs pick[1]
    pairs.push(makePair(1, "rank", validPicks[0], validPicks[1]));
    // Round 2: pick[2] vs pick[3] (or pick[2] vs pick[0] when 3 picks)
    if (validPicks.length >= 4) {
      pairs.push(makePair(2, "rank", validPicks[2], validPicks[3]));
    } else if (validPicks.length === 3) {
      pairs.push(makePair(2, "rank", validPicks[2], validPicks[0]));
    }
    // Round 3: wildcard discovery (one pick vs one random unpicked topic)
    if (unpicked.length > 0) {
      const anchor = validPicks[Math.min(validPicks.length - 1, 2)];
      pairs.push(makePair(3, "wildcard", anchor, unpicked[0]));
    }
    // Round 4: extra ranking round (or second wildcard if only 3 picks)
    if (validPicks.length >= 5) {
      pairs.push(makePair(4, "rank", validPicks[4], validPicks[0]));
    } else if (validPicks.length === 4) {
      pairs.push(makePair(4, "rank", validPicks[1], validPicks[2]));
    } else if (unpicked.length > 1) {
      pairs.push(makePair(4, "wildcard", validPicks[1], unpicked[1]));
    }
  } else {
    // Fallback if someone enters with <2 picks: 4 randomized cross-topic pairs.
    const pool = shuffleWith(TOPIC_IDS, rng);
    for (let i = 0; i < 4 && i * 2 + 1 < pool.length; i++) {
      pairs.push(makePair(i + 1, "wildcard", pool[i * 2], pool[i * 2 + 1]));
    }
  }

  return pairs;
}

/** Map the topic model's labels (Lift Wing / ORES) onto our 18 interests. */
const LABEL_RULES: [RegExp, TopicId][] = [
  [/stem\.space/, "space"],
  [/stem\.(physics|chemistry)/, "matter"],
  [/stem\.(biology|earth)/, "life"],
  [/stem\.mathematics/, "maths"],
  [/stem\.medicine/, "medicine"],
  [/stem\.(technology|computing|engineering)/, "tech"],
  [/military/, "war"],
  [/history_and_society\.history/, "history"],
  [/history_and_society\.(politics|business|society|education)/, "politics"],
  [/culture\.food/, "food"],
  [/culture\.(literature|linguistics)/, "words"],
  [/culture\.media\.music/, "music"],
  [/culture\.media\.(film|television)/, "screen"],
  [/culture\.media\.video_games/, "games"],
  [/culture\.visual_arts/, "art"],
  [/culture\.philosophy/, "faith"],
  [/culture\.sports/, "sport"],
  [/^geography\./, "places"],
];

export function topicFromLabel(label: string): TopicId | null {
  const norm = label.toLowerCase().replace(/[\s-]+/g, "_");
  return LABEL_RULES.find(([re]) => re.test(norm))?.[1] ?? null;
}
