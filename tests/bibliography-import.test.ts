import { expect, it } from "vitest";

import { bibliographyImportChanges, planBibliographyImport } from "@/lib/bibliography-import.mjs";

it("matches equivalent rendered italics and allows an explicit keep decision for a clash", () => {
  const record = { id: "shared", citation_key: "Example",
    reference_html: "<p><i>Example&nbsp;</i><span>title</span> (17 BCE). #chapter</p>" };
  const source = "@Example\n*Example* title (17 BCE).";
  expect(planBibliographyImport(source, [record], {}, {})[0].status).toBe("unchanged");
  const different = "@Example\n*Example title* (17 BCE).";
  const [clash] = planBibliographyImport(different, [record], {}, {});
  expect(clash.status).toBe("review");
  const plan = planBibliographyImport(different, [record], {}, { keep: { 1: clash.clash!.fingerprint } });
  expect(plan[0]).toMatchObject({ status: "unchanged", id: record.id });
  expect(bibliographyImportChanges(plan, [record], "#import2612111200").changes[0].reference_html)
    .toBe(record.reference_html + "<p>#import2612111200</p>");
});

it("adds the batch tag to unchanged references without replacing their formatting, tags, or citation keys", () => {
  const record = { id: "shared", citation_key: "Author (2000); Alias (2000)",
    reference_html: "<p><em>Shared book.</em> #chapter-one</p><p>#import2612101200</p>" };
  const tag = "#import2612111200";
  const plan = planBibliographyImport("@Alias (2000)\n*Shared book.*\n\n@Skip\nOther.", [record], {}, { skip: [2] });
  expect(plan.map(({ status }) => status)).toEqual(["unchanged", "skipped"]);
  const { changes, result } = bibliographyImportChanges(plan, [record], tag);
  expect(result).toEqual({ created: 0, updated: 0, tagged: 1, markedForReview: 0, tag });
  expect(changes).toEqual([{ ...record, reference_html: record.reference_html + "<p>" + tag + "</p>" }]);
  expect(bibliographyImportChanges(plan, changes as typeof record[], tag).changes).toEqual([]);
});

it("updates existing records by their primary key and does not duplicate an alias", () => {
  const catalogue = [{ id: "existing", citation_key: "Fung (1952); Bodde (1952)", reference_html: "<p>Old.</p>" }];
  expect(planBibliographyImport("@Fung (1952)\nUpdated.", catalogue)[0])
    .toMatchObject({ status: "update", id: "existing" });
  expect(planBibliographyImport("@Bodde (1952)\nUpdated.", catalogue)[0].status).toBe("review");
});

it("accepts title-only keys in the source or preview and matches legacy italic markers", () => {
  const reference = "*Zhuāngzǐ* 莊子. Revised edition.";
  const catalogue = [{ id: "existing", citation_key: "Zhuāngzǐ*", reference_html: "<p>Old reference.</p>" }];
  expect(planBibliographyImport("@*Zhuāngzǐ*\n" + reference, [])[0])
    .toMatchObject({ key: "Zhuāngzǐ", status: "new" });
  expect(planBibliographyImport(reference, catalogue, { 1: "Zhuāngzǐ" })[0])
    .toMatchObject({ key: "Zhuāngzǐ", status: "update", id: "existing" });
  expect(planBibliographyImport("@\n" + reference, [])[0].status).toBe("review");
});

it("recognizes editor credits and et al. when suggesting keys and expanding dashes", () => {
  const source = [
    "Liáng Qǐchāo 梁啟超 (ed.). *First*, 1922.",
    "———. Another, 1923.",
    "Hansen, Chad, and Fraser, Chris (eds.). *Collection*, 1983.",
    "———. Another, 1984.",
    "Hansen, Chad, et al. *Third*, 1985.",
    "———. Another, 1986.",
    "Fraser et al. *Fourth*, 2014.",
    "Chris Fraser (ed.). *Fifth*, 2015."
  ].join("\n\n");
  const rows = planBibliographyImport(source, []);
  expect(rows.map(({ key }) => key)).toEqual([
    "Liáng Qǐchāo (1922)", "Liáng Qǐchāo (1923)", "Hansen (1983)", "Hansen (1984)",
    "Hansen et al. (1985)", "Hansen et al. (1986)", "Fraser et al. (2014)", "Fraser (2015)"
  ]);
  expect(rows[1].text).toBe("Liáng Qǐchāo 梁啟超 (ed.). Another, 1923.");
  expect(rows[3].text).toBe("Hansen, Chad, and Fraser, Chris (eds.). Another, 1984.");
  expect(rows[5].text).toBe("Hansen, Chad, et al. Another, 1986.");
});

it("uses the original publication year before a labelled later edition", () => {
  const source = "Chén Mènglín 陳孟麟.\u00a0*Mòbiàn luójíxué*\u00a0墨辯邏輯學 (1979). Jinan: Shandong People’s Press. Expanded edition: Jinan: Qilu Press, 1983."
    + "\n\nChén Mènglín 陳孟麟.\u00a0*Mòbiàn luójíxué xīntàn*\u00a0墨辯邏輯學新探. Taipei: Wunan Publishing, 1996.";
  expect(planBibliographyImport(source, []).map(({ key }) => key)).toEqual(["Chén Mènglín (1979)", "Chén Mènglín (1996)"]);
  expect(planBibliographyImport(source, [], { 1: "Chén Mènglín (1983)" })[0].key).toBe("Chén Mènglín (1983)");
  expect(planBibliographyImport("Hansen, Chad. Title, 1979 or 1983.", [])[0].key).toBe("");
  expect(planBibliographyImport("Hansen, Chad. Title, 1979. Reprinted in 1983.", [])[0].key).toBe("Hansen (1979)");
});

it("expands repeated Chinese authors and preserves italics", () => {
  const rows = planBibliographyImport(
    "梁啟超。First, 1922.\n\n———。*Second*, 1923.\n\nLiáng Qǐchāo 梁啟超. Third, 1924.\n\n———．Fourth, 1925.", []
  );
  expect(rows[1]).toMatchObject({ key: "梁啟超 (1923)", html: "<p>梁啟超。 <em>Second</em>, 1923.</p>" });
  expect(rows[3]).toMatchObject({ key: "Liáng Qǐchāo (1925)", text: "Liáng Qǐchāo 梁啟超. Fourth, 1925." });
});

it("replans new and existing references using edited preview keys", () => {
  const catalogue = [{ id: "existing", citation_key: "梁啟超 (1922)", reference_html: "<p>Old.</p>" }];
  const source = "梁啟超。Revised, 1922.\n\nReference without year.";
  expect(planBibliographyImport(source, catalogue).map(({ status }) => status)).toEqual(["review", "new"]);
  expect(planBibliographyImport(source, catalogue, { 1: "梁啟超 (1922)", 2: "Other (1923)" })).toMatchObject([
    { id: "existing", status: "update", inferred: false },
    { key: "Other (1923)", status: "new" }
  ]);
  expect(planBibliographyImport(source, catalogue, { 1: "" })[0]).toMatchObject({ key: "", status: "new" });
});
import { formattedBibliographyPaste } from "@/lib/bibliography-clipboard";

it("expands repeated-author dashes and suggests keys from unambiguous years", () => {
  const books = "Hansen, Chad. *Language and Logic in Ancient China*. Ann Arbor: University of Michigan Press, 1983."
    + "\n\n———. ‘Chinese Language, Chinese Philosophy, and “Truth”.’ The Journal of Asian Studies 44, no. 3 (1985): 491–519.";
  const plan = planBibliographyImport(books, []);
  expect(plan).toMatchObject([
    { status: "new", key: "Hansen (1983)", inferred: true },
    { status: "new", key: "Hansen (1985)", inferred: true }
  ]);
  expect(plan[1].text).toMatch(/^Hansen, Chad\./);
  expect(planBibliographyImport(books, [{
    id: "existing", citation_key: "Hansen (1983)", reference_html: "<p>Existing entry.</p>"
  }])[0]).toMatchObject({ status: "review", inferred: true });
  expect(planBibliographyImport("———. Title, 1985.", [])[0].status).toBe("review");
});

it("carries pasted italics through to preview and formatting-only updates", () => {
  const source = formattedBibliographyPaste(
    '<p>@Graham (1978)</p><p>Graham. <span style="font-style: italic">Logic &amp; Science</span>.</p><p><i>Another title</i>.</p>'
  );
  expect(source).toBe("@Graham (1978)\nGraham. *Logic & Science*.\n\n*Another title*.");
  expect(planBibliographyImport(source!, [{
    id: "existing", citation_key: "Graham (1978)", reference_html: "<p>Graham. Logic &amp; Science.</p>"
  }])).toMatchObject([
    { status: "update", id: "existing", html: "<p>Graham. <em>Logic &amp; Science</em>.</p>" },
    { status: "new", html: "<p><em>Another title</em>.</p>" }
  ]);
});

it("previews new items and matches updates by key without changing record identity", () => {
  const existing = [{ id: "existing", citation_key: "Graham (1978)", reference_html: "<p>Old text.</p>" }];
  expect(planBibliographyImport("@Graham(1978)\nReformatted text.\n\nNew reference.", existing))
    .toMatchObject([{ status: "update", id: "existing", previous: "Old text." }, { status: "new" }]);
});

it("updates a record in place even if the old reference contains an inline hot-link", () => {
  const existing = [{ id: "existing", citation_key: "Graham (1978)", reference_html: '<p><a href="/entries/1">Old text.</a></p>' }];
  expect(planBibliographyImport("@Graham (1978)\nOld text.", existing)[0].status).toBe("unchanged");
  expect(planBibliographyImport("@Graham (1978)\nReformatted text.", existing)[0])
    .toMatchObject({ status: "update", id: "existing", html: "<p>Reformatted text.</p>" });
});
