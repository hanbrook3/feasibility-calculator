import test from 'node:test';
import assert from 'node:assert/strict';
import { BLANK, calc } from '../src/engine.js';
import { finance, stdCost, transRule } from '../src/finance.js';
import { SIDO_SGG } from '../src/regions.js';

const A = { bldg: '1800', core: '4000', commUp: '200', commDn: '700', mech: '300', parkDn: '9000' };
const T = (...r) => r.map(([ex, n, grp = '분양', price = ''], i) => ({ id: i, grp, name: `T${i}`, ex: String(ex), n: String(n), wall: '7', price }));
const make = (o = {}) => ({ ...BLANK, sido: '경기도', si: '안산시', zone: '2종일반', site: '10000', up: '20', types: T([84, 200]), ...o, a: { ...BLANK.a, ...A, ...o.a }, f: { ...BLANK.f, ...o.f } });
const run = (o) => { const i = make(o); return finance(i, calc(i)); };
const F = { price: '2000', land: '300', build: '600' };
const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} ≠ ${b}`);
const rate = (m, k) => m.rates.find((r) => r.k === k);

test('빈 입력: 이익을 내지 않고 필요한 값을 알려 준다', () => {
  const m = finance(BLANK, calc(BLANK)); assert.equal(m.used, false); assert.equal(m.ready, false);
  const p = run({ f: { price: '2000' } }); assert.equal(p.ready, false); assert.deepEqual(p.need.map(([k]) => k), ['토지비', '공사비']);
});
test('손계산과 일치', () => {
  const m = run({ f: { ...F, design: '20', sell: '5', admin: '10', reserve: '3', loan: '200', rate: '6', months: '30', fee: '1', other: '7' } }), v = m.v;
  // 공급 (84+7)×200+4000 = 22,200㎡, 전체 32,400㎡
  const S = 22200, G = 32400, rev = (S * 0.3025 * 2000) / 1e4, bd = (G * 0.3025 * 600) / 1e4;
  near(v.revenue, rev); near(v.build, bd); near(v.landTax, 13.8); near(v.buildTax, (bd + 20) * 0.0296); assert.equal(v.school, 0);
  near(v.trans, (S * 1118.8 * 0.04 * 0.5) / 1e5); near(v.interest, 30); near(v.fee, 2); near(v.reserve, bd * 0.03); near(v.sell, rev * 0.05);
  near(v.profit, rev - (300 + 13.8 + bd + 20 + bd * 0.03 + (bd + 20) * 0.0296 + v.trans + rev * 0.05 + 10 + 30 + 2 + 7));
  assert.deepEqual(m.skipped, []);
});
test('손익분기 분양가를 넣으면 이익이 0', () => {
  const o = { types: T([84, 200], [59, 150]), f: { ...F, sell: '5' } }, m = run(o);
  near(run({ ...o, f: { ...o.f, price: String(m.v.even) } }).v.profit, 0, 1e-6);
});
test('민감도 표의 가운데는 이익, 가장자리는 값을 바꿔 계산한 결과', () => {
  const m = run({ f: F }); near(m.sens.rows[2][2], m.v.profit); near(m.sens.rows[4][0], run({ f: { ...F, price: '2200', build: '540' } }).v.profit);
});
test('직접 입력이 자동값보다 우선하고 0도 인정한다', () => {
  const m = run({ f: { ...F, landTax: '0', transRate: '0', buildTax: '3.16' } }); assert.equal(m.v.landTax, 0); assert.equal(m.v.trans, 0); near(m.v.buildTax, m.v.build * 0.0316); assert.ok(rate(m, 'landTax').own);
});
test('학교용지부담금은 300세대부터, 임대 매각분은 빼고', () => {
  assert.equal(rate(run({ types: T([84, 299]) }), 'school').auto, 0); assert.equal(rate(run({ types: T([84, 300]) }), 'school').auto, 0.4);
  const m = run({ types: T([84, 250], [59, 50, '임대']), f: { ...F, rentPrice: '1000' } }); near(m.v.school, m.v.sale * 0.004); assert.ok(m.v.rentSale > 0);
});
test('광역교통시설부담금: 조례 부과율과 대상 지역', () => {
  assert.deepEqual(transRule('서울특별시', '강남구').rate, [2, 2, 4]); assert.deepEqual(transRule('경기도', '김포시').rate, [4, 4, 4]); assert.ok(transRule('경기도', '김포시').law);
  assert.deepEqual(transRule('인천광역시', '검단구').rate, [2, 3, 4]); assert.deepEqual(transRule('경상남도', '창녕군').rate, [1, 1, 1]);
  assert.equal(transRule('경상남도', '함안군').rate, null); assert.equal(transRule('제주특별자치도', '제주시').rate, null); assert.equal(transRule('', ''), null);
  assert.deepEqual(transRule('대구광역시', '중구', true).rate, [2, 2, 2]); assert.deepEqual(transRule('대구광역시', '중구').rate, [1, 1.5, 2]);
  for (const [s, l] of Object.entries(SIDO_SGG)) for (const g of l) assert.ok(transRule(s, g).src, `${s} ${g}`);
  const m = run({ types: T([84, 100], [59, 100, '임대']), f: { ...F, rentPrice: '1000' } }), S = m.types[0]; // 국민주택규모 이하 임대는 제외
  near(m.v.trans, S.n * calc(make({ types: T([84, 100], [59, 100, '임대']) })).rows[0].supply * 1118.8 * 0.04 * 0.5 / 1e5);
  assert.equal(run({ approval: '건축허가', f: F }).v.trans, 0); assert.ok(run({ approval: '건축허가', a: { shopUp: '500' }, f: { ...F, shopPrice: '3000' } }).v.trans > 0);
});
test('표준건축비 구간', () => { assert.equal(stdCost(5, 40), 1126.7); assert.equal(stdCost(6, 41), 1226.1); assert.equal(stdCost(20, 60), 1119.3); assert.equal(stdCost(21, 60.1), 1138.4); });
test('추정 면적이면 이익도 범위로 나오고 기본값을 포함한다', () => {
  const m = run({ a: { core: '', parkDn: '', commUp: '', commDn: '', mech: '' }, f: F }), p = m.get('profit'); assert.ok(m.ready); assert.equal(p.src, '추정'); assert.ok(p.lo < p.v && p.v < p.hi);
});
test('빠뜨린 비용과 반쪽 대출 조건을 알린다', () => {
  assert.deepEqual(run({ f: F }).skipped.map(([k]) => k), ['설계·감리비', '판매비', '일반관리비', '예비비', '금융비용']);
  const m = run({ f: { ...F, loan: '100' } }); assert.equal(m.ready, false); assert.deepEqual(m.need.map(([k]) => k), ['대출 금리', '대출 기간']); assert.ok(run({ f: { ...F, loan: '0' } }).ready);
  assert.equal(run({ f: { ...F, land: '-1' } }).ready, false); assert.equal(run({ types: T([84, 200, '분양', 'abc']), f: F }).ready, false);
});
test('근생이 있으면 근생 분양가를 요구한다', () => { const m = run({ a: { shopUp: '500' }, f: F }); assert.deepEqual(m.need.map(([k]) => k), ['근생 분양가']); });
