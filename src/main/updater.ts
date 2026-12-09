import { app, BrowserWindow } from 'electron'
import updaterPkg from 'electron-updater'
import type { UpdateStatus } from '../shared/types'

// electron-updater 是 CommonJS 包，ESM 下要这样取
const { autoUpdater } = updaterPkg

const FIRST_CHECK_DELAY_MS = 8_000
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000

let status: UpdateStatus = { state: 'idle', current: app.getVersion() }
let started = false

function emit(next: Partial<UpdateStatus>): void {
  status = { ...status, ...next, current: app.getVersion() }
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send('update:status', status)
  }
}

export function getUpdateStatus(): UpdateStatus {
  return status
}

/** 只有安装版才能自动更新；开发模式和免安装目录（win-unpacked）里都不可用 */
function canUpdate(): boolean {
  if (!app.isPackaged) return false
  return !/[\\/]win-unpacked[\\/]/i.test(app.getPath('exe'))
}

export async function checkForUpdates(): Promise<UpdateStatus> {
  if (!canUpdate()) {
    emit({ state: 'disabled', message: app.isPackaged ? '当前是免安装版，安装后才能自动更新' : '开发模式不检查更新' })
    return status
  }
  if (status.state === 'checking' || status.state === 'downloading' || status.state === 'ready') return status
  try {
    emit({ state: 'checking', message: undefined })
    await autoUpdater.checkForUpdates()
  } catch (err) {
    emit({ state: 'error', message: err instanceof Error ? err.message : String(err) })
  }
  return status
}

export function installUpdate(): void {
  if (status.state !== 'ready') return
  // 静默安装后自动重新打开
  setImmediate(() => autoUpdater.quitAndInstall(true, true))
}

export function startAutoUpdate(): void {
  if (started) return
  started = true
  if (!canUpdate()) {
    emit({ state: 'disabled', message: app.isPackaged ? '当前是免安装版，安装后才能自动更新' : '开发模式不检查更新' })
    return
  }
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('update-available', (info) => emit({ state: 'downloading', version: info.version, percent: 0 }))
  autoUpdater.on('update-not-available', () => emit({ state: 'none', version: undefined, checkedAt: Date.now() }))
  autoUpdater.on('download-progress', (p) => emit({ state: 'downloading', percent: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', (info) => emit({ state: 'ready', version: info.version, percent: 100 }))
  autoUpdater.on('error', (err) => emit({ state: 'error', message: err?.message ?? String(err) }))

  setTimeout(() => void checkForUpdates(), FIRST_CHECK_DELAY_MS)
  setInterval(() => void checkForUpdates(), CHECK_INTERVAL_MS)
}
