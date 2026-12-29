"""
Turn the text JEPA into files a web browser can run. You only do this once.

  1. Download the original model from Hugging Face.
  2. Convert it to ONNX, a format that runs in browsers.
  3. Store its weights as 8-bit numbers, so it's about a quarter of the size.
  4. Check that the small version still agrees with the original.
  5. Save it in pieces, because GitHub rejects files over 100 MB.

Everything lands in docs/, the folder that GitHub Pages serves.
"""
import hashlib
import json
import shutil
import sys
import tempfile
from pathlib import Path

import numpy as np
import onnxruntime as ort
import torch
from huggingface_hub import snapshot_download
from onnxruntime.quantization import QuantType, quantize_dynamic
from safetensors.torch import load_file
from transformers import AutoModel, AutoTokenizer

REPO = "galilai-group/platonic-search-photo"
DOCS = Path(__file__).parent / "docs"
PIECE = 45 * 1024 * 1024
WORST_ALLOWED = 0.05  # biggest acceptable change in any similarity score


class SentenceToVector(torch.nn.Module):
    """The JEPA plus its last steps, so the browser gets a finished vector."""

    def __init__(self, net, mean):
        super().__init__()
        self.net = net
        self.register_buffer("mean", mean)

    def forward(self, input_ids, attention_mask):
        # The first token's output is the model's summary of the sentence.
        cls = self.net(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state[:, 0]
        # Remove what all sentences share, then scale to length 1.
        return torch.nn.functional.normalize(cls - self.mean, dim=1)


def main():
    print("1/5  Downloading the JEPA...")
    folder = Path(snapshot_download(
        REPO, allow_patterns=["jepas/wiki/*", "maps/wiki.safetensors", "LICENSE"]))
    tokenizer = AutoTokenizer.from_pretrained(folder / "jepas/wiki")
    # "eager" is the plain version of attention, which converts most reliably.
    net = AutoModel.from_pretrained(folder / "jepas/wiki", add_pooling_layer=False,
                                    attn_implementation="eager").eval().float()
    mean = load_file(folder / "maps/wiki.safetensors")["mu_b"].float()
    model = SentenceToVector(net, mean).eval()

    chosen = json.loads((DOCS / "sentences.json").read_text(encoding="utf-8"))
    texts = [t for group in chosen["groups"].values() for t in group]
    texts += [t for e in chosen["experiments"] for t in e["pair"]]
    texts = list(dict.fromkeys(texts))

    with torch.no_grad():
        # Padded to 64 tokens, exactly as the model's authors run it.
        batch = tokenizer(texts, truncation=True, max_length=64, padding="max_length",
                          return_tensors="pt")
        original = model(batch["input_ids"], batch["attention_mask"]).numpy()

    with tempfile.TemporaryDirectory() as tmp:
        big, small = Path(tmp) / "big.onnx", Path(tmp) / "small.onnx"
        print("2/5  Converting to ONNX...")
        ids = batch["input_ids"][:2, :12]
        length = torch.export.Dim("length", min=2, max=64)
        count = torch.export.Dim("count", min=1, max=64)
        shape = {0: count, 1: length}
        torch.onnx.export(model, (ids, torch.ones_like(ids)), str(big), dynamo=True,
                          input_names=["input_ids", "attention_mask"], output_names=["vector"],
                          dynamic_shapes=(shape, shape), external_data=False, verbose=False)
        print("3/5  Shrinking to 8-bit...")
        quantize_dynamic(big, small, weight_type=QuantType.QUInt8,
                         extra_options={"DefaultTensorType": 1})

        print("4/5  Checking the small version against the original...")
        session = ort.InferenceSession(str(small), providers=["CPUExecutionProvider"])
        vectors = []
        for text in texts:  # one at a time without padding, as the browser does it
            one = tokenizer(text, truncation=True, max_length=64, return_tensors="np")
            vectors.append(session.run(None, {
                "input_ids": one["input_ids"].astype(np.int64),
                "attention_mask": one["attention_mask"].astype(np.int64)})[0][0])
        vectors = np.array(vectors)
        change = np.abs(vectors @ vectors.T - original @ original.T)
        print(f"     Similarity scores moved by {change.mean():.3f} on average, "
              f"{change.max():.3f} at most.")
        if change.max() > WORST_ALLOWED and "--force" not in sys.argv:
            sys.exit(f"     That's more than {WORST_ALLOWED}, so nothing was saved. The page would show "
                     "different scores from the real model.\n     Run again with --force to accept it.")
        data = small.read_bytes()

    print("5/5  Saving...")
    out = DOCS / "model"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    pieces = []
    for i in range(0, len(data), PIECE):
        name = f"jepa.{len(pieces)}.bin"
        (out / name).write_bytes(data[i:i + PIECE])
        pieces.append(name)
    tokenizer.save_pretrained(out)
    for extra in out.iterdir():  # keep only the two tokenizer files the browser reads
        if extra.name not in {"tokenizer.json", "tokenizer_config.json", *pieces}:
            extra.unlink()
    (out / "manifest.json").write_text(json.dumps({
        "pieces": pieces, "bytes": len(data), "version": hashlib.sha256(data).hexdigest()[:12]}))
    if (folder / "LICENSE").exists():
        shutil.copy(folder / "LICENSE", out / "LICENSE")

    pieces_of = {t: tokenizer.convert_ids_to_tokens(
        tokenizer(t, truncation=True, max_length=64, add_special_tokens=False)["input_ids"])
        for t in texts}

    # A plain script, not JSON, so the map also shows if you just double-click the page.
    ready = {"sentences": chosen, "megabytes": round(len(data) / 1e6),
             "drift": round(float(change.max()), 3), "tokens": pieces_of,
             "vectors": {t: [round(float(x), 4) for x in v] for t, v in zip(texts, vectors)}}
    (DOCS / "data.js").write_text("window.JEPA_DATA = " + json.dumps(ready) + ";\n")
    print(f"Done. The model is {len(data) / 1e6:.0f} MB in {len(pieces)} pieces.")


if __name__ == "__main__":
    main()
