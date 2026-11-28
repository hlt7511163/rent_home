<?php
/**
 * 极简 SMTP 客户端（不依赖 composer / 外部库）
 *  支持：SSL 465、STARTTLS 587、明文 25
 *  配置通过环境变量注入（/etc/rental.env），不落代码：
 *    SMTP_HOST  SMTP_PORT  SMTP_USER  SMTP_PASS  SMTP_FROM  SMTP_FROM_NAME  SMTP_SECURE(ssl|tls|none)
 */
declare(strict_types=1);

function mail_cfg(): array
{
    static $conf = null;
    if (is_array($conf)) {
        return $conf;
    }
    // 优先级：环境变量（/etc/rental.env）> 数据库 sys_config（后台「邮件设置」页）
    $db = mail_db_conf();
    $pick = static function (string $envKey, string $dbKey, string $def = '') use ($db): string {
        $e = getenv($envKey);
        if ($e !== false && $e !== '') {
            return (string)$e;
        }
        return isset($db[$dbKey]) && $db[$dbKey] !== '' ? (string)$db[$dbKey] : $def;
    };
    $conf = [
        'host'      => $pick('SMTP_HOST', 'smtp_host'),
        'port'      => (int)$pick('SMTP_PORT', 'smtp_port', '465'),
        'user'      => $pick('SMTP_USER', 'smtp_user'),
        'pass'      => $pick('SMTP_PASS', 'smtp_pass'),
        'from'      => $pick('SMTP_FROM', 'smtp_from', ''),
        'from_name' => $pick('SMTP_FROM_NAME', 'smtp_from_name', '房东租赁管理系统'),
        'secure'    => strtolower($pick('SMTP_SECURE', 'smtp_secure', 'ssl')),
    ];
    return $conf;
}

/** 从数据库读 SMTP 配置（口令为 AES 密文，读出后解密） */
function mail_db_conf(): array
{
    static $rows = null;
    if (is_array($rows)) {
        return $rows;
    }
    $keys = ['smtp_host','smtp_port','smtp_secure','smtp_user','smtp_pass','smtp_from','smtp_from_name'];
    $rows = [];
    try {
        $list = db_all('SELECT k, v FROM sys_config WHERE k IN (?,?,?,?,?,?,?)', $keys);
        foreach ($list as $r) {
            $rows[(string)$r['k']] = (string)$r['v'];
        }
    } catch (Throwable $e) {
        $rows = [];
        return $rows;
    }
    if (!empty($rows['smtp_pass'])) {
        try {
            $rows['smtp_pass'] = dec_field($rows['smtp_pass']);
        } catch (Throwable $e) {
            $rows['smtp_pass'] = '';
        }
    }
    return $rows;
}

function mail_is_configured(): bool
{
    $c = mail_cfg();
    return $c['host'] !== '' && $c['user'] !== '';
}

/** 用一份临时参数覆盖已存配置（用于「还没保存就点测试」的场景，不落库） */
function mail_cfg_merge(array $base, array $ov): array
{
    foreach (['host', 'port', 'secure', 'user', 'pass', 'from', 'from_name'] as $k) {
        if (array_key_exists($k, $ov) && $ov[$k] !== '' && $ov[$k] !== 0) {
            $base[$k] = $ov[$k];
        }
    }
    if (($base['from'] ?? '') === '') {
        $base['from'] = $base['user'];
    }
    $base['secure'] = in_array(strtolower((string)$base['secure']), ['ssl', 'tls', 'none'], true)
        ? strtolower((string)$base['secure']) : 'ssl';
    $base['port'] = (int)$base['port'] ?: 465;
    return $base;
}

/** 读取 SMTP 多行响应，返回 [code, text] */
function smtp_read($fp): array
{
    $text = '';
    while (($line = fgets($fp, 515)) !== false) {
        $text .= $line;
        // 形如 "250-..." 继续读，"250 ..." 结束
        if (strlen($line) > 3 && $line[3] === ' ') {
            break;
        }
    }
    return [(int)substr($text, 0, 3), trim($text)];
}

function smtp_cmd($fp, string $cmd, array $expect = [250]): string
{
    fwrite($fp, $cmd . "\r\n");
    [$code, $text] = smtp_read($fp);
    if (!in_array($code, $expect, true)) {
        throw new RuntimeException('SMTP 拒绝：' . $text);
    }
    return $text;
}

function smtp_data($fp, string $data): void
{
    smtp_cmd($fp, 'DATA', [354]);
    fwrite($fp, $data);
    smtp_cmd($fp, '.', [250]);
}

/**
 * 发送 HTML 邮件。失败抛 RuntimeException，调用方转成友好提示。
 */
function smtp_send(string $to, string $subject, string $html, array $override = []): void
{
    if (!filter_var($to, FILTER_VALIDATE_EMAIL)) {
        throw new RuntimeException('收件邮箱格式不正确');
    }
    $c = mail_cfg();
    if ($override) {
        $c = mail_cfg_merge($c, $override);
    }
    if ($c['host'] === '' || $c['user'] === '') {
        throw new RuntimeException('未配置邮件服务器：请在上方填写服务器地址、发件账号和授权码，点「保存配置」；也可以直接点「发送测试邮件」用当前填写的参数试发');
    }
    // 发件地址必须和认证账号同域，否则服务商会直接 502/553 拒收
    if ($c['from'] === '' || !filter_var($c['from'], FILTER_VALIDATE_EMAIL) || preg_match('/@localhost$/', $c['from'])) {
        $c['from'] = $c['user'];
    }

    $ssl  = $c['secure'] === 'ssl';
    $addr = ($ssl ? 'ssl://' : '') . $c['host'] . ':' . $c['port'];
    $ctx  = stream_context_create(['ssl' => ['SNI_enabled' => true, 'verify_peer' => true, 'verify_peer_name' => true]]);
    $fp = @stream_socket_client($addr, $errno, $errstr, 10, STREAM_CLIENT_CONNECT, $ctx);
    if (!$fp) {
        throw new RuntimeException('连接邮件服务器失败：' . ($errstr ?: $errno));
    }
    stream_set_timeout($fp, 10);

    try {
        [, $greet] = smtp_read($fp);
        smtp_cmd($fp, 'EHLO ' . ($_SERVER['SERVER_NAME'] ?? 'localhost'), [250]);
        if ($c['secure'] === 'tls') {
            smtp_cmd($fp, 'STARTTLS', [220]);
            if (!stream_socket_enable_crypto($fp, true, STREAM_CRYPTO_METHOD_TLS_CLIENT)) {
                throw new RuntimeException('STARTTLS 握手失败');
            }
            smtp_cmd($fp, 'EHLO ' . ($_SERVER['SERVER_NAME'] ?? 'localhost'), [250]);
        }
        smtp_cmd($fp, 'AUTH LOGIN', [334]);
        smtp_cmd($fp, base64_encode($c['user']), [334]);
        smtp_cmd($fp, base64_encode($c['pass']), [235]);
        smtp_cmd($fp, 'MAIL FROM:<' . $c['from'] . '>', [250]);
        smtp_cmd($fp, 'RCPT TO:<' . $to . '>', [250, 251]);

        $fromName = '=?UTF-8?B?' . base64_encode($c['from_name']) . '?=';
        $subj     = '=?UTF-8?B?' . base64_encode($subject) . '?=';
        $body     = chunk_split(base64_encode($html), 76, "\r\n");
        $head  = 'From: ' . $fromName . ' <' . $c['from'] . ">\r\n";
        $head .= 'To: <' . $to . ">\r\n";
        $head .= 'Subject: ' . $subj . "\r\n";
        $head .= "MIME-Version: 1.0\r\n";
        $head .= "Content-Type: text/html; charset=UTF-8\r\n";
        $head .= "Content-Transfer-Encoding: base64\r\n";
        $head .= 'Date: ' . date('r') . "\r\n";
        $head .= 'Message-ID: <' . bin2hex(random_bytes(8)) . '@' . $c['host'] . ">\r\n";
        $data = $head . "\r\n" . $body . "\r\n";
        smtp_data($fp, $data);
    } finally {
        @fwrite($fp, "QUIT\r\n");
        @fclose($fp);
    }
}

/** 统一的验证码邮件正文 */
function mail_code_body(string $code, string $purpose, int $minutes): string
{
    $action = $purpose === 'reset' ? '重置登录口令' : ($purpose === 'test' ? '测试邮件服务器' : '绑定邮箱');
    return '<div style="font-family:-apple-system,Microsoft YaHei,sans-serif;max-width:520px;margin:0 auto;padding:24px">'
        . '<h2 style="font-size:18px;margin:0 0 12px">房东租赁管理系统</h2>'
        . '<p style="color:#555">你正在' . $action . '，本次验证码为：</p>'
        . '<p style="font-size:28px;letter-spacing:6px;font-weight:600;color:#0d7a5f;margin:12px 0">' . $code . '</p>'
        . '<p style="color:#888;font-size:13px">' . $minutes . ' 分钟内有效，仅可使用一次。非本人操作请忽略本邮件并立即联系管理员。</p>'
        . '</div>';
}
