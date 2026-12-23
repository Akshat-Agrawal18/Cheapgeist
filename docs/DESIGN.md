# Sprig: design

Sprig is an original, local-first desktop app for talking to any AI model. It aims to match
the capability and ease of today's best AI desktop apps with its own name, look, wording and code.

## Principles
1. **A five-year-old can start.** One question per screen, one big button, plain words, no jargon.
2. **Yours, on your computer.** Chats, files, memory and keys never leave the machine. The network is
   used only for: the model provider you chose, web pages you ask it to look up, connectors you add,
   and (optional) a public price list.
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
| `src/ui` | React interface, talks to main through one checked bridge |
| `src/frame` | runtime for artifacts, isolated on its own origin with no network access |

## Safety
- Renderer: sandboxed, context isolated, strict CSP, no remote content.
- Artifacts: sandboxed iframe on a separate scheme, no connect, no remote images.
- Folder tools cannot leave the chosen folder (symlinks resolved). Changes and commands ask first.
- Page reader refuses private network addresses. Pages not mentioned in the chat ask first.
- Keys are encrypted by the operating system (DPAPI on Windows) and never sent to the interface.

## Not included
Cloud sync, phone remote control, sharing links, control of the mouse and other apps, plugin marketplace,
SSH and pull request tools.
