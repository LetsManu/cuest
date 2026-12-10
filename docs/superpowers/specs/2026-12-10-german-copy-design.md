# German copy for Cuest cards and integration

Date: 2026-12-10. Status: approved by the owner ("yes build it like that").

## Why
The owner's Home Assistant runs in German, but every Cuest text on the
dashboards is English. HA already translates device states; Cuest's own words
(card text, the Cuest card and panel, the integration's options and actions)
should follow too.

## Decision (owner-approved)
All Cuest card text follows **each user's HA language**: German when the user's
HA profile language is German (`de`, `de-AT`, `de-CH`, …), English otherwise.
Device states keep coming from HA's own translations (unchanged). One
translation table per text set covers every card; the integration gets a
German `translations/de.json` for its options, entities and actions.

## Approaches
1. **Live copy object switched by the card base (chosen).** `ARCANE_COPY` and
   `STRINGS` stay the objects every card already reads; a `setLanguage(lang)`
   call (made whenever a card or the panel receives `hass`) fills them from the
   English or German table. Smallest diff: the dozens of `C.x` call sites stay.
2. Pass a copy table into every render (`copy(h).x`). Cleaner in theory, but
   touches every card and every test for no visible gain.
3. Lit localize / i18n library. Extra dependency and build step for two
   languages.

## Scope
- `frontend/src/arcane/copy.ts` (Arcane cards), `frontend/src/strings.ts` (the
  Cuest card and panel): German tables with the same keys and placeholders.
- `custom_components/cuest/translations/de.json` mirroring `en.json`.
- Card-picker names/descriptions stay English (shown before a language is known).
- Quest titles, player names and other server data are not translated.

## German style
Du-form, warm and short, no shame words, no emoji, same tone as English.
Game words: Quest (die Quest), XP, Held, Barde, Schriftrolle, Rune, Ausdauer,
Verbündete, Truhenschlüssel. The Bard mockup's German wording is the intended
text for the Bard strings.

## Constraints
- Every German entry has exactly the same `{placeholders}` as its English twin.
- No mixed language on one dashboard: the switch happens before render.
- Tests stay English by default (fake hass language `en`).
