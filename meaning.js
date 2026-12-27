/* Optional matching by meaning. The model only scores sentences; the text shown is always the patent's own. */
(function (root) {
  'use strict';
  var worker = null, next = 1, jobs = {}, DIM = 384;
  var base = new URL('./', document.baseURI).href;
  function kill(msg) { if (worker) worker.terminate(); worker = null; Object.keys(jobs).forEach(function (k) { jobs[k].no(new Error(msg)); delete jobs[k]; }); }
  function embed(texts, say) {
    if (location.protocol === 'file:') return Promise.reject(new Error('Matching by meaning needs the website version. It cannot run from a file opened on your computer.'));
    if (!worker) {
      worker = new Worker('ai-worker.js', { type: 'module' });
      worker.onerror = function () { kill('The language model could not start in this browser.'); };
      worker.onmessage = function (e) {
        var m = e.data, j = jobs[m.id];
        if (m.type === 'load') Object.keys(jobs).forEach(function (k) { jobs[k].say('Loading the language model, first time only: ' + m.pct + '%'); });
        else if (!j) return;
        else if (m.type === 'step') j.say('Reading by meaning: ' + m.done + ' of ' + m.total + ' sentences');
        else { delete jobs[m.id]; if (m.type === 'done') j.ok(m.data); else j.no(new Error(m.message)); }
      };
    }
    return new Promise(function (ok, no) { var id = next++; jobs[id] = { ok: ok, no: no, say: say || function () {} }; worker.postMessage({ id: id, base: base, texts: texts }); });
  }
  function dot(a, i, b, k) { var s = 0; for (var d = 0; d < DIM; d++) s += a[i * DIM + d] * b[k * DIM + d]; return s; }

  /* prepares ix.sim(partText, sentenceIndex) and ix.simText(partText, passage) for the given claim lines */
  async function prepare(ix, lines, say) {
    if (!ix.vec) ix.vec = await embed(ix.sents.map(function (s) { return s.text; }), say);
    ix.parts = ix.parts || new Map();
    var need = [];
    lines.forEach(function (l) { root.Matcher.splitParts(l).forEach(function (t) { if (!ix.parts.has(t) && need.indexOf(t) < 0) need.push(t); }); });
    if (need.length) { var v = await embed(need, null); need.forEach(function (t, k) { ix.parts.set(t, { v: v, k: k }); }); }
    ix.sim = function (part, i) { var p = ix.parts.get(part); return p ? dot(p.v, p.k, ix.vec, i) : 0; };
    ix.simText = function (part, passage) {
      var best = 0; ix.sents.forEach(function (s, i) { if (s.text.length > 20 && passage.indexOf(s.text) >= 0) best = Math.max(best, ix.sim(part, i)); });
      return best;
    };
  }
  root.Meaning = { prepare: prepare, embed: embed, stop: function () { kill('stopped'); } };
})(window);
