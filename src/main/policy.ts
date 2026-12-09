export interface CommandPolicy {
  allowWrite: boolean
}

export interface PolicyVerdict {
  allowed: boolean
  reason?: string
  risk: 'read' | 'write' | 'destructive'
}

/**
 * 明确的破坏性命令模式。命中即拒绝，无论是否开启写操作。
 * 宁可误拦，也不要在生产服务器上执行不可逆命令。
 */
const DESTRUCTIVE_PATTERNS: Array<{ re: RegExp; label: string }> = [
  {
    // rm 同时带递归与强制（-rf / -fr / -r -f / --recursive --force 任意组合）
    re: /\brm\b(?=[^\n]*\s-[a-zA-Z]*r)(?=[^\n]*\s-f|-[a-zA-Z]*r[a-zA-Z]*f|--recursive[^\n]*--force|--force[^\n]*--recursive)/,
    label: '递归强制删除'
  },
  { re: /\bmkfs(\.\w+)?\b/, label: '格式化文件系统' },
  { re: /\bdd\b[^\n]*\bof=\/dev\/(sd|nvme|hd|vd)/, label: '直接写入块设备' },
  { re: />\s*\/dev\/(sd|nvme|hd|vd)\w*/, label: '覆盖块设备' },
  { re: /\b(shutdown|poweroff|halt|reboot)\b/, label: '关机或重启' },
  { re: /\binit\s+[06]\b/, label: '切换运行级别' },
  { re: /\b(userdel|groupdel)\b/, label: '删除用户或组' },
  { re: /\bchown\s+-R\b[^\n]*\s\/\s*$/, label: '递归改根目录属主' },
  { re: /\bchmod\s+-R\s+0?777\s+\/(\s|$)/, label: '开放根目录权限' },
  { re: /\biptables\s+-F\b|\bnft\s+flush\s+ruleset\b|\bufw\s+(disable|reset)\b/, label: '清空防火墙规则' },
  { re: /\bkill\s+-9\s+1\b|\bkillall5\b/, label: '杀死 init 进程' },
  { re: /:\s*\(\s*\)\s*\{.*\}\s*;\s*:/, label: 'fork 炸弹' },
  { re: /\bmv\s+[^\n]*\s\/dev\/null\b/, label: '覆盖为 null 设备' },
  { re: /\btruncate\s+-s\s*0\s+\/etc\//, label: '清空系统配置' },
  { re: /\b(>\s*|tee\s+)\/etc\/(passwd|shadow|fstab|sudoers)/, label: '改写关键系统文件' },
  { re: /\bchattr\s+[-+]\w*i\b/, label: '修改文件不可变属性' }
]

/** 不做修改的只读命令前缀（可带 sudo -n） */
const READ_ONLY_PATTERNS: RegExp[] = [
  /^\s*(sudo\s+-n\s+)?(cat|less|more|head|tail|grep|egrep|zgrep|awk|sed\s+-n|cut|sort|uniq|wc|tr|column|jq)\b/,
  /^\s*(sudo\s+-n\s+)?(ls|ll|la|dir|tree|pwd|stat|file|du|df|find|locate|which|whereis|type)\b/,
  /^\s*(sudo\s+-n\s+)?(ps|top|htop|atop|pgrep|pidof|free|vmstat|iostat|mpstat|sar|uptime|w|who|whoami|id|last|lastlog)\b/,
  /^\s*(sudo\s+-n\s+)?(uname|hostname|hostnamectl|uptime|lscpu|lsblk|lspci|lsusb|dmidecode|nproc|arch)\b/,
  /^\s*(sudo\s+-n\s+)?(systemctl\s+(status|is-active|is-enabled|list-units|list-unit-files|show)|service\s+\S+\s+status|journalctl)\b/,
  /^\s*(sudo\s+-n\s+)?(ss|netstat|lsof|ip\s+(a|addr|address|route|link|r)|ifconfig|nmcli\s+(dev|con\s+show)|ping|traceroute|tracepath|dig|nslookup|host|curl|wget\s+-O\s*-\s*-q\s+-O\s*-)\b/,
  /^\s*(sudo\s+-n\s+)?(docker\s+(ps|images|logs|inspect|stats|version|info)|podman\s+(ps|images|logs|inspect))\b/,
  /^\s*(sudo\s+-n\s+)?(env|printenv|date|cal|uptime|echo|printf|test|\[|true|false)\b/,
  /^\s*(sudo\s+-n\s+)?(git\s+(status|log|diff|show|branch|remote))\b/,
  /^\s*(sudo\s+-n\s+)?(crontab\s+-l|du\s+-sh|lsblk\s+-f|df\s+-h)\b/,
  /^\s*(sudo\s+-n\s+)?(openssl\s+version|certbot\s+(certificates|renew\s+--dry-run))\b/,
  /^\s*(sudo\s+-n\s+)?(mysql\s+-e|mysql\s+--execute|psql\s+-c)\b.*\b(select|show|describe|desc|explain)\b/i,
  /^\s*(sudo\s+-n\s+)?(mysqladmin|redis-cli)\s+(status|info|ping)\b/
]

const WRITE_HINT = /\b(kill|pkill|killall|systemctl\s+(start|stop|restart|reload|enable|disable|mask)|service\s+\S+\s+(start|stop|restart)|apt(-get)?\s+(install|remove|purge|upgrade|dist-upgrade)|yum\s+(install|remove|update)|dnf\s+\S+|apk\s+\S+|pip3?\s+install|npm\s+(install|i|uninstall)|docker\s+(run|rm|stop|start|restart|kill|pull|build|exec)|chmod|chown|mv|cp|ln|touch|mkdir|rmdir|rm\b|truncate|sed\s+-i|tee\b|>\s*\S|crontab\s+-e|useradd|usermod|passwd|iptables|ufw|firewall-cmd|sysctl\s+-w|echo\s+[^|]*>)/

/**
 * 判断一条命令是否允许执行。
 * 只读命令始终允许；其余需要显式开启写权限。
 */
export function assessCommand(command: string, policy: CommandPolicy): PolicyVerdict {
  const cmd = command.trim()
  if (!cmd) return { allowed: false, reason: '命令为空', risk: 'read' }

  for (const { re, label } of DESTRUCTIVE_PATTERNS) {
    if (re.test(cmd)) {
      return {
        allowed: false,
        reason: `包含破坏性操作（${label}），已被拦截`,
        risk: 'destructive'
      }
    }
  }

  // rm / mv 直接作用于根或系统关键目录
  if (touchesSystemPath(cmd)) {
    return {
      allowed: false,
      reason: '包含破坏性操作（删除系统关键目录），已被拦截',
      risk: 'destructive'
    }
  }

  // 含重定向写入、管道到 tee 都不算只读
  const redirectRe = /(^|[^0-9&])>>?(?!&)/
  const teeRe = /[\s;|&]tee([\s;|&]|$)/
  const writesFile = redirectRe.test(cmd) || teeRe.test(cmd)

  // 多段命令逐段判断，全部只读才算只读
  const segments = splitForPolicy(cmd)
  const allReadOnly =
    !writesFile &&
    segments.length > 0 &&
    segments.every((seg) => READ_ONLY_PATTERNS.some((re) => re.test(seg)))

  if (allReadOnly) return { allowed: true, risk: 'read' }

  if (!policy.allowWrite) {
    return {
      allowed: false,
      reason: '该命令可能修改服务器状态，当前为只读模式。可在设置中开启「允许写操作」。',
      risk: 'write'
    }
  }
  if (WRITE_HINT.test(cmd)) return { allowed: true, risk: 'write' }
  return { allowed: true, risk: 'write' }
}

/** rm / mv 的目标是否为根目录或系统关键目录（含其下第一层） */
function touchesSystemPath(cmd: string): boolean {
  const segments = splitForPolicy(cmd)
  const systemRoots = ['/', '/etc', '/var', '/usr', '/boot', '/home', '/sbin', '/lib', '/opt', '/root']
  for (const seg of segments) {
    const m = /^\s*(?:sudo\s+(?:-\S+\s+)*)?(?:rm|mv)\s+(.*)$/.exec(seg)
    if (!m) continue
    const args = m[1].split(/\s+/).filter((a) => !a.startsWith('-'))
    for (const arg of args) {
      const clean =
        arg
          .replace(/^["']|["']$/g, '')
          .replace(/\/\*+$/, '')
          .replace(/\/+$/, '') || '/'
      if (systemRoots.includes(clean)) return true
      // /var/www、/etc/nginx 这类关键目录的直接子项
      for (const root of systemRoots) {
        if (root === '/') continue
        if (clean.startsWith(`${root}/`)) {
          const depth = clean.slice(root.length + 1).split('/').filter(Boolean).length
          if (depth <= 1) return true
        }
      }
    }
  }
  return false
}

/** 按 ; && || | 以及换行切分，忽略引号内的分隔符 */
function splitForPolicy(cmd: string): string[] {
  const out: string[] = []
  let buf = ''
  let quote: '"' | "'" | null = null
  for (let i = 0; i < cmd.length; i += 1) {
    const ch = cmd[i]
    if (quote) {
      buf += ch
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      buf += ch
      continue
    }
    if (ch === '|' && cmd[i + 1] === '|') {
      out.push(buf)
      buf = ''
      i += 1
      continue
    }
    if (ch === '&' && cmd[i + 1] === '&') {
      out.push(buf)
      buf = ''
      i += 1
      continue
    }
    if (ch === ';' || ch === '|' || ch === '\n') {
      out.push(buf)
      buf = ''
      continue
    }
    buf += ch
  }
  out.push(buf)
  return out.map((s) => s.trim()).filter(Boolean)
}
