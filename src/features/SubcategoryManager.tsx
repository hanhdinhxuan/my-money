import { useState, useRef, useEffect } from 'react';
import type { Category } from '../domain/model';
import type { Commands } from '../application/commands';
import { readDraftObject, writeDraft, removeDraft, flushDrafts } from '../infrastructure/drafts';
import { errorMessage } from '../shared/format';

export function SubcategoryManager({
  category,
  commands,
  onDirty,
  onBusy,
}: {
  category: Category;
  commands: Commands;
  onDirty: () => void;
  onBusy: (busy: boolean) => void;
}) {
  const key = 'money-draft:subcategory:' + category.id;
  const [draft, setDraft] = useState(() => {
    const old = readDraftObject(key);
    return { id: old.id ?? crypto.randomUUID(), name: old.name ?? '' };
  });
  const [error, setError] = useState(''),
    [pending, setPending] = useState(false);
  const busy = useRef(false);
  useEffect(() => {
    writeDraft(key, JSON.stringify(draft));
  }, [key, draft]);
  useEffect(() => {
    onBusy(pending);
    return () => onBusy(false);
  }, [onBusy, pending]);
  const children = [...(category.subcategories ?? [])].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'vi'),
  );
  const active = children.filter((c) => !c.archivedAt),
    archived = children.filter((c) => c.archivedAt);
  const act = async (action: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      busy.current = false;
      setPending(false);
    }
  };
  const save = () =>
    void act(async () => {
      await flushDrafts();
      await commands.saveSubcategory(category.id, draft.id, draft.name);
      removeDraft(key);
      await flushDrafts();
      setDraft({ id: crypto.randomUUID(), name: '' });
    });
  return (
    <section className="panel subcategory-manager" aria-label="Quản lý mục con">
      <h2>Mục con</h2>
      <p className="hint">Mỗi thay đổi mục con được lưu ngay khi bấm nút tương ứng.</p>
      {active.map((child, index) => (
        <div className="subcategory-setting" key={child.id}>
          <strong>{child.name}</strong>
          <div className="actions">
            <button
              type="button"
              className="text-button"
              disabled={pending}
              onClick={() => {
                setDraft({ id: child.id, name: child.name });
                onDirty();
              }}
            >
              Sửa {child.name}
            </button>
            <button
              type="button"
              className="text-button"
              aria-label={'Đưa ' + child.name + ' lên'}
              disabled={pending || index === 0}
              onClick={() => void act(() => commands.moveCategory(category.id, -1, child.id))}
            >
              Lên
            </button>
            <button
              type="button"
              className="text-button"
              aria-label={'Đưa ' + child.name + ' xuống'}
              disabled={pending || index === active.length - 1}
              onClick={() => void act(() => commands.moveCategory(category.id, 1, child.id))}
            >
              Xuống
            </button>
            <button
              type="button"
              className="text-button"
              aria-label={'Ẩn ' + child.name}
              disabled={pending}
              onClick={() =>
                void act(() => commands.archiveSubcategory(category.id, child.id, true))
              }
            >
              Ẩn
            </button>
          </div>
        </div>
      ))}
      {!category.archivedAt && (
        <>
          <label>
            {children.some((c) => c.id === draft.id) ? 'Tên mục con đang sửa' : 'Tên mục con mới'}
            <input
              maxLength={200}
              disabled={pending}
              value={draft.name}
              onChange={(e) => {
                setDraft((v) => ({ ...v, name: e.target.value }));
                onDirty();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (draft.name.trim()) save();
                }
              }}
            />
          </label>
          <div className="actions">
            <button
              type="button"
              className="secondary"
              disabled={pending || !draft.name.trim()}
              onClick={save}
            >
              {pending ? 'Đang lưu mục con…' : 'Lưu mục con'}
            </button>
            {children.some((c) => c.id === draft.id) && (
              <button
                type="button"
                className="text-button"
                disabled={pending}
                onClick={() => setDraft({ id: crypto.randomUUID(), name: '' })}
              >
                Thêm mục con khác
              </button>
            )}
          </div>
        </>
      )}
      {archived.length > 0 && (
        <details>
          <summary>Mục con đã ẩn ({archived.length})</summary>
          {archived.map((child) => (
            <div className="row" key={child.id}>
              <span>{child.name}</span>
              <button
                type="button"
                className="text-button"
                disabled={pending}
                onClick={() =>
                  void act(() => commands.archiveSubcategory(category.id, child.id, false))
                }
              >
                Khôi phục {child.name}
              </button>
            </div>
          ))}
        </details>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
