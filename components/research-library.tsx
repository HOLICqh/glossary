"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BibliographyImport, Field, researchRequest } from "@/components/entry-research";
import { stripHtmlTags } from "@/lib/heading";
import { matchesResearchSearch, researchReadingHtml, researchTagFields, researchTags } from "@/lib/research-tags";
import { normalizeTagValue } from "@/lib/tag-helpers";
import { bibliographyUsage, sortBibliography } from "@/lib/research-bibliography";
import type { ResearchLibraryData, ResearchPassage, ResearchReference } from "@/lib/research-types";

export function ResearchLibrary() {
  const [tab, setTab] = useState<"passages" | "bibliography">("passages");
  const [data, setData] = useState<ResearchLibraryData | null>(null);
  const [passage, setPassage] = useState<ResearchPassage | null>(null);
  const [reference, setReference] = useState<ResearchReference | null>(null);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(20);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [tagEditor, setTagEditor] = useState(false);
  const [tagInput, setTagInput] = useState("");
  const load = async () => setData(await researchRequest<ResearchLibraryData>("?library=1"));
  useEffect(() => { void load().catch(() => setMessage("Could not load the research library.")); }, []);

  async function save(action: object, success: string) {
    setBusy(true);
    setMessage("");
    try {
      await researchRequest("", action);
      await load();
      setPassage(null);
      setReference(null);
      setMessage(success);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not update the research library.");
      if ("type" in action && (action.type === "delete-unused-passage" || action.type === "delete-unused-reference")) {
        await load().catch(() => {});
      }
    } finally {
      setBusy(false);
    }
  }

  function switchTab(next: typeof tab) {
    setTab(next);
    setQuery("");
    setLimit(20);
    setPassage(null);
    setReference(null);
    setMessage("");
    setSelectedIds(new Set());
    setTagEditor(false);
    setTagInput("");
  }

  const visiblePassages = data?.passages.filter((item) => matchesResearchSearch(query, [item.quotation_html, item.translation_html, item.citation_html])) ?? [];
  const visibleReferences = sortBibliography(data?.bibliography.filter((item) => matchesResearchSearch(query, [item.citation_key, item.reference_html])) ?? []);
  const passageLinks = data?.passageLinks.filter(({ passage_id }) => passage_id === passage?.id) ?? [];
  const linkedEntries = reference && data ? bibliographyUsage(data, data.entries, reference.id)
    : new Set(passageLinks.map(({ entry_id }) => entry_id));
  const uses = data?.entries.filter(({ id }) => linkedEntries.has(id)) ?? [];
  const count = tab === "passages" ? visiblePassages.length : visibleReferences.length;
  const results = tab === "passages" ? visiblePassages : visibleReferences;
  const selected = results.filter(({ id }) => selectedIds.has(id));
  const allSelected = count > 0 && selected.length === count;
  const tagCounts = new Map<string, number>();
  for (const item of selected) {
    for (const tag of researchTags(researchTagFields(item))) tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
  }
  const tag = normalizeTagValue(tagInput);
  const validTag = /^#[\p{L}\p{N}\p{M}_-]+$/u.test(tag) && tag.length <= 100;
  async function changeTag(operation: "add" | "remove") {
    if (!validTag || !selected.length) return;
    setBusy(true);
    setMessage("");
    try {
      const { updated } = await researchRequest<{ updated: number }>("", {
        type: "research-tags", kind: tab, ids: selected.map(({ id }) => id), operation, tag
      });
      await load();
      setSelectedIds(new Set(selected.map(({ id }) => id)));
      setMessage(`${updated} ${updated === 1 ? "record updated" : "records updated"}.`);
    } catch (error) {
      await load().catch(() => {});
      setMessage(error instanceof Error ? error.message : "Could not update research tags.");
    } finally {
      setBusy(false);
    }
  }

  function selectionCheckbox(id: string) {
    return <input type="checkbox" aria-label={`Select ${tab === "passages" ? "passage" : "reference"}`}
      checked={selectedIds.has(id)} disabled={busy} onChange={(event) => {
        const checked = event.target.checked;
        setSelectedIds((ids) => {
          const next = new Set(ids);
          if (checked) next.add(id);
          else next.delete(id);
          return next;
        });
      }} />;
  }

  return (
    <article className="panel rich-editor research-records">
      <h1>Research library</h1>
      <div className="entry-actions" role="group" aria-label="Research library section">
        <button type="button" disabled={busy} aria-pressed={tab === "passages"} onClick={() => switchTab("passages")}>Passages</button>
        <button type="button" disabled={busy} aria-pressed={tab === "bibliography"} onClick={() => switchTab("bibliography")}>Bibliography</button>
      </div>
      {data && (
        <>
          <label>Search {tab}
            <input value={query} disabled={busy} placeholder="Text, #tag, or -#tag" onChange={(event) => {
              setQuery(event.target.value);
              setLimit(20);
              setSelectedIds(new Set());
            }} />
          </label>
          {!passage && !reference && (
            <div className="entry-actions">
              <label className="list-select-option">
                <input type="checkbox" aria-label="Select all search results" title="Select all search results"
                  checked={allSelected} disabled={busy || !count}
                  onChange={() => setSelectedIds(new Set(allSelected ? [] : results.map(({ id }) => id)))} />
                {selected.length > 0 && <span className="selection-count">{selected.length} {selected.length === 1 ? "item" : "items"}</span>}
              </label>
              <button className="list-icon-button" type="button" title="Manage tags" aria-label="Manage tags"
                aria-pressed={tagEditor} disabled={busy || !selected.length} onClick={() => setTagEditor(!tagEditor)}>#</button>
              {tab === "passages"
                ? <button type="button" disabled={busy} onClick={() => setPassage({ id: "", quotation_html: "", translation_html: "", citation_html: "" })}>New passage</button>
                : <button type="button" disabled={busy} onClick={() => setReference({ id: "", citation_key: "", reference_html: "" })}>New bibliography record</button>}
            </div>
          )}
          {tagEditor && !!selected.length && !passage && !reference && (
            <fieldset className="tag-manager panel" disabled={busy}>
              <legend>Tags in selection</legend>
              <div className="tag-manager-tags">
                {[...tagCounts.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([value, total]) =>
                  <button key={value} type="button" onClick={() => setTagInput(value)}>{value} ({total})</button>)}
                {!tagCounts.size && <span className="muted">No tags on selected records.</span>}
              </div>
              <div className="tag-manager-controls">
                <label>Tag <input value={tagInput} maxLength={100} onChange={(event) => setTagInput(event.target.value)} placeholder="#review" /></label>
                <button type="button" disabled={!validTag} onClick={() => void changeTag("add")}>Add to selection</button>
                <button type="button" disabled={!validTag || !tagCounts.has(tag)} onClick={() => void changeTag("remove")}>Remove from selection</button>
              </div>
            </fieldset>
          )}
          {tab === "bibliography" && <BibliographyImport onImported={async () => { setReference(null); await load(); }} />}
          {!passage && !reference && (tab === "passages" ? (
            <ul className="research-picker-results research-library-results">{visiblePassages.slice(0, limit).map((item) => <li key={item.id}>
              {selectionCheckbox(item.id)}
              <button type="button" disabled={busy} onClick={() => setPassage(item)}>
                <span>{stripHtmlTags(researchReadingHtml(item.quotation_html)) || "Untitled passage"}</span>
              </button>
            </li>)}</ul>
          ) : (
            <ul className="research-picker-results research-library-results">{visibleReferences.slice(0, limit).map((item) => <li key={item.id}>
              {selectionCheckbox(item.id)}
              <button type="button" disabled={busy} onClick={() => setReference(item)}>
                <span>{item.citation_key ? item.citation_key + ": " : ""}{stripHtmlTags(researchReadingHtml(item.reference_html)) || "Untitled reference"}</span>
              </button>
            </li>)}</ul>
          ))}
          {!passage && !reference && count === 0 && <p>No matching records.</p>}
          {!passage && !reference && count > limit && <button type="button" onClick={() => setLimit(limit + 20)}>Show more</button>}
          {(passage || reference) && (
            <fieldset className="rich-editor" disabled={busy} key={passage?.id ?? reference?.id}>
              <legend>{passage ? passage.id ? "Edit shared passage" : "New passage"
                : reference?.id ? "Edit bibliography record" : "New bibliography record"}</legend>
              <p className="muted">Add #tags to the text to make this record searchable by tag. Tags are hidden outside the edit fields.</p>
              {linkedEntries.size ? (
                <div>Used by:
                  <ul>{uses.map(({ id, heading }) => <li key={id}><Link href={`/entries/${id}`}>{heading}</Link></li>)}</ul>
                  {linkedEntries.size > uses.length && <p>Some linked entries are unavailable in this preview.</p>}
                </div>
              ) : (passage?.id || reference?.id) ? <p>No linked entries found.</p> : null}
              {passage && (
                <>
                  {([["Quotation", "quotation_html"], ["Translation", "translation_html"], ["Passage citation", "citation_html"]] as const)
                    .map(([label, field]) => <Field key={field} label={label} html={passage[field]}
                      onChange={(html) => setPassage((current) => current && { ...current, [field]: html })} />)}
                  <div className="entry-actions">
                    <button type="button" disabled={!stripHtmlTags(passage.quotation_html)}
                      onClick={() => void save({ type: "library-passage", passage }, "Shared passage saved.")}>Save passage</button>
                    {passage.id && <button type="button" disabled={passageLinks.length > 0} onClick={() => {
                      if (window.confirm("Permanently delete this unused passage from the database?")) {
                        void save({ type: "delete-unused-passage", passageId: passage.id }, "Unused passage deleted.");
                      }
                    }}>Delete permanently</button>}
                    <button type="button" onClick={() => setPassage(null)}>Cancel</button>
                  </div>
                </>
              )}
              {reference && (
                <>
                  <label>Citation keys<input value={reference.citation_key} maxLength={300}
                    onChange={(event) => setReference({ ...reference, citation_key: event.target.value })} /></label>
                  <small className="muted">Put the primary key first and separate alternatives with semicolons, e.g. Fung (1952); Bodde (1952).</small>
                  <Field label="Reference text" html={reference.reference_html}
                    onChange={(html) => setReference((current) => current && { ...current, reference_html: html })} />
                  <div className="entry-actions">
                    <button type="button" disabled={!stripHtmlTags(reference.reference_html)}
                      onClick={() => void save({ type: "reference", reference }, "Bibliography record saved.")}>Save bibliography record</button>
                    {reference.id && <button type="button" disabled={linkedEntries.size > 0} onClick={() => {
                      if (window.confirm("Permanently delete this unused bibliography record?")) {
                        const stored = data.bibliography.find(({ id }) => id === reference.id);
                        if (stored) void save({ type: "delete-unused-reference", reference: stored }, "Unused bibliography record deleted.");
                      }
                    }}>Delete permanently</button>}
                    <button type="button" onClick={() => setReference(null)}>Cancel</button>
                  </div>
                </>
              )}
            </fieldset>
          )}
        </>
      )}
      <p role="status">{message}</p>
    </article>
  );
}
