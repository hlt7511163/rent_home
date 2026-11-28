<?php
/**
 * 环境自检（命令行）
 *   php tools/db-check.php
 * 用于部署后确认：连得上库、版本是否为预期的 MySQL 5.7 / 8.0 / MariaDB、
 * 排序规则、ONLY_FULL_GROUP_BY 是否会导致旧代码查询报错、表是否齐全。
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit("仅允许命令行执行\n");
}
require dirname(__DIR__) . '/api/inc/config.php';
require dirname(__DIR__) . '/api/inc/security.php';
require dirname(__DIR__) . '/api/inc/db.php';

$ver   = (string)db_val('SELECT VERSION()');
$mode  = (string)db_val('SELECT @@SESSION.sql_mode');
$coll  = (string)db_val('SELECT @@collation_server');
$ct    = (string)db_val('SELECT @@character_set_server');
$port  = (string)db_val('SELECT @@port');
$tables = (int)db_val('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = "BASE TABLE"');

$expect = ['sys_user','sys_session','sys_login_log','sys_op_log','sys_config','building','room','tenant','contract','contract_tpl','bill','payment','meter','repair','notice','sys_register_log','sys_email_code'];
$miss = [];
foreach ($expect as $t) {
    if (!db_one('SELECT 1 FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?', [$t])) {
        $miss[] = $t;
    }
}

$fam = 'unknown';
if (str_starts_with($ver, '5.7.')) {
    $fam = 'mysql57';
} elseif (str_starts_with($ver, '8.')) {
    $fam = 'mysql8';
} elseif (stripos($ver, 'mariadb') !== false) {
    $fam = 'mariadb';
}

echo "数据库版本 : {$ver}\n";
echo "识别类型   : {$fam}\n";
echo "端口       : {$port}\n";
echo "字符集     : {$ct} / {$coll}\n";
echo "sql_mode   : {$mode}\n";
echo "表数量     : {$tables}\n";
echo "缺失表     : " . ($miss ? implode(', ', $miss) : '无') . "\n";
echo 'ONLY_FULL_GROUP_BY : ' . (stripos($mode, 'ONLY_FULL_GROUP_BY') !== false ? '开启（本系统已适配）' : '关闭') . "\n";

$ok = true;
if ($fam === 'unknown') {
    echo "[警告] 未识别的数据库版本\n";
    $ok = false;
}
if ($miss) {
    echo "[错误] 表结构不完整，请执行 php api/install.php 或导入 sql/schema.sql\n";
    $ok = false;
}
if ($fam === 'mysql57' && $coll !== 'utf8mb4_general_ci') {
    echo "[提示] 5.7 建议 collation_server=utf8mb4_general_ci，当前为 {$coll}（能用，但跨库迁移时注意统一）\n";
}

echo $ok ? "\n自检通过\n" : "\n自检未通过\n";
exit($ok ? 0 : 1);
