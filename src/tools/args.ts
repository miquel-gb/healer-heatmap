/** Tiny `--name value` argument helpers for the CLI tools. */
export function argString(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

export function argNumber(args: string[], name: string): number | undefined {
  const v = Number(argString(args, name));
  return Number.isFinite(v) ? v : undefined;
}

export function requireNumber(args: string[], name: string): number {
  const v = argNumber(args, name);
  if (v === undefined) throw new Error(`Missing ${name} <number>`);
  return v;
}

export function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000); // truncated, like the website
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
