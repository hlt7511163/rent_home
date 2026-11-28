<?php
/**
 * 租金账单自动生成（合同签约日提前 7 天）
 * 例：合同签约日 25 号，则每月 18 号自动生成当月租金账单，应收日 25 号。
 * 幂等：同合同同账期已有租金账单则跳过；CLI only。
 *
 * 用法：
 *   /usr/bin/php8.4 /root/scripts/rental-bill-auto.php
 *   /usr/bin/php8.4 /root/scripts/rental-bill-auto.php --date=2026-12-18 --dry-run
 */
declare(strict_types=1);

date_default_timezone_set('Asia/Shanghai');

require '/var/www/rental/api/inc/config.php';
require '/var/www/rental/api/inc/security.php';
require '/var/www/rental/api/inc/db.php';
require '/var/www/rental/api/inc/pii.php';

$opts = getopt('', ['date::', 'dry-run']);
$today = isset($opts['date']) && $opts['date'] ? $opts['date'] : date('Y-m-d');
if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $today)) {
    fwrite(STDERR, "date 格式应为 YYYY-MM-DD\n");
    exit(2);
}
$dry = isset($opts['dry-run']);
$leadDays = 7;

$contracts = db_all(
    "SELECT c.*, r.code, b.name AS building_name, t.name AS tenant_name
       FROM contract c
       JOIN room r ON r.id = c.room_id
       JOIN building b ON b.id = r.building_id
       JOIN tenant t ON t.id = c.tenant_id
      WHERE c.status IN (1,4) AND r.deleted_at IS NULL
      ORDER BY c.id"
);

$created = 0; $skipped = 0; $checked = 0;
foreach ($contracts as $c) {
    $checked++;
    $dueDay = (int)date('j', strtotime((string)$c['sign_date']));
    // 今天可能是“下月账单”的提前 7 天，跨月也要覆盖
    foreach ([0, 1] as $addMonth) {
        $base = strtotime(date('Y-m-01', strtotime($today)) . " +{$addMonth} month");
        $lastDay = (int)date('t', $base);
        $day = min($dueDay, $lastDay);
        $due = date('Y-m-d', strtotime(date('Y-m-', $base) . $day));
        $remind = date('Y-m-d', strtotime($due . " -{$leadDays} day"));
        if ($remind !== $today) {
            continue;
        }
        if ($due < (string)$c['start_date'] || $due > (string)$c['end_date']) {
            continue;
        }
        $period = substr($due, 0, 7);
        $dup = db_one('SELECT id FROM bill WHERE contract_id = ? AND period = ? AND type = 1 AND deleted_at IS NULL', [$c['id'], $period]);
        if (!$dup) {
            $dup2 = db_one('SELECT id FROM bill WHERE room_id = ? AND period = ? AND type = 1 AND deleted_at IS NULL', [$c['room_id'], $period]);
        } else {
            $dup2 = null;
        }
        if ($dup || $dup2) {
            $skipped++;
            continue;
        }
        $no = gen_no('ZJ');
        $note = '系统按签约日提前 ' . $leadDays . ' 天自动生成（签约日 ' . $c['sign_date'] . '）';
        if ($dry) {
            echo "[DRY] {$c['building_name']} {$c['code']} {$c['contract_no']} 租客 {$c['tenant_name']} 账期 {$period} 应收日 {$due} 金额 " . money($c['rent']) . "\n";
            $created++;
            continue;
        }
        db_exec(
            'INSERT INTO bill (bill_no, contract_id, room_id, period, type, amount, due_date, status, remark)
             VALUES (?,?,?,?,1,?,?,0,?)',
            [$no, $c['id'], $c['room_id'], $period, money($c['rent']), $due, $note]
        );
        $bid = (int)db()->lastInsertId();
        log_op('bill', 'auto_create', (string)$bid, $no . ' ' . $c['contract_no'] . ' ' . $period . ' 应收日 ' . $due . ' 金额 ' . money($c['rent']));
        echo "created {$no} {$c['contract_no']} {$period} due {$due}\n";
        $created++;
    }
}

echo "checked={$checked} created={$created} skipped={$skipped} date={$today}" . ($dry ? ' (dry-run)' : '') . "\n";
