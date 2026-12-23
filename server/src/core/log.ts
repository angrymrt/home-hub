const secrets = new Set<string>();

export function registerSecret(value: string): void {
  if (value.length >= 6) secrets.add(value);
}

export function redact(text: string): string {
  let result = text;
  for (const secret of secrets) result = result.replaceAll(secret, '[secret]');
  return result;
}

export function log(message: string): void {
  console.log(`${new Date().toISOString()} ${redact(message)}`);
}
