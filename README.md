<p align="center"><img src="build/icon.png" width="96" alt="Sprig logo"></p>
<h1 align="center">Sprig</h1>
<p align="center"><b>Your key. Your computer. Your AI.</b></p>
<p align="center">The free, private desktop AI app for people who would rather not live inside a big company's app.<br>Bring any API key and pay only for what you use, or run a model on your own computer and pay nothing.</p>

![Sprig's home screen](docs/images/home.png)

## Why Sprig
Most AI apps are owned by the company that makes the model. You make an account, pay by the month, and your chats live on their servers. Sprig is for you if you want it the other way round.

- **Free app, pay as you go.** No subscription and no Sprig account. You pay your provider for what you use, and Sprig shows an estimate of the cost.
- **Works with the key you have.** Google Gemini, Claude, OpenAI, OpenRouter, Groq, Mistral, DeepSeek, Grok, or any service that speaks the OpenAI format. Change models whenever you like.
- **Can cost nothing at all.** Run open models on your own computer through [Ollama](https://ollama.com).
- **Private by design.** Chats, files, projects and memory are stored on your computer. There is no Sprig server and no tracking.
- **Yours to change.** The whole app and its full history are here.

## What it can do
- Chat with files, pictures and PDFs, and branch or edit any message
- Make Word, Excel, PowerPoint and PDF files, plus live pages and diagrams
- Work inside a folder you choose, asking before it changes anything
- Projects, memory, writing styles, skills and scheduled routines
- 54 connectors in the list, plus any other [MCP](https://modelcontextprotocol.io) server
- Plugins, built in or from public GitHub stores
- Its own browser window, and optional mouse and keyboard control

| Pick a brain | Connect your apps |
|---|---|
| ![Choosing a provider](docs/images/pick.png) | ![The connector list](docs/images/connectors.png) |
| **See what it makes** | **Dark, if you like** |
| ![A creation beside the chat](docs/images/creation.png) | ![Dark mode](docs/images/home-dark.png) |

## Get started
1. Download `Sprig-Setup-<version>.exe` from the Releases page. It is for 64-bit Windows.
2. Open it. The installer is not signed yet, so Windows may warn you. Choose **More info**, then **Run anyway**.
3. Type your name, pick a provider, and paste a key. Sprig shows you where to get one.

## What leaves your computer
- What you send, along with the files, memory and context the answer needs, goes to the model provider you picked. With Ollama it stays on your computer.
- Web searches, pages Sprig opens, connectors and plugin stores contact those services when you use them.
- Provider keys are kept on your computer, encrypted with the system's own key storage where it is available.

## Good to know
Sprig is young. These parts still need real-world use:
- Tests run mostly against pretend model servers. One small real model, through Ollama, has been tested end to end.
- Connector sign-ins have not been confirmed with every service. Google, Slack, Microsoft 365 and some others need an app ID you register yourself. Figma, Gamma, Square and Vercel only accept apps they have approved.
- There is no cloud sync, phone app or automatic update.

## Work on it
You need Node.js 22 or newer.

    npm install
    npm start             # build and open the app
    npm test              # unit tests
    npm run test:e2e      # drives the real window (on Linux: xvfb-run -a npm run test:e2e)
    npm run test:hands    # plugins, browser, mouse and keyboard (Linux: needs xdotool, xterm, openbox)
    npm run test:real     # a real model through Ollama, if it is running
    npm run dist:win      # makes the Windows installer in release/

| Where | What |
|---|---|
| `src/main` | storage, model adapters, the answer loop, tools, connectors, windows |
| `src/ui` | everything you see |
| `src/shared` | the lists of providers, connectors and plugins |
| `docs/DESIGN.md` | how it is put together, and the safety rules |

Pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md).

---
Sprig is an independent project. It is not made by, or connected to, any of the AI companies it works with. Product names belong to their owners.
