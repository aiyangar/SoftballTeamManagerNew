import { describe, it, expect, vi, afterEach } from 'vitest';
import { shareOrDownloadFile } from '../../utils/shareFile';

const file = new File(['x'], 'lineup.pdf', { type: 'application/pdf' });
const originalShare = navigator.share;
const originalCanShare = navigator.canShare;

const stubDownload = () => {
  URL.createObjectURL = vi.fn().mockReturnValue('blob:pdf');
  URL.revokeObjectURL = vi.fn();
  return vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
};

afterEach(() => {
  navigator.share = originalShare;
  navigator.canShare = originalCanShare;
  vi.restoreAllMocks();
});

describe('shareOrDownloadFile', () => {
  it('shares when the device supports file sharing', async () => {
    navigator.canShare = vi.fn().mockReturnValue(true);
    navigator.share = vi.fn().mockResolvedValue(undefined);
    expect(await shareOrDownloadFile(file, 'Lineup')).toBe('shared');
    expect(navigator.share).toHaveBeenCalledWith({ files: [file], title: 'Lineup' });
  });

  it('downloads when sharing is not supported', async () => {
    navigator.canShare = undefined;
    navigator.share = undefined;
    const click = stubDownload();
    expect(await shareOrDownloadFile(file, 'Lineup')).toBe('downloaded');
    expect(click).toHaveBeenCalled();
  });

  it('reports cancelled when the user aborts sharing', async () => {
    navigator.canShare = vi.fn().mockReturnValue(true);
    navigator.share = vi.fn().mockRejectedValue(new DOMException('x', 'AbortError'));
    expect(await shareOrDownloadFile(file, 'Lineup')).toBe('cancelled');
  });

  it('downloads when the browser blocks sharing', async () => {
    navigator.canShare = vi.fn().mockReturnValue(true);
    navigator.share = vi.fn().mockRejectedValue(new DOMException('x', 'NotAllowedError'));
    const click = stubDownload();
    expect(await shareOrDownloadFile(file, 'Lineup')).toBe('downloaded');
    expect(click).toHaveBeenCalled();
  });

  it('rethrows other share errors', async () => {
    navigator.canShare = vi.fn().mockReturnValue(true);
    navigator.share = vi.fn().mockRejectedValue(new Error('boom'));
    await expect(shareOrDownloadFile(file, 'Lineup')).rejects.toThrow('boom');
  });
});
