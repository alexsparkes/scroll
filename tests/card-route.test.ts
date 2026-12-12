import { afterEach, describe, expect, test } from "bun:test";
import worker, { type Env } from "../worker/index";

// The renderer itself (satori + resvg-wasm) needs workerd, so these cover what runs before and around it:
// input validation, the fetch discipline, the failure fallback, and the og: tags that point at the card.

const ctx = { waitUntil: () => {} };
const assets = { fetch: async () => new Response("asset") };
// Cards are opt-in (SHARE_CARDS=1) because they need the Workers Paid plan; most tests run with them on.
const env = { ASSETS: assets, SHARE_CARDS: "1" } as unknown as Env;
const envOff = { ASSETS: assets } as unknown as Env;
const call = (path: string, init?: RequestInit) => worker.fetch(new Request(`https://scroll.alexspark.es${path}`, init), env, ctx);
const callOff = (path: string) => worker.fetch(new Request(`https://scroll.alexspark.es${path}`), envOff, ctx);

const realFetch = globalThis.fetch;
let fetched: string[] = [];
function stubFetch(handler: (url: string) => Response) {
  fetched = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    fetched.push(url);
    return handler(url);
  }) as typeof fetch;
}
afterEach(() => {
  globalThis.fetch = realFetch;
});

const summary = (over: Record<string, unknown> = {}) =>
  new Response(
    JSON.stringify({
      title: "Tokyo",
      description: "Capital of Japan",
      extract: "Tokyo is the capital of Japan.",
      namespace: { id: 0 },
      ...over,
    }),
    { status: 200 },
  );

describe("/api/card input validation", () => {
  const bad = [
    "",
    "?read=",
    "?read=Tokyo", // no language
    "?read=zz:Tokyo", // unsupported language
    "?read=en:File:Tokyo.jpg", // not an article
    "?read=en:Special:Random",
    "?read=en:A%7CB", // `|` is a list separator
    "?read=en:A%23B", // `#`
    "?read=en:..",
    `?read=en:${"a".repeat(256)}`,
    "?a=en:Tokyo", // `a=` is accepted by the page route, not by the card
  ];

  for (const q of bad) {
    test(`rejects ${JSON.stringify(q.slice(0, 40))} with 400 and fetches nothing`, async () => {
      stubFetch(() => {
        throw new Error("must not be fetched");
      });
      const res = await call(`/api/card${q}`);
      expect(res.status).toBe(400);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(fetched).toEqual([]);
    });
  }

  test("only GET and HEAD", async () => {
    const res = await call("/api/card?read=en:Tokyo", { method: "POST" });
    expect(res.status).toBe(405);
  });
});

describe("/api/card failure fallback", () => {
  test("an unknown article redirects to the static card and is never cached", async () => {
    stubFetch(() => new Response("{}", { status: 404 }));
    const res = await call("/api/card?read=en:Not_a_page");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://scroll.alexspark.es/scroll-og.png");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(fetched).toHaveLength(1);
    expect(fetched[0]).toContain("https://en.wikipedia.org/api/rest_v1/page/summary/Not_a_page");
  });

  test("junk params are never sent upstream", async () => {
    stubFetch(() => new Response("{}", { status: 404 }));
    await call("/api/card?read=en:Tokyo&url=https://evil.example/x.png&src=http://127.0.0.1/");
    expect(fetched.every((u) => u.startsWith("https://en.wikipedia.org/"))).toBe(true);
  });
});

describe("article share previews point at the generated card", () => {
  test("og:image is the card URL, large format, with descriptive alt", async () => {
    stubFetch(() =>
      summary({
        thumbnail: {
          source: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/T.jpg/330px-T.jpg",
          width: 330,
          height: 440,
        },
      }),
    );
    const res = await call("/api/og?read=en:Alan%20Turing&junk=1");
    const html = await res.text();
    expect(html).toContain('<meta property="og:image" content="https://scroll.alexspark.es/api/card?read=en:Alan_Turing" />');
    expect(html).toContain('<meta name="twitter:image" content="https://scroll.alexspark.es/api/card?read=en:Alan_Turing" />');
    expect(html).toContain('<meta property="og:image:width" content="1200" />');
    expect(html).toContain('<meta property="og:image:height" content="630" />');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image" />');
    expect(html).toContain('<meta property="og:image:alt" content="Tokyo — Capital of Japan · Scroll" />');
    // the raw Wikipedia photo is no longer the preview
    expect(html).not.toContain("upload.wikimedia.org");
  });

  test("non-ASCII titles are percent-encoded once", async () => {
    stubFetch(() => summary({ title: "東京" }));
    const html = await (await call("/api/og?read=ja:%E6%9D%B1%E4%BA%AC")).text();
    expect(html).toContain("/api/card?read=ja:%E6%9D%B1%E4%BA%AC");
  });

  test("the default card and non-article routes are unchanged", async () => {
    stubFetch(() => {
      throw new Error("no upstream expected");
    });
    const html = await (await call("/api/og")).text();
    expect(html).toContain('content="https://scroll.alexspark.es/scroll-og.png"');
    expect(html).not.toContain("/api/card");
  });
});

describe("cards switched off (the default)", () => {
  test("/api/card redirects to the static card without fetching or rendering anything", async () => {
    stubFetch(() => {
      throw new Error("must not be fetched");
    });
    const res = await callOff("/api/card?read=en:Tokyo");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://scroll.alexspark.es/scroll-og.png");
    expect(fetched).toEqual([]);
  });

  test("og:image is the Wikipedia photo, not the card, and the type is still article", async () => {
    stubFetch(() =>
      summary({ thumbnail: { source: "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/T.jpg/330px-T.jpg", width: 330, height: 220 } }),
    );
    const html = await (await callOff("/api/og?read=en:Tokyo")).text();
    expect(html).not.toContain("/api/card");
    expect(html).toContain('og:type" content="article"');
    expect(html).toContain("T.jpg");
  });
});
