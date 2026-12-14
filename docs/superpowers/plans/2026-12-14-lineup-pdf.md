# Lineup PDF Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** A "PDF" button in the lineup modal that generates a printable letter-size sheet (field diagram + batting order with Propuesta / Real / Cambios) and shares or downloads it.

**Architecture:** A pure module `src/utils/lineupPdf.js` turns lineup rows into a sheet model and draws it with jsPDF (vector). jsPDF is loaded with dynamic `import('jspdf')` inside that module. `LineupModal` gathers data, calls the module, and shares the resulting `File` (fallback: download).

**Tech Stack:** React 19, Vite, vitest + Testing Library (jsdom), `jspdf` (new).

**Spec:** `docs/superpowers/specs/2026-12-14-lineup-pdf-design.md` — visual reference: approved mockup v3 (letter portrait, B&W).

## Global Constraints

- Code, identifiers and comments in English; UI copy in Spanish. No comments except short "why" lines.
- Field positions (slow-pitch, 10): `P, C, 1B, 2B, 3B, SS, LF, CLF, CRF, RF`. `BD`, `CD` and empty positions never go on the field.
- Starters = rows with `es_titular && activo && jugador_id`, sorted by `orden_bateo` (nulls last). Bench = every other row with `jugador_id`.
- Page: jsPDF `{ unit: 'pt', format: 'letter', orientation: 'portrait' }`, black/gray only, default Helvetica.
- Copy: block headers `PROPUESTA`, `REAL`, `CAMBIOS`; sub-headers `Núm / Jugador / Pos`, `Núm / Jugador / Pos`, `Entra / Jugador / Pos`; field card lines `REAL`, `CAMBIO`; sections `Defensiva`, `Orden al bat`, `Banca`; footer `My Softball Club` and `Mánager: ____________`.
- The game has no time field: header shows date (`formatGameDate(..., 'es-MX', { weekday:'long', day:'numeric', month:'long', year:'numeric' })`) and `Campo: <lugar>` (omit the line if `lugar` is empty).
- No DB changes. Existing `handleShareImage` is dead code (its button was removed in 29a585a) — out of scope, leave it.

## Review Focus

1. Two starters on the same field position → one card listing both as `#7 Carlos M. / #9 Luis O.` (Task 1 test).
2. More than 10 starters or fewer than 10 (e.g. 8 attending) → table always prints exactly `max(10, starters.length)` rows, extra rows blank for handwriting (Task 1 test).
3. Player without `numero` → shows `—` in Núm and card label omits `#` (Task 1 test).
4. Rival name with spaces/accents/slashes → safe file name `lineup-<slug>-<YYYY-MM-DD>.pdf` (Task 1 test).
5. `navigator.share` exists but user cancels (AbortError) → no error message shown; share unsupported → download fallback + `📥 PDF guardado` message (Task 3 tests).

---

### Task 1: Sheet model + file name (pure functions)

**Files:**
- Create: `src/utils/lineupPdf.js`
- Test: `src/__tests__/unit/lineupPdf.test.js`

**Interfaces:**
- Produces:
  - `FIELD_POSITIONS: string[]` (the 10 above, in that order)
  - `buildLineupSheet(rows) -> { order: Array<{ slot:number, numero:string, nombre:string, pos:string } | null>, field: Record<pos, string>, bench: Array<{ numero:string, nombre:string }> }`
    - `order` length = `max(10, starters.length)`; `null` entries are blank rows.
    - `numero` is `String(numero)` or `'—'` when missing.
    - `field[pos]` = labels joined by `' / '`; label = `#<numero> <FirstName> <LastInitial>.` (no `#` part if no number; single-word name stays as is). Positions with nobody are absent.
  - `lineupPdfFileName(game) -> string` → `lineup-<slug(equipo_contrario)>-<fecha_partido YYYY-MM-DD>.pdf`; slug = lowercase, accents stripped (NFD), non-alphanumerics → `-`, trimmed of `-`.

- [x] **Step 1: Write failing tests** in `lineupPdf.test.js`:
  - `orders starters by orden_bateo and pads to 10 rows` — 8 starters with shuffled orden → `order.length === 10`, `order[0].nombre` is the orden 1 player, `order[8] === null`.
  - `excludes inactive and non-titular rows from order and lists them in bench`.
  - `keeps BD and CD out of the field` — `field` has no `BD`/`CD` keys; the BD player still appears in `order` with `pos: 'BD'`.
  - `joins duplicate positions` — two `SS` → `field.SS === '#7 Carlos M. / #9 Luis O.'` (names `Carlos Mendoza`, `Luis Ortega`).
  - `handles missing numero` — `numero: null` → order `numero === '—'`, field label `Ana R.` for `Ana Ruiz`.
  - `builds a safe file name` — `{ equipo_contrario: 'Halcones Ñ/Sur', fecha_partido: '2026-12-19' }` → `lineup-halcones-n-sur-2026-12-19.pdf`.
- [x] **Step 2:** Run `npx vitest run src/__tests__/unit/lineupPdf.test.js` → FAIL (module not found).
- [x] **Step 3:** Implement `FIELD_POSITIONS`, `buildLineupSheet`, `lineupPdfFileName` in `src/utils/lineupPdf.js`.
- [x] **Step 4:** Run the same command → PASS.
- [x] **Step 5:** Commit `feat(lineup): add printable lineup sheet model`.

### Task 2: Draw the PDF with jsPDF

**Files:**
- Modify: `package.json` / `package-lock.json` (`npm install jspdf`)
- Modify: `src/utils/lineupPdf.js`
- Test: `src/__tests__/unit/lineupPdf.test.js`

**Interfaces:**
- Consumes: `buildLineupSheet`, `lineupPdfFileName`, `FIELD_POSITIONS` (Task 1); `formatGameDate` from `src/utils/dateFormat.js`.
- Produces: `async createLineupPdfFile({ rows, game, teamName }) -> File` (type `application/pdf`, name from `lineupPdfFileName`). Internally `const { jsPDF } = await import('jspdf')`.

Layout (pt, letter 612×792, margin 36), matching mockup v3:
- Header: `LINEUP` bold 20, `<teamName> vs <equipo_contrario>` bold 12; right-aligned date and `Campo:`; 2pt rule under it.
- Field (`Defensiva`), ~300pt tall: fair territory wedge + outfield arc (light gray fill), infield arc (darker gray), diamond, bases, plate, rubber. Card per position present in `sheet.field` at fixed anchors (mockup coordinates scaled): 124×58-unit card → black position tab + label, rule, `REAL ____`, `CAMBIO ____` dotted lines. Use `doc.lines`/`doc.ellipse`/`doc.roundedRect`; the arc can be approximated with `doc.lines` bezier segments.
- Table (`Orden al bat`): `#` column 5%, then three blocks of equal width (Núm 6% / Jugador ~19.67% / Pos 6%); black header bar per block with `PROPUESTA`, `REAL`, `CAMBIOS`; row height 22pt; Propuesta filled from `sheet.order`, others blank; long names truncated with `doc.splitTextToSize(...)[0]`.
- `Banca`: `#num Nombre` items flowed left-to-right.
- Footer at bottom margin: `My Softball Club` left, `Mánager: ____________` right.
- Everything must fit one page; if `order.length > 12`, reduce row height to fit.

- [x] **Step 1:** `npm install jspdf` and confirm it appears in `dependencies`.
- [x] **Step 2: Write failing test** `creates a one-page letter PDF file` — call `createLineupPdfFile` with 10 ASCII-named starters and a game; assert `file.type === 'application/pdf'`, `file.name === lineupPdfFileName(game)`, and the text of the blob (`await file.text()`) starts with `%PDF` and contains `/Count 1` (page tree is not compressed, so this holds with jsPDF's default compression).
- [x] **Step 3:** Run `npx vitest run src/__tests__/unit/lineupPdf.test.js` → new test FAILS.
- [x] **Step 4:** Implement `createLineupPdfFile` with default jsPDF compression; return `new File([doc.output('blob')], name, { type: 'application/pdf' })`.
- [x] **Step 5:** Run tests → PASS. Generate one sample PDF to the scratchpad via a tiny node/vitest script and visually inspect it (render to PNG with `qlmanage -t` or `sips`) against mockup v3; fix layout until it matches.
- [x] **Step 6:** Commit `feat(lineup): draw printable lineup PDF with jsPDF`.

### Task 3: PDF button in LineupModal

**Files:**
- Modify: `src/components/Modals/LineupModal.jsx` (new `teamName` prop, `handleSharePdf`, button in footer row 2)
- Modify: `src/pages/Schedule.jsx:1255` (pass `teamName={getLocalTeamName()}`)
- Test: `src/__tests__/unit/LineupModal.test.jsx`

**Interfaces:**
- Consumes: `createLineupPdfFile` (Task 2).
- Produces: `LineupModal` prop `teamName: string` (default `'Mi Equipo'`).

Behavior:
- Button `📄 PDF` (`btn btn-secondary`), shown whenever the lineup has at least one starter, also when the game is finalized; placed first in footer row 2 (left of Cancelar/Cerrar). While generating: disabled, label `Generando...`.
- `handleSharePdf`: `const file = await createLineupPdfFile({ rows: lineupRows, game, teamName })`; if `navigator.canShare?.({ files: [file] })` → `navigator.share({ files: [file], title: \`Lineup vs ${game.equipo_contrario}\` })`, ignoring `AbortError`; else download via object URL and `setSubMsg('📥 PDF guardado')` for 3s. Errors → `setSaveError('No se pudo generar el PDF: ' + err.message)`.

- [x] **Step 1: Write failing tests** (mock `../../utils/lineupPdf` with `vi.mock`, `createLineupPdfFile` resolving a `new File(['x'], 'lineup.pdf', { type: 'application/pdf' })`):
  - `shares the PDF when the device supports file sharing` — stub `navigator.canShare → true`, `navigator.share` spy; click `📄 PDF`; expect `createLineupPdfFile` called with `{ rows: expect.any(Array), game, teamName: 'Mi Equipo' }` and `share` called with `files: [file]`.
  - `downloads the PDF when sharing is not supported` — `canShare` undefined; stub `URL.createObjectURL`; expect text `📥 PDF guardado`.
  - `does not show an error when the user cancels sharing` — `share` rejects `new DOMException('x','AbortError')`; expect no `No se pudo generar el PDF`.
  - `shows the PDF button for finalized games`.
- [x] **Step 2:** Run `npx vitest run src/__tests__/unit/LineupModal.test.jsx` → new tests FAIL.
- [x] **Step 3:** Implement prop, handler and button; pass `teamName` from `Schedule.jsx`.
- [x] **Step 4:** Run `npm test` → all PASS; `npm run lint` → no new errors; `npm run build` → succeeds and jspdf lands in a separate chunk.
- [ ] **Step 5:** Commit `feat(lineup): add PDF export button to lineup modal`.

### Task 4: Manual verification (user)

- [ ] In the browser (`npm run dev`): open a game's lineup, press `📄 PDF`; on desktop the file downloads, on phone the share sheet opens. Print or open the PDF and compare with mockup v3. Listed for the user to confirm — not runnable by the agent.
