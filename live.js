/* 会議中の画面（本物の会議と見本の会議で同じ部品）。録音（audio.js）・進める係（engine.js）・台帳（ledger.js）をつなぎ、助言と台帳を描く。
   録音は、通信・ログイン・上限・画面の切り替えのどれでも止めない。 */
var SugLive = (function () {
  'use strict';
  var U = SugUI, $ = U.$, h = U.h, L = SugLedger, S = SUG_SCENES, K = S.KINDS;
  var X = null, hook = {}, raf = 0, dirty = {};

  // ================================================================ 始める
  function base(mt) { document.body.classList.add('live'); X = { mt: mt, cards: new Map(), seen: new Map(), saveT: 0, warn: {}, lv: 0 }; U.clear($('cards')); U.clear($('ledger')); U.clear($('notices')); U.clear($('tx')); $('sure').hidden = true; $('laterBox').open = $('waitBox').open = $('txBox').open = false; $('tell').checked = false; return X; }
  function newMid() { var a = new Uint8Array(10); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }

  /** 本物の会議。o: { scene, agenda, planMin, mic, owner, gate } ／ 続きから: { mt, chunks, mic, owner, gate } */
  async function real(o) {
    var free = await lockTab(); if (!free) { U.toast('ほかのタブで録音しています。そちらを使ってください。'); return false; }
    var mt = o.mt || L.newMeeting({ mid: newMid(), scene: o.scene, agenda: o.agenda, planMin: o.planMin, title: S.get(o.scene).name, now: Date.now() }), first = !o.mt;
    base(mt); X.owner = o.owner; X.gate = o.gate; X.unlock = free;
    X.eng = engine(mt, o.gate, o.chunks);
    var ks = o.chunks || [], last = ks.length ? ks[ks.length - 1] : null;
    X.rec = await SugAudio.record({ mic: o.mic, n: last ? last.n + 1 : 0, t: last ? last.t1 : mt.len, forceWav: o.forceWav,
      onChunk: function (c) { var x = X; x.puts = (x.puts || Promise.resolve()).then(function () { return SugStore.putChunk(mt.mid, c); }).then(function (ok) { x.warn.store = !ok; x.eng.addChunk({ n: c.n, t0: c.t0, t1: c.t1, sec: c.sec, lap: c.lap, quiet: c.quiet }); }); },   // 端末に溜めてから送る
      onLevel: level, onLost: function () { if (X && X.rec) { X.warn.lost = true; draw('st'); again(); } }, onWarn: function () { if (X) X.warn.wav = true; } });
    X.owner && SugStore.putMeet(mt, X.owner).catch(function () { X.warn.store = true; });
    SugStore.keep(); wake(); draw('all');
    if (first) o.gate.call('begin', { mid: mt.mid, scene: mt.scene }).then(function (r) { if (X && X.mt === mt && mt.planMin && r.remainMin < mt.planMin) { X.warn.remain = r.remainMin; draw('st'); } }, function (e) { if (X && X.mt === mt && e.raw === 'setup') { X.warn.setup = e.message; draw('st'); } });
    return true;
  }
  /** 録音の済んだ会議の、聞き取れていない分だけを進める（まとめの画面から） */
  function engine(mt, gate, chunks) {
    return SugEngine.create({ mt: mt, gate: gate, chunks: chunks, on: on,
      audio: function (n) { return SugStore.sound(mt.mid, n).then(function (s) { return s ? { mime: s.mime, bytes: SugAudio.toSend(s) } : null; }); },
      mark: function (n, state) { SugStore.mark(mt.mid, n, state); } });
  }
  function rest(mt, chunks, gate, owner) { X = { mt: mt, cards: new Map(), seen: new Map(), warn: {}, owner: owner, gate: gate, over: true, lv: 0 }; X.eng = engine(mt, gate, chunks); return X; }

  /** 見本の会議（マイク・AI・通信を使わない） */
  function demo(id, speed) {
    stop(); var d = SUG_DEMOS.get(id) || SUG_DEMOS.LIST[0], c = SugDemo.makeClock(), mt = L.newMeeting({ mid: 'demo' + d.id, scene: d.scene, agenda: d.agenda, planMin: d.planMin, title: d.name, now: Date.now(), demo: true });
    base(mt); X.demo = d; X.clock = c; c.speed = speed || 4;
    X.eng = SugEngine.create({ mt: mt, gate: SugDemo.makeGate(d, c, { listenMs: 4000, adviseMs: 6000 }), clock: c, on: on });
    var x = X; X.feed = SugDemo.feed(d, c, X.eng, function () { if (X === x && !x.over) end(); });
    var t = performance.now(); X.timer = setInterval(function () { var n = performance.now(); if (X === x || x.over) c.run(Math.min(1200, n - t)); t = n; x.lv = c.paused || x.over ? 0 : 0.35 + 0.35 * Math.abs(Math.sin(n / 130) * Math.sin(n / 370)); if (X === x) draw('lv'); }, 100);
    U.set($('demoName'), d.name); U.set($('demoLook'), '見る所: ' + d.look); speeds(); draw('all');
  }
  function speeds() { [].forEach.call($('demoX').children, function (b) { b.setAttribute('aria-checked', String(Number(b.getAttribute('data-x')) === X.clock.speed)); }); U.set($('demoStop'), X.clock.paused ? '続ける' : '止める'); }
  function stop() { if (!X) return; if (X.timer) clearInterval(X.timer); if (X.eng) X.eng.close(); if (X.rec) X.rec.stop(); free(); X = null; document.body.classList.remove('live'); }

  // ================================================================ 終える
  function end() {
    if (!X || X.over) return; var x = X, mt = x.mt; x.over = true; mt.endedAt = Date.now(); closeBig(); document.body.classList.remove('live');
    var done = (x.rec ? x.rec.stop() : Promise.resolve()).then(function () { return x.puts; }).then(function () { return x.eng.finish(); });   // 最後の塊を溜め終えてから
    if (x.rec) free();
    hook.toSum(x, done.then(function () { if (x.timer) clearInterval(x.timer); saveNow(x); report(x); }));
  }
  function report(x) {
    if (x.demo || x.told) return; x.told = true; var s = L.summary(x.mt);
    x.gate.call('finish', { mid: x.mt.mid, scene: x.mt.scene, min: Math.round(x.mt.len / 60000), cards: x.mt.advices.length, heard: x.mt.advices.filter(function (a) { return a.state === 'heard'; }).length, decided: s.decided.length, open: s.open.length }).catch(function () { /* 使った記録だけの物。会議には影響しない */ });
  }

  // ================================================================ 保管・マイク・画面の消灯
  function save() { var x = X; if (!x || x.demo || x.saveT) return; x.saveT = setTimeout(function () { saveNow(x); }, 700); }
  function saveNow(x) { x = x || X; if (!x || x.demo || !x.owner) return Promise.resolve(); clearTimeout(x.saveT); x.saveT = 0; return SugStore.putMeet(x.mt, x.owner).then(function () { hook.saved(true); }, function () { x.warn.store = true; hook.saved(false); }); }
  function lockTab() { if (!navigator.locks) return Promise.resolve(function () {}); return new Promise(function (ok) { navigator.locks.request('sugu5_rec', { ifAvailable: true }, function (l) { if (!l) { ok(null); return; } return new Promise(function (release) { ok(release); }); }); }); }
  function wake() { if (!X || X.demo || X.over || !navigator.wakeLock || document.visibilityState !== 'visible') return; var x = X; navigator.wakeLock.request('screen').then(function (w) { x.wakeL = w; if (x.over) w.release(); }).catch(function () { /* 使えない端末では、消灯の設定のまま */ }); }
  function free() { if (!X) return; if (X.unlock) { X.unlock(); X.unlock = null; } if (X.wakeL) { X.wakeL.release().catch(function () {}); X.wakeL = null; } }
  /** マイクが外れた: 同じ録音のまま、つなぎ直す */
  async function again() { var x = X; if (!x || !x.rec || x.over) return; try { var m = await SugAudio.openMic(); x.rec.swap(m); x.warn.lost = false; U.toast('マイクをつなぎ直しました（' + m.label + '）'); } catch (e) { x.warn.lost = true; } draw('st'); }
  function level(v) {
    if (!X) return; X.lv = SugAudio.bar(v.r); X.lvTop = v; draw('lv');
    if (!X.tickAt || v.ms - X.tickAt > 480) { X.tickAt = v.ms; X.eng.tick(v.ms, v.voice ? v.quietMs : 0); var w = v.flat ? 'flat' : v.none ? 'none' : v.small ? 'small' : ''; if (w !== X.warn.mic) { X.warn.mic = w; draw('st'); } }
  }

  // ================================================================ 描く（まとめて1回・変わった所だけ）
  function on(what) { if (!X) return; if (what === 'text') draw('tx'); if (what === 'cards' || what === 'text' || what === 'end') { draw('cards'); save(); } draw('st'); if (X.over && hook.onRest) hook.onRest(what); }
  function draw(k) { dirty[k] = 1; if (!raf) raf = requestAnimationFrame(paint); }
  function paint() {
    raf = 0; var d = dirty; dirty = {}; if (!X || X.over) return; var t = performance.now();
    if (d.all) d = { cards: 1, st: 1, tx: 1, lv: 1 };
    if (d.lv) { $('lv').firstElementChild.style.transform = 'scaleX(' + X.lv.toFixed(3) + ')'; clockTx(); }
    if (d.cards) { pCards(); pLedger(); pSide(); if (!$('big').hidden) pBig(); }
    if (d.st) pState(); if (d.tx && $('txBox').open) pText($('tx'), X.mt);
    X.paint = performance.now() - t; if (X.paint > (X.paintMax || 0)) X.paintMax = X.paint;
  }
  function nowMs() { return X.demo ? X.feed.at() : X.rec ? X.rec.ms() : X.mt.len; }
  function clockTx() {
    var ms = nowMs(), mt = X.mt, left = mt.planMin ? mt.planMin - ms / 60000 : null;
    U.set($('clock'), L.clock(ms)); U.set($('left'), left === null ? '' : left >= 1 ? '残り ' + Math.ceil(left) + ' 分' : left > 0 ? '残り 1 分' : '予定の時間を ' + Math.max(1, Math.round(-left)) + ' 分すぎました');
    if (!$('big').hidden) U.set($('bigClock'), $('clock').textContent + (left === null ? '' : '　' + $('left').textContent));
  }
  function pState() {
    var v = X.eng.view(), w = X.warn, demo = !!X.demo, st = $('st');
    $('demoBar').hidden = !demo; $('rec').classList.toggle('stop', demo || !!w.lost); U.set($('recTx'), demo ? (X.clock.paused ? '止めています' : '再生中') : w.lost ? 'マイク待ち' : '録音中');
    var busy = v.thinking ? '助言を考えています' : v.listening ? '聞き取っています' : '', text = busy || (v.waiting ? '送るのを待っています' : '聞いています');
    if (st.getAttribute('data-t') !== text) { st.setAttribute('data-t', text); U.clear(st); if (busy) st.appendChild(h('span', { class: 'spin', 'aria-hidden': 'true' })); st.appendChild(document.createTextNode(text)); }
    var b = $('askNow'), think = v.thinking === 'near' || v.asked; b.disabled = think || !!v.pause || !X.mt.len; U.set(b, think ? '考えています…' : 'いま助言'); $('lv').classList.toggle('ng', !!w.mic || !!w.lost);
    var list = [], add = function (key, text, label, fn, info) { list.push({ key: key + text, text: text, label: label, fn: fn, info: info }); }, off = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (w.lost) add('lost', 'マイクが外れました。つなぎ直してください。', 'つなぎ直す', again);
    else if (w.mic === 'flat') add('mic', 'マイクの音が来ていません。マイクの線・消音のボタンを確かめてください。', 'つなぎ直す', again);
    else if (w.mic === 'none') add('mic', '声が聞こえていません。マイクを話す人に近づけるか、つなぎ直してください。', 'つなぎ直す', again);
    else if (w.mic === 'small') add('mic', '声が小さめです。マイクを話す人に近づけてください。');
    if (v.pause === 'login') add('login', 'ログインの期限が切れました。録音は続いています。', 'ログインする', hook.login);
    else if (v.pause === 'limit') add('limit', (v.err || '今日使える分数を使い切りました。') + '録音は続いています（助言だけ止まります）。');
    else if (w.setup) add('setup', w.setup + '録音は続いています。');
    else if (!demo && (off || v.fails >= 2)) add('net', (off ? '通信が切れています。' : v.err || 'つながりません。') + '録音は続いています（戻ったら、たまった分を聞き取ります）。');
    else if (v.lagMs > 60000) add('lag', '聞き取りがおよそ ' + Math.max(1, Math.round(v.lagMs / 60000)) + ' 分遅れています。追いつくまで、そのまま続けてください。', '', null, true);
    if (w.store) add('store', 'この端末の空きが足りません。録音を残せないことがあります。画面を閉じないでください。');
    if (w.remain !== undefined) add('remain', '今日は、あと ' + w.remain + ' 分まで聞き取れます。', '分かった', function () { delete X.warn.remain; draw('st'); }, true);
    var sig = list.map(function (x) { return x.key; }).join('|'); if (sig === X.sig) return; X.sig = sig;
    var box = U.clear($('notices')); list.slice(0, 3).forEach(function (n) { box.appendChild(h('div', { class: 'notice' + (n.info ? ' info' : ''), role: n.info ? 'status' : 'alert' }, h('span', { text: n.text }), n.label ? h('button', { type: 'button', class: 'btn sm', text: n.label, onclick: n.fn }) : null)); });
    place();
  }
  function act(a, what) {
    if (!L.act(X.mt, a.id, what)) return; save(); draw('cards');
    if (what !== 'back') U.toast({ heard: '「聞いた」にしました', later: '「あとで」へ移しました', no: '似た助言を、この会議では減らします' }[what], { label: '戻す', fn: function () { act(a, 'back'); } });
  }
  function where(a) { var t = L.byId(X.mt.topics, a.topic); return (t ? (t.t1 ? 'さっきの話題・' : '') + t.title + '・' : '') + L.clock(a.at); }
  function card(a) {
    var k = K[a.kind], hasWhy = a.why || a.quote;
    var e = h('article', { class: 'ad new ' + a.kind, 'data-id': a.id },
      h('div', { class: 'k' }, h('i', { 'aria-hidden': 'true', text: k.mark }), k.label, h('span', { class: 'wh', text: where(a) })), h('p', { class: 'say', text: a.say }),
      h('div', { class: 'bt' }, h('button', { type: 'button', class: 'btn heard', text: '聞いた', onclick: function () { act(a, 'heard'); } }), h('button', { type: 'button', class: 'btn', text: 'あとで', onclick: function () { act(a, 'later'); } }), h('button', { type: 'button', class: 'btn', text: 'いらない', onclick: function () { act(a, 'no'); } }),
        hasWhy ? h('button', { type: 'button', class: 'btn whyb', 'aria-expanded': 'false', text: '理由', onclick: function () { this.setAttribute('aria-expanded', String(e.classList.toggle('op'))); } }) : null),
      hasWhy ? h('div', { class: 'why' }, a.why || k.lead, a.quote ? h('q', { text: a.quote }) : null) : null);
    return e;
  }
  function pCards() {
    var mt = X.mt, c = L.cards(mt), box = $('cards'), want = new Set(c.now.map(function (a) { return a.id; }));
    X.cards.forEach(function (e, id) {
      if (want.has(id)) return; X.cards.delete(id); var a = L.byId(mt.advices, id);
      if (a && a.state === 'gone' && e.isConnected) { U.clear(e); e.className = 'ad gone'; e.removeAttribute('data-id'); var it = L.byId(mt.items, a.item); e.textContent = '✓ ' + (a.goneWhy === '決まった' ? '決まりました' : a.goneWhy === '取り消した' ? 'とりやめになりました' : '話に出ました') + '：' + (it && it.text ? it.text + (it.due ? '（' + it.due + '）' : '') : a.say); if ([].some.call(box.querySelectorAll('.gone'), function (x) { return x !== e && x.textContent === e.textContent; })) { e.remove(); return; } setTimeout(function () { e.classList.add('out'); }, 2600); setTimeout(function () { e.remove(); }, 3200); } else e.remove();
    });
    var at = box.firstElementChild;
    c.now.forEach(function (a) {
      var e = X.cards.get(a.id); if (!e) { e = card(a); X.cards.set(a.id, e); } else { var s = e.querySelector('.say'); if (s.textContent !== a.say) { s.textContent = a.say; e.classList.remove('new'); void e.offsetWidth; e.classList.add('new'); } U.set(e.querySelector('.wh'), where(a)); }
      while (at && at.classList.contains('gone')) at = at.nextElementSibling;
      if (at === e) at = at.nextElementSibling; else box.insertBefore(e, at);
    });
    var em = box.querySelector('.empty'); if (!c.now.length && !em) box.appendChild(h('div', { class: 'empty', text: '聞いています。気になる所が見つかると、ここに出ます。' })); else if (c.now.length && em) em.remove();
    rows($('waitBox'), c.wait, 'ほかの助言', null); rows($('laterBox'), c.later, 'あとで', '出す');
  }
  function rows(box, list, name, back) {
    box.hidden = !list.length; U.set(box.firstElementChild, name + '（' + list.length + '）'); var sig = list.map(function (a) { return a.id + a.say; }).join(); if (box.__sig === sig) return; box.__sig = sig; var r = U.clear(box.lastElementChild);
    list.slice().reverse().forEach(function (a) { r.appendChild(h('div', { class: 'rrow' }, pill(a.kind), h('p', { text: a.say }), back ? h('button', { type: 'button', class: 'mini', text: back, onclick: function () { act(a, 'back'); } }) : null, h('button', { type: 'button', class: 'mini', text: '聞いた', onclick: function () { act(a, 'heard'); } }))); });
  }
  function pill(kind) { return h('span', { class: 'pill ' + kind, text: K[kind].mark + ' ' + K[kind].label }); }

  // ---------------------------------------------------------------- 決まったこと・まだ
  function pLedger() {
    var box = $('ledger'), mt = X.mt; if (box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') { X.ledHold = true; return; } X.ledHold = false;
    var sig = JSON.stringify(mt.items.map(function (i) { return [i.id, i.state, i.text, i.who, i.due, i.cond]; })); if (sig === X.ledSig) return; X.ledSig = sig;
    var s = L.summary(mt), keep = box.scrollTop; U.clear(box);
    box.appendChild(h('div', { class: 'blk yet' }, h('h2', null, 'まだ決まっていない', h('span', { class: 'n', text: String(s.open.length) }))));
    box.appendChild(h('div', { class: 'blk fix' }, h('h2', null, '決まった', h('span', { class: 'n', text: String(s.decided.length) }))));
    [s.open, s.decided].forEach(function (list, i) { var b = box.children[i]; if (!list.length) b.appendChild(h('p', { class: 'none', text: i ? 'まだありません' : 'いまは、ありません' })); list.slice().reverse().forEach(function (it) { b.appendChild(row(it, !i)); }); });
    box.scrollTop = keep;
  }
  function row(it, open) {
    var mt = X.mt, miss = open ? L.missing(mt, it) : [], was = X.seen.get(it.id); X.seen.set(it.id, it.state);
    var e = h('div', { class: 'li' + (was !== it.state ? ' new' : ''), 'data-id': it.id }, h('b', { text: it.text || '（名前なし）' }), h('button', { type: 'button', class: 'mini', text: open ? '決まった' : 'まだに戻す', onclick: function () { L.edit(mt, it.id, 'state', open ? 'decided' : 'open'); save(); draw('cards'); } }));
    var ch = h('div', { class: 'ch' }); ['who', 'due', 'cond'].forEach(function (f) { if (it[f] || miss.indexOf(f) >= 0) ch.appendChild(chip(it, f)); }); if (ch.children.length) e.appendChild(ch); return e;
  }
  function chip(it, f) {
    var name = S.NEEDS[f], b = h('button', { type: 'button', class: 'chip' + (it[f] ? '' : ' lack'), title: name + ' を直す', text: it[f] ? (f === 'due' ? 'いつ ' : f === 'who' ? '担当 ' : '') + it[f] : name + '？' });
    b.addEventListener('click', function () {
      var done = false, inp = h('input', { type: 'text', maxlength: '80', value: it[f], 'aria-label': name }), w = h('span', { class: 'chip ed' }, inp);
      function fin(ok) { if (done) return; done = true; if (ok && inp.value.trim() !== it[f]) { L.edit(X.mt, it.id, f, inp.value, true); save(); } X.ledSig = ''; inp.blur(); draw('cards'); }
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) fin(true); else if (e.key === 'Escape') fin(false); }); inp.addEventListener('blur', function () { setTimeout(function () { fin(true); }, 0); });
      b.replaceWith(w); inp.focus(); inp.select();
    });
    return b;
  }

  // ---------------------------------------------------------------- 左のサイド・文字起こし・大きく映す
  function pSide() {
    var mt = X.mt, sig = JSON.stringify([mt.agenda, mt.topics.map(function (t) { return [t.id, t.t1]; })]); if (sig === X.sideSig) return; X.sideSig = sig;
    $('sideAg').hidden = !mt.agenda.length; var a = U.clear($('agList')); mt.agenda.forEach(function (g) { a.appendChild(h('li', { class: g.state }, h('b', { text: g.state === 'now' ? 'いま' : g.state === 'done' ? 'すんだ' : 'まだ' }), h('span', { text: g.title }))); });
    $('sideTp').hidden = !mt.topics.length; var p = U.clear($('tpList')); mt.topics.slice(-20).forEach(function (t) { p.appendChild(h('button', { type: 'button', class: t.t1 ? '' : 'on', title: 'この時刻の文字起こしを開く', onclick: function () { toText(t.t0); } }, h('small', { text: L.clock(t.t0) }), t.title)); });
  }
  function pText(box, mt) {
    var end = box.scrollHeight - box.scrollTop - box.clientHeight < 40, f = document.createDocumentFragment(); mt.segs.forEach(function (s) { if (s.text || !s.ok) f.appendChild(h('p', { 'data-t': s.t0, class: s.ok ? '' : 'no' }, h('time', { text: L.clock(s.t0) }), h('span', { text: s.ok ? s.text : '（聞き取れませんでした。録音には残っています）' }))); });
    U.clear(box).appendChild(f); if (!box.children.length) box.appendChild(h('p', null, h('time'), h('span', { text: 'まだありません' }))); if (end) box.scrollTop = box.scrollHeight;
  }
  function toText(ms) { hook.hist(); $('txBox').open = true; pText($('tx'), X.mt); var ps = [].filter.call($('tx').children, function (p) { return Number(p.getAttribute('data-t')) <= ms; }), p = ps[ps.length - 1]; $('txBox').scrollIntoView({ block: 'start' }); if (p) $('tx').scrollTop = p.offsetTop - $('tx').offsetTop; }
  function pBig() {
    var mt = X.mt, c = L.cards(mt), s = L.summary(mt), t = L.nowTopic(mt), box = U.clear($('bigCards')); box.classList.toggle('one', c.now.length === 1); U.set($('bigTopic'), t ? t.title : mt.title);
    c.now.forEach(function (a) { box.appendChild(h('div', { class: 'bad ' + a.kind }, h('div', { class: 'k', text: K[a.kind].mark + '　' + K[a.kind].label }), h('p', { text: a.say }))); }); if (!c.now.length) box.appendChild(h('p', { class: 'idle', text: '聞いています' }));
    var f = U.clear($('bigFoot')); f.appendChild(h('span', null, 'まだ決まっていない', h('b', { class: 'yetb', text: String(s.open.length) }))); f.appendChild(h('span', null, '決まった', h('b', { class: 'okb', text: String(s.decided.length) })));
  }
  function openBig() { if (!X) return; $('big').hidden = false; pBig(); clockTx(); $('bigClose').focus(); var r = $('big').requestFullscreen; if (r) r.call($('big')).catch(function () { /* 全画面にできなくても、窓いっぱいで見せる */ }); }
  function closeBig() { if ($('big').hidden) return; $('big').hidden = true; if (document.fullscreenElement) document.exitFullscreen().catch(function () {}); $('bigBtn').focus(); }
  /** 表の見出しと、飛び先の位置を、上の帯の下にそろえる */
  function place() { var b = document.querySelector('.scr:not([hidden]) .mbar, .scr:not([hidden]) .sumh'), hh = document.querySelector('header.top').offsetHeight; document.documentElement.style.setProperty('--dy', hh + (b && getComputedStyle(b).position === 'sticky' ? b.offsetHeight : 0) + 'px'); }

  function init(o) {
    hook = o;
    $('askNow').addEventListener('click', function () { if (X) X.eng.ask(); });
    $('bigBtn').addEventListener('click', openBig); $('bigClose').addEventListener('click', closeBig);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeBig(); });
    document.addEventListener('fullscreenchange', function () { if (!document.fullscreenElement) closeBig(); });
    U.sure($('endBtn'), $('sure'), $('endYes'), $('endNo'), end);
    $('txBox').addEventListener('toggle', function () { if (X && $('txBox').open) pText($('tx'), X.mt); });
    $('demoX').addEventListener('click', function (e) { var x = Number(e.target.getAttribute('data-x')); if (X && X.clock && x) { X.clock.speed = x; X.clock.paused = false; speeds(); draw('st'); } });
    $('demoStop').addEventListener('click', function () { if (X && X.clock) { X.clock.paused = !X.clock.paused; speeds(); draw('st'); } });
    $('demoAgain').addEventListener('click', function () { if (X && X.demo) { var id = X.demo.id, s = X.clock.speed; demo(id, s); } });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') wake(); else saveNow(); });
    addEventListener('pagehide', function () { saveNow(); });
    addEventListener('online', function () { if (X) { X.eng.online(); draw('st'); } }); addEventListener('offline', function () { draw('st'); });
    addEventListener('beforeunload', function (e) { if (X && X.rec && !X.over) e.preventDefault(); });
    addEventListener('resize', place);
    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) navigator.mediaDevices.addEventListener('devicechange', function () { if (X && X.warn.lost) again(); });
  }
  return { init: init, real: real, demo: demo, rest: rest, stop: stop, end: end, draw: draw, pText: pText, pill: pill, place: place, closeBig: closeBig, saveNow: saveNow, now: function () { return X; }, busy: function () { return !!(X && !X.over); }, recording: function () { return !!(X && X.rec && !X.over); } };
})();
