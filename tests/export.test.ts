import {
  exportBibliographyToRtf,
  exportEntriesToCurrentListText,
  exportEntriesToCurrentListRtf,
  exportEntriesToRtf,
  sortEntriesForExport
} from "@/lib/export";
import { sampleEntries } from "@/lib/sample-data";

describe("export helpers", () => {
  it("exports alphabetized bibliography paragraphs with shared fonts, italics, and optional editorial material", () => {
    const references = [
      { id: "z", citation_key: "Zhu (2000)", reference_html: "<p>Zhu. <em>Second 犬</em>.</p>" },
      { id: "a", citation_key: "Ames (1998); Alternative", reference_html:
        "<p>Ames. <em>First 狗</em>.</p><p>Publisher. #review %% editorial text</p>" }
    ];
    const rtf = exportBibliographyToRtf(references);
    expect(rtf).toContain("Times New Roman");
    expect(rtf).toContain("Kaiti TC");
    expect(rtf).toContain("Ames. {\\i First {\\f1 \\u29399?}}. Publisher.\\par\nZhu. {\\i Second {\\f1 \\u29356?}}.");
    expect(rtf).not.toMatch(/#review|editorial text|Alternative/);
    expect(exportBibliographyToRtf(references, { stripTags: false })).toContain("#review %% editorial text");
  });
  it("exports selected passage fields with original numbering and formatting", () => {
    const entry = { ...sampleEntries[0], body_rich_text: "<p>Main body.</p>" };
    const passage = {
      id: "passage", ordinal: 4, quotation_html: "<p>狗</p>",
      translation_html: "<p><em>A dog 狗</em></p>", citation_html: "<p><em>Source</em>: 59</p>"
    };
    const byEntry = new Map([[entry.id, [
      passage, { ...passage, ordinal: 2, citation_html: "" }
    ]]]);
    const render = (quotation: boolean, translation: boolean, citation: boolean) =>
      exportEntriesToCurrentListRtf([entry], { research: { byEntry, include: { quotation, translation, citation } } });
    expect(render(false, false, false)).toBe(exportEntriesToCurrentListRtf([entry]));
    const citations = render(false, false, true);
    expect(citations).toContain("\\line [4] {\\i Source}: 59");
    expect(citations).not.toContain("[2]");
    expect(citations).not.toContain("A dog");
    expect(citations).not.toContain("\\u29399?");
    expect(render(true, false, false)).toContain("\\line [2] {\\f1 \\u29399?}\\line [4] {\\f1 \\u29399?}");
    expect(render(false, true, false)).toContain("\\line [2] {\\i A dog {\\f1 \\u29399?}}");
    expect(render(true, true, true)).toContain("\\line [4] {\\f1 \\u29399?}\\line {\\i A dog {\\f1 \\u29399?}}\\line {\\i Source}: 59");
    expect(citations).toContain("{\\f0\\froman Times New Roman;}");
    expect(citations).toContain("{\\f1\\fnil\\fcharset136 Kaiti TC;}");
  });

  it("removes tags and editorial notes together when requested", () => {
    const entries = [{ ...sampleEntries[0], body_rich_text: "<p>Body #draft</p><p>%% Editorial note</p>" }];
    for (const exportList of [exportEntriesToCurrentListRtf, exportEntriesToCurrentListText]) {
      expect(exportList(entries)).toContain("#draft");
      expect(exportList(entries)).toContain("%% Editorial note");
      const clean = exportList(entries, { stripTags: true });
      expect(clean).toContain("Body");
      expect(clean).not.toContain("#draft");
      expect(clean).not.toContain("Editorial note");
    }
  });

  it("optionally confines bold pinyin and regular Kai to separate heading runs", () => {
    const entry = {
      ...sampleEntries[0],
      headword_pinyin: "Mozi",
      headword_characters: "\u58a8\u5b50",
      heading_rich_text: "<i>Mozi</i> \u58a8\u5b50",
      body_rich_text: "<p>Body text.</p>"
    };
    const rtf = exportEntriesToCurrentListRtf([entry], { kaiHeadwords: true });
    expect(rtf).toContain("\\f1\\fnil\\fcharset136 Kaiti TC;");
    expect(rtf).toContain("\\f0\\froman Times New Roman;");
    expect(rtf).toContain("{\\f0\\b \\i Mozi\\i0}\\~{\\f1\\b0 \\u22696?\\u23376?}\\~{\\f0 Body text.}");
    const plain = exportEntriesToCurrentListRtf([entry]);
    expect(plain).not.toContain("Kaiti TC");
    expect(plain).toContain("{\\f0\\froman Times New Roman;}");
    expect(plain).toContain("\\deff0");
  });

  it("uses the same script-based font choices in the body and passage details", () => {
    const mixed = "<p><em>gǒu 狗</em>，then <strong>犬</strong>.</p>";
    const entry = { ...sampleEntries[0], body_rich_text: mixed };
    const rtf = exportEntriesToCurrentListRtf([entry], {
      kaiHeadwords: true,
      research: {
        byEntry: new Map([[entry.id, [{
          id: "passage", ordinal: 1, quotation_html: "", citation_html: "", translation_html: mixed
        }]]]),
        include: { quotation: false, translation: true, citation: false }
      }
    });
    const formatted = "{\\i g\\u466?u {\\f1 \\u29399?}}{\\f1 \\u-244?}then {\\b {\\f1 \\u29356?}}.";
    expect(rtf).toContain(`{\\f0 ${formatted}}`);
    expect(rtf).toContain(`\\line [1] ${formatted}`);
  });

  it("orders entries by sort key", () => {
    const ordered = sortEntriesForExport([
      sampleEntries.find((entry) => entry.headword_pinyin === "Shěn Yǒudǐng")!,
      sampleEntries.find((entry) => entry.headword_pinyin === "Mòjīng")!
    ]);

    expect(ordered.map((entry) => entry.headword_pinyin)).toEqual(["Mòjīng", "Shěn Yǒudǐng"]);
  });

  it("preserves italic formatting in RTF export", () => {
    const rtf = exportEntriesToRtf([
      {
        ...sampleEntries[0],
        body_rich_text: "<p><em>Italic text</em> with context.</p>"
      }
    ]);

    expect(rtf).toContain("{\\i Italic text} with context.");
  });

  it("exports current list as one paragraph per entry in sorted order", () => {
    const text = exportEntriesToCurrentListText([
      sampleEntries.find((entry) => entry.headword_pinyin === "Shěn Yǒudǐng")!,
      sampleEntries.find((entry) => entry.headword_pinyin === "Mòjīng")!
    ]);

    expect(text.split("\n\n")[0]).toContain("Mòjīng 墨經");
    expect(text.split("\n\n")[1]).toContain("Shěn Yǒudǐng 沈有鼎");
  });

  it("normalizes heading formatting in current list RTF export", () => {
    const rtf = exportEntriesToCurrentListRtf([
      {
        ...sampleEntries[0],
        headword_pinyin: "Mòzǐ",
        headword_characters: "",
        heading_rich_text: "<strong>Mòzǐ</strong><em>墨子</em>"
      }
    ]);

    expect(rtf).toContain("\\b M\\u242?z\\u464?");
    expect(rtf).not.toContain("\\i \\u22696?\\u23376?\\i0");
    expect(rtf).toContain("M\\u242?z\\u464?\\~\\u22696?\\u23376?");
    expect(rtf).not.toContain("\\tab");
    expect(rtf).toContain("\\~");
  });

  it("preserves intentional pinyin italics in RTF headings", () => {
    const rtf = exportEntriesToCurrentListRtf([
      {
        ...sampleEntries[0],
        headword_pinyin: "Mòzǐ jiāngǔ",
        headword_characters: "墨子閒詁",
        heading_rich_text: "<em>Mòzǐ jiāngǔ</em><strong>墨子閒詁</strong>"
      }
    ]);

    expect(rtf).toContain("\\i M\\u242?z\\u464? ji\\u257?ng\\u468?\\i0");
    expect(rtf).toContain("\\i M\\u242?z\\u464? ji\\u257?ng\\u468?\\i0\\~\\u22696?\\u23376?\\u-27246?");
    expect(rtf).toContain("\\u22696?\\u23376?\\u-27246?");
  });

  it("repairs missing pinyin-hanzi spacing from malformed stored heading fields", () => {
    const rtf = exportEntriesToCurrentListRtf([
      {
        ...sampleEntries[0],
        headword_pinyin: "Dàozàng道藏",
        headword_characters: "",
        heading_rich_text: "Dàozàng道藏"
      }
    ]);

    expect(rtf).toContain("D\\u224?oz\\u224?ng\\~\\u-28589?\\u-31281?");
  });

  it("can strip hashtags from plain-text current-list export", () => {
    const text = exportEntriesToCurrentListText(
      [
        {
          ...sampleEntries[0],
          body_rich_text: "<p>Visible text. #draft #placeholder</p>"
        }
      ],
      { stripTags: true }
    );

    expect(text).toContain("Visible text.");
    expect(text).not.toContain("#draft");
    expect(text).not.toContain("#placeholder");
  });

  it("strips hashtags from export even when they were attached directly to text", () => {
    const text = exportEntriesToCurrentListText(
      [
        {
          ...sampleEntries[0],
          body_rich_text: "<p>Visible text.#draft</p>"
        }
      ],
      { stripTags: true }
    );

    expect(text).toContain("Visible text.");
    expect(text).not.toContain("#draft");
  });

  it("can strip hashtags from RTF current-list export while preserving italics", () => {
    const rtf = exportEntriesToCurrentListRtf(
      [
        {
          ...sampleEntries[0],
          body_rich_text: "<p><em>Italic text</em> with #draft tag.</p>"
        }
      ],
      { stripTags: true }
    );

    expect(rtf).toContain("{\\i Italic text} with tag.");
    expect(rtf).not.toContain("#draft");
  });

  it("preserves the visible space after italic body text in current-list RTF export", () => {
    const rtf = exportEntriesToCurrentListRtf([
      {
        ...sampleEntries[0],
        body_rich_text: "<p><em>Mòzǐ</em> jiāngǔ</p>"
      }
    ]);

    expect(rtf).toContain("{\\i M\\u242?z\\u464?} ji\\u257?ng\\u468?");
  });
});
