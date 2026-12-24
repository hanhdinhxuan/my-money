import { type Category, type Snapshot, setting, setSetting } from './model';

export const catalogVersion = 1;
export const categoryNameKey = (name: string) =>
  name.trim().replace(/\s+/g, ' ').normalize('NFC').toLocaleLowerCase('vi');
export const categoryPresets: ReadonlyArray<
  readonly [string, Category['type'], readonly string[]]
> = [
  ['Ăn uống', 'expense', ['Ăn sáng', 'Ăn trưa', 'Ăn tối', 'Cà phê', 'Ăn vặt']],
  ['Đi chợ', 'expense', ['Rau củ', 'Thịt cá', 'Trái cây', 'Gia vị', 'Thực phẩm khác']],
  ['Nhà ở', 'expense', ['Tiền thuê nhà', 'Phí chung cư', 'Sửa chữa', 'Nội thất']],
  ['Di chuyển', 'expense', ['Xăng xe', 'Gửi xe', 'Xe công nghệ', 'Xe công cộng', 'Bảo dưỡng']],
  ['Sinh hoạt', 'expense', ['Đồ dùng gia đình', 'Vệ sinh', 'Giặt ủi', 'Chăm sóc cá nhân']],
  ['Sức khỏe', 'expense', ['Khám bệnh', 'Thuốc', 'Nha khoa', 'Thể thao']],
  ['Học tập', 'expense', ['Học phí', 'Sách', 'Khóa học', 'Dụng cụ học tập']],
  ['Giải trí', 'expense', ['Xem phim', 'Trò chơi', 'Du lịch', 'Hoạt động khác']],
  ['Mua sắm', 'expense', ['Quần áo', 'Giày dép', 'Mỹ phẩm', 'Điện tử', 'Phụ kiện']],
  ['Hóa đơn', 'expense', ['Điện', 'Nước', 'Internet', 'Điện thoại']],
  ['Đăng ký dịch vụ', 'expense', ['Xem phim/nhạc', 'Phần mềm', 'Lưu trữ', 'Dịch vụ khác']],
  ['Quà tặng', 'expense', ['Gia đình', 'Bạn bè', 'Đám cưới', 'Từ thiện']],
  ['Thú cưng', 'expense', ['Thức ăn', 'Khám chữa bệnh', 'Phụ kiện', 'Chăm sóc']],
  ['Khác', 'expense', ['Phí dịch vụ', 'Chi phát sinh', 'Khoản khác']],
  [
    'Thu nhập',
    'income',
    ['Lương', 'Thưởng', 'Làm thêm', 'Kinh doanh', 'Lãi tiền gửi', 'Lì xì/quà tặng', 'Thu khác'],
  ],
];

/** Append once, without mutating any old record, ledger row, archived choice or ordering. */
export function supplementCategoryCatalog(
  s: Snapshot,
  uid: () => string = () => crypto.randomUUID(),
) {
  if (setting(s, 'categoryCatalogVersion') === catalogVersion)
    return { categories: 0, subcategories: 0 };
  let categories = 0,
    subcategories = 0;
  let order = Math.max(-1, ...s.categories.map((c) => c.sortOrder)) + 1;
  for (const [name, type, names] of categoryPresets) {
    const matches = s.categories.filter(
      (c) => c.type === type && categoryNameKey(c.name) === categoryNameKey(name),
    );
    if (matches.length > 1 || matches[0]?.archivedAt) continue;
    const old = matches[0];
    const children = [...(old?.subcategories ?? [])];
    let childOrder = Math.max(-1, ...children.map((c) => c.sortOrder)) + 1;
    for (const childName of names) {
      if (children.some((c) => categoryNameKey(c.name) === categoryNameKey(childName))) continue;
      children.push({ id: uid(), name: childName, sortOrder: childOrder++ });
      subcategories++;
    }
    if (old) {
      if (children.length !== (old.subcategories?.length ?? 0))
        s.categories = s.categories.map((c) =>
          c.id === old.id ? { ...c, subcategories: children } : c,
        );
    } else {
      s.categories.push({
        id: uid(),
        name,
        type,
        icon: 'tag',
        defaultBudgetClass: 'flexible',
        defaultNecessity: 'unknown',
        sortOrder: order++,
        subcategories: children,
      });
      categories++;
    }
  }
  setSetting(s, 'categoryCatalogVersion', catalogVersion);
  return { categories, subcategories };
}

export function categoryPath(s: Snapshot, categoryId: string, subcategoryId?: string) {
  const parent = s.categories.find((c) => c.id === categoryId);
  const child = parent?.subcategories?.find((c) => c.id === subcategoryId);
  return parent ? parent.name + (child ? ' › ' + child.name : '') : '';
}
