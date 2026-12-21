/* 見本の会議の再生: 本物と同じ進める係（engine.js）・台帳・画面を使い、窓口と時計だけを作り物にする。マイクも通信も使わない。 */
(function (root, factory) {
  var D = typeof module !== 'undefined' && module.exports ? require('./demo_meetings.js') : root.SUG_DEMOS;
  var api = factory(D);
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SugDemo = api;
})(typeof window !== 'undefined' ? window : globalThis, function (DEMOS) {
  'use strict';
  /** 早回しのできる時計。run(実の経過ミリ秒) で進める。止める・速さを変えるは途中でもできる */
  function makeClock() {
    var t = 0, list = [], seq = 0;
    var c = { speed: 1, paused: false,
      now: function () { return t; },
      after: function (ms, fn) { var h = { at: t + ms, fn: fn, id: ++seq }; list.push(h); return h; },
      cancel: function (h) { var i = list.indexOf(h); if (i >= 0) list.splice(i, 1); },
      run: function (realMs) { if (!c.paused) c.to(t + realMs * c.speed); },
      to: function (end) {
        for (;;) {
          var best = null; list.forEach(function (h) { if (h.at <= end && (!best || h.at < best.at || (h.at === best.at && h.id < best.id))) best = h; });
          if (!best) break;
          c.cancel(best); t = Math.max(t, best.at); best.fn();
          if (c.hold) return;          // 返事の約束（Promise）を挟むため、1つずつ進めたいとき
        }
        t = Math.max(t, end);
      } };
    return c;
  }
  /** 作り物の窓口。返事の形は本物と同じ（字 → {text}・参謀 → {ops}） */
  function makeGate(demo, clock, o) {
    o = o || {};
    var given = 0, texts = {};
    demo.segs.forEach(function (g) { g.o.forEach(function (op) { if (op.op === 'topic' || op.op === 'add' || op.op === 'advise') texts[op.id] = { op: op.op, now: op.text }; }); });
    function later(ms, f) { return new Promise(function (ok, ng) { clock.after(ms, function () { try { ok(f()); } catch (e) { ng(e); } }); }); }
    return {
      listen: function (q) {
        return later(o.listenMs || 4000, function () {
          var s = demo.segs[q.n].s, pre = q.n ? demo.segs[q.n - 1].s.slice(-9) : '';   // 2 秒ほど重ねて録った分は、前の塊の終わりの字がもう一度出る
          return { text: pre + s };
        });
      },
      advise: function (pack) {
        return later(o.adviseMs || 6000, function () {
          var last = given, heard = pack.segs.length ? pack.segs.map(function (g) { return g.x; }).join('') : '';
          while (last < demo.segs.length && heard.indexOf(demo.segs[last].s.slice(0, 12)) >= 0) last++;
          if (pack.mode === 'last') last = demo.segs.length;
          var batch = []; demo.segs.slice(given, last).forEach(function (g) { g.o.forEach(function (op) { batch.push(Object.assign({}, op)); }); });
          given = last;
          var born = {}; batch.forEach(function (op) {
            if (op.op === 'topic' || op.op === 'add' || op.op === 'advise') born[op.id] = 1;
            else if (op.op === 'fill' || op.op === 'past') return;
            else { var w = texts[op.id]; op.id = real(op.id); if (w && op.text) { w.was = w.now; w.now = op.text; } }
            if (op.op !== 'topic' && op.topic) op.topic = real(op.topic);
            if (op.op === 'advise' && op.item) op.item = real(op.item);
          });
          return { ops: batch };
          /** 前の返事で足した物は、本物と同じに、渡された台帳の番号で指す */
          function real(id) {
            if (born[id]) return id;
            var w = texts[id], list = w && (w.op === 'topic' ? pack.topics : w.op === 'add' ? pack.items : pack.advices) || [];
            var hit = list.filter(function (x) { return w && (x.text === w.now || x.text === w.was); })[0];
            return hit ? hit.id : id;
          }
        });
      }
    };
  }
  /** 会議を流す。speed を変えても、助言の出方は同じ（会議の時刻で進むため） */
  function feed(demo, clock, engine, onEnd) {
    var n = 0, ms = DEMOS.SEG_MS;
    function next() {
      if (n >= demo.segs.length) { if (onEnd) onEnd(); return; }
      var k = n++; clock.after(ms, function () { engine.addChunk({ n: k, t0: k * ms, t1: (k + 1) * ms, lap: k > 0 }); next(); });
    }
    next();
    return { len: demo.segs.length * ms, at: function () { return Math.min(clock.now(), demo.segs.length * ms); } };
  }
  return { makeClock: makeClock, makeGate: makeGate, feed: feed };
});
