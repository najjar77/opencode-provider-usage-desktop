import { execFile } from "node:child_process"
import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { promisify } from "node:util"

type Limit = { label: string; percent: number; resetsAt?: string }
type Window = { utilization?: number; resets_at?: string } | null
type Usage = {
  limits?: { kind?: string; percent?: number; resets_at?: string; scope?: { model?: { display_name?: string }; surface?: string } }[]
  five_hour?: Window
  seven_day?: Window
  seven_day_sonnet?: Window
  seven_day_opus?: Window
}

const keychainUnavailable = "Claude-Code-Anmeldung nicht verfügbar. Melde dich in Claude Code an und erlaube bei Bedarf den Schlüsselbundzugriff."
let keychainRetryAt = 0

export function claudeRows(data: Usage): Limit[] {
  function row(label: string, percent?: number, resetsAt?: string): Limit[] {
    if (!Number.isFinite(percent)) return []
    return [{ label, percent: percent!, ...(typeof resetsAt === "string" && { resetsAt }) }]
  }
  if (Array.isArray(data.limits) && data.limits.length) {
    return data.limits.flatMap((limit) => row(
      limit.kind === "session" ? "5 Stunden" : limit.kind === "weekly_all" ? "Woche" :
        `Woche · ${limit.scope?.model?.display_name ?? limit.scope?.surface ?? limit.kind ?? "Modell"}`,
      limit.percent, limit.resets_at,
    ))
  }
  return [
    ...row("5 Stunden", data.five_hour?.utilization, data.five_hour?.resets_at),
    ...row("Woche", data.seven_day?.utilization, data.seven_day?.resets_at),
    ...row("Woche · Sonnet", data.seven_day_sonnet?.utilization, data.seven_day_sonnet?.resets_at),
    ...row("Woche · Opus", data.seven_day_opus?.utilization, data.seven_day_opus?.resets_at),
  ]
}

async function readSession() {
  let raw: string
  try {
    raw = await readFile(join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), ".credentials.json"), "utf8")
  } catch {
    if (Date.now() < keychainRetryAt) throw new Error(keychainUnavailable)
    try {
      const { stdout } = await promisify(execFile)("/usr/bin/security", ["find-generic-password", "-s", "Claude Code-credentials", "-a", process.env.USER ?? "", "-w"], { timeout: 25_000 })
      raw = stdout
    } catch {
      keychainRetryAt = Date.now() + 30 * 60_000
      throw new Error(keychainUnavailable)
    }
  }
  let login
  try { login = JSON.parse(raw)?.claudeAiOauth } catch { /* Don't expose credential contents in errors. */ }
  if (typeof login?.accessToken !== "string" || !login.accessToken) throw new Error("Melde dich in Claude Code mit deinem Abo an.")
  if (typeof login.expiresAt === "number" && login.expiresAt <= Date.now()) {
    throw new Error("Claude-Sitzung abgelaufen. Öffne Claude Code, um die Anmeldung zu erneuern.")
  }
  return login.accessToken as string
}

export async function fetchClaudeRows() {
  const token = await readSession()
  const response = await fetch("https://api.anthropic.com/api/oauth/usage", {
    headers: { Authorization: `Bearer ${token}`, "anthropic-beta": "oauth-2025-04-20" },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  }).catch(() => { throw new Error("Anthropic konnte nicht erreicht werden.") })
  if (response.status === 401 || response.status === 403) throw new Error("Claude-Anmeldung nicht akzeptiert. Öffne Claude Code und prüfe die Anmeldung.")
  if (!response.ok) throw new Error(`Anthropic meldet HTTP ${response.status}.`)
  return claudeRows(await response.json())
}
