<?php
/**
 * 通知公告：房东发布，租客 H5 查看
 */
function notice_handle(string $act, array $user, string $method): void
{
    switch ($act) {
        case 'list':
            [$page, $size, $offset] = page_params();
            $w = 'deleted_at IS NULL';
            if ($user['role'] === 'tenant') {
                // 租客只能看已发布
                $w = 'status = 1 AND deleted_at IS NULL';
            }
            $total = (int)db_val("SELECT COUNT(*) FROM notice WHERE $w");
            $rows = db_all(
                "SELECT id, title, content, status, publish_at, created_by, created_at
                 FROM notice WHERE $w ORDER BY id DESC LIMIT $size OFFSET $offset"
            );
            json_ok(paged($rows, $total, $page, $size));

        case 'save':
            need_post($method);
            if ($user['role'] !== 'admin' && $user['role'] !== 'landlord') {
                json_fail('无权操作', 403);
            }
            $b = input();
            $id = param($b, 'id', 0, 'int');
            $title = param($b, 'title', '', 'str');
            $content = param($b, 'content', '', 'str');
            if ($title === '') {
                json_fail('请填写公告标题');
            }
            $status = param($b, 'status', 1, 'int') ? 1 : 0;
            if ($id > 0) {
                db_exec('UPDATE notice SET title=?, content=?, status=?, publish_at=? WHERE id=?', [
                    mb_substr($title, 0, 100), $content, $status, $status ? date('Y-m-d H:i:s') : null, $id
                ]);
                log_op('notice', 'update', (string)$id, $title);
                json_ok(['id' => $id]);
            }
            db_exec('INSERT INTO notice (title, content, status, publish_at, created_by) VALUES (?,?,?,?,?)', [
                mb_substr($title, 0, 100), $content, $status, $status ? date('Y-m-d H:i:s') : null, $user['username']
            ]);
            $newId = (int)db()->lastInsertId();
            log_op('notice', 'create', (string)$newId, $title);
            json_ok(['id' => $newId]);

        case 'delete':
            need_post($method);
            if ($user['role'] !== 'admin' && $user['role'] !== 'landlord') {
                json_fail('无权操作', 403);
            }
            $id = param(input(), 'id', 0, 'int');
            db_exec('UPDATE notice SET deleted_at = NOW() WHERE id = ?', [$id]);
            log_op('notice', 'delete', (string)$id, '移入回收站');
            json_ok(['deleted' => $id]);

        default:
            json_fail('未知操作', 404);
    }
}
