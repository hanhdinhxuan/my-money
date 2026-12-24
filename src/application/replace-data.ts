import type { Commands } from './commands';
import { MoneyError } from '../domain/model';
import { validate } from '../domain/validate';
import { clearDrafts, snapshotDrafts, restoreDrafts } from '../infrastructure/drafts';

/** Fail before replacing the ledger if its separate draft store cannot be cleared.
 * If the DB transaction rejects, recover the previous drafts as well. A crash between
 * these stores can discard drafts, but cannot partially replace the ledger. */
export async function replaceData(commands: Commands, data: unknown) {
  const valid = validate(data, commands.today());
  const drafts = snapshotDrafts();
  try {
    await clearDrafts();
  } catch {
    let recovered = true;
    try {
      await restoreDrafts(drafts);
    } catch {
      recovered = false;
    }
    throw new MoneyError(
      'storage',
      'Chưa thể chuẩn bị lưu trữ bản nháp. Dữ liệu chính chưa thay đổi. ' +
        (recovered
          ? 'Bản nháp cũ đã được giữ lại.'
          : 'Bản nháp đang giữ trong phiên này; hãy thử lại trước khi đóng ứng dụng.'),
    );
  }
  try {
    await commands.replace(valid);
  } catch (error) {
    try {
      await restoreDrafts(drafts);
    } catch {
      throw new MoneyError(
        'storage',
        'Không thể thay thế dữ liệu. Dữ liệu chính cũ được giữ nguyên; bản nháp đang ở phiên này, hãy thử lưu lại trước khi đóng ứng dụng.',
      );
    }
    throw error;
  }
}
