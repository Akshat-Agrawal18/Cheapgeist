import * as React from 'react'; import * as jsx from 'react/jsx-runtime'; import { createRoot } from 'react-dom/client'; import * as recharts from 'recharts'; import * as lucide from 'lucide-react'; import { transform } from 'sucrase';
const mods = { react: React, 'react/jsx-runtime': jsx, recharts, 'lucide-react': lucide };
const show = (t) => { parent.postMessage({ cheapgeist: 'error', text: t }, '*'); document.getElementById('root').innerHTML = '<pre style="font:14px/1.5 system-ui;padding:24px;white-space:pre-wrap;color:#5C6661"></pre>'; document.querySelector('#root pre').textContent = t; };
class Catch extends React.Component { state = {}; static getDerivedStateFromError(e) { return { e }; } componentDidCatch(e) { parent.postMessage({ cheapgeist: 'error', text: String(e) }, '*'); } render() { return this.state.e ? React.createElement('pre', { style: { padding: 24, whiteSpace: 'pre-wrap' } }, String(this.state.e)) : this.props.children; } }
try {
  const { code } = transform(window.SRC, { transforms: ['jsx', 'typescript', 'imports'], jsxRuntime: 'classic', production: true });
  const module = { exports: {} }; const require = (n) => { if (mods[n]) return mods[n]; throw new Error(`“${n}” is not available here. Use react, recharts or lucide-react.`); };
  new Function('require', 'module', 'exports', 'React', code)(require, module, module.exports, React);
  const C = module.exports.default ?? Object.values(module.exports).find((x) => typeof x === 'function'); if (!C) throw new Error('No component was exported.');
  createRoot(document.getElementById('root')).render(React.createElement(Catch, null, React.createElement(C)));
} catch (e) { show(String(e.message || e)); }
