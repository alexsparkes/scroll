/** A tiny in-memory stand-in for the browser's localStorage/sessionStorage, installed on globalThis. */
export class MemoryStorage {
  private map = new Map<string, string>();
  /** Keys whose writes should throw, to simulate a full or blocked store. */
  failOn: string | null = null;

  getItem(key: string) {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string) {
    if (this.failOn === key) throw new Error("QuotaExceededError");
    this.map.set(key, String(value));
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  clear() {
    this.map.clear();
  }
}

export function installStorage() {
  const local = new MemoryStorage();
  const session = new MemoryStorage();
  Object.assign(globalThis, { localStorage: local, sessionStorage: session });
  return { local, session };
}
