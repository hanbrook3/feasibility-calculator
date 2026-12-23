/* 설계개요 계산 엔진 (화면과 분리된 순수 함수)
   원칙 1. 모든 값은 출처를 가진다: 입력 / 추정 / 없음
   원칙 2. 추정값은 하한·상한을 함께 계산하고, 범위가 한도에 걸치면 판정하지 않는다
   원칙 3. 비워 둔 계획값을 법정값으로 채워 '적합'이라고 하지 않는다 */
import ORD from './ordinances.json' with { type: 'json' };
import { PARK_TABLE, parkRegion, roadWidth, requiredFacilities } from './law.js';

export const num = (v) => {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/[,\s㎡]/g, '');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
};
/* 부동소수 오차로 끝수가 한 대 늘어나는 것을 막는다 */
export const ceil = (x) => Math.ceil(Math.round(x * 1e8) / 1e8);
export const trunc4 = (x) => Math.trunc(Math.round(x * 1e8) / 1e4) / 1e4;
export const round = (x, d = 4) => { const p = 10 ** d; return Math.round((x + Number.EPSILON) * p) / p; };

/* 추정계수 [하한, 기본, 상한]: 사업승인 완료 3개 단지실적에서 산출. 표본이 적어 초기 검토용으로만 쓴다. */
export const EST = {
  wall: { v: [0.0886, 0.092, 0.0978], unit: '전용면적 대비', label: '벽체공용' },
  core: { v: [0.220, 0.240, 0.252], unit: '전용면적 대비', label: '계단·복도(코어)' },
  comm: { v: [2.5, 3.1, 3.9], unit: '㎡/세대', label: '부대복리시설' },
  mech: { v: [0.7, 1.2, 2.1], unit: '㎡/세대', label: '기계실·전기실' },
  park: { v: [35.9, 40.5, 46.6], unit: '㎡/대', label: '지하주차장' },
  bldg: { v: [1.6, 1.95, 2.2], unit: '× (지상연면적 ÷ 최고층수)', label: '건축면적' },
};

export function ordinance(sido, si) {
  const wide = ORD[`${sido}|*`] || ORD[`${sido}|${sido}`];
  const exact = ORD[`${sido}|${si}`];
  return wide || exact ? { ...(wide || {}), ...(exact || {}) } : null;
}

/** 공동주택 주차기준 선택. 부설주차장 조례가 사업계획승인 대상을 제외하는 경우가 있어 인허가 유형을 따진다. */
function parkRule(approval, pk, tb) {
  if (!pk) return { rule: null, kind: 'none' };
  if (approval === '건축허가') return { rule: pk, kind: 'permit' };
  if (pk.apr === 'law') return { rule: null, kind: 'law' };
  if (pk.apr) return { rule: pk.apr, kind: 'permit' };
  const strict = tb && ((pk.u85 && pk.u85 < tb.u85) || (pk.o85 && pk.o85 < tb.o85));
  return strict ? { rule: pk, kind: 'unsure' } : { rule: null, kind: 'none' };
}
const PARK_NOTE = {
  none: () => '. 조례 강화 여부 확인필요',
  permit: () => '',
  law: () => '. 조례상 사업계획승인 대상은 규정 제27조 적용',
  unsure: (n) => `. 조례 강화기준이 사업계획승인 대상에도 적용되는지 확인필요${n ? ` (법령만 적용하면 ${n}대)` : ''}`,
};

export const BLANK = {
  approval: '사업계획승인', pkMin: '', pkMin60: '',
  name: '', addr: '', sido: '', si: '', zone: '', zoneText: '', use: '공동주택(아파트) 및 부대복리시설', road: '', struct: '철근콘크리트', height: '',
  site: '', up: '', down: '',
  bcrPlan: '', farPlan: '', landPlanRatio: '', pkU85: '', pkO85: '', shopDenom: '', commFactor: '',
  types: [{ id: 1, grp: '분양', name: '', ex: '', n: '', wall: '' }],
  a: { bldg: '', core: '', commUp: '', commDn: '', mech: '', parkDn: '', parkUp: '', shopUp: '', shopDn: '', farOut: '' },
  p: { park: '', parkShop: '', office: '', comm: '', land: '', roadW: '', guard: '', parkUpCars: '' },
  fac: {},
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
const est = (k, base, note) => { const [a, b, c] = EST[k].v; return { lo: a * base.lo, v: b * base.v, hi: c * base.hi, src: '추정', note }; };
const sum = (...xs) => {
  if (xs.some((x) => x.src === '없음')) return none();
  return { lo: xs.reduce((s, x) => s + x.lo, 0), v: xs.reduce((s, x) => s + x.v, 0), hi: xs.reduce((s, x) => s + x.hi, 0),
    src: xs.some((x) => x.src === '추정') ? '추정' : '입력' };
};
const scale = (x, k) => (x.src === '없음' ? none() : { ...x, lo: x.lo * k, v: x.v * k, hi: x.hi * k });

/* 판정: ok 적합 / ng 부적합 / est 추정상 적합 / hold 판단 보류 / need 입력 필요 / na 해당 없음 */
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
  const ord = ordinance(inp.sido, inp.si);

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
  T.forEach((t) => { t.wall = t.wallIn !== null ? given(t.wallIn) : est('wall', given(t.ex)); });
  const wall = has ? sum(...T.map((t) => scale(t.wall, t.n))) : none();

  /* 면적 항목 */
  const item = (raw, label, f) => { const n = V(raw, label); return n !== null ? given(n) : f(); };
  const zero = (raw, label) => { const n = V(raw, label); return given(n ?? 0); };
  const core = item(a.core, '계단·복도(코어) 합계', () => (has ? est('core', exR) : none()));
  const shopUp = zero(a.shopUp, '근생 지상'), shopDn = zero(a.shopDn, '근생 지하');
  const parkUp = zero(a.parkUp, '지상 주차장'), farOut = zero(a.farOut, '용적률 제외면적');
  const cu = V(a.commUp, '부대복리 지상'), cd = V(a.commDn, '부대복리 지하');
  let commUp, commDn;
  if (cu !== null || cd !== null) { commUp = given(cu ?? 0); commDn = given(cd ?? 0); }
  else if (has) { const c = est('comm', given(N)); /* 실적상 지상 비율 21~38% */ commUp = { ...c, lo: c.lo * 0.21, v: c.v * 0.3, hi: c.hi * 0.38 }; commDn = { ...c, lo: c.lo * 0.62, v: c.v * 0.7, hi: c.hi * 0.79 }; }
  else { commUp = none(); commDn = none(); }
  const mech = item(a.mech, '기계실·전기실', () => (has ? est('mech', given(N)) : none()));

  /* 법정 주차 */
  const region = parkRegion(inp.sido, inp.si), tb = region ? PARK_TABLE[region] : null;
  const iu = V(inp.pkU85, '주차 원단위(85㎡ 이하)'), io = V(inp.pkO85, '주차 원단위(85㎡ 초과)');
  const pick = (own, o, base) => (own ? { v: own, src: '직접 입력' } : o ? { v: o, src: '조례' } : base ? { v: base, src: '법령' } : { v: null, src: '없음' });
  const im = V(inp.pkMin, '세대당 최소 주차'), im60 = V(inp.pkMin60, '세대당 최소 주차(60㎡ 이하)');
  const { rule, kind } = parkRule(inp.approval, ord?.pk, tb);
  const u85 = pick(iu, rule?.u85, tb?.u85), o85 = pick(io, rule?.o85, tb?.o85);
  const min = pick(im, rule?.unitMin, 1), min60 = pick(im60, rule ? rule.min60 ?? 1 : null, 0.7);
  let parkArea = null, parkMin = null, parkHousing = null, parkAlt = null;
  if (has) {
    parkMin = T.reduce((s, t) => s + t.n * (t.ex <= 60 ? min60.v : min.v), 0);
    /* 조례 강화기준의 적용 여부가 불확실하면 법령만으로 산정한 대수를 함께 보인다 */
    if (kind === 'unsure' && tb) parkAlt = ceil(Math.max(T.reduce((s, t) => s + (t.ex * t.n) / (t.ex <= 85 ? tb.u85 : tb.o85), 0), T.reduce((s, t) => s + t.n * (t.ex <= 60 ? 0.7 : 1), 0)));
    const need = [T.some((t) => t.ex <= 85) && !u85.v, T.some((t) => t.ex > 85) && !o85.v].some(Boolean);
    if (!need) {
      parkArea = T.reduce((s, t) => s + (t.ex * t.n) / (t.ex <= 85 ? u85.v : o85.v), 0);
      parkHousing = ceil(Math.max(parkArea, parkMin));
    }
  }
  const denIn = V(inp.shopDenom, '근생 주차기준'), den = pick(denIn, ord?.rt?.v, 200);
  const shop = shopUp.v + shopDn.v, shopRaw = shop / den.v;
  const parkShop = shopRaw < 1 ? 0 : Math.floor(Math.round(shopRaw * 1e8) / 1e8 + 0.5);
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
  const bcrLim = pick(bp, ord?.bcr?.[inp.zone], null), farLim = pick(fp, ord?.far?.[inp.zone], null);
  const lr = V(inp.landPlanRatio, '조경 비율'), landLim = pick(lr, ord?.land?.v, null);
  const cf = V(inp.commFactor, '주민공동시설 조례 가감률');
  if (cf !== null && (cf < 75 || cf > 125)) errs.push('주민공동시설 조례 가감률: 법령 범위(75~125%)를 벗어났습니다');

  /* 법규 항목 */
  const officeReq = N >= 50 ? Math.min(100, 10 + (N - 50) * 0.05) : null;
  const commReq = N >= 100 ? (N < 1000 ? N * 2.5 : 500 + N * 2) * ((cf ?? 100) / 100) : null;
  const landReq = site > 0 && landLim.v ? (site * landLim.v) / 100 : null;
  const kinds = requiredFacilities(N), missing = kinds.filter((k) => !inp.fac?.[k]);
  const pv = { office: V(p.office, '관리사무소'), comm: V(p.comm, '주민공동시설'), land: V(p.land, '조경면적'), roadW: V(p.roadW, '진입도로 폭') };
  const f = (x, d = 2) => (x === null ? '' : x.toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const wait = '세대 타입 입력 필요';
  const checks = [
    { id: 'bcr', name: '건폐율', law: 'bcr', req: bcrLim.v ? `${f(bcrLim.v)}% 이하` : '한도 입력 필요', reqSrc: bcrLim.src, plan: bcr, unit: '%', st: upper(bcr, bcrLim.v) },
    { id: 'far', name: '용적률', law: 'far', req: farLim.v ? `${f(farLim.v)}% 이하` : '한도 입력 필요', reqSrc: farLim.src, plan: far, unit: '%', st: upper(far, farLim.v) },
    { id: 'park', name: '주차대수', law: 'park', req: parkLegal === null ? (has ? '지역 입력 필요' : wait) : `${f(parkLegal, 0)}대 이상`, reqSrc: u85.src, plan: parkPlan === null ? none() : given(parkPlan), unit: '대', st: lower(parkPlan, parkLegal),
      note: parkHousing === null ? '' : `면적기준 ${f(parkArea)} / 세대기준 ${f(parkMin, 1)} 중 큰 값 올림 ${parkHousing}대, 근생 ${parkShop}대${[iu, io].some((x) => x !== null) ? '' : PARK_NOTE[kind](parkAlt)}` },
    { id: 'land', name: '조경면적', law: 'land', req: landReq === null ? '비율 입력 필요' : `${f(landReq)}㎡ 이상 (${landLim.v}%)`, reqSrc: landLim.src, plan: pv.land === null ? none() : given(pv.land), unit: '㎡', st: lower(pv.land, landReq) },
    { id: 'office', name: '관리사무소 등', law: 'office', req: !has ? wait : officeReq === null ? '50세대 미만' : `${f(officeReq)}㎡ 이상`, reqSrc: '법령', plan: pv.office === null ? none() : given(pv.office), unit: '㎡', st: has && officeReq === null ? 'na' : lower(pv.office, officeReq) },
    { id: 'comm', name: '주민공동시설', law: 'comm', req: !has ? wait : commReq === null ? '100세대 미만' : `${f(commReq)}㎡ 이상`, reqSrc: cf === null ? '법령' : '조례', plan: pv.comm === null ? none() : given(pv.comm), unit: '㎡', st: has && commReq === null ? 'na' : lower(pv.comm, commReq), note: [cf === null && commReq !== null ? '조례 가감(4분의 1 범위) 여부 확인필요' : '', pv.comm !== null && commDn.src === '입력' && pv.comm > commUp.v + commDn.v + 1e-6 ? '계획면적이 부대복리시설 합계보다 큼. 실외 시설 부지면적 포함 여부 확인' : ''].filter(Boolean).join('. ') },
    { id: 'kind', name: '필수 주민공동시설', law: 'commKind', req: !has ? wait : kinds.length ? kinds.join(', ') : '150세대 미만', reqSrc: '법령', plan: none(), unit: '', st: !has ? 'need' : !kinds.length ? 'na' : missing.length ? 'need' : 'ok', note: missing.length ? `미확인: ${missing.join(', ')}` : '' },
    { id: 'road', name: '진입도로 폭', law: 'road', req: has ? `${roadWidth(N)}m 이상` : wait, reqSrc: '법령', plan: pv.roadW === null ? none() : given(pv.roadW), unit: 'm', st: lower(pv.roadW, has ? roadWidth(N) : null) },
  ];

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

  const basis = { region, regionName: tb?.name || '', u85, o85, den, ordChecked: ord?.chk || '', min, min60, ordApr: ord?.pk?.aprSrc || '', ordNote: !ord?.note ? '' : ord.note.length >= 60 ? `${ord.note}… (자료가 잘려 있음. 조례 원문 확인필요)` : ord.note, ordPk: ord?.pk?.src || '', ordFar: ord?.far?.src || '', ordBcr: ord?.bcr?.src || '', ordLand: ord?.land?.src || '', ordShop: ord?.rt?.src || '', hasOrd: !!ord };
  return { errs, N, EX, site, up, types: T, rows, wall, core, supply, commUp, commDn, mech, parkDn, parkUp, shopUp, shopDn, etc, pk, above, below, total, farArea, bldg, bcr, far, contract,
    bcrLim, farLim, landLim, landReq, officeReq, commReq, parkArea, parkMin, parkHousing, parkShop, parkLegal, parkPlan, parkPlanHousing: pp, parkPlanShop: ps, pv, kinds, checks, audit, basis,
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
  return { ...BLANK, name: s(pj.name), addr: s(pj.addr || pj.detail), sido: s(pj.sido), si: s(pj.si), zone, road: s(pj.road), site: s(o.site?.area), up: s(b.up), down: s(b.down),
    bcrPlan: s(z.bcr), farPlan: s(z.farMax || z.farAllow || z.farBase), landPlanRatio: s(m.landRatio || z.landRatio),
    types: (o.types || []).map((t, i) => ({ id: i + 1, grp: '분양', name: s(t.name), ex: s(t.area), n: s(t.units), wall: s(t.wall) })),
    a: { ...BLANK.a, core: core ? String(round(core)) : '', bldg: b.areaMode === 'auto' ? '' : s(b.areaManual), shopUp: s(m.retail) },
    p: { ...BLANK.p, park: s(m.planned) }, pkU85: s(m.ordU85), pkO85: s(m.ordO85), shopDenom: s(m.retailDenom) };
}
