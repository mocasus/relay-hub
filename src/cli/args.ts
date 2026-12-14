export interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

const SHORT_ALIASES: Record<string, string> = {
  w: 'workspace',
  h: 'help',
  v: 'version',
  p: 'port',
  u: 'url',
  t: 'token',
};

const BOOLEAN_FLAGS = new Set([
  'json',
  'no-color',
  'no-embedded',
  'no-gui',
  'open',
  'help',
  'version',
  'now',
  'raw',
  'force',
  'wipe',
  'include-failed',
  'prereleases',
  'draft',
  'auto-publish',
  'no-route',
]);

export function parseCliArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }

    if (arg.startsWith('--')) {
      const body = arg.slice(2);
      const eqIdx = body.indexOf('=');
      if (eqIdx > 0) {
        const key = body.slice(0, eqIdx);
        const val = body.slice(eqIdx + 1);
        flags[key] = val;
        continue;
      }
      if (BOOLEAN_FLAGS.has(body)) {
        flags[body] = true;
        continue;
      }
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('-')) {
        flags[body] = next;
        i += 1;
      } else {
        flags[body] = true;
      }
      continue;
    }

    if (arg.startsWith('-') && arg.length === 2) {
      const shortKey = arg.slice(1);
      const key = SHORT_ALIASES[shortKey] ?? shortKey;
      if (BOOLEAN_FLAGS.has(key)) {
        flags[key] = true;
        continue;
      }
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('-')) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
      continue;
    }

    positionals.push(arg);
  }

  return { positionals, flags };
}

export function getStringFlag(flags: ParsedArgs['flags'], ...names: string[]): string | undefined {
  for (const name of names) {
    const val = flags[name];
    if (typeof val === 'string' && val.trim().length > 0) return val.trim();
  }
  return undefined;
}

export function getBoolFlag(flags: ParsedArgs['flags'], ...names: string[]): boolean {
  for (const name of names) {
    const val = flags[name];
    if (val === true) return true;
    if (typeof val === 'string' && ['1', 'true', 'yes'].includes(val.toLowerCase())) return true;
  }
  return false;
}

export function getIntFlag(flags: ParsedArgs['flags'], ...names: string[]): number | undefined {
  const raw = getStringFlag(flags, ...names);
  if (raw === undefined) return undefined;
  const num = Number(raw);
  return Number.isFinite(num) ? Math.trunc(num) : undefined;
}
