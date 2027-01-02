/* 기준 초과 처리: 넘치거나 모자란 양을 실제 단위로 보이고, 규모를 줄인 안을 최대 3번 계산하며, 해결되지 않으면 다음 단계(사업수지)로 넘기지 않는다 */
import { calc, num } from './engine.js';

export const MAX_TRY = 3;
const SIZE = ['bcr', 'far', 'height'];
const nf = (x, d) => x.toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d });
/* 초과량은 올림해서 0.00으로 보이지 않게 한다 */
const up2 = (x) => Math.ceil(x * 100 - 1e-6) / 100;

/** 기준과의 차이. over: 한도를 넘은 양, short: 모자란 양. 없으면 null */
export function gap(c, site) {
  const x = c.plan; if (!x || x.v === null) return null;
  if (c.max) {
    const k = c.unit === '%' ? site / 100 : 1, unit = c.unit === '%' ? '㎡' : c.unit, of = { bcr: '건축면적', far: '용적률 산정 연면적', height: '높이' }[c.id];
    const [lo, v, hi] = ['lo', 'v', 'hi'].map((b) => (x[b] - c.max) * k);
    if (!(hi > 1e-6)) return null;
    const sure = lo > 1e-6 || x.src === '입력', q = (n) => `${nf(up2(n), 2)}${unit}`;
    return { kind: 'over', sure, v, hi, unit, text: x.src === '입력' ? `${of} ${q(v)} 초과` : sure ? `${of} ${q(lo)}~${q(hi)} 초과 (추정)` : `${of} 최대 ${q(hi)} 초과 가능 (추정)` };
  }
  if (c.min && ['ng', 'hold'].includes(c.st) && c.min - x.v > 1e-6) { const v = c.min - x.v; return { kind: 'short', sure: c.st === 'ng', v, hi: v, unit: c.unit, text: `${nf(c.unit === '대' ? Math.ceil(v) : up2(v), c.unit === '대' ? 0 : 2)}${c.unit} 부족` }; }
  return null;
}

/** 다음 단계로 넘어갈 수 있는지. 부적합은 확인으로 넘길 수 없고, 미확인은 사용자가 그 항목들을 확인했을 때만 넘어간다 */
export function gate(inp, d) {
  /* 추정이라도 범위 전체가 한도를 넘으면 부적합으로 다룬다. 일부만 넘으면 미확인이며, 넘칠 수 있다는 사실이 새로 생기면 다시 확인받는다 */
  const g = (c) => gap(c, d.site), isBad = (c) => c.st === 'ng' || (g(c)?.kind === 'over' && g(c).sure);
  const bad = d.checks.filter(isBad), ask = d.checks.filter((c) => !isBad(c) && (c.st === 'hold' || c.st === 'need' || g(c)?.kind === 'over'));
  const seen = String(inp.gateOk || '').split(',').filter(Boolean), key = (c) => `${c.id}:${g(c)?.kind === 'over' ? 'over' : c.st}`, fresh = ask.filter((c) => !seen.includes(key(c)));
  return { bad, ask, fresh, sign: ask.map(key).join(','), open: !bad.length && !fresh.length && !d.errs.length, acked: !bad.length && !fresh.length && ask.length > 0 };
}

const over = (d) => d.checks.filter((c) => SIZE.includes(c.id)).map((c) => ({ c, g: gap(c, d.site) })).filter((x) => x.g?.kind === 'over');
const pow = (n) => String(Math.round(n * 1e4) / 1e4);

/** 높이는 층수를, 연면적과 건축면적은 세대수를 줄여 다시 계산한다. 원래 입력은 바꾸지 않는다 */
export function shrink(inp, d = calc(inp)) {
  if (!d.N || !(d.site > 0) || !over(d).length) return null;
  let cur = JSON.parse(JSON.stringify(inp)), cd = d; const log = [];
  for (let t = 1; t <= MAX_TRY; t++) {
    const list = over(cd); if (!list.length) break;
    let r = 1, fl = cd.up;
    const h = list.find((x) => x.c.id === 'height');
    if (h && cd.up > 0) { fl = Math.floor((cd.up * h.c.max) / h.c.plan.v + 1e-9); r = fl / cd.up; }
    if (!(fl > 0) && h) { log.push({ t, N: cd.N, up: cd.up, left: list.map((x) => x.g.text), stuck: true }); break; }
    const far = list.find((x) => x.c.id === 'far'); if (far && cd.supply.hi > 0) r = Math.min(r, 1 - far.g.hi / cd.supply.hi);
    const bcr = list.find((x) => x.c.id === 'bcr'); if (bcr) r = Math.min(r, (bcr.c.max / bcr.c.plan.hi) * (fl / (cd.up || fl || 1)));
    const next = JSON.parse(JSON.stringify(cur)); let n = 0;
    next.types.forEach((x) => { const k = num(x.n); if (num(x.ex) > 0 && k > 0) { const v = Math.max(0, Math.floor(k * r + 1e-9)); x.n = String(v); n += v; } });
    if (!n) { log.push({ t, N: 0, up: fl, left: ['세대가 남지 않습니다'], stuck: true }); break; }
    next.types = next.types.filter((x) => x.n !== '0');
    const EX = next.types.reduce((s, x) => s + (num(x.ex) || 0) * (num(x.n) || 0), 0) / cd.EX;
    /* 직접 넣은 코어·건축면적은 전용면적과 층수에 비례해 줄인 값으로 바꾼다. 다른 입력값은 그대로 둔다 */
    if (num(next.a.core) > 0) next.a.core = pow(num(next.a.core) * EX);
    if (num(next.a.bldg) > 0) next.a.bldg = pow((num(next.a.bldg) * EX * (cd.up || 1)) / (fl || cd.up || 1));
    if (fl !== cd.up) { next.height = pow((h.c.plan.v * fl) / cd.up); next.up = String(fl); }
    next.gateOk = ''; cur = next; cd = calc(cur);
    log.push({ t, N: cd.N, up: cd.up, far: cd.far, bcr: cd.bcr, left: over(cd).map((x) => x.g.text) });
  }
  return { log, ok: !over(cd).length, inp: cur, d: cd };
}
