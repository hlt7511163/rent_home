<?php
/**
 * 水电抄表：录入起止读数，自动算费并生成账单
 */
/**
 * 把某房间某账期的水电金额同步到账单（没有就建，金额变了就改并记日志）
 * 返回 ['type'=>, 'action'=>created/updated/unchanged, 'old'=>, 'new'=>]
 */
function meter_sync_bill(int $roomId, string $period, int $type, float $fee, string $label): array
{
    if ($fee <= 0) {
        return ['type' => $type, 'action' => 'skip'];
    }
    $bill = db_one(
        'SELECT * FROM bill WHERE room_id = ? AND period = ? AND type = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
        [$roomId, $period, $type]
    );
    if (!$bill) {
        $cid = db_val('SELECT id FROM contract WHERE room_id = ? AND status IN (1,4) ORDER BY id DESC LIMIT 1', [$roomId]);
        db_exec(
            'INSERT INTO bill (bill_no, contract_id, room_id, period, type, amount, due_date, status, remark)
             VALUES (?,?,?,?,?,?,CURDATE(),0,?)',
            [gen_no($type === 2 ? 'SF' : 'DF'), $cid ?: null, $roomId, $period, $type, money($fee), $period . ' ' . $label]
        );
        $id = (int)db()->lastInsertId();
        log_op('bill', 'meter_sync_create', (string)$id, $period . ' ' . $label . ' ' . money($fee) . '（抄表生成）');
        return ['type' => $type, 'action' => 'created', 'bill_id' => $id, 'new' => money($fee)];
    }
    $old = (float)$bill['amount'];
    $paid = (float)$bill['paid_amount'];
    $new = $fee;
    if ($paid > 0 && $new < $paid) {
        $new = $paid; // 已收款大于抄表金额时按已收保底，避免出现已收 > 应收
    }
    if (abs($old - $new) < 0.001) {
        return ['type' => $type, 'action' => 'unchanged', 'bill_id' => (int)$bill['id'], 'old' => money($old), 'new' => money($old)];
    }
    $status = $paid >= $new - 0.001 ? 1 : ((int)$bill['status'] === 2 ? 2 : 0);
    db_exec(
        'UPDATE bill SET amount = ?, status = ?, paid_at = ? WHERE id = ?',
        [money($new), $status, $status === 1 ? ($bill['paid_at'] ?: date('Y-m-d H:i:s')) : null, $bill['id']]
    );
    log_op('bill', 'meter_sync_update', (string)$bill['bill_no'],
        $period . ' ' . $label . ' ' . money($old) . ' → ' . money($new) . '（抄表同步）');
    return ['type' => $type, 'action' => 'updated', 'bill_id' => (int)$bill['id'], 'old' => money($old), 'new' => money($new)];
}

function meter_handle(string $act, array $user, string $method): void
{
    switch ($act) {
        case 'list':
            [$page, $size, $offset] = page_params(30);
            $args = [];
            $where = ['1=1'];
            $period = trim((string)($_GET['period'] ?? ''));
            if ($period !== '' && preg_match('/^\d{4}-\d{2}$/', $period)) {
                $where[] = 'm.period = ?';
                $args[] = $period;
            }
            $bid = (int)($_GET['building_id'] ?? 0);
            if ($bid > 0) {
                $where[] = 'r.building_id = ?';
                $args[] = $bid;
            }
            $w = implode(' AND ', $where);
            $total = (int)db_val('SELECT COUNT(*) FROM meter m JOIN room r ON r.id = m.room_id WHERE ' . $w, $args);
            $rows = db_all(
                "SELECT m.*, r.code AS room_code, b.name AS building_name, r.water_no, r.elec_no
                 FROM meter m JOIN room r ON r.id = m.room_id JOIN building b ON b.id = r.building_id
                 WHERE $w ORDER BY m.period DESC, b.name, r.code LIMIT $size OFFSET $offset",
                $args
            );
            json_ok(paged($rows, $total, $page, $size));

        case 'roomMeters':
            // 抄表页：按楼栋列出房间及上月读数，方便一次性录入
            $bid = (int)($_GET['building_id'] ?? 0);
            $period = (string)($_GET['period'] ?? cur_period());
            $prev = date('Y-m', strtotime($period . '-01 -1 month'));
            $args = [];
            $w = 'r.status IN (2)';
            if ($bid > 0) {
                $w .= ' AND r.building_id = ?';
                $args[] = $bid;
            }
            $rows = db_all(
                "SELECT r.id AS room_id, r.code, b.name AS building_name, r.water_price, r.elec_price,
                        pm.water_end AS last_water, pm.elec_end AS last_elec,
                        cm.id AS meter_id, cm.water_start, cm.water_end, cm.elec_start, cm.elec_end, cm.water_fee, cm.elec_fee
                 FROM room r JOIN building b ON b.id = r.building_id
                 LEFT JOIN meter pm ON pm.room_id = r.id AND pm.period = ?
                 LEFT JOIN meter cm ON cm.room_id = r.id AND cm.period = ?
                 WHERE $w ORDER BY b.name, r.code",
                array_merge([$prev, $period], $args)
            );
            json_ok(['list' => $rows, 'period' => $period, 'prev_period' => $prev]);

        case 'save':
            need_post($method);
            $b = input();
            $roomId = param($b, 'room_id', 0, 'int');
            $period = param($b, 'period', cur_period(), 'period');
            if ($roomId <= 0 || $period === '') {
                json_fail('参数错误');
            }
            $room = db_one('SELECT * FROM room WHERE id = ?', [$roomId]);
            if (!$room) {
                json_fail('房间不存在');
            }
            $ws = param($b, 'water_start', 0, 'float');
            $we = param($b, 'water_end', 0, 'float');
            $es = param($b, 'elec_start', 0, 'float');
            $ee = param($b, 'elec_end', 0, 'float');
            if ($we < $ws || $ee < $es) {
                json_fail('止数不能小于起数，请核对读数');
            }
            $wp = param($b, 'water_price', (float)$room['water_price'], 'float');
            $ep = param($b, 'elec_price', (float)$room['elec_price'], 'float');
            $waterFee = round(($we - $ws) * $wp, 2);
            $elecFee = round(($ee - $es) * $ep, 2);
            $exists = db_one('SELECT id FROM meter WHERE room_id = ? AND period = ?', [$roomId, $period]);
            $sql = $exists
                ? 'UPDATE meter SET water_start=?, water_end=?, elec_start=?, elec_end=?, water_price=?, elec_price=?, water_fee=?, elec_fee=?, read_at=NOW(), operator=?, remark=? WHERE id=?'
                : 'INSERT INTO meter (water_start, water_end, elec_start, elec_end, water_price, elec_price, water_fee, elec_fee, operator, remark, room_id, period) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)';
            $params = [$ws, $we, $es, $ee, $wp, $ep, $waterFee, $elecFee, $user['username'], param($b, 'remark', '', 'str')];
            $params[] = $exists ? $exists['id'] : $roomId;
            if (!$exists) {
                $params[] = $period;
            }
            db_exec($sql, $params);
            $meterId = $exists ? (int)$exists['id'] : (int)db()->lastInsertId();
            $oldWater = $exists ? (float)$exists['water_fee'] : 0.0;
            $oldElec  = $exists ? (float)$exists['elec_fee'] : 0.0;

            // 抄表即同步账单：水/电金额自动写入（或更新）对应账期的账单，收款按账单金额走
            $sync = [];
            $sync[] = meter_sync_bill($roomId, $period, 2, $waterFee, '水费');
            $sync[] = meter_sync_bill($roomId, $period, 3, $elecFee, '电费');

            log_op('meter', 'save', (string)$roomId, $period
                . ' 读数 水' . $ws . '→' . $we . ' 电' . $es . '→' . $ee
                . '；金额 水' . money($oldWater) . '→' . money($waterFee) . ' 电' . money($oldElec) . '→' . money($elecFee)
                . '；账单 ' . json_encode($sync, JSON_UNESCAPED_UNICODE));
            json_ok(['id' => $meterId, 'water_fee' => money($waterFee), 'elec_fee' => money($elecFee), 'bill_sync' => $sync]);

        case 'sync':
            // 把某账期已抄表的水电金额批量回填到账单（修复历史漏同步/手工改坏）
            need_post($method);
            $b = input();
            $period = param($b, 'period', cur_period(), 'period');
            $bid = param($b, 'building_id', 0, 'int');
            if ($period === '') {
                json_fail('账期格式应为 YYYY-MM');
            }
            $w = 'm.period = ?';
            $args = [$period];
            if ($bid > 0) {
                $w .= ' AND r.building_id = ?';
                $args[] = $bid;
            }
            $meters = db_all(
                "SELECT m.room_id, m.water_fee, m.elec_fee FROM meter m JOIN room r ON r.id = m.room_id WHERE $w ORDER BY m.room_id",
                $args
            );
            $cnt = ['created' => 0, 'updated' => 0, 'unchanged' => 0, 'skip' => 0];
            foreach ($meters as $m) {
                foreach ([[2, (float)$m['water_fee'], '水费'], [3, (float)$m['elec_fee'], '电费']] as $it) {
                    $r = meter_sync_bill((int)$m['room_id'], $period, $it[0], $it[1], $it[2]);
                    $a = $r['action'];
                    $cnt[$a] = ($cnt[$a] ?? 0) + 1;
                }
            }
            log_op('meter', 'sync', $period, '同步水电到账单：新建 ' . $cnt['created'] . ' 项，更新 ' . $cnt['updated']
                . ' 项，无变化 ' . $cnt['unchanged'] . ' 项，无金额跳过 ' . $cnt['skip'] . ' 项');
            json_ok($cnt);

        default:
            json_fail('未知操作', 404);
    }
}
