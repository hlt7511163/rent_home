<?php
/**
 * 全局配置 —— 建议通过环境变量注入，避免密码写入代码仓库（等保三级：口令保密）
 * 部署时在 PHP-FPM pool 的 env[...] 或 /etc/rental.env 中设置。
 * 读取顺序：环境变量 > /etc/rental.env > 代码默认值。
 * 注意：这里不使用 putenv()，兼容 disable_functions=putenv 的加固环境。
 */
$__env = [];
$__envFiles = [
    (string)(getenv('RENTAL_ENV_FILE') ?: ''),
    '/etc/rental.env',
];
foreach ($__envFiles as $__envFile) {
    if ($__envFile === '' || !@is_file($__envFile) || !@is_readable($__envFile)) {
        continue;
    }
    $__parsed = @parse_ini_file($__envFile, false, INI_SCANNER_RAW);
    if (is_array($__parsed)) {
        $__env = array_merge($__env, $__parsed);
    }
}
$__get = static function (string $key, $default = null) use ($__env) {
    $v = getenv($key);
    if ($v !== false && $v !== '') {
        return $v;
    }
    return array_key_exists($key, $__env) && $__env[$key] !== '' ? $__env[$key] : $default;
};
return [
    'db' => [
        'host'    => $__get('DB_HOST', '127.0.0.1') ?: '127.0.0.1',
        'port'    => (int)($__get('DB_PORT', 3306) ?: 3306),
        'name'    => $__get('DB_NAME', 'rental') ?: 'rental',
        'user'    => $__get('DB_USER', 'rental') ?: 'rental',
        'pass'    => $__get('DB_PASS', 'ChangeMe_2026#Rental') ?: '',
        'charset' => 'utf8mb4',
    ],
    'app' => [
        'name'            => '房东租赁管理系统',
        // 会话：30 分钟无操作自动注销（等保三级 身份鉴别 / 会话管理）
        'session_ttl'     => (int)($__get('SESSION_TTL', 1800) ?: 1800),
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
        'secure_dir'       => $__get('SECURE_DIR', '/var/lib/rental-secure') ?: '/var/lib/rental-secure',
        'upload_max'       => 8 * 1024 * 1024,
        'upload_types'     => ['jpg','jpeg','png','webp'],
        // 图片统一压缩：长边上限 + JPEG 质量（85 ≈ 视觉无损，体积降 60%~80%）
        'image_max_side'   => 1920,
        'image_quality'    => 85,
        // 附件（合同扫描件 / Excel / PDF），单独限制
        'file_max'         => 20 * 1024 * 1024,
        'file_types'       => ['pdf','doc','docx','xls','xlsx','csv','zip','rar','jpg','jpeg','png','webp'],
        // 敏感字段加密密钥（32 字节随机串，务必单独保存并纳入备份）
        'data_key'         => $__get('APP_DATA_KEY', '9f3c1a77e5b04d1286ac4f2bd91e7c05') ?: '9f3c1a77e5b04d1286ac4f2bd91e7c05',
        // 仅当位于可信反代后时信任 X-Forwarded-For
        'trust_proxy'      => filter_var($__get('TRUST_PROXY', 'false'), FILTER_VALIDATE_BOOLEAN),
        'debug'            => filter_var($__get('APP_DEBUG', 'false'), FILTER_VALIDATE_BOOLEAN),
    ],
];
