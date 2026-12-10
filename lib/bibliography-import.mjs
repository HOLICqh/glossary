import { JSDOM } from "jsdom";
import { splitCitationKeys } from "./citation-keys.mjs";

const normalize = (value) => value.normalize("NFC").trim().replace(/\s+/g, " ");
const cleanKey = (value) => normalize(value).replace(/^\*+|\*+$/g, "").trim();
const keyFor = (value) => cleanKey(value).toLowerCase().replace(/\s*\(\s*/g, "(").replace(/\s*\)/g, ")");
const keysFor = (value) => splitCitationKeys(value).map(keyFor);
const escape = (value) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const repeatedAuthor = /^(?:[—–―－]{2,}|-{3,})\s*[.。．]?\s*/u;
const namedAuthor = /^([\p{L}\p{M}][\p{L}\p{M}'’ -]*),\s*(?:\p{Lu}\.\s*)*[\p{L}\p{M}'’ -]+?(?:(?:,?\s+et al\.(?:\s*\(eds?\.\))?\.?|(?:[,，][^.*()]+?)?\s*\(eds?\.\)[.。．]?|\.))(?=\s|$)/iu;
const chineseAuthor = /^(?:([\p{Script=Latin}\p{M}'’ -]+?)\s+)?(\p{Script=Han}{2,8})(?:,?\s+et al\.(?:\s*\(eds?\.\))?\.?|\s*\(eds?\.\)[.。．]?|\s*[.。．,，:：])/iu;
const directCredit = /^(?:[\p{Script=Latin}\p{M}'’-]+\s+)*?([\p{Script=Latin}\p{M}'’-]+)\s+(?:et al\.(?:\s*\(eds?\.\))?|\(eds?\.\))\.?(?=\s|$)/iu;

function authorCredit(reference) {
  const chinese = chineseAuthor.exec(reference);
  const named = chinese ? null : namedAuthor.exec(reference) ?? directCredit.exec(reference);
  const match = chinese ?? named;
  if (!match) return null;
  const keyName = chinese ? chinese[1]?.trim() || chinese[2] : match[1];
  const coauthors = /\bet al\./i.test(match[0]) ? " et al." : "";
  return { prefix: match[0] + " ", keyName: keyName + coauthors };
}

function publicationYear(reference) {
  const yearsIn = (text) => [...new Set((text.match(/\b(?:1[5-9]\d{2}|20\d{2})[a-z]?\b/gi) ?? []).map((year) => year.toLowerCase()))];
  const years = yearsIn(reference);
  if (years.length === 1) return years[0];
  const laterEdition = /[.;]\s+(?:(?:(?:revised(?: and expanded)?|expanded|updated|second|third|\d+(?:st|nd|rd|th)) (?:edition|ed\.?)|(?:photographic )?reprint(?:ed)?)(?=[:.,\s]|$))/i;
  const boundary = reference.search(laterEdition);
  if (boundary < 0) return "";
  const original = yearsIn(reference.slice(0, boundary));
  return original.length === 1 ? original[0] : "";
}

export function planBibliographyImport(source, catalogue, keyOverrides = {}) {
  const blocks = source.trim().split(/\r?\n[ \t]*\r?\n(?:[ \t]*\r?\n)*/).filter(Boolean);
  let lastAuthor = null;
  const input = blocks.map((block, index) => {
    const [first, ...rest] = block.split(/\r?\n/);
    const keyed = first.trimStart().startsWith("@");
    const explicitKey = keyed ? cleanKey(first.trimStart().slice(1)) : "";
    let marked = normalize(keyed ? rest.join(" ") : block);
    const repeated = repeatedAuthor.test(marked);
    if (repeated && lastAuthor) marked = lastAuthor.prefix + marked.replace(repeatedAuthor, "");
    const missingAuthor = repeated && !lastAuthor;
    if (!repeated) lastAuthor = authorCredit(marked);
    const overridden = Object.hasOwn(keyOverrides, index + 1);
    const year = !overridden && !keyed && lastAuthor ? publicationYear(marked) : "";
    const inferred = lastAuthor && year
      ? lastAuthor.keyName + " (" + year + ")"
      : "";
    const key = overridden ? cleanKey(keyOverrides[index + 1]) : keyed ? explicitKey : inferred;
    const italic = /\*([^*\n]+)\*/g;
    const text = normalize(marked.replace(italic, "$1"));
    const html = "<p>" + escape(marked).replace(italic, "<em>$1</em>") + "</p>";
    return { keyed: overridden ? !!key : keyed, key, text, html, inferred: !!inferred, missingAuthor, hasItalics: html.includes("<em>") };
  });

  const { window } = new JSDOM();
  try {
    const template = window.document.createElement("template");
    const existing = catalogue.map((record) => {
      template.innerHTML = record.reference_html;
      return { ...record, text: normalize(template.content.textContent) };
    });
    return input.map(({ keyed, key, text, html, inferred, missingAuthor, hasItalics }, index) => {
      const row = { number: index + 1, key, text, html, inferred };
      const review = (reason) => ({ ...row, status: "review", reason });
      if (missingAuthor) return review("Repeated-author dash has no recognizable author above it.");
      if (!text) return review("Enter the reference text.");
      if ((keyed || key) && (key.length > 300 || !/[\p{L}\p{N}]/u.test(key))) {
        return review("Enter a title or author–year citation key of up to 300 characters.");
      }
      const normalizedKeys = keysFor(key);
      const normalizedKey = normalizedKeys[0];
      if (input.some((other, position) => position !== index &&
        (keysFor(other.key).some((candidate) => normalizedKeys.includes(candidate)) || other.text === text))) {
        return review("Duplicate item in the pasted batch.");
      }

      const matches = normalizedKey ? existing.filter((item) => keysFor(item.citation_key)[0] === normalizedKey) : [];
      if (matches.length > 1) return review("More than one existing record has this citation key.");
      const previous = matches[0];
      if (existing.some((item) => item.id !== previous?.id &&
        keysFor(item.citation_key).some((candidate) => normalizedKeys.includes(candidate)))) {
        return review("A citation key is already used by another record. Use that record's primary key to update it.");
      }
      if ((previous?.text === text && (!hasItalics || previous.reference_html === html)) ||
          (!previous && existing.some((item) => item.text === text))) {
        return { ...row, status: "unchanged" };
      }
      if (previous && inferred) return review("Suggested key matches an existing record. Confirm or edit the key to continue.");
      return {
        ...row,
        status: previous ? "update" : "new",
        ...(previous ? { id: previous.id, previous: previous.text } : {})
      };
    });
  } finally {
    window.close();
  }
}
