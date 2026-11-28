#!/usr/bin/env bash
# =====================================================================
#  房东租赁管理系统 · 一键部署（MySQL 5.7 专用版）
#  适用：机器上已安装并运行 MySQL 5.7（本脚本不安装/不升级数据库）
#  用法：
#     sudo APP_PORT=8088 ADMIN_PASS='强口令' bash deploy/bootstrap.sh
#  如果 root 需要口令：
#     sudo DB_ROOT_PASS='root口令' APP_PORT=8088 bash deploy/bootstrap.sh
#  说明：
#   - PHP 固定 8.4；nginx + 独立 PHP-FPM pool，不动其它站点；
#   - 建库排序规则固定 utf8mb4_general_ci（5.7 默认，兼容 8.0/MariaDB）；
#   - 建表临时给 DDL 权限，装完立即收回，运行账号只有增删改查；
#   - MySQL 5.7 默认开启 ONLY_FULL_GROUP_BY，本系统 SQL 已按该模式适配。
# =====================================================================
set -euo pipefail

APP_PORT="${APP_PORT:-80}"
APP_DIR="/var/www/rental"
ENV_FILE="/etc/rental.env"
DB_NAME="${DB_NAME:-rental}"
DB_USER="${DB_USER:-rental}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
DB_ROOT_USER="${DB_ROOT_USER:-root}"
DB_ROOT_PASS="${DB_ROOT_PASS:-}"
PHP_VER="8.4"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ADMIN_PASS="${ADMIN_PASS:-Admin@2026}"

log(){ echo -e "\033[32m[deploy]\033[0m $*"; }
die(){ echo -e "\033[31m[error]\033[0m $*" >&2; exit 1; }
mysql_root(){ if [[ -n "$DB_ROOT_PASS" ]]; then MYSQL_PWD="$DB_ROOT_PASS" mysql -u"$DB_ROOT_USER" "$@"; else mysql -u"$DB_ROOT_USER" "$@"; fi; }

[[ $EUID -eq 0 ]] || die "请用 root 或 sudo 执行"

log "0/9 检查 MySQL 5.7"
command -v mysql >/dev/null 2>&1 || die "未找到 mysql 客户端；请先安装 MySQL 5.7"
VER="$(mysql_root -N -e 'SELECT VERSION();' 2>/dev/null || true)"
[[ -n "$VER" ]] || die "无法连接 MySQL（root 需要口令时请传 DB_ROOT_PASS=...）"
echo "$VER" | grep -Eq '^5\.7\.' || die "当前数据库版本是 $VER，本包要求 MySQL 5.7.x；8.0/MariaDB 请用另一套包"
log "    版本：$VER"

log "1/9 安装软件包（nginx / php$PHP_VER / 扩展 / fail2ban，不装数据库）"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq software-properties-common ca-certificates apt-transport-https lsb-release gnupg >/dev/null
add-apt-repository -y ppa:ondrej/php >/dev/null 2>&1
apt-get update -qq
apt-get install -y -qq nginx "php$PHP_VER-fpm" "php$PHP_VER-mysql" "php$PHP_VER-mbstring" \
    "php$PHP_VER-curl" "php$PHP_VER-gd" "php$PHP_VER-xml" "php$PHP_VER-opcache" \
    fail2ban unzip >/dev/null

PHP_BIN="/usr/bin/php$PHP_VER"
log "    PHP 版本：$($PHP_BIN -r 'echo PHP_VERSION;')"

log "2/9 生成数据库口令与加密密钥（仅首次）"
if [[ ! -f "$ENV_FILE" ]]; then
  DB_PASS="$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-24)"
  APP_KEY="$(openssl rand -hex 16)"
  {
    printf 'DB_HOST=%s\nDB_PORT=%s\nDB_NAME=%s\nDB_USER=%s\nDB_PASS=%s\nAPP_DATA_KEY=%s\nSESSION_TTL=1800\nTRUST_PROXY=1\nAPP_DEBUG=0\n' \
        "$DB_HOST" "$DB_PORT" "$DB_NAME" "$DB_USER" "$DB_PASS" "$APP_KEY"
  } > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  log "    已写入 $ENV_FILE（含加密密钥，务必纳入备份）"
else
  log "    复用已有 $ENV_FILE"
fi
for k in SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS SMTP_FROM SMTP_SECURE SMTP_FROM_NAME; do
  v="${!k:-}"
  if [[ -n "$v" ]] && ! grep -q "^$k=" "$ENV_FILE"; then echo "$k=$v" >> "$ENV_FILE"; fi
done
set -a; . "$ENV_FILE"; set +a

log "3/9 初始化数据库与最小权限账号（utf8mb4_general_ci）"
mysql_root -e "CREATE DATABASE IF NOT EXISTS \`$DB_NAME\` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;"
mysql_root -e "CREATE USER IF NOT EXISTS '$DB_USER'@'localhost' IDENTIFIED BY '$DB_PASS';"
mysql_root -e "ALTER USER '$DB_USER'@'localhost' IDENTIFIED BY '$DB_PASS';"
mysql_root -e "GRANT SELECT,INSERT,UPDATE,DELETE,CREATE,ALTER,INDEX,DROP ON \`$DB_NAME\`.* TO '$DB_USER'@'localhost'; FLUSH PRIVILEGES;"

log "4/9 部署代码到 $APP_DIR"
mkdir -p "$APP_DIR"
if [[ "$SRC_DIR" != "$APP_DIR" ]]; then cp -a "$SRC_DIR"/. "$APP_DIR"/; fi
mkdir -p "$APP_DIR/uploads"
chown -R www-data:www-data "$APP_DIR"
find "$APP_DIR" -type d -exec chmod 750 {} \;
find "$APP_DIR" -type f -exec chmod 640 {} \;
chmod 770 "$APP_DIR/uploads"

log "5/9 独立 PHP-FPM pool（PHP $PHP_VER）"
CONF="/etc/php/$PHP_VER/fpm/pool.d/rental84.conf"
cat > "$CONF" <<EOF
[rental84]
user = www-data
group = www-data
listen = /run/php/php$PHP_VER-fpm-rental.sock
listen.owner = www-data
listen.group = www-data
listen.mode = 0660
pm = ondemand
pm.max_children = 8
pm.process_idle_timeout = 10s
pm.max_requests = 500
catch_workers_output = yes
env[DB_HOST] = $DB_HOST
env[DB_PORT] = $DB_PORT
env[DB_NAME] = $DB_NAME
env[DB_USER] = $DB_USER
env[DB_PASS] = $DB_PASS
env[APP_DATA_KEY] = $APP_DATA_KEY
env[SESSION_TTL] = 1800
env[TRUST_PROXY] = 1
env[APP_DEBUG] = 0
EOF
for k in SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS SMTP_FROM SMTP_SECURE SMTP_FROM_NAME; do
  v="$(eval "echo \${$k:-}")"
  [[ -n "$v" ]] && echo "env[$k] = $v" >> "$CONF"
done
cat >> "$CONF" <<'EOF'
php_admin_value[open_basedir] = /var/www/rental:/tmp
php_admin_value[disable_functions] = exec,passthru,shell_exec,system,proc_open,popen,putenv,pcntl_exec
php_admin_value[expose_php] = Off
php_admin_value[display_errors] = Off
php_admin_value[log_errors] = On
php_admin_value[error_log] = /var/log/php8.4-rental-error.log
php_admin_value[upload_max_filesize] = 6M
php_admin_value[post_max_size] = 8M
php_admin_value[memory_limit] = 256M
php_admin_value[max_execution_time] = 30
php_admin_flag[session.upload_progress.enabled] = off
php_admin_value[session.use_strict_mode] = 1
php_admin_value[session.use_only_cookies] = 1
php_admin_value[session.cookie_httponly] = 1
php_admin_value[allow_url_include] = 0
php_admin_value[zend.exception_ignore_args] = 1
php_admin_value[opcache.enable] = 1
php_admin_value[opcache.memory_consumption] = 64
php_admin_value[opcache.max_accelerated_files] = 4000
php_admin_value[opcache.revalidate_freq] = 2
EOF
"php-fpm$PHP_VER" -t
systemctl enable --now "php$PHP_VER-fpm"
systemctl restart "php$PHP_VER-fpm"

log "6/9 Nginx 站点（端口 $APP_PORT）"
cat > /etc/nginx/conf.d/rental-limits.conf <<'EOF'
limit_req_zone $binary_remote_addr zone=rental_api:10m rate=30r/s;
EOF
cat > /etc/nginx/sites-available/rental <<EOF
server {
    listen $APP_PORT;
    server_name _;
    root $APP_DIR;
    index index.html;
    server_tokens off;
    client_max_body_size 8m;

    add_header X-Content-Type-Options nosniff always;
    add_header X-Frame-Options DENY always;
    add_header Referrer-Policy no-referrer always;
    add_header Permissions-Policy "geolocation=(), microphone=(), camera=()" always;

    location = / { try_files /index.html =404; }
    location ~ ^/(index|admin)\.html\$ { add_header Cache-Control "no-store"; }
    location /assets/ { try_files \$uri =404; }

    location /api/ {
        try_files \$uri =404;
        include fastcgi_params;
        fastcgi_pass unix:/run/php/php$PHP_VER-fpm-rental.sock;
        fastcgi_param SCRIPT_FILENAME \$document_root\$fastcgi_script_name;
        fastcgi_read_timeout 30s;
        limit_req zone=rental_api burst=100 nodelay;
    }
    location = /api/ {
        include fastcgi_params;
        fastcgi_param SCRIPT_FILENAME \$document_root/api/index.php;
        fastcgi_param QUERY_STRING \$query_string;
        fastcgi_pass unix:/run/php/php$PHP_VER-fpm-rental.sock;
        limit_req zone=rental_api burst=100 nodelay;
    }

    location /uploads/ {
        location ~ \.php\$ { deny all; }
        add_header X-Content-Type-Options nosniff;
        expires 7d;
    }

    location ~ ^/(api/inc|api/modules|sql|deploy|docs|tools)/ { deny all; }
    location ~ /\. { deny all; }

    access_log /var/log/nginx/rental.access.log;
    error_log  /var/log/nginx/rental.error.log warn;
}
EOF
ln -sf /etc/nginx/sites-available/rental /etc/nginx/sites-enabled/rental
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable --now nginx
systemctl reload nginx

log "7/9 初始化表结构 / 管理员账号"
cd "$APP_DIR/api"
sudo -u www-data env DB_HOST="$DB_HOST" DB_PORT="$DB_PORT" DB_NAME="$DB_NAME" DB_USER="$DB_USER" DB_PASS="$DB_PASS" \
    APP_DATA_KEY="$APP_DATA_KEY" "$PHP_BIN" install.php --admin-pass="$ADMIN_PASS"
mysql_root -e "REVOKE CREATE,ALTER,INDEX,DROP ON \`$DB_NAME\`.* FROM '$DB_USER'@'localhost'; FLUSH PRIVILEGES;"
log "    已收回 DDL 权限"

log "8/9 日志轮转 + 每日备份"
cat > /etc/logrotate.d/rental <<'EOF'
/var/log/nginx/rental.*.log /var/log/php8.4-rental-error.log {
    daily
    rotate 180
    missingok
    compress
    delaycompress
    notifempty
    sharedscripts
    postrotate
        [ -f /run/nginx.pid ] && kill -USR1 $(cat /run/nginx.pid)
    endscript
}
EOF
cat > /usr/local/bin/rental-backup.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
set -a; . /etc/rental.env; set +a
DEST=/var/backups/rental
mkdir -p "$DEST"
STAMP=$(date +%F_%H%M)
mysqldump --single-transaction -h"$DB_HOST" -P"${DB_PORT:-3306}" -u"$DB_USER" -p"$DB_PASS" "$DB_NAME" | gzip > "$DEST/db_$STAMP.sql.gz"
tar czf "$DEST/uploads_$STAMP.tar.gz" -C /var/www/rental uploads
find "$DEST" -type f -mtime +7 -delete
EOF
chmod 700 /usr/local/bin/rental-backup.sh
( crontab -l 2>/dev/null | grep -v rental-backup; echo "30 2 * * * /usr/local/bin/rental-backup.sh" ) | crontab -

log "9/9 防火墙 / fail2ban"
if command -v ufw >/dev/null && ufw status | grep -q "Status: active"; then
  ufw allow 22/tcp >/dev/null 2>&1 || true
  ufw allow "$APP_PORT"/tcp >/dev/null 2>&1 || true
fi
cat > /etc/fail2ban/jail.d/rental.conf <<'EOF'
[sshd]
enabled = true
maxretry = 5
bantime = 3600
findtime = 600
EOF
systemctl enable --now fail2ban >/dev/null 2>&1 || true

IP=$(hostname -I | awk '{print $1}')
log "完成。MySQL $VER"
log "  手机端： http://$IP:$APP_PORT/index.html"
log "  后  台： http://$IP:$APP_PORT/admin.html"
log "  管理员： admin / $ADMIN_PASS（首次登录后请立即修改）"
log "  自检： curl http://127.0.0.1:$APP_PORT/api/?r=auth.me  应返回 code=2001"
