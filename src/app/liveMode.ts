export function resolveLiveEnabled(value: string | undefined, production = false): boolean {
  return value === undefined ? production : value === 'true'
}
