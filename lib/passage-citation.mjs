// Require Chinese sentence punctuation followed by a recognizable locator.
const suffix = /[。！？][」』”’）】]*\s*((?:[（(]\d+(?:[./–-]\d+)+[）)]|[A-Z]\d+\.?|(?:[\p{Script=Latin}\p{M}]+(?:\s+[\p{Script=Latin}\p{M}]+)*(?:\s+\d{4})?\s*[:：,]\s*(?:ch\.\s*)?\d)[^\p{Script=Han}]*))\s*$/u;

export function splitPassageCitation(html, document) {
  const root = document.createElement("div");
  root.innerHTML = html;
  const text = root.textContent;
  const match = suffix.exec(text);
  if (!match) return { quotationHtml: html, citationHtml: "" };

  let offset = match.index + match[0].indexOf(match[1]);
  const walker = document.createTreeWalker(root, 4);
  let node;
  while ((node = walker.nextNode())) {
    if (offset < node.length) {
      const range = document.createRange();
      range.selectNodeContents(root);
      range.setStart(node, offset);
      if (offset === 0) {
        let start = node;
        while (start.parentNode !== root && start === start.parentNode.firstChild) {
          start = start.parentNode;
        }
        range.setStartBefore(start);
      }
      const citation = document.createElement("div");
      citation.append(range.extractContents());
      return { quotationHtml: root.innerHTML, citationHtml: citation.innerHTML };
    }
    offset -= node.length;
  }
  return { quotationHtml: html, citationHtml: "" };
}
