import { escapeHtml } from "@/lib/editor-html";

export function formattedBibliographyPaste(html: string): string | null {
  const text = bibliographyEditorText(html);
  return /\*[^*\n]+\*/.test(text) ? text : null;
}

export function bibliographyEditorText(html: string): string {
  const document = new DOMParser().parseFromString(html, "text/html");
  document.querySelectorAll("script, style").forEach((node) => node.remove());
  const blocks = /^(P|DIV|LI|H[1-6])$/;

  function serialize(node: Node, italic = false): string {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
    if (!(node instanceof Element)) return "";
    const tag = node.tagName;
    const italicHere = tag === "EM" || tag === "I" ||
      /(?:^|;)\s*font-style\s*:\s*(?:italic|oblique)\b/i.test(node.getAttribute("style") ?? "");
    if (tag === "BR") return "\n";
    const content = Array.from(node.childNodes, (child) => serialize(child, italic || italicHere)).join("");
    if (!content.trim()) return blocks.test(tag) ? "" : content;
    const marked = italicHere && !italic ? content.replace(/^(\s*)(.*?)(\s*)$/s, "$1*$2*$3") : content;
    return blocks.test(tag) ? "\n\n" + marked + "\n\n" : marked;
  }

  const text = serialize(document.body).trim();
  return text.replace(/\n[ \t]*\n(?:[ \t]*\n)*/g, "\n\n")
    .replace(/^(@[^\n]+)\n\n/gm, "$1\n");
}
export function bibliographyPasteHtml(html: string): string {
  return bibliographyEditorText(html).split(/\n\n/).filter(Boolean)
    .map((block) => `<p>${escapeHtml(block).replace(/\*([^*\n]+)\*/g, "<em>$1</em>").replace(/\n/g, "<br>")}</p>`)
    .join("");
}
