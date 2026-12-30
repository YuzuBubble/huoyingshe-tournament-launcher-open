#!/usr/bin/env bash
# UTF-8 / LF. The packager appends a gzipped tar archive after the final marker.
set -euo pipefail
unset NODE_OPTIONS NODE_PATH NODE_USE_ENV_PROXY
umask 077
digest=__PAYLOAD_SHA256__
machine=__MACHINE__
name=hys-server
base=/opt/$name
config=/etc/$name/server.env
data=/var/lib/$name
backups=/var/backups/$name
service=$name.service
unit=/etc/systemd/system/$service
tool=/usr/local/bin/$name
node=$base/current/runtime/node
marker=huoyingshe-offline-server-v1
port=8787
host=0.0.0.0
code=
mode=auto
custom=0
wizard=0
tmp=
previous=
was_active=0
was_enabled=0
rollback=0
restore_dir=
restore_live=0
restore_stopped=0
set_host=0
set_port=0
set_code=0

# Terminal styling (auto-disabled when non-TTY or NO_COLOR is set)
if [[ -t 1 && ! -v NO_COLOR ]]; then
  C_RESET=$'\033[0m'
  C_BOLD=$'\033[1m'
  C_DIM=$'\033[2m'
  C_BLUE=$'\033[38;5;33m'
  C_GREEN=$'\033[38;5;35m'
  C_YELLOW=$'\033[38;5;214m'
  C_RED=$'\033[38;5;196m'
  C_CYAN=$'\033[38;5;38m'
else
  C_RESET='' C_BOLD='' C_DIM='' C_BLUE='' C_GREEN='' C_YELLOW='' C_RED='' C_CYAN=''
fi

die() { printf '%s错误：%s%s\n' "$C_RED$C_BOLD" "$*" "$C_RESET" >&2; exit 1; }
info() { printf '%s▸%s %s\n' "$C_BLUE" "$C_RESET" "$*"; }
ok() { printf '%s✓%s %s\n' "$C_GREEN$C_BOLD" "$C_RESET" "$*"; }
warn() { printf '%s⚠%s %s\n' "$C_YELLOW$C_BOLD" "$C_RESET" "$*"; }
banner() {
  printf '\n%s╭──────────────────────────────────────────────────────────╮%s\n' "$C_BLUE" "$C_RESET"
  printf '%s│%s  %s火影社赛事服务端%s  %sLinux %s · 离线一键部署%s\n' "$C_BLUE" "$C_RESET" "$C_BOLD" "$C_RESET" "$C_DIM" "$machine" "$C_RESET"
  printf '%s╰──────────────────────────────────────────────────────────╯%s\n' "$C_BLUE" "$C_RESET"
}
exists() { [[ -e $1 || -L $1 ]]; }

usage() {
  banner
  cat <<'HELP'

常用部署命令（首次安装或原地升级）：
  sudo bash 安装包.run                        一键安装或升级（默认 0.0.0.0:8787）
  sudo bash 安装包.run --wizard               新手交互式引导安装（3 步选好访问方式与邀请码）
  sudo bash 安装包.run --port 8788 --local    自选端口，仅监听本机供 Nginx/Caddy HTTPS 反代
  sudo bash 安装包.run --code HYS2026         指定固定注册邀请码
  sudo bash 安装包.run --open                 开放注册（无需注册邀请码）
  bash 安装包.run --extract ./hys             仅解包查看，不安装、不启动

安装后的日常管理命令（无需再找 .run 文件）：
  sudo hys-server status                      查看运行状态、访问地址、邀请码与发群文案
  sudo hys-server doctor                      一键体检（服务、健康检查、数据库、空间、防火墙提示）
  sudo hys-server config                      交互式修改端口、注册邀请码或本机反代模式
  sudo hys-server proxy-config [域名]         生成 Nginx / Caddy HTTPS 反向代理配置模板
  sudo hys-server backup                      在线热备份数据库（自动 PRAGMA quick_check 校验）
  sudo hys-server restore                     从历史备份安全恢复数据库（恢复前自动预备份）
  sudo hys-server logs                        查看近期服务运行日志
  sudo hys-server start|stop|restart          启动 / 停止 / 重启服务
  sudo hys-server uninstall                   移除程序与服务（完整保留数据库与备份）

说明：
  · 安装包内置 Node.js 24、SQLite、网页与 577 张本地 BP 图，无需 npm 或外网图床。
  · 升级自动保留现有配置和数据；若新版本启动自检失败会自动回滚到旧版。
  · 本工具不会自动修改防火墙或云安全组；公网正式办赛建议配合 HTTPS 反代访问。
HELP
}

select_release() {
  ln -s -- "$1" "$base/.link-$$" || return 1
  mv -Tf -- "$base/.link-$$" "$base/current"
}

finish() {
  local rc=$?
  trap - EXIT INT TERM
  set +e
  if (( restore_stopped )); then
    if (( restore_live )); then
      if ! systemctl stop "$service" || ! mv -fT -- "$restore_dir/original" "$data/ninja.sqlite"; then
        warn "恢复未完成，请保留 $restore_dir 和预备份，检查服务状态" >&2
        exit 1
      fi
      rm -f -- "$data/ninja.sqlite-wal" "$data/ninja.sqlite-shm"
    fi
    systemctl start "$service" && healthy && warn '已重新启动原数据库。' >&2 ||
      warn '原数据库已保留，请检查服务日志。' >&2
  fi
  if [[ -n $restore_dir ]]; then rm -rf -- "$restore_dir"; fi
  if (( rollback )); then
    warn '部署未通过验证，正在自动恢复原状态…' >&2
    systemctl stop "$service" >/dev/null 2>&1
    if (( ! was_enabled )); then systemctl disable "$service" >/dev/null 2>&1; fi
    if [[ -n $previous ]]; then
      if select_release "$previous"; then
        if (( was_active )); then
          systemctl start "$service" && healthy && ok '旧版本已自动恢复正常运行。' >&2 ||
            warn '旧服务未能恢复，请运行 sudo hys-server logs 查看日志。' >&2
        fi
      else
        warn "原程序仍在 $previous，请检查磁盘空间与服务状态。" >&2
      fi
    else
      warn '配置和数据已保留。请排查后重新运行安装包。' >&2
    fi
  fi
  if [[ -n $tmp && -d $tmp ]]; then rm -rf -- "$tmp"; fi
  exit "$rc"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

extract() {
  local folder=$1 first actual
  first=$(LC_ALL=C awk '/^__HYS_ARCHIVE_BELOW__$/ { print NR+1; exit }' "$0")
  [[ $first =~ ^[0-9]+$ && $digest =~ ^[a-f0-9]{64}$ ]] || die '安装包格式无效'
  tail -n "+$first" -- "$0" > "$tmp/archive.tar.gz"
  actual=$(sha256sum < "$tmp/archive.tar.gz")
  [[ ${actual%% *} == "$digest" ]] || die '安装包 SHA-256 校验失败，文件可能下载不完整，请重新下载'
  mkdir -p -- "$folder"
  (umask 022; tar -xzf "$tmp/archive.tar.gz" --no-same-owner --no-same-permissions -C "$folder")
  [[ -f $folder/runtime/node && -f $folder/server/index.mjs && -f $folder/dist/index.html ]] ||
    die '安装包缺少运行时、服务端或网页文件'
  chmod -R a+rX,go-w "$folder"
  chmod 755 "$folder/runtime/node" "$folder"
  # Reuse the plain text part as the service manager. Never copy the archive twice.
  head -n "$((first-2))" -- "$0" > "$folder/hys-server"
  chmod 755 "$folder/hys-server"
}

validate() {
  [[ $port =~ ^[1-9][0-9]{3,4}$ ]] && (( port >= 1024 && port <= 65535 )) ||
    die '端口应为 1024 到 65535 之间的整数'
  [[ $host == 0.0.0.0 || $host == 127.0.0.1 ]] || die 'HOST 仅支持 0.0.0.0 或 127.0.0.1'
  [[ -z $code || $code =~ ^[a-zA-Z0-9_-]{4,32}$ ]] || die '邀请码须为 4 至 32 位字母、数字、下划线或短横线'
}

read_config() {
  # Do not execute a systemd EnvironmentFile in the shell.
  local key value
  host=0.0.0.0
  port=8787
  code=
  while IFS='=' read -r key value || [[ -n $key ]]; do
    case $key in
      HOST) host=$value ;;
      PORT) port=$value ;;
      PUBLIC_REGISTRATION_CODE) code=$value ;;
    esac
  done < "$config"
  validate
}

write_config() {
  local proxy=
  if [[ $host == 127.0.0.1 ]]; then proxy=loopback; fi
  local pending
  pending=$(mktemp "${config%/*}/.server.env.XXXXXXXX")
  if [[ -f $config ]]; then
    awk '!/^(NODE_ENV|HOST|PORT|TRUST_PROXY|PUBLIC_REGISTRATION_CODE)=/' "$config" > "$pending"
  fi
  cat >> "$pending" <<ENV
NODE_ENV=production
HOST=$host
PORT=$port
TRUST_PROXY=$proxy
PUBLIC_REGISTRATION_CODE=$code
ENV
  mv -fT -- "$pending" "$config"
}

port_free() {
  local bin=$1 p=$2 h=$3
  "$bin" - "$p" "$h" <<'JS' 2>/dev/null
const server = require('node:net').createServer();
server.once('error', () => { process.exitCode = 1; });
server.listen(Number(process.argv[2]), process.argv[3], () => server.close());
JS
}

find_next_free_port() {
  local bin=$1 start=$2 h=$3 candidate
  for (( candidate = start + 1; candidate <= start + 25 && candidate <= 65535; candidate++ )); do
    if port_free "$bin" "$candidate" "$h"; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  return 1
}

healthy() {
  "$node" --no-warnings - "$port" <<'JS'
const http = require('node:http');
let retries = 30;
function check() {
  const request = http.get({ hostname:'127.0.0.1', port:process.argv[2], path:'/api/health', timeout:1000 }, response => {
    let data = '';
    response.on('data', chunk => { data += chunk; });
    response.on('end', () => {
      try {
        const health = JSON.parse(data);
        if (response.statusCode === 200 && health.ok && typeof health.registrationCodeRequired === 'boolean') return;
      } catch {}
      process.exitCode = 1;
    });
  });
  request.on('timeout', () => request.destroy(new Error('timeout')));
  request.on('error', () => {
    if (--retries) setTimeout(check, 300);
    else process.exitCode = 1;
  });
}
check();
JS
  local rc=$?
  (( rc == 0 )) && systemctl is-active --quiet "$service"
}

firewall_hint() {
  if [[ $host != 0.0.0.0 ]]; then return 0; fi
  if command -v ufw >/dev/null 2>&1; then
    local st
    st=$(ufw status 2>/dev/null || true)
    if [[ $st == *"Status: active"* && $st != *"$port/tcp"* && $st != *"$port "* ]]; then
      warn "检测到本机 UFW 防火墙已开启且未发现 $port 放行规则。如需放行可执行："
      printf '    %ssudo ufw allow %s/tcp%s\n' "$C_CYAN" "$port" "$C_RESET"
    fi
  elif command -v firewall-cmd >/dev/null 2>&1 && systemctl is-active --quiet firewalld 2>/dev/null; then
    if ! firewall-cmd --query-port="${port}/tcp" >/dev/null 2>&1; then
      warn "检测到 firewalld 已开启且未放行 $port/tcp。如需放行可执行："
      printf '    %ssudo firewall-cmd --permanent --add-port=%s/tcp && sudo firewall-cmd --reload%s\n' "$C_CYAN" "$port" "$C_RESET"
    fi
  fi
}

show_access() {
  local first_ip
  first_ip=$("$node" - <<'JS'
const list = Object.values(require('node:os').networkInterfaces()).flat()
  .filter(i => i && !i.internal && i.family === 'IPv4');
if (list.length) console.log(list[0].address);
JS
  )
  printf '\n%s┌─ 访问与发群信息 ─────────────────────────────────────────┐%s\n' "$C_GREEN" "$C_RESET"
  printf '  %s本机地址%s    http://127.0.0.1:%s\n' "$C_DIM" "$C_RESET" "$port"
  if [[ $host == 0.0.0.0 ]]; then
    "$node" - "$port" <<'JS'
for (const item of Object.values(require('node:os').networkInterfaces()).flat()) {
  if (item && !item.internal && item.family === 'IPv4') {
    console.log('  网卡地址    http://' + item.address + ':' + process.argv[2]);
  }
}
JS
    printf '  %s公网提示%s    云主机请将 IP 替换为控制台里的【公网 IP】，并放行安全组 TCP %s\n' "$C_DIM" "$C_RESET" "$port"
  else
    printf '  %s监听模式%s    仅本机回环（请配置 Nginx / Caddy 反代指向 http://127.0.0.1:%s）\n' "$C_DIM" "$C_RESET" "$port"
    printf '  %s反代模板%s    运行 sudo hys-server proxy-config 查看现成配置\n' "$C_DIM" "$C_RESET"
  fi
  printf '  %s注册邀请码%s  %s%s%s\n' "$C_DIM" "$C_RESET" "$C_BOLD$C_CYAN" "${code:-已开放注册（无需邀请码）}" "$C_RESET"
  printf '%s└──────────────────────────────────────────────────────────┘%s\n' "$C_GREEN" "$C_RESET"

  printf '\n%s可直接复制到选手群的开赛通知：%s\n' "$C_BOLD" "$C_RESET"
  printf '  【火影社赛事入口】\n'
  if [[ $host == 0.0.0.0 ]]; then
    printf '  比赛网址：http://%s:%s/  （云主机请把此处换成公网 IP 或 HTTPS 域名）\n' "${first_ip:-你的公网IP}" "$port"
  else
    printf '  比赛网址：https://你的域名/  （请填写你的反代域名）\n'
  fi
  if [[ -n $code ]]; then
    printf '  注册邀请码：%s\n' "$code"
    printf '  参赛步骤：手机浏览器打开网址 → 用「注册邀请码」注册登录 → 输入裁判发的「选手加入码」加入比赛\n'
  else
    printf '  参赛步骤：手机浏览器打开网址 → 注册登录 → 输入裁判发的「选手加入码」加入比赛\n'
  fi

  printf '\n%s常用运维命令：%s\n' "$C_DIM" "$C_RESET"
  printf '  状态：sudo hys-server status      体检：sudo hys-server doctor\n'
  printf '  改配：sudo hys-server config      备份：sudo hys-server backup\n'
  printf '  反代：sudo hys-server proxy-config 日志：sudo hys-server logs\n'
  firewall_hint
}

backup_data() {
  local tag=${1:-}
  [[ -f $data/ninja.sqlite ]] || die '尚未创建赛事数据库（至少访问一次网页后会自动创建）'
  local prefix file
  prefix=$(date +%Y%m%d-%H%M%S)
  if [[ -n $tag ]]; then prefix="${tag}-${prefix}"; fi
  file=$(mktemp "$backups/${prefix}-XXXXXX.sqlite")
  last_backup=$file
  # SQLite online backup includes WAL changes. Only the service user opens the live DB.
  if ! runuser -u "$name" -- "$node" --no-warnings --input-type=module - "$data/ninja.sqlite" > "$file" <<'JS'
import { DatabaseSync, backup } from 'node:sqlite';
import { mkdtempSync, createReadStream, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
const tmp = mkdtempSync(join(tmpdir(), 'hys-backup-'));
try {
  const path = join(tmp, 'backup.sqlite');
  const db = new DatabaseSync(process.argv[2], {readOnly:true});
  try { await backup(db, path); } finally { db.close(); }
  const copy = new DatabaseSync(path, {readOnly:true});
  try {
    if (copy.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw Error('备份校验失败');
  } finally { copy.close(); }
  await pipeline(createReadStream(path), process.stdout);
} finally { rmSync(tmp, {recursive:true, force:true}); }
JS
  then
    rm -f -- "$file"
    die '未能完成数据库在线备份'
  fi
  ok "数据库在线备份完成（PRAGMA quick_check 通过）：$file"
}

doctor() {
  banner
  info '正在执行服务端一键体检（只读检查，不修改配置）…'
  printf '\n'
  local issues=0

  if systemctl is-active --quiet "$service"; then
    ok "systemd 服务（$service）正在运行"
  else
    warn "systemd 服务（$service）当前未运行：$(systemctl is-active "$service" || true)"
    issues=$((issues + 1))
  fi

  if systemctl is-enabled --quiet "$service" 2>/dev/null; then
    ok '开机自启：已启用'
  else
    warn '开机自启：未启用（可执行 sudo systemctl enable hys-server）'
    issues=$((issues + 1))
  fi

  read_config
  local registration=开放注册
  if [[ -n $code ]]; then registration=邀请码注册; fi
  ok "当前配置：HOST=$host  PORT=$port  注册模式=$registration"

  if "$node" --no-warnings - "$port" <<'JS'
const http = require('node:http');
const t0 = Date.now();
const req = http.get({ hostname:'127.0.0.1', port:process.argv[2], path:'/api/health', timeout:2000 }, res => {
  let d = '';
  res.on('data', c => d += c);
  res.on('end', () => {
    try {
      const j = JSON.parse(d);
      if (res.statusCode === 200 && j.ok && typeof j.registrationCodeRequired === 'boolean') {
        console.log('响应耗时 ' + (Date.now() - t0) + ' ms');
        return;
      }
    } catch {}
    process.exitCode = 1;
  });
});
req.on('error', () => { process.exitCode = 1; });
req.on('timeout', () => { req.destroy(); process.exitCode = 1; });
JS
  then
    ok "本地健康接口 http://127.0.0.1:$port/api/health 正常"
  else
    warn "本地健康接口 http://127.0.0.1:$port/api/health 无法响应（请运行 sudo hys-server logs）"
    issues=$((issues + 1))
  fi

  if [[ -f $data/ninja.sqlite ]]; then
    local db_info
    if db_info=$(runuser -u "$name" -- "$node" --no-warnings --input-type=module - "$data/ninja.sqlite" <<'JS'
import { DatabaseSync } from 'node:sqlite';
import { statSync } from 'node:fs';
const db = new DatabaseSync(process.argv[2], { readOnly: true });
try {
  const qc = db.prepare('PRAGMA quick_check').get()?.quick_check;
  const users = db.prepare('SELECT COUNT(*) AS c FROM users').get()?.c ?? 0;
  const events = db.prepare('SELECT COUNT(*) AS c FROM events').get()?.c ?? 0;
  const kb = (statSync(process.argv[2]).size / 1024).toFixed(1);
  if (qc !== 'ok') process.exit(1);
  console.log(`大小 ${kb} KB · 账号 ${users} 人 · 赛事 ${events} 场 · quick_check=ok`);
} finally { db.close(); }
JS
    ); then
      ok "赛事数据库完整：$db_info"
    else
      warn '赛事数据库检查失败，建议立即查看日志并准备从备份恢复'
      issues=$((issues + 1))
    fi
  else
    info '尚未生成赛事数据库（首次访问网页后会自动创建）'
  fi

  local avail_mb
  avail_mb=$(df -Pm "$data" 2>/dev/null | awk 'NR==2 { print $4 }')
  if [[ $avail_mb =~ ^[0-9]+$ ]]; then
    if (( avail_mb < 200 )); then
      warn "数据分区剩余磁盘空间偏低：${avail_mb} MB"
      issues=$((issues + 1))
    else
      ok "数据分区剩余磁盘空间充足：${avail_mb} MB"
    fi
  fi

  firewall_hint
  printf '\n'
  if (( issues == 0 )); then
    ok '体检全部通过！服务器状态健康。'
  else
    warn "体检发现 $issues 项需要关注，请按上方提示排查。"
    exit 1
  fi
}

proxy_config() {
  read_config
  local domain=${1:-match.example.com}
  [[ $domain =~ ^[a-zA-Z0-9]([a-zA-Z0-9.-]*[a-zA-Z0-9])?$ && $domain != *..* ]] || die '请只填写域名或 IP'
  banner
  printf '\n%s以下是可直接使用的 HTTPS 反向代理配置模板（指向 127.0.0.1:%s）：%s\n' "$C_BOLD" "$port" "$C_RESET"
  if [[ $host != 127.0.0.1 ]]; then
    warn "提示：当前监听为 $host:$port。启用反向代理后，建议运行 sudo hys-server config 切换为「仅本机反代 (127.0.0.1)」。"
  fi

  printf '\n%s── 方案 A：Caddy（最省事，自动申请并续签免费 HTTPS 证书）──%s\n' "$C_CYAN$C_BOLD" "$C_RESET"
  cat <<CADDY
$domain {
    reverse_proxy 127.0.0.1:$port
}
CADDY

  printf '\n%s── 方案 B：Nginx（适合已有网站或阿里云/腾讯云证书）──%s\n' "$C_CYAN$C_BOLD" "$C_RESET"
  cat <<NGINX
server {
    listen 443 ssl http2;
    server_name $domain;

    ssl_certificate     /etc/letsencrypt/live/$domain/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$domain/privkey.pem;

    client_max_body_size 4m;

    location / {
        proxy_pass http://127.0.0.1:$port;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }
}
NGINX
  printf '\n%s提示：如果只有静态公网 IP 而没有域名，可直接访问 http://你的公网IP:%s，或使用支持 IP 证书的 ACME 网关。%s\n' "$C_DIM" "$port" "$C_RESET"
}

interactive_config() {
  [[ -t 0 ]] || die 'config 命令需要在交互式终端中运行'
  read_config
  local old_host=$host old_port=$port old_code=$code choice input
  banner
  printf '\n当前配置：\n'
  printf '  1) 监听模式：%s\n' "$([[ $host == 127.0.0.1 ]] && echo '仅本机 127.0.0.1（反代模式）' || echo '对外监听 0.0.0.0（直接访问）')"
  printf '  2) 监听端口：%s\n' "$port"
  if [[ -n $code ]]; then printf '  3) 注册方式：邀请码注册\n\n'; else printf '  3) 注册方式：开放注册\n\n'; fi
  printf '请选择要修改的项目：\n'
  printf '  [1] 切换监听模式（直接对外 / 仅本机反代）\n'
  printf '  [2] 修改监听端口\n'
  printf '  [3] 修改注册邀请码或切换开放注册\n'
  printf '  [0] 取消返回\n'
  read -r -p '请输入编号 [0-3]：' choice

  case $choice in
    1)
      printf '  [1] 直接对外监听 0.0.0.0（无反代、裸 IP 直接访问）\n'
      printf '  [2] 仅本机监听 127.0.0.1（配合 Nginx / Caddy HTTPS 反代）\n'
      read -r -p '请选择 [1-2]：' input
      case $input in
        1) host=0.0.0.0 ;;
        2) host=127.0.0.1 ;;
        *) die '无效选择，已取消' ;;
      esac ;;
    2)
      read -r -p "请输入新端口（1024-65535，当前 $port）：" input
      port=${input:-$port}
      validate
      if [[ $port != "$old_port" ]] && ! port_free "$node" "$port" "$host"; then
        die "端口 $port 已被其他程序占用，未修改配置"
      fi ;;
    3)
      printf '  [1] 自动生成新的随机邀请码\n'
      printf '  [2] 手动输入自定义邀请码（4-32 位字母/数字/_/-）\n'
      printf '  [3] 切换为开放注册（无需邀请码）\n'
      read -r -p '请选择 [1-3]：' input
      case $input in
        1) code=$("$node" -p "require('node:crypto').randomBytes(5).toString('hex').toUpperCase()") ;;
        2) read -r -p '请输入新邀请码：' code; [[ -n $code ]] || die '邀请码不能为空'; validate ;;
        3) code= ;;
        *) die '无效选择，已取消' ;;
      esac ;;
    0|'') info '未作修改。'; exit 0 ;;
    *) die '无效选择' ;;
  esac

  write_config
  info '已写入新配置，正在重启服务并校验健康状态…'
  if systemctl restart "$service" && healthy; then
    ok '新配置已生效！'
    show_access
  else
    warn '新配置未能启动通过，正在自动恢复旧配置…'
    host=$old_host port=$old_port code=$old_code
    write_config
    systemctl restart "$service" >/dev/null 2>&1 || true
    die '已恢复旧配置，请运行 sudo hys-server logs 排查原因'
  fi
}

restore_backup() {
  [[ -t 0 ]] || die 'restore 命令需要在交互式终端中运行'
  local files=() f
  while IFS= read -r f; do [[ -n $f ]] && files+=("$f"); done < <(ls -1t "$backups"/*.sqlite 2>/dev/null || true)
  (( ${#files[@]} > 0 )) || die "备份目录 $backups 中暂无可恢复的 .sqlite 文件"

  banner
  printf '\n可恢复的备份文件（按时间从新到旧）：\n'
  local i size mtime
  for (( i = 0; i < ${#files[@]} && i < 20; i++ )); do
    size=$(du -h -- "${files[$i]}" | awk '{print $1}')
    mtime=$(date -r "${files[$i]}" '+%Y-%m-%d %H:%M:%S' 2>/dev/null || true)
    printf '  [%d] %s  %s(%s, %s)%s\n' "$((i + 1))" "$(basename -- "${files[$i]}")" "$C_DIM" "$mtime" "$size" "$C_RESET"
  done
  printf '  [0] 取消\n'
  local pick
  read -r -p '请输入要恢复的编号：' pick
  [[ $pick =~ ^(0|[1-9][0-9]?)$ ]] || die '请输入列表中的编号'
  if (( pick == 0 )); then info '已取消恢复。'; exit 0; fi
  (( pick >= 1 && pick <= ${#files[@]} && pick <= 20 )) || die '编号超出范围'
  local chosen=${files[$((pick - 1))]}

  [[ -f $chosen && ! -L $chosen && ! -L $data && ! -L $data/ninja.sqlite ]] || die '请使用本机常规备份文件'
  info "正在校验所选备份完整性：$(basename -- "$chosen")…"
  read_config
  [[ -f $data/ninja.sqlite ]] || die '当前数据库缺失，请先检查数据目录'
  [[ ! -s $chosen-wal && ! -s $chosen-journal ]] || die '备份尚未完全写入，请先导出独立备份'
  restore_dir=$(mktemp -d "$data/.restore.XXXXXXXX")
  install -m 600 -o "$name" -g "$name" -- "$chosen" "$restore_dir/incoming"
  "$node" --no-warnings --input-type=module - "$restore_dir/incoming" <<'JS' || die '文件不是完整赛事数据库，已取消恢复'
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(process.argv[2], {readOnly:true});
try {
  if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') throw Error('备份校验失败');
  for (const sql of ['id,username,password_hash FROM users','id,body FROM events','token_hash,user_id FROM sessions','id,event_id FROM audit']) db.prepare('SELECT '+sql+' LIMIT 0');
} finally { db.close(); }
JS
  info '正在停止服务并保存恢复前的数据库…'
  systemctl stop "$service"
  restore_stopped=1
  backup_data 'pre-restore'
  install -m 600 -o "$name" -g "$name" -- "$last_backup" "$restore_dir/original"
  restore_live=1
  rm -f -- "$data/ninja.sqlite-wal" "$data/ninja.sqlite-shm"
  mv -fT -- "$restore_dir/incoming" "$data/ninja.sqlite"
  systemctl start "$service"
  healthy || die '恢复后服务健康检查失败，正在回退'
  restore_stopped=0
  restore_live=0
  ok "已成功恢复备份 $(basename -- "$chosen")，服务已重新上线！"
}

uninstall_service() {
  [[ -t 0 ]] || die 'uninstall 命令需要在交互式终端中运行'
  banner
  printf '\n即将移除：%s、%s、%s\n' "$service" "$base" "$tool"
  printf '%s完整保留%s：%s（赛事数据库）、%s（历史备份）、%s（配置）\n\n' "$C_GREEN$C_BOLD" "$C_RESET" "$data" "$backups" "${config%/*}"
  local confirm
  read -r -p '确认卸载程序（保留数据）？输入 yes 继续：' confirm
  [[ $confirm == yes ]] || { info '已取消卸载。'; exit 0; }
  [[ ! -L $base && ! -L $unit && $(head -n1 "$unit") == "# $marker" &&
     -L $tool && $(readlink "$tool") == "$base/current/hys-server" && ! -L $data &&
     -d $data && ! -L $backups && -f $config && ! -L $config ]] || die '安装路径或服务已变更，取消卸载'
  systemctl stop "$service" || die '服务未能停止，已取消卸载'
  systemctl disable "$service" || die '未能取消开机启动，未删除程序'
  local stamp
  stamp=$(mktemp "${config%/*}/.managed.XXXXXXXX")
  printf '%s\n' "$marker" > "$stamp"
  mv -fT -- "$stamp" "${config%/*}/.managed"
  rm -f -- "$unit" "$tool"
  systemctl daemon-reload
  rm -rf -- "$base"

  ok '程序和服务已安全移除。赛事数据与备份均已完整保留：'
  printf '  数据目录：%s\n  备份目录：%s\n  如需重新安装并继续使用原数据，直接再次运行安装包即可。\n' "$data" "$backups"
}

run_wizard() {
  [[ -t 0 ]] || die '--wizard 需要在交互式终端中运行'
  banner
  printf '\n%s欢迎使用新手引导安装（全程只需 3 个选择，直接按回车使用推荐默认值）%s\n\n' "$C_BOLD" "$C_RESET"

  local ans
  printf '%s1/3 访问方式：%s\n' "$C_BLUE$C_BOLD" "$C_RESET"
  printf '  [1] 直接用服务器公网 IP 访问（最省事，默认）\n'
  printf '  [2] 仅监听本机 127.0.0.1（推荐配合 Nginx / Caddy 配置 HTTPS 域名）\n'
  read -r -p '请选择 [1/2，默认 1]：' ans
  case ${ans:-1} in
    1) host=0.0.0.0 ;;
    2) host=127.0.0.1 ;;
    *) die '无效选项' ;;
  esac

  printf '\n%s2/3 监听端口：%s\n' "$C_BLUE$C_BOLD" "$C_RESET"
  read -r -p '请输入端口 [1024-65535，默认 8787]：' ans
  port=${ans:-8787}

  printf '\n%s3/3 账号注册门槛：%s\n' "$C_BLUE$C_BOLD" "$C_RESET"
  printf '  [1] 自动生成注册邀请码（防路人注册，推荐，默认）\n'
  printf '  [2] 自定义好记的注册邀请码（如 MUYE2026）\n'
  printf '  [3] 开放注册（无需邀请码，打开网页直接注册）\n'
  read -r -p '请选择 [1/2/3，默认 1]：' ans
  case ${ans:-1} in
    1) mode=auto; code= ;;
    2) mode=custom; read -r -p '请输入邀请码（4-32 位字母/数字/_/-）：' code; [[ -n $code ]] || die '邀请码不能为空' ;;
    3) mode=open; code= ;;
    *) die '无效选项' ;;
  esac

  validate
  printf '\n'
}

manage() {
  [[ -f $base/.managed && $(<"$base/.managed") == "$marker" ]] || die '未找到由本安装包管理的服务'
  case ${1:-status} in
    status)
      if systemctl is-active --quiet "$service"; then
        read_config
        healthy || die '服务未通过健康检查，请运行 sudo hys-server logs'
        banner
        ok '火影社赛事服务正在健康运行。'
        show_access
      else
        printf '服务状态    %s\n' "$(systemctl is-active "$service" || true)"
      fi ;;
    doctor) doctor ;;
    config) interactive_config ;;
    proxy-config) proxy_config "${2:-}" ;;
    logs) journalctl -u "$service" -n 60 --no-pager ;;
    stop) systemctl stop "$service"; ok '服务已停止（所有赛事数据已保留）。' ;;
    start|restart) read_config; systemctl "$1" "$service"; healthy || die '启动失败，请运行 sudo hys-server logs'; ok '服务已就绪。'; show_access ;;
    backup) backup_data ;;
    restore) restore_backup ;;
    uninstall) uninstall_service ;;
    *) usage; exit 2 ;;
  esac
}

prepare_host() {
  local f
  if exists "$base"; then
    [[ ! -L $base && -f $base/.managed && $(<"$base/.managed") == "$marker" ]] ||
      die "已有其他程序使用 $base，未覆盖"
    [[ -f $config && ! -L $config && ! -L $data && ! -L $backups && -f $unit && ! -L $unit && $(head -n1 "$unit") == "# $marker" &&
       -L $tool && $(readlink "$tool") == "$base/current/hys-server" ]] ||
      die '现有配置、管理命令或服务文件已变化，未覆盖'
    (( ! wizard )) || die '已安装，请运行 sudo hys-server config 进行修改'
    local requested_host=$host requested_port=$port requested_code=$code
    read_config
    if [[ ( $set_host == 1 && $requested_host != "$host" ) ||
          ( $set_port == 1 && $requested_port != "$port" ) ||
          ( $set_code == 1 && $requested_code != "$code" ) ]]; then
      die '参数与当前配置不一致，升级已取消。修改配置请使用 sudo hys-server config'
    fi
    if exists "$base/current"; then
      previous=$(readlink "$base/current")
      [[ $previous == "$base"/releases/pkg-* && -x $previous/runtime/node ]] ||
        die '未识别现有程序路径'
    fi
    systemctl is-active --quiet "$service" && was_active=1
    systemctl is-enabled --quiet "$service" && was_enabled=1
    if [[ -f $data/ninja.sqlite ]]; then
      info '检测到已有赛事数据库，升级前自动执行在线热备份…'
      backup_data 'pre-upgrade'
    fi
    return 0
  fi

  local reusing=0
  if [[ ! -L ${config%/*} && -f ${config%/*}/.managed && $(<"${config%/*}/.managed") == "$marker" &&
        ! -L $data && ! -L $backups && ! -L $config && -f $config && -d $data ]]; then
    reusing=1
    for f in "$unit" "$tool"; do
      if exists "$f"; then die "路径已存在，未覆盖 $f"; fi
    done
    [[ $(systemctl show -p LoadState --value "$service") == not-found ]] ||
      die "已存在其他 $service 服务，未覆盖"
    info '检测到此前卸载保留的赛事数据，本次安装将自动衔接原数据库与备份。'
    if [[ -f $config ]] && (( ! custom && ! wizard )); then
      read_config
    fi
  else
    for f in "${config%/*}" "$unit" "$data" "$backups" "$tool"; do
      if exists "$f"; then die "路径已存在，未覆盖 $f"; fi
    done
    [[ $(systemctl show -p LoadState --value "$service") == not-found ]] ||
      die "已存在其他 $service 服务，未覆盖"
    if getent passwd "$name" >/dev/null || getent group "$name" >/dev/null; then
      die "系统已存在 $name 用户或组，未覆盖"
    fi
  fi
  if (( ! reusing || custom || wizard )) || [[ ! -f $config ]]; then
    if [[ $mode == auto ]]; then code=$("$tmp/app/runtime/node" -p "require('node:crypto').randomBytes(5).toString('hex').toUpperCase()"); fi
  fi
  if ! port_free "$tmp/app/runtime/node" "$port" "$host"; then
    local alt local_flag=
    if [[ $host == 127.0.0.1 ]]; then local_flag=' --local'; fi
    if alt=$(find_next_free_port "$tmp/app/runtime/node" "$port" "$host"); then
      die "端口 $port 已被占用。检测到 $alt 可用，请直接运行：sudo bash $0 --port $alt$local_flag"
    else
      die "端口 $port 无法使用，请增加 --port 8788 等选项重试"
    fi
  fi
  if ! getent passwd "$name" >/dev/null; then
    useradd --system --user-group --no-create-home --home-dir "$data" --shell /usr/sbin/nologin "$name"
  fi
  install -d -m 755 "$base" "$base/releases"
  install -d -m 700 "${config%/*}" "$backups"
  install -d -m 700 -o "$name" -g "$name" "$data"
  if [[ ! -d /usr/local/bin ]]; then install -d -m 755 /usr/local/bin; fi
  printf '%s\n' "$marker" > "$base/.managed"
  printf '%s\n' "$marker" > "$data/.managed"
  if (( ! reusing || custom || wizard )) || [[ ! -f $config ]]; then
    write_config
  fi
  cat > "$unit" <<UNIT
# $marker
[Unit]
Description=Huoyingshe Tournament Server
After=network.target

[Service]
User=$name
Group=$name
WorkingDirectory=$base/current
EnvironmentFile=$config
Environment=DB_PATH=$data/ninja.sqlite
ExecStart=$base/current/runtime/node server/index.mjs
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectHome=true
ProtectSystem=strict
ReadWritePaths=$data
UMask=0077

[Install]
WantedBy=multi-user.target
UNIT
  chmod 644 "$unit"
  ln -s "$base/current/hys-server" "$tool"
}

main() {
  if [[ ${1:-} == --help || ${1:-} == -h ]]; then usage; exit 0; fi
  if [[ ${1:-} == --extract ]]; then
    [[ $# == 2 && -n $2 ]] || die '请指定一个新的解包目录'
    local out=${2%/}
    [[ -n $out && ! -L $out ]] || die '解包目录无效'
    if exists "$out"; then
      [[ -d $out && -z $(ls -A -- "$out") ]] || die "目标目录必须为空 $out"
    fi
    mkdir -p -- "$(dirname -- "$out")"
    tmp=$(mktemp -d -- "$(dirname -- "$out")/.hys-unpack-XXXXXXXX")
    extract "$tmp/app"
    mv -T -- "$tmp/app" "$out"
    ok "已解包到 $out"
    exit 0
  fi
  [[ $(uname -s) == Linux && $(uname -m) == "$machine" ]] || die "本包适用于 Linux $machine 服务器"
  if (( EUID != 0 )); then
    command -v sudo >/dev/null || die '安装或管理服务需要 root 权限'
    exec sudo -- /bin/bash "$0" "$@"
  fi
  [[ -d /run/systemd/system ]] || die '未检测到运行中的 systemd，可使用 --extract 仅解包'
  exec 9>/run/hys-server.lock
  flock -n 9 || die '已有安装或管理任务正在运行'
  if [[ ${0##*/} == hys-server ]]; then manage "$@"; exit 0; fi

  while (( $# )); do
    case $1 in
      --wizard|-i) wizard=1 ;;
      --local) custom=1; set_host=1; host=127.0.0.1 ;;
      --port) custom=1; set_port=1; [[ $# -ge 2 ]] || die '请指定端口'; port=$2; shift ;;
      --code) custom=1; set_code=1; [[ $# -ge 2 && -n $2 ]] || die '请指定邀请码'; code=$2; mode=custom; shift ;;
      --open) custom=1; set_code=1; mode=open; code= ;;
      *) usage; die "未知选项 $1" ;;
    esac
    shift
  done
  if (( wizard )); then
    if (( custom )); then die '--wizard 不能与 --port/--local/--code/--open 同时使用'; fi
    run_wizard
  else
    banner
  fi
  validate

  local cmd release
  for cmd in systemctl useradd runuser getent sha256sum awk tar gzip; do
    command -v "$cmd" >/dev/null || die "缺少系统命令 $cmd"
  done
  if [[ ! -d /opt ]]; then install -d -m 755 /opt; fi
  tmp=$(mktemp -d /opt/.hys-stage-XXXXXXXX)
  info '[1/4] 正在校验安装包完整性并解包（含 577 张本地 BP 素材）…'
  extract "$tmp/app"
  info '[2/4] 正在执行 Node.js 24 运行时与服务端自检…'
  (cd "$tmp/app"; ./runtime/node --no-warnings --input-type=module -e \
    "import {createApp} from './server/app.mjs'; createApp({dbPath:':memory:'}).close();") ||
    die '运行时自检失败，请检查 Linux 发行版 glibc 版本和架构'
  info '[3/4] 正在准备运行用户、配置与安全策略…'
  prepare_host
  release="$base/releases/pkg-$(date +%Y%m%d-%H%M%S)-$$"
  mv -T -- "$tmp/app" "$release"
  systemctl daemon-reload
  rollback=1
  select_release "$release"
  systemctl enable "$service" >/dev/null
  info '[4/4] 正在启动服务并验证健康接口…'
  systemctl restart "$service"
  healthy || die '服务未通过健康检查'
  rollback=0
  ok '火影社赛事服务部署完成，已开启开机自启！'
  show_access
}
main "$@"
exit 0
__HYS_ARCHIVE_BELOW__
