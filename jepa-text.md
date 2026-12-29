"""
A TINY TOUR OF A TEXT JEPA
==========================

What this script does
---------------------

It loads a small pretrained text JEPA, turns four sentences into vectors, and
checks whether sentences that MEAN the same thing land close together, even
when they share almost no words.

What is a JEPA?
---------------

JEPA stands for Joint Embedding Predictive Architecture. Yann LeCun proposed it.

An "embedding" is a list of numbers that represents something, here a sentence.
Think of it as coordinates on a map of meaning: similar meanings should sit
near each other.

- A typical LLM is trained to predict the next WORD (strictly, token). To do
  that well it has to care about exact wording.

- A JEPA is trained in EMBEDDING space. It sees two "views" of the same thing
  and learns to make the embedding of one predict the embedding of the other.
  It never has to reproduce the words, so it can ignore surface detail.

The danger is "collapse": the model could cheat by giving every sentence the
same vector. Every pair would then match perfectly, and the model would be
useless. JEPA training needs something to prevent that. The LeJEPA recipe used
for this model does it with a term called SIGReg, which keeps the embeddings
spread out.

Which model is this?
--------------------

It is the "wiki" text encoder inside galilai-group/platonic-search-photo on
Hugging Face. It was trained on text only: English Wikipedia sentences, each
paired with two imagined photo descriptions. That project uses it for searching
photos. We borrow just the text half.

This script does no training. It only uses the finished model.

Setup
-----

    pip install torch transformers safetensors huggingface_hub
    python text_jepa.py

No GPU needed. The first run downloads the model; later runs reuse the copy
cached on your machine.
"""

# torch: the maths library that runs the neural network.

import torch

# snapshot_download: fetches files from a Hugging Face repository.

from huggingface_hub import snapshot_download

# load_file: reads .safetensors, a file format that stores only arrays of

# numbers. Unlike Python's pickle format, loading one can't run hidden code.

from safetensors.torch import load_file

# The "Auto" classes read a model folder's config and pick the right classes.

from transformers import AutoModel, AutoTokenizer

# ---------------------------------------------------------------------------

# STEP 1: Download only the files we need

# ---------------------------------------------------------------------------

# The repository holds three text JEPAs plus photo search files. allow_patterns

# limits the download to one encoder and its small companion file.

# The result, `folder`, is the path where the files were saved.

folder = snapshot_download(
"galilai-group/platonic-search-photo",
allow_patterns=["jepas/wiki/*", "maps/wiki.safetensors"],
)

# ---------------------------------------------------------------------------

# STEP 2: Load the tokenizer, the model and the average vector

# ---------------------------------------------------------------------------

# Neural networks work on numbers, not letters. The tokenizer chops text into

# pieces called tokens (words or parts of words) and gives each one an ID.

tok = AutoTokenizer.from_pretrained(f"{folder}/jepas/wiki")

# The model itself has the same layout as BERT, a well-known text network.

# What makes it a JEPA is HOW it was trained, not its shape.

#

# add_pooling_layer=False skips an extra BERT layer this model doesn't use

# .eval() switches to "use" mode, turning off training-only

# randomness so results are repeatable

# .float() uses 32-bit numbers, which run well on a CPU

model = AutoModel.from_pretrained(f"{folder}/jepas/wiki", add_pooling_layer=False).eval().float()

# The project also ships an average text embedding, stored under "mu_b".

# We subtract it in step 5, and the reason is explained there.

mean = load_file(f"{folder}/maps/wiki.safetensors")["mu_b"].float()

# ---------------------------------------------------------------------------

# STEP 3: Choose the test sentences

# ---------------------------------------------------------------------------

# Two pairs. Within a pair the meaning is nearly the same but the wording is

# different. Python counts from 0, so the sentences are numbered 0 to 3.

sentences = [
"The cat sat on the mat.", # 0 pair A
"A feline rested on the rug.", # 1 pair A
"A man is riding a bike down the road.", # 2 pair B
"A cyclist pedals along the street.", # 3 pair B
]

# ---------------------------------------------------------------------------

# STEP 4: Turn each sentence into one vector

# ---------------------------------------------------------------------------

# no_grad() tells torch not to record the bookkeeping needed for training.

# We aren't training, so this saves memory and time.

with torch.no_grad(): # Tokenize all four sentences together as one batch. # padding="max_length" fills short sentences with blanks to equal length # truncation=True cuts off anything too long # max_length=64 sets that length, matching the original project # return_tensors="pt" returns torch tensors (grids of numbers) # The batch also includes an "attention mask", which tells the model which # positions are real tokens and which are blanks to ignore.
batch = tok(sentences, padding="max_length", truncation=True, max_length=64, return_tensors="pt")

    # Run the model. last_hidden_state has one vector for EVERY token, shaped
    #   (sentences, tokens, numbers per vector)
    #
    # We want one vector per SENTENCE. The tokenizer puts a special token,
    # [CLS], at the start of each one, and this model was trained to use that
    # position as its summary of the whole sentence.
    #
    # [:, 0] means "all sentences, first token only".
    vecs = model(**batch).last_hidden_state[:, 0]

# ---------------------------------------------------------------------------

# STEP 5: Tidy the vectors so they can be compared fairly

# ---------------------------------------------------------------------------

# Two things happen on this line:

#

# 1. vecs - mean

# Embeddings can share a common offset, as if every point on the map were

# shifted the same way. That can make unrelated sentences look alike.

# Subtracting the average leaves what is distinctive about each one.

#

# 2. normalize(...)

# Scales every vector to length 1, so only its DIRECTION matters.

# dim=-1 means "do this along the last axis", that is, per sentence.

vecs = torch.nn.functional.normalize(vecs - mean, dim=-1)

# ---------------------------------------------------------------------------

# STEP 6: Compare every sentence with every other sentence

# ---------------------------------------------------------------------------

# The @ symbol is matrix multiplication, and .T flips rows and columns.

# Because every vector has length 1, this gives the "cosine similarity" of all

# pairs at once:

#

# 1.0 same direction, very similar

# 0.0 unrelated

# -1.0 opposite directions (this does NOT reliably mean opposite meanings)

#

# sims[i, j] is the score between sentence i and sentence j.

sims = vecs @ vecs.T

# ---------------------------------------------------------------------------

# STEP 7: Print each sentence's closest match

# ---------------------------------------------------------------------------

for i, s in enumerate(sentences): # Find the j with the highest score against i. We skip j == i because every # sentence is a perfect match for itself.
best = max((j for j in range(len(sentences)) if j != i), key=lambda j: sims[i, j])
print(f"{s}\n closest: {sentences[best]} ({sims[i, best]:.2f})")

# Print the full grid too. How to read it:

# * The diagonal is always 1.00: each sentence against itself.

# * The grid is mirrored, since comparing 0 with 1 equals comparing 1 with 0.

# * We hope [0, 1] and [2, 3] are high (the paraphrases) and the rest lower.

print("\n", sims.numpy().round(2))

# ---------------------------------------------------------------------------

# WHAT TO TAKE FROM THE RESULT

# ---------------------------------------------------------------------------

# Success means 0 and 1 pick each other, and 2 and 3 pick each other.

#

# Look at the GAP between matching and non-matching pairs, not one score alone.

# There is no universal number that counts as "similar"; it varies by model.

#

# Four sentences make a demo, not proof. Ordinary embedding models should

# handle this too, so passing doesn't show that JEPA is better.

#

# EXPERIMENTS TO TRY (add these lines to `sentences`)

# 1. "The cat sat on the map."

# One letter away from sentence 0, but a different meaning. Does the

# feline sentence still score higher against sentence 0?

# 2. "The cat did not sit on the mat."

# Negation often trips up embedding models. Does this one notice?

# 3. "Interest rates rose again this quarter."

# This model learned from photo-style descriptions. How does it cope with

# something you can't photograph?

# ---------------------------------------------------------------------------

# REAL OUTPUT (run on Google Colab, December 2026)

# ---------------------------------------------------------------------------

# The cat sat on the mat.

# closest: A feline rested on the rug. (0.71)

# A feline rested on the rug.

# closest: The cat sat on the mat. (0.71)

# A man is riding a bike down the road.

# closest: A cyclist pedals along the street. (0.72)

# A cyclist pedals along the street.

# closest: A man is riding a bike down the road. (0.72)

#

# [[ 1. 0.71 0.12 0.04]

# [ 0.71 1. 0.12 -0.02]

# [ 0.12 0.12 1. 0.72]

# [ 0.04 -0.02 0.72 1. ]]

#

# WHAT THESE SCORES SHOW

#

# 1. Every sentence picked its own paraphrase.

# Cat and feline chose each other, and so did the two cycling sentences.

#

# 2. The gap is wide.

# The two matching pairs score 0.71 and 0.72. The highest score between

# sentences from DIFFERENT pairs is 0.12. Nothing falls in between.

#

# 3. The match isn't explained by shared wording.

# "The cat sat on the mat" and "A feline rested on the rug" share only the

# filler words "on" and "the". The model has linked cat with feline, sat

# with rested, and mat with rug.

#

# 4. Paraphrases score about 0.7, not 1.0.

# The meanings are close but not identical: a rug isn't quite a mat, and

# "a cyclist" doesn't say "a man". We can't tell from this run exactly what

# lowers the score, but a perfect 1.0 shouldn't be expected.

#

# 5. The -0.02 is effectively zero.

# Read it as "unrelated". It does not mean "opposite".

#

# What it does NOT show: that JEPA beats ordinary embedding models. That would

# need the same test on both, with many more and much harder sentences.
