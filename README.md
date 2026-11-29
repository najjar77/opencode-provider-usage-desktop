# Provider Usage for OpenCode Desktop

A GUI-only plugin for **OpenCode Desktop on macOS**. The bar at the bottom of the window follows the provider of the model selected in the composer. It shows Claude Code or ChatGPT/Codex subscription limits, updates automatically every minute, and doesn't send model prompts. If a provider is unsupported, the bar shows a notice instead of another provider's usage.

In a session, click **Abo-Verbrauch** in the bar or run `/provider-usage` to see the usage bars and reset times. The interface is currently in German.

## Screenshots

These previews show the plugin rendered with sample data in a demo window. They do not contain live account or session data.

| Claude selected | ChatGPT selected |
| --- | --- |
| [![Claude usage bar and reset times](docs/screenshots/claude.png)](docs/screenshots/claude.png) | [![ChatGPT usage bar and reset times](docs/screenshots/chatgpt.png)](docs/screenshots/chatgpt.png) |

### Bottom usage bar

The bar stays visible at the bottom of the window and shows only the selected provider. These close-ups use the same sample data as the full previews above.

**Claude**

![Bottom bar showing Claude usage: 31% in the 5-hour window and 64% for the week](docs/screenshots/claude-bottom-bar.png)

**ChatGPT**

![Bottom bar showing ChatGPT usage: 43% in the 5-hour window and 78% for the week](docs/screenshots/chatgpt-bottom-bar.png)

## Installation

Built for OpenCode Desktop 2.4.2 using the experimental GUI plugin API. Building from source requires Git and Node.js 22.18 or newer with npm.

```sh
git clone https://github.com/najjar77/opencode-provider-usage-desktop.git
cd opencode-provider-usage-desktop
npm ci
npm run build
pwd
```

Add the absolute path printed by `pwd` to the existing `plugins` array in `~/.config/opencode/opencode.json` (or `.jsonc`). Keep any entries already present. Do not add it to `cli.json`.

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/opencode-provider-usage-desktop"]
}
```

- **Claude:** Sign in to Claude Code. macOS may ask permission to access the Claude Code entry in your Keychain. This integration uses Anthropic's unofficial subscription usage endpoint and may stop working if it changes.
- **ChatGPT:** Install [Codex CLI](https://developers.openai.com/codex/cli/) and run `codex login`. If the desktop app can't find it, use a plugin entry of the form `{"package":"/absolute/path/to/opencode-provider-usage-desktop","options":{"codexPath":"/absolute/path/to/codex"}}`.

The plugin reports the locally signed-in subscription accounts, not API-key billing. It doesn't store credentials or send telemetry. Claude's access token goes only to Anthropic; Codex handles its own authentication via its [App Server](https://developers.openai.com/codex/app-server). To uninstall, remove the plugin's entry from `opencode.json`.

## Development

Run `npm test` for the parser and provider-selection tests. `npm run build` creates the single GUI bundle loaded by OpenCode Desktop.

Inspired by the [terminal-only Provider Usage plugin](https://github.com/soufian-madi/opencode-provider-usage). This repository does not include a terminal plugin.
