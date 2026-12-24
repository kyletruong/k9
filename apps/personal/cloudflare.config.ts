import { bindings, defineConfig } from 'cf/config'

export default defineConfig({
  worker: {
    compatibilityDate: '2026-09-08',
    domains: ['k9.dev'],
    entrypoint: 'src/server.ts',
    env: {
      FONTS: bindings.kv({
        id: 'a6bada4604014a3cb884f0b61c6a4397',
      }),
    },
    name: 'personal',
    observability: {
      logs: {
        enabled: true,
      },
      traces: {
        enabled: true,
      },
    },
    previewUrls: true,
    workersDev: false,
  },
})
