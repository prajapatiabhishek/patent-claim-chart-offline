(function () {
  'use strict';
  var P = window.PatentParser, CD = window.ChartDocx;
  var DESC_MAX = 190000;
  var BATCH_LINES = 24;
  function modeOf() { return $('o-mode').value; }
  function batchSize() { var m = modeOf(); return m === 'paste' ? 80 : m === 'api' ? BATCH_LINES : 100000; }
  function free() { return modeOf() === 'smart' || modeOf() === 'meaning'; }
  function strictness() { return Number($('o-min').value) / 100; }

  var S = { patents: [], defScope: 'independent', defCustom: '', logo: null, busy: false, ctl: null, sample: undefined, nextId: 1, showChart: false, queue: Promise.resolve() };
  var $ = function (id) { return document.getElementById(id); };

  function h(tag, props) {
    var el = document.createElement(tag);
    props = props || {};
    Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v == null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      if (Array.isArray(c)) c.forEach(function (x) { if (x) el.appendChild(x); });
      else el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
    return el;
  }
  function str(x) { return x == null ? '' : String(x).trim(); }
  function todayLong() { return new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }); }

  /* ---------- PDF reading ---------- */
  if (window.pdfjsLib) window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';

  async function pdfToText(file, onPage) {
    var buf = await file.arrayBuffer();
    var pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
    var out = [];
    for (var i = 1; i <= pdf.numPages; i++) {
      var page = await pdf.getPage(i);
      var tc = await page.getTextContent();
      var lastY = null, lastEnd = null, line = '', vb = page.view, mid = (vb[0] + vb[2]) / 2, wide = vb[2] - vb[0];
      for (var k = 0; k < tc.items.length; k++) {
        var it = tc.items[k];
        if (typeof it.str !== 'string') continue;
        var x = it.transform[4], y = it.transform[5];
        if (/^\s*\d{1,2}\s*$/.test(it.str) && Number(it.str) % 5 === 0 && Math.abs(x + (it.width || 0) / 2 - mid) < wide * 0.015) continue;
        if (lastY !== null && Math.abs(y - lastY) > 3) { out.push(line); line = ''; lastEnd = null; }
        if (lastEnd !== null && x - lastEnd > Math.max(0.5, 0.09 * (Math.abs(it.transform[3]) || it.height || 10)) && line && !/\s$/.test(line) && !/^\s/.test(it.str)) line += ' ';
        line += it.str;
        lastY = y; lastEnd = x + (it.width || 0);
        if (it.hasEOL) { out.push(line); line = ''; lastY = null; lastEnd = null; }
      }
      out.push(line); out.push('');
      if (onPage) onPage(i, pdf.numPages);
    }
    return out.join('\n');
  }

  function readImage(file, maxSide) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var s = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        var w = Math.max(1, Math.round(img.naturalWidth * s)), hh = Math.max(1, Math.round(img.naturalHeight * s));
        var cv = document.createElement('canvas'); cv.width = w; cv.height = hh;
        var ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, hh); ctx.drawImage(img, 0, 0, w, hh);
        cv.toBlob(function (b) {
          URL.revokeObjectURL(url);
          if (!b) return reject(new Error('Could not read the image'));
          b.arrayBuffer().then(function (ab) { resolve({ data: new Uint8Array(ab), type: 'png', w: w, h: hh, url: URL.createObjectURL(b) }); });
        }, 'image/png');
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Could not read the image')); };
      img.src = url;
    });
  }

  /* ---------- patents ---------- */
  function addFiles(files, target) {
    Array.prototype.forEach.call(files, function (f) {
      if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') return;
      var no = P.extractPubNo(f.name, '');
      var wait = target && target.status === 'need' ? target : S.patents.filter(function (x) { return x.status === 'need' && no && samePub(x.pubNo, no); })[0];
      if (wait) {
        wait.file = f; wait.name = f.name; wait.status = 'reading';
        S.queue = S.queue.then(function () { return parsePatent(wait); });
        return;
      }
      var p = newPatent(f, f.name, 'reading', no);
      S.patents.push(p);
      S.queue = S.queue.then(function () { return parsePatent(p); });
    });
    renderPatents();
  }

  function addPasted(text, target) {
    var msg = $('num-msg'); msg.textContent = ''; msg.className = 'msg';
    if (text.replace(/\s/g, '').length < 400) { msg.className = 'msg bad'; msg.textContent = 'That is too short to be a full patent. Copy the whole page with Ctrl+A, then Ctrl+C.'; return false; }
    var doc = P.parsePasted(text), p = target || S.patents.filter(function (x) { return x.status === 'need' && doc.pubNo && samePub(x.pubNo, doc.pubNo); })[0];
    if (!doc.claims.length) { msg.className = 'msg bad'; msg.textContent = 'No claims were found in that text. Copy the whole patent page, including the claims.'; return false; }
    if (!p) { p = newPatent(null, 'Pasted text', 'ready', doc.pubNo || ''); S.patents.push(p); }
    p.name = 'Pasted text'; useDoc(p, doc, text); p.status = 'ready';
    if (doc.meta) { Object.keys(doc.meta).forEach(function (k) { p.meta[k] = doc.meta[k]; }); p.metaDone = true; }
    renderPatents(); updateEstimate();
    return true;
  }

  function useDoc(p, doc, text) {
    p.claims = doc.claims; p.description = doc.description; p.descNorm = P.normSpace(doc.description); p.front = doc.front; p.paraCount = doc.paraCount; p.warnings = doc.warnings.slice();
    p.descFound = doc.descriptionFound;
    if (!p.pubNo) p.pubNo = P.extractPubNo(p.name, text);
    p.ix = null;
  }

  /* same publication, also when the kind code (B2, A1) is missing on one side */
  function samePub(a, b) {
    function base(x) { return P.normPub(x).replace(/[A-Z]\d?$/, ''); }
    var ka = P.normPub(a), kb = P.normPub(b);
    return ka === kb || (base(a) === base(b) && (ka === base(a) || kb === base(b)));
  }

  function addNumbers(text) {
    var msg = $('num-msg'), bad = []; msg.textContent = ''; msg.className = 'msg';
    text.split(/[;\n]+|,\s+|\s+(?=[A-Za-z]{2}\s?\d)/).map(function (t) { return P.normPub(t); }).filter(Boolean).forEach(function (n) {
      if (/^\d{7,11}([AB]\d?)?$/.test(n)) n = 'US' + n;
      if (!/^[A-Z]{2}\d{4,13}[A-Z]?\d?$/.test(n)) { bad.push(n); return; }
      if (S.patents.some(function (p) { return p.pubNo && samePub(p.pubNo, n); })) return;
      S.patents.push(newPatent(null, '', 'need', n));
    });
    if (bad.length) { msg.className = 'msg bad'; msg.textContent = 'Not a patent number: ' + bad.join(', ') + '. Use a form like US11123143B2.'; }
    renderPatents(); updateEstimate();
    return !bad.length;
  }

  function openPaste(p) { S.pasteFor = p && p.status === 'need' ? p : null; $('txt-box').hidden = false; $('txt-in').focus(); }

  function newPatent(f, name, status, no) {
    return { id: S.nextId++, file: f, name: name, status: status, page: 0, pages: 0, pubNo: no, claims: [], scope: 'inherit', custom: '',
        meta: { assignee: '', title: '', filingDate: '', pubDate: '', inventor: '', priority: '', maint: '', abstract: '' }, metaDone: false,
        figure: null, results: {}, errors: [], warnings: [], description: '', descNorm: '', front: '', paraCount: 0 };
  }

  async function readScan(p) {
    p.status = 'reading'; p.scan = true; p.stop = false; renderPatents();
    try {
      var text = await OCR.read(p.file, function (i, n) { p.page = i; p.pages = n; renderPatentStatus(p); }, function () { return p.stop || S.patents.indexOf(p) < 0; });
      var doc = P.parseDocument(text);
      useDoc(p, doc, text); p.status = 'ready';
      p.warnings.unshift('Read from a scan. Letters and numbers can be wrong, so compare every passage with the PDF.');
    } catch (e) { p.status = 'error'; p.error = (e && e.message) || String(e); }
    renderPatents(); updateEstimate();
  }

  async function parsePatent(p) {
    try {
      if (!window.pdfjsLib) throw new Error('The PDF reader did not load. Reload the page and try again.');
      var text = await pdfToText(p.file, function (i, n) { p.page = i; p.pages = n; renderPatentStatus(p); });
      if (text.replace(/\s/g, '').length < 400) { p.status = 'scan'; renderPatents(); updateEstimate(); return; }
      var doc = P.parseDocument(text);
      useDoc(p, doc, text);
      p.status = 'ready';
    } catch (e) {
      p.status = 'error'; p.error = e && e.message ? e.message : String(e);
    }
    renderPatents(); updateEstimate();
  }

  function effScope(p) { return p.scope === 'inherit' ? S.defScope : p.scope; }
  function effCustom(p) { return p.scope === 'inherit' ? S.defCustom : p.custom; }
  function selected(p) { return P.selectClaims(p.claims, effScope(p), effCustom(p)); }
  function lineCount(list) { return list.reduce(function (n, c) { return n + c.lines.length; }, 0); }

  function segment(container, current, options, onPick) {
    container.textContent = '';
    options.forEach(function (o) {
      container.appendChild(h('button', { type: 'button', 'aria-pressed': String(current === o[0]), text: o[1], onclick: function () { onPick(o[0]); } }));
    });
  }

  function movePatent(i, d) {
    var j = i + d;
    if (j < 0 || j >= S.patents.length) return;
    var t = S.patents[i]; S.patents[i] = S.patents[j]; S.patents[j] = t;
    renderPatents(); renderChart();
  }
  function removePatent(i) { S.patents.splice(i, 1); renderPatents(); renderChart(); updateEstimate(); }

  function toggleClaim(p, no) {
    var cur = selected(p).map(function (c) { return c.no; });
    var at = cur.indexOf(no);
    if (at >= 0) cur.splice(at, 1); else cur.push(no);
    cur.sort(function (a, b) { return a - b; });
    p.scope = 'custom'; p.custom = P.compactRanges(cur);
    renderPatents(); updateEstimate(); renderChart();
  }

  function renderPatentStatus(p) {
    var el = document.querySelector('[data-st="' + p.id + '"]');
    if (el && p.status === 'reading') el.textContent = 'Reading page ' + p.page + (p.pages ? ' of ' + p.pages : '') + '…';
  }

  function renderPatents() {
    var box = $('plist');
    box.textContent = '';
    $('pat-count').textContent = S.patents.length ? '(' + S.patents.length + ')' : '';
    S.patents.forEach(function (p, i) {
      var head = h('div', { class: 'pc-h' },
        h('span', { class: 'pc-n', text: String(i + 1) }),
        h('input', { type: 'text', value: p.pubNo, placeholder: 'Publication no.', 'aria-label': 'Publication number for ' + p.name, oninput: function (e) { p.pubNo = e.target.value.trim(); renderChart(); } }),
        h('span', { class: 'pc-f', text: p.name, title: p.name }),
        h('button', { class: 'btn sm', type: 'button', text: 'Up', 'aria-label': 'Move up', disabled: i === 0, onclick: function () { movePatent(i, -1); } }),
        h('button', { class: 'btn sm', type: 'button', text: 'Down', 'aria-label': 'Move down', disabled: i === S.patents.length - 1, onclick: function () { movePatent(i, 1); } }),
        h('button', { class: 'btn sm', type: 'button', text: 'Remove', onclick: function () { removePatent(i); } })
      );
      var card = h('div', { class: 'pc' }, head);
      if (p.status === 'need') {
        var pick = h('input', { type: 'file', accept: 'application/pdf,.pdf', hidden: true, onchange: function (e) { addFiles(e.target.files, p); } });
        card.appendChild(h('div', { class: 'st', text: 'Open the patent on Google Patents. Then either copy the whole page (Ctrl+A, Ctrl+C) and paste it here, or download its PDF and add it.' }));
        card.appendChild(h('div', { class: 'pc-row' },
          h('a', { class: 'btn sm', href: 'https://patents.google.com/patent/' + encodeURIComponent(p.pubNo) + '/en', target: '_blank', rel: 'noopener noreferrer', text: 'Open on Google Patents' }),
          h('button', { class: 'btn sm pri', type: 'button', text: 'Paste its text', onclick: function () { openPaste(p); } }),
          h('button', { class: 'btn sm', type: 'button', text: 'Add its PDF', onclick: function () { pick.click(); } }), pick));
      }
      else if (p.status === 'scan') {
        card.appendChild(h('div', { class: 'st', text: 'This PDF is a scan without selectable text. Reading it takes about 5 to 20 seconds a page, and mistakes are possible. Pasting the text from Google Patents is faster and more accurate.' }));
        card.appendChild(h('div', { class: 'pc-row' },
          p.pubNo ? h('a', { class: 'btn sm', href: 'https://patents.google.com/patent/' + encodeURIComponent(p.pubNo) + '/en', target: '_blank', rel: 'noopener noreferrer', text: 'Open on Google Patents' }) : null,
          h('button', { class: 'btn sm', type: 'button', text: 'Read the scan', onclick: function () { S.queue = S.queue.then(function () { return readScan(p); }); p.status = 'reading'; renderPatents(); } })));
      }
      else if (p.status === 'reading') card.appendChild(h('div', { class: 'st', 'data-st': p.id, text: 'Reading PDF…' }));
      else if (p.status === 'error') card.appendChild(h('div', { class: 'st bad', text: p.error }));
      else {
        var sel = selected(p), det = null;
        var ind = p.claims.filter(function (c) { return c.type === 'independent'; }).length;
        card.appendChild(h('div', { class: 'st', text: p.claims.length + ' claims found (' + ind + ' independent, ' + (p.claims.length - ind) + ' dependent). Description: ' + p.descNorm.length.toLocaleString() + ' characters, ' + p.paraCount + ' numbered paragraphs.' }));
        p.warnings.forEach(function (w) { card.appendChild(h('div', { class: 'st warn', text: w })); });
        if (p.claims.length) {
          var seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Claims to chart for ' + (p.pubNo || p.name) });
          segment(seg, p.scope, [['inherit', 'Use default'], ['independent', 'Independent'], ['dependent', 'Dependent'], ['all', 'All'], ['custom', 'Specific']], function (v) {
            if (v === 'custom' && p.scope !== 'custom') p.custom = P.compactRanges(selected(p).map(function (c) { return c.no; }));
            p.scope = v; renderPatents(); updateEstimate(); renderChart();
          });
          var row = h('div', { class: 'pc-row' }, h('span', { class: 'hint', text: 'Claims:' }), seg);
          if (p.scope === 'custom') row.appendChild(h('input', { type: 'text', value: p.custom, placeholder: '1, 5-9, 12', 'aria-label': 'Claim numbers', style: 'max-width:200px', onchange: function (e) { p.custom = e.target.value; renderPatents(); updateEstimate(); renderChart(); } }));
          det = h('details', { class: 'more', style: 'margin-top:8px', open: !!p.open, ontoggle: function (e) { p.open = e.target.open; } }, h('summary', { class: 'hint', text: 'Change claims or add a figure for this patent' }), row);
          card.appendChild(det);
          var chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Pick individual claims' });
          var on = {}; sel.forEach(function (c) { on[c.no] = true; });
          p.claims.forEach(function (c) {
            chips.appendChild(h('button', { type: 'button', class: 'chip', 'aria-pressed': String(!!on[c.no]), title: c.text.slice(0, 140), onclick: function () { toggleClaim(p, c.no); } },
              String(c.no), h('small', { text: c.type === 'independent' ? 'ind' : 'dep' })));
          });
          det.appendChild(chips);
          card.appendChild(h('div', { class: 'st', text: sel.length + ' of ' + p.claims.length + ' claims selected, ' + lineCount(sel) + ' claim lines.' }));
        }
        var figRow = h('div', { class: 'pc-row' });
        var fin = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: function (e) {
          var f = e.target.files[0]; if (!f) return;
          readImage(f, 900).then(function (img) { p.figure = img; renderPatents(); renderChart(); }).catch(function (err) { p.warnings.push(err.message); renderPatents(); });
        } });
        figRow.appendChild(h('button', { class: 'btn sm', type: 'button', text: p.figure ? 'Change figure image' : 'Add figure image (optional)', onclick: function () { fin.click(); } }));
        figRow.appendChild(fin);
        if (p.figure) {
          figRow.appendChild(h('img', { src: p.figure.url, alt: 'Figure for ' + (p.pubNo || p.name), style: 'height:34px;border:1px solid var(--line);border-radius:3px;background:#fff' }));
          figRow.appendChild(h('button', { class: 'btn sm', type: 'button', text: 'Remove', onclick: function () { p.figure = null; renderPatents(); renderChart(); } }));
        }
        (det || card).appendChild(figRow);
      }
      box.appendChild(card);
    });
  }

  /* ---------- estimate ---------- */
  function totalBatches() {
    var n = 0;
    S.patents.forEach(function (p) {
      if (p.status !== 'ready') return;
      var todo = selected(p).filter(function (c) { return !hasAll(p, c); });
      if (todo.length) { n += P.makeBatches(todo, batchSize()).length; if ($('o-meta').checked && !p.metaDone) n += 1; }
    });
    return n;
  }
  function hasAll(p, c) {
    var r = p.results[c.no];
    if (!r) return false;
    for (var i = 0; i < c.lines.length; i++) if (!r[i]) return false;
    return true;
  }
  function updateEstimate() {
    var n = totalBatches();
var md = modeOf();
    $('est').textContent = !n ? '' : md === 'smart' ? 'Free. Runs on your computer.' : md === 'meaning' ? 'Free. Runs on your computer. Downloads about 35 MB the first time.' : md === 'paste' ? n + ' copy and paste step' + (n > 1 ? 's' : '') + '.' : 'About ' + n + ' call' + (n > 1 ? 's' : '') + ' to your AI service.';
    $('btn-build').disabled = S.busy || !S.patents.some(function (p) { return p.status === 'ready'; });
    var any = S.patents.some(function (p) { return Object.keys(p.results).length; });
    $('btn-redo').hidden = !any || S.busy;
  }

  /* ---------- finding passages ---------- */
  function say(text, cls) { var m = $('msg'); m.textContent = text || ''; m.className = 'msg' + (cls ? ' ' + cls : ''); }
  function setProg(done, total) { $('prog').hidden = !total; $('prog-i').style.width = total ? Math.round(done / total * 100) + '%' : '0'; }

  function descText(r) {
    if (!r) return '';
    if (r.edited != null) return r.edited;
    var cites = $('o-cites').checked;
    return (r.items || []).map(function (it) { return (cites && it.label ? it.label + ' ' : '') + it.text; }).join('\n\n');
  }

  function tick() { return new Promise(function (r) { setTimeout(r, 0); }); }
  function stopCheck() { if (S.ctl && S.ctl.signal.aborted) { var e = new Error('stopped'); e.code = 'cancelled'; throw e; } }

  function getPaste(promptText, label) {
    return new Promise(function (resolve, reject) {
      var card = $('paste-card'), pr = $('paste-prompt'), rp = $('paste-reply'), pm = $('paste-msg');
      card.hidden = false; $('paste-step').textContent = label; pr.value = promptText; rp.value = ''; pm.textContent = ''; pm.className = 'msg';
      var done = false;
      function fin(fn, v) { if (done) return; done = true; card.hidden = true; $('paste-copy').onclick = $('paste-apply').onclick = $('paste-skip').onclick = null; S.ctl.signal.removeEventListener('abort', onAbort); fn(v); }
      function onAbort() { var e = new Error('stopped'); e.code = 'cancelled'; fin(reject, e); }
      S.ctl.signal.addEventListener('abort', onAbort);
      $('paste-copy').onclick = function () {
        function ok() { pm.className = 'msg'; pm.textContent = 'Prompt copied. Paste it into your chatbot.'; }
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(promptText).then(ok, function () { pr.select(); document.execCommand('copy'); ok(); });
        else { pr.select(); document.execCommand('copy'); ok(); }
      };
      $('paste-apply').onclick = function () {
        try { var d = P.extractJson(rp.value); if (!d || !d.claims) throw new Error('x'); fin(resolve, d); }
        catch (e) { pm.className = 'msg bad'; pm.textContent = 'That reply is not the expected JSON. Ask the chatbot to reply with the JSON only, then paste it again.'; }
      };
      $('paste-skip').onclick = function () { fin(resolve, null); };
    });
  }

  function apiCfg() { return { provider: $('api-prov').value === 'gemini' ? 'gemini' : 'openai', model: $('api-model').value.trim(), base: $('api-base').value.trim(), key: $('api-key').value.trim() }; }

  async function runBatch(p, batch, depth) {
    var md = modeOf(), top = Number($('o-top').value) || 3, min = strictness();
    var ix = p.ix || (p.ix = Matcher.index(p.descNorm));
    if (md === 'smart' || md === 'meaning') {
      if (md === 'meaning') {
        try { await Meaning.prepare(ix, batch.reduce(function (n, c) { return n.concat(c.lines); }, []), function (t) { say((p.pubNo || p.name) + ': ' + t); }); }
        catch (e) { stopCheck(); e.meaning = true; throw e; }
        stopCheck();
      }
      batch.forEach(function (c) {
        var arr = p.results[c.no] = p.results[c.no] || [];
        for (var i = 0; i < c.lines.length; i++) if (!arr[i] || arr[i].edited == null) arr[i] = Matcher.matchLine(ix, c.lines[i], { top: top, min: min, sim: md === 'meaning' ? ix.sim : null });
      });
      stopCheck(); await tick(); return;
    }
    var ctx = P.chainContext(p.claims, batch), text = LLM.prompt(p, batch, ctx);
    if (md === 'paste') {
      var nums = P.compactRanges(batch.map(function (c) { return c.no; }));
      for (;;) {
        var d = await getPaste(text, (p.pubNo || p.name) + ', claims ' + nums);
        if (d === null) { LLM.apply(p, batch, { claims: [] }, true); return; }
        LLM.apply(p, batch, d, true); return;
      }
    }
    try {
      var data = await LLM.call(apiCfg(), text, S.ctl.signal);
      LLM.apply(p, batch, data, false);
    } catch (e) {
      if (S.ctl.signal.aborted) { var ce = new Error('stopped'); ce.code = 'cancelled'; throw ce; }
      if (e && (e.status === 401 || e.status === 403 || e.status === 429 || /Failed to fetch|NetworkError/.test(e.message || ''))) { e.fatal = true; throw e; }
      if (batch.length > 1) {
        var mid = Math.ceil(batch.length / 2);
        await runBatch(p, batch.slice(0, mid), (depth || 0) + 1); await runBatch(p, batch.slice(mid), (depth || 0) + 1); return;
      }
      p.errors.push('Claim ' + batch[0].no + ': the AI service did not give a usable answer (' + ((e && e.message) || 'error') + '). Press Build to retry.');
      return;
    }
    var missing = batch.filter(function (c) { return !hasAll(p, c); });
    if (missing.length && (depth || 0) < 2) for (var q = 0; q < missing.length; q++) await runBatch(p, [missing[q]], (depth || 0) + 2);
  }

  async function fillMeta(p) {
    var v = Matcher.meta(p.front), m = p.meta, fn = P.normSpace(p.front);
    m.assignee = P.verifyField(fn, v.assignee); m.title = P.verifyField(fn, v.title);
    m.filingDate = P.verifyField(fn, v.filing_date); m.pubDate = P.verifyField(fn, v.publication_date);
    m.inventor = P.verifyField(fn, v.inventor); m.priority = P.verifyField(fn, v.earliest_priority);
    m.abstract = P.verifyField(fn, v.abstract);
    p.metaDone = true;
  }

  function filled() {
    var n = 0, ok = 0;
    S.patents.forEach(function (p) { if (p.status === 'ready') selected(p).forEach(function (c) { c.lines.forEach(function (l, i) { n++; if (descText((p.results[c.no] || [])[i])) ok++; }); }); });
    return ok === n ? 'Every claim line has a passage. Check them, then download the Word file.'
      : ok + ' of ' + n + ' claim lines have a passage. The empty ones stay empty in the Word file, so add a suggestion or choose "Broad" in Matching settings.';
  }

  async function build() {
    if (S.busy) return;
    if (!S.patents.some(function (p) { return p.status === 'ready' && selected(p).length; })) { say('Add a patent PDF first, with at least one claim selected.', 'warn'); return; }
    S.showChart = true; renderChart();
    S.busy = true; S.ctl = new AbortController();
    $('btn-build').hidden = true; $('btn-stop').hidden = false; $('btn-redo').hidden = true;
    var total = totalBatches(), done = 0;
    setProg(0, total); say('Starting…');
    try {
      for (var i = 0; i < S.patents.length; i++) {
        var p = S.patents[i];
        if (p.status !== 'ready') continue;
        var todo = selected(p).filter(function (c) { return !hasAll(p, c); });
        if (!todo.length && (p.metaDone || !$('o-meta').checked)) continue;
        p.errors = [];
        if ($('o-meta').checked && !p.metaDone) {
          say('Patent ' + (i + 1) + ' of ' + S.patents.length + ': reading bibliographic details…');
          await fillMeta(p); done++; setProg(done, total); renderChart();
        }
        var batches = P.makeBatches(todo, batchSize());
        for (var b = 0; b < batches.length; b++) {
          var nums = batches[b].map(function (c) { return c.no; });
          say('Patent ' + (i + 1) + ' of ' + S.patents.length + ' (' + (p.pubNo || p.name) + '): claims ' + P.compactRanges(nums) + '…');
          await runBatch(p, batches[b], 0);
          done++; setProg(done, total); renderChart();
        }
      }
      var errs = S.patents.reduce(function (n, p) { return n + p.errors.length; }, 0);
      say(errs ? 'Finished with ' + errs + ' problem' + (errs > 1 ? 's' : '') + ' (shown in the chart). Press Build again to retry the missing lines.' : 'Chart ready. ' + filled(), errs ? 'warn' : '');
    } catch (e) {
      var c = e && e.code;
      if (c === 'cancelled') say('Stopped. Lines already built are kept. Press Build to continue where you left off.');
      else if (e && e.meaning) say(e.message + ' You can use "Free smart matching" instead.', 'bad');
      else if (e && e.fatal) say('The AI service refused or could not be reached (' + e.message + '). Check the key, the address and your internet, then press Build to continue.', 'bad');
      else say('Stopped by an error' + (e && e.message ? ': ' + e.message : '') + '. Lines already built are kept.', 'bad');
    } finally {
      S.busy = false; S.ctl = null;
      $('btn-build').hidden = false; $('btn-stop').hidden = true;
      setTimeout(function () { setProg(0, 0); }, 900);
      updateEstimate(); renderChart();
    }
  }

  /* ---------- chart preview ---------- */
  function edit(el, get, set) {
    el.contentEditable = 'true'; el.spellcheck = false;
    el.addEventListener('input', function () { set(el.textContent); });
    return el;
  }

  function level(n) { return n >= 65 ? 'strong' : n >= 40 ? 'good' : 'weak'; }

  /* same text as before, with the matching words marked (screen only) */
  function paint(el, p, line, text) {
    el.textContent = '';
    if (!text || !p.ix || !$('o-mark').checked) { el.textContent = text; return el; }
    var at = 0;
    Matcher.marks(p.ix, line, text).forEach(function (m) {
      el.appendChild(document.createTextNode(text.slice(at, m.at)));
      el.appendChild(h('mark', { class: m.kind, text: text.slice(m.at, m.end) }));
      at = m.end;
    });
    el.appendChild(document.createTextNode(text.slice(at)));
    return el;
  }

  function support(p, r, line, text) {
    if (!text.trim()) return null;
    var list = Matcher.support(p.ix, line, text, r.meaning && p.ix.simText); if (list.length < 2) return null;
    var ok = list.filter(function (s) { return s.state === 'yes'; }).length;
    return h('details', { class: 'sup', open: r.supOpen !== false && ok < list.length, ontoggle: function (e) { r.supOpen = e.target.open; } },
      h('summary', { text: 'Support check: ' + ok + ' of ' + list.length + ' parts covered' }),
      list.map(function (s) {
        return h('div', { class: 'sp ' + s.state }, h('b', { text: s.state === 'yes' ? 'Yes' : s.state === 'part' ? 'Partly' : 'No' }),
          h('span', null, s.text, h('small', { text: (s.state !== 'no' && s.label ? ' ' + s.label : '') + (s.byMeaning && s.state !== 'no' ? ' by meaning' : '') + (s.state !== 'yes' && s.lack.length ? ' missing: ' + s.lack.join(', ') : '') })));
      }));
  }

  function suggestions(p, r, line) {
    var box = h('details', { class: 'sug', open: !!r.open || !r.items.length && r.edited == null, ontoggle: function (e) { r.open = e.target.open; } },
      h('summary', { text: 'More suggestions (' + r.more.length + ')' }));
    r.more.forEach(function (it, k) {
      box.appendChild(h('div', { class: 'sg' }, paint(h('div'), p, line, (it.label ? it.label + ' ' : '') + it.text),
        h('button', { class: 'btn sm', type: 'button', text: 'Add', onclick: function () {
          r.more.splice(k, 1);
          if (r.edited != null) r.edited = (r.edited ? r.edited + '\n\n' : '') + ($('o-cites').checked && it.label ? it.label + ' ' : '') + it.text;
          else r.items.push(it);
          r.open = true; renderChart();
        } })));
    });
    return box;
  }

  function numerals(p) {
    var t = h('table', { class: 'ct' }, h('tr', null, h('th', { text: 'No.' }), h('th', { text: 'Part' }), h('th', { text: 'Figures' }), h('th', { text: 'Paragraphs' })));
    p.ix.elements.forEach(function (e) {
      t.appendChild(h('tr', null, h('td', { text: e.num }), h('td', { text: e.name }), h('td', { text: figText(e) }), h('td', { text: e.paras.join(', ') })));
    });
    return h('details', { class: 'nums', open: !!p.numsOpen, ontoggle: function (e) { p.numsOpen = e.target.open; } }, h('summary', { text: 'Reference numerals in this patent (' + p.ix.elements.length + ')' }), t);
  }
  function figText(e) { return e.figs.length ? 'FIG. ' + e.figs.join(', ') : ''; }

  function renderChart() {
    var box = $('chart');
    var ready = S.patents.filter(function (p) { return p.status === 'ready'; });
    $('chart-head').hidden = !(S.showChart && ready.length);
    $('legend').hidden = $('chart-head').hidden || !$('o-mark').checked; $('after').hidden = $('chart-head').hidden || S.busy;
    box.textContent = '';
    if (!(S.showChart && ready.length)) return;

    var paper = h('div', { class: 'paper' });
    var logoEl = S.logo ? h('img', { src: S.logo.url, alt: 'Logo', style: 'height:40px' }) : h('b', { text: $('in-org').value });
    paper.appendChild(h('div', { class: 'pv-h' }, logoEl, h('div', { style: 'text-align:right' }, h('em', { text: $('in-date').value }), h('br'), 'Performed by: ' + $('in-by').value)));
    paper.appendChild(h('div', { class: 'pv-t', text: $('in-title').value || 'Claim Chart' }));

    ready.forEach(function (p, idx) {
      var m = p.meta, sel = selected(p);
      var fields = [['Assignee:', 'assignee'], ['Title:', 'title'], ['Filing Date:', 'filingDate'], ['Publication Date:', 'pubDate'], ['Inventor:', 'inventor'], ['Earliest Priority:', 'priority'], ['Maint. Status:', 'maint'], ['Abstract:', 'abstract']];
      var bib = h('table', { class: 'bib' });
      var first = h('tr', null,
        h('td', null, p.pubNo ? h('a', { href: 'https://patents.google.com/patent/' + encodeURIComponent(p.pubNo), target: '_blank', rel: 'noopener', text: p.pubNo, style: 'color:#0563c1' }) : ''),
        h('td', { text: String(idx + 1) }));
      if (p.figure) first.appendChild(h('td', { class: 'fig', rowspan: String(fields.length + 1) }, h('img', { src: p.figure.url, alt: 'Figure' })));
      bib.appendChild(first);
      fields.forEach(function (f) {
        var span = h('div', { class: 'ed', 'data-ph': '' });
        span.textContent = m[f[1]];
        edit(span, null, function (v) { m[f[1]] = v; });
        bib.appendChild(h('tr', null, h('td', { class: 'l', text: f[0] }), h('td', null, span)));
      });
      paper.appendChild(bib);
      paper.appendChild(h('div', { class: 'cl-l', text: P.scopeLabel(sel) }));

      var ct = h('table', { class: 'ct' }, h('tr', null, h('th', { text: 'Claim' }), h('th', { text: 'Claim language' }), h('th', { text: 'Detailed Description' })));
      if (!sel.length) ct.appendChild(h('tr', null, h('td'), h('td', { text: 'No claims selected for this patent.' }), h('td')));
      sel.forEach(function (c) {
        c.lines.forEach(function (ln, li) {
          var r = (p.results[c.no] = p.results[c.no] || [])[li];
          var tr = h('tr');
          if (li === 0) tr.appendChild(h('td', { class: 'no', rowspan: String(c.lines.length) }, String(c.no), h('em', { text: c.type === 'dependent' ? 'dep. on ' + c.dependsOn : 'indep.' })));
          var tx = h('td', { class: 'tx', text: ln }), parts = p.ix ? Matcher.elementsIn(p.ix, ln) : [];
          if (parts.length) tx.appendChild(h('div', { class: 'parts' }, parts.map(function (e) {
            return h('span', { title: e.paras.length ? 'Described in ' + e.paras.join(', ') : '', text: e.name + ' ' + e.num + (e.figs.length ? ', FIG. ' + e.figs.join(', ') : '') });
          })));
          tr.appendChild(tx);
          var mn = h('td', { class: 'mn' });
          function ensure() { if (!p.results[c.no][li]) p.results[c.no][li] = { items: [], dropped: 0, edited: null }; return p.results[c.no][li]; }
          var mean = h('div', { class: 'ed', 'data-ph': S.busy ? 'Waiting…' : 'Description text' });
          paint(mean, p, ln, descText(r));
          mean.style.whiteSpace = 'pre-wrap';
          edit(mean, null, function (v) { ensure().edited = v; });
          mn.appendChild(mean);
          if (r && r.edited == null && !S.busy) {
            if (!r.items.length) mn.appendChild(h('div', { class: 'note', text: r.more && r.more.length ? 'No strong match. See the suggestions below.' : 'No match in the description.' }));
            else if (r.free && Matcher.splitParts(ln).length < 2) mn.appendChild(h('div', { class: 'note', text: 'Match: ' + r.items.map(function (it) { return level(it.cov) + ' (' + it.cov + '%)'; }).join(', ') }));
            if (r.missing && r.missing.length) mn.appendChild(h('div', { class: 'note bad', text: 'Not found in the description: ' + r.missing.join(', ') }));
            if (r.dropped) mn.appendChild(h('div', { class: 'note', text: r.dropped + ' passage' + (r.dropped > 1 ? 's' : '') + ' removed, not word for word.' }));
          }
          if (r && !S.busy && p.ix) {
            var chk = h('div'); mn.appendChild(chk);
            var redo = function () { chk.textContent = ''; var el = support(p, r, ln, descText(r)); if (el) chk.appendChild(el); };
            redo(); mean.addEventListener('blur', redo);
          }
          if (r && r.more && r.more.length) mn.appendChild(suggestions(p, r, ln));
          tr.appendChild(mn);
          ct.appendChild(tr);
        });
      });
      paper.appendChild(ct);
      if (p.ix && p.ix.elements.length) paper.appendChild(numerals(p));
      if (p.errors.length) paper.appendChild(h('div', { style: 'color:#a12626;font:12.5px var(--sans);margin-top:6px', text: p.errors.join(' ') }));
      if (idx < ready.length - 1) paper.appendChild(h('div', { class: 'pv-sep' }));
    });
    box.appendChild(paper);
  }

  /* ---------- download ---------- */
  function buildModel() {
    var ready = S.patents.filter(function (p) { return p.status === 'ready'; });
    return {
      title: $('in-title').value || 'Claim Chart', date: $('in-date').value, performedBy: $('in-by').value, orgName: $('in-org').value, logo: S.logo,
      options: { cites: $('o-cites').checked },
      patents: ready.map(function (p) {
        var sel = selected(p);
        return {
          pubNo: p.pubNo, assignee: p.meta.assignee, title: p.meta.title, filingDate: p.meta.filingDate, pubDate: p.meta.pubDate, inventor: p.meta.inventor,
          priority: p.meta.priority, maint: p.meta.maint, abstract: p.meta.abstract, figure: p.figure,
          elements: $('o-nums').checked && p.ix ? p.ix.elements.map(function (e) { return { num: e.num, name: e.name, figs: figText(e), paras: e.paras.join(', ') }; }) : [], claimsLabel: P.scopeLabel(sel),
          claims: sel.map(function (c) {
            return { no: c.no, type: c.type, dependsOn: c.dependsOn, lines: c.lines.map(function (t, i) { var r = (p.results[c.no] || [])[i]; return { text: t, text_desc: descText(r) }; }) };
          })
        };
      })
    };
  }

  async function download() {
    var msg = $('dl-msg'); msg.className = 'msg'; msg.textContent = '';
    try {
      if (!window.docx) throw new Error('The Word library did not load. Reload the page and try again.');
      var doc = CD.build(window.docx, buildModel());
      var blob = await window.docx.Packer.toBlob(doc);
      if (window.JSZip) { try { blob = await CD.fixPackage(window.JSZip, blob); } catch (zerr) { /* keep the original file */ } }
      var name = ($('in-title').value || 'Claim Chart').replace(/[^A-Za-z0-9 ._-]+/g, '').trim().replace(/\s+/g, '_') || 'Claim_Chart';
      var link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = name + '.docx';
      document.body.appendChild(link); link.click(); link.remove(); setTimeout(function () { URL.revokeObjectURL(link.href); }, 4000);
      msg.textContent = 'Word file saved.';
    } catch (e) {
      if (e && e.code === 'declined') { msg.textContent = 'Download cancelled.'; return; }
      msg.className = 'msg bad';
      msg.textContent = 'Could not save the file' + (e && (e.message || e.code) ? ': ' + (e.message || e.code) : '') + '.';
    }
  }

  /* ---------- wiring ---------- */
  function setup() {
    $('in-date').value = todayLong();
    function drawDefault() {
      segment($('seg-default'), S.defScope, [['independent', 'Independent'], ['dependent', 'Dependent'], ['all', 'All'], ['custom', 'Specific']], function (v) {
        S.defScope = v; drawDefault(); $('in-default-custom').style.display = v === 'custom' ? '' : 'none';
        renderPatents(); updateEstimate(); renderChart();
      });
    }
    drawDefault();
    $('in-default-custom').addEventListener('change', function (e) { S.defCustom = e.target.value; renderPatents(); updateEstimate(); renderChart(); });
    ['in-title', 'in-by', 'in-date', 'in-org'].forEach(function (id) { $(id).addEventListener('input', function () { renderChart(); }); });
    ['o-cites'].forEach(function (id) { $(id).addEventListener('change', function () { renderChart(); }); });
    $('o-meta').addEventListener('change', updateEstimate);
    var prov = $('api-prov');
    Object.keys(LLM.PRESETS).forEach(function (k) { prov.appendChild(h('option', { value: k, text: LLM.PRESETS[k].label })); });
    function fillPreset() { var pr = LLM.PRESETS[prov.value]; $('api-model').value = pr.model; $('api-base').value = pr.base; $('api-base').disabled = prov.value === 'gemini'; }
    try { var sv = JSON.parse(localStorage.getItem('ccb_api') || 'null'); if (sv) { prov.value = sv.prov; fillPreset(); $('api-model').value = sv.model; $('api-base').value = sv.base; $('api-key').value = sv.key || ''; $('api-rem').checked = !!sv.key; } else fillPreset(); } catch (e) { fillPreset(); }
    prov.addEventListener('change', fillPreset);
    function saveApi() { try { if ($('api-rem').checked) localStorage.setItem('ccb_api', JSON.stringify({ prov: prov.value, model: $('api-model').value, base: $('api-base').value, key: $('api-key').value })); else localStorage.removeItem('ccb_api'); } catch (e) {} }
    ['api-prov', 'api-model', 'api-base', 'api-key', 'api-rem'].forEach(function (id) { $(id).addEventListener('change', saveApi); });
    $('o-mode').addEventListener('change', function () {
      $('api-box').hidden = modeOf() !== 'api'; $('paste-help').hidden = modeOf() !== 'paste'; $('set-smart').hidden = modeOf() !== 'smart' && modeOf() !== 'meaning'; $('mean-help').hidden = modeOf() !== 'meaning'; updateEstimate(); if (free()) rematch();
    });
    $('o-mark').addEventListener('change', renderChart);
    function rematch() {
      if (S.busy || !free() || !S.showChart) return;
      S.patents.forEach(function (p) { Object.keys(p.results).forEach(function (no) { p.results[no] = p.results[no].map(function (r) { return r && r.edited != null ? r : undefined; }); }); });
      build();
    }
    try { $('o-syn').value = localStorage.getItem('ccb_syn') || ''; } catch (e) {}
    Matcher.setUser($('o-syn').value);
    $('o-syn').addEventListener('change', function () {
      var n = Matcher.setUser($('o-syn').value); $('syn-msg').textContent = $('o-syn').value.trim() ? n + ' group' + (n === 1 ? '' : 's') + ' saved in this browser.' : '';
      try { localStorage.setItem('ccb_syn', $('o-syn').value); } catch (e) {}
      S.patents.forEach(function (p) { var o = p.ix; if (!o) return; p.ix = Matcher.index(p.descNorm); if (o.vec) { p.ix.vec = o.vec; p.ix.parts = o.parts; } });
      rematch();
    });
    $('o-min').addEventListener('change', rematch); $('o-top').addEventListener('change', rematch);

    var drop = $('drop'), fi = $('file-pdf');
    drop.addEventListener('click', function () { fi.click(); });
    drop.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fi.click(); } });
    fi.addEventListener('change', function () { addFiles(fi.files); fi.value = ''; });
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (e) { addFiles(e.dataTransfer.files); });

    $('btn-logo').addEventListener('click', function () { $('file-logo').click(); });
    $('file-logo').addEventListener('change', function (e) {
      var f = e.target.files[0]; if (!f) return;
      readImage(f, 700).then(function (img) {
        S.logo = img; $('logo-prev').src = img.url; $('logo-prev').hidden = false; $('btn-logo-x').hidden = false; renderChart();
      }).catch(function (err) { say(err.message, 'bad'); });
      e.target.value = '';
    });
    $('btn-logo-x').addEventListener('click', function () { S.logo = null; $('logo-prev').hidden = true; $('btn-logo-x').hidden = true; renderChart(); });

    $('btn-paste').addEventListener('click', function () { openPaste(null); });
    $('txt-cancel').addEventListener('click', function () { $('txt-box').hidden = true; });
    $('txt-add').addEventListener('click', function () { if (addPasted($('txt-in').value, S.pasteFor)) { $('txt-in').value = ''; $('txt-box').hidden = true; } });
    $('num-form').addEventListener('submit', function (e) { e.preventDefault(); if (addNumbers($('in-num').value)) $('in-num').value = ''; });
    $('btn-build').addEventListener('click', build);
    $('btn-stop').addEventListener('click', function () { if (S.ctl) S.ctl.abort(); if (modeOf() === 'meaning') Meaning.stop(); });
    $('btn-redo').addEventListener('click', function () {
      S.patents.forEach(function (p) { p.results = {}; p.metaDone = false; p.errors = []; });
      updateEstimate(); build();
    });
    $('btn-dl').addEventListener('click', download);
    updateEstimate();
  }

  window.__app = { S: S, selected: selected, buildModel: buildModel, renderChart: renderChart };
  setup();
})();
