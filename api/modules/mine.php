<?php
/**
 * 租客自助端（H5）：我的房屋、我的账单、在线报修、缴费凭证上传
 */
function mine_handle(string $act, array $user, string $method): void
{
    if ($user['role'] !== 'tenant') {
        // 房东在 H5 也走后台数据接口，这里只服务租客
        if ($act !== 'home') {
            json_fail('该功能仅租客可用', 403);
        }
    }
    $tenantId = (int)($user['tenant_id'] ?? 0);

    switch ($act) {
        case 'home':
            if ($tenantId <= 0) {
                json_ok(['bound' => false]);
            }
            $contracts = db_all(
                'SELECT c.*, r.code AS room_code, r.layout, r.area, b.name AS building_name, b.address
                 FROM contract c JOIN room r ON r.id = c.room_id JOIN building b ON b.id = r.building_id
                 WHERE c.tenant_id = ? AND c.status IN (1,4) ORDER BY c.status, c.id DESC',
                [$tenantId]
            );
            $c = $contracts ? $contracts[0] : null;
            $unpaid = db_one(
                'SELECT COUNT(*) AS cnt, IFNULL(SUM(amount - paid_amount),0) AS amount FROM bill l
                 JOIN contract c ON c.id = l.contract_id WHERE c.tenant_id = ? AND l.status IN (0,2)',
                [$tenantId]
            );
            $tenant = db_one('SELECT name, phone FROM tenant WHERE id = ?', [$tenantId]);
            if ($tenant) {
                pii_row($tenant, ['name', 'phone']);
            }
            json_ok([
                'bound' => true,
                'tenant' => $tenant,
                'contract' => $c,
                'contracts' => $contracts,
                'unpaid' => ['count' => (int)$unpaid['cnt'], 'amount' => money($unpaid['amount'])],
            ]);

        case 'bills':
            if ($tenantId <= 0) {
                json_ok(['list' => [], 'total' => 0, 'page' => 1, 'size' => 20, 'pages' => 0]);
            }
            [$page, $size, $offset] = page_params();
            // 一个租客可能租多套房，账单要覆盖其名下所有合同的房间
            $total = (int)db_val(
                'SELECT COUNT(*) FROM bill l JOIN contract c ON c.id = l.contract_id WHERE c.tenant_id = ?',
                [$tenantId]
            );
            $rows = db_all(
                "SELECT l.*, r.code AS room_code, b.name AS building_name,
                        (SELECT COUNT(*) FROM payment p WHERE p.bill_id = l.id AND p.remark = '租客申报待确认') AS declare_pending
                 FROM bill l JOIN contract c ON c.id = l.contract_id
                 JOIN room r ON r.id = l.room_id JOIN building b ON b.id = r.building_id
                 WHERE c.tenant_id = ? ORDER BY l.period DESC, l.id DESC LIMIT $size OFFSET $offset",
                [$tenantId]
            );
            json_ok(paged($rows, $total, $page, $size));

        case 'billDeclare':
            // 租客上传缴费凭证（不直接改账单，等房东后台确认）
            need_post($method);
            $b = input();
            $billId = param($b, 'bill_id', 0, 'int');
            $bill = db_one('SELECT * FROM bill WHERE id = ?', [$billId]);
            if (!$bill) {
                json_fail('账单不存在', 404);
            }
            if ((int)$bill['status'] === 1) {
                json_fail('该账单已结清');
            }
            if ((int)db_val("SELECT COUNT(*) FROM payment WHERE bill_id = ? AND remark = '租客申报待确认'", [$billId]) > 0) {
                json_fail('该账单已提交凭证，请等待房东审核');
            }
            $voucher = param($b, 'voucher', '', 'str');
            if ($voucher === '') {
                json_fail('请上传缴费凭证');
            }
            $amount = param($b, 'amount', (float)$bill['amount'] - (float)$bill['paid_amount'], 'float');
            if ($amount <= 0) {
                json_fail('金额不正确');
            }
            db_exec(
                'INSERT INTO payment (bill_id, amount, method, voucher, operator, remark) VALUES (?,?,?,?,?,?)',
                [$billId, money($amount), param($b, 'method', 1, 'int'), $voucher, '租客:' . $user['username'], '租客申报待确认']
            );
            log_op('mine', 'declare', $bill['bill_no'], '上传凭证 ' . money($amount));
            json_ok(['id' => (int)db()->lastInsertId()]);

        case 'myRepairs':
            if ($tenantId <= 0) {
                json_ok(['list' => [], 'total' => 0, 'page' => 1, 'size' => 20, 'pages' => 0]);
            }
            [$page, $size, $offset] = page_params();
            $total = (int)db_val('SELECT COUNT(*) FROM repair WHERE tenant_id = ?', [$tenantId]);
            $rows = db_all(
                "SELECT p.*, r.code AS room_code, b.name AS building_name
                 FROM repair p JOIN room r ON r.id = p.room_id JOIN building b ON b.id = r.building_id
                 WHERE p.tenant_id = ? ORDER BY p.id DESC LIMIT $size OFFSET $offset",
                [$tenantId]
            );
            foreach ($rows as &$r) {
                $r['images'] = $r['images'] === '' ? [] : (json_decode($r['images'], true) ?: []);
            }
            unset($r);
            json_ok(paged($rows, $total, $page, $size));

        default:
            json_fail('未知操作', 404);
    }
}
