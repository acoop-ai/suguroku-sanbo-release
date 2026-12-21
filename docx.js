/* 最小の Word（.docx）を作る。段落と表だけ・圧縮なしの zip。外の部品は使わない。
   blocks: { h: 見出し } ／ { p: 段落 } ／ { li: 箇条書き } ／ { table: [[見出し…],[行…]], w: [幅…] } ／ { small: 小さい字 } */
(function (root, factory) { var api = factory(); if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SugDocx = api; })(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';
  var T = null;
  function crc(u) { if (!T) { T = new Uint32Array(256); for (var i = 0; i < 256; i++) { var c = i; for (var k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; T[i] = c >>> 0; } } var r = 0xffffffff; for (var j = 0; j < u.length; j++) r = (r >>> 8) ^ T[(r ^ u[j]) & 255]; return (r ^ 0xffffffff) >>> 0; }
  function zip(files) {
    var enc = new TextEncoder(), parts = [], dir = [], at = 0;
    files.forEach(function (f) {
      var name = enc.encode(f[0]), data = enc.encode(f[1]), c = crc(data), core = [20, 0, 0, 8, 0, 0, 0, 0, 0x21, 0x5b];
      function le(v, n) { var r = []; for (var i = 0; i < n; i++) r.push((v >>> (8 * i)) & 255); return r; }
      core = core.concat(le(c, 4), le(data.length, 4), le(data.length, 4), le(name.length, 2), [0, 0]);
      parts.push(Uint8Array.from([0x50, 0x4b, 3, 4].concat(core)), name, data);
      dir.push(Uint8Array.from([0x50, 0x4b, 1, 2, 20, 0].concat(core, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], le(at, 4)).slice(0, 46)), name); at += 30 + name.length + data.length;
      f.le = le;
    });
    var size = dir.reduce(function (s, u) { return s + u.length; }, 0), le = files[0].le;
    return new Blob(parts.concat(dir, [Uint8Array.from([0x50, 0x4b, 5, 6, 0, 0, 0, 0].concat(le(files.length, 2), le(files.length, 2), le(size, 4), le(at, 4), [0, 0]))]), { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }
  function x(s) { return String(s === null || s === undefined ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function run(t, b, size, color) { return '<w:r><w:rPr><w:rFonts w:ascii="Yu Gothic" w:hAnsi="Yu Gothic" w:eastAsia="游ゴシック"/>' + (b ? '<w:b/>' : '') + (color ? '<w:color w:val="' + color + '"/>' : '') + '<w:sz w:val="' + size + '"/></w:rPr>' + x(t).split(/\r?\n/).map(function (l) { return '<w:t xml:space="preserve">' + l + '</w:t>'; }).join('<w:br/>') + '</w:r>'; }
  function para(t, o) { o = o || {}; return '<w:p><w:pPr>' + (o.keep ? '<w:keepNext/>' : '') + '<w:spacing w:before="' + (o.before || 0) + '" w:after="' + (o.after === undefined ? 60 : o.after) + '"/>' + (o.ind ? '<w:ind w:left="' + o.ind + '" w:hanging="' + o.ind + '"/>' : '') + (o.right ? '<w:jc w:val="right"/>' : '') + '</w:pPr>' + run(t, o.b, o.size || 21, o.color) + '</w:p>'; }
  function table(rows, w) {
    var line = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(function (s) { return '<w:' + s + ' w:val="single" w:sz="4" w:color="B8C4D0"/>'; }).join('');
    return '<w:tbl><w:tblPr><w:tblW w:w="' + w.reduce(function (a, b) { return a + b; }, 0) + '" w:type="dxa"/><w:tblBorders>' + line + '</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>' + w.map(function (n) { return '<w:gridCol w:w="' + n + '"/>'; }).join('') + '</w:tblGrid>' +
      rows.map(function (r, i) { return '<w:tr><w:trPr><w:cantSplit/>' + (i ? '' : '<w:tblHeader/>') + '</w:trPr>' + r.map(function (c, k) { return '<w:tc><w:tcPr><w:tcW w:w="' + w[k] + '" w:type="dxa"/>' + (i ? '' : '<w:shd w:val="clear" w:color="auto" w:fill="EAF1F8"/>') + '</w:tcPr>' + para(c, { b: !i, size: 20, after: 20, before: 20 }) + '</w:tc>'; }).join('') + '</w:tr>'; }).join('') + '</w:tbl>' + para('', { after: 0, size: 12 });
  }
  function build(blocks) {
    var body = blocks.map(function (b) { return b.title ? para(b.title, { b: true, size: 32, after: 40 }) : b.h ? para(b.h, { b: true, size: 25, before: 240, after: 80, keep: true, color: '1F5E8C' }) : b.li ? para('・' + b.li, { ind: 220 }) : b.table ? table(b.table, b.w) : b.small ? para(b.small, { size: 16, right: true, before: 240, color: '5B6B81' }) : para(b.p || ''); }).join('');
    var W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    return zip([['[Content_Types].xml', head + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
      ['_rels/.rels', head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
      ['word/document.xml', head + '<w:document ' + W + '><w:body>' + body + '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="600" w:footer="600" w:gutter="0"/></w:sectPr></w:body></w:document>']]);
  }
  return { build: build, crc: crc };
});
