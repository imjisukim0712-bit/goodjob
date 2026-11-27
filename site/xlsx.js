/*
 * 의존성 없는 최소 XLSX 작성기.
 *   GJ_XLSX.build({ sheetName, columns: [{header, width, link?}], rows: [[...]] }) → Uint8Array
 * - link 열의 값은 { text, url } 으로 넣으면 클릭 가능한 하이퍼링크가 된다.
 * - 머리글 굵게·색상, 첫 행 고정, 자동 필터 포함.
 */
(function (root) {
  'use strict';

  // ── ZIP (무압축 store)
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    var c = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function utf8(s) {
    return new TextEncoder().encode(s);
  }

  function zip(files) {
    var chunks = [], central = [], offset = 0;
    function u16(v) { return [v & 0xff, (v >>> 8) & 0xff]; }
    function u32(v) { return [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]; }
    var now = new Date();
    var dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    var dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    files.forEach(function (f) {
      var name = utf8(f.name), data = utf8(f.data), crc = crc32(data);
      var common = [].concat(u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate), u32(crc), u32(data.length), u32(data.length),
        u16(name.length), u16(0));
      var local = new Uint8Array([].concat(u32(0x04034b50), common));
      chunks.push(local, name, data);
      central.push(new Uint8Array([].concat(u32(0x02014b50), u16(20), common, u16(0), u16(0), u16(0), u32(0), u32(offset))), name);
      offset += local.length + name.length + data.length;
    });
    var cdSize = central.reduce(function (a, c) { return a + c.length; }, 0);
    var end = new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length), u32(cdSize), u32(offset), u16(0)));
    var all = chunks.concat(central, [end]);
    var total = all.reduce(function (a, c) { return a + c.length; }, 0);
    var out = new Uint8Array(total), p = 0;
    all.forEach(function (c) { out.set(c, p); p += c.length; });
    return out;
  }

  // ── XLSX
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function colName(i) {
    var s = '';
    i += 1;
    while (i > 0) { var m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }

  var NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  var RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  var PNS = 'http://schemas.openxmlformats.org/package/2006/relationships';
  var HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

  function build(opts) {
    var cols = opts.columns, rows = opts.rows || [];
    var sheetName = esc((opts.sheetName || 'Sheet1').replace(/[\\\/?*\[\]:]/g, ' ').slice(0, 31));
    var lastCol = colName(cols.length - 1), lastRow = rows.length + 1;
    var links = [];

    var xml = [HEAD, '<worksheet xmlns="', NS, '" xmlns:r="', RNS, '">',
      '<dimension ref="A1:', lastCol, lastRow, '"/>',
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>',
      '<sheetFormatPr defaultRowHeight="16.5"/><cols>'];
    cols.forEach(function (c, i) {
      xml.push('<col min="', i + 1, '" max="', i + 1, '" width="', c.width || 14, '" customWidth="1"/>');
    });
    xml.push('</cols><sheetData><row r="1">');
    cols.forEach(function (c, i) {
      xml.push('<c r="', colName(i), '1" t="inlineStr" s="1"><is><t>', esc(c.header), '</t></is></c>');
    });
    xml.push('</row>');
    rows.forEach(function (row, ri) {
      var r = ri + 2;
      xml.push('<row r="', r, '">');
      row.forEach(function (v, ci) {
        var ref = colName(ci) + r;
        if (v && typeof v === 'object' && v.url) {
          links.push({ ref: ref, url: v.url });
          xml.push('<c r="', ref, '" t="inlineStr" s="2"><is><t>', esc(v.text || v.url), '</t></is></c>');
        } else if (typeof v === 'number' && isFinite(v)) {
          xml.push('<c r="', ref, '"><v>', v, '</v></c>');
        } else {
          xml.push('<c r="', ref, '" t="inlineStr"><is><t xml:space="preserve">', esc(v), '</t></is></c>');
        }
      });
      xml.push('</row>');
    });
    xml.push('</sheetData><autoFilter ref="A1:', lastCol, lastRow, '"/>');
    if (links.length) {
      xml.push('<hyperlinks>');
      links.forEach(function (l, i) { xml.push('<hyperlink ref="', l.ref, '" r:id="rId', i + 1, '"/>'); });
      xml.push('</hyperlinks>');
    }
    xml.push('<pageMargins left="0.5" right="0.5" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>');

    var sheetRels = [HEAD, '<Relationships xmlns="', PNS, '">'];
    links.forEach(function (l, i) {
      sheetRels.push('<Relationship Id="rId', i + 1, '" Type="', RNS, '/hyperlink" Target="', esc(l.url), '" TargetMode="External"/>');
    });
    sheetRels.push('</Relationships>');

    var font = '<sz val="11"/><name val="맑은 고딕"/><family val="2"/><charset val="129"/>';
    var styles = HEAD + '<styleSheet xmlns="' + NS + '">' +
      '<fonts count="3"><font>' + font + '</font><font><b/><color rgb="FFFFFFFF"/>' + font + '</font>' +
      '<font><u/><color rgb="FF0563C1"/>' + font + '</font></fonts>' +
      '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FF4C6EF5"/><bgColor indexed="64"/></patternFill></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
      '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

    var files = [
      { name: '[Content_Types].xml', data: HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        '</Types>' },
      { name: '_rels/.rels', data: HEAD + '<Relationships xmlns="' + PNS + '">' +
        '<Relationship Id="rId1" Type="' + RNS + '/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', data: HEAD + '<workbook xmlns="' + NS + '" xmlns:r="' + RNS + '"><sheets>' +
        '<sheet name="' + sheetName + '" sheetId="1" r:id="rId1"/></sheets>' +
        '<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">\'' + sheetName + '\'!$A$1:$' +
        lastCol + '$' + lastRow + '</definedName></definedNames></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', data: HEAD + '<Relationships xmlns="' + PNS + '">' +
        '<Relationship Id="rId1" Type="' + RNS + '/worksheet" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Type="' + RNS + '/styles" Target="styles.xml"/></Relationships>' },
      { name: 'xl/styles.xml', data: styles },
      { name: 'xl/worksheets/sheet1.xml', data: xml.join('') },
    ];
    if (links.length) files.push({ name: 'xl/worksheets/_rels/sheet1.xml.rels', data: sheetRels.join('') });
    return zip(files);
  }

  var api = { build: build };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GJ_XLSX = api;
})(this);
