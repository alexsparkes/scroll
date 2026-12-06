# Design

## Idea
A reading room, not a TikTok clone. Content leads: one photograph, one headline, one paragraph per screen. Chrome is quiet, warm and solid (no glass, no gradients as decoration). The single vermilion accent appears only where something is yours (saved, current, selected).

## Tokens (see `src/index.css`)
- **Neutrals**: warm, OKLCH, hue ~70-85. Dark (default): `--bg` L0.165, `--surface` L0.21, `--raised` L0.265, ink L0.955. Light ("paper"): bg L0.955, surface L0.982. Theme resolves before first paint (`index.html`), user can force light/dark/system.
- **Accent**: vermilion, `--accent` oklch(0.7 0.19 38) dark / oklch(0.57 0.2 36) light; text-safe `--accent-ink`. Used for: active nav marker, saved state, link underlines in articles, primary button.
- **Plate palette**: the feed card always sits on photography so it has its own fixed ink/accent (`--plate-*`) and a scrim gradient that exists only for legibility.
- **Tones** for image-less articles: six deep desaturated grounds (moss, oxblood, ink blue, ochre, slate teal, umber) chosen by title hash, with the article's initial set huge in Instrument Serif.

## Type
- **Display**: Instrument Serif 400 (titles, rank numerals, years, page titles). Never bolded.
- **Reading**: Newsreader Variable (extracts, article body at 19px/1.68, 68ch measure).
- **UI**: Hanken Grotesk Variable (nav, labels, buttons, captions).
- CJK falls back to system Mincho/Gothic. All faces self-hosted via Fontsource.

## Layout
- Phones: full-bleed plates, bottom tab bar (64px + safe area). Action column (save/share/read) overlays the plate's right edge.
- Desktop (>=1024): 96px left rail, centred 5:8 plate with its action column outside it, up/down steppers, keyboard navigation.
- Pages: 1120px max, 760px for text pages. Lists are rows (thumb, serif title, description, clamped extract), not cards.
- Reader: bottom sheet on phones, 780px right panel on desktop. Background is `inert` while open.

## Motion
One authored moment: when a plate becomes active its photograph settles from 1.07 to 1 over 1.8s and the type rises in with a staggered blur-to-sharp (expo-out). Everything else is functional: sheet slide, toast, press states (scale .92-.97), bookmark pop. All of it collapses under `prefers-reduced-motion`.

## Browser surfaces
Selection is accent, scrollbars are hairline-thin and tinted, focus rings are 2px accent-ink with 3px offset, numerals are tabular wherever they count (plate number, ranks, years, views, saved badge).

## Do / don't
- Do keep the photograph as large as possible and the text block short.
- Do use serif for anything the user reads as a name; sans for anything they press.
- Don't add glass/blur, gradient text, side-stripe borders, nested cards or purple. The previous purple (#341F97) identity is retired.
