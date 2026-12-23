// Cards can be unmounted and the viewer button can switch posts during a download.
const activeDownloads = new Set<string>();

export function bindDownloadButton(button: HTMLElement | null, postId: string): void {
  if (!button) return;
  button.dataset.dmhDownloadId = postId;
  setDownloadLoading(button, activeDownloads.has(postId));
}

export function beginDownload(postId: string): (() => boolean) | null {
  if (activeDownloads.has(postId)) return null;
  activeDownloads.add(postId);
  updateDownloadButtons(postId, true);
  let finished = false;
  return () => {
    // A late callback from a previous attempt must not clear a retry.
    if (finished) return false;
    finished = true;
    activeDownloads.delete(postId);
    updateDownloadButtons(postId, false);
    return true;
  };
}

function updateDownloadButtons(postId: string, loading: boolean): void {
  if (typeof document === 'undefined') return;
  const selector = `#dmh-app [data-dmh-download-id="${CSS.escape(postId)}"]`;
  for (const button of document.querySelectorAll<HTMLElement>(selector)) {
    setDownloadLoading(button, loading);
  }
}

function setDownloadLoading(button: HTMLElement, loading: boolean): void {
  button.classList.toggle('dmh-download-loading', loading);
  if (loading) button.setAttribute('aria-busy', 'true');
  else button.removeAttribute('aria-busy');
}
