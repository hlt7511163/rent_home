<?php
/**
 * 安装脚本（仅命令行执行）
 *   php install.php                 # 建表 + 初始化演示数据
 *   php install.php --no-demo       # 只建表 + 建管理员
 *   php install.php --admin-pass=xxx
 *
 * 前置：数据库与账号已创建（见 deploy/bootstrap.sh）
 */
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit("仅允许命令行执行\n");
}
require __DIR__ . '/inc/config.php';
require __DIR__ . '/inc/security.php';
require __DIR__ . '/inc/db.php';
require __DIR__ . '/inc/pii.php';

$demo = true;
$adminPass = 'Admin@2026';
foreach ($argv as $arg) {
    if ($arg === '--no-demo') {
        $demo = false;
    }
    if (str_starts_with($arg, '--admin-pass=')) {
        // 兼容 shell 传参时带的引号：--admin-pass='xxx'
        $adminPass = trim(substr($arg, 13), " \t\"'");
    }
}

$err = pwd_check($adminPass);
if ($err !== '') {
    exit("管理员初始口令不合规：{$err}\n");
}

echo "== 创建表结构 ==\n";
$schema = file_get_contents(dirname(__DIR__) . '/sql/schema.sql');
foreach (explode(';', $schema) as $stmt) {
    // 先剔除注释行，再判断语句类型（注释常与建表语句同段）
    $clean = trim(preg_replace('/^\s*--.*$/m', '', $stmt));
    if ($clean === '' || !preg_match('/^(CREATE|ALTER|INSERT|SET|DROP)/i', $clean)) {
        continue;
    }
    db()->exec($clean);
}
echo "表结构 OK\n";

echo "== 初始化账号 ==\n";
if (!db_one('SELECT id FROM sys_user WHERE username = ?', ['admin'])) {
    db_exec(
        'INSERT INTO sys_user (username, password_hash, real_name, phone, role, status, pwd_update_at) VALUES (?,?,?,?,?,1,NOW())',
        ['admin', password_hash($adminPass, PASSWORD_BCRYPT, ['cost' => 10]), '系统管理员', '', 'admin']
    );
    echo "管理员 admin 已创建（初始口令：{$adminPass}）\n";
} else {
    echo "管理员已存在，跳过\n";
}

// 系统参数
$configs = [
    ['site_name', cfg('app.name'), '站点名称'],
    ['pay_tip', '支持微信、支付宝、银行转账，收款后由房东在后台确认', '租客端缴费说明'],
    ['bill_day', '5', '每月账单应收日'],
    ['repair_sla', '24', '报修响应时限（小时）'],
];
foreach ($configs as [$k, $v, $r]) {
    db_exec('INSERT INTO sys_config (k, v, remark) VALUES (?,?,?) ON DUPLICATE KEY UPDATE remark = VALUES(remark)', [$k, $v, $r]);
}

if (!$demo) {
    echo "== 完成（未写入演示数据）==\n";
    exit(0);
}

if ((int)db_val('SELECT COUNT(*) FROM building') > 0) {
    echo "已存在业务数据，跳过演示数据\n";
    exit(0);
}

echo "== 写入演示数据 ==\n";
db()->beginTransaction();
try {
    db_exec('INSERT INTO building (name, address, remark) VALUES (?,?,?)', ['悦景公寓', '深圳市宝安区新湖路 88 号', '自持物业，共 6 层']);
    $b1 = (int)db()->lastInsertId();
    db_exec('INSERT INTO building (name, address, remark) VALUES (?,?,?)', ['城西花园', '深圳市南山区科苑路 12 号', '老小区，楼梯房']);
    $b2 = (int)db()->lastInsertId();

    $rooms = [
        [$b1, '1201', '2室1厅', 85, 3200, 3200, 2],
        [$b1, '1202', '2室1厅', 88, 3300, 3300, 1],
        [$b1, '1503', '1室1厅', 58, 2600, 2600, 2],
        [$b2, '502', '3室2厅', 120, 5800, 5800, 1],
        [$b2, '601', '2室1厅', 90, 3800, 3800, 1],
    ];
    $roomIds = [];
    $stRoom = db()->prepare(
        'INSERT INTO room (building_id, code, layout, area, rent, deposit, status, water_no, elec_no)
         VALUES (?,?,?,?,?,?,?,?,?)'
    );
    foreach ($rooms as $r) {
        $stRoom->execute([$r[0], $r[1], $r[2], $r[3], $r[4], $r[5], $r[6], 'W' . $r[1], 'E' . $r[1]]);
        $roomIds[$r[1]] = (int)db()->lastInsertId();
    }

    db_exec('INSERT INTO tenant (name, phone, gender, emergency_name, emergency_phone) VALUES (?,?,?,?,?)',
        [pii_enc('张伟'), pii_enc('13800138024'), 1, pii_enc('张母'), pii_enc('13800138025')]);
    $t1 = (int)db()->lastInsertId();
    db_exec('INSERT INTO tenant (name, phone, gender, emergency_name, emergency_phone) VALUES (?,?,?,?,?)',
        [pii_enc('李娜'), pii_enc('13900132288'), 2, pii_enc('李父'), pii_enc('13900132289')]);
    $t2 = (int)db()->lastInsertId();
    db_exec('INSERT INTO tenant (name, phone, gender) VALUES (?,?,?)', [pii_enc('王强'), pii_enc('13700137766'), 1]);
    $t3 = (int)db()->lastInsertId();

    $thisMonth = date('Y-m-01');
    $nextYear = date('Y-m-d', strtotime('+10 months'));
    $contracts = [
        ['HT-DEMO-001', $roomIds['1201'], $t1, date('Y-m-d', strtotime('-3 months')), $nextYear, 3200, 3200, 1],
        ['HT-DEMO-002', $roomIds['1503'], $t2, date('Y-m-d', strtotime('-2 months')), date('Y-m-d', strtotime('+7 months')), 2600, 2600, 3],
    ];
    $contractIds = [];
    foreach ($contracts as $c) {
        db_exec(
            'INSERT INTO contract (contract_no, room_id, tenant_id, start_date, end_date, rent, deposit, pay_cycle, status, sign_date)
             VALUES (?,?,?,?,?,?,?,?,1,?)',
            [$c[0], $c[1], $c[2], $c[3], $c[4], $c[5], $c[6], $c[7], $c[3]]
        );
        $contractIds[] = (int)db()->lastInsertId();
    }

    // 本期账单：一间已收租金、一间未收租金 + 水费
    $due = date('Y-m-d', strtotime($thisMonth . ' +4 day'));
    db_exec(
        'INSERT INTO bill (bill_no, contract_id, room_id, period, type, amount, paid_amount, due_date, status, paid_at)
         VALUES (?,?,?,?,1,?,?,?,1,NOW())',
        ['ZJ-DEMO-001', $contractIds[0], $roomIds['1201'], date('Y-m'), 3200, 3200, $due]
    );
    $paidBillId = (int)db()->lastInsertId();
    db_exec(
        'INSERT INTO bill (bill_no, contract_id, room_id, period, type, amount, due_date, status)
         VALUES (?,?,?,?,1,?,?,0)',
        ['ZJ-DEMO-002', $contractIds[1], $roomIds['1503'], date('Y-m'), 2600, $due]
    );
    db_exec(
        'INSERT INTO bill (bill_no, contract_id, room_id, period, type, amount, due_date, status)
         VALUES (?,?,?,?,2,?,?,0)',
        ['SF-DEMO-001', $contractIds[1], $roomIds['1503'], date('Y-m'), 45.00, $due]
    );
    db_exec('INSERT INTO payment (bill_id, amount, method, operator, remark) VALUES (?,?,1,?,?)', [$paidBillId, 3200, 'admin', '演示数据']);

    db_exec(
        'INSERT INTO meter (room_id, period, water_start, water_end, elec_start, elec_end, water_price, elec_price, water_fee, elec_fee, operator)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        [$roomIds['1503'], date('Y-m'), 120.0, 130.0, 880.0, 968.0, 4.5, 1.2, 45.00, 105.60, 'admin']
    );

    db_exec(
        'INSERT INTO repair (room_id, tenant_id, type, content, status, priority, handler) VALUES (?,?,?,?,1,2,?)',
        [$roomIds['1201'], $t1, '水电', '厨房水龙头接口渗水，地面有积水', '维修师傅-老陈']
    );
    db_exec(
        'INSERT INTO repair (room_id, tenant_id, type, content, status, priority) VALUES (?,?,?,?,0,3)',
        [$roomIds['1503'], $t2, '家电', '空调不制冷，外机声音很大']
    );

    db_exec(
        'INSERT INTO notice (title, content, status, publish_at, created_by) VALUES (?,?,1,NOW(),?)',
        ['11 月房租缴费提醒', "各位租客：\n本月房租请在 5 日前缴纳，支持微信/支付宝/银行转账。缴费后请在「我的账单」上传凭证，房东确认后自动销账。\n如有困难请提前联系房东协商。", 'admin']
    );

    // 员工账号：房东 + 租客（租客账号绑定租客档案）
    db_exec(
        'INSERT INTO sys_user (username, password_hash, real_name, phone, role, tenant_id, status, pwd_update_at) VALUES (?,?,?,?,?,?,1,NOW())',
        ['fangdong', password_hash('Fd@123456', PASSWORD_BCRYPT, ['cost' => 10]), '房东-李工', pii_enc('13900001111'), 'landlord', null]
    );
    db_exec(
        'INSERT INTO sys_user (username, password_hash, real_name, phone, role, tenant_id, status, pwd_update_at) VALUES (?,?,?,?,?,?,1,NOW())',
        ['zuke01', password_hash('Zk@123456', PASSWORD_BCRYPT, ['cost' => 10]), '张伟', pii_enc('13800138024'), 'tenant', $t1]
    );

    db()->commit();
    echo "演示数据 OK（房东账号 fangdong / Fd@123456，租客账号 zuke01 / Zk@123456）\n";
} catch (Throwable $e) {
    db()->rollBack();
    exit('演示数据写入失败：' . $e->getMessage() . "\n");
}

// 更新房间状态（有生效合同的置为已租）
db_exec('UPDATE room r SET r.status = 2 WHERE EXISTS (SELECT 1 FROM contract c WHERE c.room_id = r.id AND c.status = 1)');
echo "== 安装完成 ==\n";
