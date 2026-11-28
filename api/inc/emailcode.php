<?php
/**
 * 邮箱验证码：发送 / 校验 / 重置口令 / 绑定邮箱
 *  - 验证码 6 位，10 分钟有效，一次性使用，最多试 5 次
 *  - 库里只存 HMAC-SHA256 摘要（用 APP_DATA_KEY 做密钥），不存明文
 *  - 频控：同一账号 60 秒一次、每小时 5 次；同一 IP 每小时 10 次
 */
declare(strict_types=1);

const CODE_TTL_MIN     = 10;
const CODE_MAX_TRIES   = 5;
const CODE_GAP_SEC     = 60;
const CODE_HOUR_LIMIT  = 5;
const CODE_IP_HOUR_LMT = 10;

function code_hash(string $code, string $purpose): string
{
    return hash_hmac('sha256', $purpose . '|' . $code, (string)cfg('app.data_key'));
}

/** 本接口错误统一用 json_fail 抛出，这里只做业务 */
function code_send(int $userId, string $email, string $purpose): void
{
    $email = trim($email);
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        json_fail('邮箱地址格式不正确', 400, 3101);
    }
    // 频控：同账号 60 秒间隔
    $last = db_one('SELECT created_at FROM sys_email_code WHERE user_id = ? ORDER BY id DESC LIMIT 1', [$userId]);
    if ($last && strtotime($last['created_at']) > time() - CODE_GAP_SEC) {
        json_fail('验证码已发送，请 ' . CODE_GAP_SEC . ' 秒后再试', 429, 3102);
    }
    $hour = (int)db_val('SELECT COUNT(*) FROM sys_email_code WHERE user_id = ? AND created_at > DATE_SUB(NOW(), INTERVAL 1 HOUR)', [$userId]);
    if ($hour >= CODE_HOUR_LIMIT) {
        json_fail('本小时发送次数过多，请稍后再试', 429, 3103);
    }
    $ipHour = (int)db_val('SELECT COUNT(*) FROM sys_email_code WHERE ip = ? AND created_at > DATE_SUB(NOW(), INTERVAL 1 HOUR)', [client_ip()]);
    if ($ipHour >= CODE_IP_HOUR_LMT) {
        json_fail('请求过于频繁，请稍后再试', 429, 3104);
    }

    $code = str_pad((string)random_int(0, 999999), 6, '0', STR_PAD_LEFT);
    db_exec(
        'INSERT INTO sys_email_code (user_id, email, purpose, code_hash, ip, expires_at)
         VALUES (?,?,?,?,?, DATE_ADD(NOW(), INTERVAL ? MINUTE))',
        [$userId, pii_enc($email), $purpose, code_hash($code, $purpose), client_ip(), CODE_TTL_MIN]
    );
    $id = (int)db()->lastInsertId();

    try {
        smtp_send($email, '【房东租赁】验证码 ' . $code, mail_code_body($code, $purpose, CODE_TTL_MIN));
    } catch (Throwable $e) {
        db_exec('DELETE FROM sys_email_code WHERE id = ?', [$id]);
        log_op('auth', 'code_send_fail', $email, $e->getMessage());
        json_fail('邮件发送失败：' . $e->getMessage(), 500, 3105);
    }
    log_op('auth', 'code_send', mask_email($email), '验证码已发送(' . $purpose . ')');
}

/** 校验并消费验证码；失败返回 false（不抛异常，便于登录前流程） */
function code_verify(int $userId, string $code, string $purpose): bool
{
    $code = preg_replace('/\D/', '', $code) ?? '';
    if (strlen($code) !== 6) {
        return false;
    }
    $row = db_one(
        'SELECT * FROM sys_email_code WHERE user_id = ? AND purpose = ? AND used = 0 AND expires_at > NOW()
         ORDER BY id DESC LIMIT 1',
        [$userId, $purpose]
    );
    if (!$row || (int)$row['tries'] >= CODE_MAX_TRIES) {
        return false;
    }
    db_exec('UPDATE sys_email_code SET tries = tries + 1 WHERE id = ?', [$row['id']]);
    if (!hash_equals($row['code_hash'], code_hash($code, $purpose))) {
        return false;
    }
    db_exec('UPDATE sys_email_code SET used = 1 WHERE id = ?', [$row['id']]);
    db_exec('DELETE FROM sys_email_code WHERE user_id = ? AND purpose = ? AND used = 1', [$userId, $purpose]);
    return true;
}

function mask_email(string $e): string
{
    $at = strpos($e, '@');
    if ($at === false || $at === 0) {
        return $e;
    }
    $name = substr($e, 0, $at);
    $keep = strlen($name) <= 2 ? 1 : 2;
    return substr($name, 0, $keep) . str_repeat('*', max(1, strlen($name) - $keep)) . substr($e, $at);
}

// ---------------- 登录前：忘记口令（账号 + 邮箱验证码） ----------------
function auth_reset_send(string $username): void
{
    $username = trim($username);
    if ($username === '') {
        json_fail('请输入账号', 400, 3111);
    }
    $u = db_one('SELECT * FROM sys_user WHERE username = ? LIMIT 1', [$username]);
    $mail = $u ? pii_user_email($u) : '';
    // 不区分“账号不存在/未绑定邮箱”，避免账号枚举
    if (!$u || $mail === '' || (int)$u['status'] !== 1) {
        log_op('auth', 'reset_send_miss', $username, '账号不存在或未绑定邮箱');
        json_fail('该账号未绑定邮箱，请联系管理员处理', 400, 3112);
    }
    code_send((int)$u['id'], $mail, 'reset');
    json_ok(['email' => mask_email($mail), 'ttl' => CODE_TTL_MIN * 60]);
}

function auth_reset_apply(string $username, string $code, string $newPwd): void
{
    $username = trim($username);
    $u = db_one('SELECT * FROM sys_user WHERE username = ? LIMIT 1', [$username]);
    if (!$u) {
        log_login($username, false, '重置口令失败：账号不存在');
        json_fail('验证码错误或已过期', 400, 3113);
    }
    $err = pwd_check($newPwd);
    if ($err !== '') {
        json_fail($err, 400, 3114);
    }
    if (!code_verify((int)$u['id'], $code, 'reset')) {
        log_login($username, false, '重置口令失败：验证码不正确');
        json_fail('验证码错误或已过期', 400, 3113);
    }
    db_exec(
        'UPDATE sys_user SET password_hash = ?, pwd_update_at = NOW(), login_fail_count = 0, lock_until = NULL WHERE id = ?',
        [password_hash($newPwd, PASSWORD_BCRYPT, ['cost' => 10]), $u['id']]
    );
    // 该账号所有会话强制下线
    db_exec('DELETE FROM sys_session WHERE user_id = ?', [$u['id']]);
    log_login($username, true, '通过邮箱验证码重置口令');
    log_op('auth', 'reset_pwd', $username, '邮箱验证码重置口令成功');
    json_ok(['reset' => true]);
}

// ---------------- 登录后：换绑邮箱（先验证原邮箱，再验证新邮箱） ----------------
const OLDMARK_PURPOSE = 'oldmail_ok';

function oldmail_mark(int $uid): void
{
    db_exec("DELETE FROM sys_email_code WHERE user_id = ? AND purpose = ?", [$uid, OLDMARK_PURPOSE]);
    db_exec(
        'INSERT INTO sys_email_code (user_id, email, purpose, code_hash, ip, expires_at)
         VALUES (?,?,?,"-",?, DATE_ADD(NOW(), INTERVAL 10 MINUTE))',
        [$uid, pii_enc(''), OLDMARK_PURPOSE, client_ip()]
    );
}

function oldmail_marked(int $uid): bool
{
    return (bool)db_one(
        "SELECT id FROM sys_email_code WHERE user_id = ? AND purpose = ? AND expires_at > NOW() ORDER BY id DESC LIMIT 1",
        [$uid, OLDMARK_PURPOSE]
    );
}

function oldmail_clear(int $uid): void
{
    db_exec("DELETE FROM sys_email_code WHERE user_id = ? AND purpose = ?", [$uid, OLDMARK_PURPOSE]);
}

/** 第一步：验证码发到「当前已绑定」的原邮箱 */
function auth_email_old_send(array $user): void
{
    $old = pii_user_email($user);
    if ($old === '') {
        json_fail('当前账号还没有绑定邮箱，请直接绑定新邮箱', 400, 3131);
    }
    code_send((int)$user['id'], $old, 'oldmail');
    json_ok(['email' => mask_email($old), 'ttl' => CODE_TTL_MIN * 60]);
}

/** 第二步：校验原邮箱验证码，通过后把验证码发送到新邮箱 */
function auth_email_new_send(array $user, string $oldCode, string $newEmail): void
{
    $uid = (int)$user['id'];
    $newEmail = trim($newEmail);
    if (!filter_var($newEmail, FILTER_VALIDATE_EMAIL)) {
        json_fail('新邮箱格式不正确', 400, 3132);
    }
    $old = pii_user_email($user);
    if ($old === '') {
        json_fail('当前账号未绑定邮箱，请直接绑定', 400, 3131);
    }
    if (strcasecmp($old, $newEmail) === 0) {
        json_fail('新邮箱与当前邮箱相同，无需更换', 400, 3133);
    }
    if (db_one('SELECT id FROM sys_user WHERE email_hash = ? AND id <> ? LIMIT 1', [pii_email_hash($newEmail), $uid])) {
        json_fail('该邮箱已被其他账号绑定', 400, 3121);
    }
    if (!code_verify($uid, $oldCode, 'oldmail')) {
        log_op('auth', 'email_old_fail', (string)$uid, '换绑邮箱：原邮箱验证码错误');
        json_fail('原邮箱验证码错误或已过期', 400, 3134);
    }
    oldmail_mark($uid);
    code_send($uid, $newEmail, 'bind');
    log_op('auth', 'email_old_ok', (string)$uid, '换绑邮箱：原邮箱已验证，验证码已发至新邮箱');
    json_ok(['email' => mask_email($newEmail)]);
}

// ---------------- 登录后：绑定 / 换绑邮箱，改密走邮箱验证 ----------------
function auth_bind_send(array $user, string $email): void
{
    $role = $user['role'] ?? '';
    $uid  = (int)($user['id'] ?? 0);
    if (pii_user_email($user) !== '') {
        json_fail('已有绑定邮箱，换绑请先验证原邮箱（换绑流程：原邮箱验证码 → 新邮箱验证码）', 400, 3124);
    }
    if (db_one('SELECT id FROM sys_user WHERE email_hash = ? AND id <> ? LIMIT 1', [pii_email_hash($email), $uid])) {
        json_fail('该邮箱已被其他账号绑定', 400, 3121);
    }
    code_send($uid, $email, 'bind');
    json_ok(['email' => mask_email(trim($email))]);
}

function auth_bind_apply(array $user, string $email, string $code): void
{
    $uid = (int)($user['id'] ?? 0);
    $old = pii_user_email($user);
    // 已有邮箱：必须先通过原邮箱验证（第二步会写入 10 分钟有效的通过标记）
    if ($old !== '' && !oldmail_marked($uid)) {
        log_op('auth', 'email_change_denied', (string)$uid, '未验证原邮箱就尝试换绑');
        json_fail('请先验证原邮箱（原邮箱验证码通过后才能换新邮箱）', 400, 3125);
    }
    if (!code_verify($uid, $code, 'bind')) {
        json_fail('验证码错误或已过期', 400, 3122);
    }
    db_exec(
        'UPDATE sys_user SET email = ?, email_hash = ?, email_verified_at = NOW() WHERE id = ?',
        [pii_enc(trim($email)), pii_email_hash(trim($email)), $uid]
    );
    oldmail_clear($uid);
    log_op('auth', $old === '' ? 'bind_email' : 'change_email', (string)$uid,
        $old === '' ? '绑定邮箱 ' . mask_email(trim($email)) : '换绑邮箱 ' . mask_email($old) . ' → ' . mask_email(trim($email)));
    json_ok(['email' => mask_email(trim($email))]);
}

/** 已登录用户：手机号/邮箱验证码改密（这里用邮箱） */
function auth_change_pwd_by_code(array $user, string $code, string $newPwd): void
{
    $err = pwd_check($newPwd);
    if ($err !== '') {
        json_fail($err, 400, 3002);
    }
    if (!code_verify((int)$user['id'], $code, 'reset')) {
        json_fail('验证码错误或已过期', 400, 3004);
    }
    db_exec(
        'UPDATE sys_user SET password_hash = ?, pwd_update_at = NOW() WHERE id = ?',
        [password_hash($newPwd, PASSWORD_BCRYPT, ['cost' => 10]), $user['id']]
    );
    db_exec('DELETE FROM sys_session WHERE user_id = ?', [$user['id']]);
    setcookie(COOKIE_NAME, '', cookie_options(time() - 3600));
    log_op('auth', 'change_pwd_code', (string)$user['id'], '邮箱验证码改密成功');
    json_ok(['relogin' => true]);
}
