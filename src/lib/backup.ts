import { articleId, isLang } from "./wiki";
import { storage } from "./storage";

/**
 * Everything Scroll remembers lives in this browser. A backup is those keys in one JSON file, so a streak
 * survives a cleared cache, a new phone or a reinstall.
 *
 * It is an allowlist on purpose: a hand-edited or hostile file can only ever write these keys, and
 * each store re-validates its own value when it loads. Add a key here when a new store persists data.
 */
export const BACKUP_KEYS = [
  "scroll.saved.v2",
  "scroll.lists.v1",
  "scroll.stats.v1",
  "scroll.profile.v1",
  "scroll.goal.v1",
  "scroll.reading.v1",
  "scroll.settings.v1",
  "scroll.theme",
  "scroll.lang",
] as const;

/** Written on restore so other open tabs (which hold their own in-memory copy) reload instead of overwriting it. */
const RESTORED_AT_KEY = "scroll.restoredAt";

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_VALUE_BYTES = 4 * 1024 * 1024;
const RESTORED_FLAG = "scroll.restored";

export interface Backup {
  app: "scroll";
  version: 1;
  exportedAt: string;
  data: Record<string, string>;
}

export interface BackupSummary {
  saved: number;
  collections: number;
  hasStreak: boolean;
  hasProfile: boolean;
}

export type ParsedBackup = { ok: true; backup: Backup; summary: BackupSummary } | { ok: false };

export function createBackup(): Backup {
  const data: Record<string, string> = {};
  for (const key of BACKUP_KEYS) {
    const raw = storage.getString(key);
    if (raw !== null) data[key] = raw;
  }
  return { app: "scroll", version: 1, exportedAt: new Date().toISOString(), data };
}

export function backupFileName(now = new Date()): string {
  return `scroll-backup-${now.toISOString().slice(0, 10)}.json`;
}

/** Hand the backup to the browser as a file download. */
export function downloadBackup() {
  const blob = new Blob([JSON.stringify(createBackup(), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = backupFileName();
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function isPlainObject(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

function lengthOf(raw: string | undefined): number {
  if (!raw) return 0;
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.length : 0;
  } catch {
    return 0;
  }
}


const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const str = (x: unknown, max: number): string | undefined =>
  typeof x === "string" && x.length <= max ? x : undefined;

/** Keep only well-formed saved articles; a malformed item is dropped, never trusted. */
function sanitizeSaved(value: unknown): unknown[] | null {
  if (!Array.isArray(value)) return null;
  const out: unknown[] = [];
  for (const a of value) {
    if (out.length >= 1000) break;
    if (!isPlainObject(a)) continue;
    const title = str(a.title, 255)?.trim();
    const lang = typeof a.lang === "string" && isLang(a.lang) ? a.lang : null;
    if (!title || !lang) continue;
    const item: Record<string, unknown> = {
      id: str(a.id, 400) ?? articleId(lang, title),
      lang,
      title,
      extract: str(a.extract, 2000) ?? "",
      savedAt: isNum(a.savedAt) ? a.savedAt : 0,
      read: a.read === true,
    };
    const description = str(a.description, 300);
    if (description) item.description = description;
    const list = str(a.list, 40);
    if (list) item.list = list;
    const topic = str(a.topic, 40);
    if (topic) item.topic = topic;
    const img = a.image;
    if (isPlainObject(img)) {
      const src = str(img.src, 2048);
      if (src && /^https?:\/\//i.test(src) && isNum(img.width) && isNum(img.height)) {
        item.image = { src, width: img.width, height: img.height };
      }
    }
    out.push(item);
  }
  return out;
}

function sanitizeLists(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const names = value
    .filter((x): x is string => typeof x === "string")
    .map((x) => x.trim().slice(0, 40))
    .filter(Boolean);
  return Array.from(new Set(names)).slice(0, 100);
}

/**
 * Returns the cleaned string to store, or null when the value has the wrong shape for its key.
 * Stores re-validate on load too; this keeps a bad file from ever reaching them.
 */
function sanitizeValue(key: string, raw: string): string | null {
  if (key === "scroll.theme") return raw === "light" || raw === "dark" ? raw : null;
  if (key === "scroll.lang") return /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(raw) ? raw : null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (key === "scroll.saved.v2") {
    const cleaned = sanitizeSaved(parsed);
    return cleaned ? JSON.stringify(cleaned) : null;
  }
  if (key === "scroll.lists.v1") {
    const cleaned = sanitizeLists(parsed);
    return cleaned ? JSON.stringify(cleaned) : null;
  }
  if (key === "scroll.goal.v1") return isNum(parsed) && parsed >= 0 && parsed <= 1000 ? JSON.stringify(parsed) : null;
  return isPlainObject(parsed) ? raw : null;
}

/** Strictly validate a file's text. Unknown keys are dropped, not trusted. */
export function parseBackup(text: string): ParsedBackup {
  if (text.length > MAX_FILE_BYTES) return { ok: false };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false };
  }
  if (!isPlainObject(parsed) || parsed.app !== "scroll" || parsed.version !== 1 || !isPlainObject(parsed.data)) {
    return { ok: false };
  }

  const data: Record<string, string> = {};
  for (const key of BACKUP_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(parsed.data, key)) continue;
    const value = parsed.data[key];
    if (typeof value !== "string" || value.length > MAX_VALUE_BYTES) return { ok: false };
    const cleaned = sanitizeValue(key, value);
    if (cleaned === null) return { ok: false };
    data[key] = cleaned;
  }
  if (Object.keys(data).length === 0) return { ok: false };

  const exportedAt = typeof parsed.exportedAt === "string" ? parsed.exportedAt : "";
  return {
    ok: true,
    backup: { app: "scroll", version: 1, exportedAt, data },
    summary: {
      saved: lengthOf(data["scroll.saved.v2"]),
      collections: lengthOf(data["scroll.lists.v1"]),
      hasStreak: "scroll.stats.v1" in data,
      hasProfile: "scroll.profile.v1" in data,
    },
  };
}

/**
 * Make this device's data exactly what the backup holds: keys it has are written, allowlisted keys it
 * lacks are removed (so an older backup cannot leave a newer profile mixed in). If the browser refuses
 * any write (full storage, private mode) the previous values are put back and false is returned.
 */
export function applyBackup(backup: Backup): boolean {
  const previous = new Map<string, string | null>();
  for (const key of BACKUP_KEYS) previous.set(key, storage.getString(key));

  let ok = true;
  for (const key of BACKUP_KEYS) {
    const value = backup.data[key];
    if (value === undefined) {
      storage.remove(key);
    } else {
      storage.setString(key, value);
      if (storage.getString(key) !== value) ok = false;
    }
    if (!ok) break;
  }

  if (!ok) {
    for (const [key, value] of previous) {
      if (value === null) storage.remove(key);
      else storage.setString(key, value);
    }
    return false;
  }

  storage.setString(RESTORED_AT_KEY, String(Date.now()));
  try {
    sessionStorage.setItem(RESTORED_FLAG, "1");
  } catch {
    /* the data is restored either way; only the confirmation toast is lost */
  }
  return true;
}

/** Other tabs hold their own in-memory copy and would write it back over a restore: reload them. */
export function watchForRestore() {
  window.addEventListener("storage", (e) => {
    if (e.key === RESTORED_AT_KEY && e.newValue) window.location.reload();
  });
}

/** True once after a restore reload, so the page can confirm it worked. */
export function consumeRestoredFlag(): boolean {
  try {
    if (sessionStorage.getItem(RESTORED_FLAG) !== "1") return false;
    sessionStorage.removeItem(RESTORED_FLAG);
    return true;
  } catch {
    return false;
  }
}
