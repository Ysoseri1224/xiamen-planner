// Controller for the live planner, run from GitHub Actions.
//   node scripts/ctl.mjs pull   -> save the live shared state to ops/state.json
//   node scripts/ctl.mjs push   -> apply ops/proposal.json, then pull
// Rule: push may only create or replace plans whose id starts with "claude-".
// Everyone else's plans, custom places and settings are left untouched.
import fs from 'node:fs';

const BASE = process.env.PLANNER_API || 'https://travel.ysoseri.us/plan/hk-xm-2026/api/';
const PASS = process.env.PASSCODE || '';
const root = new URL('..', import.meta.url);
const file = p => new URL(p, root);
const headers = { 'Content-Type': 'application/json', ...(PASS ? { 'X-Passcode': PASS } : {}) };

async function getState() {
  const r = await fetch(BASE + 'plan?id=state', { headers });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`GET state: HTTP ${r.status}`);
  return r.json();
}

async function pull() {
  const s = await getState();
  const out = s ? { version: s.version, updated_at: s.updated_at, data: s.data } : { version: 0, data: null };
  fs.mkdirSync(file('ops/'), { recursive: true });
  fs.writeFileSync(file('ops/state.json'), JSON.stringify(out, null, 1) + '\n');
  if (!s) { console.log('live state: nothing saved yet'); return; }
  console.log(`live state v${s.version} (${s.updated_at})`);
  for (const [k, p] of Object.entries(s.data.plans)) {
    const n = d => (p.days[d] || []).filter(b => b.type !== 'transit').length;
    console.log(`  ${k.padEnd(18)} ${p.name}  ·  24日 ${n(24)} 项 / 25日 ${n(25)} 项`);
  }
  console.log(`  custom places: ${(s.data.custom || []).map(c => c.name).join('、') || '无'}`);
}

const TYPES = new Set(['fixed', 'flex', 'rest', 'transit']);
const MODES = new Set(['walk', 'metro', 'taxi', 'bus', 'ferry', 'cable', 'shuttle']);
const T = s => typeof s === 'number' ? s : (([h, m]) => h * 60 + m)(String(s).split(':').map(Number));
let seq = 0;
const newId = () => 'c' + Date.now().toString(36) + (seq++).toString(36);

function validate(plans, known) {
  const errors = [];
  for (const [k, p] of Object.entries(plans)) {
    if (!k.startsWith('claude-')) errors.push(`${k}: Claude 只能写入 id 以 claude- 开头的排期`);
    if (!p.name) errors.push(`${k}: 缺少名字`);
    for (const d of ['24', '25']) {
      const rows = (p.days || {})[d];
      if (!Array.isArray(rows)) { errors.push(`${k}/${d}: 缺少这一天`); continue; }
      p.days[d] = rows.map((b, i) => {
        const o = { id: b.id || newId(), start: T(b.start), dur: Number(b.dur), type: b.type };
        if (!TYPES.has(o.type)) errors.push(`${k}/${d}#${i}: 类型 ${b.type} 不对`);
        if (!(o.start >= 420 && o.start + o.dur <= 1380) || !(o.dur > 0)) errors.push(`${k}/${d}#${i}: 时间超出 07:00–23:00`);
        if (o.type === 'transit') { if (!MODES.has(b.mode)) errors.push(`${k}/${d}#${i}: 交通方式 ${b.mode} 不对`); o.mode = b.mode; o.auto = false; if (b.from) o.from = b.from; if (b.to) o.to = b.to; }
        if (b.node) { if (!known.has(b.node)) errors.push(`${k}/${d}#${i}: 没有地点 ${b.node}`); o.node = b.node; }
        if (b.label) o.label = String(b.label);
        if (b.pin) o.pin = true;
        return o;
      });
    }
  }
  return errors;
}

async function push() {
  const prop = JSON.parse(fs.readFileSync(file('ops/proposal.json'), 'utf8'));
  const plans = prop.plans || {};
  const del = (prop.delete || []).filter(k => k.startsWith('claude-'));
  if ((prop.delete || []).length !== del.length) { console.log('只能删除 id 以 claude- 开头的排期'); process.exit(1); }
  if (!Object.keys(plans).length && !del.length) { console.log('proposal has nothing to do'); return pull(); }
  for (let attempt = 0; attempt < 2; attempt++) {
    const s = await getState();
    // Nothing saved yet: start the shared document with just Claude's plans.
    // The page fills in presets A/B/C itself whenever they are missing.
    const amap = JSON.parse(fs.readFileSync(file('data/amap.json'), 'utf8'));
    const known = new Set([
      ...JSON.parse(fs.readFileSync(file('data/nodes.json'), 'utf8')).map(n => n.id),
      ...(amap.picked || []).map(p => p.id),
      ...((s && s.data.custom) || []).map(c => c.id),
    ]);
    const incoming = JSON.parse(JSON.stringify(plans));
    const errors = validate(incoming, known);
    if (errors.length) { console.log(errors.join('\n')); process.exit(1); }
    const base = s ? s.data : { plans: {}, custom: [], extraRoutes: {} };
    const data = { ...base, plans: { ...base.plans, ...incoming } };
    for (const k of del) delete data.plans[k];
    const r = await fetch(BASE + 'plan', { method: 'PUT', headers, body: JSON.stringify({ id: 'state', name: '厦门排期', data, baseVersion: s ? s.version : 0 }) });
    if (r.status === 409) { console.log('someone saved in between; retrying on the newer version'); continue; }
    if (!r.ok) throw new Error(`PUT state: HTTP ${r.status} ${await r.text()}`);
    console.log(`wrote ${Object.keys(incoming).join(', ') || '-'}; deleted ${del.join(', ') || '-'} -> v${(await r.json()).version}`);
    return pull();
  }
  throw new Error('kept conflicting with another save; try again');
}

const cmd = process.argv[2];
if (cmd === 'pull') await pull();
else if (cmd === 'push') await push();
else { console.log('usage: ctl.mjs pull|push'); process.exit(2); }
