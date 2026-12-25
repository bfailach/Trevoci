// Reads from Ollama's log where the last loaded model runs.

/**
 * layers: [on the graphics card, in all] of the main model, or null if unknown.
 * lines: the log lines that this was read from, for a report.
 */
export function placement(log) {
  const lines = log.split(/\r?\n/);
  const devices = lines.filter((line) => line.includes("inference compute")).slice(-3);
  // Every load begins with a "loading model" line of the server.
  const start = lines.findLastIndex((line) => /load_model: loading model/.test(line));
  const load = start < 0 ? [] : lines.slice(start).filter((line) => /layers to GPU|(model|KV|compute) buffer size/.test(line));
  const counts = load.flatMap((line) => {
    const found = line.match(/offloaded (\d+)\/(\d+) layers to GPU/);
    return found ? [[Number(found[1]), Number(found[2])]] : [];
  });
  // The helper model loads with the main one and has far fewer layers.
  const layers = counts.length ? counts.reduce((most, count) => (count[1] >= most[1] ? count : most)) : null;
  return { layers, lines: [...devices, ...load].map((line) => line.trim()) };
}
