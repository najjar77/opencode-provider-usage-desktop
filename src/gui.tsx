import { constants } from "node:fs"
import { access } from "node:fs/promises"
import { homedir } from "node:os"
import { isAbsolute, join } from "node:path"
import { Command, Ipc, MenuItem, Panel, Plugin, Slot, type PanelTab } from "@opencode/plugin/gui"
import { Schema } from "effect"
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from "solid-js"
import { fetchChatGPTUsage } from "./codex"
import { fetchClaudeRows } from "./claude"
import { selectProvider } from "./provider-selection"

const Provider = Schema.Literals(["claude", "chatgpt"])
const Row = Schema.Struct({ label: Schema.String, percent: Schema.Number, resetsAt: Schema.optional(Schema.String) })
const Result = Schema.Struct({ rows: Schema.Array(Row), error: Schema.optional(Schema.String) })
const REFRESH_MS = 60_000
const CACHE_MS = 45_000
type ProviderName = typeof Provider.Type
type Snapshot = typeof Result.Type & { updatedAt?: number; loading: boolean }
type Selection = ReturnType<typeof selectProvider>
const Usage = Ipc.define({
  id: "opencode-provider-usage-desktop.usage",
  methods: { read: { input: Provider, output: Result } },
})

async function codexPath(configured: unknown) {
  if (typeof configured === "string" && isAbsolute(configured)) return configured
  for (const path of ["/opt/homebrew/bin/codex", "/usr/local/bin/codex", join(homedir(), ".local/bin/codex")]) {
    if (await access(path, constants.X_OK).then(() => true, () => false)) return path
  }
  return "codex"
}

export default Plugin.define({
  os: ["macos"],
  main(ctx) {
    const pending = new Map<typeof Provider.Type, Promise<typeof Result.Type>>()
    const cache = new Map<ProviderName, { at: number; data: typeof Result.Type }>()
    const provider = ctx.provide(Usage, {
      read(name) {
        const running = pending.get(name)
        if (running) return running
        const cached = cache.get(name)
        if (cached && Date.now() - cached.at < CACHE_MS) return cached.data
        const request = (async (): Promise<typeof Result.Type> => {
          try {
            const rows = name === "claude" ? await fetchClaudeRows() : (await fetchChatGPTUsage(await codexPath(ctx.options.codexPath))).rows
            return rows.length ? { rows } : { rows, error: "Der Anbieter hat keine Abo-Limits zurückgegeben." }
          } catch (error) {
            const message = error instanceof Error ? error.message : ""
            if (name === "chatgpt") {
              if (message === "Codex CLI not found on PATH") return { rows: [], error: "Codex CLI nicht gefunden. Installiere sie und melde dich mit `codex login` an." }
              if (message.startsWith("Sign in to Codex")) return { rows: [], error: "Melde dich mit `codex login` bei ChatGPT an." }
              return { rows: [], error: "ChatGPT-Limits konnten nicht gelesen werden. Prüfe deine Anmeldung in der Codex CLI." }
            }
            return { rows: [], error: /^(Claude|Anthropic|Melde dich)/.test(message) ? message : "Claude-Limits konnten nicht gelesen werden." }
          }
        })().then((data) => {
          cache.set(name, { at: Date.now(), data })
          return data
        }).finally(() => pending.delete(name))
        pending.set(name, request)
        return request
      },
    })
    return () => provider.dispose()
  },
  setup(ctx) {
    const title = "Abo-Verbrauch"
    const key = `${ctx.id}:usage` as const
    const tab: PanelTab = { id: "usage", title, closable: "compact", fallback: true }
    const [snapshots, setSnapshots] = createSignal<Record<ProviderName, Snapshot>>({
      claude: { rows: [], loading: true }, chatgpt: { rows: [], loading: true },
    })
    const selection = createMemo(() => selectProvider(ctx.screen.current()?.composer?.model()?.providerID))
    const snapshot = () => {
      const name = selection()?.name
      return name ? snapshots()[name] : undefined
    }
    const lifetime = new AbortController()
    const refreshing = new Set<ProviderName>()
    const update = (name: ProviderName, next: (previous: Snapshot) => Snapshot) =>
      setSnapshots((all) => ({ ...all, [name]: next(all[name]) }))
    async function refresh(name: ProviderName) {
      if (refreshing.has(name) || lifetime.signal.aborted) return
      refreshing.add(name)
      try {
        update(name, (previous) => ({ ...previous, loading: true }))
        let result: typeof Result.Type
        try {
          const signal = AbortSignal.any([lifetime.signal, AbortSignal.timeout(45_000)])
          result = await ctx.main(Usage).read(name, { signal })
        } catch {
          result = { rows: [], error: "Abfrage fehlgeschlagen oder Zeitlimit erreicht." }
        }
        if (lifetime.signal.aborted) return
        update(name, (previous) => result.error
          ? { ...previous, error: result.error, loading: false }
          : { ...result, updatedAt: Date.now(), loading: false })
      } finally {
        refreshing.delete(name)
      }
    }
    const open = () => {
      const session = ctx.sessions.current()
      if (session) ctx.layout.open(key, session)
    }
    ctx.add(Command, () => ({ id: "open", title, keywords: "usage quota Claude ChatGPT Limits", enabled: !!ctx.sessions.current(), slash: { name: "provider-usage" }, run: open }))
    ctx.add(MenuItem, () => {
      const session = ctx.sessions.current()
      return { menu: "session.panel", id: "open", title, icon: "status", opened: !!session && ctx.layout.state(key, session) !== "closed", run: open }
    })
    ctx.add(Panel, {
      id: "usage", region: "side", width: "narrow",
      list: ({ open }) => open.includes(tab.id) ? [tab] : [],
      render: () => <UsageView selection={selection()} data={snapshot()} />,
    })
    ctx.add(Slot, { at: "window.bottom", render: () => <UsageStrip selection={selection()} data={snapshot()} open={ctx.sessions.current() ? open : undefined} /> })
    createEffect(on(() => selection()?.name, (name) => {
      if (!name) return
      void refresh(name)
      const timer = setInterval(() => void refresh(name), REFRESH_MS)
      onCleanup(() => clearInterval(timer))
    }))
    return () => lifetime.abort()
  },
})

const unsupported = "Keine Abo-Limits verfügbar"

function UsageStrip(props: { selection: Selection; data?: Snapshot; open?: () => void }) {
  const status = (value: Snapshot) => value.rows.length
    ? `${value.rows.map((row) => `${row.label} ${Math.round(row.percent)} %`).join(" · ")}${value.error ? " (veraltet)" : ""}`
    : value.error ? "nicht verfügbar" : "lädt …"
  return <div aria-label="Abo-Verbrauch" style={{ display: "flex", "flex-wrap": "wrap", gap: "4px 16px", "align-items": "center", padding: "4px 12px", "font-size": "11px", "border-top": "1px solid color-mix(in srgb, currentColor 15%, transparent)" }}>
    <Show when={props.open} fallback={<strong>Abo-Verbrauch</strong>}>
      <button type="button" on:click={() => props.open?.()} title="Verbrauch und Reset-Zeiten öffnen"><strong>Abo-Verbrauch</strong></button>
    </Show>
    <Show when={props.selection} fallback={<span>Kein Modell ausgewählt</span>}>
      {(selected) => <span title={props.data?.error}>
        <strong>{selected().title}:</strong> {props.data ? status(props.data) : unsupported}
      </span>}
    </Show>
  </div>
}

function UsageView(props: { selection: Selection; data?: Snapshot }) {
  return <div style={{ padding: "20px", height: "100%", "overflow-y": "auto", "font-size": "13px" }}>
    <h2 style={{ "font-size": "16px", "font-weight": 600, margin: "0 0 6px" }}>Abo-Verbrauch</h2>
    <p style={{ opacity: 0.75, margin: "0 0 18px" }}>Aktualisiert sich automatisch jede Minute.</p>
    <Show when={props.data} fallback={<p>{props.selection ? `${props.selection.title}: ${unsupported}` : "Kein Modell ausgewählt"}</p>}>
      {(data) => <ProviderCard title={props.selection?.title ?? ""} data={data()} />}
    </Show>
  </div>
}

function ProviderCard(props: { title: string; data: Snapshot }) {
  return <section style={{ border: "1px solid color-mix(in srgb, currentColor 20%, transparent)", "border-radius": "8px", padding: "12px", "margin-bottom": "12px" }}>
    <div style={{ display: "flex", "align-items": "center", "justify-content": "space-between", gap: "8px" }}>
      <h3 style={{ margin: 0, "font-weight": 600 }}>{props.title}</h3>
      <Show when={props.data.loading}><span>Lädt …</span></Show>
    </div>
    <div aria-live="polite">
      <Show when={props.data.error}>{(error) => <p style={{ "margin-top": "8px" }}>{error()}{props.data.rows.length ? " Letzte verfügbare Werte:" : ""}</p>}</Show>
      <For each={props.data.rows}>{(row) => {
        const percent = Math.max(0, Math.min(100, row.percent))
        const reset = row.resetsAt ? new Date(row.resetsAt) : undefined
        return <div style={{ "margin-top": "10px" }}>
          <div style={{ display: "flex", "justify-content": "space-between", gap: "8px" }}><span>{row.label}</span><strong>{Math.round(percent)} %</strong></div>
          <progress aria-label={`${props.title}: ${row.label}`} value={percent} max={100} style={{ width: "100%", "accent-color": percent >= 90 ? "#e36965" : percent >= 70 ? "#ce9d4d" : "#5c9de3" }} />
          <Show when={reset && Number.isFinite(reset.getTime())}>{() => <div style={{ opacity: 0.75 }}>Reset: {reset!.toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit", month: "short", day: "numeric" })}</div>}</Show>
        </div>
      }}</For>
      <Show when={props.data.updatedAt}>{(at) => <div style={{ opacity: 0.65, "margin-top": "8px" }}>Stand: {new Date(at()).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}</div>}</Show>
    </div>
  </section>
}
