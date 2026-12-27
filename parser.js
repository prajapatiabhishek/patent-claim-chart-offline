(function (root) {
  'use strict';

  function stripNoise(text) {
    return String(text || '')
      .replace(/\r/g, '')
      .split('\n')
      .filter(function (l) {
        return !/^\s*\d{1,3}(?:\s+\d{1,3})*\s*$/.test(l) &&
          !/^[\d\s]*(?:US|EP|WO|GB|DE|FR|JP|CN|KR|CA|AU|IN)\s?\d[\d\s,.\/]*\s?[A-C]\d?(?:\s+[A-Z][a-z]{2}\.?\s\d{1,2},\s\d{4})?[\d\s]*$/.test(l) &&
          !/^\s*Sheet\s+\d+\s+of\s+\d+/i.test(l);
      })
      .join('\n');
  }

  function normPub(s) {
    return String(s || '').toUpperCase().replace(/[\s,\/\-_.]/g, '');
  }

  function extractPubNo(filename, text) {
    var base = String(filename || '').replace(/\.pdf$/i, '');
    var m = base.match(/\b(US|EP|WO|CN|JP|KR|GB|DE|FR|CA|AU|IN)[\s_\-]?(\d{4}[\s_\-\/]?\d{5,7}|\d{6,11})[\s_\-]?([A-C]\d?)?(?![A-Za-z0-9])/i);
    if (m) return normPub(m[0]);
    var head = String(text || '').slice(0, 4000);
    m = head.match(/\b(US|EP|WO)\s*(\d{1,4}[,\s\/]?\d{3}[,\s\/]?\d{3,4})\s*([ABC]\d)?\b/);
    if (m) return normPub(m[0]);
    return '';
  }

  function findClaims(text) {
    var re = /(?:^|\n)[ \t]*(?:\d{1,2}[ \t]+)?(\d{1,3})[ \t]*[.)][ \t]+(?=[A-Z"\u201C])/g;
    var marks = [], m;
    while ((m = re.exec(text))) {
      marks.push({ n: parseInt(m[1], 10), mstart: m.index, cstart: m.index + m[0].length });
    }
    var best = null;
    for (var i = 0; i < marks.length; i++) {
      if (marks[i].n !== 1) continue;
      var seq = [marks[i]], expect = 2;
      for (var j = i + 1; j < marks.length; j++) {
        if (marks[j].n === expect) { seq.push(marks[j]); expect++; }
      }
      if (!best || seq.length >= best.length) best = seq;
    }
    if (!best || best.length < 1) return null;
    return best;
  }

  function normalizeClaim(t) {
    return String(t || '')
      .replace(/\s*\n\s*/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .replace(/(\w)-\s+(?=[a-z])/g, '$1-')
      .trim();
  }

  function splitLines(claimText) {
    var parts = String(claimText || '')
      .replace(/([:;])(\s+(?:and|or)\b)?\s+/g, function (_, p, a) { return p + (a || '') + '\u0001'; })
      .split('\u0001')
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
    return parts.length ? parts : [String(claimText || '').trim()];
  }

  function classify(text) {
    var head = text.slice(0, 260);
    var m = /\bclaims?\s+(\d{1,3})\b/i.exec(head);
    if (m && !/[:,]/.test(head.slice(0, m.index))) return { type: 'dependent', dependsOn: parseInt(m[1], 10) };
    return { type: 'independent', dependsOn: null };
  }

  var DESC_RE = /^[ \t]*(?:DETAILED\s+DESCRIPTION|DESCRIPTION\s+OF\s+(?:THE\s+)?(?:PREFERRED\s+|ILLUSTRATIVE\s+|EXEMPLARY\s+|SPECIFIC\s+|EXAMPLE\s+|DISCLOSED\s+|SELECTED\s+)*(?:EMBODIMENTS?|EXAMPLES?)|MODES?\s+FOR\s+CARRYING\s+OUT(?:\s+THE\s+INVENTION)?|DETAILED\s+DESCRIPTION\s+OF\s+[A-Z ]+)\b.*$/gim;
  var BRIEF_RE = /^[ \t]*BRIEF\s+DESCRIPTION\s+OF\s+(?:THE\s+)?(?:DRAWINGS?|FIGURES?)/im;

  function findDescriptionStart(text) {
    var brief = BRIEF_RE.exec(text);
    var briefAt = brief ? brief.index : -1;
    var m, first = -1, afterBrief = -1;
    DESC_RE.lastIndex = 0;
    while ((m = DESC_RE.exec(text))) {
      if (/^\s*BRIEF/i.test(m[0])) continue;
      if (first < 0) first = m.index;
      if (briefAt >= 0 && m.index > briefAt && afterBrief < 0) afterBrief = m.index;
    }
    return afterBrief >= 0 ? afterBrief : first;
  }

  /* Rejoin words that the printed page broke at a line end. The hyphen is kept when the
     hyphenated form is also printed whole somewhere else in the document. */
  function joinBrokenWords(t) {
    return t.replace(/([A-Za-z]+)-[ \t]*\n+[ \t]*([a-z]+)/g, function (all, a, b) {
      var whole = new RegExp('\\b' + a + '-' + b + '\\b', 'i');
      return whole.test(t) ? a + '-' + b : a + b;
    });
  }

  /* Some PDFs lose the space between two words ("fordiagnosis"). It is put back only when the
     same two words are printed next to each other, with the space, elsewhere in this document. */
  function splitJoinedWords(t) {
    var words = t.match(/[A-Za-z]+/g) || [], count = Object.create(null), pair = Object.create(null), m;
    words.forEach(function (w) { w = w.toLowerCase(); count[w] = (count[w] || 0) + 1; });
    var re = /([A-Za-z]+)[ \t]*\n?[ \t]+(?=([A-Za-z]+))|([A-Za-z]+)\n(?=([A-Za-z]+))/g;
    while ((m = re.exec(t))) { var k = ((m[1] || m[3]) + ' ' + (m[2] || m[4])).toLowerCase(); pair[k] = (pair[k] || 0) + 1; }
    function split(w, depth) {
      var l = w.toLowerCase(), best = 0, n = 0;
      if (l.length < 5) return w;
      for (var i = 1; i < l.length; i++) {
        if (i === 1 && l[0] !== 'a') continue;
        var c = pair[l.slice(0, i) + ' ' + l.slice(i)] || 0;
        if (c >= 2 && c > (count[l] || 0) && c > n) { n = c; best = i; }
      }
      if (best) return w.slice(0, best) + ' ' + w.slice(best);
      if (!depth && !(count[l] > 1)) for (i = 3; i < l.length - 3; i++) { /* three words run together */
        if ((count[l.slice(0, i)] || 0) < 3) continue;
        var rest = split(w.slice(i), 1);
        if (rest !== w.slice(i) && pair[l.slice(0, i) + ' ' + rest.split(' ')[0].toLowerCase()] >= 2) return w.slice(0, i) + ' ' + rest;
      }
      return w;
    }
    /* a whole run without spaces ("eventhoughtherefractiveindex"): cut it only if every piece is a word
       of this document or a common word, and at least one piece is a common word */
    var COMMON = ' a an the of to in on at by is it be as or and for with from that this these which are was has have can not note even though when where while then than here there such into between each if so its may also been being will thus '.split(' ');
    var common = Object.create(null); COMMON.forEach(function (w) { if (w) common[w] = 1; });
    function known(w) { return common[w] || (w.length > 2 && count[w] >= 2) || (w.length === 2 && count[w] >= 4) || (w.length > 5 && count[w] >= 1); }
    function run(w) {
      var l = w.toLowerCase(), n = l.length, best = [{ cost: 0, cut: -1 }], i, j;
      for (i = 1; i <= n; i++) for (j = Math.max(0, i - 18); j < i; j++) {
        if (!best[j]) continue;
        var p = l.slice(j, i);
        if (p === l || !known(p)) continue;
        var c = best[j].cost + 1 + 3 / p.length;
        if (!best[i] || c < best[i].cost) best[i] = { cost: c, cut: j };
      }
      if (!best[n]) return w;
      var out = [], any = false;
      for (i = n; i > 0; i = best[i].cut) { var q = w.slice(best[i].cut, i); if (common[q.toLowerCase()]) any = true; out.unshift(q); }
      return any && (out.length >= 3 || n >= 14) ? out.join(' ') : w;
    }
    t = t.replace(/([a-z]),(?=[A-Za-z]{2})/g, '$1, ').replace(/([a-z]{2})\.(?=[A-Z][a-z])/g, '$1. ');
    return t.replace(/[A-Za-z]{5,}/g, function (w) {
      var one = split(w, 0);
      return one === w && w.length >= 9 && !(count[w.toLowerCase()] > 1) ? run(w) : one;
    });
  }

  function parseDocument(fullText) {
    var text = splitJoinedWords(joinBrokenWords(stripNoise(fullText)));
    var out = { front: text.slice(0, 7000), claims: [], description: '', descriptionFound: false, claimsFound: false, paraCount: 0, warnings: [] };

    var descIdx = findDescriptionStart(text);
    var marks = findClaims(text);
    var claimsStart = marks ? marks[0].mstart : -1;
    var claimsAfterDesc = marks && (descIdx < 0 || claimsStart > descIdx);

    if (marks) {
      var boundEnd = text.length;
      if (!claimsAfterDesc && descIdx > claimsStart) boundEnd = descIdx;
      for (var i = 0; i < marks.length; i++) {
        var end = i + 1 < marks.length ? marks[i + 1].mstart : boundEnd;
        var raw = text.slice(marks[i].cstart, end);
        if (i + 1 === marks.length) {
          var cut = raw.search(/\n\s*\*\s*\*\s*\*|\n\s*(?:ABSTRACT|BRIEF\s+DESCRIPTION|DETAILED\s+DESCRIPTION)\b/i);
          if (cut > 0) raw = raw.slice(0, cut);
          if (raw.length > 6000) raw = raw.slice(0, 6000);
        }
        var norm = normalizeClaim(raw);
        var c = classify(norm);
        out.claims.push({ no: marks[i].n, text: norm, type: c.type, dependsOn: c.dependsOn, lines: splitLines(norm) });
      }
      out.claimsFound = true;
    } else {
      out.warnings.push('Claims could not be found in this PDF. Try another copy of the patent, for example the PDF from Google Patents.');
    }

    var desc = '';
    if (descIdx >= 0) {
      out.descriptionFound = true;
      desc = claimsAfterDesc ? text.slice(descIdx, claimsStart) : text.slice(descIdx);
    } else {
      var br = BRIEF_RE.exec(text);
      if (br && (!claimsAfterDesc || claimsStart > br.index)) {
        desc = claimsAfterDesc ? text.slice(br.index, claimsStart) : text.slice(br.index);
        out.warnings.push('No "Detailed Description" heading was found. The text from "Brief Description of the Drawings" onward is used instead. Background and Summary before it are left out.');
      } else {
        out.warnings.push('No "Detailed Description" heading was found, so no passages can be taken from this PDF. You can type or paste text into the chart cells.');
      }
    }
    desc = desc.replace(/\n[ \t]*(?:what\s+is\s+claimed\s+is|we\s+claim|i\s+claim|the\s+invention\s+claimed\s+is|claims?)\s*:?\s*$/i, '');
    out.description = desc.trim();
    var pm = out.description.match(/\[\d{4}\]/g);
    out.paraCount = pm ? pm.length : 0;
    if (!out.paraCount) out.warnings.push('No [0001]-style paragraph numbers were found, so paragraph citations may be missing.');
    return out;
  }

  /* Text copied from a Google Patents page (Ctrl+A, Ctrl+C), or any patent text with the usual headings. */
  function parsePasted(raw) {
    var t = String(raw || '').replace(/\r/g, '').replace(/\u00a0/g, ' ');
    var cm = /^[ \t]*Claims[ \t]*\((\d+)\)[ \t]*$/im.exec(t), dm = /^[ \t]*Description[ \t]*$/im.exec(t);
    if (!cm || !dm) { var plain = parseDocument(t); plain.pubNo = extractPubNo('', t); return plain; }
    var END = /^[ \t]*(?:Patent Citations|Family Cites|Family To Family|Cited By|Similar Documents|Priority Applications|Applications Claiming|Applications [Cc]iting|Publications|Family ID|Legal Events|Concepts|Images)\b.*$/m;
    function block(from) {
      var rest = t.slice(from), e = END.exec(rest), stop = e ? e.index : rest.length;
      var other = from > cm.index + cm[0].length - 1 && from < dm.index ? dm.index - from : from < cm.index ? cm.index - from : stop;
      return rest.slice(0, Math.min(stop, other));
    }
    var n = Number(cm[1]), lines = block(cm.index + cm[0].length).split('\n').map(function (l) { return l.trim(); })
      .filter(function (l) { return l && !/^(?:Hide|Show) Dependent|^What is claimed|^(?:We|I) claim|^translated from$/i.test(l); });
    var claims = [], cur = null, numbered = lines.filter(function (l) { return /^\d{1,3}\s*\.\s*\S/.test(l); }).length >= Math.max(1, n * 0.6);
    lines.forEach(function (l) {
      var nm = /^(\d{1,3})\s*\.\s*(\S.*)$/.exec(l);
      if (numbered ? nm && Number(nm[1]) === claims.length + 1 : !cur || /\.$/.test(cur[cur.length - 1])) { cur = [numbered ? nm[2] : l]; claims.push(cur); }
      else if (cur) cur.push(l);
    });
    var body = block(dm.index + dm[0].length).replace(/^[ \t]*(\[\d{4}\])[ \t]*\n/gm, '$1 ');
    var out = parseDocument(body + '\nClaims\n' + claims.map(function (c, i) { return (i + 1) + '. ' + c.join('\n'); }).join('\n') + '\n');
    if (claims.length !== n) out.warnings.push('Google Patents lists ' + n + ' claims, but ' + claims.length + ' were read. Check the claim numbers.');
    var head = t.slice(0, Math.min(cm.index, dm.index)), one = function (re) { var x = re.exec(head) || re.exec(t); return x ? x[1].replace(/\s*\n\s*/g, ' ').trim() : ''; };
    out.pubNo = extractPubNo('', (/\b((?:US|EP|WO|CN|JP|KR|GB|DE|FR|CA|AU|IN)\d{5,13}[A-C]\d?)\b/.exec(head) || [''])[0]) || extractPubNo('', head);
    var pn = (/\b(?:US|EP|WO|CN|JP|KR|GB|DE|FR|CA|AU|IN)\d{5,13}[A-C]\d?\b/.exec(head) || [out.pubNo])[0]; if (pn) out.pubNo = pn;
    out.meta = {
      title: one(/(?:^|\n)[ \t]*([^\n]{4,250})\n+[ \t]*Abstract[ \t]*\n/), abstract: one(/\n[ \t]*Abstract[ \t]*\n+([\s\S]+?)\n[ \t]*(?:Images|Classifications|Description)\b/),
      assignee: one(/(?:Current|Original) Assignee[ \t]*\n*[ \t]*(?:The listed assignees[^\n]*\n)?([^\n]+)/), inventor: one(/Inventor[ \t]*\n*([\s\S]{3,400}?)[ \t\n]*(?:Current|Original) Assignee/),
      filingDate: one(/(\d{4}-\d\d-\d\d)\s*Application filed by/), pubDate: pn ? one(new RegExp('(\\d{4}-\\d\\d-\\d\\d)\\s*Publication of ' + pn)) : '', priority: one(/(\d{4}-\d\d-\d\d)\s*Priority to/)
    };
    return out;
  }

  function parseSelection(str) {
    var set = {};
    String(str || '').split(/[,;\s]+/).forEach(function (tok) {
      var t = tok.replace(/claims?/i, '').trim();
      if (!t) return;
      var r = t.match(/^(\d{1,3})\s*[-\u2013]\s*(\d{1,3})$/);
      if (r) {
        var a = parseInt(r[1], 10), b = parseInt(r[2], 10);
        if (a > b) { var x = a; a = b; b = x; }
        for (var k = a; k <= b && k - a < 400; k++) set[k] = true;
      } else if (/^\d{1,3}$/.test(t)) set[parseInt(t, 10)] = true;
    });
    return Object.keys(set).map(Number).sort(function (a, b) { return a - b; });
  }

  function compactRanges(nums) {
    var out = [], i = 0;
    while (i < nums.length) {
      var j = i;
      while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
      out.push(j - i >= 2 ? nums[i] + '-' + nums[j] : nums.slice(i, j + 1).join(', '));
      i = j + 1;
    }
    return out.join(', ');
  }

  function selectClaims(claims, scope, custom) {
    if (scope === 'all') return claims.slice();
    if (scope === 'independent') return claims.filter(function (c) { return c.type === 'independent'; });
    if (scope === 'dependent') return claims.filter(function (c) { return c.type === 'dependent'; });
    var want = parseSelection(custom);
    return claims.filter(function (c) { return want.indexOf(c.no) >= 0; });
  }

  function scopeLabel(selected) {
    if (!selected.length) return 'Claims:';
    var ind = selected.every(function (c) { return c.type === 'independent'; });
    var dep = selected.every(function (c) { return c.type === 'dependent'; });
    if (ind) return 'Independent Claims:';
    if (dep) return 'Dependent Claims:';
    return 'Selected Claims:';
  }

  function chainContext(claims, selected) {
    var byNo = {};
    claims.forEach(function (c) { byNo[c.no] = c; });
    var chosen = {};
    selected.forEach(function (c) { chosen[c.no] = true; });
    var ctx = {};
    selected.forEach(function (c) {
      var p = c.dependsOn, guard = 0;
      while (p && byNo[p] && guard++ < 12) {
        if (!chosen[p]) ctx[p] = byNo[p];
        p = byNo[p].dependsOn;
      }
    });
    return Object.keys(ctx).map(Number).sort(function (a, b) { return a - b; }).map(function (k) { return ctx[k]; });
  }

  function makeBatches(selected, maxLines) {
    var batches = [], cur = [], n = 0;
    selected.forEach(function (c) {
      if (cur.length && n + c.lines.length > maxLines) { batches.push(cur); cur = []; n = 0; }
      cur.push(c); n += c.lines.length;
    });
    if (cur.length) batches.push(cur);
    return batches;
  }

  function extractJson(text) {
    var s = String(text || '').replace(/```json|```/g, '');
    var a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('No JSON in reply');
    return JSON.parse(s.slice(a, b + 1));
  }

  function normSpace(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

  function paraLabelAt(descNorm, idx) {
    var re = /\[\d{4}\]/g, m, label = '';
    while ((m = re.exec(descNorm)) && m.index <= idx) label = m[0];
    return label;
  }

  function verifyExcerpt(descNorm, excerpt) {
    var t = normSpace(excerpt).replace(/^["\u201C\u201D]+|["\u201C\u201D]+$/g, '').replace(/^\[\d{4}\]\s*/, '').trim();
    if (t.length < 8) return null;
    var idx = descNorm.indexOf(t);
    if (idx < 0) return null;
    return { text: t, label: paraLabelAt(descNorm, idx) };
  }

  function verifyField(frontNorm, value) {
    var t = normSpace(value);
    if (!t || /^n\/?a$/i.test(t)) return '';
    return frontNorm.indexOf(t) >= 0 ? t : '';
  }

  var api = {
    normSpace: normSpace, verifyExcerpt: verifyExcerpt, verifyField: verifyField,
    stripNoise: stripNoise, normPub: normPub, extractPubNo: extractPubNo, parsePasted: parsePasted, parseDocument: parseDocument,
    splitLines: splitLines, parseSelection: parseSelection, compactRanges: compactRanges,
    selectClaims: selectClaims, scopeLabel: scopeLabel, chainContext: chainContext,
    makeBatches: makeBatches, extractJson: extractJson
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PatentParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
