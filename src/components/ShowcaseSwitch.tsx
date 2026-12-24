import { Presentation } from 'lucide-react';
/** The one control shared by both settings screens. */
export function ShowcaseSwitch({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className="menu-row showcase-switch"
      onClick={() => onChange(!checked)}
    >
      <span className="icon-tile">
        <Presentation size={21} />
      </span>
      <span className="menu-copy">
        <strong>Chế độ trình diễn</strong>
        <span className="hint">Chỉ hiện tổng chi và tỷ lệ. Không ghi vào sổ.</span>
      </span>
      <span className="switch-track" aria-hidden="true" />
    </button>
  );
}
