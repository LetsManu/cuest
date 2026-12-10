# German Copy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every Cuest card, the Cuest card/panel and the integration's options/actions show German when the user's HA language is German, English otherwise.

**Architecture:** English and German tables per text set; the exported `ARCANE_COPY` / `STRINGS` objects are filled in place from the right table by `setLanguage(lang)`, called whenever a card or the panel receives `hass`. The integration gets `translations/de.json`.

**Tech Stack:** TypeScript + Lit, Vitest, esbuild bundle (committed), HA translations JSON, pytest.

**Spec:** `docs/superpowers/specs/2026-12-10-german-copy-design.md`

## Global Constraints
- German when `(h.locale?.language ?? h.language ?? 'en').toLowerCase().startsWith('de')`, else English.
- German tables have exactly the same keys (deep) and, per entry, the same set of `{placeholders}` as English.
- Du-form, warm, short, no shame words, no emoji. Glossary: Quest (die Quest), XP, Held, Barde, Schriftrolle, Rune, Ausdauer, Verbündete, Truhenschlüssel, Wärmespur, Zauber (spell).
- Bard German (from the approved mockup): `bardDozing` "Der Barde döst", `bardPick` "Wähle eine Schriftrolle.", `bardFrom` "aus „{playlist}“", `bardStepOn` "eingeschaltet", `bardStepWait` "wartet auf Music Assistant", `bardStepStart` "startet {name}", `bardAsleepTitle` "{speaker} schläft tief", `bardAsleepBody` "Nach {seconds} Sekunden nicht erreichbar. Netzwerk-Standby an?", `bardRetry` "Nochmal", `bardOther` "Auf {speaker} spielen", `bardQuestDone` "Quest erledigt · {title}", `bardNoPlaylists` "Markiere Playlists in Music Assistant als Favorit".
- Card-picker names/descriptions (`registerCard` meta) stay English. Tests default to English.
- Every `frontend/src` change ships with the rebuilt bundle (`npm run build`).

## Review Focus
- A user switching HA language while the dashboard is open: the next `hass` update re-renders in the new language (no reload). Test in Task 1.
- Two languages never mix on one card (every string of a rendered German card comes from the German table — e.g. laundry meta `{left}` units, bard steps). Test in Task 1.
- Placeholder mismatch (German entry missing `{n}`) would show raw braces or drop numbers — completeness test in Task 1.
- Plural pairs (`chips.device`/`devices`, `keyOne`/`keys`, …) read correctly in German. Covered by the table review.
- `de.json` drifting from `en.json` when someone adds an English key later — key-parity test in Task 2.

---

### Task 1: Frontend German tables and switch

**Files:**
- Modify: `frontend/src/arcane/copy.ts`, `frontend/src/strings.ts`, `frontend/src/arcane/base.ts` (call the switch in the `hass` setter), `frontend/src/cuest-card.ts`, `frontend/src/cuest-panel.ts` (call the switch when `hass` is set)
- Create: `frontend/src/arcane/copy-de.ts`, `frontend/src/strings-de.ts`
- Test: `frontend/test/arcane/copy.test.ts` (create or extend), `frontend/test/strings.test.ts` (create), plus one German render test per text set (e.g. in `frontend/test/arcane/laundry.test.ts` and a panel/card test)
- Rebuild: `custom_components/cuest/frontend/cuest-arcane.js`, `cuest-card.js`, `cuest-panel.js` (whatever `npm run build` changes)

**Interfaces:**
- `copy.ts`: `export const ARCANE_COPY_EN` (the current table), `export type ArcaneCopy` (same shape, string values), `export const ARCANE_COPY: ArcaneCopy` (live, initially English), `export function setArcaneLanguage(lang: string | undefined): void`, `fill` unchanged.
- `strings.ts`: `export const STRINGS_EN`, `export type Strings`, `export const STRINGS: Strings` (live), `export function setStringsLanguage(lang: string | undefined): void`.
- `export function languageOf(h: { locale?: { language?: string }; language?: string } | undefined): 'de' | 'en'` in `copy.ts`, used by all callers.

- [ ] **Step 1: Failing tests**
  - `languageOf` → 'de' for `de`, `de-AT`, `DE-ch`; 'en' for `en`, `fr`, undefined.
  - Deep key parity EN vs DE for both tables; per-entry placeholder sets equal (regex `\{(\w+)\}`).
  - No German entry equals its English twin except an allow-list of words that are the same in both (e.g. `XP`-only strings, `Cuest`, `Music Assistant` names) — keep the allow-list explicit in the test.
  - `setArcaneLanguage('de')` then `'en'` restores English exactly (deep equal to `ARCANE_COPY_EN`).
  - Render: laundry card with fake hass language `de` shows German meta (e.g. "fertig um …" style text from the DE table) and `Geleert`-style button text from the table; switching the same element's hass to `en` re-renders English.
  - Bard card with language `de` shows "Der Barde döst" and "Wähle eine Schriftrolle.".
  - Panel or Cuest card with language `de` shows a German STRINGS entry.
- [ ] **Step 2: Run** `cd frontend && npx vitest run test/arcane/copy.test.ts test/strings.test.ts` — fail.
- [ ] **Step 3: Implement** the tables (full, natural German) and the switch; `afterEach` in tests resets to English.
- [ ] **Step 4: Run** `npx vitest run && npx tsc --noEmit && npm run build` — pass, bundle changed.
- [ ] **Step 5: Commit** `feat(frontend): German copy follows the user's Home Assistant language`

### Task 2: Integration German translations

**Files:**
- Create: `custom_components/cuest/translations/de.json`
- Test: `bridge-tests/test_translations.py` (create)

- [ ] **Step 1: Failing test** `test_de_matches_en`: load `strings.json`, `translations/en.json`, `translations/de.json`; deep key sets equal across all three; every leaf in de.json non-empty; per-leaf placeholder sets (`{x}`) equal to en.json; selector option keys identical.
- [ ] **Step 2: Run** `.venv-bridge/bin/pytest bridge-tests/test_translations.py -q` — fail (file missing).
- [ ] **Step 3: Write** `de.json`: natural German (du-form) for config flow, options steps (people, devices, treats, celebrations incl. "Fanfare abspielen, wenn eine Quest erledigt ist"), errors, entity names, services (`complete_quest`, `start_quest`, `add_quest`, `bard_play`) and exceptions.
- [ ] **Step 4: Run** `.venv-bridge/bin/pytest bridge-tests -q` — all pass.
- [ ] **Step 5: Commit** `feat(bridge): German translations for the Cuest integration`
