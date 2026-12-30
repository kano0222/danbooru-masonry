export interface DownloadProgress {
  phase: 'packed' | 'waitingZip' | 'packing' | 'preparing' | 'authorizing' | 'downloading' | 'extracting' | 'converting' | 'finalizing' | 'saving' | 'canceling';
  format?: 'zip' | 'webm' | 'gif' | 'mp4';
  loaded?: number;
  total?: number;
  currentFrame?: number;
  totalFrames?: number;
  percent?: number;
}

export type ReportProgress = (progress: DownloadProgress) => void;

// 每个任务独立计时。始终保留最新值供重新挂载的卡片读取，仅限制界面通知频率。
export class DownloadTracker {
  filename = '';
  browserCancelOnly = false;
  abortBrowser?: () => void | boolean | PromiseLike<void | boolean>;
  pendingBrowserFailure?: () => void;
  private latest: DownloadProgress = { phase: 'preparing' };
  private canceling = false;
  get current(): DownloadProgress {
    return this.canceling ? { phase: 'canceling' } : this.latest;
  }
  visible = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;
  private lastUpdate = 0;

  constructor(private readonly notify: () => void) {
    this.schedule(200);
  }

  private schedule(delay: number): void {
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.visible = true;
      this.lastUpdate = performance.now();
      this.notify();
    }, delay);
  }

  report: ReportProgress = progress => {
    if (this.stopped) return;
    const previous = this.latest;
    this.latest = progress;
    if (progress.phase === 'saving') this.canceling = false;
    if (this.canceling) return;
    if (this.timer !== undefined) return;
    if (previous.phase === progress.phase && progress.percent !== undefined &&
        previous.percent === progress.percent && previous.currentFrame === progress.currentFrame &&
        previous.loaded === progress.loaded) return;
    this.schedule(Math.max(0, 120 - (performance.now() - this.lastUpdate)));
  };

  setBrowserCancelOnly() {
    if (this.stopped) return;
    this.browserCancelOnly = true;
    // 取消能力不受进度节流影响，避免在首个进度通知前仍显示取消按钮。
    if (this.canceling) this.setCanceling(false);
    else this.notify();
  }

  setCanceling(value: boolean) {
    if (this.stopped) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.visible = true;
    this.canceling = value;
    this.notify();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
  }
}

export function transferProgress(report: ReportProgress, format?: DownloadProgress['format']) {
  report({ phase: 'downloading', format });
  return (event: unknown) => {
    if (!event || typeof event !== 'object') return;
    const { loaded, total, lengthComputable } = event as ProgressEvent;
    if (!Number.isFinite(loaded) || loaded < 0) return;
    const known = lengthComputable !== false && Number.isFinite(total) && total > 0 && total >= loaded;
    report({
      phase: 'downloading', format, loaded,
      total: known ? total : undefined,
      percent: known ? Math.floor(loaded / total * 100) : undefined,
    });
  };
}
