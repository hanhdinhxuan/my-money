import { useEffect, useRef } from 'react';
export function FormError({
  message,
  title,
  className = 'error',
}: {
  message: string;
  title?: string;
  className?: string;
}) {
  const ref = useRef<HTMLParagraphElement & HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, [message]);
  if (title)
    return (
      <div ref={ref} role="alert" className={className + ' error-grouped'}>
        <strong className="error-title">{title}</strong>
        <p>{message}</p>
      </div>
    );
  return (
    <p ref={ref} role="alert" className={className}>
      {message}
    </p>
  );
}
