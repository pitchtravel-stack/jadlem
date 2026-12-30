/* ===== ขอใช้งานและเข้าใช้ ส่งเฉพาะข้อมูลที่ใช้ login และจำนวนไฟล์ที่ทำ ไม่ส่งเนื้อหางาน ===== */
const AUTH_URL = 'https://script.google.com/macros/s/AKfycbyuk94BZOmgNA9vZ-WmEmIidpblTS6ejMDGJm-WJUN1g4Wo3KWNxd1_nwRdEzfPHQo/exec';
const Login = {
  K: 'jadlem-login', s: null, fresh: null, act: Date.now(),
  boxes() { const a = []; try { a.push(sessionStorage); } catch (e) {} try { a.push(localStorage); } catch (e) {} return a; },
  read() { for (const b of this.boxes()) try { const v = JSON.parse(b.getItem(this.K)); if (v && v.email) return v; } catch (e) {} return null; },
  keep(v) { this.s = v; for (const b of this.boxes()) try { b.removeItem(this.K); } catch (e) {} try { (v.own ? localStorage : sessionStorage).setItem(this.K, JSON.stringify(v)); } catch (e) {} },
  /* รอรหัสอยู่แล้วสลับไปดูอีเมล มือถืออาจโหลดหน้านี้ใหม่ จำไว้ 10 นาทีเฉพาะแท็บนี้ ไม่เก็บตัวรหัส */
  W: 'jadlem-wait',
  hold(v) { try { if (v) sessionStorage.setItem(this.W, JSON.stringify(v)); else sessionStorage.removeItem(this.W); } catch (e) {} },
  held() { try { const v = JSON.parse(sessionStorage.getItem(this.W)); return v && v.email && Date.now() - v.at < 6e5 ? v : null; } catch (e) { return null; } },
  clear() { this.s = null; for (const b of this.boxes()) try { b.removeItem(this.K); } catch (e) {} },
  get on() { return !!AUTH_URL; },
  live(v) { return !!(v && v.sess && v.sx > Date.now()); },
  async call(fn, q) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 40000);
    let r; try { r = await (await fetch(AUTH_URL, { method: 'POST', body: JSON.stringify(Object.assign({ fn }, q)), credentials: 'omit', signal: c.signal })).json(); } catch (e) { const x = new Error('ติดต่อระบบ login ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่'); x.code = 'NET'; throw x; } finally { clearTimeout(t); }
    if (!r || !r.ok) { const x = new Error((r && r.error) || 'ระบบ login ขัดข้อง ลองใหม่อีกครั้ง'); x.code = (r && r.code) || ''; throw x; } return r;
  },
  async gate() { if (!this.on) return; const v = this.read(); if (this.live(v)) this.s = v; else await this.form(v); this.watch(); },
  /* ครบ 8 ชั่วโมงแล้วไม่ตัดงานที่กำลังพิมพ์ ถาม PIN เมื่อไม่ได้ใช้หน้านี้นาน 10 นาที และบันทึกงานเสร็จแล้ว */
  watch() { const seen = () => { this.act = Date.now(); }; ['keydown', 'pointerdown', 'input'].forEach(e => document.addEventListener(e, seen, { passive: true })); setInterval(() => this.lock(), 3e4); },
  /* เบราว์เซอร์ที่ไม่ให้เก็บข้อมูล งานอยู่ในหน้านี้ที่เดียว ห้ามโหลดหน้าใหม่ */
  async lock() { if (rec && Store.mem) return; if (!this.s || this.live(this.s) || Date.now() - this.act < 6e5 || document.querySelector('dialog[open]')) return; if (rec) await flush(); if (dirty || failed) return; location.reload(); },
  word(vol, full) { if (this.on && this.s) this.call('word', { sess: this.s.sess, vol, full }).catch(() => {}); },
  form(old) {
    return new Promise(done => {
      const m = document.createElement('main'), app = $('#app'); m.className = 'end login'; app.hidden = true;
      const DEPT = ['กลุ่มงานการพยาบาล', 'ผู้ป่วยนอก', 'อุบัติเหตุและฉุกเฉิน', 'ผู้ป่วยใน', 'ห้องคลอด', 'ห้องผ่าตัด', 'เภสัชกรรม', 'ทันตกรรม', 'เทคนิคการแพทย์', 'รังสีวิทยา', 'เวชกรรมฟื้นฟู', 'แพทย์แผนไทย', 'บริการปฐมภูมิ', 'งานคุณภาพ', 'บริหารทั่วไป'];
      const mail = (id, x) => `<label for="${id}">Gmail</label><input id="${id}" type="email" autocomplete="email" inputmode="email" autocapitalize="none" spellcheck="false" maxlength="100" value="${E(x || '')}">`;
      const pinIn = (id, l, ac) => `<label for="${id}">${l}</label><input id="${id}" class="pin" type="password" inputmode="numeric" autocomplete="${ac}" maxlength="6">`;
      m.innerHTML = `<h1>ผู้ช่วยจัดเล่มผลงาน</h1><div id="lbox"></div><div id="lms" role="alert"></div><div id="lold"></div><p class="help lfoot">ระบบเก็บชื่อ หน่วยงาน อีเมล วันที่ใช้ และจำนวนไฟล์ Word ที่ทำ เพื่อใช้ในงานคุณภาพ เนื้อหาผลงานอยู่ในเครื่องที่ใช้เท่านั้น<br>รุ่น ${VER}</p>`;
      document.body.append(m); const q = s => m.querySelector(s), say = (t, bad) => { q('#lms').innerHTML = t ? `<p class="note ${bad ? 'warn' : ''}">${E(t)}</p>` : ''; };
      let email = (old && old.email) || '', own = !!(old && old.own), newpin = false, wait = 0, tk = null, busy = false, dv = null;
      const show = (h, f, on) => { clearTimeout(tk); say(''); q('#lbox').innerHTML = h; const F = q('form'); if (F) F.onsubmit = e => { e.preventDefault(); on(F); }; const x = q(f); if (x) x.focus(); };
      const run = async (b, f) => { if (busy) return; busy = true; b.disabled = true; say('กำลังติดต่อระบบ'); try { await f(); } catch (e) { say(e.message + (e.code === 'DENY' ? ' ถ้าคิดว่าไม่ถูกต้อง ให้แจ้งผู้ดูแล' : ''), 1); if (e.code === 'NOUSER' && q('#ljo')) q('#ljo').className = 'pri'; if (e.code === 'AUTH') { this.clear(); const t = e.message; login(); say(t, 1); } if (e.code === 'READY') { const t = e.message; login(); say(t); } } busy = false; b.disabled = false; if (q('#lre')) tick(); };
      const tick = () => { clearTimeout(tk); const b = q('#lre'); if (!b) return; const n = Math.ceil((wait - Date.now()) / 1000); b.disabled = busy || n > 0; b.textContent = n > 0 ? `ขอรหัสใหม่ใน ${n} วินาที` : 'ขอรหัสใหม่'; if (n > 0) tk = setTimeout(tick, 1000); };
      const enter = r => { this.hold(null); this.keep({ email: r.email, name: r.name, admin: !!r.admin, sess: r.sess, sx: r.sx, own, dev: own ? dv.dev : '', dx: own ? dv.dx : 0 }); this.fresh = own ? 'me' : 'sh'; clearTimeout(tk); m.remove(); app.hidden = false; done(); };
      const send = async () => { let t = ''; try { await this.call('request', { email }); } catch (e) { if (!/รหัสเพิ่งส่งไป/.test(e.message)) throw e; t = 'เพิ่งส่งรหัสไปที่อีเมลนี้ไม่ถึง 1 นาที ใส่รหัสนั้นได้เลย ถ้าใช้ไปแล้ว รอขอรหัสใหม่'; } const h = t && this.held(); wait = (h && h.email === email ? h.at : Date.now()) + 6e4; this.hold({ email, own, newpin, at: wait - 6e4 }); code(); if (t) say(t); };
      const login = () => {
        show(`<p>ใช้ได้เฉพาะเจ้าหน้าที่ที่ได้รับอนุญาต</p><form novalidate>${mail('lem', email)}<fieldset><legend>เครื่องนี้ใครใช้</legend><label class="tick"><input type="radio" name="own" value="me" ${own ? 'checked' : ''}> เครื่องของฉัน ครั้งต่อไปใส่แค่ PIN</label><label class="tick"><input type="radio" name="own" value="sh"> เครื่องส่วนกลาง ใช้รหัสทางอีเมลทุกครั้ง</label></fieldset><button class="pri">รับรหัสทางอีเมล</button></form><h2>ยังไม่เคยใช้</h2><button type="button" id="ljo">ขออนุญาตใช้งาน</button>`, '#lem', F => {
          email = q('#lem').value.trim().toLowerCase(); if (!/^\S+@\S+\.\S+$/.test(email)) { say('ใส่อีเมลให้ถูกต้อง', 1); return q('#lem').focus(); } const o = q('input[name=own]:checked'); if (!o) return say('เลือกก่อนว่าเครื่องนี้ใครใช้', 1); own = o.value === 'me'; run(q('form .pri'), send); }); q('#ljo').onclick = join;
      };
      const join = () => {
        show(`<h2>ขออนุญาตใช้งาน</h2><form novalidate><label for="lna">ชื่อ-นามสกุล</label><input id="lna" autocomplete="name" maxlength="100"><label for="lde">หน่วยงาน</label><input id="lde" list="ldl" maxlength="100"><datalist id="ldl">${DEPT.map(x => `<option value="${x}">`).join('')}</datalist>${mail('lem', email)}<p class="help">ตรวจอีเมลให้ถูก ผลอนุญาตและรหัสเข้าใช้จะส่งไปที่นี่</p><div class="row"><button class="pri">ส่งคำขอ</button><button type="button" id="lbk">กลับ</button></div></form>`, '#lna', () => {
          const name = q('#lna').value.trim(), dept = q('#lde').value.trim(); email = q('#lem').value.trim().toLowerCase(); if (name.length < 4 || dept.length < 2) return say('กรอกชื่อ-นามสกุล และหน่วยงานให้ครบ', 1); if (!/^\S+@\S+\.\S+$/.test(email)) return say('ใส่อีเมลให้ถูกต้อง', 1);
          run(q('form .pri'), async () => { await this.call('join', { name, dept, email }); show(`<h2>ส่งคำขอแล้ว</h2><p>เมื่อผู้ดูแลอนุญาต จะมีอีเมลแจ้งไปที่ ${E(email)} แล้วกลับมาหน้านี้ กดรับรหัสทางอีเมลเพื่อเข้าใช้</p><p class="help">ไม่เห็นอีเมล ให้ดูในสแปม ผู้ส่งคือ noreply@pscloudlab.com ถ้าไม่อนุญาต ระบบไม่ส่งอีเมล</p><button type="button" id="lbk">กลับหน้า login</button>`, '#lbk'); q('#lbk').onclick = login; }); }); q('#lbk').onclick = login;
      };
      const code = () => {
        show(`<form novalidate><p>ส่งรหัสไปที่ ${E(email)} แล้ว ใช้ได้ 10 นาที</p><label for="lco">รหัส 6 หลัก</label><input id="lco" class="pin" inputmode="numeric" autocomplete="one-time-code" maxlength="6"><p class="help">ไม่เห็นอีเมล ให้ดูในสแปม ผู้ส่งคือ noreply@pscloudlab.com</p><div class="row"><button class="pri">เข้าใช้</button><button type="button" id="lre">ขอรหัสใหม่</button><button type="button" id="lbk">เปลี่ยนอีเมล</button></div></form>`, '#lco', () => {
          const c = q('#lco').value.replace(/\D/g, ''); if (c.length !== 6) return say('ใส่รหัส 6 หลัก', 1);
          run(q('form .pri'), async () => { const r = await this.call('verify', { email, code: c, own, newpin }); if (own) dv = { dev: r.dev, dx: r.dx }; this.hold(null); if (r.pintok) setpin(r.pintok); else enter(r); }); });
        q('#lre').onclick = () => run(q('#lre'), send); q('#lbk').onclick = () => { newpin = false; this.hold(null); login(); }; tick();
      };
      const setpin = tok => show(`<h2>ตั้ง PIN 6 หลัก</h2><p>ครั้งต่อไปในเครื่องนี้ใส่แค่ PIN ใช้ได้ครั้งละ 8 ชั่วโมง</p><form novalidate>${pinIn('lp1', 'PIN', 'new-password')}${pinIn('lp2', 'ใส่ PIN อีกครั้ง', 'new-password')}<div class="row"><button class="pri">ตั้ง PIN และเข้าใช้</button></div></form>`, '#lp1', () => {
        const a = q('#lp1').value, b = q('#lp2').value; if (!/^\d{6}$/.test(a)) return say('PIN ต้องเป็นตัวเลข 6 หลัก', 1); if (a !== b) return say('PIN สองช่องไม่ตรงกัน', 1); run(q('form .pri'), async () => enter(await this.call('setpin', { pintok: tok, pin: a }))); });
      const pin = () => { show(`<p>เข้าใช้ด้วย ${E(email)}</p><form novalidate>${pinIn('lpi', 'PIN 6 หลัก', 'current-password')}<div class="row"><button class="pri">เข้าใช้</button><button type="button" id="lfo">ลืม PIN</button><button type="button" id="lbk">ใช้อีเมลอื่น</button></div></form>`, '#lpi', () => {
          const a = q('#lpi').value; if (!/^\d{6}$/.test(a)) return say('PIN ต้องเป็นตัวเลข 6 หลัก', 1); run(q('form .pri'), async () => { try { enter(await this.call('pin', { dev: dv.dev, pin: a })); } catch (e) { q('#lpi').value = ''; throw e; } }); });
        q('#lfo').onclick = () => { newpin = true; own = true; run(q('#lfo'), send); }; q('#lbk').onclick = () => { newpin = false; email = ''; login(); }; };
      /* เครื่องของตัวเองที่เคย login แล้ว เอางานออกได้แม้ระบบ login ขัดข้องหรือหมดสิทธิ์ */
      if (old && old.own) { q('#lold').innerHTML = '<p class="help">เข้าไม่ได้แต่ต้องใช้งานด่วน งานยังอยู่ในเครื่องนี้ <button type="button" class="sm" id="lsv">ดาวน์โหลดไฟล์สำรอง</button></p>'; q('#lsv').onclick = async () => { try { await Store.open(); await refresh(old.email); for (const j of jobs) { await backup(j, norm(migrate(j.data, j.schema || 1))); if (j !== jobs[jobs.length - 1]) await new Promise(r => setTimeout(r, 400)); } say(jobs.length ? `ส่งไฟล์สำรอง ${jobs.length} ไฟล์ไปที่โฟลเดอร์ดาวน์โหลดแล้ว` : 'ไม่มีงานในเครื่องนี้'); } catch (e) { say('ทำไฟล์สำรองไม่สำเร็จ ลองอีกครั้ง', 1); } }; }
      const h = this.held();
      if (h) { email = h.email; own = !!h.own; newpin = !!h.newpin; wait = h.at + 6e4; code(); } else if (old && old.own && old.dev && old.dx > Date.now()) { dv = { dev: old.dev, dx: old.dx }; pin(); } else login();
    });
  }
};

/* ---------- หน้าผู้ดูแล: คำขอใช้งาน ---------- */
const Admin = {
  data: null, err: '', busy: false, note: '',
  async load() { if (this.busy || !Login.s) return; this.busy = true; this.err = ''; try { this.data = await Login.call('users', { sess: Login.s.sess }); } catch (e) { this.err = e.message; } this.busy = false; if (pg === 'admin') draw(true); this.badge(); },
  badge() { const n = this.data ? this.data.users.filter(u => u.status === 'pending').length : 0, i = $('#nadm'); if (i) { i.textContent = n ? `รอ ${n}` : ''; i.hidden = !n; } },
  async decide(id, act, b) {
    const u = this.data.users.find(x => x.id === id); if (!u || this.busy) return;
    if (act === 'no' && !await ask(u.status === 'approved' ? 'ระงับการใช้งาน' : 'ไม่อนุญาต', `<p>${E(u.name)} หน่วยงาน ${E(u.dept)}</p><p>${u.status === 'approved' ? 'คนนี้จะ login ครั้งต่อไปไม่ได้ งานในเครื่องของเขาไม่ถูกลบ' : 'ระบบไม่ส่งอีเมลแจ้ง เปลี่ยนเป็นอนุญาตทีหลังได้'}</p>`, [['ยกเลิก', 0], [u.status === 'approved' ? 'ระงับ' : 'ไม่อนุญาต', 1, 'del']])) return;
    this.busy = true; if (b) b.disabled = true; let t; try { const r = await Login.call('decide', { sess: Login.s.sess, id, act }); u.status = act === 'ok' ? 'approved' : 'rejected'; this.note = r.warn ? `อนุญาต ${u.name} แล้ว แต่ส่งอีเมลแจ้งไม่สำเร็จ บอกเจ้าตัวให้เข้าใช้ด้วย ${u.email} ได้เลย` : ''; t = r.warn || (act === 'ok' ? (r.mailed ? `อนุญาตแล้ว ส่งอีเมลแจ้ง ${u.email}` : 'อนุญาตแล้ว') : 'บันทึกแล้ว ไม่ได้ส่งอีเมล'); } catch (e) { t = e.message; } this.busy = false; if (pg === 'admin') draw(true); this.badge(); toast(t);
  },
  view() {
    const D = this.data; if (!D) return `<h1>คำขอใช้งาน</h1><p>${this.err ? E(this.err) : 'กำลังโหลดรายชื่อ'}</p>${this.err ? '<button data-a="adre">ลองใหม่</button>' : ''}`;
    const g = s => D.users.filter(u => u.status === s).sort((a, b) => b.at - a.at), li = (u, bt) => `<li><span><strong>${E(u.name)}</strong><br><span class="mut">${E(u.dept)}<br>${E(u.email)}${u.at ? `<br>ขอเมื่อ ${E(when(u.at))}` : ''}</span></span><span class="row">${bt}</span></li>`;
    const ok = (u, l) => `<button class="pri sm" data-a="adok" data-x="${E(u.id)}">${l}</button>`, no = (u, l) => `<button class="del sm" data-a="adno" data-x="${E(u.id)}">${l}</button>`, P = g('pending'), A = g('approved'), R = g('rejected'), S = D.stats;
    return `<h1>คำขอใช้งาน</h1>${this.err ? `<p class="note warn">${E(this.err)}</p>` : ''}${this.note ? `<p class="note warn">${E(this.note)}</p>` : ''}<h2>รออนุญาต ${P.length} คน</h2>${P.length ? `<ul class="list">${P.map(u => li(u, ok(u, 'อนุญาต') + no(u, 'ไม่อนุญาต'))).join('')}</ul>` : '<p>ไม่มีคำขอค้าง</p>'}<p class="help">อนุญาตแล้วระบบส่งอีเมลแจ้ง ไม่อนุญาตไม่ส่ง</p><div class="row"><button class="sm" data-a="adre">โหลดใหม่</button></div>
<h2>ตัวเลขสำหรับงานคุณภาพ</h2><table class="t"><tr><td>เจ้าหน้าที่ที่เข้าใช้</td><td>${S.people} คน</td></tr><tr><td>หน่วยงานที่ใช้</td><td>${S.depts} หน่วย</td></tr><tr><td>ทำไฟล์ Word</td><td>${S.word} ครั้ง</td></tr><tr><td>ไฟล์ Word ที่ครบทุกหัวข้อ</td><td>${S.full} ครั้ง</td></tr></table>
<h2>ใช้งานได้ ${A.length} คน</h2><ul class="list">${A.map(u => li(u, u.admin ? '<span class="mut">ผู้ดูแล</span>' : no(u, 'ระงับ'))).join('')}</ul>${R.length ? `<h2>ไม่อนุญาตหรือระงับ ${R.length} คน</h2><ul class="list">${R.map(u => li(u, ok(u, 'อนุญาต'))).join('')}</ul>` : ''}`;
  }
};
