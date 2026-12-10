"use client";

import { useEffect, useRef, useState } from "react";
import { NativeRichEditor, type NativeRichEditorHandle } from "@/components/native-rich-editor";
import { formattedBibliographyPaste } from "@/lib/bibliography-clipboard";
import { sanitizePastedHtml } from "@/lib/editor-html";
import { stripHtmlTags } from "@/lib/heading";
import { splitPassageCitation } from "@/lib/passage-citation.mjs";
import type { EntryResearch, ResearchPassage, ResearchReference } from "@/lib/research-types";
import { resolveBibliography } from "@/lib/research-bibliography";
import { matchesResearchSearch, researchReadingHtml } from "@/lib/research-tags";
import { splitEditorialNote } from "@/lib/body";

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

export function Field({ label, html, onChange }: {
  label: string;
  html: string;
  onChange: (html: string) => void;
}) {
  const editor = useRef<NativeRichEditorHandle>(null);
  return (
    <div role="group" aria-label={label}>
      <div>{label}</div>
      <NativeRichEditor ref={editor} className="editor-surface" placeholder={label}
        initialHtml={sanitizePastedHtml(html)} onDirty={() => onChange(editor.current?.getHtml() ?? "")} />
    </div>
  );
}

export function BibliographyImport({ onImported }: { onImported: () => Promise<void> }) {
  const [source, setSource] = useState("");
  const [keyOverrides, setKeyOverrides] = useState<Record<string, string>>({});
  const [keysDirty, setKeysDirty] = useState(false);
  const [preview, setPreview] = useState<{
    token: string;
    plan: { number: number; key: string; html: string; inferred: boolean; status: string; previous?: string; reason?: string }[];
  } | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  function editKey(number: number, key: string) {
    setKeyOverrides((keys) => ({ ...keys, [number]: key }));
    setKeysDirty(true);
  }

  async function run(apply: boolean) {
    setBusy(true);
    setStatus("");
    try {
      if (apply && preview) {
        const result = await researchRequest<{ created: number; updated: number }>("", {
          type: "bibliography-import", source, token: preview.token, keyOverrides
        });
        setPreview(null);
        setStatus(result.created + " new, " + result.updated + " updated.");
        await onImported();
      } else {
        setPreview(await researchRequest("", { type: "bibliography-import", source, keyOverrides }));
        setKeysDirty(false);
      }
    } catch (error) {
      setPreview(null);
      setStatus(error instanceof Error ? error.message : "Bibliography import failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details>
      <summary>Import bibliography</summary>
      <div className="rich-editor">
        <p>Paste references separated by a blank line. Repeated-author dashes use the author above. In the preview, you can enter a title or an Author (Year) citation key.</p>
        <label>Bibliography to import
          <textarea rows={8} maxLength={100_000} value={source} disabled={busy}
            onPaste={(event) => {
              const formatted = formattedBibliographyPaste(event.clipboardData.getData("text/html"));
              if (!formatted) return;
              event.preventDefault();
              const { selectionStart, selectionEnd } = event.currentTarget;
              setSource((source.slice(0, selectionStart) + formatted + source.slice(selectionEnd)).slice(0, 100_000));
              setPreview(null);
              setKeyOverrides({});
              setStatus("");
            }}
            onChange={(event) => {
            setSource(event.target.value);
            setPreview(null);
            setKeyOverrides({});
            setStatus("");
          }} />
        </label>
        {!preview && <button type="button" disabled={busy || !source.trim()} onClick={() => void run(false)}>Preview bibliography import</button>}
        {preview && (
          <div>
            <h3>Import preview</h3>
            <ol>
              {preview.plan.map((item) => (
                <li key={item.number}>
                  <strong>{{ new: "New", update: "Update existing record", unchanged: "Unchanged", review: "Needs review" }[item.status]}</strong>
                  <label>Citation key for reference {item.number}
                    <input value={keyOverrides[item.number] ?? item.key} maxLength={300} disabled={busy}
                      onChange={(event) => editKey(item.number, event.target.value)} />
                  </label>
                  {item.inferred && keyOverrides[item.number] === undefined && (
                    <button type="button" disabled={busy} onClick={() => editKey(item.number, item.key)}>Use suggested key</button>
                  )}
                  {item.previous && <p>Current reference: {item.previous}</p>}
                  <div dangerouslySetInnerHTML={{ __html: item.html }} />
                  {item.reason && <p>{item.reason}</p>}
                </li>
              ))}
            </ol>
            {keysDirty && <p>Refresh the preview to check your key changes before importing.</p>}
            {keysDirty && <button type="button" disabled={busy} onClick={() => void run(false)}>Refresh preview</button>}
            <button type="button" disabled={busy || keysDirty || !preview.plan.some(({ status }) => status === "new" || status === "update")}
              onClick={() => void run(true)}>Import new and updated records</button>
          </div>
        )}
        <p role="status">{status}</p>
      </div>
    </details>
  );
}

export function EntryResearchPanel({ entryId, body, readOnly = false }: {
  entryId: string;
  body: string;
  readOnly?: boolean;
}) {
  const [data, setData] = useState<EntryResearch | null>(null);
  const [catalogue, setCatalogue] = useState<ResearchPassage[] | null>(null);
  const [resultLimit, setResultLimit] = useState(20);
  const [query, setQuery] = useState("");
  const [passage, setPassage] = useState<ResearchPassage | null>(null);
  const [reference, setReference] = useState<ResearchReference | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const entryQuery = "?entry=" + encodeURIComponent(entryId);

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
    } catch {
      setStatus("Could not complete the research update.");
    } finally {
      setBusy(false);
    }
  }

  async function searchPassages() {
    try {
      setCatalogue(await researchRequest("?catalogue=1"));
    } catch {
      setStatus("Could not load the passage catalogue.");
    }
  }

  if (!data) return <p role="status">{status || "Loading research records..."}</p>;
  const displayHtml = (html: string) => readOnly ? researchReadingHtml(html) : splitEditorialNote(html).body;
  const passages = data.passages.map((item) => {
    const citation = displayHtml(item.citation_html);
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
  const citations = passages.filter((item) => stripHtmlTags(item.citation_html));
  if (readOnly && passages.length === 0 && references.length === 0) return null;
  const attachedIds = new Set(passages.map(({ id }) => id));
  const matches = (catalogue ?? []).filter((item) =>
    !attachedIds.has(item.id) && matchesResearchSearch(query,
      [item.quotation_html, item.translation_html, item.citation_html])
  );

  return (
    <section className="rich-editor research-records" aria-label="Research records">
      {passages.length === 0 && !readOnly && <p className="muted">No shared passages attached.</p>}
      {passages.map((item, index) => (
        <div key={item.ordinal}>
          <p className="research-attestation">[{item.ordinal}]{" "}
            <span className="research-quotation" lang="zh-Hant"
              dangerouslySetInnerHTML={{ __html: sanitizePastedHtml(item.quotation_html, true) }} />
            {stripHtmlTags(item.translation_html).trim() && (
              <>
                <br />
                <span dangerouslySetInnerHTML={{ __html: sanitizePastedHtml(item.translation_html, true) }} />
              </>
            )}
          </p>
          {!readOnly && (
            <div className="entry-actions">
              <button type="button" disabled={busy} onClick={() => setPassage(data.passages[index])}>Edit passage [{item.ordinal}]</button>
              <button type="button" disabled={busy} onClick={() => {
                if (!window.confirm(`Remove passage [${item.ordinal}] from this entry? The shared passage and any links from other entries will be kept. Check the entry body for references to this number.`)) return;
                void save({ type: "detach", entryId, passageId: item.id, ordinal: item.ordinal }, "Passage removed from this entry.", () => {
                  setPassage(null);
                  setCatalogue(null);
                });
              }}>Remove passage [{item.ordinal}]</button>
            </div>
          )}
        </div>
      ))}
      {!readOnly && <button type="button" onClick={() => void searchPassages()}>Add textual attestation</button>}
      {catalogue && (
        <div className="rich-editor">
          <label>Search shared passages<input value={query} onChange={(event) => {
            setQuery(event.target.value);
            setResultLimit(20);
          }} placeholder="Quotation, translation, or citation" /></label>
          <p className="muted" role="status">{matches.length} available in the shared catalogue.</p>
          {matches.slice(0, resultLimit).map((item) => (
            <button type="button" key={item.id} disabled={busy}
              onClick={() => void save({ type: "attach", entryId, passageId: item.id }, "Passage attached.")}>
              {stripHtmlTags(displayHtml(item.quotation_html)) || "Untitled passage"}
            </button>
          ))}
          {matches.length > resultLimit && <button type="button" onClick={() => setResultLimit(resultLimit + 20)}>Show more passages</button>}
          <button type="button" disabled={busy} onClick={() => setPassage({ id: "", quotation_html: "", translation_html: "", citation_html: "" })}>Create passage</button>
        </div>
      )}
      {passage && (
        <fieldset className="rich-editor" key={passage.id} disabled={busy}>
          <legend>Shared passage record</legend>
          <p className="muted">Changes affect every entry linked to this passage.</p>
          {([["Quotation", "quotation_html"], ["Translation", "translation_html"], ["Passage citation", "citation_html"]] as const)
                .map(([label, field]) => <Field key={field} label={label} html={passage[field]}
              onChange={(html) => setPassage((current) => current && { ...current, [field]: html })} />)}
          <div className="entry-actions">
            <button type="button" disabled={!stripHtmlTags(passage.quotation_html)} onClick={() => void save(
              { type: "passage", entryId, passage }, "Passage saved.", () => { setPassage(null); setCatalogue(null); }
            )}>Save passage</button>
            <button type="button" onClick={() => setPassage(null)}>Cancel</button>
          </div>
        </fieldset>
      )}
      {citations.length > 0 && (
        <p aria-label="Passage citations">
          {citations.map((item) => (
            <span key={item.ordinal}>
              [{item.ordinal}]{" "}<span dangerouslySetInnerHTML={{ __html: sanitizePastedHtml(item.citation_html, true) }} />{" "}
            </span>
          ))}
        </p>
      )}
      {(!readOnly || references.length > 0) && <h2>Bibliography</h2>}
      {!readOnly && !references.length && <p className="muted">No matched or manually linked references.</p>}
      {references.map((index) => <p key={data.bibliography[index].id}
        dangerouslySetInnerHTML={{ __html: sanitizePastedHtml(displayHtml(data.bibliography[index].reference_html), true) }} />)}
      {!readOnly && <details>
        <summary>Bibliography editor</summary>
        <label>Bibliography record<select value={reference?.id || ""} disabled={busy}
          onChange={(event) => setReference(data.bibliography.find(({ id }) => id === event.target.value) ?? null)}>
          <option value="">Choose a record</option>
          {data.bibliography.map((item) => <option value={item.id} key={item.id}>
            {item.citation_key || stripHtmlTags(displayHtml(item.reference_html)).slice(0, 70) || "Untitled reference"}
          </option>)}
        </select></label>
        <button type="button" disabled={busy} onClick={() => setReference({ id: "", citation_key: "", reference_html: "" })}>Create bibliography record</button>
        {reference && (
          <fieldset className="rich-editor" key={reference.id} disabled={busy}>
            <legend>Shared bibliography record</legend>
            <label>Citation key<input placeholder="Author (1978)" value={reference.citation_key}
              onChange={(event) => setReference({ ...reference, citation_key: event.target.value })} /></label>
            <Field label="Reference text" html={reference.reference_html}
              onChange={(reference_html) => setReference((current) => current && { ...current, reference_html })} />
            <div className="entry-actions">
              <button type="button" disabled={!stripHtmlTags(reference.reference_html)} onClick={() => void save(
                { type: "reference", reference }, "Bibliography record saved.", () => setReference(null)
              )}>Save bibliography record</button>
              {reference.id && <button type="button" disabled={data.manualReferences.includes(reference.id)}
                onClick={() => void save({ type: "reference-link", entryId, referenceId: reference.id }, "Bibliography record linked.")}>
                Link manually
              </button>}
              <button type="button" onClick={() => setReference(null)}>Cancel</button>
            </div>
          </fieldset>
        )}
      </details>}
      <p role="status">{status}</p>
    </section>
  );
}
