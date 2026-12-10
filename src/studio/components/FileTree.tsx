import { useEffect, useMemo, useState } from "react";
import { CaretRightIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/utils";

export interface TreeNode {
  name: string;
  path: string;
  /** Set for folders. */
  children?: TreeNode[];
}

/** Folders first, then files, each by name. */
export function buildTree(paths: string[]): TreeNode[] {
  const root: TreeNode[] = [];
  for (const p of paths) {
    const parts = p.split("/").filter(Boolean);
    let level = root;
    parts.forEach((name, i) => {
      const leaf = i === parts.length - 1;
      let node = level.find((n) => n.name === name && !n.children === leaf);
      if (!node) {
        node = { name, path: parts.slice(0, i + 1).join("/"), ...(leaf ? {} : { children: [] }) };
        level.push(node);
      }
      if (node.children) level = node.children;
    });
  }
  const sort = (nodes: TreeNode[]): TreeNode[] => {
    nodes.sort((a, b) => Number(!a.children) - Number(!b.children) || a.name.localeCompare(b.name));
    for (const n of nodes) if (n.children) sort(n.children);
    return nodes;
  };
  return sort(root);
}

function folders(path: string): string[] {
  const parts = path.split("/");
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
}

interface Props {
  paths: string[];
  selected?: string;
  /** Files the agent is writing now. */
  writing: Set<string>;
  onSelect(path: string): void;
}

/** The session's files as folders that open and close. A newly selected file's folders open. */
export function FileTree({ paths, selected, writing, onSelect }: Props) {
  // paths is a new array on every render; its contents decide.
  const key = paths.join("\n");
  const nodes = useMemo(() => buildTree(key ? key.split("\n") : []), [key]);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (!selected) return;
    setClosed((c) => {
      const up = folders(selected).filter((f) => c.has(f));
      if (!up.length) return c;
      const next = new Set(c);
      for (const f of up) next.delete(f);
      return next;
    });
  }, [selected]);

  const toggle = (path: string) =>
    setClosed((c) => {
      const next = new Set(c);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const render = (list: TreeNode[], depth: number) => (
    <ul className="font-mono text-xs">
      {list.map((n) => {
        const indent = { paddingLeft: `${0.5 + depth * 0.875}rem` };
        if (n.children) {
          const open = !closed.has(n.path);
          return (
            <li key={n.path}>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => toggle(n.path)}
                style={indent}
                className="flex w-full items-center gap-1 py-1 pr-2 text-left text-text-secondary outline-none transition-colors hover:bg-text/[0.05] hover:text-text focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                title={n.path}
              >
                <CaretRightIcon aria-hidden="true" className={cn("size-3 shrink-0 transition-transform", open && "rotate-90")} />
                <span className="truncate">{n.name}</span>
              </button>
              {open && render(n.children, depth + 1)}
            </li>
          );
        }
        const active = n.path === selected;
        return (
          <li key={n.path}>
            <button
              type="button"
              aria-current={active ? "true" : undefined}
              onClick={() => onSelect(n.path)}
              style={indent}
              className={cn(
                "flex w-full items-center gap-1 py-1 pr-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                active ? "bg-primary/10 font-medium text-primary shadow-[inset_2px_0_0_hsl(var(--primary))]" : "text-text-secondary hover:bg-text/[0.05] hover:text-text",
              )}
              title={n.path}
            >
              <span className="size-3 shrink-0" />
              <span className="truncate">{n.name}</span>
              {writing.has(n.path) && (
                <span className="ml-auto size-1.5 shrink-0 animate-pulse rounded-full bg-primary">
                  <span className="sr-only">being written</span>
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );

  return render(nodes, 0);
}
