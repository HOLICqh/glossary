import { expect, it } from "vitest";
import { reviewPassageNumbers, updateCitationReview } from "@/lib/citation-review";

it("marks only labels that refer to affected passage numbers", () => {
  const text = "[1] [2, 4] [3–5] [12–15]";
  expect(reviewPassageNumbers(text, [2, 4]).ranges.map(({ start, end }) => text.slice(start, end)))
    .toEqual(["[2, 4]", "[3–5]"]);
});

it("clears edited labels and shifts untouched highlights without changing the body", () => {
  const review = { text: "First [2], then [3].", ranges: [{ start: 6, end: 9 }, { start: 16, end: 19 }] };
  expect(updateCitationReview(review, "First [10], then [3].")).toEqual({
    text: "First [10], then [3].", ranges: [{ start: 17, end: 20 }]
  });
  expect(updateCitationReview(review, "Now First [2], then [3].").ranges).toEqual(
    [{ start: 10, end: 13 }, { start: 20, end: 23 }]
  );
});
