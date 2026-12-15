# Development

How to run ZeroLaTeX locally, test it, and find your way around the code. For how the matching and editing work,
see [how-it-works.md](how-it-works.md); for how the dictionary was built, [pipeline/README.md](../pipeline/README.md).

## Requirements

Node.js 22.18 or later on the 22 line, or 24.2 or later. Scripts are `.ts` files run directly by Node (type
stripping) and use `import.meta.main`, which those versions are the first to have.

```bash
npm install
npm run dev
```

## Scripts

| Command | Does |
|---|---|
| `npm run dev` | Development server (Vite) |
| `npm run build` | Production build into `dist/`, including `dist/licenses.txt` |
| `npm run preview` | Serve the built `dist/` |
| `npm test` | Unit tests (Vitest) |
| `npm run typecheck` | Type check (`tsc --noEmit`) |
| `npm run e2e` | Browser tests (Playwright), see below |
| `npm run dict:build` | Compile the dictionary only |
| `npm run pipeline -- <step>` | Dictionary pipeline, see [pipeline/README.md](../pipeline/README.md) |
| `npm run review` | Review page for dictionary words the pipeline left to a person |

`dev`, `build` and `test` first compile the dictionary sources in `dict/` into `dict/dist/dict.json`
(`dict/build.ts`). That file is generated and not committed.

## Layout

| Path | Contents |
|---|---|
| `index.html` | The page: header, settings, editor, source box, dictionary browser, help dialog |
| `src/main.ts` | Wires everything together: loads the dictionary, creates the formula field, saves state |
| `src/core/` | Logic with no DOM: matching and ranking (`match.ts`, `candidates.ts`, `affixes.ts`), templates (`template.ts`), multi-line alignment (`align.ts`), source layout (`layout.ts`) |
| `src/ui/` | The candidate popup (`panel.ts`), matrix and multi-line tools (`matrix.ts`, `lines.ts`), slots (`slots.ts`), source linking (`sourcelink.ts`), toolbar and menus, learned ranking (`freq.ts`), interface text (`i18n.ts`) |
| `src/ui/mlinternal.ts` | Every use of MathLive internals, in one place |
| `dict/` | Dictionary sources: entries, names and keywords per language, option sets, pinyin corrections |
| `pipeline/` | How the dictionary was built |
| `test/` | Unit tests |
| `e2e/` | Browser tests |
| `public/` | Icons and the share card, copied into the build as they are |

## Tests

**Unit tests** (`test/`, Vitest) cover the matcher, empty-affix handling, alignment, source layout and MathML
output. `test/golden.test.ts` holds golden queries: inputs whose right answer must stay within the first few rows
of the popup, so that a change to the dictionary or the scoring that pushes them down fails the tests.

**Browser tests** (`e2e/`, Playwright) drive the real page in Firefox and Chromium: picking a candidate, copying,
saving the formula, the interface language. They start a development server on port 5190, or reuse one already
running there. Install the browsers once before the first run:

```bash
npx playwright install firefox chromium
npm run e2e
```

Two things to know when writing one:

- After a click, focus reaches the formula field about 0.1 s later, and keys sent before that are lost. Use
  `focusField()` from `e2e/app.ts`, which waits for it.
- The browser language is `zh-CN` unless a test sets another (`test.use({ locale })`); the interface follows it.

## MathLive

MathLive is pinned to exactly 0.111.4. Some features need things its public API does not offer (which matrix holds
the caret, where it is on screen, the source position of each element), so `src/ui/mlinternal.ts` reaches into its
internals. Every helper there falls back to null or an empty result if a field is missing. Before upgrading, run
both test suites and try the matrix tools, multi-line alignment, slots and linked highlighting by hand.

## Interface text

All interface strings are in `src/ui/i18n.ts`, in a Chinese and an English table. Elements in `index.html` carry
`data-i18n` (text), `data-i18n-html` (markup) or `data-i18n-attr` (attributes) and are filled in from the table on
load and on every language change. The text written in `index.html` itself is the English, which shows before the
script runs and is what search engines and link previews see. The help dialog and the "Try" chips are written in
both languages in `index.html` and shown by the root `lang` attribute.

The language follows the browser (Chinese for any `zh-*`, English otherwise) until the user picks one in the
settings.

## Saved state

Everything is kept in `localStorage` under keys starting with `zerolatex-`: the formula, settings, and the learned
ranking (`zerolatex-freq-v1`). When what a key stores changes shape, it gets a new key name (`-v2`), so an old
layout is never read as the new one.

## Phone keyboards

MathLive acts on a keydown by its physical key (`event.code`) and takes text from the input events of its hidden
input box. Phone keyboards do not always fit that: some send Backspace with no code, some send a keydown "Process" or
"Unidentified" and then ask the hidden box to delete, and some send every key, Space and Enter included, as text.
`src/ui/softkeys.ts` turns such Backspace, Delete and other named keys into the keydown a hardware keyboard sends, and
the popup (`src/ui/panel.ts`) reads Enter, Space and digits that arrive as text as those keys.
`e2e/mobile.e2e.ts` replays the event sequences from real keyboards' logs.

Opening the page with `?keylog` loads `src/ui/keylog.ts`, which logs every key, input and composition event the
formula receives, in order, with a button that copies the log and the user agent. `(input)` marks events at the
hidden box, `(field)` MathLive's reports of its own edits, and `(page)` keys that `softkeys.ts` sent in place of the
keyboard's.
