function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
}

let consoleWarningShown = false;

function isAllowedRuntimeHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase();
  if (!h) return false;
  if (h === 'localhost' || h === '127.0.0.1' || h === '0.0.0.0') return true;
  if (/\.(run\.app|ai\.studio|googleusercontent\.com)$/.test(h)) return true;
  const injected = (window as unknown as { __RKX_ALLOWED_HOSTS__?: unknown }).__RKX_ALLOWED_HOSTS__;
  if (Array.isArray(injected) && injected.some((x) => typeof x === 'string' && x.toLowerCase() === h)) {
    return true;
  }
  return false;
}

function renderProxyBlockOverlay(message: string) {
  try {
    document.body.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.style.cssText =
      'min-height:100vh;display:flex;align-items:center;justify-content:center;background:#060914;color:#f8fafc;font-family:system-ui,sans-serif;text-align:center;padding:24px;';
    const box = document.createElement('div');
    const title = document.createElement('h1');
    title.textContent = 'Unauthorized Proxy / Mirror Blocked';
    title.style.cssText = 'font-size:22px;font-weight:700;margin:0 0 10px;color:#f87171;';
    const desc = document.createElement('p');
    desc.textContent = message;
    desc.style.cssText = 'font-size:14px;color:#94a3b8;max-width:440px;margin:0 auto;line-height:1.5;';
    box.appendChild(title);
    box.appendChild(desc);
    wrap.appendChild(box);
    document.body.appendChild(wrap);
  } catch {
    // ignore DOM lockdown failure
  }
}

function checkAntiProxyIntegrity(): boolean {
  try {
    const protocol = window.location.protocol;
    const hostname = (window.location.hostname || '').toLowerCase();
    if (protocol === 'file:' || protocol === 'data:' || protocol === 'blob:') {
      renderProxyBlockOverlay('Offline or mirrored copies of this portal are not permitted.');
      return false;
    }
    if (!isAllowedRuntimeHost(hostname)) {
      renderProxyBlockOverlay('This portal is being served from an unauthorized domain or reverse proxy.');
      return false;
    }
    if (window.top !== window.self) {
      let okParent = false;
      const anc = window.location.ancestorOrigins;
      if (anc && anc.length > 0) {
        try {
          const topAnc = new URL(anc[anc.length - 1]).hostname.toLowerCase();
          okParent =
            isAllowedRuntimeHost(topAnc) ||
            topAnc === 'aistudio.google.com' ||
            /\.(google\.com|googleusercontent\.com)$/.test(topAnc);
        } catch {
          okParent = false;
        }
      } else if (document.referrer) {
        try {
          const refHost = new URL(document.referrer).hostname.toLowerCase();
          okParent =
            isAllowedRuntimeHost(refHost) ||
            refHost === 'aistudio.google.com' ||
            /\.(google\.com|googleusercontent\.com)$/.test(refHost);
        } catch {
          okParent = false;
        }
      } else {
        okParent = true;
      }
      if (!okParent) {
        renderProxyBlockOverlay('Embedding this portal inside an unauthorized website or proxy frame is blocked.');
        return false;
      }
    }
  } catch {
    // fail open on unexpected browser API restrictions
  }
  return true;
}

/**
 * Installs client-side anti-scraping & anti-proxy deterrents on non-admin portal views:
 * - Blocks unauthorized mirror/clone domains, local file copies, and foreign iframe embeds
 * - Blocks right-click context menu, image/content dragging, and copy/cut outside form fields
 * - Blocks DevTools, View Source, Save Page, and Print keyboard shortcuts outside editable inputs
 * - Applies CSS selection lock via `body.rkx-no-select` (inputs/textareas stay fully usable)
 */
export function installAntiScrapeGuard(isAdminView: boolean): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => undefined;
  }

  if (!checkAntiProxyIntegrity()) {
    return () => undefined;
  }

  if (isAdminView) {
    document.body.classList.remove('rkx-no-select');
    return () => undefined;
  }

  document.body.classList.add('rkx-no-select');

  if (!consoleWarningShown) {
    consoleWarningShown = true;
    try {
      console.log(
        '%cProtected Content',
        'color:#ef4444;font-size:20px;font-weight:800;letter-spacing:0.04em;'
      );
      console.log(
        '%cAutomated scraping, bulk copying, and unauthorized redistribution of study materials are prohibited.',
        'color:#94a3b8;font-size:12px;'
      );
    } catch {
      // ignore restricted console environments
    }
  }

  const onContextMenu = (e: MouseEvent) => {
    if (isEditableTarget(e.target)) return;
    e.preventDefault();
  };

  const onDragStart = (e: DragEvent) => {
    if (isEditableTarget(e.target)) return;
    e.preventDefault();
  };

  const onCopyOrCut = (e: ClipboardEvent) => {
    if (isEditableTarget(e.target)) return;
    e.preventDefault();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const key = (e.key || '').toLowerCase();
    const ctrlOrMeta = e.ctrlKey || e.metaKey;

    // Always block F12
    if (e.key === 'F12') {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    // Block DevTools inspection shortcuts (Ctrl/Cmd + Shift + I/J/C/K and Mac Cmd+Option+I/J/C/U)
    if (
      (ctrlOrMeta && e.shiftKey && (key === 'i' || key === 'j' || key === 'c' || key === 'k')) ||
      (e.metaKey && e.altKey && (key === 'i' || key === 'j' || key === 'c' || key === 'u'))
    ) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    // Block View Source (Ctrl/Cmd+U), Save Page (Ctrl/Cmd+S), Print (Ctrl/Cmd+P)
    if (ctrlOrMeta && !e.shiftKey && !e.altKey && (key === 'u' || key === 's' || key === 'p')) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    // Block Select All (Ctrl/Cmd+A) outside inputs/textareas so full-page scraping is harder
    if (ctrlOrMeta && !e.shiftKey && !e.altKey && key === 'a' && !isEditableTarget(e.target)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  document.addEventListener('contextmenu', onContextMenu, true);
  document.addEventListener('dragstart', onDragStart, true);
  document.addEventListener('copy', onCopyOrCut, true);
  document.addEventListener('cut', onCopyOrCut, true);
  window.addEventListener('keydown', onKeyDown, true);

  return () => {
    document.body.classList.remove('rkx-no-select');
    document.removeEventListener('contextmenu', onContextMenu, true);
    document.removeEventListener('dragstart', onDragStart, true);
    document.removeEventListener('copy', onCopyOrCut, true);
    document.removeEventListener('cut', onCopyOrCut, true);
    window.removeEventListener('keydown', onKeyDown, true);
  };
}
