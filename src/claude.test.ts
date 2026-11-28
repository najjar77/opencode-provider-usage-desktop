import assert from "node:assert/strict"
import test from "node:test"
import { claudeRows } from "./claude.ts"

test("parses Claude subscription windows, including 0% usage", () => {
  const resetsAt = "2026-11-28T18:30:00Z"
  assert.deepEqual(claudeRows({ five_hour: { utilization: 0, resets_at: resetsAt }, seven_day: { utilization: 72 } }), [
    { label: "5 Stunden", percent: 0, resetsAt }, { label: "Woche", percent: 72 },
  ])
})

test("parses model-specific windows and ignores missing percentages", () => {
  assert.deepEqual(claudeRows({ limits: [
    { kind: "weekly_model", percent: 36, scope: { model: { display_name: "Sonnet" } } },
    { kind: "session" },
  ] }), [{ label: "Woche · Sonnet", percent: 36 }])
})
