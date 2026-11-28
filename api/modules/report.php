<?php
/**
 * 报表：收入、出租率、欠费账龄
 */
function report_handle(string $act, array $user, string $method): void
{
    switch ($act) {
        case 'income':
            $months = (int)($_GET['months'] ?? 6);
            $months = max(1, min(24, $months));
            $rows = [];
            for ($i = $months - 1; $i >= 0; $i--) {
                $m = date('Y-m', strtotime(date('Y-m-01') . " -{$i} month"));
                $rows[] = [
                    'month'    => $m,
                    'rent'     => money(db_val("SELECT IFNULL(SUM(l.paid_amount),0) FROM bill l WHERE l.type = 1 AND l.period = ?", [$m])),
                    'utility'  => money(db_val("SELECT IFNULL(SUM(l.paid_amount),0) FROM bill l WHERE l.type IN (2,3) AND l.period = ?", [$m])),
                    'other'    => money(db_val("SELECT IFNULL(SUM(l.paid_amount),0) FROM bill l WHERE l.type IN (4,5) AND l.period = ?", [$m])),
                    'total'    => money(db_val("SELECT IFNULL(SUM(l.paid_amount),0) FROM bill l WHERE l.period = ?", [$m])),
                    'should'   => money(db_val("SELECT IFNULL(SUM(l.amount),0) FROM bill l WHERE l.period = ?", [$m])),
                ];
            }
            $byMethod = db_all(
                "SELECT method, IFNULL(SUM(amount),0) AS total, COUNT(*) AS cnt FROM payment
                 WHERE paid_at >= DATE_SUB(CURDATE(), INTERVAL ? MONTH) GROUP BY method",
                [$months]
            );
            json_ok(['list' => $rows, 'by_method' => $byMethod]);

        case 'occupancy':
            $rows = db_all(
                "SELECT b.id, b.name, b.address,
                        COUNT(r.id) AS total,
                        SUM(CASE WHEN r.status = 2 THEN 1 ELSE 0 END) AS rented,
                        SUM(CASE WHEN r.status = 3 THEN 1 ELSE 0 END) AS repairing,
                        IFNULL(SUM(CASE WHEN r.status = 2 THEN r.rent ELSE 0 END), 0) AS monthly_rent
                 FROM building b LEFT JOIN room r ON r.building_id = b.id
                 GROUP BY b.id, b.name, b.address ORDER BY b.id"
            );
            foreach ($rows as &$r) {
                $r['rate'] = (int)$r['total'] > 0 ? round((int)$r['rented'] / (int)$r['total'] * 100, 1) : 0;
            }
            unset($r);
            json_ok(['list' => $rows]);

        case 'arrears':
            $buckets = [
                ['label' => '未逾期', 'sql' => 'DATEDIFF(CURDATE(), due_date) <= 0'],
                ['label' => '逾期1-30天', 'sql' => 'DATEDIFF(CURDATE(), due_date) BETWEEN 1 AND 30'],
                ['label' => '逾期31-60天', 'sql' => 'DATEDIFF(CURDATE(), due_date) BETWEEN 31 AND 60'],
                ['label' => '逾期60天以上', 'sql' => 'DATEDIFF(CURDATE(), due_date) > 60'],
            ];
            $out = [];
            foreach ($buckets as $b) {
                $row = db_one("SELECT COUNT(*) AS cnt, IFNULL(SUM(amount - paid_amount),0) AS amount FROM bill WHERE status IN (0,2) AND {$b['sql']}");
                $out[] = ['label' => $b['label'], 'count' => (int)$row['cnt'], 'amount' => money($row['amount'])];
            }
            $top = db_all(
                "SELECT MAX(t.name) AS name, MAX(t.phone) AS phone, MAX(r.code) AS room_code, MAX(b.name) AS building_name,
                        SUM(l.amount - l.paid_amount) AS debt, COUNT(*) AS bill_count
                 FROM bill l JOIN room r ON r.id = l.room_id JOIN building b ON b.id = r.building_id
                 LEFT JOIN contract c ON c.id = l.contract_id LEFT JOIN tenant t ON t.id = c.tenant_id
                 WHERE l.status IN (0,2) GROUP BY t.id, r.id, b.id
                 HAVING debt > 0 ORDER BY debt DESC LIMIT 10"
            );
            pii_rows($top, ['name', 'phone']);
            json_ok(['buckets' => $out, 'top' => $top]);

        case 'exportBills':
            // 导出 CSV（对账用），流式输出避免内存溢出
            $period = trim((string)($_GET['period'] ?? cur_period()));
            if (!preg_match('/^\d{4}-\d{2}$/', $period)) {
                json_fail('账期格式错误');
            }
            log_op('report', 'export', $period, '导出账单 CSV');
            header('Content-Type: text/csv; charset=utf-8');
            header('Content-Disposition: attachment; filename="bills-' . $period . '.csv"');
            $out = fopen('php://output', 'w');
            fwrite($out, "\xEF\xBB\xBF");
            fputcsv($out, ['账单号', '楼栋', '房号', '租客', '账期', '类型', '金额', '已收', '应收日期', '状态']);
            $map = [1 => '租金', 2 => '水费', 3 => '电费', 4 => '物业费', 5 => '其他'];
            $stMap = [0 => '未收', 1 => '已收', 2 => '逾期', 3 => '已减免'];
            $rows = db_all(
                "SELECT l.*, r.code, b.name AS bname, t.name AS tname FROM bill l
                 JOIN room r ON r.id = l.room_id JOIN building b ON b.id = r.building_id
                 LEFT JOIN contract c ON c.id = l.contract_id LEFT JOIN tenant t ON t.id = c.tenant_id
                 WHERE l.period = ? ORDER BY b.name, r.code",
                [$period]
            );
            pii_rows($rows, ['tname']);
            foreach ($rows as $r) {
                fputcsv($out, [
                    $r['bill_no'], $r['bname'], $r['code'], $r['tname'] ?? '', $r['period'],
                    $map[(int)$r['type']] ?? '其他', $r['amount'], $r['paid_amount'], $r['due_date'],
                    $stMap[(int)$r['status']] ?? '',
                ]);
            }
            fclose($out);
            exit;

        default:
            json_fail('未知操作', 404);
    }
}
