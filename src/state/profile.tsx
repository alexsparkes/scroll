import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  MAX_WEIGHT,
  SIGNAL_DELTA,
  clampWeight,
  decay,
  decodeProfile,
  emptyProfile,
  encodeProfile,
  flatWeights,
  weightsFromQuiz,
  type Interest,
  type Mode,
  type PairChoice,
  type Profile,
  type SignalKind,
} from "../lib/profile";
import { isTopicId, TOPIC_IDS, type TopicId } from "../lib/topics";
import { classifyArticle } from "../lib/discovery";
import { isAllowedArticleTitle, isLang } from "../lib/wiki";
import { sendPulseSignal } from "../lib/pulse";
import { storage } from "../lib/storage";

const KEY = "scroll.profile.v1";
const CLASSIFIED_MAX = 200;

function validInterest(x: unknown): x is Interest {
  if (!x || typeof x !== "object" || Array.isArray(x)) return false;
  const o = x as Record<string, unknown>;
  return typeof o.lang === "string" && isLang(o.lang) && typeof o.title === "string" && isAllowedArticleTitle(o.title);
}

function load(): Profile {
  const raw = storage.get<unknown>(KEY, null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return emptyProfile();
  const stored = raw as Partial<Profile>;
  if (stored.v !== 1 || !stored.weights || typeof stored.weights !== "object") return emptyProfile();
  const base = emptyProfile();
  const weights = flatWeights();
  for (const id of TOPIC_IDS) {
    const v = Number((stored.weights as Record<string, unknown>)[id]);
    if (Number.isFinite(v)) weights[id] = clampWeight(v);
  }
  const mode: Mode = stored.mode === "random" || stored.mode === "focused" ? stored.mode : "balanced";
  return decay({
    ...base,
    decided: !!stored.decided,
    mode,
    weights,
    signals: typeof stored.signals === "number" && Number.isFinite(stored.signals) ? Math.max(0, stored.signals) : 0,
    picks: Array.isArray(stored.picks) ? stored.picks.filter((x): x is TopicId => typeof x === "string" && isTopicId(x)) : [],
    interests: Array.isArray(stored.interests) ? stored.interests.filter(validInterest).slice(0, 12) : [],
    following: Array.isArray(stored.following) ? stored.following.filter(validInterest).slice(0, 60) : [],
    updatedAt: typeof stored.updatedAt === "number" && Number.isFinite(stored.updatedAt) ? stored.updatedAt : Date.now(),
  });
}

export interface SignalRef {
  lang: string;
  title: string;
  topic?: string;
  thumb?: string;
  desc?: string;
}

interface ProfileContextValue {
  profile: Profile;
  /** True once the quiz was answered or skipped. */
  decided: boolean;
  completeQuiz: (picks: TopicId[], choices: PairChoice[]) => void;
  skipQuiz: () => void;
  retakeQuiz: () => void;
  setWeight: (topic: TopicId, weight: number) => void;
  setMode: (mode: Mode) => void;
  /** Learn from behaviour. Does nothing in "random only" mode. */
  signal: (ref: SignalRef, kind: SignalKind) => void;
  follow: (page: Interest) => void;
  unfollow: (lang: string, title: string) => void;
  isFollowing: (lang: string, title: string) => boolean;
  exportCode: () => string;
  importCode: (code: string) => boolean;
  reset: () => void;
  /** Always-current profile for async code that must not re-render. */
  latest: React.RefObject<Profile>;
}

const ProfileContext = createContext<ProfileContextValue | null>(null);

export function ProfileProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile>(load);
  const latest = useRef(profile);
  useEffect(() => {
    latest.current = profile;
  }, [profile]);
  const classified = useRef(new Map<string, TopicId[]>());

  const commit = useCallback((update: (p: Profile) => Profile) => {
    setProfile((prev) => {
      const next = { ...update(prev), updatedAt: Date.now() };
      storage.set(KEY, next);
      return next;
    });
  }, []);

  const completeQuiz = useCallback(
    (picks: TopicId[], choices: PairChoice[]) =>
      commit((p) => ({
        ...p,
        decided: true,
        picks,
        weights: weightsFromQuiz(picks, choices),
        mode: picks.length > 0 ? "balanced" : p.mode,
      })),
    [commit]
  );

  const skipQuiz = useCallback(() => commit((p) => ({ ...p, decided: true })), [commit]);
  const retakeQuiz = useCallback(() => commit((p) => ({ ...p, decided: false })), [commit]);

  const setWeight = useCallback(
    (topic: TopicId, weight: number) =>
      commit((p) => ({ ...p, weights: { ...p.weights, [topic]: clampWeight(weight) } })),
    [commit]
  );

  const setMode = useCallback((mode: Mode) => commit((p) => ({ ...p, mode })), [commit]);

  const apply = useCallback(
    (topics: TopicId[], kind: SignalKind, ref?: SignalRef) =>
      commit((p) => {
        const weights = { ...p.weights };
        if (topics.length > 0) {
          const share = SIGNAL_DELTA[kind] / topics.length;
          for (const id of topics) {
            // Keep explicitly muted topics at 0 unless user positively saves/reads them.
            if (weights[id] === 0 && share < 0) continue;
            weights[id] = clampWeight(Math.min(MAX_WEIGHT, weights[id] + share));
          }
        }
        const existing = ref
          ? p.interests.find((i) => i.lang === ref.lang && i.title === ref.title)
          : undefined;
        const interests =
          ref && (kind === "save" || kind === "read")
            ? [
                {
                  lang: ref.lang,
                  title: ref.title,
                  thumb: ref.thumb ?? existing?.thumb,
                  desc: ref.desc ?? existing?.desc,
                },
                ...p.interests.filter((i) => !(i.lang === ref.lang && i.title === ref.title)),
              ].slice(0, 12)
            : p.interests;
        return { ...p, weights, interests, signals: p.signals + (topics.length > 0 ? 1 : 0) };
      }),
    [commit]
  );

  const signal = useCallback(
    (ref: SignalRef, kind: SignalKind) => {
      if (isLang(ref.lang)) sendPulseSignal(ref.lang, ref.title, kind);
      const p = latest.current;
      if (!p.decided || p.mode === "random") return;
      if (ref.topic && isTopicId(ref.topic)) {
        apply([ref.topic], kind, ref);
        return;
      }
      // Dwell/skip on topic-less articles teach nothing locally; save/read/less ask the topic model.
      if (kind === "dwell" || kind === "skip") return;
      const key = `${ref.lang}:${ref.title}`;
      const known = classified.current.get(key);
      if (known) {
        apply(known, kind, ref);
        return;
      }
      if (kind === "save" || kind === "read") apply([], kind, ref); // remember the seed right away
      void classifyArticle(ref.lang, ref.title).then((topics) => {
        classified.current.set(key, topics);
        if (classified.current.size > CLASSIFIED_MAX) {
          classified.current.delete(classified.current.keys().next().value!);
        }
        if (topics.length > 0) apply(topics, kind);
      });
    },
    [apply]
  );

  const follow = useCallback(
    (page: Interest) =>
      commit((p) => ({
        ...p,
        following: [
          page,
          ...p.following.filter((f) => !(f.lang === page.lang && f.title === page.title)),
        ].slice(0, 60),
      })),
    [commit]
  );

  const unfollow = useCallback(
    (lang: string, title: string) =>
      commit((p) => ({ ...p, following: p.following.filter((f) => !(f.lang === lang && f.title === title)) })),
    [commit]
  );

  const isFollowing = useCallback(
    (lang: string, title: string) => profile.following.some((f) => f.lang === lang && f.title === title),
    [profile.following]
  );

  const exportCode = useCallback(() => encodeProfile(latest.current), []);

  const importCode = useCallback(
    (code: string) => {
      const parsed = decodeProfile(code);
      if (!parsed) return false;
      commit((p) => ({ ...p, ...parsed, decided: true, weights: parsed.weights ?? p.weights }));
      return true;
    },
    [commit]
  );

  const reset = useCallback(() => {
    storage.remove(KEY);
    setProfile(emptyProfile());
  }, []);

  const value = useMemo<ProfileContextValue>(
    () => ({
      profile,
      decided: profile.decided,
      completeQuiz,
      skipQuiz,
      retakeQuiz,
      setWeight,
      setMode,
      signal,
      follow,
      unfollow,
      isFollowing,
      exportCode,
      importCode,
      reset,
      latest,
    }),
    [
      profile,
      completeQuiz,
      skipQuiz,
      retakeQuiz,
      setWeight,
      setMode,
      signal,
      follow,
      unfollow,
      isFollowing,
      exportCode,
      importCode,
      reset,
    ]
  );

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useProfile() {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error("useProfile must be used within ProfileProvider");
  return ctx;
}
