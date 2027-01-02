/* 설계개요 엑셀(양식 A: A3 가로 1매). 수식을 살려 내보내므로 엑셀에서 값을 고치면 함께 바뀐다. 추정값은 붉은 기울임으로 표시한다. */
import ExcelJS from 'exceljs';
import { LAW, LAW_CHECKED } from './law.js';
import { EST } from './engine.js';
import { gap, gate } from './gate.js';
import { market, toSupply } from './market.js';
import { groups } from './parking.js';
import { FIN_CHECKED, NOT_INCLUDED, stdCost } from './finance.js';

const HDR = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDDD9C4' } };
const FH = '나눔고딕 ExtraBold', FB = '나눔고딕', RED = 'FFC00000';
const A4 = '#,##0.0000_);[Red]\\(#,##0.0000\\)', CAR = '#,##0\\ "대"', PCT = '0.00" % "';
const COLW = { A: 3.55, B: 6.44, C: 10.11, D: 6.78, E: 4.66, F: 3, G: 9.78, H: 3.22, I: 6.78, J: 5.66, K: 12.66, L: 10.55, M: 2.33, N: 8.11, O: 15.22, P: 11.33, Q: 7.44, R: 5.55, S: 13.11, T: 6.78, U: 6.78, V: 6.78, W: 7.22, X: 3.44 };
const NEED = '확인필요';
export const VERDICT = { ok: '적합', ng: '부적합', est: '추정상 적합', hold: '판단 보류', need: '입력 필요', duty: '대상', na: '해당 없음' };
export const verdict = (c) => (c.near ? '적합(재확인)' : c.id === 'sun' && c.st === 'hold' ? '따로 확인' : VERDICT[c.st]);

const each = (ws, rng, fn) => {
  const [a, b = a] = rng.split(':'), p = ws.getCell(a), q = ws.getCell(b);
  for (let r = p.row; r <= q.row; r++) for (let c = p.col; c <= q.col; c++) fn(ws.getCell(r, c), r, c, p, q);
};
export function buildWorkbook(inp, d, version, m, g = gate(inp, d)) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('설계개요', { views: [{ showGridLines: false }] });
  const n = d.rows.length, r0 = 30, rt = r0 + n, end = rt + 1;
  Object.entries(COLW).forEach(([k, w]) => { ws.getColumn(k).width = w; });
  for (let r = 1; r <= end; r++) ws.getRow(r).height = 21;
  ws.getRow(1).height = 38.25; ws.getRow(2).height = 30; ws.getRow(27).height = 30;

  /* k: H 머리글, T 제목, U 단위, L/C/R 본문 */
  const put = (rng, v, k = 'C', o = {}) => {
    const a = rng.split(':')[0];
    each(ws, rng, (c) => {
      const s = { style: k === 'H' ? 'thin' : 'hair' };
      c.border = k === 'T' || k === 'U' ? { bottom: { style: 'thin' } } : { left: s, right: s, top: s, bottom: s };
      if (k === 'H') c.fill = HDR;
    });
    if (rng.includes(':')) ws.mergeCells(rng);
    const c = ws.getCell(a);
    if (v !== null && v !== undefined && v !== '') c.value = v;
    c.font = { name: 'HTU'.includes(k) ? FH : FB, size: o.sz || (k === 'T' ? 12 : 11), bold: k !== 'U', ...(o.est ? { italic: true, color: { argb: RED } } : {}) };
    c.alignment = { horizontal: { L: 'left', R: 'right', U: 'right', T: 'left' }[k] || 'center', vertical: 'middle', wrapText: !!o.wrap, shrinkToFit: !!o.shrink };
    if (o.fmt) c.numFmt = o.fmt;
  };
  const F = (formula, result) => ({ formula, result });
  const e = (x) => ({ est: x.src === '추정' });
  const plan = (x) => (x === null || x === undefined ? NEED : x);

  put('B2:J2', `■ 설 계 개 요`, 'T'); put('K2:L2', '단위:㎡', 'U');
  put('B3:C3', '구  분', 'H'); put('D3:L3', '내     용', 'H');
  const zoneName = !inp.zone || inp.zone === '기타' ? '' : inp.zone === '준주거' ? '준주거지역' : `제${inp.zone}주거지역`;
  const zone = zoneName && inp.zoneText.includes(zoneName) ? inp.zoneText : [zoneName, inp.zoneText].filter(Boolean).join(', ');
  [[4, '사업명', inp.name], [5, '대지위치', inp.addr || [inp.sido, inp.si].filter(Boolean).join(' ')], [7, '지역지구', zone], [8, '용도', inp.use], [9, '도로', inp.road]].forEach(([r, l, v]) => { put(`B${r}:C${r}`, l, 'H'); put(`D${r}:L${r}`, v || NEED, 'L', { shrink: true }); });
  put('B6:C6', '실사용 대지면적', 'H', { wrap: true, sz: 9 }); put('D6:L6', d.site, 'C', { fmt: '#,##0.0000_ ' });
  put('B10:C10', '구조/규모', 'H'); put('D10:I10', `${inp.struct} / 지하${inp.down || '-'}층, 지상${inp.up || '-'}층`, 'C', { shrink: true }); put('J10:L10', `최고높이 : ${inp.height ? inp.height + ' M' : NEED}`, 'C', { shrink: true });
  put('B11:C11', '건축면적', 'H'); put('D11:L11', plan(d.bldg.v), 'C', { fmt: '#,##0.0000_ ', ...e(d.bldg) });
  put('B12:C12', '건 폐 율', 'H'); put('D12:H12', d.bldg.v === null ? NEED : F('D11/D6*100', d.bcr.v), 'C', { fmt: PCT, ...e(d.bldg) });
  put('I12:J12', '법 정'); put('K12:L12', d.bcrLim.v ? `${d.bcrLim.v}% 이하` : NEED);
  put('B13:B15', '연\n면\n적', 'H', { wrap: true });
  [[13, '지상연면적', 'P26', d.above], [14, '지하연면적', 'R26', d.below], [15, '전체연면적', 'D13+D14', d.total]].forEach(([r, l, f, x]) => { put(`C${r}`, l, 'H', { sz: 10 }); put(`D${r}:L${r}`, F(f, x.v), 'C', { fmt: '#,##0.0000_ ', ...e(x) }); });
  put('B16:C18', '용적률', 'H'); put('D16:H17', F('K16/D6*100', d.far.v), 'C', { fmt: PCT, ...e(d.far) });
  put('D18:H18', `( 상한 : ${d.farLim.v ? d.farLim.v + '%' : NEED} )`, 'C', { sz: 10 }); put('I16:J18', '용적률산정\n연면적', 'C', { wrap: true });
  const out = d.above.v - d.farArea.v;
  put('K16:L18', F(out ? `P26-${out}` : 'P26', d.farArea.v), 'C', { fmt: '#,##0.0000_ ', ...e(d.farArea) });
  put('B19:C19', '세대수', 'H'); put('D19:L19', F(`D${rt}`, d.N), 'C', { fmt: '#,##0\\ "세대"' });

  /* 주차 */
  const refs = d.rows.map((t, i) => ({ t, r: r0 + i }));
  const pt = d.basis.terms;
  const j = (xs, f) => xs.map(f).join('+') || '0';
  put('B20:B26', '주\n차\n대\n수', 'H', { wrap: true }); put('C20', '용도', 'H'); put('D20:H20', '설치기준'); put('I20:J20', '법정주차대수', 'C', { shrink: true }); put('K20:L20', '계획주차대수');
  put('C21:C24', '공동주택', 'H'); put('D21:E21', '세대기준');
  /* 세대기준 = 구간별 세대당 대수. 규정의 세대당 하한(1대, 60㎡ 이하 0.7대)도 함께 비교한다 */
  const perF = (b, r) => (b.per ? `${b.plus ? `${b.plus}+` : ''}${b.gfa ? `(N${r}+P${r})` : `G${r}`}*${b.k || 1}/${b.per}` : '');
  const areaOf = ({ t, r }) => (pt.byArea ? (pt.coef(t.ex) ? `G${r}/${pt.coef(t.ex)}` : '0') : pt.gfa ? `(N${r}+P${r})/${pt.gfa}` : '0');
  const maxF = (...xs) => { const v = [...new Set(xs.map(String))].filter((x) => x && x !== '0'); return v.length > 1 ? `MAX(${v.join(',')})` : v[0] || '0'; };
  const oneF = ({ t, r }) => { const b = pt.band(t.ex); return maxF(b.r || 0, perF(b, r)); };
  const rows = refs.map((x) => ({ ...x, ex: x.t.ex })), minF = (g) => j(g, ({ t, r }) => `D${r}*${pt.band(t.ex).r || 0}`);
  /* 면적 구간마다 합계끼리(sum), 또는 단지 전체로 합쳐(whole) 비교하는 조례 */
  const sumF = () => groups(rows, pt).map(([b, g]) => (b.per ? `MAX(${minF(g)},${j(g, ({ r }) => `D${r}*(${perF(b, r)})`)})` : minF(g))).join('+');
  const wholeF = () => `MAX(${minF(rows)},${j(rows, ({ t, r }) => { const b = pt.band(t.ex); return `D${r}*(${b.per ? perF(b, r) : b.a ?? b.r ?? 0})`; })})`;
  /* 평형마다 면적기준과 세대당 기준 중 큰 값을 더한 합계 */
  const eachF = () => j(refs, (x) => { const m = maxF(areaOf(x), pt.floor(x.t.ex)), b = pt.mult > 1 ? `${m}*${pt.mult}` : m; return `D${x.r}*${d.parkMode === 'law' ? b : maxF(b, oneF(x))}`; });
  const floorF = j(refs, ({ t, r }) => `D${r}*${pt.floor(t.ex)}`), bandsF = d.parkMode === 'sum' ? sumF() : d.parkMode === 'whole' ? wholeF() : j(refs, (x) => `D${x.r}*${oneF(x)}`);
  const bandText = [...new Set(refs.map(({ t }) => { const b = pt.band(t.ex); return `${t.ex}㎡: ${[b.r || pt.floor(t.ex) ? `${Math.max(b.r || 0, pt.mult > 1 ? 0 : pt.floor(t.ex))}대` : '', b.per ? `${b.plus ? `${b.plus}+` : ''}1/${Number((b.per / (b.k || 1)).toFixed(2))}` : ''].filter(Boolean).join(', ')}`; }))];
  put('F21:H21', bandText.length > 2 ? '구간별 (검토내역 참조)' : bandText.join('\n'), 'C', { sz: 7, wrap: true });
  put('I21:J21', d.parkUnit === null ? NEED : F(pt.law && pt.mult === 1 ? `MAX(${bandsF},${floorF})` : bandsF, d.parkUnit), 'C', { fmt: '#,##0.0' });
  put('D22:E22', '면적기준'); put('F22:H22', pt.byArea ? `85㎡이하 1/${pt.u85 ?? '?'}\n초과 1/${pt.o85 ?? '?'}` : pt.gfa ? `시설면적 1/${pt.gfa}` : '해당 없음', 'C', { sz: 8, wrap: true });
  const areaF = pt.byArea ? j(refs, ({ t, r }) => (pt.coef(t.ex) ? `D${r}*G${r}/${pt.coef(t.ex)}` : '0')) : pt.gfa ? j(refs, ({ r }) => `D${r}*(N${r}+P${r})/${pt.gfa}`) : '';
  put('I22:J22', d.parkArea === null ? (d.parkHousing === null ? NEED : '-') : F(areaF, d.parkArea), 'C', { fmt: '#,##0.0' });
  put('D23:E23', '적용'); put('F23:H23', d.parkSum !== null ? '평형마다 큰 값 합계' : pt.mult > 1 ? `면적기준 ×${pt.mult}, 올림` : '큰 값, 끝수 올림', 'C', { sz: 9, shrink: true });
  put('I23:J23', d.parkSum !== null ? F(eachF(), d.parkSum) : d.basis.parkState === 'sure' ? null : '조례 확인필요', 'C', { fmt: '#,##0.0', sz: 9, shrink: true });
  put('D24:H24', d.parkSplit ? `소 계 (${d.parkSplit.loName} 시 ${d.parkSplit.lo}대, 확인필요)` : '소 계', 'C', { shrink: true });
  put('I24:J24', d.parkHousing === null ? NEED : F(pt.mult > 1 ? `ROUNDUP(ROUND(MAX(I21,I23,ROUNDUP(ROUND(MAX(I22,${floorF}),6),0)*${pt.mult}),6),0)` : 'ROUNDUP(ROUND(MAX(I21:J23),6),0)', d.parkHousing), 'C', { fmt: CAR });
  put('K21:L23', plan(d.parkPlanHousing), 'C', { fmt: CAR }); put('K24:L24', d.parkPlanHousing === null ? null : F(`"(세대당 "&TEXT(K21/D${rt},"0.00")&"대)"`, `(세대당 ${(d.parkPlanHousing / d.N).toFixed(2)}대)`));
  const den = d.basis.den.v, shop = d.shopUp.v + d.shopDn.v;
  put('C25', '근린생활시설', 'H', { sz: 9 }); put('D25:E25', F('T25', shop), 'C', { fmt: '#,##0.00', shrink: true }); put('F25:H25', `1대/${den}㎡`);
  put('I25:J25', F(`IF(AND(D${rt}=0,D25/${den}<1),0,ROUND(D25/${den},0))`, d.parkShop), 'C', { fmt: CAR }); put('K25:L25', d.parkPlanShop ?? (shop ? NEED : 0), 'C', { fmt: CAR });
  put('C26', '합계', 'H'); put('D26:H26', null); put('I26:J26', d.parkLegal === null ? NEED : F('I24+I25', d.parkLegal), 'C', { fmt: CAR }); put('K26:L26', d.parkPlan === null ? NEED : F('SUM(K21,K25)', d.parkPlan), 'C', { fmt: CAR });

  /* 부대복리시설 개요 */
  put('N2:U2', '■ 부 대 복 리 시 설 개 요', 'T'); put('V2:W2', '단위:㎡', 'U');
  put('N3:O3', '구  분', 'H'); put('P3:S3', '법  정', 'H'); put('T3:U3', '계  획', 'H'); put('V3:W3', '비  고', 'H');
  put('N4:O4', '관리사무소 등', 'H'); put('P4:S4', d.officeReq === null ? '50세대 미만' : F(`MIN(100,10+(D${rt}-50)*0.05)`, d.officeReq), 'C', { fmt: '#,##0.00" ㎡ 이상"' });
  put('T4:U4', d.officeReq === null ? '-' : plan(d.pv.office), 'R', { fmt: A4, shrink: true }); put('V4:W4', '(규정제28조)', 'C', { sz: 9 });
  put('N5:N12', '주   민\n공동시설', 'H', { wrap: true });
  const flat = d.basis.auto.commFlat && !d.basis.std.find((x) => x.key === 'commFactor').own, cf = d.commReq === null ? 1 : d.commReq / (d.N < 1000 || flat ? d.N * 2.5 : 500 + d.N * 2), k = Math.round(cf * 1e4) / 1e4, kx = k === 1 ? '' : `*${k}`;
  put('P5:S11', d.commReq === null ? '100세대 미만' : F(`${flat ? `D${rt}*2.5` : `IF(D${rt}<1000,D${rt}*2.5,500+D${rt}*2)`}${kx}`, d.commReq), 'C', { fmt: '#,##0.00" ㎡ 이상"' });
  for (let i = 0; i < 7; i++) { const r = 5 + i, nm = d.kinds[i]; put(`O${r}`, nm, 'H'); put(`T${r}:U${r}`, nm ? (inp.fac?.[nm] ? '설치' : NEED) : null); }
  put('V5:W11', '(규정제55조의2)', 'C', { sz: 9 }); put('O12', '합    계', 'H'); put('P12:S12', null); put('T12:U12', d.commReq === null && d.pv.comm === null ? '-' : plan(d.pv.comm), 'R', { fmt: A4, shrink: true }); put('V12:W12', null);
  const road = d.checks.find((c) => c.id === 'road').req;
  const guard = Number(inp.p?.guard) || null;
  [[13, '진입도로', road, d.pv.roadW === null ? NEED : `${d.pv.roadW}m`, '(규정제25조)'],
    [14, '조경면적', d.landLim.v ? F(`D6*${d.landLim.v / 100}`, d.landReq) : NEED, plan(d.pv.land), d.pv.land === null ? null : F('T14/D6', d.pv.land / d.site)],
    [15, '경비실', '-', guard ?? '-', null], [16, '근린생활시설', '-', F('T25', shop), null],
    [17, '급 수 시 설', NEED, NEED, null], [18, '자전거 주차대수', NEED, NEED, null]].forEach(([r, l, a, b, c]) => {
    put(`N${r}:O${r}`, l, 'H'); put(`P${r}:S${r}`, a, 'C', { fmt: r === 14 ? '#,##0.00" ㎡ 이상"' : undefined }); put(`T${r}:U${r}`, b, 'R', { fmt: A4, shrink: true }); put(`V${r}:W${r}`, c, 'C', { sz: 9, fmt: r === 14 ? '0.00%' : undefined });
  });

  /* 용도별 */
  put('N19:U19', '■ 용 도 별 설 계 개 요', 'T'); put('V19:W19', '단위:㎡', 'U');
  [['N20:O20', '구       분'], ['P20:Q20', '지상층 면적'], ['R20:S20', '지하층 면적'], ['T20:U20', '합  계'], ['V20:W20', '비  고']].forEach(([r, t]) => put(r, t, 'H'));
  const use = [[21, '공동주택', { ...d.supply, f: `N${rt}` }, null], [22, '부대복리시설', d.commUp, d.commDn], [23, '기계실 및 전기실', null, d.mech], [24, '주차장', d.parkUp.v ? d.parkUp : null, d.parkDn], [25, '근린생활시설', d.shopUp, d.shopDn]];
  use.forEach(([r, l, a, b]) => {
    put(`N${r}:O${r}`, l, 'H'); put(`P${r}:Q${r}`, a && (a.f ? F(a.f, a.v) : a.v), 'C', { fmt: A4, ...(a ? e(a) : {}) }); put(`R${r}:S${r}`, b && b.v, 'C', { fmt: A4, ...(b ? e(b) : {}) });
    const isE = a?.src === '추정' || b?.src === '추정';
    put(`T${r}:U${r}`, F(`P${r}+R${r}`, (a?.v || 0) + (b?.v || 0)), 'C', { fmt: A4, est: isE, shrink: true }); put(`V${r}:W${r}`, isE ? '추정값' : null, 'C', { sz: 9, est: isE });
  });
  put('N26:O26', '합      계', 'H'); put('P26:Q26', F('SUM(P21:Q25)', d.above.v), 'C', { fmt: A4, ...e(d.above) }); put('R26:S26', F('SUM(R21:S25)', d.below.v), 'C', { fmt: A4, ...e(d.below) }); put('T26:U26', F('P26+R26', d.total.v), 'C', { fmt: A4, shrink: true, ...e(d.total) }); put('V26:W26', null);

  /* 세대별 면적표 */
  put('B27:M27', '■ 세 대 별 면 적 표', 'T'); put('N27:W27', '단위:㎡', 'U');
  [['B28:C29', '구  분'], ['D28:D29', '세대수'], ['E28:F29', '비율(%)'], ['G28:H29', '전 용 면 적'], ['I28:M28', '주 거 공 용 면 적'], ['N28:O29', '공 급 면 적'], ['P28:S28', '기 타 공 용 면 적'], ['T28:W29', '계 약 면 적'], ['I29:J29', '세대공용'], ['K29', '계단,복도'], ['L29:M29', '계'], ['P29', '부대시설'], ['Q29:R29', '주차장'], ['S29', '계']].forEach(([r, t]) => put(r, t, 'H'));
  for (let i = 0; i < n;) { let m = i; while (m + 1 < n && d.rows[m + 1].grp === d.rows[i].grp) m++; put(m > i ? `B${r0 + i}:B${r0 + m}` : `B${r0 + i}`, d.rows[i].grp, 'H', { wrap: true }); i = m + 1; }
  refs.forEach(({ t, r }) => {
    const c = e(d.core), w = { est: t.wallSrc === '추정' }, s = { est: c.est || w.est }, q = e(d.etc), pk = e(d.pk);
    put(`C${r}`, t.name || '-', 'H', { shrink: true }); put(`D${r}`, t.n, 'C', { fmt: '#,##0' }); put(`E${r}:F${r}`, F(`D${r}/$D$${rt}*100`, t.ratio), 'C', { fmt: '0.00_ ' });
    put(`G${r}:H${r}`, t.ex, 'C', { fmt: A4 }); put(`I${r}:J${r}`, t.wall, 'C', { fmt: A4, ...w }); put(`K${r}`, F(`TRUNC($K$${rt}/$G$${rt}*G${r},4)`, t.core), 'C', { fmt: A4, ...c });
    put(`L${r}:M${r}`, F(`I${r}+K${r}`, t.wall + t.core), 'C', { fmt: A4, ...s }); put(`N${r}:O${r}`, F(`L${r}+G${r}`, t.supply), 'C', { fmt: A4, ...s });
    put(`P${r}`, F(`$P$${rt}/$G$${rt}*G${r}`, t.etc), 'C', { fmt: A4, ...q }); put(`Q${r}:R${r}`, F(`$Q$${rt}/$G$${rt}*G${r}`, t.park), 'C', { fmt: A4, ...pk });
    put(`S${r}`, F(`P${r}+Q${r}`, t.etc + t.park), 'C', { fmt: A4, est: q.est || pk.est }); put(`T${r}:W${r}`, F(`N${r}+S${r}`, t.contract), 'C', { fmt: A4, ...e(d.contract) });
  });
  const sp = (c) => refs.map(({ r }) => `D${r}*${c}${r}`).join('+');
  const tot = (rng, f, x) => put(rng, F(f, x.v), 'H', { fmt: A4, shrink: true, ...e(x) });
  put(`B${rt}:C${rt}`, '합       계', 'H'); put(`D${rt}`, F(`SUM(D${r0}:D${rt - 1})`, d.N), 'H', { fmt: '#,##0' }); put(`E${rt}:F${rt}`, F(`D${rt}/$D$${rt}*100`, 100), 'H', { sz: 10, fmt: '0.00_ ' });
  tot(`G${rt}:H${rt}`, sp('G'), { v: d.EX }); tot(`I${rt}:J${rt}`, sp('I'), d.wall); put(`K${rt}`, d.core.v, 'H', { fmt: A4, ...e(d.core) });
  const l = { v: d.wall.v + d.core.v, src: e(d.wall).est || e(d.core).est ? '추정' : '입력' };
  tot(`L${rt}:M${rt}`, `I${rt}+K${rt}`, l); tot(`N${rt}:O${rt}`, `L${rt}+G${rt}`, d.supply); tot(`P${rt}`, 'T22+T23', d.etc); tot(`Q${rt}:R${rt}`, 'T24', d.pk);
  tot(`S${rt}`, `P${rt}+Q${rt}`, { v: d.etc.v + d.pk.v, src: e(d.etc).est || e(d.pk).est ? '추정' : '입력' }); tot(`T${rt}:W${rt}`, `S${rt}+N${rt}`, d.contract);
  const box = (rng) => each(ws, rng, (c, r, cc, p, q) => { const b = { ...c.border }, t = { style: 'thin' }; if (cc === p.col) b.left = t; if (cc === q.col) b.right = t; if (r === p.row) b.top = t; if (r === q.row) b.bottom = t; c.border = b; });
  [`B3:L26`, 'N3:W18', 'N20:W26', `B28:W${rt}`].forEach(box);
  ws.getCell(`Y${rt}`).value = F(`D15-T${rt}`, d.total.v - d.contract.v); ws.getCell(`Z${rt}`).value = '← 전체연면적 − 계약면적 합계 (근생 면적과 같아야 함)';
  if (d.total.src === '추정' || d.bldg.src === '추정') { ws.getCell(`B${end}`).value = '※ 붉은 기울임 숫자는 추정값입니다. 인허가 도서에 쓰기 전에 실제 면적으로 바꾸십시오.'; ws.getCell(`B${end}`).font = { name: FB, size: 9, color: { argb: RED } }; }
  ws.pageSetup = { orientation: 'landscape', paperSize: 8, fitToPage: true, fitToWidth: 1, fitToHeight: 1, printArea: `A$2:X$${end}`, horizontalCentered: true, verticalCentered: true, margins: { left: 0.2362, right: 0.2362, top: 0.748, bottom: 0.748, header: 0.3, footer: 0.3 } };

  if (m?.ready && g.open) financeSheet(wb, inp, d, m, r0, version, g);

  /* 검토내역: 판정과 근거 원문 */
  const w2 = wb.addWorksheet('검토내역');
  [16, 30, 26, 14, 40, 34, 90].forEach((w, i) => { w2.getColumn(i + 1).width = w; });
  const line = (v, h) => { const r = w2.addRow(v); r.eachCell({ includeEmpty: true }, (c) => { c.font = { name: FB, size: 10, bold: !!h }; c.alignment = { vertical: 'top', wrapText: true }; c.border = ['left', 'right', 'top', 'bottom'].reduce((s, x) => ({ ...s, [x]: { style: 'thin' } }), {}); if (h) c.fill = HDR; }); };
  line(['항목', '기준', '계획', '판정', '비고', '근거', '원문 (법제처 조회 문구 인용)'], true);
  const nf = (x) => x.toLocaleString('ko-KR', { maximumFractionDigits: 2 });
  d.warns.forEach((x) => line(['입력값 경고', '', '', '확인필요', x, '', '']));
  d.checks.forEach((c) => { const g = LAW[c.law], x = c.plan; line([c.name, `${c.req}${c.reqSrc && c.reqSrc !== '없음' ? ` [${c.reqSrc}]` : ''}`, x.v === null ? '-' : x.src === '추정' ? `추정 ${nf(x.v)}${c.unit} (${nf(x.lo)}~${nf(x.hi)})` : nf(x.v) + c.unit, verdict(c), [gap(c, d.site)?.text, c.near, c.note].filter(Boolean).join('. '), [c.ord && `${c.ord.law} ${c.ord.art} (시행 ${c.ord.eff})`, (g.text || !c.ord) && `${g.law} ${g.art}${g.eff ? ` (시행 ${g.eff})` : ''}`].filter(Boolean).join('\n'), [c.ord?.text, g.text].filter(Boolean).join('\n') || '조례 원문 확인필요']); });
  w2.addRow([]); line(['법규 기준값', '적용값', '조례·법령 자동값', '구분', '확인 사항', '', '자동값의 근거'], true);
  d.basis.std.forEach((x) => line([x.label, x.v === null ? '-' : `${nf(x.v)}${x.unit}`, x.auto === null ? '-' : `${nf(x.auto)}${x.unit}`, x.own ? '직접 입력' : x.v === null ? (x.key === 'openRatio' && d.checks.find((c) => c.id === 'open').st === 'na' ? '대상 아님' : '확인필요') : x.law ? '자동(상위 기준)' : '자동', x.note, '', x.ref]));
  w2.addRow([]); line(['검산', '차이', '결과', '', '', '', ''], true);
  d.audit.forEach((x) => line([x.name, Number(x.diff.toFixed(6)), x.ok ? '일치' : '불일치', '', '', '', '']));
  w2.addRow([]); line(['추정계수', '하한 ~ 기본 ~ 상한', '단위', '', '사업승인 완료 3개 단지와 전용 59㎡ 위주 단지 1곳의 실적에 여유를 더한 값. 표본이 적어 초기 검토용', '', ''], true);
  Object.values(EST).forEach((x) => { line([x.small ? `${x.label} (60㎡ 초과)` : x.label, x.v.join(' ~ '), x.unit, '', '', '', '']); if (x.small) line([`${x.label} (60㎡ 이하)`, x.small.join(' ~ '), x.unit, '', '', '', '']); });
  w2.addRow([]); w2.addRow([`법령 확인일 ${LAW_CHECKED}, 조례 자료 확인일 ${d.basis.ordChecked || '없음'}, 주차장 조례 ${d.basis.park ? `${d.basis.park.name} ${d.basis.park.by || ''} (시행 ${d.basis.park.eff})` : '확인필요'}. 인허가 접수 시점의 법령·조례·지구단위계획 지침을 다시 확인하십시오.`]); w2.addRow([`규모검토 V${version}  개발자 : 최감용`]);
  w2.pageSetup = { orientation: 'landscape', paperSize: 8, fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  return wb;
}

/* 사업수지: 노란 칸을 고치면 매출·사업비·이익·민감도가 함께 바뀐다. 면적은 설계개요 시트를 참조한다 */
function financeSheet(wb, inp, d, m, r0, version, g) {
  const ws = wb.addWorksheet('사업수지', { views: [{ showGridLines: false }] }), { x, R, v } = m, M = '#,##0.00_);[Red]\\(#,##0.00\\)', INP = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF9D9' } };
  [30, 16, 14, 16, 22, 16, 22, 21, 24].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  const put = (a, val, o = {}) => { const c = ws.getCell(a); c.value = val; c.font = { name: FB, size: o.sz || 10, bold: !!o.b, ...(o.est ? { italic: true, color: { argb: RED } } : {}) }; c.alignment = { vertical: 'middle', horizontal: o.l ? 'left' : typeof val === 'string' ? 'center' : 'right', wrapText: !!o.w };
    if (!o.free) c.border = ['left', 'right', 'top', 'bottom'].reduce((s, k) => ({ ...s, [k]: { style: 'thin' } }), {}); if (o.h) c.fill = HDR; if (o.in) c.fill = INP; if (o.f) c.numFmt = o.f; };
  const F = (formula, result) => ({ formula, result }), head = (r, xs) => xs.forEach((t, i) => put(`${'ABCDEFGHI'[i]}${r}`, t, { h: 1, b: 1, w: 1 }));
  const est = m.est, n = m.types.length, up = Number(String(inp.up).replace(/[,\s]/g, ''));
  put('A1', '사업수지 검토 (일반 분양사업, 세전, 부가가치세 제외)', { sz: 14, b: 1, l: 1, free: 1 }); put('A2', '노란 칸이 입력값입니다. 면적은 ‘설계개요’ 시트를 참조합니다.', { l: 1, free: 1 });
  head(4, ['타입', '구분', '세대수', '공급면적(㎡)', '분양가(만원/3.3㎡)', '매출(억원)', '표준건축비(천원/㎡)', '광역교통 부과율(%)', '부담금(경감 전, 억원)']);
  const a = 5, z = 4 + n, t = z + 1;
  m.types.forEach((k, i) => { const r = a + i, q = r0 + i, S = d.rows[i].supply, off = R.transRate === 0 || (k.rent && k.small), tt = m.transType(k), sd = off ? 0 : x.transStd ?? (up > 0 ? stdCost(up, k.t.ex) : 0), rate = sd ? (tt * 1e7) / sd : 0;
    put(`A${r}`, k.name); put(`B${r}`, k.rent ? '임대' : '분양'); put(`C${r}`, F(`설계개요!D${q}`, k.n), { f: '#,##0' }); put(`D${r}`, F(`설계개요!N${q}`, S), { f: '#,##0.0000', est }); put(`E${r}`, k.price, { in: 1, f: '#,##0' });
    put(`F${r}`, F(`C${r}*D${r}*0.3025*E${r}/10000`, (k.n * S * 0.3025 * k.price) / 1e4), { f: M, est }); put(`G${r}`, sd, { in: 1, f: '#,##0.0' }); put(`H${r}`, Number(rate.toFixed(6)), { in: 1, f: '0.00' }); put(`I${r}`, F(`C${r}*D${r}*G${r}*H${r}/100/100000`, k.n * S * tt), { f: M, est }); });
  const trans0 = m.types.reduce((s, k, i) => s + k.n * d.rows[i].supply * m.transType(k), 0);
  put(`A${t}`, '합계', { h: 1, b: 1 }); put(`B${t}`, '', { h: 1 }); put(`C${t}`, F(`SUM(C${a}:C${z})`, d.N), { h: 1, b: 1, f: '#,##0' }); put(`D${t}`, '', { h: 1 }); put(`E${t}`, '', { h: 1 }); put(`F${t}`, F(`SUM(F${a}:F${z})`, v.sale + v.rentSale), { h: 1, b: 1, f: M }); put(`G${t}`, '', { h: 1 }); put(`H${t}`, '', { h: 1 }); put(`I${t}`, F(`SUM(I${a}:I${z})`, trans0), { h: 1, b: 1, f: M });

  let r = t + 2; const at = {};
  const note = (q, s) => { ws.mergeCells(`E${q}:I${q}`); put(`E${q}`, s || '', { l: 1, w: 1 }); ws.getRow(q).height = Math.max(18, Math.ceil((s || '').length / 48) * 15); };
  const row = (key, name, val, unit, fx, res, memo, o = {}) => { at[key] = r; put(`A${r}`, name, { l: 1, ...o }); put(`B${r}`, val ?? '', { in: val !== null && val !== undefined && typeof val !== 'object', f: '#,##0.####' }); put(`C${r}`, unit || ''); put(`D${r}`, F(fx, res), { f: o.pct ? '0.00"%"' : M, b: o.b, est: m.get({ rent: 'rentSale', shop: 'shopSale', rev: 'revenue' }[key] || key).src === '추정', h: o.h }); note(r, memo); r += 1; };
  head(r, ['항목', '적용값', '단위', '금액(억원)', '근거와 비고']); ws.mergeCells(`E${r}:I${r}`); r += 1;
  const ref = (k) => { const q = m.rates.find((y) => y.k === k); return `${q.own ? '직접 입력. ' : ''}${q.ref}${q.note ? `. ${q.note}` : ''}`; };
  row('sale', '아파트 분양', null, '', `SUMIF(B${a}:B${z},"분양",F${a}:F${z})`, v.sale); row('rent', '임대주택 매각', null, '', `SUMIF(B${a}:B${z},"임대",F${a}:F${z})`, v.rentSale);
  row('shop', '근생 분양', x.shopPrice || 0, '만원/3.3㎡', `(설계개요!P25+설계개요!R25)*0.3025*B${r}/10000`, v.shopSale, '근생 연면적(지상+지하) 기준');
  row('rev', '매출', null, '', `SUM(D${at.sale}:D${at.shop})`, v.revenue, '', { h: 1, b: 1 });
  const c0 = r, miss = (k) => (x[k] === null ? '넣지 않음' : '');
  row('land', '토지비', x.land, '억원', `B${r}`, v.land); row('landTax', '토지 취득세 등', R.landTax, '%', `D${at.land}*B${r}/100`, v.landTax, ref('landTax'));
  row('build', '공사비', x.build, '만원/3.3㎡', `설계개요!D15*0.3025*B${r}/10000`, v.build, '전체연면적 기준'); row('design', '설계·감리비', x.design || 0, '억원', `B${r}`, v.design, miss('design')); row('reserve', '예비비', x.reserve || 0, '%', `D${at.build}*B${r}/100`, v.reserve, miss('reserve') || '공사비 대비');
  row('buildTax', '건물 취득세 등', R.buildTax, '%', `(D${at.build}+D${at.design})*B${r}/100`, v.buildTax, `과세표준은 공사비와 설계·감리비로 계산(건설자금이자 등은 따로 확인). ${ref('buildTax')}`); row('school', '학교용지부담금', R.school, '%', `D${at.sale}*B${r}/100`, v.school, ref('school'));
  row('trans', '광역교통시설부담금', R.transCut, '% 경감', `I${t}*(1-B${r}/100)`, v.trans, `${ref('transRate').replace(/\.$/, '')}. ${ref('transCut')}. 도로·철도 비용 부담에 따른 공제액은 빼지 않음`); row('sell', '판매비', x.sell || 0, '%', `D${at.rev}*B${r}/100`, v.sell, miss('sell') || '매출 대비'); row('admin', '일반관리비', x.admin || 0, '억원', `B${r}`, v.admin, miss('admin'));
  const L = r + 6 + 2; // 대출 조건 표의 시작 행
  row('interest', '대출 이자', null, '', `B${L}*B${L + 1}*B${L + 2}/1200`, v.interest, '아래 대출 조건. 전액을 전 기간 쓴 것으로 계산'); row('fee', '대출 수수료', x.fee || 0, '%', `B${L}*B${r}/100`, v.fee, miss('fee')); row('other', '그 밖의 비용', x.other || 0, '억원', `B${r}`, v.other, miss('other'));
  row('cost', '사업비', null, '', `SUM(D${c0}:D${at.other})`, v.cost, '', { h: 1, b: 1 }); row('profit', '이익(세전)', null, '', `D${at.rev}-D${at.cost}`, v.profit, est ? `면적 추정 범위에 따른 이익 ${m.get('profit').lo.toFixed(1)} ~ ${m.get('profit').hi.toFixed(1)}억원` : '', { h: 1, b: 1 });
  row('margin', '매출 대비 이익률', null, '', `D${at.profit}/D${at.rev}*100`, v.margin, '', { pct: 1 }); r = L;
  put(`A${L}`, '대출금', { l: 1 }); put(`B${L}`, x.loan || 0, { in: 1, f: '#,##0.##' }); put(`C${L}`, '억원'); put(`A${L + 1}`, '대출 금리', { l: 1 }); put(`B${L + 1}`, x.rate || 0, { in: 1, f: '0.00' }); put(`C${L + 1}`, '%'); put(`A${L + 2}`, '대출 기간', { l: 1 }); put(`B${L + 2}`, x.months || 0, { in: 1, f: '0' }); put(`C${L + 2}`, '개월');
  r = L + 4;
  const D = (k) => `$D$${at[k]}`, B = (k) => `$B$${at[k]}`;
  if (v.even !== null) { put(`A${r}`, '손익분기 분양가(평균)', { l: 1 }); put(`B${r}`, F(`${D('sale')}*10000/(SUMPRODUCT((B${a}:B${z}="분양")*C${a}:C${z}*D${a}:D${z})*0.3025)*(1-${D('profit')}/(${D('sale')}*(1-${B('sell')}/100-${B('school')}/100)))`, v.even), { f: '#,##0', b: 1, est }); put(`C${r}`, '만원/3.3㎡'); r += 2; }
  put(`A${r}`, '분양가(아래로)와 공사비(옆으로)가 바뀔 때 이익(억원)', { b: 1, l: 1, free: 1 }); r += 1; const h = r; put(`A${h}`, '분양가 / 공사비', { h: 1, b: 1 }); m.sens.step.forEach((s, j) => put(`${'BCDEF'[j]}${h}`, s / 100, { h: 1, b: 1, f: '+0%;-0%;0%' }));
  m.sens.step.forEach((s, i) => { const q = h + 1 + i; put(`A${q}`, s / 100, { h: 1, b: 1, f: '+0%;-0%;0%' }); m.sens.step.forEach((_, j) => { const c = 'BCDEF'[j];
    put(`${c}${q}`, F(`${D('profit')}+${D('sale')}*$A${q}*(1-${B('sell')}/100-${B('school')}/100)-${D('build')}*${c}$${h}*(1+${B('reserve')}/100+${B('buildTax')}/100)`, m.sens.rows[i][j]), { f: M, est }); }); });
  const mk = market(inp.mk), mr = mk?.bands.filter((b) => b.med !== null);
  r = h + 7; [g.ask.length ? `기준 확인이 끝나지 않은 항목 ${g.ask.length}건(${g.ask.map((c) => c.name).join(', ')})을 남긴 채 계산한 값입니다.` : '', mr?.length ? `주변 실거래 시세(참고): ${mr.map((b) => `${b.name} 중위값 전용 ㎡당 ${Math.round(b.med).toLocaleString('ko-KR')}만원, ${b.n}건, 이 계획의 전용률로 바꾸면 공급 3.3㎡당 ${Math.round(toSupply(b.med, d)).toLocaleString('ko-KR')}만원`).join('. ')}. 계약일 ${mk.from} ~ ${mk.to}. 출처 ${mk.src}, 자료를 넣은 때 ${mk.at}.${mk.cut ? ` 전체 ${mk.cut}건 중 일부만 들어 있음.` : ''}` : '', m.skipped.length ? `넣지 않은 비용: ${m.skipped.map(([k]) => k).join(', ')}. 이익이 실제보다 크게 나옵니다.` : '', NOT_INCLUDED, est ? '붉은 기울임 숫자는 추정 면적에 따른 값입니다.' : '', `세율·부담금 확인일 ${FIN_CHECKED}. 초기 검토용이며, 세액과 부담금은 관할 관청에 확인하십시오. 규모검토 V${version}  개발자 : 최감용`].filter(Boolean).forEach((s) => { ws.mergeCells(`A${r}:I${r}`); put(`A${r}`, s, { l: 1, w: 1, free: 1 }); ws.getRow(r).height = Math.ceil(s.length / 90) * 15 + 3; r += 1; });
  ws.pageSetup = { orientation: 'portrait', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 1, horizontalCentered: true, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 } };
}
