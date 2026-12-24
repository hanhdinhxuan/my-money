import { amountsHidden } from './amount-privacy';
const vndNumber = new Intl.NumberFormat('vi-VN');
export const money = (n: number) => (amountsHidden() ? '••••' : vndNumber.format(n)) + '\u00a0₫';
export const dayLabel = (d: string) => d.split('-').reverse().join('/');
export const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
export function errorMessage(error: unknown) {
  if (error instanceof Error && 'code' in error) return error.message;
  if (error instanceof Error && error.name === 'ZodError')
    return 'Kiểm tra lại dữ liệu: số tiền nguyên trong giới hạn, tên và ngày hợp lệ.';
  if (
    error instanceof Error &&
    /Quota|Storage|Database|OpenFailed|UnknownError|Version|Abort|InvalidState/.test(error.name)
  )
    return 'Không thể lưu hoặc mở dữ liệu trên thiết bị. Dữ liệu cũ được giữ nguyên. Hãy kiểm tra dung lượng/quyền lưu trữ rồi thử lại.';
  return 'Chưa thể xác nhận thao tác đã hoàn tất. Kiểm tra dữ liệu đang có rồi thử lại.';
}
