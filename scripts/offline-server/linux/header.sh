#!/usr/bin/env bash
# UTF-8 / LF. The packager appends a gzipped tar archive after the final marker.
set -euo pipefail
unset NODE_OPTIONS NODE_PATH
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
tmp=
previous=
was_active=0
was_enabled=0
rollback=0

die() { printf '错误：%s\n' "$*" >&2; exit 1; }
exists() { [[ -e $1 || -L $1 ]]; }
usage() {
  printf '火影社赛事服务   Linux %s\n' "$machine"
  cat <<'HELP'
  sudo bash 安装包.run                        首次安装或升级
  sudo bash 安装包.run --port 8788 --local    自选端口，仅供本机反向代理
  sudo bash 安装包.run --code HYS2026         指定注册邀请码
  sudo bash 安装包.run --open                 开放注册
  bash 安装包.run --extract ./hys             仅解包，不安装
  sudo hys-server status                      地址、邀请码及状态
  sudo hys-server backup                      在线备份数据库
  其他管理命令包括 start、stop、restart、logs
默认监听 0.0.0.0:8787，首次安装自动生成注册邀请码。
升级保留现有配置和数据。公网办赛请通过 HTTPS 反向代理访问。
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
  if (( rollback )); then
    printf '部署未通过验证，正在恢复原状态。\n' >&2
    systemctl stop "$service" >/dev/null 2>&1
    if (( ! was_enabled )); then systemctl disable "$service" >/dev/null 2>&1; fi
    if [[ -n $previous ]]; then
      if select_release "$previous"; then
        if (( was_active )); then
          systemctl start "$service" && healthy && printf '旧版本已恢复。\n' >&2 ||
            printf '旧服务未恢复，请运行 sudo hys-server logs。\n' >&2
        fi
      else
        printf '原程序仍在 %s，请检查磁盘和服务。\n' "$previous" >&2
      fi
    else
      printf '配置和数据已保留。请排查后重新运行安装包。\n' >&2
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
  [[ ${actual%% *} == "$digest" ]] || die '安装包校验失败，请重新下载安装包'
  mkdir -p -- "$folder"
  (umask 022; tar -xzf "$tmp/archive.tar.gz" --no-same-owner --no-same-permissions -C "$folder")
  [[ -f $folder/runtime/node && -f $folder/server/index.mjs && -f $folder/dist/index.html ]] ||
    die '缺少运行时、服务端或网页'
  chmod -R a+rX,go-w "$folder"
  chmod 755 "$folder/runtime/node" "$folder"
  # Reuse the plain text part as the service manager. Never copy the archive twice.
  head -n "$((first-2))" -- "$0" > "$folder/hys-server"
  chmod 755 "$folder/hys-server"
}

validate() {
  [[ $port =~ ^[1-9][0-9]{3,4}$ ]] && (( port >= 1024 && port <= 65535 )) ||
    die '端口应为 1024 到 65535 的整数'
  [[ $host == 0.0.0.0 || $host == 127.0.0.1 ]] || die 'HOST 仅支持 0.0.0.0 或 127.0.0.1'
  [[ -z $code || $code =~ ^[a-zA-Z0-9_-]{4,32}$ ]] || die '邀请码须为 4 至 32 位字母、数字、下划线或短横线'
}

read_config() {
  # Do not execute a systemd EnvironmentFile in the shell.
  local key value
  while IFS='=' read -r key value || [[ -n $key ]]; do
    case $key in
      HOST) host=$value ;;
      PORT) port=$value ;;
      PUBLIC_REGISTRATION_CODE) code=$value ;;
    esac
  done < "$config"
  validate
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

show_access() {
  printf '\n本机地址    http://127.0.0.1:%s\n' "$port"
  if [[ $host == 0.0.0.0 ]]; then
    "$node" - "$port" <<'JS'
for (const item of Object.values(require('node:os').networkInterfaces()).flat()) {
  if (!item.internal && item.family === 'IPv4') console.log('网卡地址    http://' + item.address + ':' + process.argv[2]);
}
JS
    printf '云主机请将网卡地址换成公网 IP，检查安全组和防火墙的 TCP %s。\n' "$port"
    printf 'HTTP 不加密，公网办赛请配置 HTTPS 反向代理。\n'
  else
    printf '仅监听本机，反向代理请指向上述地址。\n'
  fi
  printf '注册邀请码  %s\n' "${code:-已开放注册}"
  printf '查看状态    sudo hys-server status\n查看日志    sudo hys-server logs\n'
}

backup_data() {
  [[ -f $data/ninja.sqlite ]] || die '尚未创建赛事数据库'
  local file
  file=$(mktemp "$backups/$(date +%Y%m%d-%H%M%S)-XXXXXX.sqlite")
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
    die '未能完成备份'
  fi
  printf '已备份到 %s\n' "$file"
}

manage() {
  [[ -f $base/.managed && $(<"$base/.managed") == "$marker" ]] || die '未找到由本安装包管理的服务'
  case ${1:-status} in
    status)
      if systemctl is-active --quiet "$service"; then
        read_config
        healthy || die '服务未通过健康检查，请运行 sudo hys-server logs'
        printf '火影社赛事服务正在运行。\n'
        show_access
      else
        printf '服务状态    %s\n' "$(systemctl is-active "$service" || true)"
      fi ;;
    logs) journalctl -u "$service" -n 60 --no-pager ;;
    stop) systemctl stop "$service"; printf '服务已停止。\n' ;;
    start|restart) read_config; systemctl "$1" "$service"; healthy || die '启动失败，请运行 sudo hys-server logs'; show_access ;;
    backup) backup_data ;;
    *) usage; exit 2 ;;
  esac
}

prepare_host() {
  local f proxy=
  if exists "$base"; then
    [[ ! -L $base && -f $base/.managed && $(<"$base/.managed") == "$marker" ]] ||
      die "已有其他程序使用 $base，未覆盖"
    [[ -f $config && -f $unit && ! -L $unit && $(head -n1 "$unit") == "# $marker" &&
       -L $tool && $(readlink "$tool") == "$base/current/hys-server" ]] ||
      die '现有配置、管理命令或服务文件已变化，未覆盖'
    (( ! custom )) || die "升级保留原设置。请编辑 $config 后运行 sudo hys-server restart"
    read_config
    if exists "$base/current"; then
      previous=$(readlink "$base/current")
      [[ $previous == "$base"/releases/pkg-* && -x $previous/runtime/node ]] ||
        die '未识别现有程序路径'
    fi
    systemctl is-active --quiet "$service" && was_active=1
    systemctl is-enabled --quiet "$service" && was_enabled=1
    if [[ -f $data/ninja.sqlite ]]; then backup_data; fi
    return 0
  fi

  for f in "${config%/*}" "$unit" "$data" "$backups" "$tool"; do
    if exists "$f"; then die "路径已存在，未覆盖 $f"; fi
  done
  [[ $(systemctl show -p LoadState --value "$service") == not-found ]] ||
    die "已存在其他 $service 服务，未覆盖"
  if getent passwd "$name" >/dev/null || getent group "$name" >/dev/null; then
    die "系统已存在 $name 用户或组，未覆盖"
  fi
  if [[ $mode == auto ]]; then code=$("$tmp/app/runtime/node" -p "require('node:crypto').randomBytes(5).toString('hex').toUpperCase()"); fi
  if [[ $host == 127.0.0.1 ]]; then proxy=loopback; fi
  "$tmp/app/runtime/node" - "$port" "$host" <<'JS' || die "端口 $port 无法使用，请增加 --port 8788 等选项重试"
const server = require('node:net').createServer();
server.once('error', () => { process.exitCode = 1; });
server.listen(Number(process.argv[2]), process.argv[3], () => server.close());
JS
  useradd --system --user-group --no-create-home --home-dir "$data" --shell /usr/sbin/nologin "$name"
  install -d -m 755 "$base" "$base/releases"
  install -d -m 700 "${config%/*}" "$backups"
  install -d -m 700 -o "$name" -g "$name" "$data"
  if [[ ! -d /usr/local/bin ]]; then install -d -m 755 /usr/local/bin; fi
  printf '%s\n' "$marker" > "$base/.managed"
  cat > "$config" <<ENV
NODE_ENV=production
HOST=$host
PORT=$port
TRUST_PROXY=$proxy
PUBLIC_REGISTRATION_CODE=$code
ENV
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
    printf '已解包到 %s\n' "$out"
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
    custom=1
    case $1 in
      --local) host=127.0.0.1 ;;
      --port) [[ $# -ge 2 ]] || die '请指定端口'; port=$2; shift ;;
      --code) [[ $# -ge 2 && -n $2 ]] || die '请指定邀请码'; code=$2; mode=custom; shift ;;
      --open) mode=open; code= ;;
      *) usage; die "未知选项 $1" ;;
    esac
    shift
  done
  validate
  local cmd release
  for cmd in systemctl useradd runuser getent sha256sum awk tar gzip; do
    command -v "$cmd" >/dev/null || die "缺少系统命令 $cmd"
  done
  if [[ ! -d /opt ]]; then install -d -m 755 /opt; fi
  tmp=$(mktemp -d /opt/.hys-stage-XXXXXXXX)
  printf '正在校验并解包…\n'
  extract "$tmp/app"
  (cd "$tmp/app"; ./runtime/node --no-warnings --input-type=module -e \
    "import {createApp} from './server/app.mjs'; createApp({dbPath:':memory:'}).close();") ||
    die '运行时自检失败，请检查 Linux 版本和依赖库'
  prepare_host
  release="$base/releases/pkg-$(date +%Y%m%d-%H%M%S)-$$"
  mv -T -- "$tmp/app" "$release"
  systemctl daemon-reload
  rollback=1
  select_release "$release"
  systemctl enable "$service"
  systemctl restart "$service"
  healthy || die '服务未通过健康检查'
  rollback=0
  printf '火影社赛事服务已就绪，已设置开机启动。\n'
  show_access
}
main "$@"
exit 0
__HYS_ARCHIVE_BELOW__
