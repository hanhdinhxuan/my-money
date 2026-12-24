import { MoneyText } from './Amount';
import { planAllocation, type AdvisoryCap } from '../features/plan-allocation';
import { money } from '../shared/format';

export function AllocationRow({ cap, caps }: { cap: number | null; caps: readonly AdvisoryCap[] }) {
  const result = planAllocation(cap, caps);
  if (!result.ok)
    return (
      <p role="status" className="notice">
        Không thể tính tổng giới hạn danh mục vì vượt giới hạn số an toàn. Các giới hạn này chỉ để
        tham khảo.
      </p>
    );
  if (result.unallocated === null)
    return (
      <div className="row">
        <span>Tổng giới hạn danh mục</span>
        <span>
          <MoneyText text={money(result.allocated)} />
          <small className="hint">Chưa đặt ngân sách chung</small>
        </span>
      </div>
    );
  return (
    <div className={'row allocation-row' + (result.unallocated < 0 ? ' danger' : '')}>
      <strong>
        {result.unallocated < 0 ? 'Giới hạn danh mục vượt ngân sách' : 'Chưa phân bổ'}
      </strong>
      <span>
        <MoneyText text={money(Math.abs(result.unallocated))} />
      </span>
    </div>
  );
}
