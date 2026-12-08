import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { ResearchLibrary } from "@/components/research-library";
import { getUserRole } from "@/lib/auth";
import { researchEnabled } from "@/lib/research-store";

export const dynamic = "force-dynamic";

export default async function ResearchLibraryPage() {
  if (!researchEnabled()) notFound();
  if (await getUserRole() !== "editor") redirect("/login");
  return <AppShell editor><ResearchLibrary /></AppShell>;
}
