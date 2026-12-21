/* 端末の中の保管（IndexedDB）。会議の字・台帳・録音は、この端末のこのブラウザの中だけにある（窓口には残さない）。
   meet＝会議と台帳（書き手: app.js だけ）／chunk＝塊の一覧（書き手: 録音 と、送り終えた印）／sound＝塊の音 */
var SugStore = (function () {
  'use strict';
  var NAME = 'suguroku_v5', DAYS = 14, dbp = null, mem = new Map();
  function open() {
    if (dbp) return dbp;
    dbp = new Promise(function (ok, ng) {
      var r; try { r = indexedDB.open(NAME, 1); } catch (e) { return ng(e); }
      r.onupgradeneeded = function () { var d = r.result; d.createObjectStore('meet', { keyPath: 'mid' }); d.createObjectStore('chunk', { keyPath: ['mid', 'n'] }); d.createObjectStore('sound', { keyPath: ['mid', 'n'] }); };
      r.onsuccess = function () { r.result.onversionchange = function () { r.result.close(); dbp = null; }; ok(r.result); };
      r.onerror = function () { dbp = null; ng(r.error); }; r.onblocked = function () { ng(new Error('blocked')); };
    });
    return dbp;
  }
  function tx(names, mode, f) { return open().then(function (d) { return new Promise(function (ok, ng) { var t = d.transaction(names, mode), out; t.oncomplete = function () { ok(out); }; t.onerror = t.onabort = function () { ng(t.error || new Error('保存できません')); }; out = undefined; f(t, function (v) { out = v; }); }); }); }
  function get(store, key) { return tx([store], 'readonly', function (t, set) { t.objectStore(store).get(key).onsuccess = function (e) { set(e.target.result || null); }; }); }
  function range(mid) { return IDBKeyRange.bound([mid, 0], [mid, 1e9]); }
  return {
    DAYS: DAYS, open: open,
    putMeet: function (mt, owner) { var x = Object.assign({}, mt, { owner: owner, savedAt: Date.now() }); return tx(['meet'], 'readwrite', function (t) { t.objectStore('meet').put(x); }); },
    getMeet: function (mid) { return get('meet', mid); },
    /** この人の会議だけ（新しい順） */
    list: function (owner) { return tx(['meet'], 'readonly', function (t, set) { t.objectStore('meet').getAll().onsuccess = function (e) { set(e.target.result.filter(function (m) { return m.owner === owner; }).sort(function (a, b) { return b.startedAt - a.startedAt; })); }; }); },
    del: function (mid) { return tx(['meet', 'chunk', 'sound'], 'readwrite', function (t) { t.objectStore('meet').delete(mid); t.objectStore('chunk').delete(range(mid)); t.objectStore('sound').delete(range(mid)); }); },
    /** 14 日たった会議を消す（持ち主にかかわらず・共用の PC に残さない） */
    sweep: function (now) { var old = []; return tx(['meet'], 'readonly', function (t) { t.objectStore('meet').openCursor().onsuccess = function (e) { var c = e.target.result; if (!c) return; if (now - c.value.savedAt > DAYS * 86400000) old.push(c.value.mid); c.continue(); }; }).then(function () { return old.reduce(function (p, m) { return p.then(function () { return SugStore.del(m); }); }, Promise.resolve()); }).then(function () { return old.length; }); },
    /** 塊を溜める。容量が足りないときは画面の中に持ち、送り終えたら捨てる（返す値 false＝端末には残っていない） */
    putChunk: function (mid, c) {
      return tx(['chunk', 'sound'], 'readwrite', function (t) { t.objectStore('chunk').put({ mid: mid, n: c.n, t0: c.t0, t1: c.t1, sec: c.sec, lap: c.lap, state: c.quiet ? 'quiet' : 'wait' }); t.objectStore('sound').put({ mid: mid, n: c.n, mime: c.mime, pre: c.pre, own: c.own }); })
        .then(function () { return true; }, function () { mem.set(mid + ':' + c.n, { mime: c.mime, pre: c.pre, own: c.own }); return false; });
    },
    mark: function (mid, n, state) { mem.delete(mid + ':' + n); return tx(['chunk'], 'readwrite', function (t) { var s = t.objectStore('chunk'); s.get([mid, n]).onsuccess = function (e) { var c = e.target.result; if (c) { c.state = state; s.put(c); } }; }).catch(function () {}); },
    chunks: function (mid) { return tx(['chunk'], 'readonly', function (t, set) { t.objectStore('chunk').getAll(range(mid)).onsuccess = function (e) { set(e.target.result); }; }); },
    sound: function (mid, n) { var m = mem.get(mid + ':' + n); return m ? Promise.resolve(m) : get('sound', [mid, n]); },
    /** 録音を番号順に1つずつ渡す（全部を一度に広げない） */
    each: function (mid, f) { return tx(['sound'], 'readonly', function (t) { t.objectStore('sound').openCursor(range(mid)).onsuccess = function (e) { var c = e.target.result; if (!c) return; f(c.value); c.continue(); }; }); },
    room: function () { return navigator.storage && navigator.storage.estimate ? navigator.storage.estimate().then(function (e) { return Math.max(0, (e.quota || 0) - (e.usage || 0)); }, function () { return null; }) : Promise.resolve(null); },
    keep: function () { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); }
  };
})();
