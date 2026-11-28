<?php
/**
 * 用户导入工具（网页版）
 * 用途：sys_user 为空 / 需要批量建账号时，不依赖登录态，用一次性导入口令保护。
 * 部署：放到 /var/www/rental/api/user-import.php，访问 http://服务器:端口/api/user-import.php
 * 启用：在 /etc/rental.env 增加 IMPORT_KEY=随机串，然后 systemctl restart php8.4-fpm
 * 用完建议：从服务器删除本文件，或把 IMPORT_KEY 清空。
 */
declare(strict_types=1);

$INC = is_dir(__DIR__ . '/inc') ? __DIR__ . '/inc' : __DIR__ . '/api/inc';
require $INC . '/config.php';
require $INC . '/security.php';
require $INC . '/db.php';
require $INC . '/pii.php';

if (session_status() !== PHP_SESSION_ACTIVE) {
    session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'httponly' => true, 'samesite' => 'Lax']);
    session_start();
}
header('Cache-Control: no-store, no-cache, must-revalidate');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: no-referrer');
header("Content-Security-Policy: default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; base-uri 'none'; form-action 'self'");

$KEY = (string)(getenv('IMPORT_KEY') ?: '');
$unlocked = !empty($_SESSION['uimp_ok']) && (time() - (int)($_SESSION['uimp_at'] ?? 0) < 1800);
if (!$unlocked) {
    $_SESSION['uimp_ok'] = false;
}
$csrf = $_SESSION['uimp_csrf'] ?? '';
if ($csrf === '') {
    $csrf = bin2hex(random_bytes(16));
    $_SESSION['uimp_csrf'] = $csrf;
}

function h($s): string
{
    return htmlspecialchars((string)$s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function role_name(string $r): string
{
    return ['admin' => '超级管理员', 'landlord' => '房东/员工', 'tenant' => '租客'][$r] ?? $r;
}

/** 校验一行用户数据，返回 [错误信息, 规整后的数组] */
function check_user(array $row, array &$seenUser, array &$seenMail): array
{
    $username = trim((string)($row['username'] ?? ''));
    $password = (string)($row['password'] ?? '');
    $realName = trim((string)($row['real_name'] ?? ''));
    $role     = strtolower(trim((string)($row['role'] ?? 'landlord'))) ?: 'landlord';
    $phone    = trim((string)($row['phone'] ?? ''));
    $email    = strtolower(trim((string)($row['email'] ?? '')));
    $tenantId = trim((string)($row['tenant_id'] ?? ''));

    if (!preg_match('/^[a-zA-Z0-9_]{3,32}$/', $username)) {
        return ['登录名只能 3–32 位字母/数字/下划线', null];
    }
    if (isset($seenUser[strtolower($username)])) {
        return ['本批次内登录名重复：' . $username, null];
    }
    $err = pwd_check($password);
    if ($err !== '') {
        return [$err, null];
    }
    if ($realName === '' || mb_strlen($realName) > 32) {
        return ['姓名必填，且不超过 32 字', null];
    }
    if (!in_array($role, ['admin', 'landlord', 'tenant'], true)) {
        return ['角色只能是 admin / landlord / tenant', null];
    }
    if ($phone !== '' && !preg_match('/^1[3-9]\d{9}$/', $phone)) {
        return ['手机号格式不正确（11 位大陆手机号）', null];
    }
    if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        return ['邮箱格式不正确', null];
    }
    if ($email !== '') {
        $mh = pii_email_hash($email);
        if (isset($seenMail[$mh])) {
            return ['本批次内邮箱重复：' . $email, null];
        }
        if (db_one('SELECT id FROM sys_user WHERE email_hash = ?', [$mh])) {
            return ['该邮箱已被系统内其它账号使用', null];
        }
        $seenMail[$mh] = true;
    }
    if (db_one('SELECT id FROM sys_user WHERE username = ?', [$username])) {
        return ['登录名已存在', null];
    }
    $tid = null;
    if ($role === 'tenant') {
        if ($tenantId === '' || !ctype_digit($tenantId) || !db_one('SELECT id FROM tenant WHERE id = ?', [(int)$tenantId])) {
            return ['租客角色必须填写有效的租客ID（租客档案里的 id）', null];
        }
        $tid = (int)$tenantId;
    } elseif ($tenantId !== '' && !ctype_digit($tenantId)) {
        return ['租客ID 必须是数字，或留空', null];
    }

    $seenUser[strtolower($username)] = true;
    if ($email !== '') {
        $seenMail[pii_email_hash($email)] = true;
    }
    return ['', [
        'username' => $username, 'password' => $password, 'real_name' => $realName,
        'role' => $role, 'phone' => $phone, 'email' => $email, 'tenant_id' => $tid,
    ]];
}

function create_user(array $u): void
{
    $hash = password_hash($u['password'], PASSWORD_BCRYPT, ['cost' => 10]);
    db_exec(
        'INSERT INTO sys_user (username, password_hash, real_name, phone, email, email_hash, role, tenant_id, status, pwd_update_at, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,1,NOW(),NOW(),NOW())',
        [
            $u['username'], $hash, $u['real_name'], pii_enc($u['phone']), pii_enc($u['email']),
            $u['email'] !== '' ? pii_email_hash($u['email']) : null,
            $u['role'], $u['tenant_id'],
        ]
    );
    $GLOBALS['CUR_USER'] = ['id' => 0, 'username' => 'user-import'];
    log_op('system', 'user_import', $u['username'], '网页导入工具创建账号，角色 ' . $u['role']);
}

/** CSV 文本解析：兼容 UTF-8/BOM、GBK、逗号/制表符/分号分隔 */
function parse_csv_text(string $text): array
{
    $text = str_replace("\r\n", "\n", str_replace("\r", "\n", $text));
    if (str_starts_with($text, "\xEF\xBB\xBF")) {
        $text = substr($text, 3);
    }
    if (!mb_check_encoding($text, 'UTF-8')) {
        $text = (string)mb_convert_encoding($text, 'UTF-8', 'GB18030');
    }
    $lines = array_values(array_filter(array_map('trim', explode("\n", $text)), static fn($l) => $l !== ''));
    if (!$lines) {
        return [];
    }
    $first = $lines[0];
    $delim = ',';
    if (substr_count($first, "\t") >= substr_count($first, ',')) {
        $delim = "\t";
    } elseif (substr_count($first, ';') > substr_count($first, ',') && substr_count($first, ';') >= 2) {
        $delim = ';';
    }
    $rows = [];
    foreach ($lines as $line) {
        $rows[] = array_map('trim', str_getcsv($line, $delim));
    }
    return $rows;
}

function map_header(array $hdr): array
{
    $alias = [
        'username' => ['username', '登录名', '用户名', '账号', 'user'],
        'password' => ['password', '口令', '密码', 'pwd'],
        'real_name' => ['real_name', '姓名', '真实姓名', 'name'],
        'role' => ['role', '角色', '类型'],
        'phone' => ['phone', '手机', '手机号', '电话'],
        'email' => ['email', '邮箱', '邮件'],
        'tenant_id' => ['tenant_id', '租客id', '租客ID', '租客编号'],
    ];
    $map = [];
    foreach ($hdr as $i => $name) {
        $n = strtolower(trim((string)$name));
        foreach ($alias as $field => $names) {
            foreach ($names as $a) {
                if ($n === strtolower($a)) {
                    $map[$field] = $i;
                    break 2;
                }
            }
        }
    }
    return $map;
}

$notice = '';
$noticeType = 'ok';
$results = [];
$mode = '';
$form = ['username' => '', 'real_name' => '', 'role' => 'landlord', 'phone' => '', 'email' => '', 'tenant_id' => ''];

// 模板下载
if (isset($_GET['tpl'])) {
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="users-template.csv"');
    echo "\xEF\xBB\xBF";
    echo "username,password,real_name,role,phone,email,tenant_id\n";
    echo "admin2,Admin@2027,李管理,admin,13800138001,admin2@example.com,\n";
    echo "landlord01,Land@2027,王房东,landlord,13800138002,,\n";
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    $act = (string)($_POST['action'] ?? '');
    $token = (string)($_POST['csrf'] ?? '');

    if ($act === 'unlock') {
        if ($KEY === '') {
            $notice = '本工具未启用：请先在 /etc/rental.env 增加 IMPORT_KEY=随机串，再重启 php8.4-fpm';
            $noticeType = 'err';
        } elseif ((int)($_SESSION['uimp_try'] ?? 0) >= 10) {
            $notice = '尝试次数过多，请关闭浏览器后重新打开本页再试';
            $noticeType = 'err';
        } elseif (hash_equals($KEY, (string)($_POST['key'] ?? ''))) {
            $_SESSION['uimp_ok'] = true;
            $_SESSION['uimp_at'] = time();
            $_SESSION['uimp_try'] = 0;
            $unlocked = true;
            $notice = '口令正确，可以开始导入';
        } else {
            $_SESSION['uimp_try'] = (int)($_SESSION['uimp_try'] ?? 0) + 1;
            $notice = '导入口令不正确（第 ' . $_SESSION['uimp_try'] . ' 次）';
            $noticeType = 'err';
            usleep(400000);
        }
    } elseif ($act === 'lock') {
        $_SESSION['uimp_ok'] = false;
        $notice = '已退出导入模式';
    } elseif ($unlocked && !hash_equals($csrf, $token)) {
        $notice = '页面已过期，请刷新后重试';
        $noticeType = 'err';
    } elseif ($unlocked && $act === 'create_one') {
        $mode = 'one';
        foreach ($form as $k => $_) {
            $form[$k] = trim((string)($_POST[$k] ?? ''));
        }
        $row = $form + ['password' => (string)($_POST['password'] ?? '')];
        $seenUser = [];
        $seenMail = [];
        [$err] = check_user($row, $seenUser, $seenMail);
        if ($err !== '') {
            $notice = $err;
            $noticeType = 'err';
        } else {
            try {
                $newRole = strtolower($form['role'] ?: 'landlord');
                create_user([
                    'username' => $form['username'], 'password' => (string)$_POST['password'],
                    'real_name' => $form['real_name'], 'role' => $newRole,
                    'phone' => $form['phone'], 'email' => strtolower($form['email']),
                    'tenant_id' => ($newRole === 'tenant' && $form['tenant_id'] !== '') ? (int)$form['tenant_id'] : null,
                ]);
                $notice = '账号「' . $form['username'] . '」创建成功，可以立即登录';
                $results[] = ['行' => '-', '登录名' => $form['username'], '结果' => '成功', '说明' => '已创建，角色 ' . role_name(strtolower($form['role'] ?: 'landlord'))];
                $form = ['username' => '', 'real_name' => '', 'role' => 'landlord', 'phone' => '', 'email' => '', 'tenant_id' => ''];
            } catch (Throwable $e) {
                $notice = '创建失败：' . $e->getMessage();
                $noticeType = 'err';
                $results[] = ['行' => '-', '登录名' => $form['username'], '结果' => '失败', '说明' => $e->getMessage()];
            }
        }
    } elseif ($unlocked && $act === 'import') {
        $mode = 'batch';
        $dry = !empty($_POST['dry_run']);
        $text = (string)($_POST['csv_text'] ?? '');
        if (!empty($_FILES['csv_file']['tmp_name']) && is_uploaded_file($_FILES['csv_file']['tmp_name'])) {
            if ((int)$_FILES['csv_file']['size'] > 2 * 1024 * 1024) {
                $notice = '文件超过 2MB，请拆分后再导入';
                $noticeType = 'err';
            } else {
                $text = (string)file_get_contents($_FILES['csv_file']['tmp_name']);
            }
        }
        $rawRows = parse_csv_text($text);
        if (!$rawRows) {
            $notice = '没有读到任何数据：请上传 CSV，或把内容粘贴到文本框';
            $noticeType = 'err';
        } elseif (count($rawRows) > 201) {
            $notice = '单次最多 200 行，请拆分后导入';
            $noticeType = 'err';
        } else {
            $hdr = $rawRows[0];
            $map = map_header($hdr);
            // 没有识别到表头时按固定列序：username,password,real_name,role,phone,email,tenant_id
            if (!$map) {
                $map = ['username' => 0, 'password' => 1, 'real_name' => 2, 'role' => 3, 'phone' => 4, 'email' => 5, 'tenant_id' => 6];
                $dataRows = $rawRows;
                $hasHeader = false;
            } else {
                $dataRows = array_slice($rawRows, 1);
                $hasHeader = true;
            }
            if (!$dataRows) {
                $notice = '只有表头，没有数据行';
                $noticeType = 'err';
            } else {
                $seenUser = [];
                $seenMail = [];
                $okCnt = 0;
                $failCnt = 0;
                foreach ($dataRows as $idx => $r) {
                    $lineNo = $hasHeader ? $idx + 2 : $idx + 1;
                    $row = [];
                    foreach ($map as $field => $col) {
                        $row[$field] = $r[$col] ?? '';
                    }
                    [$err, $u] = check_user($row, $seenUser, $seenMail);
                    if ($err !== '') {
                        $failCnt++;
                        $results[] = ['行' => $lineNo, '登录名' => (string)($row['username'] ?? ''), '结果' => '失败', '说明' => $err];
                        continue;
                    }
                    if ($dry) {
                        $okCnt++;
                        $results[] = ['行' => $lineNo, '登录名' => $u['username'], '结果' => '校验通过', '说明' => role_name($u['role'])];
                        continue;
                    }
                    try {
                        db()->beginTransaction();
                        create_user($u);
                        db()->commit();
                        $okCnt++;
                        $results[] = ['行' => $lineNo, '登录名' => $u['username'], '结果' => '成功', '说明' => role_name($u['role'])];
                    } catch (Throwable $e) {
                        if (db()->inTransaction()) {
                            db()->rollBack();
                        }
                        $failCnt++;
                        $results[] = ['行' => $lineNo, '登录名' => $u['username'], '结果' => '失败', '说明' => $e->getMessage()];
                    }
                }
                $notice = ($dry ? '校验完成：' : '导入完成：') . "成功/通过 {$okCnt} 条，失败 {$failCnt} 条";
                $noticeType = $failCnt > 0 ? 'warn' : 'ok';
            }
        }
    }
}

$userCount = 0;
$tenantCount = 0;
$users = [];
$tenants = [];
$dbInfo = '';
try {
    $userCount = (int)db_val('SELECT COUNT(*) FROM sys_user');
    $tenantCount = (int)db_val('SELECT COUNT(*) FROM tenant');
    $users = db_all('SELECT id, username, real_name, role, status, lock_until, last_login_at, created_at FROM sys_user ORDER BY id DESC LIMIT 50');
    $tenants = db_all('SELECT id, name FROM tenant ORDER BY id DESC LIMIT 200');
    foreach ($tenants as &$t) {
        $t['name'] = pii_dec((string)$t['name']);
    }
    unset($t);
    $dbInfo = (string)db_val('SELECT VERSION()') . ' / ' . (string)db_val('SELECT DATABASE()');
} catch (Throwable $e) {
    $notice = '数据库读取失败：' . $e->getMessage();
    $noticeType = 'err';
}
?>
<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>用户导入 · 房东租赁</title>
<style>
:root{--g:#116d5b;--g2:#0d5748;--line:#dfe7e4;--muted:#6b7c75;--bg:#f4f7f6;--red:#b63b32;--amber:#a86a10}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:#17332c;font:14px/1.6 -apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
.wrap{max-width:1080px;margin:0 auto;padding:20px 18px 60px}
.hero{background:linear-gradient(135deg,var(--g),#1a8a72);color:#fff;border-radius:16px;padding:22px 24px;box-shadow:0 10px 26px rgba(17,109,91,.18)}
.hero h1{margin:0 0 6px;font-size:22px;letter-spacing:.5px}
.hero p{margin:0;opacity:.9;font-size:13px}
.hero .db{display:inline-block;margin-top:10px;background:rgba(255,255,255,.16);padding:4px 10px;border-radius:999px;font-size:12px}
.card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:18px 20px;margin-top:16px;box-shadow:0 2px 10px rgba(23,51,44,.04)}
.card h2{margin:0 0 4px;font-size:16px}
.card h2 small{font-weight:400;color:var(--muted);font-size:12px;margin-left:6px}
.badge{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;background:#e8f4f0;color:var(--g);margin-left:6px}
.badge.admin{background:#fdecec;color:var(--red)}
.badge.tenant{background:#fff6e6;color:var(--amber)}
.notice{border-radius:10px;padding:10px 14px;margin:14px 0 0;font-size:13px;border:1px solid}
.notice.ok{background:#eaf7f2;border-color:#bfe5d7;color:#0f6b53}
.notice.err{background:#fdeeee;border-color:#f3c6c2;color:#a52f27}
.notice.warn{background:#fff8e8;border-color:#f2ddb0;color:#8a5a0a}
.muted{color:var(--muted);font-size:12px}
.row{display:grid;gap:12px;grid-template-columns:repeat(3,1fr);margin-top:12px}
.row2{grid-template-columns:repeat(2,1fr)}
label{display:block;font-size:12px;color:#415a52;margin-bottom:4px}
input,select,textarea{width:100%;border:1px solid #cfdad6;background:#fff;border-radius:9px;padding:9px 11px;font:inherit;color:inherit;outline:none}
input:focus,select:focus,textarea:focus{border-color:var(--g);box-shadow:0 0 0 3px rgba(17,109,91,.12)}
textarea{min-height:150px;font-family:ui-monospace,Consolas,monospace;font-size:12.5px}
.btn{display:inline-flex;align-items:center;gap:6px;border:0;border-radius:10px;padding:10px 18px;background:var(--g);color:#fff;font:inherit;font-size:14px;cursor:pointer}
.btn:hover{background:var(--g2)}
.btn.ghost{background:#fff;color:var(--g);border:1px solid #bcd8cf}
.btn.small{padding:6px 12px;font-size:12.5px}
.btn.danger{background:#8d3a33}
.actions{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:14px}
.divider{height:1px;background:var(--line);margin:18px 0}
.tbl{width:100%;border-collapse:collapse;margin-top:10px;font-size:12.5px}
.tbl th,.tbl td{border-bottom:1px solid #edf2f0;padding:8px 10px;text-align:left;white-space:nowrap}
.tbl th{background:#f7faf9;color:#425a52;font-weight:600}
.tbl tr:hover td{background:#fbfdfc}
.tbl .ok{color:#0f6b53}
.tbl .no{color:#a52f27}
.tag{display:inline-block;padding:1px 8px;border-radius:6px;background:#eef5f3;color:#33544b;font-size:12px}
.role-admin{background:#fdecec;color:#a52f27}
.role-tenant{background:#fff6e6;color:#8a5a0a}
.scroll{max-height:360px;overflow:auto}
.kv{display:flex;gap:22px;flex-wrap:wrap;margin-top:10px}
.kv div{background:#f7faf9;border:1px solid var(--line);border-radius:10px;padding:10px 16px;min-width:130px}
.kv b{display:block;font-size:22px;color:var(--g);line-height:1.2}
.kv span{font-size:12px;color:var(--muted)}
.foot{margin-top:26px;color:#8b9a94;font-size:12px;text-align:center}
.banner{background:#fff3f2;border:1px solid #f0c9c5;color:#94322a;border-radius:10px;padding:12px 14px;font-size:13px;margin-top:14px}
code{background:#eef3f1;padding:1px 5px;border-radius:5px;font-family:ui-monospace,Consolas,monospace;font-size:12.5px}
@media(max-width:760px){.row,.row2{grid-template-columns:1fr}.wrap{padding:12px 12px 40px}.hero{padding:18px}}
</style>
</head>
<body>
<div class="wrap">
  <div class="hero">
    <h1>用户导入工具</h1>
    <p>sys_user 为空或需要批量建账号时使用；导入口令保护，不依赖登录态。</p>
    <?php if ($dbInfo): ?><span class="db">当前库：<?= h($dbInfo) ?></span><?php endif; ?>
  </div>

  <?php if ($KEY === ''): ?>
    <div class="banner">
      工具未启用：服务器上执行下面两条后刷新本页。<br>
      <code>echo "IMPORT_KEY=$(openssl rand -hex 16)" >> /etc/rental.env</code><br>
      <code>systemctl restart php8.4-fpm</code>
    </div>
  <?php elseif (!$unlocked): ?>
    <div class="card">
      <h2>输入导入口令</h2>
      <p class="muted">口令在服务器 <code>/etc/rental.env</code> 的 <code>IMPORT_KEY</code> 里。</p>
      <?php if ($notice): ?><div class="notice <?= h($noticeType) ?>"><?= h($notice) ?></div><?php endif; ?>
      <form method="post" style="margin-top:14px">
        <input type="hidden" name="action" value="unlock">
        <div class="row row2">
          <div><label>导入口令</label><input type="password" name="key" required autofocus autocomplete="off"></div>
          <div style="display:flex;align-items:flex-end"><button class="btn" type="submit">进入导入</button></div>
        </div>
      </form>
    </div>
  <?php else: ?>
    <?php if ($notice): ?><div class="notice <?= h($noticeType) ?>"><?= h($notice) ?></div><?php endif; ?>

    <div class="card">
      <h2>当前账号情况 <span class="badge">共 <?= $userCount ?> 个用户</span></h2>
      <div class="kv">
        <div><b><?= $userCount ?></b><span>系统用户</span></div>
        <div><b><?= $tenantCount ?></b><span>租客档案</span></div>
        <div><b><?= $userCount === 0 ? '空' : '正常' ?></b><span>登录可用性</span></div>
      </div>
      <?php if ($userCount === 0): ?>
        <div class="banner">用户表是空的：先在最下面「单个创建」建一个管理员，再考虑批量导入。</div>
      <?php else: ?>
        <div class="scroll"><table class="tbl">
          <tr><th>ID</th><th>登录名</th><th>姓名</th><th>角色</th><th>状态</th><th>最后登录</th><th>创建时间</th></tr>
          <?php foreach ($users as $u): ?>
            <tr>
              <td><?= (int)$u['id'] ?></td>
              <td><?= h($u['username']) ?></td>
              <td><?= h($u['real_name']) ?></td>
              <td><span class="tag role-<?= h($u['role']) ?>"><?= h(role_name($u['role'])) ?></span></td>
              <td><?= (int)$u['status'] === 1 ? '启用' : '停用' ?><?= !empty($u['lock_until']) && strtotime($u['lock_until']) > time() ? '（锁定中）' : '' ?></td>
              <td><?= h($u['last_login_at'] ?: '—') ?></td>
              <td><?= h($u['created_at']) ?></td>
            </tr>
          <?php endforeach; ?>
        </table></div>
      <?php endif; ?>
    </div>

    <div class="card">
      <h2>单个创建 <small>先建管理员用它；建完就能正常登录后台</small></h2>
      <form method="post" style="margin-top:12px">
        <input type="hidden" name="action" value="create_one">
        <input type="hidden" name="csrf" value="<?= h($csrf) ?>">
        <div class="row">
          <div><label>登录名 *</label><input name="username" value="<?= h($form['username']) ?>" placeholder="3–32 位字母/数字/下划线" required></div>
          <div><label>口令 *</label><input type="password" name="password" placeholder="8–20 位，含大小写/数字/符号中至少三类" required autocomplete="new-password"></div>
          <div><label>姓名 *</label><input name="real_name" value="<?= h($form['real_name']) ?>" placeholder="真实姓名" required></div>
          <div><label>角色 *</label>
            <select name="role">
              <?php foreach (['admin' => '超级管理员', 'landlord' => '房东/员工', 'tenant' => '租客'] as $v => $t): ?>
                <option value="<?= $v ?>" <?= $form['role'] === $v ? 'selected' : '' ?>><?= $t ?></option>
              <?php endforeach; ?>
            </select>
          </div>
          <div><label>手机号</label><input name="phone" value="<?= h($form['phone']) ?>" placeholder="选填，11 位" inputmode="numeric"></div>
          <div><label>邮箱</label><input name="email" value="<?= h($form['email']) ?>" placeholder="选填，用于找回口令"></div>
          <div><label>租客ID（仅租客角色）</label>
            <select name="tenant_id">
              <option value="">— 不绑定 —</option>
              <?php foreach ($tenants as $t): ?>
                <option value="<?= (int)$t['id'] ?>" <?= $form['tenant_id'] === (string)$t['id'] ? 'selected' : '' ?>>#<?= (int)$t['id'] ?> <?= h($t['name']) ?></option>
              <?php endforeach; ?>
            </select>
          </div>
        </div>
        <div class="actions"><button class="btn" type="submit">创建账号</button><span class="muted">建完立即生效，无需重启服务</span></div>
      </form>
    </div>

    <div class="card">
      <h2>批量导入 <small>CSV，最多 200 行/次；先「仅校验」再正式导入更稳</small></h2>
      <p class="muted">列顺序：<code>username,password,real_name,role,phone,email,tenant_id</code>；有表头会自动识别（支持中文表头、逗号/制表符、UTF-8 或 GBK）。role 填 <code>admin</code>/<code>landlord</code>/<code>tenant</code>，租客必须填 tenant_id。</p>
      <form method="post" enctype="multipart/form-data" style="margin-top:12px">
        <input type="hidden" name="action" value="import">
        <input type="hidden" name="csrf" value="<?= h($csrf) ?>">
        <div class="row row2">
          <div><label>上传 CSV 文件</label><input type="file" name="csv_file" accept=".csv,.txt,text/csv"></div>
          <div><label>或直接粘贴</label></div>
        </div>
        <div style="margin-top:10px"><textarea name="csv_text" placeholder="username,password,real_name,role,phone,email,tenant_id&#10;landlord02,Land@2027,王房东,landlord,13800138002,,"></textarea></div>
        <div class="actions">
          <button class="btn" type="submit">开始导入</button>
          <label style="display:flex;align-items:center;gap:6px;margin:0"><input type="checkbox" name="dry_run" value="1" style="width:auto"> 仅校验，不写入</label>
          <a class="btn ghost small" href="?tpl=1">下载模板</a>
        </div>
      </form>
    </div>

    <?php if ($results): ?>
      <div class="card">
        <h2>导入结果 <span class="badge"><?= count($results) ?> 条</span></h2>
        <div class="scroll"><table class="tbl">
          <tr><th>行</th><th>登录名</th><th>结果</th><th>说明</th></tr>
          <?php foreach ($results as $r): ?>
            <tr>
              <td><?= h($r['行']) ?></td>
              <td><?= h($r['登录名']) ?></td>
              <td class="<?= in_array($r['结果'], ['成功', '校验通过'], true) ? 'ok' : 'no' ?>"><?= h($r['结果']) ?></td>
              <td><?= h($r['说明']) ?></td>
            </tr>
          <?php endforeach; ?>
        </table></div>
      </div>
    <?php endif; ?>

    <div class="actions" style="justify-content:flex-end">
      <form method="post"><input type="hidden" name="action" value="lock"><button class="btn ghost small" type="submit">退出导入模式</button></form>
    </div>
    <div class="banner">安全提醒：导入完成后请删除服务器上的 <code>api/user-import.php</code>，或清空 <code>/etc/rental.env</code> 里的 <code>IMPORT_KEY</code> 并重启 PHP-FPM。</div>
  <?php endif; ?>

  <p class="foot">房东租赁管理系统 · 用户导入工具</p>
</div>
</body>
</html>
