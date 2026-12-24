import { MoneyError, type Snapshot } from '../domain/model';
export class DeviceDateError extends MoneyError {
  constructor(public latestDate: string) {
    super(
      'validation',
      'Ngày giờ trên thiết bị đang sớm hơn dữ liệu đã ghi (' +
        latestDate.split('-').reverse().join('/') +
        '). Hãy kiểm tra ngày giờ và múi giờ trong cài đặt thiết bị rồi thử lại. Dữ liệu đã ghi được giữ nguyên.',
    );
  }
}
export function assertDeviceDate(s: Snapshot, today: string) {
  let latest = '';
  for (const wallet of s.wallets) if (wallet.openedOn > latest) latest = wallet.openedOn;
  for (const transaction of s.transactions)
    if (transaction.date > latest) latest = transaction.date;
  if (latest > today) throw new DeviceDateError(latest);
}
