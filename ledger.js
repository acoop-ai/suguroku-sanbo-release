/* 会議の台帳（決まった手順のコード・画面の部品も通信も持たない）。
   - 字: 番号順に並べ、重なりの二重を消し、文の途中をつなぐ
   - 差分: AI の返事を1つずつ確かめてから当てる（知らない番号・崩れた形・引用が字の中に無い物は捨てる）
   - 助言: 見せる物を選ぶ・決まった物は引っ込める・「いらない」を次に効かせる
   信頼境界: 差分は「確かめる前の値」。ここを通らない値は台帳に入らない。 */
(function (root, factory) {
  var S = typeof module !== 'undefined' && module.exports ? require('./scenes.js') : root.SUG_SCENES;
  var api = factory(S);
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SugLedger = api;
})(typeof window !== 'undefined' ? window : globalThis, function (SCENES) {
  'use strict';
  var MIN = 60000;
  var WINDOW_MS = 8 * MIN, WINDOW_MAX_MS = 12 * MIN, WINDOW_CHARS = 4500, PAST_MAX = 900;
  var TOPIC_KEEP_MS = 5 * MIN, CARD_KEEP_MS = 10 * MIN;
  var OPS = { topic: 1, add: 1, fix: 1, done: 1, drop: 1, advise: 1, cancel: 1, fill: 1, past: 1 };
  var has = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  // ---------------------------------------------------------------- 字の下ごしらえ
  function str(v, max) { return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\ufeff]/g, ' ').trim().slice(0, max || 200) : ''; }
  function norm(s) { return String(s || '').normalize('NFKC').toLowerCase().replace(/[\s、。，．,.・･!?！？…「」『』（）()\[\]【】〈〉"'“”‘’:：;；~〜～\-‐―—_／\/]/g, ''); }
  /** 同じ言いまわしの空回り（無音のときに AI が作る字）を1回にまとめる */
  function squash(s) {
    var t = String(s || '').slice(0, 8000).replace(/([^\n]{2,24}?)\1{4,}/g, '$1');
    return t.replace(/(.)\1{9,}/g, '$1$1').trim();
  }
  function pairs(s) { var o = new Map(), n = 0; for (var i = 0; i + 1 < s.length; i++) { var k = s.slice(i, i + 2); o.set(k, (o.get(k) || 0) + 1); n++; } return { o: o, n: n }; }
  /** 2つの字の近さ（0〜1・2字ずつの重なり） */
  function near(a, b) {
    a = norm(a); b = norm(b);
    if (!a || !b) return 0;
    if (a === b) return 1;
    var x = pairs(a), y = pairs(b), hit = 0;
    x.o.forEach(function (v, k) { if (y.o.has(k)) hit += Math.min(v, y.o.get(k)); });
    return x.n + y.n ? 2 * hit / (x.n + y.n) : 0;
  }
  var HEADP = /^[\s、。，．,.・!?！？…]+/;
  /** 前の塊の終わりと次の塊の頭で、二重になった字を消す（重ねて録った 2 秒ぶん）。確かな所（4字以上の一致）だけ */
  function trimOverlap(prev, next) {
    var a = String(prev || ''), b = String(next || '');
    if (!a || !b) return b;
    var map = [], nb = '', len, s, at;
    for (var i = 0; i < b.length && nb.length < 60; i++) { var c = norm(b[i]); for (var j = 0; j < c.length; j++) { nb += c[j]; map.push(i + 1); } }
    var na = norm(a.slice(-120)).slice(-40);
    for (len = Math.min(na.length, nb.length); len >= 4; len--) if (na.slice(-len) === nb.slice(0, len)) return b.slice(map[len - 1]).replace(HEADP, '');
    // 継ぎ目の1〜3字が違って聞こえたとき: 6字以上の一致が、前の終わり3字以内で終わり、次の頭8字以内から始まる
    for (len = Math.min(24, na.length, nb.length); len >= 6; len--) {
      for (s = 0; s <= 8 && s + len <= nb.length; s++) {
        at = na.lastIndexOf(nb.slice(s, s + len));
        if (at >= 0 && na.length - (at + len) <= 3) return b.slice(map[s + len - 1]).replace(HEADP, '');
      }
    }
    return b;
  }

  // ---------------------------------------------------------------- 会議
  var AG_HEAD = /^[\s\u3000]*(?:[（(]?[0-9０-９]{1,2}[)）.．、:：]|第?[一二三四五六七八九十]{1,2}[、.．]|[\u2460-\u2473]|[・●○■□◆\-*])[\s\u3000]*/;
  function parseAgenda(text) {
    var out = [];
    String(text || '').slice(0, 4000).split(/\r?\n/).forEach(function (line) {
      var t = str(line.replace(AG_HEAD, ''), 60);
      if (t && out.length < 20) out.push({ id: 'G' + (out.length + 1), title: t, state: '' });
    });
    return out;
  }
  function newMeeting(o) {
    var sc = SCENES.get(o.scene) || SCENES.get('talk');
    return { v: 5, mid: String(o.mid || ''), scene: sc.id, fine: typeof o.fine === 'number' && SCENES.FINE[o.fine] ? o.fine : sc.fine, title: str(o.title, 60), agenda: parseAgenda(o.agenda), planMin: o.planMin > 0 ? Math.min(600, o.planMin) : 0,
      startedAt: o.now || 0, endedAt: 0, demo: !!o.demo, len: 0, rev: 0,
      segs: [], topics: [], items: [], advices: [], fill: {}, past: '', pastUntil: 0, seq: { T: 0, D: 0, A: 0 }, no: {}, lastOpAt: 0, lastWide: 0, once: {}, asked: {} };
  }
  /** 塊の字を入れる。同じ番号は1回だけ（先に入った物を残す）。順番が前後しても番号順に並ぶ。返す値＝入ったか */
  function putSeg(mt, g) {
    var n = g && g.n;
    if (typeof n !== 'number' || !(n >= 0) || Math.floor(n) !== n) return false;
    var i = mt.segs.length; while (i > 0 && mt.segs[i - 1].n > n) i--;
    if (i > 0 && mt.segs[i - 1].n === n) {
      var old = mt.segs[i - 1]; if (old.ok || !g.ok) return false;
      old.raw = squash(g.text); old.ok = true; i--;
    } else mt.segs.splice(i, 0, { n: n, t0: g.t0 | 0, t1: g.t1 | 0, raw: g.ok ? squash(g.text) : '', text: '', ok: !!g.ok, lap: !!g.lap });
    for (var k = i; k < Math.min(mt.segs.length, i + 2); k++) reText(mt, k);
    mt.len = Math.max(mt.len, g.t1 | 0); mt.rev++; JOIN.delete(mt);
    return true;
  }
  function reText(mt, i) { var s = mt.segs[i], p = i > 0 ? mt.segs[i - 1] : null; s.text = s.lap && p && p.ok && p.n === s.n - 1 ? trimOverlap(p.raw, s.raw) : s.raw; }
  var JOIN = new WeakMap();   // つないだ字の覚え（保管する台帳には入れない）
  function joined(mt) { var j = JOIN.get(mt); if (j === undefined) { j = norm(mt.segs.map(function (s) { return s.text; }).join('')); JOIN.set(mt, j); } return j; }
  /** 引用が本当に字の中にあるか（空白・句読点・全角半角の違いだけ許す）。文の途中で塊が切れていても、つないだ字で見る */
  function quoteOk(mt, q) { var n = norm(q); return n.length >= 4 && n.length <= 200 && joined(mt).indexOf(n) >= 0; }
  /** 「だれが・いつまで・条件」の値。字の中にある言葉だけを通す（AI が足した期限・担当で「決まった」にしない） */
  function saidOk(mt, v) { var n = norm(v); return n.length >= 1 && joined(mt).indexOf(n) >= 0; }
  function segOf(mt, q) {
    var n = norm(q), acc = 0, at = joined(mt).lastIndexOf(n); if (!n || at < 0) return -1;
    for (var i = 0; i < mt.segs.length; i++) { acc += norm(mt.segs[i].text).length; if (at < acc) return mt.segs[i].n; }
    return -1;
  }

  // ---------------------------------------------------------------- 台帳の小さい道具
  function byId(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  function nowTopic(mt) { for (var i = mt.topics.length - 1; i >= 0; i--) if (!mt.topics[i].t1) return mt.topics[i]; return null; }
  /** 「決まった」になるまでに足りない欄。決めごと（だれかの作業がいらない物）は、そろえる欄が無い */
  function missing(mt, it) { if (it.kind === 'decision') return []; return (SCENES.get(mt.scene) || { needs: ['who', 'due'] }).needs.filter(function (k) { return !it[k]; }); }
  /** 足りない欄だけを聞く1文（AI の文が古くなったとき・話題が終わっても聞かれていないとき） */
  function askFor(mt, it) {
    var m = missing(mt, it), no = function (k) { return m.indexOf(k) >= 0; }, t = '「' + it.text.slice(0, 34) + '」は、', v = it.kind === 'question' ? '決めますか？' : 'しますか？';
    if (no('who') && no('due')) return t + 'だれが、いつまでに' + v;
    if (no('who')) return t + (it.kind === 'question' ? 'だれが決めますか？' : 'だれが受け持ちますか？');
    if (no('due')) return t + 'いつまでに' + v;
    if (no('cond')) return t + 'どの数字で確かめますか？';
    return '';
  }
  var RUDE = /腹を切|責任を取|無責任|怠け|怠慢|なぜでき(な|てい)|どうしてでき(な|てい)|できていない(人|店)|だめ|ダメ|駄目|ひどい|言い訳|反省し|情けな|馬鹿|バカ/;
  var SAN_OK = /(お客|客|学生|業者|パート|皆|みな|たく|取引先|お店|店員|メーカー|農家|生産者|担当者|社員|お子|本屋|魚屋|八百屋|肉屋|会社)$/;
  /** 画面に出す問いかけの形: 1文・声に出して読める長さ・人を責めない・人の名前を出さない。だめなら '' */
  function cleanSay(v) {
    var s = str(v, 400).replace(/\?/g, '？').replace(/\s+/g, ' ');
    var parts = s.match(/[^。？！]+[。？！]?/g) || [];
    if (parts.length > 1) { var q = parts.filter(function (p) { return /？$/.test(p); }); if (q.length !== 1) return ''; s = q[0].trim(); }
    if (s.length < 8 || s.length > 90 || RUDE.test(s)) return '';
    if (!/(？|か。|ましょう。?|ください。?)$/.test(s)) return '';
    var re = /([^\s、。「」『』？！]{1,8}?)(さん(?!ま|ぽ|せい)|氏)/g, m;
    while ((m = re.exec(s))) if (!SAN_OK.test(m[1])) return '';
    return s;
  }
  function retire(mt, test, why) { mt.advices.forEach(function (a) { if ((a.state === 'show' || a.state === 'later') && test(a)) { a.state = 'gone'; a.goneAt = mt.len; a.goneWhy = why; } }); }
  function settle(mt, it, quote) { if (it.state !== 'decided') { it.state = 'decided'; it.decidedAt = mt.len; if (quote) it.decidedBy = quote; } retire(mt, function (a) { return a.item === it.id; }, '決まった'); }
  function addAdvice(mt, a) { mt.seq.A++; a.id = 'A' + mt.seq.A; a.at = mt.len; a.state = 'show'; mt.advices.push(a); return a; }

  // ---------------------------------------------------------------- 差分を当てる
  /** d＝{ ops:[...] }（AI の返事を JSON として読んだ物）・upto＝AI に見せた字の終わりの時刻。返す値＝{ ok: 当てた数, drop: [捨てた理由] } */
  function applyDiff(mt, d, mode, upto) {
    var rep = { ok: 0, drop: [] }, tmp = new Map(), advised = 0;
    var ops = d && typeof d === 'object' && Array.isArray(d.ops) ? d.ops.slice(0, 30) : null;
    if (!ops) { rep.drop.push('形'); return rep; }
    var no = function (why) { rep.drop.push(why); };
    var name = function (id, real) { if (typeof id === 'string' && id) tmp.set(id, real); };
    var ref = function (list, id) { id = typeof id === 'string' ? id : ''; return byId(list, tmp.has(id) ? tmp.get(id) : id); };
    var sc = SCENES.get(mt.scene);
    ops.forEach(function (o) {
      if (!o || typeof o !== 'object' || Array.isArray(o) || typeof o.op !== 'string' || !has(OPS, o.op)) return no('知らない操作');
      var quote = str(o.quote, 200), q = !!quote && quoteOk(mt, quote), it, t, a, text;
      if (o.op === 'topic') {
        text = str(o.text, 40); if (!text) return no('話題の名前が無い');
        var same = mt.topics.filter(function (x) { return near(x.title, text) >= 0.7; })[0], cur = nowTopic(mt);
        if (same && same === cur) { name(o.id, same.id); return; }
        if (!same && mt.topics.length >= 80) return no('多すぎる');
        var g = byId(mt.agenda, typeof o.item === 'string' ? o.item : '');
        if (cur) endTopic(mt, cur);
        if (same) { same.t1 = 0; t = same; mt.topics.splice(mt.topics.indexOf(same), 1); mt.topics.push(same); }
        else { mt.seq.T++; t = { id: 'T' + mt.seq.T, title: text, t0: mt.len, t1: 0 }; mt.topics.push(t); }
        mt.agenda.forEach(function (x) { if (x !== g && x.state === 'now') x.state = 'done'; });
        if (g) { g.state = 'now'; t.agenda = g.id; retire(mt, function (x) { return x.plan && (x.plan === g.id || !mt.agenda.some(function (y) { return !y.state; })); }, '話に出た'); }
        name(o.id, t.id); rep.ok++; return;
      }
      if (o.op === 'add') {
        text = str(o.text, 80); if (!text) return no('中身が無い');
        if (!q) return no('引用が無い');
        t = ref(mt.topics, o.topic) || nowTopic(mt);
        var kind = o.kind === 'decision' || o.kind === 'question' ? o.kind : 'task';
        var twin = mt.items.filter(function (x) { return near(x.text, text) >= 0.72; })[0];
        if (twin) {
          name(o.id, twin.id); if (twin.state === 'dropped') return no('取り消した物');
          if (kind === 'decision' && twin.state === 'open' && !twin.lock.state) twin.kind = 'decision';
          patch(mt, twin, o, quote); rep.ok++; return;
        }
        if (mt.items.length >= 300) return no('多すぎる');
        mt.seq.D++; it = { id: 'D' + mt.seq.D, kind: kind, topic: t ? t.id : '', text: text, who: '', due: '', cond: '', quote: quote, n: segOf(mt, quote), at: mt.len, state: 'open', lock: {} };
        mt.items.push(it); name(o.id, it.id); patch(mt, it, o, quote);
        rep.ok++; return;
      }
      if (o.op === 'fix' || o.op === 'done' || o.op === 'drop') {
        it = ref(mt.items, o.id); if (!it) return no('知らない番号');
        if (it.state === 'dropped') return no('取り消した物');
        if (!q) return no('引用が無い');
        if (o.op === 'drop') { if (Object.keys(it.lock).length) return no('人が直した物'); it.state = 'dropped'; it.dropBy = quote; retire(mt, function (x) { return x.item === it.id; }, '取り消した'); rep.ok++; return; }
        patch(mt, it, o, quote);
        if (o.op === 'done' && !it.lock.state) settle(mt, it, quote);
        rep.ok++; return;
      }
      if (o.op === 'cancel') { a = ref(mt.advices, o.id); if (!a) return no('知らない番号'); retire(mt, function (x) { return x === a; }, '話が進んだ'); rep.ok++; return; }
      if (o.op === 'fill') {
        if (!sc || !sc.fill.some(function (f) { return f[0] === o.id; })) return no('知らない番号');
        if (!q) return no('引用が無い');
        if (!has(mt.fill, o.id)) mt.fill[o.id] = { at: mt.len, quote: quote };
        retire(mt, function (x) { return x.fill === o.id; }, '話に出た'); rep.ok++; return;
      }
      if (o.op === 'past') { if (mode === 'near') return no('いまは受け取らない'); text = str(o.text, PAST_MAX); if (!text) return no('中身が無い'); mt.past = text; mt.pastUntil = upto || mt.len; rep.ok++; return; }
      // ---- 助言
      if (!has(SCENES.KINDS, String(o.kind)) || o.kind === 'plan') return no('知らない種類');
      if (advised >= (mode === 'near' ? 3 : 4)) return no('多すぎる');
      var say = cleanSay(o.text); if (!say) return no('言い方');
      t = ref(mt.topics, o.topic); it = ref(mt.items, o.item);
      if (!t && it) t = byId(mt.topics, it.topic);
      if (o.kind === 'miss') { if (!t) return no('どの話題かが無い'); if (!q) quote = ''; }   // 抜け: どの話題に対する物かが必ず要る
      else if (!q) return no('引用が無い');
      if (!t) t = nowTopic(mt);
      if (it && (it.state !== 'open' || (o.kind === 'open' && !missing(mt, it).length))) return no('もう決まっている');
      if (mt.advices.some(function (x) { return (it && x.item === it.id && x.kind === o.kind && x.state !== 'gone' && x.state !== 'heard') || near(x.say, say) >= 0.62; })) return no('前と同じ');
      advised++; rep.ok++; name(o.id, 'A' + (mt.seq.A + 1));
      addAdvice(mt, { kind: o.kind, topic: t ? t.id : '', item: it ? it.id : '', say: say, why: str(o.why, 120), quote: quote, n: quote ? segOf(mt, quote) : -1, prio: o.prio === 1 || o.prio === 3 ? o.prio : 2, by: mode || 'near' });
    });
    if (rep.ok) { mt.lastOpAt = mt.len; mt.rev++; }
    return rep;
  }
  function patch(mt, it, o, quote) {
    var changed = false;
    ['who', 'due', 'cond'].forEach(function (k) {
      var v = str(o[k], 40); if (!v || it.lock[k] || v === it[k]) return;
      if (!saidOk(mt, v)) return;     // 字に無い値は入れない（その欄だけ捨てる）
      it[k] = v; changed = true;
    });
    if (o.op === 'fix' && !it.lock.text) { var t = str(o.text, 80); if (t) it.text = t; }
    if (quote) it.last = quote;
    if (!missing(mt, it).length && !it.lock.state) settle(mt, it, quote);
    else if (changed) narrow(mt, it);
  }
  /** 一部だけ決まった → 出ている助言を、残りだけを聞く文に替える */
  function narrow(mt, it) { mt.advices.forEach(function (a) { if (a.item === it.id && a.kind === 'open' && (a.state === 'show' || a.state === 'later')) { var s = askFor(mt, it); if (s) a.say = s; } }); }
  /** 話題の終わり: まだ聞かれていない「決まっていないこと」に、足りない欄を聞く1文を足す */
  function endTopic(mt, t) {
    t.t1 = mt.len || 1;
    mt.items.forEach(function (it) {
      if (it.topic !== t.id || it.state !== 'open' || mt.advices.some(function (a) { return a.item === it.id; })) return;
      var s = cleanSay(askFor(mt, it)); if (s) addAdvice(mt, { kind: 'open', topic: t.id, item: it.id, say: s, why: 'この話題で、まだ決まっていません。', quote: it.quote, n: it.n, prio: 2, by: 'code' });
    });
  }
  /** 次第と残り時間・終わりまでに埋めたい物（AI を呼ばずに決まる助言） */
  function planCards(mt) {
    var sc = SCENES.get(mt.scene), made = 0;
    var once = function (key, say, why, fill, plan) { if (has(mt.once, key)) return; mt.once[key] = 1; addAdvice(mt, { kind: fill ? 'miss' : 'plan', topic: '', item: '', say: say, why: why, quote: '', n: -1, prio: 3, by: 'code', fill: fill || '', plan: plan || '' }); made++; };
    var first = sc.start && mt.len < MIN && !has(mt.fill, sc.start) && sc.fill.filter(function (f) { return f[0] === sc.start; })[0];
    if (first) once('fill:' + first[0], first[2], '始めに決めておくと、話が早くまとまります。', first[0]);
    var left = mt.planMin - mt.len / MIN, edge = Math.max(Math.min(5, mt.planMin * 0.4), mt.planMin * 0.2);
    if (!mt.planMin || left > edge) { if (made) mt.rev++; return made; }
    var rest = mt.agenda.filter(function (g) { return !g.state; });
    if (rest.length) { if (mt.planAt && mt.len - mt.planAt < 4 * MIN) return 0; mt.planAt = mt.len; once('plan:' + rest[0].id, 'まだ触れていない「' + rest[0].title.slice(0, 24) + '」を、先に進めませんか？', (left >= 1 ? '残りはおよそ ' + Math.round(left) + ' 分です' : '予定の時間です') + '。まだの議題は ' + rest.length + ' つです。', '', rest[0].id); }
    else if (left <= edge * 0.6) {
      var f = sc.fill.filter(function (x) { return !has(mt.fill, x[0]) && !has(mt.once, 'fill:' + x[0]); })[0];
      if (f && !mt.advices.some(function (a) { return a.fill && a.state === 'show'; })) once('fill:' + f[0], f[2], 'この場面で、終わりまでに埋めたい物です。', f[0]);
    }
    if (made) mt.rev++;
    return made;
  }

  // ---------------------------------------------------------------- 見せる助言を選ぶ
  function score(mt, a) {
    var sc = SCENES.get(mt.scene), w = a.kind === 'plan' ? 5 : (sc.weights[a.kind] || 1), cur = nowTopic(mt);
    return w * 10 + a.prio * 8 + (cur && a.topic === cur.id ? 10 : 0) - (mt.len - a.at) / MIN * 1.5 - (mt.no[a.kind] || 0) * 9;
  }
  /** 同時に見せるのは細かさの枚数まで・大事な順。古い物・終わった話題の物は「あとで」へ移す（消さない） */
  function cards(mt) {
    var fine = SCENES.FINE[mt.fine] || SCENES.FINE[2], show = [];
    mt.advices.forEach(function (a) {
      if (a.state !== 'show') return;
      var t = byId(mt.topics, a.topic), ended = t && t.t1;
      if ((ended && mt.len - Math.max(t.t1, a.at) > TOPIC_KEEP_MS) || mt.len - a.at > CARD_KEEP_MS) { a.state = 'later'; a.auto = true; return; }
      var min = Math.min(3, fine.min + ((mt.no[a.kind] || 0) >= 3 ? 1 : 0));   // 「いらない」が3回続いた種類は、より大事な物だけ
      if (a.prio < min && a.kind !== 'plan') return;
      show.push(a);
    });
    show.sort(function (x, y) { return score(mt, y) - score(mt, x) || (Number(x.id.slice(1)) - Number(y.id.slice(1))); });
    return { now: show.slice(0, fine.cards), wait: show.slice(fine.cards), later: mt.advices.filter(function (a) { return a.state === 'later'; }) };
  }
  /** 司会の操作: heard（聞いた）・later（あとで）・no（いらない）・back（戻す） */
  function act(mt, id, what) {
    var a = byId(mt.advices, id); if (!a || ['heard', 'later', 'no', 'back'].indexOf(what) < 0) return false;
    if (what !== 'no' && a.state === 'no') mt.no[a.kind] = Math.max(0, (mt.no[a.kind] || 0) - 1);
    if (what === 'no' && a.state !== 'no') mt.no[a.kind] = (mt.no[a.kind] || 0) + 1;
    if (what === 'back') { var t = byId(mt.topics, a.topic); a.state = 'show'; a.at = mt.len; a.auto = false; if (t && t.t1) a.topic = ''; }
    else { a.state = what; a.auto = false; }
    mt.rev++; return true;
  }
  /** 人の直し（鍵をかける＝あとの差分は上書きしない） */
  function edit(mt, id, field, value, auto) {   // auto＝会議中: そろったら「決まった」へ動かし、出ている助言も残りだけを聞く文に替える
    var it = byId(mt.items, id); if (!it || ['text', 'who', 'due', 'cond', 'state'].indexOf(field) < 0) return false;
    if (field === 'state') {
      if (['open', 'decided', 'dropped'].indexOf(value) < 0) return false;
      it.state = value; it.lock.state = 1; if (value !== 'open') retire(mt, function (a) { return a.item === id; }, value === 'decided' ? '決まった' : '取り消した');
    } else {
      it[field] = str(value, field === 'text' ? 200 : 80); it.lock[field] = 1;
      if (auto && it.state === 'open' && it.kind !== 'decision' && !it.lock.state) { if (!missing(mt, it).length) settle(mt, it, ''); else narrow(mt, it); }
    }
    mt.rev++; return true;
  }
  function addItem(mt, state) { mt.seq.D++; var it = { id: 'D' + mt.seq.D, kind: 'task', topic: '', text: '', who: '', due: '', cond: '', quote: '', n: -1, at: mt.len, state: state === 'decided' ? 'decided' : 'open', lock: { text: 1, state: 1 } }; mt.items.push(it); mt.rev++; return it; }

  // ---------------------------------------------------------------- いつ助言を作り直すか
  var CUE = /検討|できるだけ|なるべく|早めに|しっかり|きちんと|徹底|持ち帰|また今度|後日|そのうち|誰か|だれか|どうしよう|どうしましょう|むずかしい|難しい|次の議題|次に、|次は|続いて|続きまして|二つ目|三つ目|以上です|ほかにあり|他にあり/;
  /** 新しい字の様子から、参謀を呼ぶかを決める。st＝{ newMs: まだ見せていない字の長さ, newText, sinceMs: 前に呼んでから, quietMs: 静かな長さ, manual } */
  function due(mt, st) {
    var every = (SCENES.get(mt.scene) || { every: 45 }).every * 1000;
    if (st.manual) return 'manual';
    if (!st.newMs || st.sinceMs < 15000) return '';
    if (st.newMs >= every) return 'enough';
    if (st.newMs >= 12000 && CUE.test(st.newText || '')) return 'cue';
    if (st.newMs >= 10000 && st.quietMs >= 8000) return 'quiet';
    return '';
  }
  /** 俯瞰を呼ぶか: 10 分ごと・または 6 分たっても台帳が1つも動かない（空回りのうたがい） */
  function dueWide(mt) {
    if (mt.len - mt.lastWide >= 10 * MIN) return 'every';
    if (mt.len - Math.max(mt.lastOpAt, mt.lastWide) >= 6 * MIN) return 'stuck';
    return '';
  }

  // ---------------------------------------------------------------- 窓口へ渡す物（要る分だけ）
  function clock(ms) { var s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); }
  function pack(mt, mode) {
    var from = mode === 'near' ? Math.max(mt.len - WINDOW_MAX_MS, Math.min(mt.len - WINDOW_MS, mt.pastUntil || mt.len)) : mt.len - WINDOW_MAX_MS - 3 * MIN;
    var segs = [], chars = 0, cap = mode === 'near' ? WINDOW_CHARS : WINDOW_CHARS * 1.6;
    for (var i = mt.segs.length - 1; i >= 0; i--) { var s = mt.segs[i]; if (s.t1 < from || chars > cap) break; if (s.text) { segs.unshift({ t: clock(s.t0), x: s.text, n: mt.asked[s.n] ? 0 : 1 }); chars += s.text.length; } }
    var items = mt.items.filter(function (x) { return x.state !== 'dropped' && x.text; });
    items = items.filter(function (x) { return x.state === 'open'; }).slice(-30).concat(items.filter(function (x) { return x.state === 'decided'; }).slice(-15));
    return { scene: mt.scene, fine: mt.fine, mode: mode, at: clock(mt.len), left: mt.planMin ? Math.round(mt.planMin - mt.len / MIN) : null, past: mt.past,
      agenda: mt.agenda.map(function (g) { return { id: g.id, text: g.title, state: g.state === 'now' ? 'いま' : g.state === 'done' ? 'すんだ' : 'まだ' }; }),
      topics: mt.topics.slice(-12).map(function (t) { return { id: t.id, text: t.title, now: t.t1 ? 0 : 1 }; }),
      items: items.map(function (x) { return { id: x.id, kind: x.kind, topic: x.topic, text: x.text, who: x.who, due: x.due, cond: x.cond, state: x.state }; }),
      advices: mt.advices.filter(function (a) { return a.state !== 'gone'; }).slice(-18).map(function (a) { return { id: a.id, kind: a.kind, text: a.say, item: a.item, state: a.state }; }),
      fill: Object.keys(mt.fill), segs: segs };
  }

  // ---------------------------------------------------------------- まとめ
  function summary(mt) {
    var live = mt.items.filter(function (x) { return x.state !== 'dropped'; });
    var decided = live.filter(function (x) { return x.state === 'decided'; }), open = live.filter(function (x) { return x.state === 'open'; });
    var home = [], at = new Map();
    decided.concat(open).forEach(function (x) { if (!x.who || !x.text) return; if (!at.has(x.who)) { at.set(x.who, home.length); home.push({ who: x.who, list: [] }); } home[at.get(x.who)].list.push({ id: x.id, text: x.text, due: x.due }); });
    return { decided: decided, open: open, home: home, unused: mt.advices.filter(function (a) { return a.state === 'show' || a.state === 'later'; }) };
  }

  return { norm: norm, squash: squash, near: near, trimOverlap: trimOverlap, parseAgenda: parseAgenda, newMeeting: newMeeting, putSeg: putSeg, quoteOk: quoteOk, saidOk: saidOk, cleanSay: cleanSay, applyDiff: applyDiff, planCards: planCards, cards: cards, act: act, edit: edit, addItem: addItem, missing: missing, askFor: askFor, due: due, dueWide: dueWide, pack: pack, summary: summary, nowTopic: nowTopic, byId: byId, clock: clock, str: str, joined: joined };
});
