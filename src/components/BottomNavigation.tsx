import { useLayoutEffect, useRef, type ReactNode } from 'react';
/** Reserve the actual height when labels grow with accessibility text settings. */
export function BottomNavigation({ children }: { children: ReactNode }) {
  const element = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const nav = element.current;
    if (!nav) return;
    const measure = () =>
      document.documentElement.style.setProperty(
        '--nav-height',
        `${nav.getBoundingClientRect().height}px`,
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty('--nav-height');
    };
  }, []);
  return (
    <nav ref={element} className="bottom-nav" aria-label="Điều hướng chính">
      {children}
    </nav>
  );
}
