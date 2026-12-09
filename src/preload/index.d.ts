import type { HStackPieApi } from './index'

declare global {
  interface Window {
    api: HStackPieApi
  }
}
