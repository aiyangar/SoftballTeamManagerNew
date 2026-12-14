const downloadFile = file => {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  a.click();
  URL.revokeObjectURL(url);
};

export const shareOrDownloadFile = async (file, title) => {
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title });
      return 'shared';
    } catch (err) {
      if (err?.name === 'AbortError') return 'cancelled';
      // WebKit rejects share() once the click's user activation expires (slow first jsPDF load).
      if (err?.name !== 'NotAllowedError') throw err;
    }
  }
  downloadFile(file);
  return 'downloaded';
};
