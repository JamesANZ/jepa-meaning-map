# Meaning Map

See how a JEPA understands sentences. Type one, watch it land near others with a similar meaning, and try to fool the model. Everything runs in the browser.

## Run it

```
bash start.sh
```

The first run downloads the JEPA and converts it for browsers. After that it opens straight away. Needs Python 3.10 or newer.

## Publish it on GitHub Pages

1. Run `bash start.sh` once, so `docs/model/` and `docs/data.js` exist.
2. Commit and push everything, including those files. The model is about 110 MB, split into pieces under GitHub's 100 MB file limit.
3. On GitHub, open **Settings > Pages**, choose **Deploy from a branch**, then your branch and the **/docs** folder.

Visitors only download the model if they press "Wake the JEPA". GitHub Pages has a soft limit of 100 GB of traffic a month, which is roughly 800 first-time wake-ups.

## Never put an LLM key in this code

The site is public, so anyone could take it. Jepper works from a script by default, and visitors can paste their own key, which stays in their tab's memory.

## What's where

| File                           | Job                                                                               |
| ------------------------------ | --------------------------------------------------------------------------------- |
| `docs/index.html`, `style.css` | The page and the explanations                                                     |
| `docs/app.js`                  | Buttons, typing, drawing                                                          |
| `docs/map.js`                  | The maths: similarity, and turning scores into a map                              |
| `docs/worker.js`               | Runs the JEPA in the browser                                                      |
| `docs/jepper.js`               | Jepper's script, and the optional LLM                                             |
| `docs/sentences.json`          | Starter sentences and experiments. Edit it, then run `.venv/bin/python export.py` |
| `export.py`                    | Converts and shrinks the model, and checks it still agrees with the original      |

## Credits

Model: the "wiki" text encoder from [platonic-search-photo](https://huggingface.co/galilai-group/platonic-search-photo) (MIT). Browser libraries are listed in `docs/lib/LICENSES.txt`.
