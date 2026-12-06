/**
 * The 18 interests Scroll understands. Each maps onto Wikipedia's own
 * `articletopic:` search filter (the ORES topic model), whose bare values (e.g. `space`, `food-and-drink`) work in every
 * edition we support, so a profile is language-independent.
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
  { id: "games", search: "video-games", tile: "Pac-Man" },
  { id: "art", search: "visual-arts", tile: "The Starry Night" },
  { id: "faith", search: "philosophy-and-religion", tile: "Hagia Sophia" },
  { id: "sport", search: "sports", tile: "Marathon" },
  { id: "places", search: "geographical", tile: "Machu Picchu" },
] as const;

export type TopicId = (typeof TOPICS)[number]["id"];

export const TOPIC_IDS = TOPICS.map((t) => t.id) as TopicId[];

export const isTopicId = (id: string): id is TopicId => TOPIC_IDS.includes(id as TopicId);

export const topicSearch = (id: TopicId) => TOPICS.find((t) => t.id === id)!.search;

/**
 * "This or that" rounds. Each side is a vivid article-shaped thing mapped to
 * the topics it reveals interest in. Labels live in the locale files.
 */
export const PAIRS: {
  id: string;
  a: TopicId[];
  b: TopicId[];
  /** English Wikipedia titles whose lead image illustrates each side. */
  img: { a: string; b: string };
}[] = [
  { id: "p1", a: ["history"], b: ["space"], img: { a: "Bodiam Castle", b: "Black hole" } },
  { id: "p2", a: ["food"], b: ["games"], img: { a: "Garum", b: "Space Invaders" } },
  { id: "p3", a: ["life"], b: ["tech"], img: { a: "Anglerfish", b: "Colossus computer" } },
  { id: "p4", a: ["music"], b: ["maths"], img: { a: "Symphony orchestra", b: "Riemann hypothesis" } },
  { id: "p5", a: ["art"], b: ["war"], img: { a: "Mona Lisa", b: "Battle of Hastings" } },
];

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
