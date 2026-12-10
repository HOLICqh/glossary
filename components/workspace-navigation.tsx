import Link from "next/link";

const workspaces = [
  { name: "Glossary", href: "/" },
  { name: "Passages", href: "/research-library" },
  { name: "Bibliography", href: "/research-library?section=bibliography" }
] as const;

export type Workspace = typeof workspaces[number]["name"];

export function workspaceHref(workspace: Workspace) {
  return workspaces.find(({ name }) => name === workspace)!.href;
}

export function WorkspaceNavigation({ current }: { current: Workspace }) {
  return (
    <nav className="workspace-navigation" aria-label="Switch workspace">
      {workspaces.map(({ name, href }) => (
        <Link className="list-icon-link" key={name} href={href} aria-label={name} title={name}
          aria-current={current === name ? "page" : undefined}>
          {name === "Passages" ? <span aria-hidden="true">文</span> : (
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
              {name === "Bibliography"
                ? <path d="M12 6c-2.5-2-5.5-2.5-9-2v14c3.5-.5 6.5 0 9 2 2.5-2 5.5-2.5 9-2V4c-3.5-.5-6.5 0-9 2Zm0 0v14" />
                : <path d="M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1" />}
            </svg>
          )}
        </Link>
      ))}
    </nav>
  );
}
