import { it, expect } from 'vitest';
import { exportCSV } from '../../src/infrastructure/backup';
import { fixture, tx } from '../fixture';
// Independent state-machine reader: quoted newlines and doubled quotes are data.
function parse(raw: string) {
  const rows: string[][] = [],
    row: string[] = [];
  let field = '',
    quoted = false;
  for (let i = 1; i < raw.length; i++) {
    const c = raw[i];
    if (c === '"') {
      if (quoted && raw[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === ',' && !quoted) {
      row.push(field);
      field = '';
    } else if (c === '\r' && raw[i + 1] === '\n' && !quoted) {
      row.push(field);
      rows.push([...row]);
      row.length = 0;
      field = '';
      i++;
    } else field += c;
  }
  expect(quoted).toBe(false);
  row.push(field);
  rows.push(row);
  return rows;
}
it('DATA-043 DATA-044 actual CSV roundtrip preserves comma quote newline Vietnamese BOM and neutralizes formula prefixes', () => {
  const s = fixture();
  s.wallets[0].name = 'Ví, "chính"';
  s.categories[0].name = 'Ăn\nuống';
  const notes = ['Tiếng Việt, "đủ"\ndòng mới', '=SUM(1,2)', ' +123', '\t-123', '\n@cmd'];
  s.transactions = notes.map((note, i) => tx({ id: 'csv-' + i, note, amount: i + 1 }));
  const csv = exportCSV(s);
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  const rows = parse(csv);
  expect(rows[0]).toEqual(['Ngày', 'Loại', 'Số tiền', 'Ví', 'Danh mục', 'Ghi chú', 'Danh mục con']);
  expect(rows).toHaveLength(6);
  for (let i = 0; i < notes.length; i++)
    expect(rows[i + 1]).toEqual([
      '2026-11-30',
      'expense',
      String(i + 1),
      'Ví, "chính"',
      'Ăn\nuống',
      i === 0 ? notes[i] : "'" + notes[i],
      '',
    ]);
});
