/* Prompt building, reply checking and API calls for the optional AI modes.
   Whatever the AI returns, only text that is found word for word in the patent description is kept. */
(function (root) {
  'use strict';
  var P = root.PatentParser, DESC_MAX = 190000;

  function prompt(p, batch, ctxClaims) {
    var desc = p.descNorm.length > DESC_MAX ? p.descNorm.slice(0, DESC_MAX) : p.descNorm;
    var t = 'You are helping prepare a patent claim chart for ' + (p.pubNo || 'a patent') + '.\n\n' +
      'SOURCE TEXT. This is the detailed description of the patent. Paragraph numbers appear inline as [nnnn]:\n<<<DESCRIPTION\n' + desc + '\nDESCRIPTION>>>\n\n';
    if (ctxClaims && ctxClaims.length) t += 'PARENT CLAIMS, for context only. Do not chart them:\n' + ctxClaims.map(function (c) { return 'Claim ' + c.no + ': ' + c.text; }).join('\n') + '\n\n';
    t += 'CLAIMS TO CHART. Each claim is already split into numbered lines. Keep the line numbers.\n' + batch.map(function (c) {
      return 'Claim ' + c.no + (c.type === 'dependent' ? ' (dependent on claim ' + c.dependsOn + ')' : ' (independent)') + ':\n' +
        c.lines.map(function (l, i) { return '  [' + i + '] ' + l; }).join('\n');
    }).join('\n\n') + '\n\n' +
      'TASK. For every claim line, find the passages in the source text that describe what that line recites.\n' +
      'STRICT RULES:\n' +
      '1. You may not write any words of your own. Return only passages copied from the source text, character for character, including its punctuation and spacing. No summary, no paraphrase, no explanation, no labels, no ellipsis.\n' +
      '2. Each passage must be a complete sentence or a run of up to three consecutive sentences from the source text, and no longer than 80 words. Do not include the [nnnn] paragraph marker in the passage.\n' +
      '3. Give at most 3 passages per line, the most relevant first. Use only the source text. Do not use the claims as support.\n' +
      '4. If the source text has no passage for a line, return an empty list for that line. Do not guess.\n\n' +
      'Reply with JSON only, with one entry for every line of every claim:\n{"claims":[{"no":1,"lines":[{"i":0,"excerpts":["exact passage"]}]}]}';
    return t;
  }

  /* keep only passages found exactly in the description. fillEmpty: mark unanswered lines as "no match". */
  function apply(p, batch, data, fillEmpty) {
    ((data && data.claims) || []).forEach(function (rc) {
      var no = Number(rc.no), c = batch.filter(function (x) { return x.no === no; })[0];
      if (!c) return;
      var arr = p.results[no] = p.results[no] || [];
      (rc.lines || []).forEach(function (l) {
        var i = Number(l.i); if (!(i >= 0 && i < c.lines.length)) return;
        var kept = [], dropped = 0;
        (Array.isArray(l.excerpts) ? l.excerpts : []).slice(0, 4).forEach(function (e) {
          var v = P.verifyExcerpt(p.descNorm, e);
          if (v && !kept.some(function (k) { return k.text === v.text; })) kept.push(v); else dropped++;
        });
        arr[i] = { items: kept, dropped: dropped, edited: null };
      });
    });
    if (fillEmpty) batch.forEach(function (c) {
      var arr = p.results[c.no] = p.results[c.no] || [];
      for (var i = 0; i < c.lines.length; i++) if (!arr[i]) arr[i] = { items: [], dropped: 0, edited: null };
    });
  }

  var PRESETS = {
    gemini: { label: 'Google Gemini', base: '', model: 'gemini-2.5-flash' },
    groq: { label: 'Groq (OpenAI-compatible)', base: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
    openrouter: { label: 'OpenRouter (OpenAI-compatible)', base: 'https://openrouter.ai/api/v1', model: 'meta-llama/llama-3.3-70b-instruct:free' },
    ollama: { label: 'Ollama on this computer', base: 'http://localhost:11434/v1', model: 'llama3.1' },
    openai: { label: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
    custom: { label: 'Other OpenAI-compatible', base: '', model: '' }
  };

  async function call(cfg, text, signal) {
    var url, init;
    if (cfg.provider === 'gemini') {
      url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(cfg.model) + ':generateContent?key=' + encodeURIComponent(cfg.key);
      init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: signal,
        body: JSON.stringify({ contents: [{ parts: [{ text: text }] }], generationConfig: { temperature: 0, responseMimeType: 'application/json' } }) };
    } else {
      url = cfg.base.replace(/\/+$/, '') + '/chat/completions';
      var hd = { 'Content-Type': 'application/json' }; if (cfg.key) hd.Authorization = 'Bearer ' + cfg.key;
      init = { method: 'POST', headers: hd, signal: signal, body: JSON.stringify({ model: cfg.model, temperature: 0, messages: [{ role: 'user', content: text }] }) };
    }
    var res = await fetch(url, init);
    if (!res.ok) { var b = ''; try { b = (await res.text()).slice(0, 200); } catch (e) {} var er = new Error('HTTP ' + res.status + (b ? ': ' + b : '')); er.status = res.status; throw er; }
    var j = await res.json(), out;
    if (cfg.provider === 'gemini') out = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts.map(function (x) { return x.text || ''; }).join('');
    else out = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
    if (!out) throw new Error('Empty reply from the AI service.');
    return P.extractJson(out);
  }

  root.LLM = { prompt: prompt, apply: apply, call: call, PRESETS: PRESETS };
})(window);
