# Product

## Platform
web (installable PWA; mobile-first, with a deliberate desktop layout)

## What it is
Scroll is a vertical, full-screen, snap-scrolling feed of random Wikipedia articles. One article per screen: image, title, a short extract. Swipe or scroll to the next. It turns "falling down a Wikipedia hole" into the primary interaction instead of a side effect of clicking links.

## Users and situation
Curious people killing time on a phone (commute, sofa, bed, queue) who would rather learn something than doom-scroll. Secondary: desktop users who leave it open in a tab. The job: be pleasantly surprised by something true, then either move on, save it, or go deeper.

## Core jobs (all already shipped, all to be made excellent)
- Home feed: endless random articles in the user's language, save / share / read.
- Reader: read the full article without leaving the feed (in-app sheet, link-out to Wikipedia available).
- Discover: today's featured article, most-read, on this day, picture of the day (Wikimedia feed API).
- Search: Wikipedia search with instant results and recent queries.
- Saved: personal reading list with read/unread state, stored locally only.
- More: language, appearance, about, attribution.

## Constraints and facts to preserve
- No accounts. Articles come from public Wikimedia APIs; saved list, streak, taste and settings live in localStorage only, with an exportable backup file. The Worker keeps only anonymous aggregate counters in D1 (popularity, daily score distribution), never per-person data. Anything that would store something per person (push subscriptions, accounts) needs an explicit opt-in and a documented one-tap delete first.
- Wikipedia content is CC BY-SA: attribution must stay visible in the app, and every article links back to its Wikipedia source.
- Languages: en, es, fr, de, pt, it, ja. UI language equals the Wikipedia edition the content comes from; fall back to English only where an edition lacks the data.
- Name, wordmark, repo (github.com/alexsparkes/scroll), author credit (Alex Sparkes, alexspark.es), MIT license stay.
- Hosted on Cloudflare: a Worker serves the SPA, link-preview pages and a small anonymous counters API (D1).

## Brand and tone
The product is a quiet one: curiosity without noise. Voice is plain and warm, never growth-hacky. The design should feel like a well-made reading object, not a TikTok clone with the logo swapped.

## Interview (2026-12-06)
- Identity: replace the black + purple glass look entirely.
- Languages: ship UI translations for en es fr de pt it ja.
- Reading: in-app reader sheet that keeps feed position.
- Mode: feed is Experience (content leads, chrome recedes); Discover/Search/Saved/More are Operate/Read.
