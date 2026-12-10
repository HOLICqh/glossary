import { JSDOM } from "jsdom";
import { Document, Packer, Paragraph, TextRun } from "docx";

import { splitEditorialNote, stripHashtagsFromHtml } from "@/lib/body";
import { formatHeading, parseHeadingInput, stripHtmlTags } from "@/lib/heading";
import { containsHan } from "@/lib/pinyin";
import { splitPassageCitation } from "@/lib/passage-citation.mjs";
import { sortBibliography } from "@/lib/research-bibliography";
import type { AttachedPassage, PassageExportOptions, ResearchReference } from "@/lib/research-types";
import type { GlossaryEntry } from "@/lib/types";

function rtfDocument(content: string, includeKai: boolean): string {
  const kai = includeKai ? "{\\f1\\fnil\\fcharset136 Kaiti TC;}" : "";
  return `{\\rtf1\\ansi\\ansicpg1252\\uc1\\deff0{\\fonttbl{\\f0\\froman Times New Roman;}${kai}}\\f0\\fs24\n${content}\n}`;
}

function domParagraphs(html: string): TextRun[][] {
  const dom = new JSDOM(`<body>${html}</body>`);
  const blocks = Array.from(dom.window.document.body.children);

  return blocks.map((block) =>
    Array.from(block.childNodes).flatMap((node) => {
      if (node.nodeType === dom.window.Node.TEXT_NODE) {
        return [new TextRun(node.textContent ?? "")];
      }

      if (node.nodeType === dom.window.Node.ELEMENT_NODE) {
        const element = node as HTMLElement;
        const text = element.textContent ?? "";
        const bold = ["strong", "b"].includes(element.tagName.toLowerCase());
        const italics = ["em", "i"].includes(element.tagName.toLowerCase());
        return [new TextRun({ text, bold, italics })];
      }

      return [];
    })
  );
}

export function sortEntriesForExport(entries: GlossaryEntry[]): GlossaryEntry[] {
  return entries.slice().sort((left, right) => left.sort_key.localeCompare(right.sort_key));
}

export async function exportEntriesToDocx(entries: GlossaryEntry[]): Promise<Buffer> {
  const doc = new Document({
    sections: [
      {
        children: sortEntriesForExport(entries).flatMap((entry) => {
          const blocks = domParagraphs(splitEditorialNote(entry.body_rich_text).body);
          const heading = exportHeadingParts(entry);
          return [
            new Paragraph({
              children: [
                new TextRun({ text: heading.pinyin, bold: true }),
                new TextRun(heading.characters ? ` ${heading.characters}` : ""),
                new TextRun(`. ${entry.english_gloss_or_translation}`)
              ]
            }),
            ...blocks.map((runs) => new Paragraph({ children: runs.length ? runs : [new TextRun("")] })),
            new Paragraph("")
          ];
        })
      }
    ]
  });

  return Buffer.from(await Packer.toBuffer(doc));
}

export function exportEntriesToRtf(entries: GlossaryEntry[]): string {
  const lines = sortEntriesForExport(entries).flatMap((entry) => {
    const dom = new JSDOM(`<body>${splitEditorialNote(entry.body_rich_text).body}</body>`);
    const heading = exportHeadingRtf(entry);
    const paragraphs = Array.from(dom.window.document.body.children).map((block) => {
      const segments = Array.from(block.childNodes).map((node) => {
        if (node.nodeType === dom.window.Node.TEXT_NODE) {
          return escapeRtf(node.textContent ?? "");
        }

        if (node.nodeType === dom.window.Node.ELEMENT_NODE) {
          const element = node as HTMLElement;
          const text = escapeRtf(element.textContent ?? "");
          const tag = element.tagName.toLowerCase();
          if (tag === "em" || tag === "i") {
            return `{\\i ${text}}`;
          }
          if (tag === "strong" || tag === "b") {
            return `{\\b ${text}}`;
          }
          return text;
        }

        return "";
      });
      return `${segments.join("")}\\par`;
    });

    return [
      `${heading}${entry.english_gloss_or_translation ? ` . ${escapeRtf(entry.english_gloss_or_translation)}` : ""}\\par`,
      ...paragraphs,
      "\\par"
    ];
  });

  return rtfDocument(lines.join("\n"), false);
}

export function exportEntriesToCurrentListText(
  entries: GlossaryEntry[],
  options: { stripTags?: boolean } = {}
): string {
  return sortEntriesForExport(entries)
    .map((entry) => {
      const heading = exportHeadingText(entry);
      const sourceBody = options.stripTags
        ? stripHashtagsFromHtml(splitEditorialNote(entry.body_rich_text).body)
        : entry.body_rich_text;
      const body = stripHtmlTags(sourceBody);
      return `${heading} ${body}`.trim();
    })
    .join("\n\n");
}

export function exportEntriesToCurrentListRtf(
  entries: GlossaryEntry[],
  options: {
    stripTags?: boolean;
    kaiHeadwords?: boolean;
    research?: { include: PassageExportOptions; byEntry: ReadonlyMap<string, AttachedPassage[]> };
  } = {}
): string {
  let hasPassageDetails = false;
  const lines = sortEntriesForExport(entries).map((entry) => {
    const heading = exportHeadingRtf(entry, options.kaiHeadwords);
    const sourceBody = options.stripTags
      ? stripHashtagsFromHtml(splitEditorialNote(entry.body_rich_text).body)
      : entry.body_rich_text;
    const body = htmlToInlineRtf(sourceBody, { kaiText: options.kaiHeadwords });
    const bodyRtf = body && options.kaiHeadwords ? `{\\f0 ${body}}` : body;
    const passages = options.research?.byEntry.get(entry.id);
    const details = passages?.length && options.research
      ? passageDetailsRtf(passages, options.research.include, options.stripTags)
      : "";
    if (details) hasPassageDetails = true;
    return `${heading}${bodyRtf ? `\\~${bodyRtf}` : ""}${details}`.trim();
  });

  return rtfDocument(lines.join("\\par\\par\n") + "\\par", Boolean(options.kaiHeadwords || hasPassageDetails));
}

export function exportBibliographyToRtf(references: ResearchReference[], { stripTags = true } = {}): string {
  const entries = sortBibliography(references).map(({ reference_html }) => {
    const html = stripTags ? stripHashtagsFromHtml(splitEditorialNote(reference_html).body) : reference_html;
    return htmlToInlineRtf(html, { kaiText: true, separateBlocks: true });
  });
  return rtfDocument(entries.filter(Boolean).join("\\par\n") + "\\par", true);
}

function passageDetailsRtf(passages: AttachedPassage[], include: PassageExportOptions, stripTags?: boolean): string {
  const { window } = new JSDOM();
  try {
    return passages.slice().sort((a, b) => a.ordinal - b.ordinal).map((passage) => {
      const { quotationHtml, citationHtml } = stripHtmlTags(passage.citation_html)
        ? { quotationHtml: passage.quotation_html, citationHtml: passage.citation_html }
        : splitPassageCitation(passage.quotation_html, window.document);
      const fields = [
        include.quotation ? quotationHtml : "",
        include.translation ? passage.translation_html : "",
        include.citation ? citationHtml : ""
      ].map((html) => stripTags ? stripHashtagsFromHtml(splitEditorialNote(html).body) : html)
        .filter((html) => stripHtmlTags(html).trim())
        .map((html) => htmlToInlineRtf(html, { kaiText: true }));
      return fields.length ? `\\line [${passage.ordinal}] ${fields.join("\\line ")}` : "";
    }).join("");
  } finally {
    window.close();
  }
}

function escapeRtf(value: string): string {
  return value.split("")
    .map((char) => {
      if (char === "\\" || char === "{" || char === "}") {
        return `\\${char}`;
      }
      const code = char.charCodeAt(0);
      return code > 127 ? `\\u${code > 32767 ? code - 65536 : code}?` : char;
    })
    .join("");
}

function exportTextRtf(text: string, kaiText = false): string {
  if (!kaiText) return escapeRtf(text);
  return text.split(/([\p{Script=Han}\u3000-\u303f\uff01-\uff60]+)/u)
    .map((part, index) => index % 2 ? `{\\f1 ${escapeRtf(part)}}` : escapeRtf(part))
    .join("");
}

function exportHeadingText(entry: GlossaryEntry): string {
  const parts = exportHeadingParts(entry);
  return [parts.pinyin, parts.characters].filter(Boolean).join(" ").trim();
}

function exportHeadingRtf(entry: GlossaryEntry, kaiHeadwords = false): string {
  const parts = exportHeadingParts(entry);
  const pinyin = escapeRtf(parts.pinyin);
  const characters = parts.characters ? `\\~${escapeRtf(parts.characters)}` : "";
  const pinyinRtf = headingPinyinShouldBeItalic(entry)
    ? `\\i ${pinyin}\\i0`
    : pinyin;
  if (kaiHeadwords) {
    const latin = pinyin ? `{\\f0\\b ${pinyinRtf}}` : "";
    const hanzi = parts.characters ? `{\\f1\\b0 ${escapeRtf(parts.characters)}}` : "";
    return [latin, hanzi].filter(Boolean).join("\\~");
  }
  return `\\b ${pinyinRtf}${characters}\\b0`;
}

function exportHeadingParts(entry: GlossaryEntry): { pinyin: string; characters: string } {
  const visible = stripHtmlTags(entry.heading_rich_text || formatHeading(entry));
  const reparsed = parseHeadingInput(visible);
  const storedPinyin = entry.headword_pinyin.trim();
  const storedCharacters = entry.headword_characters.trim();

  const storedLooksBroken =
    containsHan(storedPinyin) ||
    (!storedCharacters && Boolean(reparsed.headword_characters)) ||
    (storedCharacters && !visible.includes(`${storedPinyin} ${storedCharacters}`));

  if (storedLooksBroken) {
    return {
      pinyin: reparsed.headword_pinyin,
      characters: reparsed.headword_characters
    };
  }

  return {
    pinyin: storedPinyin || reparsed.headword_pinyin,
    characters: storedCharacters || reparsed.headword_characters
  };
}

function headingPinyinShouldBeItalic(entry: GlossaryEntry): boolean {
  const html = entry.heading_rich_text;
  if (!html) {
    return false;
  }

  const dom = new JSDOM(`<body>${html}</body>`);
  return Array.from(dom.window.document.body.querySelectorAll("i, em")).some((element) => {
    const text = stripHtmlTags(element.innerHTML);
    return Boolean(text) && entry.headword_pinyin.includes(text);
  });
}

function htmlToInlineRtf(
  html: string,
  options: {
    preserveBold?: boolean;
    preserveItalics?: boolean;
    kaiText?: boolean;
    separateBlocks?: boolean;
  } = {}
): string {
  const dom = new JSDOM(`<body>${html}</body>`);
  const pieces = Array.from(dom.window.document.body.childNodes).flatMap((node) =>
    serializeNode(node, dom.window.Node, options)
  );
  dom.window.close();
  return pieces.join("").replace(/\s+/g, " ").trim();
}

function serializeNode(
  node: ChildNode,
  NodeCtor: typeof Node,
  options: {
    preserveBold?: boolean;
    preserveItalics?: boolean;
    kaiText?: boolean;
    separateBlocks?: boolean;
  }
): string[] {
  if (node.nodeType === NodeCtor.TEXT_NODE) {
    return [exportTextRtf(node.textContent ?? "", options.kaiText)];
  }

  if (node.nodeType !== NodeCtor.ELEMENT_NODE) {
    return [];
  }

  const element = node as HTMLElement;
  const tag = element.tagName.toLowerCase();
  const inner = Array.from(element.childNodes)
    .flatMap((child) => serializeNode(child, NodeCtor, options))
    .join("");

  if ((tag === "i" || tag === "em") && options.preserveItalics !== false) {
    return [`{\\i ${inner}}`];
  }

  if ((tag === "b" || tag === "strong") && options.preserveBold !== false) {
    return [`{\\b ${inner}}`];
  }

  if (tag === "a") {
    return [inner];
  }

  if (options.separateBlocks && ["p", "div", "li", "br"].includes(tag)) {
    return [inner + " "];
  }

  return [inner];
}
