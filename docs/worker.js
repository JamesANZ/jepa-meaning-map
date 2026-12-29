// Runs the JEPA away from the page, so typing stays smooth while it thinks.
import * as ort from "./lib/ort.wasm.min.mjs";
import { Tokenizer } from "./lib/tokenizers.min.mjs";

ort.env.wasm.wasmPaths = new URL("./lib/", import.meta.url).href;
ort.env.wasm.numThreads = 1; // GitHub Pages doesn't allow the multi-threaded version

const at = (name) => new URL(`./model/${name}`, import.meta.url).href;
const CACHE = "meaning-map-";
let session, tokenizer;

async function get(url) {
  const r = await fetch(url);
  if (!r.ok)
    throw Error(
      `Couldn't download ${url.split("/").pop()} (error ${r.status}).`,
    );
  return r;
}

async function load() {
  const manifest = await (await get(at("manifest.json"))).json();
  let cache = null;
  try {
    // Keep the model in the browser, so the next visit starts fast.
    for (const k of await caches.keys())
      if (k.startsWith(CACHE) && k !== CACHE + manifest.version)
        await caches.delete(k);
    cache = await caches.open(CACHE + manifest.version);
  } catch {
    /* private windows can refuse storage; just download each time */
  }

  const model = new Uint8Array(manifest.bytes);
  let filled = 0;
  for (const name of manifest.pieces) {
    const url = `${at(name)}?v=${manifest.version}`;
    let r = await cache?.match(url);
    const saved = !!r,
      start = filled;
    r ??= await get(url);
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      model.set(value, filled);
      filled += value.length;
      postMessage({ progress: filled / manifest.bytes });
    }
    if (!saved)
      try {
        await cache?.put(url, new Response(model.slice(start, filled)));
      } catch {
        cache = null;
      }
  }
  if (filled !== manifest.bytes)
    throw Error("The download was incomplete. Try again.");
  postMessage({ progress: 1 });

  const [spec, config] = await Promise.all(
    ["tokenizer.json", "tokenizer_config.json"].map(async (f) =>
      (await get(at(f))).json(),
    ),
  );
  tokenizer = new Tokenizer(spec, config);
  session = await ort.InferenceSession.create(model, {
    executionProviders: ["wasm"],
  });
}

async function embed(text) {
  const { ids, tokens } = tokenizer.encode(text);
  const cut = ids.length > 64 ? [...ids.slice(0, 63), ids.at(-1)] : ids;
  const tensor = (values) =>
    new ort.Tensor("int64", BigInt64Array.from(values, BigInt), [
      1,
      values.length,
    ]);
  const out = await session.run({
    input_ids: tensor(cut),
    attention_mask: tensor(cut.map(() => 1)),
  });
  return {
    vector: Array.from(out.vector.data),
    tokens: tokens.slice(1, -1).slice(0, 62),
  };
}

let queue = Promise.resolve(); // one sentence at a time
onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try {
      postMessage({
        id: data.id,
        result: data.text === undefined ? await load() : await embed(data.text),
      });
    } catch (e) {
      postMessage({
        id: data.id,
        error: e.message || "The JEPA tripped over.",
      });
    }
  });
};
