import { notFound, redirect } from "next/navigation";
import { ResearchLibrary } from "@/components/research-library";
import { getUserRole } from "@/lib/auth";
import { researchEnabled, sharedPassageDeletionEnabled } from "@/lib/research-store";

export const dynamic = "force-dynamic";

export default async function ResearchLibraryPage({ searchParams }: {
  searchParams: Promise<{ section?: string }>;
}) {
  if (!researchEnabled()) notFound();
  if (await getUserRole() !== "editor") redirect("/login");
  const tab = (await searchParams).section === "bibliography" ? "bibliography" : "passages";
  return <ResearchLibrary key={tab} tab={tab} allowSharedPassageDeletion={sharedPassageDeletionEnabled()} />;
}
