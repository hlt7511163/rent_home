<?php
/**
 * API 单一入口
 *   访问形式： /api/?r=模块.动作
 *   写操作： POST/PUT/DELETE + 请求头 X-CSRF-Token
 *   返回：  {"code":0,"msg":"ok","data":...}
 */
declare(strict_types=1);

// 先关闭错误输出，避免 config/扩展告警以 HTML 形式污染 JSON；随后按 APP_DEBUG 恢复。
ini_set('display_errors', '0');
ini_set('log_errors', '1');
error_reporting(E_ALL);

require __DIR__ . '/inc/config.php';
require __DIR__ . '/inc/security.php';
require __DIR__ . '/inc/db.php';
require __DIR__ . '/inc/pii.php';
require __DIR__ . '/inc/auth.php';
require __DIR__ . '/inc/mail.php';
require __DIR__ . '/inc/emailcode.php';
require __DIR__ . '/inc/contracttpl.php';
require __DIR__ . '/inc/idphoto.php';

// 不向客户端暴露错误细节（等保三级：避免敏感信息泄露），细节写本地日志
ini_set('display_errors', cfg('app.debug') ? '1' : '0');
error_reporting(E_ALL);

set_exception_handler(function (Throwable $e) {
    error_log('[API] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    json_fail(cfg('app.debug') ? $e->getMessage() : '服务器处理异常，请稍后重试', 500, 9000);
});

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$route  = (string)($_GET['r'] ?? '');
if (!preg_match('/^([a-z]+)\.([a-zA-Z_]+)$/', $route, $m)) {
    json_fail('接口地址不正确', 400, 4001);
}
[, $mod, $act] = $m;

$allowed = ['auth', 'dashboard', 'house', 'tenant', 'contract', 'bill', 'meter', 'repair', 'notice', 'report', 'system', 'mine', 'recycle', 'pay'];
if (!in_array($mod, $allowed, true)) {
    json_fail('接口不存在', 404, 4004);
}

// ---- 登录态 ----
if ($mod === 'auth') {
    $handler = 'auth_' . strtolower($act);
    $public  = ['login', 'me', 'logout', 'change_pwd', 'reset_send', 'reset_apply', 'register',
                'code_send', 'code_change_pwd', 'bind_send', 'bind_apply', 'email_old_send', 'email_new_send'];
    if (!in_array($act, $public, true)) {
        json_fail('接口不存在', 404, 4004);
    }
    if (in_array($act, ['login', 'logout', 'change_pwd', 'reset_send', 'reset_apply', 'register',
                        'code_send', 'code_change_pwd', 'bind_send', 'bind_apply', 'email_old_send', 'email_new_send'], true)) {
        if ($method !== 'POST') {
            json_fail('请求方法不允许', 405, 4005);
        }
    }
    if ($act === 'register') {
        $b = input();
        json_ok(auth_register(
            (string)param($b, 'name', '', 'str'),
            (string)param($b, 'phone', '', 'str'),
            (string)param($b, 'password', '', 'str'),
            (string)param($b, 'email', '', 'str')
        ));
    }
    if ($act === 'login') {
        $b = input();
        json_ok(auth_login((string)param($b, 'username', '', 'str'), (string)param($b, 'password', '', 'str')));
    }
    if ($act === 'logout') {
        require_csrf();
        auth_logout();
    }
    if ($act === 'change_pwd') {
        require_csrf();
        $b = input();
        auth_change_pwd((string)param($b, 'old_password', '', 'str'), (string)param($b, 'new_password', '', 'str'));
    }
    // 登录前：忘记口令（发码 / 用码重置）
    if ($act === 'reset_send') {
        $b = input();
        auth_reset_send((string)param($b, 'username', '', 'str'));
    }
    if ($act === 'reset_apply') {
        $b = input();
        auth_reset_apply(
            (string)param($b, 'username', '', 'str'),
            (string)param($b, 'code', '', 'str'),
            (string)param($b, 'new_password', '', 'str')
        );
    }
    // 以下需要已登录
    if (in_array($act, ['code_send', 'code_change_pwd', 'bind_send', 'bind_apply', 'email_old_send', 'email_new_send'], true)) {
        $u = auth_user();
        if (!$u) {
            json_fail('登录已失效', 401, 2001);
        }
        require_csrf();
        $b = input();
        if ($act === 'code_send') {
            // 已登录改密：验证码发到本人已绑定邮箱
            $mail = pii_user_email($u);
            if ($mail === '') {
                json_fail('尚未绑定邮箱，请先在「我的」绑定', 400, 3123);
            }
            code_send((int)$u['id'], $mail, 'reset');
            json_ok(['email' => mask_email($mail), 'ttl' => CODE_TTL_MIN * 60]);
        }
        if ($act === 'code_change_pwd') {
            auth_change_pwd_by_code($u, (string)param($b, 'code', '', 'str'), (string)param($b, 'new_password', '', 'str'));
        }
        if ($act === 'bind_send') {
            auth_bind_send($u, (string)param($b, 'email', '', 'str'));
        }
        if ($act === 'bind_apply') {
            auth_bind_apply($u, (string)param($b, 'email', '', 'str'), (string)param($b, 'code', '', 'str'));
        }
        if ($act === 'email_old_send') {
            auth_email_old_send($u);
        }
        if ($act === 'email_new_send') {
            auth_email_new_send($u, (string)param($b, 'old_code', '', 'str'), (string)param($b, 'email', '', 'str'));
        }
    }
    // me
    $u = auth_user();
    if (!$u) {
        json_fail('未登录', 401, 2001);
    }
    json_ok(['user' => $u['user'], 'csrf' => $u['csrf_token']]);
}

// ---- 业务接口：先鉴权再分发 ----
$user = require_auth($mod, $act);

$writes = ['POST', 'PUT', 'DELETE'];
if (in_array($method, $writes, true)) {
    require_csrf();
}

$file = __DIR__ . '/modules/' . $mod . '.php';
if (!is_file($file)) {
    json_fail('接口未实现', 404, 4004);
}
require $file;
$fn = $mod . '_handle';
if (!function_exists($fn)) {
    json_fail('接口未实现', 404, 4004);
}
$fn($act, $user, $method);
json_fail('未知操作', 404, 4004);
