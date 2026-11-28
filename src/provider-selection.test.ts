import assert from "node:assert/strict"
import test from "node:test"
import { selectProvider } from "./provider-selection.ts"

test("maps OpenCode provider IDs to the configured subscription sources", () => {
  assert.equal(selectProvider("claude-agent")?.name, "claude")
  assert.equal(selectProvider("anthropic")?.name, "claude")
  assert.equal(selectProvider("openai")?.name, "chatgpt")
})

test("keeps unsupported providers distinct from an empty selection", () => {
  assert.deepEqual(selectProvider("google"), { name: undefined, title: "google" })
  assert.deepEqual(selectProvider("constructor"), { name: undefined, title: "constructor" })
  assert.equal(selectProvider(undefined), undefined)
})
