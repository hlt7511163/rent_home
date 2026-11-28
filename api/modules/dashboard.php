<?php
/**
 * 工作台：核心指标与图表数据
 */
function dashboard_handle(string $act, array $user, string $method): void
{
    if ($act !== 'summary') {
        json_fail('未知操作', 404);
    }
    // 逾期标记（轻量更新，避免每次统计都算）
    db_exec('UPDATE bill SET status = 2 WHERE status = 0 AND due_date < CURDATE()');

    $period = cur_period();
    $roomTotal  = (int)db_val('SELECT COUNT(*) FROM room');
    $roomRented = (int)db_val('SELECT COUNT(*) FROM room WHERE status = 2');
    $roomRepair = (int)db_val('SELECT COUNT(*) FROM room WHERE status = 3');

    $monthBill = db_one(
        'SELECT COUNT(*) AS cnt, IFNULL(SUM(amount),0) AS amount, IFNULL(SUM(paid_amount),0) AS paid
         FROM bill WHERE period = ?',
        [$period]
    );
    $unpaid = db_one(
        'SELECT COUNT(*) AS cnt, IFNULL(SUM(amount - paid_amount),0) AS amount FROM bill WHERE status IN (0,2)'
    );
    $repairPending = (int)db_val('SELECT COUNT(*) FROM repair WHERE status IN (0,1)');
    $expiring = (int)db_val('SELECT COUNT(*) FROM contract WHERE status = 1 AND end_date <= DATE_ADD(CURDATE(), INTERVAL 30 DAY)');

    // 近 6 个月实收趋势
    $trend = [];
    for ($i = 5; $i >= 0; $i--) {
        $m = date('Y-m', strtotime(date('Y-m-01') . " -{$i} month"));
        $amt = (float)db_val("SELECT IFNULL(SUM(amount),0) FROM payment WHERE DATE_FORMAT(paid_at,'%Y-%m') = ?", [$m]);
        $trend[] = ['month' => $m, 'amount' => money($amt)];
    }

    // 房间状态分布
    $dist = ['vacant' => 0, 'rented' => 0, 'repair' => 0];
    foreach (db_all('SELECT status, COUNT(*) AS c FROM room GROUP BY status') as $row) {
        if ((int)$row['status'] === 2) $dist['rented'] = (int)$row['c'];
        elseif ((int)$row['status'] === 3) $dist['repair'] = (int)$row['c'];
        else $dist['vacant'] += (int)$row['c'];
    }

    $recentBills = db_all(
        'SELECT l.id, l.bill_no, l.period, l.type, l.amount, l.status, r.code AS room_code, b.name AS building_name
         FROM bill l JOIN room r ON r.id = l.room_id JOIN building b ON b.id = r.building_id
         ORDER BY l.id DESC LIMIT 6'
    );
    $recentRepairs = db_all(
        'SELECT p.id, p.type, p.content, p.status, p.created_at, r.code AS room_code, b.name AS building_name
         FROM repair p JOIN room r ON r.id = p.room_id JOIN building b ON b.id = r.building_id
         ORDER BY p.status ASC, p.id DESC LIMIT 6'
    );

    json_ok([
        'room' => ['total' => $roomTotal, 'rented' => $roomRented, 'vacant' => $roomTotal - $roomRented - $roomRepair, 'repair' => $roomRepair],
        'occupancy' => $roomTotal > 0 ? round($roomRented / $roomTotal * 100, 1) : 0,
        'month' => [
            'period' => $period,
            'count'  => (int)$monthBill['cnt'],
            'amount' => money($monthBill['amount']),
            'paid'   => money($monthBill['paid']),
            'unpaid' => money((float)$monthBill['amount'] - (float)$monthBill['paid']),
        ],
        'arrears' => ['count' => (int)$unpaid['cnt'], 'amount' => money($unpaid['amount'])],
        'repair_pending' => $repairPending,
        'expiring_30d' => $expiring,
        'trend' => $trend,
        'room_dist' => $dist,
        'recent_bills' => $recentBills,
        'recent_repairs' => $recentRepairs,
        'user' => $user,
    ]);
}
