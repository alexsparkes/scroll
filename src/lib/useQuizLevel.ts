import { useState } from "react";
import { levelFromStats } from "./quiz";
import { useStats } from "../state/stats";

/** The quiz difficulty for this visit: set once from your last week, so answered questions never change under you. */
export function useQuizLevel() {
  const stats = useStats();
  const [level] = useState(() => {
    let q = 0;
    let c = 0;
    const d = new Date();
    for (let i = 0; i < 7; i++) {
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      q += stats.days[k]?.q ?? 0;
      c += stats.days[k]?.c ?? 0;
      d.setDate(d.getDate() - 1);
    }
    return levelFromStats(q, c);
  });
  return level;
}
