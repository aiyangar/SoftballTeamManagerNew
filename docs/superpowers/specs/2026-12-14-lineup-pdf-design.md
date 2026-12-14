# Lineup PDF (printable batting order + field) — design

## Intent
The manager wants a printable sheet of a game's lineup to use in the dugout during the game: the planned
lineup comes pre-printed, and the actual lineup and in-game changes are written by hand. It is generated
as a PDF straight from the app so it can be shared (e.g. WhatsApp) and printed anywhere.

## Goals
- A "PDF" button in `LineupModal` that generates the sheet from the current lineup and shares it
  (`navigator.share` with a file; download fallback), reusing the pattern of the old PNG share handler.
- Letter size, portrait, black & white, sharp when printed.
- Layout (approved mockup v3):
  - Header: "LINEUP", `<team> vs <rival>`, game date, field (`lugar`). (Games have no time field.)
  - Field diagram (slow-pitch, 10 positions: P, C, 1B, 2B, 3B, SS, LF, CLF, CRF, RF). Each position shows a
    card: position + `#number Name` (planned, printed), then two blank handwriting lines: **REAL** and **CAMBIO**.
  - Batting order table, 3 equal-width blocks: **Propuesta** (pre-filled: Núm / Jugador / Pos),
    **Real** (blank: Núm / Jugador / Pos), **Cambios** (blank: Entra / Jugador / Pos). Rows tall enough to write by hand.
  - Bench (suplentes) list.
  - Footer: "My Softball Club" and a manager signature line.

## Non-goals
- No changes to the database or to how the lineup is edited/saved.
- No changes to the old PNG share code (`handleShareImage`, currently unused since 29a585a).
- No in-app preview of the PDF.

## Approaches
1. **jsPDF drawing in vectors (chosen).** Draw lines, shapes and text directly with `jspdf`. Sharp print,
   small file, full control of the layout. Cost: layout is coded by coordinates.
2. html2canvas (already installed) of a hidden HTML sheet, embedded into a PDF. Reuses HTML/CSS, but the
   result is a raster image: blurry thin lines and handwriting guides when printed, larger file.
3. Browser print dialog (`window.print()` of a print view). No dependency, but it does not produce a file
   to share directly — the user picked direct PDF generation.

## Decisions (user)
- Generate the PDF directly (not the browser print dialog).
- Three equal blocks Propuesta / Real / Cambios in the table; REAL / CAMBIO lines under every field card.

## Calls made by Claude (correct if wrong)
- Library: `jspdf` (new dependency), loaded with a dynamic `import()` on click so it does not grow the main bundle.
- PDF building lives in a pure module `src/utils/lineupPdf.js` (`buildLineupPdf(...)` returns the jsPDF doc);
  the modal only gathers data and shares. Unit-tested with vitest (rows/positions mapping, file name).
- Starters = rows with `es_titular && activo` sorted by `orden_bateo`; bench = the rest (same rule as the PNG).
- Players with BD / CD or no field position appear only in the batting table, not on the field.
- If two starters share a field position (the modal already warns), both are listed on that card's printed line
  separated by "/" rather than overlapping cards.
- Default Helvetica font (supports Spanish accents and ñ). File name: `lineup-<rival>-<date>.pdf`.

## Left to the builder
Exact coordinates, font sizes and spacing, matching the approved mockup.
