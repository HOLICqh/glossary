export type CitationRange = { start: number; end: number };
export type CitationReview = { text: string; ranges: CitationRange[] };

export function reviewPassageNumbers(text: string, affected: number[]): CitationReview {
  const ranges = [...text.matchAll(/\[\s*\d+(?:\s*[,;，、–—-]\s*\d+)*\s*\]/gu)]
    .flatMap(({ 0: label, index }) => {
      const numbers = [...label.matchAll(/\d+/g)].map(([number]) => Number(number));
      const spans = [...label.matchAll(/(?<!\d)(?=(\d+)\s*[–—-]\s*(\d+))/gu)];
      const matches = affected.some((number) => numbers.includes(number) || spans.some(([, first, last]) =>
        number >= Math.min(Number(first), Number(last)) && number <= Math.max(Number(first), Number(last))));
      return matches ? [{ start: index, end: index + label.length }] : [];
    });
  return { text, ranges };
}

export function updateCitationReview(review: CitationReview, text: string): CitationReview {
  if (review.text === text) return review;
  let start = 0;
  while (start < Math.min(review.text.length, text.length) && review.text[start] === text[start]) start++;
  let oldEnd = review.text.length;
  let newEnd = text.length;
  while (oldEnd > start && newEnd > start && review.text[oldEnd - 1] === text[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  const shift = newEnd - oldEnd;
  return { text, ranges: review.ranges.flatMap((range) => {
    if (range.end <= start) return [range];
    if (range.start >= oldEnd) return [{ start: range.start + shift, end: range.end + shift }];
    return [];
  }) };
}

export function citationDomRanges(editor: HTMLElement, ranges: CitationRange[]): Range[] {
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  const nodes: { node: Node; start: number; end: number }[] = [];
  let end = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const start = end;
    end += node.textContent?.length ?? 0;
    if (end > start) nodes.push({ node, start, end });
  }
  return ranges.flatMap(({ start, end }) => {
    const first = nodes.find((node) => node.end > start);
    const last = nodes.find((node) => node.end >= end);
    if (!first || !last) return [];
    const range = document.createRange();
    range.setStart(first.node, start - first.start);
    range.setEnd(last.node, end - last.start);
    return [range];
  });
}
