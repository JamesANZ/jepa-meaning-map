const $ = (id) => document.getElementById(id),
  NS = "http://www.w3.org/2000/svg";
const COLOURS = [
    "#8a4fbf",
    "#1f77b4",
    "#b35c00",
    "#2e7d32",
    "#5a6b7a",
    "#8c3b2e",
  ],
  MINE = "#c81e5b";
const TWINS = 0.6,
  STRANGERS = 0.3; // judged by eye from this model's real scores, not official limits
const MAX_MINE = 40;
const data = window.JEPA_DATA,
  fromFile = location.protocol === "file:";

function svg(tag, attrs = {}, text) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (text != null) n.textContent = text;
  return n;
}
function html(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
const tidy = (t) => String(t).trim().replace(/\s+/g, " ").slice(0, 300);
const round = (x) => Math.round(x * 100) / 100;

/* ---------- The JEPA: sentence in, vector out ---------- */
const known = new Map(); // sentence -> { vector, tokens }
let worker,
  awake = false,
  calls = 0;
const waiting = new Map();
function ask(message) {
  return new Promise((resolve, reject) => {
    const id = ++calls;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, ...message });
  });
}
async function embed(text) {
  if (!known.has(text)) {
    if (!awake)
      throw Error(
        "The JEPA is asleep. Press “Wake the JEPA” to score new sentences.",
      );
    known.set(text, await ask({ text }));
  }
  return known.get(text);
}
async function wake() {
  const b = $("wake");
  b.disabled = true;
  $("wakenote").textContent = "";
  try {
    if (!worker) {
      worker = new Worker("worker.js", { type: "module" });
      worker.onmessage = ({ data: m }) => {
        if (m.progress != null) {
          b.textContent =
            m.progress < 1
              ? `Waking up… ${Math.round(m.progress * 100)}%`
              : "Stretching…";
          return;
        }
        const w = waiting.get(m.id);
        waiting.delete(m.id);
        m.error ? w.reject(Error(m.error)) : w.resolve(m.result);
      };
      worker.onerror = () => {
        for (const w of waiting.values())
          w.reject(
            Error(
              "This browser couldn't start the JEPA. Try a recent Chrome, Firefox or Safari.",
            ),
          );
        waiting.clear();
      };
    }
    await ask({});
    awake = true;
    $("asleep").hidden = true;
    $("add").hidden = false;
    $("text").focus({ preventScroll: true });
  } catch (e) {
    worker?.terminate();
    worker = null;
    b.disabled = false;
    b.textContent = "Try again";
    $("wakenote").textContent = e.message;
  }
}

/* ---------- The map ---------- */
let points = [],
  ghost = null,
  links = [],
  focus = null,
  latest = 0;
const base = () => points.filter((p) => p.group != null);
const nearest = (vector, skip) =>
  points
    .filter((p) => p.text !== skip)
    .map((p) => ({ text: p.text, score: round(similarity(p.vector, vector)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

async function place(texts) {
  if (!Array.isArray(texts)) throw Error("Send a list of sentences.");
  texts = [
    ...new Set(
      texts
        .filter((t) => typeof t === "string")
        .map(tidy)
        .filter(Boolean),
    ),
  ].slice(0, 6);
  if (!texts.length) throw Error("Send at least one sentence.");
  const vectors = [];
  for (const t of texts) vectors.push((await embed(t)).vector);
  const fresh = texts.filter((t) => !points.some((p) => p.text === t));
  if (points.length - base().length + fresh.length > MAX_MINE)
    throw Error("The map is full. Press “Clear my dots” to make room.");
  texts.forEach((text, i) => {
    if (fresh.includes(text))
      points.push({
        text,
        vector: vectors[i],
        group: null,
        spot: locate(vectors[i], points),
      });
  });
  const pairs = [];
  texts.forEach((a, i) =>
    texts.slice(i + 1).forEach((b, j) =>
      pairs.push({
        a,
        b,
        score: round(similarity(vectors[i], vectors[i + 1 + j])),
      }),
    ),
  );
  return {
    sentences: texts.map((text, i) => ({
      text,
      nearest: nearest(vectors[i], text),
    })),
    pairs,
  };
}

const map = $("map"),
  layers = {
    regions: svg("g"),
    links: svg("g"),
    dots: svg("g"),
    tags: svg("g"),
  },
  nodes = new Map();
map.append(...Object.values(layers));
const cut = (t, n = 38) => (t.length > n ? t.slice(0, n - 1) + "…" : t);
function draw() {
  const w = map.clientWidth,
    h = map.clientHeight;
  if (!w || !h || !points.length) return;
  map.setAttribute("viewBox", `0 0 ${w} ${h}`);
  const all = ghost ? [...points, ghost] : points,
    xs = points.map((p) => p.spot[0]),
    ys = points.map((p) => p.spot[1]);
  const x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys),
    y1 = Math.max(...ys),
    pad = 44;
  const scale = Math.min(
      (w - 2 * pad) / (x1 - x0 || 1),
      (h - 2 * pad) / (y1 - y0 || 1),
    ),
    lim = (v, m) => Math.max(14, Math.min(m - 14, v));
  const at = (p) => [
    lim(w / 2 + (p.spot[0] - (x0 + x1) / 2) * scale, w),
    lim(h / 2 + (p.spot[1] - (y0 + y1) / 2) * scale, h),
  ];
  const find = (t) => all.find((p) => p.text === t);

  layers.regions.replaceChildren(
    ...Object.keys(data.sentences.groups).map((g, i) => {
      const ps = points.filter((p) => p.group === i).map(at);
      return svg(
        "text",
        {
          class: "region",
          x: Math.max(
            45,
            Math.min(w - 45, ps.reduce((a, p) => a + p[0], 0) / ps.length),
          ),
          y: Math.max(24, Math.min(...ps.map((p) => p[1])) - 16),
        },
        g,
      );
    }),
  );

  const keep = new Set(); // dots are reused between draws, so they glide
  for (const p of all) {
    const key = p === ghost ? "ghost" : "p:" + p.text,
      mine = p.group == null,
      [x, y] = at(p);
    keep.add(key);
    let g = nodes.get(key);
    if (!g) {
      g = svg("g", { class: "dot" });
      g.append(svg("circle"), svg("title"));
      if (p !== ghost) {
        g.setAttribute("tabindex", 0);
        g.setAttribute("role", "button");
        const go = () => {
          latest++;
          ghost = null;
          $("text").value = "";
          showOne(p.text, p.vector);
        };
        g.onclick = go;
        g.onkeydown = (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            go();
          }
        };
      }
      if (mine) g.style.transform = `translate(${w / 2}px,-20px)`;
      layers.dots.append(g);
      nodes.set(key, g);
      if (mine) g.getBoundingClientRect();
    }
    g.setAttribute("aria-label", p.text);
    g.style.transform = `translate(${x}px,${y}px)`;
    const c = g.firstChild;
    c.setAttribute("r", mine ? 11 : 8);
    c.setAttribute("fill", mine ? MINE : COLOURS[p.group]);
    c.setAttribute("fill-opacity", p === ghost ? 0.55 : 1);
    g.lastChild.textContent = p.text;
  }
  for (const [k, g] of nodes)
    if (!keep.has(k)) {
      g.remove();
      nodes.delete(k);
    }

  layers.links.replaceChildren();
  layers.tags.replaceChildren();
  const boxes = [],
    hits = (b) =>
      boxes.some(
        (o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1],
      );
  const shown = new Set([focus]);
  for (const l of links) {
    const a = find(l.a),
      b = find(l.b);
    if (!a || !b) continue;
    shown.add(l.a).add(l.b);
    const [ax, ay] = at(a),
      [bx, by] = at(b);
    layers.links.append(
      svg("line", { class: "link", x1: ax, y1: ay, x2: bx, y2: by }),
    );
    if (Math.hypot(ax - bx, ay - by) > 70) {
      const mx = (ax + bx) / 2,
        my = (ay + by) / 2 + 5;
      boxes.push([mx - 20, my - 14, mx + 20, my + 4]);
      layers.tags.append(
        svg("text", { class: "score", x: mx, y: my }, l.score.toFixed(2)),
      );
    }
  }
  for (const n of layers.regions.children) {
    const x = +n.getAttribute("x"),
      y = +n.getAttribute("y"),
      t = n.getComputedTextLength() / 2;
    boxes.push([x - t, y - 20, x + t, y + 4]);
  }
  for (const p of all) {
    const [x, y] = at(p);
    boxes.push([x - 9, y - 9, x + 9, y + 9]);
  }
  for (const t of shown) {
    const p = t && find(t);
    if (!p) continue;
    const [x, y] = at(p),
      n = svg("text", { class: "tag" }, cut(p.text, w < 500 ? 28 : 38));
    layers.tags.append(n);
    const tw = n.getComputedTextLength(),
      left = (v) => Math.max(4, Math.min(w - tw - 4, v));
    const spots = [
      [left(x + 15), y + 5],
      [left(x - 15 - tw), y + 5],
      ...[-17, 28, -36, 47, -55, 66].map((dy) => [left(x - tw / 2), y + dy]),
    ].filter((q) => q[1] > 14 && q[1] < h - 4);
    const box = (q) => [q[0], q[1] - 14, q[0] + tw, q[1] + 4],
      q = spots.find((q) => !hits(box(q))) || spots[0];
    boxes.push(box(q));
    n.setAttribute("x", q[0]);
    n.setAttribute("y", q[1]);
  }
}

/* ---------- Results under the map ---------- */
function bar(score, text) {
  const row = html("div", "bar"),
    fill = html("i"),
    label = html("span", "", text);
  fill.style.setProperty("--w", Math.max(0, score) * 100 + "%");
  label.title = text;
  row.append(html("b", "", score.toFixed(2)), fill, label);
  return row;
}
const tell = (title, ...rest) =>
  $("readout").replaceChildren(html("strong", "", title), ...rest);
const hello = () =>
  tell(
    "Pick a dot, or start with an experiment.",
    html(
      "p",
      "",
      "Scores run from about 0 (unrelated) to 1 (identical). The map is a flattened sketch, so trust the score over the distance.",
    ),
  );
function showOne(text, vector) {
  const near = nearest(vector, text);
  focus = text;
  links = near.map((n) => ({ a: text, b: n.text, score: n.score }));
  tell(`Closest to “${text}”`, ...near.map((n) => bar(n.score, n.text)));
  draw();
  inside([text]);
}
function showPairs(title, pairs, ...rest) {
  focus = null;
  links = pairs;
  tell(
    title,
    ...pairs.slice(0, 3).map((p) => bar(p.score, `${p.a} / ${p.b}`)),
    ...rest,
  );
  draw();
  inside([pairs[0].a, pairs[0].b]);
}

/* ---------- Experiments: guess first, then see ---------- */
const tried = new Set();
function experiment(e, button) {
  latest++;
  ghost = null;
  $("text").value = "";
  const [a, b] = e.pair,
    row = html("div", "guess");
  for (const [label, guess] of [
    ["About the same", true],
    ["Different", false],
  ]) {
    const n = html("button", "", label);
    n.onclick = async () => {
      try {
        const pair = (await place(e.pair)).pairs[0],
          s = pair.score,
          twins = s >= TWINS;
        const says = twins
          ? "The JEPA treats them as about the same."
          : s > STRANGERS
            ? "The JEPA sees some connection, but not a match."
            : "The JEPA treats them as unrelated.";
        const verdict =
          twins !== e.same
            ? e.same
              ? "It missed this one."
              : "You just watched it get fooled."
            : "It got this right.";
        tried.add(e.label);
        button.classList.add("done");
        button.setAttribute("aria-label", `${e.label}, done`);
        showPairs(
          `You said ${guess ? "the same" : "different"}. ${says}`,
          [pair],
          html("p", "", `${verdict} ${e.lesson}`),
        );
        if (tried.size === data.sentences.experiments.length)
          $("readout").append(
            html(
              "p",
              "",
              "That's all five. Now try to fool it with a sentence of your own.",
            ),
          );
      } catch (err) {
        tell(err.message);
      }
    };
    row.append(n);
  }
  focus = null;
  links = [];
  draw();
  tell(
    "Will the JEPA say these mean the same?",
    html("p", "", `“${a}”  and  “${b}”`),
    row,
  );
}

/* ---------- "What just happened": the real numbers ---------- */
const LESSON = {
  sentences: [
    "The sentence is chopped up",
    "Models read pieces of text called tokens, not whole sentences.",
    "sentence",
  ],
  pictures: [
    "The picture is chopped up",
    "The model reads a picture as a grid of small square patches, 14 across and 14 down.",
    "picture",
  ],
};
function lesson(kind) {
  const [title, note, thing] = LESSON[kind];
  $("choptitle").textContent = title;
  $("chopnote").textContent = note;
  $("thing").textContent = thing;
}
function strip(vector, label) {
  const c = html("canvas"),
    n = vector.length;
  c.width = n;
  c.height = 1;
  c.setAttribute("role", "img");
  c.setAttribute("aria-label", `${n} numbers for: ${label}`);
  const g = c.getContext("2d"),
    px = g.createImageData(n, 1),
    top = 2.5 / Math.sqrt(n);
  vector.forEach((v, i) => {
    const s = Math.min(1, Math.abs(v) / top),
      to = v < 0 ? [21, 49, 75] : [200, 30, 91];
    to.forEach((q, j) => (px.data[i * 4 + j] = 251 + (q - 251) * s));
    px.data[i * 4 + 3] = 255;
  });
  g.putImageData(px, 0, 0);
  return c;
}
function inside(texts) {
  lesson("sentences");
  const items = texts.map((t) => [t, known.get(t)]).filter(([, k]) => k);
  $("tokens").replaceChildren(
    ...items.map(([, k]) => {
      const d = html("div", "chips");
      k.tokens.forEach((t) => d.append(html("span", "", t)));
      return d;
    }),
  );
  $("numbers").replaceChildren(...items.map(([t, k]) => strip(k.vector, t)));
  $("compare").textContent =
    items.length > 1
      ? `Line the two strips up, multiply each pair of numbers and add it all together. These two score ${similarity(items[0][1].vector, items[1][1].vector).toFixed(2)}.`
      : `Line this strip up with another sentence's, multiply each pair of numbers and add it all together. Its best match scores ${nearest(items[0][1].vector, items[0][0])[0].score.toFixed(2)}.`;
}

/* ---------- Typing your own ---------- */
let timer;
$("text").oninput = () => {
  clearTimeout(timer);
  const text = tidy($("text").value),
    mine = ++latest;
  if (!text) {
    ghost = null;
    links = [];
    focus = null;
    hello();
    draw();
    return;
  }
  timer = setTimeout(async () => {
    try {
      const { vector } = await embed(text);
      if (mine !== latest) return;
      ghost = points.some((p) => p.text === text)
        ? null
        : { text, vector, spot: locate(vector, points) };
      showOne(text, vector);
    } catch (e) {
      if (mine === latest) tell(e.message);
    }
  }, 200);
};
$("add").onsubmit = async (e) => {
  e.preventDefault();
  const text = tidy($("text").value);
  if (!text) return;
  clearTimeout(timer);
  latest++;
  try {
    await place([text]);
    ghost = null;
    $("text").value = "";
    showOne(text, known.get(text).vector);
  } catch (err) {
    tell(err.message);
  }
};
$("wake").onclick = wake;
$("clear").onclick = () => {
  latest++;
  points = base();
  ghost = null;
  links = [];
  focus = null;
  $("text").value = "";
  hello();
  draw();
};

/* ---------- Chat ---------- */
const ASKS = [
  'Does "The dog chased the ball." mean the same as "The ball chased the dog."?',
  "How is a JEPA different from an LLM?",
];
let history = [],
  busy = false;
const keys = {}; // one per provider, in memory only, so a key never goes to the wrong company
let provider = "claude";
for (const id in PROVIDERS)
  $("provider").add(new Option(PROVIDERS[id].name, id));
function llm() {
  const p = PROVIDERS[provider],
    picked = $("pick").value;
  const key = $("key").value.trim(),
    model = picked || $("model").value.trim(),
    url = p.url || $("url").value.trim();
  if (!key || !model || (provider !== "claude" && !url)) return null;
  return {
    kind: provider === "claude" ? "claude" : "other",
    key,
    model,
    url,
    extra: p.extra,
  };
}
function status() {
  const l = llm();
  $("status").textContent = l
    ? `Words by ${l.model}. Scores by the JEPA.`
    : "Reading from a script. Scores by the JEPA.";
}
function showModel() {
  $("modelrow").hidden = !!$("pick").value;
  status();
}
function showProvider() {
  const p = PROVIDERS[provider];
  $("pick").replaceChildren(
    ...p.models.map((m) => new Option(m, m)),
    new Option("Another model…", ""),
  );
  $("pickrow").hidden = !p.models.length;
  $("urlrow").hidden = provider !== "other";
  $("hint").hidden = !p.global;
  $("model").value = "";
  $("key").value = keys[provider] || "";
  showModel();
}
$("provider").onchange = () => {
  keys[provider] = $("key").value;
  provider = $("provider").value;
  showProvider();
};
$("pick").onchange = showModel;
for (const id of ["key", "model", "url"]) $(id).oninput = status;
$("settings").onsubmit = (e) => {
  e.preventDefault();
  if (llm()) {
    $("brain").open = false;
    $("message").focus();
  }
};
function say(cls, text) {
  const n = html("div", "msg " + cls, text),
    log = $("log");
  log.append(n);
  log.scrollTop = log.scrollHeight;
  return n;
}
async function send(text) {
  if (!text || busy || !data) return;
  busy = true;
  const buttons = [
    ...$("say").querySelectorAll("button"),
    ...$("asks").children,
  ];
  buttons.forEach((b) => (b.disabled = true));
  say("user", text);
  const wait = say("jepper", "Poking the JEPA…"),
    seen = [];
  const askJepa = async (sentences) => {
    const r = await place(sentences);
    seen.push(r);
    return r;
  };
  try {
    const brain = llm();
    const reply = brain
      ? await jepperWithLLM(
          brain,
          [...history.slice(-10), { role: "user", content: text }],
          points.map((p) => p.text),
          askJepa,
          pictureNote(),
        )
      : pictureRemark(text) || (await jepperScripted(text, askJepa));
    const pairs = seen.flatMap((r) => r.pairs);
    if (pairs.length) {
      const proof = html("div", "proof", "Scores straight from the JEPA:");
      for (const p of pairs.slice(0, 6)) {
        const d = html("div");
        d.append(html("b", "", p.score.toFixed(2) + " "), `${p.a} / ${p.b}`);
        proof.append(d);
      }
      $("log").insertBefore(proof, wait);
    }
    if (brain)
      history.push(
        { role: "user", content: text },
        { role: "assistant", content: reply },
      );
    wait.textContent = reply;
    if (seen.length) {
      latest++;
      ghost = null;
      $("text").value = "";
      if (pairs.length) showPairs("What the JEPA told Jepper", pairs);
      else {
        const t = seen.at(-1).sentences[0].text;
        showOne(t, known.get(t).vector);
      }
    }
  } catch (e) {
    wait.remove();
    say("error", e.message);
    if (!$("message").value) $("message").value = text;
  }
  $("log").scrollTop = $("log").scrollHeight;
  busy = false;
  buttons.forEach((b) => (b.disabled = false));
}
$("say").onsubmit = (e) => {
  e.preventDefault();
  if (busy) return;
  const t = $("message").value.trim();
  $("message").value = "";
  send(t);
};

/* ---------- Start ---------- */
if (!data) {
  tell(
    "One step left: the JEPA hasn't been added yet.",
    html(
      "p",
      "",
      "In the project folder, run “bash start.sh” in a terminal. It converts the model once, then opens this page properly.",
    ),
  );
  $("asleep").hidden = true;
  $("tries").hidden = true;
  $("say").querySelector("button").disabled = true;
  say("jepper", "Zzz. Nobody has installed my JEPA yet.");
} else {
  for (const t in data.vectors)
    known.set(t, { vector: data.vectors[t], tokens: data.tokens[t] });
  const starters = Object.values(data.sentences.groups).flatMap((ts, group) =>
    ts.map((text) => ({ text, group, vector: data.vectors[text] })),
  );
  const spots = layOut(starters.map((p) => p.vector));
  points = starters.map((p, i) => ({ ...p, spot: spots[i] }));
  for (const e of data.sentences.experiments) {
    const b = html("button", "", e.label);
    b.onclick = () => experiment(e, b);
    $("tries").insertBefore(b, $("clear"));
  }
  for (const q of ASKS) {
    const b = html("button", "", q);
    b.onclick = () => send(q);
    $("asks").append(b);
  }
  $("wake").textContent = `Wake the JEPA (${data.megabytes} MB)`;
  if (fromFile) {
    $("wake").disabled = true;
    $("wakenote").textContent =
      "You opened this page as a file, so only the ready-made sentences work. Run “bash start.sh” to type your own.";
  }
  hello();
  inside([starters[0].text, starters[1].text]);
  new ResizeObserver(draw).observe(map);
  say(
    "jepper",
    "Ahoy! I'm Jepper. I can't tell what sentences mean on my own, so I pester the JEPA and tell you what it said. Put two sentences in \"quotes\" and I'll compare them.",
  );
}
showProvider();
