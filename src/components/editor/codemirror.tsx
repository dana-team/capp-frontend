/**
 * CodeMirror 6 editors, loaded only through `React.lazy` (see ./index.tsx). CodeMirror is
 * modular, so this chunk holds just what a YAML editor and a side-by-side diff need.
 */
import React, { useEffect, useRef } from 'react';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search';
import {
  HighlightStyle,
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';
import { yaml } from '@codemirror/lang-yaml';
import { MergeView } from '@codemirror/merge';
import { tags as t } from '@lezer/highlight';
import { useThemeStore } from '@/store/theme';

/** Mirrors the theme.css tokens (card, text, surface, border, primary...). */
const PALETTES = {
  dark: { bg: '#1B2221', fg: '#DDE6E3', muted: '#879693', sec: '#B4C1BD', surface: '#171D1C', border: '#26302E', seal: '#5FB8A3', ok: '#86C28F', warn: '#D4A64F', add: '#86C28F22', del: '#E0787822' },
  light: { bg: '#FFFFFF', fg: '#1E2A2B', muted: '#586968', sec: '#3F4F4E', surface: '#EEF1EF', border: '#D5DDDA', seal: '#2F7A6B', ok: '#2B7544', warn: '#8A5A12', add: '#2B754418', del: '#B3404018' },
};

const FONT = '"IBM Plex Mono", ui-monospace, monospace';

const themeCache = new Map<boolean, Extension>();
function inkTheme(dark: boolean): Extension {
  const hit = themeCache.get(dark);
  if (hit) return hit;
  const p = dark ? PALETTES.dark : PALETTES.light;
  const ext = [
    EditorView.theme(
      {
        '&': { height: '100%', backgroundColor: p.bg, color: p.fg, fontSize: '13px' },
        '&.cm-focused': { outline: 'none' },
        '.cm-scroller': { fontFamily: FONT, lineHeight: '1.55' },
        '.cm-content': { padding: '10px 0', caretColor: p.seal },
        '.cm-cursor, .cm-dropCursor': { borderLeftColor: p.seal },
        '.cm-gutters': { backgroundColor: p.bg, color: p.muted, border: 'none' },
        '.cm-activeLineGutter': { backgroundColor: p.surface, color: p.sec },
        '.cm-activeLine': { backgroundColor: p.surface },
        '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: `${p.border} !important` },
        '.cm-selectionMatch': { backgroundColor: `${p.border}99` },
        '.cm-matchingBracket': { backgroundColor: `${p.border}`, outline: 'none' },
        '.cm-foldGutter span': { color: p.muted },
        '.cm-panels': { backgroundColor: p.surface, color: p.fg, borderColor: p.border },
        '.cm-searchMatch': { backgroundColor: `${p.warn}44` },
        '.cm-textfield': { backgroundColor: p.bg, color: p.fg, border: `1px solid ${p.border}` },
        '.cm-button': { backgroundImage: 'none', backgroundColor: p.bg, color: p.fg, border: `1px solid ${p.border}` },
        '.cm-changedLine': { backgroundColor: p.add },
        '.cm-deletedChunk': { backgroundColor: p.del },
        '.cm-changedText': { background: 'none', backgroundColor: p.add },
        '.cm-merge-a .cm-changedLine': { backgroundColor: p.del },
        '.cm-merge-a .cm-changedText': { backgroundColor: p.del },
        '.cm-merge-spacer': { backgroundColor: p.surface },
      },
      { dark },
    ),
    syntaxHighlighting(
      HighlightStyle.define([
        { tag: t.comment, color: p.muted, fontStyle: 'italic' },
        { tag: [t.propertyName, t.definition(t.propertyName), t.typeName, t.tagName], color: p.seal },
        { tag: [t.string, t.special(t.string), t.content], color: p.sec },
        { tag: [t.number, t.integer, t.float], color: p.warn },
        { tag: [t.keyword, t.bool, t.null, t.atom], color: p.ok },
        { tag: [t.punctuation, t.separator, t.operator, t.meta, t.labelName, t.attributeName], color: p.muted },
      ]),
    ),
  ];
  themeCache.set(dark, ext);
  return ext;
}

const readOnly = [EditorState.readOnly.of(true), EditorView.editable.of(false)];

const viewerBase = (): Extension[] => [
  lineNumbers(),
  highlightSpecialChars(),
  EditorView.lineWrapping,
  yaml(),
];

export interface YamlEditorProps {
  value: string;
  onChange: (value: string) => void;
  height: string;
}

export const YamlEditor: React.FC<YamlEditorProps> = ({ value, onChange, height }) => {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const themeSlot = useRef(new Compartment());
  const dark = useThemeStore((s) => s.dark);

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          ...viewerBase(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          foldGutter(),
          history(),
          drawSelection(),
          indentOnInput(),
          bracketMatching(),
          search(),
          highlightSelectionMatches(),
          keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap, ...foldKeymap, indentWithTab]),
          themeSlot.current.of(inkTheme(useThemeStore.getState().dark)),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) onChangeRef.current(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = v;
    return () => {
      v.destroy();
      view.current = null;
    };
    // The view is created once; `value` and theme changes are applied below.
  }, []);

  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) {
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
    }
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({ effects: themeSlot.current.reconfigure(inkTheme(dark)) });
  }, [dark]);

  return <div ref={host} style={{ height }} />;
};

export interface YamlDiffProps {
  original: string;
  modified: string;
  height: string;
}

/** Read-only side-by-side diff; the original is on the left. */
export const YamlDiff: React.FC<YamlDiffProps> = ({ original, modified, height }) => {
  const host = useRef<HTMLDivElement>(null);
  const dark = useThemeStore((s) => s.dark);

  useEffect(() => {
    const side = (doc: string) => ({ doc, extensions: [...viewerBase(), ...readOnly, inkTheme(dark)] });
    const merge = new MergeView({
      parent: host.current!,
      a: side(original),
      b: side(modified),
      gutter: true,
      highlightChanges: true,
    });
    merge.dom.style.height = '100%';
    merge.dom.style.overflow = 'auto';
    return () => merge.destroy();
  }, [original, modified, dark]);

  return <div ref={host} style={{ height }} />;
};
