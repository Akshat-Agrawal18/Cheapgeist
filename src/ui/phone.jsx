import { useEffect, useState } from 'react';
import { api, useS, guard, toast, saveSettings, phone } from './state.js'; import { Btn, Toggle, Sure } from './bits.jsx';

/** On the computer: switch the link on and show the code. On the phone: unlink. */
export function PhoneSettings() {
  const s = useS((x) => x.settings); const [p, setP] = useState(null);
  const load = () => !phone && api.phone().then(setP).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, [s.phone, s.phoneWifi]);
  if (phone) return <><h1>This phone</h1><p className="lead">You are using Cheapgeist on your computer from here. Adding keys, apps and folders is done on the computer.</p>{/CheapgeistPhone/.test(navigator.userAgent) && <p><a className="btn" href="cheapgeist://forget">Unlink this phone</a></p>}</>;
  const tail = p?.addresses.some((a) => a.kind === 'tailscale');
  return <><h1>Phone</h1><p className="lead">Use Cheapgeist from your phone. Your chats and keys stay on this computer, and the phone is a window into it.</p>
    <Toggle label="Let my phone connect" hint="This computer needs to be on, with Cheapgeist running" on={s.phone} set={(v) => saveSettings({ phone: v })} />
    {s.phone && <>
      {p?.error && <p className="soft-error">{p.error}</p>}
      {p && !tail && <div className="errcard"><b>To reach this computer from anywhere, add Tailscale</b><p>It is a free private network between your own devices. Install it here and on your phone, and sign in to both with the same account. Then come back.</p><footer><Btn kind="primary" onClick={() => api.openLink('https://tailscale.com/download')}>Get Tailscale</Btn></footer></div>}
      {p?.link && <div className="pairbox"><img src={`data:image/svg+xml;utf8,${encodeURIComponent(p.qr)}`} alt="Code to scan with your phone" /><div><b>Scan this with your phone’s camera</b><small>{tail ? 'Works wherever your phone has internet.' : 'Works only on the same Wi-Fi as this computer.'} Anyone with this code can use Cheapgeist as you, so do not share it.</small><div className="acts"><Btn onClick={() => { api.copy(p.link); toast('Link copied'); }}>Copy the link</Btn></div></div></div>}
      <Toggle label="Also allow this Wi-Fi" hint="Only on a network you trust, like your own home. On shared Wi-Fi, others could listen in." on={s.phoneWifi} set={(v) => saveSettings({ phoneWifi: v })} />
      <Toggle label="Keep this computer awake" hint="So the phone can reach it. The screen can still switch off." on={s.phoneAwake} set={(v) => saveSettings({ phoneAwake: v })} />
      <div className="acts"><Sure sure="Press again. Phones will need the new code." onYes={async () => setP(await guard(api.phoneForget()))}>Unlink all phones</Sure></div>
      <p className="note">It opens in your phone’s browser. With the Cheapgeist Android app installed, it opens there instead and can notify you.</p><p className="note">If Windows asks whether to let Cheapgeist through the firewall, press Allow.</p>
    </>}</>;
}
