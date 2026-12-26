import { DIRECTORY_RESTORE_ERROR, DirectoryAccessError, downloads } from '../core/downloads';
import { byId } from '../utils/dom';
import { localizeText } from './i18n';

type Permission = Awaited<ReturnType<typeof downloads.directoryPermission>> | 'checking';

const messages: Record<Permission, string> = {
  checking: '正在检查文件夹权限…',
  granted: '已获得写入权限。浏览器下次可能要求重新授权。',
  prompt: '需要写入权限。可在此授权，或在下载时按提示操作。',
  denied: '写入权限被拒绝。请检查网站权限或重新选择文件夹。',
  unknown: '无法确认写入权限。若保存失败，请重新选择文件夹或使用浏览器下载目录。',
};

export function bindDownloadDirectory(onChange: () => void) {
  const directory = byId('dmh-download-directory');
  const summary = byId('dmh-directory-summary');
  const status = byId('dmh-directory-status');
  const warning = byId('dmh-directory-warning');
  const choose = byId<HTMLButtonElement>('dmh-choose-directory');
  const reset = byId<HTMLButtonElement>('dmh-browser-directory');
  const grant = byId<HTMLButtonElement>('dmh-grant-directory');
  const supported = downloads.canChooseDirectory;
  let name: string | undefined;
  let failed = false;
  let permission: Permission = 'unknown';
  let generation = 0;
  let visible = false;
  let locked = false;
  let action = '';
  let error = '';

  const update = (element: HTMLElement | null, text: string) => {
    if (element && element.dataset.i18n !== text) localizeText(element, text);
  };
  function renderPermission() {
    const kind = !name ? '保存位置' : permission === 'granted' ? '已授权'
      : permission === 'prompt' || permission === 'denied' ? '需要授权' : '自定义文件夹';
    update(byId('dmh-summary-kind'), kind);
    if (hint) hint.hidden = supported && !error && !failed && permission !== 'denied';
    if (grant) {
      grant.hidden = !name || !downloads.canRequestDirectoryPermission || permission === 'granted';
      grant.disabled = locked || !!action || permission === 'checking';
    }
    update(status, action || (failed ? DIRECTORY_RESTORE_ERROR : name ? messages[permission] : '文件将保存到浏览器下载目录，无需额外授权。'));
  }

  function permissionChanged(result: Permission) {
    if (!visible || !name || action) return;
    generation++;
    permission = result;
    renderPermission();
  }

  function refreshPermission() {
    if (!visible || !name || action) return;
    const ticket = ++generation;
    void downloads.directoryPermission().then(result => {
      if (generation === ticket) permissionChanged(result);
    });
  }
  window.addEventListener('focus', refreshPermission);

  function render(entered: boolean, batchBusy: boolean) {
    const changed = name !== downloads.directoryName || failed !== downloads.directoryRestoreFailed;
    if (changed) {
      failed = downloads.directoryRestoreFailed;
      name = downloads.directoryName;
      for (const field of [directory, summary]) {
        if (!field) continue;
        if (name) {
          // 文件夹名来自用户，不能作为翻译键或 HTML。
          delete field.dataset.i18n;
          field.textContent = name;
        } else localizeText(field, failed ? '需重新选择文件夹' : '浏览器默认下载目录');
      }
      if (summary) summary.title = name;
    }
    if (changed || visible !== entered) {
      visible = entered;
      generation++;
      if (visible && name && !action) {
        permission = 'checking';
        refreshPermission();
      }
    }
    locked = batchBusy || downloads.hasActiveDownloads;
    const busy = locked || !!action;
    if (choose) choose.disabled = busy || !supported;
    if (reset) reset.hidden = !name && !failed;
    if (reset) reset.disabled = busy || (!name && !failed);
    if (!visible) return;
    renderPermission();
    if (warning) warning.classList.toggle('dmh-directory-locked', locked && !error && !downloads.directorySaveFailed);
    update(warning, error || (downloads.directorySaveFailed
      ? '浏览器未能记住保存位置。刷新页面后请重新确认。'
      : locked ? '下载进行中，结束后可更改保存位置。' : ''));
  }

  async function perform(trigger: HTMLButtonElement, message: string, work: () => Promise<void>) {
    if (action || locked || downloads.batch.running || downloads.hasActiveDownloads) return;
    let restore = document.activeElement === trigger;
    const moved = (event: Event) => {
      if (event.target !== trigger && event.target !== document.body) restore = false;
    };
    if (restore) document.addEventListener('focusin', moved);
    generation++;
    error = '';
    action = message;
    let granted = false;
    onChange();
    try {
      await work();
      granted = trigger === grant;
    } catch (cause) {
      if (!(cause instanceof DirectoryAccessError) && (cause as { name?: string } | null)?.name !== 'AbortError') {
        error = cause instanceof Error ? cause.message : String(cause);
      }
    } finally {
      document.removeEventListener?.('focusin', moved);
      action = '';
      // 仅支持 requestPermission 的浏览器不能通过重新查询确认授权结果。
      if (granted) permission = 'granted';
      else visible = false; // 即使新旧文件夹同名，也要重新查询权限。
      onChange();
      if (restore && visible && byId<HTMLDialogElement>('dmh-download-manager')?.open &&
          (document.activeElement === document.body || document.activeElement === trigger)) {
        const next = [trigger, choose, reset].find(button => button && !button.disabled && !button.hidden);
        next?.focus({ preventScroll: true });
      }
    }
  }
  choose?.addEventListener('click', () => perform(choose, '正在选择文件夹…', () => downloads.chooseDirectory()));
  reset?.addEventListener('click', () => perform(reset, '正在恢复浏览器下载目录…', () => downloads.useBrowserDirectory()));
  grant?.addEventListener('click', () => perform(grant, '等待文件夹授权…', () => downloads.prepareDirectory()));
  const hint = byId('dmh-directory-hint');
  update(hint, supported
    ? '浏览器可能限制系统目录、磁盘根目录或“下载”目录。建议在“下载”目录中创建专用子文件夹。'
    : '当前环境不支持选择本地文件夹。可使用浏览器下载目录，或在支持文件夹选择的浏览器中打开。');
  return { render, permissionChanged, get busy() { return !!action; } };
}
