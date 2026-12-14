import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  DndContext,
  PointerSensor,
  TouchSensor,
  KeyboardSensor,
  useSensor,
  useSensors,
  closestCenter,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { formatGameDate } from '../../utils/dateFormat';
import { createLineupPdfFile, preloadLineupPdf } from '../../utils/lineupPdf';

const MAX_BATTING_ORDER = 10;

const POSITION_LABELS = {
  BD: 'BD – Bateador Designado',
  CD: 'CD – Corredor Designado',
};

// Render-prop wrapper around useSortable. Hands the consumer the props it
// needs to bind the row container, the drag handle (activator) and to react
// to the drag state. `id` must be unique among siblings inside SortableContext.
const SortableRow = ({ id, disabled, children }) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 20 : undefined,
  };

  const handleProps = {
    ref: setActivatorNodeRef,
    attrs: attributes,
    listeners,
  };

  return children({ setNodeRef, style, isDragging, handleProps });
};

const LineupModal = ({
  show,
  game,
  players,
  attendingPlayerIds,
  onClose,
  onFetchLineup,
  onSave,
  onOpenSubstitution,
  gameFinalizationStatus,
  refreshKey = 0,
  teamName = 'Mi Equipo',
}) => {
  const [lineupRows, setLineupRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [lineupFromDB, setLineupFromDB] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [subMsg, setSubMsg] = useState(null);
  const [sharing, setSharing] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const prevRefreshKey = useRef(refreshKey);

  // Sensors: small distance/delay activation so a tap never starts a drag
  // (and the browser long-press context-menu never fires on the handle).
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 120, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useEffect(() => {
    if (show && game) loadLineup();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, game]);

  useEffect(() => {
    if (!show) {
      setLineupRows([]);
      setEditMode(false);
      setSubMsg(null);
      setSaveError(null);
      setLineupFromDB(false);
    }
  }, [show]);

  useEffect(() => {
    if (show) preloadLineupPdf().catch(() => {});
  }, [show]);

  // Recargar lineup cuando se registre una sustitución
  useEffect(() => {
    if (refreshKey !== prevRefreshKey.current) {
      prevRefreshKey.current = refreshKey;
      if (show && game) {
        loadLineup();
        setSubMsg('✅ Sustitución registrada');
        setTimeout(() => setSubMsg(null), 4000);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  const loadLineup = async () => {
    setLoading(true);
    const data = await onFetchLineup(game.id);

    if (data.length > 0) {
      setLineupFromDB(true);
      setLineupRows(
        data.map(entry => ({
          jugador_id: entry.jugadores.id,
          nombre: entry.jugadores.nombre,
          numero: entry.jugadores.numero,
          orden_bateo: entry.orden_bateo,
          posicion_campo: entry.posicion_campo,
          es_titular: entry.es_titular,
          activo: entry.activo,
          batea_por_id: entry.batea_por_id || null,
          batea_por_nombre: entry.batea_por_id
            ? (players.find(p => p.id === entry.batea_por_id)?.nombre || '')
            : '',
        }))
      );
    } else if (attendingPlayerIds != null && attendingPlayerIds.length > 0) {
      setLineupFromDB(false);
      const attending = players
        .filter(p => attendingPlayerIds.includes(p.id))
        .sort((a, b) => (a.numero || 999) - (b.numero || 999));

      setLineupRows(
        attending.map((p, idx) => ({
          jugador_id: p.id,
          nombre: p.nombre,
          numero: p.numero,
          orden_bateo: idx < MAX_BATTING_ORDER ? idx + 1 : null,
          posicion_campo: 'P',
          es_titular: idx < MAX_BATTING_ORDER,
          activo: true,
          batea_por_id: null,
          batea_por_nombre: '',
        }))
      );
    }

    setLoading(false);
  };

  // Recalculate es_titular and orden_bateo after any reorder.
  // BD players with a batea_por target keep their inherited orden_bateo.
  const recalcOrder = rows => {
    let counter = 1;
    return rows.map(row => {
      if (!row.activo) return row;
      if (row.posicion_campo === 'BD' && row.batea_por_id) return row;
      if (counter <= MAX_BATTING_ORDER) {
        return { ...row, es_titular: true, orden_bateo: counter++ };
      }
      return { ...row, es_titular: false, orden_bateo: null };
    });
  };

  const addRow = () => {
    const starterCount = lineupRows.filter(r => r.es_titular && r.activo).length;
    const isTitular = starterCount < MAX_BATTING_ORDER;
    setLineupRows(prev => [
      ...prev,
      {
        jugador_id: '',
        nombre: '',
        numero: '',
        orden_bateo: isTitular ? starterCount + 1 : null,
        posicion_campo: 'P',
        es_titular: isTitular,
        activo: true,
        batea_por_id: null,
        batea_por_nombre: '',
      },
    ]);
  };

  const removeRow = index => {
    setLineupRows(prev => recalcOrder(prev.filter((_, i) => i !== index)));
  };

  const updateRow = (index, field, value) => {
    setLineupRows(prev =>
      prev.map((row, i) => {
        if (i !== index) return row;
        if (field === 'jugador_id') {
          const player = players.find(p => String(p.id) === value);
          return { ...row, jugador_id: value, nombre: player?.nombre || '', numero: player?.numero || '' };
        }
        if (field === 'posicion_campo' && row.posicion_campo === 'BD' && value !== 'BD') {
          // Changing away from BD: clear the batea_por association
          return { ...row, posicion_campo: value, batea_por_id: null, batea_por_nombre: '' };
        }
        if (field === 'batea_por_id') {
          if (!value) {
            return { ...row, batea_por_id: null, batea_por_nombre: '', es_titular: true };
          }
          const target = prev.find(r => String(r.jugador_id) === value);
          return {
            ...row,
            batea_por_id: value,
            batea_por_nombre: target?.nombre || '',
            orden_bateo: target?.orden_bateo ?? null,
            es_titular: false,
          };
        }
        return { ...row, [field]: value };
      })
    );
  };

  // Drag-and-drop — all active rows participate
  const canDrag = row => !gameFinalizationStatus && row.activo;

  const handleDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return;
    const oldIndex = Number(active.id);
    const newIndex = Number(over.id);
    setLineupRows(prev => recalcOrder(arrayMove(prev, oldIndex, newIndex)));
  };

  const handleSave = async () => {
    const validRows = lineupRows.filter(r => r.jugador_id && r.posicion_campo);
    if (validRows.length === 0) {
      setSaveError('El lineup no puede estar vacío. Agrega al menos un jugador.');
      return;
    }
    setSaveError(null);
    setSaving(true);
    await onSave(game.id, game.equipo_id, validRows);
    setSaving(false);
    setLineupFromDB(true);
  };

  // Build render list: starters in order, then banco separator, then bench.
  // In-game subs appear indented below the player they replaced (activo=false).
  // BD players with batea_por_id appear in the bench section (available for sub).
  const renderRows = useMemo(() => {
    const isBDWithTarget = r => r.posicion_campo === 'BD' && r.batea_por_id;
    const hasInGameSubs = lineupRows.some(
      r => !r.es_titular && r.orden_bateo != null && !isBDWithTarget(r)
    );

    const indexed = lineupRows.map((r, i) => ({ ...r, originalIndex: i }));
    const starters = indexed
      .filter(r => r.es_titular)
      .sort((a, b) => (a.orden_bateo || 0) - (b.orden_bateo || 0));
    // Only active players with no batting order (excludes already-entered bench players)
    const bench = indexed.filter(
      r => !r.es_titular && r.orden_bateo == null && !isBDWithTarget(r) && r.activo
    );
    const inGameSubs = indexed.filter(
      r => !r.es_titular && r.orden_bateo != null && !isBDWithTarget(r)
    );
    // BD players always appear in bench section (available for substitution)
    const bdPlayers = indexed.filter(r => isBDWithTarget(r));

    const result = [];
    const usedIdx = new Set();

    for (const starter of starters) {
      result.push({ ...starter, indent: false, showBancoSep: false });

      // BD players batting for this starter → appear right below them, indented
      const linkedBD = bdPlayers.filter(
        r => String(r.batea_por_id) === String(starter.jugador_id)
      );
      for (const bd of linkedBD) {
        result.push({ ...bd, indent: true, showBancoSep: false, isBD: true });
      }

      // In-game subs under an inactive starter
      if (hasInGameSubs && !starter.activo) {
        const linked = inGameSubs.filter(s => s.orden_bateo === starter.orden_bateo);
        for (const sub of linked) {
          result.push({ ...sub, indent: true, showBancoSep: false });
          usedIdx.add(sub.originalIndex);
        }
      }
    }

    // Remaining in-game subs without a matched starter (edge case)
    for (const sub of inGameSubs) {
      if (!usedIdx.has(sub.originalIndex)) bench.push(sub);
    }

    // Banco section: only regular bench (BD players are now inline)
    let firstBench = true;
    for (const row of bench) {
      result.push({ ...row, indent: false, showBancoSep: firstBench });
      firstBench = false;
    }

    return result;
  }, [lineupRows]);

  // Move a row one slot up/down through render order.
  // Skips rows that aren't draggable (inactive / finalized) so the visible
  // result mirrors what a drag-and-drop swap would produce.
  const findNeighborOriginalIndex = (originalIndex, direction) => {
    const renderIdx = renderRows.findIndex(r => r.originalIndex === originalIndex);
    if (renderIdx < 0) return null;
    const step = direction === 'up' ? -1 : 1;
    for (let i = renderIdx + step; i >= 0 && i < renderRows.length; i += step) {
      if (canDrag(renderRows[i])) return renderRows[i].originalIndex;
    }
    return null;
  };

  const moveByOne = (originalIndex, direction) => {
    const target = findNeighborOriginalIndex(originalIndex, direction);
    if (target == null) return;
    setLineupRows(prev => recalcOrder(arrayMove(prev, originalIndex, target)));
  };

  if (!show || !game) return null;

  const selectablePlayers =
    attendingPlayerIds != null
      ? players.filter(p => attendingPlayerIds.includes(p.id))
      : players;

  const activeLineup = lineupRows.filter(r => r.activo && r.es_titular);
  const usedPlayerIds = new Set(lineupRows.map(r => String(r.jugador_id)));
  const hasSubs = lineupRows.some(r => !r.es_titular);

  // Detect duplicate field positions among active players (excludes DH/BD/CD)
  const FIELD_POSITIONS = new Set(['P','C','1B','2B','3B','SS','LF','CLF','CRF','RF']);
  const posCount = {};
  for (const r of lineupRows) {
    if (r.activo && r.jugador_id && FIELD_POSITIONS.has(r.posicion_campo)) {
      posCount[r.posicion_campo] = (posCount[r.posicion_campo] || []);
      posCount[r.posicion_campo].push(r.nombre || r.jugador_id);
    }
  }
  const duplicatePositions = Object.entries(posCount).filter(([, names]) => names.length > 1);
  const colSpan = gameFinalizationStatus ? 4 : 6;

  const handleSharePdf = async () => {
    setExportingPdf(true);
    setSaveError(null);
    try {
      const file = await createLineupPdfFile({ rows: lineupRows, game, teamName });
      const download = () => {
        const url = URL.createObjectURL(file);
        const a = document.createElement('a');
        a.href = url;
        a.download = file.name;
        a.click();
        URL.revokeObjectURL(url);
        setSubMsg('📥 PDF guardado');
        setTimeout(() => setSubMsg(null), 3000);
      };
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: `Lineup vs ${game.equipo_contrario}` });
        } catch (err) {
          if (err?.name === 'AbortError') return;
          // WebKit rejects share() once the click's user activation expires (slow first jsPDF load).
          if (err?.name === 'NotAllowedError') download();
          else throw err;
        }
      } else {
        download();
      }
    } catch (err) {
      setSaveError('No se pudo generar el PDF: ' + err.message);
    } finally {
      setExportingPdf(false);
    }
  };

  const handleShareImage = async () => {
    setSharing(true);
    try {
      const titulares = lineupRows
        .filter(r => r.es_titular && r.activo)
        .sort((a, b) => (a.orden_bateo || 99) - (b.orden_bateo || 99));
      const suplentes = lineupRows.filter(r => !r.es_titular || !r.activo);

      const fecha = formatGameDate(game.fecha_partido, 'es-MX', {
        day: '2-digit', month: 'long', year: 'numeric',
      });

      // ── Canvas dimensions ──────────────────────────────────────────
      const SCALE = 2;          // retina
      const W = 480;
      const PAD = 20;
      const ROW_H = 38;
      const SEC_H = 30;         // section header height
      const HEADER_H = 90;
      const FOOTER_H = 36;

      const numRows = titulares.length + (suplentes.length > 0 ? suplentes.length : 0);
      const numSections = suplentes.length > 0 ? 2 : 1;
      const H = HEADER_H + numSections * SEC_H + numRows * ROW_H + FOOTER_H + PAD;

      const canvas = document.createElement('canvas');
      canvas.width = W * SCALE;
      canvas.height = H * SCALE;
      const ctx = canvas.getContext('2d');
      ctx.scale(SCALE, SCALE);

      // ── Helpers ────────────────────────────────────────────────────
      const roundRect = (x, y, w, h, r) => {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.lineTo(x + w - r, y);
        ctx.quadraticCurveTo(x + w, y, x + w, y + r);
        ctx.lineTo(x + w, y + h - r);
        ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
        ctx.lineTo(x + r, y + h);
        ctx.quadraticCurveTo(x, y + h, x, y + h - r);
        ctx.lineTo(x, y + r);
        ctx.quadraticCurveTo(x, y, x + r, y);
        ctx.closePath();
      };

      // ── Background ─────────────────────────────────────────────────
      ctx.fillStyle = '#111827';   // gray-900
      ctx.fillRect(0, 0, W, H);

      // top accent bar
      ctx.fillStyle = '#16a34a';   // green-600
      ctx.fillRect(0, 0, W, 4);

      // ── Header ─────────────────────────────────────────────────────
      ctx.fillStyle = '#1f2937';   // gray-800
      ctx.fillRect(0, 4, W, HEADER_H - 4);

      // baseball icon area (left circle)
      ctx.fillStyle = '#166534';   // green-800
      roundRect(PAD, 18, 44, 44, 8);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 26px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('⚾', PAD + 22, 40);

      // Title
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 20px system-ui, sans-serif';
      ctx.fillText('LINEUP', PAD + 56, 30);

      ctx.fillStyle = '#9ca3af';   // gray-400
      ctx.font = '13px system-ui, sans-serif';
      ctx.fillText(`vs ${game.equipo_contrario}`, PAD + 56, 50);
      ctx.fillText(`📅 ${fecha}`, PAD + 56, 68);

      // divider
      ctx.strokeStyle = '#374151'; // gray-700
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, HEADER_H);
      ctx.lineTo(W, HEADER_H);
      ctx.stroke();

      // ── Draw rows ──────────────────────────────────────────────────
      let y = HEADER_H;

      const drawSectionHeader = (label, bgColor, textColor) => {
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, y, W, SEC_H);
        ctx.fillStyle = textColor;
        ctx.font = 'bold 11px system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label.toUpperCase(), PAD, y + SEC_H / 2);
        y += SEC_H;
      };

      const drawRow = (index, row, isBench) => {
        // alternating row bg
        ctx.fillStyle = index % 2 === 0 ? '#1f2937' : '#111827';
        ctx.fillRect(0, y, W, ROW_H);

        ctx.textBaseline = 'middle';
        const midY = y + ROW_H / 2;

        if (!isBench) {
          // batting order number
          ctx.fillStyle = '#6b7280';  // gray-500
          ctx.font = '12px system-ui, sans-serif';
          ctx.textAlign = 'right';
          ctx.fillText(String(row.orden_bateo || ''), PAD + 20, midY);

          // jersey number badge
          ctx.fillStyle = '#92400e';  // amber-800
          roundRect(PAD + 26, y + 8, 30, ROW_H - 16, 4);
          ctx.fill();
          ctx.fillStyle = '#fde68a';  // amber-200
          ctx.font = 'bold 11px system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(row.numero != null ? `#${row.numero}` : '—', PAD + 41, midY);

          // name
          ctx.fillStyle = '#f9fafb';
          ctx.font = '14px system-ui, sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText(row.nombre || '—', PAD + 64, midY);

          // position badge
          if (row.posicion_campo) {
            const posX = W - PAD - 36;
            ctx.fillStyle = '#881337';  // rose-900
            roundRect(posX, y + 10, 34, ROW_H - 20, 4);
            ctx.fill();
            ctx.fillStyle = '#fecdd3';  // rose-200
            ctx.font = 'bold 11px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(row.posicion_campo, posX + 17, midY);
          }
        } else {
          // bench player: bullet + jersey + name
          ctx.fillStyle = '#6b7280';
          ctx.font = '14px system-ui, sans-serif';
          ctx.textAlign = 'left';
          ctx.fillText('•', PAD + 4, midY);

          ctx.fillStyle = '#9ca3af';
          ctx.font = '12px system-ui, sans-serif';
          const numStr = row.numero != null ? `#${row.numero}` : '';
          ctx.fillText(numStr, PAD + 20, midY);

          ctx.fillStyle = '#d1d5db';
          ctx.font = '14px system-ui, sans-serif';
          ctx.fillText(row.nombre || '—', PAD + 52, midY);

          // show state (relevado / sustituto)
          if (!row.activo) {
            ctx.fillStyle = '#ef4444';
            ctx.font = 'italic 11px system-ui, sans-serif';
            ctx.textAlign = 'right';
            ctx.fillText('relevado', W - PAD, midY);
          }
        }

        // bottom row border
        ctx.strokeStyle = '#1f2937';
        ctx.lineWidth = 0.5;
        ctx.beginPath();
        ctx.moveTo(PAD, y + ROW_H);
        ctx.lineTo(W - PAD, y + ROW_H);
        ctx.stroke();

        y += ROW_H;
      };

      // Titulares
      drawSectionHeader('Titulares', '#052e16', '#4ade80');  // green-950 / green-400
      titulares.forEach((row, i) => drawRow(i, row, false));

      // Suplentes / Banca
      if (suplentes.length > 0) {
        drawSectionHeader('Banca', '#1f2937', '#9ca3af');
        suplentes.forEach((row, i) => drawRow(i, row, true));
      }

      // ── Footer ─────────────────────────────────────────────────────
      y = H - FOOTER_H;
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(0, y, W, FOOTER_H);
      ctx.strokeStyle = '#374151';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
      ctx.fillStyle = '#6b7280';
      ctx.font = '11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('My Softball Club', W / 2, y + FOOTER_H / 2);

      // ── Share ──────────────────────────────────────────────────────
      canvas.toBlob(async blob => {
        const fileName = `lineup-${game.equipo_contrario.replace(/\s+/g, '_')}.png`;
        const file = new File([blob], fileName, { type: 'image/png' });

        const canShareFiles = navigator.canShare?.({ files: [file] });
        if (navigator.share && canShareFiles) {
          try {
            await navigator.share({
              files: [file],
              title: `Lineup vs ${game.equipo_contrario}`,
            });
          } catch (_) { /* user cancelled */ }
        } else {
          // Fallback: download the image
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fileName;
          a.click();
          URL.revokeObjectURL(url);
          setSubMsg('📥 Imagen guardada');
          setTimeout(() => setSubMsg(null), 3000);
        }
      }, 'image/png');
    } catch (err) {
      setSaveError('No se pudo generar la imagen: ' + err.message);
    } finally {
      setSharing(false);
    }
  };


  return (
    <div className='fixed inset-0 modal-overlay flex items-center justify-center z-50'>
      <div className='bg-neutral-900 border border-gray-600 rounded-lg w-full max-w-3xl mx-4 modal-container'>
        {/* Header */}
        <div className='modal-header p-6 border-b border-gray-600'>
          <div className='flex justify-between items-center'>
            <div>
              <h2 className='text-xl font-semibold text-white'>Lineup</h2>
              <p className='text-sm text-gray-400 mt-1'>
                vs {game.equipo_contrario} —{' '}
                {formatGameDate(game.fecha_partido)}
              </p>
            </div>
            <button onClick={onClose} className='text-gray-400 hover:text-white text-2xl' title='Cerrar lineup'>
              ×
            </button>
          </div>
        </div>

        {/* Content */}
        <div className='modal-content p-6'>
          {loading ? (
            <div className='flex flex-col items-center justify-center py-10 gap-3'>
              <svg
                className='animate-spin h-8 w-8 text-blue-400'
                xmlns='http://www.w3.org/2000/svg'
                fill='none'
                viewBox='0 0 24 24'
              >
                <circle
                  className='opacity-25'
                  cx='12'
                  cy='12'
                  r='10'
                  stroke='currentColor'
                  strokeWidth='4'
                />
                <path
                  className='opacity-75'
                  fill='currentColor'
                  d='M4 12a8 8 0 018-8v8z'
                />
              </svg>
              <span className='text-gray-400 text-sm'>Cargando lineup...</span>
            </div>
          ) : (
            <>
              {/* Aviso sin asistencia */}
              {!gameFinalizationStatus &&
                attendingPlayerIds != null &&
                selectablePlayers.length === 0 && (
                  <div className='mb-4 p-3 bg-yellow-900 border border-yellow-600 rounded text-yellow-200 text-sm'>
                    ⚠️ No hay jugadores con asistencia registrada. Registra la asistencia antes de armar el lineup.
                  </div>
                )}

              {/* Mensaje de sustitución */}
              {subMsg && (
                <div className='mb-4 p-3 bg-green-900 border border-green-600 rounded text-green-200 text-sm'>
                  {subMsg}
                </div>
              )}

              {/* Error al guardar */}
              {saveError && (
                <div className='mb-4 p-3 bg-red-900 border border-red-600 rounded text-red-200 text-sm'>
                  ⛔ {saveError}
                </div>
              )}

              {/* Aviso posiciones duplicadas */}
              {duplicatePositions.length > 0 && (
                <div className='mb-4 p-3 bg-orange-900 border border-orange-600 rounded text-orange-200 text-sm'>
                  ⚠️ Posición duplicada en el campo:{' '}
                  {duplicatePositions.map(([pos, names]) => (
                    <span key={pos} className='font-semibold'>
                      {pos} ({names.join(', ')})
                    </span>
                  )).reduce((a, b) => [a, ', ', b])}
                  . Mueve uno de ellos a otra posición.
                </div>
              )}

              {/* Tabla */}
              {renderRows.length === 0 ? (
                <div className='text-center text-gray-500 py-8'>
                  No hay lineup registrado para este partido.
                </div>
              ) : (
                <>
                  {!gameFinalizationStatus && (!hasSubs || editMode) && (
                    <p className='text-xs text-gray-500 mb-2'>
                      Arrastra las filas o usa los botones ▲/▼ para reordenar.
                    </p>
                  )}
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleDragEnd}
                  >
                    <SortableContext
                      items={renderRows.map(r => r.originalIndex)}
                      strategy={verticalListSortingStrategy}
                    >
                      <div className='space-y-1'>
                        {/* Encabezado sección Titulares */}
                        <div className='bg-green-900/20 rounded px-2 py-1'>
                          <span className='text-xs font-semibold text-green-400 uppercase tracking-wide'>
                            Titulares
                          </span>
                        </div>
                        {renderRows.map(row => {
                          const dragEnabled = (!hasSubs || editMode) && canDrag(row);
                          const canMoveUp = dragEnabled && findNeighborOriginalIndex(row.originalIndex, 'up') != null;
                          const canMoveDown = dragEnabled && findNeighborOriginalIndex(row.originalIndex, 'down') != null;
                          return (
                            <React.Fragment key={row.originalIndex}>
                              {row.showBancoSep && (
                                <div className='bg-gray-800/60 rounded px-2 py-1 mt-1'>
                                  <span className='text-xs font-semibold text-gray-400 uppercase tracking-wide'>
                                    Banca
                                  </span>
                                </div>
                              )}
                              <SortableRow id={row.originalIndex} disabled={!dragEnabled}>
                                {({ setNodeRef, style, isDragging, handleProps }) => (
                                  <div
                                    ref={setNodeRef}
                                    style={style}
                                    className={[
                                      'rounded-lg border border-gray-700 p-2 transition-colors',
                                      !row.activo ? 'opacity-50' : '',
                                      isDragging
                                        ? 'bg-blue-900/40 shadow-lg ring-1 ring-blue-500'
                                        : row.isBD
                                          ? 'bg-purple-900/20'
                                          : 'bg-gray-800/40',
                                    ].join(' ')}
                                  >
                                    {/* Fila: handle + turno + jugador + posición + ↑↓ + eliminar */}
                                    <div className='flex items-center gap-2'>
                                      {!gameFinalizationStatus && (
                                        <span className='w-6 shrink-0 text-center'>
                                          {dragEnabled && (
                                            <button
                                              type='button'
                                              ref={handleProps.ref}
                                              {...handleProps.attrs}
                                              {...handleProps.listeners}
                                              className='text-gray-500 hover:text-gray-300 active:cursor-grabbing select-none text-lg leading-none p-1 -m-1 touch-none'
                                              style={{ touchAction: 'none' }}
                                              title='Arrastrar para reordenar'
                                              aria-label='Arrastrar para reordenar'
                                            >
                                              ⠿
                                            </button>
                                          )}
                                        </span>
                                      )}
                                      <span className='font-mono text-white text-sm w-5 shrink-0 text-center'>
                                        {row.orden_bateo ?? '—'}
                                      </span>
                                      <div className='flex-1 min-w-0'>
                                        {row.indent && (
                                          <span className='text-gray-500 mr-1'>↳</span>
                                        )}
                                        {row.jugador_id ? (
                                          <span className={`text-sm ${!row.activo ? 'line-through text-gray-500' : 'text-white'}`}>
                                            {row.numero ? `#${row.numero} ` : ''}
                                            {row.nombre}
                                          </span>
                                        ) : (
                                          <select
                                            value={row.jugador_id}
                                            onChange={e => updateRow(row.originalIndex, 'jugador_id', e.target.value)}
                                            className='p-1 bg-gray-800 border border-gray-600 rounded text-white text-sm w-full'
                                          >
                                            <option value=''>Seleccionar...</option>
                                            {players
                                              .filter(p => {
                                                const pid = String(p.id);
                                                const hasAttendance = selectablePlayers.some(sp => String(sp.id) === pid);
                                                return hasAttendance && !usedPlayerIds.has(pid);
                                              })
                                              .map(p => (
                                                <option key={p.id} value={p.id}>
                                                  {p.numero ? `#${p.numero} ` : ''}
                                                  {p.nombre}
                                                </option>
                                              ))}
                                          </select>
                                        )}
                                        {!row.activo && (
                                          <span className='ml-1 text-red-400 text-xs'>(relevado)</span>
                                        )}
                                      </div>
                                      {/* Posición inline */}
                                      {gameFinalizationStatus ? (
                                        <span className='text-gray-300 font-mono text-xs shrink-0 bg-gray-700 px-1.5 py-0.5 rounded'>
                                          {POSITION_LABELS[row.posicion_campo] ?? row.posicion_campo}
                                        </span>
                                      ) : (
                                        <select
                                          value={row.posicion_campo}
                                          onChange={e => updateRow(row.originalIndex, 'posicion_campo', e.target.value)}
                                          className='p-0.5 bg-gray-800 border border-gray-600 rounded text-white text-xs shrink-0'
                                        >
                                          <optgroup label='Campo'>
                                            {['P', 'C', '1B', '2B', '3B', 'SS', 'LF', 'CLF', 'CRF', 'RF'].map(pos => (
                                              <option key={pos} value={pos}>{pos}</option>
                                            ))}
                                          </optgroup>
                                          <optgroup label='Designados'>
                                            <option value='DH'>DH</option>
                                            <option value='BD'>BD</option>
                                            <option value='CD'>CD</option>
                                          </optgroup>
                                        </select>
                                      )}
                                      {!gameFinalizationStatus && dragEnabled && (
                                        <div className='flex flex-col shrink-0 -my-1'>
                                          <button
                                            type='button'
                                            onClick={() => moveByOne(row.originalIndex, 'up')}
                                            disabled={!canMoveUp}
                                            className='text-gray-300 hover:text-white disabled:text-gray-700 disabled:cursor-not-allowed text-xs leading-none px-1.5 py-0.5'
                                            title='Mover arriba'
                                            aria-label='Mover arriba'
                                          >
                                            ▲
                                          </button>
                                          <button
                                            type='button'
                                            onClick={() => moveByOne(row.originalIndex, 'down')}
                                            disabled={!canMoveDown}
                                            className='text-gray-300 hover:text-white disabled:text-gray-700 disabled:cursor-not-allowed text-xs leading-none px-1.5 py-0.5'
                                            title='Mover abajo'
                                            aria-label='Mover abajo'
                                          >
                                            ▼
                                          </button>
                                        </div>
                                      )}
                                      {!gameFinalizationStatus && (
                                        <button
                                          onClick={() => removeRow(row.originalIndex)}
                                          className='text-red-400 hover:text-red-300 text-xs shrink-0 px-1'
                                          title='Quitar jugador'
                                        >
                                          ✕
                                        </button>
                                      )}
                                    </div>
                                    {/* BD: selector "batea por" (solo aplica a jugadores BD) */}
                                    {row.posicion_campo === 'BD' && (
                                      <div className={`flex items-center gap-2 mt-1 ${!gameFinalizationStatus ? 'pl-12' : 'pl-7'}`}>
                                        {!gameFinalizationStatus ? (
                                          <select
                                            value={row.batea_por_id || ''}
                                            onChange={e => updateRow(row.originalIndex, 'batea_por_id', e.target.value)}
                                            className='p-1 bg-purple-900 border border-purple-600 rounded text-purple-200 text-xs'
                                          >
                                            <option value=''>Batea por...</option>
                                            {lineupRows
                                              .filter(r =>
                                                r.jugador_id &&
                                                r.es_titular &&
                                                String(r.jugador_id) !== String(row.jugador_id)
                                              )
                                              .map(r => (
                                                <option key={r.jugador_id} value={r.jugador_id}>
                                                  {r.numero ? `#${r.numero} ` : ''}{r.nombre}
                                                </option>
                                              ))}
                                          </select>
                                        ) : row.batea_por_id ? (
                                          <span className='text-purple-400 text-xs'>
                                            por: {row.batea_por_nombre || `#${row.batea_por_id}`}
                                          </span>
                                        ) : null}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </SortableRow>
                            </React.Fragment>
                          );
                        })}
                      </div>
                    </SortableContext>
                  </DndContext>
                </>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className='p-4 border-t border-gray-600 flex flex-col gap-3'>
          {/* Fila 1: acciones de edición */}
          {!gameFinalizationStatus && (
            <div className='flex flex-wrap items-center gap-2'>
              <button onClick={addRow} className='btn-sm btn-primary'>
                + Agregar
              </button>
              {activeLineup.length > 0 && (
                <button
                  onClick={() => {
                    if (!lineupFromDB) {
                      setSaveError('Guarda el lineup antes de registrar una sustitución.');
                      return;
                    }
                    setSaveError(null);
                    onOpenSubstitution(activeLineup);
                  }}
                  className='btn-sm bg-yellow-600 text-white hover:bg-yellow-700'
                >
                  ⇄ Sustitución
                </button>
              )}
              {hasSubs && (
                <button
                  onClick={() => setEditMode(prev => !prev)}
                  className={`btn-sm transition-colors ${editMode ? 'bg-orange-600 hover:bg-orange-700 text-white' : 'bg-gray-700 hover:bg-gray-600 text-gray-300'}`}
                >
                  {editMode ? '✓ Terminar edición' : '✎ Editar orden'}
                </button>
              )}
            </div>
          )}
          {/* Fila 2: cancelar / guardar */}
          <div className='flex justify-end gap-2'>
            {activeLineup.length > 0 && (
              <button
                onClick={handleSharePdf}
                disabled={exportingPdf}
                className='btn btn-secondary mr-auto'
              >
                {exportingPdf ? 'Generando...' : '📄 PDF'}
              </button>
            )}
            <button onClick={onClose} className='btn btn-secondary'>
              {gameFinalizationStatus ? 'Cerrar' : 'Cancelar'}
            </button>
            {!gameFinalizationStatus && (
              <button
                onClick={handleSave}
                disabled={saving}
                className='btn bg-green-600 text-white hover:bg-green-700'
              >
                {saving && (
                  <svg
                    className='animate-spin h-4 w-4 text-white'
                    xmlns='http://www.w3.org/2000/svg'
                    fill='none'
                    viewBox='0 0 24 24'
                  >
                    <circle className='opacity-25' cx='12' cy='12' r='10' stroke='currentColor' strokeWidth='4' />
                    <path className='opacity-75' fill='currentColor' d='M4 12a8 8 0 018-8v8z' />
                  </svg>
                )}
                {saving ? 'Guardando...' : 'Guardar Lineup'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default LineupModal;
