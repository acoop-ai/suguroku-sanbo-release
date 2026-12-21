/* 進める係: 塊を送る → 字にして台帳へ → 参謀・俯瞰を呼ぶ時機を決める。画面の部品・録音・保管の中身は持たない。
   本物の会議と見本の会議は、窓口（gate）と時計（clock）だけが違う。
   録音は止めない: 通信が切れても・ログインが切れても・上限に当たっても、塊は端末に溜まり、戻ったら追いつく。
   時刻はすべて「会議の始まりからの通しの時刻」（塊ごとに 0 から数え直さない・読み直した後も続きから）。 */
(function (root, factory) {
  var L = typeof module !== 'undefined' && module.exports ? require('./ledger.js') : root.SugLedger;
  var api = factory(L);
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SugEngine = api;
})(typeof window !== 'undefined' ? window : globalThis, function (L) {
  'use strict';
  var WAITS = [2000, 4000, 8000, 15000, 30000, 60000];
  var AI_TRIES = 5;
  var realClock = { now: function () { return Date.now(); }, after: function (ms, fn) { return setTimeout(fn, ms); }, cancel: function (h) { clearTimeout(h); } };

  /** o: { mt, gate:{listen,advise}, clock?, chunks?:[読み直したときの塊の一覧], audio(n)→Promise<{mime,bytes}>, mark(n,state), on(what) } */
  function create(o) {
    var mt = o.mt, gate = o.gate, clock = o.clock || realClock, on = o.on || function () {};
    var chunks = [], byN = new Map(), active = 0, fails = 0, hold = 0, advHold = 0, advFails = 0;
    var thinking = '', manual = false, lastAsk = clock.now(), pause = '', dead = false, ending = null, recMs = mt.len, quietMs = 0, err = '', timer = null;
    var stat = { listen: 0, advise: 0, wide: 0, skip: 0, drop: {} };

    function wait(c) { return c.state === 'wait' || c.state === 'send'; }
    function oldest() { for (var i = 0; i < chunks.length; i++) if (wait(chunks[i])) return chunks[i]; return null; }
    function lag() { var c = oldest(); return c ? Math.max(0, recMs - c.t1) : 0; }
    /** 参謀にまだ見せていない字（後ろの 60 塊まで） */
    function unseen() { var r = []; for (var i = mt.segs.length - 1, back = 0; i >= 0 && back < 60; i--, back++) { var s = mt.segs[i]; if (s.ok && s.text && !mt.asked[s.n]) r.unshift(s); } return r; }
    function take(c) { var x = { n: c.n, t0: c.t0, t1: c.t1, sec: c.sec || (c.t1 - c.t0) / 1000, lap: !!c.lap, state: 'wait', tries: 0 }; byN.set(c.n, x); chunks.push(x); recMs = Math.max(recMs, c.t1); return x; }

    /** 塊を1つ受け取る（番号・始まりと終わりの時刻・前と重ねたか・声が無い塊か）。同じ番号は1回だけ */
    function addChunk(c) {
      if (byN.has(c.n)) return false;
      var x = take(c);
      if (c.quiet) { x.state = 'quiet'; L.putSeg(mt, { n: c.n, t0: c.t0, t1: c.t1, text: '', ok: true }); }   // 声の無い塊は送らない（費用と作り話を防ぐ）
      on('queue'); step(); return true;
    }
    function pump() {
      if (dead || pause) return;
      var now = clock.now(); if (now < hold) return wake(hold - now);
      var max = fails ? 1 : lag() > 90000 ? 3 : 2;      // つながりにくいときは1本ずつ確かめる
      for (var i = 0; i < chunks.length && active < max; i++) if (chunks[i].state === 'wait') send(chunks[i]);
      while (chunks.length > 200 && !wait(chunks[0])) byN.delete(chunks.shift().n);   // 済んだ塊の覚えは溜めない（番号の二重は putSeg も止める）
    }
    function send(c) {
      c.state = 'send'; active++; on('queue');
      Promise.resolve(o.audio ? o.audio(c.n) : null).then(function (a) {
        if (!a && o.audio) throw Object.assign(new Error('音がありません'), { code: 'bad' });
        return gate.listen({ mid: mt.mid, n: c.n, sec: c.sec, scene: mt.scene, mime: a && a.mime, bytes: a && a.bytes });
      }).then(function (r) {
        active--; if (dead) return;
        fails = 0; err = ''; stat.listen++; c.state = 'done';
        L.putSeg(mt, { n: c.n, t0: c.t0, t1: c.t1, text: r && typeof r.text === 'string' ? r.text : '', ok: true, lap: c.lap });
        if (o.mark) o.mark(c.n, 'done');
        on('text'); step();
      }, function (e) {
        active--; if (dead) return;
        c.state = 'wait';
        var code = e && e.code || 'net'; err = e && e.message || '';
        if (code === 'login' || code === 'limit') { if (!pause) { pause = code; on('pause'); } return; }
        if (code === 'ai') c.tries++;
        if (code === 'bad' || c.tries >= AI_TRIES) {   // やり直しても変わらない物だけ飛ばす（音は録音に残る）
          c.state = 'skip'; stat.skip++; L.putSeg(mt, { n: c.n, t0: c.t0, t1: c.t1, text: '', ok: false }); if (o.mark) o.mark(c.n, 'skip');
          on('text'); return step();
        }
        hold = clock.now() + WAITS[Math.min(fails, WAITS.length - 1)]; fails++; on('queue'); step();
      });
    }
    function wake(ms) { if (timer) return; timer = clock.after(Math.max(50, ms), function () { timer = null; step(); }); }

    /** 1歩すすめる（音の知らせ・塊・返事・時計のどれからでも呼んでよい） */
    function step() {
      if (dead) return;
      pump();
      if (L.planCards(mt)) on('cards');
      if (thinking || pause) return;
      var now = clock.now(); if (now < advHold) return wake(advHold - now);
      var us = unseen(), newMs = 0, txt = ''; us.forEach(function (s) { newMs += s.t1 - s.t0; txt += s.text; });
      if (ending && !oldest()) return think('last', us);
      if (us.length && L.dueWide(mt)) return think('wide', us);
      var why = L.due(mt, { manual: manual, newMs: newMs, newText: txt, sinceMs: now - lastAsk, quietMs: quietMs });
      if (why) think('near', us);
    }
    function think(mode, us) {
      thinking = mode; manual = false; lastAsk = clock.now(); var upto = mt.len; on('think');
      gate.advise(Object.assign({ mid: mt.mid }, L.pack(mt, mode))).then(function (r) {
        thinking = ''; if (dead) return;
        advFails = 0; if (mode === 'near') stat.advise++; else { stat.wide++; mt.lastWide = upto; }
        us.forEach(function (s) { mt.asked[s.n] = 1; });
        L.applyDiff(mt, r, mode, upto).drop.forEach(function (w) { stat.drop[w] = (stat.drop[w] || 0) + 1; });
        on('cards'); if (mode === 'last') done(); else step();
      }, function (e) {
        thinking = ''; if (dead) return;
        var code = e && e.code || 'net'; err = e && e.message || '';
        if (code === 'login' || code === 'limit') { if (!pause) { pause = code; on('pause'); } if (ending && code === 'limit') done(); return; }
        advFails++; if (mode === 'last' && advFails >= 3) return done();
        var ms = WAITS[Math.min(advFails, WAITS.length - 1)]; advHold = clock.now() + ms; on('think'); wake(ms);
      });
    }
    function done() { var f = ending; ending = null; if (f) { f.ok(); on('end'); } }

    (o.chunks || []).slice().sort(function (a, b) { return a.n - b.n; }).forEach(function (c) { if (c.state === 'wait' || c.state === 'send') take(c); });

    return {
      addChunk: addChunk, step: step, stat: stat,
      /** 録音の長さと静かな長さ（音の知らせのたび）。塊が来ない間も「静かになった」で参謀を呼べるように */
      tick: function (ms, quiet) { recMs = Math.max(recMs, ms); quietMs = quiet || 0; step(); },
      ask: function () { manual = true; advHold = 0; step(); on('think'); },
      /** ログインし直した・上限が延びた */
      resume: function () { pause = ''; hold = 0; advHold = 0; fails = 0; on('pause'); step(); },
      /** 通信が戻った（ブラウザの知らせ） */
      online: function () { hold = 0; advHold = 0; step(); },
      /** 会議の終わり: 残りの塊を送り切り、最後の見直しを1回してから終わる。待たずに進むなら skipEnd() */
      finish: function () { if (!ending) { ending = {}; ending.p = new Promise(function (ok) { ending.ok = ok; }); } var p = ending.p; if (pause === 'limit') done(); else step(); return p; },
      skipEnd: function () { done(); },
      close: function () { dead = true; if (timer) clock.cancel(timer); },
      view: function () { var w = 0; chunks.forEach(function (c) { if (wait(c)) w++; }); return { waiting: w, listening: active, thinking: thinking, asked: manual, lagMs: lag(), pause: pause, fails: fails, advFails: advFails, err: err, ending: !!ending, skip: stat.skip }; }
    };
  }
  return { create: create, realClock: realClock };
});
