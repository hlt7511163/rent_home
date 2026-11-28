<?php
/**
 * 报修工单：房东派单、租客提交
 */
function repair_handle(string $act, array $user, string $method): void
{
    switch ($act) {
        case 'list':
            [$page, $size, $offset] = page_params();
            $args = [];
            $where = ['1=1'];
            $status = (int)($_GET['status'] ?? -1);
            if ($status >= 0) {
                $where[] = 'p.status = ?';
                $args[] = $status;
            }
            $kw = trim((string)($_GET['keyword'] ?? ''));
            if ($kw !== '') {
                $like = '%' . $kw . '%';
                $cond = '(p.content LIKE ? OR r.code LIKE ?)';
                array_push($args, $like, $like);
                $tids = pii_id_in(pii_tenant_ids($kw));
                if ($tids !== '') {
                    $cond .= ' OR p.tenant_id IN (' . $tids . ')';
                }
                $where[] = '(' . $cond . ')';
            }
            $w = implode(' AND ', $where);
            $total = (int)db_val(
                "SELECT COUNT(*) FROM repair p JOIN room r ON r.id = p.room_id JOIN building b ON b.id = r.building_id
                 LEFT JOIN tenant t ON t.id = p.tenant_id WHERE $w",
                $args
            );
            $rows = db_all(
                "SELECT p.*, r.code AS room_code, b.name AS building_name, t.name AS tenant_name, t.phone AS tenant_phone
                 FROM repair p JOIN room r ON r.id = p.room_id JOIN building b ON b.id = r.building_id
                 LEFT JOIN tenant t ON t.id = p.tenant_id
                 WHERE $w ORDER BY p.status ASC, p.priority DESC, p.id DESC LIMIT $size OFFSET $offset",
                $args
            );
            foreach ($rows as &$r) {
                $r['images'] = $r['images'] === '' ? [] : (json_decode($r['images'], true) ?: []);
                pii_row($r, ['tenant_name', 'tenant_phone']);
            }
            unset($r);
            json_ok(paged($rows, $total, $page, $size));

        case 'create':
            need_post($method);
            $b = input();
            $content = param($b, 'content', '', 'str');
            if ($content === '' || mb_strlen($content) > 500) {
                json_fail('请填写问题描述（不超过 500 字）');
            }
            $images = param($b, 'images', [], 'arr');
            $images = array_slice(array_map('strval', $images), 0, 6);
            if ($user['role'] === 'tenant') {
                $c = db_one('SELECT room_id FROM contract WHERE tenant_id = ? AND status = 1 ORDER BY id DESC LIMIT 1', [$user['tenant_id']]);
                if (!$c) {
                    json_fail('当前没有生效合同，无法报修');
                }
                $roomId = (int)$c['room_id'];
                $tenantId = (int)$user['tenant_id'];
            } else {
                $roomId = param($b, 'room_id', 0, 'int');
                $tenantId = param($b, 'tenant_id', 0, 'int');
                if ($roomId <= 0 || !db_one('SELECT id FROM room WHERE id = ?', [$roomId])) {
                    json_fail('请选择房间');
                }
            }
            $type = param($b, 'type', '其他', 'str');
            db_exec(
                'INSERT INTO repair (room_id, tenant_id, type, content, images, status, priority) VALUES (?,?,?,?,?,0,?)',
                [$roomId, $tenantId ?: null, mb_substr($type, 0, 20), $content, $images ? json_encode($images, JSON_UNESCAPED_UNICODE) : '', param($b, 'priority', 2, 'int')]
            );
            $id = (int)db()->lastInsertId();
            log_op('repair', 'create', (string)$id, $content);
            json_ok(['id' => $id]);

        case 'update':
            need_post($method);
            $b = input();
            $id = param($b, 'id', 0, 'int');
            $p = db_one('SELECT * FROM repair WHERE id = ?', [$id]);
            if (!$p) {
                json_fail('工单不存在', 404);
            }
            $status = param($b, 'status', (int)$p['status'], 'int');
            if (!in_array($status, [0, 1, 2, 3], true)) {
                json_fail('状态值不正确');
            }
            $handler = param($b, 'handler', $p['handler'], 'str');
            $feedback = param($b, 'feedback', $p['feedback'], 'str');
            $expect = param($b, 'expect_at', null, 'str');
            db_exec(
                'UPDATE repair SET status = ?, handler = ?, feedback = ?, expect_at = ?, done_at = ? WHERE id = ?',
                [$status, $handler, $feedback, $expect ?: null, $status === 2 ? date('Y-m-d H:i:s') : null, $id]
            );
            log_op('repair', 'update', (string)$id, '状态改为 ' . $status);
            json_ok(['id' => $id]);

        case 'detail':
            $id = (int)($_GET['id'] ?? 0);
            $own = $user['role'] === 'tenant' ? ' AND p.tenant_id = ' . (int)$user['tenant_id'] : '';
            $p = db_one(
                'SELECT p.*, r.code AS room_code, b.name AS building_name, t.name AS tenant_name, t.phone AS tenant_phone
                 FROM repair p JOIN room r ON r.id = p.room_id JOIN building b ON b.id = r.building_id
                 LEFT JOIN tenant t ON t.id = p.tenant_id WHERE p.id = ?' . $own,
                [$id]
            );
            if (!$p) {
                json_fail('工单不存在', 404);
            }
            $p['images'] = $p['images'] === '' ? [] : (json_decode($p['images'], true) ?: []);
            pii_row($p, ['tenant_name', 'tenant_phone']);
            json_ok(['repair' => $p]);

        default:
            json_fail('未知操作', 404);
    }
}
