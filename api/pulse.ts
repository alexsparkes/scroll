/**
 * Anonymous Crowd Pulse API (Vercel Edge + optional Upstash Redis REST).
 *
 * Zero accounts, zero cookies, zero user IDs, zero IP logging:
 * - Tracks aggregate per-article engagement scores (save/read/dwell vs skip/less)
 *   in a 7-day rolling Redis sorted set per language (`pulse:top:<lang>`).
 * - Tracks anonymous Today's Five quiz score histograms (`pulse:daily:<lang>:<YYYY-MM-DD>`)
 *   to compute live percentiles ("Better than 78% of readers today").
 * - Gracefully returns `{ configured: false }` when UPSTASH_REDIS_REST_URL /
 *   UPSTASH_REDIS_REST_TOKEN are not set, so the app works 100% standalone.
 */
export const config = { runtime: "edge" };

const LANGS = new Set(["en", "es", "fr", "de", "pt", "it", "ja"]);
const WEIGHTS: Record<string, number> = {
  save: 3,
  read: 2,
  dwell: 1,
  skip: -0.5,
  less: -2.5,
};
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function redisCreds(): { url: string; token: string } | null {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  const url = env?.UPSTASH_REDIS_REST_URL;
  const token = env?.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? { url: url.replace(/\/$/, ""), token } : null;
}

async function pipeline(creds: { url: string; token: string }, commands: (string | number)[][]) {
  const res = await fetch(`${creds.url}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${creds.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw new Error(`Redis ${res.status}`);
  return (await res.json()) as { result: unknown }[];
}

function json(data: unknown, status = 200, cache = "no-store") {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cache,
    },
  });
}

export default async function handler(req: Request): Promise<Response> {
  const creds = redisCreds();
  if (!creds) return json({ configured: false }, 200);

  const url = new URL(req.url);

  // GET /api/pulse?op=top&lang=en&limit=10
  if (req.method === "GET") {
    const op = url.searchParams.get("op");
    const lang = url.searchParams.get("lang") ?? "en";
    if (op !== "top" || !LANGS.has(lang)) return json({ error: "bad request" }, 400);
    const limit = Math.min(20, Math.max(1, Number(url.searchParams.get("limit")) || 6));
    try {
      const [res] = await pipeline(creds, [["ZREVRANGEBYSCORE", `pulse:top:${lang}`, "+inf", "3", "LIMIT", 0, limit]]);
      const titles = Array.isArray(res?.result) ? (res.result as string[]) : [];
      return json({ configured: true, titles }, 200, "public, s-maxage=300, stale-while-revalidate=600");
    } catch {
      return json({ configured: true, titles: [] }, 200);
    }
  }

  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "invalid json" }, 400);
  }

  // POST { op: "events", events: [{ lang, title, kind }] }
  if (body.op === "events" && Array.isArray(body.events)) {
    const cmds: (string | number)[][] = [];
    const touchedLangs = new Set<string>();
    for (const raw of body.events.slice(0, 12)) {
      if (!raw || typeof raw !== "object") continue;
      const ev = raw as Record<string, unknown>;
      const lang = typeof ev.lang === "string" ? ev.lang : "";
      const title = typeof ev.title === "string" ? ev.title.trim() : "";
      const delta = typeof ev.kind === "string" ? WEIGHTS[ev.kind] : undefined;
      if (!LANGS.has(lang) || !title || title.length > 200 || delta === undefined) continue;
      cmds.push(["ZINCRBY", `pulse:top:${lang}`, delta, title]);
      touchedLangs.add(lang);
    }
    for (const lang of touchedLangs) {
      // Keep top 500 candidates per language and expire after 7 days of inactivity.
      cmds.push(["ZREMRANGEBYRANK", `pulse:top:${lang}`, 0, -501]);
      cmds.push(["EXPIRE", `pulse:top:${lang}`, 60 * 60 * 24 * 7]);
    }
    if (cmds.length > 0) {
      try {
        await pipeline(creds, cmds);
      } catch {
        /* ignore */
      }
    }
    return json({ ok: true });
  }

  // POST { op: "daily", lang, day, score, total }
  if (body.op === "daily") {
    const lang = typeof body.lang === "string" ? body.lang : "";
    const day = typeof body.day === "string" ? body.day : "";
    const total = Math.round(Number(body.total));
    const score = Math.round(Number(body.score));
    if (!LANGS.has(lang) || !DAY_RE.test(day) || total < 1 || total > 10 || score < 0 || score > total) {
      return json({ error: "bad daily payload" }, 400);
    }
    const key = `pulse:daily:${lang}:${day}`;
    try {
      const results = await pipeline(creds, [
        ["HINCRBY", key, String(score), 1],
        ["EXPIRE", key, 60 * 60 * 24 * 14],
        ["HGETALL", key],
      ]);
      const rawMap = results[2]?.result;
      const counts = new Map<number, number>();
      if (Array.isArray(rawMap)) {
        for (let i = 0; i < rawMap.length; i += 2) {
          const k = Number(rawMap[i]);
          const v = Number(rawMap[i + 1]);
          if (Number.isFinite(k) && Number.isFinite(v)) counts.set(k, v);
        }
      } else if (rawMap && typeof rawMap === "object") {
        for (const [k, v] of Object.entries(rawMap as Record<string, unknown>)) {
          const kn = Number(k);
          const vn = Number(v);
          if (Number.isFinite(kn) && Number.isFinite(vn)) counts.set(kn, vn);
        }
      }
      let players = 0;
      let atOrBelow = 0;
      for (const [s, c] of counts) {
        players += c;
        if (s <= score) atOrBelow += c;
      }
      const percentile = players > 0 ? Math.min(99, Math.max(1, Math.round((atOrBelow / players) * 100))) : 50;
      return json({ configured: true, percentile, players });
    } catch {
      return json({ configured: true }, 200);
    }
  }

  return json({ error: "unknown op" }, 400);
}
