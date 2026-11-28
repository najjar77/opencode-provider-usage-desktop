import assert from "node:assert/strict"
import test from "node:test"
import { codexRows } from "./codex.ts"

test("reads Codex windows and converts their Unix timestamps", () => {
  assert.deepEqual(codexRows({ rateLimits: {
    primary: { usedPercent: 0, windowDurationMins: 300, resetsAt: 1730910000 },
    secondary: { usedPercent: 72, windowDurationMins: 10080 },
  } }), [
    { label: "5 h", percent: 0, resetsAt: new Date(1730910000000).toISOString() },
    { label: "Woche", percent: 72 },
  ])
})
