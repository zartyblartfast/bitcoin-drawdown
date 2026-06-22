/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the bitcoin-card HTTP API (the only source of Bitcoin metrics). */
  readonly VITE_BITCOIN_CARD_API?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
