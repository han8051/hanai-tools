/* radio-rec.js — 생방송 조각(HLS)을 받아 AAC 소리만 꺼내고, 다시 압축하지 않은 채 .m4a로 묶음 */
window.RadioRec = (function(){
'use strict';
/* 받는 일은 Worker에서: 다른 탭을 보고 있어도 느려지지 않게 */
function engine(self){
  let url = '', last = -1, dead = false, fails = 0, stopAt = 0, tail = new Uint8Array(0), kind = 0, pid = -1, path = '', t0 = Date.now();
  const post = (m, tr) => self.postMessage(m, tr || []), wait = ms => new Promise(r => setTimeout(r, ms));
  const get = async (u, bin) => { const c = new AbortController(), t = setTimeout(() => c.abort(), 12000); try { const r = await fetch(u, {signal:c.signal, credentials:'omit', cache:bin ? 'default' : 'no-store'}); if (!r.ok) throw new Error('HTTP ' + r.status); return bin ? new Uint8Array(await r.arrayBuffer()) : {t:await r.text(), u:r.url || u}; } finally { clearTimeout(t); } };
  const stopErr = m => { const e = new Error(m); e.stop = 1; return e; };
  function list(t, base){
    const out = []; let seq = 0, dur = 0, n = 0, target = 6, variant = '';
    if (!/^\s*#EXTM3U/.test(t)) throw new Error('재생 목록이 아님');
    const L = t.split(/\r?\n/);
    for (let i = 0; i < L.length; i++){ const l = L[i].trim(); let m;
      if (/^#EXT-X-STREAM-INF/.test(l)){ for (let j = i+1; j < L.length; j++) if (L[j].trim() && L[j][0] !== '#'){ if (!variant) variant = new URL(L[j].trim(), base).href; break; } }
      else if ((m = /^#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(l))) seq = +m[1];
      else if ((m = /^#EXT-X-TARGETDURATION:(\d+)/.exec(l))) target = +m[1];
      else if ((m = /^#EXT-X-KEY:.*METHOD=([\w-]+)/.exec(l))){ if (m[1] !== 'NONE') throw stopErr('방송사가 복사를 막아 둔 방송이라 녹음하지 않습니다'); }
      else if (/^#EXT-X-MAP/.test(l)) throw stopErr('이 채널의 방송 형식은 녹음을 지원하지 않습니다');
      else if ((m = /^#EXTINF:([\d.]+)/.exec(l))) dur = +m[1];
      else if (l && l[0] !== '#') out.push({seq:seq + n++, dur, u:new URL(l, base).href});
    }
    return {segs:out, target, variant};
  }
  function join(a, b){ const o = new Uint8Array(a.length + b.length); o.set(a); o.set(b, a.length); return o; }
  function audio(d){
    let o = 0; if (d[0] === 0x49 && d[1] === 0x44 && d[2] === 0x33) o = 10 + ((d[6]&127)<<21 | (d[7]&127)<<14 | (d[8]&127)<<7 | d[9]&127);
    if (d[o] === 0xFF && (d[o+1] & 0xF6) === 0xF0) return d.subarray(o);
    if (d[o] !== 0x47) throw stopErr('이 채널의 방송 형식은 녹음을 지원하지 않습니다');
    const parts = []; let len = 0, pmt = -1;
    for (; o + 188 <= d.length; o += 188){
      if (d[o] !== 0x47){ while (o < d.length && d[o] !== 0x47) o++; if (o + 188 > d.length) break; }
      const p = (d[o+1] & 31) << 8 | d[o+2], pusi = d[o+1] & 64, af = d[o+3] >> 4 & 3; let q = o + 4; if (af & 2) q += 1 + d[q]; if (!(af & 1) || q >= o + 188) continue;
      if (p === 0 && pusi){ const s = q + 1 + d[q]; const sl = (d[s+1] & 15) << 8 | d[s+2]; for (let k = s + 8; k + 4 <= s + 3 + sl - 4; k += 4) if (d[k] << 8 | d[k+1]){ pmt = (d[k+2] & 31) << 8 | d[k+3]; break; } }
      else if (p === pmt && pusi){ const s = q + 1 + d[q], sl = (d[s+1] & 15) << 8 | d[s+2], end = s + 3 + sl - 4; let k = s + 12 + ((d[s+10] & 15) << 8 | d[s+11]); let f = -1;
        for (; k + 5 <= end; k += 5 + ((d[k+3] & 15) << 8 | d[k+4])) if (d[k] === 0x0F){ f = (d[k+1] & 31) << 8 | d[k+2]; break; }
        if (f < 0) throw stopErr('이 채널의 소리 형식은 녹음을 지원하지 않습니다'); pid = f; }
      else if (p === pid){ if (pusi && d[q] === 0 && d[q+1] === 0 && d[q+2] === 1) q += 9 + d[q+8]; if (q < o + 188){ parts.push(d.subarray(q, o + 188)); len += o + 188 - q; } }
    }
    const out = new Uint8Array(len); let w = 0; for (const x of parts){ out.set(x, w); w += x.length; } return out;
  }
  /* 온전한 AAC 토막만 내보내고 남은 꼬리는 다음 조각에 이음 */
  function frames(d, gap){
    const b = gap ? d : join(tail, d); let i = 0, s = -1, sec = 0; const keep = [];
    while (i + 7 <= b.length){
      const ok = b[i] === 0xFF && (b[i+1] & 0xF6) === 0xF0, n = ok ? (b[i+3] & 3) << 11 | b[i+4] << 3 | b[i+5] >> 5 : 0;
      if (!ok || n < 8 || (i + n + 1 < b.length && !(b[i+n] === 0xFF && (b[i+n+1] & 0xF6) === 0xF0))){ if (s >= 0) keep.push(b.subarray(s, i)); s = -1; i++; continue; }
      if (i + n > b.length) break;
      if (s < 0) s = i; sec += 1024 / ([96000,88200,64000,48000,44100,32000,24000,22050,16000,12000,11025,8000][b[i+2] >> 2 & 15] || 48000); i += n;
    }
    if (s >= 0) keep.push(b.subarray(s, i)); tail = b.slice(i);
    let len = 0; keep.forEach(x => len += x.length); const o = new Uint8Array(len); let w = 0; keep.forEach(x => { o.set(x, w); w += x.length; }); return {o, sec};
  }
  async function loop(){
    let media = '', first = true;
    while (!dead){
      let pause = 2000;
      try {
        if (!media){ const r = await get(url); const l = list(r.t, r.u); media = l.variant || r.u; }
        const r = await get(media), l = list(r.t, r.u), a = l.segs; pause = Math.max(1000, l.target * 500);
        const pt = new URL(media).pathname.replace(/[^/]*$/, '');
        if (first){ last = a.length ? a[Math.max(0, a.length - 3)].seq - 1 : -1; first = false; }
        else if (a.length && (pt !== path || a[a.length-1].seq < last)){ if (!(pt === path && a[a.length-1].seq >= last - 3)) last = a[Math.max(0, a.length - 2)].seq - 1; post({k:'gap', sec:0}); }
        path = pt;
        for (const s of a){
          if (dead) break; if (s.seq <= last) continue;
          let gap = false; if (s.seq > last + 1){ gap = true; post({k:'gap', sec:(s.seq - last - 1) * (s.dur || l.target)}); }
          let d = null, er; for (let i = 0; i < 3 && !d && !dead; i++) try { d = await get(s.u, true); } catch(e){ er = e; await wait(700); }
          last = s.seq; if (dead) break;
          if (!d){ post({k:'gap', sec:s.dur || l.target}); tail = new Uint8Array(0); throw er; }
          const f = frames(audio(d), gap); fails = 0; if (f.o.length) post({k:'data', d:f.o, sec:f.sec}, [f.o.buffer]);
        }
      } catch(e){
        if (e.stop){ dead = true; post({k:'end', why:e.message}); return; }
        if (++fails % 3 === 0){ media = ''; post({k:'renew', why:e.message}); }
        if (fails > 40){ dead = true; post({k:'end', why:'방송 연결이 끊겨 녹음을 끝냈습니다'}); return; }
        pause = Math.min(8000, 1000 * fails);
      }
      if (stopAt && Date.now() >= stopAt && !dead){ dead = true; post({k:'end', why:''}); return; }
      await wait(stopAt ? Math.min(pause, Math.max(200, stopAt - Date.now())) : pause);
    }
  }
  self.onmessage = e => { const m = e.data; if (m.k === 'start'){ url = m.url; stopAt = m.stopAt || 0; loop(); } else if (m.k === 'url') url = m.url; else if (m.k === 'stopAt') stopAt = m.stopAt; else if (m.k === 'stop' && !dead){ dead = true; post({k:'end', why:''}); } };
}
function start(url, stopAt, on){
  const b = URL.createObjectURL(new Blob(['(' + engine + ')(self)'], {type:'text/javascript'})), w = new Worker(b);
  w.onmessage = e => { on(e.data); if (e.data.k === 'end'){ w.terminate(); URL.revokeObjectURL(b); } };
  w.onerror = e => on({k:'end', why:'녹음기를 켜지 못했습니다' + (e.message ? ' (' + e.message + ')' : '')});
  w.postMessage({k:'start', url, stopAt});
  return {stop:() => w.postMessage({k:'stop'}), url:u => w.postMessage({k:'url', url:u}), stopAt:t => w.postMessage({k:'stopAt', stopAt:t})};
}

/* ── ADTS 토막들 → .m4a (길이·이동이 되는 보통 파일) ── */
const u32 = n => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255], str = s => [...s].map(c => c.charCodeAt(0));
function cat(a){ let n = 0; for (const x of a) n += x.length; const o = new Uint8Array(n); n = 0; for (const x of a){ o.set(x, n); n += x.length; } return o; }
const box = (t, ...c) => { const b = cat(c.map(x => x instanceof Uint8Array ? x : Uint8Array.from(x))); return cat([Uint8Array.from([...u32(b.length + 8), ...str(t)]), b]); };
function words(a){ const o = new Uint8Array(a.length * 4), v = new DataView(o.buffer); for (let i = 0; i < a.length; i++) v.setUint32(i * 4, a[i]); return o; }
function m4a(parts, title, artist, date){
  const sizes = [], out = []; let cfg = null, sum = 0;
  for (const p of parts){
    let i = 0;
    while (i + 7 <= p.length){
      const n = (p[i+3] & 3) << 11 | p[i+4] << 3 | p[i+5] >> 5, h = p[i+1] & 1 ? 7 : 9; if (n <= h || i + n > p.length) break;
      const c = [(p[i+2] >> 6) + 1, p[i+2] >> 2 & 15, (p[i+2] & 1) << 2 | p[i+3] >> 6]; if (!cfg) cfg = c;
      if (c[0] === cfg[0] && c[1] === cfg[1] && c[2] === cfg[2]){ out.push(p.subarray(i + h, i + n)); sizes.push(n - h); sum += n - h; }
      i += n;
    }
  }
  if (!cfg) throw new Error('녹음된 소리가 없습니다');
  const sr = [96000,88200,64000,48000,44100,32000,24000,22050,16000,12000,11025,8000][cfg[1]] || 48000, N = sizes.length, dur = N * 1024, ms = Math.round(dur / sr * 1000);
  const asc = [cfg[0] << 3 | cfg[1] >> 1, (cfg[1] & 1) << 7 | cfg[2] << 3], CH = 50, nc = Math.ceil(N / CH), br = Math.round(sum * 8 / (dur / sr));
  const mat = [0,1,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0, 0,1,0,0, 0,0,0,0, 0,0,0,0, 0,0,0,0, 64,0,0,0], Z4 = [0,0,0,0];
  const esds = box('esds', Z4, [3, 25, 0, 1, 0, 4, 17, 0x40, 0x15, 0, 0, 0], u32(br), u32(br), [5, 2, ...asc, 6, 1, 2]);
  const mp4a = box('mp4a', [0,0,0,0,0,0,0,1, 0,0,0,0,0,0,0,0, 0,cfg[2] || 2, 0,16, 0,0,0,0], [sr >> 8 & 255, sr & 255, 0, 0], esds);
  const te = s => new TextEncoder().encode(s), item = (k, s) => box(k, box('data', [0,0,0,1, 0,0,0,0], te(s)));
  const make = off => {
    const co = new Array(nc); let o = off; for (let i = 0; i < N; i++){ if (i % CH === 0) co[i / CH] = o; o += sizes[i]; }
    const rest = N % CH, stsc = rest && nc > 1 ? [0, 2, 1, CH, 1, nc, rest, 1] : [0, 1, 1, rest && nc === 1 ? rest : CH, 1];
    const stbl = box('stbl', box('stsd', Z4, u32(1), mp4a), box('stts', words([0, 1, N, 1024])), box('stsc', words(stsc)), box('stsz', words([0, 0, N]), words(sizes)), box('stco', words([0, nc]), words(co)));
    const minf = box('minf', box('smhd', Z4, Z4), box('dinf', box('dref', Z4, u32(1), box('url ', [0,0,0,1]))), stbl);
    const mdia = box('mdia', box('mdhd', Z4, Z4, Z4, u32(sr), u32(dur), [0x55,0xC4,0,0]), box('hdlr', Z4, Z4, str('soun'), Z4, Z4, Z4, str('Sound'), [0]), minf);
    const trak = box('trak', box('tkhd', [0,0,0,7], Z4, Z4, u32(1), Z4, u32(ms), Z4, Z4, [0,0,0,0,1,0,0,0], mat, Z4, Z4), mdia);
    const meta = box('udta', box('meta', Z4, box('hdlr', Z4, Z4, str('mdir'), str('appl'), Z4, Z4, [0]), box('ilst', item('\u00a9nam', title), item('\u00a9ART', artist), item('\u00a9day', date))));
    return box('moov', box('mvhd', Z4, Z4, Z4, u32(1000), u32(ms), [0,1,0,0, 1,0,0,0], Z4, Z4, mat, new Uint8Array(24), u32(2)), trak, meta);
  };
  const ftyp = box('ftyp', str('M4A '), u32(512), str('M4A mp42isom')), mv = make(0).length, moov = make(ftyp.length + mv + 8);
  return {blob:new Blob([ftyp, moov, Uint8Array.from([...u32(sum + 8), ...str('mdat')]), ...out], {type:'audio/mp4'}), sec:dur / sr};
}
return {start, m4a, engine};
})();
