export function requireEnvPassword(name: string, minLength: number) {
  const value = process.env[name] ?? "";
  if (value.length < minLength) {
    throw new Error(`${name} must be set and at least ${minLength} characters.`);
  }
  return value;
}
