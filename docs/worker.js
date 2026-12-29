// Runs the JEPA away from the page, so typing stays smooth while it thinks.
import * as ort from "./lib/ort.wasm.min.mjs";
import { get, loadPieces } from "./load-model.js";
import { Tokenizer } from "./lib/tokenizers.min.mjs";

ort.env.wasm.wasmPaths = new URL("./lib/", import.meta.url).href;
ort.env.wasm.numThreads = 1; // GitHub Pages doesn't allow the multi-threaded version

const at = (name) => new URL(`./model/${name}`, import.meta.url).href;
let session, tokenizer;

async function load() {
  const model = await loadPieces("model", "meaning-map-", (progress) =>
    postMessage({ progress }),
  );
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
