# JEPA Meaning Map

A hands-on way to learn what a JEPA is. Type a sentence or add a picture, watch an AI model place it on a map by meaning, and find out where that model is clever and where it falls over.

[![Watch the demo video](docs/demo/thumbnail.jpg)](https://jamesanz.github.io/jepa-meaning-map/demo/meaning-map-demo.mp4)

**[Try it live](https://jamesanz.github.io/jepa-meaning-map/)** or [watch the three-minute demo](https://jamesanz.github.io/jepa-meaning-map/demo/meaning-map-demo.mp4).

Everything runs in your browser. There's nothing to install, and no account or API key is needed.

## Why this exists

Most people have met AI through chatbots, which learn by predicting the next word. JEPAs (Joint Embedding Predictive Architectures) are a different idea, championed by Yann LeCun: predict the _meaning_ of what's missing, not the exact words or pixels.

That's hard to picture from a paper. So this project lets you poke at a real one, make a guess, see its answer and work out why.

## What you'll learn

- **How a computer can hold meaning.** Each sentence or picture becomes 768 numbers, called an embedding. Similar meanings get similar numbers.
- **How a JEPA differs from an LLM.** Both capture meaning, but a JEPA can't write a word. It only compares.
- **Where it gets fooled.** The sentence model spots rewordings well, but barely notices "not".
- **Where JEPAs are useful,** and when to reach for something else.

## What's inside

- **A sentence map.** Every dot is a sentence. Close dots mean similar things. Add your own and watch them land.
- **A picture map.** Add your own pictures and see which ones the model finds alike. Try mirroring, zooming or removing the colour.
- **Five experiments.** Guess what the JEPA will say, then see its score.
- **A look under the hood.** Follow your sentence or picture as it's split up, turned into numbers, compared and placed.
- **Jepper.** A silly guide who explains the scores. He reads from a script, or chats properly if you paste in your own LLM key.
- **Short explanations** of the ideas, with links to the papers.

The two maps use two different models, so sentence scores and picture scores can't be compared.

## Real results from the sentence model

A score of 1 means identical. Around 0 means unrelated.

| Sentences                                                                 | Score | What it shows                           |
| ------------------------------------------------------------------------- | ----- | --------------------------------------- |
| "A chef slices vegetables in a kitchen." / "A cook is cutting up greens." | 0.67  | It matches meaning without shared words |
| "The cat sat on the mat." / "The cat did not sit on the mat."             | 0.94  | It barely notices "not"                 |
| "The dog chased the ball." / "The ball chased the dog."                   | 0.98  | It misses who did what                  |

These are examples, not a benchmark. Ordinary embedding models can match rewordings too, so nothing here shows that a JEPA is better.

## Run it yourself

```
bash start.sh
```

This opens the page on your computer. If the model files are missing, it downloads and converts them first (this takes a while), which needs Python 3.10 or newer.

To publish your own copy, push the repo, then open **Settings > Pages** and deploy from your main branch and the **/docs** folder. Visitors download a model only if they choose to add their own sentences (110 MB) or pictures (about 90 MB).

## Privacy

Sentences and pictures you add stay on your device. If you add an LLM key, your chat messages, the sentences on the map, and your picture names and scores go to the provider you choose. The pictures themselves never do. The key stays in the tab's memory and is never saved. Never commit a key to this repo.

## How the code fits together

| File                                       | Job                                                                |
| ------------------------------------------ | ------------------------------------------------------------------ |
| `docs/worker.js`, `docs/picture-worker.js` | Run the two JEPAs in the browser                                   |
| `docs/map.js`                              | The maths: comparing sentences and placing them on the map         |
| `docs/app.js`, `docs/pictures.js`          | The two tabs: buttons, typing and drawing                          |
| `docs/jepper.js`, `docs/providers.js`      | Jepper, and the LLMs he can use                                    |
| `docs/sentences.json`                      | The starter sentences and experiments                              |
| `export.py`, `export_pictures.py`          | Shrink the original models for browsers and check they still agree |
| `jepa-text.md`                             | A commented Python walkthrough of the same idea                    |
| `same_same.py`                             | A separate rewording game, also judged by the JEPA                 |

## Credits

The sentence model is the "wiki" text encoder from [platonic-search-photo](https://huggingface.co/galilai-group/platonic-search-photo) (MIT), described in [Platonic Reasoning](https://arxiv.org/abs/2611.41696) by Randall Balestriero and Yann LeCun. The picture model is [V-JEPA 2.1](https://github.com/facebookresearch/vjepa2) ViT-B from Meta (MIT). Licences are in `docs/model/LICENSE` and `docs/picture-model/LICENSE`. Starter pictures are credited in `docs/pictures/CREDITS.txt`, and the browser libraries are listed in `docs/lib/LICENSES.txt`.
