"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { DeleteRecordButton } from "@/components/delete-record-button";
import { WorkspaceNavigation } from "@/components/workspace-navigation";
import { BibliographyImport, confirmSharedPassageEdit, Field, researchRequest } from "@/components/entry-research";
import { stripHtmlTags } from "@/lib/heading";
import { sanitizePastedHtml } from "@/lib/editor-html";
import { matchesResearchSearch, researchReadingHtml, researchTagFields, researchTags } from "@/lib/research-tags";
import { splitEditorialNote } from "@/lib/body";
import { normalizeTagValue } from "@/lib/tag-helpers";
import { bibliographyUsage, sortBibliography } from "@/lib/research-bibliography";
import type { ResearchLibraryData, ResearchPassage, ResearchReference } from "@/lib/research-types";

export function ResearchLibrary({ tab, allowSharedPassageDeletion = false }: {
  tab: "passages" | "bibliography";
  allowSharedPassageDeletion?: boolean;
}) {
  const workspace = tab === "passages" ? "Passages" : "Bibliography";
  const [data, setData] = useState<ResearchLibraryData | null>(null);
  const [passage, setPassage] = useState<ResearchPassage | null>(null);
  const [reference, setReference] = useState<ResearchReference | null>(null);
  const [editing, setEditing] = useState(true);
  const [query, setQuery] = useState("");
  const [detailQuery, setDetailQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [tagEditor, setTagEditor] = useState(false);
  const [importing, setImporting] = useState(false);
  const [tagInput, setTagInput] = useState("");
  const [stripTagsOnExport, setStripTagsOnExport] = useState(true);
  const exportMenu = useRef<HTMLDetailsElement>(null);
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
      if ("type" in action && (action.type === "delete-shared-passage" ||
          action.type === "delete-unused-passage" || action.type === "delete-unused-reference")) {
        await load().catch(() => {});
      }
    } finally {
      setBusy(false);
    }
  }

  const visiblePassages = data?.passages.filter((item) => matchesResearchSearch(query, [item.quotation_html, item.translation_html, item.citation_html])) ?? [];
  const visibleReferences = sortBibliography(data?.bibliography.filter((item) => matchesResearchSearch(query, [item.citation_key, item.reference_html])) ?? []);
  const passageLinks = data?.passageLinks.filter(({ passage_id }) => passage_id === passage?.id) ?? [];
  const linkedEntries = reference && data ? bibliographyUsage(data, data.entries, reference.id)
    : new Set(passageLinks.map(({ entry_id }) => entry_id));
  const uses = data?.entries.filter(({ id }) => linkedEntries.has(id)) ?? [];
  const current = passage ?? reference;
  const storedRecord = data && current?.id
    ? data[tab].find(({ id }) => id === current.id)
    : undefined;
  const dirty = current && (storedRecord ? JSON.stringify(storedRecord) !== JSON.stringify(current)
    : [...researchTagFields(current), ...("citation_key" in current ? [current.citation_key] : [])].some((value) => value.trim()));
  function backToList(): boolean {
    if (dirty && !window.confirm("Discard unsaved changes and return to the list?")) return false;
    setPassage(null);
    setReference(null);
    setMessage("");
    return true;
  }

  function showRecord(item: ResearchPassage | ResearchReference) {
    setDetailQuery(query);
    setEditing(!item.id);
    setMessage("");
    if ("quotation_html" in item) setPassage(item);
    else setReference(item);
  }
  const count = tab === "passages" ? visiblePassages.length : visibleReferences.length;
  const results = tab === "passages" ? visiblePassages : visibleReferences;
  const selected = results.filter(({ id }) => selectedIds.has(id));
  const deleteTarget = selected.length === 1 ? selected[0] : undefined;
  const canDelete = deleteTarget && data && ("quotation_html" in deleteTarget
    ? allowSharedPassageDeletion || !data.passageLinks.some(({ passage_id }) => passage_id === deleteTarget.id)
    : !bibliographyUsage(data, data.entries, deleteTarget.id).size);

  function deleteRecord(item: ResearchPassage | ResearchReference) {
    const isPassage = "quotation_html" in item;
    if (isPassage && allowSharedPassageDeletion && data) {
      const expectedLinks = data.passageLinks.filter(({ passage_id }) => passage_id === item.id).map(({ entry_id }) => entry_id);
      const count = new Set(expectedLinks).size;
      if (count > 0) {
        const entries = count === 1 ? "1 glossary entry" : `${count} glossary entries`;
        if (!window.confirm(`Permanently delete this shared passage and unlink it from ${entries}? Numbered references in those entries will not change and may need review. This cannot be undone.`)) return;
        void save({ type: "delete-shared-passage", passage: item, expectedLinks }, `Passage deleted and unlinked from ${entries}.`);
        return;
      }
    }
    if (!window.confirm(`Permanently delete this unused ${isPassage ? "passage" : "bibliography record"}?`)) return;
    void (isPassage
      ? save({ type: "delete-unused-passage", passageId: item.id }, "Unused passage deleted.")
      : save({ type: "delete-unused-reference", reference: item }, "Unused bibliography record deleted."));
  }
  const allSelected = count > 0 && selected.length === count;

  async function exportSelectedBibliography() {
    if (tab !== "bibliography" || !selected.length) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/export-bibliography", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: selected.map(({ id }) => id), stripTags: stripTagsOnExport })
      });
      if (!response.ok) throw new Error(await response.text() || "Could not export the bibliography.");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = "bibliography-current-selection.rtf";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      exportMenu.current?.removeAttribute("open");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not export the bibliography.");
    } finally {
      setBusy(false);
    }
  }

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

  const search = (
    <form className="search-bar" onSubmit={(event) => {
      event.preventDefault();
      if (busy || (current && !backToList())) return;
      if (importing) {
        if (!window.confirm("Cancel the bibliography import and return to search results?")) return;
        setImporting(false);
      }
      if (current) setQuery(detailQuery);
      setSelectedIds(new Set());
    }}>
      <input aria-label={`Search ${tab}`} value={current ? detailQuery : query}
        disabled={busy} placeholder={`Search ${tab}: text, #tag, or -#tag`}
        onChange={(event) => {
          if (current) {
            setDetailQuery(event.target.value);
            return;
          }
          setQuery(event.target.value);
          setSelectedIds(new Set());
        }} />
      <button type="submit" disabled={busy}>Search</button>
    </form>
  );

  if (importing) return (
    <AppShell editor workspace={workspace} headerControls={search}>
      <BibliographyImport onCancel={() => setImporting(false)} onImported={async (summary) => {
        setImporting(false);
        setMessage(summary);
        await load().catch(() => setMessage(summary + " Reload to see the changes."));
      }} />
    </AppShell>
  );

  return (
    <AppShell editor workspace={workspace} headerControls={search}>
    <article className="research-library research-records" aria-label={workspace}>
      {data && (
        <>
          {!passage && !reference && (
            <div className="list-toolbar">
              <label className="list-select-option">
                <input type="checkbox" aria-label="Select all search results" title="Select all search results"
                  checked={allSelected} disabled={busy || !count}
                  onChange={() => setSelectedIds(new Set(allSelected ? [] : results.map(({ id }) => id)))} />
                {selected.length > 0 && <span className="selection-count">{selected.length} {selected.length === 1 ? "item" : "items"}</span>}
              </label>
              <div className="list-actions">
                {tab === "passages"
                  ? <button className="list-icon-button" type="button" title="New passage" aria-label="New passage" disabled={busy}
                    onClick={() => showRecord({ id: "", quotation_html: "", translation_html: "", citation_html: "" })}>+</button>
                  : <button className="list-icon-button" type="button" title="New bibliography record" aria-label="New bibliography record" disabled={busy}
                    onClick={() => showRecord({ id: "", citation_key: "", reference_html: "" })}>+</button>}
                <button className="list-icon-button" type="button" title="Manage tags" aria-label="Manage tags"
                  aria-pressed={tagEditor} disabled={busy || !selected.length} onClick={() => setTagEditor(!tagEditor)}>#</button>
                {tab === "bibliography" && <button type="button" className="list-icon-button"
                  title="Import bibliography" aria-label="Import bibliography" disabled={busy}
                  onClick={() => setImporting(true)}>⤒</button>}
                {tab === "bibliography" && <details className="file-menu" ref={exportMenu}>
                  <summary className={`list-icon-button${busy || !selected.length ? " list-icon-button-disabled" : ""}`}
                    aria-label="Export current selection" title="Export current selection" aria-disabled={busy || !selected.length}
                    onClick={(event) => { if (busy || !selected.length) event.preventDefault(); }}>⤓</summary>
                  <div className="file-menu-panel export-menu-panel">
                    <div className="file-menu-header">
                      <span>Export</span>
                      <button type="button" className="file-menu-close" aria-label="Close export dialog" title="Close"
                        onClick={() => exportMenu.current?.removeAttribute("open")}>×</button>
                    </div>
                    <button type="button" disabled={busy || !selected.length}
                      onClick={() => void exportSelectedBibliography()}>Export RTF</button>
                    <label className="file-menu-option">
                      <input type="checkbox" checked={stripTagsOnExport} disabled={busy}
                        onChange={(event) => setStripTagsOnExport(event.target.checked)} />
                      Remove # and %%
                    </label>
                  </div>
                </details>}
                <button className="list-icon-button" type="button" aria-label="Delete selected record"
                  title={canDelete ? "Delete selected record" : "Select one deletable record"}
                  disabled={busy || !canDelete} onClick={() => deleteTarget && deleteRecord(deleteTarget)}>🗑</button>
                <WorkspaceNavigation current={workspace} />
              </div>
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
          {message && <p className="list-status muted" role="status">{message}</p>}
          {!passage && !reference && (
            <ul className="entry-preview-list research-library-results">
              {results.map((item) => (
                <li className="entry-preview-row" key={item.id}>
                  <div className="entry-select">{selectionCheckbox(item.id)}</div>
                  <button className={"panel entry-preview-card research-result-card" +
                    ("reference_html" in item && researchTags([item.reference_html]).includes("#bib-review") ? " placeholder-entry" : "")}
                    type="button" disabled={busy}
                    onClick={() => showRecord(item)}>
                    {"quotation_html" in item ? (
                      <span className="entry-preview-body">{stripHtmlTags(researchReadingHtml(item.quotation_html)) || "Untitled passage"}</span>
                    ) : (
                      <span className="entry-preview-body">{item.citation_key && <strong>{item.citation_key}: </strong>}
                        {stripHtmlTags(researchReadingHtml(item.reference_html)) || "Untitled reference"}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!passage && !reference && count === 0 && <p>No matching records.</p>}
          {current && (
            <section className="panel entry-workspace" aria-label={passage ? "Shared passage" : "Bibliography record"}>
              <div className="workspace-bar">
                <button type="button" className="list-icon-button" aria-label="Back to list" title="Back to list"
                  disabled={busy} onClick={backToList}><ArrowLeft size={17} aria-hidden="true" /></button>
                <div className="workspace-controls">
                  <div className="mode-toggle" role="group" aria-label="Entry mode">
                    <button type="button" className={editing ? "toggle-button" : "toggle-button active"}
                      aria-pressed={!editing} disabled={busy} onClick={() => setEditing(false)}>View</button>
                    <button type="button" className={editing ? "toggle-button active" : "toggle-button"}
                      aria-pressed={editing} disabled={busy} onClick={() => setEditing(true)}>Edit</button>
                  </div>
                  {editing && storedRecord && (linkedEntries.size === 0 || (passage && allowSharedPassageDeletion)) &&
                    <DeleteRecordButton label={passage ? "Delete passage" : "Delete bibliography record"}
                      disabled={busy} onClick={() => deleteRecord(storedRecord)} />}
                </div>
              </div>
              {!current.id && <h1>{passage ? "New passage" : "New bibliography record"}</h1>}
              {!editing && dirty && <small className="muted">Unsaved preview</small>}
              {linkedEntries.size ? (
                <div>Used by:
                  <ul>{uses.map(({ id, heading }) => <li key={id}><Link href={`/entries/${id}`}>{heading}</Link></li>)}</ul>
                  {linkedEntries.size > uses.length && <p>Some linked entries are unavailable in this preview.</p>}
                  {passage && editing && !allowSharedPassageDeletion &&
                    <p className="muted">To delete this shared passage, unlink it from every entry listed above first.</p>}
                </div>
              ) : (passage?.id || reference?.id) ? <p>No linked entries found.</p> : null}
              {editing ? <fieldset className="rich-editor research-detail-fields" disabled={busy} key={current.id}>
              <p className="muted">Add #tags to make this record searchable. Tags are hidden in View mode.</p>
              {passage && (
                <>
                  {([["Quotation", "quotation_html"], ["Translation", "translation_html"], ["Passage citation", "citation_html"]] as const)
                    .map(([label, field]) => <Field key={field} label={label} html={passage[field]}
                      hotlinks={field === "translation_html"} pinyin={field !== "quotation_html"} ctext={field === "citation_html"}
                      onChange={(html) => setPassage((current) => current && { ...current, [field]: html })} />)}
                  <div className="entry-actions">
                    <button type="button" disabled={!stripHtmlTags(passage.quotation_html)}
                      onClick={() => {
                        if (passage.id && !confirmSharedPassageEdit()) return;
                        void save({ type: "library-passage", passage }, "Shared passage saved.");
                      }}>Save passage</button>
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
                  </div>
                </>
              )}
              </fieldset> : (
                <div className="rich-editor research-reading">
                  {reference?.citation_key && <h2>{reference.citation_key}</h2>}
                  {researchTagFields(current).map((html, index) => {
                    const citation = Boolean(passage && index === 2);
                    const visible = citation ? sanitizePastedHtml(splitEditorialNote(html).body, false, false, "view")
                      : sanitizePastedHtml(researchReadingHtml(html), false, Boolean(passage && index === 1));
                    if (!stripHtmlTags(visible)) return null;
                    return <div key={index} className={passage && index === 0 ? "research-quotation" : undefined}
                      lang={passage && index === 0 ? "zh-Hant" : undefined}
                      dangerouslySetInnerHTML={{ __html: visible }} />;
                  })}
                </div>
              )}
            </section>
          )}
        </>
      )}
      {!data && <p className="list-status muted" role="status">{message || "Loading research library..."}</p>}
    </article>
    </AppShell>
  );
}
