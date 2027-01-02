/* 주변 실거래 시세(참고값). 거래 자료를 붙여넣으면 전용 ㎡당 중위값을 낸다. 분양가 칸에는 넣지 않는다.
   해제된 거래와 지분 거래는 뺀다. 표본이 10건 미만이면 중위값을 시세로 보이지 않는다 */
export const MIN_N = 10;
export const BANDS = [['60㎡ 이하', (x) => x <= 60], ['60㎡ 초과 85㎡ 이하', (x) => x > 60 && x <= 85], ['85㎡ 초과', (x) => x > 85]];
const N = (s) => { const n = Number(String(s ?? '').replace(/[,\s"]/g, '')); return String(s ?? '').trim() === '' || Number.isNaN(n) ? null : n; };
const day = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/* 형식 1: 조회 도구의 글. "- 2026-11-30 원곡동 1002 ○○ 10층 2021년 준공 전용 59.974㎡ 61,800만원 (…), 중개거래 [해제된 거래 …]" */
const LINE = /^\s*-\s*(\d{4}-\d{2}-\d{2})\s+(.+?)\s+전용\s*([\d.,]+)\s*㎡\s*([\d,]+)\s*만원(.*)$/;
function fromText(text) {
  const rows = []; let bad = 0, head = null;
  for (const l of text.split('\n')) {
    const h = l.match(/^(.*실거래가).*?맞는 거래\s*([\d,]+)건/); if (h) { head = { total: (head?.total || 0) + N(h[2]), presale: (head?.presale || false) || /분양권|입주권/.test(h[1]), apt: (head?.apt || false) || /아파트 매매/.test(h[1]) }; continue; }
    if (!/^\s*-\s*\d{4}-/.test(l)) continue;
    const m = l.match(LINE); if (!m) { bad += 1; continue; }
    const built = m[2].match(/(\d{4})년 준공/), floor = m[2].match(/(-?\d+)층/);
    rows.push({ date: m[1], name: m[2].replace(/\s*-?\d+층.*$/, ''), floor: floor ? +floor[1] : null, built: built ? +built[1] : null, ex: N(m[3]), price: N(m[4]), off: /해제/.test(m[5]), share: /지분/.test(m[2] + m[5]) });
  }
  return { rows, bad, total: head?.total ?? null, src: '국토교통부 실거래가 자료 (공공데이터포털)' };
}
/* 형식 2: 국토교통부 실거래가 공개시스템에서 받은 표(CSV, 엑셀에서 복사) */
const split = (l, t) => (t === '\t' ? l.split('\t') : [...l.matchAll(/("([^"]|"")*"|[^,]*)(,|$)/g)].map((m) => m[1]).slice(0, -1).concat(/,$/.test(l) ? [''] : [])).map((x) => x.replace(/^"|"$/g, '').trim());
function fromTable(text) {
  const ls = text.replace(/\r/g, '').split('\n'), at = ls.findIndex((l) => /전용면적/.test(l) && /거래금액/.test(l)); if (at < 0) return null;
  const t = ls[at].includes('\t') ? '\t' : ',', H = split(ls[at], t), col = (re) => H.findIndex((h) => re.test(h));
  const c = { ex: col(/전용면적/), price: col(/거래금액/), ym: col(/계약년월/), d: col(/^계약일/), name: col(/단지명/), floor: col(/^층/), built: col(/건축년도/), off: col(/해제사유/), gu: col(/시군구/), kind: col(/거래유형/) };
  const rows = []; let bad = 0;
  ls.slice(at + 1).filter((l) => l.trim()).forEach((l) => {
    const v = split(l, t), ex = N(v[c.ex]), price = N(v[c.price]), ym = String(v[c.ym] ?? '').replace(/\D/g, ''); if (!(ex > 0) || !(price > 0) || ym.length !== 6) { bad += 1; return; }
    rows.push({ date: day(ym.slice(0, 4), ym.slice(4), N(v[c.d]) || 1), name: [v[c.gu], v[c.name]].filter(Boolean).join(' '), floor: N(v[c.floor]), built: N(v[c.built]), ex, price, off: c.off >= 0 && /\d/.test(v[c.off] || ''), share: /지분/.test(l) });
  });
  return { rows, bad, total: null, src: H.some((h) => /시군구/.test(h)) ? '국토교통부 실거래가 공개시스템에서 받은 표' : '붙여넣은 표 (출처 확인필요)' };
}
export function parseDeals(text) { return fromTable(text) || fromText(text); }

const q = (a, p) => { const i = (a.length - 1) * p, k = Math.floor(i); return a[k] + (a[Math.min(k + 1, a.length - 1)] - a[k]) * (i - k); };
/** 전용면적 구간마다 중위값. mk = { rows, at, src, total, bad, built: 준공 이 해부터 } */
export function market(mk) {
  if (!mk?.rows?.length) return null;
  const seen = new Set(), off = mk.rows.filter((r) => r.off).length, share = mk.rows.filter((r) => !r.off && r.share).length; let dup = 0;
  const from = N(mk.built), live = mk.rows.filter((r) => { if (r.off || r.share || !(r.ex > 0) || !(r.price > 0)) return false; const k = [r.date, r.name, r.floor, r.ex, r.price].join('|'); if (seen.has(k)) { dup += 1; return false; } seen.add(k); return true; });
  /* 준공 연도가 없는 거래(분양권 등)는 새 아파트로 보아 남긴다 */
  const use = live.filter((r) => !from || r.built === null || r.built >= from), days = use.map((r) => r.date).sort();
  const bands = [...BANDS, ['전체', () => true]].map(([name, f]) => { const a = use.filter((r) => f(r.ex)).map((r) => r.price / r.ex).sort((x, y) => x - y), n = a.length;
    return n >= MIN_N ? { name, n, med: q(a, 0.5), q1: q(a, 0.25), q3: q(a, 0.75), mean: a.reduce((s, x) => s + x, 0) / n } : { name, n, med: null }; });
  return { bands, n: use.length, off, share, dup, old: live.length - use.length, bad: mk.bad || 0, cut: mk.total && mk.total > mk.rows.length ? mk.total : null, from: days[0], to: days[days.length - 1], at: mk.at, src: mk.src };
}
/** 전용 ㎡당 만원 → 이 계획의 전용률로 바꾼 공급 3.3㎡당 만원 */
export const toSupply = (perEx, d) => (d.supply?.v > 0 ? (perEx * d.EX) / d.supply.v / 0.3025 : null);
