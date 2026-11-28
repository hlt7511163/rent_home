<?php
/**
 * 个人敏感信息加解密层（等保 2.0 三级：重要数据存储保密性）
 *  - 姓名、手机号、紧急联系人、备注、身份证号、邮箱 一律 AES-256-CBC 加密落库
 *  - 邮箱另存 HMAC 盲索引 email_hash，用于查重/精确查找（库里不出现明文，也无法反查）
 *  - 搜索类需求在应用层解密后比对（本系统数据量小，单表万级以内可接受）
 */
declare(strict_types=1);

function pii_enc($v): string
{
    $s = is_scalar($v) ? trim((string)$v) : '';
    return $s === '' ? '' : enc_field($s);
}

function pii_dec($v): string
{
    $s = is_scalar($v) ? (string)$v : '';
    return $s === '' ? '' : dec_field($s);
}

/** 单行解密指定字段（就地修改） */
function pii_row(array &$r, array $fields): void
{
    if (!is_array($r)) {
        return;
    }
    foreach ($fields as $f) {
        if (isset($r[$f]) && $r[$f] !== '' && $r[$f] !== null) {
            $r[$f] = pii_dec($r[$f]);
        }
    }
}

/** 多行解密指定字段（就地修改） */
function pii_rows(array &$rows, array $fields): void
{
    foreach ($rows as $i => $_) {
        pii_row($rows[$i], $fields);
    }
}

/** 按关键字（姓名 / 手机号）扫描租客，返回命中 id（因为库里是密文，只能应用层比对） */
function pii_tenant_ids(string $kw): array
{
    $kw = trim($kw);
    if ($kw === '') {
        return [];
    }
    $rows = db_all('SELECT id, name, phone FROM tenant');
    $ids = [];
    foreach ($rows as $r) {
        $n = pii_dec($r['name']);
        $p = pii_dec($r['phone']);
        if (($n !== '' && mb_stripos($n, $kw) !== false) || ($p !== '' && strpos($p, $kw) !== false)) {
            $ids[] = (int)$r['id'];
        }
    }
    return $ids;
}

/** 把 id 列表拼成安全 SQL（全部强转 int，杜绝注入） */
function pii_id_in(array $ids): string
{
    $clean = array_values(array_unique(array_map('intval', $ids)));
    return $clean ? implode(',', $clean) : '';
}

/** 邮箱规范化 + 盲索引 */
function pii_email_norm(string $e): string
{
    return strtolower(trim($e));
}

function pii_email_hash(string $e): string
{
    return hash_hmac('sha256', pii_email_norm($e), (string)cfg('app.data_key'));
}

/** 取用户邮箱明文（库里是密文） */
function pii_user_email(array $u): string
{
    return pii_dec((string)($u['email'] ?? ''));
}
