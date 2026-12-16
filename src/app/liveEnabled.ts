import { resolveLiveEnabled } from './liveMode'

/** 로컬 쇼핑은 Live 없이 시작하고 기존 배포 빌드는 방송 기능을 유지한다. */
export const liveEnabled = resolveLiveEnabled(
  import.meta.env.VITE_LIVE_ENABLED,
  import.meta.env.PROD,
)
