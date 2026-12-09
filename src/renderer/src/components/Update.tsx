import React, { useEffect, useState } from 'react'
import { CheckCircle2, Download, Loader2, RefreshCw, RotateCw, AlertCircle, X } from 'lucide-react'
import type { UpdateStatus } from '../../../shared/types'

/** 订阅主进程推送的更新状态 */
export function useUpdateStatus(): UpdateStatus | null {
  const [status, setStatus] = useState<UpdateStatus | null>(null)
  useEffect(() => {
    let alive = true
    window.api.update
      .status()
      .then((s) => alive && setStatus(s))
      .catch(() => undefined)
    const off = window.api.update.onStatus((s) => setStatus(s))
    return () => {
      alive = false
      off()
    }
  }, [])
  return status
}

export function checkUpdate(): void {
  window.api.update.check().catch(() => undefined)
}

export function installUpdate(): void {
  window.api.update.install().catch(() => undefined)
}

/** 设置 → 关于 里的版本与更新行 */
export function UpdateControl({ status }: { status: UpdateStatus | null }): React.JSX.Element {
  const s = status
  const state = s?.state ?? 'idle'
  let text: React.ReactNode = null
  let cls = ''
  if (state === 'checking') text = (<><Loader2 size={12} className="spin" /> 正在检查…</>)
  else if (state === 'none') { text = (<><CheckCircle2 size={12} /> 已是最新版本</>); cls = 'ok' }
  else if (state === 'downloading')
    text = (<><Download size={12} /> 正在下载 {s?.version} · {s?.percent ?? 0}%</>)
  else if (state === 'ready') { text = (<><CheckCircle2 size={12} /> {s?.version} 已下载好</>); cls = 'ok' }
  else if (state === 'error') { text = (<><AlertCircle size={12} /> 检查失败</>); cls = 'err' }
  else if (state === 'disabled') text = s?.message ?? '无法自动更新'

  return (
    <div className="upd-control">
      {text && (
        <span className={`upd-state ${cls}`} title={state === 'error' ? s?.message : undefined}>
          {text}
        </span>
      )}
      {state === 'ready' ? (
        <button className="btn primary sm" onClick={installUpdate}>
          <RotateCw size={12} /> 重启并更新
        </button>
      ) : (
        <button
          className="btn sm"
          onClick={checkUpdate}
          disabled={state === 'checking' || state === 'downloading' || state === 'disabled'}
        >
          <RefreshCw size={12} /> 检查更新
        </button>
      )}
    </div>
  )
}

/** 新版本下载好后，在右下角常驻提示，直到用户处理 */
export function UpdateBanner(): React.JSX.Element | null {
  const status = useUpdateStatus()
  const [dismissed, setDismissed] = useState<string | null>(null)
  if (!status || status.state !== 'ready' || !status.version || dismissed === status.version) return null
  return (
    <div className="upd-banner" role="status">
      <Download size={15} className="upd-banner-icon" />
      <div className="upd-banner-text">
        <strong>新版本 {status.version} 已准备好</strong>
        <span>重启即可完成更新，或下次关闭时自动安装</span>
      </div>
      <button className="btn primary sm" onClick={installUpdate}>
        重启更新
      </button>
      <button
        className="icon-btn upd-banner-close"
        onClick={() => setDismissed(status.version ?? null)}
        aria-label="稍后"
        title="稍后"
      >
        <X size={13} />
      </button>
    </div>
  )
}
