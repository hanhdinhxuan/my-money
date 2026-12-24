/** Public names of the single transaction-submit action after the v5 copy update.
 * Does not match entity Save; money/dependency assertions remain in each test. */
export const transactionSaveName =
  /^(?:Lưu (?:giao dịch|chi tiêu|thu nhập|chuyển tiền|hoàn tiền|thay đổi giao dịch)|Lưu · [\d.]+[ \u00a0]₫|Xác nhận đã trả|Thử lại lưu)$/;
