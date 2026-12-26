/* 공동주택 법정주차 산정.
   기준(rule) 구조
     base : 'law'  = 「주택건설기준 등에 관한 규정」 제27조제1항 산정 대수
            {u85,o85} = 전용면적 85㎡ 이하 / 초과, ㎡당 1대
            {gfa}  = 시설면적 ㎡당 1대
            없음   = 세대당·구간 기준만 있는 조례
     mult : base 대수에 곱하는 배수
     bands: 전용면적 구간별 세대당 기준. 앞에서부터 처음 맞는 구간을 쓴다.
            {lt|to: 미만|이하, r: 세대당 최소 대수, per: ㎡당 1대, k: per의 대수(기본 1), plus: 더하는 대수, gfa: per를 시설면적에 적용}
            {a}: 단지 전체로 비교할 때 면적기준 쪽에 넣는 세대당 대수(이천·포천)
     cmp  : 평형이 섞일 때의 비교 단위 (COMPARE 참조)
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
  return { law, u85, o85, band, byArea, gfa: byArea ? null : gfa, coef: (ex) => (ex <= 85 ? u85 : o85), floor: (ex) => (law ? ownR(ex) ?? lawFloor(ex) : 0), mult: rule.mult && !typed ? rule.mult : 1 };
}
/** 타입을 같은 구간끼리 묶는다 */
export const groups = (us, t) => [...us.reduce((m, u) => { const b = t.band(u.ex), k = JSON.stringify(b); return m.set(k, [b, [...(m.get(k)?.[1] || []), u]]); }, new Map()).values()];
/** 평형이 섞일 때 면적기준과 세대당 기준을 어떤 단위로 비교하는지. [큰 쪽, 작은 쪽, 이유, 작은 쪽 이름, 큰 쪽 이름]
   규정 제27조와 대부분의 조례에는 비교 단위가 적혀 있지 않다. 두 값이 다르면 큰 쪽으로 계산하고 사이 값은 보류한다.
     all  : 단지 전체 합계끼리   each : 평형마다 큰 값을 더함   law : 규정 제27조 안의 비교만 평형마다
     sum  : 면적 구간마다 합계끼리   whole: 구간 기준을 단지 전체로 합쳐 비교 */
const WHOLE = '합계끼리 비교', EACH = '평형마다 비교';
export const COMPARE = {
  open: ['each', 'all', '면적기준과 세대당 기준을 단지 전체로 비교하는지 평형마다 비교하는지 정한 문구가 없음', WHOLE, EACH],
  total: ['all', 'all'],
  law: ['law', 'all', '규정 제27조의 면적기준과 세대당 기준을 단지 전체로 비교하는지 평형마다 비교하는지 정한 문구가 없음', WHOLE, EACH],
  band: ['each', 'sum', '같은 면적 구간에 있는 여러 평형을 합계로 비교하는지 평형마다 비교하는지 정한 문구가 없음', WHOLE, EACH],
  sum: ['sum', 'whole', '면적 구간마다 비교하는지 단지 전체로 비교하는지 정한 문구가 없음', '단지 전체로 비교', '구간마다 비교'],
  split: ['each', 'whole', '면적기준과 세대당 기준을 단지 전체로 비교하는지 평형마다 비교하는지 정한 문구가 없음', WHOLE, EACH],
};
export function tally(rule, us, tb, own = {}, mode = 'all') {
  const t = terms(rule, tb, own);
  if (t.law && us.some((u) => !t.coef(u.ex))) return null;
  const areaOf = (u) => (t.byArea ? (t.coef(u.ex) ? u.ex / t.coef(u.ex) : 0) : t.gfa ? (u.gfa ?? 0) / t.gfa : 0);
  const area = t.byArea || t.gfa ? add(us, areaOf) : null, floor = add(us, (u) => t.floor(u.ex));
  const min = (u) => t.band(u.ex).r || 0, per = (u, b = t.band(u.ex)) => (b.per ? (b.plus || 0) + ((b.gfa ? u.gfa ?? 0 : u.ex) * (b.k || 1)) / b.per : 0);
  const one = (u) => Math.max(min(u), per(u)), basis = (u) => Math.max(areaOf(u), t.floor(u.ex)) * t.mult;
  const bands = mode === 'sum' ? groups(us, t).reduce((s, [, g]) => s + Math.max(add(g, min), add(g, per)), 0)
    : mode === 'whole' ? Math.max(add(us, min), add(us, (u) => { const b = t.band(u.ex); return b.per ? per(u) : b.a ?? min(u); })) : add(us, one);
  const unit = Math.max(bands, t.mult > 1 ? 0 : floor), base = t.mult > 1 ? ceil(Math.max(area ?? 0, floor)) * t.mult : area ?? 0;
  const all = ceil(Math.max(base, unit));
  /* 평형마다 큰 값을 더한 합계. 단지 전체로 비교한 대수보다 클 때만 쓴다 */
  const sum = mode === 'each' ? add(us, (u) => Math.max(basis(u), one(u))) : mode === 'law' ? add(us, basis) : null, more = sum !== null && ceil(sum) > all;
  return { area, unit, sum: more ? sum : null, mode, mult: t.mult, n: more ? ceil(sum) : all, gfa: !!t.gfa || us.some((u) => t.band(u.ex).gfa) };
}
/** 큰 쪽 대수(n)와 작은 쪽 대수(lo)를 함께 구한다. how: 허가권자에게 확인한 비교 방식 ('합계' | '평형' | '' 모름) */
export function count(rule, us, tb, own = {}, how = '') {
  const c = COMPARE[rule.cmp || 'open'], hi = tally(rule, us, tb, own, how === '합계' ? c[1] : c[0]);
  return hi && { ...hi, lo: how ? hi.n : tally(rule, us, tb, own, c[1]).n };
}

const LAW_RULE = { base: 'law' };
/** 인허가 유형에 따라 적용할 기준을 고른다.
   sure: 기준이 확인됨 / hs: 법령 기준은 정해졌으나 주택 조례 강화 여부 미확인 / two: 두 기준 중 어느 쪽인지 미확인
   max: 낮은 기준만 적용하는지 미확인이라 큰 쪽으로 계산함
   over: 조례 값이 규정 제27조제1항의 강화 한도를 넘어 유효한 기준인지 미확인 / none: 조례 미확인 */
export function pickRule(approval, P) {
  if (approval === '건축허가') {
    if (!P?.permit) return { rule: LAW_RULE, state: 'none', src: '법령' };
    /* 조례의 낮은 기준(permitLow)만 적용하는지 미확인이면 큰 쪽(permit)으로 계산한다 */
    if (P.permitLow) return { rule: P.permit, low: P.permitLow, state: 'max', src: '법령', why: P.permitWhy };
    if (P.permitNo) return { rule: P.permit, state: 'sure', src: '법령', by: `${P.name}에 공동주택 설치기준이 없어 「주차장법 시행령」 제6조제1항 본문에 따라 별표 1(규정 제27조) 적용` };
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
  return out.join(', ');
}

export function parking(inp, us, own, confirmed) {
  const region = parkRegion(inp.sido, inp.si), tb = region ? PARK_TABLE[region] : null, P = parkData(inp.sido, inp.si);
  const sel = pickRule(inp.approval, P), typed = Object.values(own).some((v) => !blank(v));
  const how = inp.pkCmp || '', get = (rule, t = tb, o) => (us.length ? count(rule, us, t, o, how) : null);
  const r = get(sel.rule, tb, own), lawR = tb ? get(LAW_RULE) : null;
  let state = typed || confirmed ? 'sure' : sel.state, alt = null, low = null;
  if (state === 'two') alt = get(sel.alt);
  /* 두 기준의 결과가 같으면 어느 쪽을 적용해도 대수가 같으므로 확정된 것으로 본다 */
  if (state === 'two' && !P.loose && alt && alt.n === r?.n && alt.lo === r.lo) state = 'sure';
  if (!tb && sel.rule.base === 'law' && !typed) state = 'none';
  /* 제주는 행정시를 규정 제27조 표의 시지역(다목)으로 보는지 미확인. 낮은 쪽(라목) 대수를 함께 구한다 */
  if (P?.aprLow && inp.approval !== '건축허가' && state === 'sure' && !typed && !confirmed) low = get(LAW_RULE, PARK_TABLE['라']);
  if (state === 'max') {
    low = get(sel.low);
    if (!low || low.lo >= r.lo) { state = 'sure'; low = null; }
  }
  /* 어느 해석으로도 이보다 적을 수 없는 대수. 계획이 이보다 적으면 부적합이 확실하다 */
  const floor = r && Math.min(r.lo, low?.lo ?? r.lo, state === 'over' && lawR ? lawR.lo : r.lo, state === 'two' && inp.approval === '건축허가' && alt ? alt.lo : r.lo);
  const [, , cmpWhy, cmpLo, cmpHi] = COMPARE[sel.rule.cmp || 'open'];
  return { region, tb, P, rule: sel.rule, terms: terms(sel.rule, tb, own), by: typed ? '' : sel.by || '', loose: !!P?.loose, why: sel.why || '', state, r, law: lawR?.n ?? null, alt: alt?.n ?? null, low: low?.n ?? null, floor,
    split: r && r.lo < r.n ? { lo: r.lo, hi: r.n, why: cmpWhy, loName: cmpLo, hiName: cmpHi } : null, src: typed ? '직접 입력' : confirmed && sel.state !== 'sure' ? '법령, 조례 직접 확인' : sel.src, text: typed ? '직접 입력한 기준' : describe(sel.rule, tb) };
}
