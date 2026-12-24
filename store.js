/* ===== ที่เก็บข้อมูลในเบราว์เซอร์ (IndexedDB) ไม่มีการส่งข้อมูลออก ===== */
const DBN = 'jadlem', DBV = 1, SCHEMA = 1, APPID = 'jadlem-backup';
/* อัปเกรดข้อมูลรุ่นเก่า: MIG[n] แปลงรุ่น n เป็น n+1 */
const MIG = {};
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2)).toLowerCase();
const IMG = new Map(); /* รูปของงานที่เปิดอยู่ id → {data,w,h} */
class StoreError extends Error { constructor(code, e) { super(code); this.code = code; this.cause = e; } }
const Store = {
  db: null, mem: null, onclosed: null,
  async open() {
    if (this.db || this.mem) return;
    try {
      this.db = await new Promise((ok, no) => {
        const r = indexedDB.open(DBN, DBV); let t = setTimeout(() => no(new Error('timeout')), 8000);
        r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('jobs', { keyPath: 'id' }); d.createObjectStore('images', { keyPath: 'id' }); d.createObjectStore('versions', { keyPath: 'vid', autoIncrement: true }).createIndex('job', 'id'); d.createObjectStore('meta'); };
        r.onsuccess = () => { clearTimeout(t); ok(r.result); }; r.onerror = () => { clearTimeout(t); no(r.error); }; r.onblocked = () => { clearTimeout(t); no(new Error('blocked')); };
      });
      this.db.onversionchange = e => { this.db.close(); this.db = null; this.gone = true; if (this.onclosed) this.onclosed(e.newVersion === null ? 'wiped' : 'lost'); };
      this.db.onclose = () => { this.db = null; this.gone = true; if (this.onclosed) this.onclosed('lost'); };
    } catch (e) { this.mem = { jobs: new Map(), images: new Map(), versions: new Map(), meta: new Map(), n: 0 }; }
  },
  /* ทำงานใน transaction เดียว: fn(store) คืน promise ของผลลัพธ์หลังบันทึกเสร็จจริง */
  tx(names, mode, fn) {
    if (this.gone) return Promise.reject(new StoreError('closed'));
    if (this.mem) return Promise.resolve(fn(n => this.memStore(n)));
    return new Promise((ok, no) => {
      let t, out, err; try { t = this.db.transaction(names, mode, { durability: 'strict' }); } catch (e) { return no(new StoreError('closed', e)); }
      t.oncomplete = () => ok(out); t.onabort = () => no(err || new StoreError(t.error && t.error.name === 'QuotaExceededError' ? 'quota' : 'write', t.error)); t.onerror = () => {};
      const st = n => { const s = t.objectStore(n), w = r => new Promise((a, b) => { r.onsuccess = () => a(r.result); r.onerror = () => b(r.error); }); return { get: k => w(s.get(k)), put: (v, k) => w(k === undefined ? s.put(v) : s.put(v, k)), del: k => w(s.delete(k)), all: () => w(s.getAll()), keys: () => w(s.getAllKeys()), byJob: k => w(s.index('job').getAll(k)) }; };
      Promise.resolve(fn(st)).then(v => { out = v; }, e => { err = e instanceof StoreError ? e : new StoreError(e && e.name === 'QuotaExceededError' ? 'quota' : 'write', e); try { t.abort(); } catch (_) { no(err); } });
    });
  },
  memStore(n) { const m = this.mem[n], self = this; const P = v => Promise.resolve(v); return { get: k => P(m.get(k)), put: (v, k) => { if (n === 'versions' && v.vid == null) v.vid = ++self.mem.n; m.set(k !== undefined ? k : n === 'versions' ? v.vid : v.id, structuredClone(v)); return P(); }, del: k => P(m.delete(k)), all: () => P([...m.values()].map(x => structuredClone(x))), keys: () => P([...m.keys()]), byJob: k => P([...m.values()].filter(x => x.id === k).map(x => structuredClone(x))) }; },
  list() { return this.tx(['jobs'], 'readonly', s => s('jobs').all()).then(a => a.sort((x, y) => y.up - x.up)); },
  async load(id) {
    const r = await this.tx(['jobs', 'images'], 'readonly', async s => { const j = await s('jobs').get(id); if (!j) return null; const im = await Promise.all(imgIds(j.data).map(k => s('images').get(k))); return { j, im }; });
    if (!r) throw new StoreError('gone'); r.im.forEach(x => x && IMG.set(x.id, x)); return r.j;
  },
  /* บันทึกเมื่อเลขรุ่นตรงกับที่เปิดไว้เท่านั้น กันสองหน้าต่างเขียนทับกัน */
  save(rec) {
    const ids = imgIds(rec.data);
    return this.tx(['jobs', 'images'], 'readwrite', async s => {
      const old = await s('jobs').get(rec.id); if (old ? old.rev !== rec.rev : rec.rev > 0) throw new StoreError(old ? 'conflict' : 'gone');
      const have = new Set(await s('images').keys()); for (const k of ids) if (!have.has(k) && IMG.has(k)) await s('images').put(Object.assign({}, IMG.get(k), { id: k }));
      const n = Object.assign({}, rec, { rev: rec.rev + 1, schema: SCHEMA, ver: VER, sv: Date.now() }); await s('jobs').put(n); return n.rev;
    });
  },
  /* เก็บฉบับย้อนหลัง: 12 ฉบับล่าสุด และวันละ 1 ฉบับ ย้อนไป 30 วันที่มีการแก้ */
  async snap(rec, why) {
    return this.tx(['versions', 'images'], 'readwrite', async s => {
      const v = s('versions'), old = (await v.byJob(rec.id)).sort((a, b) => b.at - a.at), js = JSON.stringify(rec.data); if (old[0] && old[0].json === js) return;
      const have = new Set(await s('images').keys()); for (const k of imgIds(rec.data)) if (!have.has(k) && IMG.has(k)) await s('images').put(Object.assign({}, IMG.get(k), { id: k }));
      await v.put({ id: rec.id, at: Date.now(), why, json: js, schema: SCHEMA, name: rec.name });
      const day = new Set(); let days = 0; for (let i = 0; i < old.length; i++) { const d = new Date(old[i].at).toDateString(), first = !day.has(d); day.add(d); if (first) days++; if (i >= 11 && !(first && days <= 30)) await v.del(old[i].vid); }
    });
  },
  versions(id) { return this.tx(['versions'], 'readonly', s => s('versions').byJob(id)).then(a => a.sort((x, y) => y.at - x.at)); },
  async loadImgs(ids) { const r = await this.tx(['images'], 'readonly', s => Promise.all(ids.map(k => s('images').get(k)))); r.forEach(x => x && IMG.set(x.id, x)); },
  del(id) { return this.tx(['jobs', 'versions', 'meta'], 'readwrite', async s => { await s('jobs').del(id); for (const v of await s('versions').byJob(id)) await s('versions').del(v.vid); await s('meta').del('bk:' + id); }).then(() => this.gc()); },
  /* ลบรูปที่ไม่มีงานหรือฉบับย้อนหลังใดใช้แล้ว */
  gc() { return this.tx(['jobs', 'versions', 'images'], 'readwrite', async s => { const use = new Set(); (await s('jobs').all()).forEach(j => imgIds(j.data).forEach(k => use.add(k))); (await s('versions').all()).forEach(v => { try { imgIds(JSON.parse(v.json)).forEach(k => use.add(k)); } catch (e) {} }); for (const k of await s('images').keys()) if (!use.has(k)) await s('images').del(k); }); },
  meta(k, v) { return arguments.length > 1 ? this.tx(['meta'], 'readwrite', s => s('meta').put(v, k)) : this.tx(['meta'], 'readonly', s => s('meta').get(k)); },
  async wipe() {
    IMG.clear(); if (this.mem) { this.mem = null; return true; } if (this.db) this.db.close(); this.db = null; this.gone = true;
    await new Promise((ok, no) => { const r = indexedDB.deleteDatabase(DBN); const t = setTimeout(() => no(new StoreError('blocked')), 6000); r.onsuccess = () => { clearTimeout(t); ok(); }; r.onerror = () => { clearTimeout(t); no(new StoreError('write', r.error)); }; });
    if (indexedDB.databases) { const l = await indexedDB.databases(); if (l.some(x => x.name === DBN)) throw new StoreError('blocked'); } return true;
  }
};
/* เดินดูบล็อกทุกบล็อกในงาน */
function eachBlock(d, fn) { const go = a => Array.isArray(a) && a.forEach((b, i) => b && fn(b, a, i)); if (!d) return; go(d.p && d.p.sum3); (d.w || []).forEach(w => WT.forEach(t => { go(w.s && w.s[t[0]]); go(w.f && w.f[t[0]]); })); if (d.i) IT.forEach(t => { go(d.i.s && d.i.s[t[0]]); go(d.i.f && d.i.f[t[0]]); }); go(d.ap && d.ap.b); ((d.fp && d.fp.secs) || []).forEach(s => go(s && s.b)); }
function imgIds(d) { const s = new Set(); eachBlock(d, b => b.t === 'im' && b.id && s.add(b.id)); return [...s]; }

/* ===== ไฟล์สำรอง: zip มี meta.json, job.json และรูป ===== */
async function backupBlob(rec) {
  const z = new JSZip(), ids = imgIds(rec.data), miss = ids.filter(k => !IMG.has(k)); if (miss.length) await Store.loadImgs(miss);
  const list = []; for (const k of ids) { const im = IMG.get(k); if (!im) continue; const m = /^data:image\/(png|jpeg);base64,(.*)$/.exec(im.data); if (!m) continue; const f = `img/${k}.${m[1] === 'png' ? 'png' : 'jpg'}`; z.file(f, m[2], { base64: true, compression: 'STORE' }); list.push({ id: k, f, w: im.w, h: im.h }); }
  z.file('meta.json', JSON.stringify({ app: APPID, schema: SCHEMA, ver: VER, at: Date.now(), id: rec.id, name: rec.name, label: rec.label || '', up: rec.up, cr: rec.cr, imgs: list }));
  z.file('job.json', JSON.stringify(rec.data));
  return z.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/zip' });
}
async function readBackup(file) {
  if (file.size > 400e6) throw new StoreError('big'); let z; try { z = await JSZip.loadAsync(file, { checkCRC32: true }); } catch (e) { throw new StoreError('notzip', e); }
  const text = async n => { const f = z.file(n); if (!f) throw new StoreError('notbackup'); if (f._data && f._data.uncompressedSize > 60e6) throw new StoreError('big'); return f.async('string'); };
  let m, d; try { m = JSON.parse(await text('meta.json')); d = JSON.parse(await text('job.json')); } catch (e) { throw e instanceof StoreError ? e : new StoreError('broken', e); }
  if (!m || m.app !== APPID || typeof m.id !== 'string' || !/^[a-z0-9-]{8,60}$/.test(m.id)) throw new StoreError('notbackup'); if (!(m.schema >= 1)) throw new StoreError('broken'); if (m.schema > SCHEMA) throw new StoreError('newer');
  d = norm(migrate(d, m.schema)); const imgs = []; for (const x of (Array.isArray(m.imgs) ? m.imgs : []).slice(0, 2000)) { if (!x || !/^[a-z0-9-]{8,60}$/.test(x.id) || typeof x.f !== 'string') continue; const f = z.file(x.f); if (!f) continue; const u = await f.async('uint8array'), png = u[0] === 0x89 && u[1] === 0x50, jpg = u[0] === 0xff && u[1] === 0xd8; if (!png && !jpg) continue; const b64 = await f.async('base64'); imgs.push({ id: x.id, w: +x.w || 4, h: +x.h || 3, data: `data:image/${png ? 'png' : 'jpeg'};base64,` + b64 }); }
  const lost = imgIds(d).filter(k => !imgs.some(i => i.id === k)).length; return { meta: { id: m.id, name: String(m.name || '').slice(0, 200), label: typeof m.label === 'string' ? m.label.slice(0, 200) : '', up: +m.up || +m.at || 0, cr: +m.cr || Date.now(), at: +m.at || 0, ver: String(m.ver || '') }, data: d, imgs, lost };
}
function migrate(d, from) { for (let v = from; v < SCHEMA; v++) if (MIG[v]) d = MIG[v](d); return d; }
/* ตรวจโครงข้อมูลจากไฟล์ ตัดสิ่งที่ไม่รู้จัก เติมโครงว่างที่ขาด แต่ไม่แตะข้อความ */
function norm(d) {
  const O = x => x && typeof x === 'object' && !Array.isArray(x) ? x : {}, A = x => Array.isArray(x) ? x : [], T = x => typeof x === 'string' ? x : typeof x === 'number' ? String(x) : '';
  const D = x => { x = O(x); const m = parseInt(x.m, 10); return { d: T(x.d), m: m >= 1 && m <= 12 ? m : null, y: T(x.y) }; }, R = a => A(a).map(r => A(r).map(T));
  const B = a => A(a).map(b => { b = O(b); if (b.t === 'p') return { t: 'p', x: T(b.x) }; if (b.t === 'tb') { const rows = R(b.rows); return rows.length && rows.some(r => r.length) ? { t: 'tb', title: T(b.title), src: T(b.src), rows, al: A(b.al).map(k => /^[lcn]$/.test(k) ? k : '') } : null; } if (b.t === 'im' && /^[a-z0-9-]{8,60}$/.test(b.id)) return { t: 'im', id: b.id, title: T(b.title), src: T(b.src) }; return null; }).filter(Boolean);
  const pick = (o, ks, f) => { o = O(o); const r = {}; ks.forEach(k => { r[k] = (f || T)(o[k]); }); return r; }; d = O(d); const p = O(d.p), q = O(d.q), i = O(d.i), ap = O(d.ap), fp = O(d.fp), ru = O(d.rules), rules = {};
  ['L', 'R', 'T', 'B'].forEach(k => { const n = parseFloat(ru[k]); if (n >= 0.5 && n <= 6) rules[k] = n; }); ['frame2', 'frame3'].forEach(k => { if (typeof ru[k] === 'boolean') rules[k] = ru[k]; }); if (['TH SarabunPSK', 'TH Sarabun New', 'TH SarabunIT๙'].includes(ru.font)) rules.font = ru.font;
  const works = A(d.w).slice(0, 3).map(w => { w = O(w); return Object.assign(pick(w, ['title', 'pct', 'pub']), { a: D(w.a), b: D(w.b), on: true, co: R(w.co), s: pick(w.s, WT.map(t => t[0]), B), f: pick(w.f, WT.map(t => t[0]), B) }); });
  return { level: d.level === 's' ? 's' : 'k', num: d.num === 'th' ? 'th' : 'ar', due: D(d.due), rules, use: pick(d.use, ['x', 'v6', 'v7'], x => !!x),
    p: Object.assign(pick(p, ['name', 'pos', 'lv', 'side', 'no', 'org', 'dept', 'min', 'act', 'tpos', 'tside', 'tno', 'torg', 'tdept', 'age', 'govy', 'ret', 'sal', 'degm', 'lic', 'licno', 'exp', 'duty', 'tduty', 'addr', 'tel', 'mail']), pick(p, ['birth', 'gov', 'licd', 'licx', 'lvd'], D), pick(p, ['edu', 'hist', 'train'], R), { sum3: B(p.sum3) }),
    q: { deg: YRS[q.deg] ? q.deg : '', since: D(q.since), at: D(q.at), havet: T(q.havet), shortt: T(q.shortt), sumt: T(q.sumt), extra: A(q.extra).map(x => { x = O(x); return Object.assign(pick(x, ['pos', 'org', 'job', 'sum']), { a: D(x.a), b: D(x.b), k: x.k === 'g' ? 'g' : '' }); }) },
    w: works.length ? works : [newWork()], i: { title: T(i.title), s: pick(i.s, IT.map(t => t[0]), B), f: pick(i.f, IT.map(t => t[0]), B) },
    v2: { fore: T(O(d.v2).fore), date: D(O(d.v2).date) }, v3: { fore: T(O(d.v3).fore), date: D(O(d.v3).date) }, rf: pick(d.rf, ['th', 'en']), rf3: pick(d.rf3, ['th', 'en']),
    ap: Object.assign(pick(ap, ['kp7', 'deg', 'lic', 'cert', 'hire'], x => !!x), { more: T(ap.more), b: B(ap.b) }), fp: Object.assign(pick(fp, ['title', 'fore', 'th', 'en']), { date: D(fp.date), secs: A(fp.secs).map(s => ({ h: T(O(s).h), b: B(O(s).b) })) }), ct: Object.assign(pick(d.ct, ['title', 'where', 'when', 'url', 'vol', 'iss']), { k: O(d.ct).k === 'web' ? 'web' : 'jr' }),
    ig: A(d.ig).map(T).filter(Boolean) };
}
function newWork() { const e = l => Object.fromEntries(l.map(t => [t[0], []])); return { title: '', pct: '', pub: '', a: { d: '', m: null, y: '' }, b: { d: '', m: null, y: '' }, on: true, co: [], s: e(WT), f: e(WT) }; }
