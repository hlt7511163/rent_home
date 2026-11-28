#!/usr/bin/env bash
# 房东租赁系统 —— 直接创建/重置管理员账号（不依赖 Web 与 PHP-FPM）
# 用法：
#   ./create-admin.sh                       # 默认 admin / Admin@2026 / 管理员
#   ./create-admin.sh 用户名 口令 姓名
# 说明：读取 /etc/rental.env 的 DB_* 配置；已存在同名账号则重置口令并恢复启用。
set -euo pipefail

ENV_FILE="${ENV_FILE:-/etc/rental.env}"
USERNAME="${1:-admin}"
PASSWORD="${2:-Admin@2026}"
REAL_NAME="${3:-管理员}"

if [[ ! -r "$ENV_FILE" ]]; then
  echo "错误：读不到 $ENV_FILE" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a

DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
DB_NAME="${DB_NAME:-rental}"
DB_USER="${DB_USER:-rental}"
DB_PASS="${DB_PASS:-}"

if [[ ! "$USERNAME" =~ ^[A-Za-z0-9_]{3,32}$ ]]; then
  echo "错误：登录名只能 3-32 位字母、数字、下划线" >&2
  exit 1
fi
if [[ -z "$REAL_NAME" ]]; then
  echo "错误：姓名不能为空" >&2
  exit 1
fi
if ! command -v mysql >/dev/null 2>&1; then
  echo "错误：未找到 mysql 客户端，请先安装（yum install -y mysql 或 apt install -y mysql-client）" >&2
  exit 1
fi

# 默认口令用预生成的 bcrypt，避免依赖 PHP；自定义口令优先用 php/htpasswd 生成
DEFAULT_HASH='$2y$10$c5VSFK2qzjTfYQmx4ZR6JeXFHeingsRnn9Nm3j5vz6CJSemHIa2Rq'
if [[ "$PASSWORD" == 'Admin@2026' ]]; then
  PWD_HASH="$DEFAULT_HASH"
else
  PHP_BIN=''
  for b in php8.4 php8.3 php8.2 php8.1 php8.0 php7.4 php; do
    if command -v "$b" >/dev/null 2>&1; then PHP_BIN="$(command -v "$b")"; break; fi
  done
  if [[ -n "$PHP_BIN" ]]; then
    PWD_HASH=$(NEWPASS="$PASSWORD" "$PHP_BIN" -r 'echo password_hash(getenv("NEWPASS"), PASSWORD_BCRYPT, ["cost" => 10]);')
  elif command -v htpasswd >/dev/null 2>&1; then
    PWD_HASH=$(htpasswd -bnBC 10 "" "$PASSWORD" | cut -d: -f2 | tr -d '\r\n')
  else
    echo "错误：自定义口令需要 php 或 htpasswd 生成 bcrypt；本机都没有。" >&2
    echo "      可先用默认口令执行：$0 $USERNAME Admin@2026 $REAL_NAME" >&2
    exit 1
  fi
  if [[ "${PWD_HASH:0:3}" != '$2y' && "${PWD_HASH:0:3}" != '$2a' && "${PWD_HASH:0:3}" != '$2b' ]]; then
    echo "错误：bcrypt 生成失败" >&2
    exit 1
  fi
fi

MYSQL=(mysql -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" --default-character-set=utf8mb4 -D "$DB_NAME")

if ! MYSQL_PWD="$DB_PASS" "${MYSQL[@]}" -e "SELECT 1" >/dev/null; then
  echo "错误：数据库连接失败，请检查 $ENV_FILE 里的 DB_HOST/DB_PORT/DB_NAME/DB_USER/DB_PASS" >&2
  exit 1
fi

HAS_TABLE=$(MYSQL_PWD="$DB_PASS" "${MYSQL[@]}" -N -B -e \
  "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='sys_user'")
if [[ "$HAS_TABLE" != '1' ]]; then
  echo "错误：当前库 $DB_NAME 没有 sys_user 表，请先导入 sql/schema.sql" >&2
  exit 1
fi

NAME_SQL=$(printf '%s' "$REAL_NAME" | sed "s/'/''/g")

MYSQL_PWD="$DB_PASS" "${MYSQL[@]}" <<SQL
INSERT INTO sys_user
  (username, password_hash, real_name, phone, email, email_hash, role, tenant_id, status, deleted_at, pwd_update_at, created_at, updated_at)
VALUES
  ('$USERNAME', '$PWD_HASH', '$NAME_SQL', '', '', NULL, 'admin', NULL, 1, NULL, NOW(), NOW(), NOW())
ON DUPLICATE KEY UPDATE
  password_hash=VALUES(password_hash),
  real_name=VALUES(real_name),
  role='admin',
  tenant_id=NULL,
  status=1,
  login_fail_count=0,
  lock_until=NULL,
  deleted_at=NULL,
  pwd_update_at=NOW(),
  updated_at=NOW();
SQL

ROW=$(MYSQL_PWD="$DB_PASS" "${MYSQL[@]}" -N -B -e \
  "SELECT CONCAT(id, ' | ', username, ' | ', role, ' | status=', status, ' | ', IF(deleted_at IS NULL, '正常', '已删除')) FROM sys_user WHERE username='$USERNAME' LIMIT 1")

echo "完成：$ROW"
echo "登录名：$USERNAME"
echo "口令：$PASSWORD"
echo "请登录后尽快修改口令，并删除本脚本。"
