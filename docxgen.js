(function (root) {
  'use strict';

  var FONT = 'Times New Roman';
  var GREY = 'E6E6E6';
  var W = { page: 15438, bibLabel: 2300, bibValue: 8700, bibFig: 4438, cNo: 1000, cText: 7900, cMean: 6538 };

  function build(d, model) {
    var Document = d.Document, Paragraph = d.Paragraph, TextRun = d.TextRun, Table = d.Table, TableRow = d.TableRow,
      TableCell = d.TableCell, WidthType = d.WidthType, AlignmentType = d.AlignmentType, BorderStyle = d.BorderStyle,
      ShadingType = d.ShadingType, ImageRun = d.ImageRun, ExternalHyperlink = d.ExternalHyperlink, Footer = d.Footer,
      PageNumber = d.PageNumber, PageOrientation = d.PageOrientation, VerticalAlign = d.VerticalAlign;

    var NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
    var LINE = { style: BorderStyle.SINGLE, size: 6, color: '000000' };
    var THIN = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
    var noBorders = { top: NONE, bottom: NONE, left: NONE, right: NONE };
    var thin = { top: THIN, bottom: THIN, left: THIN, right: THIN };
    var line = { top: LINE, bottom: LINE, left: LINE, right: LINE };

    function run(text, o) {
      o = o || {};
      return new TextRun({ text: String(text == null ? '' : text), font: FONT, size: o.size || 22, bold: !!o.bold, italics: !!o.italics, color: o.color });
    }
    function para(children, o) {
      o = o || {};
      return new Paragraph({ children: children, alignment: o.align, spacing: { before: o.before || 0, after: o.after == null ? 40 : o.after, line: 252 }, pageBreakBefore: !!o.pageBreak, keepNext: !!o.keepNext });
    }
    function textParas(text, o) {
      var lines = String(text == null ? '' : text).split(/\n+/);
      if (!lines.length) lines = [''];
      return lines.map(function (l) { return para([run(l, o)], { align: o && o.align }); });
    }
    function cell(children, o) {
      o = o || {};
      var c = {
        children: children, width: { size: o.width, type: WidthType.DXA }, borders: o.borders || thin,
        margins: { top: 60, bottom: 60, left: 100, right: 100 }, verticalAlign: o.valign || VerticalAlign.TOP
      };
      if (o.fill) c.shading = { type: ShadingType.CLEAR, fill: o.fill, color: 'auto' };
      if (o.span) c.columnSpan = o.span;
      if (o.rowSpan) c.rowSpan = o.rowSpan;
      return new TableCell(c);
    }
    function link(url, text) {
      return new ExternalHyperlink({ link: url, children: [new TextRun({ text: text, font: FONT, size: 22, color: '0563C1', underline: {} })] });
    }
    function fitImage(img, maxW, maxH) {
      var w = img.w || 300, h = img.h || 200, s = Math.min(maxW / w, maxH / h, 1);
      return { width: Math.round(w * s), height: Math.round(h * s) };
    }
    function imageRun(img, maxW, maxH) {
      return new ImageRun({ data: img.data, type: img.type || 'png', transformation: fitImage(img, maxW, maxH) });
    }

    var o = model.options || {};
    var children = [];

    var left = [];
    if (model.logo) left.push(para([imageRun(model.logo, 220, 56)]));
    else left.push(para([run(model.orgName || '', { bold: true, size: 26 })]));
    var right = [
      para([run(model.date || '', { italics: true, size: 24 })], { align: AlignmentType.RIGHT, after: 0 }),
      para([run('Performed by: ' + (model.performedBy || ''), { size: 24 })], { align: AlignmentType.RIGHT })
    ];
    children.push(new Table({
      width: { size: W.page, type: WidthType.DXA }, columnWidths: [7719, 7719],
      borders: { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE },
      rows: [new TableRow({ children: [cell(left, { width: 7719, borders: noBorders }), cell(right, { width: 7719, borders: noBorders })] })]
    }));
    children.push(para([run(model.title || 'Claim Chart', { bold: true, size: 28 })], { align: AlignmentType.CENTER, before: 120, after: 160 }));

    var pubs = model.patents.map(function (p) { return p.pubNo || '(unnamed)'; });
    if (pubs.length > 1) {
      children.push(para([run('Patents covered (' + pubs.length + '):', { bold: true })], { after: 80 }));
      var perRow = 3, rows = [], i, j;
      var rowsNeeded = Math.ceil(pubs.length / perRow);
      for (i = 0; i < rowsNeeded; i++) {
        var cells = [];
        for (j = 0; j < perRow; j++) {
          var idx = i + j * rowsNeeded;
          cells.push(cell([para([run(pubs[idx] ? (idx + 1) + '.  ' + pubs[idx] : '')], { after: 0 })], { width: W.page / perRow | 0, borders: noBorders }));
        }
        rows.push(new TableRow({ children: cells }));
      }
      children.push(new Table({
        width: { size: W.page, type: WidthType.DXA }, columnWidths: [5146, 5146, 5146],
        borders: { top: NONE, bottom: NONE, left: NONE, right: NONE, insideHorizontal: NONE, insideVertical: NONE }, rows: rows
      }));
    }

    model.patents.forEach(function (p, pi) {
      var hasFig = !!p.figure;
      var url = p.pubNo ? 'https://patents.google.com/patent/' + encodeURIComponent(p.pubNo) : null;
      var bibRows = [];
      var fields = [['Assignee:', p.assignee], ['Title:', p.title], ['Filing Date:', p.filingDate], ['Publication Date:', p.pubDate],
        ['Inventor:', p.inventor], ['Earliest Priority:', p.priority], ['Maint. Status:', p.maint]];
      var bodyRows = fields.length + 1;

      var first = [
        cell([para([url ? link(url, p.pubNo) : run(p.pubNo || '')], { after: 0 })], { width: W.bibLabel, fill: GREY, borders: line }),
        cell([para([run(String(pi + 1))], { after: 0 })], { width: hasFig ? W.bibValue : W.bibValue + W.bibFig, fill: GREY, borders: line, span: hasFig ? undefined : 1 })
      ];
      if (hasFig) first.push(cell([para([imageRun(p.figure, 270, 230)], { after: 0, align: AlignmentType.CENTER })], { width: W.bibFig, borders: line, rowSpan: bodyRows + 1, valign: VerticalAlign.CENTER }));
      bibRows.push(new TableRow({ children: first, cantSplit: true }));

      fields.forEach(function (f) {
        bibRows.push(new TableRow({
          cantSplit: true, children: [
            cell([para([run(f[0], { bold: true })], { after: 0 })], { width: W.bibLabel, fill: GREY, borders: line }),
            cell(textParas(f[1] || ''), { width: hasFig ? W.bibValue : W.bibValue + W.bibFig, fill: GREY, borders: line })
          ]
        }));
      });
      var absChildren = [cell([para([run('Abstract:', { bold: true })], { after: 0 })], { width: W.bibLabel, fill: GREY, borders: line }),
        cell(textParas(p.abstract || '', { size: 21 }), { width: hasFig ? W.bibValue : W.bibValue + W.bibFig, fill: GREY, borders: line })];
      bibRows.push(new TableRow({ children: absChildren }));

      children.push(para([run('')], { pageBreak: pi > 0, after: 0 }));
      children.push(new Table({
        width: { size: W.page, type: WidthType.DXA }, columnWidths: hasFig ? [W.bibLabel, W.bibValue, W.bibFig] : [W.bibLabel, W.bibValue + W.bibFig],
        rows: bibRows
      }));

      children.push(para([run(p.claimsLabel || 'Claims:', { bold: true })], { before: 200, after: 80, keepNext: true }));

      var claimRows = [new TableRow({
        tableHeader: true, cantSplit: true, children: [
          cell([para([run('Claim', { bold: true })], { align: AlignmentType.CENTER, after: 0 })], { width: W.cNo, fill: GREY, borders: line }),
          cell([para([run('Claim language', { bold: true })], { after: 0 })], { width: W.cText, fill: GREY, borders: line }),
          cell([para([run('Detailed Description', { bold: true })], { after: 0 })], { width: W.cMean, fill: GREY, borders: line })
        ]
      })];

      if (!p.claims.length) {
        claimRows.push(new TableRow({ children: [
          cell([para([run('')], { after: 0 })], { width: W.cNo, borders: line }),
          cell([para([run('No claims were selected for this patent.', { italics: true })], { after: 0 })], { width: W.cText, borders: line }),
          cell([para([run('')], { after: 0 })], { width: W.cMean, borders: line })
        ] }));
      }

      p.claims.forEach(function (c) {
        c.lines.forEach(function (ln, li) {
          var rowCells = [];
          if (li === 0) {
            var tag = c.type === 'dependent' ? ('dep. on ' + (c.dependsOn || '')) : 'indep.';
            rowCells.push(cell([
              para([run(String(c.no), { bold: true })], { align: AlignmentType.CENTER, after: 20 }),
              para([run(tag, { italics: true, size: 16, color: '555555' })], { align: AlignmentType.CENTER, after: 0 })
            ], { width: W.cNo, borders: line, rowSpan: c.lines.length }));
          }
          rowCells.push(cell(textParas(ln.text), { width: W.cText, borders: line }));
          var mean = [];
          if (ln.text_desc) mean = mean.concat(textParas(ln.text_desc));
          if (!mean.length) mean.push(para([run('')], { after: 0 }));
          rowCells.push(cell(mean, { width: W.cMean, borders: line }));
          claimRows.push(new TableRow({ cantSplit: true, children: rowCells }));
        });
      });

      children.push(new Table({ width: { size: W.page, type: WidthType.DXA }, columnWidths: [W.cNo, W.cText, W.cMean], rows: claimRows }));

      if (p.elements && p.elements.length) {
        var EW = [1600, 6400, 3000, 4438];
        children.push(para([run('Reference Numerals:', { bold: true })], { before: 200, after: 80, keepNext: true }));
        var eRow = function (vals, head) {
          return new TableRow({ tableHeader: !!head, cantSplit: true, children: vals.map(function (v, k) {
            return cell([para([run(v, { bold: !!head })], { after: 0 })], { width: EW[k], fill: head ? GREY : undefined, borders: line });
          }) });
        };
        children.push(new Table({ width: { size: W.page, type: WidthType.DXA }, columnWidths: EW,
          rows: [eRow(['No.', 'Part', 'Figures', 'Paragraphs'], true)].concat(p.elements.map(function (e) { return eRow([e.num, e.name, e.figs, e.paras]); })) }));
      }
    });

    return new Document({
      creator: model.performedBy || 'Claim chart builder', title: model.title || 'Claim Chart',
      styles: { default: { document: { run: { font: FONT, size: 22 } } } },
      sections: [{
        properties: { page: { size: { width: 11906, height: 16838, orientation: PageOrientation.LANDSCAPE }, margin: { top: 700, right: 700, bottom: 800, left: 700, footer: 300 } } },
        footers: { default: new Footer({ children: [
          new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT], font: 'Arial', size: 18 })] }),
          new Paragraph({ alignment: AlignmentType.CENTER, children: [
            new TextRun({ text: 'Claim Chart Builder by Abhishek Prajapati, IP Professional  |  ', font: 'Arial', size: 16, color: '555555' }),
            new ExternalHyperlink({ link: 'https://www.linkedin.com/in/medtechabhishek', children: [new TextRun({ text: 'linkedin.com/in/medtechabhishek', font: 'Arial', size: 16, color: '0563C1', underline: {} })] })
          ] })
        ] }) },
        children: children
      }]
    });
  }

  async function fixPackage(JSZip, blob) {
    var zip = await JSZip.loadAsync(blob);
    var relsPath = 'word/_rels/document.xml.rels';
    var relsFile = zip.file(relsPath);
    if (relsFile) {
      var rels = await relsFile.async('string');
      if (!/fontTable\.xml/.test(rels)) {
        rels = rels.replace('</Relationships>', '<Relationship Id="rIdFontTbl" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable" Target="fontTable.xml"/></Relationships>');
        zip.file(relsPath, rels);
      }
    }
    var out = new JSZip();
    var names = Object.keys(zip.files).filter(function (n) { return !zip.files[n].dir; });
    names.sort(function (a, b) { return (a === '[Content_Types].xml' ? -1 : 0) - (b === '[Content_Types].xml' ? -1 : 0); });
    for (var i = 0; i < names.length; i++) out.file(names[i], await zip.file(names[i]).async('uint8array'), { createFolders: false });
    return out.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  var api = { build: build, fixPackage: fixPackage };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ChartDocx = api;
})(typeof window !== 'undefined' ? window : globalThis);
