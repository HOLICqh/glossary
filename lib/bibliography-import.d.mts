export type BibliographyImportDecisions = {
  references?: Record<string, string>;
  updates?: Record<string, string>;
  keep?: Record<string, string>;
  editions?: Record<string, string>;
  skip?: number[];
};

export type BibliographyImportRow = {
  number: number;
  key: string;
  inferred: boolean;
  text: string;
  marked: string;
  status: "new" | "update" | "unchanged" | "review" | "skipped";
  id?: string;
  editionOf?: string;
  previous?: string;
  reason?: string;
  html?: string;
  clash?: { key: string; text: string; html: string; tags: string[]; fingerprint: string };
};

type CatalogueRecord = { id: string; citation_key: string; reference_html: string };

export function planBibliographyImport(
  source: string,
  catalogue: CatalogueRecord[],
  keyOverrides?: Record<string, string>,
  decisions?: BibliographyImportDecisions
): BibliographyImportRow[];

export function bibliographyImportChanges(plan: BibliographyImportRow[], catalogue: CatalogueRecord[], tag: string): {
  changes: (Omit<CatalogueRecord, "id"> & { id: string | null })[];
  result: { created: number; updated: number; tagged: number; markedForReview: number; tag: string };
};
