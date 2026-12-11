import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EntryWorkspace } from "@/components/entry-workspace";
import { ResearchLibrary } from "@/components/research-library";
import { sampleEntries } from "@/lib/sample-data";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams()
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  push.mockClear();
});

it.each(["passages", "bibliography"] as const)("shows all matching %s without a Show more step", async (tab) => {
  const ids = Array.from({ length: 25 }, (_, index) => String(index + 1));
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    passages: ids.map((id) => ({ id, quotation_html: `Passage ${id}`, translation_html: "", citation_html: "" })),
    bibliography: ids.map((id) => ({ id, citation_key: `Key ${id}`, reference_html: `Reference ${id}` })),
    passageLinks: [], referenceLinks: [], entries: []
  })));
  render(<ResearchLibrary tab={tab} />);
  await screen.findByRole("button", { name: /Passage 25|Reference 25/ });
  expect(screen.getAllByRole("listitem")).toHaveLength(25);
  expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  fireEvent.change(screen.getByRole("textbox", { name: `Search ${tab}` }), {
    target: { value: tab === "passages" ? "Passage 25" : "Reference 25" }
  });
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
});

function editBody(container: HTMLElement, selector: string, text: string) {
  const field = container.querySelector(selector);
  if (!field) throw new Error("Missing editor");
  field.textContent = text;
  fireEvent.input(field);
}

it("keeps glossary search available and asks before leaving a pending autosave", () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const view = render(<EntryWorkspace entry={sampleEntries[0]} canEdit initiallyEditing headingOptions={[]} backHref="/?q=Mozi" />);
  const input = screen.getByRole("textbox", { name: "Search glossary" }) as HTMLInputElement;
  expect(input.value).toBe("Mozi");
  expect(screen.getByRole("link", { name: "Back to results" })).toBeDefined();
  editBody(view.container, ".body-editor", "Unsaved draft");
  fireEvent.change(input, { target: { value: "Gong Meng" } });
  const search = screen.getByRole("button", { name: "Search" });
  fireEvent.click(search);
  expect(push).not.toHaveBeenCalled();
  expect(screen.getByText("Unsaved draft")).toBeDefined();
  fireEvent.click(search);
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(push).toHaveBeenCalledWith("/?q=Gong+Meng");
  expect(fetch).not.toHaveBeenCalled();
});

it("confirms before discarding an inline research draft during glossary search", async () => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ passages: [], bibliography: [], manualReferences: [] })));
  render(<EntryWorkspace entry={sampleEntries[0]} canEdit initiallyEditing headingOptions={[]} showResearch />);
  fireEvent.click(await screen.findByRole("button", { name: "Link a bibliography reference" }));
  fireEvent.click(screen.getByRole("button", { name: "Create bibliography record" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Citation keys" }), { target: { value: "Unfinished key" } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  expect(confirm).toHaveBeenCalledOnce();
  expect(push).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue("Unfinished key")).toBeDefined();
});

it.each(["passages", "bibliography"] as const)("searches from a %s detail and retains its draft when canceled", async (tab) => {
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({
    passages: [{ id: "p", quotation_html: "Passage fixture", translation_html: "", citation_html: "" }],
    bibliography: [{ id: "r", citation_key: "Fixture (2001)", reference_html: "Reference fixture" }],
    passageLinks: [], referenceLinks: [], entries: []
  })));
  render(<ResearchLibrary tab={tab} />);
  fireEvent.click(await screen.findByRole("button", { name: /Passage fixture|Reference fixture/ }));
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(screen.getByRole("button", { name: "Back to list" })).toBeDefined();
  const field = screen.getByRole("group", { name: tab === "passages" ? "Translation" : "Reference text" });
  editBody(field, "[contenteditable]", "Unsaved research");
  fireEvent.change(screen.getByRole("textbox", { name: `Search ${tab}` }), { target: { value: "missing result" } });
  const search = screen.getByRole("button", { name: "Search" });
  fireEvent.click(search);
  expect(within(field).getByText("Unsaved research")).toBeDefined();
  fireEvent.click(search);
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(screen.getByText("No matching records.")).toBeDefined();
});
