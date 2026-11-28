<?php
/**
 * 一次性迁移：把库里已有的明文 姓名/手机号/邮箱 转成密文，并补 email_hash
 * 用法（仅命令行）： php8.4 /var/www/rental/api/migrate-encrypt.php
 * 可重复执行：已经是密文的字段不会被二次加密
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("CLI only\n");
}

require __DIR__ . '/inc/config.php';
require __DIR__ . '/inc/security.php';
require __DIR__ . '/inc/db.php';
require __DIR__ . '/inc/pii.php';

/** 判断：为空 / 已是本系统密文 / 仍是明文 */
function looks_plain(string $v): bool
{
    if ($v === '') {
        return false;
    }
    $raw = base64_decode($v, true);
    if ($raw !== false && strlen($raw) >= 32) {
        $p = dec_field($v);
        if ($p !== '') {
            return false; // 能解密 → 已是密文
        }
    }
    return true;
}

$stat = ['tenant' => 0, 'user' => 0];

// ---- 租客 ----
$rows = db_all('SELECT id, name, phone, emergency_name, emergency_phone, remark FROM tenant');
$st = db()->prepare('UPDATE tenant SET name=?, phone=?, emergency_name=?, emergency_phone=?, remark=? WHERE id=?');
foreach ($rows as $r) {
    $changed = false;
    $vals = [];
    foreach (['name', 'phone', 'emergency_name', 'emergency_phone', 'remark'] as $f) {
        $v = (string)($r[$f] ?? '');
        if (looks_plain($v)) {
            $vals[$f] = enc_field($v);
            $changed = true;
        } else {
            $vals[$f] = $v;
        }
    }
    if ($changed) {
        $st->execute([$vals['name'], $vals['phone'], $vals['emergency_name'], $vals['emergency_phone'], $vals['remark'], (int)$r['id']]);
        $stat['tenant']++;
    }
}
echo "租客记录已加密：{$stat['tenant']} 条\n";

// ---- 系统用户 ----
$cols = db_all("SHOW COLUMNS FROM sys_user LIKE 'email_hash'");
$hasHash = $cols !== [];
$rows = db_all('SELECT id, phone, email FROM sys_user');
$sql = 'UPDATE sys_user SET phone=?, email=?' . ($hasHash ? ', email_hash=?' : '') . ' WHERE id=?';
$st = db()->prepare($sql);
foreach ($rows as $r) {
    $changed = false;
    $phone = (string)($r['phone'] ?? '');
    $email = (string)($r['email'] ?? '');
    if (looks_plain($phone)) {
        $phone = enc_field($phone);
        $changed = true;
    }
    if (looks_plain($email)) {
        $email = enc_field($email);
        $changed = true;
    }
    $mailPlain = dec_field($email);
    $args = [$phone, $email];
    if ($hasHash) {
        $args[] = $mailPlain === '' ? null : pii_email_hash($mailPlain);
    }
    $args[] = (int)$r['id'];
    // email_hash 缺失也补一次
    $needHash = $hasHash && $mailPlain !== '' && db_val('SELECT email_hash FROM sys_user WHERE id = ?', [(int)$r['id']]) === null;
    if ($changed || $needHash) {
        $st->execute($args);
        $stat['user']++;
    }
}
echo "系统用户已加密：{$stat['user']} 人\n";

// ---- 校验 ----
$bad = 0;
foreach (db_all('SELECT name FROM tenant') as $r) {
    if (dec_field((string)$r['name']) === '') {
        $bad++;
    }
}
echo $bad === 0 ? "校验通过：所有租客姓名均可解密\n" : "警告：{$bad} 条租客姓名仍无法解密，请检查 APP_DATA_KEY 是否与加密时一致\n";
