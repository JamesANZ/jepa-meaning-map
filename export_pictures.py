"""
Turn a picture JEPA into files a web browser can run. You only do this once.

The model is V-JEPA 2.1 (the small "ViT-B" version) from Meta, MIT licence.
It learned from images and video by predicting the embeddings of hidden parts.

  1. Download the model's code and weights from Meta.
  2. Look at 1,000 varied photos, to learn what "average" and "unrelated" look like.
  3. Convert it for browsers and store its weights as 8-bit numbers.
  4. Check that the small version still agrees with the original.
  5. Save it in pieces, because GitHub rejects files over 100 MB.
"""
import hashlib
import io
import json
import shutil
import ssl
import sys
import tempfile
import urllib.request
import zipfile
from pathlib import Path

import certifi
import numpy as np
import onnxruntime as ort
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from PIL import Image

# Pinned to exact versions, so the code you run is the code that was tested.
CODE = "https://codeload.github.com/facebookresearch/vjepa2/zip/204698b45b3712590f06245fbfba32d3be539812"
WEIGHTS = "https://dl.fbaipublicfiles.com/vjepa2/vjepa2_1_vitb_dist_vitG_384.pt"
PHOTOS = ("https://codeload.github.com/EliSchwartz/imagenet-sample-images/zip/"
          "bc69043e2862758a1906c6a24a792bb28c6bb2ff")

ROOT = Path(__file__).parent
DOCS, CACHE = ROOT / "docs", ROOT / ".cache"
SIZE = 224
PIECE = 45 * 1024 * 1024
WORST_ALLOWED = 0.05


def download(url, name):
    """Fetch a file once and keep it in .cache/."""
    path = CACHE / name
    if not path.exists():
        CACHE.mkdir(exist_ok=True)
        print(f"     Downloading {name}...")
        half = path.with_suffix(path.suffix + ".part")
        # Some Mac versions of Python don't come with security certificates.
        secure = ssl.create_default_context()
        secure.load_verify_locations(certifi.where())
        with urllib.request.urlopen(url, timeout=60, context=secure) as r, open(half, "wb") as f:
            shutil.copyfileobj(r, f, 1 << 20)
        half.rename(path)
    return path


def pixels(image):
    """Crop to a square, shrink, and scale the colours the way the model expects."""
    image = image.convert("RGB")
    side = min(image.size)
    left, top = (image.width - side) // 2, (image.height - side) // 2
    image = image.resize((SIZE, SIZE), Image.BICUBIC, box=(left, top, left + side, top + side))
    x = np.asarray(image, dtype=np.float32) / 255
    x = (x - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
    return x.transpose(2, 0, 1).astype(np.float32)[None]


class PictureToVector(torch.nn.Module):
    """The JEPA plus its last steps, so the browser gets a finished vector."""

    def __init__(self, net, mean):
        super().__init__()
        self.net = net
        self.register_buffer("mean", mean)

    def forward(self, x):
        # The model gives one vector per patch of the picture. Average them,
        # remove what all pictures share, then scale to length 1.
        patches = self.net(x[:, :, None])
        return torch.nn.functional.normalize(patches.mean(1) - self.mean, dim=1)


def load_model():
    code = CACHE / "vjepa2"
    if not code.exists():
        with zipfile.ZipFile(download(CODE, "vjepa2-code.zip")) as z:
            z.extractall(CACHE / "code")
        next((CACHE / "code").iterdir()).rename(code)
    sys.path.insert(0, str(code))
    from app.vjepa_2_1.models.vision_transformer import vit_base

    # The same settings as Meta's own loader for this model.
    net = vit_base(patch_size=16, img_size=(384, 384), num_frames=64, tubelet_size=2,
                   use_sdpa=True, use_SiLU=False, wide_SiLU=True, uniform_power=False,
                   use_rope=True, img_temporal_dim_size=1, interpolate_rope=True,
                   n_output_distillation=1)
    saved = torch.load(download(WEIGHTS, "vjepa2_1_vitb.pt"), map_location="cpu", weights_only=True)
    weights = {k.replace("module.", "").replace("backbone.", ""): v
               for k, v in saved["ema_encoder"].items()}
    net.load_state_dict(weights, strict=True)
    return net.eval().float()


def main():
    print("1/5  Getting the picture JEPA...")
    net = load_model()
    model = PictureToVector(net, torch.zeros(768)).eval()

    print("2/5  Looking at 1,000 varied photos (a few minutes)...")
    # Only the averages are saved. None of these photos end up on the website.
    raw, checks = [], []
    with zipfile.ZipFile(download(PHOTOS, "photos.zip")) as z, torch.no_grad():
        names = sorted(n for n in z.namelist() if n.lower().endswith((".jpeg", ".jpg")))
        for i, name in enumerate(names):
            x = pixels(Image.open(io.BytesIO(z.read(name))))
            raw.append(net(torch.from_numpy(x)[:, :, None]).mean(1)[0].numpy())
            if i % 40 == 0:
                checks.append(x)
            if (i + 1) % 250 == 0:
                print(f"     {i + 1} done")
    raw = np.array(raw)
    model.mean.copy_(torch.from_numpy(raw.mean(0)))
    centred = raw - raw.mean(0)
    centred /= np.linalg.norm(centred, axis=1, keepdims=True)
    # Every photo shows a different thing, so these are scores for unrelated pictures.
    unrelated = (centred @ centred.T)[np.triu_indices(len(centred), 1)]
    typical = [round(float(q), 3) for q in np.percentile(unrelated, range(101))]
    print(f"     Unrelated photos score {typical[50]:.2f} in the middle, and 99% score below {typical[99]:.2f}.")

    starters = json.loads((DOCS / "pictures/pictures.json").read_text(encoding="utf-8"))
    mine = [pixels(Image.open(DOCS / "pictures" / s["file"])) for s in starters]
    with torch.no_grad():
        original = np.concatenate([model(torch.from_numpy(x)).numpy() for x in mine + checks])

    with tempfile.TemporaryDirectory() as tmp:
        big, small = Path(tmp) / "big.onnx", Path(tmp) / "small.onnx"
        print("3/5  Converting and shrinking...")
        torch.onnx.export(model, (torch.from_numpy(mine[0]),), str(big), dynamo=True,
                          input_names=["pixels"], output_names=["vector"],
                          external_data=False, verbose=False)
        quantize_dynamic(big, small, weight_type=QuantType.QUInt8,
                         op_types_to_quantize=["MatMul", "Gemm"],
                         extra_options={"DefaultTensorType": 1})
        print("4/5  Checking the small version against the original...")
        session = ort.InferenceSession(str(small), providers=["CPUExecutionProvider"])
        vectors = np.concatenate([session.run(None, {"pixels": x})[0] for x in mine + checks])
        change = np.abs(vectors @ vectors.T - original @ original.T)
        print(f"     Similarity scores moved by {change.mean():.3f} on average, {change.max():.3f} at most.")
        if change.max() > WORST_ALLOWED and "--force" not in sys.argv:
            sys.exit(f"     That's more than {WORST_ALLOWED}, so nothing was saved.\n"
                     "     Run .venv/bin/python export_pictures.py --force to accept it.")
        data = small.read_bytes()

    print("5/5  Saving...")
    out = DOCS / "picture-model"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    pieces = []
    for i in range(0, len(data), PIECE):
        name = f"jepa.{len(pieces)}.bin"
        (out / name).write_bytes(data[i:i + PIECE])
        pieces.append(name)
    (out / "manifest.json").write_text(json.dumps({
        "pieces": pieces, "bytes": len(data), "version": hashlib.sha256(data).hexdigest()[:12]}))
    shutil.copy(CACHE / "vjepa2" / "LICENSE", out / "LICENSE")
    ready = {"megabytes": round(len(data) / 1e6), "unrelated": typical, "size": SIZE, "pictures": [
        {**s, "vector": [round(float(v), 4) for v in vec]} for s, vec in zip(starters, vectors)]}
    # Written last: start.sh takes this file to mean that everything worked.
    (DOCS / "picture-data.js").write_text("window.PICTURE_DATA = " + json.dumps(ready) + ";\n")
    print(f"Done. The model is {len(data) / 1e6:.0f} MB in {len(pieces)} pieces.")


if __name__ == "__main__":
    main()
