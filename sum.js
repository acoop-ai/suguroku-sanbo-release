/* まとめの画面: 決まったこと・まだ決まっていないこと・次回までの宿題・使わなかった助言。直して、コピー・Word・録音で出す。くわしい議事録は作らない（議事録システムの仕事）。 */
var SugSum = (function () {
  'use strict';
  var U = SugUI, $ = U.$, h = U.h, L = SugLedger, S = SUG_SCENES, Y = null, hook = {}, AI = '生成物の作成にAIを利用しています。';

  /** x: { mt, owner, demo, eng }・rest＝残りの聞き取りの約束（あれば） */
  function show(x, rest) {
    Y = { x: x, mt: x.mt, wait: null }; var mt = x.mt; $('sumTitle').value = mt.title; $('delSure').hidden = true; $('sumTxBox').open = false;
    U.set($('sumMeta'), S.get(mt.scene).name + '　' + U.day(mt.startedAt) + '　' + U.mins(mt.len)); $('audioBtn').hidden = $('delBtn').hidden = !!x.demo; body();
    if (rest) { var me = Y; strip(); rest.then(function () { me.rest = false; if (Y === me) { end(); body(); } }); Y.rest = true; } else end();
  }
  function end() { if (!Y) return; if (Y.wait) { Y.wait.end(); Y.wait = null; } U.clear($('sumWait')); var v = Y.x.eng && Y.x.eng.view(), n = Y.mt.segs.filter(function (s) { return !s.ok; }).length, w = Y.x.left || (v ? v.waiting : 0); if (w) $('sumWait').appendChild(h('div', { class: 'notice' }, h('span', { text: '聞き取れていない分が ' + w + ' 個あります。' }), h('button', { type: 'button', class: 'btn sm', text: '続きを聞き取る', onclick: hook.more }))); else if (n) $('sumWait').appendChild(h('div', { class: 'notice' }, h('span', { text: n + ' か所は聞き取れませんでした（録音には残っています）。' }))); }
  /** 残りの聞き取りの様子（待たずに直し始めてよい） */
  function strip() {
    if (!Y || !Y.x.eng) return; var box = $('sumWait'), v = Y.x.eng.view(), t = v.pause === 'login' ? 'ログインの期限が切れました。' : v.pause === 'limit' ? v.err : v.waiting ? '残りを聞き取っています（あと ' + v.waiting + ' 個）' : '最後の見直しをしています';
    if (Y.strip === t && box.children.length) return; Y.strip = t; U.clear(box);
    box.appendChild(h('div', { class: 'notice info' }, v.pause ? null : h('span', { class: 'spin', 'aria-hidden': 'true' }), h('span', { text: t }), v.pause === 'login' ? h('button', { type: 'button', class: 'btn sm', text: 'ログインする', onclick: hook.login }) : h('button', { type: 'button', class: 'btn sm', text: '待たずに終える', onclick: function () { Y.x.eng.skipEnd(); } }), h('span', { class: 'hint', text: '待っている間も、下を直せます。' })));
  }
  function onRest(what) { if (!Y || !Y.rest) return; strip(); if (what === 'cards') { if ($('sumBody').contains(document.activeElement)) Y.late = true; else body(); } }

  var COLS = [['text', '内容'], ['who', 'だれが'], ['due', 'いつまで'], ['cond', '条件・数字']];
  function body() {
    var mt = Y.mt, s = L.summary(mt), box = $('sumBody'); U.clear(box);
    box.appendChild(sec('fix', '決まったこと', s.decided, true)); box.appendChild(sec('yet', 'まだ決まっていないこと', s.open, false));
    if (s.home.length) { var g = h('div', { class: 'home' }); s.home.forEach(function (p) { var u = h('ul'); p.list.forEach(function (i) { u.appendChild(h('li', null, i.text, i.due ? h('span', { text: '〜 ' + i.due }) : null)); }); g.appendChild(h('div', { class: 'card' }, h('b', { text: p.who }), u)); }); box.appendChild(h('div', { class: 'sec' }, h('h2', null, '次回までの宿題', h('span', { class: 'n', text: String(s.home.reduce(function (n, p) { return n + p.list.length; }, 0)) })), g)); }
    if (s.unused.length) { var r = h('div', { class: 'rows' }); s.unused.forEach(function (a) { r.appendChild(h('div', { class: 'rrow' }, SugLive.pill(a.kind), h('p', { text: a.say }), h('button', { type: 'button', class: 'mini', text: 'いらない', onclick: function () { L.act(mt, a.id, 'no'); keep(); body(); } }))); }); box.appendChild(h('div', { class: 'sec' }, h('h2', null, '聞けなかった問いかけ', h('span', { class: 'n', text: String(s.unused.length) })), h('div', { class: 'rest' }, r))); }
    if ($('sumTxBox').open) SugLive.pText($('sumTx'), mt); fit();
  }
  function sec(cls, name, list, dec) {
    var mt = Y.mt, tb = h('tbody'); list.forEach(function (it) { tb.appendChild(row(it, dec)); });
    var head = h('tr'); COLS.forEach(function (c) { head.appendChild(h('th', { scope: 'col', text: c[1] })); }); head.appendChild(h('th', { scope: 'col', text: dec ? '動かす' : '動かす' }));
    return h('div', { class: 'sec ' + cls }, h('h2', null, name, h('span', { class: 'n', text: String(list.length) }), h('button', { type: 'button', class: 'mini', text: '＋ 足す', onclick: function () { var it = L.addItem(mt, dec ? 'decided' : 'open'); keep(); body(); var e = document.querySelector('#sumBody tr[data-id="' + it.id + '"] textarea'); if (e) e.focus(); } })),
      list.length ? h('div', { class: 'tw fit' }, h('table', { class: 'tb led' }, h('colgroup', null, h('col', { class: 'c1' }), h('col', { class: 'c2' }), h('col', { class: 'c2' }), h('col', { class: 'c2' }), h('col', { class: 'c5' })), h('thead', null, head), tb)) : h('p', { class: 'foot', text: 'ありません' }));
  }
  function row(it, dec) {
    var mt = Y.mt, miss = dec ? [] : L.missing(mt, it), tr = h('tr', { 'data-id': it.id });
    COLS.forEach(function (c) { var f = c[0], t = h('textarea', { rows: '1', maxlength: f === 'text' ? '200' : '80', value: it[f], 'aria-label': c[1], placeholder: miss.indexOf(f) >= 0 ? 'まだ' : '', onchange: function () { L.edit(mt, it.id, f, t.value); keep(); t.parentNode.classList.toggle('lack', miss.indexOf(f) >= 0 && !t.value.trim()); if (f !== 'cond') Y.late = true; } }); t.addEventListener('blur', late); tr.appendChild(h(f === 'text' ? 'th' : 'td', { class: miss.indexOf(f) >= 0 ? 'lack' : '', scope: f === 'text' ? 'row' : null }, t)); });
    tr.appendChild(h('td', null, h('button', { type: 'button', class: 'mini', text: dec ? 'まだへ' : '決まった', onclick: function () { L.edit(mt, it.id, 'state', dec ? 'open' : 'decided'); keep(); body(); } }), h('button', { type: 'button', class: 'mini', text: '消す', 'aria-label': '「' + (it.text || '名前なし') + '」を消す', onclick: function () { var was = it.state; L.edit(mt, it.id, 'state', 'dropped'); keep(); body(); U.toast('1件を消しました', { label: '戻す', fn: function () { L.edit(mt, it.id, 'state', was); keep(); body(); } }); } })));
    return tr;
  }
  /** 直し終わって、ほかの欄へ移らなかったときだけ描き直す（打っている途中の欄を消さない） */
  function late() { setTimeout(function () { if (Y && Y.late && !$('sumBody').contains(document.activeElement)) { Y.late = false; body(); } }, 250); }
  function keep() { if (Y.x.demo) return; SugLive.saveNow(Y.x); }
  /** 幅が足りる所では、表の枠を送れる箱にしない（見出しの行が、ページを送っても上の帯の下に残る） */
  function fit() { [].forEach.call($('sumBody').querySelectorAll('.tw'), function (w) { w.classList.add('fit'); if (w.firstElementChild.offsetWidth > w.clientWidth + 1) w.classList.remove('fit'); }); SugLive.place(); }

  // ---------------------------------------------------------------- 出す
  function lack(it) { return L.missing(Y.mt, it).map(function (k) { return S.NEEDS[k]; }).join('・'); }
  function text() {
    var mt = Y.mt, s = L.summary(mt), o = [(mt.title || S.get(mt.scene).name) + ' のまとめ', U.day(mt.startedAt) + '　' + U.mins(mt.len)], one = function (i) { var d = [i.who && '担当: ' + i.who, i.due && 'いつまで: ' + i.due, i.cond && '条件: ' + i.cond].filter(Boolean).join('／'); return '・' + i.text + (d ? '（' + d + '）' : ''); };
    o.push('', '■ 決まったこと'); s.decided.forEach(function (i) { if (i.text) o.push(one(i)); }); if (!s.decided.length) o.push('・なし');
    o.push('', '■ まだ決まっていないこと'); s.open.forEach(function (i) { if (i.text) o.push(one(i) + (lack(i) ? ' → まだ: ' + lack(i) : '')); }); if (!s.open.length) o.push('・なし');
    if (s.home.length) { o.push('', '■ 次回までの宿題'); s.home.forEach(function (p) { o.push('［' + p.who + '］'); p.list.forEach(function (i) { o.push('・' + i.text + (i.due ? '（' + i.due + '）' : '')); }); }); }
    if (s.unused.length) { o.push('', '■ 聞けなかった問いかけ'); s.unused.forEach(function (a) { o.push('・' + a.say); }); }
    o.push('', AI); return o.join('\n');
  }
  function word() {
    var mt = Y.mt, s = L.summary(mt), W = [4200, 1700, 1700, 2038], b = [{ title: (mt.title || S.get(mt.scene).name) + ' のまとめ' }, { p: U.day(mt.startedAt) + '　' + U.mins(mt.len) }], tb = function (l) { return { table: [COLS.map(function (c) { return c[1]; })].concat(l.map(function (i) { return [i.text, i.who, i.due, i.cond]; })), w: W }; };
    b.push({ h: '決まったこと' }, s.decided.length ? tb(s.decided) : { p: 'なし' }, { h: 'まだ決まっていないこと' }, s.open.length ? tb(s.open) : { p: 'なし' });
    if (s.home.length) { b.push({ h: '次回までの宿題' }); s.home.forEach(function (p) { p.list.forEach(function (i) { b.push({ li: p.who + '：' + i.text + (i.due ? '（' + i.due + '）' : '') }); }); }); }
    if (s.unused.length) { b.push({ h: '聞けなかった問いかけ' }); s.unused.forEach(function (a) { b.push({ li: a.say }); }); }
    b.push({ small: AI }); return SugDocx.build(b);
  }
  function fname() { return ((Y.mt.title || S.get(Y.mt.scene).name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').trim().slice(0, 40) || '会議') + '_' + U.fileDay(Y.mt.startedAt); }
  async function audio() {
    var b = $('audioBtn'); b.disabled = true; U.set(b, '作っています…');
    try { var files = await SugAudio.toFiles(function (f) { return SugStore.each(Y.mt.mid, f); }); if (!files.length) U.toast('録音がありません'); files.forEach(function (x, i) { U.save(x.blob, fname() + (files.length > 1 ? '_' + (i + 1) : '') + '.' + x.ext); }); if (files.length) U.toast('録音を保存しました（' + U.mins(files.reduce(function (s, x) { return s + x.sec; }, 0) * 1000) + '）。議事録システムにそのまま読ませられます'); }
    catch (e) { U.toast('録音を作れませんでした。もう一度お試しください。'); } finally { b.disabled = false; U.set(b, '録音を保存'); }
  }
  function init(o) {
    hook = o;
    $('sumTitle').addEventListener('input', function () { if (Y) { Y.mt.title = L.str($('sumTitle').value, 60); clearTimeout(Y.tt); Y.tt = setTimeout(keep, 400); } });
    $('copyBtn').addEventListener('click', function () { navigator.clipboard.writeText(text()).then(function () { U.set($('copyBtn'), 'コピーしました ✓'); setTimeout(function () { U.set($('copyBtn'), 'コピー'); }, 2500); }, function () { U.toast('コピーできませんでした。ブラウザの許可を確かめてください。'); }); });
    $('wordBtn').addEventListener('click', function () { U.save(word(), fname() + '_まとめ.docx'); U.toast('Word で保存しました'); });
    $('audioBtn').addEventListener('click', audio);
    U.sure($('delBtn'), $('delSure'), $('delYes'), $('delNo'), function () { var id = Y.mt.mid; if (Y.x.eng) Y.x.eng.close(); Y = null; SugStore.del(id).then(function () { U.toast('この端末から消しました'); hook.gone(); }, function () { U.toast('消せませんでした。もう一度お試しください。'); }); });
    $('sumTxBox').addEventListener('toggle', function () { if (Y && $('sumTxBox').open) SugLive.pText($('sumTx'), Y.mt); });
    addEventListener('resize', function () { if (Y && !$('scr-sum').hidden) fit(); });
  }
  return { init: init, show: show, onRest: onRest, text: text, word: word, fit: fit, now: function () { return Y; } };
})();
