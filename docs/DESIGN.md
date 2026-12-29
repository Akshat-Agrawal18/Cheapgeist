# Cheapgeist: design

Cheapgeist is an original, local-first desktop app for talking to any AI model. It aims to match
the capability and ease of today's best AI desktop apps with its own name, look, wording and code.

## Principles
1. **A five-year-old can start.** One question per screen, one big button, plain words, no jargon.
2. **Yours, on your computer.** Chats, files, memory and keys never leave the machine. The network is
   used only for: the model provider you chose, web pages you ask it to look up, connectors you add,
   and (both can be switched off) a public price list and the newest version number from GitHub.
3. **Calm.** Palette rules: Warm Paper 60, Soft Mist 30, Deep Sage 10. Amber appears only where money
   or value is shown (prices, "Free to start"). Never pure white on pure black. Lots of space.

## Shape
| Part | Job |
|---|---|
| `src/shared` | provider catalogue and setup steps, used by both sides |
| `src/main/adapters.js` | one streaming interface over five wire formats |
| `src/main/engine.js` | the turn loop: context, tools, approvals, compaction, titles |
| `src/main/tools.js` | built-in tools (files, web, artifacts, documents, memory, commands) |
| `src/main/store.js` | JSON files on disk, atomic writes, encrypted keys |
| `src/main/mcp.js` | connectors (local command or web address) |
| `src/main/sidekick.js` | the task list, background jobs, morning brief and check-ins |
| `src/main/remote.js` | the phone link: serves the same interface to the person's own phone |
| `src/phone`, `android` | the phone's half of the bridge, and the Android app around it |
| `src/ui` | React interface, talks to main through one checked bridge |
| `src/frame` | runtime for artifacts, isolated on its own origin with no network access |

## Safety
- Renderer: sandboxed, context isolated, strict CSP, no remote content.
- Artifacts: sandboxed iframe on a separate scheme, no connect, no remote images.
- Folder tools cannot leave the chosen folder (symlinks resolved). Changes and commands ask first.
- Page reader refuses private network addresses. It opens without asking only what the person typed, search results and pages already opened; links written inside a page or file ask first.
- Once a chat has read pages, files or app data, saving or forgetting a memory asks first.
- The new version check reads only a version number and never downloads or installs.
- Keys are encrypted by the operating system (DPAPI on Windows) and never sent to the interface.
- Cheapgeist's browser is a separate window with its own cookies. It asks for each new site, and again before buttons that buy, send or delete. It never fills passwords, codes or card numbers, and page text is marked as untrusted.
- Mouse and keyboard control is off until turned on, asks in every chat, shows a banner, and stops on Esc. It refuses terminals, password managers and Cheapgeist's own windows.
- Briefs, check-ins and helpers can only read: anything that would ask is refused. Instructions the model writes for itself are never treated as the person's own words, so links in them ask first.
- The phone link is off until switched on. It answers only this computer, Tailscale and (if ticked) home Wi-Fi, needs a 256-bit key, refuses other host names, and offers only an allowed list of actions: nothing that runs a program, adds a key or app, raises permissions or wipes data. Creations are sandboxed there too. Plain http carries it, which Tailscale encrypts; home Wi-Fi does not, and the setting says so.
- Plugins add skills and connectors only. Automatic scripts and helper agents inside a plugin are left out and named. A connector that runs a program still needs a yes.

## Hands and plugins
- `src/main/browser.js` the browser window and its tools
- `src/main/screen.js`, `src/main/hands.ps1` mouse, keyboard and screen (PowerShell on Windows, xdotool on Linux)
- `src/main/plugins.js`, `src/shared/plugins.json` plugin stores on GitHub and the shelf that comes with Cheapgeist

## Not included
Cloud sync, using the phone without the computer, sharing links, SSH and pull request tools, automatic updates (the installer is unsigned, so the app only says when a new version is out).
