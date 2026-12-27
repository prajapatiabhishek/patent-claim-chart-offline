/* Optional in-browser semantic matching with a small free embedding model (transformers.js).
   The model files download once from the internet, then the browser keeps them. No API key. */
(function (root) {
  'use strict';
  var pipe = null;
  async function load(onStatus) {
    if (pipe) return pipe;
    onStatus && onStatus('Loading the language model (first time only, about 25 MB)…');
    var mod = await import('https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2');
    mod.env.allowLocalModels = false;
    pipe = await mod.pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2');
    return pipe;
  }
  async function embed(texts, onStatus) {
    var f = await load(onStatus), out = [];
    for (var i = 0; i < texts.length; i += 16) {
      var r = await f(texts.slice(i, i + 16), { pooling: 'mean', normalize: true });
      var d = r.dims[1];
      for (var k = 0; k < r.dims[0]; k++) out.push(r.data.slice(k * d, (k + 1) * d));
      onStatus && onStatus('Reading the description… ' + Math.min(i + 16, texts.length) + ' of ' + texts.length);
      await new Promise(function (z) { setTimeout(z, 0); });
    }
    return out;
  }
  function dot(a, b) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i] * b[i]; return s; }

  /* returns result in the same shape as Matcher.matchLine */
  async function prepare(p, ix, onStatus) {
    if (p.emb) return;
    p.emb = await embed(ix.sents.map(function (s) { return s.text; }), onStatus);
  }
  async function matchLines(p, ix, lines, opts, onStatus) {
    await prepare(p, ix, onStatus);
    var qv = await embed(lines, onStatus), top = opts.top || 3, min = opts.minSim == null ? 0.35 : opts.minSim;
    return lines.map(function (line, li) {
      var kw = root.Matcher.matchLine(ix, line, { top: 1e9, min: 0 }), cov = {};
      kw.items.forEach(function (it) { cov[it.text] = it; });
      var sc = ix.sents.map(function (s, i) {
        var sim = dot(qv[li], p.emb[i]), k = cov[s.text];
        return { s: s, sim: sim, score: 0.75 * sim + 0.25 * (k ? k.cov / 100 : 0), k: k };
      }).filter(function (x) { return x.sim >= min; }).sort(function (a, b) { return b.score - a.score; });
      return { items: sc.slice(0, top).map(function (x) { return { text: x.s.text, label: x.s.label, terms: x.k ? x.k.terms : [], cov: Math.round(x.sim * 100) }; }), dropped: 0, edited: null, sem: true };
    });
  }
  root.Semantic = { matchLines: matchLines };
})(window);
