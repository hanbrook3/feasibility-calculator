import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { calc, BLANK, fromV2, ceil, trunc4 } from '../src/engine.js';
import { parkRegion, roadWidth, requiredFacilities } from '../src/law.js';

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
test('근생 주차: 1대 미만 0, 0.5 이상 올림 (별표 1 비고 제6호)', () => {
  const s = (a) => calc(make({ types: T([84, 100]), shopDenom: '100', a: { shopUp: String(a) } })).parkShop;
  assert.deepEqual([s(99), s(100), s(149), s(150), s(249)], [0, 1, 1, 2, 2]);
});
test('추정 범위가 한도에 걸치면 판단을 보류하고, 입력이면 경계값까지 적합', () => {
  const h = calc(make({ types: T([84, 200, 7]), farPlan: '225' }));
  assert.equal(h.far.src, '추정'); assert.ok(h.far.lo < 225 && h.far.hi > 225); assert.equal(chk(h, 'far').st, 'hold');
  const d = calc(make({ types: T([84, 100], [59, 100]), a: FULL, farPlan: '202' }));
  assert.equal(chk(d, 'far').st, 'ok');
  assert.equal(chk(calc(make({ types: T([84, 100], [59, 100]), a: FULL, farPlan: '201.9' })), 'far').st, 'ng');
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
  const o = calc(make({ ...b, farPlan: '' })); assert.equal(o.farLim.v, 250); assert.equal(o.farLim.src, '조례');
});
test('주차 조례: 사업계획승인 대상 제외 조항을 따른다 (구버전 오류)', () => {
  const g = (o) => calc(make({ sido: '경기도', si: '김포시', types: T([59, 80], [74, 159]), ...o }));
  assert.equal(g({}).basis.u85.v, 85); assert.equal(g({}).parkHousing, 215);
  assert.equal(g({ approval: '건축허가' }).basis.u85.v, 70); assert.equal(g({ approval: '건축허가' }).parkHousing, 236);
  // 적용 여부가 불확실한 지역은 강화기준으로 보수적으로 산정하고 법령만 적용한 대수를 함께 알린다
  const b = calc(make({ sido: '경기도', si: '부천시', types: T([84, 100]) }));
  assert.equal(b.parkHousing, 120); assert.match(chk(b, 'park').note, /확인필요 \(법령만 적용하면 100대\)/);
  assert.equal(calc(make({ sido: '전라남도', si: '담양군', types: T([84, 100]) })).parkHousing, 120);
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
      assert.equal(d.parkHousing, expect.parkHousing); assert.ok(d.audit.every((a) => a.ok));
    });
  }
});
