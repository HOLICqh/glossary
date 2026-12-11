"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { SearchBar } from "@/components/search-bar";
import { DeleteRecordButton } from "@/components/delete-record-button";
import { EntryResearchPanel } from "@/components/entry-research";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { containsPlaceholderTag, renderViewBodyHtml, splitEditorialNote } from "@/lib/body";
import { citationDomRanges, updateCitationReview, type CitationReview } from "@/lib/citation-review";
import { formatHeading, headingItalicRuns, normalizeHeadingKey, renderHeadingHtml, stripHtmlTags } from "@/lib/heading";
import { normalizeSearchText } from "@/lib/pinyin";
import { scoreHeading } from "@/lib/heading-search";
import type { GlossaryEntry, HeadingOption } from "@/lib/types";
import {
  NativeRichEditor,
  type NativeRichEditorHandle
} from "@/components/native-rich-editor";

export function EntryWorkspace({
  entry,
  canEdit,
  headingOptions,
  initiallyEditing = false,
  backHref = "/",
  showResearch = false,
  previewPassageRenumbering = false,
  bodyProjection
}: {
  entry: GlossaryEntry;
  canEdit: boolean;
  headingOptions: HeadingOption[];
  initiallyEditing?: boolean;
  backHref?: string;
  showResearch?: boolean;
  previewPassageRenumbering?: boolean;
  bodyProjection?: { body: string; legacy: string };
}) {
  const headingEditorRef = useRef<NativeRichEditorHandle>(null);
  const bodyEditorRef = useRef<NativeRichEditorHandle>(null);
  const [citationReview, setCitationReview] = useState<CitationReview | null>(null);
  const linkEditorRef = useRef<(() => NativeRichEditorHandle | null) | null>(null);
  const linkPickerRef = useRef<HTMLDivElement>(null);
  const saveTimerRef = useRef<number | null>(null);
  const revisionRef = useRef(entry.updated_at);
  const conflictedRef = useRef(false);
  const leavingRef = useRef(false);
  const [researchDirty, setResearchDirty] = useState(false);
  const saveQueueRef = useRef(Promise.resolve(true));
  const [conflicted, setConflicted] = useState(false);
  const savedHeadingHtmlRef = useRef(formatHeading(entry));
  const savedBodyHtmlRef = useRef(bodyProjection?.body ?? entry.body_rich_text);
  const [isEditing, setIsEditing] = useState(initiallyEditing);
  const [savedHeadingHtml, setSavedHeadingHtml] = useState(savedHeadingHtmlRef.current);
  const [savedBodyHtml, setSavedBodyHtml] = useState(savedBodyHtmlRef.current);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState("");
  const [linkQuery, setLinkQuery] = useState("");
  const [showLinkPicker, setShowLinkPicker] = useState(false);
  const [availableHeadingOptions, setAvailableHeadingOptions] = useState(headingOptions);

  useEffect(() => {
    setAvailableHeadingOptions(headingOptions);
  }, [headingOptions]);

  const renderedBody = useMemo(() => renderViewBodyHtml(savedBodyHtml), [savedBodyHtml]);
  const linkMatches = useMemo(() => {
    const query = normalizeSearchText(linkQuery);
    const normalizedQueryHeading = normalizeHeadingKey(linkQuery);
    const ranked = availableHeadingOptions
      .filter((option) => option.id !== entry.id)
      .map((option) => ({
        ...option,
        score: scoreHeading(option.heading, query)
      }))
      .filter((option) => option.score > 0)
      .sort((left, right) => right.score - left.score)
      .slice(0, 8);

    if (
      linkQuery.trim() &&
      !availableHeadingOptions.some(
        (option) =>
          option.id !== entry.id && normalizeHeadingKey(stripHtmlTags(option.heading)) === normalizedQueryHeading
      )
    ) {
      ranked.push({
        id: `create:${linkQuery}`,
        heading: linkQuery,
        create: true,
        score: -1
      });
    }

    return ranked;
  }, [availableHeadingOptions, entry.id, linkQuery]);

  const saveDraft = useCallback(async () => {
    if (conflictedRef.current || leavingRef.current) return false;
    const headingHtml = headingEditorRef.current?.getHtml() ?? savedHeadingHtmlRef.current;
    const headingText = headingEditorRef.current?.getText() ?? savedHeadingHtmlRef.current;
    const bodyHtml = bodyEditorRef.current?.getHtml() ?? savedBodyHtmlRef.current;
    if (headingHtml === savedHeadingHtmlRef.current && bodyHtml === savedBodyHtmlRef.current) {
      setSaveState("saved");
      return true;
    }

    const { body, note } = splitEditorialNote(bodyHtml);
    const storedBody = bodyProjection ? body + bodyProjection.legacy + note : bodyHtml;
    const response = await fetch("/api/entries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: entry.id,
        revision: revisionRef.current,
        heading_html: headingHtml,
        heading_text: headingText,
        body_rich_text: storedBody
      })
    });

    if (response.status === 409) {
      const payload = (await response.json()) as { error?: string; code?: string };
      if (payload.code === "revision_conflict") {
        conflictedRef.current = true;
        setConflicted(true);
        if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      }
      setError(payload.error ?? "");
      setSaveState("error");
      return false;
    }

    if (!response.ok) {
      setError("Autosave failed.");
      setSaveState("error");
      return false;
    }

    const { entry: saved } = (await response.json()) as { entry: GlossaryEntry };
    revisionRef.current = saved.updated_at;
    setError("");
    savedHeadingHtmlRef.current = headingHtml;
    savedBodyHtmlRef.current = bodyHtml;
    setSavedHeadingHtml(headingHtml);
    setSavedBodyHtml(bodyHtml);
    setSaveState("saved");
    return true;
  }, [bodyProjection, entry.id]);

  const persist = useCallback(() => {
    const next = saveQueueRef.current.then(saveDraft).catch(() => {
      setError("Autosave failed.");
      setSaveState("error");
      return false;
    });
    saveQueueRef.current = next;
    return next;
  }, [saveDraft]);

  useEffect(() => () => {
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
  }, []);

  const schedulePersist = useCallback(() => {
    if (!isEditing || !canEdit || conflictedRef.current || leavingRef.current) {
      return;
    }
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
    }
    setSaveState("saving");
    saveTimerRef.current = window.setTimeout(() => {
      void persist();
    }, 800);
  }, [canEdit, isEditing, persist]);

  const citationReviewKey = "glossary-citation-review";
  const canHighlightCitations = typeof Highlight !== "undefined" && typeof CSS !== "undefined" && Boolean(CSS.highlights);
  useEffect(() => {
    const editor = bodyEditorRef.current?.getElement();
    if (!isEditing || !editor || !citationReview?.ranges.length || !canHighlightCitations) return;
    CSS.highlights.set(citationReviewKey, new Highlight(...citationDomRanges(editor, citationReview.ranges)));
    return () => { CSS.highlights.delete(citationReviewKey); };
  }, [isEditing, citationReview, canHighlightCitations]);

  function openLinkPicker(getEditor = () => bodyEditorRef.current) {
    const text = getEditor()?.captureSelectionText() ?? "";
    if (!text) {
      setError("Select text in the field you want to link first.");
      setSaveState("error");
      return;
    }
    linkEditorRef.current = getEditor;
    setLinkQuery(text);
    setShowLinkPicker(true);
    requestAnimationFrame(() => linkPickerRef.current?.scrollIntoView({ block: "nearest" }));
  }

  async function convertSelectionToPinyin() {
    const headingText = headingEditorRef.current?.captureSelectionText() ?? "";
    if (headingText) {
      const response = await fetch("/api/pinyin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: headingText })
      });
      if (!response.ok) {
        setError("Could not convert selection to pinyin.");
        setSaveState("error");
        return;
      }
      const payload = (await response.json()) as { text: string };
      const replaced = headingEditorRef.current?.replaceSelectionText(payload.text);
      if (replaced) {
        setError("");
        schedulePersist();
      }
      return;
    }

    const bodyText = bodyEditorRef.current?.captureSelectionText() ?? "";
    if (bodyText) {
      const response = await fetch("/api/pinyin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: bodyText })
      });
      if (!response.ok) {
        setError("Could not convert selection to pinyin.");
        setSaveState("error");
        return;
      }
      const payload = (await response.json()) as { text: string };
      const replaced = bodyEditorRef.current?.replaceSelectionText(payload.text);
      if (replaced) {
        setError("");
        schedulePersist();
      }
      return;
    }

    setError("Select Chinese text in the heading or body first.");
    setSaveState("error");
  }

  async function applyLink(target: HeadingOption) {
    let targetId = target.id;

    if (target.create) {
      const response = await fetch("/api/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          heading_html: target.heading,
          heading_text: target.heading,
          body_rich_text: "<p>#placeholder</p>"
        })
      });

      if (!response.ok) {
        setError("Could not create linked entry.");
        setSaveState("error");
        return;
      }

      const payload = (await response.json()) as { entry: { id: string } };
      targetId = payload.entry.id;
      setAvailableHeadingOptions((current) => [
        ...current,
        {
          id: targetId,
          heading: target.heading
        }
      ]);
    }

    linkEditorRef.current?.()?.insertLink(`/entries/${targetId}`, targetId);
    setShowLinkPicker(false);
    setLinkQuery("");
  }

  function confirmNavigation() {
    const heading = headingEditorRef.current;
    const body = bodyEditorRef.current;
    const dirty = researchDirty || (heading && heading.getHtml() !== savedHeadingHtmlRef.current) ||
      (body && body.getHtml() !== savedBodyHtmlRef.current);
    if (dirty && !window.confirm("Leave this entry and discard unsaved changes? An autosave already in progress may still finish.")) return false;
    leavingRef.current = true;
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    return true;
  }

  const initialQuery = new URLSearchParams(backHref.split("?")[1] ?? "").get("q") ?? "";
  return (
    <AppShell editor={canEdit} headerControls={<SearchBar initialQuery={initialQuery} beforeSearch={confirmNavigation} />}>
    <article className="panel entry-workspace">
      <div className="workspace-bar">
        <Link
          href={{ pathname: "/", search: backHref.startsWith("/?") ? backHref.slice(1) : "" }}
          scroll={false}
          className="list-icon-link"
          aria-label="Back to results"
          title="Back to results"
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
            if (!confirmNavigation()) event.preventDefault();
          }}
        >
          <ArrowLeft size={17} aria-hidden="true" />
        </Link>
        <div className="workspace-controls">
          {canEdit ? (
            <div className="mode-toggle" role="group" aria-label="Entry mode">
              <button
                type="button"
                className={!isEditing ? "toggle-button active" : "toggle-button"}
                onClick={async () => {
                  if (isEditing) {
                    if (researchDirty && !window.confirm("Switch to view mode and discard unsaved research changes?")) return;
                    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
                    if (!(await persist())) return;
                    if (headingEditorRef.current?.getHtml() !== savedHeadingHtmlRef.current ||
                        bodyEditorRef.current?.getHtml() !== savedBodyHtmlRef.current) return;
                  }
                  setIsEditing(false);
                }}
              >
                View
              </button>
              <button
                type="button"
                className={isEditing ? "toggle-button active" : "toggle-button"}
                onClick={() => setIsEditing(true)}
              >
                Edit
              </button>
            </div>
          ) : null}
          <span className="muted">
            {saveState === "saving" ? "Saving..." : saveState === "saved" ? "Saved" : error || ""}
          </span>
          {canEdit && isEditing && (
            <DeleteRecordButton label="Delete entry" onClick={async () => {
              if (!window.confirm("Delete this entry?")) return;
              const response = await fetch(`/api/entries/${entry.id}`, { method: "DELETE" });
              if (response.ok) window.location.href = "/";
              else setError("Could not delete entry.");
            }} />
          )}
        </div>
      </div>

      {conflicted ? (
        <p role="alert">
          This entry changed since you opened it, or it was deleted. Autosave has stopped and your draft is still below.
          {" "}<a href={`/entries/${entry.id}?edit=1`} target="_blank" rel="noopener noreferrer">Open the latest saved entry in a new tab</a>
          {" "}to compare and copy over the changes you want to keep.
        </p>
      ) : null}

      {isEditing && canEdit ? (
        <>
          <NativeRichEditor
            ref={headingEditorRef}
            className="heading-editor editor-surface"
            initialHtml={savedHeadingHtmlRef.current}
            placeholder="Heading"
            singleLine
            onDirty={schedulePersist}
          />
          <div className="editor-tools">
            <button
              type="button"
              onMouseDown={(event) => {
                event.preventDefault();
                void convertSelectionToPinyin();
              }}
            >
              Pinyin selection
            </button>
            <button
              type="button"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => openLinkPicker()}
            >
              Hotlink selection
            </button>
            <span className="muted">Hashtags stay searchable. Add %% after tags to start an editorial note.</span>
          </div>
          <NativeRichEditor
            ref={bodyEditorRef}
            className="body-editor editor-surface"
            initialHtml={savedBodyHtmlRef.current}
            placeholder="Body"
            onDirty={() => {
              const text = bodyEditorRef.current?.getElement()?.textContent ?? "";
              setCitationReview((current) => current?.ranges.length ? { ...updateCitationReview(current, text) } : current);
              schedulePersist();
            }}
          />
          {Boolean(citationReview?.ranges.length) && (
            <p className="muted" role="status">
              {canHighlightCitations ? "Grey labels may need updating. Edit a label to clear its highlight." :
                "Some passage labels may need updating. This browser cannot highlight them."}
            </p>
          )}
          {showLinkPicker ? (
            <div className="link-picker" ref={linkPickerRef}>
              <div className="link-picker-header">
                <strong>Link selection</strong>
                <button type="button" onClick={() => setShowLinkPicker(false)}>
                  Close
                </button>
              </div>
              <ul>
                {linkMatches.map((option) => (
                  <li key={option.id}>
                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => void applyLink(option)}
                    >
                      {option.create
                        ? `Create new "${stripHtmlTags(option.heading)}"`
                        : headingItalicRuns(option.heading).map(({ text, italic }, index) =>
                            italic ? <i key={index}>{text}</i> : text
                          )}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {showResearch && <EntryResearchPanel entryId={entry.id} body={savedBodyHtml}
            onDraftChange={setResearchDirty}
            previewPassageRenumbering={previewPassageRenumbering}
            readDraftBodyText={() => bodyEditorRef.current?.getElement()?.textContent ?? ""}
            onCitationReview={(review) => {
              const text = bodyEditorRef.current?.getElement()?.textContent ?? "";
              setCitationReview((current) => {
                const next = updateCitationReview(review, text);
                if (!current) return next;
                const existing = updateCitationReview(current, text).ranges;
                return { text, ranges: [...existing, ...next.ranges.filter(({ start, end }) =>
                  !existing.some((range) => range.start === start && range.end === end))] };
              });
            }} />}
        </>
      ) : (
        <>
          <h1 dangerouslySetInnerHTML={{ __html: renderHeadingHtml(savedHeadingHtml) }} />
          <div className="entry-body" dangerouslySetInnerHTML={{ __html: renderedBody }} />
          {showResearch && <EntryResearchPanel entryId={entry.id} body={savedBodyHtml} readOnly />}
        </>
      )}
    </article>
    </AppShell>
  );
}
