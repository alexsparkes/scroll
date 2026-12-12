import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/instrument-serif/400.css";
import "@fontsource-variable/newsreader/index.css";
import "@fontsource-variable/newsreader/wght-italic.css";
import "@fontsource-variable/hanken-grotesk/index.css";
import "./index.css";
import "./i18n";
import App from "./App";
import { watchForRestore } from "./lib/backup";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// A backup restored in another tab: reload this one so it doesn't write its old in-memory data back.
watchForRestore();

// A deploy replaces every hashed file, so a tab (or cached page) from before it can no longer
// load its lazy chunks. Reload once to pick up the new build instead of crashing the screen.
const RELOAD_KEY = "scroll.chunk-reload";
window.addEventListener("vite:preloadError", (event) => {
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
  } catch {
    /* storage blocked (restricted context): treat as "never reloaded" */
  }
  if (Date.now() - last < 60_000) return; // already tried: leave the error unhandled so the error boundary shows
  try {
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    /* can't record the attempt: without a throttle a failing reload could loop, so stop here instead */
    return;
  }
  event.preventDefault();
  window.location.reload();
});

// Offline support: the app shell, recent articles and their pictures (production only).
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  let swReloaded = false;
  // A new worker took over from an old one: reload once so the page and its worker agree on the build.
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || swReloaded) return;
    swReloaded = true;
    window.location.reload();
  });
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
