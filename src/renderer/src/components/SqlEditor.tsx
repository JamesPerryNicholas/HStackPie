import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { sql as sqlLang, SQLite, MySQL, PostgreSQL } from '@codemirror/lang-sql'
import { EditorState } from '@codemirror/state'
import { EditorView, keymap, lineNumbers, highlightActiveLine, placeholder } from '@codemirror/view'
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  selectAll
} from '@codemirror/commands'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'

// 与界面主题一致的语法配色：关键字用主色，其余低饱和
const editorHighlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier], color: '#a89dff' },
  { tag: [t.function(t.variableName), t.standard(t.name)], color: '#7cc4f5' },
  { tag: [t.string, t.special(t.string)], color: '#e9c08a' },
  { tag: [t.number, t.bool, t.null, t.atom], color: '#6fd6b8' },
  { tag: [t.typeName, t.className], color: '#e98bc6' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: '#5f5f6a', fontStyle: 'italic' },
  { tag: [t.operator, t.punctuation, t.separator, t.bracket], color: '#8a8a95' },
  { tag: [t.variableName, t.propertyName, t.name], color: '#ededf0' },
  { tag: t.special(t.name), color: '#eab155' }
])
import type { DbType } from '../../../shared/types'

const DIALECTS = { mysql: MySQL, postgres: PostgreSQL, sqlite: SQLite }

export interface SqlEditorHandle {
  getSelection: () => string
  getValue: () => string
  replaceSelection: (text: string) => void
  focus: () => void
}

interface Props {
  value: string
  dbType: DbType
  fontSize: number
  onChange: (v: string) => void
  onRun: (sqlOverride?: string) => void
  onFormat: () => void
}

export const SqlEditor = forwardRef<SqlEditorHandle, Props>(function SqlEditor(
  { value, dbType, fontSize, onChange, onRun, onFormat },
  ref
) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const cb = useRef({ onChange, onRun, onFormat })
  cb.current = { onChange, onRun, onFormat }

  const currentSelection = (): string => {
    const v = view.current
    if (!v) return ''
    const sel = v.state.selection.main
    return sel.empty ? '' : v.state.sliceDoc(sel.from, sel.to)
  }

  useImperativeHandle(ref, () => ({
    getSelection: currentSelection,
    getValue: () => view.current?.state.doc.toString() ?? '',
    replaceSelection: (text: string) => {
      const v = view.current
      if (!v) return
      const sel = v.state.selection.main
      v.dispatch({ changes: { from: sel.from, to: sel.to, insert: text } })
    },
    focus: () => view.current?.focus()
  }))

  useEffect(() => {
    if (!host.current) return
    const lang = sqlLang({ dialect: DIALECTS[dbType] })

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLine(),
        history(),
        placeholder('输入 SQL，或按 Ctrl+Enter 运行…'),
        keymap.of([
          {
            key: 'Mod-Enter',
            run: () => {
              runCurrent()
              return true
            }
          },
          {
            key: 'Shift-Mod-f',
            run: () => {
              cb.current.onFormat()
              return true
            }
          },
          {
            key: 'Mod-a',
            run: selectAll
          },
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab
        ]),
        lang,
        syntaxHighlighting(editorHighlight),
        EditorView.lineWrapping,
        EditorView.updateListener.of((u) => {
          if (u.docChanged) cb.current.onChange(u.state.doc.toString())
        }),
        EditorView.theme({
          '&': { height: '100%', backgroundColor: 'var(--bg-base)', color: 'var(--fg)' },
          '.cm-tooltip': {
            background: 'var(--bg-overlay)',
            border: '1px solid var(--line)',
            borderRadius: 'var(--r)',
            boxShadow: 'var(--shadow-2)'
          },
          '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
            background: 'var(--accent-dim)',
            color: 'var(--fg)'
          },
          '.cm-matchingBracket': { background: 'var(--accent-dim)', outline: 'none' },
          '.cm-content': { caretColor: 'var(--accent-hi)' },
          '.cm-scroller': { overflow: 'auto' }
        }, { dark: true })
      ]
    })

    const v = new EditorView({ state, parent: host.current })
    view.current = v

    function runCurrent(): void {
      const vv = v
      const sel = vv.state.selection.main
      const selected = sel.empty ? '' : vv.state.sliceDoc(sel.from, sel.to)
      cb.current.onRun(selected || undefined)
    }

    return () => {
      v.destroy()
      view.current = null
    }
    // 方言或字号变化时重建以应用主题/方言
  }, [dbType, fontSize])

  // 外部数值同步（AI 填入、历史点击等）
  useEffect(() => {
    const v = view.current
    if (!v) return
    const current = v.state.doc.toString()
    if (current !== value) {
      v.dispatch({ changes: { from: 0, to: current.length, insert: value } })
    }
  }, [value])

  return <div className="sql-editor" ref={host} />
})
