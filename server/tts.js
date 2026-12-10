const GOOGLE_TTS_URL = "https://translate.google.com/translate_tts";
const MAX_TEXT_LENGTH = 280;
const MAX_CACHE_ENTRIES = 256;

/**
 * Server-side speech synthesis for dynamic narration (player names, night
 * results). Recorded clips still handle the fixed phase cues; this fills the
 * gap when a device has no system voices, which is common on Linux/Chromium.
 *
 * The provider is optional: if the machine has no internet, synthesize()
 * returns null and the browser falls back to its own speech synthesis or a
 * recorded generic result clip.
 */
export function createTtsService({ logger = console, fetchImpl = globalThis.fetch, enabled = process.env.TTS !== "0" } = {}) {
  const cache = new Map(); // text -> { buffer, contentType }
  const inFlight = new Map();
  let warned = false;

  async function synthesize(rawText) {
    const text = normalizeText(rawText);
    if (!enabled || !text || typeof fetchImpl !== "function") return null;
    if (cache.has(text)) return cache.get(text);
    if (inFlight.has(text)) return inFlight.get(text);

    const job = fetchSpeech(text)
      .then((result) => {
        if (result) remember(text, result);
        return result;
      })
      .catch((error) => {
        if (!warned) {
          warned = true;
          logger.warn?.("Server speech synthesis unavailable; using browser/clip fallback.", error?.message || error);
        }
        return null;
      })
      .finally(() => inFlight.delete(text));
    inFlight.set(text, job);
    return job;
  }

  async function fetchSpeech(text) {
    const url = new URL(GOOGLE_TTS_URL);
    url.searchParams.set("ie", "UTF-8");
    url.searchParams.set("client", "tw-ob");
    url.searchParams.set("tl", "en");
    url.searchParams.set("q", text);

    const res = await fetchImpl(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
        Referer: "https://translate.google.com/",
      },
      signal: AbortSignal.timeout?.(6000),
    });
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.startsWith("audio/")) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length < 1000) return null;
    return { buffer, contentType };
  }

  function remember(text, result) {
    cache.set(text, result);
    while (cache.size > MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }

  return {
    enabled: Boolean(enabled),
    synthesize,
    get cacheSize() {
      return cache.size;
    },
  };
}

export function normalizeText(rawText) {
  if (typeof rawText !== "string") return "";
  // eslint-disable-next-line no-control-regex -- Remove control characters before speech synthesis.
  return rawText.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_TEXT_LENGTH);
}
