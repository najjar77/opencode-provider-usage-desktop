const usageProviders = {
  "claude-agent": { name: "claude", title: "Claude" },
  anthropic: { name: "claude", title: "Claude" },
  openai: { name: "chatgpt", title: "ChatGPT" },
} as const

export type UsageSelection = (typeof usageProviders)[keyof typeof usageProviders]

export function selectProvider(id: string | undefined): UsageSelection | { name: undefined; title: string } | undefined {
  if (!id) return undefined
  return Object.hasOwn(usageProviders, id) ? usageProviders[id as keyof typeof usageProviders] : { name: undefined, title: id }
}
