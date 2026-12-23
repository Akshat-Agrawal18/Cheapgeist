# Sprig

A calm desktop home for every AI model. Chats, files, projects, memory and connectors stay on your computer. Only the messages you send go to the model you picked.

Sprig is an original app. It is not made by, or connected to, any of the AI companies it works with.

## Use it
Run `Sprig-Setup-<version>.exe`, type your name, pick a provider and follow the three steps (or press "I already have a key").

## Work on it
You need Node.js 22 or newer.

    npm install
    npm start             # build and open the app
    npm test              # unit tests against pretend model servers
    npm run test:e2e      # drives the real window (on Linux: xvfb-run -a npm run test:e2e)
    npm run test:hands    # plugins, Sprig's browser, mouse and keyboard (Linux needs xdotool, xterm, openbox)
    npm run test:real     # a real model through Ollama, if it is running
    npm run dist:win      # makes the Windows installer in release/

## Where things are
- `src/main` storage, model adapters, the answer loop, tools, connectors, windows
- `src/ui` everything you see
- `src/shared/providers.js` the list of model providers
- `src/shared/connectors.json` the connector directory
- `src/shared/plugins.json` the plugins that come with Sprig
- `docs/DESIGN.md` design notes

## Connectors
Sprig speaks MCP, both programs on this computer and services on the web. Web sign-in uses OAuth with PKCE and a callback at `http://localhost:41737/callback`. `npx` connectors and `.mcpb` extensions run even without Node.js installed.
