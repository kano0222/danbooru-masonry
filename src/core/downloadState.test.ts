import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { normalizePost } from './normalizePost';
import { bindDownloadButton } from './downloadState';
import { downloadPost } from './viewer';

const post = normalizePost({ id: 42, file_url: 'https://cdn.donmai.us/a.jpg' }, 'https://danbooru.donmai.us');
const other = { ...post, id: '43', fileUrl: 'https://cdn.donmai.us/b.jpg' };
const download = vi.fn();
const buttons = new Set<HTMLElement>();

function mount(id: string) {
  const button = {
    dataset: {},
    classList: { toggle: vi.fn() },
    setAttribute: vi.fn(),
    removeAttribute: vi.fn(),
  } as unknown as HTMLElement;
  buttons.add(button);
  bindDownloadButton(button, id);
  return button;
}

beforeEach(() => {
  vi.stubGlobal('GM_download', download);
  vi.stubGlobal('CSS', { escape: (id: string) => id });
  vi.stubGlobal('document', {
    getElementById: () => null,
    querySelectorAll: (selector: string) => [...buttons].filter(
      button => selector === `#dmh-app [data-dmh-download-id="${button.dataset.dmhDownloadId}"]`,
    ),
  });
});

afterEach(() => {
  buttons.clear();
  download.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps a remounted card busy and isolates concurrent viewer downloads by post', () => {
  const card = mount(post.id);
  const viewer = mount(post.id);
  downloadPost(post);
  expect(viewer.setAttribute).toHaveBeenCalledWith('aria-busy', 'true');
  buttons.delete(card);
  const replacement = mount(post.id);
  expect(replacement.classList.toggle).toHaveBeenLastCalledWith('dmh-download-loading', true);
  expect(replacement.setAttribute).toHaveBeenCalledWith('aria-busy', 'true');
  downloadPost({ ...post });
  expect(download).toHaveBeenCalledOnce();

  bindDownloadButton(viewer, other.id);
  expect(viewer.classList.toggle).toHaveBeenLastCalledWith('dmh-download-loading', false);
  downloadPost(other);
  download.mock.calls[0][0].onload();
  expect(replacement.classList.toggle).toHaveBeenLastCalledWith('dmh-download-loading', false);
  expect(replacement.removeAttribute).toHaveBeenCalledWith('aria-busy');
  expect(viewer.classList.toggle).toHaveBeenLastCalledWith('dmh-download-loading', true);
  download.mock.calls[1][0].onload();
  expect(viewer.classList.toggle).toHaveBeenLastCalledWith('dmh-download-loading', false);
});

it.each(['success', 'cancel', 'error', 'timeout', 'throw'])('allows retry after %s', outcome => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  if (outcome === 'throw') download.mockImplementationOnce(() => { throw new Error('failed'); });
  downloadPost(post);
  const first = download.mock.calls[0][0];
  if (outcome === 'success') first.onload();
  if (outcome === 'cancel') first.onerror({ error: 'cancelled' });
  if (outcome === 'error') first.onerror({ error: 'failed' });
  if (outcome === 'timeout') first.ontimeout();
  downloadPost(post);
  expect(download).toHaveBeenCalledTimes(2);
  first.onload();
  downloadPost(post);
  expect(download).toHaveBeenCalledTimes(2);
  download.mock.calls[1][0].onload();
});
