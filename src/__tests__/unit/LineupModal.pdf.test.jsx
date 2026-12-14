import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import LineupModal from '../../components/Modals/LineupModal';
import { createLineupPdfFile } from '../../utils/lineupPdf';
import { mockPlayers, mockGame, mockLineupFromDB } from '../../test/fixtures';

vi.mock('../../utils/lineupPdf', () => ({
  createLineupPdfFile: vi.fn(),
  preloadLineupPdf: vi.fn(() => Promise.resolve()),
}));

const pdfFile = new File(['x'], 'lineup.pdf', { type: 'application/pdf' });

const buildProps = overrides => ({
  show: true,
  game: mockGame,
  players: mockPlayers,
  attendingPlayerIds: mockPlayers.map(p => p.id),
  onClose: vi.fn(),
  onFetchLineup: vi.fn().mockResolvedValue(mockLineupFromDB),
  onSave: vi.fn().mockResolvedValue(undefined),
  onOpenSubstitution: vi.fn(),
  gameFinalizationStatus: false,
  ...overrides,
});

const originalShare = navigator.share;
const originalCanShare = navigator.canShare;

beforeEach(() => {
  createLineupPdfFile.mockReset().mockResolvedValue(pdfFile);
});

afterEach(() => {
  navigator.share = originalShare;
  navigator.canShare = originalCanShare;
  vi.restoreAllMocks();
});

describe('LineupModal — exportar PDF', () => {
  it('shares the PDF when the device supports file sharing', async () => {
    navigator.canShare = vi.fn().mockReturnValue(true);
    navigator.share = vi.fn().mockResolvedValue(undefined);
    render(<LineupModal {...buildProps()} />);

    await userEvent.click(await screen.findByRole('button', { name: /PDF/ }));

    await waitFor(() => expect(navigator.share).toHaveBeenCalled());
    expect(createLineupPdfFile).toHaveBeenCalledWith({
      rows: expect.any(Array),
      game: mockGame,
      teamName: 'Mi Equipo',
    });
    expect(navigator.share.mock.calls[0][0].files).toEqual([pdfFile]);
  });

  it('passes the team name to the PDF', async () => {
    navigator.canShare = vi.fn().mockReturnValue(true);
    navigator.share = vi.fn().mockResolvedValue(undefined);
    render(<LineupModal {...buildProps({ teamName: 'Los Toros' })} />);

    await userEvent.click(await screen.findByRole('button', { name: /PDF/ }));

    await waitFor(() =>
      expect(createLineupPdfFile).toHaveBeenCalledWith(expect.objectContaining({ teamName: 'Los Toros' }))
    );
  });

  it('downloads the PDF when sharing is not supported', async () => {
    navigator.canShare = undefined;
    navigator.share = undefined;
    URL.createObjectURL = vi.fn().mockReturnValue('blob:pdf');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<LineupModal {...buildProps()} />);

    await userEvent.click(await screen.findByRole('button', { name: /PDF/ }));

    expect(await screen.findByText('📥 PDF guardado')).toBeInTheDocument();
    expect(click).toHaveBeenCalled();
  });

  it('falls back to download when the browser blocks sharing', async () => {
    navigator.canShare = vi.fn().mockReturnValue(true);
    navigator.share = vi.fn().mockRejectedValue(new DOMException('blocked', 'NotAllowedError'));
    URL.createObjectURL = vi.fn().mockReturnValue('blob:pdf');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<LineupModal {...buildProps()} />);

    await userEvent.click(await screen.findByRole('button', { name: /PDF/ }));

    expect(await screen.findByText('📥 PDF guardado')).toBeInTheDocument();
    expect(click).toHaveBeenCalled();
    expect(screen.queryByText(/No se pudo generar el PDF/)).not.toBeInTheDocument();
  });

  it('does not show an error when the user cancels sharing', async () => {
    navigator.canShare = vi.fn().mockReturnValue(true);
    navigator.share = vi.fn().mockRejectedValue(new DOMException('cancel', 'AbortError'));
    render(<LineupModal {...buildProps()} />);

    await userEvent.click(await screen.findByRole('button', { name: /PDF/ }));

    await waitFor(() => expect(navigator.share).toHaveBeenCalled());
    expect(screen.queryByText(/No se pudo generar el PDF/)).not.toBeInTheDocument();
  });

  it('shows an error when the PDF cannot be generated', async () => {
    createLineupPdfFile.mockRejectedValue(new Error('boom'));
    render(<LineupModal {...buildProps()} />);

    await userEvent.click(await screen.findByRole('button', { name: /PDF/ }));

    expect(await screen.findByText(/No se pudo generar el PDF: boom/)).toBeInTheDocument();
  });

  it('shows the PDF button for finalized games', async () => {
    render(<LineupModal {...buildProps({ gameFinalizationStatus: true })} />);
    expect(await screen.findByRole('button', { name: /PDF/ })).toBeInTheDocument();
  });
});
