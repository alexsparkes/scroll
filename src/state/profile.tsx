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
  type Mode,
  type Interest,
  type Profile,
  type SignalKind,
} from "../lib/profile";
import { isTopicId, type TopicId } from "../lib/topics";
import { classifyArticle } from "../lib/discovery";
import { storage } from "../lib/storage";

const KEY = "scroll.profile.v1";

function load(): Profile {
  const stored = storage.get<Profile | null>(KEY, null);
  if (!stored || stored.v !== 1 || !stored.weights) return emptyProfile();
  const base = emptyProfile();
  return decay({
    ...base,
    ...stored,
    weights: { ...flatWeights(), ...stored.weights },
    picks: (stored.picks ?? []).filter(isTopicId),
    interests: Array.isArray(stored.interests) ? stored.interests.slice(0, 12) : [],
    following: Array.isArray(stored.following) ? stored.following.slice(0, 60) : [],
  });
}

export interface SignalRef {
  lang: string;
  title: string;
  topic?: string;
}

interface ProfileContextValue {
  profile: Profile;
  /** True once the quiz was answered or skipped. */
  decided: boolean;
  completeQuiz: (picks: TopicId[], chosen: TopicId[][]) => void;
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
    (picks: TopicId[], chosen: TopicId[][]) =>
      commit((p) => ({
        ...p,
        decided: true,
        picks,
        weights: weightsFromQuiz(picks, chosen),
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
          for (const id of topics) weights[id] = clampWeight(Math.min(MAX_WEIGHT, weights[id] + share));
        }
        const interests =
          ref && (kind === "save" || kind === "read")
            ? [
                { lang: ref.lang, title: ref.title },
                ...p.interests.filter((i) => !(i.lang === ref.lang && i.title === ref.title)),
              ].slice(0, 12)
            : p.interests;
        return { ...p, weights, interests, signals: p.signals + (topics.length > 0 ? 1 : 0) };
      }),
    [commit]
  );

  const signal = useCallback(
    (ref: SignalRef, kind: SignalKind) => {
      const p = latest.current;
      if (!p.decided || p.mode === "random") return;
      if (ref.topic && isTopicId(ref.topic)) {
        apply([ref.topic], kind, ref);
        return;
      }
      // Dwell/skip on topic-less articles teach nothing; saves and reads ask the topic model.
      if (kind === "dwell" || kind === "skip") return;
      const key = `${ref.lang}:${ref.title}`;
      const known = classified.current.get(key);
      if (known) {
        apply(known, kind, ref);
        return;
      }
      apply([], kind, ref); // remember the seed right away
      void classifyArticle(ref.lang, ref.title).then((topics) => {
        classified.current.set(key, topics);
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
    [profile, completeQuiz, skipQuiz, retakeQuiz, setWeight, setMode, signal, follow, unfollow, isFollowing, exportCode, importCode, reset]
  );

  return <ProfileContext.Provider value={value}>{children}</ProfileContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useProfile() {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error("useProfile must be used within ProfileProvider");
  return ctx;
}
