import { expect, it, vi } from "vitest";

const { getUserRole, getBibliographyForExport } = vi.hoisted(() => ({
  getUserRole: vi.fn(), getBibliographyForExport: vi.fn()
}));
vi.mock("@/lib/auth", () => ({ getUserRole }));
vi.mock("@/lib/research-store", () => ({ getBibliographyForExport, researchEnabled: () => true }));

import { POST } from "@/app/api/export-bibliography/route";

it("exports only explicitly selected records for editors and rejects missing records", async () => {
  const id = "a0000000-0000-4000-8000-000000000001";
  const post = (ids: string[]) => POST(new Request("http://localhost/api/export-bibliography", {
    method: "POST", body: JSON.stringify({ ids })
  }));
  getUserRole.mockResolvedValue("public");
  expect((await post([id])).status).toBe(403);
  getUserRole.mockResolvedValue("editor");
  expect((await post([])).status).toBe(400);
  expect(getBibliographyForExport).not.toHaveBeenCalled();
  getBibliographyForExport.mockResolvedValueOnce([]);
  expect((await post([id])).status).toBe(409);
  getBibliographyForExport.mockResolvedValueOnce([{ id, citation_key: "Fixture", reference_html: "<em>Selected work</em>" }]);
  const response = await post([id, id]);
  expect(response.status).toBe(200);
  expect(getBibliographyForExport).toHaveBeenLastCalledWith([id]);
  expect(response.headers.get("Content-Disposition")).toContain("bibliography-current-selection.rtf");
  expect(await response.text()).toContain("{\\i Selected work}");
});
