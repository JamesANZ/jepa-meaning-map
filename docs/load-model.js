// Shared by both workers: fetches a model's pieces and joins them back together.
export async function get(url) {
  const r = await fetch(url);
  if (!r.ok)
    throw Error(
      `Couldn't download ${url.split("/").pop()} (error ${r.status}).`,
    );
  return r;
}

export async function loadPieces(folder, cacheName, onProgress) {
  const at = (name) => new URL(`./${folder}/${name}`, import.meta.url).href;
  const manifest = await (await get(at("manifest.json"))).json();
  let cache = null;
  try {
    // Keep the model in the browser, so the next visit starts fast.
    for (const k of await caches.keys())
      if (k.startsWith(cacheName) && k !== cacheName + manifest.version)
        await caches.delete(k);
    cache = await caches.open(cacheName + manifest.version);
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
      onProgress(filled / manifest.bytes);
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
  onProgress(1);
  return model;
}
