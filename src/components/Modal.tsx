import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useId,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft } from 'lucide-react';

type Presentation = { title: string; back: boolean; onBack?: () => void };
const ModalControls = createContext<{
  setPresentation: (value: Presentation | undefined) => void;
  setBusy: (value: boolean) => void;
} | null>(null);
export const useModalControls = () => useContext(ModalControls);
export function useModalBusy(pending: boolean) {
  const controls = useModalControls();
  useLayoutEffect(() => {
    controls?.setBusy(pending);
    return () => controls?.setBusy(false);
  }, [controls, pending]);
}
const FooterTarget = createContext<HTMLElement | null>(null);
export function ModalFooter({ children }: { children: ReactNode }) {
  const target = useContext(FooterTarget);
  return target ? createPortal(children, target) : children;
}
export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const [presentation, setPresentation] = useState<Presentation>(),
    [busy, setBusy] = useState(false);
  const busyRef = useRef(busy),
    presentationRef = useRef(presentation);
  busyRef.current = busy;
  presentationRef.current = presentation;
  const controls = useMemo(() => ({ setPresentation, setBusy }), []);
  const frame = useRef(0);
  const revealFocusedField = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        ref.current?.contains(active) &&
        active.matches('input,select,textarea')
      )
        active.scrollIntoView({ block: 'nearest' });
    });
  };
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null,
      d = ref.current!;
    const locked = { x: window.scrollX, y: window.scrollY },
      root = document.documentElement,
      anchor = root.style.overflowAnchor;
    const lockBackground = () => {
      if (d.open && (window.scrollX !== locked.x || window.scrollY !== locked.y))
        window.scrollTo({ left: locked.x, top: locked.y, behavior: 'instant' });
    };
    root.style.overflowAnchor = 'none';
    window.addEventListener('scroll', lockBackground, { passive: true });
    d.showModal();
    lockBackground();
    d.querySelector<HTMLElement>('[data-initial-focus],input[name="amount"]')?.focus({
      preventScroll: true,
    });
    const state = history.state;
    const holdWhileSaving = (event: Event) => {
      if (busyRef.current) {
        event.preventDefault();
        history.pushState(state, '');
        return;
      }
      if (presentationRef.current?.onBack) {
        event.preventDefault();
        history.pushState(state, '');
        presentationRef.current.onBack();
      }
    };
    window.addEventListener('money-before-pop', holdWhileSaving);
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', revealFocusedField);
    return () => {
      window.removeEventListener('scroll', lockBackground);
      root.style.overflowAnchor = anchor;
      window.removeEventListener('money-before-pop', holdWhileSaving);
      viewport?.removeEventListener('resize', revealFocusedField);
      cancelAnimationFrame(frame.current);
      d.close();
      before?.focus({ preventScroll: true });
    };
  }, []);
  // Reset sheet-body scroll whenever the sub-view/presentation changes so the new content starts at the top.
  useEffect(() => {
    if (!ref.current?.open) return;
    const body = ref.current.querySelector('.sheet-body');
    if (body) body.scrollTop = 0;
  }, [presentation]);
  return (
    <dialog
      className="page-dialog"
      ref={ref}
      aria-labelledby={titleId}
      onKeyDown={(e) => {
        if (e.key !== 'Tab') return;
        const elements = Array.from(
          ref.current!.querySelectorAll<HTMLElement>(
            'button:not([disabled]),input:not([disabled]),textarea:not([disabled]),select:not([disabled]),summary,[tabindex="0"]',
          ),
        ).filter((el) => el.getClientRects().length > 0);
        const first = elements[0],
          last = elements.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        if (busy) return;
        if (presentation?.onBack) presentation.onBack();
        else onClose();
      }}
    >
      <div className="sheet-head">
        <button
          type="button"
          className="icon-button"
          disabled={busy}
          aria-label={presentation?.back ? 'Quay lại' : 'Đóng'}
          onClick={presentation?.onBack ?? onClose}
        >
          <ChevronLeft size={24} />
        </button>
        <h2 id={titleId}>{presentation?.title ?? title}</h2>
      </div>
      <ModalControls.Provider value={controls}>
        <FooterTarget.Provider value={footer}>
          <div className="sheet-body">{children}</div>
        </FooterTarget.Provider>
      </ModalControls.Provider>
      <div className="sheet-footer" ref={setFooter} />
    </dialog>
  );
}
