<?php
/**
 * 身份鉴别与会话管理
 *  - 登录失败锁定（5 次 / 锁 15 分钟）+ IP 频控
 *  - 会话令牌仅存哈希，支持强制下线；30 分钟无操作自动失效
 *  - 写操作校验 CSRF Token
 */

const COOKIE_NAME = 'rt_sid';

function cookie_options(int $expires): array
{
    return [
        'expires'  => $expires,
        'path'     => '/',
        'secure'   => is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ];
}

function is_https(): bool
{
    if (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') {
        return true;
    }
    return !empty($_SERVER['HTTP_X_FORWARDED_PROTO']) && $_SERVER['HTTP_X_FORWARDED_PROTO'] === 'https';
}

/** 登录 */
function auth_login(string $username, string $password): array
{
    $username = trim($username);
    if ($username === '' || $password === '') {
        json_fail('请输入用户名和口令', 400, 1001);
    }
    // IP 维度频控：15 分钟内失败超过 20 次直接拒绝（防撞库）
    if (login_fail_by_ip(15) >= 20) {
        log_login($username, false, 'IP 频次超限');
        json_fail('尝试次数过多，请 15 分钟后再试', 429, 1002);
    }

    $u = db_one('SELECT * FROM sys_user WHERE username = ? LIMIT 1', [$username]);
    if (!$u) {
        log_login($username, false, '用户不存在');
        json_fail('用户名或口令错误', 401, 1003);
    }
    if ((int)$u['status'] !== 1) {
        log_login($username, false, '账号已停用');
        json_fail('账号已停用，请联系管理员', 403, 1004);
    }
    if (!empty($u['lock_until']) && strtotime($u['lock_until']) > time()) {
        log_login($username, false, '账号锁定中');
        json_fail('账号已锁定，请 ' . date('H:i', strtotime($u['lock_until'])) . ' 后再试', 403, 1005);
    }

    if (!password_verify($password, $u['password_hash'])) {
        $fail = (int)$u['login_fail_count'] + 1;
        $limit = (int)cfg('app.login_fail_limit');
        if ($fail >= $limit) {
            $lock = date('Y-m-d H:i:s', time() + (int)cfg('app.lock_minutes') * 60);
            db_exec('UPDATE sys_user SET login_fail_count = 0, lock_until = ? WHERE id = ?', [$lock, $u['id']]);
            log_login($username, false, '口令错误，触发锁定');
            json_fail('口令错误次数过多，账号锁定 ' . cfg('app.lock_minutes') . ' 分钟', 403, 1006);
        }
        db_exec('UPDATE sys_user SET login_fail_count = ? WHERE id = ?', [$fail, $u['id']]);
        log_login($username, false, '口令错误(' . $fail . '/' . $limit . ')');
        json_fail('用户名或口令错误', 401, 1003);
    }

    // 登录成功：清失败计数、重建会话
    $token = random_token(32);
    $csrf  = random_token(20);
    $ttl   = (int)cfg('app.session_ttl');
    db_exec('UPDATE sys_user SET login_fail_count = 0, lock_until = NULL, last_login_at = NOW(), last_login_ip = ? WHERE id = ?', [client_ip(), $u['id']]);
    db_exec('DELETE FROM sys_session WHERE user_id = ? AND (expires_at < NOW())', [$u['id']]);
    db_exec(
        'INSERT INTO sys_session (token_hash, user_id, csrf_token, ip, user_agent, expires_at) VALUES (?,?,?,?,?, DATE_ADD(NOW(), INTERVAL ? SECOND))',
        [hash('sha256', $token), $u['id'], $csrf, client_ip(), user_agent(), $ttl]
    );
    setcookie(COOKIE_NAME, $token, cookie_options(time() + $ttl));
    log_login($username, true, '登录成功');
    log_op('auth', 'login', $username, '登录成功');

    return [
        'user' => public_user($u),
        'csrf' => $csrf,
        'expires_in' => $ttl,
    ];
}

/** 当前会话用户；无有效会话返回 null */
function auth_user(): ?array
{
    static $cached = false;
    static $user = null;
    if ($cached) {
        return $user;
    }
    $cached = true;
    $token = $_COOKIE[COOKIE_NAME] ?? '';
    if ($token === '' || strlen($token) !== 64) {
        return $user = null;
    }
    $row = db_one(
        'SELECT s.id AS sid, s.csrf_token, s.last_active, s.expires_at, u.*
         FROM sys_session s JOIN sys_user u ON u.id = s.user_id
         WHERE s.token_hash = ? LIMIT 1',
        [hash('sha256', $token)]
    );
    if (!$row) {
        return $user = null;
    }
    $ttl = (int)cfg('app.session_ttl');
    if (strtotime($row['expires_at']) < time() || strtotime($row['last_active']) + $ttl < time()) {
        db_exec('DELETE FROM sys_session WHERE id = ?', [$row['sid']]);
        return $user = null;
    }
    if ((int)$row['status'] !== 1) {
        return $user = null;
    }
    // 活动续期
    db_exec('UPDATE sys_session SET last_active = NOW(), expires_at = DATE_ADD(NOW(), INTERVAL ? SECOND) WHERE id = ?', [$ttl, $row['sid']]);
    $user = $row;
    $user['user'] = public_user($row);
    return $user;
}

function public_user(array $u): array
{
    $rotateDays = (int)cfg('app.pwd_rotate_days');
    $needRotate = !empty($u['pwd_update_at']) && (time() - strtotime($u['pwd_update_at'])) > $rotateDays * 86400;
    $phone = pii_dec((string)($u['phone'] ?? ''));
    $mail  = pii_user_email($u);
    return [
        'id'        => (int)$u['id'],
        'username'  => $u['username'],
        'real_name' => $u['real_name'],
        'phone'     => $phone !== '' ? mask_phone($phone) : '',
        'email'     => $mail !== '' ? mask_email($mail) : '',
        'role'      => $u['role'],
        'tenant_id' => $u['tenant_id'] ? (int)$u['tenant_id'] : null,
        'need_pwd_rotate' => $needRotate,
    ];
}

/** 租客自助注册：建租客档案 + 账号（登录名=手机号），成功后直接登录 */
function auth_register(string $name, string $phone, string $password, string $email = ''): array
{
    $name = trim($name);
    $phone = trim($phone);
    $email = strtolower(trim($email));
    if (mb_strlen($name) < 2 || mb_strlen($name) > 16) {
        json_fail('请填写真实姓名（2-16 字）', 400, 3301);
    }
    if (!preg_match('/^1[3-9]\d{9}$/', $phone)) {
        json_fail('手机号格式不正确', 400, 3302);
    }
    $err = pwd_check($password);
    if ($err !== '') {
        json_fail($err, 400, 3303);
    }
    if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        json_fail('邮箱格式不正确', 400, 3304);
    }
    // 同 IP 10 分钟最多 3 次，防脚本刷号
    $cnt = (int)db_val(
        'SELECT COUNT(*) FROM sys_register_log WHERE ip = ? AND created_at > DATE_SUB(NOW(), INTERVAL 10 MINUTE)',
        [client_ip()]
    );
    if ($cnt >= 3) {
        json_fail('注册过于频繁，请稍后再试', 429, 3305);
    }
    if (db_one('SELECT id FROM sys_user WHERE username = ?', [$phone])) {
        json_fail('该手机号已注册，请直接登录', 400, 3306);
    }
    if ($email !== '' && db_one('SELECT id FROM sys_user WHERE email_hash = ?', [pii_email_hash($email)])) {
        json_fail('该邮箱已被其他账号使用', 400, 3308);
    }

    // 已有同手机号的租客档案（房东先录入过）就复用，避免重复档案
    $tenantId = 0;
    foreach (db_all('SELECT id, phone FROM tenant') as $t) {
        if ($phone !== '' && pii_dec((string)$t['phone']) === $phone) {
            $tenantId = (int)$t['id'];
            break;
        }
    }

    db()->beginTransaction();
    try {
        if ($tenantId <= 0) {
            db_exec("INSERT INTO tenant (name, phone, gender, remark, status) VALUES (?,?,0,'',0)", [pii_enc($name), pii_enc($phone)]);
            $tenantId = (int)db()->lastInsertId();
        }
        db_exec(
            'INSERT INTO sys_user (username, password_hash, real_name, phone, email, email_hash, role, tenant_id, status, pwd_update_at)
             VALUES (?,?,?,?,?,?,?,?,1,NOW())',
            [
                $phone,
                password_hash($password, PASSWORD_BCRYPT, ['cost' => 10]),
                mb_substr($name, 0, 32),
                pii_enc($phone),
                pii_enc($email),
                $email === '' ? null : pii_email_hash($email),
                'tenant',
                $tenantId,
            ]
        );
        db_exec('INSERT INTO sys_register_log (ip, phone_hash) VALUES (?,?)', [client_ip(), hash_hmac('sha256', $phone, (string)cfg('app.data_key'))]);
        db()->commit();
    } catch (Throwable $e) {
        db()->rollBack();
        error_log('[register] ' . $e->getMessage());
        json_fail('注册失败，请稍后重试', 500, 3307);
    }

    log_op('auth', 'register', (string)$tenantId, '租客自助注册：' . mask_phone($phone));
    return auth_login($phone, $password);
}

/** 权限：admin 全通；landlord 除系统管理外全通；tenant 仅本人相关 */
function role_allow(string $role, string $mod, string $act = ''): bool
{
    if ($role === 'admin') {
        return true;
    }
    if ($role === 'landlord') {
        return !in_array($mod, ['system'], true);
    }
    if ($role === 'tenant') {
        if (in_array($mod, ['mine', 'auth', 'notice'], true)) {
            return true;
        }
        // 租客看收款码（扫码缴费），仅只读
        if ($mod === 'pay') {
            return $act === 'channels';
        }
        // 租客只能自己提报修、看自己的报修详情，不能改派/改状态
        if ($mod === 'repair') {
            return in_array($act, ['create', 'detail'], true);
        }
        return false;
    }
    return false;
}

/** 强制登录并做模块级越权校验 */
function require_auth(string $mod = '', string $act = ''): array
{
    $u = auth_user();
    if (!$u) {
        json_fail('登录已失效，请重新登录', 401, 2001);
    }
    $GLOBALS['CUR_USER'] = $u['user'];
    if ($mod !== '' && !role_allow($u['user']['role'], $mod, $act)) {
        log_op('security', 'forbidden', $mod . '.' . $act, '越权访问被拒绝');
        json_fail('无权访问该功能', 403, 2002);
    }
    return $u['user'];
}

/** 写操作 CSRF 校验（双提交：Cookie 会话 + 请求头令牌） */
function require_csrf(): void
{
    $u = auth_user();
    $sent = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!$u || $sent === '' || !hash_equals($u['csrf_token'], $sent)) {
        log_op('security', 'csrf_reject', $_SERVER['REQUEST_URI'] ?? '', 'CSRF 校验失败');
        json_fail('请求校验失败，请刷新页面后重试', 403, 2003);
    }
}

function auth_logout(): void
{
    $u = auth_user();
    if ($u) {
        db_exec('DELETE FROM sys_session WHERE id = ?', [$u['sid']]);
        log_op('auth', 'logout', $u['user']['username'], '主动退出');
    }
    setcookie(COOKIE_NAME, '', cookie_options(time() - 3600));
    json_ok(['logout' => true]);
}

/** 修改口令（含复杂度校验、旧口令校验、改后其它会话失效） */
function auth_change_pwd(string $oldPwd, string $newPwd): void
{
    $u = auth_user();
    if (!$u) {
        json_fail('登录已失效', 401, 2001);
    }
    if (!password_verify($oldPwd, $u['password_hash'])) {
        log_op('auth', 'change_pwd', $u['user']['username'], '原口令错误');
        json_fail('原口令不正确', 400, 3001);
    }
    $err = pwd_check($newPwd);
    if ($err !== '') {
        json_fail($err, 400, 3002);
    }
    if ($newPwd === $oldPwd) {
        json_fail('新口令不能与原口令相同', 400, 3003);
    }
    db_exec('UPDATE sys_user SET password_hash = ?, pwd_update_at = NOW() WHERE id = ?', [password_hash($newPwd, PASSWORD_BCRYPT, ['cost' => 10]), $u['id']]);
    // 改密后其它会话立即失效（本会话保留并换发令牌）
    db_exec('DELETE FROM sys_session WHERE user_id = ? AND id <> ?', [$u['id'], $u['sid']]);
    $token = random_token(32);
    $csrf  = random_token(20);
    $ttl = (int)cfg('app.session_ttl');
    db_exec('UPDATE sys_session SET token_hash = ?, csrf_token = ?, expires_at = DATE_ADD(NOW(), INTERVAL ? SECOND) WHERE id = ?', [hash('sha256', $token), $csrf, $ttl, $u['sid']]);
    setcookie(COOKIE_NAME, $token, cookie_options(time() + $ttl));
    log_op('auth', 'change_pwd', $u['user']['username'], '口令修改成功');
    json_ok(['csrf' => $csrf]);
}
