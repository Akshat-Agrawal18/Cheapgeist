<p align="center"><img src="build/icon.png" width="120" alt="Cheapgeist logo: a winking ghost with a leaf for a hat"></p>
<h1 align="center">Cheapgeist</h1>
<p align="center"><b>The AI app that haunts your computer instead of your credit card.</b></p>
<p align="center"><a href="https://github.com/Akshat-Agrawal18/Cheapgeist/releases/latest/download/Cheapgeist-Setup.exe">Download for Windows</a> · <a href="https://github.com/Akshat-Agrawal18/Cheapgeist/releases/latest/download/Cheapgeist-mac-apple-silicon.dmg">Mac</a> · <a href="https://github.com/Akshat-Agrawal18/Cheapgeist/releases/latest/download/Cheapgeist-linux.deb">Linux</a> · <a href="#start-here-five-minutes-no-degree-required">Start free</a> · <a href="CONTRIBUTING.md">Help out</a></p>

<p align="center">A free, open-source alternative to the Claude and ChatGPT desktop apps, for Windows, Mac and Linux. Use free models, your own key, or a model on your own computer. <a href="https://akshat-apps.vercel.app/cheapgeist"><b>See what it does and get it</b></a></p>

![Cheapgeist's home screen, being suspiciously calm](docs/images/home.png)

You know how this goes. You wanted to ask a robot one question about your lease, and now you have an account, a monthly plan and your most embarrassing 2 a.m. thoughts sitting on somebody else's server.

Cheapgeist is a desktop AI app for people who'd rather not have all their eggs in one company's basket. It's free, and there's no Cheapgeist account, because there's nothing to sign up to. You choose who does the thinking: free models, a company you pay only for what you use, or a model on your own machine with [Ollama](https://ollama.com) for zero. Swap whenever you like.

## Is this for you?

Yes, if you've ever cancelled a subscription and felt taller. Yes, if you have an API key lying around and nothing nice to plug it into. Also yes if you just want your chats stored on your own computer, where the only person snooping is your little brother.

If you're happy in the big companies' apps, stay there, or keep both. They're good, and I won't make it weird.

## Next to Claude and ChatGPT

| | Cheapgeist | Claude app | ChatGPT app |
|---|---|---|---|
| Price | Free app. Models can be free or paid | Free plan, then Pro at $20 a month | Free plan, then Plus at $20 a month |
| Whose AI answers | Your pick of many companies, or your own computer | Anthropic's | OpenAI's |
| Where your chats are kept | On your computer | With your Anthropic account | With your OpenAI account |
| Without internet | Yes, with Ollama | No | No |
| Can you read the code | Yes | No | No |

What they do that Cheapgeist doesn't:

- You sign in and go. There's no model to choose.
- You can talk with them out loud, back and forth. Cheapgeist reads answers aloud, but doesn't hold a spoken conversation.
- ChatGPT makes pictures from a description. Cheapgeist doesn't.
- Their phone apps work on their own. Cheapgeist on a phone needs your computer switched on.
- They install without a warning from your computer and update themselves.

Prices are in US dollars, from [claude.com/pricing](https://claude.com/pricing) and [OpenAI's help page](https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus), checked on 29 December 2026.

## Start here (five minutes, no degree required)

1. Download the installer: [Windows](https://github.com/Akshat-Agrawal18/Cheapgeist/releases/latest/download/Cheapgeist-Setup.exe) (64-bit), [Mac with Apple chip](https://github.com/Akshat-Agrawal18/Cheapgeist/releases/latest/download/Cheapgeist-mac-apple-silicon.dmg), [older Intel Mac](https://github.com/Akshat-Agrawal18/Cheapgeist/releases/latest/download/Cheapgeist-mac-intel.dmg) or [Ubuntu and Debian Linux](https://github.com/Akshat-Agrawal18/Cheapgeist/releases/latest/download/Cheapgeist-linux.deb). Mac and Linux builds are new.
2. Open it. (On a Mac, drag Cheapgeist to Applications, and if it will not open, go to **System Settings → Privacy & Security** and press **Open Anyway**.) Windows will probably gasp and say it "protected your PC". That's because I haven't paid for a signing certificate (see: name of app). Press **More info**, then **Run anyway**. Not comfortable with that? Fair. All the code is right here, so you can read it or build it yourself.
3. Press **Start free**, then **Sign in with OpenRouter**. Sign in or make a free account, say yes, and come back. Nothing to copy, no card.
4. Type your name if you like. Say hi.

Free means about 50 requests a day, and some free models save what you type and learn from it, so keep private things to yourself. Prefer nothing leaves your machine? Press **Keep everything on this computer** instead. Already pay for a key? Press **Use Claude, OpenAI, another company, or a key you have**. A Claude or ChatGPT plan is not a key.

## Another free way: an NVIDIA key (no card, no tears)

NVIDIA, the graphics card people, let you try a pile of open models for free. A key is just a long password that lets Cheapgeist talk to them for you.

1. Go to [build.nvidia.com/settings/api-keys](https://build.nvidia.com/settings/api-keys).
2. Type your email and press **Next**. Sign in, or make a free account if you're new.
3. Press the button that generates an API key. If it wants a name, call it anything. "Gerald" works.
4. Copy the key now, because you may not get to see it again. It's a long line of gibberish, usually starting with `nvapi-`.
5. In Cheapgeist, press **Use Claude, OpenAI, another company, or a key you have**, choose **NVIDIA**, paste the key and you're done.

Already past the setup screen? Open **Settings**, then **Brains**, and add NVIDIA there.

You don't need to type a web address, since Cheapgeist already knows it. But if you want to use your key in some other app, or you enjoy doing things by hand, NVIDIA speaks the same language as OpenAI. Pick **Something else** and fill in these two boxes:

| Box | What goes in it |
|---|---|
| Web address (base URL) | `https://integrate.api.nvidia.com/v1` |
| Key | the gibberish you just copied |

The small print, minus the small part: NVIDIA says this free access is for [trying things out and building prototypes](https://forums.developer.nvidia.com/t/nvidia-nim-faq/300317), and there's a speed limit that changes from model to model. If it tells you to slow down, wait a minute. And treat your key like a toothbrush. Don't share it.

## Other brains it gets along with

Groq lets you start for free. So does Google Gemini in most places, but in the UK, EU and Switzerland [Google's terms](https://ai.google.dev/gemini-api/terms) ask apps like this one to use a paid account. Claude, OpenAI, Mistral, DeepSeek and Grok want a bit of credit first, then charge for what you use. Anything else that speaks the OpenAI format goes under **Something else**.

You can switch in the middle of a conversation. Nobody's feelings get hurt.

![The first screen, with a free way to start](docs/images/pick.png)

## What it does all day

It chats, obviously. It also reads your PDFs and pictures, and makes real Word, Excel and PowerPoint files you can open afterwards. Point it at a folder and it'll work in there, asking before it touches anything (it's a polite ghost).

- Projects, memory, writing styles and skills, so you can stop explaining yourself every single time
- Routines, for the things you keep promising to do every Monday
- 54 connectors in the list, and you can add any other [MCP](https://modelcontextprotocol.io) server
- Plugins, built in or from public GitHub stores
- **Sidekick**, one chat that keeps your to-do list, works on tasks in the background and can give you a morning brief
- **Your phone**: the same app from your Android phone or any phone browser, with your computer doing the work
- Its own browser window, plus mouse and keyboard control if you dare. That last one stays off until you turn it on, and Esc stops it.

![A tiny game it made, sitting next to the chat](docs/images/creation.png)

## On your phone

1. Open **Settings**, then **Phone**, and switch on **Let my phone connect**.
2. Scan the code with your phone's camera.

That works on home Wi-Fi if you tick **Also allow this Wi-Fi**. To use it from anywhere, put [Tailscale](https://tailscale.com/download) (free) on the computer and the phone, signed in to the same account. Your computer has to be on with Cheapgeist running, because the phone is only a window into it. Adding keys, apps and folders stays on the computer.

The [Android app](android/README.md) adds notifications. Without it, the page works in the phone's browser.

It has a dark mode. Of course it has a dark mode, it's a ghost.

![Dark mode](docs/images/home-dark.png)

## So where does my stuff go?

Your chats, files, projects and memory stay on your computer. There's no Cheapgeist server reading along, and I don't track you, mostly because I'd have no idea what to do with the information. I would like to know how many of you there are, so the app asks once whether it may count you. Say yes and once a day it sends a random number and the kind of computer (Windows, Mac or Linux), nothing else. It is off unless you say yes, and you can switch it off again in **Settings**, then **Your data**, or with `DO_NOT_TRACK=1`. If you switch on the phone link, your own phone can reach that computer, and nobody else's can without the code.

What does leave: once a day the app asks GitHub for the newest version number, which you can switch off. Your message goes to the provider you picked, along with whatever files or memory the answer needs. Their privacy rules apply from there, so read them if it matters. Web searches and connectors talk to those services when you use them. With Ollama, the chatting itself never leaves the building.

Your keys sit on your computer, locked with Windows' own encryption.

## The confessional

This app is young, and I'd rather you heard it from me.

- **Start free** (the OpenRouter sign-in) has only been tried against a pretend OpenRouter. If it gives you trouble, please tell me.
- Most of the tests use pretend servers. One small real model, through Ollama, has been through the whole app from start to finish. Paid keys and the NVIDIA one still need real people to try them.
- Not every connector sign-in has been proven. Google, Slack, Microsoft 365 and a few others make you register your own app ID first, which is exactly as fun as it sounds. Figma, Gamma, Square and Vercel only let in apps they've approved, and I'm not on the list.
- The phone link is new. It has been tested with a pretend phone, so real ones may find things.
- No cloud sync, and it won't update itself. It will tell you when a new version is out, and installing it is up to you.

Found something broken? [Open an issue](../../issues) and be as dramatic as you like. Just leave your API key out of it.

## For the people who read code for fun

You need Node.js 22 or newer.

    npm install
    npm start             # build and open the app
    npm test              # unit tests
    npm run test:e2e      # drives the real window (on Linux: xvfb-run -a npm run test:e2e)
    npm run test:hands    # plugins, browser, mouse and keyboard (Linux: needs xdotool, xterm, openbox)
    npm run test:real     # a real model through Ollama, if it is running
    npm run dist:win      # makes the Windows installer in release/

| Where | What lives there |
|---|---|
| `src/main` | storage, model adapters, the answer loop, tools, connectors |
| `src/ui` | everything you can see |
| `src/shared` | the lists of providers, connectors and plugins |
| `src/phone`, `android` | the phone side of the link, and the Android app |
| `docs/DESIGN.md` | how it fits together, and the safety rules |

The full commit history is here, including the parts where it was called Sprig. Every commit says what it did, so go digging. Pull requests are very welcome, and [CONTRIBUTING.md](CONTRIBUTING.md) tells you where to start.

The code is under the [MIT License](LICENSE). Use it, change it, sell it, teach it to juggle. Just keep the copyright notice.

If Cheapgeist saved you a subscription, a star would be lovely. It costs nothing, which is rather the theme.

<sub>Cheapgeist is an independent project. None of the AI companies above made it, sponsor it or have probably heard of it. Their names belong to them.</sub>
