/* Reads scanned PDFs in the browser with Tesseract. Slow, and it can misread letters, so the page tells the user to check. */
(function (root) {
  'use strict';
  function script(src) { return new Promise(function (ok, no) { if (root.Tesseract) return ok(); var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { no(new Error('The scan reader did not load.')); }; document.head.appendChild(s); }); }
  /* Patent pages usually have two columns. Finds the empty strip near the middle, ignoring printed line numbers. */
  function gutter(ctx, W, H) {
    var y0 = Math.round(H * 0.1), y1 = Math.round(H * 0.94), d = ctx.getImageData(0, y0, W, y1 - y0).data, rows = y1 - y0, ink = new Float32Array(W);
    for (var y = 0; y < rows; y += 2) for (var x = 0; x < W; x++) if (d[(y * W + x) * 4] < 140) ink[x]++;
    var body = Array.prototype.slice.call(ink, Math.round(W * 0.12), Math.round(W * 0.88)).sort(function (a, b) { return a - b; }), mid = body[body.length >> 1];
    if (!mid) return null;
    var best = null, from = -1, a = Math.round(W * 0.43), b = Math.round(W * 0.57);
    for (x = a; x <= b; x++) {
      if (x < b && ink[x] < mid * 0.4) { if (from < 0) from = x; }
      else { if (from >= 0 && (!best || x - from > best[1] - best[0])) best = [from, x]; from = -1; }
    }
    return best && best[1] - best[0] > W * 0.008 ? best : null;
  }

  /* the page header is cut in half by the column split, so drop what is left of it */
  function noHead(t) { return t.replace(/^\s*(?:(?:US|EP|WO)?[\s\d,.\/]*(?:\b[A-C]\d)?[ \t]*(?:\n|$))+/, ''); }

  async function read(file, onPage, cancelled) {
    if (location.protocol === 'file:') throw new Error('Reading scans needs the website version. It cannot run from a file opened on your computer.');
    await script('vendor/ocr/tesseract.min.js');
    var base = new URL('vendor/ocr/', document.baseURI).href;
    var w = await root.Tesseract.createWorker('eng', 1, { workerPath: base + 'worker.min.js', corePath: base, langPath: base, gzip: true, workerBlobURL: false });
    try {
      var pdf = await root.pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise, out = [];
      for (var i = 1; i <= pdf.numPages; i++) {
        if (cancelled && cancelled()) throw new Error('Reading the scan was stopped.');
        onPage(i, pdf.numPages);
        var page = await pdf.getPage(i), v1 = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: Math.min(4, 2000 / v1.width) });
        var cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
        var ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        var g = gutter(ctx, cv.width, cv.height), top = Math.round(cv.height * 0.02);
        if (g) {
          out.push(noHead((await w.recognize(cv, { rectangle: { left: 0, top: top, width: g[0] + 2, height: cv.height - top } })).data.text));
          out.push(noHead((await w.recognize(cv, { rectangle: { left: g[1] - 2, top: top, width: cv.width - g[1] + 2, height: cv.height - top } })).data.text));
        } else out.push((await w.recognize(cv)).data.text);
        cv.width = cv.height = 0;
      }
      return out.join('\n');
    } finally { await w.terminate(); }
  }
  root.OCR = { read: read };
})(window);
