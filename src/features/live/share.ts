export type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed'

type ShareTarget = { share?: (data: { title: string; url: string }) => Promise<void>; clipboard?: { writeText: (text: string) => Promise<void> } }

/** Web Share 로 공유하고, 지원하지 않거나 실패하면 링크를 복사한다. 사용자가 공유창을 닫으면 복사하지 않는다. */
export async function shareBroadcast(data: { title: string; url: string }, target: ShareTarget = navigator): Promise<ShareResult> {
  if (target.share) {
    try { await target.share(data); return 'shared' }
    catch (error) { if ((error as { name?: string } | null)?.name === 'AbortError') return 'cancelled' }
  }
  try {
    if (!target.clipboard) return 'failed'
    await target.clipboard.writeText(data.url)
    return 'copied'
  } catch { return 'failed' }
}
