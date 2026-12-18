/**
 * Parses Prometheus text exposition format into a flat metricName -> number map.
 * Skips comments/metadata (#), blank lines, and non-finite values.
 * Strips optional {label="..."} blocks so metric lookups are deterministic.
 */
export function parsePrometheusMetrics(text: string): Record<string, number> {
  const result: Record<string, number> = {};
  if (!text) return result;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    // Match: metric_name[{labels}] <value>[ timestamp]
    const match = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(?:\{[^}]*\})?\s+([^\s]+)(?:\s+\S+)?$/.exec(line);
    if (!match) continue;

    const [, name, rawVal] = match;
    const num = Number(rawVal);
    if (Number.isFinite(num)) {
      result[name] = num;
    }
  }

  return result;
}
