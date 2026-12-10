import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { EntryList } from "@/components/entry-list";
import { sampleEntries } from "@/lib/sample-data";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams("q=fixture")
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  push.mockClear();
});

const entries = Array.from({ length: 510 }, (_, index) => {
  const number = String(510 - index).padStart(3, "0");
  return { ...sampleEntries[0], id: `a0000000-0000-4000-8000-${number.padStart(12, "0")}`,
    heading_rich_text: `Fixture ${number}`, sort_key: number, body_rich_text: "<p>Sample.</p>" };
});
const headings = () => screen.getAllByRole("heading", { level: 2 });
const alphabetize = () => fireEvent.click(screen.getByRole("button", { name: "Alphabetize current selection" }));

it("alphabetizes hundreds of checked entries without a navigation or an oversized URL", () => {
  render(<EntryList entries={entries} editor backHref="/?q=fixture" />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Select all search results" }));
  alphabetize();
  expect(headings()).toHaveLength(510);
  expect(headings()[0].textContent).toBe("Fixture 001");
  expect(headings().at(-1)?.textContent).toBe("Fixture 510");
  expect(screen.getByText("510 items")).toBeDefined();
  expect(push).not.toHaveBeenCalled();
});

it("restores the sorted subset when returning from an entry and can show all results again", () => {
  const results = entries.slice(0, 3);
  const list = <EntryList entries={results} editor backHref="/?q=fixture" />;
  const first = render(list);
  const rows = first.container.querySelectorAll(".entry-preview-row");
  for (const row of [rows[0], rows[2]]) {
    fireEvent.click(within(row as HTMLElement).getByRole("checkbox"));
  }
  alphabetize();
  expect(headings().map((heading) => heading.textContent)).toEqual(["Fixture 508", "Fixture 510"]);
  document.addEventListener("click", (event) => event.preventDefault(), { once: true });
  fireEvent.click(screen.getByRole("link", { name: "Fixture 508" }));
  first.unmount();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  render(list);
  expect(headings().map((heading) => heading.textContent)).toEqual(["Fixture 508", "Fixture 510"]);
  expect(screen.getByText("2 items")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Show all results" }));
  expect(headings()).toHaveLength(3);
});
