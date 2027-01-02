import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { calc, BLANK, fromV2, ceil, trunc4 } from '../src/engine.js';
import { parkRegion, roadWidth, requiredFacilities } from '../src/law.js';
import { SIDO_SGG, newRegion } from '../src/regions.js';
import PARK from '../src/parking.json' with { type: 'json' };
import BLD from '../src/building.json' with { type: 'json' };
import ORD from '../src/ordinances.json' with { type: 'json' };
import { APT, zoneLimit } from '../src/farapt.js';

const make = (o = {}) => ({ ...BLANK, sido: '경상남도', si: '함안군', site: '10000', up: '20', bcrPlan: '60', farPlan: '250', landPlanRatio: '15', ...o, a: { ...BLANK.a, ...o.a }, p: { ...BLANK.p, ...o.p } });
const T = (...r) => r.map(([ex, n, wall = '7'], i) => ({ id: i, grp: '분양', name: `T${i}`, ex: String(ex), n: String(n), wall: String(wall) }));
const chk = (d, id) => d.checks.find((c) => c.id === id);
const FULL = { bldg: '1800', core: '4000', commUp: '200', commDn: '700', mech: '300', parkDn: '9000', shopUp: '300' };

test('빈 입력: 어떤 항목도 적합으로 나오지 않는다', () => {
  const d = calc(BLANK);
  assert.ok(d.checks.every((c) => !['ok', 'est'].includes(c.st)));
  assert.equal(d.total.v, null);
});
test('계획값을 비우면 적합이 아니라 입력 필요 (구버전 오류 재발 방지)', () => {
  const d = calc(make({ types: T([84, 200]) }));
  for (const id of ['park', 'land', 'office', 'comm', 'kind', 'road']) assert.equal(chk(d, id).st, 'need', id);
});
test('면적 산식: 손계산과 일치', () => {
  const d = calc(make({ types: T([84, 100], [59, 100]), a: FULL }));
  assert.equal(d.EX, 14300); assert.equal(d.wall.v, 1400);
  assert.equal(d.supply.v, 19700);
  assert.equal(d.above.v, 20200); assert.equal(d.below.v, 10000); assert.equal(d.total.v, 30200);
  assert.ok(Math.abs(d.far.v - 202) < 1e-9); assert.equal(d.bcr.v, 18);
  assert.equal(d.rows[0].core, trunc4((4000 * 84) / 14300));
  assert.equal(chk(d, 'far').st, 'ok'); assert.ok(d.audit.every((a) => a.ok));
});
test('지상 주차장은 용적률에서 빠지고 지상연면적에는 들어간다', () => {
  const d = calc(make({ types: T([84, 100]), a: { ...FULL, parkUp: '500' } }));
  assert.ok(Math.abs(d.above.v - d.farArea.v - 500) < 1e-9); assert.ok(d.audit.every((a) => a.ok));
});
test('법정주차: 면적기준과 세대기준 중 큰 값, 끝수 올림', () => {
  // 군지역 1/110, 1/85: 100㎡×110세대/85 = 129.41 → 130 (세대기준 110)
  assert.equal(calc(make({ types: T([100, 110]) })).parkHousing, 130);
  // 59㎡ 239세대: 0.7×239=167.3 → 168, 면적 59×239/110=128.2
  assert.equal(calc(make({ types: T([59, 239]) })).parkHousing, 168);
  // 60㎡는 '이하'에 포함
  assert.equal(calc(make({ types: T([60, 10]) })).parkHousing, 7);
  assert.equal(ceil(0.7 * 10 + 1e-12), 7);
});
test('근생 주차: 주택과 합한 총대수가 1대 이상이면 0.5대부터 1대 (별표 1 비고 제6호, 해석례 15-0777)', () => {
  const s = (a) => calc(make({ types: T([84, 100]), shopDenom: '100', a: { shopUp: String(a) } })).parkShop;
  assert.deepEqual([s(0), s(49), s(50), s(99), s(100), s(149), s(150), s(249)], [0, 0, 1, 1, 1, 1, 2, 2]);
  // 서울 건축허가: 주택 7대 + 근생 0.5대 이상 = 8대
  const d = (a) => calc(make({ sido: '서울특별시', si: '종로구', approval: '건축허가', shopDenom: '', types: T([65, 7]), a: { shopUp: String(a) } }));
  assert.deepEqual([66, 67, 133, 134].map((a) => [d(a).parkHousing, d(a).parkShop, d(a).parkLegal]), [[7, 0, 7], [7, 1, 8], [7, 1, 8], [7, 1, 8]]);
  assert.match(chk(d(67), 'park').note, /15-0777/); assert.doesNotMatch(chk(d(134), 'park').note, /15-0777/);
});
test('추정 범위가 한도에 걸치면 판단을 보류하고, 입력이면 경계값까지 적합', () => {
  const h = calc(make({ types: T([84, 200, 7]), farPlan: '225' }));
  assert.equal(h.far.src, '추정'); assert.ok(h.far.lo < 225 && h.far.hi > 225); assert.equal(chk(h, 'far').st, 'hold');
  const d = calc(make({ types: T([84, 100], [59, 100]), a: FULL, farPlan: '202' }));
  assert.equal(chk(d, 'far').st, 'ok');
  assert.equal(chk(calc(make({ types: T([84, 100], [59, 100]), a: FULL, farPlan: '201.9' })), 'far').st, 'ng');
});
test('일조·채광: 계산하지 않음을 항목으로 알린다', () => {
  const st = (zone, o = {}) => chk(calc(make({ zone, types: T([84, 200]), a: { ...BLANK.a, ...FULL }, ...o })), 'sun');
  for (const z of ['1종일반', '2종일반', '3종일반']) { assert.equal(st(z).st, 'hold'); assert.match(st(z).req, /정북일조, 채광/); }
  assert.equal(st('준주거').st, 'hold'); assert.doesNotMatch(st('준주거').req, /정북/);
  assert.match(st('기타').note, /일반상업/);
  assert.equal(st('').st, 'need');
  const shop = { types: [], a: { ...BLANK.a, shopUp: '300' } };
  assert.equal(st('준주거', shop).st, 'na'); assert.match(st('2종일반', shop).req, /^정북일조 따로/);
});
test('서로 맞지 않는 입력값은 경고하고 적합으로 두지 않는다', () => {
  const run = (a = {}, p = {}, types = T([84, 200])) => calc(make({ types, a: { ...BLANK.a, ...FULL, ...a }, p: { ...BLANK.p, ...p } }));
  assert.deepEqual(run({}, { park: '300' }).warns, []);
  const b = run({ bldg: '300' }); assert.match(b.warns[0], /건축면적/); assert.equal(chk(b, 'bcr').st, 'hold'); assert.equal(chk(b, 'far').st, 'hold');
  const p = run({ parkDn: '100' }, { park: '300' }); assert.match(p.warns[0], /주차구획/); assert.equal(chk(p, 'park').st, 'hold');
  assert.equal(run({ parkDn: '3750' }, { park: '300' }).warns.length, 0); assert.equal(run({ parkDn: '3749' }, { park: '300' }).warns.length, 1);
  assert.equal(run({ parkDn: '0' }, { park: '300', parkUpCars: '300' }).warns.length, 0);
  const c = run({ core: '1' }); assert.match(c.warns[0], /코어/); assert.equal(chk(c, 'far').st, 'hold');
  const w = run({}, {}, T([84, 200, 84])); assert.ok(w.warns.some((x) => /벽체공용/.test(x))); assert.equal(chk(w, 'far').st, 'ng', '부적합은 경고가 있어도 그대로');
  assert.match(calc(make({ types: T([84, 200]), height: '20', heightMax: '60' })).warns[0], /최고높이/);
  assert.deepEqual(calc(make({ types: T([84, 200]) })).warns, [], '추정값에는 경고하지 않는다');
});
test('한도에 바짝 붙은 값은 재확인을 표시하고 판정은 바꾸지 않는다', () => {
  const at = (bldg) => chk(calc(make({ up: '20', types: T([84, 200]), a: { ...BLANK.a, ...FULL, bldg } })), 'bcr');
  assert.match(at('5999.995').near, /0\.005㎡ 남음/); assert.equal(at('5999.995').st, 'ok');
  assert.match(at('6000').near, /여유 없음/); assert.ok(at('5995').near); assert.equal(at('5990').near, undefined);
  assert.equal(at('6000.1').st, 'ng'); assert.equal(at('6000.1').near, undefined);
});
test('관리사무소·주민공동시설·진입도로 경계', () => {
  const r = (n) => { const d = calc(make({ types: T([84, n]) })); return [d.officeReq, d.commReq]; };
  assert.deepEqual(r(49), [null, null]); assert.deepEqual(r(50), [10, null]);
  assert.deepEqual(r(100), [12.5, 250]); assert.deepEqual(r(999), [57.45, 2497.5]);
  assert.deepEqual(r(1000), [57.5, 2500]); assert.equal(r(2000)[0], 100);
  assert.deepEqual([299, 300, 499, 500, 999, 1000, 1999, 2000].map(roadWidth), [6, 8, 8, 12, 12, 15, 15, 20]);
  assert.deepEqual([149, 150, 300, 500].map((n) => requiredFacilities(n).length), [0, 2, 3, 6]);
});
test('주차 지역구분', () => {
  assert.deepEqual([['서울특별시', ''], ['인천광역시', '강화군'], ['경기도', '김포시'], ['경기도', '양평군'], ['충청북도', '청주시'], ['충청북도', '보은군'], ['경기도', '']].map((x) => parkRegion(...x)),
    ['가', '나', '나', '다', '다', '라', null]);
});
test('한도 우선순위: 지구단위계획 등 직접 입력 > 조례', () => {
  const b = { sido: '경기도', si: '김포시', zone: '2종일반', types: T([84, 100]) };
  assert.equal(calc(make({ ...b, farPlan: '230' })).farLim.v, 230);
  const o = calc(make({ ...b, farPlan: '' })); assert.equal(o.farLim.v, 230); assert.equal(o.farLim.src, '조례');
});
test('용적률: 공동주택이나 지구단위계획구역에 따로 정한 한도를 쓴다', () => {
  const g = (sido, si, zone, far, o = {}) => calc(make({ sido, si, zone, farPlan: '', bcrPlan: '', types: T([84, 100]), site: '10000', up: '20', ...o, a: { ...BLANK.a, commUp: String(Math.max(0, far * 100 - 11100)), core: '2000', bldg: '2000', ...o.a } }));
  const s = (...x) => { const d = g(...x); return [d.farLim.v, chk(d, 'far').st]; };
  // 김포 제3종: 공동주택 250, 지구단위계획구역 280, 정비사업 300. 조건을 모르면 보류
  assert.deepEqual([s('경기도', '김포시', '3종일반', 249), s('경기도', '김포시', '3종일반', 270), s('경기도', '김포시', '3종일반', 301)], [[250, 'ok'], [250, 'hold'], [250, 'ng']]);
  assert.deepEqual(s('경기도', '김포시', '3종일반', 270, { farPlan: '280' }), [280, 'ok']);
  assert.match(chk(g('경기도', '김포시', '3종일반', 270), 'far').note, /지구단위계획구역은 280%/);
  // 부산 제2종은 대지 1천㎡ 초과 시 200, 포천은 승인 대상에만, 인천 준주거는 근생이 함께 있으면 조건부
  assert.deepEqual([s('부산광역시', '해운대구', '2종일반', 210), s('부산광역시', '해운대구', '2종일반', 210, { site: '1000', a: { core: '0' } })[0]], [[200, 'ng'], 220]);
  assert.deepEqual(['사업계획승인', '건축허가'].map((approval) => s('경기도', '포천시', '2종일반', 240, { approval })), [[230, 'hold'], [250, 'ok']]);
  assert.deepEqual([s('인천광역시', '남동구', '준주거', 350), s('인천광역시', '남동구', '준주거', 350, { a: { shopUp: '100' } })], [[300, 'ng'], [300, 'hold']]);
  assert.deepEqual([s('전남광주통합특별시', '서구', '2종일반', 210), s('경기도', '광명시', '2종일반', 245), s('대구광역시', '군위군', '준주거', 260)], [[220, 'hold'], [240, 'hold'], [250, 'hold']]);
  // 부여군 2026-08-25 개정
  assert.deepEqual(['1종일반', '2종일반', '3종일반', '준주거'].map((z) => g('충청남도', '부여군', z, 100).farLim.v), [200, 250, 300, 500]);
  // 따로 정한 한도가 조례의 일반 한도와 어긋나지 않는다
  for (const [k, r] of Object.entries(APT)) for (const kind of Object.keys(r)) for (const z of Object.keys(r[kind])) { const [sido, si] = k.split('|'), base = ORD[k][kind][z]; for (const shop of [0, 1]) for (const permit of [true, false]) { const l = zoneLimit(sido, si, kind, z, base, { site: 5000, shop, permit }); assert.ok(l.ok <= l.v && l.v <= base && l.v <= l.hi && l.why, `${k} ${z}`); } }
});
const cars = (sido, si, approval, types, o = {}) => calc(make({ sido, si, approval, types: T(...types), ...o }));
test('주차 조례: 사업계획승인 대상은 규정, 건축허가 대상은 조례를 따른다', () => {
  const g = (ap) => cars('경기도', '김포시', ap, [[59, 80], [74, 159]]);
  assert.equal(g('사업계획승인').parkHousing, 215); assert.equal(g('건축허가').parkHousing, 236);
  const p = (ap) => cars('경기도', '파주시', ap, [[84, 100]]).parkHousing;
  assert.equal(p('사업계획승인'), 100); assert.equal(p('건축허가'), 130);
  assert.equal(cars('경기도', '부천시', '사업계획승인', [[84, 100]]).parkHousing, 100);
  assert.equal(cars('경기도', '부천시', '건축허가', [[84, 100]]).parkHousing, 120);
});
test('건축허가: 세대당·구간 방식 조례', () => {
  const g = (sido, si, ...t) => cars(sido, si, '건축허가', t).parkHousing;
  assert.equal(g('경상북도', '경산시', [84, 100]), 140);
  assert.equal(g('경상북도', '경산시', [30, 10], [60, 10], [85, 10], [86, 10]), 47); // 7+10.5+14+15=46.5
  assert.equal(g('강원특별자치도', '춘천시', [60, 10], [85, 10], [100, 10]), 45); // 10+15+20
  assert.equal(g('강원특별자치도', '양양군', [110, 10]), 18); // (0.5+110/85)×10=17.94
  assert.equal(g('충청남도', '당진시', [70, 10], [84, 10], [101, 10]), 43); // 10+13.125+19
  assert.equal(g('전북특별자치도', '익산시', [100, 10]), 20); // 100×1.5/75
  assert.equal(g('경기도', '연천군', [29, 10], [30, 10]), 14); // 5+9, 30㎡는 '미만'에 들지 않는다
  assert.equal(g('경기도', '여주시', [84, 101]), 132); // 101×1.3=131.3
  assert.equal(g('강원특별자치도', '홍천군', [84, 100]), 150);
  assert.equal(g('경상남도', '통영시', [59, 10], [60, 10], [120, 10]), 33); // 7+10+16
});
test('사업계획승인: 주택 조례의 강화기준', () => {
  const g = (si, ...t) => cars('경기도', si, '사업계획승인', t).parkHousing;
  assert.equal(g('수원시', [84, 100], [59, 100]), 260); assert.equal(g('구리시', [84, 100]), 120);
  assert.equal(g('용인시', [105, 100]), 180); // 105×1.2/70
  assert.equal(g('안성시', [59, 100]), 100); assert.equal(g('이천시', [84, 100]), 140); assert.equal(g('여주시', [84, 100]), 130);
  assert.equal(cars('전남광주통합특별시', '담양군', '사업계획승인', [[84, 100]]).parkHousing, 120);
});
test('조례나 적용 여부를 확인하지 못했으면 충분해 보여도 적합으로 판정하지 않는다', () => {
  const s = (sido, si, approval, park, o = {}) => chk(cars(sido, si, approval, [[84, 100]], { ...o, p: { park: String(park) } }), 'park').st;
  // 구 광주광역시 주택 조례에 주차 규정이 없음을 확인한 곳
  assert.equal(s('전남광주통합특별시', '북구', '사업계획승인', 500), 'ok');
  // 조례에 공동주택 기준 자체가 없으면 주차장법 시행령 별표 1을 그대로 쓴다
  for (const [a, b] of [['경상북도', '문경시'], ['충청남도', '부여군']]) assert.equal(s(a, b, '건축허가', 500), 'ok', b);
  // 별표에 공동주택이 있으나 대수를 적지 않은 곳: 계획대수가 아무리 많아도 보류. 관할에 확인했으면 판정한다
  for (const [a, b] of [['경상남도', '창녕군']]) {
    assert.equal(s(a, b, '건축허가', 500), 'hold', b); assert.equal(s(a, b, '건축허가', 500, { ordOk: true }), 'ok', b);
  }
  assert.equal(s('경기도', '파주시', '사업계획승인', 500), 'ok');
  assert.equal(s('제주특별자치도', '제주시', '사업계획승인', 500), 'ok');
  assert.equal(s('경기도', '파주시', '사업계획승인', 99), 'ng');
  assert.equal(s('경기도', '파주시', '사업계획승인', 99, { ordOk: true }), 'ng');
  assert.equal(s('경기도', '김포시', '사업계획승인', 100), 'ok');
  // 어느 기준인지 모르는 곳: 둘 다 넘으면 적합, 사이면 보류. 강화 계산식 자체가 미확인이면 항상 보류
  assert.deepEqual([99, 120, 140].map((n) => s('강원특별자치도', '강릉시', '사업계획승인', n)), ['ng', 'hold', 'ok']);
  assert.deepEqual([99, 100, 149, 150].map((n) => s('세종특별자치시', '', '건축허가', n)), ['ng', 'hold', 'hold', 'ok']); // 예정지역이면 세대당 1.5대
  assert.equal(s('전북특별자치도', '정읍시', '사업계획승인', 500), 'hold');
  // 조례 값이 규정의 강화 한도를 넘는 곳: 규정에도 못 미치면 부적합, 조례 값과의 사이는 보류
  for (const [a, b, n] of [['경기도', '수원시', 140], ['경기도', '이천시', 140], ['경기도', '여주시', 130], ['강원특별자치도', '양양군', 150]]) {
    assert.deepEqual([99, 100, n - 1, n].map((x) => s(a, b, '사업계획승인', x)), ['ng', 'hold', 'hold', 'ok'], b);
    assert.match(chk(cars(a, b, '사업계획승인', [[84, 100]]), 'park').req, /확인필요/); assert.match(chk(cars(a, b, '사업계획승인', [[84, 100]]), 'park').note, /강화 한도/);
  }
  // 조례 값을 직접 넣으면 그 값으로 판정한다
  assert.deepEqual([119, 120].map((n) => s('서울특별시', '강남구', '건축허가', n, { pkMin: '1.2' })), ['ng', 'ok']);
});
test('법규검토 엔진 대조로 바뀐 지역', () => {
  const n = (sido, si, ap, ...t) => cars(sido, si, ap, t).parkHousing, st = (sido, si, park, t, o = {}) => chk(cars(sido, si, '사업계획승인', t, { ...o, p: { park: String(park) } }), 'park').st;
  assert.equal(n('경상북도', '경산시', '사업계획승인', [84, 100]), 120); assert.equal(n('경상북도', '경산시', '사업계획승인', [59, 100]), 105);
  assert.equal(n('경상북도', '경산시', '사업계획승인', [130, 100]), 200); // 130/65
  assert.deepEqual([119, 120].map((x) => st('경상북도', '경산시', x, [[84, 100]])), ['ng', 'ok']);
  assert.equal(n('서울특별시', '강남구', '건축허가', [29, 10], [59, 10], [84, 10]), 27); // 평형마다 7+8+12=27. 합계끼리면 규정 산정값 7+7+10=24와 조례 세대당 5+8+10=23 중 24
  assert.equal(n('전남광주통합특별시', '영광군', '사업계획승인', [59, 100], [84, 100], [120, 10]), 240); // 105+120+14.1
  assert.equal(n('전남광주통합특별시', '영광군', '건축허가', [84, 100]), 150);
  assert.equal(n('충청북도', '영동군', '건축허가', [84, 100]), 100);
  // 나주: 면적기준 적용 여부 미확인. 큰 값으로 계산하고 두 값 사이는 보류. 85㎡ 이하만이면 결과가 같아 확정
  const nj = (park, ex) => chk(cars('전남광주통합특별시', '나주시', '건축허가', [[ex, 100]], { p: { park: String(park) } }), 'park');
  assert.equal(n('전남광주통합특별시', '나주시', '건축허가', [114, 100]), 152);
  assert.deepEqual([99, 100, 151, 152].map((x) => nj(x, 114).st), ['ng', 'hold', 'hold', 'ok']); assert.match(nj(100, 114).req, /확인필요/);
  assert.deepEqual([99, 100].map((x) => nj(x, 84).st), ['ng', 'ok']); assert.doesNotMatch(nj(100, 84).req, /확인필요/);
  // 작은 평형과 큰 평형이 섞여도 큰 평형 몫이 빠지지 않는다
  for (const [a, b] of [['충청북도', '음성군'], ['충청북도', '진천군'], ['경상북도', '구미시']]) assert.equal(n(a, b, '건축허가', [59, 100], [84, 100]), 200, b);
  assert.equal(n('경상북도', '안동시', '건축허가', [84, 100], [130, 100]), 294); // 120 + 13,000/75=173.3
  assert.equal(n('전남광주통합특별시', '고흥군', '건축허가', [84, 100], [130, 100]), 253); // 100 + 13,000/85=152.9
  for (const [k, v] of Object.entries(PARK)) for (const r of [v.permit, v.apr, v.aprAlt, v.permitAlt]) if (r?.bands && (!r.base || r.base === 'law')) assert.ok(!r.bands.at(-1).to && !r.bands.at(-1).lt, `${k}: 마지막 구간이 열려 있어야 한다`);
  // 영광: 구간마다 면적기준 합계와 세대기준 합계 중 큰 값을 더한다
  assert.equal(n('전남광주통합특별시', '영광군', '건축허가', [84, 100], [135, 100]), 309); assert.equal(n('전남광주통합특별시', '영광군', '사업계획승인', [84, 100], [135, 100]), 279);
  assert.equal(n('전남광주통합특별시', '영광군', '건축허가', [90, 100], [170, 100]), 350); // 평형마다 150+200. 구간 합계면 26,000/85=305.9 → 306
  // 충남: 60㎡ 이하가 있을 때만 도 주택 조례의 1.0대 원칙이 문제 된다
  assert.deepEqual([69, 70, 99, 100].map((x) => st('충청남도', '천안시', x, [[59, 100]])), ['ng', 'hold', 'hold', 'ok']);
  assert.deepEqual([99, 100].map((x) => st('충청남도', '천안시', x, [[84, 100]])), ['ng', 'ok']);
  // 제주: 지역구분에 따라 달라지는 사이 값은 보류. 95㎡×100: 다목 9,500/75=127, 라목 9,500/85=112
  assert.deepEqual([111, 112, 126, 127].map((x) => st('제주특별자치도', '제주시', x, [[95, 100]])), ['ng', 'hold', 'hold', 'ok']);
  // 근생이 있는데 지역을 고르지 않아 근생 주차 조례를 모르면 보류. 서울은 134㎡당 1대
  const shop = { a: { shopUp: '1000' } };
  assert.equal(chk(cars('서울특별시', '', '사업계획승인', [[84, 100]], { ...shop, p: { park: '500', parkShop: '10' } }), 'park').st, 'hold');
  assert.equal(cars('서울특별시', '강남구', '사업계획승인', [[84, 100]], shop).parkShop, 7);
  assert.equal(chk(cars('경기도', '김포시', '사업계획승인', [[84, 100]], { ...shop, p: { park: '500', parkShop: '10' } }), 'park').st, 'ok');
});
test('평형이 섞인 단지: 비교 단위가 정해지지 않았으면 큰 값으로 계산하고 두 값 사이는 보류', () => {
  const A = '건축허가', B = '사업계획승인', J = '전남광주통합특별시', X = [[59, 100], [135, 100]], Y = [[90, 100], [135, 100]], Z = [[86, 100], [99, 100]];
  for (const [a, b, ap, t, lo, hi] of [
    ['경상남도', '하동군', A, [[29, 9], [100, 8]], 15, 17], ['충청북도', '음성군', A, X, 213, 259], ['경상북도', '구미시', A, X, 243, 280], ['강원특별자치도', '철원군', A, X, 240, 249], ['경기도', '양주시', A, X, 263, 293],
    ['경기도', '이천시', A, X, 293, 333], ['경기도', '이천시', A, Y, 322, 333], ['경기도', '포천시', A, [[86, 100], [135, 100]], 316, 323], ['충청북도', '청주시', A, Y, 375, 395], ['충청남도', '아산시', A, Y, 358, 385], ['충청남도', '당진시', A, Z, 309, 315],
    [J, '영광군', A, Y, 300, 309], ['경기도', '수원시', A, X, 263, 293], ['대구광역시', '중구', A, X, 263, 293], ['경상남도', '김해시', A, X, 243, 280], ['경상남도', '김해시', B, X, 243, 250], ['충청북도', '제천시', A, Z, 247, 252], ['전북특별자치도', '남원시', A, Z, 247, 252],
    ['경기도', '고양시', A, [[84, 100], [135, 100]], 292, 293], [J, '광양시', A, X, 243, 250], ['경상북도', '경산시', B, X, 282, 313], ['경기도', '수원시', B, X, 263, 313]]) {
    const at = (x, o = {}) => chk(cars(a, b, ap, t, { p: { park: String(x) }, ...o }), 'park'), d = cars(a, b, ap, t);
    assert.deepEqual([d.parkSplit.lo, d.parkHousing, ...[lo - 1, lo, hi - 1, hi].map((x) => at(x).st)], [lo, hi, 'ng', 'hold', 'hold', 'ok'], `${b} ${ap}`);
    assert.match(at(lo).req, new RegExp(`합계끼리 비교하면 ${lo}대, 확인필요`)); assert.match(at(lo).note, /정한 문구가 없음/);
    // 허가권자에게 비교 방식을 확인했으면 그 값으로 확정한다
    if (!chk(d, 'park').note.includes('강화 한도')) assert.deepEqual([at(lo - 1, { pkCmp: '합계' }).st, at(lo, { pkCmp: '합계' }).st, at(hi - 1, { pkCmp: '평형' }).st], ['ng', 'ok', 'ng'], `${b} 확인`);
  }
  // 단지 전체 합계로 비교한다고 적은 조례는 한 값으로 확정
  for (const [a, b, n] of [['경기도', '의정부시', 292], ['경기도', '부천시', 292], ['경기도', '동두천시', 292], [J, '순천시', 287], ['경기도', '안양시', 263], ['경기도', '의왕시', 263]]) {
    const d = cars(a, b, A, X); assert.equal(d.parkHousing, n, b); assert.equal(d.parkSplit, null, b);
  }
  // 한 평형이면 어느 지역이든 두 방식이 같다
  for (const [a, l] of Object.entries(SIDO_SGG)) for (const b of l) for (const ap of [A, B]) for (const ex of [29, 59, 84, 101, 135]) assert.equal(cars(a, b, ap, [[ex, 100]]).parkSplit, null, `${a} ${b} ${ap} ${ex}`);
  // 장애인전용 주차: 작은 쪽 법정대수로도 모자랄 때만 부적합. 263×3%=7.9→8, 293×3%=8.8→9
  const dis = (x) => chk(cars('경기도', '수원시', A, X, { disRatio: '3', p: { dis: String(x) } }), 'dis').st;
  assert.deepEqual([7, 8, 9].map(dis), ['ng', 'hold', 'ok']);
});
test('면적 추정: 소형 단지의 높은 벽체·코어 비율도 범위 안에 든다', () => {
  const d = (ex, up, o = {}) => calc(make({ types: T([ex, 300, '']), up: String(up), farPlan: '900', bcrPlan: '90', ...o }));
  const s = d(59, 25), b = d(84, 25), r = (x, y) => [x.lo / y, x.hi / y];
  const within = (v, [lo, hi]) => assert.ok(lo < v && v < hi, `${v}: ${lo}~${hi}`);
  within(0.12, r(s.wall, s.EX)); within(0.28, r(s.core, s.EX)); within(2.3, r(s.bldg, s.above.v / 25)); assert.ok(s.wall.v / s.EX > b.wall.v / b.EX && s.core.v / s.EX > b.core.v / b.EX);
  // 실적 범위 밖이면 한도에 여유가 있어도 추정만으로 적합이라 하지 않는다. 면적을 넣으면 판정한다
  assert.deepEqual([d(59, 25), d(39, 25), d(120, 25), d(84, 8)].map((x) => chk(x, 'far').st), ['est', 'hold', 'hold', 'hold']); assert.match(chk(d(39, 25), 'far').note, /평균 전용면적 39\.0㎡/);
  assert.equal(chk(calc(make({ types: T([39, 300]), up: '25', farPlan: '900', a: { core: '4000', commUp: '100', commDn: '100' } })), 'far').st, 'ok');
});
test('관리지역·섬 지역 조건은 해당할 수 있을 때 비고에 나온다', () => {
  const note = (sido, si, zone, ap = '건축허가') => chk(cars(sido, si, ap, [[84, 100]], { zone }), 'park').note;
  const at = Object.entries(PARK).filter(([, v]) => v.area).map(([k]) => k.split('|')); assert.equal(at.length, 14);
  for (const [a, b] of at) assert.deepEqual(['', '기타', '2종일반', '준주거'].map((z) => /관리지역/.test(note(a, b, z))), [true, true, false, false], b);
  for (const z of ['', '기타', '1종일반', '2종일반', '3종일반', '준주거']) assert.match(note('전남광주통합특별시', '신안군', z), /섬 지역/);
  assert.doesNotMatch(note('강원특별자치도', '양구군', '기타', '사업계획승인'), /관리지역/); // 근생 없는 승인 대상은 규정 제27조만 적용
});
test('주차 자료: 형식과 지역 이름', () => {
  const S = Object.fromEntries(Object.entries(SIDO_SGG));
  for (const [k, v] of Object.entries(PARK)) {
    const [a, b] = k.split('|'); assert.ok(S[a], k); assert.ok(b === '*' || b === '자치구' || S[a].includes(b), k);
    for (const r of [v.permit, v.apr, v.aprAlt].filter((x) => x && x !== 'permit')) {
      assert.ok(r.base || r.bands, k); if (r.base !== 'law' && !r.base) { const l = r.bands.at(-1); assert.ok(!l.to && !l.lt, `${k}: 마지막 구간이 열려 있어야 한다`); }
      let p = 0; (r.bands || []).forEach((x) => { const e = x.lt || x.to || Infinity; assert.ok(e > p && (x.r || x.per), k); p = e; });
    }
    assert.ok(v.name && v.eff, k);
  }
  for (const [a, l] of Object.entries(S)) for (const b of l) for (const ap of ['건축허가', '사업계획승인']) assert.ok(cars(a, b, ap, [[84, 100]]).parkHousing >= 84, `${a} ${b}`);
});
test('2026-07-01 행정구역: 전남광주통합특별시, 인천 새 구', () => {
  assert.ok(SIDO_SGG['전남광주통합특별시'].includes('북구') && !SIDO_SGG['전라남도'] && !SIDO_SGG['광주광역시']);
  for (const g of ['제물포구', '영종구', '검단구', '서해구']) assert.ok(SIDO_SGG['인천광역시'].includes(g), g);
  assert.deepEqual(['북구', '여수시', '담양군'].map((x) => parkRegion('전남광주통합특별시', x)), ['나', '다', '라']);
  assert.deepEqual(newRegion('전라남도', '담양군'), { sido: '전남광주통합특별시', si: '담양군' });
  assert.deepEqual(newRegion('인천광역시', '서구'), { sido: '인천광역시', si: '' });
});
test('장애인전용·전기차 주차', () => {
  const g = (o, n = 100, si = '김포시') => cars('경기도', si, '사업계획승인', [[84, n]], o);
  const pj = cars('경기도', '파주시', '건축허가', [[84, 100]], { p: { dis: '4' } }); assert.match(chk(pj, 'dis').req, /^4대 이상 \(2.5%\)/); assert.equal(chk(pj, 'dis').st, 'ok');
  assert.equal(chk(cars('경기도', '파주시', '건축허가', [[84, 100]], { p: { dis: '3' } }), 'dis').st, 'ng');
  assert.equal(chk(g({}, 9), 'dis').st, 'na');
  assert.equal(chk(g({}, 99), 'ev').st, 'na');
  const e = (ev, park = '130') => chk(g({ p: { park, ev } }), 'ev').st; // 130×5%=6.5 → 7, 128×5%=6.4 → 6 (반올림)
  assert.deepEqual([e(''), e('6'), e('7'), e('5', '128'), e('6', '128')], ['need', 'ng', 'ok', 'ng', 'ok']);
  assert.ok(g({ evRatio: '3' }).errs.some((x) => /전기차/.test(x)));
});
test('주민공동시설: 지역을 고르지 않아 가감률을 모르면 가감 범위 안에서는 보류', () => {
  const g = (comm, o = {}) => chk(calc(make({ si: '', types: T([84, 100]), ...o, p: { comm } })), 'comm').st; // 100세대 × 2.5 = 250㎡, 187.5~312.5
  assert.deepEqual(['187', '187.5', '250', '312', '312.5'].map((x) => g(x)), ['ng', 'hold', 'hold', 'hold', 'ok']);
  assert.deepEqual(['249', '250'].map((x) => g(x, { commFactor: '100' })), ['ng', 'ok']);
});
test('승강기: 계단실형·복도형·22층', () => {
  const l = (o, n = 100, ap = '사업계획승인') => chk(cars('경기도', '김포시', ap, [[84, n]], o), 'lift');
  assert.equal(l({ up: '5' }).st, 'na'); assert.equal(l({}).st, 'need');
  assert.deepEqual(['3', '4'].map((x) => l({ p: { stairs: '4', lift: x } }).st), ['ng', 'ok']);
  assert.deepEqual(['3', '5', '8'].map((x) => l({ up: '22', p: { stairs: '4', lift: x } }).st), ['ng', 'hold', 'ok']);
  assert.match(l({ up: '22', p: { stairs: '4', stairs3: '2' } }).req, /^6대/);
  assert.deepEqual([100, 179, 180, 260].map((n) => parseInt(l({ coreType: '복도형' }, n).req, 10)), [1, 1, 2, 3]);
  assert.equal(l({ p: { stairs: '4', lift: '9' } }, 100, '건축허가').st, 'hold');
  // 건축허가: 거실면적 3,000㎡까지 1대, 넘는 3,000㎡마다 1대. 16인승 이상은 2대로 보므로 절반에 못 미칠 때만 부적합
  const q = (liftArea, lift) => l({ p: { liftArea, lift } }, 100, '건축허가');
  assert.deepEqual(['3000', '3001', '6000', '6001'].map((x) => parseInt(q(x, '').req, 10)), [1, 2, 2, 3]);
  assert.deepEqual(['1', '2', '3'].map((x) => q('6001', x).st), ['ng', 'hold', 'hold']);
});
test('공개공지·교통영향평가·친환경주택', () => {
  const g = (o) => calc(make({ types: T([84, 100]), a: { ...FULL, shopUp: '0' }, ...o }));
  assert.equal(chk(g({}), 'open').st, 'na'); assert.equal(chk(g({ a: FULL }), 'open').st, 'na'); assert.equal(chk(g({ a: FULL, sido: '강원특별자치도', si: '고성군' }), 'open').st, 'na');
  const op = (sido, si, up, shopUp) => chk(g({ sido, si, up, a: { ...FULL, shopUp } }), 'open').st;
  assert.deepEqual([op('강원특별자치도', '원주시', '20', '4999'), op('강원특별자치도', '원주시', '20', '5000'), op('경상북도', '울릉군', '15', '0'), op('경상북도', '울릉군', '16', '0'), op('경상남도', '진주시', '20', '0')], ['na', 'hold', 'na', 'hold', 'na']);
  assert.deepEqual(['499', '500'].map((x) => chk(g({ openRatio: '5', p: { open: x } }), 'open').st), ['ng', 'ok']);
  const big = (parkDn, z) => chk(g({ sido: '경기도', si: '김포시', trafficArea: z, a: { ...FULL, shopUp: '0', parkDn } }), 'traffic').st;
  const rest = g({}).total.v - 9000, at = (n) => String(n - rest);
  // 경기 조례: 1권역 36,000 / 2권역 50,000 / 3권역 90,000. 김포는 읍·동 1권역, 면 2권역
  assert.deepEqual([big(at(35999), '읍·동'), big(at(36000), '읍·동'), big(at(49999), '면'), big(at(50000), '면'), big(at(40000), ''), big(at(50000), ''), big(at(35999), ''), big(at(200000), '해당 없음')], ['na', 'duty', 'na', 'duty', 'hold', 'duty', 'na', 'na']);
  const at2 = (sido, si, n, z = '') => { const o = { sido, si, trafficArea: z, a: { ...FULL, shopUp: '0' } }, r = g(o).total.v - 9000; return chk(g({ ...o, a: { ...o.a, parkDn: String(n - r) } }), 'traffic').st; };
  assert.deepEqual([at2('경기도', '여주시', 89999, '면'), at2('경기도', '여주시', 90000, '면'), at2('대전광역시', '서구', 35999), at2('대전광역시', '서구', 36000), at2('부산광역시', '동구', 50000)], ['na', 'duty', 'na', 'duty', 'duty']);
  // 대상규모를 달리 정한 조례가 없는 곳은 법령 규모(정비지역 60,000), 제주는 조례 45,000
  assert.deepEqual([59999, 60000].map((n) => at2('충청남도', '천안시', n, '정비지역')), ['na', 'duty']);
  assert.deepEqual([44999, 45000].map((n) => at2('제주특별자치도', '제주시', n)), ['na', 'duty']);
  // 복합용도(1권역): 아파트 32,400/36,000 + 근생 750/7,500 = 1.0
  const mix = (sh) => { const b = { ...FULL, shopUp: String(sh) }, r = g({ a: b }).total.v - 9000 - sh; return chk(g({ sido: '경기도', si: '김포시', trafficArea: '읍·동', a: { ...b, parkDn: String(32400 - r) } }), 'traffic').st; };
  assert.deepEqual([mix(750), mix(749)], ['duty', 'na']);
  assert.equal(chk(g({}), 'green').st, 'duty'); assert.equal(chk(g({ approval: '건축허가' }), 'green').st, 'na');
});
test('잘못된 입력은 계산에 넣지 않고 오류로 알린다', () => {
  const d = calc(make({ types: T([84, '10a'], [59, 10]), site: '-5' }));
  assert.equal(d.N, 10); assert.ok(d.errs.length >= 3); assert.equal(d.far.v, null);
});
test('구버전 JSON 가져오기', () => {
  const x = fromV2({ proj: { name: 'A', sido: '경기도', si: '안산시' }, site: { area: '26664.9' }, zone: { zoneId: '준주', bcr: '70', farMax: '476.1' }, bld: { up: '39', areaMode: 'manual', areaManual: '5739.88' },
    types: [{ name: '84A', area: '84.7531', units: '424', wall: '8.3069' }], cores: [{ k: 'A', area: '40' }, { k: 'B', area: '30' }],
    blocks: [{ core1: 'A', core2: 'B', s1: '1', s3: '1', floors: '10', count: '2' }], asm: { planned: '1588', retail: '1500' } });
  assert.equal(x.a.core, '1400'); assert.equal(x.farPlan, '476.1'); assert.equal(x.a.bldg, '5739.88'); assert.equal(calc(x).N, 424);
});

/* 실제 승인 개요 대조. 프로젝트 자료라 공개 저장소에는 넣지 않는다: FEAS_FIXTURES=폴더 npm test */
const dir = process.env.FEAS_FIXTURES;
test('승인 개요 대조', { skip: dir ? false : 'FEAS_FIXTURES 미지정' }, async (t) => {
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    const { input, expect } = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    await t.test(f, () => {
      const d = calc({ ...BLANK, ...input, a: { ...BLANK.a, ...input.a }, p: { ...BLANK.p, ...input.p } });
      const got = { N: d.N, EX: d.EX, wall: d.wall.v, supply: d.supply.v, above: d.above.v, below: d.below.v, total: d.total.v, bcr: d.bcr.v, far: d.far.v, contract: d.contract.v, office: d.officeReq, comm: d.commReq, land: d.landReq, parkShop: d.parkShop };
      for (const [k, v] of Object.entries(expect.sum)) assert.ok(Math.abs(got[k] - v) < 1e-4, `${k}: ${got[k]} ≠ ${v}`);
      expect.rows.forEach((r, i) => ['core', 'supply', 'etc', 'park', 'contract'].forEach((k) => assert.ok(Math.abs(d.rows[i][k] - r[k]) < 1e-4, `${r.name} ${k}: ${d.rows[i][k]} ≠ ${r[k]}`)));
      /* 승인 개요는 단지 전체 합계로 비교했다 */
      // 면적을 비우고 추정해도 승인 값이 범위 안에 든다
      const e = calc({ ...BLANK, ...input, types: input.types.map((t) => ({ ...t, wall: '' })), a: { ...BLANK.a, shopUp: input.a.shopUp, shopDn: input.a.shopDn }, p: { ...BLANK.p, ...input.p } });
      for (const k of ['wall', 'core', 'mech', 'far', 'bcr', 'parkDn', 'above', 'below', 'total']) assert.ok(e[k].lo <= d[k].v && d[k].v <= e[k].hi, `${k}: ${d[k].v}, 추정 ${e[k].lo}~${e[k].hi}`);
      assert.equal(d.parkSplit?.lo ?? d.parkHousing, expect.parkHousing); assert.equal(calc({ ...BLANK, ...input, pkCmp: '합계', a: { ...BLANK.a, ...input.a }, p: { ...BLANK.p, ...input.p } }).parkHousing, expect.parkHousing); assert.ok(d.audit.every((a) => a.ok));
    });
  }
});

test('법규 기준값 자동 입력과 직접 입력', () => {
  const g = (o) => calc(make({ landPlanRatio: '', bcrPlan: '', farPlan: '', zone: '2종일반', types: T([84, 300]), ...o }));
  const land = (sido, si, approval = '사업계획승인') => g({ sido, si, approval }).landLim.v;
  // 조경: 조례 원문의 연면적 2천㎡ 이상(부천·수원·전주·원주는 5천㎡ 이상, 강릉·춘천은 3천㎡ 이상) 비율
  assert.deepEqual([land('경기도', '김포시'), land('경기도', '광주시'), land('경기도', '수원시'), land('강원특별자치도', '춘천시'), land('전남광주통합특별시', '완도군'), land('서울특별시', '강남구'), land('전남광주통합특별시', '서구'), land('제주특별자치도', '서귀포시')], [15, 10, 18, 15, 5, 15, 15, 15]);
  assert.deepEqual([land('경상북도', '김천시'), land('경상북도', '김천시', '건축허가'), land('경기도', '부천시'), land('경기도', '부천시', '건축허가'), land('경기도', '파주시'), land('경기도', '파주시', '건축허가')], [30, 8, 20, 15, 15, 15]);
  assert.equal(land('강원특별자치도', '고성군'), 10);
  // 파주 사업계획승인: 조례가 「주택법」에 맡겨 15%에 못 미쳐도 부적합으로 단정하지 않는다
  const pj = (approval) => chk(g({ sido: '경기도', si: '파주시', approval, p: { land: '1400' } }), 'land').st;
  assert.deepEqual([pj('사업계획승인'), pj('건축허가')], ['hold', 'ng']);
  // 주민공동시설: 고양 125%, 군포 100%, 규정이 없는 곳은 법령 기준 100%
  const cm = (sido, si, x, o = {}) => chk(g({ sido, si, ...o, p: { comm: String(x) } }), 'comm').st;
  assert.deepEqual([cm('경기도', '고양시', 937), cm('경기도', '고양시', 938), cm('경기도', '군포시', 749), cm('경기도', '군포시', 750), cm('경상남도', '함안군', 749), cm('경상남도', '함안군', 750)], ['ng', 'ok', 'ng', 'ok', 'ng', 'ok']);
  assert.equal(cm('경기도', '고양시', 750, { commFactor: '100' }), 'ok');
  // 서울(제8조의4)과 부천(제2조)은 125%, 제주는 1,000세대가 넘어도 세대당 2.5㎡
  assert.deepEqual([cm('서울특별시', '강남구', 937), cm('서울특별시', '강남구', 938), cm('경기도', '부천시', 937), cm('강원특별자치도', '삼척시', 750)], ['ng', 'ok', 'ng', 'ok']);
  assert.deepEqual(['제주시', '함안군'].map((si) => g({ sido: si === '제주시' ? '제주특별자치도' : '경상남도', si, types: T([84, 2000]) }).commReq), [5000, 4500]);
  // 조례에 규정이 없으면 비우지 않고 상위 기준을 넣고 그렇게 표시한다
  const st = (sido, si, k) => { const s = g({ sido, si }).basis.std.find((x) => x.key === k); return [s.v, s.law]; };
  assert.deepEqual([st('서울특별시', '강남구', 'shopDenom'), st('충청남도', '예산군', 'shopDenom'), st('경상북도', '문경시', 'shopDenom'), st('충청남도', '보령시', 'disRatio'), st('충청북도', '진천군', 'disRatio'), st('경상북도', '칠곡군', 'farPlan')], [[134, false], [400, false], [200, true], [3, false], [4, true], [250, false]]);
  const ds = (n) => chk(g({ sido: '충청북도', si: '진천군', p: { dis: String(n) } }), 'dis').st;
  const pl = g({ sido: '충청북도', si: '진천군' }).parkLegal;
  assert.deepEqual([ds(Math.ceil(pl * 0.02) - 1), ds(Math.ceil(pl * 0.03)), ds(Math.ceil(pl * 0.04))], ['ng', 'hold', 'ok']);
  // 전국 시·군·구 어디에도 빈 기준값이 없다
  for (const [sido, l] of Object.entries(SIDO_SGG)) for (const si of l) for (const approval of ['사업계획승인', '건축허가']) for (const s of g({ sido, si, approval }).basis.std) if (!['openRatio', 'pkU85', 'pkO85'].includes(s.key)) assert.ok(s.v > 0 && s.ref, `${sido} ${si} ${approval} ${s.key}`);
  // 근생: 평택은 준주거 135, 그 밖 150
  const den = (o) => g({ sido: '경기도', si: '평택시', ...o }).basis.den;
  assert.deepEqual([den({}), den({ zone: '준주거' }), den({ shopDenom: '100' })], [{ v: 150, src: '조례' }, { v: 135, src: '조례' }, { v: 100, src: '직접 입력' }]);
  // 직접 넣은 값이 이기고, 자동값은 그대로 남아 되돌릴 수 있다
  const d = g({ sido: '경기도', si: '김포시', farPlan: '230', landPlanRatio: '20', disRatio: '4' });
  assert.deepEqual([d.farLim, d.landLim, d.basis.disR].map((x) => [x.v, x.src]), [[230, '직접 입력'], [20, '직접 입력'], [4, '직접 입력']]);
  assert.deepEqual(['farPlan', 'landPlanRatio', 'disRatio', 'shopDenom', 'evRatio', 'pkU85'].map((k) => d.basis.auto[k].v), [230, 15, 3, 134, 5, 85]);
  assert.equal(g({ sido: '경기도', si: '김포시', pkU85: '70' }).basis.auto.pkU85.v, 85);
  // 연면적이 작아 조례의 낮은 비율이 걸릴 수 있으면 알린다
  assert.match(chk(g({ sido: '경기도', si: '김포시', types: T([59, 10]) }), 'land').note, /2,000㎡/);
  // 값이 있으면 근거와 시행일이 반드시 함께 있다
  for (const [k, v] of Object.entries(BLD)) { if (v.l) assert.ok(v.n && /^20\d\d-\d\d-\d\d$/.test(v.e) && /^제\d+조/.test(v.l[3]) && v.o && v.tl.startsWith('제') && v.to.startsWith('제') && !/IMG/.test(v.tl), k); if (v.c) assert.ok([100, 125].includes(v.c[0]) && /^20\d\d-\d\d-\d\d$/.test(v.c[2]), k); if (v.d) assert.ok(v.d[0] >= 2 && v.d[0] <= 4, k); }
});
