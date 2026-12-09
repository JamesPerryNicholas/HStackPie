import { safeStorage } from 'electron'

/**
 * 配置文件里的密码和 API Key 用系统自带的加密保存（Windows 上是 DPAPI，
 * 绑定当前 Windows 账号）。文件被拷走、或换个账号打开，都解不开。
 * 内存里仍是明文，只有写盘时加密、读盘时解密。
 */
const PREFIX = 'enc:v1:'

export const isEncrypted = (v: unknown): boolean => typeof v === 'string' && v.startsWith(PREFIX)

export function canEncrypt(): boolean {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

/** 加密一个值；空值或系统不支持加密时原样返回 */
export function sealSecret(v: string | undefined): string | undefined {
  if (!v || isEncrypted(v) || !canEncrypt()) return v
  return PREFIX + safeStorage.encryptString(v).toString('base64')
}

/**
 * 解密一个值；不是密文就原样返回。
 * 解不开（换了电脑/账号）时保留密文不丢弃：连接会失败，重新填写密码即可，
 * 但不会因为一次解密失败就把文件里的密文覆盖掉。
 */
export function openSecret(v: string | undefined): string | undefined {
  if (!v || !isEncrypted(v) || !canEncrypt()) return v
  try {
    return safeStorage.decryptString(Buffer.from(v.slice(PREFIX.length), 'base64'))
  } catch {
    return v
  }
}

/** 对象里指定的字段逐个加/解密，返回新对象，不改原对象 */
export function mapSecrets<T extends object>(
  obj: T,
  keys: ReadonlyArray<keyof T>,
  fn: (v: string | undefined) => string | undefined
): T {
  const out = { ...obj }
  for (const k of keys) {
    const v = out[k]
    if (typeof v === 'string') (out as Record<keyof T, unknown>)[k] = fn(v)
  }
  return out
}
