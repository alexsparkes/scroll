/**
 * A daily reminder as a calendar file. No server, no account and no notification permission: the
 * person's own calendar app does the reminding, on every platform (including iOS, where web push
 * only works for installed apps). Nothing about it is sent to us.
 */

const CRLF = "\r\n";

/** RFC 5545 TEXT escaping: backslash, semicolon, comma and newlines. */
export function icsEscape(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Lines must not exceed 75 octets; longer ones continue on the next line after a single space. */
export function icsFold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const size = enc.encode(ch).length;
    // The first line may hold 75 octets; continuation lines 74 (they start with a space).
    const limit = parts.length === 0 ? 75 : 74;
    if (bytes + size > limit) {
      parts.push(current);
      current = "";
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  parts.push(current);
  return parts.join(CRLF + " ");
}

const pad = (n: number) => String(n).padStart(2, "0");

export interface ReminderOptions {
  /** "HH:MM", 24-hour, in the person's local time. */
  time: string;
  title: string;
  description: string;
  url: string;
  /** The first occurrence; defaults to now. Tests pass a fixed date. */
  now?: Date;
}

/** Parse "HH:MM"; falls back to 09:00 for anything malformed. */
export function parseTime(time: string): { h: number; m: number } {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  const h = match ? Number(match[1]) : NaN;
  const m = match ? Number(match[2]) : NaN;
  return h >= 0 && h <= 23 && m >= 0 && m <= 59 ? { h, m } : { h: 9, m: 0 };
}

export function buildReminderIcs(opts: ReminderOptions): string {
  const { h, m } = parseTime(opts.time);
  const now = opts.now ?? new Date();
  // The first reminder is the next time that clock time comes round, so it never starts in the past.
  const start = new Date(now);
  start.setHours(h, m, 0, 0);
  if (start.getTime() <= now.getTime()) start.setDate(start.getDate() + 1);

  // Floating local time (no TZID/Z): it stays at this clock time wherever the person travels.
  const local = (d: Date) =>
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  const stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Scroll//Daily reminder//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    "UID:daily-reminder@scroll.alexspark.es",
    `DTSTAMP:${stamp}`,
    `DTSTART:${local(start)}`,
    "DURATION:PT10M",
    "RRULE:FREQ=DAILY",
    `SUMMARY:${icsEscape(opts.title)}`,
    `DESCRIPTION:${icsEscape(`${opts.description}\n${opts.url}`)}`,
    `URL:${opts.url}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsEscape(opts.title)}`,
    "TRIGGER:PT0M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(icsFold).join(CRLF) + CRLF;
}

/** Hand the file to the browser; the OS offers to add it to the calendar. */
export function downloadReminder(opts: ReminderOptions) {
  const blob = new Blob([buildReminderIcs(opts)], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "scroll-daily-reminder.ics";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
