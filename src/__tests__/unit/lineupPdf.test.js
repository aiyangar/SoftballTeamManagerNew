import { describe, it, expect } from 'vitest';
import { jsPDF } from 'jspdf';
import {
  buildLineupSheet,
  lineupPdfFileName,
  FIELD_POSITIONS,
  createLineupPdfFile,
  toWinAnsi,
  cardLabelFontSize,
  lineupEntriesToRows,
} from '../../utils/lineupPdf';

const row = (over = {}) => ({
  jugador_id: over.jugador_id ?? Math.random().toString(36).slice(2),
  nombre: 'Player Test',
  numero: 1,
  orden_bateo: 1,
  posicion_campo: 'P',
  es_titular: true,
  activo: true,
  ...over,
});

describe('buildLineupSheet', () => {
  it('exposes the 10 slow-pitch field positions', () => {
    expect(FIELD_POSITIONS).toEqual(['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CLF', 'CRF', 'RF']);
  });

  it('orders starters by orden_bateo and pads to 10 rows', () => {
    const rows = [5, 2, 8, 1, 3, 7, 4, 6].map(o =>
      row({ nombre: `Name${o} Last`, orden_bateo: o, posicion_campo: FIELD_POSITIONS[o - 1] })
    );
    const { order } = buildLineupSheet(rows);
    expect(order).toHaveLength(10);
    expect(order[0].nombre).toBe('Name1 Last');
    expect(order[0].slot).toBe(1);
    expect(order[7].nombre).toBe('Name8 Last');
    expect(order[8]).toBeNull();
    expect(order[9]).toBeNull();
  });

  it('keeps more than 10 starters without truncating', () => {
    const rows = Array.from({ length: 12 }, (_, i) => row({ orden_bateo: i + 1 }));
    expect(buildLineupSheet(rows).order).toHaveLength(12);
  });

  it('excludes inactive and non-titular rows from order and lists them in bench', () => {
    const rows = [
      row({ nombre: 'Starter One', orden_bateo: 1 }),
      row({ nombre: 'Bench Guy', numero: 5, es_titular: false, orden_bateo: null }),
      row({ nombre: 'Subbed Out', numero: 6, activo: false, orden_bateo: 2 }),
    ];
    const { order, bench } = buildLineupSheet(rows);
    expect(order.filter(Boolean).map(r => r.nombre)).toEqual(['Starter One']);
    expect(bench).toEqual([
      { numero: '5', nombre: 'Bench Guy' },
      { numero: '6', nombre: 'Subbed Out' },
    ]);
  });

  it('ignores rows without a player', () => {
    const { order, bench } = buildLineupSheet([row({ jugador_id: '', nombre: '' }), row({ jugador_id: '', es_titular: false })]);
    expect(order.filter(Boolean)).toHaveLength(0);
    expect(bench).toHaveLength(0);
  });

  it('keeps BD and CD out of the field', () => {
    const rows = [
      row({ nombre: 'Des Hitter', orden_bateo: 1, posicion_campo: 'BD' }),
      row({ nombre: 'Des Runner', orden_bateo: 2, posicion_campo: 'CD' }),
    ];
    const { order, field } = buildLineupSheet(rows);
    expect(field).not.toHaveProperty('BD');
    expect(field).not.toHaveProperty('CD');
    expect(order[0].pos).toBe('BD');
  });

  it('joins duplicate positions', () => {
    const rows = [
      row({ nombre: 'Carlos Mendoza', numero: 7, orden_bateo: 1, posicion_campo: 'SS' }),
      row({ nombre: 'Luis Ortega', numero: 9, orden_bateo: 2, posicion_campo: 'SS' }),
    ];
    expect(buildLineupSheet(rows).field.SS).toBe('#7 Carlos M. / #9 Luis O.');
  });

  it('handles missing numero', () => {
    const rows = [row({ nombre: 'Ana Ruiz', numero: null, posicion_campo: 'C' })];
    const { order, field } = buildLineupSheet(rows);
    expect(order[0].numero).toBe('—');
    expect(field.C).toBe('Ana R.');
  });

  it('keeps single-word names as is', () => {
    const rows = [row({ nombre: 'Chuy', numero: 3, posicion_campo: 'RF' })];
    expect(buildLineupSheet(rows).field.RF).toBe('#3 Chuy');
  });
});

describe('lineupPdfFileName', () => {
  it('builds a safe file name', () => {
    expect(lineupPdfFileName({ equipo_contrario: 'Halcones Ñ/Sur', fecha_partido: '2026-12-19' })).toBe(
      'lineup-halcones-n-sur-2026-12-19.pdf'
    );
  });
});

describe('createLineupPdfFile', () => {
  it('creates a one-page letter PDF file', async () => {
    const game = { equipo_contrario: 'Halcones', fecha_partido: '2026-12-19', lugar: 'Deportivo Norte' };
    const rows = FIELD_POSITIONS.map((pos, i) =>
      row({ nombre: `Player${i + 1} Last`, numero: i + 1, orden_bateo: i + 1, posicion_campo: pos })
    );
    rows.push(row({ nombre: 'Bench Guy', numero: 50, es_titular: false, orden_bateo: null }));

    const file = await createLineupPdfFile({ rows, game, teamName: 'Mi Equipo' });

    expect(file.type).toBe('application/pdf');
    expect(file.name).toBe(lineupPdfFileName(game));
    const text = await file.text();
    expect(text.startsWith('%PDF')).toBe(true);
    expect(text).toContain('/Count 1');
    expect(text).toMatch(/\/MediaBox \[0 0 612\.? 792\.?\]/);
  });
});

describe('toWinAnsi', () => {
  it('keeps Spanish accents and ñ', () => {
    expect(toWinAnsi('Peña Núñez Ángel')).toBe('Peña Núñez Ángel');
  });

  it('strips diacritics that are not in WinAnsi and drops emoji', () => {
    expect(toWinAnsi('Nguyễn Łukasz Tigres 🐯')).toBe('Nguyen Lukasz Tigres');
  });
});

describe('cardLabelFontSize', () => {
  it('shrinks the font so two players on one card fit', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'letter' });
    doc.setFont('helvetica', 'bold');
    const label = '#12 Juan P. / #7 Pedro G.';
    const size = cardLabelFontSize(doc, label, 70);
    expect(size).toBeLessThan(8);
    doc.setFontSize(size);
    expect(doc.getTextWidth(label)).toBeLessThanOrEqual(70);
  });

  it('keeps 8pt for a single short label', () => {
    const doc = new jsPDF({ unit: 'pt', format: 'letter' });
    doc.setFont('helvetica', 'bold');
    expect(cardLabelFontSize(doc, '#7 Carlos M.', 70)).toBe(8);
  });
});

describe('lineupEntriesToRows', () => {
  it('flattens lineup_partidos entries with their joined player', () => {
    const entries = [
      {
        orden_bateo: 1,
        posicion_campo: 'SS',
        es_titular: true,
        activo: true,
        batea_por_id: null,
        jugadores: { id: 'p1', nombre: 'Juan García', numero: 7 },
      },
      { orden_bateo: null, posicion_campo: 'P', es_titular: false, activo: true, jugadores: null },
    ];
    expect(lineupEntriesToRows(entries)).toEqual([
      {
        jugador_id: 'p1',
        nombre: 'Juan García',
        numero: 7,
        orden_bateo: 1,
        posicion_campo: 'SS',
        es_titular: true,
        activo: true,
      },
      {
        jugador_id: undefined,
        nombre: undefined,
        numero: undefined,
        orden_bateo: null,
        posicion_campo: 'P',
        es_titular: false,
        activo: true,
      },
    ]);
  });
});
