# Helping with Cheapgeist

Thank you for looking. Small, focused changes are the easiest to say yes to.

1. Fork the repository and make a branch.
2. Run `npm install`, then `npm start` to see the app.
3. Make your change, with a test if it changes how something behaves.
4. Run `npm test` and `npm run test:e2e`.
5. Open a pull request that says what changed and why. Add a picture if it changes what people see.

## What we care about
- **Simple.** A person who has never used an AI app should know what to press. Use plain words.
- **Private.** Nothing leaves the computer unless the person asked for it. No tracking.
- **Safe.** Anything that changes files, runs programs, buys, sends or deletes asks first. Do not weaken these checks. See `docs/DESIGN.md`.
- **One change per commit**, with a message that says what it does. The history is there to be read.

## Easy places to start
- A model provider: `src/shared/providers.js`
- A connector: `src/shared/connectors.json`
- A built-in plugin: `src/shared/plugins.json`

Never put a real API key in code, tests, issues or pictures. If you find a security problem, please use **Report a vulnerability** on the Security tab, if it is there, instead of a public issue.
