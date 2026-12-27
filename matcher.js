/* Free matcher. No AI and no network. Everything it returns is copied from the description.
   1. words are reduced to their stems and compared, synonyms count a little less than exact words
   2. rare words count more than common ones (BM25 style weighting)
   3. reference numerals ("cone 20") are read from the description and tied to the claim words
   4. single sentences and pairs of neighbouring sentences are ranked for every claim line */
(function (root) {
  'use strict';
  var STOP = new Set(('a an the of to in on at by for with from into onto over under between among within without as is are was were be been being ' +
    'and or nor but if then than that this these those such it its their there thereof therein thereby whereby wherein whereof herein ' +
    'which who whom whose what when where while whether can may might could would should will shall also further one two three ' +
    'comprising comprises comprise comprised including includes include included having has have had consisting consists ' +
    'claim claims according configured adapted operable capable least said each any all other another same not via through about ' +
    'method system apparatus device assembly step steps').split(/\s+/));
  var ART = { a: 1, an: 1, the: 1, said: 1, each: 1, its: 1 };
  var NOT_PART = new Set('fig figs figure figures step steps block blocks operation operations example examples claim claims embodiment embodiments paragraph table section page line no nos number patent serial application approximately least most up equal january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec type phase day days expression formula equation numeral numerals sign'.split(' '));
  /* words that say little about the invention count half */
  var WEAK = 'execute perform provide process operate operation use utilize base indicate present set carry apply relate signal example case function'.split(' ');
  var UNIT = /^\s*(?:(?:-|\u2013|to|x|\u00d7)\s*\d|%|\u00b0|(?:mm|cm|m|um|\u00b5m|\u03bcm|nm|km|in|inch|inches|ft|percent|degrees?|deg|ml|l|cc|mg|g|kg|seconds?|sec|s|minutes?|min|hours?|hrs?|days?|weeks?|months?|years?|times|hz|khz|mhz|ghz|v|mv|volts?|w|watts?|ma|amps?|pa|kpa|mpa|psi|bar|atm|mmhg|fr|french|gauge|wt|vol|mol|rpm|n|newtons?)\b)/i;
  var ABBR = ['FIG', 'FIGS', 'Fig', 'Figs', 'No', 'Nos', 'e.g', 'i.e', 'etc', 'approx', 'ca', 'vs', 'U.S', 'Ser', 'Pat', 'cf', 'ref', 'et al', 'Dr', 'Inc', 'Ltd'];

  function stem(w) {
    if (w.length > 4) {
      if (/ies$/.test(w)) return w.slice(0, -3) + 'y';
      if (/sses$/.test(w)) return w.slice(0, -2);
      var m = w.match(/^(.{3,}?)(?:at(?:es?|ed|ing|ions?|ors?)|ions?|ings?|ments?|ness|able|ible|ally|edly|ers?|ed|ly|es|s)$/);
      if (m) w = m[1];
    }
    if (w.length > 3 && /(.)\1$/.test(w) && !/(ll|ss)$/.test(w)) w = w.slice(0, -1);
    if (w.length > 4 && /e$/.test(w)) w = w.slice(0, -1);
    return w;
  }

  var WEAKS = new Set(WEAK.map(stem));
  var GROUPS = new Map();
  (root.PatentThesaurus || []).forEach(function (line, g) {
    line.split(/\s+/).forEach(function (w) { var s = stem(w); if (!GROUPS.has(s)) GROUPS.set(s, []); GROUPS.get(s).push(g); });
  });
  function groupsOf(s) { return GROUPS.get(s) || []; }

  /* important words with their position in the text */
  function tokens(text) {
    var out = [], re = /[A-Za-z][A-Za-z-]*/g, m;
    while ((m = re.exec(text))) {
      var raw = m[0].toLowerCase().replace(/-/g, '');
      if (raw.length < 3 || STOP.has(raw)) continue;
      out.push({ raw: m[0], s: stem(raw), at: m.index, end: m.index + m[0].length });
    }
    return out;
  }
  function claimText(t) {
    var body = String(t).replace(/^\s*(?:The|An?)\s[^,:;]{0,140}?\bclaims?\s+\d+[^,:;]*[,:;]?\s*(?:wherein|further\s+compris\w+|in\s+which)?/i, '');
    return (/[A-Za-z]{3}/.test(body) ? body : String(t)).replace(/\b(?:of|in|to|by)\s+(?:any\s+(?:one\s+)?of\s+)?claims?\s+\d+[^,:;]*/gi, ' ').replace(/\bclaims? \d+/gi, ' ');
  }

  function splitSentences(text) {
    var t = text;
    ABBR.forEach(function (a) { t = t.replace(new RegExp('(^|[^A-Za-z])' + a.replace('.', '\\.') + '\\.', 'g'), function (x) { return x.slice(0, -1) + '\u0001'; }); });
    t = t.replace(/(\d)\.(\d)/g, '$1\u0001$2').replace(/([.;?!])\s+(?=[A-Z(\["])/g, '$1\u0002');
    return t.split('\u0002').map(function (s) { return s.replace(/\u0001/g, '.').trim(); }).filter(Boolean);
  }

  function figuresIn(text) {
    var out = [], re = /\bFIGS?\.?\s*(\d+[A-Za-z]?(?:\s*(?:,|and|&|to|-|\u2013)\s*(?:and\s+)?(?:FIGS?\.?\s*)?\d+[A-Za-z]?\b)*)/gi, m;
    while ((m = re.exec(text))) m[1].match(/\d+[A-Za-z]?/g).forEach(function (n) { if (out.indexOf(n) < 0) out.push(n); });
    return out;
  }

  /* reference numerals: "a collapsible cone 20" gives {name:"collapsible cone", num:"20"} */
  function readElements(units) {
    var byNum = new Map(), whole = units.map(function (u) { return u.text; }).join(' ').toLowerCase();
    function note(num, name, u, w) {
      if (!byNum.has(num)) byNum.set(num, { names: {}, seen: [] });
      var e = byNum.get(num); e.names[name] = (e.names[name] || 0) + w;
      if (e.seen.indexOf(u) < 0) e.seen.push(u);
    }
    /* longest ending of the words that is also printed after an article, else the last word */
    function known(words) {
      for (var n = 0; n < words.length - 1; n++) {
        var w = words.slice(n).join(' ');
        if (whole.indexOf('the ' + w + ' ') >= 0 || whole.indexOf(' a ' + w + ' ') >= 0 || whole.indexOf(' an ' + w + ' ') >= 0) return words.slice(n);
      }
      return words.slice(-1);
    }
    units.forEach(function (u) {
      var rv = /reference (?:numeral|sign|number|character)s? (\d{1,4}[A-Za-z]?)(?: in the (?:diagram|figure|drawing))? (?:indicates|represents|denotes|designates|is|refers to) (?:an?|the) ([a-z][a-z-]*(?: [a-z][a-z-]*){0,5})/gi, q;
      while ((q = rv.exec(u.text))) {
        var nm = []; q[2].toLowerCase().split(' ').some(function (w) { if (STOP.has(w)) return true; nm.push(w); return false; });
        if (nm.length) note(q[1], nm.slice(0, 5).join(' '), u, 1.5);
      }
      var re = /((?:[A-Za-z][A-Za-z-]*\s+){1,6})\(?(\d{1,4}[A-Za-z]?)\)?(?![\w-])(?!\.\d)/g, m;
      while ((m = re.exec(u.text))) {
        if (UNIT.test(u.text.slice(m.index + m[0].length))) continue;
        var words = m[1].trim().split(/\s+/), name = [], art = false;
        for (var i = words.length - 1; i >= 0 && name.length < 5; i--) {
          var w = words[i].toLowerCase();
          if (ART[w]) { art = true; break; }
          if (STOP.has(w.replace(/-/g, '')) || w.length < 3) break;
          name.unshift(w);
        }
        if (!name.length || NOT_PART.has(name[name.length - 1])) continue;
        if (!art) name = known(name);
        note(m[2], name.join(' '), u, art ? 1.5 : 1);
      }
    });
    var out = [];
    byNum.forEach(function (e, num) {
      var best = Object.keys(e.names).sort(function (a, b) { return e.names[b] - e.names[a] || b.length - a.length; })[0];
      if (num.length === 1 && e.seen.length < 2) return;
      var figs = [], paras = [];
      e.seen.forEach(function (u) {
        figuresIn(u.text).forEach(function (f) { if (figs.indexOf(f) < 0) figs.push(f); });
        if (u.label && paras.indexOf(u.label) < 0) paras.push(u.label);
      });
      if (!figs.length) e.seen.forEach(function (u) { if (u.label) (u.paraFigs || []).forEach(function (f) { if (figs.indexOf(f) < 0) figs.push(f); }); });
      out.push({ name: best, num: num, figs: figs.slice(0, 6), paras: paras, stems: best.split(' ').map(function (w) { return stem(w.replace(/-/g, '')); }) });
    });
    out.sort(function (a, b) { return parseInt(a.num, 10) - parseInt(b.num, 10) || (a.num < b.num ? -1 : 1); });
    return out;
  }

  function profile(u) {
    u.tf = new Map(); u.g = new Set(); u.len = 0; u.seq = ' ';
    tokens(u.text).forEach(function (t) {
      u.tf.set(t.s, (u.tf.get(t.s) || 0) + 1); u.len++; u.seq += t.s + ' ';
      groupsOf(t.s).forEach(function (g) { u.g.add(g); });
    });
    u.nums = new Set(u.text.match(/\b\d{1,4}[A-Za-z]?\b/g) || []);
    return u;
  }

  function index(descNorm) {
    var sents = [], units = [];
    descNorm.split(/(?=\[\d{4}\])/).forEach(function (part, pi) {
      var lm = part.match(/^\[(\d{4})\]\s*/), label = lm ? '[' + lm[1] + ']' : '';
      var body = lm ? part.slice(lm[0].length) : part, figs = lm ? figuresIn(body) : [];
      splitSentences(body).forEach(function (s, si) {
        sents.push(profile({ text: s, label: label, para: pi, first: sents.length, last: sents.length, paraFigs: figs }));
      });
    });
    sents.forEach(function (s, i) {
      if (s.text.length >= 25 && s.len >= 2) units.push(s);
      var n = sents[i + 1];
      if (n && n.para === s.para && s.text.length + n.text.length < 700) {
        var t = s.text + ' ' + n.text;
        if (descNorm.indexOf(t) >= 0) units.push(profile({ text: t, label: s.label, para: s.para, first: i, last: i + 1, pair: true }));
      }
    });
    var avg = sents.reduce(function (n, s) { return n + s.len; }, 0) / (sents.length || 1) || 1;
    return { sents: sents, units: units, avg: avg, elements: readElements(sents), cache: new Map() };
  }

  function share(u, t) { return groupsOf(t.s).some(function (g) { return u.g.has(g); }); }
  function weight(ix, t) {
    if (ix.cache.has(t.s)) return ix.cache.get(t.s);
    var exact = 0, any = 0;
    ix.sents.forEach(function (s) { if (s.tf.has(t.s)) { exact++; any++; } else if (share(s, t)) any++; });
    var N = ix.sents.length || 1, d = exact || any;
    var r = { idf: (Math.log(1 + (N - d + 0.5) / (d + 0.5)) + 0.25) * (WEAKS.has(t.s) ? 0.5 : 1), found: any > 0 };
    ix.cache.set(t.s, r); return r;
  }

  /* one-word names that mean little without the word before them */
  var GENERIC = new Set('unit source portion part member section element device light image images surface end side wall means mechanism mirror lens fiber line layer plate step system assembly module data signal area region medium'.split(' '));

  /* which numbered parts does this claim line name? */
  function elementsIn(ix, line) {
    var seq = ' ' + tokens(claimText(line)).map(function (t) { return t.s; }).join(' ') + ' ', heads = {}, hit = [];
    ix.elements.forEach(function (e) { var h = e.stems[e.stems.length - 1]; (heads[h] = heads[h] || {})[e.name] = 1; });
    ix.elements.forEach(function (e) {
      var h = e.stems[e.stems.length - 1];
      var full = seq.indexOf(' ' + e.stems.join(' ') + ' ') >= 0;
      if (e.stems.length === 1 && GENERIC.has(e.name)) {
        var g = new RegExp('([A-Za-z-]+)\\s+' + e.name + '\\b(?:\\s+([A-Za-z-]+))?', 'i').exec(line);
        if (!g || !STOP.has(g[1].toLowerCase()) || (g[2] && !STOP.has(g[2].toLowerCase()))) return;
      }
      if (full || (!GENERIC.has(e.name.split(' ').pop()) && Object.keys(heads[h]).length === 1 && seq.indexOf(' ' + h + ' ') >= 0)) hit.push({ e: e, full: full });
    });
    /* "guide sheath" wins over plain "sheath" */
    return hit.filter(function (x) {
      return !hit.some(function (y) { return y !== x && y.full && y.e.stems.length > x.e.stems.length && y.e.stems.slice(-x.e.stems.length).join(' ') === x.e.stems.join(' ') &&
        seq.split(' ' + x.e.stems.join(' ') + ' ').length <= seq.split(' ' + y.e.stems.join(' ') + ' ').length; });
    }).map(function (x) { return x.e; });
  }

  /* opts.top passages, opts.min share of the line's important words (0..1), opts.more suggestions */
  function matchLine(ix, line, opts) {
    opts = opts || {};
    var top = opts.top || 3, min = opts.min == null ? 0.5 : opts.min, more = opts.more == null ? 4 : opts.more;
    var seen = {}, all = tokens(claimText(line)), qs = all.filter(function (t) { if (seen[t.s]) return false; seen[t.s] = 1; return true; });
    var els = elementsIn(ix, line), empty = { items: [], more: [], missing: [], dropped: 0, edited: null, free: true };
    if (!qs.length) return empty;
    var ws = qs.map(function (t) { return weight(ix, t); }), total = ws.reduce(function (n, w) { return n + w.idf; }, 0);
    /* a long claim line is rarely covered by one sentence, so it needs a lower share and more passages */
    var long = Math.max(0.55, Math.min(1, Math.sqrt(9 / qs.length)));
    min *= long; if (long < 0.8 && top > 1) top++;
    var pairs = [];
    for (var i = 0; i + 1 < all.length; i++) pairs.push(' ' + all[i].s + ' ' + all[i + 1].s + ' ');

    var scored = [];
    ix.units.forEach(function (u) {
      var cov = 0, bm = 0, has = [];
      qs.forEach(function (t, k) {
        var f = u.tf.get(t.s), part = f ? 1 : share(u, t) ? 0.7 : 0;
        if (!part) return;
        has[k] = part; cov += ws[k].idf * part; f = f || 1;
        bm += ws[k].idf * part * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * u.len / ix.avg));
      });
      if (!cov) return;
      cov /= total;
      var phrase = pairs.length ? pairs.filter(function (b) { return u.seq.indexOf(b) >= 0; }).length / pairs.length : 0;
      var num = els.length ? els.filter(function (e) { return u.nums.has(e.num); }).length / els.length : 0;
      scored.push({ u: u, has: has, cov: cov, bm: bm, score: 0, phrase: phrase, num: num });
    });
    var maxbm = scored.reduce(function (m, x) { return Math.max(m, x.bm); }, 1e-9), single = {};
    scored.forEach(function (x) {
      x.score = long < 0.8 ? 0.5 * x.cov + 0.12 * (x.bm / maxbm) + 0.13 * x.phrase + 0.25 * x.num
        : 0.6 * x.cov + 0.15 * (x.bm / maxbm) + 0.12 * x.phrase + 0.13 * x.num;
      if (!x.u.pair) single[x.u.first] = x.cov;
    });
    /* a pair of sentences must add something that neither sentence has alone */
    scored = scored.filter(function (x) { return !x.u.pair || x.cov - Math.max(single[x.u.first] || 0, single[x.u.last] || 0) >= 0.18; });
    scored.sort(function (a, b) { return b.score - a.score || a.u.first - b.u.first; });

    var picked = [], rest = [], used = [];
    function overlaps(x) { return used.some(function (y) { return x.u.first <= y.u.last && y.u.first <= x.u.last; }); }
    function item(x) { return { text: x.u.text, label: x.u.label, cov: Math.min(100, Math.round(x.cov * 100)) }; }
    /* best passage first, then the ones that add claim words not covered yet */
    var got = [];
    function gain(x) { return qs.reduce(function (n, t, k) { return n + ws[k].idf * Math.max(0, (x.has[k] || 0) - (got[k] || 0)); }, 0) / total; }
    while (picked.length < top) {
      var best = null, bv = 0;
      scored.forEach(function (x) {
        if (x.cov < min || overlaps(x) || (picked.length && x.score < (picked.length > 1 ? 0.8 : 0.6) * picked[0].score)) return;
        var g = gain(x), v = x.score + (long < 0.8 ? 0.4 : 0.8) * g;
        if (picked.length && g < 0.04 && x.score < 0.9 * picked[0].score) return;
        if (v > bv) { bv = v; best = x; }
      });
      if (!best) break;
      picked.push(best); used.push(best);
      best.has.forEach(function (v, k) { got[k] = Math.max(got[k] || 0, v || 0); });
    }
    scored.forEach(function (x) {
      if (rest.length >= more || x.cov < 0.2 || overlaps(x)) return;
      rest.push(x); used.push(x);
    });
    return { total: Math.min(100, Math.round(qs.reduce(function (n, t, k) { return n + ws[k].idf * (got[k] || 0); }, 0) / total * 100)), items: picked.map(item), more: rest.map(item), dropped: 0, edited: null, free: true,
      missing: qs.filter(function (t, k) { return !ws[k].found; }).map(function (t) { return t.raw; }) };
  }

  /* where to highlight inside a passage: words that match the claim line, and numerals of the parts it names */
  function marks(ix, line, text) {
    var q = tokens(claimText(line)), els = elementsIn(ix, line), out = [];
    tokens(text).forEach(function (t) {
      var exact = q.some(function (x) { return x.s === t.s; });
      if (exact || q.some(function (x) { return groupsOf(x.s).some(function (g) { return groupsOf(t.s).indexOf(g) >= 0; }); })) out.push({ at: t.at, end: t.end, kind: exact ? 'w' : 's' });
    });
    els.forEach(function (e) {
      var re = new RegExp('\\b' + e.num + '\\b', 'g'), m;
      while ((m = re.exec(text))) if (!/FIGS?\.?\s*$/i.test(text.slice(0, m.index)) && text[m.index - 1] !== '[') out.push({ at: m.index, end: m.index + e.num.length, kind: 'n' });
    });
    return out.sort(function (a, b) { return a.at - b.at; }).filter(function (x, i, arr) { return !i || x.at >= arr[i - 1].end; });
  }

  /* front page fields from the printed INID codes. Values are copied, never rewritten. */
  function meta(front) {
    var t = String(front || '').replace(/\s+/g, ' ');
    var stop = '(?=\\s*\\((?:\\d{2}|\\*)\\)|\\s+(?:Related U\\.? ?S\\.? |Foreign Application|Publication Classification|Primary Examiner|Assistant Examiner|Attorney, Agent|ABSTRACT)|$)';
    function grab(codes) {
      for (var i = 0; i < codes.length; i++) {
        var m = t.match(new RegExp('\\(' + codes[i] + '\\)\\s*(?:Foreign Application Priority Data\\s*)?(?:[A-Za-z ,.()\\-]{0,30}:)?\\s*(.+?)' + stop));
        if (m && m[1].trim().length > 2) return m[1].trim();
      }
      return '';
    }
    var abs = t.match(/\(57\)\s*(?:ABSTRACT\s*)?(.+?)(?=\s\d+\s+Claims?\b|\s\d+\s+Drawing|\s*\(\d{2}\)|$)/i) || t.match(/\bABSTRACT\s+([A-Z].+?)(?=\s\d+\s+Claims?\b|\s\d+\s+Drawing|$)/);
    var a = abs ? abs[1].split(/\s(?=\[\d{4}\]|(?:US|EP|WO) ?\d[\d ,\/]+ ?[A-C]\d?\b|Description\s+Technical Field|(?:BACKGROUND|SUMMARY|TECHNICAL FIELD|FIELD|CROSS[- ]REFERENCE|RELATED APPLICATIONS?|PRIORITY|BRIEF DESCRIPTION|DETAILED DESCRIPTION|FIG\.? ?\d+\s*$)\b)/)[0].trim() : '';
    return { assignee: grab(['73', '71']), title: grab(['54']), filing_date: grab(['22']), publication_date: grab(['45', '43']),
      inventor: grab(['72', '75']), earliest_priority: grab(['60', '30', '63']), abstract: a.length <= 2000 ? a : '' };
  }

  root.Matcher = { index: index, matchLine: matchLine, elementsIn: elementsIn, marks: marks, meta: meta, splitSentences: splitSentences };
  if (typeof module !== 'undefined') module.exports = root.Matcher;
})(typeof window !== 'undefined' ? window : globalThis);
