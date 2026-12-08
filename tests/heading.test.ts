import { formatHeading, normalizeHeadingKey, parseHeadingInput, stripHtmlTags } from "@/lib/heading";

describe("heading helpers", () => {
  it("formats heading as a single user-facing unit", () => {
    expect(
      formatHeading({
        headword_pinyin: "Mòzǐ jiāngǔ",
        headword_characters: "墨子閒詁",
        heading_rich_text: "Mòzǐ jiāngǔ 墨子閒詁"
      })
    ).toBe("Mòzǐ jiāngǔ 墨子閒詁");
  });

  it("splits a combined heading back into pinyin and characters", () => {
    expect(parseHeadingInput("Mòzǐ jiāngǔ 墨子閒詁")).toEqual({
      headword_pinyin: "Mòzǐ jiāngǔ",
      headword_characters: "墨子閒詁"
    });
  });

  it("strips tags and decodes HTML entities in headings", () => {
    expect(stripHtmlTags("T&aacute;n&nbsp;<em>Gōngsūnlóng</em>&nbsp;《墨辯》")).toBe(
      "Tán Gōngsūnlóng 《墨辯》"
    );
  });

  it("keeps text-title brackets out of the pinyin and character fields", () => {
    expect(parseHeadingInput("Xúnzǐ《荀子》")).toEqual({
      headword_pinyin: "Xúnzǐ",
      headword_characters: "荀子"
    });
    expect(parseHeadingInput("《荀子》")).toEqual({
      headword_pinyin: "",
      headword_characters: "荀子"
    });
    expect(parseHeadingInput("Tán Gōngsūnlóng《談公孫龍——兼論〈墨辯〉三派》")).toEqual({
      headword_pinyin: "Tán Gōngsūnlóng",
      headword_characters: "談公孫龍——兼論〈墨辯〉三派"
    });
  });

  it("matches rich-text and plain title headings despite spacing around brackets", () => {
    expect(normalizeHeadingKey("<em>Xúnzǐ</em>《荀子》")).toBe(
      normalizeHeadingKey("Xúnzǐ 《 荀子 》")
    );
    expect(normalizeHeadingKey("Xúnzǐ《荀子》")).not.toBe(
      normalizeHeadingKey("Xúnzǐ 荀子")
    );
  });
});
