/** Runs inside the browser. Check complete amounts even when digit groups use separate spans. */
export function inspectMoneyLayout(allowGroupWrap = false) {
  const bad: { text: string; lines: number; owner: string }[] = [];
  const lines = (element: Element) => {
    const tops = new Set<number>(),
      walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) if (rect.width > 0) tops.add(Math.round(rect.top));
    }
    return tops.size;
  };
  for (const amount of document.querySelectorAll('.money-amount')) {
    if (amount.closest('.sr-only') || !amount.getClientRects().length) continue;
    const count = lines(amount);
    if (!allowGroupWrap && count > 1)
      bad.push({ text: amount.textContent ?? '', lines: count, owner: 'money-amount' });
    for (const group of amount.querySelectorAll('.money-group')) {
      const n = lines(group);
      if (n > 1) bad.push({ text: group.textContent ?? '', lines: n, owner: 'money-group' });
    }
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT),
    pattern = /[-+−]?\d{1,3}(?:\.\d{3})*\u00a0₫/g;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text,
      owner = text.parentElement;
    if (
      !owner ||
      owner.closest('.sr-only,.money-amount,script,style,option') ||
      !owner.getClientRects().length
    )
      continue;
    for (const match of text.data.matchAll(pattern)) {
      const range = document.createRange();
      range.setStart(text, match.index);
      range.setEnd(text, match.index + match[0].length);
      const count = new Set(
        [...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)),
      ).size;
      if (count > 1)
        bad.push({ text: match[0], lines: count, owner: owner.className || owner.tagName });
    }
  }
  return bad;
}
