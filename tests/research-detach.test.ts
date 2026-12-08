import { expect, it, vi } from "vitest";

const { getUserRole, detachResearchPassage } = vi.hoisted(() => ({
  getUserRole: vi.fn(),
  detachResearchPassage: vi.fn()
}));
vi.mock("@/lib/auth", () => ({ getUserRole }));
vi.mock("@/lib/research-store", () => ({
  researchEnabled: () => true,
  detachResearchPassage
}));

import { POST } from "@/app/api/research/route";

it("allows only editors to detach a specific passage occurrence", async () => {
  const entryId = "a0000000-0000-4000-8000-000000000002";
  const passageId = "a0000000-0000-4000-8000-000000000003";
  const detach = (ordinal: number) => POST(new Request("http://localhost/api/research", {
    method: "POST",
    body: JSON.stringify({ type: "detach", entryId, passageId, ordinal })
  }));
  getUserRole.mockResolvedValue("public");
  expect((await detach(2)).status).toBe(403);
  getUserRole.mockResolvedValue("editor");
  expect((await detach(0)).status).toBe(400);
  expect(detachResearchPassage).not.toHaveBeenCalled();
  expect((await detach(2)).status).toBe(200);
  expect(detachResearchPassage).toHaveBeenCalledExactlyOnceWith(entryId, passageId, 2);
});
