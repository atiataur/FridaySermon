interface DocumentPictureInPictureRequestOptions {
  width?: number;
  height?: number;
  disallowReturnToOpener?: boolean;
}

interface DocumentPictureInPictureApi {
  requestWindow: (options?: DocumentPictureInPictureRequestOptions) => Promise<Window>;
  window?: Window | null;
}

function getDocPipApi(): DocumentPictureInPictureApi | null {
  if (typeof window === 'undefined') return null;
  const api = (
    window as unknown as { documentPictureInPicture?: DocumentPictureInPictureApi }
  ).documentPictureInPicture;
  if (!api || typeof api.requestWindow !== 'function') return null;
  return api;
}

export function isDocumentPipAvailable(): boolean {
  return getDocPipApi() !== null;
}

export function isDesktopPopoutSupported(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.innerWidth <= 860) return false;
  return isDocumentPipAvailable() || typeof window.open === 'function';
}

export type SermonPopoutMode = 'document-pip' | 'popup';

export interface SermonPopoutHandle {
  win: Window;
  container: HTMLElement;
  mode: SermonPopoutMode;
  resize: (width: number, height: number) => void;
  resizeHeight: (targetInnerHeight: number) => void;
  close: () => void;
}

const SYNCED_ROOT_ATTRS = ['data-theme', 'data-calm'] as const;

function syncRootAttributes(sourceDoc: Document, targetDoc: Document): void {
  const srcRoot = sourceDoc.documentElement;
  const dstRoot = targetDoc.documentElement;
  for (const attr of SYNCED_ROOT_ATTRS) {
    const val = srcRoot.getAttribute(attr);
    if (val !== null) {
      dstRoot.setAttribute(attr, val);
    } else {
      dstRoot.removeAttribute(attr);
    }
  }
}

function mirrorStylesheets(sourceDoc: Document, targetDoc: Document): void {
  const targetHead = targetDoc.head;
  if (!targetHead) return;

  const nodes = Array.from(
    sourceDoc.head.querySelectorAll('link[rel="stylesheet"], style')
  );
  for (const node of nodes) {
    if (node.tagName === 'LINK') {
      const linkEl = node as HTMLLinkElement;
      const hrefAttr = linkEl.getAttribute('href');
      if (!hrefAttr) continue;
      let absHref = hrefAttr;
      try {
        absHref = new URL(hrefAttr, sourceDoc.baseURI || window.location.href).href;
      } catch {
        // Keep raw href if URL resolution fails
      }
      const clonedLink = targetDoc.createElement('link');
      clonedLink.rel = 'stylesheet';
      clonedLink.href = absHref;
      if (linkEl.media) clonedLink.media = linkEl.media;
      if (linkEl.crossOrigin) clonedLink.crossOrigin = linkEl.crossOrigin;
      targetHead.appendChild(clonedLink);
    } else if (node.tagName === 'STYLE') {
      const clonedStyle = targetDoc.createElement('style');
      clonedStyle.textContent = node.textContent;
      targetHead.appendChild(clonedStyle);
    }
  }
}

export async function openSermonPopoutWindow(options: {
  width: number;
  height: number;
  onClose: () => void;
}): Promise<SermonPopoutHandle | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  const safeW = Math.max(240, Math.round(options.width));
  const safeH = Math.max(120, Math.round(options.height));

  let popWin: Window | null = null;
  let mode: SermonPopoutMode = 'popup';

  const docPip = getDocPipApi();
  if (docPip) {
    try {
      popWin = await docPip.requestWindow({
        width: safeW,
        height: safeH,
        disallowReturnToOpener: false,
      });
      mode = 'document-pip';
    } catch {
      popWin = null;
    }
  }

  if (!popWin && typeof window.open === 'function') {
    const features = `popup=yes,width=${safeW},height=${safeH},resizable=yes,scrollbars=no`;
    popWin = window.open('', 'friday-sermon-mini-player', features);
    mode = 'popup';
  }

  if (!popWin) {
    return null;
  }

  const targetDoc = popWin.document;
  if (mode === 'popup') {
    targetDoc.open();
    targetDoc.write(
      '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body></body></html>'
    );
    targetDoc.close();
  }

  targetDoc.title = 'Friday Sermon — MTA Companion';
  targetDoc.documentElement.setAttribute('data-popout-window', 'true');
  targetDoc.documentElement.style.height = '100%';
  targetDoc.documentElement.style.overflow = 'hidden';
  syncRootAttributes(document, targetDoc);
  mirrorStylesheets(document, targetDoc);

  targetDoc.body.style.margin = '0';
  targetDoc.body.style.padding = '0';
  targetDoc.body.style.height = '100%';
  targetDoc.body.style.overflow = 'hidden';
  targetDoc.body.style.background = 'var(--bg-surface-solid)';
  targetDoc.body.style.color = 'var(--ink-primary)';

  const container = targetDoc.createElement('div');
  container.id = 'sap-popout-mount';
  container.className = 'sap-popout-mount';
  targetDoc.body.innerHTML = '';
  targetDoc.body.appendChild(container);

  const observer =
    typeof MutationObserver === 'function'
      ? new MutationObserver(() => {
          try {
            syncRootAttributes(document, targetDoc);
          } catch {
            // Ignore detached window errors
          }
        })
      : null;

  if (observer) {
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: [...SYNCED_ROOT_ATTRS],
    });
  }

  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    observer?.disconnect();
    try {
      window.removeEventListener('beforeunload', handleOpenerUnload);
    } catch {
      // Ignore cleanup errors
    }
    options.onClose();
  };

  const close = () => {
    if (closed) return;
    try {
      if (popWin && !popWin.closed) {
        popWin.close();
      }
    } catch {
      // Ignore window close errors
    }
    cleanup();
  };

  const handleOpenerUnload = () => {
    close();
  };

  try {
    popWin.addEventListener('pagehide', cleanup);
    window.addEventListener('beforeunload', handleOpenerUnload);
  } catch {
    // Ignore listener errors on restricted environments
  }

  const resize = (nextW: number, nextH: number) => {
    if (!popWin || popWin.closed) return;
    try {
      popWin.resizeTo(Math.max(200, Math.round(nextW)), Math.max(80, Math.round(nextH)));
    } catch {
      // Ignore Document PiP resize restrictions
    }
  };

  const resizeHeight = (targetInnerHeight: number) => {
    if (!popWin || popWin.closed) return;
    const clampedInnerH = Math.max(80, Math.round(targetInnerHeight));
    try {
      const currentInnerH =
        typeof popWin.innerHeight === 'number' && Number.isFinite(popWin.innerHeight)
          ? popWin.innerHeight
          : 0;
      const currentOuterH =
        typeof popWin.outerHeight === 'number' && Number.isFinite(popWin.outerHeight)
          ? popWin.outerHeight
          : 0;
      const currentOuterW =
        typeof popWin.outerWidth === 'number' && Number.isFinite(popWin.outerWidth)
          ? popWin.outerWidth
          : 0;

      if (typeof popWin.resizeBy === 'function' && currentInnerH > 0) {
        const deltaH = clampedInnerH - currentInnerH;
        if (Math.abs(deltaH) >= 4) {
          popWin.resizeBy(0, deltaH);
        }
        return;
      }

      const chromeH = currentOuterH > 0 && currentInnerH > 0 ? Math.max(0, currentOuterH - currentInnerH) : 0;
      const keepW = currentOuterW > 0 ? Math.max(200, Math.round(currentOuterW)) : safeW;
      popWin.resizeTo(keepW, clampedInnerH + chromeH);
    } catch {
      // Ignore Document PiP resize restrictions
    }
  };

  return {
    win: popWin,
    container,
    mode,
    resize,
    resizeHeight,
    close,
  };
}
