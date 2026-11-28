<?php
/**
 * 租客档案
 * 姓名 / 手机号 / 紧急联系人 / 备注 / 身份证号 全部 AES 加密落库（见 inc/pii.php）
 */
function tenant_handle(string $act, array $user, string $method): void
{
    switch ($act) {
        case 'list':
            [$page, $size, $offset] = page_params();
            $kw = trim((string)($_GET['keyword'] ?? ''));
            $rows = db_all(
                "SELECT t.id, t.name, t.phone, t.gender, t.emergency_name, t.emergency_phone, t.remark, t.status, t.created_at,
                        CASE WHEN t.id_card_enc = '' THEN '' ELSE '已录入' END AS id_card_state,
                        CASE WHEN t.id_front_enc = '' THEN 0 ELSE 1 END AS id_front_exists,
                        CASE WHEN t.id_back_enc = '' THEN 0 ELSE 1 END AS id_back_exists,
                        (SELECT c.status FROM contract c WHERE c.tenant_id = t.id AND c.status IN (1,4) ORDER BY c.id DESC LIMIT 1) AS contract_status,
                        (SELECT CONCAT(b.name, ' ', r.code) FROM contract c JOIN room r ON r.id = c.room_id JOIN building b ON b.id = r.building_id
                          WHERE c.tenant_id = t.id AND c.status = 1 ORDER BY c.id DESC LIMIT 1) AS room_name,
                        (SELECT COUNT(*) FROM contract c WHERE c.tenant_id = t.id AND c.status = 1) AS room_count,
                        (SELECT GROUP_CONCAT(CONCAT(b2.name, ' ', r2.code) SEPARATOR '、') FROM contract c2
                          JOIN room r2 ON r2.id = c2.room_id JOIN building b2 ON b2.id = r2.building_id
                          WHERE c2.tenant_id = t.id AND c2.status = 1) AS room_list
                 FROM tenant t WHERE t.deleted_at IS NULL ORDER BY t.id DESC"
            );
            // 库里是密文，解密后按关键字过滤，再内存分页
            pii_rows($rows, ['name', 'phone', 'emergency_name', 'emergency_phone', 'remark']);
            if ($kw !== '') {
                $rows = array_values(array_filter($rows, static function (array $r) use ($kw): bool {
                    return mb_stripos((string)$r['name'], $kw) !== false
                        || strpos((string)$r['phone'], $kw) !== false
                        || strpos((string)$r['room_name'], $kw) !== false
                        || mb_stripos((string)($r['room_list'] ?? ''), $kw) !== false;
                }));
            }
            $total = count($rows);
            $slice = array_slice($rows, $offset, $size);
            json_ok(paged($slice, $total, $page, $size));

        case 'detail':
            $id = (int)($_GET['id'] ?? 0);
            $t = db_one('SELECT * FROM tenant WHERE id = ? AND deleted_at IS NULL', [$id]);
            if (!$t) {
                json_fail('租客不存在', 404);
            }
            pii_row($t, ['name', 'phone', 'emergency_name', 'emergency_phone', 'remark']);
            $idCard = dec_field($t['id_card_enc']);
            $t['id_card_masked'] = $idCard === '' ? '' : mask_id($idCard);
            unset($t['id_card_enc']);
            $t['id_front_exists'] = !empty($t['id_front_enc']);
            $t['id_back_exists'] = !empty($t['id_back_enc']);
            unset($t['id_front_enc'], $t['id_back_enc']);
            $contracts = db_all(
                'SELECT c.*, b.name AS building_name, r.code AS room_code FROM contract c
                 JOIN room r ON r.id = c.room_id JOIN building b ON b.id = r.building_id
                 WHERE c.tenant_id = ? ORDER BY c.id DESC',
                [$id]
            );
            json_ok(['tenant' => $t, 'contracts' => $contracts]);

        case 'save':
            need_post($method);
            $b  = input();
            $id = param($b, 'id', 0, 'int');
            $name = param($b, 'name', '', 'str');
            $phone = param($b, 'phone', '', 'str');
            if ($name === '') {
                json_fail('请填写租客姓名');
            }
            if ($phone !== '' && !preg_match('/^1[3-9]\d{9}$/', $phone)) {
                json_fail('手机号格式不正确');
            }
            $idCard = param($b, 'id_card', '', 'str');
            if ($idCard !== '' && !preg_match('/^\d{17}[\dXx]$/', $idCard)) {
                json_fail('身份证号格式不正确');
            }
            $data = [
                'name'            => pii_enc(mb_substr($name, 0, 32)),
                'phone'           => pii_enc($phone),
                'gender'          => param($b, 'gender', 0, 'int'),
                'emergency_name'  => pii_enc(param($b, 'emergency_name', '', 'str')),
                'emergency_phone' => pii_enc(param($b, 'emergency_phone', '', 'str')),
                'remark'          => pii_enc(param($b, 'remark', '', 'str')),
                'status'          => param($b, 'status', 1, 'int') ? 1 : 0,
            ];
            if ($id > 0) {
                $sql = 'UPDATE tenant SET name=?, phone=?, gender=?, emergency_name=?, emergency_phone=?, remark=?, status=?';
                $args = array_values($data);
                if ($idCard !== '') {
                    $sql .= ', id_card_enc=?';
                    $args[] = enc_field($idCard);
                }
                $sql .= ' WHERE id=?';
                $args[] = $id;
                db_exec($sql, $args);
                log_op('tenant', 'update', (string)$id, $name);
                json_ok(['id' => $id]);
            }
            $st = db()->prepare('INSERT INTO tenant (name, phone, id_card_enc, gender, emergency_name, emergency_phone, remark, status) VALUES (?,?,?,?,?,?,?,?)');
            $st->execute([
                $data['name'], $data['phone'], $idCard === '' ? '' : enc_field($idCard),
                $data['gender'], $data['emergency_name'], $data['emergency_phone'], $data['remark'], $data['status'],
            ]);
            $newId = (int)db()->lastInsertId();
            log_op('tenant', 'create', (string)$newId, $name);
            json_ok(['id' => $newId]);

        case 'idPhotoDel':
            need_post($method);
            if (!in_array($user['role'], ['admin', 'landlord'], true)) {
                json_fail('无权操作证件照片', 403, 2002);
            }
            $b = input();
            $id = param($b, 'id', 0, 'int');
            $side = (string)param($b, 'side', 'front', 'str');
            if (!in_array($side, ['front', 'back'], true)) {
                json_fail('参数错误');
            }
            $t = db_one('SELECT id, id_front_enc, id_back_enc FROM tenant WHERE id = ? AND deleted_at IS NULL', [$id]);
            if (!$t) {
                json_fail('租客不存在', 404);
            }
            $col = $side === 'front' ? 'id_front_enc' : 'id_back_enc';
            $old = (string)($t[$col] ?? '');
            db_exec("UPDATE tenant SET $col = '' WHERE id = ?", [$id]);
            if ($old !== '') {
                idphoto_remove($old);
            }
            log_op('tenant', 'id_photo_delete', (string)$id, ($side === 'front' ? '身份证正面' : '身份证反面') . ' 已删除');
            json_ok(['id' => $id, 'side' => $side]);

        case 'idPhotoView':
            // 必须输入证件查看密码才能解密输出；失败记日志
            if (!in_array($user['role'], ['admin', 'landlord'], true)) {
                json_fail('无权查看证件照片', 403, 2002);
            }
            $id = (int)($_GET['id'] ?? 0);
            $side = (string)($_GET['side'] ?? 'front');
            $pwd = (string)($_GET['pwd'] ?? '');
            if (!in_array($side, ['front', 'back'], true)) {
                json_fail('参数错误');
            }
            $t = db_one('SELECT id, id_front_enc, id_back_enc FROM tenant WHERE id = ? AND deleted_at IS NULL', [$id]);
            if (!$t) {
                json_fail('租客不存在', 404);
            }
            $col = $side === 'front' ? 'id_front_enc' : 'id_back_enc';
            if (empty($t[$col])) {
                json_fail('该租客未上传' . ($side === 'front' ? '身份证正面' : '身份证反面'), 404);
            }
            if (idphoto_pwd_hash() === '') {
                json_fail('尚未设置证件查看密码，请管理员先在「系统参数」设置', 403, 2102);
            }
            if (!idphoto_pwd_check($pwd)) {
                log_op('tenant', 'id_photo_denied', (string)$id, '证件查看密码错误');
                json_fail('查看密码不正确', 403, 2101);
            }
            log_op('tenant', 'id_photo_view', (string)$id, ($side === 'front' ? '身份证正面' : '身份证反面') . ' 已查看');
            idphoto_stream((string)$t[$col]);

        case 'delete':            need_post($method);
            $id = param(input(), 'id', 0, 'int');
            if ((int)db_val('SELECT COUNT(*) FROM contract WHERE tenant_id = ?', [$id]) > 0) {
                json_fail('该租客已有关联合同，不能删除（可置为退租）');
            }
            db_exec('UPDATE tenant SET deleted_at = NOW() WHERE id = ?', [$id]);
            db_exec('UPDATE sys_user SET status = 0 WHERE tenant_id = ?', [$id]);
            log_op('tenant', 'delete', (string)$id, '移入回收站');
            json_ok(['deleted' => $id]);

        case 'import':
            need_post($method);
            $rows = param(input(), 'rows', [], 'arr');
            if (!$rows) {
                json_fail('没有可导入的数据');
            }
            // 已存在的手机号（库里是密文，先解密建索引）
            $exist = [];
            foreach (db_all('SELECT id, phone FROM tenant') as $t) {
                $p = pii_dec((string)$t['phone']);
                if ($p !== '') {
                    $exist[$p] = (int)$t['id'];
                }
            }
            $res = import_each($rows, function (array $r, int $line) use (&$exist): void {
                $name = trim((string)($r['name'] ?? ''));
                $phone = trim((string)($r['phone'] ?? ''));
                if ($name === '') {
                    import_fail('姓名不能为空');
                }
                if ($phone !== '' && !preg_match('/^1[3-9]\d{9}$/', $phone)) {
                    import_fail('手机号格式不正确');
                }
                if ($phone !== '' && isset($exist[$phone])) {
                    import_fail('手机号已存在（租客 #' . $exist[$phone] . '，已跳过）');
                }
                $idCard = preg_replace('/\s+/', '', (string)($r['id_card'] ?? ''));
                if ($idCard !== '' && !preg_match('/^\d{17}[\dXx]$/', $idCard)) {
                    import_fail('身份证号格式不正确');
                }
                $g = (string)($r['gender'] ?? '');
                $gender = in_array($g, ['男', '1'], true) ? 1 : (in_array($g, ['女', '2'], true) ? 2 : 0);
                db_exec(
                    'INSERT INTO tenant (name, phone, id_card_enc, gender, emergency_name, emergency_phone, remark, status)
                     VALUES (?,?,?,?,?,?,?,0)',
                    [
                        pii_enc(mb_substr($name, 0, 32)), pii_enc($phone), $idCard === '' ? '' : enc_field($idCard), $gender,
                        pii_enc((string)($r['emergency_name'] ?? '')), pii_enc((string)($r['emergency_phone'] ?? '')),
                        pii_enc((string)($r['remark'] ?? '')),
                    ]
                );
                if ($phone !== '') {
                    $exist[$phone] = (int)db()->lastInsertId();
                }
            });
            log_op('tenant', 'import', (string)$res['ok'], '批量导入租客：成功 ' . $res['ok'] . ' 行，失败 ' . count($res['fail']) . ' 行');
            json_ok($res);

        default:
            json_fail('未知操作', 404);
    }
}
