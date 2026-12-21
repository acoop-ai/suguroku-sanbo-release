/* 音: マイク → 声の切れ目で区切った塊（送る物）と、1本の録音（手元に残す物）を、1つの圧縮で作る。
   圧縮は1回だけ流し続け、塊はその「こま」（1024 標本＝約 21 ミリ秒）の切り出し。だから継ぎ目で1音も落ちない。
   塊の頭には前の終わりを重ねる（静かな所で切ったら 0.3 秒・長さの上限で切ったら 2 秒）。重なった字は ledger.js が消す。 */
(function (root, factory) { var api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SugAudio = api; })(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  var SR = 48000, UNIT = 1024, UNIT_MS = UNIT / SR * 1000, KBPS = 96000;
  var f = function (sec) { return Math.round(sec * SR / UNIT); };
  var CUT = { min: f(12), mid: f(20), max: f(30), pauseA: f(0.45), pauseB: f(0.25), lapPause: f(0.3), lapForce: f(2), voice: f(0.15) };

  /** 声の切れ目を探す。push(大きさ) を1こまごとに呼ぶ。切るときは { a, b, lap, forced, quiet } を返す（a〜b が新しい塊・lap は前に重ねるこま数） */
  function makeCutter(cfg) {
    var C = Object.assign({}, CUT, cfg || {}), a = 0, i = 0, floor = 0.003, run = 0, voiced = 0, lap = 0, loudN = 0, loudSum = 0, flat = 0, start = false;
    var c = {
      push: function (r) {
        i++;
        floor += r < floor ? (r - floor) * 0.2 : (r - floor) * 0.0008;      // その部屋のふだんの静けさ（下がるのは速く、上がるのはゆっくり）
        var th = Math.min(0.03, Math.max(0.0025, floor * 3)), loud = r > th;
        flat = r < 0.00005 ? flat + 1 : 0;
        if (loud) { run = 0; voiced++; start = true; loudN = Math.min(loudN + 1, f(20)); loudSum += (r - loudSum) / loudN; } else run++;
        var len = i - a;
        if ((len >= C.min && run >= C.pauseA) || (len >= C.mid && run >= C.pauseB)) return cut(i - Math.min(Math.floor(run / 2), f(0.4)), false);   // 沈黙の真ん中で切る。長い沈黙でも 0.4 秒より前へは戻さない（戻すと、休憩の間に空の塊を作り続ける）
        if (len >= C.max) return cut(i, true);
        return null;
      },
      /** 終わり: 残りを1つの塊にする */
      end: function () { return i > a ? cut(i, true) : null; },
      /** いまの様子。quietMs＝静かな長さ・flat＝音がまったく来ていない・small＝声は来ているが小さい・none＝音は来ているのに声が無い（始めて 40 秒・途中なら 3 分。遠すぎる・別のマイクになっている） */
      view: function () { return { quietMs: run * UNIT_MS, flat: flat * UNIT_MS > 10000, small: loudN >= f(6) && loudSum < 0.008, none: start ? run >= f(180) : i >= f(40), voice: start, units: i }; }
    };
    function cut(b, forced) { var x = { a: a, b: b, lap: Math.min(lap, a), forced: forced, quiet: voiced < C.voice }; a = b; lap = forced ? C.lapForce : C.lapPause; voiced = 0; return x; }
    return c;
  }

  // ---------------------------------------------------------------- 入れ物
  function join(list) { var n = 0, o = 0; list.forEach(function (u) { n += u.length; }); var r = new Uint8Array(n); list.forEach(function (u) { r.set(u, o); o += u.length; }); return r; }
  /** ADTS（AAC の塊）のこまの場所を数える。壊れていたら null */
  function adtsFrames(u) { var r = [], p = 0; while (p < u.length) { if (p + 7 > u.length || u[p] !== 0xff || (u[p + 1] & 0xf6) !== 0xf0) return null; var n = ((u[p + 3] & 3) << 11) | (u[p + 4] << 3) | (u[p + 5] >> 5), h = u[p + 1] & 1 ? 7 : 9; if (n <= h || p + n > u.length) return null; r.push([p + h, n - h]); p += n; } return r; }
  function wavHead(bytes, sr) { var d = new DataView(new ArrayBuffer(44)), s = function (o, t) { for (var i = 0; i < t.length; i++) d.setUint8(o + i, t.charCodeAt(i)); }; s(0, 'RIFF'); d.setUint32(4, 36 + bytes, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, sr, true); d.setUint32(28, sr * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); s(36, 'data'); d.setUint32(40, bytes, true); return new Uint8Array(d.buffer); }
  /** AAC のこまを、1本の .m4a の箱に入れる。sizes＝こまごとの大きさ・sr＝標本の速さ。返す値＝頭の箱（このあとに中身を順に並べる） */
  function m4aHead(sizes, total, sr) {
    function be(n, v) { var r = []; for (var i = n - 1; i >= 0; i--) r.push(Math.floor(v / Math.pow(256, i)) & 255); return r; }
    function box(t) { var kids = [].slice.call(arguments, 1).map(function (k) { return k instanceof Uint8Array ? k : Uint8Array.from(k); }), b = join(kids); return join([Uint8Array.from(be(4, b.length + 8).concat([].map.call(t, function (c) { return c.charCodeAt(0); }))), b]); }
    var Z4 = [0, 0, 0, 0], n = sizes.length, dur = n * UNIT, mat = [0, 1, 0, 0].concat(Z4, Z4, Z4, [0, 1, 0, 0], Z4, Z4, Z4, [64, 0, 0, 0]), rate = { 48000: 3, 44100: 4, 32000: 5, 24000: 6, 16000: 8 }[sr], chr = function (s) { return [].map.call(s, function (c) { return c.charCodeAt(0); }); };
    var asc = [(2 << 3) | (rate >> 1), ((rate & 1) << 7) | (1 << 3)], dcd = [0x40, 0x15, 0, 0x18, 0].concat(be(4, 128000), be(4, KBPS), [5, 2], asc), es = [0, 1, 0, 4, dcd.length].concat(dcd, [6, 1, 2]);
    var sz = new Uint8Array(12 + n * 4), v = new DataView(sz.buffer); v.setUint32(8, n); for (var i = 0; i < n; i++) v.setUint32(12 + i * 4, sizes[i]);
    function moov(off) {
      return box('moov', box('mvhd', Z4, Z4, Z4, be(4, sr), be(4, dur), [0, 1, 0, 0, 1, 0, 0, 0], Z4, Z4, mat, Z4, Z4, Z4, Z4, Z4, Z4, be(4, 2)),
        box('trak', box('tkhd', [0, 0, 0, 7], Z4, Z4, be(4, 1), Z4, be(4, dur), Z4, Z4, [0, 0, 0, 0, 1, 0, 0, 0], mat, Z4, Z4),
          box('mdia', box('mdhd', Z4, Z4, Z4, be(4, sr), be(4, dur), [0x55, 0xc4, 0, 0]), box('hdlr', Z4, Z4, chr('soun'), Z4, Z4, Z4, chr('sound'), [0]),
            box('minf', box('smhd', Z4, Z4), box('dinf', box('dref', Z4, be(4, 1), box('url ', [0, 0, 0, 1]))),
              box('stbl', box('stsd', Z4, be(4, 1), box('mp4a', [0, 0, 0, 0, 0, 0, 0, 1], Z4, Z4, [0, 1, 0, 16, 0, 0, 0, 0], be(2, sr), [0, 0], box('esds', Z4, [3, es.length], es))), box('stts', Z4, be(4, 1), be(4, n), be(4, UNIT)), box('stsc', Z4, be(4, 1), be(4, 1), be(4, n), be(4, 1)), box('stsz', sz), box('stco', Z4, be(4, 1), be(4, off)))))));
    }
    var ft = box('ftyp', chr('M4A '), Z4, chr('M4A mp42isom')), m = moov(0);
    return join([ft, moov(ft.length + m.length + 8), Uint8Array.from(be(4, total + 8).concat(chr('mdat')))]);
  }

  // ---------------------------------------------------------------- 圧縮（2通り・こまごとに out(こまの番号, 中身) を返す）
  function aacCoder(out, bad) {
    var k = 0, e = new AudioEncoder({ output: function (c) { var u = new Uint8Array(c.byteLength); c.copyTo(u); out(k++, u); }, error: function (x) { bad(x); } });
    e.configure({ codec: 'mp4a.40.2', sampleRate: SR, numberOfChannels: 1, bitrate: KBPS, aac: { format: 'adts' } });
    return { mime: 'audio/aac', feed: function (b, i) { var d = new AudioData({ format: 'f32-planar', sampleRate: SR, numberOfFrames: UNIT, numberOfChannels: 1, timestamp: Math.round(i * UNIT_MS * 1000), data: b }); e.encode(d); d.close(); }, flush: function () { return e.state === 'configured' ? e.flush() : Promise.resolve(); }, close: function () { if (e.state !== 'closed') e.close(); } };
  }
  /** 16kHz の WAV（AAC が使えない端末の控え）。1こまの標本の数は 341 か 342 */
  function wavCoder(out, from) {
    var k = from || 0, rest = [];
    return { mime: 'audio/wav', feed: function (b) { var n = Math.floor((k + 1) * UNIT / 3) - Math.floor(k * UNIT / 3), p = new DataView(new ArrayBuffer(n * 2)), all = rest.length ? Float32Array.from(rest.concat(Array.from(b))) : b; for (var i = 0; i < n; i++) { var v = (all[i * 3] + all[i * 3 + 1] + all[i * 3 + 2]) / 3; p.setInt16(i * 2, Math.max(-1, Math.min(1, v)) * 32767, true); } rest = Array.from(all.slice(n * 3)); out(k++, new Uint8Array(p.buffer)); }, flush: function () { return Promise.resolve(); }, close: function () {} };
  }
  async function canAac() { try { return typeof AudioEncoder === 'function' && (await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: SR, numberOfChannels: 1, bitrate: KBPS, aac: { format: 'adts' } })).supported === true; } catch (e) { return false; } }
  function supported() { return !!(typeof navigator !== 'undefined' && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && typeof AudioWorkletNode === 'function'); }

  /** マイクを開く（始める前の音の確かめ・録音の両方で使う）。onUnit(標本, 大きさ) */
  async function openMic(deviceId) {
    var st = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: deviceId ? { exact: deviceId } : undefined, channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
    var ac = new AudioContext({ sampleRate: SR, latencyHint: 'playback' });
    await ac.audioWorklet.addModule('worklet.js?v=' + (window.APP_VER || ''));
    var src = ac.createMediaStreamSource(st), tap = new AudioWorkletNode(ac, 'sugu-tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1 }), mute = ac.createGain();
    mute.gain.value = 0; src.connect(tap); tap.connect(mute); mute.connect(ac.destination);
    if (ac.state !== 'running') await ac.resume();
    var m = { onUnit: null, onLost: null, label: st.getAudioTracks()[0].label, close: function () { m.onLost = null; tap.port.onmessage = null; st.getTracks().forEach(function (t) { t.stop(); }); ac.close().catch(function () {}); } };
    tap.port.onmessage = function (e) { if (m.onUnit) m.onUnit(e.data.b, e.data.r); };
    st.getAudioTracks()[0].onended = function () { if (m.onLost) m.onLost(); };
    ac.onstatechange = function () { if (ac.state === 'suspended' || ac.state === 'interrupted') ac.resume().catch(function () {}); };
    return m;
  }

  /** 録音を始める。o: { mic, n: 次の番号, t: 続きの時刻（ミリ秒）, onChunk(塊), onLevel(様子), forceWav } → { stop(), swap(mic) } */
  async function record(o) {
    var cutter = makeCutter(), units = [], base = 0, cuts = [], n = o.n || 0, t0 = o.t || 0, i = 0, stopped = false, switched = 0;
    var aac = !o.forceWav && await canAac(), coder = aac ? aacCoder(got, fell) : wavCoder(got, 0);
    function fell() { if (stopped || coder.mime === 'audio/wav') return; switched = base + units.length; i = switched; coder = wavCoder(got, switched); if (o.onWarn) o.onWarn('wav'); }   // 圧縮が途中で止まったら、その先を WAV で続ける
    function got(k, u) { u.mime = coder.mime; units.push(u); while (cuts.length && cuts[0].b <= base + units.length) emit(cuts.shift()); }
    function emit(c) {
      var pre = units.slice(c.a - c.lap - base < 0 ? 0 : c.a - c.lap - base, c.a - base), own = units.slice(c.a - base, c.b - base), mime = own.length ? own[own.length - 1].mime : coder.mime;
      pre = pre.filter(function (u) { return u.mime === mime; });
      o.onChunk({ n: n++, t0: Math.round(t0 + c.a * UNIT_MS), t1: Math.round(t0 + c.b * UNIT_MS), sec: (pre.length + own.length) * UNIT_MS / 1000, lap: c.forcedLap, quiet: c.quiet, mime: mime, pre: join(pre), own: join(own) });
      var keep = Math.max(0, c.b - CUT.lapForce - base); units.splice(0, keep); base += keep;
    }
    var lastForced = false;
    function queue(c) { if (!c) return; c.forcedLap = lastForced; lastForced = c.forced; cuts.push(c); }
    function unit(b, r) { if (stopped) return; queue(cutter.push(r)); coder.feed(b, i++); while (cuts.length && cuts[0].b <= base + units.length) emit(cuts.shift()); var v = cutter.view(); v.r = r; v.ms = t0 + v.units * UNIT_MS; o.onLevel(v); }
    function use(mic) { o.mic = mic; mic.onUnit = unit; mic.onLost = function () { o.onLost(); }; }
    use(o.mic);
    return { mime: coder.mime,
      swap: function (mic) { var old = o.mic; use(mic); old.close(); },
      stop: async function () { if (stopped) return; stopped = true; o.mic.close(); queue(cutter.end()); try { await coder.flush(); } catch (e) { /* 圧縮の終わりに失敗しても、ここまでのこまで塊を作る */ } while (cuts.length) { var c = cuts.shift(); c.b = Math.min(c.b, base + units.length); if (c.b > c.a) emit(c); } coder.close(); },
      ms: function () { return t0 + cutter.view().units * UNIT_MS; } };
  }
  /** 送る形の1本（前の重ね＋新しい分）。WAV は頭を付ける */
  function toSend(s) { var b = join([s.pre, s.own]); return s.mime === 'audio/wav' ? join([wavHead(b.length, SR / 3), b]) : b; }
  /** 溜めた塊から、録音のファイルを作る。each(関数) は番号順に {mime, own} を1つずつ渡す。返す値＝[{ext, blob, sec}]（ふつうは .m4a 1本） */
  async function toFiles(each) {
    var files = [], cur = null;
    await each(function (s) {
      if (!cur || cur.mime !== s.mime) { cur = { mime: s.mime, parts: [], sizes: [], total: 0 }; files.push(cur); }
      if (s.mime === 'audio/aac') { var fr = adtsFrames(s.own); if (!fr) return; cur.parts.push(join(fr.map(function (x) { cur.sizes.push(x[1]); cur.total += x[1]; return s.own.subarray(x[0], x[0] + x[1]); }))); }
      else { cur.parts.push(s.own); cur.total += s.own.length; }
    });
    return files.filter(function (x) { return x.total; }).map(function (x) {
      return x.mime === 'audio/aac' ? { ext: 'm4a', blob: new Blob([m4aHead(x.sizes, x.total, SR)].concat(x.parts), { type: 'audio/mp4' }), sec: x.sizes.length * UNIT / SR } : { ext: 'wav', blob: new Blob([wavHead(x.total, SR / 3)].concat(x.parts), { type: 'audio/wav' }), sec: x.total / 2 / (SR / 3) };
    });
  }
  /** 大きさ（rms）を、見た目の棒の長さ（0〜1）にする */
  function bar(r) { return Math.max(0, Math.min(1, (20 * Math.log10(Math.max(r, 1e-6)) + 60) / 50)); }
  return { SR: SR, UNIT: UNIT, UNIT_MS: UNIT_MS, CUT: CUT, makeCutter: makeCutter, adtsFrames: adtsFrames, wavHead: wavHead, m4aHead: m4aHead, wavCoder: wavCoder, join: join, canAac: canAac, supported: supported, openMic: openMic, record: record, toSend: toSend, toFiles: toFiles, bar: bar };
});
