<?php
/**
 * 回收站：软删除记录的查看 / 恢复 / 彻底删除
 *   recycle.list     GET   ?type=room|building|tenant|bill|notice|user|all
 *   recycle.restore  POST  {type, id}
 *   recycle.purge    POST  {type, id}
 * 仅 admin / landlord 可用（system 之外）
 */
declare(strict_types=1);

function recycle_tables(): array
{
    return [
        'building' => ['table' => 'building', 'label' => '楼栋', 'name' => 'name'],
        'room'     => ['table' => 'room',     'label' => '房间', 'name' => 'code'],
        'tenant'   => ['table' => 'tenant',   'label' => '租客', 'name' => 'name'],   // 加密字段
        'bill'     => ['table' => 'bill',     'label' => '账单', 'name' => 'bill_no'],
        'notice'   => ['table' => 'notice',   'label' => '公告', 'name' => 'title'],
        'user'     => ['table' => 'sys_user', 'label' => '账号', 'name' => 'username'],
    ];
}

function recycle_handle(string $act, array $user, string $method): void
{
    if ($user['role'] !== 'admin' && $user['role'] !== 'landlord') {
        json_fail('无权访问回收站', 403);
    }
    $map = recycle_tables();

    switch ($act) {
        case 'list':
            $type = (string)($_GET['type'] ?? 'all');
            $out = [];
            foreach ($map as $key => $cfg) {
                if ($type !== 'all' && $type !== $key) {
                    continue;
                }
                $rows = db_all(
                    "SELECT id, {$cfg['name']} AS name, deleted_at FROM {$cfg['table']}
                     WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 200"
                );
                if ($key === 'tenant' && $rows) {
                    pii_rows($rows, ['name']);
                }
                // 房间/账单补充可读信息
                if ($key === 'room') {
                    $rows = db_all(
                        'SELECT r.id, CONCAT(b.name, " ", r.code) AS name, r.deleted_at
                         FROM room r LEFT JOIN building b ON b.id = r.building_id
                         WHERE r.deleted_at IS NOT NULL ORDER BY r.deleted_at DESC LIMIT 200'
                    );
                }
                if ($key === 'bill') {
                    $rows = db_all(
                        'SELECT l.id, CONCAT(l.period, " ", l.bill_no) AS name, l.deleted_at
                         FROM bill l WHERE l.deleted_at IS NOT NULL ORDER BY l.deleted_at DESC LIMIT 200'
                    );
                }
                $out[] = ['type' => $key, 'label' => $cfg['label'], 'count' => count($rows), 'list' => $rows];
            }
            json_ok(['groups' => $out]);

        case 'restore':
            need_post($method);
            $b = input();
            $type = (string)param($b, 'type', '', 'str');
            $id = param($b, 'id', 0, 'int');
            if (!isset($map[$type]) || $id <= 0) {
                json_fail('参数错误');
            }
            // 恢复前做冲突检查
            if ($type === 'room') {
                $r = db_one('SELECT building_id FROM room WHERE id = ?', [$id]);
                if (!$r) {
                    json_fail('记录不存在', 404);
                }
                $bd = db_val('SELECT deleted_at FROM building WHERE id = ?', [$r['building_id']]);
                if ($bd !== null && $bd !== false) {
                    json_fail('该房间所属楼栋在回收站里，请先恢复楼栋');
                }
                $dup = db_val('SELECT id FROM room WHERE building_id = ? AND code = (SELECT code FROM room WHERE id = ?) AND id <> ? AND deleted_at IS NULL', [$r['building_id'], $id, $id]);
                if ($dup) {
                    json_fail('同楼栋下已有同房号的房间，无法恢复');
                }
            }
            if ($type === 'building') {
                $dup = db_val('SELECT id FROM building WHERE name = (SELECT name FROM building WHERE id = ?) AND id <> ? AND deleted_at IS NULL', [$id, $id]);
                if ($dup) {
                    json_fail('已有同名楼栋，无法恢复');
                }
            }
            if ($type === 'user') {
                $dup = db_val('SELECT id FROM sys_user WHERE username = (SELECT username FROM sys_user WHERE id = ?) AND id <> ? AND deleted_at IS NULL', [$id, $id]);
                if ($dup) {
                    json_fail('已有同登录名的账号，无法恢复');
                }
            }
            db_exec("UPDATE {$map[$type]['table']} SET deleted_at = NULL WHERE id = ?", [$id]);
            log_op('recycle', 'restore', $type . '#' . $id, $map[$type]['label']);
            json_ok(['restored' => $id]);

        case 'purge':
            need_post($method);
            $b = input();
            $type = (string)param($b, 'type', '', 'str');
            $id = param($b, 'id', 0, 'int');
            if (!isset($map[$type]) || $id <= 0) {
                json_fail('参数错误');
            }
            // 只允许彻底删除已软删的记录
            if (!db_one("SELECT id FROM {$map[$type]['table']} WHERE id = ? AND deleted_at IS NOT NULL", [$id])) {
                json_fail('该记录不在回收站', 404);
            }
            if ($type === 'building' && (int)db_val('SELECT COUNT(*) FROM room WHERE building_id = ?', [$id]) > 0) {
                json_fail('该楼栋下仍有房间记录，无法彻底删除');
            }
            db_exec("DELETE FROM {$map[$type]['table']} WHERE id = ?", [$id]);
            log_op('recycle', 'purge', $type . '#' . $id, '彻底删除');
            json_ok(['purged' => $id]);

        default:
            json_fail('未知操作', 404);
    }
}
