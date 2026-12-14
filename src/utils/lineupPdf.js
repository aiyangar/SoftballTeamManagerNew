import { formatGameDate } from './dateFormat';

export const FIELD_POSITIONS = ['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CLF', 'CRF', 'RF'];

const MIN_ORDER_ROWS = 10;
const NO_NUMBER = '—';

const formatNumero = numero =>
  numero === null || numero === undefined || numero === '' ? NO_NUMBER : String(numero);

const shortName = nombre => {
  const parts = String(nombre || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] || '';
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
};

const fieldLabel = row => {
  const numero = formatNumero(row.numero);
  const name = shortName(row.nombre);
  return numero === NO_NUMBER ? name : `#${numero} ${name}`;
};

export const buildLineupSheet = rows => {
  const withPlayer = (rows || []).filter(r => r.jugador_id);
  const isStarter = r => r.es_titular && r.activo;

  const starters = withPlayer
    .filter(isStarter)
    .sort((a, b) => (a.orden_bateo ?? Infinity) - (b.orden_bateo ?? Infinity));

  const order = starters.map((r, i) => ({
    slot: i + 1,
    numero: formatNumero(r.numero),
    nombre: r.nombre || '',
    pos: r.posicion_campo || '',
  }));
  while (order.length < MIN_ORDER_ROWS) order.push(null);

  const field = {};
  for (const r of starters) {
    if (!FIELD_POSITIONS.includes(r.posicion_campo)) continue;
    const label = fieldLabel(r);
    field[r.posicion_campo] = field[r.posicion_campo] ? `${field[r.posicion_campo]} / ${label}` : label;
  }

  const bench = withPlayer
    .filter(r => !isStarter(r))
    .map(r => ({ numero: formatNumero(r.numero), nombre: r.nombre || '' }));

  return { order, field, bench };
};

export const lineupEntriesToRows = entries =>
  (entries || []).map(e => ({
    jugador_id: e.jugadores?.id,
    nombre: e.jugadores?.nombre,
    numero: e.jugadores?.numero,
    orden_bateo: e.orden_bateo,
    posicion_campo: e.posicion_campo,
    es_titular: e.es_titular,
    activo: e.activo,
  }));

const slugify = value =>
  String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export const lineupPdfFileName = game => {
  const date = String(game?.fecha_partido || '').slice(0, 10);
  return ['lineup', slugify(game?.equipo_contrario), date].filter(Boolean).join('-') + '.pdf';
};

const WIN_ANSI_EXTRAS = new Set('\u2014\u2013\u2026\u2018\u2019\u201C\u201D\u20AC\u2022');
const NO_DECOMPOSITION = { Ł: 'L', ł: 'l', Đ: 'D', đ: 'd' };

// jsPDF re-encodes the whole string as UTF-16 when any char is outside WinAnsi, garbling it with Helvetica.
export const toWinAnsi = text =>
  Array.from(String(text ?? ''))
    .map(ch => {
      if (ch.charCodeAt(0) <= 255 || WIN_ANSI_EXTRAS.has(ch)) return ch;
      if (NO_DECOMPOSITION[ch]) return NO_DECOMPOSITION[ch];
      const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return base.length === 1 && base.charCodeAt(0) <= 255 ? base : '';
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();

const CARD_FONT = { max: 8, min: 5.5, step: 0.25 };

export const cardLabelFontSize = (doc, label, maxWidth) => {
  for (let size = CARD_FONT.max; size > CARD_FONT.min; size -= CARD_FONT.step) {
    doc.setFontSize(size);
    if (doc.getTextWidth(label) <= maxWidth) return size;
  }
  return CARD_FONT.min;
};

export const preloadLineupPdf = () => import('jspdf');

const PAGE = { w: 612, h: 792, m: 36 };
const GRAY = { text: 85, line: 150, fair: 242, infield: 226 };

// Mockup coordinates (560x462 viewBox) mapped onto the page so the diamond stays proportional.
const FIELD_GEOMETRY = { scale: 0.68, originX: 306, homeVX: 280, top: 104 };
const toPage = (vx, vy) => [
  FIELD_GEOMETRY.originX + (vx - FIELD_GEOMETRY.homeVX) * FIELD_GEOMETRY.scale,
  FIELD_GEOMETRY.top + vy * FIELD_GEOMETRY.scale,
];

const CARD = { w: 100, h: 46 };
const CARD_ANCHORS = {
  LF: [110, 175],
  CLF: [250, 120],
  CRF: [362, 120],
  RF: [502, 175],
  SS: [240, 230],
  '2B': [372, 230],
  '3B': [120, 290],
  '1B': [492, 290],
  P: [306, 300],
  C: [306, 376],
};

const fitText = (doc, text, maxWidth) => {
  let out = String(text || '');
  if (doc.getTextWidth(out) <= maxWidth) return out;
  while (out.length > 1 && doc.getTextWidth(`${out}…`) > maxWidth) out = out.slice(0, -1);
  return `${out.trimEnd()}…`;
};

const polygon = (doc, points, style) => {
  const [[x0, y0], ...rest] = points;
  const deltas = [];
  let [px, py] = [x0, y0];
  for (const [x, y] of rest) {
    deltas.push([x - px, y - py]);
    [px, py] = [x, y];
  }
  doc.lines(deltas, x0, y0, [1, 1], style, true);
};

const arcPoints = (radius, fromDeg, toDeg, steps = 40) => {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((fromDeg + ((toDeg - fromDeg) * i) / steps) * Math.PI) / 180;
    pts.push(toPage(280 + radius * Math.cos(a), 390 - radius * Math.sin(a)));
  }
  return pts;
};

const sectionLabel = (doc, text, y) => {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(GRAY.text);
  doc.text(text.toUpperCase(), PAGE.m, y);
  doc.setTextColor(0);
};

const drawHeader = (doc, { game, teamName }) => {
  const right = PAGE.w - PAGE.m;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text('LINEUP', PAGE.m, 56);
  doc.setFontSize(12);
  doc.text(fitText(doc, `${teamName} vs ${game.equipo_contrario || ''}`, 330), PAGE.m, 74);

  const date = formatGameDate(game.fecha_partido, 'es-MX', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(date.charAt(0).toUpperCase() + date.slice(1), right, 58, { align: 'right' });
  if (game.lugar) doc.text(fitText(doc, `Campo: ${game.lugar}`, 200), right, 72, { align: 'right' });

  doc.setLineWidth(2);
  doc.line(PAGE.m, 84, right, 84);
};

const drawFieldCard = (doc, pos, label) => {
  const [cx, y] = CARD_ANCHORS[pos];
  const x = cx - CARD.w / 2;
  doc.setDrawColor(0);
  doc.setFillColor(255);
  doc.setLineWidth(1);
  doc.roundedRect(x, y, CARD.w, CARD.h, 4, 4, 'FD');
  doc.setFillColor(0);
  doc.rect(x, y, 22, 16, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(255);
  doc.text(pos, x + 11, y + 11, { align: 'center' });
  doc.setTextColor(0);
  doc.setFontSize(cardLabelFontSize(doc, label, CARD.w - 30));
  doc.text(fitText(doc, label, CARD.w - 30), x + 26, y + 11);

  doc.setLineWidth(0.75);
  doc.line(x, y + 16, x + CARD.w, y + 16);

  doc.setFontSize(6);
  doc.setTextColor(GRAY.text);
  doc.text('REAL', x + 4, y + 28);
  doc.text('CAMBIO', x + 4, y + 41);
  doc.setTextColor(0);
  doc.setDrawColor(GRAY.line);
  doc.setLineWidth(0.5);
  doc.setLineDashPattern([1.5, 1.5], 0);
  doc.line(x + 22, y + 29, x + CARD.w - 4, y + 29);
  doc.line(x + 30, y + 42, x + CARD.w - 4, y + 42);
  doc.setLineDashPattern([], 0);
  doc.setDrawColor(0);
};

const drawField = (doc, field) => {
  sectionLabel(doc, 'Defensiva', 100);

  const home = toPage(280, 390);
  doc.setDrawColor(0);
  doc.setLineWidth(1.2);
  doc.setFillColor(GRAY.fair);
  polygon(doc, [home, ...arcPoints(339, 135, 45)], 'FD');

  doc.setDrawColor(GRAY.line);
  doc.setLineWidth(0.75);
  doc.setFillColor(GRAY.infield);
  polygon(doc, [home, ...arcPoints(175, 135, 45)], 'FD');

  doc.setDrawColor(0);
  doc.setLineWidth(1.2);
  polygon(doc, [home, toPage(365, 305), toPage(280, 220), toPage(195, 305)], 'S');

  doc.setFillColor(255);
  doc.setLineWidth(0.8);
  for (const [vx, vy] of [[365, 305], [280, 220], [195, 305]]) {
    const [bx, by] = toPage(vx, vy);
    polygon(doc, [[bx, by - 5], [bx + 5, by], [bx, by + 5], [bx - 5, by]], 'FD');
  }
  const [hx, hy] = home;
  polygon(doc, [[hx - 5, hy - 4], [hx + 5, hy - 4], [hx + 5, hy], [hx, hy + 4], [hx - 5, hy]], 'FD');
  const [rx, ry] = toPage(280, 318);
  doc.circle(rx, ry, 4.5, 'FD');

  for (const pos of FIELD_POSITIONS) {
    if (field[pos]) drawFieldCard(doc, pos, field[pos]);
  }
};

const TABLE_COLS = [0.05, 0.06, 0.1967, 0.06, 0.06, 0.1967, 0.06, 0.06, 0.1966, 0.06];
const BLOCKS = [
  { title: 'PROPUESTA', from: 1, subs: ['Núm', 'Jugador', 'Pos'] },
  { title: 'REAL', from: 4, subs: ['Núm', 'Jugador', 'Pos'] },
  { title: 'CAMBIOS', from: 7, subs: ['Entra', 'Jugador', 'Pos'] },
];
const TABLE_TOP = 442;
const TABLE_BOTTOM = 690;
const GROUP_H = 14;
const SUB_H = 13;

const drawOrderTable = (doc, order) => {
  sectionLabel(doc, 'Orden al bat', TABLE_TOP - 6);

  const width = PAGE.w - PAGE.m * 2;
  const xs = [PAGE.m];
  for (const f of TABLE_COLS) xs.push(xs[xs.length - 1] + f * width);
  const right = xs[xs.length - 1];

  doc.setFont('helvetica', 'bold');
  for (const b of BLOCKS) {
    const x0 = xs[b.from];
    const x1 = xs[b.from + 3];
    doc.setFillColor(0);
    doc.rect(x0, TABLE_TOP, x1 - x0, GROUP_H, 'F');
    doc.setTextColor(255);
    doc.setFontSize(8);
    doc.text(b.title, (x0 + x1) / 2, TABLE_TOP + 10, { align: 'center' });
    doc.setTextColor(0);
    doc.setFontSize(6.5);
    b.subs.forEach((label, i) => {
      const c = b.from + i;
      if (i === 1) doc.text(label.toUpperCase(), xs[c] + 4, TABLE_TOP + GROUP_H + 9);
      else doc.text(label.toUpperCase(), (xs[c] + xs[c + 1]) / 2, TABLE_TOP + GROUP_H + 9, { align: 'center' });
    });
  }
  doc.text('#', (xs[0] + xs[1]) / 2, TABLE_TOP + GROUP_H + 9, { align: 'center' });

  const rowsTop = TABLE_TOP + GROUP_H + SUB_H;
  doc.setLineWidth(1.5);
  doc.line(PAGE.m, rowsTop, right, rowsTop);

  const rowH = Math.min(22, (TABLE_BOTTOM - rowsTop) / order.length);
  const rowsBottom = rowsTop + rowH * order.length;

  order.forEach((entry, i) => {
    const top = rowsTop + rowH * i;
    const mid = top + rowH / 2 + 3.5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(String(i + 1), (xs[0] + xs[1]) / 2, mid, { align: 'center' });
    if (entry) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.text(entry.numero, (xs[1] + xs[2]) / 2, mid, { align: 'center' });
      doc.text(fitText(doc, entry.nombre, xs[3] - xs[2] - 8), xs[2] + 4, mid);
      doc.setFont('helvetica', 'bold');
      doc.text(entry.pos, (xs[3] + xs[4]) / 2, mid, { align: 'center' });
    }
    doc.setDrawColor(GRAY.line);
    doc.setLineWidth(0.5);
    doc.line(PAGE.m, top + rowH, right, top + rowH);
  });

  doc.setDrawColor(GRAY.line);
  doc.setLineWidth(0.4);
  for (let c = 2; c < xs.length - 1; c++) {
    if ((c - 1) % 3 !== 0) doc.line(xs[c], rowsTop, xs[c], rowsBottom);
  }
  doc.setDrawColor(0);
  doc.setLineWidth(1.5);
  for (const c of [1, 4, 7, 10]) doc.line(xs[c], TABLE_TOP + GROUP_H, xs[c], rowsBottom);

  return rowsBottom;
};

const drawBench = (doc, bench, top) => {
  sectionLabel(doc, 'Banca', top + 14);
  doc.setFontSize(9);
  const maxX = PAGE.w - PAGE.m;
  let x = PAGE.m;
  let y = top + 27;
  if (bench.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.text('—', x, y);
    return;
  }
  for (const p of bench) {
    const num = p.numero === NO_NUMBER ? '' : `#${p.numero} `;
    doc.setFont('helvetica', 'bold');
    const numW = num ? doc.getTextWidth(num) : 0;
    doc.setFont('helvetica', 'normal');
    const itemW = numW + doc.getTextWidth(p.nombre);
    if (x + itemW > maxX && x > PAGE.m) {
      x = PAGE.m;
      y += 12;
    }
    if (num) {
      doc.setFont('helvetica', 'bold');
      doc.text(num, x, y);
      doc.setFont('helvetica', 'normal');
    }
    doc.text(p.nombre, x + numW, y);
    x += itemW + 16;
  }
};

const drawFooter = doc => {
  const y = PAGE.h - PAGE.m;
  doc.setDrawColor(GRAY.line);
  doc.setLineWidth(0.5);
  doc.line(PAGE.m, y - 12, PAGE.w - PAGE.m, y - 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(GRAY.text);
  doc.text('My Softball Club', PAGE.m, y);
  doc.text('Mánager: ____________________', PAGE.w - PAGE.m, y, { align: 'right' });
  doc.setTextColor(0);
};

export const createLineupPdfFile = async ({ rows, game, teamName }) => {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'pt', format: 'letter', orientation: 'portrait' });
  const sheet = buildLineupSheet((rows || []).map(r => ({ ...r, nombre: toWinAnsi(r.nombre) })));
  const printableGame = {
    ...game,
    equipo_contrario: toWinAnsi(game.equipo_contrario),
    lugar: toWinAnsi(game.lugar),
  };

  drawHeader(doc, { game: printableGame, teamName: toWinAnsi(teamName) });
  drawField(doc, sheet.field);
  const tableBottom = drawOrderTable(doc, sheet.order);
  drawBench(doc, sheet.bench, tableBottom);
  drawFooter(doc);

  return new File([doc.output('blob')], lineupPdfFileName(game), { type: 'application/pdf' });
};
