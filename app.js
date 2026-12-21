/* 入口: 画面の行き来・ログイン・始める前の1画面・この端末の会議・利用ガイド */
(function () {
  'use strict';
  var VER = '5.0.0', U = SugUI, $ = U.$, h = U.h, L = SugLedger, S = SUG_SCENES, CFG = window.APP_CONFIG || {}, MB = window.Mitsubachi || null, G = window.SuguLogin;
  var SKEY = 'suguroku5-session-v1', PKEY = 'suguroku5-pref-v1', REC_LEFT_MS = 10 * 3600000;
  var A = { screen: '', hist: [], session: '', exp: 0, email: '', mic: null, scene: 'tencho', guideAt: '' };
  window.APP_VER = VER;
  if (window.top !== window.self) { document.body.textContent = 'スグロクは、ほかのページの中では開けません。'; return; }   // 見えない枠に重ねて、録音やログインを押させる手を防ぐ
  var gate = SugGate.create({ url: CFG.gasUrl, token: function () { return A.session; } });
  function ls(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }

  // ================================================================ 画面の行き来
  var SCR = [['start', '始める'], ['live', '会議中'], ['sum', 'まとめ']];
  function can(id) { return id === 'start' ? !SugLive.recording() : id === 'live' ? SugLive.busy() : !!SugSum.now() && !SugLive.recording(); }
  function go(id, keep) {
    if (A.screen && A.screen !== id && !keep) hist();
    A.screen = id; SCR.forEach(function (s) { $('scr-' + s[0]).hidden = s[0] !== id; }); closeMenu(); tree(); scrollTo(0, 0); SugLive.place();
    if (id !== 'live') $('sideAg').hidden = $('sideTp').hidden = true; else SugLive.draw('all');
    if (id === 'start') { if (!SugLive.busy()) past(); } else closeMic();
    if (id === 'sum') SugSum.fit();
  }
  function hist() { A.hist.push([A.screen, scrollY]); if (A.hist.length > 30) A.hist.shift(); $('back').disabled = false; }
  function back() { var b = A.hist.pop(); while (b && b[0] !== A.screen && !can(b[0])) b = A.hist.pop(); $('back').disabled = !A.hist.length; if (!b) return; if (b[0] !== A.screen) go(b[0], true); scrollTo(0, b[1]); }
  function tree() { var t = U.clear($('tree')); SCR.forEach(function (s, i) { var on = s[0] === A.screen, ok = on || can(s[0]); t.appendChild(h('button', { type: 'button', class: on ? 'on' : '', 'aria-current': on ? 'page' : null, disabled: !ok, title: ok ? null : s[0] === 'start' ? '録音中は開けません' : '会議を始めると開きます', onclick: function () { if (A.screen !== s[0]) go(s[0]); } }, h('span', { class: 'no', text: String(i + 1) }), s[1], on ? h('span', { class: 'here', text: 'いまここ' }) : null)); }); }
  function closeMenu() { $('side').classList.remove('open'); $('menu').setAttribute('aria-expanded', 'false'); }

  // ================================================================ ログイン
  var veil = null;
  function wait(text) { var v = U.clear($('mbVeil')); if (veil) { veil.end(); veil = null; } v.hidden = !text; if (!text) return; if (MB) veil = MB.wait(v, { text: text }); else v.appendChild(h('p', { class: 'card', role: 'status', text: text })); }
  function enter(d) { A.email = d.email; A.exp = d.expiresAt; if (d.session) { A.session = d.session; ls(SKEY, { token: d.session, exp: d.expiresAt, email: d.email }); } $('who').textContent = d.email; $('logout').hidden = false; use(d); start(); }
  function leave() { A.session = ''; A.email = ''; ls(SKEY, null); $('who').textContent = ''; $('logout').hidden = true; $('useBox').hidden = true; closeMic(); start(); past(); }
  function startSession(tok, popup) {
    $('loginErr').textContent = ''; if (!popup) wait('ログインしています…');
    return gate.call('startSession', { accessToken: tok }).then(function (d) { var was = A.email; enter(d); if (popup && was && was !== d.email) U.toast('前と違うアカウントです（' + d.email + '）'); var x = SugLive.now(); if (x && x.eng) x.eng.resume(); past(); }, function (e) { $('loginErr').textContent = e.message; U.toast(e.message); }).finally(function () { if (!popup) wait(); });
  }
  var clientId = '';
  /** popup＝会議中の入り直し（画面を読み直さない） */
  async function login(popup) {
    if (CFG.dev) { devPick(popup); return; }
    try {
      if (!clientId) clientId = (await gate.call('bootstrap')).clientId;
      if (!clientId) throw new Error('ログインの設定が窓口にありません。管理者に知らせてください。');
      var m = G.chooseMode({ ua: navigator.userAgent, standalone: matchMedia('(display-mode: standalone)').matches, redirectUri: CFG.oauthRedirectUri, origin: location.origin, hasUnsaved: popup === true });
      if (m.mode === 'redirect' && popup !== true) { var st = G.randomState(crypto); G.rememberState(localStorage, st, Date.now()); location.assign(G.buildRedirectUrl(clientId, CFG.oauthRedirectUri, st)); return; }
      await gis();
      google.accounts.oauth2.initTokenClient({ client_id: clientId, scope: 'openid email profile', prompt: 'select_account', callback: function (r) { if (r && r.access_token) startSession(r.access_token, popup === true); else U.toast('ログインできませんでした。'); }, error_callback: function (e) { U.toast(e && e.type === 'popup_failed_to_open' ? 'ログインの窓が開けませんでした。「ポップアップを止める」を外してから、もう一度押してください。' : 'ログインを止めました。'); } }).requestAccessToken();
    } catch (e) { $('loginErr').textContent = e.message; U.toast(e.message); }
  }
  function gis() { return new Promise(function (ok, ng) { if (window.google && google.accounts && google.accounts.oauth2) return ok(); var s = h('script', { src: 'https://accounts.google.com/gsi/client', onload: ok, onerror: function () { ng(new Error('Google のログインの部品を読めませんでした。通信を確かめてください。')); } }); document.head.appendChild(s); }); }
  function devPick(popup) { var b = U.clear($('accounts')); b.appendChild(h('p', { text: '確かめ用（作り物のアカウント）' })); CFG.devAccounts.forEach(function (a) { b.appendChild(h('button', { type: 'button', class: 'btn', 'data-acc': a.key, text: a.label, onclick: function () { startSession(a.token); } })); }); if (popup) startSession(CFG.devAccounts[0].token, true); }
  async function resume() {
    if (location.hash && /access_token|error/.test(location.hash)) {
      var got = G.consumeRedirect(location.hash, localStorage, Date.now()); history.replaceState(null, '', location.pathname + location.search);
      if (got && got.accessToken) return startSession(got.accessToken); if (got && got.error) { start(); $('loginErr').textContent = 'ログインできませんでした。もう一度お試しください。'; return; }
    }
    var s = ls(SKEY); if (!s || typeof s.token !== 'string' || !(s.exp > Date.now() + 60000) || !CFG.gasUrl) { start(); return; }
    A.session = s.token; A.exp = s.exp; A.email = typeof s.email === 'string' ? s.email : ''; $('who').textContent = A.email; $('logout').hidden = false; start(); past();   // 先に画面を出し、裏で確かめる
    try { enter(await gate.call('getBoot')); } catch (e) { if (e.code === 'login') { leave(); $('loginErr').textContent = e.message; } else U.toast(e.message); }
  }
  function use(d) { $('useBox').hidden = !d.admin; if (!d.admin) return; var b = U.clear($('useTb').tBodies[0]); (d.usage || []).slice().reverse().forEach(function (u) { b.appendChild(h('tr', null, h('th', { scope: 'row', text: u.day }), h('td', { text: String(u.min) }), h('td', { text: String(u.people) }))); }); if (!b.children.length) b.appendChild(h('tr', null, h('th', { text: 'まだありません' }), h('td'), h('td'))); }

  // ================================================================ 1 始める
  function start() {
    var on = !!A.session, box = $('scenes'); $('loginBox').hidden = on; $('setBox').hidden = false;
    if (!on) { U.clear($('accounts')); if (!CFG.gasUrl) $('accounts').appendChild(h('p', { text: '窓口は、まだつながっていません。いまは見本の会議を見られます。' })); else if (CFG.dev) devPick(); else { var ad = G.inAppAdvice(G.detectBrowser(navigator.userAgent, false)); if (ad) $('accounts').appendChild(h('p', { class: 'err', text: ad.text })); $('accounts').appendChild(h('button', { type: 'button', class: 'btn pri', id: 'googleLogin', text: 'Google でログイン', onclick: function () { login(); } })); } }
    if (!box.children.length) S.LIST.forEach(function (s) { box.appendChild(h('button', { type: 'button', role: 'radio', 'data-s': s.id, onclick: function () { pick(s.id); } }, h('b', { text: s.name }), h('span', { text: s.sub }))); });
    pick(A.scene); ready();
    if (!$('demos').children.length) SUG_DEMOS.LIST.forEach(function (d) { $('demos').appendChild(h('button', { type: 'button', 'data-demo': d.id, onclick: function () { playDemo(d.id, 4); } }, h('i', { 'aria-hidden': 'true', text: '▶' }), h('b', { text: d.name }), h('span', { text: 'およそ ' + Math.round(d.segs.length * SUG_DEMOS.SEG_MS / 60000) + ' 分の会議を 4 倍の速さで' }))); });
  }
  function pick(id) { A.scene = S.get(id) ? id : 'tencho'; [].forEach.call($('scenes').children, function (b) { var on = b.getAttribute('data-s') === A.scene; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; }); ls(PKEY, { scene: A.scene }); }
  /** 始めるボタンを押せるか。mic.flow＝音が届き始めた（開いてから 0.7 秒ほどは、まだ音が来ない） */
  function ready() { var why = !A.session ? 'ログインすると始められます' : !SugAudio.supported() ? 'このブラウザでは録音できません（Edge か Chrome で開いてください）' : !$('tell').checked ? '伝えたら、印を付けてください' : !A.mic || !A.mic.flow ? 'マイクを開いています' : ''; $('startBtn').disabled = !!why; U.set($('startHint'), why); $('tell').disabled = !A.session || !SugAudio.supported(); }
  async function openMic(dev) {
    dropMic(); $('micBox').hidden = false; U.set($('micMsg'), 'マイクを開いています…');
    try {
      var m = await SugAudio.openMic(dev); if (!$('tell').checked || A.screen !== 'start') { m.close(); return; } A.mic = m; setTimeout(function () { if (A.mic === m && !m.flow) U.set($('micMsg'), 'マイクから音が届きません。つなぎ直すか、別のマイクを選んでください。'); }, 5000);
      var top = 0, seen = 0, last = 0, bar = $('micLv').firstElementChild;
      m.onUnit = function (b, r) { if (!m.flow) { m.flow = true; ready(); } top = Math.max(top * 0.94, SugAudio.bar(r)); if (r > 0.01) seen++; var n = performance.now(); if (n - last > 50) { last = n; bar.style.transform = 'scaleX(' + top.toFixed(3) + ')'; U.set($('micMsg'), seen > 12 ? '音が入っています ✓' : '声を出して、棒が動くのを見てください'); } };
      m.onLost = function () { A.mic = null; U.set($('micMsg'), 'マイクが外れました'); ready(); }; mics(m.label);
    } catch (e) { U.set($('micMsg'), e && e.name === 'NotAllowedError' ? 'マイクが止められています。アドレスの左の印から、マイクを「許可」にしてください。' : e && e.name === 'NotFoundError' ? 'マイクが見つかりません。つないでから、もう一度印を付けてください。' : 'マイクを開けませんでした。ほかのアプリが使っていないか確かめてください。'); $('tell').checked = false; }
    ready();
  }
  function dropMic() { if (A.mic) { A.mic.close(); A.mic = null; } }
  function closeMic() { dropMic(); $('micBox').hidden = true; $('micSel').hidden = true; if (!SugLive.busy()) $('tell').checked = false; ready(); }
  function mics(label) { navigator.mediaDevices.enumerateDevices().then(function (l) { var s = U.clear($('micSel')), a = l.filter(function (d) { return d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'communications'; }); s.hidden = a.length < 2; a.forEach(function (d) { s.appendChild(h('option', { value: d.deviceId, text: d.label || 'マイク' })); if (d.label === label) s.value = d.deviceId; }); }).catch(function () {}); }
  async function begin() {
    if (!A.mic || $('startBtn').disabled) return; var m = A.mic, t = performance.now(); A.mic = null; $('startBtn').disabled = true;
    var ok = await SugLive.real({ scene: A.scene, agenda: $('agenda').value, planMin: Number($('plan').value), mic: m, owner: A.email, gate: gate, forceWav: A.forceWav });
    A.startMs = performance.now() - t; if (!ok) { m.close(); ready(); return; } $('agenda').value = ''; fine(); go('live');
    if (A.exp - Date.now() < REC_LEFT_MS) U.toast('ログインの期限が近いです。途中で入り直せます（録音は止まりません）');
  }
  function fine() { U.seg($('fine'), S.FINE.map(function (f) { return [f.id, f.label]; }), SugLive.now().mt.fine, function (v) { var x = SugLive.now(); if (x) { x.mt.fine = v; SugLive.draw('cards'); } }); }
  function playDemo(id, x) { if (SugLive.recording()) return; closeMic(); SugLive.demo(id, x); fine(); go('live'); }

  // ---------------------------------------------------------------- この端末の会議
  function past() {
    if (!A.email) { $('pastBox').hidden = true; $('resumeBox').hidden = true; return; }
    SugStore.list(A.email).then(function (l) {
      var box = U.clear($('past')), cut = l.filter(function (m) { return !m.endedAt; })[0], r = U.clear($('resumeBox')); $('pastBox').hidden = !l.length; r.hidden = !cut || SugLive.busy();
      if (cut) { r.appendChild(h('span', { text: '途中の会議があります: ' + cut.title + '　' + U.day(cut.startedAt) })); r.appendChild(h('button', { type: 'button', class: 'btn pri', id: 'contBtn', text: '録音を続ける', onclick: function () { cont(cut); } })); r.appendChild(h('button', { type: 'button', class: 'btn', text: '終えて、まとめへ', onclick: function () { cut.endedAt = cut.savedAt; openPast(cut); } })); }
      l.forEach(function (m) { if (m !== cut) box.appendChild(h('div', null, h('p', null, h('b', { text: m.title }), h('span', { text: U.day(m.startedAt) + '　' + U.mins(m.len) })), h('button', { type: 'button', class: 'mini', text: '開く', onclick: function () { openPast(m); } }))); });
      if (!box.children.length) $('pastBox').hidden = true;
    }).catch(function () { $('pastBox').hidden = true; });
  }
  function bare(m) { delete m.owner; delete m.savedAt; return m; }
  /** 読み直したあと、同じ会議の続きから録る（番号も時刻も続き） */
  async function cont(m) { try { var ks = await SugStore.chunks(m.mid), mic = await SugAudio.openMic(); if (await SugLive.real({ mt: bare(m), chunks: ks, mic: mic, owner: A.email, gate: gate })) { $('resumeBox').hidden = true; fine(); go('live'); } else mic.close(); } catch (e) { U.toast('マイクを開けませんでした。許可を確かめてください。'); } }
  async function openPast(m, run) {
    var ks = await SugStore.chunks(m.mid).catch(function () { return []; }), left = ks.filter(function (c) { return c.state === 'wait'; }); SugLive.stop();
    var x = { mt: bare(m), owner: A.email, left: left.length }; if (run && left.length) { x = SugLive.rest(m, ks, gate, A.email); toSum(x, x.eng.finish().then(function () { return SugLive.saveNow(x); })); return; }
    SugLive.saveNow(x); toSum(x);
  }
  function toSum(x, rest) { SugSum.show(x, rest); go('sum'); }

  // ================================================================ 利用ガイド（本文は窓口から・決まったタグと属性だけ残す）
  var GOES = { 'start-scene': ['start', 'scenes'], 'start-agenda': ['start', 'agenda'], 'start-tell': ['start', 'tellBox'], 'start-demo': ['start', 'demoCard'], 'live-cards': ['live', 'cards'], 'live-ledger': ['live', 'ledger'], 'live-ask': ['live', 'askNow'], 'live-fine': ['live', 'fine'], 'live-big': ['live', 'bigBtn'], 'live-tx': ['live', 'txBox'], 'sum-body': ['sum', 'sumBody'], 'sum-out': ['sum', 'sumOut'] };
  var TAGS = { SECTION: 1, H3: 1, H4: 1, P: 1, UL: 1, OL: 1, LI: 1, B: 1, SPAN: 1, DIV: 1, TABLE: 1, THEAD: 1, TBODY: 1, TR: 1, TH: 1, TD: 1, KBD: 1, BR: 1, BUTTON: 1 }, gLoaded = '';
  function clean(html) {
    var doc = new DOMParser().parseFromString('<div>' + String(html || '') + '</div>', 'text/html');
    function walk(from, to) { [].forEach.call(from.childNodes, function (n) { if (n.nodeType === 3) { to.appendChild(document.createTextNode(n.nodeValue)); return; } if (n.nodeType !== 1) return; if (!TAGS[n.tagName]) { if (!/^(SCRIPT|STYLE|TEMPLATE|IFRAME)$/.test(n.tagName)) walk(n, to); return; }
      var goTo = n.getAttribute('data-go'), e = document.createElement(n.tagName); ['id', 'class', 'scope'].forEach(function (a) { var v = n.getAttribute(a); if (v && /^[A-Za-z0-9 _-]{1,60}$/.test(v)) e.setAttribute(a, a === 'id' ? 'gd-' + v : v); }); if (n.tagName === 'BUTTON') { if (!Object.prototype.hasOwnProperty.call(GOES, String(goTo))) return; e.type = 'button'; e.setAttribute('data-go', goTo); } walk(n, e); to.appendChild(e); }); }
    var f = document.createDocumentFragment(); walk(doc.body.firstChild, f); return f;
  }
  function openGuide() {
    var gd = $('gd'), b = $('gbody'); if (!gd.open) gd.showModal(); $('toGuide').hidden = true; if (gLoaded && gLoaded === A.email) { jump(A.guideAt); return; }
    U.clear(b); U.clear($('gtoc')); gLoaded = ''; if (!A.session) { b.appendChild(h('p', { text: '利用ガイドは、ログインすると読めます。' })); return; }
    var w = MB ? MB.wait(b, { text: '利用ガイドを読み込んでいます…' }) : null, me = A.email;
    gate.call('getGuide').then(function (r) { if (w) w.end(); U.clear(b).appendChild(clean(r.html)); b.appendChild(h('p', { class: 'ai2', text: '生成物の作成にAIを利用しています。' })); gLoaded = me; [].forEach.call(b.querySelectorAll('section'), function (s) { var t = s.querySelector('h3'); if (t) $('gtoc').appendChild(h('button', { type: 'button', 'data-g': s.id, text: t.textContent, onclick: function () { jump(s.id); } })); }); jump(A.guideAt); },
      function (e) { if (w) w.end(); U.clear(b); if (MB && e.code === 'net') MB.error(b, { title: '利用ガイドを読めませんでした', text: e.message, retryLabel: 'もう一度', onRetry: openGuide }); else b.appendChild(h('p', { class: 'err', text: e.message })); });
  }
  function jump(id) { var s = id && document.getElementById(id); $('gbody').scrollTop = s ? s.offsetTop - 8 : 0; spy(id); }
  function spy(id) { var b = $('gbody'), cur = typeof id === 'string' ? id : '', l = b.querySelectorAll('section'); if (!cur) { [].forEach.call(l, function (s) { if (s.offsetTop - b.scrollTop <= 60) cur = s.id; }); if (l.length && b.scrollTop + b.clientHeight >= b.scrollHeight - 4) cur = l[l.length - 1].id; } A.guideAt = cur || (l[0] && l[0].id) || ''; [].forEach.call($('gtoc').children, function (x) { x.classList.toggle('on', x.getAttribute('data-g') === A.guideAt); }); }
  function guideGo(key) {
    var g = GOES[key]; $('gd').close(); if (g[0] === 'live' && !SugLive.busy() || g[0] === 'sum' && !SugSum.now() && !SugLive.busy()) playDemo('tencho', 10);   // 会議が無ければ、見本の会議で見せる
    else if (g[0] !== A.screen && can(g[0])) go(g[0]);
    if (A.screen !== g[0]) U.toast(g[0] === 'sum' ? 'まとめは、会議を終えると開きます' : 'いまは会議中です。終えると開けます'); else { var e = $(g[1]); e.scrollIntoView({ block: 'center' }); U.flash(e); } $('toGuide').hidden = false;
  }

  // ================================================================ つなぐ
  SugLive.init({ toSum: toSum, login: function () { login(true); }, hist: hist, onRest: SugSum.onRest, saved: function (ok) { var s = $('save'); s.className = 'savest' + (ok ? '' : ' ng'); U.set(s, ok ? '保存しました' : '保存できません'); clearTimeout(A.st); if (ok) A.st = setTimeout(function () { U.set(s, ''); }, 2500); } });
  SugSum.init({ login: function () { login(true); }, gone: function () { SugLive.stop(); go('start'); A.hist = []; $('back').disabled = true; }, more: function () { var y = SugSum.now(); if (y) openPast(y.mt, true); } });
  $('back').addEventListener('click', back); $('toTop').addEventListener('click', function () { scrollTo(0, 0); });
  $('menu').addEventListener('click', function () { var o = $('side').classList.toggle('open'); $('menu').setAttribute('aria-expanded', String(o)); });
  $('main').addEventListener('click', function () { if ($('side').classList.contains('open')) closeMenu(); });
  $('logout').addEventListener('click', function () { if (SugLive.recording()) { U.toast('録音中は、ログアウトできません'); return; } SugLive.saveNow().catch(function () {}).then(function () { ls(SKEY, null); location.replace(location.pathname); }); });   // 読み直して、前の人のまとめ・ガイドを画面に残さない（共用の PC）
  $('tell').addEventListener('change', function () { if ($('tell').checked) openMic(); else closeMic(); }); $('micSel').addEventListener('change', function () { openMic($('micSel').value); });
  $('startBtn').addEventListener('click', begin);
  $('scenes').addEventListener('keydown', function (e) { var d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); var i = S.LIST.map(function (s) { return s.id; }).indexOf(A.scene), n = (i + d + S.LIST.length) % S.LIST.length; pick(S.LIST[n].id); $('scenes').children[n].focus(); });
  $('guideBtn').addEventListener('click', openGuide); $('toGuide').addEventListener('click', openGuide); $('gdClose').addEventListener('click', function () { $('gd').close(); });
  $('gbody').addEventListener('scroll', function () { spy(); }); $('gbody').addEventListener('click', function (e) { var b = e.target.closest('button[data-go]'); if (b) guideGo(b.getAttribute('data-go')); });
  if (MB) MB.picker($('mbPick'), { label: 'ハチ' });
  $('verLine').textContent = '版 ' + VER;
  document.addEventListener('visibilitychange', function () { if (document.visibilityState !== 'visible' || SugLive.busy()) return; window.__suguVer = function (v) { if (v && String(v) !== VER) U.toast('新しい版があります', { label: '読み直す', fn: function () { location.reload(); } }); }; var s = h('script', { src: 'ver.js?t=' + Date.now(), onload: function () { s.remove(); }, onerror: function () { s.remove(); } }); document.head.appendChild(s); });
  if (CFG.dev) window.__sugu = { A: A, live: SugLive, sum: SugSum, clean: clean };
  var q = new URLSearchParams(location.search), pf = ls(PKEY); if (pf && S.get(pf.scene)) A.scene = pf.scene;
  SugStore.sweep(Date.now()).catch(function () { /* 保管が使えない端末では、会議のあいだだけ覚える */ });
  go('start'); resume().then(function () { if (q.get('demo')) playDemo(q.get('demo'), [1, 4, 10].indexOf(Number(q.get('x'))) >= 0 ? Number(q.get('x')) : 4); if (q.get('guide') === '1') openGuide(); });
})();
