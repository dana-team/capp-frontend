// The editor's layout: what the stage shows, whether the file tree is open,
// and the sizes the user dragged. Remembered in localStorage.
import { useCallback, useEffect, useState } from "react";

export type StageView = "preview" | "code" | "both";

export interface EditorLayout {
  /** Unset until the user picks one: then "both" on wide screens, else "preview". */
  view?: StageView;
  tree: boolean;
  /** Chat rail width in px. */
  chatWidth: number;
  /** Code's share of the stage in "both", in %. */
  split: number;
}

const KEY = "studio.editor";
export const CHAT_WIDTH = { min: 300, max: 720, initial: 400 } as const;
export const SPLIT = { min: 20, max: 80, initial: 50 } as const;
const DEFAULTS: EditorLayout = { tree: true, chatWidth: CHAT_WIDTH.initial, split: SPLIT.initial };

const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

function load(): EditorLayout {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<EditorLayout>;
    return {
      view: raw.view === "preview" || raw.view === "code" || raw.view === "both" ? raw.view : undefined,
      tree: typeof raw.tree === "boolean" ? raw.tree : DEFAULTS.tree,
      chatWidth: clamp(raw.chatWidth, CHAT_WIDTH.min, CHAT_WIDTH.max, DEFAULTS.chatWidth),
      split: clamp(raw.split, SPLIT.min, SPLIT.max, DEFAULTS.split),
    };
  } catch {
    return DEFAULTS;
  }
}

export function useEditorLayout(): [EditorLayout, (patch: Partial<EditorLayout>) => void] {
  const [layout, setLayout] = useState(load);
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(layout));
    } catch {
      /* not remembered */
    }
  }, [layout]);
  const update = useCallback((patch: Partial<EditorLayout>) => setLayout((l) => ({ ...l, ...patch })), []);
  return [layout, update];
}

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia?.(query).matches ?? true);
  useEffect(() => {
    const mq = window.matchMedia?.(query);
    if (!mq) return;
    const on = () => setMatches(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return matches;
}
