<?php
/**
 * 系统管理：账号、审计日志、在线会话、参数
 * 仅超级管理员可用（role_allow 已限制 system 模块）
 */
function system_handle(string $act, array $user, string $method): void
{
    switch ($act) {
        case 'users':
            [$page, $size, $offset] = page_params();
            $kw = trim((string)($_GET['keyword'] ?? ''));
            $w = 'deleted_at IS NULL';
            $args = [];
            if ($kw !== '') {
                $like = '%' . $kw . '%';
                $w = '(username LIKE ? OR real_name LIKE ?)';
                $args = [$like, $like];
                // 邮箱/手机号在库里是密文：邮箱走盲索引精确命中，再整体解密做模糊命中
                $ids = [];
                $hit = db_val('SELECT id FROM sys_user WHERE email_hash = ?', [pii_email_hash($kw)]);
                if ($hit) {
                    $ids[] = (int)$hit;
                }
                foreach (db_all('SELECT id, email, phone FROM sys_user') as $r) {
                    $e = pii_dec((string)$r['email']);
                    $p = pii_dec((string)$r['phone']);
                    if (($e !== '' && mb_stripos($e, $kw) !== false) || ($p !== '' && strpos($p, $kw) !== false)) {
                        $ids[] = (int)$r['id'];
                    }
                }
                $in = pii_id_in($ids);
                if ($in !== '') {
                    $w .= ' OR id IN (' . $in . ')';
                }
                $w = '(' . $w . ')';
            }
            $w .= ' AND deleted_at IS NULL';
            $total = (int)db_val("SELECT COUNT(*) FROM sys_user WHERE $w", $args);
            $rows = db_all(
                "SELECT id, username, real_name, phone, email, role, tenant_id, status, pwd_update_at, last_login_at, last_login_ip, created_at
                 FROM sys_user WHERE $w ORDER BY id DESC LIMIT $size OFFSET $offset",
                $args
            );
            pii_rows($rows, ['phone', 'email']);
            json_ok(paged($rows, $total, $page, $size));

        case 'userSave':
            need_post($method);
            $b = input();
            $id = param($b, 'id', 0, 'int');
            $username = param($b, 'username', '', 'str');
            $realName = param($b, 'real_name', '', 'str');
            $phone = param($b, 'phone', '', 'str');
            $email = trim((string)param($b, 'email', '', 'str'));
            $role = param($b, 'role', 'landlord', 'str');
            $status = param($b, 'status', 1, 'int') ? 1 : 0;
            $tenantId = param($b, 'tenant_id', 0, 'int');
            if (!preg_match('/^[a-zA-Z0-9_]{3,20}$/', $username)) {
                json_fail('登录名须为 3-20 位字母、数字或下划线');
            }
            if (!in_array($role, ['admin', 'landlord', 'tenant'], true)) {
                json_fail('角色不正确');
            }
            if ($phone !== '' && !preg_match('/^1[3-9]\d{9}$/', $phone)) {
                json_fail('手机号格式不正确');
            }
            if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) {
                json_fail('邮箱格式不正确');
            }
            if ($email !== '') {
                $dupMail = db_one('SELECT id FROM sys_user WHERE email_hash = ?', [pii_email_hash($email)]);
                if ($dupMail && (int)$dupMail['id'] !== $id) {
                    json_fail('该邮箱已被其他账号绑定');
                }
            }
            $dup = db_one('SELECT id FROM sys_user WHERE username = ?', [$username]);
            if ($dup && (int)$dup['id'] !== $id) {
                json_fail('登录名已存在');
            }
            if ($role === 'tenant' && $tenantId <= 0) {
                json_fail('租客账号需绑定租客档案');
            }
            $pwd = param($b, 'password', '', 'str');
            if ($id > 0) {
                $exists = db_one('SELECT * FROM sys_user WHERE id = ?', [$id]);
                if (!$exists) {
                    json_fail('账号不存在', 404);
                }
                if ($exists['role'] === 'admin' && $role !== 'admin' && (int)db_val("SELECT COUNT(*) FROM sys_user WHERE role = 'admin'") <= 1) {
                    json_fail('系统至少保留一个超级管理员');
                }
                db_exec(
                    'UPDATE sys_user SET username=?, real_name=?, phone=?, email=?, email_hash=?, role=?, status=?, tenant_id=? WHERE id=?',
                    [$username, mb_substr($realName, 0, 32), pii_enc($phone), pii_enc($email), $email === '' ? null : pii_email_hash($email), $role, $status, $role === 'tenant' ? $tenantId : null, $id]
                );
                if ($pwd !== '') {
                    $err = pwd_check($pwd);
                    if ($err !== '') {
                        json_fail($err);
                    }
                    db_exec('UPDATE sys_user SET password_hash=?, pwd_update_at=NOW(), login_fail_count=0, lock_until=NULL WHERE id=?', [password_hash($pwd, PASSWORD_BCRYPT, ['cost' => 10]), $id]);
                    db_exec('DELETE FROM sys_session WHERE user_id = ?', [$id]);
                    log_op('system', 'reset_pwd', (string)$id, $username);
                }
                log_op('system', 'user_update', (string)$id, $username . '/' . $role);
                json_ok(['id' => $id]);
            }
            $err = pwd_check($pwd);
            if ($err !== '') {
                json_fail('初始口令不合规：' . $err);
            }
            db_exec(
                'INSERT INTO sys_user (username, password_hash, real_name, phone, email, email_hash, role, tenant_id, status, pwd_update_at)
                 VALUES (?,?,?,?,?,?,?,?,?,NOW())',
                [$username, password_hash($pwd, PASSWORD_BCRYPT, ['cost' => 10]), mb_substr($realName, 0, 32), pii_enc($phone), pii_enc($email), $email === '' ? null : pii_email_hash($email), $role, $role === 'tenant' ? $tenantId : null, $status]
            );
            $newId = (int)db()->lastInsertId();
            log_op('system', 'user_create', (string)$newId, $username . '/' . $role);
            json_ok(['id' => $newId]);

        case 'userDelete':
            need_post($method);
            $id = param(input(), 'id', 0, 'int');
            $u = db_one('SELECT * FROM sys_user WHERE id = ?', [$id]);
            if (!$u) {
                json_fail('账号不存在', 404);
            }
            if ($u['role'] === 'admin' && (int)db_val("SELECT COUNT(*) FROM sys_user WHERE role = 'admin'") <= 1) {
                json_fail('不能删除唯一的超级管理员');
            }
            db_exec('UPDATE sys_user SET deleted_at = NOW(), status = 0 WHERE id = ?', [$id]);
            db_exec('DELETE FROM sys_session WHERE user_id = ?', [$id]);
            log_op('system', 'user_delete', (string)$id, $u['username'] . '（移入回收站）');
            json_ok(['deleted' => $id]);

        case 'opLogs':
            [$page, $size, $offset] = page_params(30);
            $args = [];
            $w = '1=1';
            $date1 = param($_GET, 'date1', '', 'date');
            $date2 = param($_GET, 'date2', '', 'date');
            if ($date1) { $w .= ' AND created_at >= ?'; $args[] = $date1 . ' 00:00:00'; }
            if ($date2) { $w .= ' AND created_at <= ?'; $args[] = $date2 . ' 23:59:59'; }
            $kw = trim((string)($_GET['keyword'] ?? ''));
            if ($kw !== '') {
                $w .= ' AND (username LIKE ? OR module LIKE ? OR action LIKE ? OR detail LIKE ?)';
                $like = '%' . $kw . '%';
                array_push($args, $like, $like, $like, $like);
            }
            $total = (int)db_val("SELECT COUNT(*) FROM sys_op_log WHERE $w", $args);
            $rows = db_all("SELECT * FROM sys_op_log WHERE $w ORDER BY id DESC LIMIT $size OFFSET $offset", $args);
            json_ok(paged($rows, $total, $page, $size));

        case 'loginLogs':
            [$page, $size, $offset] = page_params(30);
            $args = [];
            $w = '1=1';
            $res = (int)($_GET['result'] ?? -1);
            if ($res >= 0) {
                $w .= ' AND result = ?';
                $args[] = $res;
            }
            $kw = trim((string)($_GET['keyword'] ?? ''));
            if ($kw !== '') {
                $w .= ' AND (username LIKE ? OR ip LIKE ?)';
                $args[] = '%' . $kw . '%';
                $args[] = '%' . $kw . '%';
            }
            $total = (int)db_val("SELECT COUNT(*) FROM sys_login_log WHERE $w", $args);
            $rows = db_all("SELECT * FROM sys_login_log WHERE $w ORDER BY id DESC LIMIT $size OFFSET $offset", $args);
            json_ok(paged($rows, $total, $page, $size));

        case 'sessions':
            $rows = db_all(
                "SELECT s.id, s.ip, s.user_agent, s.created_at, s.last_active, s.expires_at, u.username, u.real_name, u.role
                 FROM sys_session s JOIN sys_user u ON u.id = s.user_id WHERE s.expires_at > NOW() ORDER BY s.last_active DESC"
            );
            json_ok(['list' => $rows]);

        case 'kick':
            need_post($method);
            $id = param(input(), 'id', 0, 'int');
            db_exec('DELETE FROM sys_session WHERE id = ?', [$id]);
            log_op('system', 'kick', (string)$id, '强制下线');
            json_ok(['id' => $id]);

        case 'mailConf':
            $c = mail_db_conf();
            $envHost = (string)(getenv('SMTP_HOST') ?: '');
            json_ok([
                'host'      => $envHost !== '' ? $envHost : ($c['smtp_host'] ?? ''),
                'port'      => $envHost !== '' ? (int)(getenv('SMTP_PORT') ?: 465) : (int)($c['smtp_port'] ?? 465),
                'secure'    => $envHost !== '' ? (string)(getenv('SMTP_SECURE') ?: 'ssl') : ($c['smtp_secure'] ?? 'ssl'),
                'user'      => $envHost !== '' ? (string)(getenv('SMTP_USER') ?: '') : ($c['smtp_user'] ?? ''),
                'from'      => $envHost !== '' ? (string)(getenv('SMTP_FROM') ?: '') : ($c['smtp_from'] ?? ''),
                'from_name' => $envHost !== '' ? (string)(getenv('SMTP_FROM_NAME') ?: '') : ($c['smtp_from_name'] ?? ''),
                'pass_set'  => $envHost !== '' ? (getenv('SMTP_PASS') !== false && getenv('SMTP_PASS') !== '') : !empty($c['smtp_pass']),
                'source'    => $envHost !== '' ? 'env' : (!empty($c['smtp_host']) ? 'db' : 'none'),
            ]);

        case 'mailSave':
            need_post($method);
            $b = input();
            $host = trim((string)param($b, 'host', '', 'str'));
            $port = (int)param($b, 'port', 465, 'int');
            $secure = (string)param($b, 'secure', 'ssl', 'str');
            $user = trim((string)param($b, 'user', '', 'str'));
            $from = trim((string)param($b, 'from', '', 'str'));
            $fromName = trim((string)param($b, 'from_name', '', 'str'));
            $pass = (string)param($b, 'pass', '', 'str');
            if ($host === '') {
                json_fail('请填写邮件服务器地址');
            }
            if (!preg_match('/^[A-Za-z0-9.\-]{2,80}$/', $host)) {
                json_fail('服务器地址格式不正确');
            }
            if ($port < 1 || $port > 65535) {
                json_fail('端口不正确');
            }
            if (!in_array($secure, ['ssl', 'tls', 'none'], true)) {
                json_fail('加密方式不正确');
            }
            if (!filter_var($user, FILTER_VALIDATE_EMAIL)) {
                json_fail('发件账号需为邮箱地址');
            }
            if ($from !== '' && !filter_var($from, FILTER_VALIDATE_EMAIL)) {
                json_fail('发件地址格式不正确');
            }
            $save = [
                'smtp_host' => $host,
                'smtp_port' => (string)$port,
                'smtp_secure' => $secure,
                'smtp_user' => $user,
                'smtp_from' => $from !== '' ? $from : $user,
                'smtp_from_name' => mb_substr($fromName !== '' ? $fromName : '房东租赁管理系统', 0, 40),
            ];
            foreach ($save as $k => $v) {
                db_exec('INSERT INTO sys_config (k, v) VALUES (?,?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [$k, $v]);
            }
            // 口令留空表示不修改（页面上不回显明文）
            if ($pass !== '') {
                db_exec('INSERT INTO sys_config (k, v) VALUES (?,?) ON DUPLICATE KEY UPDATE v = VALUES(v)',
                    ['smtp_pass', enc_field($pass)]);
            }
            log_op('system', 'mail_conf', $host, 'SMTP 配置更新：' . $host . ':' . $port . '/' . $secure . '，口令' . ($pass !== '' ? '已更新' : '未改动'));
            json_ok(['saved' => true]);

        case 'mailTest':
            need_post($method);
            $b = input();
            $to = trim((string)param($b, 'email', '', 'str'));
            if ($to === '') {
                $me = db_one('SELECT email FROM sys_user WHERE id = ?', [(int)$user['id']]);
                $to = pii_dec((string)($me['email'] ?? ''));
            }
            if (!filter_var($to, FILTER_VALIDATE_EMAIL)) {
                json_fail('请先填写一个有效的收件邮箱（可在「账号管理」里给账号绑定邮箱）');
            }
            // 支持直接用表单里尚未保存的配置发信：避免“填好了却要先保存”这个坑
            $override = [
                'host'      => trim((string)param($b, 'host', '', 'str')),
                'port'      => (int)param($b, 'port', 0, 'int'),
                'secure'    => (string)param($b, 'secure', '', 'str'),
                'user'      => trim((string)param($b, 'user', '', 'str')),
                'pass'      => (string)param($b, 'pass', '', 'str'),
                'from'      => trim((string)param($b, 'from', '', 'str')),
                'from_name' => trim((string)param($b, 'from_name', '', 'str')),
            ];
            if ($override['host'] !== '' && $override['user'] !== '') {
                if (!preg_match('/^[a-zA-Z0-9.\-]{3,64}$/', $override['host'])) {
                    json_fail('邮件服务器地址格式不正确');
                }
                if (!filter_var($override['user'], FILTER_VALIDATE_EMAIL)) {
                    json_fail('发件账号需为邮箱地址');
                }
                if ($override['pass'] === '') {
                    // 没填授权码时：若库里已存过口令，就沿用已存口令
                    $saved = mail_cfg();
                    if (($saved['pass'] ?? '') === '') {
                        json_fail('请填写授权码后再测试（QQ/163 是邮箱设置里生成的授权码，不是登录密码）');
                    }
                }
                if ($override['port'] <= 0) {
                    $override['port'] = 465;
                }
                if (!in_array($override['secure'], ['ssl', 'tls', 'none'], true)) {
                    $override['secure'] = 'ssl';
                }
                if ($override['from'] === '') {
                    $override['from'] = $override['user'];
                }
            } else {
                $override = [];
            }
            try {
                smtp_send($to, '【房东租赁】邮件服务器测试', mail_code_body('123456', 'test', 10), $override);
            } catch (Throwable $e) {
                log_op('system', 'mail_test_fail', $to, $e->getMessage());
                json_fail('发送失败：' . $e->getMessage(), 500, 3201);
            }
            log_op('system', 'mail_test', $to, '测试邮件发送成功' . ($override ? '（使用表单未保存的配置）' : ''));
            json_ok(['to' => $to, 'used_form' => (bool)$override]);

        case 'contractTpl':
            json_ok([
                'template' => contract_tpl_get('contract_template', contract_tpl_default()),
                'is_default' => contract_tpl_get('contract_template') === '',
                'landlord_name'  => contract_tpl_get('landlord_name', ''),
                'landlord_phone' => contract_tpl_get('landlord_phone', ''),
                'landlord_addr'  => contract_tpl_get('landlord_addr', ''),
            ]);

        case 'contractTplSave':
            need_post($method);
            $b = input();
            $tpl = (string)param($b, 'template', '', 'str');
            if (trim($tpl) === '') {
                json_fail('模板内容不能为空，如需恢复默认请点「恢复默认模板」');
            }
            if (strlen($tpl) > 120000) {
                json_fail('模板内容过长（上限约 120KB）');
            }
            $map = [
                'contract_template' => $tpl,
                'landlord_name'  => mb_substr((string)param($b, 'landlord_name', '', 'str'), 0, 40),
                'landlord_phone' => mb_substr((string)param($b, 'landlord_phone', '', 'str'), 0, 20),
                'landlord_addr'  => mb_substr((string)param($b, 'landlord_addr', '', 'str'), 0, 120),
            ];
            foreach ($map as $k => $v) {
                db_exec('INSERT INTO sys_config (k, v) VALUES (?,?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [$k, $v]);
            }
            log_op('system', 'contract_tpl', 'template', '合同模板更新，长度 ' . strlen($tpl));
            json_ok(['saved' => true]);

        case 'contractTplPreview':
            need_post($method);
            $b = input();
            $tpl = (string)param($b, 'template', '', 'str');
            if (trim($tpl) === '') {
                $tpl = contract_tpl_default();
            }
            $sample = [
                'contract_no' => 'HT20261126-001', 'tenant_name' => '张伟（示例）', 'tenant_phone' => '13800138024',
                'tenant_id_card' => '4403**********1234', 'building_name' => '悦景公寓', 'room_code' => '1201',
                'layout' => '2室1厅', 'address' => '深圳市宝安区新湖路 88 号', 'rent' => 3200, 'deposit' => 3200,
                'pay_cycle' => 1, 'start_date' => date('Y-m-d'), 'end_date' => date('Y-m-d', strtotime('+1 year -1 day')),
                'sign_date' => date('Y-m-d'), 'remark' => '示例备注：水电费按表计算，押金退租时结清退还。',
            ];
            json_ok([
                'html' => strtr($tpl, contract_tpl_map($sample, [
                    'landlord_name'  => (string)param($b, 'landlord_name', '', 'str'),
                    'landlord_phone' => (string)param($b, 'landlord_phone', '', 'str'),
                    'landlord_addr'  => (string)param($b, 'landlord_addr', '', 'str'),
                ])),
                'style' => contract_tpl_style(),
            ]);

        case 'contractTplReset':
            need_post($method);
            db_exec('DELETE FROM sys_config WHERE k = ?', ['contract_template']);
            log_op('system', 'contract_tpl_reset', 'template', '恢复默认合同模板');
            json_ok(['template' => contract_tpl_default()]);

        case 'tplList':
            contract_tpl_seed();
            json_ok(['list' => contract_tpl_list(), 'landlord' => [
                'landlord_name'  => contract_tpl_get('landlord_name', ''),
                'landlord_phone' => contract_tpl_get('landlord_phone', ''),
                'landlord_addr'  => contract_tpl_get('landlord_addr', ''),
            ]]);

        case 'tplGet':
            $id = (int)($_GET['id'] ?? 0);
            json_ok([
                'id' => $id,
                'name' => contract_tpl_name($id),
                'template' => contract_tpl_content($id),
                'landlord_name'  => contract_tpl_get('landlord_name', ''),
                'landlord_phone' => contract_tpl_get('landlord_phone', ''),
                'landlord_addr'  => contract_tpl_get('landlord_addr', ''),
            ]);

        case 'tplSave':
            need_post($method);
            $b = input();
            $id = param($b, 'id', 0, 'int');
            $name = mb_substr(trim((string)param($b, 'name', '', 'str')), 0, 60);
            $tpl = (string)param($b, 'template', '', 'str');
            if ($name === '') {
                json_fail('请填写模板名称');
            }
            if (trim($tpl) === '') {
                json_fail('模板内容不能为空');
            }
            if (strlen($tpl) > 120000) {
                json_fail('模板内容过长（上限约 120KB）');
            }
            $tpl = contract_tpl_sanitize($tpl);
            $map = [
                'landlord_name'  => mb_substr((string)param($b, 'landlord_name', '', 'str'), 0, 40),
                'landlord_phone' => mb_substr((string)param($b, 'landlord_phone', '', 'str'), 0, 20),
                'landlord_addr'  => mb_substr((string)param($b, 'landlord_addr', '', 'str'), 0, 120),
            ];
            foreach ($map as $k => $v) {
                db_exec('INSERT INTO sys_config (k, v) VALUES (?,?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [$k, $v]);
            }
            if ($id > 0) {
                if (!db_one('SELECT id FROM contract_tpl WHERE id = ? AND deleted_at IS NULL', [$id])) {
                    json_fail('模板不存在', 404);
                }
                db_exec('UPDATE contract_tpl SET name=?, content=?, updated_at=NOW() WHERE id=?', [$name, $tpl, $id]);
                log_op('system', 'tpl_update', (string)$id, $name);
                json_ok(['id' => $id]);
            }
            db_exec('INSERT INTO contract_tpl (name, content, is_default, updated_at) VALUES (?,?,0,NOW())', [$name, $tpl]);
            $newId = (int)db()->lastInsertId();
            log_op('system', 'tpl_create', (string)$newId, $name);
            json_ok(['id' => $newId]);

        case 'tplDelete':
            need_post($method);
            $id = param(input(), 'id', 0, 'int');
            if ((int)db_val('SELECT is_default FROM contract_tpl WHERE id = ? AND deleted_at IS NULL', [$id]) === 1) {
                json_fail('默认模板不能删除，请先把其他模板设为默认');
            }
            db_exec('UPDATE contract_tpl SET deleted_at = NOW() WHERE id = ?', [$id]);
            log_op('system', 'tpl_delete', (string)$id, '模板软删除');
            json_ok(['id' => $id]);

        case 'tplSetDefault':
            need_post($method);
            $id = param(input(), 'id', 0, 'int');
            if (!db_one('SELECT id FROM contract_tpl WHERE id = ? AND deleted_at IS NULL', [$id])) {
                json_fail('模板不存在', 404);
            }
            db_exec('UPDATE contract_tpl SET is_default = 0 WHERE deleted_at IS NULL');
            db_exec('UPDATE contract_tpl SET is_default = 1 WHERE id = ?', [$id]);
            log_op('system', 'tpl_default', (string)$id, '设为默认模板');
            json_ok(['id' => $id]);

        case 'tplResetDefault':
            need_post($method);
            $id = param(input(), 'id', 0, 'int');
            if ($id <= 0) {
                json_fail('内置模板不需要恢复');
            }
            db_exec('UPDATE contract_tpl SET content = ?, updated_at = NOW() WHERE id = ?', [contract_tpl_default(), $id]);
            log_op('system', 'tpl_reset', (string)$id, '模板恢复内置标准版');
            json_ok(['id' => $id]);

        case 'idPwdInfo':
            json_ok([
                'set' => idphoto_pwd_hash() !== '',
                'updated_at' => (string)(db_val("SELECT v FROM sys_config WHERE k = 'id_view_pwd_at'") ?? ''),
            ]);

        case 'idPwdSet':
            need_post($method);
            $b = input();
            $pwd = (string)param($b, 'new_pwd', '', 'str');
            if (strlen($pwd) < 8 || strlen($pwd) > 20) {
                json_fail('查看密码长度需 8~20 位');
            }
            if (!preg_match('/[A-Za-z]/', $pwd) || !preg_match('/\d/', $pwd)) {
                json_fail('查看密码需同时包含字母和数字');
            }
            $old = idphoto_pwd_hash();
            $hash = password_hash($pwd, PASSWORD_DEFAULT);
            db_exec("INSERT INTO sys_config (k, v) VALUES ('id_view_pwd_hash', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [$hash]);
            db_exec("INSERT INTO sys_config (k, v) VALUES ('id_view_pwd_at', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [date('Y-m-d H:i:s')]);
            log_op('system', 'id_view_pwd_set', 'id_view_pwd_hash', $old === '' ? '首次设置证件查看密码' : '管理员重置证件查看密码（旧密码作废）');
            json_ok(['set' => true, 'updated_at' => date('Y-m-d H:i:s')]);

        case 'config':
            if ($method === 'GET') {
                $rows = db_all('SELECT k, v, remark FROM sys_config ORDER BY k');
                json_ok(['list' => $rows]);
            }
            need_post($method);
            $b = input();
            $k = param($b, 'k', '', 'str');
            $v = param($b, 'v', '', 'str');
            if ($k === '' || !preg_match('/^[a-zA-Z0-9_]{2,64}$/', $k)) {
                json_fail('参数键不合法');
            }
            db_exec('INSERT INTO sys_config (k, v) VALUES (?,?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [$k, $v]);
            log_op('system', 'config', $k, mb_substr($v, 0, 100));
            json_ok(['k' => $k]);

        default:
            json_fail('未知操作', 404);
    }
}
