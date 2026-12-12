// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EntryResearchPanel, Field } from "@/components/entry-research";
import type { EntryResearch } from "@/lib/research-types";

const passage = (ordinal: number) => ({
  id: `passage-${ordinal}`, ordinal, quotation_html: `Quotation ${ordinal}`,
  translation_html: "Translation", citation_html: `Locator ${ordinal}`
});
const reference = { id: "book", citation_key: "Author (2000)", reference_html: "A shared book." };
const extra = { ...passage(4), quotation_html: "New candidate" };

function setup(passages: EntryResearch["passages"] = [], manualReferences: string[] = []) {
  const data: EntryResearch = { passages, manualReferences, bibliography: [reference] };
  const actions: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, options?: RequestInit) => {
    if (!options?.body) return Response.json(url.includes("catalogue") ? [extra] : data);
    const action = JSON.parse(String(options.body));
    actions.push(action);
    if (action.type === "detach") data.passages = data.passages.filter(({ ordinal }) => ordinal !== action.ordinal);
    if (action.type === "renumber-passages") data.passages = data.passages.map((item, index) => ({ ...item, ordinal: index + 1 }));
    if (action.type === "attach") data.passages = [...data.passages, {
      ...extra, ordinal: action.ordinal ?? Math.max(0, ...data.passages.map(({ ordinal }) => ordinal)) + 1
    }].sort((a, b) => a.ordinal - b.ordinal);
    if (action.type === "reference-unlink") data.manualReferences = [];
    if (action.type === "reference-link") data.manualReferences = [reference.id];
    return Response.json({ ok: true });
  }));
  return actions;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function selectResearchText() {
  const editable = document.querySelector<HTMLElement>("[contenteditable=true]");
  const range = document.createRange();
  if (!editable?.firstChild?.firstChild) throw new Error("Editor text not found");
  editable.focus();
  range.selectNodeContents(editable.firstChild.firstChild);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
}

it("displays a compact ctext link in a public passage citation", async () => {
  const href = "https://ctext.org/mozi#n123";
  setup([{ ...passage(1), citation_html: `Mozi ${href} #private` }]);
  render(<EntryResearchPanel entryId="example" body="" readOnly />);
  const link = await screen.findByRole("link", { name: "ctext" });
  expect(link.getAttribute("href")).toBe(href);
  expect(screen.getByLabelText("Passage citations").textContent).not.toContain("#private");
});

it("keeps citation URLs visible and prevents ordinary clicks from navigating in the editor", () => {
  const href = "https://ctext.org/mozi";
  render(<Field label="Passage citation" html={href} ctext onChange={vi.fn()} />);
  const link = screen.getByRole("link", { name: href });
  expect(link.getAttribute("href")).toBe(href);
  expect(fireEvent.click(link)).toBe(false);
});

it("converts a selection in bibliography text without offering hotlinks", async () => {
  const fetch = vi.fn(async () => Response.json({ text: "Mòzǐ" }));
  vi.stubGlobal("fetch", fetch);
  const update = vi.fn();
  render(<Field label="Reference text" html="<p>墨子</p>" onChange={update} />);
  expect(screen.queryByRole("button", { name: "Hotlink selection" })).toBeNull();
  selectResearchText();
  fireEvent.click(screen.getByRole("button", { name: "Pinyin selection" }));
  await waitFor(() => expect(update).toHaveBeenCalledWith("<p>Mòzǐ</p>"));
  expect(fetch).toHaveBeenCalledWith("/api/pinyin", expect.objectContaining({ method: "POST" }));
});

it("links selected translation text while preserving italics and restores the link when reopened", async () => {
  const id = "a0000000-0000-4000-8000-000000000001";
  vi.stubGlobal("fetch", vi.fn(async () => Response.json([{ id, heading: "<em>Mòzǐ</em> 墨子" }])));
  const update = vi.fn();
  const form = render(<Field label="Translation" html="<p><em>Mozi</em></p>" hotlinks onChange={update} />);
  selectResearchText();
  fireEvent.click(screen.getByRole("button", { name: "Hotlink selection" }));
  fireEvent.click(await screen.findByRole("button", { name: "Mòzǐ 墨子" }));
  const anchor = screen.getByRole("link", { name: "Mozi" });
  expect(anchor.getAttribute("href")).toBe(`/entries/${id}`);
  expect(anchor.closest("em") ?? anchor.querySelector("em")).not.toBeNull();
  const stored = update.mock.lastCall?.[0] as string;
  form.unmount();
  render(<Field label="Translation" html={stored} hotlinks onChange={update} />);
  expect(screen.getByRole("link", { name: "Mozi" }).getAttribute("href")).toBe(`/entries/${id}`);
});

it("loads both research controls on a new entry and hides position when there are no gaps", async () => {
  setup();
  render(<EntryResearchPanel entryId="entry" body="" previewPassageRenumbering />);
  expect(await screen.findByRole("button", { name: "Link a bibliography reference" })).toBeDefined();
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Link passage" })));
  expect(screen.queryByLabelText("Passage position")).toBeNull();
  expect(screen.queryByRole("button", { name: "Renumber passages" })).toBeNull();
});

it("unlinks without renumbering, then separately closes the gap and flags only affected labels", async () => {
  const actions = setup([passage(1), passage(2), passage(3)]);
  const onCitationReview = vi.fn();
  const text = "[1] [2] [3] [12–14]";
  render(<EntryResearchPanel entryId="entry" body={text} previewPassageRenumbering onCitationReview={onCitationReview} />);
  const unlink = await screen.findByRole("button", { name: "Unlink passage [2] from this entry" });
  expect(screen.getByLabelText("Passage citations").compareDocumentPosition(screen.getByRole("button", { name: "Link passage" }))
    & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(unlink);
  const renumber = await screen.findByRole("button", { name: "Renumber passages" });
  expect(renumber.compareDocumentPosition(screen.getByRole("button", { name: /Quotation 1/ }))
    & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(actions[0]).toMatchObject({ type: "detach", ordinal: 2 });
  expect(onCitationReview).toHaveBeenNthCalledWith(1, { text, ranges: [{ start: 4, end: 7 }] });
  fireEvent.click(renumber);
  await waitFor(() => expect(screen.queryByRole("button", { name: "Renumber passages" })).toBeNull());
  expect(actions[1]).toMatchObject({ type: "renumber-passages", expected: [{ id: "passage-1", ordinal: 1 }, { id: "passage-3", ordinal: 3 }] });
  expect(onCitationReview).toHaveBeenNthCalledWith(2, { text, ranges: [{ start: 8, end: 11 }] });
});

it.each([["gap", 2], ["append", undefined]] as const)("can select %s when linking an existing passage", async (position, ordinal) => {
  const actions = setup([passage(1), passage(3)]);
  render(<EntryResearchPanel entryId="entry" body="[2]" previewPassageRenumbering />);
  fireEvent.click(await screen.findByRole("button", { name: "Link passage" }));
  const picker = screen.getByRole("group", { name: "Link passage" });
  fireEvent.change(within(picker).getByLabelText("Passage position"), { target: { value: position } });
  if (position === "gap") expect((within(picker).getByLabelText("Missing passage number") as HTMLInputElement).value).toBe("2");
  fireEvent.change(within(picker).getByLabelText("Search shared passages"), { target: { value: "New candidate" } });
  fireEvent.click(await within(picker).findByRole("button", { name: "Link passage: New candidate" }));
  await waitFor(() => expect(actions[0]).toMatchObject({ type: "attach", ...(ordinal ? { ordinal } : {}) }));
  expect(actions[0].ordinal).toBe(ordinal);
  expect(await screen.findByRole("button", { name: "Unlink passage [" + (ordinal ?? 4) + "] from this entry" })).toBeDefined();
});

it("requires confirmation for shared passage edits and keeps the form open on cancel", async () => {
  const actions = setup([passage(1)]);
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(<EntryResearchPanel entryId="entry" body="" previewPassageRenumbering />);
  fireEvent.click(await screen.findByRole("button", { name: /Quotation 1/ }));
  const quotation = screen.getByRole("group", { name: "Quotation" });
  expect(within(quotation).queryByRole("button", { name: "Pinyin selection" })).toBeNull();
  expect(within(screen.getByRole("group", { name: "Translation" }))
    .getByRole("button", { name: "Pinyin selection" })).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Save passage" }));
  expect(actions).toEqual([]);
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Every glossary entry linked"));
  fireEvent.click(screen.getByRole("button", { name: "Save passage" }));
  await waitFor(() => expect(screen.queryByRole("group", { name: "Shared passage record" })).toBeNull());
  expect(actions[0]).toMatchObject({ passage: { id: "passage-1" } });
});

it("creates a new passage in a chosen gap without a shared-edit confirmation", async () => {
  const actions = setup([passage(1), passage(3)]);
  const confirm = vi.spyOn(window, "confirm");
  render(<EntryResearchPanel entryId="entry" body="[2]" previewPassageRenumbering />);
  const openPassages = await screen.findByRole("button", { name: "Link passage" });
  await act(async () => fireEvent.click(openPassages));
  fireEvent.change(screen.getByLabelText("Passage position"), { target: { value: "gap" } });
  fireEvent.click(screen.getByRole("button", { name: "Create passage" }));
  const form = screen.getByRole("group", { name: "Shared passage record" });
  const quotation = within(form).getByRole("group", { name: "Quotation" }).querySelector("[contenteditable]");
  if (!quotation) throw new Error("Quotation editor not found");
  quotation.textContent = "A new quotation";
  fireEvent.input(quotation);
  fireEvent.click(within(form).getByRole("button", { name: "Save passage" }));
  await waitFor(() => expect(screen.queryByRole("group", { name: "Shared passage record" })).toBeNull());
  expect(confirm).not.toHaveBeenCalled();
  expect(actions[0]).toMatchObject({ type: "passage", ordinal: 2, passage: { id: "", quotation_html: "A new quotation" } });
});

it("shows research records without editing controls in view mode", async () => {
  const id = "a0000000-0000-4000-8000-000000000001";
  setup([{ ...passage(2), translation_html: `<p><a href="/entries/${id}" data-entry-id="${id}">Mozi</a></p>` }], [reference.id]);
  render(<EntryResearchPanel entryId="entry" body="" readOnly previewPassageRenumbering />);
  expect(await screen.findByText(reference.reference_html)).toBeDefined();
  expect(screen.getByText("Quotation 2")).toBeDefined();
  expect(screen.getByRole("link", { name: "Mozi" }).getAttribute("href")).toBe(`/entries/${id}`);
  expect(within(screen.getByRole("region", { name: "Research records" })).queryAllByRole("button")).toEqual([]);
});

it("can unlink and relink a manual bibliography item, but offers no unlink for automatic citations", async () => {
  const actions = setup([], [reference.id]);
  const view = render(<EntryResearchPanel entryId="entry" body="" />);
  fireEvent.click(await screen.findByRole("button", { name: /Unlink bibliography reference/ }));
  await waitFor(() => expect(screen.queryByText(reference.reference_html)).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "Link a bibliography reference" }));
  fireEvent.change(screen.getByLabelText("Search bibliography"), { target: { value: "Author" } });
  fireEvent.click(await screen.findByRole("button", { name: /Link bibliography reference: Author/ }));
  expect(await screen.findByText(reference.reference_html)).toBeDefined();
  expect(actions.map(({ type }) => type)).toEqual(["reference-unlink", "reference-link"]);
  view.unmount();
  setup();
  render(<EntryResearchPanel entryId="entry" body="Author (2000)" />);
  expect(await screen.findByText(reference.reference_html)).toBeDefined();
  expect(screen.queryByRole("button", { name: /Unlink bibliography reference/ })).toBeNull();
});
