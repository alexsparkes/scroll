import { beforeEach, describe, expect, test } from "bun:test";
import { installStorage } from "./stub-storage";

const { local, session } = installStorage();
const { parseBackup, applyBackup, createBackup, BACKUP_KEYS } = await import("../src/lib/backup");

const file = (data: Record<string, string>, extra: object = {}) =>
  JSON.stringify({ app: "scroll", version: 1, exportedAt: "2026-12-12T00:00:00Z", data, ...extra });

describe("parseBackup: what it refuses", () => {
  test.each([
    ["not JSON", "nope"],
    ["a JSON array", "[]"],
    ["another app", file({ "scroll.theme": "dark" }, { app: "other" })],
    ["a newer version", file({ "scroll.theme": "dark" }, { version: 2 })],
    ["no data", JSON.stringify({ app: "scroll", version: 1 })],
    ["empty data", file({})],
    ["only unknown keys", file({ "evil.key": "1", "scroll.other": "2" })],
    ["saved that is not an array", file({ "scroll.saved.v2": "{}" })],
    ["saved that is not JSON", file({ "scroll.saved.v2": "{oops" })],
    ["stats that is an array", file({ "scroll.stats.v1": "[]" })],
    ["goal as a string", file({ "scroll.goal.v1": '"5"' })],
    ["theme with markup", file({ "scroll.theme": "<script>" })],
    ["a lang with junk", file({ "scroll.lang": "en; drop" })],
    ["an oversized file", "x".repeat(9 * 1024 * 1024)],
  ])("%s", (_name, text) => {
    expect(parseBackup(text).ok).toBe(false);
  });
});

describe("parseBackup: what it accepts and how it cleans", () => {
  test("keeps only known keys and counts what it holds", () => {
    const r = parseBackup(
      file({
        "scroll.saved.v2": JSON.stringify([{ title: "a", lang: "en", extract: "x" }, { title: "b", lang: "en", extract: "y" }]),
        "scroll.stats.v1": "{}",
        "scroll.theme": "dark",
        "evil.key": "1",
      })
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.backup.data).sort()).toEqual(["scroll.saved.v2", "scroll.stats.v1", "scroll.theme"]);
    expect(r.summary).toMatchObject({ saved: 2, hasStreak: true, hasProfile: false });
  });

  test("drops malformed saved items instead of trusting them", () => {
    const bad = [
      { title: "no extract", lang: "en" },
      { title: "bad image", lang: "en", extract: "e", image: { src: 1 } },
      { title: "bad lang", lang: "zz", extract: "e" },
      { title: "good", lang: "en", extract: "fine", image: { src: "https://upload.wikimedia.org/a.jpg", width: 10, height: 20 } },
      "junk",
      null,
      { title: 123 },
    ];
    const r = parseBackup(file({ "scroll.saved.v2": JSON.stringify(bad) }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const items = JSON.parse(r.backup.data["scroll.saved.v2"]) as Record<string, unknown>[];
    expect(items.map((i) => i.title)).toEqual(["no extract", "bad image", "good"]);
    expect(items.every((i) => typeof i.extract === "string")).toBe(true);
    expect(items.find((i) => i.title === "bad image")?.image).toBeUndefined();
    expect(items.find((i) => i.title === "good")?.image).toBeDefined();
  });

  test("caps saved articles at 1000 and collections at 100", () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({ title: `t${i}`, lang: "en", extract: "e" }));
    const lists = Array.from({ length: 500 }, (_, i) => `L${i}`);
    const r = parseBackup(file({ "scroll.saved.v2": JSON.stringify(many), "scroll.lists.v1": JSON.stringify(lists) }));
    expect(r.ok && r.summary.saved).toBe(1000);
    expect(r.ok && r.summary.collections).toBe(100);
  });
});

describe("applyBackup", () => {
  beforeEach(() => {
    local.clear();
    session.clear();
    local.failOn = null;
  });

  test("replaces known keys, removes ones the backup lacks, leaves other keys alone", () => {
    local.setItem("scroll.profile.v1", '{"decided":true}');
    local.setItem("scroll.saved.v2", '[{"title":"old"}]');
    local.setItem("unrelated", "keep");
    const r = parseBackup(file({ "scroll.saved.v2": JSON.stringify([{ title: "new", lang: "en", extract: "e" }]) }));
    expect(r.ok && applyBackup(r.backup)).toBe(true);
    expect(JSON.parse(local.getItem("scroll.saved.v2")!)[0].title).toBe("new");
    expect(local.getItem("scroll.profile.v1")).toBeNull();
    expect(local.getItem("unrelated")).toBe("keep");
  });

  test("tells other tabs and this one that a restore happened", () => {
    const r = parseBackup(file({ "scroll.theme": "dark" }));
    expect(r.ok && applyBackup(r.backup)).toBe(true);
    expect(local.getItem("scroll.restoredAt")).not.toBeNull();
    expect(session.getItem("scroll.restored")).toBe("1");
  });

  test("rolls everything back when a write fails midway", () => {
    local.setItem("scroll.saved.v2", '[{"title":"mine","lang":"en","extract":"e"}]');
    local.setItem("scroll.stats.v1", '{"days":{"2026-12-01":{"r":9}}}');
    const r = parseBackup(
      file({
        "scroll.saved.v2": JSON.stringify([{ title: "backup", lang: "en", extract: "e" }]),
        "scroll.stats.v1": '{"days":{}}',
      })
    );
    local.failOn = "scroll.stats.v1";
    expect(r.ok && applyBackup(r.backup)).toBe(false);
    local.failOn = null;
    expect(JSON.parse(local.getItem("scroll.saved.v2")!)[0].title).toBe("mine");
    expect(local.getItem("scroll.stats.v1")).toContain("2026-12-01");
    expect(session.getItem("scroll.restored")).toBeNull();
  });
});

describe("export then import round-trips", () => {
  test("what you export is what you get back, and it only ever holds allowlisted keys", () => {
    local.clear();
    local.setItem("scroll.saved.v2", JSON.stringify([{ title: "A", lang: "en", extract: "e", savedAt: 5, read: true }]));
    local.setItem("scroll.stats.v1", '{"days":{"2026-12-01":{"r":3,"s":0,"q":0,"c":0}},"daily":{},"dailyScores":{}}');
    local.setItem("scroll.theme", "light");
    local.setItem("unrelated", "never exported");

    const backup = createBackup();
    expect(Object.keys(backup.data).every((k) => (BACKUP_KEYS as readonly string[]).includes(k))).toBe(true);
    expect(backup.data.unrelated).toBeUndefined();

    const parsed = parseBackup(JSON.stringify(backup));
    expect(parsed.ok).toBe(true);
    local.clear();
    expect(parsed.ok && applyBackup(parsed.backup)).toBe(true);
    expect(JSON.parse(local.getItem("scroll.saved.v2")!)[0]).toMatchObject({ title: "A", read: true, savedAt: 5 });
    expect(local.getItem("scroll.theme")).toBe("light");
  });
});
