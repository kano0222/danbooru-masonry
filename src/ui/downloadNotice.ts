import { downloads } from '../core/downloads';
import { t } from './i18n';

let timer: ReturnType<typeof setTimeout> | undefined;

export function downloadNotice(message: string, detail = '', failed = false) {
  const notice = document.getElementById('dmh-download-notice');
  if (!notice) return;
  const tasks = notice.querySelector('button')!;
  const close = notice.querySelector('button:last-child') as HTMLButtonElement;
  const hide = () => {
    clearTimeout(timer);
    notice.hidePopover?.();
    notice.hidden = true;
  };
  const pause = () => clearTimeout(timer);
  const resume = () => {
    pause();
    if (!notice.hidden && !notice.matches(':hover, :focus-within')) timer = setTimeout(hide, failed ? 7000 : 3000);
  };
  // 模态窗口外的按钮无法交互，通知挂在当前对话框中。
  const host = document.querySelector('#dmh-app dialog:modal') ?? document.getElementById('dmh-app');
  if (host && notice.parentElement !== host) host.append(notice);
  notice.querySelector('strong')!.textContent = message;
  notice.querySelector('small')!.textContent = detail;
  tasks.hidden = !failed;
  close.onclick = tasks.onclick = hide;
  notice.onmouseenter = pause;
  notice.onmouseleave = resume;
  for (const button of [tasks, close]) {
    button.onfocus = pause;
    button.onblur = () => queueMicrotask(resume);
  }
  notice.hidden = false;
  notice.showPopover?.();
  resume();
}

export function notifyFile(id: string) {
  const folder = downloads.directoryName;
  const name = folder ? downloads.records.find(record => record.id === id)?.filename : '';
  downloadNotice(folder ? t(`已保存到「${folder}」`) : t('下载完成'), t(downloads.persistenceError) || name);
}

export function notifyBatch(archive?: string, skipped = 0) {
  const { completed, total, failed, canceled, ignored, skipped: omitted } = downloads.batch;
  skipped += omitted;
  const stopped = completed + failed + ignored + omitted + canceled < total;
  const result = [
    stopped ? t('队列已停止') : '',
    completed ? t(`已保存 ${completed} 张`) : '',
    canceled ? t('已取消') + ' ' + canceled : '',
    skipped ? t('跳过') + ' ' + skipped : '',
    failed ? t('失败') + ' ' + failed : '',
  ].filter(Boolean);
  const detail = completed ? [downloads.directoryName, archive, t(downloads.persistenceError)].filter(Boolean).join(' · ') : '';
  if (result.length) downloadNotice(result.join(' · '), detail, !!failed);
}
