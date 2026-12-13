let env: Record<string, string> = {};

export function setEnv(nextEnv: Record<string, string>) {
  env = nextEnv;
}

export function getEnv(): Record<string, string> {
  return env;
}

export function toEnvRecord(envObj: unknown): Record<string, string> {
  if (!envObj || typeof envObj !== 'object') {
    return {};
  }

  const result: Record<string, string> = {};

  for (const [key, val] of Object.entries(envObj)) {
    if (typeof val === 'string') {
      result[key] = val;
    } else if (val !== undefined && val !== null) {
      result[key] = String(val);
    }
  }

  return result;
}
