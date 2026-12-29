// Runs the picture JEPA away from the page.
import * as ort from "./lib/ort.wasm.min.mjs";
import { loadPieces } from "./load-model.js";

ort.env.wasm.wasmPaths = new URL("./lib/", import.meta.url).href;
ort.env.wasm.numThreads = 1; // GitHub Pages doesn't allow the multi-threaded version
let session;

async function load() {
  const model = await loadPieces(
    "picture-model",
    "meaning-pictures-",
    (progress) => postMessage({ progress }),
  );
  session = await ort.InferenceSession.create(model, {
    executionProviders: ["wasm"],
  });
}

async function embed(pixels, size) {
  const out = await session.run({
    pixels: new ort.Tensor("float32", pixels, [1, 3, size, size]),
  });
  return { vector: Array.from(out.vector.data) };
}

let queue = Promise.resolve(); // one picture at a time
onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try {
      postMessage({
        id: data.id,
        result: data.pixels
          ? await embed(data.pixels, data.size)
          : await load(),
      });
    } catch (e) {
      postMessage({
        id: data.id,
        error: e.message || "The JEPA tripped over.",
      });
    }
  });
};
