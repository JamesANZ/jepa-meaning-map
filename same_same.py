"""
Same Same: a small app built on a real text JEPA.

  Play    Rewrite a sentence using completely different words.
          The JEPA judges whether you kept the meaning.
  Trick   Try to fool the JEPA with near-identical or negated sentences.
  Search  Paste a list of lines and find them by meaning, not keywords.

HOW A JEPA WORKS, IN SHORT
  An LLM learns by predicting the next word. A JEPA (Joint Embedding
  Predictive Architecture) learns by predicting the *embedding* of one view
  of something from another view. It never has to reproduce exact words, so
  it can ignore phrasing and keep the gist. An embedding is a list of
  numbers, and sentences with similar meanings should point the same way.

RUN IT (Google Colab, or your own machine)
  pip install torch transformers safetensors huggingface_hub gradio
  python same_same.py
  In Colab: upload this file, then run  !python same_same.py --share
  (--share creates a temporary public link, so do not paste private text.)

Model: https://huggingface.co/galilai-group/platonic-search-photo
"""
import random
import re
import sys

import gradio as gr
import torch
import torch.nn.functional as F

REPO = "galilai-group/platonic-search-photo"

# This JEPA was trained on imagined photographs, so visual scenes suit it best.
SENTENCES = [
    "A cat is sleeping on a warm windowsill.",
    "Two children are building a sandcastle at the beach.",
    "A man rides his bike down a wet city street.",
    "A chef is chopping vegetables in a busy kitchen.",
    "An old woman reads a newspaper on a park bench.",
    "A dog leaps to catch a frisbee.",
    "Friends are eating pizza around a small table.",
    "A small boat drifts across a calm lake at sunset.",
]
SAMPLE_LINES = """A toddler blowing out candles on a cake
Our car stuck in deep snow
Sheep crossing a country road
Fireworks over the harbour bridge
Grandad asleep in his armchair
A plate of sushi with chopsticks"""

# Calibration from the real run in jepa-text.md: paraphrases scored 0.71 and
# 0.72, unrelated pairs 0.12 at most. That is only four sentences, so adjust
# these if the game feels too harsh or too generous.
UNRELATED, PARAPHRASE = 0.12, 0.71

# The "experiments to try" from jepa-text.md, plus its known good pair.
TRICKS = [
    ["The cat sat on the mat.", "A feline rested on the rug."],
    ["The cat sat on the mat.", "The cat sat on the map."],
    ["The cat sat on the mat.", "The cat did not sit on the mat."],
    ["Interest rates rose again this quarter.", "Borrowing money just got more expensive."],
]

STOPWORDS = set(
    "a an the is are was were be been being am of in on at to for from by with "
    "and or but as it its his her their our my your this that these those he "
    "she they we i you into onto over across down up around".split()
)

_model = None


def load_model():
    """Download the 'wiki' text JEPA once, then keep it in memory."""
    global _model
    if _model is None:
        from huggingface_hub import snapshot_download
        from safetensors.torch import load_file
        from transformers import AutoModel, AutoTokenizer

        folder = snapshot_download(
            REPO, allow_patterns=["jepas/wiki/*", "maps/wiki.safetensors"]
        )
        path = f"{folder}/jepas/wiki"
        tokenizer = AutoTokenizer.from_pretrained(path)
        net = AutoModel.from_pretrained(path, add_pooling_layer=False).eval().float()
        mean = load_file(f"{folder}/maps/wiki.safetensors")["mu_b"].double()
        _model = tokenizer, net, mean
    return _model


@torch.no_grad()
def embed(texts, batch_size=32):
    """Turn sentences into unit-length vectors, as the model's authors do."""
    tokenizer, net, mean = load_model()
    out = []
    for i in range(0, len(texts), batch_size):
        tokens = tokenizer(texts[i : i + batch_size], truncation=True,
                           max_length=64, padding="max_length", return_tensors="pt")
        # The first token's output summarises the sentence. Subtracting the
        # average embedding removes what every sentence has in common.
        cls = net(**tokens).last_hidden_state[:, 0].double() - mean
        out.append(F.normalize(cls, dim=1).float())
    return torch.cat(out)


def key_words(text):
    """Meaningful words, with a crude trim so 'sleeping' matches 'sleeps'."""
    words = re.findall(r"[a-z]+", text.lower())
    return {re.sub(r"(ing|ed|es|s)$", "", w) if len(w) > 4 else w
            for w in words if w not in STOPWORDS}


def score_attempt(original, attempt):
    """Points = meaning kept x share of your key words that are new."""
    a, b = embed([original, attempt])
    similarity = float(a @ b)
    # Rescale so "unrelated" earns 0 and "as good as a real paraphrase" earns 1.
    meaning = min(1.0, max(0.0, (similarity - UNRELATED) / (PARAPHRASE - UNRELATED)))
    mine = key_words(attempt)
    reused = mine & key_words(original)
    fresh = 1 - len(reused) / len(mine) if mine else 0.0
    return round(100 * meaning * fresh), similarity, fresh, reused


def play(original, attempt, best):
    if not attempt.strip():
        return "Type your version first.", best
    points, similarity, fresh, reused = score_attempt(original, attempt)
    best = max(best, points)
    lines = [f"## {points} points",
             f"Similarity: **{similarity:.2f}** (a good paraphrase is about {PARAPHRASE})",
             f"New words: **{fresh:.0%}**"]
    if reused:
        lines.append("Reused word stems: " + ", ".join(sorted(reused)))
    lines.append(f"Best this session: **{best}**")
    return "\n\n".join(lines), best


def next_sentence(current):
    return random.choice([s for s in SENTENCES if s != current]), "", ""


def compare(first, second):
    if not first.strip() or not second.strip():
        return "Fill in both sentences."
    a, b = embed([first, second])
    score = float(a @ b)
    if score >= PARAPHRASE - 0.1:
        verdict = "The JEPA thinks these mean about the same. If they don't, you fooled it."
    elif score > UNRELATED:
        verdict = "The JEPA sees some connection."
    else:
        verdict = "The JEPA thinks these are unrelated. If they aren't, you fooled it."
    return f"## {score:.2f}\n\n{verdict}"


def search(lines, query):
    items = [x.strip() for x in lines.splitlines() if x.strip()]
    if not items or not query.strip():
        return []
    vectors = embed(items + [query])
    scores = vectors[:-1] @ vectors[-1]
    order = scores.argsort(descending=True)[:10].tolist()
    return [[items[i], round(float(scores[i]), 2)] for i in order]


def build():
    with gr.Blocks(title="Same Same") as app:
        gr.Markdown("# Same Same\nSay the same thing in different words. A JEPA is the judge.")
        with gr.Tab("Play"):
            best = gr.State(0)
            original = gr.Textbox(SENTENCES[0], label="Say this differently", interactive=False)
            attempt = gr.Textbox(label="Your version", placeholder="A feline naps by the sunny glass")
            with gr.Row():
                go = gr.Button("Score it", variant="primary")
                skip = gr.Button("New sentence")
            result = gr.Markdown()
            gr.on([go.click, attempt.submit], play, [original, attempt, best], [result, best])
            skip.click(next_sentence, original, [original, attempt, result])
        with gr.Tab("Trick"):
            gr.Markdown("Can you fool it? Change one letter, add a 'not', or go abstract.")
            first = gr.Textbox(TRICKS[1][0], label="First sentence")
            second = gr.Textbox(TRICKS[1][1], label="Second sentence")
            check = gr.Button("Compare", variant="primary")
            verdict = gr.Markdown()
            gr.Examples(TRICKS, [first, second])
            gr.on([check.click, second.submit], compare, [first, second], verdict)
        with gr.Tab("Search"):
            gr.Markdown("Works best on descriptions of scenes, such as photo captions.")
            lines = gr.Textbox(SAMPLE_LINES, lines=8, label="Your lines, one per row")
            query = gr.Textbox("a birthday party", label="What are you looking for?")
            find = gr.Button("Find by meaning", variant="primary")
            table = gr.Dataframe(headers=["Line", "Similarity"], label="Closest first")
            gr.on([find.click, query.submit], search, [lines, query], table)
    return app


if __name__ == "__main__":
    print("Loading the JEPA (the first run downloads it)...")
    load_model()
    build().launch(share="--share" in sys.argv)
