"use client";

import { useEffect, useRef, useState } from "react";
import { NativeRichEditor, type NativeRichEditorHandle } from "@/components/native-rich-editor";
import { bibliographyEditorText, bibliographyPasteHtml } from "@/lib/bibliography-clipboard";
import type { BibliographyImportRow } from "@/lib/bibliography-import.mjs";
import { sanitizePastedHtml } from "@/lib/editor-html";
import { headingItalicRuns, stripHtmlTags } from "@/lib/heading";
import { splitPassageCitation } from "@/lib/passage-citation.mjs";
import type { EntryResearch, ResearchPassage, ResearchReference } from "@/lib/research-types";
import type { HeadingOption } from "@/lib/types";
import { resolveBibliography, sortBibliography } from "@/lib/research-bibliography";
import { matchesResearchSearch, researchReadingHtml } from "@/lib/research-tags";
import { splitEditorialNote } from "@/lib/body";
import { reviewPassageNumbers, type CitationReview } from "@/lib/citation-review";

function ResearchLinkButton({ label, unlink = false, disabled, onClick }: {
  label: string;
  unlink?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="research-link-button" title={label} aria-label={label}
      disabled={disabled} onClick={onClick}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="2" strokeLinecap="round">
        <path d="m10 13 4-4m-5 7-2 2a3.5 3.5 0 0 1-5-5l3-3a3.5 3.5 0 0 1 3-1m7-1 2-2a3.5 3.5 0 0 1 5 5l-3 3a3.5 3.5 0 0 1-3 1" />
        {unlink && <path d="m5 3 14 18" />}
      </svg>
    </button>
  );
}

export async function researchRequest<T>(query: string, action?: object): Promise<T> {
  const response = await fetch("/api/research" + query, action && {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(action)
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(result?.error ?? "Could not complete the research update.");
  }
  return response.json() as Promise<T>;
}

export function confirmSharedPassageEdit() {
  return window.confirm("Save changes to this shared passage? Every glossary entry linked to it will show the updated passage.");
}

const editCtextCitation = (html: string) => sanitizePastedHtml(html, false, false, "edit");

export function Field({ label, html, onChange, hotlinks = false, pinyin = true, ctext = false }: {
  label: string;
  html: string;
  onChange: (html: string) => void;
  hotlinks?: boolean;
  pinyin?: boolean;
  ctext?: boolean;
}) {
  const editor = useRef<NativeRichEditorHandle>(null);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [matches, setMatches] = useState<{ html: string; options: HeadingOption[] } | null>(null);

  async function useSelection(action: "pinyin" | "link") {
    const field = editor.current;
    const selection = field?.captureSelectionText() ?? "";
    setMatches(null);
    if (!field || !selection) {
      setMessage(action === "pinyin" ? "Select Chinese text in this field first." : "Select text in the translation first.");
      return;
    }
    const original = field.getHtml();
    setMessage("");
    setPending(true);
    try {
      const response = action === "pinyin" ? await fetch("/api/pinyin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: selection })
      }) : await fetch(`/api/entries?heading=${encodeURIComponent(selection)}`);
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (editor.current?.getHtml() !== original) {
        setMessage("The field changed. Select the text again.");
      } else if (action === "pinyin") {
        editor.current.replaceSelectionText(result.text);
      } else {
        setMatches({ html: original, options: result });
      }
    } catch {
      setMessage(action === "pinyin" ? "Could not convert selection to pinyin." : "Could not look up glossary headings.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div role="group" aria-label={label}>
      <div className="research-field-toolbar">
        <span>{label}</span>
        {pinyin && <button type="button" disabled={pending} onMouseDown={(event) => event.preventDefault()}
          onClick={() => void useSelection("pinyin")}>Pinyin selection</button>}
        {hotlinks && <button type="button" disabled={pending} onMouseDown={(event) => event.preventDefault()}
          onClick={() => void useSelection("link")}>Hotlink selection</button>}
      </div>
      <NativeRichEditor ref={editor} className="editor-surface" placeholder={label}
        initialHtml={ctext ? editCtextCitation(html) : sanitizePastedHtml(html, false, hotlinks)}
        formatPastedHtml={ctext ? editCtextCitation : undefined} formatPastedText={ctext ? editCtextCitation : undefined}
        formatOnBlur={ctext ? editCtextCitation : undefined} onDirty={() => onChange(editor.current?.getHtml() ?? "")} />
      {message && <div role="status">{message}</div>}
      {matches && (
        <div className="link-picker">
          <div className="link-picker-header">
            <strong>Link selection</strong>
            <button type="button" onClick={() => setMatches(null)}>Close</button>
          </div>
          {matches.options.length ? <ul>{matches.options.map(({ id, heading }) => (
            <li key={id}><button type="button" onClick={() => {
              const field = editor.current;
              if (field?.getHtml() === matches.html) field.insertLink(`/entries/${id}`, id);
              else setMessage("The translation changed. Select the text again.");
              setMatches(null);
            }}>{headingItalicRuns(heading).map(({ text, italic }, index) =>
              italic ? <i key={index}>{text}</i> : text)}</button></li>
          ))}</ul> : <p>No matching glossary headings.</p>}
        </div>
      )}
    </div>
  );
}

type ImportPreview = { token: string; plan: BibliographyImportRow[] };
type ImportEdits = {
  keys: Record<string, string>;
  references: Record<string, string>;
  updates: Record<string, string>;
  keep: Record<string, string>;
  editions: Record<string, string>;
  skip: number[];
};

function ImportRichText({ label, html, onChange, busy }: {
  label: string; html: string; onChange: (html: string) => void; busy: boolean;
}) {
  const editor = useRef<NativeRichEditorHandle>(null);
  return <div className="bibliography-import-field">
    <div>{label}</div>
    <NativeRichEditor ref={editor} className="editor-surface" ariaLabel={label}
      placeholder={label} disabled={busy} formatPastedHtml={bibliographyPasteHtml} initialHtml={html}
      onDirty={() => onChange(editor.current?.getHtml() ?? "")} />
  </div>;
}

export function BibliographyImport({ onImported, onCancel }: {
  onImported: (summary: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [sourceHtml, setSourceHtml] = useState("");
  const [source, setSource] = useState("");
  const [referenceHtml, setReferenceHtml] = useState<Record<number, string>>({});
  const [edits, setEdits] = useState<ImportEdits>({ keys: {}, references: {}, updates: {}, keep: {}, editions: {}, skip: [] });
  const [dirty, setDirty] = useState(false);
  const [uncheckedRows, setUncheckedRows] = useState<number[]>([]);
  const [checkedRow, setCheckedRow] = useState<number | null>(null);
  const [collapsed, setCollapsed] = useState<number[]>([]);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(apply = false, next = edits, checkRow: number | null = null) {
    setBusy(true);
    setStatus("");
    setCheckedRow(null);
    try {
      const action = {
        type: "bibliography-import", source, keyOverrides: next.keys,
        decisions: { references: next.references, updates: next.updates, skip: next.skip,
          ...(Object.keys(next.keep).length ? { keep: next.keep } : {}),
          ...(Object.keys(next.editions).length ? { editions: next.editions } : {}) }
      };
      if (apply && preview) {
        const result = await researchRequest<{ created: number; updated: number; tagged?: number; markedForReview?: number; tag?: string }>("", { ...action, token: preview.token });
        const counts = [result.created + " new", result.updated + " updated"];
        if (result.tagged) counts.push(result.tagged + " unchanged included");
        const review = result.markedForReview
          ? ` ${result.markedForReview} marked for review. Search for #bib-review to find them.` : "";
        await onImported(counts.join(", ") + "." + (result.tag ? " Batch: " + result.tag + "." : "") + review);
      } else {
        const nextPreview = await researchRequest<ImportPreview>("", action);
        setPreview(nextPreview);
        const checked = nextPreview.plan.find(({ number }) => number === checkRow);
        if (checked && (checked.status === "new" || checked.status === "update")) {
          setCollapsed((rows) => rows.includes(checked.number) ? rows : [...rows, checked.number]);
        }
        setDirty(false);
        setUncheckedRows([]);
        setCheckedRow(checkRow);
      }
    } catch (error) {
      setDirty(true);
      setStatus(error instanceof Error ? error.message : "Bibliography import failed.");
    } finally {
      setBusy(false);
    }
  }

  function editRow(number: number, field: "keys" | "references", value: string) {
    const updates = { ...edits.updates };
    const keep = { ...edits.keep };
    delete updates[number];
    delete keep[number];
    setEdits({ ...edits, updates, keep, [field]: { ...edits[field], [number]: value } });
    setUncheckedRows((rows) => rows.includes(number) ? rows : [...rows, number]);
    setCheckedRow(null);
    setDirty(true);
  }

  function resolveRow(number: number, decision: "skip" | "restore" | "update" | "keep" | "editions", fingerprint?: string) {
    const updates = { ...edits.updates };
    const keep = { ...edits.keep };
    const editions = { ...edits.editions };
    delete updates[number];
    delete keep[number];
    delete editions[number];
    if (decision === "update" && fingerprint) updates[number] = fingerprint;
    if (decision === "keep" && fingerprint) keep[number] = fingerprint;
    if (decision === "editions" && fingerprint) editions[number] = fingerprint;
    const skip = decision === "skip" ? [...edits.skip, number] : edits.skip.filter((item) => item !== number);
    const keys = { ...edits.keys };
    if (decision === "editions") delete keys[number];
    const next = { ...edits, keys, updates, keep, editions, skip };
    setEdits(next);
    setDirty(true);
    void run(false, next, decision === "editions" ? number : null);
  }

  function resetReview() {
    setPreview(null);
    setEdits({ keys: {}, references: {}, updates: {}, keep: {}, editions: {}, skip: [] });
    setReferenceHtml({});
    setCollapsed([]);
    setUncheckedRows([]);
    setCheckedRow(null);
    setDirty(false);
    setStatus("");
  }

  const suggestions = preview?.plan.filter(({ inferred, status, number }) =>
    inferred && status === "new" && !edits.editions[number] && !collapsed.includes(number)) ?? [];
  const needsReview = preview?.plan.some(({ status }) => status === "review");
  const importable = preview?.plan.some(({ status }) => status === "new" || status === "update" || status === "unchanged");

  return (
    <section className="panel rich-editor bibliography-import-workspace" aria-label="Import bibliography">
      <div className="file-menu-header">
        <h1>Import bibliography</h1>
        <button type="button" disabled={busy} onClick={() => {
          if (!source.trim() || window.confirm("Cancel this import? Nothing has been imported yet.")) onCancel();
        }}>Cancel import</button>
      </div>
      {!preview ? (
        <>
          <p>Paste one reference per paragraph. Repeated-author dashes use the author above.</p>
          <ImportRichText label="Paste bibliography to import" html={sourceHtml} busy={busy} onChange={(html) => {
            setSourceHtml(html);
            setSource(bibliographyEditorText(html));
          }} />
          {source.length > 100_000 && <p role="status">Use a batch of at most 100,000 characters.</p>}
          <button type="button" disabled={busy || !source.trim() || source.length > 100_000}
            onClick={() => void run()}>Scan references</button>
        </>
      ) : (
        <>
          <div className="entry-actions">
            <button type="button" disabled={busy || dirty || !suggestions.length}
              onClick={() => setCollapsed([...collapsed, ...suggestions.map(({ number }) => number)])}>Accept all suggested keys</button>
            <button type="button" disabled={busy} onClick={() => {
              if (window.confirm("Return to the pasted text and discard the review decisions?")) resetReview();
            }}>Back to pasted text</button>
          </div>
          <ol className="bibliography-import-review">
            {preview.plan.map((item) => {
              const key = edits.keys[item.number] ?? item.key;
              if (item.status === "skipped" || item.status === "unchanged") return (
                <li key={item.number}>
                  <strong>{key || `Reference ${item.number}`}</strong>{" · "}{item.status === "skipped" ? "Skipped" : "Unchanged"}
                  {checkedRow === item.number && item.status === "unchanged" &&
                    <span role="status"> · Checked: already in the bibliography.</span>}
                  {item.status === "skipped" && <button type="button" disabled={busy}
                    onClick={() => resolveRow(item.number, "restore")}>Restore</button>}
                  {item.status === "unchanged" && edits.keep[item.number] && <button type="button" disabled={busy}
                    onClick={() => resolveRow(item.number, "restore")}>Review again</button>}
                </li>
              );
              const keepingBoth = Boolean(edits.editions[item.number]);
              if ((item.status === "new" || item.status === "update") && collapsed.includes(item.number)) return (
                <li key={item.number}><button type="button" disabled={busy}
                  onClick={() => setCollapsed(collapsed.filter((number) => number !== item.number))}>{key}</button>
                  {item.editionOf && <span className="muted"> · Marked for review</span>}
                </li>
              );
              return (
                <li key={item.number}>
                  <fieldset disabled={busy}>
                    <legend>{uncheckedRows.includes(item.number) ? "Edits not checked" : keepingBoth ? "Keep both editions" :
                      { new: "New reference", update: "Update approved", review: "Needs review" }[item.status]}</legend>
                    <div className={item.clash ? "bibliography-import-comparison" : undefined}>
                      <div>
                        <label>Citation key for reference {item.number}
                          <input value={key} maxLength={300} onChange={(event) => editRow(item.number, "keys", event.target.value)} />
                        </label>
                        <ImportRichText label={`Incoming reference ${item.number}`}
                          html={referenceHtml[item.number] ?? sanitizePastedHtml(item.html ?? "")} busy={busy}
                          onChange={(html) => {
                            const marked = bibliographyEditorText(html).normalize("NFC").replace(/\s+/g, " ").trim();
                            if (marked === (edits.references[item.number] ?? item.marked)) return;
                            setReferenceHtml((previous) => ({ ...previous, [item.number]: html }));
                            editRow(item.number, "references", marked);
                          }} />
                      </div>
                      {item.clash && <div>
                        <strong>Existing: {item.clash.key}</strong>
                        <div dangerouslySetInnerHTML={{ __html: sanitizePastedHtml(researchReadingHtml(item.clash.html)) }} />
                        <p className="muted">Tags: {item.clash.tags.join(" ") || "None"}</p>
                      </div>}
                    </div>
                    {(item.reason || checkedRow === item.number) && !uncheckedRows.includes(item.number) &&
                      <p role={checkedRow === item.number ? "status" : undefined}>
                        {checkedRow === item.number ? "Checked: " : ""}
                        {item.reason ?? (item.status === "update" ? "Update is ready to import." : "Ready to import as a new reference.")}
                      </p>}
                    <div className="entry-actions">
                      <button type="button" aria-label={`Check reference ${item.number}`}
                        onClick={() => void run(false, edits, item.number)}>Check</button>
                      {item.clash && !keepingBoth && item.status !== "update" && <button type="button" disabled={dirty}
                        onClick={() => resolveRow(item.number, "update", item.clash?.fingerprint)}>Replace existing reference text</button>}
                      {item.clash && !keepingBoth && <button type="button" disabled={dirty}
                        title="Keep the existing reference and add the import batch tag"
                        onClick={() => resolveRow(item.number, "keep", item.clash?.fingerprint)}>Import unchanged</button>}
                      {item.clash && !keepingBoth && <button type="button" disabled={dirty}
                        onClick={() => resolveRow(item.number, "editions", item.clash?.fingerprint)}>Keep both editions</button>}
                      {keepingBoth && <button type="button"
                        onClick={() => resolveRow(item.number, "restore")}>Undo Keep both editions</button>}
                      {item.status === "new" && !keepingBoth && !dirty && <button type="button"
                        onClick={() => setCollapsed([...collapsed, item.number])}>Accept key</button>}
                      <button type="button" onClick={() => resolveRow(item.number, "skip")}>Skip</button>
                    </div>
                  </fieldset>
                </li>
              );
            })}
          </ol>
          {dirty && <button type="button" disabled={busy} onClick={() => void run()}>Check edits</button>}
          {needsReview && <p>Resolve or skip flagged references before importing.</p>}
          <button type="button" className="bibliography-import-submit" disabled={busy || dirty || needsReview || !importable}
            onClick={() => void run(true)}>Import accepted records</button>
        </>
      )}
      {status && <p role="status">{status}</p>}
    </section>
  );
}

export function EntryResearchPanel({ entryId, body, readOnly = false, previewPassageRenumbering = false, readDraftBodyText, onCitationReview, onDraftChange }: {
  entryId: string;
  body: string;
  readOnly?: boolean;
  previewPassageRenumbering?: boolean;
  readDraftBodyText?: () => string;
  onCitationReview?: (review: CitationReview) => void;
  onDraftChange?: (dirty: boolean) => void;
}) {
  const [data, setData] = useState<EntryResearch | null>(null);
  const [catalogue, setCatalogue] = useState<ResearchPassage[] | null>(null);
  const [picker, setPicker] = useState<"passage" | "reference" | null>(null);
  const [passageNumber, setPassageNumber] = useState("");
  const [useMissingNumber, setUseMissingNumber] = useState(false);
  const [catalogueLoading, setCatalogueLoading] = useState(false);
  const [resultLimit, setResultLimit] = useState(8);
  const [query, setQuery] = useState("");
  const [passage, setPassage] = useState<ResearchPassage | null>(null);
  const [reference, setReference] = useState<ResearchReference | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const entryQuery = "?entry=" + encodeURIComponent(entryId);
  const savedPassage = passage?.id ? data?.passages.find(({ id }) => id === passage.id) : undefined;
  const passageDirty = Boolean(passage && (["quotation_html", "translation_html", "citation_html"] as const)
    .some((field) => savedPassage ? passage[field] !== savedPassage[field] : stripHtmlTags(passage[field]).trim()));
  const referenceDirty = Boolean(reference && (reference.citation_key.trim() || stripHtmlTags(reference.reference_html).trim()));
  useEffect(() => { onDraftChange?.(passageDirty || referenceDirty); }, [onDraftChange, passageDirty, referenceDirty]);
  useEffect(() => () => onDraftChange?.(false), [onDraftChange]);

  useEffect(() => {
    let active = true;
    researchRequest<EntryResearch>(entryQuery).then((result) => {
      if (active) setData(result);
    }).catch(() => { if (active) setStatus("Could not load research records."); });
    return () => { active = false; };
  }, [entryQuery]);

  async function save(action: object, message: string, done?: () => void) {
    setBusy(true);
    setStatus("");
    try {
      await researchRequest("", action);
      setData(await researchRequest<EntryResearch>(entryQuery));
      done?.();
      setStatus(message);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not complete the research update.");
    } finally {
      setBusy(false);
    }
  }

  function openPicker(kind: "passage" | "reference") {
    setPicker(kind);
    setPassageNumber("");
    setUseMissingNumber(false);
    setQuery("");
    setResultLimit(8);
    setPassage(null);
    setReference(null);
    setStatus("");
    if (kind === "passage" && !catalogue) void searchPassages();
  }

  async function searchPassages() {
    setCatalogueLoading(true);
    try {
      setCatalogue(await researchRequest("?catalogue=1"));
    } catch {
      setStatus("Could not load the passage catalogue.");
    } finally {
      setCatalogueLoading(false);
    }
  }

  if (!data) return <p role="status">{status || "Loading research records..."}</p>;
  const displayHtml = (html: string) => readOnly ? researchReadingHtml(html) : splitEditorialNote(html).body;
  const passages = data.passages.map((item) => {
    const citation = splitEditorialNote(item.citation_html).body;
    const quotation = displayHtml(item.quotation_html);
    const translation = displayHtml(item.translation_html);
    const { quotationHtml, citationHtml } = stripHtmlTags(citation)
      ? { quotationHtml: quotation, citationHtml: citation }
      : splitPassageCitation(quotation, document);
    return { ...item, quotation_html: quotationHtml, translation_html: translation, citation_html: citationHtml };
  });
  const references = resolveBibliography(
    data.bibliography.map((item) => ({ citationKey: item.citation_key, text: stripHtmlTags(researchReadingHtml(item.reference_html)) })),
    data.bibliography.flatMap((item, index) => data.manualReferences.includes(item.id) ? [index] : []),
    [body, ...passages.map((item) => item.citation_html)].map((html) => stripHtmlTags(researchReadingHtml(html)))
  );
  const citations = passages.flatMap((item) => {
    const html = sanitizePastedHtml(item.citation_html.replace(/<\/(?:p|div)>/gi, "$& "), true, false, readOnly ? "view" : "preview");
    return stripHtmlTags(html) ? [{ ...item, citation_html: html }] : [];
  });
  if (readOnly && passages.length === 0 && references.length === 0) return null;
  const attachedIds = new Set(passages.map(({ id }) => id));
  const usedNumbers = new Set(passages.map(({ ordinal }) => ordinal));
  const lastNumber = passages.reduce((max, { ordinal }) => Math.max(max, ordinal), 0);
  const hasMissingNumbers = lastNumber > usedNumbers.size;
  const chosenNumber = hasMissingNumbers && useMissingNumber ? Number(passageNumber) : undefined;
  const validNumber = chosenNumber === undefined || (Number.isInteger(chosenNumber) &&
    chosenNumber >= 1 && chosenNumber < lastNumber && !usedNumbers.has(chosenNumber));
  const passageNumberPicker = previewPassageRenumbering && hasMissingNumbers && (
    <div>
      <label>Passage position
        <select value={useMissingNumber ? "gap" : "append"} onChange={(event) => {
          const useGap = event.target.value === "gap";
          setUseMissingNumber(useGap);
          if (useGap) {
            let firstGap = 1;
            while (usedNumbers.has(firstGap)) firstGap++;
            setPassageNumber(String(firstGap));
          }
        }}>
          <option value="append">Append as [{lastNumber + 1}]</option>
          <option value="gap">Use a missing number</option>
        </select>
      </label>
      {useMissingNumber && <label>Missing passage number
        <input type="number" min={1} max={lastNumber - 1} step={1} value={passageNumber}
          onChange={(event) => setPassageNumber(event.target.value)} />
      </label>}
      {!validNumber && <p role="status">Choose an unused number below [{lastNumber + 1}], or append instead.</p>}
    </div>
  );
  const matches = (catalogue ?? []).filter((item) =>
    !attachedIds.has(item.id) && matchesResearchSearch(query,
      [item.quotation_html, item.translation_html, item.citation_html])
  );
  const shownReferenceIds = new Set(references.map((index) => data.bibliography[index].id));
  const referenceMatches = picker === "reference" && query.trim() ? sortBibliography(data.bibliography.filter((item) =>
    !shownReferenceIds.has(item.id) && matchesResearchSearch(query, [item.citation_key, item.reference_html])
  )) : [];
  function changeQuery(value: string) {
    setQuery(value);
    setResultLimit(8);
  }

  const movedNumbers = passages.filter(({ ordinal }, index) => ordinal !== index + 1).map(({ ordinal }) => ordinal);

  function captureCitationReview(numbers: number[]) {
    return reviewPassageNumbers(readDraftBodyText?.() ?? stripHtmlTags(body), numbers);
  }

  return (
    <section className="rich-editor research-records" aria-label="Research records">
      {passages.length === 0 && !readOnly && <p className="muted">No shared passages attached.</p>}
      {!readOnly && previewPassageRenumbering && movedNumbers.length > 0 && (
        <button type="button" className="research-link-button renumber-passages-button" disabled={busy}
          title="Renumber passages" aria-label="Renumber passages" onClick={() => {
            const review = captureCitationReview(movedNumbers);
            void save({ type: "renumber-passages", entryId, expected: passages.map(({ id, ordinal }) => ({ id, ordinal })) },
              "Passages renumbered. The body was not changed.", () => onCitationReview?.(review));
          }}>123</button>
      )}
      {passages.map((item, index) => {
        const content = <>[{item.ordinal}]{" "}
            <span className="research-quotation" lang="zh-Hant"
              dangerouslySetInnerHTML={{ __html: sanitizePastedHtml(item.quotation_html, true) }} />
            {stripHtmlTags(item.translation_html).trim() && (
              <>
                <br />
                <span dangerouslySetInnerHTML={{ __html: sanitizePastedHtml(item.translation_html, true, readOnly) }} />
              </>
            )}
        </>;
        return readOnly ? <p key={item.ordinal} className="research-attestation">{content}</p> : (
          <div key={item.ordinal} className="research-attestation-row">
            <button type="button" className="research-attestation research-attestation-edit" disabled={busy}
              title={`Edit passage [${item.ordinal}]`}
              onClick={() => { setPicker(null); setReference(null); setPassage(data.passages[index]); }}>{content}</button>
            <ResearchLinkButton unlink label={`Unlink passage [${item.ordinal}] from this entry`} disabled={busy} onClick={() => {
                if (!previewPassageRenumbering && !window.confirm(`Unlink passage [${item.ordinal}] from this entry?`)) return;
                const review = captureCitationReview([item.ordinal]);
                void save({ type: "detach", entryId, passageId: item.id, ordinal: item.ordinal }, "Passage unlinked.", () => {
                  setPassage(null);
                  setCatalogue(null);
                  onCitationReview?.(review);
                });
            }} />
          </div>
        );
      })}
      {citations.length > 0 && (
        <p aria-label="Passage citations">
          {citations.map((item) => (
            <span key={item.ordinal}>
              [{item.ordinal}]{" "}<span dangerouslySetInnerHTML={{ __html: item.citation_html }} />{" "}
            </span>
          ))}
        </p>
      )}
      {!readOnly && picker !== "passage" && !passage &&
        <button type="button" disabled={busy} onClick={() => openPicker("passage")}>Link passage</button>}
      {picker === "passage" && !passage && (
        <fieldset className="rich-editor" disabled={busy}>
          <legend>Link passage</legend>
          {passageNumberPicker}
          <label>Search shared passages<input autoFocus value={query} onChange={(event) => changeQuery(event.target.value)}
            placeholder="Quotation, translation, citation, or #tag" /></label>
          {catalogueLoading ? <p role="status">Loading shared passages...</p> : catalogue && query.trim() && (
            matches.length ? <ul className="research-picker-results">{matches.slice(0, resultLimit).map((item) => (
              <li key={item.id}>
                <div><strong>{stripHtmlTags(displayHtml(item.quotation_html)) || "Untitled passage"}</strong><br />
                  {[item.translation_html, item.citation_html].map((html) => stripHtmlTags(displayHtml(html))).filter(Boolean).join(" · ")}</div>
                <ResearchLinkButton label={`Link passage: ${stripHtmlTags(displayHtml(item.quotation_html)).trim().slice(0, 80) || "Untitled passage"}`}
                  disabled={!validNumber} onClick={() => void save(
                  { type: "attach", entryId, passageId: item.id, ordinal: chosenNumber }, "Passage attached.", () => setPicker(null)
                )} />
              </li>
            ))}</ul> : <p>No unattached passages match.</p>
          )}
          {query.trim() && matches.length > resultLimit && <button type="button" onClick={() => setResultLimit(resultLimit + 8)}>Show more passages</button>}
          <div className="entry-actions">
            {!catalogueLoading && !catalogue && <button type="button" onClick={() => void searchPassages()}>Retry search</button>}
            <button type="button" onClick={() => setPassage({ id: "", quotation_html: "", translation_html: "", citation_html: "" })}>Create passage</button>
            <button type="button" onClick={() => setPicker(null)}>Cancel</button>
          </div>
        </fieldset>
      )}
      {passage && (
        <fieldset className="rich-editor" key={passage.id} disabled={busy}>
          <legend>Shared passage record</legend>
          <p className="muted">{passage.id ? "Changes affect every entry linked to this passage." : "The new passage will be saved to the library and attached to this entry."}</p>
          {!passage.id && passageNumberPicker}
          {([["Quotation", "quotation_html"], ["Translation", "translation_html"], ["Passage citation", "citation_html"]] as const)
                .map(([label, field]) => <Field key={field} label={label} html={passage[field]}
              hotlinks={field === "translation_html"} pinyin={field !== "quotation_html"} ctext={field === "citation_html"}
              onChange={(html) => setPassage((current) => current && { ...current, [field]: html })} />)}
          <div className="entry-actions">
            <button type="button" disabled={!stripHtmlTags(passage.quotation_html) || (!passage.id && !validNumber)} onClick={() => {
              if (passage.id && !confirmSharedPassageEdit()) return;
              void save({ type: "passage", entryId, passage, ordinal: passage.id ? undefined : chosenNumber },
                "Passage saved.", () => { setPassage(null); setCatalogue(null); setPicker(null); });
            }}>Save passage</button>
            <button type="button" onClick={() => setPassage(null)}>Cancel</button>
          </div>
        </fieldset>
      )}
      {(!readOnly || references.length > 0) && <h2>Bibliography</h2>}
      {!readOnly && !references.length && <p className="muted">No matched or manually linked references.</p>}
      {references.map((index) => {
        const item = data.bibliography[index];
        const html = sanitizePastedHtml(displayHtml(item.reference_html), true);
        if (readOnly || !data.manualReferences.includes(item.id)) {
          return <p key={item.id} dangerouslySetInnerHTML={{ __html: html }} />;
        }
        const label = `Unlink bibliography reference${item.citation_key ? ": " + item.citation_key : ""}`;
        return (
          <div key={item.id} className="research-attestation-row research-reference-row">
            <p dangerouslySetInnerHTML={{ __html: html }} />
            <ResearchLinkButton unlink label={label} disabled={busy}
              onClick={() => void save(
                { type: "reference-unlink", entryId, referenceId: item.id }, "Manual bibliography link removed."
              )} />
          </div>
        );
      })}
      {!readOnly && picker !== "reference" &&
        <button type="button" disabled={busy} onClick={() => openPicker("reference")}>Link a bibliography reference</button>}
      {picker === "reference" && (
        reference ? (
          <fieldset className="rich-editor" key={reference.id} disabled={busy}>
            <legend>New bibliography record</legend>
            <label>Citation keys<input placeholder="Author (1978); Alternative (1978)" value={reference.citation_key}
              maxLength={300}
              onChange={(event) => setReference({ ...reference, citation_key: event.target.value })} /></label>
            <Field label="Reference text" html={reference.reference_html}
              onChange={(reference_html) => setReference((current) => current && { ...current, reference_html })} />
            <div className="entry-actions">
              <button type="button" disabled={!stripHtmlTags(reference.reference_html)} onClick={() => void save(
                { type: "reference", reference }, "Reference saved to the library.", () => {
                  changeQuery(reference.citation_key || stripHtmlTags(reference.reference_html).slice(0, 70));
                  setReference(null);
                }
              )}>Save bibliography record</button>
              <button type="button" onClick={() => setReference(null)}>Cancel</button>
            </div>
          </fieldset>
        ) : (
          <fieldset className="rich-editor" disabled={busy}>
            <legend>Link a bibliography reference</legend>
            <p className="muted">Cited references appear automatically when matched. Use this search to link one manually.</p>
            <label>Search bibliography<input autoFocus value={query} onChange={(event) => changeQuery(event.target.value)}
              placeholder="Citation key, reference text, or #tag" /></label>
            {query.trim() && (referenceMatches.length ? <ul className="research-picker-results">
              {referenceMatches.slice(0, resultLimit).map((item) => <li key={item.id}>
                <div>{item.citation_key && <><strong>{item.citation_key}</strong><br /></>}
                  {stripHtmlTags(displayHtml(item.reference_html))}</div>
                <ResearchLinkButton label={`Link bibliography reference${item.citation_key ? ": " + item.citation_key : ""}`} onClick={() => void save(
                  { type: "reference-link", entryId, referenceId: item.id }, "Bibliography record linked.", () => setPicker(null)
                )} />
              </li>)}
            </ul> : <p>No additional references match.</p>)}
            {referenceMatches.length > resultLimit && <button type="button" onClick={() => setResultLimit(resultLimit + 8)}>Show more references</button>}
            <div className="entry-actions">
              <button type="button" onClick={() => setReference({ id: "", citation_key: "", reference_html: "" })}>Create bibliography record</button>
              <button type="button" onClick={() => setPicker(null)}>Cancel</button>
            </div>
          </fieldset>
        )
      )}
      <p role="status">{status}</p>
    </section>
  );
}
