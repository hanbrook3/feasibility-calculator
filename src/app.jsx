/* 공동주택 규모검토·설계개요   개발자 : 최감용 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BLANK, EST, calc, fromV2 } from './engine.js';
import { COSTS, NOT_INCLUDED, finance } from './finance.js';
import { LAW, LAW_CHECKED } from './law.js';
import { SIDO_SGG, newRegion } from './regions.js';
import { SAMPLE } from './sample.js';
import { VERDICT, buildWorkbook } from './excel.js';

const KEY = 'feas.v3';
const nf = (x, d = 2) => (x === null || x === undefined ? '' : x.toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d }));
const clone = (x) => JSON.parse(JSON.stringify(x));
const fill = (x) => ({ ...clone(BLANK), ...x, ...newRegion(x.sido || '', x.si || ''), a: { ...BLANK.a, ...x.a }, p: { ...BLANK.p, ...x.p }, f: { ...BLANK.f, ...x.f }, fac: { ...x.fac }, types: x.types?.length ? x.types : clone(BLANK.types) });
const load = () => { try { const s = JSON.parse(localStorage.getItem(KEY)); if (s?.list?.length) return { cur: s.cur, list: s.list.map((x) => ({ id: x.id, inp: fill(x.inp) })) }; } catch { /* 저장본이 없거나 깨졌으면 새로 시작 */ } return { cur: 1, list: [{ id: 1, inp: fill({}) }] }; };
const save = (name, blob) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
const stamp = () => { const t = new Date(); return `${t.getFullYear()}${String(t.getMonth() + 1).padStart(2, '0')}${String(t.getDate()).padStart(2, '0')}`; };
const FOCUS = { bcr: 'a.bldg', far: 'farPlan', park: 'p.park', land: 'p.land', office: 'p.office', comm: 'p.comm', kind: 'fac', road: 'p.roadW', dis: 'p.dis', ev: 'p.ev', open: 'p.open', traffic: 'types', green: 'types' };
const goto = (id) => { const el = document.getElementById(id); if (!el) return; el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); el.focus({ preventScroll: true }); };

/* 잉크 = 입력값, 연필 = 추정값 */
function Num({ x, d = 2, unit = '', range }) {
  if (!x || x.v === null) return <span className="blank">미입력</span>;
  if (x.src !== '추정') return <span className="ink">{nf(x.v, d)}{unit}</span>;
  return <span className="pencil" title={x.note || '추정값'}>{nf(x.v, d)}{unit}{range && <small>{nf(x.lo, d)}~{nf(x.hi, d)}</small>}</span>;
}
function Field({ id, label, v, on, unit, hint, text, wide, bad }) {
  return <label className={`f${wide ? ' wide' : ''}`}><span>{label}</span>
    <span className={`box${bad ? ' bad' : ''}`}><input id={id} value={v ?? ''} onChange={(e) => on(e.target.value)} inputMode={text ? 'text' : 'decimal'} className={text ? '' : 'n'} autoComplete="off" />{unit && <i>{unit}</i>}</span>
    {hint && <em>{hint}</em>}</label>;
}
/* 자동으로 채운 기준값. 칸에 보이는 값을 바로 고칠 수 있고, 비우거나 자동값과 같게 적으면 자동으로 돌아간다 */
function Auto({ x, raw, on, none }) {
  const [draft, setDraft] = useState(null);
  const typed = String(raw ?? '').trim() !== '', shown = draft ?? (typed ? raw : x.auto ?? '');
  const change = (v) => { setDraft(v); const same = v.trim() !== '' && Number(v.replace(/[,\s]/g, '')) === x.auto; on(same ? '' : v); };
  return <div className={`f auto${typed ? ' own' : ''}`}>
    <label><span>{x.label}</span><span className={`box${isBad(raw) ? ' bad' : ''}`}><input id={x.key} className="n" inputMode="decimal" autoComplete="off" value={shown} aria-describedby={`${x.key}-s`} onFocus={(e) => e.target.select()} onChange={(e) => change(e.target.value)} onBlur={() => setDraft(null)} /><i>{x.unit}</i></span></label>
    <em id={`${x.key}-s`}>{typed ? <><b>직접 입력</b>{x.auto !== null ? <button type="button" onClick={() => { setDraft(null); on(''); }}>자동값 {x.auto}{x.unit}로</button> : ''}</> : x.auto !== null ? <><b>{x.law ? '상위 기준' : '자동'}</b><span>{x.ref}</span></> : <span className="ask">{none}</span>}{!typed && x.note && x.auto !== null && <span className="ask">{x.note}</span>}</em></div>;
}
const isBad = (v) => String(v ?? '').trim() !== '' && !(Number(String(v).replace(/[,\s]/g, '')) >= 0);

const E = (x) => nf(x, 1);
function Finance({ m }) {
  if (!m.ready) return <><h3>사업수지</h3>{m.errs.length > 0 && <ul className="errs">{m.errs.map((x) => <li key={x}>{x}</li>)}</ul>}{m.need.length > 0 && <p className="todo">이익을 계산하려면 더 넣어야 합니다: {m.need.map(([n, id]) => <button key={n} onClick={() => goto(id)}>{n}</button>)}</p>}</>;
  const g = (k, d = 1, u = '') => <Num x={m.get(k)} d={d} unit={u} range />, loss = m.v.profit < 0, p = m.get('profit'), cross = p.src === '추정' && p.lo < 0 && p.hi >= 0;
  return <><h3 id="finout" tabIndex={-1}>사업수지 (억원, 세전)</h3>
    <div className="scroll"><table className="area fin"><tbody>
      <tr><th scope="row">아파트 분양</th><td>{g('sale')}</td></tr>{m.v.rentSale > 0 && <tr><th scope="row">임대주택 매각</th><td>{g('rentSale')}</td></tr>}{m.v.shopSale > 0 && <tr><th scope="row">근생 분양</th><td>{g('shopSale')}</td></tr>}
      <tr className="sub"><th scope="row">매출</th><td>{g('revenue')}</td></tr>
      {COSTS.filter(([k]) => m.v[k] > 0).map(([k, n]) => <tr key={k}><th scope="row">{n}</th><td>{g(k)}</td></tr>)}
      <tr className="sub"><th scope="row">사업비</th><td>{g('cost')}</td></tr></tbody>
      <tfoot><tr><th scope="row">{loss ? '손실' : '이익'}</th><td className={loss ? 'red' : ''}>{g('profit')}</td></tr><tr><th scope="row">매출 대비 이익률</th><td>{g('margin', 2, '%')}</td></tr>{m.v.even !== null && <tr><th scope="row">손익분기 분양가 (평균, 만원/3.3㎡)</th><td>{g('even', 0)}<small>입력 평균 {nf(m.v.avgPrice, 0)}</small></td></tr>}</tfoot></table></div>
    {cross && <p className="red note">면적 추정 범위 안에서 이익과 손실이 갈립니다. 면적을 확정한 뒤 다시 보세요.</p>}
    {m.skipped.length > 0 && <p className="todo">넣지 않은 비용 {m.skipped.length}개(이익이 실제보다 크게 나옵니다): {m.skipped.map(([n, id]) => <button key={n} onClick={() => goto(id)}>{n}</button>)}</p>}
    <h3>분양가와 공사비가 바뀔 때 이익 (억원)</h3>
    <div className="scroll"><table className="area"><thead><tr><th>분양가 / 공사비</th>{m.sens.step.map((b) => <th key={b}>{b > 0 ? '+' : ''}{b}%</th>)}</tr></thead><tbody>{m.sens.rows.map((r, i) => <tr key={i}><th scope="row">{m.sens.step[i] > 0 ? '+' : ''}{m.sens.step[i]}%</th>{r.map((v, j) => <td key={j} className={`${v < 0 ? 'red' : ''}${i === 2 && j === 2 ? ' now' : ''}`}>{E(v)}</td>)}</tr>)}</tbody></table></div>
    <p className="note">{NOT_INCLUDED} 분양이 모두 끝난 것으로 보고 계산합니다.</p></>;
}

function App() {
  const [st, setSt] = useState(load);
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState(null);
  const hist = useRef([]);
  const file = useRef(null);
  const inp = (st.list.find((x) => x.id === st.cur) || st.list[0]).inp;
  const d = useMemo(() => calc(inp), [inp]), m = useMemo(() => finance(inp, d), [inp, d]);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { setMsg('이 브라우저에 자동 저장하지 못했습니다. ‘파일로 저장’을 눌러 보관하세요.'); } }, [st]);

  const edit = (fn) => { hist.current.push(st); if (hist.current.length > 100) hist.current.shift(); setMsg(''); setSt((s) => ({ ...s, list: s.list.map((x) => (x.id === s.cur ? { ...x, inp: fn(clone(x.inp)) } : x)) })); };
  const set = (k) => (v) => edit((x) => { const [a, b] = k.split('.'); if (b) x[a][b] = v; else x[a] = v; return x; });
  const add = (x, m) => { hist.current.push(st); const id = Math.max(...st.list.map((y) => y.id)) + 1; setSt({ cur: id, list: [...st.list, { id, inp: fill(x) }] }); setMsg(m); };
  const undo = () => { const p = hist.current.pop(); if (p) { setSt(p); setMsg('한 단계 되돌렸습니다.'); } else setMsg('되돌릴 내용이 없습니다.'); };
  const setType = (i, k, v) => edit((x) => { x.types[i][k] = v; return x; });
  const nextId = (ts) => Math.max(0, ...ts.map((t) => t.id)) + 1;
  const COLS = ['name', 'ex', 'n', 'wall'];
  const paste = (i, k) => (e) => {
    const t = e.clipboardData.getData('text'); if (!/[\t\n]/.test(t.trim())) return;
    e.preventDefault(); const c0 = COLS.indexOf(k), rows = t.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map((r) => r.split('\t'));
    edit((x) => { rows.forEach((r, a) => { while (x.types.length <= i + a) x.types.push({ ...BLANK.types[0], id: nextId(x.types), grp: x.types[x.types.length - 1].grp }); r.forEach((v, b) => { if (COLS[c0 + b]) x.types[i + a][COLS[c0 + b]] = v.trim(); }); }); return x; });
    setMsg(`엑셀에서 ${rows.length}행을 붙여넣었습니다.`);
  };
  const base = (inp.name || '규모검토').replace(/[\\/:*?"<>|]/g, '_');
  const toJson = () => { save(`${stamp()}_${base}.json`, new Blob([JSON.stringify({ app: 'feasibility', v: 3, inp }, null, 1)], { type: 'application/json' })); setMsg('파일로 저장했습니다.'); };
  const fromJson = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { const o = JSON.parse(await f.text()); const old = !o.inp && Array.isArray(o.types) && (o.blocks || o.asm); if (!o.inp && !old) throw 0; add(old ? fromV2(o) : o.inp, old ? '구버전 파일을 가져왔습니다. 코어 합계는 동구성에서 환산한 값이니 확인하세요.' : '파일을 열었습니다.'); } catch { setMsg('이 프로그램에서 저장한 파일이 아닙니다. JSON 파일을 다시 골라 주세요.'); }
  };
  const xlsxWhy = !(d.site > 0) ? '대지면적을 넣으면 엑셀을 만들 수 있습니다.' : !d.N ? '세대 타입을 한 줄 이상 넣으면 엑셀을 만들 수 있습니다.' : d.total.v === null ? '시·도와 시·군·구를 고르거나 지하주차장 면적을 넣으면 엑셀을 만들 수 있습니다.' : '';
  const toXlsx = async () => {
    if (xlsxWhy) return setMsg(xlsxWhy);
    try { const b = await buildWorkbook(inp, d, __VERSION__, m).xlsx.writeBuffer(); save(`${stamp()}_${base}_설계개요.xlsx`, new Blob([b], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })); setMsg('엑셀 파일을 내려받았습니다.'); } catch (e) { setMsg(`엑셀을 만들지 못했습니다: ${e.message}`); }
  };

  const held = d.checks.filter((c) => c.st === 'hold').length;
  const left = d.checks.filter((c) => c.st === 'need').length, ng = d.checks.filter((c) => c.st === 'ng');
  const pencils = [['벽체공용', d.wall, 'types'], ['계단·복도', d.core, 'a.core'], ['부대복리시설', d.commDn, 'a.commDn'], ['기계실·전기실', d.mech, 'a.mech'], ['지하주차장', d.parkDn, 'a.parkDn'], ['건축면적', d.bldg, 'a.bldg']].filter(([, x]) => x.src === '추정');
  const sgg = SIDO_SGG[inp.sido] || [];
  const F = (k, label, unit, hint, o = {}) => { const [a, b] = k.split('.'); const v = b ? inp[a][b] : inp[a]; return <Field key={k} id={k} label={label} v={v} on={set(k)} unit={unit} hint={hint} bad={!o.text && isBad(v)} {...o} />; };
  const estHint = (x, k) => (x.src === '추정' ? `비움: ${nf(x.v)}㎡로 추정` : x.src === '입력' ? '' : `비우면 ${EST[k].unit} 실적으로 추정`);
  const std = Object.fromEntries(d.basis.std.map((x) => [x.key, x])), openCk = d.checks.find((c) => c.id === 'open');
  const warnOwn = () => owns.length && setMsg(`직접 입력한 기준값 ${owns.length}개(${owns.map((x) => x.label).join(', ')})는 지역을 바꿔도 그대로 적용됩니다. 확인하세요.`);
  const NONE = { bcrPlan: inp.zone ? '조례 확인필요. 직접 입력하세요' : '용도지역을 고르면 채웁니다', farPlan: inp.zone ? '조례 확인필요. 직접 입력하세요' : '용도지역을 고르면 채웁니다', landPlanRatio: std.landPlanRatio.note || '조례 확인필요. 직접 입력하세요', shopDenom: '조례 확인필요. 비우면 법령 200㎡로 계산하고 판단을 보류합니다', disRatio: '조례 확인필요. 비우면 법령 범위 2~4%로 판정합니다', commFactor: '조례 확인필요. 비우면 75~125% 범위로 판정합니다', openRatio: `${openCk.req}. 지정된 비율이 있으면 입력하세요`, pkU85: '면적당 기준 없음', pkO85: '면적당 기준 없음' };
  const A = (k) => <Auto key={`${st.cur}-${k}`} x={std[k]} raw={inp[k]} on={set(k)} none={!inp.si && k !== 'openRatio' ? '시·군·구를 고르면 채웁니다' : NONE[k]} />;
  const filled = d.basis.std.filter((x) => !x.own && x.v !== null).length, owns = d.basis.std.filter((x) => x.own);
  const old = (Date.now() - new Date(d.basis.ordChecked || Date.now())) / 864e5 > 90;

  return <>
    <header className="top">
      <h1>공동주택 규모검토·사업수지</h1>
      <select aria-label="검토안 선택" value={st.cur} onChange={(e) => setSt({ ...st, cur: +e.target.value })}>{st.list.map((x) => <option key={x.id} value={x.id}>{x.inp.name || `이름 없는 검토안 ${x.id}`}</option>)}</select>
      <nav>
        <button onClick={() => add({}, '새 검토안을 열었습니다. 이전 검토안은 목록에 남아 있습니다.')}>새 검토안</button>
        <button onClick={() => add({ ...clone(inp), name: `${inp.name || '검토안'} (사본)` }, '사본을 만들었습니다.')}>사본 만들기</button>
        <button onClick={() => add(clone(SAMPLE), '예시를 열었습니다.')}>예시 열기</button>
        <button onClick={undo}>되돌리기</button>
        <button onClick={() => file.current.click()}>파일 열기</button>
        <button onClick={toJson}>파일로 저장</button>
        <button onClick={() => print()}>인쇄</button>
        <button className="main" aria-disabled={!!xlsxWhy} onClick={toXlsx}>엑셀 개요 받기</button>
        <input ref={file} type="file" accept=".json" hidden onChange={fromJson} />
      </nav>
    </header>
    <p className="msg" role="status">{msg}</p>
    <main>
      <section className="in" aria-label="입력">
        <h2>대지와 규모</h2>
        <div className="grid">
          {F('name', '사업명', '', '', { text: true, wide: true })}
          <label className="f"><span>시·도</span><select id="sido" value={inp.sido} onChange={(e) => { edit((x) => ({ ...x, sido: e.target.value, si: '' })); warnOwn(); }}><option value="">선택</option>{Object.keys(SIDO_SGG).map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="f"><span>시·군·구</span><select id="si" value={inp.si} onChange={(e) => { set('si')(e.target.value); warnOwn(); }}><option value="">선택</option>{sgg.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="f"><span>용도지역</span><select id="zone" value={inp.zone} onChange={(e) => set('zone')(e.target.value)}><option value="">선택</option>{['1종일반', '2종일반', '3종일반', '준주거'].map((x) => <option key={x} value={x}>{x === '준주거' ? '준주거지역' : `제${x}주거지역`}</option>)}<option value="기타">그 밖의 지역 (한도 직접 입력)</option></select></label>
          <label className="f"><span>인허가 유형</span><select id="approval" value={inp.approval} onChange={(e) => set('approval')(e.target.value)}><option>사업계획승인</option><option>건축허가</option></select></label>
          {F('site', '실사용 대지면적', '㎡')}{F('up', '최고 지상층수', '층')}{F('down', '지하층수', '층')}
        </div>
        <h2>법규 기준값 <small>지역과 용도지역을 고르면 조례와 법령에서 자동으로 채웁니다. 지구단위계획 지침 등 다른 기준이 있으면 칸을 바로 고치세요. 고친 값을 먼저 적용합니다.</small></h2>
        {inp.si && <p className="note stdsum">자동 {filled}개, 직접 입력 {owns.length}개{owns.length > 0 && <button onClick={() => { edit((x) => { owns.forEach((o) => { x[o.key] = ''; }); return x; }); setMsg('직접 입력한 기준값을 모두 자동값으로 바꿨습니다. ‘되돌리기’로 복구할 수 있습니다.'); }}>모두 자동값으로</button>}</p>}
        <div className="grid">{['bcrPlan', 'farPlan', 'landPlanRatio', 'pkU85', 'pkO85', 'shopDenom', 'disRatio', 'evRatio', 'commFactor', 'openRatio'].map(A)}</div>
        <p className="note">공동주택 주차 적용 기준: {d.basis.parkText || '지역을 고르면 표시합니다'}</p>

        <h2 id="types" tabIndex={-1}>세대 타입 <small>엑셀 표를 복사해 칸에 붙여넣을 수 있습니다.</small></h2>
        <div className="scroll"><table className="types"><thead><tr><th>구분</th><th>타입명</th><th>전용면적 ㎡</th><th>세대수</th><th>벽체공용 ㎡</th><th><span className="sr">행 관리</span></th></tr></thead>
          <tbody>{inp.types.map((t, i) => <tr key={t.id}>
            <td><select aria-label={`${i + 1}행 구분`} value={t.grp} onChange={(e) => setType(i, 'grp', e.target.value)}><option>분양</option><option>임대</option></select></td>
            {COLS.map((k) => <td key={k}><input aria-label={`${i + 1}행 ${{ name: '타입명', ex: '전용면적', n: '세대수', wall: '벽체공용' }[k]}`} className={`${k === 'name' ? '' : 'n'}${k !== 'name' && isBad(t[k]) ? ' bad' : ''}`} value={t[k]} placeholder={k === 'wall' && d.types[i]?.ex && d.types[i].wallIn === null ? nf(EST.wall.v[1] * d.types[i].ex, 4) : ''} onPaste={paste(i, k)} onChange={(e) => setType(i, k, e.target.value)} /></td>)}
            <td><button aria-label={`${i + 1}행 빼기`} disabled={inp.types.length === 1} onClick={() => { edit((x) => { x.types.splice(i, 1); return x; }); setMsg('타입 한 줄을 뺐습니다. ‘되돌리기’로 복구할 수 있습니다.'); }}>빼기</button></td></tr>)}</tbody></table></div>
        <button onClick={() => edit((x) => { const l = x.types[x.types.length - 1]; x.types.push({ ...BLANK.types[0], id: nextId(x.types), grp: l.grp }); return x; })}>타입 추가</button>

        <h2>면적 <small>아는 값만 넣으세요. 비운 칸은 추정하고 연필로 표시합니다.</small></h2>
        <div className="grid">
          {F('a.bldg', '건축면적', '㎡', d.bldg.src === '없음' ? '비우면 층수로 추정' : estHint(d.bldg, 'bldg'))}{F('a.core', '계단·복도(코어) 합계', '㎡', estHint(d.core, 'core'))}{F('a.mech', '기계실·전기실', '㎡', estHint(d.mech, 'mech'))}
          {F('a.commUp', '부대복리 지상', '㎡', estHint(d.commUp, 'comm'))}{F('a.commDn', '부대복리 지하', '㎡', estHint(d.commDn, 'comm'))}{F('a.parkDn', '지하주차장', '㎡', estHint(d.parkDn, 'park'))}
          {F('a.shopUp', '근린생활 지상', '㎡', '비우면 0')}{F('a.shopDn', '근린생활 지하', '㎡', '비우면 0')}{F('a.parkUp', '지상 주차장(옥내)', '㎡', '비우면 0. 용적률 제외')}
          {F('a.farOut', '피난안전구역 등', '㎡', '비우면 0. 용적률 제외')}
        </div>
        <h2>계획값 <small>법정 기준과 비교합니다. 비우면 판정하지 않습니다.</small></h2>
        <div className="grid">
          {F('p.park', '공동주택 주차', '대', d.parkHousing !== null ? `법정 ${d.parkHousing}대` : '')}{F('p.parkShop', '근생 주차', '대', d.parkShop ? `법정 ${d.parkShop}대` : '')}{F('p.parkUpCars', '이 중 지상 주차', '대', '지하 면적 추정에서 제외')}
          {F('p.land', '조경면적', '㎡')}{F('p.office', '관리사무소 등', '㎡')}{F('p.comm', '주민공동시설', '㎡', '시설별 전용면적 합')}{F('p.roadW', '진입도로 폭', 'm')}{F('p.guard', '경비실', '㎡', '개요 표기용')}
          {F('p.dis', '장애인전용 주차', '대')}{F('p.ev', '전기차 전용주차', '대')}{F('p.open', '공개공지', '㎡')}
          <label className="f"><span>주동 형식</span><select id="coreType" value={inp.coreType} onChange={(e) => set('coreType')(e.target.value)}><option>계단실형</option><option>복도형</option></select></label>
          {inp.coreType !== '복도형' && inp.approval !== '건축허가' && <>{F('p.stairs', '계단실 수', '개', '전체 동 합계')}{d.up >= 22 && F('p.stairs3', '이 중 3세대 이상', '개', '한 층에 3세대 이상 쓰는 계단실')}</>}{F('p.lift', '승용승강기', '대', '전체 동 합계')}{inp.approval === '건축허가' && F('p.liftArea', '6층 이상 거실면적', '㎡', '승강기 대수 산정용')}
          <label className="f"><span>교통영향평가 지역</span><select id="trafficArea" value={(inp.sido === '경기도' ? ['정비지역', '교통권역'] : ['읍·동', '면']).includes(inp.trafficArea) ? '' : inp.trafficArea} onChange={(e) => set('trafficArea')(e.target.value)}><option value="">모름</option>{inp.sido === '경기도' ? <><option value="읍·동">읍·동 지역</option><option value="면">면 지역</option></> : <><option value="정비지역">도시교통정비지역</option><option value="교통권역">교통권역</option></>}<option value="해당 없음">둘 다 아님</option></select></label>
        </div>
        {d.kinds.length > 0 && <fieldset id="fac" tabIndex={-1}><legend>계획에 포함한 주민공동시설</legend>{d.kinds.map((k) => <label key={k}><input type="checkbox" checked={!!inp.fac[k]} onChange={(e) => edit((x) => { x.fac[k] = e.target.checked; return x; })} />{k}</label>)}</fieldset>}
        <h2 id="fin" tabIndex={-1}>사업수지 <small>일반 분양사업 기준, 부가가치세 제외. 분양가·토지비·공사비는 시장 값이라 기본값을 넣지 않습니다.</small></h2>
        <div className="grid">
          {F('f.price', '기본 분양가', '만원/3.3㎡', '공급면적 기준')}{inp.types.some((t) => t.grp === '임대') && F('f.rentPrice', '임대주택 매각가', '만원/3.3㎡', '공급면적 기준')}{(d.shopUp.v || 0) + (d.shopDn.v || 0) > 0 && F('f.shopPrice', '근생 분양가', '만원/3.3㎡', '근생 연면적 기준')}
          {F('f.land', '토지비', '억원', '취득세 제외')}{F('f.build', '공사비', '만원/3.3㎡', '전체연면적 기준')}{F('f.design', '설계·감리비', '억원')}
          {F('f.sell', '판매비', '%', '매출 대비')}{F('f.admin', '일반관리비', '억원')}{F('f.reserve', '예비비', '%', '공사비 대비')}
          {F('f.loan', '대출금', '억원', '없으면 0')}{F('f.rate', '대출 금리', '%', '연 이율')}{F('f.months', '대출 기간', '개월', '전액을 전 기간 쓴 것으로 계산')}{F('f.fee', '대출 수수료', '%', '대출금 대비')}{F('f.other', '그 밖의 비용', '억원', '부담금, 보증 수수료 등')}
        </div>
        {d.N > 0 && <details><summary>타입별 분양가 따로 넣기</summary><div className="grid">{inp.types.map((t, i) => +t.ex > 0 && +t.n > 0 && <Field key={t.id} id={`price${i}`} label={t.name || `${i + 1}번째 타입`} v={t.price} on={(v) => setType(i, 'price', v)} unit="만원/3.3㎡" bad={isBad(t.price)} hint={`비우면 ${t.grp === '임대' ? '임대주택 매각가' : '기본 분양가'}`} />)}</div></details>}
        <h2>세율과 부담금 <small>법령과 시·도 조례에서 자동으로 채웁니다. 다른 값이 있으면 바로 고치고, 해당하지 않으면 0을 넣으세요.</small></h2>
        <div className="grid">{m.rates.map((r) => <Auto key={`${st.cur}-${r.key}`} x={r} raw={inp.f[r.k]} on={set(r.key)} none={{ transRate: '시·군·구를 고르면 채웁니다', transStd: '세대 타입과 최고 지상층수를 넣으면 채웁니다' }[r.k] || '세대 타입을 넣으면 채웁니다'} />)}</div>
        <details><summary>세대당 주차 기준 바꾸기</summary>
          <p className="note">적용 중: {d.basis.parkText || '지역을 고르면 표시합니다'}. 조례의 세대당 기준은 이미 계산에 들어 있습니다. 관할 주차장 조례와 주택 조례에서 확인한 값이 있으면 넣으세요. 세대당 값을 넣으면 구간별 기준을 대신합니다.</p>
          <div className="grid">{F('pkMin30', '30㎡ 미만 세대당', '대', '비우면 60㎡ 이하 값')}{F('pkMin60', '60㎡ 이하 세대당', '대')}{F('pkMin', '60㎡ 초과 세대당', '대')}{F('pkMinOver', '85㎡ 초과 세대당', '대', '비우면 60㎡ 초과 값')}</div>
          <label className="check"><input id="ordOk" type="checkbox" checked={!!inp.ordOk} onChange={(e) => set('ordOk')(e.target.checked)} />관할 주차장 조례와 주택 조례를 직접 확인했고, 위 적용 기준보다 강한 기준이 없습니다.</label>
          <label className="f"><span>평형이 섞일 때 주차 비교 방식 (허가권자에게 확인한 경우)</span><select id="pkCmp" value={inp.pkCmp || ''} onChange={(e) => set('pkCmp')(e.target.value)}><option value="">모름 (큰 쪽으로 계산, 사이 값은 보류)</option><option value="합계">합계끼리 비교</option><option value="평형">평형마다 비교</option></select></label></details>
        <details><summary>개요 표기 항목</summary><div className="grid">{F('addr', '대지위치', '', '', { text: true, wide: true })}{F('zoneText', '지역지구 병기', '', '', { text: true, wide: true })}{F('use', '용도', '', '', { text: true, wide: true })}{F('road', '도로', '', '', { text: true })}{F('struct', '구조', '', '', { text: true })}{F('height', '최고높이', 'm')}</div></details>
      </section>

      <section className="sheet" aria-label="검토 결과">
        <div className="title"><h2>{inp.name || '검토안'}</h2><p>{!d.N ? '세대 타입의 전용면적과 세대수를 넣으면 계산을 시작합니다.' : ng.length ? <b className="red">부적합 {ng.length}건: {ng.map((x) => x.name).join(', ')}</b> : left ? `아직 판정하지 못한 항목이 ${left}건 있습니다.` : held ? `부적합 항목은 없으나 판단을 보류한 항목이 ${held}건 있습니다. 비고의 확인필요 내용을 확인하세요.` : pencils.length ? '부적합 항목은 없으나 추정값이 섞여 있습니다.' : '모든 항목을 입력값으로 판정했고 부적합이 없습니다.'}</p></div>
        {m.ready && <p className="finsum"><button onClick={() => goto('finout')}>사업수지: {m.v.profit < 0 ? '손실' : '이익'} {E(Math.abs(m.v.profit))}억원, 매출 대비 {nf(m.v.margin, 1)}%{m.est ? ' (면적 추정)' : ''}</button></p>}
        {d.errs.length > 0 && <ul className="errs">{d.errs.map((x) => <li key={x}>{x}</li>)}</ul>}
        <table className="checks"><thead><tr><th>항목</th><th>기준</th><th>계획</th><th>판정</th></tr></thead><tbody>
          {d.checks.map((c) => { const L = LAW[c.law]; return [
            <tr key={c.id}><th scope="row"><button className="law" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>{c.name}</button></th>
              <td>{c.req}{c.reqSrc && c.reqSrc !== '없음' && <small> {c.reqSrc}</small>}{c.note && <small className="nl">{c.note}</small>}</td>
              <td className="r">{['kind', 'green'].includes(c.id) ? '' : <Num x={c.plan} d={c.unit === '대' ? 0 : 2} unit={c.unit} range />}</td>
              <td className="v">{c.st === 'need' ? <button className="stamp need" onClick={() => goto(c.id === 'lift' ? (!(d.up > 0) ? 'up' : inp.approval === '건축허가' || inp.coreType === '복도형' || +inp.p.stairs > 0 ? 'p.lift' : 'p.stairs') : c.id === 'far' && d.farLim.v ? 'site' : c.id === 'bcr' && !d.bcrLim.v ? 'bcrPlan' : c.id === 'land' && !d.landLim.v ? 'landPlanRatio' : !d.N ? 'types' : FOCUS[c.id])}>입력하기</button> : <span className={`stamp ${c.st}`}>{VERDICT[c.st]}</span>}</td></tr>,
            open === c.id && <tr key={c.id + 'l'} className="lawrow"><td colSpan={4}>{c.ord && <><b>{c.ord.law} {c.ord.art} (시행 {c.ord.eff})</b><blockquote>{c.ord.text}</blockquote></>}{(L.text || !c.ord) && <><b>{L.law} {L.art}{L.eff && ` (시행 ${L.eff})`}</b>{L.text ? <blockquote>{L.text}</blockquote> : <p>원문 확인필요</p>}</>}<p>요약: {L.brief}</p></td></tr>]; })}
        </tbody></table>
        {pencils.length > 0 && <p className="todo">추정으로 채운 값 {pencils.length}개: {pencils.map(([n, , t]) => <button key={n} onClick={() => goto(t)}>{n}</button>)}</p>}

        {d.N > 0 && <>
          <h3>용도별 면적 (㎡)</h3>
          <div className="scroll"><table className="area"><thead><tr><th>구분</th><th>지상</th><th>지하</th></tr></thead><tbody>
            <tr><th scope="row">공동주택(공급)</th><td><Num x={d.supply} d={4} /></td><td /></tr>
            <tr><th scope="row">부대복리시설</th><td><Num x={d.commUp} d={4} /></td><td><Num x={d.commDn} d={4} /></td></tr>
            <tr><th scope="row">기계실·전기실</th><td /><td><Num x={d.mech} d={4} /></td></tr>
            <tr><th scope="row">주차장</th><td>{d.parkUp.v ? <Num x={d.parkUp} d={4} /> : ''}</td><td><Num x={d.parkDn} d={4} /></td></tr>
            <tr><th scope="row">근린생활시설</th><td><Num x={d.shopUp} d={4} /></td><td>{d.shopDn.v ? <Num x={d.shopDn} d={4} /> : ''}</td></tr></tbody>
            <tfoot><tr><th scope="row">합계</th><td><Num x={d.above} d={4} range /></td><td><Num x={d.below} d={4} range /></td></tr><tr><th scope="row">전체연면적</th><td colSpan={2}><Num x={d.total} d={4} range /></td></tr></tfoot></table></div>
          <h3>세대별 면적 (㎡)</h3>
          <div className="scroll"><table className="area"><thead><tr><th>타입</th><th>세대</th><th>전용</th><th>벽체공용</th><th>계단·복도</th><th>공급</th><th>기타공용</th><th>계약</th></tr></thead><tbody>
            {d.rows.map((r, i) => { const w = (v, s) => <Num x={{ v, src: s }} d={4} />, sup = [d.core.src, r.wallSrc].includes('추정') ? '추정' : '입력'; return <tr key={i}><th scope="row">{r.name || '-'}</th><td>{r.n}</td><td>{w(r.ex, '입력')}</td><td>{w(r.wall, r.wallSrc)}</td><td>{w(r.core, d.core.src)}</td><td>{w(r.supply, sup)}</td><td>{w(r.park === null ? null : r.etc + r.park, [d.etc.src, d.pk.src].includes('추정') ? '추정' : '입력')}</td><td>{w(r.contract, d.contract.src)}</td></tr>; })}</tbody>
            <tfoot><tr><th scope="row">합계</th><td>{nf(d.N, 0)}</td><td>{nf(d.EX, 4)}</td><td><Num x={d.wall} d={4} /></td><td><Num x={d.core} d={4} /></td><td><Num x={d.supply} d={4} /></td><td>{d.pk.v === null ? '' : <Num x={{ v: d.etc.v + d.pk.v, src: [d.etc.src, d.pk.src].includes('추정') ? '추정' : '입력' }} d={4} />}</td><td><Num x={d.contract} d={4} /></td></tr></tfoot></table></div>
        </>}
        {m.used && <Finance m={m} />}
        {d.audit.length > 0 && <p className="audit">{d.audit.every((x) => x.ok) ? '검산 3건 일치' : <b className="red">검산 불일치: {d.audit.filter((x) => !x.ok).map((x) => x.name).join(', ')}</b>} <small>용도별 합계, 계약면적과 근생, 타입별 합을 서로 다른 순서로 더해 비교합니다.</small></p>}
        <div className="basis"><p><span className="ink">검은 숫자</span>는 입력값과 그 계산 결과, <span className="pencil">연필 숫자</span>는 추정값입니다. 추정계수는 사업승인 완료 3개 단지와 전용 59㎡ 위주 단지 1곳의 실적에 여유를 더한 값이며 표본이 적어 초기 검토용입니다.</p>
          <p>법령 확인일 {LAW_CHECKED}. {d.basis.hasOrd ? `건폐율·용적률 조례 자료 확인일 ${d.basis.ordChecked}. 조경·공개공지·주민공동시설 조례 확인일 ${LAW_CHECKED}.` : inp.sido ? '이 지역은 건폐율·용적률 조례 자료가 없습니다. 조례 확인필요.' : ''}{d.basis.hasOrd && old && <b className="red"> 확인한 지 90일이 지났습니다. 조례 개정 여부를 다시 확인하세요.</b>}</p>
          {d.basis.park ? <><p>주차장 조례: {d.basis.park.name} {d.basis.park.by} (시행 {d.basis.park.eff}, 확인일 {LAW_CHECKED}){d.basis.park.effNote && `. ${d.basis.park.effNote}`}</p>{d.basis.park.t && <blockquote>{d.basis.park.t}</blockquote>}</> : inp.si && <p><b className="red">주차장 조례 확인필요.</b> 이 지역은 부설주차장 설치기준 원문을 확인하지 못했습니다.</p>}
          {d.basis.hasOrd && <ul>{[d.basis.ordBcr, d.basis.ordFar, d.basis.ordShop, d.basis.ordDis, d.basis.ordLand, d.basis.ordComm].filter(Boolean).map((x) => <li key={x}>{x}</li>)}{d.basis.ordNote && <li>{d.basis.ordNote}</li>}</ul>}
          <p>V{__VERSION__}. 개발자 : 최감용</p></div>
      </section>
    </main></>;
}
createRoot(document.getElementById('root')).render(<App />);
