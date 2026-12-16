interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string
  /** 토스 결제위젯 공개키(`test_gck_`). 값은 저장소에 넣지 않는다. */
  readonly VITE_TOSS_WIDGET_CLIENT_KEY?: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}
