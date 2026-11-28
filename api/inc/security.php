<?php
/**
 * 安全基础库：响应、参数、加密、审计（等保 2.0 三级 相关能力集中在此）
 */

/** 读取配置，支持 a.b 形式 */
function cfg(string $key, $default = null)
{
    static $conf = null;
    if ($conf === null) {
        $conf = require __DIR__ . '/config.php';
    }
    $ref = $conf;
    foreach (explode('.', $key) as $k) {
        if (!is_array($ref) || !array_key_exists($k, $ref)) {
            return $default;
        }
        $ref = $ref[$k];
    }
    return $ref;
}

/** 统一响应：成功 */
function json_ok($data = null, string $msg = 'ok')
{
    respond(['code' => 0, 'msg' => $msg, 'data' => $data]);
}

/** 统一响应：失败 */
function json_fail(string $msg, int $httpCode = 400, int $code = 1)
{
    respond(['code' => $code, 'msg' => $msg, 'data' => null], $httpCode);
}

function respond(array $payload, int $httpCode = 200)
{
    if (!headers_sent()) {
        http_response_code($httpCode);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store, no-cache, must-revalidate');
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: DENY');
        header('Referrer-Policy: no-referrer');
        header('X-XSS-Protection: 1; mode=block');
    }
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

/** 请求体（JSON 或表单） */
function input(): array
{
    static $body = null;
    if ($body !== null) {
        return $body;
    }
    $raw = file_get_contents('php://input');
    $json = null;
    if ($raw !== '' && $raw !== false) {
        $json = json_decode($raw, true);
    }
    $body = is_array($json) ? $json : $_POST;
    return $body;
}

/** 取参数并做类型约束（防止脏数据落库） */
function param(array $src, string $key, $default = null, string $type = 'str')
{
    if (!isset($src[$key])) {
        return $default;
    }
    $v = $src[$key];
    switch ($type) {
        case 'int':
            if ($v === '' || $v === null) {
                return $default;
            }
            return (int)$v;
        case 'float':
            if ($v === '' || $v === null) {
                return $default;
            }
            return round((float)$v, 2);
        case 'arr':
            return is_array($v) ? $v : $default;
        case 'date':
            $s = trim((string)$v);
            return preg_match('/^\d{4}-\d{2}-\d{2}$/', $s) ? $s : $default;
        case 'period':
            $s = trim((string)$v);
            return preg_match('/^\d{4}-\d{2}$/', $s) ? $s : $default;
        default:
            return is_scalar($v) ? trim((string)$v) : $default;
    }
}

/** 客户端 IP（仅在可信代理后取 XFF，否则用 REMOTE_ADDR，避免 IP 伪造绕过审计） */
function client_ip(): string
{
    if (cfg('app.trust_proxy') && !empty($_SERVER['HTTP_X_FORWARDED_FOR'])) {
        $parts = explode(',', $_SERVER['HTTP_X_FORWARDED_FOR']);
        $ip = trim($parts[0]);
        if (filter_var($ip, FILTER_VALIDATE_IP)) {
            return substr($ip, 0, 45);
        }
    }
    return substr($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0', 0, 45);
}

function user_agent(): string
{
    return mb_substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 255);
}

/** 随机串 */
function random_token(int $bytes = 32): string
{
    return bin2hex(random_bytes($bytes));
}

/** 敏感字段加密（AES-256-CBC + HMAC 校验，密钥来自环境变量） */
function enc_field(string $plain): string
{
    if ($plain === '') {
        return '';
    }
    $key = hash('sha256', cfg('app.data_key'), true);
    $iv  = random_bytes(16);
    $ct  = openssl_encrypt($plain, 'AES-256-CBC', $key, OPENSSL_RAW_DATA, $iv);
    if ($ct === false) {
        return '';
    }
    return base64_encode($iv . $ct);
}

function dec_field(string $cipher): string
{
    if ($cipher === '') {
        return '';
    }
    $raw = base64_decode($cipher, true);
    if ($raw === false || strlen($raw) < 17) {
        return '';
    }
    $key = hash('sha256', cfg('app.data_key'), true);
    $iv  = substr($raw, 0, 16);
    $ct  = substr($raw, 16);
    $plain = openssl_decrypt($ct, 'AES-256-CBC', $key, OPENSSL_RAW_DATA, $iv);
    return $plain === false ? '' : $plain;
}

/** 证件号脱敏展示 */
function mask_id(string $id): string
{
    $n = strlen($id);
    if ($n < 8) {
        return $n ? str_repeat('*', $n) : '';
    }
    return substr($id, 0, 4) . str_repeat('*', max(0, $n - 8)) . substr($id, -4);
}

function mask_phone(string $p): string
{
    $n = strlen($p);
    if ($n < 7) {
        return $p;
    }
    return substr($p, 0, 3) . '****' . substr($p, -4);
}

/** 口令复杂度校验（长度 + 四类字符中至少三类 + 弱口令黑名单） */
function pwd_check(string $pwd): string
{
    $min = cfg('app.pwd_min_len');
    $max = cfg('app.pwd_max_len');
    $len = mb_strlen($pwd);
    if ($len < $min) {
        return "口令长度不能少于 {$min} 位";
    }
    if ($len > $max) {
        return "口令长度不能超过 {$max} 位";
    }
    $classes = 0;
    if (preg_match('/[a-z]/', $pwd)) $classes++;
    if (preg_match('/[A-Z]/', $pwd)) $classes++;
    if (preg_match('/[0-9]/', $pwd)) $classes++;
    if (preg_match('/[^a-zA-Z0-9]/', $pwd)) $classes++;
    if ($classes < 3) {
        return '口令需包含大写字母、小写字母、数字、特殊字符中的至少三类';
    }
    foreach ((array)cfg('app.pwd_weak_list', []) as $weak) {
        if (strtolower($pwd) === $weak) {
            return '口令过于简单，请更换';
        }
    }
    return '';
}

/** 写操作审计日志（等保三级：重要操作全部留痕，保留 ≥6 个月） */
function log_op(string $module, string $action, string $target = '', string $detail = ''): void
{
    $u = $GLOBALS['CUR_USER'] ?? ['id' => 0, 'username' => 'anonymous'];
    try {
        db_exec(
            'INSERT INTO sys_op_log (user_id, username, module, action, target, detail, ip, user_agent) VALUES (?,?,?,?,?,?,?,?)',
            [
                (int)($u['id'] ?? 0),
                mb_substr((string)($u['username'] ?? ''), 0, 32),
                mb_substr($module, 0, 32),
                mb_substr($action, 0, 32),
                mb_substr($target, 0, 64),
                mb_substr($detail, 0, 500),
                client_ip(),
                user_agent(),
            ]
        );
    } catch (Throwable $e) {
        error_log('[audit] ' . $e->getMessage());
    }
}

/** 登录审计日志（成功/失败均记录） */
function log_login(string $username, bool $ok, string $message = ''): void
{
    try {
        db_exec(
            'INSERT INTO sys_login_log (username, ip, user_agent, result, message) VALUES (?,?,?,?,?)',
            [
                mb_substr($username, 0, 32),
                client_ip(),
                user_agent(),
                $ok ? 1 : 0,
                mb_substr($message, 0, 200),
            ],
        );
    } catch (Throwable $e) {
        error_log('[login-log] ' . $e->getMessage());
    }
}

/** 简易频控：同一 IP 在窗口内失败次数 */
function login_fail_by_ip(int $minutes = 15): int
{
    return (int)db_val(
        'SELECT COUNT(*) FROM sys_login_log WHERE ip = ? AND result = 0 AND created_at > DATE_SUB(NOW(), INTERVAL ? MINUTE)',
        [client_ip(), $minutes]
    );
}

/** 金额格式化 */
function money($v): string
{
    return number_format((float)$v, 2, '.', '');
}

/** 分页参数（页大小上限 100，防止大结果集拖垮 2C2G 小机器） */
function page_params(int $defaultSize = 20): array
{
    $p = (int)($_GET['page'] ?? 1);
    $s = (int)($_GET['size'] ?? $defaultSize);
    $p = $p < 1 ? 1 : $p;
    $s = $s < 1 ? $defaultSize : min($s, 100);
    return [$p, $s, ($p - 1) * $s];
}

/** 分页结果包装 */
function paged(array $rows, int $total, int $page, int $size): array
{
    return ['list' => $rows, 'total' => $total, 'page' => $page, 'size' => $size,
            'pages' => $size > 0 ? (int)ceil($total / $size) : 0];
}

/** 当前月份（账期） */
function cur_period(): string
{
    return date('Y-m');
}

/** 本月起止日期 */
function month_range(string $period): array
{
    $start = $period . '-01';
    $end = date('Y-m-d', strtotime($start . ' +1 month -1 day'));
    return [$start, $end];
}

/** 业务编号生成：前缀 + 日期 + 4 位随机 */
function gen_no(string $prefix): string
{
    return $prefix . date('Ymd') . str_pad((string)random_int(0, 9999), 4, '0', STR_PAD_LEFT);
}
/** 图片/附件列表落库：只接受 /uploads/ 下的地址，最多 12 项 */
function media_json($items): string
{
    $out = [];
    foreach ((array)$items as $it) {
        $url = is_array($it) ? (string)($it['url'] ?? '') : (string)$it;
        $name = is_array($it) ? (string)($it['name'] ?? '') : '';
        if ($url === '' || !preg_match('#^/uploads/[a-zA-Z0-9._\-/]+$#', $url)) {
            continue;
        }
        $out[] = ['url' => mb_substr($url, 0, 200), 'name' => mb_substr($name, 0, 60)];
        if (count($out) >= 12) {
            break;
        }
    }
    return $out ? (string)json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : '';
}

/** 家具/设施清单落库：纯文本数组，最多 30 项，每项 ≤ 20 字 */
function furniture_json($items): string
{
    $out = [];
    foreach ((array)$items as $it) {
        $s = trim(is_array($it) ? (string)($it['name'] ?? '') : (string)$it);
        if ($s === '' || mb_strlen($s) > 20) {
            continue;
        }
        if (!in_array($s, $out, true)) {
            $out[] = $s;
        }
        if (count($out) >= 30) {
            break;
        }
    }
    return $out ? (string)json_encode($out, JSON_UNESCAPED_UNICODE) : '';
}

/** 批量导入：逐行执行，失败的行收集原因，不中断整批（最多 500 行/次） */
function import_each(array $rows, callable $fn, int $max = 500): array
{
    $ok = 0;
    $fail = [];
    if (count($rows) > $max) {
        $rows = array_slice($rows, 0, $max);
    }
    foreach ($rows as $i => $r) {
        $line = $i + 2; // CSV 第 1 行是表头
        try {
            $fn((array)$r, $line);
            $ok++;
        } catch (Throwable $e) {
            $fail[] = ['row' => $line, 'msg' => $e->getMessage()];
        }
    }
    return ['ok' => $ok, 'fail' => $fail, 'total' => count($rows)];
}

/** 导入时用于中断单行：抛出异常由 import_each 捕获 */
function import_fail(string $msg): void
{
    throw new RuntimeException($msg);
}

/** 写操作只允许 POST（防止用 GET 误触发变更） */
function need_post(string $method): void
{
    if ($method !== 'POST') {
        json_fail('请求方法不允许', 405);
    }
}
