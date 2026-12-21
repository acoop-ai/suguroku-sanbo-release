/* 窓口（GAS）を呼ぶ係。返事の断り方を4つに寄せる: login（入り直す）・limit（今日の上限）・bad（やり直しても同じ）・ai（AI が断った・間をあけて試す）・net（つながらない・混んでいる） */
var SugGate = (function () {
  'use strict';
  var MAP = { session: 'login', login: 'login', denied: 'login', limit: 'limit', input: 'bad', too_big: 'bad', bad_audio: 'bad', ai: 'ai', busy: 'net', setup: 'net', error: 'net' };
  function b64(u) { var s = ''; for (var i = 0; i < u.length; i += 24576) s += btoa(String.fromCharCode.apply(null, u.subarray(i, i + 24576))); return s; }   // 24576 は 3 の倍数（つないでも崩れない）
  function err(code, message, raw) { return Object.assign(new Error(message), { code: code, raw: raw || '' }); }
  /** o: { url, token() } */
  function create(o) {
    function call(action, data, ms) {
      var ac = new AbortController(), timer = setTimeout(function () { ac.abort(); }, ms || 30000);
      return fetch(o.url, { method: 'POST', body: JSON.stringify({ action: action, session: o.token(), data: data || {} }), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, credentials: 'omit', cache: 'no-store', redirect: 'follow', referrerPolicy: 'no-referrer', signal: ac.signal })
        .then(function (r) { if (!r.ok) throw err('net', '窓口が混んでいます'); return r.json().catch(function () { throw err('net', '窓口の返事が読めません'); }); }, function () { throw err('net', 'つながりません。通信を確かめてください'); })
        .then(function (j) { if (j && j.ok === true) return j.data; var c = j && typeof j.code === 'string' ? j.code : 'error'; throw err(Object.prototype.hasOwnProperty.call(MAP, c) ? MAP[c] : 'net', j && typeof j.message === 'string' ? j.message.slice(0, 200) : '失敗しました', c); })
        .finally(function () { clearTimeout(timer); });
    }
    return { call: call,
      listen: function (q) { return call('listen', { mid: q.mid, n: q.n, scene: q.scene, mime: q.mime, audio: b64(q.bytes) }, 75000); },
      advise: function (p) { return call('advise', p, 120000); } };
  }
  return { create: create, b64: b64 };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = SugGate;
