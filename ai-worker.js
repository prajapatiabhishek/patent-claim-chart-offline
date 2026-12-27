/* Runs the small language model (all-MiniLM-L6-v2, 8 bit) in the background. Everything loads from this site. */
let pipe = null;
async function load(base) {
  if (pipe) return pipe;
  const T = await import(base + 'vendor/ai/transformers.min.js');
  T.env.allowRemoteModels = false; T.env.allowLocalModels = true; T.env.localModelPath = base + 'vendor/ai/';
  T.env.backends.onnx.wasm.wasmPaths = base + 'vendor/ai/'; T.env.backends.onnx.wasm.numThreads = 1;
  pipe = await T.pipeline('feature-extraction', 'minilm', { quantized: true, progress_callback: (p) => { if (p.status === 'progress' && /onnx/.test(p.file)) postMessage({ type: 'load', pct: Math.round(p.progress) }); } });
  return pipe;
}
onmessage = async (e) => {
  const { id, base, texts } = e.data;
  try {
    const f = await load(base), dim = 384, out = new Float32Array(texts.length * dim);
    for (let i = 0; i < texts.length; i += 8) {
      const r = await f(texts.slice(i, i + 8), { pooling: 'mean', normalize: true });
      out.set(r.data, i * dim);
      postMessage({ type: 'step', id, done: Math.min(i + 8, texts.length), total: texts.length });
    }
    postMessage({ type: 'done', id, data: out }, [out.buffer]);
  } catch (err) { postMessage({ type: 'error', id, message: String((err && err.message) || err) }); }
};
