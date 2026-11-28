<?php
/**
 * 全局配置 —— 建议通过环境变量注入，避免密码写入代码仓库（等保三级：口令保密）
 * 部署时在 /etc/php/8.4/fpm/pool.d/rental84.conf 的 env[...] 或 /etc/rental.env 中设置。
 * CLI（计划任务）不会继承 PHP-FPM 的 env，这里兜底读一次 /etc/rental.env。
 */
$__envFile = '/etc/rental.env';
if (is_file($__envFile) && is_readable($__envFile)) {
    foreach ((array)parse_ini_file($__envFile, false, INI_SCANNER_RAW) as $__k => $__v) {
        if (getenv($__k) === false || getenv($__k) === '') {
            putenv($__k . '=' . $__v);
        }
    }
}
return [
    'db' => [
        'host'    => getenv('DB_HOST') ?: '127.0.0.1',
        'port'    => (int)(getenv('DB_PORT') ?: 3306),
        'name'    => getenv('DB_NAME') ?: 'rental',
        'user'    => getenv('DB_USER') ?: 'rental',
        'pass'    => getenv('DB_PASS') ?: 'ChangeMe_2026#Rental',
        'charset' => 'utf8mb4',
    ],
    'app' => [
        'name'            => '房东租赁管理系统',
        // 会话：30 分钟无操作自动注销（等保三级 身份鉴别 / 会话管理）
        'session_ttl'     => (int)(getenv('SESSION_TTL') ?: 1800),
        // 口令策略（等保三级：复杂度 + 定期更换）
        'pwd_min_len'     => 8,
        'pwd_max_len'     => 20,
        'pwd_rotate_days' => 90,
        'pwd_weak_list'   => ['12345678','password','admin123','qwerty123','abc12345','11111111'],
        // 登录失败锁定
        'login_fail_limit' => 5,
        'lock_minutes'     => 15,
        // 上传限制（白名单 + 大小 + 随机名，禁止执行）
        'upload_dir'       => dirname(__DIR__, 2) . '/uploads',
        'upload_url'       => '/uploads',
        // 身份证照片等敏感件：加密后存放在 web 根之外的目录（默认 /var/lib/rental-secure）
        'secure_dir'       => getenv('SECURE_DIR') ?: '/var/lib/rental-secure',
        'upload_max'       => 8 * 1024 * 1024,
        'upload_types'     => ['jpg','jpeg','png','webp'],
        // 图片统一压缩：长边上限 + JPEG 质量（85 ≈ 视觉无损，体积降 60%~80%）
        'image_max_side'   => 1920,
        'image_quality'    => 85,
        // 附件（合同扫描件 / Excel / PDF），单独限制
        'file_max'         => 20 * 1024 * 1024,
        'file_types'       => ['pdf','doc','docx','xls','xlsx','csv','zip','rar','jpg','jpeg','png','webp'],
        // 敏感字段加密密钥（32 字节随机串，务必单独保存并纳入备份）
        'data_key'         => getenv('APP_DATA_KEY') ?: '9f3c1a77e5b04d1286ac4f2bd91e7c05',
        // 仅当位于可信反代后时信任 X-Forwarded-For
        'trust_proxy'      => filter_var(getenv('TRUST_PROXY') ?: 'false', FILTER_VALIDATE_BOOLEAN),
        'debug'            => filter_var(getenv('APP_DEBUG') ?: 'false', FILTER_VALIDATE_BOOLEAN),
    ],
];
