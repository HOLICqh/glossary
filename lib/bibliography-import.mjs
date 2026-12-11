import { JSDOM } from "jsdom";
import { createHash } from "node:crypto";
import { splitCitationKeys } from "./citation-keys.mjs";
import { omitImportTagParagraphs, stampImportedHtml } from "./import-timestamp.mjs";
import { splitEditorialNote } from "./editorial-note.mjs";

const tagPattern = /#[\p{L}\p{N}_-]+/gu;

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

export function planBibliographyImport(source, catalogue, keyOverrides = {}, decisions) {
  const blocks = source.trim().split(/\r?\n[ \t]*\r?\n(?:[ \t]*\r?\n)*/).filter(Boolean);
  const skipped = new Set(decisions?.skip ?? []);
  let lastAuthor = null;
  const input = blocks.map((block, index) => {
    const [first, ...rest] = block.split(/\r?\n/);
    const keyed = first.trimStart().startsWith("@");
    const explicitKey = keyed ? cleanKey(first.trimStart().slice(1)) : "";
    let marked = normalize(keyed ? rest.join(" ") : block);
    const repeated = repeatedAuthor.test(marked);
    if (repeated && lastAuthor) marked = lastAuthor.prefix + marked.replace(repeatedAuthor, "");
    const replacement = decisions?.references?.[index + 1];
    const missingAuthor = repeated && !lastAuthor && replacement === undefined;
    if (!repeated) lastAuthor = authorCredit(marked);
    if (replacement !== undefined) marked = normalize(replacement);
    const overridden = Object.hasOwn(keyOverrides, index + 1);
    const year = !overridden && !keyed && lastAuthor ? publicationYear(marked) : "";
    const inferred = lastAuthor && year
      ? lastAuthor.keyName + " (" + year + ")"
      : "";
    const key = overridden ? cleanKey(keyOverrides[index + 1]) : keyed ? explicitKey : inferred;
    const italic = /\*([^*\n]+)\*/g;
    const text = normalize(marked.replace(italic, "$1"));
    const html = "<p>" + escape(marked).replace(italic, "<em>$1</em>") + "</p>";
    return { keyed: overridden ? !!key : keyed, key, text, marked, html, inferred: !!inferred, missingAuthor, hasItalics: html.includes("<em>") };
  });

  const { window } = new JSDOM();
  try {
    const template = window.document.createElement("template");
    function italicPositions() {
      const positions = [];
      let offset = 0;
      const walker = window.document.createTreeWalker(template.content, window.NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        const italic = node.parentElement?.closest("em, i");
        for (const character of node.textContent.normalize("NFC")) {
          if (/\s/u.test(character)) continue;
          if (italic) positions.push(offset);
          offset++;
        }
      }
      return positions.join(",");
    }
    const existing = catalogue.map((record) => {
      template.innerHTML = splitEditorialNote(omitImportTagParagraphs(record.reference_html)).body;
      const walker = window.document.createTreeWalker(template.content, window.NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        node.textContent = node.textContent.replace(tagPattern, "");
      }
      for (const paragraph of template.content.querySelectorAll("p")) {
        if (!paragraph.textContent.trim()) paragraph.remove();
      }
      const fingerprint = createHash("sha256").update(JSON.stringify([record.id, record.citation_key, record.reference_html])).digest("hex");
      return { ...record, fingerprint, originalHtml: record.reference_html, italics: italicPositions(),
        text: normalize(template.content.textContent) };
    });
    function describeClash(record) {
      const html = splitEditorialNote(record.originalHtml).body;
      template.innerHTML = html;
      const text = template.content.textContent ?? "";
      const tags = [...new Set((text.match(tagPattern) ?? []).map((tag) => tag.toLowerCase()))];
      return { key: record.citation_key, text: normalize(text.replace(tagPattern, " ")),
        html, tags, fingerprint: record.fingerprint };
    }
    const reserved = new Set([...catalogue.map(({ citation_key }) => citation_key), ...input.map(({ key }) => key)].flatMap(keysFor));
    const prepared = input.map((item, index) => {
      const number = index + 1;
      const fingerprint = decisions?.editions?.[number];
      if (!fingerprint || skipped.has(number) || Object.hasOwn(keyOverrides, number)) return item;
      const original = existing.find((record) => record.fingerprint === fingerprint);
      if (!original) return item;
      const base = (splitCitationKeys(original.citation_key)[0] || item.key)
        .replace(/^%+|(?: \[\d+\])?%+$/g, "").trim().slice(0, 280);
      let key = base + "%";
      for (let suffix = 2; reserved.has(keyFor(key)); suffix++) key = base + " [" + suffix + "]%";
      reserved.add(keyFor(key));
      return { ...item, key, inferred: false };
    });
    return prepared.map(({ keyed, key, text, marked, html, inferred, missingAuthor, hasItalics }, index) => {
      const row = { number: index + 1, key, text, marked, html, inferred };
      const review = (reason) => ({ ...row, status: "review", reason });
      if (skipped.has(row.number)) return { ...row, status: "skipped" };
      if (missingAuthor) return review("Repeated-author dash has no recognizable author above it.");
      if (!text) return review("Enter the reference text.");
      if (decisions && !key) return review("Enter a citation key.");
      if ((keyed || key) && (key.length > 300 || !/[\p{L}\p{N}]/u.test(key))) {
        return review("Enter a title or author–year citation key of up to 300 characters.");
      }
      const normalizedKeys = keysFor(key);
      const normalizedKey = normalizedKeys[0];
      if (prepared.some((other, position) => position !== index && !skipped.has(position + 1) &&
        (keysFor(other.key).some((candidate) => normalizedKeys.includes(candidate)) || other.text === text))) {
        return review("Duplicate item in the pasted batch.");
      }

      const matches = normalizedKey ? existing.filter((item) => decisions
        ? keysFor(item.citation_key).includes(normalizedKey)
        : keysFor(item.citation_key)[0] === normalizedKey) : [];
      if (matches.length > 1) return review("More than one existing record has this citation key.");
      const previous = matches[0];
      const editionFingerprint = decisions?.editions?.[row.number];
      if (editionFingerprint) {
        const original = existing.find(({ fingerprint }) => fingerprint === editionFingerprint);
        if (!original) return review("The existing edition changed. Undo Keep both editions and check again.");
        const clash = describeClash(original);
        if (existing.some((item) => keysFor(item.citation_key).some((candidate) => normalizedKeys.includes(candidate)))) {
          return { ...review("Enter a distinct citation key for the incoming edition, then check it."), clash };
        }
        return { ...row, status: "new", editionOf: original.id, clash };
      }
      if (existing.some((item) => item.id !== previous?.id &&
        keysFor(item.citation_key).some((candidate) => normalizedKeys.includes(candidate)))) {
        return review("A citation key is already used by another record. Use that record's primary key to update it.");
      }
      if (previous?.text === text) {
        template.innerHTML = html;
        if (!hasItalics || previous.italics === italicPositions()) return { ...row, status: "unchanged", id: previous.id };
      }
      if (!previous) {
        const identical = existing.filter((item) => item.text === text);
        if (identical.length > 1) return review("More than one existing record has this text. Enter its citation key or skip.");
        if (identical.length === 1) return { ...row, status: "unchanged", id: identical[0].id };
      }
      if (previous && decisions) {
        const clash = describeClash(previous);
        const aliases = keysFor(previous.citation_key);
        if (prepared.some((other, position) => position !== index && !skipped.has(position + 1) &&
          aliases.includes(keysFor(other.key)[0]))) return review("Multiple incoming references target the same record. Change a key or skip one.");
        if (decisions.keep?.[row.number] === clash.fingerprint) return { ...row, status: "unchanged", id: previous.id };
        if (decisions.updates?.[row.number] !== clash.fingerprint) {
          return { ...review("This key belongs to an existing record."), clash };
        }
        if (Object.entries(decisions.editions ?? {}).some(([number, fingerprint]) =>
          !skipped.has(Number(number)) && fingerprint === previous.fingerprint)) {
          return { ...review("This edition is being kept by another row in this batch. Keep it unchanged or skip this row."), clash };
        }
        return { ...row, status: "update", id: previous.id, previous: previous.text, clash };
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

export function bibliographyImportChanges(plan, catalogue, tag) {
  const existing = new Map(catalogue.map((item) => [item.id, item]));
  const replacements = new Set(plan.filter(({ status }) => status === "update").map(({ id }) => id));
  const editionIds = new Set(plan.flatMap(({ editionOf }) => editionOf ? [editionOf] : []));
  const stamp = (html, review) => stampImportedHtml(review ? stampImportedHtml(html, "#bib-review") : html, tag);
  const needsReview = (html) => (splitEditorialNote(html).body.replace(/<[^>]*>/g, " ").match(tagPattern) ?? [])
    .some((tag) => tag.toLowerCase() === "#bib-review");
  const taggedIds = new Set();
  const changes = plan.flatMap((item) => {
    const record = item.status === "update" ? existing.get(item.id) : undefined;
    if (item.status !== "new" && item.status !== "update") return [];
    return [{ id: record?.id ?? null, citation_key: record?.citation_key ?? item.key,
      reference_html: stamp(item.html, Boolean(item.editionOf)) }];
  });
  let markedForReview = changes.filter(({ reference_html }) => needsReview(reference_html)).length;
  for (const id of [...editionIds, ...plan.filter(({ status }) => status === "unchanged").map((item) => item.id)]) {
    const record = existing.get(id);
    if (!record || replacements.has(id) || taggedIds.has(id)) continue;
    taggedIds.add(id);
    const reference_html = stamp(record.reference_html, editionIds.has(id));
    if (needsReview(reference_html)) markedForReview++;
    if (reference_html !== record.reference_html) changes.push({ id, citation_key: record.citation_key, reference_html });
  }
  return {
    changes,
    result: { created: changes.filter(({ id }) => id === null).length, updated: replacements.size, tagged: taggedIds.size,
      markedForReview, tag }
  };
}
