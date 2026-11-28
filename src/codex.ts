import { spawn } from "node:child_process"
import { homedir } from "node:os"
import { createInterface } from "node:readline"

type Window = { usedPercent: number; windowDurationMins?: number; resetsAt?: number }
type Bucket = { limitName?: string; primary?: Window | null; secondary?: Window | null }
type Limits = { rateLimits?: Bucket; rateLimitsByLimitId?: Record<string, Bucket | null> }

export function codexRows(limits: Limits) {
  const groups = Object.entries(limits.rateLimitsByLimitId ?? {})
  if (!groups.length && limits.rateLimits) groups.push(["codex", limits.rateLimits])
  return groups.flatMap(([id, group]) => [group?.primary, group?.secondary].flatMap((window, index) => {
    if (!window || !Number.isFinite(window.usedPercent)) return []
    const minutes = window.windowDurationMins ?? 0
    const duration = minutes <= 0 ? (index === 0 ? "Primär" : "Sekundär") : minutes === 10080 ? "Woche" : minutes % 60 === 0 ? `${minutes / 60} h` : `${minutes} min`
    const reset = new Date((window.resetsAt ?? 0) * 1000)
    return [{
      label: id === "codex" ? duration : `${group?.limitName ?? id} · ${duration}`,
      percent: window.usedPercent,
      ...((window.resetsAt ?? 0) > 0 && Number.isFinite(reset.getTime()) ? { resetsAt: reset.toISOString() } : {}),
    }]
  }))
}

// Codex App Server uses newline-delimited RPC over stdio. Only read account limits; never start a turn.
export async function fetchChatGPTUsage(executable: string) {
  const child = spawn(executable, ["app-server", "--listen", "stdio://"], {
    cwd: homedir(), stdio: ["pipe", "pipe", "ignore"],
  })
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
  const ready = "usage-handshake"
  const quota = "usage-read"
  const write = (message: object) => child.stdin.write(JSON.stringify(message) + "\n")
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    const limits = await new Promise<Limits>((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error("Codex usage request timed out")), 15_000)
      child.on("error", (error: NodeJS.ErrnoException) => reject(new Error(error.code === "ENOENT" ? "Codex CLI not found on PATH" : "Could not start Codex")))
      child.stdin.on("error", () => reject(new Error("Codex input closed")))
      child.stdout.on("error", () => reject(new Error("Codex output closed")))
      child.on("close", () => reject(new Error("Codex closed without returning limits")))
      lines.on("line", (line) => {
        let message
        try { message = JSON.parse(line) } catch { return }
        if (!message || message.method || (message.id !== ready && message.id !== quota)) return
        if (message.error || !message.result) {
          const reason = String(message.error?.message ?? "")
          reject(new Error(/auth|login|sign.in|401/i.test(reason) ? "Sign in to Codex" : "Codex could not return limits"))
        } else if (message.id === ready) {
          write({ method: "initialized" })
          write({ id: quota, method: "account/rateLimits/read" })
        } else {
          resolve(message.result)
        }
      })
      write({ id: ready, method: "initialize", params: {
        clientInfo: { name: "opencode-provider-usage-desktop", title: "Provider Usage for OpenCode Desktop", version: "1.0.0" },
      } })
    })
    return { rows: codexRows(limits) }
  } finally {
    clearTimeout(timeout)
    lines.close()
    child.stdin.destroy()
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL")
  }
}
