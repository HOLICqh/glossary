export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

type CtextMode = "view" | "preview" | "edit";

function ctextLink(href: string, label: string, mode: CtextMode): string | null {
  try {
    const url = new URL(href);
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port ||
      !["ctext.org", "www.ctext.org"].includes(url.hostname)) return null;
    const safeHref = escapeHtml(url.href).replace(/"/g, "&quot;");
    return `<a class="ctext-link" href="${safeHref}">${mode === "edit" ? label || safeHref : "ctext"}</a>`;
  } catch {
    return null;
  }
}

function sanitizeInlineNode(node: Node, preserveGlossaryLinks: boolean, ctext?: CtextMode): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const value = node.textContent ?? "";
    if (!ctext) return escapeHtml(value);
    const ordinaryText = (text: string) => escapeHtml(ctext === "view" ? text.replace(/#[\p{L}\p{N}_-]+/gu, "") : text);
    let offset = 0;
    let html = "";
    for (const match of value.matchAll(/https?:\/\/[^\s<>"'，。；、）】]+/gi)) {
      const href = match[0].replace(/[.,;:!?)\]]+$/, "");
      const anchor = ctextLink(href, escapeHtml(href), ctext);
      if (!anchor) continue;
      html += ordinaryText(value.slice(offset, match.index)) + anchor;
      offset = match.index + href.length;
    }
    return html + ordinaryText(value.slice(offset));
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return "";
  }

  const element = node as HTMLElement;
  const tag = element.tagName.toLowerCase();
  const content = Array.from(element.childNodes)
    .map((child) => sanitizeInlineNode(child, preserveGlossaryLinks, tag === "a" ? undefined : ctext)).join("");

  if (tag === "a" && ctext) {
    const anchor = ctextLink(element.getAttribute("href") ?? "", content, ctext);
    if (anchor) return anchor;
  }

  if (tag === "br") {
    return "<br>";
  }

  if (tag === "em" || tag === "i") {
    return `<em>${content}</em>`;
  }

  if (tag === "strong" || tag === "b") {
    return `<strong>${content}</strong>`;
  }

  if (tag === "a" && preserveGlossaryLinks) {
    const id = element.getAttribute("data-entry-id");
    if (id && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id) && element.getAttribute("href") === `/entries/${id}`) {
      return `<a class="glossary-link" href="/entries/${id}" data-entry-id="${id}">${content}</a>`;
    }
  }

  return content;
}

export function sanitizePastedHtml(html: string, singleLine = false, preserveGlossaryLinks = false, ctext?: CtextMode): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");
  const sanitize = (node: Node) => sanitizeInlineNode(node, preserveGlossaryLinks, ctext);

  if (singleLine) {
    return Array.from(doc.body.childNodes)
      .map(sanitize)
      .join("")
      .replace(/\s+/g, " ")
      .trim();
  }

  const blockTags = new Set([
    "p",
    "div",
    "section",
    "article",
    "blockquote",
    "li",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6"
  ]);

  const blocks: string[] = [];
  let inlineBuffer = "";

  function flushInlineBuffer() {
    const normalized = inlineBuffer
      .replace(/(?:<br>\s*){2,}/g, "</p><p>")
      .replace(/\s+/g, " ")
      .trim();
    inlineBuffer = "";

    if (!normalized) {
      return;
    }

    normalized.split("</p><p>").forEach((part) => {
      blocks.push(`<p>${part.replace(/^<p>|<\/p>$/g, "")}</p>`);
    });
  }

  for (const node of Array.from(doc.body.childNodes)) {
    if (node.nodeType === Node.ELEMENT_NODE && blockTags.has((node as HTMLElement).tagName.toLowerCase())) {
      flushInlineBuffer();
      const content = Array.from(node.childNodes).map(sanitize).join("").trim();
      if (content) {
        blocks.push(`<p>${content}</p>`);
      }
      continue;
    }

    inlineBuffer += sanitize(node);
  }

  flushInlineBuffer();

  return blocks.join("") || `<p>${escapeHtml(doc.body.textContent?.trim() ?? "")}</p>`;
}

export function sanitizePastedText(text: string, singleLine = false): string {
  if (singleLine) {
    return escapeHtml(text.replace(/\s+/g, " ").trim());
  }

  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

export function normalizeInsertedText(text: string, beforeText: string): string {
  if (text === "\"") {
    return shouldUseOpeningQuote(beforeText) ? "“" : "”";
  }

  if (text === "'") {
    return shouldUseOpeningQuote(beforeText) ? "‘" : "’";
  }

  return text;
}

function shouldUseOpeningQuote(beforeText: string): boolean {
  const previous = beforeText.slice(-1);
  if (!previous) {
    return true;
  }

  return /[\s([{\-–—/]/.test(previous);
}
