/* 설계개요 계산 엔진 (화면과 분리된 순수 함수)
   원칙 1. 모든 값은 출처를 가진다: 입력 / 추정 / 없음
   원칙 2. 추정값은 하한·상한을 함께 계산하고, 범위가 한도에 걸치면 판정하지 않는다
   원칙 3. 비워 둔 계획값을 법정값으로 채워 '적합'이라고 하지 않는다 */
import { zoneLimit } from './farapt.js';
import ORD from './ordinances.json' with { type: 'json' };
import BLD from './building.json' with { type: 'json' };
import { JNGJ, roadWidth, requiredFacilities, trafficRule } from './law.js';
import { ceil, parkData, parking } from './parking.js';
import { newRegion } from './regions.js';

export const num = (v) => {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/[,\s㎡]/g, '');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};
export { ceil };
/* 부동소수 오차를 지운 뒤 반올림 */
export const half = (x) => Math.floor(Math.round(x * 1e8) / 1e8 + 0.5);
export const trunc4 = (x) => Math.trunc(Math.round(x * 1e8) / 1e4) / 1e4;
export const round = (x, d = 4) => { const p = 10 ** d; return Math.round((x + Number.EPSILON) * p) / p; };

/* 추정계수 [하한, 기본, 상한]: 사업승인 완료 3개 단지와 전용 59㎡ 위주 단지 1곳의 실적에 여유를 더한 값.
   소형은 전용면적에 견준 벽체·코어 비율이 커서 전용 60㎡ 이하(small)를 따로 둔다. 표본이 적어 초기 검토용으로만 쓴다. */
export const EST = {
  wall: { v: [0.083, 0.092, 0.105], small: [0.076, 0.105, 0.125], unit: '전용면적 대비', label: '벽체공용' },
  core: { v: [0.205, 0.235, 0.265], small: [0.220, 0.265, 0.300], unit: '전용면적 대비', label: '계단·복도(코어)' },
  comm: { v: [2.3, 3.1, 4.3], unit: '㎡/세대', label: '부대복리시설' },
  mech: { v: [0.6, 1.2, 2.3], unit: '㎡/세대', label: '기계실·전기실' },
  park: { v: [34, 40.5, 49], unit: '㎡/대', label: '지하주차장' },
  bldg: { v: [1.5, 1.95, 2.45], unit: '× (지상연면적 ÷ 최고층수)', label: '건축면적' },
};

/* 일반형 주차구획 2.5m × 5.0m(주차장법 시행규칙 제3조제1항제2호). 차로를 뺀 값이라 이보다 작으면 들어갈 수 없다 */
export const STALL = 12.5;
/* 기준의 0.1% 안쪽이면 재확인을 표시한다(법정 기준이 아니라 이 프로그램이 정한 폭) */
export const NEAR = 0.001;

/* 실적이 뒷받침하는 범위. 벗어난 계획은 추정값만으로 적합하다고 보지 않는다 */
export const SAMPLE = { ex: [55, 90], up: [15, 35] };

export function ordinance(sido, si) {
  const wide = sido === JNGJ ? (si?.endsWith('구') ? ORD[`${JNGJ}|자치구`] : null) : ORD[`${sido}|*`] || ORD[`${sido}|${sido}`];
  const exact = ORD[`${sido}|${si}`];
  return wide || exact ? { ...(wide || {}), ...(exact || {}) } : null;
}

/* 건축 조례(조경·공개공지)와 주택 조례(주민공동시설 가감). 시·군·구 조례가 있으면 그 값, 없으면 시·도(광역시) 조례.
   n 이름, e 시행일, l [승인 비율, 허가 비율, 적용 연면적 하한, 조문, 비고], o [조문, 구분, 규모], c [가감률, 조례, 시행일, 규정 유무], d 장애인 주차, r 근생 주차 */
export function bylaw(sido, si) {
  const wide = (sido === JNGJ && !si?.endsWith('구') ? null : BLD[`${sido}|*`]) || BLD[`${sido}|${sido}`], own = BLD[`${sido}|${si}`];
  if (!si || !(wide || own)) return null;
  const from = own?.l ? own : wide;
  return { ...wide, ...own, ...(from?.l ? { n: from.n, e: from.e, l: from.l, o: from.o, tl: from.tl, to: from.to } : {}), up: !own?.l && /군$/.test(si) && !!wide?.l };
}
/** 고른 지역·용도지역·인허가 유형에 맞춰 자동으로 채우는 법규 기준값. v가 null이면 확인된 값이 없다 */
const COMM_LAW = '「주택건설기준 등에 관한 규정」 제55조의2제1항';
const limCase = (inp) => ({ site: num(inp.site) || 0, shop: (num(inp.a?.shopUp) || 0) + (num(inp.a?.shopDn) || 0), permit: inp.approval === '건축허가' });
export function autoValues(inp) {
  const o = ordinance(inp.sido, inp.si), b = bylaw(inp.sido, inp.si), P = parkData(inp.sido, inp.si), k = inp.approval === '건축허가' ? 1 : 0;
  const x = (v, src, note = '', law = false) => ({ v: v ?? null, src: v == null ? '' : src || '', note, law }), park = P ? `${P.name}` : '주차장 조례';
  const same = (t) => (t || '').replace('같은 조례', park);
  const lim = (kind) => zoneLimit(inp.sido, inp.si, kind, inp.zone, o?.[kind]?.[inp.zone], limCase(inp));
  const auto = (kind) => { const z = lim(kind); return x(z.v, o?.[kind]?.src, z.why); };
  const by = b?.l ? `${b.n} ${b.l[3]}(시행 ${b.e})` : '';
  return {
    bcrPlan: auto('bcr'), farPlan: auto('far'),
    landPlanRatio: b?.l ? x(b.l[k], `${by}, 연면적 합계 ${b.l[2] ? `${b.l[2].toLocaleString('ko-KR')}㎡ 이상` : '구분 없이'}`, [b.l[5] === 'soft' && k ? '' : b.l[4], b.up ? '광역시 조례 값. 군 건축 조례가 따로 있는지 확인필요' : ''].filter(Boolean).join('. '), b.l[5] === 'soft' && !k) : x(o?.land?.v, o?.land?.src),
    shopDenom: b?.r?.[3] === 'law' ? x(200, '「주차장법 시행령」 별표 1 제3호', `${park}에 근린생활시설 기준 규정 없음. 상위 기준(시설면적 200㎡당 1대) 적용`, true) : b?.r ? x(inp.zone === '준주거' && b.r[2] ? b.r[2] : b.r[0], `${park} 별표 ${b.r[1]}`) : o?.rt?.v ? x(o.rt.v, same(o.rt.src)) : x(P?.rt, `${park} ${P?.by || ''}`),
    disRatio: b?.d ? x(b.d[0], `${park}${b.d[1] ? ` ${b.d[1]}` : ''}`) : o?.dis?.v ? x(o.dis.v, same(o.dis.src)) : P?.dis || !P ? x(P?.dis, `${park} ${P?.by || ''}`) : x(4, '「주차장법 시행령」 별표 1 비고 제10호', `${park}에 비율 규정 없음. 상위 기준 2~4% 가운데 엄격한 4%를 넣음. 2~4% 사이는 보류`, true),
    evRatio: x(inp.sido ? 5 : null, '시·도 조례(신축 100분의 5)'),
    commFactor: b?.c ? x(b.c[0], b.c[3] ? `${b.c[1]}(시행 ${b.c[2]})` : COMM_LAW, b.c[3] ? (b.c[4] ? '조례가 1,000세대 이상도 세대당 2.5㎡로 정함' : '') : `${b.c[1]}(시행 ${b.c[2]})에 가감 규정 없음. 상위 기준 적용`, !b.c[3]) : inp.si ? x(100, COMM_LAW, '조례에 가감 규정 없음(법제처 위임조례 목록 2026-12-26 확인). 상위 기준 적용', true) : x(null),
    commFlat: b?.c?.[4] === 'flat',
    open: b?.o ? { art: `${b.n} ${b.o[0]}(시행 ${b.e})`, kind: b.o[1] || 'none', size: b.o[2] } : null,
    min: b?.l?.[2] || 0,
    text: b?.l ? { land: { law: b.n, art: `${b.l[3]}제1항`, eff: b.e, text: b.tl }, open: { law: b.n, art: `${b.o[0]}제1항`, eff: b.e, text: b.to } } : {},
  };
}

/* 화면과 엑셀에 같은 순서로 보여 주는 기준값 */
export const STD = [['bcrPlan', '건폐율', '%'], ['farPlan', '용적률', '%'], ['landPlanRatio', '조경 비율', '%'], ['shopDenom', '근생 주차 1대당', '㎡'], ['disRatio', '장애인전용 주차', '%'], ['evRatio', '전기차 전용주차', '%'], ['commFactor', '주민공동시설 가감률', '%'], ['openRatio', '공개공지 비율', '%'], ['pkU85', '주차 85㎡ 이하 1대당', '㎡'], ['pkO85', '주차 85㎡ 초과 1대당', '㎡']];

const PARK_NOTE = {
  sure: () => '',
  none: (n, why) => why || '관할 주차장 조례를 확인하지 못해 법령 기준만 참고로 계산함. 조례 확인필요',
  hs: () => '관할 지자체의 주택 조례가 규정 제27조를 강화했는지는 확인필요',
  over: (n, why) => `${why}. 조례 값으로 계산했으나 적용 여부는 허가권자 확인필요`,
  max: (n, why, low) => `${why}. 면적기준을 빼면 ${low}대`,
  two: (n, why) => `${why || '주차장 조례의 강화기준이 사업계획승인 대상에도 적용되는지 확인필요'}${n ? ` (강화기준을 적용하면 약 ${n}대)` : ''}`,
};

/* 사업수지 입력 (finance.js) */
export const BLANK_F = { price: '', rentPrice: '', shopPrice: '', land: '', build: '', design: '', sell: '', admin: '', loan: '', rate: '', months: '', fee: '', reserve: '', other: '',
  landTax: '', buildTax: '', school: '', transRate: '', transStd: '', transCut: '' };
export const BLANK = {
  approval: '사업계획승인', pkMin: '', pkMin60: '', pkMin30: '', pkMinOver: '', ordOk: false, pkCmp: '', disRatio: '', evRatio: '', openRatio: '', trafficArea: '', coreType: '계단실형',
  name: '', addr: '', sido: '', si: '', zone: '', zoneText: '', use: '공동주택(아파트) 및 부대복리시설', road: '', struct: '철근콘크리트', height: '', heightMax: '', gateOk: '', mk: null,
  site: '', up: '', down: '',
  bcrPlan: '', farPlan: '', landPlanRatio: '', pkU85: '', pkO85: '', shopDenom: '', commFactor: '',
  types: [{ id: 1, grp: '분양', name: '', ex: '', n: '', wall: '', price: '' }],
  a: { bldg: '', core: '', commUp: '', commDn: '', mech: '', parkDn: '', parkUp: '', shopUp: '', shopDn: '', farOut: '' },
  p: { park: '', parkShop: '', office: '', comm: '', land: '', roadW: '', guard: '', parkUpCars: '', dis: '', ev: '', stairs: '', stairs3: '', lift: '', liftArea: '', open: '' },
  fac: {}, f: { ...BLANK_F },
};

const val = (raw, errs, label) => {
  const n = num(raw);
  if (Number.isNaN(n)) { errs.push(`${label}: 숫자가 아닙니다 (“${raw}”)`); return null; }
  if (n !== null && n < 0) { errs.push(`${label}: 음수는 쓸 수 없습니다`); return null; }
  return n;
};
/* 구간값 {lo, v, hi, src}. src: 입력 | 추정 | 없음 */
const given = (n) => ({ lo: n, v: n, hi: n, src: '입력' });
const none = () => ({ lo: null, v: null, hi: null, src: '없음' });
const est = (k, base, note, small) => { const [a, b, c] = (small && EST[k].small) || EST[k].v; return { lo: a * base.lo, v: b * base.v, hi: c * base.hi, src: '추정', note }; };
const sum = (...xs) => {
  if (xs.some((x) => x.src === '없음')) return none();
  return { lo: xs.reduce((s, x) => s + x.lo, 0), v: xs.reduce((s, x) => s + x.v, 0), hi: xs.reduce((s, x) => s + x.hi, 0),
    src: xs.some((x) => x.src === '추정') ? '추정' : '입력' };
};
const scale = (x, k) => (x.src === '없음' ? none() : { ...x, lo: x.lo * k, v: x.v * k, hi: x.hi * k });

/* 판정: ok 적합 / ng 부적합 / est 추정상 적합 / hold 판단 보류 / need 입력 필요 / duty 이행 대상 / na 해당 없음 */
const upper = (x, lim) => {
  if (x.src === '없음' || lim === null) return 'need';
  const e = 1e-6;
  if (x.src === '입력') return x.v <= lim + e ? 'ok' : 'ng';
  if (x.hi <= lim + e) return 'est';
  return 'hold';
};
const lower = (plan, req) => (req === null || plan === null ? 'need' : plan + 1e-6 >= req ? 'ok' : 'ng');

export function calc(inp) {
  const errs = [];
  const a = { ...BLANK.a, ...inp.a }, p = { ...BLANK.p, ...inp.p };
  const V = (raw, label) => val(raw, errs, label);
  const site = V(inp.site, '대지면적'), up = V(inp.up, '지상층수');
  const ord = ordinance(inp.sido, inp.si), auto = autoValues(inp);

  /* 세대 타입 */
  const types = inp.types.map((t, i) => {
    const nm = t.name || `${i + 1}번째 타입`;
    const ex = V(t.ex, `${nm} 전용면적`), n = V(t.n, `${nm} 세대수`), w = V(t.wall, `${nm} 벽체공용`);
    if (n !== null && !Number.isInteger(n)) errs.push(`${nm} 세대수: 정수여야 합니다`);
    return { ...t, ex, n, wallIn: w, used: ex > 0 && n > 0, part: (ex > 0) !== (n > 0) };
  });
  types.filter((t) => t.part).forEach((t) => errs.push(`${t.name || '이름 없는 타입'}: 전용면적과 세대수를 모두 넣어야 계산에 들어갑니다`));
  const T = types.filter((t) => t.used);
  const N = T.reduce((s, t) => s + t.n, 0);
  const has = N > 0;
  const EX = T.reduce((s, t) => s + t.ex * t.n, 0);
  const exR = has ? given(EX) : none();
  T.forEach((t) => { t.wall = t.wallIn !== null ? given(t.wallIn) : est('wall', given(t.ex), '', t.ex <= 60); });
  const wall = has ? sum(...T.map((t) => scale(t.wall, t.n))) : none();

  /* 면적 항목 */
  const item = (raw, label, f) => { const n = V(raw, label); return n !== null ? given(n) : f(); };
  const zero = (raw, label) => { const n = V(raw, label); return given(n ?? 0); };
  const core = item(a.core, '계단·복도(코어) 합계', () => (has ? sum(...T.map((t) => est('core', given(t.ex * t.n), '', t.ex <= 60))) : none()));
  const shopUp = zero(a.shopUp, '근생 지상'), shopDn = zero(a.shopDn, '근생 지하');
  const parkUp = zero(a.parkUp, '지상 주차장'), farOut = zero(a.farOut, '용적률 제외면적');
  const cu = V(a.commUp, '부대복리 지상'), cd = V(a.commDn, '부대복리 지하');
  let commUp, commDn;
  if (cu !== null || cd !== null) { commUp = given(cu ?? 0); commDn = given(cd ?? 0); }
  else if (has) { const c = est('comm', given(N)); /* 실적상 지상 비율 21~38% */ commUp = { ...c, lo: c.lo * 0.21, v: c.v * 0.3, hi: c.hi * 0.38 }; commDn = { ...c, lo: c.lo * 0.62, v: c.v * 0.7, hi: c.hi * 0.79 }; }
  else { commUp = none(); commDn = none(); }
  const mech = item(a.mech, '기계실·전기실', () => (has ? est('mech', given(N)) : none()));

  /* 법정 주차. 시설면적 기준 조례는 세대별 공급면적 + 기타공용(주차장 제외)을 시설면적으로 본다 */
  const pick = (own, o, base, law) => (own ? { v: own, src: '직접 입력' } : o ? { v: o, src: law ? '법령' : '조례' } : base ? { v: base, src: '법령' } : { v: null, src: '없음' });
  const own = { u85: V(inp.pkU85, '주차 원단위(85㎡ 이하)') || null, o85: V(inp.pkO85, '주차 원단위(85㎡ 초과)') || null,
    r85: V(inp.pkMin, '세대당 최소 주차'), r60: V(inp.pkMin60, '세대당 최소 주차(60㎡ 이하)'), r30: V(inp.pkMin30, '세대당 최소 주차(30㎡ 미만)'), rOver: V(inp.pkMinOver, '세대당 최소 주차(85㎡ 초과)') };
  const gfaBy = (k) => T.map((t) => ({ ex: t.ex, n: t.n, gfa: t.ex + t.wall[k] + ((core[k] + commUp[k] + commDn[k] + mech[k]) * t.ex) / EX }));
  const pkq = parking(inp, has ? gfaBy('v') : [], own, !!inp.ordOk);
  const parkArea = pkq.r?.area ?? null, parkUnit = pkq.r?.unit ?? null, parkHousing = pkq.r?.n ?? null;
  const gfaEst = !!pkq.r?.gfa && [core, commUp, commDn, mech, ...T.map((t) => t.wall)].some((x) => x.src === '추정');
  const parkHi = gfaEst ? parking(inp, gfaBy('hi'), own, !!inp.ordOk).r?.n ?? null : null;
  const denIn = V(inp.shopDenom, '근생 주차기준'), den = pick(denIn, auto.shopDenom.v, 200, auto.shopDenom.law);
  const shop = shopUp.v + shopDn.v, shopRaw = shop / den.v;
  /* 1대 미만을 0으로 보는 단서는 복합 건축물 전체의 총주차대수에 적용한다(주차장법 시행령 별표 1 비고 제6호, 법제처 해석례 15-0777). 주택이 있으면 전체가 1대 이상이므로 근생은 0.5대부터 1대 */
  const parkShop = !(N > 0) && shopRaw < 1 ? 0 : half(shopRaw);
  const shopUnsure = shop > 0 && den.src === '법령' && !auto.shopDenom.law && !inp.ordOk; // 근생 주차 조례 미확인
  const parkLegal = parkHousing === null ? null : parkHousing + parkShop;
  const parkUpCars = V(p.parkUpCars, '지상 주차대수') ?? 0;
  const pp = V(p.park, '계획주차(공동주택)'), ps = V(p.parkShop, '계획주차(근생)');
  const parkPlan = pp === null ? null : pp + (ps ?? 0);
  const cars = parkPlan ?? parkLegal;
  /* 계획대수가 없으면 법정대수가 하한이고, 실적상 계획은 법정의 1.4~1.55배였다 */
  const parkDn = item(a.parkDn, '지하주차장', () => {
    if (cars === null) return none();
    if (parkPlan !== null) return est('park', given(Math.max(0, cars - parkUpCars)));
    return est('park', { lo: cars, v: cars * 1.4, hi: cars * 1.55 }, '계획대수가 없어 법정대수의 1.0~1.55배로 추정');
  });

  /* 집계 */
  const supply = sum(exR, wall, core);
  const above = sum(supply, commUp, shopUp, parkUp);
  const below = sum(commDn, mech, parkDn, shopDn);
  const total = sum(above, below);
  const farArea = above.src === '없음' ? none() : { ...above, lo: above.lo - parkUp.v - farOut.v, v: above.v - parkUp.v - farOut.v, hi: above.hi - parkUp.v - farOut.v };
  const bldg = item(a.bldg, '건축면적', () => (above.src !== '없음' && up > 0 ? est('bldg', scale(above, 1 / up)) : none()));
  const pct = (x) => (site > 0 ? scale(x, 100 / site) : none());
  const bcr = pct(bldg), far = pct(farArea);

  /* 세대별 면적표: 코어·기타공용은 전용면적비 배분, 코어는 소수 4자리 절삭(기존 개요 방식) */
  const etc = sum(commUp, commDn, mech), pk = sum(parkDn, parkUp);
  const rows = T.map((t) => {
    const r = t.ex / EX, c = core.v === null ? null : trunc4(core.v * r);
    const sup = c === null ? null : t.ex + t.wall.v + c;
    const e = etc.v === null ? null : etc.v * r, k = pk.v === null ? null : pk.v * r;
    return { grp: t.grp, name: t.name, n: t.n, ratio: (t.n / N) * 100, ex: t.ex, wall: t.wall.v, wallSrc: t.wall.src, core: c, supply: sup, etc: e, park: k,
      contract: sup === null || e === null || k === null ? null : sup + e + k };
  });
  const contract = sum(supply, etc, pk);

  /* 한도: 지구단위계획 등 직접 입력 > 조례 */
  const bp = V(inp.bcrPlan, '건폐율 한도'), fp = V(inp.farPlan, '용적률 한도');
  const zl = Object.fromEntries(['bcr', 'far'].map((k) => [k, zoneLimit(inp.sido, inp.si, k, inp.zone, ord?.[k]?.[inp.zone], limCase(inp))]));
  const bcrLim = pick(bp, zl.bcr.v, null), farLim = pick(fp, zl.far.v, null);
  /* 조건에 따라 한도가 달라지는 곳: ok까지는 적합, hi까지는 조건을 확인할 때까지 보류, hi를 넘으면 부적합. 직접 입력한 한도에는 적용하지 않는다 */
  const zoned = (x, l, z) => {
    if (l.src !== '조례' || !z.why) return { st: upper(x, l.v), max: l.v, note: '' };
    const st = upper(x, z.hi), sure = upper(x, z.ok);
    return { st: st === 'ng' || st === 'need' ? st : sure === 'ok' || sure === 'est' ? sure : 'hold', max: z.hi, edge: z.ok, note: z.why };
  };
  const lr = V(inp.landPlanRatio, '조경 비율'), landLim = pick(lr, auto.landPlanRatio.v, null);
  const cfIn = V(inp.commFactor, '주민공동시설 조례 가감률'), cf = cfIn ?? auto.commFactor.v;
  if (cf !== null && (cf < 75 || cf > 125)) errs.push('주민공동시설 조례 가감률: 법령 범위(75~125%)를 벗어났습니다');

  /* 법규 항목 */
  const officeReq = N >= 50 ? Math.min(100, 10 + (N - 50) * 0.05) : null;
  const commReq = N >= 100 ? (N < 1000 || (auto.commFlat && cfIn === null) ? N * 2.5 : 500 + N * 2) * ((cf ?? 100) / 100) : null;
  /* 조례 가감률을 모르면 강화 상한(125%)을 넘어야 적합, 완화 하한(75%)에 못 미쳐야 부적합이 확실하다 */
  const commPlan = V(p.comm, '주민공동시설');
  const commSt = (() => { const st = lower(commPlan, commReq); return cf !== null || st === 'need' ? st : lower(commPlan, commReq * 1.25) === 'ok' ? 'ok' : lower(commPlan, commReq * 0.75) === 'ng' ? 'ng' : 'hold'; })();
  const landReq = site > 0 && landLim.v ? (site * landLim.v) / 100 : null;
  const kinds = requiredFacilities(N), missing = kinds.filter((k) => !inp.fac?.[k]);
  const pv = { office: V(p.office, '관리사무소'), comm: commPlan, land: V(p.land, '조경면적'), roadW: V(p.roadW, '진입도로 폭') };
  const f = (x, d = 2) => (x === null ? '' : x.toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const wait = '세대 타입 입력 필요';
  const permit = inp.approval === '건축허가';
  const count = (x) => (x === null ? none() : given(x));

  /* 주차 판정: 조례를 확인하지 못했으면 적합으로 판정하지 않는다. 법령 기준에도 못 미치는 사업계획승인은 부적합이 확실하다 */
  const parkSt = (() => {
    const st = lower(parkPlan, parkLegal);
    if (st === 'need') return st;
    if (pkq.state === 'none' && permit) return 'hold';
    if (st === 'ng') {
      return gfaEst || parkPlan >= pkq.floor + parkShop ? 'hold' : 'ng'; // floor보다 적으면 어느 해석으로도 부적합
    }
    if (shopUnsure) return 'hold';
    if (['over', 'max'].includes(pkq.state)) return st;
    if (pkq.state === 'sure') return parkHi !== null && parkPlan < parkHi + parkShop ? 'hold' : st;
    return pkq.state === 'two' && !pkq.loose && pkq.alt !== null && parkPlan >= pkq.alt + parkShop ? 'ok' : 'hold';
  })();
  /* 장애인전용 주차: 법정 주차대수 × 조례 비율(2~4%), 끝수 올림, 10대 미만 제외 */
  const disIn = V(inp.disRatio, '장애인전용 주차 비율'), disR = pick(disIn, auto.disRatio.law ? null : auto.disRatio.v, null);
  const pd = V(p.dis, '장애인전용 주차대수'), unsureBase = pkq.state !== 'sure' || shopUnsure;
  /* 법정대수가 두 값 사이면 작은 쪽에 못 미칠 때만 부적합으로 본다. 큰 쪽을 채우면 어느 해석으로도 적합하다 */
  const legalLow = parkLegal === null ? null : (pkq.floor ?? parkHousing) + parkShop, disLow = (r) => (legalLow < 10 ? 0 : ceil((legalLow * r) / 100));
  const dis = parkLegal === null ? { req: has ? '법정 주차대수 필요' : wait, plan: count(pd), unit: '대', st: 'need' }
    : parkLegal < 10 ? { req: '법정 주차 10대 미만', reqSrc: '법령', plan: count(pd), unit: '대', st: 'na' }
    : disR.v ? { req: `${ceil((parkLegal * disR.v) / 100)}대 이상 (${disR.v}%)`, reqSrc: disR.src, plan: count(pd), unit: '대', min: ceil((parkLegal * disR.v) / 100), st: ((x) => (x === 'ok' && unsureBase) || (x === 'ng' && pd >= disLow(disR.v)) ? 'hold' : x)(lower(pd, ceil((parkLegal * disR.v) / 100))), note: unsureBase ? '법정 주차대수가 확정되지 않아 판정을 보류함' : legalLow < parkLegal ? '법정 주차대수의 큰 쪽 값으로 계산함' : '' }
    : { req: `${ceil(parkLegal * 0.02)}~${ceil(parkLegal * 0.04)}대 이상 (2~4%)`, reqSrc: '법령', plan: count(pd), unit: '대', min: ceil(parkLegal * 0.02), st: pd === null ? 'need' : pd < disLow(2) ? 'ng' : pd >= ceil(parkLegal * 0.04) && !unsureBase ? 'ok' : 'hold', note: auto.disRatio.law ? auto.disRatio.note : '조례 비율 확인필요' };
  /* 환경친화적 자동차 전용주차구역: 총주차대수의 5%(16개 시·도 조례 확인), 끝수 반올림(시행령 제18조의6제3항) */
  const evIn = V(inp.evRatio, '전기차 전용주차 비율'), pe = V(p.ev, '전기차 전용주차대수'), evCars = parkPlan ?? parkLegal;
  if (evIn !== null && evIn < 5) errs.push('전기차 전용주차 비율: 신축은 5% 이상이어야 합니다 (시행령 제18조의6제1항)');
  const evReq = evCars === null ? null : half((evCars * Math.max(evIn ?? 5, 5)) / 100);
  const ev = !has ? { req: wait, plan: count(pe), unit: '대', st: 'need' }
    : N < 100 ? { req: '100세대 미만', reqSrc: '법령', plan: count(pe), unit: '대', st: 'na', note: '시·군 주택 조례의 전기차 구획 기준은 따로 확인필요' }
    : evCars === null ? { req: '주차대수 필요', plan: count(pe), unit: '대', st: 'need' }
    : evCars < 50 ? { req: '총주차 50대 미만', reqSrc: '법령', plan: count(pe), unit: '대', st: 'na' }
    : { req: `${evReq}대 이상 (${Math.max(evIn ?? 5, 5)}%)`, reqSrc: evIn ? '직접 입력' : inp.sido ? '조례' : '법령 하한', plan: count(pe), unit: '대', min: evReq, st: pe === null ? 'need' : pe < evReq ? 'ng' : (evIn || inp.sido) && parkPlan !== null ? 'ok' : 'hold',
      note: [parkPlan === null ? '계획 주차대수가 없어 법정대수로 계산함' : '', evIn || inp.sido ? '' : '시·도를 고르면 조례 비율로 판정함', '끝수는 반올림함. 충전시설도 같은 비율 이상 필요', !permit && pkq.P?.ev ? `시·군 주택 조례의 전기차 구획(${pkq.P.ev})은 따로 확인필요` : ''].filter(Boolean).join('. ') };
  /* 승강기 */
  const stairs = V(p.stairs, '계단실 수'), stairs3 = V(p.stairs3, '3세대 이상 계단실 수'), pl = V(p.lift, '승용승강기 대수'), la = V(p.liftArea, '6층 이상 거실면적');
  const lift = (() => {
    const b = { plan: count(pl), unit: '대', reqSrc: '법령' };
    if (!(up > 0)) return { ...b, req: '층수 입력 필요', reqSrc: '', st: 'need' };
    if (up < 6) return { ...b, req: '6층 미만', st: 'na' };
    const high = up >= 10 ? '10층 이상: 비상용 승강기 구조와 화물용 승강기(겸용 가능) 필요' : '';
    if (permit) {
      if (total.hi !== null && total.hi < 2000) return { ...b, req: '연면적 2,000㎡ 미만', st: 'na', note: '「건축법」 제64조제1항' };
      if (!la) return { ...b, req: '6층 이상 거실면적 입력 필요', reqSrc: '', st: 'hold', note: '「건축법」 제64조와 설비기준규칙 별표 1의2로 산정함' };
      const r = 1 + Math.max(0, ceil((la - 3000) / 3000));
      /* 16인승 이상은 2대로 보므로 입력 대수의 2배에도 못 미칠 때만 부적합이 확실하다 */
      return { ...b, req: `${r}대 이상`, min: r, st: pl === null ? 'need' : pl * 2 < r ? 'ng' : 'hold', note: '전체 거실면적을 한 동으로 보고 계산함. 동별로 나누면 늘어날 수 있어 확인필요. 16인승 이상은 2대로 봄. 높이 31m를 넘으면 비상용 승강기를 추가함' };
    }
    if (inp.coreType === '복도형') {
      if (!has) return { ...b, req: wait, st: 'need' };
      const r = 1 + Math.max(0, Math.floor((N - 100) / 80));
      return { ...b, req: `${r}대 이상`, min: r, st: pl === null ? 'need' : pl < r ? 'ng' : 'hold', note: ['전체 세대를 한 동으로 보고 계산함. 동별로 나누어 확인필요', high].filter(Boolean).join('. ') };
    }
    if (!stairs) return { ...b, req: '계단실 수 입력 필요', reqSrc: '', st: 'need', note: high };
    if (stairs3 !== null && stairs3 > stairs) errs.push('3세대 이상 계단실 수: 전체 계단실 수보다 큽니다');
    const two = up >= 22, lo = stairs + (two ? stairs3 ?? 0 : 0), hi = stairs + (two ? stairs3 ?? stairs : 0);
    return { ...b, min: lo, req: lo === hi ? `${lo}대 이상` : `${lo}~${hi}대 이상`, st: pl === null ? 'need' : pl < lo ? 'ng' : pl >= hi ? 'ok' : 'hold',
      note: [lo === hi ? '' : '22층 이상은 한 층 3세대 이상 계단실마다 2대. 해당 계단실 수를 넣으면 확정됨', '대수만 비교함. 탑승인원 확인필요', high].filter(Boolean).join('. ') };
  })();
  /* 공개공지 */
  const openR = V(inp.openRatio, '공개공지 비율'), po = V(p.open, '공개공지 면적');
  const open = openR ? { req: site > 0 ? `${f((site * openR) / 100)}㎡ 이상 (${openR}%)` : '대지면적 입력 필요', reqSrc: '직접 입력', plan: count(po), unit: '㎡', min: site > 0 ? (site * openR) / 100 : null, st: lower(po, site > 0 ? (site * openR) / 100 : null) }
    : (() => {
      const O = auto.open, shop = shopUp.v + shopDn.v, big = shop >= (O?.size || 5000);
      const b = { plan: count(po), unit: '㎡', reqSrc: O ? '조례' : '법령' }, plus = '지구단위계획에 공개공지가 지정되어 있으면 비율을 넣어 비교';
      if (!O) return { ...b, req: '공동주택·근린생활시설은 법령에 열거된 용도가 아님', st: shop > 0 ? 'hold' : 'na', note: `건축 조례 확인필요. ${plus}` };
      if (O.kind === 'ask') return { ...b, req: '조례 별표 확인 필요', st: 'hold', note: `${O.art}가 대상과 면적을 ${O.size}에 맡김. 별표 원문 확인필요` };
      if (O.kind === 'tall' && !(up < O.size)) return { ...b, req: up > 0 ? '16층 이상이면 대상' : '지상층수 입력 필요', st: up > 0 ? 'hold' : 'need', note: `${O.art}가 16층 이상인 건축물을 대상으로 정함. 비율은 조례와 허가권자 확인 후 입력` };
      if ((O.kind === 'shop' && big) || (O.kind === 'mix' && shop > 0)) return { ...b, req: O.kind === 'mix' ? '근생·주상복합 5,000㎡ 이상이면 대상' : `근생 ${f(O.size, 0)}㎡ 이상이면 대상`, st: 'hold', note: `근거: ${O.art}. 비율은 조례를 확인해 입력` };
      return { ...b, req: O.kind === 'none' ? '조례 대상 용도에 공동주택·근생 없음' : '대상 규모 미만', st: 'na', note: `근거: ${O.art}. ${plus}` };
    })();
  /* 교통영향평가: 복합용도는 (용도별 연면적 ÷ 대상규모)의 합이 1 이상이면 대상. 근생은 대상규모가 작은 제1종 기준을 쓴다 */
  const traffic = (() => {
    const area = inp.trafficArea, R = trafficRule(inp.sido, inp.si, area), sh = shopUp.v + shopDn.v;
    const b = { plan: total, unit: '㎡', reqSrc: R.src && !R.law ? '조례' : '법령' };
    if (area === '해당 없음') return { ...b, req: '도시교통정비지역·교통권역 밖', reqSrc: '직접 입력', st: 'na' };
    const idx = (k, z) => (total[k] - sh) / z.apt + sh / z.shop, one = R.list.length === 1;
    const req = `아파트 ${R.list.map((z) => `${f(z.apt, 0)}㎡${one || !z.name ? '' : `(${z.name})`}`).join(' 또는 ')} 이상이면 대상`;
    const note = [R.src ? `근거: ${R.src}` : '시·도를 고르면 조례를 반영함. 조례로 법령 규모의 절반까지 대상을 넓힐 수 있음', sh ? '근생이 있어 복합용도 산식(영 별표 1 제2호나목)으로 합산함' : '', sh && R.noShop ? '근생 대상규모는 법령 값을 씀. 조례 별표 확인필요' : '',
      one ? '' : inp.sido === '경기도' ? '대지가 읍·동인지 면인지 고르면 확정됨' : '대상 지역 구분을 고르면 더 정확히 판정함'].filter(Boolean).join('. ');
    if (total.v === null) return { ...b, req, st: 'need', note };
    /* 시·도를 고르지 않았으면 법령 규모의 절반(영 제13조의2제7항제1호의 하한)에 못 미쳐야 대상이 아님이 확실하다 */
    const safe = R.src && !(sh && R.noShop) ? 1 : 0.5;
    return { ...b, req, note, st: R.list.every((z) => idx('lo', z) >= 1) && (R.src || area) ? 'duty' : R.list.every((z) => idx('hi', z) < safe) ? 'na' : 'hold' };
  })();
  const avg = has ? EX / N : 0, off = [avg < SAMPLE.ex[0] || avg > SAMPLE.ex[1] ? `평균 전용면적 ${f(avg, 1)}㎡` : '', up > 0 && (up < SAMPLE.up[0] || up > SAMPLE.up[1]) ? `최고 ${up}층` : ''].filter(Boolean).join(', ');
  const outside = (st) => (st === 'est' && off ? 'hold' : st), offNote = (x) => (x.src === '추정' && off ? `${off}은 추정 실적의 범위(평균 전용 ${SAMPLE.ex.join('~')}㎡, ${SAMPLE.up.join('~')}층) 밖이라 추정값만으로 판정하지 않음. 면적을 입력하세요` : '');
  const hMax = V(inp.heightMax, '최고높이 한도') || null, hPlan = hMax ? V(String(inp.height ?? '').replace(/\s*(m|M|미터)$/, ''), '최고높이') || null : null;
  /* 일조·채광: 배치가 있어야 판단할 수 있어 계산하지 않는다. 적용될 수 있으면 따로 확인하도록 보류로 남긴다 */
  const sun = (() => {
    const b = { plan: none(), unit: '', reqSrc: '법령' }, north = /일반$/.test(inp.zone);
    if (!has && !(shop > 0)) return { ...b, req: wait, reqSrc: '', st: 'need' };
    if (!inp.zone) return { ...b, req: '용도지역 선택 필요', reqSrc: '', st: 'need', note: '이 프로그램은 일조·채광 높이제한을 계산하지 않음' };
    const what = [north ? '정북일조' : '', has ? '채광·동 사이 거리' : ''].filter(Boolean), other = inp.zone === '기타';
    if (!what.length && !other) return { ...b, req: '정북일조는 전용·일반주거지역, 채광은 공동주택만 해당', st: 'na' };
    return { ...b, req: `${what.join(', ') || '정북일조'} 따로 확인`, st: 'hold',
      note: ['이 프로그램은 계산하지 않음. 용적률이 적합해도 이 제한 때문에 그 규모가 나오지 않을 수 있음', other ? '전용주거지역이면 정북일조도 적용되고, 일반상업·중심상업지역의 공동주택은 채광 제한에서 제외됨' : ''].filter(Boolean).join('. ') };
  })();
  const checks = [
    { id: 'bcr', name: '건폐율', law: 'bcr', req: bcrLim.v ? `${f(bcrLim.v)}% 이하` : '한도 입력 필요', reqSrc: bcrLim.src, plan: bcr, unit: '%', ...((z) => ({ st: outside(z.st), max: z.max, edge: z.edge, note: [z.note, offNote(bcr)].filter(Boolean).join('. ') }))(zoned(bcr, bcrLim, zl.bcr)) },
    { id: 'far', name: '용적률', law: 'far', req: farLim.v ? `${f(farLim.v)}% 이하` : '한도 입력 필요', reqSrc: farLim.src, plan: far, unit: '%', ...((z) => ({ st: outside(z.st), max: z.max, edge: z.edge, note: [z.note, offNote(far)].filter(Boolean).join('. ') }))(zoned(far, farLim, zl.far)) },
    ...(hMax ? [{ id: 'height', name: '최고높이', law: 'height', req: `${f(hMax)}m 이하`, reqSrc: '직접 입력', plan: count(hPlan), unit: 'm', max: hMax, st: upper(count(hPlan), hMax) }] : []),
    { id: 'sun', name: '일조·채광 높이제한', law: 'sun', ...sun },
    { id: 'park', name: '주차대수', law: inp.approval === '건축허가' ? 'parkPermit' : 'park', req: parkLegal === null ? (has ? '지역 입력 필요' : wait) : pkq.state === 'none' ? `조례 확인필요 (법령 기준 ${f(parkLegal, 0)}대)` : pkq.state === 'over' && !pkq.split ? `${f(parkLegal, 0)}대 이상 (조례 값, 확인필요)` : pkq.split ? `${f(parkLegal, 0)}대 이상 (${pkq.state === 'over' ? '조례 값, ' : ''}${pkq.split.loName}하면 ${f(pkq.split.lo + parkShop, 0)}대, 확인필요)` : pkq.state === 'max' ? `${f(parkLegal, 0)}대 이상 (큰 쪽 값, 확인필요)` : `${f(parkLegal, 0)}대 이상`, reqSrc: pkq.src, plan: parkPlan === null ? none() : given(parkPlan), unit: '대', min: parkLegal, st: parkSt,
      note: parkHousing === null ? '' : [`${pkq.text}. ${parkArea === null ? '' : `면적기준 ${f(parkArea)}, `}세대기준 ${f(parkUnit, 1)}${pkq.r.mult > 1 ? ` (배수 적용 전)` : ''}${pkq.r.sum ? `, 평형마다 큰 값을 더하면 ${f(pkq.r.sum, 1)}` : ''} → 공동주택 ${parkHousing}대, 근생 ${parkShop}대`, gfaEst ? `시설면적에 추정값이 있어 상한은 ${parkHi}대` : '', pkq.by ? `근거: ${pkq.by}` : '', pkq.split ? `평형이 섞인 단지: ${pkq.split.why}. 공동주택은 ${pkq.split.loName}하면 ${pkq.split.lo}대, ${pkq.split.hiName}하면 ${pkq.split.hi}대라 큰 쪽으로 계산함. 허가권자 확인필요` : '', PARK_NOTE[pkq.state](pkq.alt, pkq.why, pkq.low), pkq.low !== null && pkq.state === 'sure' ? `행정시를 규정 제27조 표의 시지역으로 보고 계산함. 그 밖의 지역으로 보면 ${pkq.low}대. 지역구분 확인필요` : '', (permit || shop > 0) && (!inp.zone || inp.zone === '기타') ? pkq.P?.area : '', permit || shop > 0 ? pkq.P?.always : '', N > 0 && shopRaw >= 0.5 && shopRaw < 1 ? '근생은 1대에 못 미치지만 주택과 합한 총주차대수가 1대 이상이라 0.5대부터 1대로 봄(「주차장법 시행령」 별표 1 비고 제6호, 법제처 해석례 15-0777). 주택과 다른 동에 있으면 허가권자 확인필요' : '', shopUnsure ? '근생 주차는 법령 값(시설면적 200㎡당 1대)으로 계산함. 조례 확인필요' : '', inp.sido === JNGJ ? '지역구분은 특별법 제11조제10항에 따라 종전 광주광역시·전라남도 기준을 적용함. 국토교통부의 별도 결정이 있는지 확인필요' : ''].filter(Boolean).join('. ') },
    { id: 'dis', name: '장애인전용 주차', law: 'dis', ...dis },
    { id: 'ev', name: '전기차 전용주차', law: 'ev', ...ev },
    { id: 'land', name: '조경면적', law: 'land', req: landReq === null ? '비율 입력 필요' : `${f(landReq)}㎡ 이상 (${landLim.v}%)`, reqSrc: landLim.src, plan: pv.land === null ? none() : given(pv.land), unit: '㎡', min: landReq, st: ((x) => (x === 'ng' && !lr && auto.landPlanRatio.law ? 'hold' : x))(lower(pv.land, landReq)), note: lr ? '' : [auto.landPlanRatio.v && !auto.landPlanRatio.law ? '' : auto.landPlanRatio.note, auto.landPlanRatio.v && total.v !== null && total.lo < auto.min ? `조례 비율은 연면적 ${f(auto.min, 0)}㎡ 이상 기준. 이보다 작으면 비율이 낮아질 수 있어 확인필요` : auto.landPlanRatio.v ? auto.landPlanRatio.note : ''].filter(Boolean).join('') },
    { id: 'office', name: '관리사무소 등', law: 'office', req: !has ? wait : officeReq === null ? '50세대 미만' : `${f(officeReq)}㎡ 이상`, reqSrc: '법령', plan: pv.office === null ? none() : given(pv.office), unit: '㎡', min: officeReq, st: has && officeReq === null ? 'na' : lower(pv.office, officeReq) },
    { id: 'comm', name: '주민공동시설', law: 'comm', req: !has ? wait : commReq === null ? '100세대 미만' : `${f(commReq)}㎡ 이상`, reqSrc: cfIn !== null ? '직접 입력' : cf === null || cf === 100 ? '법령' : '조례', plan: pv.comm === null ? none() : given(pv.comm), unit: '㎡', min: commReq, st: has && commReq === null ? 'na' : commSt, note: [cf === null && commReq !== null ? '조례로 4분의 1 범위에서 가감할 수 있어 확인필요' : '', pv.comm !== null && commDn.src === '입력' && pv.comm > commUp.v + commDn.v + 1e-6 ? '계획면적이 부대복리시설 합계보다 큼. 실외 시설 부지면적 포함 여부 확인' : ''].filter(Boolean).join('. ') },
    { id: 'kind', name: '필수 주민공동시설', law: 'commKind', req: !has ? wait : kinds.length ? kinds.join(', ') : '150세대 미만', reqSrc: '법령', plan: none(), unit: '', st: !has ? 'need' : !kinds.length ? 'na' : missing.length ? 'need' : 'ok', note: missing.length ? `미확인: ${missing.join(', ')}` : '' },
    { id: 'road', name: '진입도로 폭', law: 'road', req: has ? `${roadWidth(N)}m 이상` : wait, reqSrc: '법령', plan: pv.roadW === null ? none() : given(pv.roadW), unit: 'm', min: has ? roadWidth(N) : null, st: lower(pv.roadW, has ? roadWidth(N) : null) },
    { id: 'lift', name: '승용승강기', law: 'lift', ...lift },
    { id: 'open', name: '공개공지', law: 'open', ...open },
    { id: 'traffic', name: '교통영향평가', law: 'traffic', ...traffic },
    { id: 'green', name: '친환경주택', law: 'green', req: !permit ? '에너지 절약계획 제출' : '사업계획승인 대상 아님', reqSrc: '법령', plan: none(), unit: '', st: permit ? 'na' : has ? 'duty' : 'need', note: permit ? '' : '성능기준 충족 여부는 판정하지 않음' },
  ];

  /* 서로 맞지 않는 입력값: 경고하고, 그 값에 기댄 항목은 적합으로 두지 않는다. 부적합은 그대로 둔다 */
  const warns = [], doubt = (ids, text) => { warns.push(text); checks.forEach((c) => { if (ids.includes(c.id) && ['ok', 'est'].includes(c.st)) { c.st = 'hold'; c.note = ['입력값 확인필요(위 경고 참고)', c.note].filter(Boolean).join('. '); } }); };
  if (bldg.src === '입력' && up > 0 && above.v !== null && bldg.v * up < above.lo * 0.95) doubt(['bcr', 'far'], `건축면적 ${f(bldg.v)}㎡ × 지상 ${up}층 = ${f(bldg.v * up)}㎡로 지상연면적 ${f(above.v)}㎡에 못 미칩니다. 건축면적, 층수, 세대수를 확인하세요`);
  if (parkDn.src === '입력' && parkPlan !== null) {
    const inside = parkPlan - parkUpCars, room = parkDn.v + (parkUpCars ? 0 : parkUp.v);
    if (inside > 0 && room < inside * STALL) doubt(['park'], `주차장 ${f(room)}㎡에 ${f(inside, 0)}대를 넣을 수 없습니다. 주차구획만 ${f(inside * STALL)}㎡가 필요합니다(일반형 2.5m × 5.0m, 「주차장법 시행규칙」 제3조). 지상에 대는 차가 있으면 지상 주차대수를 넣고, 기계식이면 따로 확인하세요`);
  }
  const odd = (x, base, [lo, hi]) => x.src === '입력' && base > 0 && (x.v < (base * lo) / 3 || x.v > base * hi * 3);
  const share = (k) => [Math.min(EST[k].v[0], EST[k].small[0]), Math.max(EST[k].v[2], EST[k].small[2])], far3 = '로 실적과 3배 넘게 다릅니다. 입력값을 확인하세요';
  if (has && odd(core, EX, share('core'))) doubt(['far', 'bcr'], `계단·복도(코어) 합계가 전용면적의 ${f((core.v / EX) * 100, 1)}%${far3}`);
  T.filter((t) => odd(t.wall, t.ex, share('wall'))).forEach((t) => doubt(['far', 'bcr'], `${t.name || '이름 없는 타입'} 벽체공용이 전용면적의 ${f((t.wall.v / t.ex) * 100, 1)}%${far3}`));
  if (hPlan && up > 0 && hPlan < up * 2.2) doubt(['height'], `최고높이 ${f(hPlan)}m는 지상 ${up}층에 비해 낮습니다(한 층에 ${f(hPlan / up)}m). 높이와 층수를 확인하세요`);

  /* 한도에 바짝 붙은 입력값: 판정은 그대로 두고 재확인을 표시한다 */
  checks.forEach((c) => {
    if (c.st !== 'ok' || c.plan.src !== '입력') return;
    const lim = c.edge ?? c.max ?? (c.unit === '㎡' ? c.min : null); if (!(lim > 0)) return;
    const room = Math.abs(lim - c.plan.v); if (room > lim * NEAR) return;
    const pctUnit = c.unit === '%', q = pctUnit ? (room * site) / 100 : room, u = pctUnit ? '㎡' : c.unit;
    c.near = `기준까지 ${q < 1e-6 ? '여유 없음' : `${q < 0.001 ? '0.001 미만' : f(q, 3)}${u} 남음`}. 반올림이나 작은 면적 변경에도 뒤집힐 수 있어 재확인 필요`;
  });

  /* 조례가 근거인 항목은 그 조례 원문을 함께 보인다 */
  checks.forEach((c) => { if (auto.text[c.id]?.text) c.ord = auto.text[c.id]; });

  /* 자체 검산: 서로 다른 경로로 구한 값이 맞는지 본다 */
  const audit = [];
  if (total.v !== null) {
    const byUse = supply.v + commUp.v + commDn.v + mech.v + parkDn.v + parkUp.v + shop;
    audit.push({ name: '용도별 합계 = 전체연면적', diff: byUse - total.v, tol: 1e-4 });
    audit.push({ name: '전체연면적 − 계약면적 합계 = 근린생활시설', diff: total.v - contract.v - shop, tol: 1e-4 });
    const perUnit = rows.reduce((s, r) => s + r.contract * r.n, 0);
    audit.push({ name: '타입별 계약면적 합 = 계약면적 합계 (4자리 절삭분 이내)', diff: perUnit - contract.v, tol: N * 1e-4 + 1e-3 });
    audit.forEach((x) => { x.ok = Math.abs(x.diff) <= x.tol; });
  }
  if (site > 0 && bldg.v > site) errs.push('건축면적이 대지면적보다 큽니다');
  if (farOut.v + parkUp.v > above.v && above.v !== null) errs.push('용적률 제외면적이 지상연면적보다 큽니다');

  const pk0 = parking({ ...inp, pkU85: '', pkO85: '', pkMin: '', pkMin60: '', pkMin30: '', pkMinOver: '' }, [], {}, false), autoPk = { ...pk0.terms, text: pk0.text };
  const P = pkq.P, basis = { region: pkq.region, regionName: pkq.tb?.name || '', den, ordChecked: ord?.zchk || ord?.chk || '', ordPend: ord?.pend || '', parkText: pkq.text, parkState: pkq.state, parkSrc: pkq.src, parkChecked: P?.chk || '', park: P, hasPark: !!P,
    terms: pkq.terms, tb: pkq.tb, disR,
    ordNote: !ord?.note || /주차|null|pk /.test(ord.note) ? '' : ord.note.length >= 60 ? `${ord.note}… (자료가 잘려 있음. 조례 원문 확인필요)` : ord.note, ordFar: ord?.far?.src || '', ordBcr: ord?.bcr?.src || '', ordLand: auto.landPlanRatio.src, ordShop: auto.shopDenom.src, ordDis: auto.disRatio.src, ordComm: auto.commFactor.src, auto: { ...auto, pkU85: { v: autoPk.u85 ?? null, src: autoPk.text }, pkO85: { v: autoPk.o85 ?? null, src: autoPk.text } }, hasOrd: !!ord };
  basis.std = STD.map(([key, label, unit]) => {
    const own = num(inp[key]), x = basis.auto[key] || { v: null, src: '' };
    return { key, label, unit, own: own > 0, v: own > 0 ? own : x.v, auto: x.v, ref: x.src || '', law: !!x.law && key !== 'landPlanRatio', note: key === 'openRatio' ? open.note : x.note || '' };
  });
  return { errs, warns, N, EX, site, up, types: T, rows, wall, core, supply, commUp, commDn, mech, parkDn, parkUp, shopUp, shopDn, etc, pk, above, below, total, farArea, bldg, bcr, far, contract,
    bcrLim, farLim, landLim, landReq, officeReq, commReq, parkArea, parkUnit, parkSum: pkq.r?.sum ?? null, parkMode: pkq.r?.mode ?? 'all', parkSplit: pkq.split, parkMult: pkq.r?.mult ?? 1, parkLaw: pkq.law, parkHousing, parkShop, parkLegal, parkPlan, parkPlanHousing: pp, parkPlanShop: ps, pv, kinds, checks, audit, basis,
    parkPerCar: parkDn.src === '입력' && parkPlan ? parkDn.v / parkPlan : null };
}

/** 구버전(V2.x) JSON을 새 입력으로 옮긴다. 층별 동구성은 코어 합계로 환산한다. */
export function fromV2(o) {
  const pj = o.proj || {}, z = o.zone || {}, b = o.bld || {}, m = o.asm || {};
  const zone = { '1일': '1종일반', '2일': '2종일반', '3일': '3종일반', 준주: '준주거' }[z.zoneId] || '';
  const areas = Object.fromEntries((o.cores || []).map((c) => [c.k, num(c.area) || 0]));
  let core = 0;
  (o.blocks || []).forEach((k) => { (k.cores?.length ? k.cores : [k.core1 || 'A', ...(k.s3 || k.s4 ? [k.core2 || 'B'] : [])]).forEach((c) => { core += (areas[c] || 0) * (num(k.floors) || num(b.up) || 0) * (num(k.count) ?? 1); }); });
  const s = (x) => (x === undefined || x === null ? '' : String(x));
  return { ...BLANK, name: s(pj.name), addr: s(pj.addr || pj.detail), ...newRegion(s(pj.sido), s(pj.si)), zone, road: s(pj.road), site: s(o.site?.area), up: s(b.up), down: s(b.down),
    bcrPlan: s(z.bcr), farPlan: s(z.farMax || z.farAllow || z.farBase), landPlanRatio: s(m.landRatio || z.landRatio),
    types: (o.types || []).map((t, i) => ({ id: i + 1, grp: '분양', name: s(t.name), ex: s(t.area), n: s(t.units), wall: s(t.wall) })),
    a: { ...BLANK.a, core: core ? String(round(core)) : '', bldg: b.areaMode === 'auto' ? '' : s(b.areaManual), shopUp: s(m.retail) },
    p: { ...BLANK.p, park: s(m.planned) }, pkU85: s(m.ordU85), pkO85: s(m.ordO85), shopDenom: s(m.retailDenom) };
}
