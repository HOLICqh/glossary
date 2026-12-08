import { expect, it } from "vitest";

import { resolveBibliography } from "@/lib/research-bibliography";

it("matches title-only keys by locator, ignoring italics markers", () => {
  const records = [{ citationKey: " Zhuāngzǐ* ", text: "" }];
  expect(resolveBibliography(records, [], ["*Zhuāngzǐ*: 1105"])).toEqual([0]);
  expect(resolveBibliography(records, [], ["Zhuāngzǐ：1105"])).toEqual([0]);
  expect(resolveBibliography(records, [], ["Zhuāngzǐ", "XūnZhuāngzǐ: 1105", "Zhuāngzǐ: a discussion"])).toEqual([]);
  expect(resolveBibliography([...records, { citationKey: "Zhuāngzǐ", text: "" }], [], ["Zhuāngzǐ: 1105"])).toEqual([]);
});

it("matches a full Chinese author name against a surname key using the bibliography text", () => {
  const records = [{ citationKey: "Liáng (1922)", text: "Liáng Qǐchāo 梁啟超. Mòjīng jiàoshì." }];
  expect(resolveBibliography(records, [], ["Mòzǐ: 273, Liáng Qǐchāo (1922: 151)."])).toEqual([0]);
  expect(resolveBibliography(records, [], ["Liáng Shùmíng (1922: 151)."])).toEqual([]);
});

it("matches Liáng in a passage location only when the bibliography has a matching record", () => {
  const locations = ["", "Cf. Liáng (1922)."];
  expect(resolveBibliography([], [], locations)).toEqual([]);
  expect(resolveBibliography([{ citationKey: "Liáng (1922)", text: "Sample record" }], [], locations)).toEqual([0]);
});

it("combines body and passage citations with manual links, without duplicates", () => {
  const records = ["Graham (1978)", "Hú Shì (1922)", "Graham (1989)", ""]
    .map((citationKey) => ({ citationKey, text: "" }));
  expect(resolveBibliography(records, [0, 3], [
    "See Graham(1978:403).",
    "Passage location: Hú Shì (1922: 9)."
  ])).toEqual([0, 1, 3]);
});

it("leaves ambiguous keys to manual links", () => {
  const records = [{ citationKey: "Graham (1978)", text: "A" }, { citationKey: "Graham (1978)", text: "B" }];
  expect(resolveBibliography(records, [], ["Graham (1978: 403)"])).toEqual([]);
  expect(resolveBibliography(records, [1], ["Graham (1978: 403)"])).toEqual([1]);
});
