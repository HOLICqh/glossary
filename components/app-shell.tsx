import Link from "next/link";
import type { ReactNode } from "react";
import { workspaceHref, type Workspace } from "@/components/workspace-navigation";

export function AppShell({
  children,
  editor,
  headerControls,
  workspace = "Glossary"
}: {
  children: ReactNode;
  editor: boolean;
  headerControls?: ReactNode;
  workspace?: Workspace;
}) {
  return (
    <div className="page-shell">
      <header className="topbar">
        <Link className="brand" href={workspaceHref(workspace)}>
          {workspace}
        </Link>
        <div className="topbar-controls">
          {headerControls}
          <nav className="topnav">
            {editor ? (
              <>
                <span className="muted">Editor mode</span>
                <form action="/api/logout" method="post">
                  <button type="submit">Sign out</button>
                </form>
              </>
            ) : (
              <Link href="/login">Editor sign in</Link>
            )}
          </nav>
        </div>
      </header>
      <main>{children}</main>
    </div>
  );
}
