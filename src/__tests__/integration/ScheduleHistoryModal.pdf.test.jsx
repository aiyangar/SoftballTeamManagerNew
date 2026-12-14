import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ScheduleHistoryModal from '../../components/Modals/ScheduleHistoryModal';
import { createLineupPdfFile } from '../../utils/lineupPdf';
import { shareOrDownloadFile } from '../../utils/shareFile';
import { mockPlayers, mockGame, mockGameDetailsData, mockPaymentTotals } from '../../test/fixtures';

vi.mock('../../utils/lineupPdf', async importOriginal => ({
  ...(await importOriginal()),
  createLineupPdfFile: vi.fn(),
}));
vi.mock('../../utils/shareFile', () => ({ shareOrDownloadFile: vi.fn() }));

const pdfFile = new File(['x'], 'lineup.pdf', { type: 'application/pdf' });

const buildProps = overrides => ({
  showModal: true,
  selectedGame: mockGame,
  paymentTotals: mockPaymentTotals,
  gameDetailsData: mockGameDetailsData,
  onClose: vi.fn(),
  onEditGame: vi.fn(),
  onDeleteGame: vi.fn(),
  gameFinalizationStatus: false,
  onOpenPaymentForm: vi.fn(),
  players: mockPlayers,
  attendance: {},
  onAttendanceChange: vi.fn(),
  onRecordAttendance: vi.fn().mockResolvedValue(true),
  onLoadExistingAttendance: vi.fn().mockResolvedValue(true),
  onReloadDetails: vi.fn(),
  onViewPlayerHistory: vi.fn(),
  onOpenScoreForm: vi.fn(),
  onOpenLineup: vi.fn(),
  ...overrides,
});

const openLineupAccordion = async user => {
  const header = screen.getByText(/Lineup \(\d+ jugadores\)/i).closest('div[class]');
  await user.click(header);
};

beforeEach(() => {
  createLineupPdfFile.mockReset().mockResolvedValue(pdfFile);
  shareOrDownloadFile.mockReset().mockResolvedValue('shared');
});

describe('ScheduleHistoryModal — exportar lineup en PDF', () => {
  it('generates the PDF from the game lineup and shares it', async () => {
    const user = userEvent.setup();
    render(<ScheduleHistoryModal {...buildProps({ teamName: 'Los Toros' })} />);
    await openLineupAccordion(user);

    await user.click(screen.getByRole('button', { name: /PDF/ }));

    await waitFor(() => expect(shareOrDownloadFile).toHaveBeenCalledWith(pdfFile, `Lineup vs ${mockGame.equipo_contrario}`));
    const { rows, game, teamName } = createLineupPdfFile.mock.calls[0][0];
    expect(game).toBe(mockGame);
    expect(teamName).toBe('Los Toros');
    expect(rows).toHaveLength(mockGameDetailsData.lineup.length);
    expect(rows[0].jugador_id).toBe(mockGameDetailsData.lineup[0].jugadores.id);
  });

  it('shows the PDF button for finalized games', async () => {
    const user = userEvent.setup();
    render(<ScheduleHistoryModal {...buildProps({ gameFinalizationStatus: true })} />);
    await openLineupAccordion(user);

    expect(screen.getByRole('button', { name: /PDF/ })).toBeInTheDocument();
  });

  it('does not show the PDF button when there is no lineup', async () => {
    const user = userEvent.setup();
    render(<ScheduleHistoryModal {...buildProps({ gameDetailsData: { ...mockGameDetailsData, lineup: [] } })} />);
    await openLineupAccordion(user);

    expect(screen.queryByRole('button', { name: /PDF/ })).not.toBeInTheDocument();
  });

  it('shows an error when the PDF cannot be generated', async () => {
    createLineupPdfFile.mockRejectedValue(new Error('boom'));
    const user = userEvent.setup();
    render(<ScheduleHistoryModal {...buildProps()} />);
    await openLineupAccordion(user);

    await user.click(screen.getByRole('button', { name: /PDF/ }));

    expect(await screen.findByText(/No se pudo generar el PDF: boom/)).toBeInTheDocument();
  });
});
