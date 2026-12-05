/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// 개발 중에는 API 요청만 서버(기본 8787)로 넘긴다 — 서버를 안 띄우면 단독 모드로 동작
const API_TARGET = loadEnvTarget()
function loadEnvTarget() {
  // @types/node 없이도 동작하도록 안전하게 읽는다
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
  return env?.VITE_API_TARGET ?? 'http://127.0.0.1:8787'
}

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: true },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['src/test/setup.ts'],
  },
})
