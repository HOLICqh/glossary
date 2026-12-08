export type ResearchPassage = {
  id: string;
  quotation_html: string;
  translation_html: string;
  citation_html: string;
};

export type AttachedPassage = ResearchPassage & { ordinal: number };
export type PassageExportOptions = {
  quotation: boolean;
  translation: boolean;
  citation: boolean;
};

export type ResearchReference = {
  id: string;
  citation_key: string;
  reference_html: string;
};

export type EntryResearch = {
  passages: AttachedPassage[];
  bibliography: ResearchReference[];
  manualReferences: string[];
};

export type ResearchLibraryData = {
  passages: ResearchPassage[];
  bibliography: ResearchReference[];
  passageLinks: { entry_id: string; passage_id: string }[];
  referenceLinks: { entry_id: string; reference_id: string }[];
  entries: { id: string; heading: string; body: string }[];
};
