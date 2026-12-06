/** 로컬 쇼핑은 Live 없이 시작하고 기존 배포 빌드는 방송 기능을 유지한다. */
export const liveEnabled = import.meta.env.VITE_LIVE_ENABLED === undefined
  ? import.meta.env.PROD
  : import.meta.env.VITE_LIVE_ENABLED === 'true'
