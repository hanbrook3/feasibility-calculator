/* 사업수지(일반 분양사업, 세전, 부가가치세 제외). 분양가·토지비·공사비 같은 시장 값은 기본값을 두지 않고 입력받는다.
   세율과 부담금만 법령·조례에서 자동으로 채우고, 직접 입력한 값(0 포함)을 먼저 쓴다. 금액 단위는 억원. */
import { BLANK_F, num } from './engine.js';

export const FIN_CHECKED = '2026-12-26';
export const PY = 0.3025; // ㎡ → 평 (400/121㎡를 3.3㎡로 부르는 관행)

/* 공공건설임대주택 표준건축비(국토교통부고시 제2023-64호, 천원/㎡): 층수 구간 × 전용 40 이하, 50 이하, 60 이하, 60 초과 */
const STD = [[5, [1126.7, 1145.2, 1109.5, 1120.8]], [10, [1209.8, 1226.1, 1188.5, 1192.3]], [20, [1143.0, 1154.1, 1119.3, 1118.8]], [Infinity, [1162.6, 1173.8, 1139.2, 1138.4]]];
export const stdCost = (up, ex) => STD.find(([m]) => up <= m)[1][ex <= 40 ? 0 : ex <= 50 ? 1 : ex <= 60 ? 2 : 3];

/* 광역교통시설 부담금: 대도시권의 범위(특별법 시행령 별표 1)와 시·도 조례 부과율(%, 전용 60 이하 / 60 초과 85 이하 / 85 초과) */
const AREA = {
  경상북도: '경주시 구미시 경산시 영천시 청도군 고령군 성주군 칠곡군 의성군 청송군', 경상남도: '양산시 김해시 창원시 거제시 밀양시 창녕군',
  전남광주통합특별시: '동구 서구 남구 북구 광산구 나주시 담양군 화순군 함평군 장성군', 충청남도: '공주시 논산시 계룡시 금산군', 충청북도: '청주시 보은군 옥천군', 전북특별자치도: '전주시 김제시 익산시 군산시 완주군' };
const RATE = {
  서울특별시: [[2, 2, 4], '서울특별시 광역교통시설부담금 부과ㆍ징수 및 광역교통시설특별회계 설치ㆍ운영 조례 제3조 (시행 2023-10-04)'],
  부산광역시: [[1, 1, 2], '부산광역시 광역교통시설부담금 부과ㆍ징수 및 광역교통시설특별회계 설치ㆍ운영 조례 제3조 (시행 2026-07-08)'],
  대구광역시: [[1, 1.5, 2], '대구광역시 광역교통시설특별회계 설치 및 광역교통시설부담금 부과ㆍ징수 조례 제12조 (시행 2024-05-17)', '주택건설'],
  인천광역시: [[2, 3, 4], '인천광역시 광역교통시설 특별회계 설치 및 광역교통시설부담금 부과ㆍ징수에 관한 조례 제14조 (시행 2024-06-10)'],
  대전광역시: [[1, 1.5, 2], '대전광역시 광역교통시설 부담금 및 특별회계 조례 제2조 (시행 2023-12-29)'],
  울산광역시: [[1, 1, 1.5], '울산광역시 광역교통시설부담금 부과ㆍ징수 및 광역교통시설특별회계 설치에 관한 조례 제3조 (시행 2024-03-07)'],
  세종특별자치시: [[1, 1, 1.5], '세종특별자치시 광역교통시설부담금 부과ㆍ징수 및 광역교통시설특별회계 설치ㆍ운영 조례 제3조 (시행 2024-12-13)'],
  전남광주통합특별시: [[1, 1, 1.5], '전남광주통합특별시 광역교통시설부담금 부과ㆍ징수 및 특별회계 설치ㆍ운영 조례 제3조 (시행 2026-12-17)'],
  충청남도: [[1, 1, 1.5], '충청남도 광역교통시설부담금 부과ㆍ징수 및 특별회계 설치 운용 조례 제2조 (시행 2024-07-10)', '주택건설'],
  충청북도: [[1, 1, 1], '충청북도 광역교통시설부담금 부과ㆍ징수 및 특별회계 운용ㆍ관리조례 제2조 (시행 2020-04-10)'],
  전북특별자치도: [[1, 1, 1], '전북특별자치도 광역교통시설부담금 부과ㆍ징수 및 광역교통시설 특별회계 설치 조례 제3조 (시행 2026-07-10)'],
  경상북도: [[1, 1, 2], '경상북도 광역교통시설부담금 부과ㆍ징수 및 광역교통시설특별회계 설치 조례 제7조 (시행 2014-07-07)'],
  경상남도: [[1, 1, 1.5], '경상남도 광역교통시설부담금 부과ㆍ징수 및 광역교통시설특별회계 설치 조례 제4조 (시행 2023-08-03)', '주택건설'],
};
/** 광역교통시설 부담금 적용: null이면 지역 미정, rate 없음이면 대상 아님 */
export function transRule(sido, si, permit) {
  if (!sido || !si) return null;
  if (AREA[sido] ? !AREA[sido].split(' ').includes(si) : ['강원특별자치도', '제주특별자치도'].includes(sido)) return { rate: null, src: '대도시권 광역교통 관리에 관한 특별법 시행령 별표 1의 대도시권이 아님' };
  const r = RATE[sido];
  /* 조례가 주택건설사업(법 제11조의3제1항제2호)의 부과율만 조정한 곳에서 건축허가 복합건축물(제3호)은 영의 부과율을 쓴다 */
  if (!r || (permit && r[2])) { const v = ['서울특별시', '인천광역시', '경기도'].includes(sido) ? 4 : 2; return { rate: [v, v, v], src: '대도시권 광역교통 관리에 관한 특별법 시행령 제16조의2제8항제2호 (시행 2026-12-03)', law: true }; }
  return { rate: sido === '경상남도' && si.endsWith('군') ? [1, 1, 1] : r[0], src: r[1] };
}

const round = (x, d) => Math.round((x + Number.EPSILON) * 10 ** d) / 10 ** d;
const FIELD = { price: '기본 분양가', rentPrice: '임대주택 매각가', shopPrice: '근생 분양가', land: '토지비', build: '공사비', design: '설계·감리비', sell: '판매비', admin: '일반관리비', loan: '대출금', rate: '대출 금리', months: '대출 기간', fee: '대출 수수료', reserve: '예비비', other: '그 밖의 비용',
  landTax: '토지 취득세 등', buildTax: '건물 취득세 등', school: '학교용지부담금', transRate: '광역교통시설부담금 부과율', transStd: '표준건축비', transCut: '광역교통시설부담금 경감률' };

export function finance(inp, d) {
  const errs = [], f = { ...BLANK_F, ...inp.f }, permit = inp.approval === '건축허가';
  const V = (raw, label) => { const n = num(raw); if (Number.isNaN(n)) { errs.push(`${label}: 숫자가 아닙니다 (“${raw}”)`); return null; } if (n !== null && n < 0) { errs.push(`${label}: 음수는 쓸 수 없습니다`); return null; } return n; };
  const x = Object.fromEntries(Object.keys(BLANK_F).map((k) => [k, V(f[k], FIELD[k])]));
  ['sell', 'rate', 'fee', 'reserve', 'landTax', 'buildTax', 'school', 'transRate', 'transCut'].forEach((k) => { if (x[k] > 100) { errs.push(`${FIELD[k]}: 100%를 넘을 수 없습니다`); x[k] = null; } });

  /* 면적: 추정값이면 하한·기본·상한을 함께 계산한다. 공급면적과 나머지 면적은 따로 움직인다 */
  const T = d.types, shop = (d.shopUp.v || 0) + (d.shopDn.v || 0), hasArea = T.length > 0 && d.total.v !== null && d.core.v !== null;
  const unit = (t, i, c) => (c === 'v' ? d.rows[i].supply : t.ex + t.wall[c] + (d.core[c] * t.ex) / d.EX);
  const types = T.map((t, i) => {
    const own = V(t.price, `${t.name || `${i + 1}번째 타입`} 분양가`), rent = t.grp === '임대';
    return { t, i, rent, small: t.ex <= 85, at: t.ex <= 60 ? 0 : t.ex <= 85 ? 1 : 2, price: own ?? (rent ? x.rentPrice : x.price), name: t.name || `${i + 1}번째 타입`, n: t.n };
  });

  /* 법정 세율·부담금 */
  const up = num(inp.up), tr = transRule(inp.sido, inp.si, permit), base = types.filter((k) => !(k.rent && k.small));
  const areaV = (k) => (hasArea ? unit(k.t, k.i, 'v') : k.t.ex) * k.n, avg = (list, w, g) => { const s = list.reduce((a, k) => a + w(k), 0); return s ? list.reduce((a, k) => a + w(k) * g(k), 0) / s : null; };
  const std = (k) => (up > 0 ? stdCost(up, k.t.ex) : 0);
  const transOff = !tr ? '' : !tr.rate ? tr.src : permit && d.N > 0 && (d.N < 20 || !shop) ? '건축허가는 주택 외 시설과 20세대 이상의 주택을 동일 건축물로 짓는 경우만 대상 (특별법 제11조제1항제6호)' : !base.length && T.length ? '국민주택규모 이하 임대주택은 건축연면적에서 제외 (영 제16조의2제6항제7호)' : '';
  const smallShare = T.length ? types.filter((k) => k.small).reduce((s, k) => s + areaV(k), 0) / (types.reduce((s, k) => s + areaV(k), 0) + shop) : null;
  const std0 = up > 0 && base.length ? avg(base, areaV, std) : null;
  const auto = {
    landTax: { v: 4.6, src: '취득세 4% 「지방세법」 제11조제1항제7호나목, 지방교육세 0.4% 제151조제1항제1호, 농어촌특별세 0.2% 「농어촌특별세법」 제5조제1항제6호', note: '농지는 3.4%. 대도시 법인 중과 여부는 확인필요 (제13조제2항. 등록 주택건설사업은 영 제26조제1항제3호의 예외 요건 확인)' },
    buildTax: { v: smallShare === null ? null : round(3.16 - 0.2 * smallShare, 3), src: '원시취득 2.8% 「지방세법」 제11조제1항제3호, 지방교육세 0.16%, 농어촌특별세 0.2%. 전용 85㎡ 이하 주택은 농어촌특별세 비과세 「농어촌특별세법」 제4조제11호', note: smallShare > 0 && smallShare < 1 ? '85㎡ 이하와 나머지를 면적비로 섞은 값' : '' },
    school: { v: !d.N ? null : d.N >= 300 ? 0.4 : 0, src: d.N >= 300 ? '세대별 분양가격 × 1천분의 4 「학교용지 확보 등에 관한 특례법」 제5조의2제2항제1호 (시행 2026-12-03)' : '300세대 미만은 대상 아님 「학교용지 확보 등에 관한 특례법」 제2조제2호', note: d.N >= 300 ? '면제·경감(제5조제1항 단서, 제5항)은 확인필요' : '' },
    transRate: { v: !tr ? null : transOff ? 0 : base.length ? round(avg(base, (k) => areaV(k) * (std(k) || 1), (k) => tr.rate[k.at]), 3) : null, src: transOff || tr?.src || '', law: !!tr?.law && !transOff,
      note: transOff || !tr ? '' : `택지개발지구처럼 이미 부과된 곳은 0을 넣으세요 (법 제11조의2제1항제1호).${inp.sido === '세종특별자치시' ? ' 행정중심복합도시 예정지역의 주택건설사업은 부과하지 않습니다 (같은 항 제6호).' : ''}` },
    transStd: { v: std0 === null ? null : round(std0, 1), src: '공공건설임대주택 표준건축비, 국토교통부고시 제2023-64호', note: '' },
    transCut: { v: 50, src: '도시지역에서 시행하는 사업 100분의 50 「대도시권 광역교통 관리에 관한 특별법」 제11조의2제2항제8호', note: inp.zone === '기타' ? '도시지역이 아니면 0을 넣으세요' : '' },
  };
  const UNIT = { landTax: '%', buildTax: '%', school: '%', transRate: '%', transStd: '천원/㎡', transCut: '%' };
  const rates = Object.keys(UNIT).map((k) => ({ key: `f.${k}`, k, label: { transRate: '광역교통 부과율', transCut: '광역교통 경감률' }[k] || FIELD[k], unit: UNIT[k], own: x[k] !== null, auto: auto[k].v, v: x[k] ?? auto[k].v, ref: auto[k].src, note: auto[k].note, law: !!auto[k].law }));
  const R = Object.fromEntries(rates.map((r) => [r.k, r.v]));
  const transOn = R.transRate !== 0;
  const transType = (k) => (!transOn || (k.rent && k.small) ? 0 : ((x.transStd ?? std(k)) * (x.transRate ?? tr.rate[k.at])) / 100 / 1e5); // 억원/㎡

  /* 입력이 모자라면 이익을 내지 않는다 */
  const need = [];
  if (!T.length) need.push(['세대 타입', 'types']); else if (!hasArea) need.push(['지역 또는 지하주차장 면적', 'sido']);
  if (types.some((k) => !k.rent && !(k.price > 0))) need.push(['분양가', 'f.price']);
  if (types.some((k) => k.rent && !(k.price > 0))) need.push(['임대주택 매각가', 'f.rentPrice']);
  if (shop > 0 && x.shopPrice === null) need.push(['근생 분양가', 'f.shopPrice']);
  if (!(x.land > 0)) need.push(['토지비', 'f.land']);
  if (!(x.build > 0)) need.push(['공사비', 'f.build']);
  if (transOn && !tr && x.transRate === null) { if (!need.some(([, k]) => k === 'sido')) need.push(['시·군·구', 'sido']); }
  else if (transOn && base.length && x.transStd === null && !(up > 0)) need.push(['최고 지상층수', 'up']);
  const fin = [['loan', x.loan], ['rate', x.rate], ['months', x.months]], some = fin.some(([, v]) => v > 0) || x.fee > 0;
  if (some && x.loan !== 0) fin.filter(([, v]) => v === null).forEach(([k]) => need.push([FIELD[k], `f.${k}`]));
  const skipped = [['design', '설계·감리비'], ['sell', '판매비'], ['admin', '일반관리비'], ['reserve', '예비비'], ...(x.loan === null && !some ? [['loan', '금융비용']] : some && x.fee === null ? [['fee', '대출 수수료']] : [])].filter(([k]) => x[k] === null).map(([k, n]) => [n, `f.${k}`]);
  const used = Object.values(f).some((v) => String(v ?? '').trim() !== '') || T.some((t) => String(t.price ?? '').trim() !== '');

  /* c1: 공급면적, c2: 나머지 면적, kp·kb: 분양가·공사비 배율 */
  const run = (c1, c2, kp = 1, kb = 1) => {
    const rev = (rent) => types.filter((k) => k.rent === rent).reduce((s, k) => s + (k.n * unit(k.t, k.i, c1) * PY * k.price * (rent ? 1 : kp)) / 1e4, 0);
    const sale = rev(false), rentSale = rev(true), shopSale = (shop * PY * (x.shopPrice || 0)) / 1e4, revenue = sale + rentSale + shopSale;
    const gross = d.supply[c1] + (d.total[c2] - d.supply[c2]), build = (gross * PY * x.build * kb) / 1e4, design = x.design || 0;
    const m = { land: x.land, landTax: (x.land * R.landTax) / 100, build, design, reserve: (build * (x.reserve || 0)) / 100, buildTax: ((build + design) * R.buildTax) / 100, school: (sale * R.school) / 100,
      trans: types.reduce((s, k) => s + k.n * unit(k.t, k.i, c1) * transType(k), 0) * (1 - R.transCut / 100), sell: (revenue * (x.sell || 0)) / 100, admin: x.admin || 0,
      interest: x.loan > 0 ? (x.loan * x.rate * x.months) / 1200 : 0, fee: ((x.loan || 0) * (x.fee || 0)) / 100, other: x.other || 0 };
    const cost = Object.values(m).reduce((a, b) => a + b, 0), profit = revenue - cost, net = sale * (1 - (x.sell || 0) / 100 - R.school / 100), py = types.filter((k) => !k.rent).reduce((s, k) => s + k.n * unit(k.t, k.i, c1) * PY, 0);
    return { sale, rentSale, shopSale, revenue, ...m, cost, profit, margin: revenue ? (profit / revenue) * 100 : null, avgPrice: py ? (sale * 1e4) / py : null, even: net > 0 ? ((sale * 1e4) / py) * (1 - profit / net) : null, gross };
  };
  if (!used || need.length || errs.length) return { used, ready: false, errs, need, skipped, rates, types, x };
  const v = run('v', 'v'), corners = [['lo', 'lo'], ['lo', 'hi'], ['hi', 'lo'], ['hi', 'hi']].map(([a, b]) => run(a, b));
  const est = d.total.src === '추정' || d.supply.src === '추정';
  const get = (k) => (v[k] === null ? { v: null, src: '없음' } : { v: v[k], lo: Math.min(v[k], ...corners.map((c) => c[k])), hi: Math.max(v[k], ...corners.map((c) => c[k])), src: est && corners.some((c) => Math.abs(c[k] - v[k]) > 1e-3) ? '추정' : '입력' });
  const STEP = [-10, -5, 0, 5, 10];
  return { used, ready: true, errs, need, skipped, rates, types, x, R, v, get, est, transType,
    sens: { step: STEP, rows: STEP.map((p) => STEP.map((b) => run('v', 'v', 1 + p / 100, 1 + b / 100).profit)) } };
}
export const COSTS = [['land', '토지비'], ['landTax', '토지 취득세 등'], ['build', '공사비'], ['design', '설계·감리비'], ['reserve', '예비비'], ['buildTax', '건물 취득세 등'], ['school', '학교용지부담금'], ['trans', '광역교통시설부담금'], ['sell', '판매비'], ['admin', '일반관리비'], ['interest', '대출 이자'], ['fee', '대출 수수료'], ['other', '그 밖의 비용']];
export const NOT_INCLUDED = '법인세, 부가가치세, 재산세·종합부동산세, 상·하수도 원인자부담금, 개발부담금, 분양보증 수수료, 기부채납 시설비는 계산에 넣지 않았습니다. 해당하면 ‘그 밖의 비용’에 넣으세요.';
