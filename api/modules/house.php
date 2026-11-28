<?php
/**
 * 房源管理：楼栋 building / 房间 room
 */
function house_handle(string $act, array $user, string $method): void
{
    switch ($act) {
        case 'buildings':
            $rows = db_all(
                "SELECT b.*,
                        (SELECT COUNT(*) FROM room r WHERE r.building_id = b.id AND r.deleted_at IS NULL) AS room_count,
                        (SELECT COUNT(*) FROM room r WHERE r.building_id = b.id AND r.status = 2 AND r.deleted_at IS NULL) AS rented_count
                 FROM building b WHERE b.deleted_at IS NULL ORDER BY b.id DESC"
            );
            json_ok(['list' => $rows]);

        case 'buildingSave':
            need_post($method);
            $b  = input();
            $id = param($b, 'id', 0, 'int');
            $name = param($b, 'name', '', 'str');
            if ($name === '' || mb_strlen($name) > 64) {
                json_fail('楼栋名称必填且不超过 64 字');
            }
            $data = [
                'name'    => $name,
                'address' => param($b, 'address', '', 'str'),
                'remark'  => param($b, 'remark', '', 'str'),
                'status'  => param($b, 'status', 1, 'int') ? 1 : 0,
            ];
            if ($id > 0) {
                db_exec('UPDATE building SET name=?, address=?, remark=?, status=? WHERE id=?', array_merge(array_values($data), [$id]));
                log_op('house', 'building_update', (string)$id, $name);
                json_ok(['id' => $id]);
            }
            db_exec('INSERT INTO building (name, address, remark, status) VALUES (?,?,?,?)', array_values($data));
            $newId = (int)db()->lastInsertId();
            log_op('house', 'building_create', (string)$newId, $name);
            json_ok(['id' => $newId]);

        case 'buildingDelete':
            need_post($method);
            $id = param(input(), 'id', 0, 'int');
            if ($id <= 0) {
                json_fail('参数错误');
            }
            if ((int)db_val('SELECT COUNT(*) FROM room WHERE building_id = ? AND deleted_at IS NULL', [$id]) > 0) {
                json_fail('该楼栋下仍有房间，不能删除');
            }
            db_exec('UPDATE building SET deleted_at = NOW(), status = 0 WHERE id = ?', [$id]);
            log_op('house', 'building_delete', (string)$id, '移入回收站');
            json_ok(['deleted' => $id]);

        case 'rooms':
            [$page, $size, $offset] = page_params();
            $where = ['r.deleted_at IS NULL'];
            $args = [];
            $bid = (int)($_GET['building_id'] ?? 0);
            if ($bid > 0) {
                $where[] = 'r.building_id = ?';
                $args[] = $bid;
            }
            $status = (int)($_GET['status'] ?? 0);
            if ($status > 0) {
                $where[] = 'r.status = ?';
                $args[] = $status;
            }
            $kw = trim((string)($_GET['keyword'] ?? ''));
            if ($kw !== '') {
                $like = '%' . $kw . '%';
                $cond = '(r.code LIKE ? OR b.name LIKE ?)';
                array_push($args, $like, $like);
                $tids = pii_id_in(pii_tenant_ids($kw));
                if ($tids !== '') {
                    $cond .= ' OR EXISTS (SELECT 1 FROM contract cx JOIN tenant tx ON tx.id = cx.tenant_id
                                         WHERE cx.room_id = r.id AND cx.tenant_id IN (' . $tids . '))';
                }
                $where[] = '(' . $cond . ')';
            }
            $w = implode(' AND ', $where);
            $total = (int)db_val(
                "SELECT COUNT(*) FROM room r JOIN building b ON b.id = r.building_id WHERE $w",
                $args
            );
            $rows = db_all(
                "SELECT r.*, b.name AS building_name
                 FROM room r JOIN building b ON b.id = r.building_id
                 WHERE $w
                 ORDER BY r.building_id, r.code
                 LIMIT $size OFFSET $offset",
                $args
            );
            // 一个房间可能同时有多个在租租客（多份生效合同），这里统一挂到房间上
            if ($rows) {
                $ids = array_map(static fn($r) => (int)$r['id'], $rows);
                $cs = db_all(
                    'SELECT c.room_id, c.id, c.contract_no, c.tenant_id, c.status, c.start_date, c.end_date, c.rent,
                            c.photos, c.sign_photos,
                            t.name AS tenant_name, t.phone AS tenant_phone
                     FROM contract c JOIN tenant t ON t.id = c.tenant_id
                     WHERE c.room_id IN (' . implode(',', $ids) . ')
                     ORDER BY c.status, c.id DESC'
                );
                pii_rows($cs, ['tenant_name', 'tenant_phone']);
                $by = [];
                foreach ($cs as $c) {
                    $by[(int)$c['room_id']][] = $c;
                }
                foreach ($rows as &$r) {
                    $all = $by[(int)$r['id']] ?? [];
                    $act = array_values(array_filter($all, static fn($c) => (int)$c['status'] === 1));
                    $r['tenant_count'] = count($act);
                    $r['tenant_names'] = implode('、', array_map(static fn($c) => (string)$c['tenant_name'], $act));
                    $r['tenant_name']  = $r['tenant_names'];
                    $r['tenant_phone'] = $act ? (string)$act[0]['tenant_phone'] : '';
                    $r['contract_id']  = $act ? (int)$act[0]['id'] : 0;
                    $r['end_date']     = $act ? (string)$act[0]['end_date'] : '';
                    $r['contracts']    = $all;
                }
                unset($r);
            }
            json_ok(paged($rows, $total, $page, $size));

        case 'roomSave':
            need_post($method);
            $b  = input();
            $id = param($b, 'id', 0, 'int');
            $bid = param($b, 'building_id', 0, 'int');
            $code = param($b, 'code', '', 'str');            if ($bid <= 0 || $code === '') {
                json_fail('请选择楼栋并填写房号');
            }
            if (!db_one('SELECT id FROM building WHERE id = ? AND deleted_at IS NULL', [$bid])) {
                json_fail('楼栋不存在');
            }
            $dup = db_one('SELECT id FROM room WHERE building_id = ? AND code = ? AND deleted_at IS NULL', [$bid, $code]);
            if ($dup && (int)$dup['id'] !== $id) {
                json_fail('该楼栋下房号已存在');
            }
            $data = [
                'building_id' => $bid,
                'code'        => mb_substr($code, 0, 32),
                'layout'      => param($b, 'layout', '', 'str'),
                'area'        => param($b, 'area', 0, 'float'),
                'rent'        => param($b, 'rent', 0, 'float'),
                'deposit'     => param($b, 'deposit', 0, 'float'),
                'water_price' => param($b, 'water_price', 4.5, 'float'),
                'elec_price'  => param($b, 'elec_price', 1.2, 'float'),
                'water_no'    => param($b, 'water_no', '', 'str'),
                'elec_no'     => param($b, 'elec_no', '', 'str'),
                'remark'      => param($b, 'remark', '', 'str'),
                'photos'      => media_json(param($b, 'photos', [], 'arr')),
                'files'       => media_json(param($b, 'files', [], 'arr')),
                'furniture'   => furniture_json(param($b, 'furniture', [], 'arr')),
            ];
            if ($data['rent'] <= 0) {
                json_fail('月租金必须大于 0');
            }
            if ($id > 0) {
                db_exec(
                    'UPDATE room SET building_id=?, code=?, layout=?, area=?, rent=?, deposit=?, water_price=?, elec_price=?, water_no=?, elec_no=?, remark=?, photos=?, files=?, furniture=? WHERE id=?',
                    array_merge(array_values($data), [$id])
                );
                log_op('house', 'room_update', (string)$id, $code);
                json_ok(['id' => $id]);
            }
            $st = db()->prepare('INSERT INTO room (building_id, code, layout, area, rent, deposit, water_price, elec_price, water_no, elec_no, remark, photos, files, furniture, status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)');
            $st->execute(array_values($data));
            $newId = (int)db()->lastInsertId();
            log_op('house', 'room_create', (string)$newId, $code);
            json_ok(['id' => $newId]);

        case 'roomDelete':
            need_post($method);
            $id = param(input(), 'id', 0, 'int');
            if ((int)db_val('SELECT COUNT(*) FROM contract WHERE room_id = ? AND status IN (1,4)', [$id]) > 0) {
                json_fail('该房间存在生效/待生效合同，请先终止合同');
            }
            if ((int)db_val('SELECT COUNT(*) FROM bill WHERE room_id = ? AND status IN (0,2)', [$id]) > 0) {
                json_fail('该房间存在未结清账单，不能删除');
            }
            db_exec('UPDATE room SET deleted_at = NOW() WHERE id = ?', [$id]);
            log_op('house', 'room_delete', (string)$id, '移入回收站');
            json_ok(['deleted' => $id]);

        case 'roomDetail':
            $id = (int)($_GET['id'] ?? 0);
            $room = db_one(
                'SELECT r.*, b.name AS building_name, b.address FROM room r JOIN building b ON b.id = r.building_id
                 WHERE r.id = ? AND r.deleted_at IS NULL',
                [$id]
            );
            if (!$room) {
                json_fail('房间不存在', 404);
            }
            $contract = db_one(
                'SELECT c.*, t.name AS tenant_name, t.phone FROM contract c JOIN tenant t ON t.id = c.tenant_id
                 WHERE c.room_id = ? AND c.status IN (1,4) ORDER BY c.id DESC LIMIT 1',
                [$id]
            );
            if ($contract) {
                pii_row($contract, ['tenant_name', 'phone']);
            }
            // 该房间的全部合同（多租客：可有多份生效/待生效合同并存）
            $contracts = db_all(
                'SELECT c.id, c.contract_no, c.tenant_id, c.status, c.start_date, c.end_date, c.rent, c.deposit,
                        t.name AS tenant_name, t.phone AS tenant_phone
                 FROM contract c JOIN tenant t ON t.id = c.tenant_id
                 WHERE c.room_id = ? ORDER BY c.status, c.id DESC',
                [$id]
            );
            if ($contracts) {
                pii_rows($contracts, ['tenant_name', 'tenant_phone']);
            }
            $tenantCount = 0;
            foreach ($contracts as $c) {
                if ((int)$c['status'] === 1) {
                    $tenantCount++;
                }
            }
            $bills = db_all('SELECT * FROM bill WHERE room_id = ? ORDER BY period DESC, id DESC LIMIT 12', [$id]);
            json_ok(['room' => $room, 'contract' => $contract, 'contracts' => $contracts, 'tenant_count' => $tenantCount, 'bills' => $bills]);

        case 'importRooms':
            // 批量导入房间（CSV 由前端解析成 rows，这里逐行落库）
            need_post($method);
            $rows = param(input(), 'rows', [], 'arr');
            if (!$rows) {
                json_fail('没有可导入的数据');
            }
            $buildings = [];
            foreach (db_all('SELECT id, name FROM building') as $b) {
                $buildings[(string)$b['name']] = (int)$b['id'];
            }
            $res = import_each($rows, function (array $r, int $line) use ($buildings): void {
                $bn = trim((string)($r['building'] ?? ''));
                if ($bn === '' || !isset($buildings[$bn])) {
                    import_fail('楼栋「' . $bn . '」不存在，请先在房源页创建楼栋');
                }
                $bid = $buildings[$bn];
                $code = trim((string)($r['code'] ?? ''));
                if ($code === '') {
                    import_fail('房号不能为空');
                }
                $rent = (float)($r['rent'] ?? 0);
                if ($rent <= 0) {
                    import_fail('月租金需大于 0');
                }
                if (db_one('SELECT id FROM room WHERE building_id = ? AND code = ?', [$bid, $code])) {
                    import_fail('该楼栋下房号已存在（已跳过）');
                }
                db_exec(
                    'INSERT INTO room (building_id, code, layout, area, rent, deposit, water_price, elec_price, water_no, elec_no, remark, status)
                     VALUES (?,?,?,?,?,?,?,?,?,?,?,1)',
                    [
                        $bid, mb_substr($code, 0, 32), mb_substr((string)($r['layout'] ?? ''), 0, 40),
                        (float)($r['area'] ?? 0), $rent, (float)($r['deposit'] ?? 0),
                        (float)($r['water_price'] ?? 4.5) ?: 4.5, (float)($r['elec_price'] ?? 1.2) ?: 1.2,
                        mb_substr((string)($r['water_no'] ?? ''), 0, 32), mb_substr((string)($r['elec_no'] ?? ''), 0, 32),
                        mb_substr((string)($r['remark'] ?? ''), 0, 500),
                    ]
                );
            });
            log_op('house', 'import', (string)$res['ok'], '批量导入房间：成功 ' . $res['ok'] . ' 行，失败 ' . count($res['fail']) . ' 行');
            json_ok($res);

        default:
            json_fail('未知操作', 404);
    }
}
