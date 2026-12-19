import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface ModalProps {
  open: boolean;
  labelledBy: string;
  wide?: boolean;
  /** Called when the user presses Escape. Omit to keep the modal open (e.g. while busy). */
  onClose?: () => void;
  children: ReactNode;
}

let openModalCount = 0;

function updateModalDocumentState(delta: 1 | -1) {
  openModalCount = Math.max(0, openModalCount + delta);
  const hasOpenModal = openModalCount > 0;
  document.documentElement.classList.toggle('modal-open', hasOpenModal);
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', hasOpenModal ? '#c3c6ce' : '#eef1f7');
  }
}

export function Modal({ open, labelledBy, wide = false, onClose, children }: ModalProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && onCloseRef.current) {
        event.preventDefault();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    updateModalDocumentState(1);
    return () => {
      updateModalDocumentState(-1);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const root = rootRef.current;
    if (!root) return;
    const vv = window.visualViewport;

    let prevHeight = vv?.height ?? window.innerHeight;
    let peakHeight = prevHeight;
    let rafId = 0;

    const syncScrim = () => {
      const docHeight = Math.max(
        document.documentElement.scrollHeight,
        document.body.scrollHeight,
        window.innerHeight,
      );
      if (docHeight <= 2400) {
        root.style.removeProperty('--modal-scrim-top');
        root.style.removeProperty('--modal-scrim-bottom');
        root.style.removeProperty('--modal-scrim-height');
        return;
      }

      const viewportH = Math.max(window.innerHeight, Math.round(vv?.height ?? 0));
      const scrollY = Math.round(window.scrollY);
      const scrimTop = Math.max(0, scrollY - 240);
      const scrimBottom = Math.min(docHeight, scrollY + viewportH + 360);
      const scrimHeight = Math.max(viewportH, scrimBottom - scrimTop);

      root.style.setProperty('--modal-scrim-top', `${scrimTop}px`);
      root.style.setProperty('--modal-scrim-bottom', 'auto');
      root.style.setProperty('--modal-scrim-height', `${scrimHeight}px`);
    };

    const syncViewport = (isResize: boolean) => {
      syncScrim();
      if (!vv) return;

      const top = Math.max(0, Math.round(vv.offsetTop));
      const height = Math.max(160, Math.round(vv.height));
      root.style.setProperty('--modal-vv-top', `${top}px`);
      root.style.setProperty('--modal-vv-height', `${height}px`);

      if (vv.height > peakHeight) {
        peakHeight = vv.height;
      }

      const shrunk = vv.height < prevHeight && (prevHeight - vv.height > 40 || peakHeight - vv.height > 40);
      prevHeight = vv.height;

      if (isResize && shrunk) {
        const active = document.activeElement;
        const card = cardRef.current;
        if (card && active instanceof HTMLElement && card.contains(active)) {
          cancelAnimationFrame(rafId);
          rafId = requestAnimationFrame(() => {
            const cardRect = card.getBoundingClientRect();
            const activeRect = active.getBoundingClientRect();
            const margin = 20;
            if (activeRect.top < cardRect.top + margin) {
              card.scrollTop -= cardRect.top + margin - activeRect.top;
            } else if (activeRect.bottom > cardRect.bottom - margin) {
              const downDelta = activeRect.bottom - (cardRect.bottom - margin);
              const maxDownDelta = Math.max(0, activeRect.top - (cardRect.top + margin));
              card.scrollTop += Math.min(downDelta, maxDownDelta);
            }
          });
        }
      }
    };

    const handleResize = () => syncViewport(true);
    const handleScroll = () => syncViewport(false);

    syncViewport(false);
    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleScroll, { passive: true });
    vv?.addEventListener('resize', handleResize);
    vv?.addEventListener('scroll', handleScroll);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll);
      vv?.removeEventListener('resize', handleResize);
      vv?.removeEventListener('scroll', handleScroll);
      root.style.removeProperty('--modal-vv-top');
      root.style.removeProperty('--modal-vv-height');
      root.style.removeProperty('--modal-scrim-top');
      root.style.removeProperty('--modal-scrim-bottom');
      root.style.removeProperty('--modal-scrim-height');
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      ref={rootRef}
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
    >
      <div className="modal-scrim" aria-hidden="true" />
      <div className="modal-viewport">
        <div
          ref={cardRef}
          className={`modal-card${wide ? ' modal-card-wide' : ''} glass-panel-strong`}
        >
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}
