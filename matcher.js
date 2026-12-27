/* Offline matcher: finds the description sentences that best match each claim line.
   No AI, no network. It only ever returns whole sentences copied from the description. */
(function (root) {
  'use strict';
  var STOP = new Set(('a an the of to in on at by for with from into onto over under between among within without as is are was were be been being ' +
    'and or nor but if then than that this these those such it its their there thereof therein thereby whereby wherein whereof herein ' +
    'which who whom whose what when where while whether can may might could would should will shall also further one two three ' +
    'comprising comprises comprise comprised including includes include included having has have had consisting consists ' +
    'claim claims according configured adapted operable capable least said each any all other another same ' +
    'method system apparatus device assembly step steps wherein').split(/\s+/));
  var ABBR = ['FIG', 'FIGS', 'Fig', 'Figs', 'No', 'Nos', 'e.g', 'i.e', 'etc', 'approx', 'ca', 'vs', 'U.S', 'Ser', 'Pat', 'cf', 'ref', 'et al'];

  function stem(w) {
    if (w.length > 4) {
      if (/ies$/.test(w)) return w.slice(0, -3) + 'y';
      if (/sses$/.test(w)) return w.slice(0, -2);
      var m = w.match(/^(.{3,}?)(ations?|ings?|ments?|ness|ally|edly|ers?|ed|ly|es|s)$/);
      if (m) w = m[1];
    }
    if (w.length > 3 && /(.)\1$/.test(w) && !/(ll|ss)$/.test(w)) w = w.slice(0, -1);
    if (w.length > 4 && /e$/.test(w)) w = w.slice(0, -1);
    return w;
  }
  function terms(text) {
    var out = [], re = /[A-Za-z][A-Za-z-]*/g, m;
    var t = String(text).replace(/\bof claim \d+[^,:;]*/gi, ' ').replace(/\bclaim \d+/gi, ' ');
    while ((m = re.exec(t))) {
      var raw = m[0].toLowerCase().replace(/-/g, '');
      if (raw.length < 3 || STOP.has(raw)) continue;
      out.push({ raw: m[0], s: stem(raw) });
    }
    return out;
  }
  function protect(t) {
    ABBR.forEach(function (a) { t = t.split(a + '.').join(a + '\u0001'); });
    return t.replace(/(\d)\.(\d)/g, '$1\u0001$2').replace(/\b([A-Z])\./g, '$1\u0001');
  }
  function splitSentences(text) {
    return protect(text).split(/(?<=[.;?!])\s+(?=[A-Z(\["])/).map(function (s) { return s.replace(/\u0001/g, '.'); });
  }

  /* index the description: [{text,label,stems:Set,tf:Map,len}] */
  function index(descNorm) {
    var parts = descNorm.split(/(?=\[\d{4}\])/), sents = [];
    parts.forEach(function (part) {
      var lm = part.match(/^\[(\d{4})\]\s*/), label = lm ? '[' + lm[1] + ']' : '';
      var body = lm ? part.slice(lm[0].length) : part;
      splitSentences(body).forEach(function (s) {
        s = s.trim(); if (s.length < 25) return;
        var tf = new Map(), len = 0;
        terms(s).forEach(function (t) { tf.set(t.s, (tf.get(t.s) || 0) + 1); len++; });
        sents.push({ text: s, label: label, tf: tf, len: len });
      });
    });
    var df = new Map(), N = sents.length || 1, avg = 0;
    sents.forEach(function (s) { avg += s.len; s.tf.forEach(function (_, k) { df.set(k, (df.get(k) || 0) + 1); }); });
    avg = avg / N || 1;
    return { sents: sents, df: df, N: N, avg: avg };
  }
  function idf(ix, s) { var d = ix.df.get(s) || 0; return Math.log(1 + (ix.N - d + 0.5) / (d + 0.5)); }

  /* match one claim line. opts: {top, min (0..1 coverage of claim words)} */
  function matchLine(ix, line, opts) {
    opts = opts || {}; var top = opts.top || 3, min = opts.min == null ? 0.5 : opts.min;
    var q = terms(line), seen = {}, qs = [];
    q.forEach(function (t) { if (!seen[t.s]) { seen[t.s] = 1; qs.push(t); } });
    if (!qs.length) return { items: [], dropped: 0, edited: null };
    var total = 0; qs.forEach(function (t) { total += idf(ix, t.s); });
    var qseq = q.map(function (t) { return t.s; }), bigr = [];
    for (var i = 0; i + 1 < qseq.length; i++) bigr.push(qseq[i] + ' ' + qseq[i + 1]);
    var scored = ix.sents.map(function (s, idx) {
      var cov = 0, bm = 0, hit = [];
      qs.forEach(function (t) {
        var f = s.tf.get(t.s); if (!f) return;
        var w = idf(ix, t.s); cov += w; hit.push(t.raw);
        bm += w * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * s.len / ix.avg));
      });
      var bonus = 0;
      if (bigr.length && cov) {
        var sq = terms(s.text).map(function (t) { return t.s; }).join(' ');
        bigr.forEach(function (b) { if (sq.indexOf(b) >= 0) bonus += 0.08; });
      }
      return { idx: idx, s: s, cov: cov / total, bm: bm, hit: hit, score: cov / total + bonus };
    }).filter(function (x) { return x.cov >= min; });
    var maxbm = scored.reduce(function (m, x) { return Math.max(m, x.bm); }, 1e-9);
    scored.forEach(function (x) { x.score = x.score * 0.75 + 0.25 * (x.bm / maxbm); });
    scored.sort(function (a, b) { return b.score - a.score; });
    var items = scored.slice(0, top).map(function (x) {
      return { text: x.s.text, label: x.s.label, terms: x.hit, cov: Math.round(x.cov * 100) };
    });
    return { items: items, dropped: 0, edited: null };
  }

  /* best-effort front-page fields from INID codes. Values are exact substrings, so nothing is invented. */
  function meta(front) {
    var t = String(front || '').replace(/\s+/g, ' ');
    function grab(codes, stopRe) {
      for (var i = 0; i < codes.length; i++) {
        var m = t.match(new RegExp('\\(' + codes[i] + '\\)\\s*(?:[A-Za-z ,.\\-]{0,25}:)?\\s*(.+?)(?=\\s\\(\\d{2}\\)\\s|$)'));
        if (m) return m[1].trim();
      }
      return '';
    }
    var abs = t.match(/\(57\)\s*ABSTRACT\s*(.+?)(?=\s\d+\s+Claims?\b|\s\d+\s+Drawing|$)/i);
    return { assignee: grab(['73', '71']), title: grab(['54']), filing_date: grab(['22']), publication_date: grab(['45', '43']),
      inventor: grab(['72']), earliest_priority: grab(['60', '30', '63']), abstract: abs ? abs[1].trim() : '' };
  }

  root.Matcher = { index: index, matchLine: matchLine, meta: meta, terms: terms, splitSentences: splitSentences };
  if (typeof module !== 'undefined') module.exports = root.Matcher;
})(typeof window !== 'undefined' ? window : globalThis);
