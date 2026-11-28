#!/usr/bin/env bash
# =====================================================================
#  房东租赁管理系统 · 一键部署（Ubuntu 22.04 / 2 核 2G 起）
#  用法：
#     sudo bash bootstrap.sh                  # 默认 80 端口
#     sudo APP_PORT=8088 bash bootstrap.sh    # 80 被占用时换端口
#     sudo ADMIN_PASS='强口令' bash bootstrap.sh
#  可选（邮箱验证码改密用，不填则功能提示未配置）：
#     SMTP_HOST=smtp.qq.com SMTP_PORT=465 SMTP_SECURE=ssl \
#     SMTP_USER=xxx@qq.com SMTP_PASS='授权码' SMTP_FROM=xxx@qq.com sudo -E bash bootstrap.sh
#
#  说明：
#   - 固定 PHP 8.4（8.4.28+），避开 2026-10/2026-11 两批 PHP 高危漏洞的受影响区间；
#     8.1/8.2 已停止维护，脚本不会安装。
#   - 独立 PHP-FPM pool，不改动系统默认 www pool，也不动同机其它站点。
#   - 建表时临时授予 DDL，装完立刻收回，运行时账号只有 SELECT/INSERT/UPDATE/DELETE。
# =====================================================================
set -euo pipefail

APP_PORT="${APP_PORT:-80}"
APP_DIR="/var/www/rental"
ENV_FILE="/etc/rental.env"
DB_NAME="rental"
DB_USER="rental"
PHP_VER="8.4"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ADMIN_PASS="${ADMIN_PASS:-Admin@2026}"

log(){ echo -e "\033[32m[deploy]\033[0m $*"; }
die(){ echo -e "\033[31m[error]\033[0m $*" >&2; exit 1; }

[[ $EUID -eq 0 ]] || die "请用 root 或 sudo 执行"

log "1/9 安装软件包（nginx / php$PHP_VER / mariadb / fail2ban）"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq software-properties-common ca-certificates apt-transport-https lsb-release gnupg >/dev/null
add-apt-repository -y ppa:ondrej/php >/dev/null 2>&1
apt-get update -qq
apt-get install -y -qq nginx "php$PHP_VER-fpm" "php$PHP_VER-mysql" "php$PHP_VER-mbstring" \
    "php$PHP_VER-curl" "php$PHP_VER-gd" "php$PHP_VER-xml" "php$PHP_VER-opcache" \
    mariadb-server fail2ban unzip >/dev/null

PHP_BIN="/usr/bin/php$PHP_VER"
PHP_VER_ACTUAL="$($PHP_BIN -r 'echo PHP_VERSION;')"
log "    PHP 版本：$PHP_VER_ACTUAL （低于 8.4.28 请先 apt upgrade）"

log "2/9 生成数据库口令与加密密钥（仅首次）"
if [[ ! -f "$ENV_FILE" ]]; then
  DB_PASS="$(openssl rand -base64 24 | tr -d '/+=' | cut -c1-24)"
  APP_KEY="$(openssl rand -hex 16)"
  {
    printf 'DB_HOST=127.0.0.1\nDB_NAME=%s\nDB_USER=%s\nDB_PASS=%s\nAPP_DATA_KEY=%s\nSESSION_TTL=1800\nTRUST_PROXY=1\nAPP_DEBUG=0\n' \
        "$DB_NAME" "$DB_USER" "$DB_PASS" "$APP_KEY"
  } > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  log "    已写入 $ENV_FILE（含加密密钥，务必纳入备份）"
else
  log "    复用已有 $ENV_FILE"
fi
# SMTP 参数只写一次，避免覆盖已有配置
for k in SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS SMTP_FROM SMTP_SECURE SMTP_FROM_NAME; do
  v="${!k:-}"
  if [[ -n "$v" ]] && ! grep -q "^$k=" "$ENV_FILE"; then
    echo "$k=$v" >> "$ENV_FILE"
  fi
done
set -a; . "$ENV_FILE"; set +a

log "3/9 初始化数据库与最小权限账号"
systemctl enable --now mariadb >/dev/null 2>&1 || service mariadb start
mysql -e "CREATE DATABASE IF NOT EXISTS \`$DB_NAME\` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
mysql -e "CREATE USER IF NOT EXISTS '$DB_USER'@'localhost' IDENTIFIED BY '$DB_PASS';"
mysql -e "ALTER USER '$DB_USER'@'localhost' IDENTIFIED BY '$DB_PASS';"
mysql -e "GRANT SELECT,INSERT,UPDATE,DELETE,CREATE,ALTER,INDEX,DROP ON \`$DB_NAME\`.* TO '$DB_USER'@'localhost'; FLUSH PRIVILEGES;"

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
env[DB_NAME] = $DB_NAME
env[DB_USER] = $DB_USER
env[DB_PASS] = $DB_PASS
env[APP_DATA_KEY] = $APP_DATA_KEY
env[SESSION_TTL] = 1800
env[TRUST_PROXY] = 1
env[APP_DEBUG] = 0
EOF
# 空值不能写进 FPM 配置（会报 empty value），有值才追加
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
; 针对 2026-10/2026-11 PHP 漏洞的纵深加固（即使已打补丁也保持关闭）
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

log "6/9 Nginx 站点（端口 $APP_PORT，安全头 + 限速 + 上传目录禁执行）"
cat > /etc/nginx/conf.d/rental-limits.conf <<'EOF'
# 只保留通用 API 限速，防止单 IP 压垮服务。
# 登录暴力破解交给应用层：连续 5 次错误锁 15 分钟 + 同 IP 15 分钟内失败 20 次直接拒绝。
# 注意：不要用 location = /api/ 单独限速——查询串不参与匹配，会把工作台所有接口
# 一起算进登录桶，导致首屏并发直接 503。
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
    location ~ ^/(index|admin)\\.html\$ { add_header Cache-Control "no-store"; }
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
        location ~ \\.php\$ { deny all; }
        add_header X-Content-Type-Options nosniff;
        expires 7d;
    }

    location ~ ^/(api/inc|api/modules|sql|deploy|docs)/ { deny all; }
    location ~ /\\. { deny all; }

    access_log /var/log/nginx/rental.access.log;
    error_log  /var/log/nginx/rental.error.log warn;
}
EOF
ln -sf /etc/nginx/sites-available/rental /etc/nginx/sites-enabled/rental
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable --now nginx
systemctl reload nginx

log "7/9 初始化表结构 / 增量升级 / 管理员账号"
cd "$APP_DIR/api"
sudo -u www-data env DB_HOST="$DB_HOST" DB_NAME="$DB_NAME" DB_USER="$DB_USER" DB_PASS="$DB_PASS" \
    APP_DATA_KEY="$APP_DATA_KEY" "$PHP_BIN" install.php --admin-pass="$ADMIN_PASS" || true
# 已有库跑增量（老版本升级上来时补 email / 验证码表）
mysql "$DB_NAME" < "$APP_DIR/sql/migrate-2026-11-25.sql" 2>/dev/null || true
mysql -e "REVOKE CREATE,ALTER,INDEX,DROP ON \`$DB_NAME\`.* FROM '$DB_USER'@'localhost'; FLUSH PRIVILEGES;"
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
mysqldump --single-transaction -u"$DB_USER" -p"$DB_PASS" "$DB_NAME" | gzip > "$DEST/db_$STAMP.sql.gz"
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
log "完成。PHP $PHP_VER_ACTUAL"
log "  手机端： http://$IP:$APP_PORT/index.html"
log "  后  台： http://$IP:$APP_PORT/admin.html"
log "  管理员： admin / $ADMIN_PASS（首次登录后请立即修改）"
log "  邮箱验证码：$([[ -n "${SMTP_HOST:-}" ]] && echo 已配置 || echo 未配置，可在 $ENV_FILE 补 SMTP_* 后重启 php$PHP_VER-fpm)"
log "  自检： curl http://127.0.0.1:$APP_PORT/api/?r=auth.me  应返回 code=2001"
