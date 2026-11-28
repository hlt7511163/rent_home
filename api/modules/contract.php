<?php
/**
 * 租赁合同：签订、终止、续租；房间状态联动
 */
function contract_handle(string $act, array $user, string $method): void
{
    switch ($act) {
        case 'list':
            [$page, $size, $offset] = page_params();
            $args = [];
            $where = ['1=1'];
            $status = (int)($_GET['status'] ?? 0);
            if ($status > 0) {
                $where[] = 'c.status = ?';
                $args[] = $status;
            }
            $kw = trim((string)($_GET['keyword'] ?? ''));
            if ($kw !== '') {
                $like = '%' . $kw . '%';
                $cond = '(c.contract_no LIKE ? OR r.code LIKE ? OR b.name LIKE ?)';
                $args[] = $like;
                $args[] = $like;
                $args[] = $like;
                // 租客姓名/手机号在库里是密文，先在应用层查出命中 id 再拼进条件
                $tids = pii_id_in(pii_tenant_ids($kw));
                if ($tids !== '') {
                    $cond .= ' OR c.tenant_id IN (' . $tids . ')';
                }
                $where[] = '(' . $cond . ')';
            }
            // 到期提醒：默认 30 天内到期
            if ((int)($_GET['expiring'] ?? 0) === 1) {
                $where[] = 'c.status = 1 AND c.end_date <= DATE_ADD(CURDATE(), INTERVAL 30 DAY)';
            }
            $w = implode(' AND ', $where);
            $total = (int)db_val(
                "SELECT COUNT(*) FROM contract c JOIN room r ON r.id = c.room_id
                 JOIN building b ON b.id = r.building_id JOIN tenant t ON t.id = c.tenant_id WHERE $w",
                $args
            );
            $rows = db_all(
                "SELECT c.*, r.code AS room_code, r.rent AS room_rent, b.name AS building_name, t.name AS tenant_name, t.phone AS tenant_phone,
                        DATEDIFF(c.end_date, CURDATE()) AS days_left
                 FROM contract c JOIN room r ON r.id = c.room_id
                 JOIN building b ON b.id = r.building_id JOIN tenant t ON t.id = c.tenant_id
                 WHERE $w ORDER BY c.id DESC LIMIT $size OFFSET $offset",
                $args
            );
            pii_rows($rows, ['tenant_name', 'tenant_phone']);
            json_ok(paged($rows, $total, $page, $size));

        case 'save':
            need_post($method);
            $b  = input();
            $id = param($b, 'id', 0, 'int');
            $roomId = param($b, 'room_id', 0, 'int');
            $tenantId = param($b, 'tenant_id', 0, 'int');
            $start = param($b, 'start_date', '', 'date');
            $end   = param($b, 'end_date', '', 'date');
            if ($roomId <= 0 || $tenantId <= 0) {
                json_fail('请选择房间与租客');
            }
            if ($start === '' || $end === '') {
                json_fail('请填写起租与到期日期');
            }
            if ($end <= $start) {
                json_fail('到期日期必须晚于起租日期');
            }
            $room = db_one('SELECT * FROM room WHERE id = ?', [$roomId]);
            if (!$room) {
                json_fail('房间不存在');
            }
            if (!db_one('SELECT id FROM tenant WHERE id = ?', [$tenantId])) {
                json_fail('租客不存在');
            }
            // 已出租的房间不允许再新建合同（只能在原合同里续租/终止）
            if ($id === 0) {
                $act = db_one(
                    'SELECT id, contract_no, start_date, end_date FROM contract
                     WHERE room_id = ? AND status IN (1,4) ORDER BY id DESC LIMIT 1',
                    [$roomId]
                );
                if ($act) {
                    json_fail('该房间已出租（合同 ' . $act['contract_no'] . '，租期 ' . $act['start_date'] . '~' . $act['end_date']
                        . '），不能再新建合同；续租请在原合同里操作，换租客请先终止原合同');
                }
            }
            $rent = param($b, 'rent', (float)$room['rent'], 'float');
            $deposit = param($b, 'deposit', (float)$room['deposit'], 'float');
            $cycle = param($b, 'pay_cycle', 1, 'int');
            if (!in_array($cycle, [1, 3, 6, 12], true)) {
                $cycle = 1;
            }
            $st = $start > date('Y-m-d') ? 4 : 1;
            // 签约方式：template=选模板打印后手写签字；upload=上传已签字的制式合同
            $signMode = (string)param($b, 'sign_mode', 'template', 'str');
            if (!in_array($signMode, ['template', 'upload'], true)) {
                $signMode = 'template';
            }
            $tplId = (int)param($b, 'tpl_id', 0, 'int');
            $photos = media_json(param($b, 'photos', [], 'arr'));
            if ($signMode === 'upload') {
                $tplId = 0;
                if (count(json_decode($photos, true) ?: []) === 0) {
                    json_fail('上传制式合同需至少上传 1 张合同照片（含双方签字页）');
                }
            } else {
                contract_tpl_seed();
                $tpls = contract_tpl_list();
                $valid = false;
                foreach ($tpls as $t) {
                    if ((int)$t['id'] === $tplId) {
                        $valid = true;
                        break;
                    }
                }
                if (!$valid) {
                    json_fail('请选择要打印的合同模板');
                }
            }
            // 同一房间同一时间段只能有一份合同（不同时间段可以先后出租，即一房多租客）
            $exist = db_one(
                'SELECT id, contract_no, tenant_id, start_date, end_date FROM contract
                 WHERE room_id = ? AND status IN (1,4) AND id <> ? AND start_date <= ? AND end_date >= ?
                 ORDER BY id DESC LIMIT 1',
                [$roomId, $id, $end, $start]
            );
            if ($exist) {
                json_fail('同一房间同一时间段只能有一份合同（已有 ' . $exist['contract_no'] . '，租期 ' . $exist['start_date'] . '~' . $exist['end_date'] . '）');
            }
            $fields = [
                'room_id'   => $roomId,
                'tenant_id' => $tenantId,
                'start_date' => $start,
                'end_date'  => $end,
                'rent'      => $rent,
                'deposit'   => $deposit,
                'pay_cycle' => $cycle,
                'sign_date' => param($b, 'sign_date', date('Y-m-d'), 'date'),
                'sign_mode' => $signMode,
                'tpl_id'    => $tplId,
                'file_url'  => param($b, 'file_url', '', 'str'),
                'photos'    => $photos,
                'files'     => media_json(param($b, 'files', [], 'arr')),
                'remark'    => param($b, 'remark', '', 'str'),
            ];
            if ($id > 0) {
                db_exec(
                    'UPDATE contract SET room_id=?, tenant_id=?, start_date=?, end_date=?, rent=?, deposit=?, pay_cycle=?, sign_mode=?, tpl_id=?, sign_date=?, file_url=?, photos=?, files=?, remark=?, status=? WHERE id=?',
                    [ $roomId, $tenantId, $start, $end, $rent, $deposit, $cycle, $signMode, $tplId, $fields['sign_date'], $fields['file_url'], $fields['photos'], $fields['files'], $fields['remark'], $st, $id ]
                );
                log_op('contract', 'update', (string)$id, $room['code']);
                json_ok(['id' => $id]);
            }
            $no = 'HT' . date('Ymd') . '-' . str_pad((string)random_int(0, 999), 3, '0', STR_PAD_LEFT);
            $st2 = db()->prepare(
                'INSERT INTO contract (contract_no, room_id, tenant_id, start_date, end_date, rent, deposit, pay_cycle, sign_mode, tpl_id, status, sign_date, file_url, photos, files, remark)
                 VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
            );
            $st2->execute([$no, $roomId, $tenantId, $start, $end, $rent, $deposit, $cycle, $signMode, $tplId, $st, $fields['sign_date'], $fields['file_url'], $fields['photos'], $fields['files'], $fields['remark']]);
            $newId = (int)db()->lastInsertId();
            if ($st === 1) {
                db_exec('UPDATE room SET status = 2 WHERE id = ?', [$roomId]);
            }
            db_exec('UPDATE tenant SET status = 1 WHERE id = ?', [$tenantId]);
            log_op('contract', 'create', (string)$newId, $no . ' ' . $room['code']);
            json_ok(['id' => $newId, 'contract_no' => $no]);

        case 'terminate':
            need_post($method);
            $b = input();
            $id = param($b, 'id', 0, 'int');
            $c = db_one('SELECT * FROM contract WHERE id = ?', [$id]);
            if (!$c) {
                json_fail('合同不存在', 404);
            }
            if ((int)$c['status'] === 3) {
                json_fail('合同已终止');
            }
            $reason = param($b, 'reason', '协商终止', 'str');
            db_exec('UPDATE contract SET status = 3, terminated_at = ?, terminate_reason = ? WHERE id = ?', [date('Y-m-d'), $reason, $id]);
            // 房间是否还有别的生效合同，没有才置为空置
            $left = (int)db_val('SELECT COUNT(*) FROM contract WHERE room_id = ? AND status IN (1,4)', [$c['room_id']]);
            if ($left === 0) {
                db_exec('UPDATE room SET status = 1 WHERE id = ?', [$c['room_id']]);
            }
            // 租客是否还租着别的房，没有才标记为已退租
            $tleft = (int)db_val('SELECT COUNT(*) FROM contract WHERE tenant_id = ? AND status IN (1,4)', [$c['tenant_id']]);
            if ($tleft === 0) {
                db_exec('UPDATE tenant SET status = 0 WHERE id = ?', [$c['tenant_id']]);
            }
            log_op('contract', 'terminate', (string)$id, $reason);
            json_ok(['id' => $id]);

        case 'renew':
            need_post($method);
            $b = input();
            $id = param($b, 'id', 0, 'int');
            $months = param($b, 'months', 12, 'int');
            $months = max(1, min(60, $months));
            $c = db_one('SELECT * FROM contract WHERE id = ?', [$id]);
            if (!$c) {
                json_fail('合同不存在', 404);
            }
            $newStart = date('Y-m-d', strtotime($c['end_date'] . ' +1 day'));
            $newEnd = date('Y-m-d', strtotime($newStart . " +{$months} months -1 day"));
            $no = 'HT' . date('Ymd') . '-' . str_pad((string)random_int(0, 999), 3, '0', STR_PAD_LEFT);
            db_exec('UPDATE contract SET status = 2 WHERE id = ?', [$id]);
            db_exec(
                'INSERT INTO contract (contract_no, room_id, tenant_id, start_date, end_date, rent, deposit, pay_cycle, status, sign_date, remark)
                 VALUES (?,?,?,?,?,?,?,?,4,?,?)',
                [$no, $c['room_id'], $c['tenant_id'], $newStart, $newEnd, $c['rent'], $c['deposit'], $c['pay_cycle'], date('Y-m-d'), '由 ' . $c['contract_no'] . ' 续租']
            );
            $newId = (int)db()->lastInsertId();
            log_op('contract', 'renew', (string)$id, $no);
            json_ok(['id' => $newId, 'contract_no' => $no, 'start_date' => $newStart, 'end_date' => $newEnd]);

        case 'detail':
            $id = (int)($_GET['id'] ?? 0);
            $c = db_one(
                'SELECT c.*, r.code AS room_code, b.name AS building_name, b.address, t.name AS tenant_name, t.phone AS tenant_phone
                 FROM contract c JOIN room r ON r.id = c.room_id JOIN building b ON b.id = r.building_id JOIN tenant t ON t.id = c.tenant_id
                 WHERE c.id = ?',
                [$id]
            );
            if (!$c) {
                json_fail('合同不存在', 404);
            }
            pii_row($c, ['tenant_name', 'tenant_phone']);
            $c['tpl_name'] = ((string)($c['sign_mode'] ?? 'template') === 'upload') ? '制式合同（上传件）' : contract_tpl_name((int)($c['tpl_id'] ?? 0));
            $bills = db_all('SELECT * FROM bill WHERE contract_id = ? ORDER BY period DESC', [$id]);
            json_ok(['contract' => $c, 'bills' => $bills]);

        case 'signSave':
            // 签字件（拍照/扫描页）上传或删除：{id, photos:[...]}
            need_post($method);
            $b = input();
            $id = param($b, 'id', 0, 'int');
            if (!db_one('SELECT id FROM contract WHERE id = ?', [$id])) {
                json_fail('合同不存在', 404);
            }
            $photos = media_json(param($b, 'photos', [], 'arr'));
            db_exec('UPDATE contract SET sign_photos = ? WHERE id = ?', [$photos, $id]);
            $n = count(json_decode($photos, true) ?: []);
            log_op('contract', 'sign_save', (string)$id, '签字件 ' . $n . ' 张');
            json_ok(['sign_photos' => $photos, 'count' => $n]);

        case 'doc':
            // 按后台可编辑的合同模板生成正文（返回 HTML，前端新窗口打印）
            $id = (int)($_GET['id'] ?? 0);
            $c = db_one(
                'SELECT c.*, r.code AS room_code, r.layout, b.name AS building_name, b.address,
                        t.name AS tenant_name, t.phone AS tenant_phone, t.id_card_enc
                 FROM contract c JOIN room r ON r.id = c.room_id JOIN building b ON b.id = r.building_id
                 JOIN tenant t ON t.id = c.tenant_id WHERE c.id = ?',
                [$id]
            );
            if (!$c) {
                json_fail('合同不存在', 404);
            }
            pii_row($c, ['tenant_name', 'tenant_phone']);
            $idCard = dec_field((string)($c['id_card_enc'] ?? ''));
            $c['tenant_id_card'] = $idCard === '' ? '—' : mask_id($idCard);
            unset($c['id_card_enc']);
            log_op('contract', 'print', (string)$id, (string)$c['contract_no']);
            json_ok([
                'html'        => contract_tpl_render($c, contract_tpl_content((int)($c['tpl_id'] ?? 0))),
                'style'       => contract_tpl_style(),
                'contract_no' => $c['contract_no'],
                'tpl_name'    => contract_tpl_name((int)($c['tpl_id'] ?? 0)),
            ]);

        case 'import':
            need_post($method);
            $rows = param(input(), 'rows', [], 'arr');
            if (!$rows) {
                json_fail('没有可导入的数据');
            }
            $res = import_each($rows, function (array $r, int $line): void {
                $building = trim((string)($r['building'] ?? ''));
                $roomCode = trim((string)($r['room'] ?? ''));
                if ($roomCode === '') {
                    import_fail('房号不能为空');
                }
                $cond = 'r.code = ?';
                $args = [$roomCode];
                if ($building !== '') {
                    $cond = 'r.code = ? AND b.name = ?';
                    $args = [$roomCode, $building];
                }
                $room = db_one(
                    "SELECT r.id, r.rent, r.deposit FROM room r JOIN building b ON b.id = r.building_id WHERE {$cond} LIMIT 1",
                    $args
                );
                if (!$room) {
                    import_fail('找不到房间：' . ($building !== '' ? $building . ' ' : '') . $roomCode);
                }
                // 租客：优先手机号，其次姓名（都是密文，应用层匹配）
                $phone = trim((string)($r['tenant_phone'] ?? ''));
                $tname = trim((string)($r['tenant_name'] ?? ''));
                $tenantId = 0;
                foreach (db_all('SELECT id, name, phone FROM tenant') as $t) {
                    $n = pii_dec((string)$t['name']);
                    $p = pii_dec((string)$t['phone']);
                    if (($phone !== '' && $p === $phone) || ($phone === '' && $tname !== '' && $n === $tname)) {
                        $tenantId = (int)$t['id'];
                        break;
                    }
                }
                if ($tenantId <= 0) {
                    import_fail('找不到租客：' . ($phone !== '' ? $phone : $tname) . '（先在租客档案里建好）');
                }
                $start = param($r, 'start_date', '', 'date');
                $end = param($r, 'end_date', '', 'date');
                if ($start === '' || $end === '' || $end <= $start) {
                    import_fail('起租/到期日期格式应为 2026-01-01，且到期晚于起租');
                }
                $clash = db_one(
                    'SELECT contract_no, start_date, end_date FROM contract
                     WHERE room_id = ? AND status IN (1,4) AND start_date <= ? AND end_date >= ?
                     ORDER BY id DESC LIMIT 1',
                    [$room['id'], $end, $start]
                );
                if ($clash) {
                    import_fail('同一房间同一时间段只能有一份合同（已有 ' . $clash['contract_no'] . '，' . $clash['start_date'] . '~' . $clash['end_date'] . '）');
                }
                $rent = (float)($r['rent'] ?? $room['rent']) ?: (float)$room['rent'];
                $deposit = (float)($r['deposit'] ?? $room['deposit']);
                $cycle = (int)($r['pay_cycle'] ?? 1);
                if (!in_array($cycle, [1, 3, 6, 12], true)) {
                    $cycle = 1;
                }
                $status = $start > date('Y-m-d') ? 4 : 1;
                $no = trim((string)($r['contract_no'] ?? ''));
                $no = $no !== '' ? mb_substr($no, 0, 32) : ('HT' . date('Ymd') . '-' . str_pad((string)random_int(0, 999), 3, '0', STR_PAD_LEFT));
                if (db_one('SELECT id FROM contract WHERE contract_no = ?', [$no])) {
                    import_fail('合同号已存在：' . $no);
                }
                db_exec(
                    'INSERT INTO contract (contract_no, room_id, tenant_id, start_date, end_date, rent, deposit, pay_cycle, status, sign_date, remark)
                     VALUES (?,?,?,?,?,?,?,?,?,?,?)',
                    [$no, $room['id'], $tenantId, $start, $end, $rent, $deposit, $cycle, $status,
                     param($r, 'sign_date', date('Y-m-d'), 'date'), mb_substr((string)($r['remark'] ?? ''), 0, 500)]
                );
                if ($status === 1) {
                    db_exec('UPDATE room SET status = 2 WHERE id = ?', [$room['id']]);
                }
                db_exec('UPDATE tenant SET status = 1 WHERE id = ?', [$tenantId]);
            });
            log_op('contract', 'import', (string)$res['ok'], '批量导入合同：成功 ' . $res['ok'] . ' 行，失败 ' . count($res['fail']) . ' 行');
            json_ok($res);

        default:
            json_fail('未知操作', 404);
    }
}
