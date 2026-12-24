import {
  Utensils,
  ShoppingBasket,
  House,
  Car,
  HeartPulse,
  BookOpen,
  Gamepad2,
  ShoppingBag,
  BriefcaseBusiness,
  ReceiptText,
  Tag,
} from 'lucide-react';
import { normalize } from '../shared/format';
export function CategoryIcon({ name }: { name: string }) {
  const value = normalize(name);
  const Icon = /an uong|ca phe/.test(value)
    ? Utensils
    : /di cho|thuc pham/.test(value)
      ? ShoppingBasket
      : /nha o|tien nha/.test(value)
        ? House
        : /di chuyen|xang|xe/.test(value)
          ? Car
          : /suc khoe|y te/.test(value)
            ? HeartPulse
            : /hoc tap/.test(value)
              ? BookOpen
              : /giai tri/.test(value)
                ? Gamepad2
                : /mua sam/.test(value)
                  ? ShoppingBag
                  : /luong|thu nhap/.test(value)
                    ? BriefcaseBusiness
                    : /hoa don|dien nuoc/.test(value)
                      ? ReceiptText
                      : Tag;
  return <Icon size={21} aria-hidden="true" />;
}
