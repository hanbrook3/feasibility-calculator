/* 공동주택 법정주차 산정.
   기준(rule) 구조
     base : 'law'  = 「주택건설기준 등에 관한 규정」 제27조제1항 산정 대수
            {u85,o85} = 전용면적 85㎡ 이하 / 초과, ㎡당 1대
            {gfa}  = 시설면적 ㎡당 1대
            없음   = 세대당·구간 기준만 있는 조례
     mult : base 대수에 곱하는 배수
     bands: 전용면적 구간별 세대당 기준. 앞에서부터 처음 맞는 구간을 쓴다.
            {lt|to: 미만|이하, r: 세대당 최소 대수, per: ㎡당 1대, k: per의 대수(기본 1), plus: 더하는 대수, gfa: per를 시설면적에 적용}
     each : true = 면적기준과 세대당 기준을 세대마다 비교해 큰 값을 더한다 (없으면 단지 전체로 비교)
     sum  : true = 구간 안의 면적당 대수와 세대당 대수를 구간 합계로 비교한다 (없으면 세대마다 비교)
   법정대수 = base 대수와 구간 합계 중 큰 값. 끝수는 한 대로 올린다. */
import PARK from './parking.json' with { type: 'json' };
import { PARK_TABLE, parkRegion } from './law.js';

/* 부동소수 오차로 끝수가 한 대 늘어나는 것을 막는다 */
export const ceil = (x) => Math.ceil(Math.round(x * 1e8) / 1e8);
const hit = (b, ex) => (b.lt ? ex < b.lt : b.to ? ex <= b.to : true);
const add = (us, f) => us.reduce((s, u) => s + u.n * f(u), 0);
const lawFloor = (ex) => (ex <= 60 ? 0.7 : 1);
const blank = (x) => x === null || x === undefined;

export const parkData = (sido, si) => {
  const wide = sido === '전남광주통합특별시' && si?.endsWith('구') ? PARK[`${sido}|자치구`] : PARK[`${sido}|*`];
  const own = PARK[`${sido}|${si}`];
  return wide || own ? { ...(wide || {}), ...(own || {}) } : null;
};

/** 기준을 타입별 계산 항으로 푼다. 화면·엑셀이 같은 항을 쓴다.
   직접 입력한 기준(own)은 해당 항목만 바꾼다. 세대당 값은 구간 기준과 규정의 세대당 하한을 대신한다. */
export function terms(rule, tb, own = {}) {
  const typed = Object.values(own).some((v) => !blank(v)), law = rule.base === 'law', gfa = rule.base?.gfa || null;
  const src = law ? tb : gfa ? null : rule.base;
  const u85 = own.u85 ?? src?.u85 ?? null, o85 = own.o85 ?? src?.o85 ?? null;
  const ownR = (ex) => (ex < 30 && !blank(own.r30) ? own.r30 : ex <= 60 ? own.r60 : ex > 85 && !blank(own.rOver) ? own.rOver : own.r85) ?? null;
  const band = (ex) => { const r = ownR(ex); return r !== null ? { r } : (rule.bands || []).find((x) => hit(x, ex)) || { r: 0 }; };
  const byArea = law || (!!rule.base && !gfa) || !blank(own.u85) || !blank(own.o85);
  return { law, u85, o85, band, byArea, gfa: byArea ? null : gfa, coef: (ex) => (ex <= 85 ? u85 : o85), floor: (ex) => (law ? ownR(ex) ?? lawFloor(ex) : 0), mult: rule.mult && !typed ? rule.mult : 1, each: !!rule.each && byArea, sum: !!rule.sum };
}
/** 타입을 같은 구간끼리 묶는다 */
export const groups = (us, t) => [...us.reduce((m, u) => { const b = t.band(u.ex), k = JSON.stringify(b); return m.set(k, [b, [...(m.get(k)?.[1] || []), u]]); }, new Map()).values()];
export function count(rule, us, tb, own = {}) {
  const t = terms(rule, tb, own);
  if (t.law && us.some((u) => !t.coef(u.ex))) return null;
  const area = t.byArea ? add(us, (u) => (t.coef(u.ex) ? u.ex / t.coef(u.ex) : 0)) : t.gfa ? add(us, (u) => (u.gfa ?? 0) / t.gfa) : null;
  const per = (u, b) => (b.per ? (b.plus || 0) + ((b.gfa ? u.gfa ?? 0 : u.ex) * (b.k || 1)) / b.per : 0);
  const one = (u) => { const b = t.band(u.ex); return Math.max(b.r || 0, per(u, b), t.each ? t.floor(u.ex) : 0, t.each && t.coef(u.ex) ? u.ex / t.coef(u.ex) : 0); };
  const bands = t.sum ? groups(us, t).reduce((s, [b, g]) => s + Math.max(add(g, () => b.r || 0), add(g, (u) => per(u, b))), 0) : add(us, one), floor = add(us, (u) => t.floor(u.ex)), unit = Math.max(bands, t.mult > 1 ? 0 : floor);
  const base = t.mult > 1 ? ceil(Math.max(area ?? 0, floor)) * t.mult : area ?? 0;
  return { area, unit, mult: t.mult, n: ceil(Math.max(base, unit)), gfa: !!t.gfa || us.some((u) => t.band(u.ex).gfa) };
}

const LAW_RULE = { base: 'law' };
/** 인허가 유형에 따라 적용할 기준을 고른다.
   sure: 기준이 확인됨 / hs: 법령 기준은 정해졌으나 주택 조례 강화 여부 미확인 / two: 두 기준 중 어느 쪽인지 미확인
   max: 조례 문구만으로 계산 방식이 정해지지 않아 큰 쪽으로 계산함
   over: 조례 값이 규정 제27조제1항의 강화 한도를 넘어 유효한 기준인지 미확인 / none: 조례 미확인 */
export function pickRule(approval, P) {
  if (approval === '건축허가') {
    if (!P?.permit) return { rule: LAW_RULE, state: 'none', src: '법령' };
    /* 두 가지로 읽히는 조례는 큰 쪽(permit)으로 계산하고 작은 쪽(permitLow) 대수를 함께 구한다 */
    if (P.permitLow) return { rule: P.permit, low: P.permitLow, state: 'max', src: P.permitLow.base === 'law' || P.permit.base !== 'law' ? '조례' : '법령', why: P.permitWhy };
    return P.permitAsk ? { rule: P.permit, alt: P.permitAlt, state: P.permitAlt ? 'two' : 'none', src: P.permitAlt ? '조례' : '법령', why: P.permitWhy } : { rule: P.permit, state: 'sure', src: '조례' };
  }
  if (P?.apr) return { rule: P.apr === 'permit' ? P.permit : P.apr, state: P.aprOver ? 'over' : 'sure', src: '조례', by: P.aprSrc, why: P.aprOver };
  if (P?.aprAsk && P.permit) return { rule: LAW_RULE, alt: P.aprAlt || P.permit, state: 'two', src: '법령', why: P.aprWhy };
  return { rule: LAW_RULE, state: P?.hs === 'none' ? 'sure' : 'hs', src: '법령' };
}

const u = (n) => String(Math.round(n * 1000) / 1000);
/** 기준을 사람이 읽는 문장으로 */
export function describe(rule, tb) {
  const out = [];
  if (rule.base === 'law') out.push(`규정 제27조${tb ? ` (85㎡ 이하 1/${tb.u85}, 초과 1/${tb.o85})` : ''}${rule.mult ? `의 ${rule.mult}배` : ''}`);
  else if (rule.base?.gfa) out.push(`시설면적 ${rule.base.gfa}㎡당 1대`);
  else if (rule.base) out.push(`85㎡ 이하 1/${rule.base.u85}, 초과 1/${rule.base.o85}`);
  (rule.bands || []).forEach((b, i, all) => {
    const from = all[i - 1] ? all[i - 1].lt || all[i - 1].to : null;
    const cls = b.lt ? `${b.lt}㎡ 미만` : b.to ? `${b.to}㎡ 이하` : from ? `${from}㎡ ${all[i - 1].lt ? '이상' : '초과'}` : '';
    const v = [b.r ? `세대당 ${u(b.r)}대` : '', b.per ? `${b.plus ? `${b.plus}대 + ` : ''}${b.gfa ? '시설면적 ' : ''}${b.per}㎡당 ${b.k || 1}대` : ''].filter(Boolean).join(' 또는 ');
    out.push([cls, v].filter(Boolean).join(' '));
  });
  if (rule.each) out.push('세대마다 비교해 큰 값을 합산');
  return out.join(', ');
}

export function parking(inp, us, own, confirmed) {
  const region = parkRegion(inp.sido, inp.si), tb = region ? PARK_TABLE[region] : null, P = parkData(inp.sido, inp.si);
  const sel = pickRule(inp.approval, P), typed = Object.values(own).some((v) => !blank(v));
  const r = us.length ? count(sel.rule, us, tb, own) : null;
  const law = us.length && tb ? count(LAW_RULE, us, tb).n : null;
  let state = typed || confirmed ? 'sure' : sel.state, alt = null;
  if (state === 'two' && us.length) alt = count(sel.alt, us, tb)?.n ?? null;
  /* 두 기준의 결과가 같으면 어느 쪽을 적용해도 대수가 같으므로 확정된 것으로 본다 */
  if (state === 'two' && !P.loose && alt !== null && alt === r?.n) state = 'sure';
  /* 제주는 행정시를 규정 제27조 표의 시지역(다목)으로 보는지 미확인. 낮은 쪽(라목) 대수를 함께 구한다 */
  let low = P?.aprLow && inp.approval !== '건축허가' && state === 'sure' && !typed && !confirmed && us.length ? count(LAW_RULE, us, PARK_TABLE['라']).n : null;
  if (!tb && sel.rule.base === 'law' && !typed) state = 'none';
  if (state === 'max') {
    low = us.length ? count(sel.low, us, tb).n : null;
    if (low === null || low >= r.n) { state = 'sure'; low = null; }
  }
  return { region, tb, P, rule: sel.rule, terms: terms(sel.rule, tb, own), by: typed ? '' : sel.by || '', loose: !!P?.loose, why: sel.why || '', state, r, law, alt, low, src: typed ? '직접 입력' : confirmed && sel.state !== 'sure' ? '법령, 조례 직접 확인' : sel.src, text: typed ? '직접 입력한 기준' : describe(sel.rule, tb) };
}
