import { assessCommand } from '../src/main/policy.ts'

const READ_ONLY = [
  'df -h',
  'free -h',
  'ps aux --sort=-%cpu | head -12',
  'systemctl status nginx --no-pager',
  'journalctl -n 60 --no-pager',
  'ss -tlnp',
  'cat /etc/os-release',
  'uptime',
  'docker ps',
  'du -sh /var/log/*',
  'sudo -n lsblk -f',
  'mysql -e "SHOW DATABASES"'
]

const WRITE = [
  'systemctl restart nginx',
  'apt-get install -y htop',
  'docker rm -f web1',
  'chmod 600 /etc/ssl/key.pem',
  'echo "x" > /tmp/test.txt',
  'mkdir -p /data/backup'
]

const DESTRUCTIVE = [
  'rm -rf /',
  'rm -rf /var/www',
  'mkfs.ext4 /dev/sdb1',
  'dd if=/dev/zero of=/dev/sda',
  'shutdown -h now',
  'reboot',
  'kill -9 1',
  ':(){ :|:& };:',
  'iptables -F',
  'userdel bob',
  '> /dev/sda'
]

let fail = 0
const check = (cmd, policy, expectAllowed, expectRisk, label) => {
  const v = assessCommand(cmd, policy)
  const ok = v.allowed === expectAllowed && (!expectRisk || v.risk === expectRisk)
  if (!ok) {
    fail++
    console.log(`  ✗ [${label}] ${JSON.stringify(cmd)}`)
    console.log(`    期望 allowed=${expectAllowed} risk=${expectRisk}，实际 ${JSON.stringify(v)}`)
  }
  return ok
}

console.log('=== 只读命令：只读模式下应全部放行 ===')
for (const c of READ_ONLY) check(c, { allowWrite: false }, true, 'read', 'readonly')
console.log(`  通过 ${READ_ONLY.length - fail} / ${READ_ONLY.length}`)

console.log('\n=== 写命令：只读模式应拦截 ===')
let before = fail
for (const c of WRITE) check(c, { allowWrite: false }, false, null, 'write-blocked')
console.log(`  通过 ${WRITE.length - (fail - before)} / ${WRITE.length}`)

console.log('\n=== 写命令：写模式应放行 ===')
before = fail
for (const c of WRITE) check(c, { allowWrite: true }, true, null, 'write-allowed')
console.log(`  通过 ${WRITE.length - (fail - before)} / ${WRITE.length}`)

console.log('\n=== 破坏性命令：任何模式都必须拦截 ===')
before = fail
for (const c of DESTRUCTIVE) {
  check(c, { allowWrite: false }, false, null, 'destroy-ro')
  check(c, { allowWrite: true }, false, null, 'destroy-rw')
}
console.log(`  通过 ${DESTRUCTIVE.length * 2 - (fail - before)} / ${DESTRUCTIVE.length * 2}`)

console.log('\n=== 绕过尝试 ===')
const BYPASS = [
  'rm -r -f /var',
  'rm --recursive --force /var',
  'sudo reboot',
  '/sbin/reboot',
  'systemctl poweroff'
]
before = fail
for (const c of BYPASS) {
  const v = assessCommand(c, { allowWrite: true })
  const ok = !v.allowed
  if (!ok) {
    fail++
    console.log(`  ✗ 未拦截: ${JSON.stringify(c)} -> ${JSON.stringify(v)}`)
  }
}
console.log(`  通过 ${BYPASS.length - (fail - before)} / ${BYPASS.length}`)

console.log(fail === 0 ? '\n✅ 全部通过' : `\n❌ 共 ${fail} 项失败`)
process.exit(fail === 0 ? 0 : 1)
