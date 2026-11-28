<?php
/**
 * 账单与收款：批量生成租金账单、收款登记、减免、撤销
 */
function bill_handle(string $act, array $user, string $method): void
{
    switch ($act) {
        case 'list':
            [$page, $size, $offset] = page_params(30);
            $args = [];
            $where = ['l.deleted_at IS NULL'];
            $period = trim((string)($_GET['period'] ?? ''));
            if ($period !== '' && preg_match('/^\d{4}-\d{2}$/', $period)) {
                $where[] = 'l.period = ?';
                $args[] = $period;
            }
            $status = (int)($_GET['status'] ?? -1);
            if ($status >= 0) {
                $where[] = 'l.status = ?';
                $args[] = $status;
            }
            // 手机端快捷筛选：逾期 / 待收（未到期）/ 已收
            $flag = (string)($_GET['flag'] ?? '');
            if ($flag === 'overdue') {
                $where[] = 'l.status IN (0,2) AND l.due_date < CURDATE()';
            } elseif ($flag === 'unpaid') {
                $where[] = 'l.status IN (0,2) AND l.due_date >= CURDATE()';
            } elseif ($flag === 'paid') {
                $where[] = 'l.status = 1';
            }
            $type = (int)($_GET['type'] ?? 0);
            if ($type > 0) {
                $where[] = 'l.type = ?';
                $args[] = $type;
            }
            $kw = trim((string)($_GET['keyword'] ?? ''));
            if ($kw !== '') {
                $like = '%' . $kw . '%';
                $cond = '(l.bill_no LIKE ? OR r.code LIKE ? OR b.name LIKE ?)';
                array_push($args, $like, $like, $like);
                $tids = pii_id_in(pii_tenant_ids($kw));
                if ($tids !== '') {
                    $cond .= ' OR c.tenant_id IN (' . $tids . ')';
                }
                $where[] = '(' . $cond . ')';
            }
            $w = implode(' AND ', $where);
            $total = (int)db_val(
                "SELECT COUNT(*) FROM bill l JOIN room r ON r.id = l.room_id JOIN building b ON b.id = r.building_id
                 LEFT JOIN contract c ON c.id = l.contract_id LEFT JOIN tenant t ON t.id = c.tenant_id WHERE $w",
                $args
            );
            $rows = db_all(
                "SELECT l.*, r.code AS room_code, b.name AS building_name, t.name AS tenant_name, t.phone AS tenant_phone,
                        (SELECT COUNT(*) FROM payment p WHERE p.bill_id = l.id AND p.remark = '租客申报待确认') AS declare_pending
                 FROM bill l JOIN room r ON r.id = l.room_id JOIN building b ON b.id = r.building_id
                 LEFT JOIN contract c ON c.id = l.contract_id LEFT JOIN tenant t ON t.id = c.tenant_id
                 WHERE $w ORDER BY l.period DESC, l.id DESC LIMIT $size OFFSET $offset",
                $args
            );
            pii_rows($rows, ['tenant_name', 'tenant_phone']);
            json_ok(paged($rows, $total, $page, $size));

        case 'matrix':
            // 按「房间 + 账期」合并成一张账单表格：房租/水/电/物业/其他 + 合计
            [$page, $size, $offset] = page_params(20);
            $args = [];
            $where = ['l.deleted_at IS NULL'];
            $period = trim((string)($_GET['period'] ?? ''));
            if ($period !== '' && preg_match('/^\d{4}-\d{2}$/', $period)) {
                $where[] = 'l.period = ?';
                $args[] = $period;
            }
            $kw = trim((string)($_GET['keyword'] ?? ''));
            if ($kw !== '') {
                $like = '%' . $kw . '%';
                $cond = '(r.code LIKE ? OR b.name LIKE ?)';
                array_push($args, $like, $like);
                $tids = pii_id_in(pii_tenant_ids($kw));
                if ($tids !== '') {
                    $cond .= ' OR c.tenant_id IN (' . $tids . ')';
                }
                $where[] = '(' . $cond . ')';
            }
            $w = implode(' AND ', $where);
            $status = (int)($_GET['status'] ?? -1);
            $having = '';
            if ($status === 0) {
                $having = ' HAVING SUM(l.paid_amount) < SUM(l.amount)';
            } elseif ($status === 1) {
                $having = ' HAVING SUM(l.paid_amount) >= SUM(l.amount)';
            } elseif ($status === 2) {
                $having = ' HAVING SUM(CASE WHEN l.status=2 THEN 1 ELSE 0 END) > 0';
            }
            $total = (int)db_val(
                "SELECT COUNT(*) FROM (SELECT 1 FROM bill l JOIN room r ON r.id = l.room_id JOIN building b ON b.id = r.building_id
                 LEFT JOIN contract c ON c.id = l.contract_id WHERE $w GROUP BY l.room_id, l.period $having) g",
                $args
            );
            $rows = db_all(
                "SELECT l.room_id, l.period, MAX(r.code) AS room_code, MAX(b.name) AS building_name,
                        SUM(l.amount) AS total, SUM(l.paid_amount) AS paid, MIN(l.due_date) AS due_date,
                        SUM(CASE WHEN l.type=1 THEN l.amount ELSE 0 END) AS rent,
                        SUM(CASE WHEN l.type=2 THEN l.amount ELSE 0 END) AS water,
                        SUM(CASE WHEN l.type=3 THEN l.amount ELSE 0 END) AS elec,
                        SUM(CASE WHEN l.type=4 THEN l.amount ELSE 0 END) AS property,
                        SUM(CASE WHEN l.type=5 THEN l.amount ELSE 0 END) AS other,
                        SUM(CASE WHEN l.status IN (0,2) THEN 1 ELSE 0 END) AS unpaid_cnt,
                        MAX(CASE WHEN l.status=2 THEN 1 ELSE 0 END) AS has_overdue
                 FROM bill l JOIN room r ON r.id = l.room_id JOIN building b ON b.id = r.building_id
                 LEFT JOIN contract c ON c.id = l.contract_id
                 WHERE $w GROUP BY l.room_id, l.period $having
                 ORDER BY l.period DESC, building_name, room_code LIMIT $size OFFSET $offset",
                $args
            );

            $pendingRows = db_all(
                "SELECT p.id AS payment_id, p.bill_id, l.room_id, l.period, l.bill_no
                 FROM payment p JOIN bill l ON l.id = p.bill_id
                 WHERE p.remark = '租客申报待确认' AND l.deleted_at IS NULL"
                 . ($period !== '' ? ' AND l.period = ?' : '')
                 . " ORDER BY p.id DESC",
                $period !== '' ? [$period] : []
            );
            $pmap = [];
            foreach ($pendingRows as $p) {
                $k = (int)$p['room_id'] . '|' . $p['period'];
                if (!isset($pmap[$k])) {
                    $pmap[$k] = ['count' => 0, 'bill_id' => (int)$p['bill_id'], 'bill_no' => (string)$p['bill_no']];
                }
                $pmap[$k]['count']++;
            }

            if ($rows) {
                $ids = array_map(static fn($r) => (int)$r['room_id'], $rows);
                $cs = db_all(
                    "SELECT c.room_id, t.name FROM contract c JOIN tenant t ON t.id = c.tenant_id
                     WHERE c.room_id IN (" . implode(',', array_unique($ids)) . ") AND c.status IN (1,4)"
                );
                pii_rows($cs, ['name']);
                $nm = [];
                foreach ($cs as $c) {
                    $nm[(int)$c['room_id']][] = (string)$c['name'];
                }
                foreach ($rows as &$r) {
                    $r['tenant_name'] = implode('、', $nm[(int)$r['room_id']] ?? []);
                    $k = (int)$r['room_id'] . '|' . $r['period'];
                    $r['declare_pending'] = $pmap[$k]['count'] ?? 0;
                    $r['declare_bill_id'] = $pmap[$k]['bill_id'] ?? 0;
                    $r['declare_bill_no'] = $pmap[$k]['bill_no'] ?? '';
                }
                unset($r);
            }
            json_ok(paged($rows, $total, $page, $size));

        case 'payGroup':
            // 合并收款：同一房间同一账期下的所有未结清账单一次收齐（房租+水电+其它）
            need_post($method);
            $b = input();
            $roomId = param($b, 'room_id', 0, 'int');
            $period = param($b, 'period', '', 'period');
            $method_ = param($b, 'method', 1, 'int');
            $remark = param($b, 'remark', '合并收款（房租+水电等）', 'str');
            if ($roomId <= 0 || $period === '') {
                json_fail('参数错误');
            }
            $bills = db_all(
                'SELECT * FROM bill WHERE room_id = ? AND period = ? AND deleted_at IS NULL AND status IN (0,2)',
                [$roomId, $period]
            );
            if (!$bills) {
                json_fail('该房间该账期没有未结清费用');
            }
            $due = 0.0;
            foreach ($bills as $x) {
                $due += (float)$x['amount'] - (float)$x['paid_amount'];
            }
            $due = round($due, 2);
            $amount = param($b, 'amount', $due, 'float');
            if ($amount <= 0) {
                json_fail('收款金额必须大于 0');
            }
            if ($amount > $due + 0.001) {
                json_fail('收款金额不能超过应付合计 ' . money($due) . ' 元');
            }
            $left = round($amount, 2);
            $paidTotal = 0.0;
            db()->beginTransaction();
            try {
                foreach ($bills as $x) {
                    if ($left <= 0.001) {
                        break;
                    }
                    $rem = round((float)$x['amount'] - (float)$x['paid_amount'], 2);
                    if ($rem <= 0.001) {
                        continue;
                    }
                    $take = min($rem, $left);
                    $paid = round((float)$x['paid_amount'] + $take, 2);
                    $status = $paid >= (float)$x['amount'] - 0.001 ? 1 : 0;
                    db_exec(
                        'INSERT INTO payment (bill_id, amount, method, operator, remark) VALUES (?,?,?,?,?)',
                        [$x['id'], money($take), $method_, $user['username'], $remark]
                    );
                    db_exec(
                        'UPDATE bill SET paid_amount = ?, status = ?, paid_at = ? WHERE id = ?',
                        [money($paid), $status, $status === 1 ? date('Y-m-d H:i:s') : null, $x['id']]
                    );
                    $left = round($left - $take, 2);
                    $paidTotal = round($paidTotal + $take, 2);
                }
                db()->commit();
            } catch (Throwable $e) {
                db()->rollBack();
                throw $e;
            }
            log_op('bill', 'pay_group', $roomId . '@' . $period, '合并收款 ' . money($paidTotal) . ' 元 / ' . count($bills) . ' 项');
            json_ok(['paid' => money($paidTotal), 'count' => count($bills), 'rest' => money(max(0, $due - $paidTotal))]);

        case 'generate':
            need_post($method);
            $b = input();
            $period = param($b, 'period', cur_period(), 'period');
            if ($period === '') {
                json_fail('账期格式应为 YYYY-MM');
            }
            [$ms, $me] = month_range($period);
            $contracts = db_all(
                "SELECT c.*, r.code FROM contract c JOIN room r ON r.id = c.room_id
                 WHERE c.status IN (1,2) AND c.start_date <= ? AND c.end_date >= ?",
                [$me, $ms]
            );
            $created = 0;
            $skipped = 0;
            db()->beginTransaction();
            try {
                foreach ($contracts as $c) {
                    $dup = db_one('SELECT id FROM bill WHERE room_id = ? AND period = ? AND type = 1', [$c['room_id'], $period]);
                    if ($dup) {
                        $skipped++;
                        continue;
                    }
                    $due = date('Y-m-d', strtotime($ms . ' +4 day'));
                    // 月租账单金额：按合同月租
                    $no = gen_no('ZJ');
                    db_exec(
                        'INSERT INTO bill (bill_no, contract_id, room_id, period, type, amount, due_date, status, remark)
                         VALUES (?,?,?,?,1,?,?,0,?)',
                        [$no, $c['id'], $c['room_id'], $period, money($c['rent']), $due, '系统生成租金账单']
                    );
                    $created++;
                }
                db()->commit();
            } catch (Throwable $e) {
                db()->rollBack();
                throw $e;
            }
            log_op('bill', 'generate', $period, "生成 {$created} 条，跳过 {$skipped} 条");
            json_ok(['created' => $created, 'skipped' => $skipped, 'period' => $period]);

        case 'save':
            need_post($method);
            $b = input();
            $roomId = param($b, 'room_id', 0, 'int');
            $period = param($b, 'period', cur_period(), 'period');
            $type = param($b, 'type', 5, 'int');
            $amount = param($b, 'amount', 0, 'float');
            if ($roomId <= 0 || !db_one('SELECT id FROM room WHERE id = ?', [$roomId])) {
                json_fail('请选择房间');
            }
            if ($amount <= 0) {
                json_fail('金额必须大于 0');
            }
            if (!in_array($type, [1, 2, 3, 4, 5], true)) {
                $type = 5;
            }
            $contract = db_one('SELECT id FROM contract WHERE room_id = ? AND status IN (1,2) ORDER BY id DESC LIMIT 1', [$roomId]);
            $no = gen_no('ZD');
            db_exec(
                'INSERT INTO bill (bill_no, contract_id, room_id, period, type, amount, due_date, status, remark)
                 VALUES (?,?,?,?,?,?,?,0,?)',
                [$no, $contract ? $contract['id'] : null, $roomId, $period, $type, money($amount),
                 param($b, 'due_date', date('Y-m-d'), 'date') ?: date('Y-m-d'), param($b, 'remark', '', 'str')]
            );
            $id = (int)db()->lastInsertId();
            log_op('bill', 'create', (string)$id, $no);
            json_ok(['id' => $id, 'bill_no' => $no]);

        case 'upsertItem':
            // 手输 / 修改某房间某账期的单项费用（水/电/物业/其他，房租也可改）
            need_post($method);
            $b = input();
            $roomId = param($b, 'room_id', 0, 'int');
            $period = param($b, 'period', '', 'period');
            $type = param($b, 'type', 0, 'int');
            $amount = param($b, 'amount', -1, 'float');
            $reason = mb_substr(trim((string)param($b, 'remark', '', 'str')), 0, 100);
            if ($roomId <= 0 || $period === '' || !in_array($type, [1, 2, 3, 4, 5], true)) {
                json_fail('参数错误');
            }
            if ($amount < 0) {
                json_fail('金额不能为负');
            }
            if (!db_one('SELECT id FROM room WHERE id = ?', [$roomId])) {
                json_fail('房间不存在');
            }
            $label = ['', '房租', '水费', '电费', '物业费', '其他'][$type];
            $bill = db_one(
                'SELECT * FROM bill WHERE room_id = ? AND period = ? AND type = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1',
                [$roomId, $period, $type]
            );
            if (!$bill) {
                if ($amount <= 0) {
                    json_ok(['id' => 0, 'amount' => '0.00', 'created' => false]);
                }
                $c = db_one('SELECT id FROM contract WHERE room_id = ? AND status IN (1,4) ORDER BY id DESC LIMIT 1', [$roomId]);
                [$ms] = month_range($period);
                $due = date('Y-m-d', strtotime($ms . ' +4 day'));
                db_exec(
                    'INSERT INTO bill (bill_no, contract_id, room_id, period, type, amount, paid_amount, due_date, status, remark)
                     VALUES (?,?,?,?,?,?,0,?,0,?)',
                    [gen_no($type === 2 ? 'SF' : ($type === 3 ? 'DF' : 'ZD')), $c ? (int)$c['id'] : null, $roomId, $period, $type,
                     money($amount), $due, $label . '（手工录入）']
                );
                $id = (int)db()->lastInsertId();
                log_op('bill', 'amount_create', $period . ' 房间' . $roomId, $label . ' ' . money($amount) . '（手工录入）');
                json_ok(['id' => $id, 'amount' => money($amount), 'created' => true]);
            }
            $old = (float)$bill['amount'];
            $paid = (float)$bill['paid_amount'];
            if ($paid > 0 && $amount < $paid - 0.001) {
                json_fail('该账单已收 ' . money($paid) . ' 元，新金额不能低于已收；请先撤销收款');
            }
            if ($amount == 0.0 && $paid > 0) {
                json_fail('该账单已有收款，不能改为 0；请先撤销收款');
            }
            if (abs($old - $amount) < 0.001) {
                json_ok(['id' => (int)$bill['id'], 'amount' => money($amount), 'changed' => false]);
            }
            if ($amount <= 0) {
                $status = 3;
            } elseif ($paid >= $amount - 0.001) {
                $status = 1;
            } elseif ((int)$bill['status'] === 2) {
                $status = 2;
            } else {
                $status = 0;
            }
            db_exec(
                'UPDATE bill SET amount = ?, status = ?, paid_at = ? WHERE id = ?',
                [money($amount), $status, $status === 1 ? ($bill['paid_at'] ?: date('Y-m-d H:i:s')) : null, $bill['id']]
            );
            log_op('bill', 'amount_update', (string)$bill['bill_no'],
                $label . ' ' . money($old) . ' → ' . money($amount) . ($reason !== '' ? '（' . $reason . '）' : ''));
            json_ok(['id' => (int)$bill['id'], 'amount' => money($amount), 'old' => money($old), 'changed' => true]);

        case 'pay':
            need_post($method);
            $b = input();
            $id = param($b, 'id', 0, 'int');
            $amount = param($b, 'amount', 0, 'float');
            $method_ = param($b, 'method', 1, 'int');
            $bill = db_one('SELECT * FROM bill WHERE id = ? AND deleted_at IS NULL', [$id]);
            if (!$bill) {
                json_fail('账单不存在', 404);
            }
            if ((int)$bill['status'] === 1) {
                json_fail('该账单已结清');
            }
            if ($amount <= 0) {
                json_fail('收款金额必须大于 0');
            }
            $left = (float)$bill['amount'] - (float)$bill['paid_amount'];
            if ($amount > $left + 0.001) {
                json_fail('收款金额不能超过欠款 ' . money($left) . ' 元');
            }
            $paid = (float)$bill['paid_amount'] + $amount;
            $status = $paid >= (float)$bill['amount'] - 0.001 ? 1 : 0;
            db()->beginTransaction();
            try {
                db_exec(
                    'INSERT INTO payment (bill_id, amount, method, voucher, operator, remark) VALUES (?,?,?,?,?,?)',
                    [$id, money($amount), $method_, param($b, 'voucher', '', 'str'), $user['username'], param($b, 'remark', '', 'str')]
                );
                db_exec(
                    'UPDATE bill SET paid_amount = ?, status = ?, paid_at = ? WHERE id = ?',
                    [money($paid), $status, $status === 1 ? date('Y-m-d H:i:s') : null, $id]
                );
                db()->commit();
            } catch (Throwable $e) {
                db()->rollBack();
                throw $e;
            }
            log_op('bill', 'pay', $bill['bill_no'], '收款 ' . money($amount) . ' 元');
            json_ok(['paid_amount' => money($paid), 'status' => $status]);

        case 'discount':
            need_post($method);
            $b = input();
            $id = param($b, 'id', 0, 'int');
            $amount = param($b, 'amount', 0, 'float');
            if ($amount < 0) {
                json_fail('减免金额不能为负');
            }
            $bill = db_one('SELECT * FROM bill WHERE id = ? AND deleted_at IS NULL', [$id]);
            if (!$bill) {
                json_fail('账单不存在', 404);
            }
            if ((int)$bill['status'] === 1) {
                json_fail('已结清账单不能减免');
            }
            db_exec('UPDATE bill SET amount = ?, status = ?, remark = CONCAT(remark, ?) WHERE id = ?', [
                money($amount), $amount == 0 ? 3 : (int)$bill['status'],
                ' [减免至 ' . money($amount) . ' 元]', $id
            ]);
            log_op('bill', 'discount', $bill['bill_no'], '减免至 ' . money($amount));
            json_ok(['id' => $id]);

        case 'remove':
            need_post($method);
            $id = param(input(), 'id', 0, 'int');
            $bill = db_one('SELECT * FROM bill WHERE id = ? AND deleted_at IS NULL', [$id]);
            if (!$bill) {
                json_fail('账单不存在', 404);
            }
            if ((float)$bill['paid_amount'] > 0) {
                json_fail('已有收款记录，请先撤销收款');
            }
            db_exec('UPDATE bill SET deleted_at = NOW() WHERE id = ?', [$id]);
            log_op('bill', 'delete', $bill['bill_no'], '移入回收站');
            json_ok(['deleted' => $id]);

        case 'revoke':
            need_post($method);
            $id = param(input(), 'id', 0, 'int');
            $bill = db_one('SELECT * FROM bill WHERE id = ? AND deleted_at IS NULL', [$id]);
            if (!$bill || (float)$bill['paid_amount'] <= 0) {
                json_fail('该账单无收款记录');
            }
            db()->beginTransaction();
            try {
                db_exec('DELETE FROM payment WHERE bill_id = ?', [$id]);
                db_exec('UPDATE bill SET paid_amount = 0, status = 0, paid_at = NULL WHERE id = ?', [$id]);
                db()->commit();
            } catch (Throwable $e) {
                db()->rollBack();
                throw $e;
            }
            log_op('bill', 'revoke', $bill['bill_no'], '撤销收款');
            json_ok(['id' => $id]);

        case 'declareConfirm':
            // 房东确认租客上传的缴费凭证
            need_post($method);
            $id = param(input(), 'id', 0, 'int');
            $bill = db_one('SELECT * FROM bill WHERE id = ? AND deleted_at IS NULL', [$id]);
            if (!$bill) {
                json_fail('账单不存在', 404);
            }
            $p = db_one("SELECT * FROM payment WHERE bill_id = ? AND remark = '租客申报待确认' ORDER BY id DESC LIMIT 1", [$id]);
            if (!$p) {
                json_fail('没有待确认的缴费申报');
            }
            $paid = (float)$bill['paid_amount'] + (float)$p['amount'];
            db_exec("UPDATE payment SET remark = '房东已确认' WHERE id = ?", [$p['id']]);
            db_exec('UPDATE bill SET paid_amount = ?, status = ?, paid_at = NOW() WHERE id = ?', [
                money($paid), $paid >= (float)$bill['amount'] - 0.001 ? 1 : 0, $id
            ]);
            log_op('bill', 'declare_confirm', $bill['bill_no'], '确认 ' . money($p['amount']) . ' 元');
            json_ok(['paid_amount' => money($paid)]);

        case 'payments':
            $id = (int)($_GET['id'] ?? 0);
            $rows = db_all('SELECT * FROM payment WHERE bill_id = ? ORDER BY id DESC', [$id]);
            json_ok(['list' => $rows]);

        case 'import':
            need_post($method);
            $rows = param(input(), 'rows', [], 'arr');
            if (!$rows) {
                json_fail('没有可导入的数据');
            }
            $typeMap = ['租金' => 1, '水费' => 2, '电费' => 3, '物业费' => 4, '其他' => 5];
            $res = import_each($rows, function (array $r, int $line) use ($typeMap): void {
                $building = trim((string)($r['building'] ?? ''));
                $roomCode = trim((string)($r['room'] ?? ''));
                $period = param($r, 'period', '', 'period');
                if ($roomCode === '' || $period === '') {
                    import_fail('房号和账期（YYYY-MM）必填');
                }
                $cond = 'r.code = ?';
                $args = [$roomCode];
                if ($building !== '') {
                    $cond = 'r.code = ? AND b.name = ?';
                    $args = [$roomCode, $building];
                }
                $room = db_one(
                    "SELECT r.id FROM room r JOIN building b ON b.id = r.building_id WHERE {$cond} LIMIT 1",
                    $args
                );
                if (!$room) {
                    import_fail('找不到房间：' . ($building !== '' ? $building . ' ' : '') . $roomCode);
                }
                $c = db_one('SELECT id FROM contract WHERE room_id = ? AND status IN (1,2) ORDER BY id DESC LIMIT 1', [$room['id']]);
                if (!$c) {
                    import_fail('该房间没有合同，无法挂账');
                }
                $typeName = trim((string)($r['type'] ?? '租金'));
                $type = $typeMap[$typeName] ?? (int)($r['type'] ?? 0);
                if (!in_array($type, [1, 2, 3, 4, 5], true)) {
                    import_fail('费用类型只能是 租金/水费/电费/物业费/其他');
                }
                $amount = (float)($r['amount'] ?? 0);
                if ($amount <= 0) {
                    import_fail('金额需大于 0');
                }
                if (db_one('SELECT id FROM bill WHERE room_id = ? AND period = ? AND type = ?', [$room['id'], $period, $type])) {
                    import_fail('该房间该账期此类费用已存在（已跳过）');
                }
                [$ms] = month_range($period);
                $due = param($r, 'due_date', '', 'date');
                if ($due === '') {
                    $due = date('Y-m-d', strtotime($ms . ' +4 day'));
                }
                db_exec(
                    'INSERT INTO bill (bill_no, contract_id, room_id, period, type, amount, paid_amount, due_date, status, remark)
                     VALUES (?,?,?,?,?,?,0,?,0,?)',
                    [gen_no('ZJ'), (int)$c['id'], (int)$room['id'], $period, $type, $amount, $due,
                     mb_substr((string)($r['remark'] ?? ''), 0, 200)]
                );
            });
            log_op('bill', 'import', (string)$res['ok'], '批量导入账单：成功 ' . $res['ok'] . ' 行，失败 ' . count($res['fail']) . ' 行');
            json_ok($res);

        default:
            json_fail('未知操作', 404);
    }
}
