import test from 'node:test';
import assert from 'node:assert/strict';
import { BLANK, calc } from '../src/engine.js';
import { MAX_TRY, gap, gate, shrink } from '../src/gate.js';
import { finance } from '../src/finance.js';
import { buildWorkbook } from '../src/excel.js';
import { market, parseDeals, toSupply } from '../src/market.js';

const A = { bldg: '1800', core: '4000', commUp: '200', commDn: '700', mech: '300', parkDn: '9000' };
const F = { price: '2000', land: '300', build: '600', loan: '0' };
const make = (o = {}) => ({ ...BLANK, sido: '경상남도', si: '함안군', zone: '2종일반', site: '10000', up: '20', bcrPlan: '60', farPlan: '250', landPlanRatio: '15', types: [{ id: 1, grp: '분양', name: 'A', ex: '84', n: '200', wall: '7', price: '' }], ...o, a: { ...BLANK.a, ...A, ...o.a }, p: { ...BLANK.p, ...o.p }, f: { ...BLANK.f, ...F } });
const chk = (d, id) => d.checks.find((c) => c.id === id);
const sheets = (i, d) => buildWorkbook(i, d, 't', finance(i, d)).worksheets.map((w) => w.name);

test('일부러 넘긴 안: 넘친 양을 ㎡로 보이고 멈춘다', () => {
  const i = make({ farPlan: '200' }), d = calc(i), c = chk(d, 'far'); // 지상 22,400㎡, 용적률 224%
  assert.equal(c.st, 'ng'); assert.equal(gap(c, d.site).text, '용적률 산정 연면적 2,400.00㎡ 초과');
  const g = gate(i, d); assert.equal(g.open, false);
  assert.equal(gate({ ...i, gateOk: g.sign }, d).open, false, '부적합은 확인으로 넘길 수 없다');
  assert.ok(!sheets(i, d).includes('사업수지')); assert.ok(finance(i, d).ready);
});
test('허용 200%에 201.5%인 안도 멈춘다', () => {
  const i = make({ farPlan: '200', a: { core: '1750' } }), d = calc(i); assert.ok(Math.abs(d.far.v - 201.5) < 1e-9);
  assert.equal(gate(i, d).open, false); assert.match(gap(chk(d, 'far'), d.site).text, /150\.00㎡ 초과/);
});
test('줄인 안은 한도 안에 들고 원래 입력은 바뀌지 않는다', () => {
  const i = make({ farPlan: '200' }), before = JSON.stringify(i), s = shrink(i);
  assert.ok(s.ok); assert.ok(s.log.length <= MAX_TRY); assert.ok(s.d.far.v <= 200); assert.ok(s.d.N >= 170, `너무 많이 줄임 ${s.d.N}`); assert.equal(JSON.stringify(i), before);
});
test('추정 면적이면 범위의 위쪽까지 한도 안에 들 때까지 줄인다', () => {
  const s = shrink(make({ farPlan: '200', a: { bldg: '', core: '', commUp: '', commDn: '' } })); assert.ok(s.ok); assert.ok(s.d.far.hi <= 200 + 1e-6);
});
test('높이는 m로 보이고 층수를 줄인다', () => {
  const i = make({ height: '61m', heightMax: '50' }), d = calc(i); assert.equal(gap(chk(d, 'height'), d.site).text, '높이 11.00m 초과');
  const s = shrink(i); assert.ok(s.ok); assert.equal(s.d.up, 16); assert.ok(+s.inp.height <= 50); assert.ok(Math.abs(s.d.bcr.v - d.bcr.v) < 0.3);
  assert.equal(chk(calc(make({ heightMax: '50' })), 'height').st, 'need'); assert.equal(chk(calc(make()), 'height'), undefined);
});
test('3번 줄여도 넘치면 멈추고 그 사실을 알린다', () => {
  const s = shrink(make({ farPlan: '100', a: { shopUp: '12000' } })); assert.equal(s.ok, false); assert.ok(s.log.length <= MAX_TRY); assert.ok(s.log.at(-1).left.length);
  const t = shrink(make({ farPlan: '150', types: make().types, a: { commUp: '14900' } })); assert.ok(t.log.length <= MAX_TRY);
});
test('미확인 값이 있으면 멈추고, 확인하면 넘어가되 새 미확인이 생기면 다시 멈춘다', () => {
  const i = make(), d = calc(i), g = gate(i, d); assert.equal(g.bad.length, 0); assert.ok(g.ask.length); assert.equal(g.open, false);
  const ok = { ...i, gateOk: g.sign }; assert.ok(gate(ok, d).open); assert.ok(sheets(ok, d).includes('사업수지'));
  const j = { ...ok, sido: '', si: '' }; assert.equal(gate(j, calc(j)).open, false);
});
test('추정 면적: 범위 전체가 넘으면 확인으로 넘길 수 없고, 일부만 넘으면 새로 확인받는다', () => {
  const est = { a: { core: '', commUp: '' } }, i = make({ ...est, farPlan: '400' }), ok = { ...i, gateOk: gate(i, calc(i)).sign }; assert.ok(gate(ok, calc(ok)).open);
  const far = calc(i).far; assert.ok(far.hi > far.lo);
  const all = { ...ok, farPlan: String(Math.floor(far.lo) - 5) }, a = gate(all, calc(all)); assert.equal(a.open, false); assert.ok(a.bad.some((c) => c.id === 'far')); assert.equal(gate({ ...all, gateOk: a.sign + ',far:over,far:hold' }, calc(all)).open, false);
  const part = { ...ok, farPlan: String((far.v + far.hi) / 2) }, p = gate(part, calc(part)); assert.equal(p.open, false); assert.deepEqual(p.fresh.map((c) => c.id), ['far']); assert.ok(gate({ ...part, gateOk: p.sign }, calc(part)).open);
});
test('모자란 양도 대·㎡·m로 보인다', () => {
  const d = calc(make({ p: { land: '1400', roadW: '5', park: '100', parkShop: '0' } }));
  assert.equal(gap(chk(d, 'land'), d.site).text, '100.00㎡ 부족'); assert.equal(gap(chk(d, 'road'), d.site).text, '1.00m 부족'); assert.match(gap(chk(d, 'park'), d.site).text, /^\d+대 부족$/);
});

const line = (i, p, o = '') => `- 2026-11-${String(i + 1).padStart(2, '0')} 가상동 1 예시 ${i + 1}층 2021년 준공 전용 50㎡ ${p}만원 (㎡당 1만원), 중개거래${o}`;
test('시세: 중위값, 해제 거래 제외, 10건 미만은 보이지 않음', () => {
  const L = [...Array(9)].map((_, i) => line(i, 50000)), a = parseDeals(['아파트 매매 실거래가: 시·군·구 1, 계약월 202611 — 맞는 거래 30건(해제 1건 포함), 최근 것부터 20건', ...L, line(20, 500000), line(21, 1, ' [해제된 거래 26.12.07]')].join('\n'));
  const r = market(a); assert.equal(r.n, 10); assert.equal(r.off, 1); assert.equal(r.cut, 30); assert.equal(r.bands[0].med, 1000); assert.equal(r.bands[0].mean, 1900); assert.equal(r.bands[1].med, null);
  assert.equal(market(parseDeals(L.join('\n'))).bands[0].med, null); assert.equal(market({ rows: [] }), null); assert.equal(market(null), null);
  assert.equal(market({ ...a, rows: [...a.rows, ...a.rows] }).n, 10, '두 번 넣어도 겹치지 않는다');
});
test('시세: 공개시스템 표(CSV, 탭)를 읽는다', () => {
  const H = ['NO', '시군구', '번지', '단지명', '전용면적(㎡)', '계약년월', '계약일', '거래금액(만원)', '동', '층', '건축년도', '해제사유발생일', '거래유형'];
  const V = ['1', '가상시 가상동', '1', '예시, 1단지', '84.9', '202611', '3', '84,900', '101', '5', '2020', '-', '중개거래'];
  for (const [j, qt] of [[',', (x) => `"${x}"`], ['\t', (x) => x]]) { const r = parseDeals(['안내문', H.map(qt).join(j), V.map(qt).join(j)].join('\r\n')); assert.equal(r.rows.length, 1); assert.deepEqual([r.rows[0].ex, r.rows[0].price, r.rows[0].date, r.rows[0].built, r.rows[0].off], [84.9, 84900, '2026-11-03', 2020, false]); }
});
test('시세는 분양가에 들어가지 않고 이 계획의 전용률로만 환산한다', () => {
  const i = make({ mk: { rows: [...Array(10)].map((_, k) => ({ date: '2026-11-01', name: 'a', floor: k, built: 2020, ex: 50, price: 50000 })), at: 't', src: 's' } }), d = calc(i);
  assert.equal(finance(i, d).v.sale, finance(make(), d).v.sale); assert.ok(Math.abs(toSupply(1000, d) - (1000 * 16800) / 22200 / 0.3025) < 1e-9);
});
