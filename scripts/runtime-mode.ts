import { loadEnv } from 'vite'
import { fileURLToPath } from 'node:url'
import { resolveLiveEnabled } from '../src/app/liveMode.ts'

export const frontendRoot = fileURLToPath(new URL('../', import.meta.url))

// Vite와 같은 우선순위: 쉘 > .env.development.local > .env.development > .env.local > .env.
export function localLiveEnabled(root = frontendRoot) {
  return resolveLiveEnabled(loadEnv('development', root, 'VITE_').VITE_LIVE_ENABLED)
}
