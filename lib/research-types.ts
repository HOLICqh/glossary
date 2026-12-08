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
