import { MoneyInput } from '../components/MoneyInput';
import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { Wallet as WalletIcon, ShieldCheck, Check, ArrowRight } from 'lucide-react';
import type { Commands } from '../application/commands';
import type { Wallet } from '../domain/model';
import { readDraftObject, writeDraft, removeDraft, flushDrafts } from '../infrastructure/drafts';
import { money, errorMessage } from '../shared/format';
import { PageHeader } from '../components/UI';
const key = 'money-draft:onboarding';
const titles = ['Quản lý tiền của bạn', 'Tạo ví đầu tiên', 'Sẵn sàng sử dụng'];
const kinds: Record<Wallet['kind'], string> = {
  bank: 'Ngân hàng',
  cash: 'Tiền mặt',
  ewallet: 'Ví điện tử',
  other: 'Khác',
};
function integerInput(value: string, negative = false) {
  return (
    value === '' ||
    ((negative ? /^-?\d+$/ : /^\d+$/).test(value) &&
      Number.isSafeInteger(Number(value)) &&
      Math.abs(Number(value)) <= 1e12)
  );
}
export function Onboarding({
  commands,
  onDone,
  draftWarning,
}: {
  commands: Commands;
  onDone: () => void;
  draftWarning?: string;
}) {
  const [v, setV] = useState<Record<string, string>>(() => {
    const saved = readDraftObject(key);
    const step =
      saved.saveAttempted === 'true'
        ? 2
        : Math.min(2, Number(saved.step ?? (Object.keys(saved).length ? '1' : '0')) || 0);
    return {
      name: 'Ngân hàng',
      kind: 'bank',
      protected: 'false',
      opening: '',
      cap: '',
      cycleDay: '1',
      ...saved,
      step: String(step),
      operationId: saved.operationId ?? crypto.randomUUID(),
    };
  });
  const [pending, setPending] = useState(false),
    [error, setError] = useState('');
  const busy = useRef(false),
    depth = useRef(0),
    stepRef = useRef(0);
  const op = useRef(v.operationId);
  const step = Math.max(0, Math.min(2, Number(v.step) || 0));
  stepRef.current = step;
  const attempted = v.saveAttempted === 'true';
  const legacyPlan = v.cap !== '' || v.cycleDay !== '1';
  const walletValid =
    Boolean(v.name.trim()) &&
    v.name.trim().length <= 200 &&
    integerInput(v.opening, true) &&
    v.kind in kinds;
  const budgetValid =
    integerInput(v.cap) &&
    Number(v.cycleDay) >= 1 &&
    Number(v.cycleDay) <= 31 &&
    Number.isInteger(Number(v.cycleDay));
  const update = (patch: Record<string, string>) => {
    setV((previous) => {
      const next = { ...previous, ...patch };
      writeDraft(key, JSON.stringify(next));
      return next;
    });
  };
  const go = (next: number, replace = false) => {
    if (busy.current) return;
    update({ step: String(next) });
    const state = { ...history.state, route: 'home', onboardingStep: next };
    if (replace) history.replaceState(state, '');
    else {
      history.pushState(state, '');
      depth.current++;
    }
    setError('');
    window.scrollTo(0, 0);
  };
  const back = () => {
    if (busy.current || attempted || stepRef.current === 0) return;
    if (depth.current > 0) history.back();
    else go(stepRef.current - 1, true);
  };
  const backRef = useRef(back);
  backRef.current = back;
  const attemptedRef = useRef(attempted);
  attemptedRef.current = attempted;
  useEffect(() => {
    history.replaceState({ ...history.state, route: 'home', onboardingStep: stepRef.current }, '');
    const pop = (event: PopStateEvent) => {
      if (busy.current || attemptedRef.current) {
        history.pushState({ ...history.state, route: 'home', onboardingStep: stepRef.current }, '');
        return;
      }
      depth.current = Math.max(0, depth.current - 1);
      const next = Math.max(0, Math.min(2, Number(event.state?.onboardingStep) || 0));
      setV((previous) => {
        const value = { ...previous, step: String(next) };
        writeDraft(key, JSON.stringify(value));
        return value;
      });
    };
    const nativeBack = (event: Event) => {
      if (stepRef.current > 0 || busy.current) {
        event.preventDefault();
        backRef.current();
      }
    };
    window.addEventListener('popstate', pop);
    window.addEventListener('money-back-request', nativeBack);
    return () => {
      window.removeEventListener('popstate', pop);
      window.removeEventListener('money-back-request', nativeBack);
    };
  }, []);
  useEffect(() => {
    writeDraft(key, JSON.stringify(v));
  }, [v]);
  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy.current) return;
    if (step === 0) {
      go(1);
      return;
    }
    if (step === 1) {
      if (walletValid) go(2);
      return;
    }
    if (!walletValid || !budgetValid) return;
    busy.current = true;
    setPending(true);
    setError('');
    try {
      const attempted = { ...v, operationId: op.current, saveAttempted: 'true' };
      setV(attempted);
      writeDraft(key, JSON.stringify(attempted));
      await flushDrafts();
      await commands.onboard(
        v.name,
        Number(v.opening || 0),
        v.cap === '' ? null : Number(v.cap),
        op.current,
        {
          kind: v.kind as Wallet['kind'],
          protected: v.protected === 'true',
          cycleDay: Number(v.cycleDay),
        },
      );
      removeDraft(key);
      await flushDrafts();
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      busy.current = false;
      setPending(false);
    }
  };
  return (
    <main>
      <form className="onboarding-wizard" onSubmit={submit}>
        <div className="wizard-main">
          <PageHeader title={titles[step]} onBack={step > 0 && !attempted ? back : undefined} />
          {step > 0 && <p className="hint">Bước {step} / 2</p>}
          {step === 0 && (
            <>
              <div className="welcome-mark">
                <WalletIcon size={32} />
              </div>
              <h2 className="welcome-title">Biết tiền đi đâu.</h2>
              <p className="muted">Ghi thu chi hằng ngày và biết tiền của bạn đi đâu.</p>
              <section className="panel welcome-facts">
                <div className="menu-row">
                  <span className="icon-tile">
                    <ShieldCheck size={21} />
                  </span>
                  <div>
                    <strong>Dữ liệu trên thiết bị</strong>
                    <p className="hint">Không tài khoản, không đồng bộ.</p>
                  </div>
                </div>
                <div className="menu-row">
                  <span className="icon-tile">
                    <Check size={21} />
                  </span>
                  <div>
                    <strong>Bắt đầu từ số dư thật</strong>
                    <p className="hint">Không tính số dư ban đầu là thu nhập.</p>
                  </div>
                </div>
              </section>
            </>
          )}
          {step === 1 && (
            <>
              <label>
                Tên ví
                <input
                  required
                  maxLength={200}
                  autoComplete="off"
                  aria-invalid={!v.name.trim()}
                  value={v.name}
                  onChange={(e) => update({ name: e.target.value })}
                />
              </label>
              {!v.name.trim() && <p className="field-error">Nhập tên ví để tiếp tục.</p>}
              <label>
                Loại ví
                <select value={v.kind} onChange={(e) => update({ kind: e.target.value })}>
                  {Object.entries(kinds).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Số dư hiện tại (đ)
                <MoneyInput
                  value={v.opening}
                  onValueChange={(raw) => update({ opening: raw })}
                  placeholder="0"
                  aria-invalid={!integerInput(v.opening, true)}
                />
              </label>
              {integerInput(v.opening, true) ? (
                <p className="hint">
                  {v.opening === '' ? (
                    'Không bắt buộc. Bỏ trống nếu chưa rõ, nhập sau cũng được.'
                  ) : (
                    <>{money(Number(v.opening))} · Đây là tiền đang có, không tính là thu nhập.</>
                  )}
                </p>
              ) : (
                <p className="field-error">
                  Nhập số tiền nguyên trong giới hạn ±1.000.000.000.000 ₫.
                </p>
              )}
              <label>
                Ví này dùng để
                <select value={v.protected} onChange={(e) => update({ protected: e.target.value })}>
                  <option value="false">Chi tiêu</option>
                  <option value="true">Để dành, không tiêu</option>
                </select>
              </label>
              <p className="hint">Có thể thêm ví khác sau trong mục Ví.</p>
            </>
          )}
          {step === 2 && (
            <>
              <section className="panel onboarding-summary">
                <div className="row">
                  <span>
                    <strong>{v.name}</strong>
                    <span className="hint">
                      {kinds[v.kind as Wallet['kind']]} ·{' '}
                      {v.protected === 'true' ? 'Ví để dành' : 'Ví chi tiêu'}
                    </span>
                  </span>
                  <strong>{v.opening === '' ? 'Chưa nhập số dư' : money(Number(v.opening))}</strong>
                </div>
                <p className="hint">
                  {v.opening === ''
                    ? 'Bạn vẫn ghi thu chi bình thường và nhập số dư sau trong mục Ví. '
                    : 'Số dư này không tính là thu nhập. '}
                  Bạn có thể ghi khoản thu hoặc chi đầu tiên ngay sau khi vào ứng dụng.
                </p>
              </section>
              {legacyPlan && (
                <section className="panel onboarding-advice">
                  <strong>Kế hoạch từ bản nháp trước</strong>
                  <p className="hint">
                    Ngân sách:{' '}
                    {integerInput(v.cap)
                      ? v.cap === ''
                        ? 'Chưa thiết lập'
                        : money(Number(v.cap))
                      : 'Số tiền không hợp lệ'}
                    . Chu kỳ bắt đầu ngày {v.cycleDay}.
                  </p>
                  {!attempted && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => update({ cap: '', cycleDay: '1' })}
                    >
                      Bỏ kế hoạch đã nhập
                    </button>
                  )}
                  {!budgetValid && (
                    <p className="field-error">Bỏ kế hoạch đã nhập để tiếp tục ghi thu chi.</p>
                  )}
                </section>
              )}
              {attempted && (
                <p className="hint">
                  Đang giữ nguyên thông tin của lần lưu trước để thử lại an toàn.
                </p>
              )}
            </>
          )}

          {(draftWarning || error) && (
            <div className="error" role="alert">
              <p>{error || draftWarning}</p>
              {draftWarning && (
                <button
                  type="button"
                  className="text-button"
                  onClick={() =>
                    void flushDrafts()
                      .then(() => setError(''))
                      .catch((err) => setError(errorMessage(err)))
                  }
                >
                  Thử lưu lại bản nháp
                </button>
              )}
            </div>
          )}
        </div>
        <footer className="wizard-footer">
          <button
            className="primary"
            disabled={
              pending ||
              (step === 1 && !walletValid) ||
              (step === 2 && (!budgetValid || !walletValid))
            }
          >
            {pending ? (
              'Đang thiết lập…'
            ) : step === 0 ? (
              'Bắt đầu'
            ) : step === 2 ? (
              'Vào ứng dụng'
            ) : (
              <>
                Tiếp tục <ArrowRight size={18} />
              </>
            )}
          </button>
        </footer>
      </form>
    </main>
  );
}
