<h1 align="center">Scroll</h1>

<p align="center">Wikipedia, one screen at a time. An endless full-screen feed that learns what you like, quizzes you on what you've scrolled past, and keeps your saves and taste on your device. No account.</p>

<p align="center"><a href="https://scroll.alexspark.es">scroll.alexspark.es</a></p>

![GitHub issues](https://img.shields.io/github/issues/alexsparkes/scroll)
![GitHub stars](https://img.shields.io/github/stars/alexsparkes/scroll?style=social)
![License](https://img.shields.io/github/license/alexsparkes/scroll)

<p align="center">
  <img src="docs/screens/feed.jpg" width="19%" alt="The feed: a full-screen plate with a topic chip, title and extract">
  <img src="docs/screens/topic.jpg" width="19%" alt="A topic feed reached from the chip">
  <img src="docs/screens/page.jpg" width="19%" alt="A page shown as a profile screen">
  <img src="docs/screens/quiz.jpg" width="19%" alt="A fill-in-the-blank quick question">
  <img src="docs/screens/picture.jpg" width="19%" alt="Wikipedia's picture of the day as a plate">
</p>

## What it does

Scroll turns Wikipedia into something between a learning app and a short-video feed. Each screen (a *plate*) is one article: a picture, a title, a few sentences. Swipe for the next, tap to read the whole thing.

- **Feed:** snap-scrolled plates, mostly articles with a good picture (text-only pages are deliberately rare, since they look bare). Save, share or read each one. Double-tap to save. Desktop: `J`/`K` or arrows to move, `S` to save, `O`/`Enter` to read, `1`-`4` to answer a quiz.
- **Reader:** the full article in a sheet over the feed, so you never lose your place. It shows the opening section within a second, even for very long articles, while the rest streams in. Follow links from article to article; the back arrow walks the trail.
- **Discover:** today's featured article, most read, on this day and the picture of the day (Wikimedia's feed API), plus Today's five, Surprise me, Your world and a reading goal.
- **Search, Saved, Collections:** instant search, a reading list with read/unread and undo, and named collections you can share as a link.
- **Seven languages** (en, es, fr, de, pt, it, ja): the UI language is also the Wikipedia edition the content comes from.
- Light and dark themes, installable as a PWA, offline-capable, respects reduced motion.

## It learns what you like (and keeps it to itself)

<p align="center">
  <img src="docs/screens/discover.jpg" width="24%" alt="Discover: Today's five, Surprise me, Your world, reading goal">
  <img src="docs/screens/topic.jpg" width="24%" alt="Topic feed">
</p>

On first run Scroll asks what you're into: a quiz of 18 topic tiles, each illustrated with a Wikipedia photo, and a quick "this or that" round. From that it builds a small profile of 18 topic weights and mixes every batch of the feed from three sources:

1. **Topics you like**, using Wikipedia's own topic classifier through the search filter `articletopic:` with random ordering.
2. **Rabbit holes:** articles linked from pages you follow, saved or lingered on.
3. **Pure random,** always at least a few per batch, so you never end up in a bubble.

Saving and reading nudge the weights up, lingering a little, a quick flick past nudges them down, and unattended weights decay about 2% a day. **Random / Balanced / Focused** sets how hard it leans on your taste. The profile lives only in `localStorage` (`scroll.profile.v1`) and never leaves the device; you can export it as a code, or share your taste as a link.

The **topic chip** on each plate (a Wikipedia photo in a circle, plus the topic name) opens a feed of only that topic. **Surprise me** does the opposite: it pulls from the topics you like *least*.

## Pages: subjects as profiles

<p align="center"><img src="docs/screens/page.jpg" width="24%" alt="A page as a profile screen"></p>

"Go deeper" on any plate opens that subject as a **Page**, laid out like a profile: avatar, name, what it is, Follow, how many related articles it has, and a row of related pages to hop to. Below it is an endless feed of what the subject links to. Followed pages seed your feed and are listed in Discover.

## Learn as you scroll

<p align="center">
  <img src="docs/screens/quiz.jpg" width="24%" alt="Fill in the blank">
  <img src="docs/screens/picture.jpg" width="24%" alt="Picture of the day">
</p>

Every eighth plate is a quick question about articles you just passed, generated locally from their text (no AI, no server):

- **Which of these is it?** match a description to one of four titles.
- **Fill in the blank:** a sentence with its year removed.
- **True or false:** a sentence as written, or with its year nudged.
- **Which came first?** two or three articles, picked only when each opening sentence gives a year.

Difficulty adapts to your last week of answers: close calls when you're acing it, wider gaps when you're not. Your weekly tally is on the interests screen.

Also: **Today's five** (a short, finite session with a streak and a real ending), a **daily reading goal** with a progress ring, **share as a picture** (a 1080x1920 card where the browser can share files, otherwise a link), **read aloud** that rolls on to the next plate, and Wikipedia's **picture of the day** as a full-bleed plate in the feed.

## Your world

<p align="center">
  <img src="docs/screens/map.jpg" width="24%" alt="Your world as a map">
  <img src="docs/screens/timeline.jpg" width="24%" alt="Your world as a timeline">
</p>

Everything you've saved or followed, on a **map** (Wikipedia's `coordinates` property, drawn with [Leaflet](https://leafletjs.com) on OpenStreetMap tiles) and on a **timeline** ordered by the year each article is about (taken from its opening sentences). Tap a pin or a row to open the article. The map only shows articles that have coordinates, so save a city, a mountain or a landmark. Tiles load straight from OpenStreetMap with attribution, and the service worker deliberately never caches them, in line with the [OSMF tile usage policy](https://operations.osmfoundation.org/policies/tiles/), which forbids offline use of the shared tile server.

## Reading comfortably

<p align="center"><img src="docs/screens/reading.jpg" width="24%" alt="Reading settings with five typefaces"></p>

**More → Reading** (or the **Aa** button inside any article) sets typeface, text size and spacing for every article and plate, with a live sample. Besides the default serif there are Hanken Grotesk and three faces designed for easier reading: **Atkinson Hyperlegible** (made for low vision), **Lexend** (designed to improve reading fluency) and **OpenDyslexic**. Their font files only download when you pick them. These are options, not a medical fix: research on dyslexia-friendly typefaces is mixed, which is why spacing and size are separate controls.

## Develop

```sh
bun install
bun run dev      # http://localhost:5173
bun run build    # sitemap + typecheck + production build
bun run lint
bun run check    # lint + typecheck + tests
```

React 19, Vite 8, Tailwind 4, React Router 8, i18next, Leaflet, served by a small Cloudflare Worker. No accounts: articles come from Wikipedia's public APIs, and your saves, streak and taste live in `localStorage` (back them up from Options, then Your data). The Worker only keeps anonymous aggregate counters in D1 (which articles are popular, how Today's Five scores are distributed): no identifiers and nothing per person. Daily reminders are a calendar file you add yourself, so nothing about you is stored. Shared article links can get a dark, Scroll-branded 1200x630 preview image drawn by the Worker (`/api/card`, satori + resvg-wasm), switched on with the `SHARE_CARDS=1` variable; without it, previews use the article's own Wikipedia photo. The card is drawn from the article's public Wikipedia summary and photo; for Japanese and other non-Latin titles it fetches a few-kilobyte glyph subset of Noto from Google Fonts containing only that article's public text. It needs the Workers Paid plan (see `worker/card.ts`: on the Free plan it fails with error 1102), which is why it is off by default.

### Layout

```
src/
  lib/       Wikipedia client, discovery (topic / link / random mixing), quiz generator,
             sanitizer, share card, world (map + timeline), storage helpers
  state/     feed, saved, profile, stats, goal, reading, theme, toast, reader providers
  pages/     Feed, Discover, Search, Saved, More, Mix, Page, Topic, Surprise, Daily, World
  components Plate, QuizPlate, PicturePlate, PageHero, Reader sheet, Nav, ...
  locales/   one typed file per language (en is the source of truth)
public/sw.js offline service worker (production only)
PRODUCT.md   what the product is and must stay
DESIGN.md    the visual system
```

A small service worker (production builds) keeps the app shell, recently loaded articles and their pictures available without a connection. Screenshots live in `docs/screens`.

## License

MIT. Article text and images come from Wikipedia and Wikimedia Commons under CC BY-SA and the licenses on each file page. Map tiles and data are © OpenStreetMap contributors. Wikipedia is a trademark of the Wikimedia Foundation, which is not affiliated with this project.

Created by [Alex Sparkes](https://alexspark.es).
