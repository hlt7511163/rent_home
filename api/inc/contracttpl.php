<?php
/**
 * 合同模板：可后台编辑的 HTML 模板 + 占位符渲染
 *  - 模板存 sys_config.contract_template（纯 HTML，允许 CSS 内联样式）
 *  - 甲方信息存 sys_config.landlord_name / landlord_phone / landlord_addr
 *  - 渲染时对所有值做 HTML 转义，模板本身由管理员维护（仅 admin 可改）
 */
declare(strict_types=1);

function contract_tpl_get(string $key, string $def = ''): string
{
    try {
        $v = db_val('SELECT v FROM sys_config WHERE k = ?', [$key]);
    } catch (Throwable $e) {
        return $def;
    }
    return ($v === null || $v === '') ? $def : (string)$v;
}

function contract_tpl_default(): string
{
    return <<<'HTML'
<div class="doc">
  <h1>房屋租赁合同</h1>
  <p class="no">合同编号：{{contract_no}}</p>
  <table class="pt">
    <tr><td class="lb">出租方（甲方）</td><td>{{landlord_name}}</td><td class="lb">联系电话</td><td>{{landlord_phone}}</td></tr>
    <tr><td class="lb">承租方（乙方）</td><td>{{tenant}}</td><td class="lb">联系电话</td><td>{{tenant_phone}}</td></tr>
    <tr><td class="lb">乙方证件号</td><td>{{tenant_id}}</td><td class="lb">签订日期</td><td>{{sign_date}}</td></tr>
  </table>

  <p>根据《中华人民共和国民法典》及有关法律法规，甲乙双方在平等、自愿、协商一致的基础上，就房屋租赁事宜达成如下协议：</p>

  <h2>第一条　租赁房屋</h2>
  <p>甲方将位于 <b>{{address}}</b> 的 <b>{{building}} {{room}}</b> 室（{{layout}}）出租给乙方居住使用，乙方不得擅自改变房屋用途。</p>

  <h2>第二条　租赁期限</h2>
  <p>租赁期自 <b>{{start_date}}</b> 起至 <b>{{end_date}}</b> 止。租赁期满，乙方需续租的应提前 30 日提出，经甲方同意后另行签订合同。</p>

  <h2>第三条　租金及支付方式</h2>
  <p>月租金为人民币 <b>{{rent}}</b> 元（大写：{{rent_cn}}），按 {{pay_cycle}} 支付，乙方应于每期首月 {{bill_day}} 日前支付。押金人民币 <b>{{deposit}}</b> 元，租赁期满结清费用后无息退还。</p>

  <h2>第四条　房屋维护</h2>
  <p>甲方负责房屋主体结构及共用设施的维修；乙方负责日常使用中的清洁与保管，因乙方使用不当造成的损坏由乙方修复或赔偿。</p>

  <h2>第五条　水电及费用</h2>
  <p>租赁期间的水费、电费、燃气费、物业费等由乙方按实际用量及当地标准承担，逾期未缴由乙方自行承担责任。</p>

  <h2>第六条　转租与退租</h2>
  <p>乙方未经甲方书面同意不得转租、转借。乙方提前退租应提前 30 日书面通知甲方，押金不予退还用于补偿甲方空置损失，双方另有约定的从其约定。</p>

  <h2>第七条　违约责任</h2>
  <p>任何一方违反本合同约定，应向守约方支付相当于一个月租金的违约金；造成损失的，还应赔偿实际损失。</p>

  <h2>第八条　其他约定</h2>
  <p>{{remark}}</p>

  <p class="sign">
    <span>甲方（签字）：＿＿＿＿＿＿＿＿＿＿</span>
    <span>乙方（签字）：＿＿＿＿＿＿＿＿＿＿</span>
  </p>
  <p class="sign"><span>日期：＿＿＿＿年＿＿月＿＿日</span><span>日期：＿＿＿＿年＿＿月＿＿日</span></p>
  <p class="foot">本合同一式两份，甲乙双方各执一份，自双方签字之日起生效。请用黑色签字笔手写签名，打印件上的空白处留白，不要预先打印姓名。</p>
</div>
HTML;
}

/** 模板库列表（含默认内置模板，id=0） */
function contract_tpl_list(): array
{
    $rows = [];
    try {
        $rows = db_all('SELECT id, name, is_default, updated_at FROM contract_tpl WHERE deleted_at IS NULL ORDER BY is_default DESC, id ASC');
    } catch (Throwable $e) {
        $rows = [];
    }
    $out = [];
    $hasDefault = false;
    foreach ($rows as $r) {
        if ((int)$r['is_default'] === 1) {
            $hasDefault = true;
        }
        $out[] = [
            'id' => (int)$r['id'],
            'name' => (string)$r['name'],
            'is_default' => (int)$r['is_default'],
            'updated_at' => $r['updated_at'],
        ];
    }
    if (!$hasDefault) {
        array_unshift($out, ['id' => 0, 'name' => '内置标准版（系统默认）', 'is_default' => 1, 'updated_at' => null]);
    }
    return $out;
}

/** 取某个模板的正文；id=0 或不存在时回落到默认内置模板 */
function contract_tpl_content(int $id): string
{
    if ($id > 0) {
        try {
            $tpl = db_val('SELECT content FROM contract_tpl WHERE id = ? AND deleted_at IS NULL', [$id]);
            if ($tpl !== null && trim((string)$tpl) !== '') {
                return (string)$tpl;
            }
        } catch (Throwable $e) {
        }
    }
    return contract_tpl_default();
}

/** 按 id 取模板名称 */
function contract_tpl_name(int $id): string
{
    if ($id > 0) {
        try {
            $n = db_val('SELECT name FROM contract_tpl WHERE id = ? AND deleted_at IS NULL', [$id]);
            if ($n !== null && $n !== '') {
                return (string)$n;
            }
        } catch (Throwable $e) {
        }
    }
    return '内置标准版';
}

/** 保证模板库至少有一条默认记录（首次使用时自动播种内置模板） */
function contract_tpl_seed(): void
{
    try {
        $has = (int)db_val('SELECT COUNT(*) FROM contract_tpl WHERE is_default = 1 AND deleted_at IS NULL');
        if ($has === 0) {
            db_exec('INSERT INTO contract_tpl (name, content, is_default) VALUES (?,?,1)', ['内置标准版', contract_tpl_default()]);
        }
        // 老的自定义模板（sys_config.contract_template）迁移成一条模板
        $legacy = contract_tpl_get('contract_template');
        if ($legacy !== '') {
            $legacy = contract_tpl_sanitize($legacy);
            $exists = (int)db_val('SELECT COUNT(*) FROM contract_tpl WHERE content = ? AND deleted_at IS NULL', [$legacy]);
            if ($exists === 0) {
                db_exec('INSERT INTO contract_tpl (name, content, is_default) VALUES (?,?,0)', ['自定义版', $legacy]);
            }
        }
    } catch (Throwable $e) {
    }
}

function contract_tpl_style(): string
{
    return 'body{margin:0;background:#f2f4f6;font-family:"Microsoft YaHei",-apple-system,sans-serif;color:#222}'
        . '.wrap{max-width:820px;margin:24px auto;background:#fff;padding:56px 64px;box-shadow:0 2px 12px rgba(0,0,0,.08)}'
        . '.doc h1{text-align:center;font-size:26px;letter-spacing:5px;margin:0 0 8px;font-weight:600}'
        . '.doc .no{text-align:center;color:#888;font-size:13px;margin:0 0 26px}'
        . '.doc .pt{width:100%;border-collapse:collapse;font-size:14px;margin-bottom:22px}'
        . '.doc .pt td{border:1px solid #d6dbe0;padding:8px 10px}'
        . '.doc .pt .lb{background:#f7f9fa;width:110px;color:#555}'
        . '.doc h2{font-size:15px;margin:22px 0 8px;font-weight:600}'
        . '.doc p{font-size:14px;line-height:2;margin:8px 0;text-indent:2em}'
        . '.doc p.no,.doc p.sign,.doc p.foot{text-indent:0}'
        . '.doc .sign{display:flex;justify-content:space-between;margin-top:34px}'
        . '.doc .foot{margin-top:26px;color:#666;font-size:13px}'
        . '@media print{body{background:#fff}.wrap{box-shadow:none;margin:0;padding:0 24px}}';
}

/** 去掉模板里预先打印的签名/日期占位（签名必须手写留白） */
function contract_tpl_sanitize(string $tpl): string
{
    $tpl = str_replace(
        [
            '甲方（签字）：{{landlord_name}}',
            '乙方（签字）：{{tenant}}',
            '日期：{{today}}',
        ],
        [
            '甲方（签字）：＿＿＿＿＿＿＿＿＿＿',
            '乙方（签字）：＿＿＿＿＿＿＿＿＿＿',
            '日期：＿＿＿＿年＿＿月＿＿日',
        ],
        $tpl
    );
    // 兼容其他写法：签字行里出现姓名占位或 today 日期占位，一律换成手写横线
    $tpl = preg_replace('/(签\s*字[^<]{0,6})[：:]\s*\{\{(landlord_name|tenant)\}\}/u', '$1：＿＿＿＿＿＿＿＿＿＿', $tpl);
    $tpl = preg_replace('/(日\s*期[^<]{0,6})[：:]\s*\{\{today\}\}/u', '$1：＿＿＿＿年＿＿月＿＿日', $tpl);
    return $tpl;
}

/** 生成合同正文 HTML（未包 <html>，由调用方拼装） */
function contract_tpl_render(array $c, ?string $tpl = null): string
{
    $tpl = $tpl ?? contract_tpl_get('contract_template', contract_tpl_default());
    return strtr(contract_tpl_sanitize($tpl), contract_tpl_map($c));
}

/** 占位符 → 实际值（全部 HTML 转义） */
function contract_tpl_map(array $c, array $ll = []): array
{
    $name  = $ll['landlord_name']  ?? contract_tpl_get('landlord_name', '出租方');
    $phone = $ll['landlord_phone'] ?? contract_tpl_get('landlord_phone', '—');
    $addr  = $ll['landlord_addr']  ?? contract_tpl_get('landlord_addr', '');
    $rent = (float)($c['rent'] ?? 0);
    $h = static fn($v): string => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
    return [
        '{{contract_no}}'    => $h($c['contract_no'] ?? ''),
        '{{landlord_name}}'  => $h($name),
        '{{landlord_phone}}' => $h($phone),
        '{{landlord_addr}}'  => $h($addr),
        '{{tenant}}'         => $h($c['tenant_name'] ?? ''),
        '{{tenant_phone}}'   => $h($c['tenant_phone'] ?? ''),
        '{{tenant_id}}'      => $h($c['tenant_id_card'] ?? '—'),
        '{{building}}'       => $h($c['building_name'] ?? ''),
        '{{room}}'           => $h($c['room_code'] ?? ''),
        '{{layout}}'         => $h($c['layout'] ?? '—'),
        '{{address}}'        => $h($c['address'] ?? ''),
        '{{rent}}'           => money($rent),
        '{{rent_cn}}'        => rent_cn($rent),
        '{{deposit}}'        => money((float)($c['deposit'] ?? 0)),
        '{{pay_cycle}}'      => ((int)($c['pay_cycle'] ?? 1) . ' 个月'),
        '{{start_date}}'     => $h($c['start_date'] ?? ''),
        '{{end_date}}'       => $h($c['end_date'] ?? ''),
        '{{sign_date}}'      => $h($c['sign_date'] ?? ''),
        '{{today}}'          => date('Y年m月d日'),
        '{{bill_day}}'       => $h(contract_tpl_get('bill_day', '5')),
        '{{remark}}'         => nl2br($h($c['remark'] ?? '')),
    ];
}

/** 金额大写（合同用） */
function rent_cn(float $num): string
{
    $d = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖'];
    $unit = ['', '拾', '佰', '仟'];
    $big  = ['', '万', '亿', '万亿'];
    $int = (int)round($num);
    if ($int <= 0) {
        return '零元整';
    }
    $s = (string)$int;
    $groups = [];
    while ($s !== '') {
        $groups[] = substr($s, -4);
        $s = substr($s, 0, max(0, strlen($s) - 4));
    }
    $res = '';
    for ($g = count($groups) - 1; $g >= 0; $g--) {
        $grp = str_pad($groups[$g], 4, '0', STR_PAD_LEFT);
        $gs = '';
        $zero = false;
        for ($i = 0; $i < 4; $i++) {
            $n = (int)$grp[$i];
            if ($n === 0) {
                $zero = true;
                continue;
            }
            if ($zero && $gs !== '') {
                $gs .= '零';
            }
            $zero = false;
            $gs .= $d[$n] . $unit[3 - $i];
        }
        if ($gs !== '') {
            $res .= $gs . $big[$g];
        } elseif ($res !== '') {
            $res .= '零';
        }
    }
    $res = rtrim($res, '零');
    return ($res === '' ? '零' : $res) . '元整';
}
