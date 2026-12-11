import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BibliographyImport } from "@/components/entry-research";
import { planBibliographyImport } from "@/lib/bibliography-import.mjs";
import { bibliographyPasteHtml } from "@/lib/bibliography-clipboard";

const source = "Graham, Angus. *New edition*. 1978.\n\nHansen, Chad. *A title*. 1983.\n\nAnonymous edition.";
const catalogue = [{ id: "original", citation_key: "Graham (1978)",
  reference_html: "<p>Graham. Old edition. #review</p><p>#import2612111200</p><p>%% #private</p>" }];

function enterSource() {
  const editor = screen.getByRole("textbox", { name: "Paste bibliography to import" });
  editor.innerHTML = "<p>Graham, Angus. <em>New edition</em>. 1978.</p><p>Hansen, Chad. <em>A title</em>. 1983.</p><p>Anonymous edition.</p>";
  fireEvent.input(editor);
}

it("keeps separate references and italics in formatted clipboard content", () => {
  const paste = '<div><p>First <span style="font-style: italic; font-family: Arial">Title</span></p><p>Second</p></div>';
  expect(bibliographyPasteHtml(paste)).toBe("<p>First <em>Title</em></p><p>Second</p>");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("requires explicit approval of the exact stored version and supports key changes and skipping", () => {
  const [clash, fresh, missing] = planBibliographyImport(source, catalogue, {}, {});
  expect([clash.status, fresh.status, missing.status]).toEqual(["review", "new", "review"]);
  expect(clash.clash?.text).toContain("Old edition");
  expect(clash.clash?.tags).toEqual(["#review", "#import2612111200"]);
  const approve = { updates: { 1: clash.clash!.fingerprint }, skip: [3] };
  expect(planBibliographyImport(source, catalogue, {}, approve)[0]).toMatchObject({ status: "update", id: "original" });
  expect(planBibliographyImport(source, [{ ...catalogue[0], reference_html: "<p>Newer existing text.</p>" }], {}, approve)[0].status).toBe("review");
  expect(planBibliographyImport(source, catalogue, { 1: "Graham (1978b)" }, {
    references: { 1: "Graham. *Corrected edition*." }, skip: [3]
  }).map(({ status, html }) => [status, html])).toEqual([
    ["new", "<p>Graham. <em>Corrected edition</em>.</p>"],
    ["new", "<p>Hansen, Chad. <em>A title</em>. 1983.</p>"],
    ["skipped", "<p>Anonymous edition.</p>"]
  ]);
});

it("collapses suggested keys, reopens a row and submits only after explicit clash decisions", async () => {
  const onImported = vi.fn();
  const request = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (body.token) return Response.json({ created: 1, updated: 1 });
    return Response.json({ token: "preview", plan: planBibliographyImport(body.source, catalogue, body.keyOverrides, body.decisions) });
  });
  vi.stubGlobal("fetch", request);
  render(<BibliographyImport onCancel={vi.fn()} onImported={onImported} />);
  enterSource();
  fireEvent.click(screen.getByRole("button", { name: "Scan references" }));
  fireEvent.click(await screen.findByRole("button", { name: "Accept all suggested keys" }));
  expect(screen.getByText("Tags: #review #import2612111200")).toBeDefined();
  expect(screen.getByRole("textbox", { name: "Incoming reference 1" }).querySelector("em")?.textContent).toBe("New edition");
  expect(screen.queryByRole("textbox", { name: "Citation key for reference 2" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Hansen (1983)" }));
  expect(screen.getByRole("textbox", { name: "Citation key for reference 2" })).toBeDefined();
  expect(screen.queryByRole("button", { name: "Change key" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Replace existing reference text" }));
  await screen.findByText("Update approved");
  fireEvent.click(screen.getAllByRole("button", { name: "Skip" }).at(-1)!);
  await screen.findByRole("button", { name: "Restore" });
  fireEvent.click(screen.getByRole("button", { name: "Import accepted records" }));
  await waitFor(() => expect(onImported).toHaveBeenCalledWith("1 new, 1 updated."));
});

it("cancels a pending batch without applying it", () => {
  const onCancel = vi.fn();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  render(<BibliographyImport onCancel={onCancel} onImported={vi.fn()} />);
  enterSource();
  fireEvent.click(screen.getByRole("button", { name: "Cancel import" }));
  expect(onCancel).toHaveBeenCalledOnce();
  expect(request).not.toHaveBeenCalled();
});

it("keeps a clashing row open and collapses successful checks for both editions and missing keys", async () => {
  const request = vi.fn(async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    expect(body.token).toBeUndefined();
    return Response.json({ token: "preview", plan: planBibliographyImport(body.source, catalogue, body.keyOverrides, body.decisions) });
  });
  vi.stubGlobal("fetch", request);
  render(<BibliographyImport onCancel={vi.fn()} onImported={vi.fn()} />);
  enterSource();
  fireEvent.click(screen.getByRole("button", { name: "Scan references" }));
  fireEvent.click(await screen.findByRole("button", { name: "Check reference 1" }));
  expect(await screen.findByText("Checked: This key belongs to an existing record.")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Keep both editions" }));
  const provisional = await screen.findByRole("button", { name: "Graham (1978)%" });
  expect(screen.getByText("· Marked for review")).toBeDefined();
  fireEvent.click(provisional);
  fireEvent.change(screen.getByRole("textbox", { name: "Citation key for reference 1" }), { target: { value: "Graham (1978b)" } });
  expect(screen.getByText("Edits not checked")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Check reference 1" }));
  const edition = await screen.findByRole("button", { name: "Graham (1978b)" });
  expect(screen.queryByRole("textbox", { name: "Citation key for reference 1" })).toBeNull();
  fireEvent.click(edition);
  expect(screen.getByRole("button", { name: "Undo Keep both editions" })).toBeDefined();
  expect(screen.getByText("Enter a citation key.")).toBeDefined();
  fireEvent.change(screen.getByRole("textbox", { name: "Citation key for reference 3" }), { target: { value: "Anonymous edition" } });
  fireEvent.click(screen.getByRole("button", { name: "Check reference 3" }));
  await screen.findByRole("button", { name: "Anonymous edition" });
  expect(screen.queryByRole("textbox", { name: "Citation key for reference 3" })).toBeNull();
  expect(request).toHaveBeenCalledTimes(5);
});

it("generates a distinct provisional key when the first choice is already taken", () => {
  const [clash] = planBibliographyImport(source, catalogue, {}, {});
  const records = [...catalogue, { id: "provisional", citation_key: "Other; Graham (1978)%", reference_html: "<p>Other edition.</p>" }];
  const [edition] = planBibliographyImport(source, records, {}, { editions: { 1: clash.clash!.fingerprint } });
  expect(edition).toMatchObject({ status: "new", key: "Graham (1978) [2]%", editionOf: "original" });
});
