import { MoneyText } from './Amount';
import { ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
export function PageHeader({
  title,
  onBack,
  action,
}: {
  title: string;
  onBack?: () => void;
  action?: ReactNode;
}) {
  return (
    <header className="app-header page-title">
      {onBack && (
        <button type="button" className="icon-button" aria-label="Quay lại" onClick={onBack}>
          <ChevronLeft size={23} />
        </button>
      )}
      <h1>{title}</h1>
      {action}
    </header>
  );
}
export function MenuRow({
  icon: Icon,
  leading,
  title,
  description,
  value,
  onClick,
}: {
  icon?: LucideIcon;
  leading?: ReactNode;
  title: string;
  description?: string;
  value?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" className="menu-row" onClick={onClick}>
      {(Icon || leading) && (
        <span className="icon-tile">{leading ?? (Icon && <Icon size={21} />)}</span>
      )}
      <span className="menu-copy">
        <strong>{title}</strong>
        {description && <span className="hint">{description}</span>}
      </span>
      {value !== undefined && (
        <span className="menu-value">
          {typeof value === 'string' ? <MoneyText text={value} /> : value}
        </span>
      )}
      <ChevronRight className="chevron" size={18} />
    </button>
  );
}
export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon size={25} />
      </span>
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="section-heading">
      <h2>{children}</h2>
      {action}
    </div>
  );
}
