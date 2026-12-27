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

  /* the user's own synonyms: "imaging core = transducer, sensor head", one group per line */
  var USER = [];
  function setUser(text) {
    USER = String(text || '').split('\n').map(function (line) {
      return line.split(/[=,;]/).map(function (x) { return tokens(x).map(function (t) { return t.s; }); }).filter(function (x) { return x.length; });
    }).filter(function (g) { return g.length > 1; });
    return USER.length;
  }
  function seqOf(ts) { return ' ' + ts.map(function (t) { return t.s; }).join(' ') + ' '; }
  /* adds the user groups to the words of a line that belong to one of their phrases */
  function annotate(ts) {
    var seq = seqOf(ts);
    USER.forEach(function (g, gi) {
      g.forEach(function (ph) {
        if (seq.indexOf(' ' + ph.join(' ') + ' ') < 0) return;
        for (var i = 0; i + ph.length <= ts.length; i++) {
          if (ph.every(function (s, k) { return ts[i + k].s === s; })) for (var k = 0; k < ph.length; k++) (ts[i + k].extra = ts[i + k].extra || []).push('u' + gi);
        }
      });
    });
    return ts;
  }
  function allGroups(t) { return t.extra ? groupsOf(t.s).concat(t.extra) : groupsOf(t.s); }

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
    USER.forEach(function (g, gi) { if (g.some(function (ph) { return u.seq.indexOf(' ' + ph.join(' ') + ' ') >= 0; })) u.g.add('u' + gi); });
    u.neg = u.len < 25 && /\b(?:not|never|cannot|without)\b/i.test(u.text);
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

  function share(u, t) { return allGroups(t).some(function (g) { return u.g.has(g); }); }
  function weight(ix, t) {
    var key = t.s + (t.extra || '');
    if (ix.cache.has(key)) return ix.cache.get(key);
    var exact = 0, any = 0;
    ix.sents.forEach(function (s) { if (s.tf.has(t.s)) { exact++; any++; } else if (share(s, t)) any++; });
    var N = ix.sents.length || 1, d = exact || any;
    var r = { idf: (Math.log(1 + (N - d + 0.5) / (d + 0.5)) + 0.25) * (WEAKS.has(t.s) ? 0.5 : 1), found: any > 0 };
    ix.cache.set(key, r); return r;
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

  /* Cut a long claim line into its separate ideas. Every part is an exact piece of the claim. */
  function splitParts(line) {
    var text = claimText(line).trim();
    if (new Set(tokens(text).map(function (t) { return t.s; })).size < 9) return [text];
    var re = /,\s+(?:and\s+)?(?:that|which|wherein|where|the|an?|setting|\w+ing)\b|,\s+and\s+|\s+(?:which|that)\s+(?:is|are|has|have|contains?|includes?|comprises?|holds?|supports?|reconstructs?)\b|\s+(?:provided|equipped|fitted)\s+with\b|\s+when\s+|\s+while\s+|\s+in\s+a\s+state\s+(?:where|in\s+which)\b|\s+based\s+on\b|\s+such\s+that\b|\s+so\s+(?:as\s+to|that)\b|\s+(?:configured|adapted|arranged|operable)\s+to\b|\s+by\s+(?=\w+ing\b)|\s+and\s+(?=(?:\w+ing|an?|is|are)\s)|\s+toward\s+/gi;
    var cuts = [0], m;
    while ((m = re.exec(text))) {
      var before = text.slice(cuts[cuts.length - 1], m.index);
      /* keep "between A and B" together */
      if (/^\s+and\s/i.test(m[0]) && /\bbetween\b(?!.*\band\b)/i.test(before)) continue;
      cuts.push(m.index);
    }
    cuts.push(text.length);
    var out = [], carry = '';
    for (var i = 0; i + 1 < cuts.length; i++) {
      carry += text.slice(cuts[i], cuts[i + 1]);
      if (tokens(carry).length >= 3) { out.push(carry); carry = ''; }
    }
    if (carry) { if (out.length && tokens(carry).length < 3) out[out.length - 1] += carry; else out.push(carry); }
    return out.map(function (s) { return s.replace(/^[\s,;]+(?:and\s+(?=\w))?|[\s,;:]+$/g, '').replace(/[,;:]?\s+and$/, ''); }).filter(function (s) { return tokens(s).length; });
  }

  function prepare(ix, line) {
    var all = annotate(tokens(claimText(line))), seen = {}, qs = all.filter(function (t) { if (seen[t.s]) return false; seen[t.s] = 1; return true; });
    var ws = qs.map(function (t) { return weight(ix, t); });
    return { all: all, qs: qs, ws: ws, neg: /\b(?:not|never|cannot|without|non)\b/i.test(line), total: ws.reduce(function (n, w) { return n + w.idf; }, 0) || 1 };
  }
  function has(u, t) { return u.tf.has(t.s) ? 1 : share(u, t) ? 0.7 : 0; }
  function coverOf(q, u) { return q.qs.reduce(function (n, t, k) { return n + q.ws[k].idf * has(u, t); }, 0) / q.total * (u.neg && !q.neg ? 0.6 : 1); }
  /* similarity from the language model, put on the same 0 to 1 scale as word cover */
  function simCover(s) { return Math.max(0, Math.min(0.95, (s - 0.25) / 0.5)); }

  /* opts.top passages, opts.min share of the important words (0..1), opts.more suggestions,
     opts.sim(partText, sentenceIndex) optional similarity from the language model */
  function matchLine(ix, line, opts) {
    opts = opts || {};
    var top = opts.top || 3, min = opts.min == null ? 0.5 : opts.min, more = opts.more == null ? 4 : opts.more, sim = opts.sim;
    var Q = prepare(ix, line), els = elementsIn(ix, line);
    if (!Q.qs.length) return { items: [], more: [], missing: [], dropped: 0, edited: null, free: true };
    var texts = splitParts(line), parts = texts.map(function (t) { return prepare(ix, t); }), many = parts.length > 1;
    var pairs = [];
    for (var i = 0; i + 1 < Q.all.length; i++) pairs.push(' ' + Q.all[i].s + ' ' + Q.all[i + 1].s + ' ');

    var scored = [];
    ix.units.forEach(function (u) {
      var bm = 0, cov = 0;
      Q.qs.forEach(function (t, k) {
        var part = has(u, t); if (!part) return;
        var f = u.tf.get(t.s) || 1; cov += Q.ws[k].idf * part;
        bm += Q.ws[k].idf * part * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * u.len / ix.avg));
      });
      cov /= Q.total;
      var meaning = 0, pc = parts.map(function (q, pi) {
        var c = coverOf(q, u);
        if (sim) { var s = simCover(Math.max(sim(texts[pi], u.first), u.last !== u.first ? sim(texts[pi], u.last) : 0)); if (u.neg && !q.neg) s *= 0.6; meaning = Math.max(meaning, s); c = Math.max(c, 0.65 * s + 0.35 * c); }
        return c;
      });
      if (!cov && !meaning) return;
      scored.push({ u: u, cov: many ? cov : Math.max(cov, pc[0]), bm: bm, pc: pc, score: 0, best: Math.max.apply(null, pc),
        phrase: pairs.length ? pairs.filter(function (b) { return u.seq.indexOf(b) >= 0; }).length / pairs.length : 0,
        num: els.length ? els.filter(function (e) { return u.nums.has(e.num); }).length / els.length : 0 });
    });
    var maxbm = scored.reduce(function (n, x) { return Math.max(n, x.bm); }, 1e-9), single = {};
    var wp = parts.map(function (q) { return Math.sqrt(q.total); }), wsum = wp.reduce(function (a, b) { return a + b; }, 0);
    scored.forEach(function (x) {
      x.score = 0.6 * x.cov + 0.15 * (x.bm / maxbm) + 0.12 * x.phrase + 0.13 * x.num;
      if (!x.u.pair) single[x.u.first] = x;
    });
    /* a pair of sentences must add something that neither sentence has alone */
    scored = scored.filter(function (x) {
      if (!x.u.pair) return true;
      var a = single[x.u.first], b = single[x.u.last];
      return x.cov - Math.max(a ? a.cov : 0, b ? b.cov : 0) >= (many ? 0.12 : 0.18);
    });
    scored.sort(function (a, b) { return b.score - a.score || a.u.first - b.u.first; });

    var picked = [], rest = [], used = [], got = parts.map(function () { return 0; });
    function overlaps(x) { return used.some(function (y) { return x.u.first <= y.u.last && y.u.first <= x.u.last; }); }
    function item(x) { return { text: x.u.text, label: x.u.label, cov: Math.min(100, Math.round((many ? x.best : x.cov) * 100)) }; }
    /* a part counts only once it is reasonably covered */
    function worth(c) { return c >= min ? c : c * 0.4; }
    function gain(x) { return parts.reduce(function (n, q, k) { return n + wp[k] * Math.max(0, worth(x.pc[k]) - worth(got[k])); }, 0) / wsum; }
    var limit = many ? Math.min(6, top + Math.ceil(parts.length / 2) - 1) : top;
    while (picked.length < limit) {
      var best = null, bv = 0;
      scored.forEach(function (x) {
        if (overlaps(x)) return;
        var g = gain(x);
        if (many) { if (x.best < min || g < 0.05) return; }
        else if (x.cov < min || (picked.length && (x.score < 0.7 * picked[0].score || (g < 0.04 && x.score < 0.9 * picked[0].score)))) return;
        var v = many ? g + 0.45 * x.score : x.score + 0.5 * g;
        if (v > bv) { bv = v; best = x; }
      });
      if (!best) break;
      picked.push(best); used.push(best);
      best.pc.forEach(function (c, k) { got[k] = Math.max(got[k], c); });
    }
    scored.forEach(function (x) {
      if (rest.length >= more || Math.max(x.cov, 0.5 * x.best) < 0.2 || overlaps(x)) return;
      rest.push(x); used.push(x);
    });
    return { items: picked.map(item), more: rest.map(item), dropped: 0, edited: null, free: true, meaning: !!sim,
      missing: Q.qs.filter(function (t, k) { return !Q.ws[k].found; }).map(function (t) { return t.raw; }) };
  }

  /* Support check: how well does the text in the description cell cover each part of the claim line?
     Works on whatever is in the cell, also after editing. sim(partText, passage) is optional. */
  function support(ix, line, cellText, sim) {
    var passages = String(cellText || '').split(/\n+/).filter(function (s) { return s.trim(); }).map(function (s) {
      var u = profile({ text: s }), l = s.match(/^\s*(\[\d{4}\])/); u.label = l ? l[1] : ''; return u;
    });
    return splitParts(line).map(function (text) {
      var q = prepare(ix, text), best = 0, label = '', byMeaning = false;
      passages.forEach(function (u) {
        var c = coverOf(q, u), s = sim ? simCover(sim(text, u.text)) : 0, v = Math.max(c, s);
        if (v > best) { best = v; label = u.label; byMeaning = s > c; }
      });
      var lack = q.qs.filter(function (t) { return !passages.some(function (u) { return has(u, t); }); }).map(function (t) { return t.raw; });
      return { text: text, share: Math.round(best * 100), label: label, byMeaning: byMeaning, lack: lack, state: best >= 0.6 ? 'yes' : best >= 0.35 ? 'part' : 'no' };
    });
  }

  /* where to highlight inside a passage: words that match the claim line, and numerals of the parts it names */
  function marks(ix, line, text) {
    var q = annotate(tokens(claimText(line))), els = elementsIn(ix, line), out = [];
    annotate(tokens(text)).forEach(function (t) {
      var exact = q.some(function (x) { return x.s === t.s; });
      if (exact || q.some(function (x) { return allGroups(x).some(function (g) { return allGroups(t).indexOf(g) >= 0; }); })) out.push({ at: t.at, end: t.end, kind: exact ? 'w' : 's' });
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

  root.Matcher = { index: index, matchLine: matchLine, elementsIn: elementsIn, marks: marks, meta: meta, splitParts: splitParts, support: support, setUser: setUser, splitSentences: splitSentences };
  if (typeof module !== 'undefined') module.exports = root.Matcher;
})(typeof window !== 'undefined' ? window : globalThis);
