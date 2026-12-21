/* 画面の小さい道具。データは必ず字として入れる（innerHTML は使わない） */
var SugUI = (function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); return e; }
  /** 部品を作る。p: text・class・on〜（関数）・ほかは属性。子は部品か字 */
  function h(tag, p) {
    var e = document.createElement(tag);
    Object.keys(p || {}).forEach(function (k) { var v = p[k]; if (v === null || v === undefined || v === false) return; if (k === 'text') e.textContent = v; else if (k === 'class') e.className = v; else if (k.slice(0, 2) === 'on' && typeof v === 'function') e.addEventListener(k.slice(2), v); else if (k === 'value') e.value = v; else e.setAttribute(k, v === true ? '' : v); });
    for (var i = 2; i < arguments.length; i++) { var c = arguments[i]; if (c === null || c === undefined || c === false) continue; e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }
    return e;
  }
  function set(e, t) { if (e.textContent !== t) e.textContent = t; }
  var tt = 0;
  function toast(text, act) { var t = clear($('toast')); t.appendChild(h('span', { text: text })); if (act) t.appendChild(h('button', { type: 'button', text: act.label, onclick: function () { t.hidden = true; act.fn(); } })); t.hidden = false; clearTimeout(tt); tt = setTimeout(function () { t.hidden = true; }, act ? 9000 : 4000); }
  function flash(el) { [].forEach.call(document.querySelectorAll('.flash'), function (x) { x.classList.remove('flash'); }); void el.offsetWidth; el.classList.add('flash'); setTimeout(function () { el.classList.remove('flash'); }, 10200); }
  function save(blob, name) { var a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000); }
  function p2(n) { return ('0' + n).slice(-2); }
  function day(ms) { var d = new Date(ms); return (d.getMonth() + 1) + '月' + d.getDate() + '日（' + '日月火水木金土'[d.getDay()] + '）' + d.getHours() + ':' + p2(d.getMinutes()); }
  function fileDay(ms) { var d = new Date(ms); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + '_' + p2(d.getHours()) + p2(d.getMinutes()); }
  function mins(ms) { var m = Math.round(ms / 60000); return m < 1 ? '1 分より短い' : m < 60 ? m + ' 分' : Math.floor(m / 60) + ' 時間' + (m % 60 ? ' ' + m % 60 + ' 分' : ''); }
  /** 「本当に？」を、押した所のすぐ下で聞く */
  function sure(btn, box, yes, no, fn) { btn.addEventListener('click', function () { box.hidden = !box.hidden; if (!box.hidden) yes.focus(); }); no.addEventListener('click', function () { box.hidden = true; btn.focus(); }); yes.addEventListener('click', function () { box.hidden = true; fn(); }); box.addEventListener('keydown', function (e) { if (e.key === 'Escape') { box.hidden = true; btn.focus(); e.stopPropagation(); } }); }
  /** 選ぶ帯（radio）。list=[[値,字]] */
  function seg(box, list, cur, fn) { clear(box); list.forEach(function (x) { box.appendChild(h('button', { type: 'button', role: 'radio', 'aria-checked': String(x[0] === cur), text: x[1], onclick: function () { [].forEach.call(box.children, function (b) { b.setAttribute('aria-checked', String(b === this)); }, this); fn(x[0]); } })); }); }
  /** 横に送る表（.fit でない枠）の見出しを、ページやガイドの本文を縦に送っても、見えている所の上に残す（枠の中だけの sticky では、ページを送ると隠れる） */
  var hw = 0;
  function heads() {
    if (hw) return; hw = requestAnimationFrame(function () {
      hw = 0; var dy = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--dy')) || 52;
      [].forEach.call(document.querySelectorAll('.tw'), function (w) {
        var r = w.getBoundingClientRect(), t = w.querySelector('thead'); if (!t || !r.height) return;
        var b = w.closest('.gbody'), top = b ? b.getBoundingClientRect().top : dy, s = w.classList.contains('fit') ? 0 : Math.round(Math.max(0, Math.min(top - r.top, w.clientHeight - t.offsetHeight - 40)));
        if (w._s !== s) { w._s = s; w.style.setProperty('--sh', s + 'px'); }
      });
    });
  }
  addEventListener('scroll', heads, { capture: true, passive: true }); addEventListener('resize', heads);
  return { $: $, clear: clear, heads: heads, h: h, set: set, toast: toast, flash: flash, save: save, day: day, fileDay: fileDay, mins: mins, sure: sure, seg: seg };
})();
