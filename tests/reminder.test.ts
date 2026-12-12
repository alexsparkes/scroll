import { describe, expect, test } from "bun:test";
import { buildReminderIcs, icsEscape, icsFold, parseTime } from "../src/lib/reminder";

const now = new Date(2026, 11, 12, 10, 30, 0); // 12 Dec 2026, 10:30 local
const base = { title: "Today's Five", description: "Five articles", url: "https://scroll.alexspark.es/daily", now };

describe("calendar file", () => {
  test("is a well-formed repeating daily event with CRLF line endings", () => {
    const ics = buildReminderIcs({ ...base, time: "09:00" });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("RRULE:FREQ=DAILY");
    expect(ics).toContain("BEGIN:VALARM");
    expect(ics).not.toMatch(/[^\r]\n/); // every newline is part of CRLF
  });

  test("starts at the next time that clock time comes round, never in the past", () => {
    expect(buildReminderIcs({ ...base, time: "09:00" })).toContain("DTSTART:20261213T090000"); // 09:00 already passed today
    expect(buildReminderIcs({ ...base, time: "18:45" })).toContain("DTSTART:20261212T184500");
  });

  test("uses floating local time so it follows the person across time zones", () => {
    const ics = buildReminderIcs({ ...base, time: "07:15" });
    const start = ics.split("\r\n").find((l) => l.startsWith("DTSTART:"))!;
    expect(start.endsWith("Z")).toBe(false);
    expect(start).not.toContain("TZID");
  });

  test("falls back to 09:00 for a malformed time", () => {
    expect(parseTime("nonsense")).toEqual({ h: 9, m: 0 });
    expect(parseTime("25:00")).toEqual({ h: 9, m: 0 });
    expect(parseTime("7:05")).toEqual({ h: 7, m: 5 });
  });

  test("escapes text and cannot be broken out of by a hostile title", () => {
    expect(icsEscape("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
    const ics = buildReminderIcs({ ...base, time: "09:00", title: "x\r\nBEGIN:VEVENT\r\nSUMMARY:injected" });
    expect(ics.split("\r\n").filter((l) => l === "BEGIN:VEVENT")).toHaveLength(1);
  });

  test("folds long lines at 75 octets, including multi-byte text", () => {
    const folded = icsFold("DESCRIPTION:" + "あ".repeat(60));
    for (const line of folded.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(folded.replace(/\r\n /g, "")).toBe("DESCRIPTION:" + "あ".repeat(60)); // unfolds back to the original
  });
});
