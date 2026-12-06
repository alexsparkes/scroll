<h1 align="center">Scroll</h1>

<p align="center">Wikipedia, one screen at a time. An endless full-screen feed of articles: swipe, save, read.</p>

<p align="center"><a href="https://scroll.alexspark.es">scroll.alexspark.es</a></p>

![GitHub issues](https://img.shields.io/github/issues/alexsparkes/scroll)
![GitHub stars](https://img.shields.io/github/stars/alexsparkes/scroll?style=social)
![License](https://img.shields.io/github/license/alexsparkes/scroll)

## What it does

- **Feed**: random Wikipedia articles, one per screen, snap-scrolled. Save, share or read each one. Desktop: `J`/`K` or arrows to move, `S` to save, `Enter` to read.
- **Reader**: the full article in a sheet over the feed, so you never lose your place. Follow links from article to article; the back arrow walks the trail.
- **Discover**: today's featured article, most read, on this day and picture of the day, straight from Wikimedia's feed API.
- **Search**: instant Wikipedia search with recent queries and what the world is reading right now.
- **Saved**: a reading list with read/unread, undo, stored only on your device.
- **Seven languages** (en, es, fr, de, pt, it, ja): the UI language is also the Wikipedia edition the content comes from.
- Light and dark themes, installable as a PWA, respects reduced motion.

## Develop

```sh
bun install
bun run dev      # http://localhost:5173
bun run build    # sitemap + typecheck + production build
bun run lint
```

React 19, Vite 8, Tailwind 4, React Router 8, i18next. No backend: everything comes from Wikipedia's public APIs and `localStorage`.

### Layout

```
src/
  lib/       Wikipedia client, article sanitizer, share, tone, storage helpers
  state/     feed, saved, theme, toast, reader (URL-driven) providers
  pages/     Feed, Discover, Search, Saved, More
  components Plate (feed card), Reader sheet, Nav, ArticleRow, ...
  locales/   one typed file per language (en is the source of truth)
PRODUCT.md   what the product is and must stay
DESIGN.md    the visual system
```

## License

MIT. Article text and images come from Wikipedia and Wikimedia Commons under CC BY-SA and the licenses on each file page. Wikipedia is a trademark of the Wikimedia Foundation, which is not affiliated with this project.

Created by [Alex Sparkes](https://alexspark.es).

## Your taste, on your device

On first run Scroll asks what you're into (a topic-tile quiz plus a quick "this or that" round) and builds a small
taste profile of 18 topic weights. The feed then mixes topic picks (Wikipedia's `articletopic:` search), articles
linked from what you saved or read, and pure random. Saves, reads and lingering nudge the weights; skips nudge them
down; unattended weights decay about 2% a day. "Your interests" (More → Edit interests) has per-topic sliders, a
Random / Balanced / Focused dial, a retake, reset and an export/import code. The profile lives only in
`localStorage` (`scroll.profile.v1`) and never leaves the device.

## Learn as you scroll

- **Quick questions:** every eighth plate quizzes you on articles you just passed (a fill-in-the-year or "which one is it?"), built locally from the extracts. Your weekly tally is on the interests screen.
- **Pages:** "Go deeper" on any plate opens that subject as its own feed: the subject first, then what it links to. Follow a page and it seeds your feed; followed pages live in Discover.
- **Today's five:** a short, finite session (today's featured article plus four picked from your taste) with a proper ending and a streak.
- **Share as a picture:** the share button sends a 1080×1920 card of the plate where the browser can share files, otherwise a link.
- Double-tap a plate to save it; read articles aloud and roll on automatically with the speaker button; share your taste as a link.
- **Collections:** put saved articles in named lists on the Saved screen and share a list as a link; opening it offers to save the articles.
- **Offline:** a small service worker (production builds) keeps the app shell, recently loaded articles and their pictures available without a connection.

## Reading comfortably

**More → Reading** (or the **Aa** button inside any article) sets the typeface, text size and spacing for every article and plate. Besides the default serif there are Hanken Grotesk, **Atkinson Hyperlegible**, **Lexend** and **OpenDyslexic**; the font files only download when you pick them.

## Pages, topics and your world

- Tap the topic chip on any plate for a feed of just that topic. Pages open as profile screens with Follow and related pages.
- **Surprise me** draws from the topics you like least. A **daily reading goal** lives on Discover.
- **Your world** plots everything you've saved or followed on a map (Wikipedia coordinates, OpenStreetMap tiles) and on a timeline by the year each article is about.
- Quizzes now also ask true or false and which came first, and get closer calls as you answer more correctly.
- Wikipedia's picture of the day turns up in the feed.
