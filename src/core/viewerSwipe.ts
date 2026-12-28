type Direction = -1 | 1;

interface Swipe {
  media: HTMLElement;
  x: number;
  y: number;
  start: number;
  width: number;
  direction?: Direction;
  preview?: HTMLImageElement;
  canMove?: boolean;
  animation?: Animation;
}

// null 表示到达边界，空字符串表示可切换但还没有预览图。
export function bindSwipe(
  viewer: HTMLElement,
  enabled: () => boolean,
  previewUrl: (direction: Direction) => string | null,
  navigate: (direction: Direction) => void,
): () => void {
  let swipe: Swipe | undefined;

  function cancel() {
    if (!swipe) return;
    if (swipe.animation) {
      swipe.animation.onfinish = null;
      swipe.animation.cancel();
    }
    swipe.media.style.translate = '';
    swipe.preview?.remove();
    swipe = undefined;
  }

  viewer.addEventListener('touchstart', event => {
    if (event.touches.length !== 1) return cancel();
    if (swipe || !enabled()) return;
    const target = event.target;
    const video = viewer.querySelector<HTMLVideoElement>('#dmh-viewer-video');
    const media = video && !video.hidden ? video : viewer.querySelector('#dmh-viewer-img');
    if (!(media instanceof HTMLElement) || (target !== viewer && target !== media)) return;
    const touch = event.touches[0];
    // 原生控件属于浏览器内部 DOM，给底部进度条和按钮留出操作区。
    if (video && target === video && touch.clientY >= video.getBoundingClientRect().bottom - 64) return;
    swipe = {
      media, x: touch.clientX, y: touch.clientY,
      start: event.timeStamp, width: viewer.clientWidth,
    };
  }, { passive: true });

  viewer.addEventListener('touchmove', event => {
    if (!swipe || swipe.animation) return;
    if (event.touches.length !== 1) return cancel();
    const dx = event.touches[0].clientX - swipe.x;
    const dy = event.touches[0].clientY - swipe.y;
    if (!swipe.direction) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.3) return cancel();
    }
    if (event.cancelable) event.preventDefault();
    const direction = dx < 0 ? 1 : -1;
    if (direction !== swipe.direction) {
      swipe.direction = direction;
      swipe.preview?.remove();
      swipe.preview = undefined;
      const url = previewUrl(direction);
      swipe.canMove = url !== null;
      if (url) {
        const preview = document.createElement('img');
        preview.className = 'dmh-swipe-preview';
        preview.alt = '';
        preview.src = url;
        viewer.append(preview);
        swipe.preview = preview;
      }
    }
    swipe.media.style.translate = `${swipe.canMove ? dx : dx * 0.2}px`;
    if (swipe.preview) swipe.preview.style.translate = `${dx + direction * swipe.width}px`;
  }, { passive: false });

  viewer.addEventListener('touchend', event => {
    if (!swipe || swipe.animation) return;
    if (!swipe.direction) return cancel();
    if (event.cancelable) event.preventDefault();
    const { direction, width, media, preview, x, start } = swipe;
    const distance = (x - event.changedTouches[0].clientX) * direction;
    const flick = distance >= 32 && distance >= (event.timeStamp - start) * 0.5;
    const commit = swipe.canMove && (distance >= Math.min(120, width * 0.25) || flick);
    // 下一页或历史记录可能还需异步加载，先回到当前图，避免等待时白屏。
    const end = commit && preview?.naturalWidth ? -direction * width : 0;
    const options = {
      duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 170,
      easing: 'ease-out', fill: 'forwards',
    } as const;
    preview?.animate({ translate: `${end + direction * width}px` }, options);
    swipe.animation = media.animate({ translate: `${end}px` }, options);
    swipe.animation.onfinish = () => {
      cancel();
      if (commit) navigate(direction);
    };
  }, { passive: false });
  viewer.addEventListener('touchcancel', cancel);
  window.addEventListener('resize', cancel);
  return cancel;
}
