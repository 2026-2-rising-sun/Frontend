export const managedBy = 'shoppinglive-frontend-local'

// 외부 Deployment와 그 데이터는 건드리지 않는다. 다시 켤 때 apply가 replicas=1로 복원한다.
export function shouldSuspendLive(
  deployment: {
    metadata?: { labels?: Record<string, string> }
    spec?: { replicas?: number }
  } | null,
) {
  return (
    deployment?.metadata?.labels?.['app.kubernetes.io/managed-by'] === managedBy &&
    (deployment.spec?.replicas ?? 1) > 0
  )
}
