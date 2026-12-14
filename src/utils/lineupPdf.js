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
