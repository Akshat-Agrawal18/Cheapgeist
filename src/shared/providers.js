// Everything the app knows about each provider. `steps` are written for someone who has never seen an API key.
// Free ways in come first, and everything that costs money says so.
export const PROVIDERS = [
  {
    id: 'openrouter', name: 'OpenRouter', kind: 'openai', base: 'https://openrouter.ai/api/v1', free: true, signIn: true,
    blurb: 'Sign in once, with no key to copy.', badge: 'Free models',
    keyUrl: 'https://openrouter.ai/settings/keys', site: 'OpenRouter', keyStarts: 'sk-or-', match: /^sk-or-/,
    prefer: [/^openrouter\/free$/, /:free$/, /./],
    steps: ['Sign in, or make a free account.', 'Press the button that lets Cheapgeist use it.', 'Come back here. It connects by itself.'],
    note: 'Free models allow about 50 requests a day, and one long job uses several. Some of them save what you type and learn from it, so leave out anything private.',
  },
  {
    id: 'ollama', name: 'On this computer', maker: 'Ollama', kind: 'ollama', base: 'http://127.0.0.1:11434', local: true, free: true,
    blurb: 'Private and offline. No key needed. Likes a strong computer.', badge: 'Free forever',
    keyUrl: 'https://ollama.com/download', site: 'Ollama', prefer: [/./],
    steps: ['Download Ollama and open the file.', 'Follow its installer until it finishes.', 'Come back here. Cheapgeist will notice by itself.'],
  },
  {
    id: 'nvidia', name: 'NVIDIA', kind: 'openai', base: 'https://integrate.api.nvidia.com/v1', free: true,
    blurb: 'Lots of open models to try. No card needed.', badge: 'Free to try',
    keyUrl: 'https://build.nvidia.com/settings/api-keys', site: 'NVIDIA Build', keyStarts: 'nvapi-', match: /^nvapi-/,
    prefer: [/^nvidia\/.*nemotron-3(?!.*(ultra|omni|vl)).*(super|lightning|nano)/, /^nvidia\/.*nemotron-3(?!.*(omni|vl))/, /llama-3\.3-70b-instruct$/, /instruct/, /./],
    steps: ['Type your email, press “Next”, then sign in or make a free account.', 'Press the button that generates an API key, and give it any name.', 'Copy the key straight away. You may only see it once!'],
    note: 'NVIDIA’s free access is for trying things out, and it limits how fast you can ask.',
  },
  {
    id: 'groq', name: 'Groq', kind: 'openai', base: 'https://api.groq.com/openai/v1', free: true,
    blurb: 'Very, very fast answers.', badge: 'Free to start', keyUrl: 'https://console.groq.com/keys', site: 'Groq Console',
    keyStarts: 'gsk_', match: /^gsk_/, prefer: [/gpt-oss-120b/, /llama-3\.3-70b/, /./],
    steps: ['Sign in, or make an account.', 'Press “Create API Key” and give it any name.', 'Press “Copy”.'],
  },
  {
    id: 'google', name: 'Google Gemini', kind: 'gemini', base: 'https://generativelanguage.googleapis.com/v1beta', free: true,
    blurb: 'Paid only in the UK, EU and Switzerland.', badge: 'Free elsewhere',
    keyUrl: 'https://aistudio.google.com/apikey', site: 'Google AI Studio', keyStarts: 'AIza or AQ.',
    match: /^(AIza|AQ\.)/, prefer: [/flash(?!.*(lite|image|tts|live))/, /flash/, /pro/],
    steps: ['Sign in with your Google account.', 'Press the “Create API key” button.', 'Press the copy icon next to your new key.'],
    note: 'You must be 18 or older. In the UK, EU and Switzerland, Google’s terms ask apps like this one to use a paid account.',
  },
  {
    id: 'anthropic', name: 'Claude', maker: 'Anthropic', kind: 'anthropic', base: 'https://api.anthropic.com/v1',
    blurb: 'Thoughtful writing, coding and long tasks.', badge: 'Paid', paid: true, keyUrl: 'https://platform.claude.com/keys/api-keys', site: 'Claude Console',
    keyStarts: 'sk-ant-', match: /^sk-ant-/, prefer: [/opus-5-6/, /opus/, /sonnet/],
    steps: ['Sign in, or make an account.', 'Press “Create key”. If it asks how to connect, pick “Somewhere else”.', 'Press “Copy”. You can only see the key once!'],
    note: 'This is separate from a Claude plan. You add a little credit first, then pay for what you use.',
  },
  {
    id: 'openai', name: 'OpenAI', kind: 'responses', base: 'https://api.openai.com/v1',
    blurb: 'The makers of the GPT models.', badge: 'Paid', paid: true, keyUrl: 'https://platform.openai.com/api-keys', site: 'OpenAI Platform',
    keyStarts: 'sk-', match: /^sk-(proj|svcacct|None)-/, prefer: [/^gpt-[\d.]+$/, /^gpt-[\d.]+-(?!.*(mini|nano|pro|codex|chat))/, /^gpt-/],
    steps: ['Sign in, or make an account.', 'Press “Create new secret key”.', 'Press “Copy”. You can only see the key once!'],
    note: 'This is separate from a ChatGPT plan. You add a little credit first, then pay for what you use.',
  },
  {
    id: 'mistral', name: 'Mistral', kind: 'openai', base: 'https://api.mistral.ai/v1',
    blurb: 'Models made in Europe.', badge: 'Paid', paid: true, keyUrl: 'https://console.mistral.ai/api-keys', site: 'Mistral Console', keyStarts: 'letters and numbers',
    prefer: [/mistral-large-latest/, /mistral-medium-latest/, /latest/, /./],
    steps: ['Sign in, or make an account.', 'Press “New key” and give it any name.', 'Copy the key it shows you.'],
    note: 'You add a little credit first, then pay for what you use.',
  },
  {
    id: 'deepseek', name: 'DeepSeek', kind: 'openai', base: 'https://api.deepseek.com',
    blurb: 'Strong reasoning at a low price.', badge: 'Paid', paid: true, keyUrl: 'https://platform.deepseek.com/api_keys', site: 'DeepSeek Platform', keyStarts: 'sk-',
    prefer: [/./], steps: ['Sign in, or make an account.', 'Press “Create new API key”.', 'Copy the key it shows you.'],
    note: 'You add a little credit first, then pay for what you use.',
  },
  {
    id: 'xai', name: 'Grok', maker: 'xAI', kind: 'openai', base: 'https://api.grok.com/v1',
    blurb: 'Quick and conversational.', badge: 'Paid', paid: true, keyUrl: 'https://console.x.ai', site: 'xAI Console', keyStarts: 'xai-', match: /^xai-/,
    prefer: [/^grok-[\d.-]+$/, /^grok/], steps: ['Sign in, or make an account.', 'Open “API Keys” and press “Create”.', 'Copy the key it shows you.'],
    note: 'You add a little credit first, then pay for what you use.',
  },
  {
    id: 'custom', name: 'Something else', kind: 'openai', base: '', custom: true,
    blurb: 'Any service that speaks the OpenAI format.', keyUrl: '', site: '', prefer: [/./],
    steps: ['Find the web address (base URL) your service gives you.', 'Copy your key, if it uses one.', 'Fill in both boxes here.'],
  },
];
export const providerById = (id) => PROVIDERS.find((p) => p.id === id);

/** Guess which provider a pasted key belongs to. Returns null when it is not certain. */
export function detectProvider(key) {
  const k = cleanKey(key);
  return PROVIDERS.find((p) => p.match?.test(k))?.id ?? null;
}
/** People paste keys with quotes, spaces, line breaks or a leading "Bearer". */
export const cleanKey = (s) => String(s ?? '').replace(/^[\s"'`]+|[\s"'`]+$/g, '').replace(/^\s*(export\s+)?[A-Z_]+_API_KEY\s*=\s*/, '').replace(/^[\s"'`]*Bearer\s+/i, '').replace(/["'`\s\u200b\ufeff]/g, '');

const NOT_CHAT = /embed|safety|topic-control|decision-|reward|retriev|detector|\bparse|whisper|tts|speech|transcri|moderation|guard|rerank|dall-e|image|imagen|veo|sora|realtime|audio|live|ocr|aqa|robotics|computer-use|babbage|davinci|instruct-0|search-preview|lyria|voxtral|video|deep-research/i;
export const isChatModel = (id) => !NOT_CHAT.test(id);

const ver = (id) => (id.match(/\d+(\.\d+)?/g) || []).map(Number);
const newer = (a, b) => { const x = ver(a.id), y = ver(b.id); for (let i = 0; i < 3; i++) { const d = (y[i] ?? 0) - (x[i] ?? 0); if (d && Math.max(x[i] ?? 0, y[i] ?? 0) < 1000) return d; } return (b.created ?? 0) - (a.created ?? 0); };
export function pickDefault(provider, models) {
  for (const re of provider.prefer) {
    const hit = models.filter((m) => re.test(m.id) && !/preview|exp/.test(m.id));
    const any = hit.length ? hit : models.filter((m) => re.test(m.id));
    if (any.length) return (provider.id === 'google' || provider.id === 'openai' || provider.id === 'xai' ? [...any].sort(newer) : any)[0].id;
  }
  return models[0]?.id ?? null;
}
/** A small, cheap model from the same provider for chores such as naming chats. */
export const pickSmall = (models, fallback) => models.find((m) => /haiku|flash-lite|nano|mini(?!max)|8b|small/i.test(m.id))?.id ?? fallback;

/** One plain word about a model, so nobody has to know what a model is. */
export function modelHint(id) {
  if (/haiku|flash|mini(?!max)|nano|lite|small|instant|8b|fast/i.test(id)) return 'Fastest';
  if (/opus|fable|pro\b|large|argon|reason|think|r1|\bo\d/i.test(id)) return 'Smartest';
  return 'All-rounder';
}
