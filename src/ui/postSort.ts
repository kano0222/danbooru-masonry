import { parseSearchOrder, syncPostSort } from '../core/search';
import { byId } from '../utils/dom';

export function bindPostSort(search: (tags: string) => void, closeSearch: () => void): void {
  const input = byId<HTMLInputElement>('dmh-tags');
  const toggle = byId('dmh-sort-toggle');
  const panel = byId('dmh-sort-panel');
  if (!input || !toggle || !panel) return;
  const items = Array.from(panel.querySelectorAll('button'));
  syncPostSort();
  input.addEventListener('input', syncPostSort);

  const close = () => {
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
  };
  const open = (fromPointer = false) => {
    closeSearch();
    const { order } = parseSearchOrder(input.value);
    const current = items.find(item => item.dataset.order === order);
    for (const item of items) {
      if (item === current) item.setAttribute('aria-current', 'true');
      else item.removeAttribute('aria-current');
    }
    // A tap after Escape can inherit the keyboard focus ring in Chromium.
    panel.classList.toggle('dmh-pointer-open', fromPointer);
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    (current ?? items[0])?.focus();
  };
  panel.addEventListener('click', event => {
    const item = (event.target as Element).closest<HTMLButtonElement>('button[data-order]');
    if (!item) return;
    const { filters } = parseSearchOrder(input.value);
    close();
    toggle.focus();
    search([filters, item.dataset.order].filter(Boolean).join(' '));
  });
  toggle.addEventListener('click', event => panel.hidden ? open(event.detail > 0) : close());
  toggle.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) {
      event.stopPropagation();
      close();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      open();
    }
  });
  panel.addEventListener('keydown', event => {
    panel.classList.remove('dmh-pointer-open');
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      toggle.focus();
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      items[(index + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length].focus();
    }
  });
  const closeOutside = (event: Event) => {
    if (!panel.hidden && event.target instanceof Node && !toggle.contains(event.target) && !panel.contains(event.target)) close();
  };
  document.addEventListener('pointerdown', closeOutside);
  document.addEventListener('focusin', closeOutside);
  window.addEventListener('popstate', close);
}
