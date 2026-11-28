<?php
/**
 * 身份证照片加密存储 / 解密输出
 *  - 文件以 AES-256-GCM 加密后存放在 web 根之外（默认 /var/lib/rental-secure）
 *  - 数据库只存文件名，不存明文路径；查看必须输入「证件查看密码」
 */
declare(strict_types=1);

function idphoto_dir(): string
{
    $dir = (string)(cfg('app.secure_dir') ?: (dirname(__DIR__, 2) . '/secure'));
    if (!is_dir($dir)) {
        @mkdir($dir, 0700, true);
    }
    return rtrim($dir, '/');
}

function idphoto_key(): string
{
    return hash('sha256', (string)cfg('app.data_key'), true);
}

/** 加密保存：$tmp 为已压缩的图片临时文件，返回落盘文件名 */
function idphoto_store(string $tmp, int $tenantId, string $side): string
{
    $raw = file_get_contents($tmp);
    if ($raw === false || $raw === '') {
        throw new RuntimeException('读取图片失败');
    }
    $iv = random_bytes(12);
    $tag = '';
    $ct = openssl_encrypt($raw, 'aes-256-gcm', idphoto_key(), OPENSSL_RAW_DATA, $iv, $tag);
    if ($ct === false) {
        throw new RuntimeException('加密失败');
    }
    $name = 't' . $tenantId . '_' . $side . '_' . date('YmdHis') . '_' . bin2hex(random_bytes(5)) . '.enc';
    $path = idphoto_dir() . '/' . $name;
    if (file_put_contents($path, $iv . $tag . $ct, LOCK_EX) === false) {
        throw new RuntimeException('保存加密文件失败');
    }
    @chmod($path, 0600);
    return $name;
}

/** 解密读取原始字节；失败返回 false */
function idphoto_read(string $name)
{
    if ($name === '' || !preg_match('/^[a-zA-Z0-9._-]{6,120}$/', $name)) {
        return false;
    }
    $path = idphoto_dir() . '/' . $name;
    if (!is_file($path)) {
        return false;
    }
    $data = file_get_contents($path);
    if ($data === false || strlen($data) < 29) {
        return false;
    }
    $iv = substr($data, 0, 12);
    $tag = substr($data, 12, 16);
    $ct = substr($data, 28);
    $raw = openssl_decrypt($ct, 'aes-256-gcm', idphoto_key(), OPENSSL_RAW_DATA, $iv, $tag);
    return $raw === false ? false : $raw;
}

function idphoto_remove(string $name): void
{
    if ($name !== '' && preg_match('/^[a-zA-Z0-9._-]{6,120}$/', $name)) {
        @unlink(idphoto_dir() . '/' . $name);
    }
}

/** 直接输出图片（调用方已校验密码） */
function idphoto_stream(string $name): void
{
    $raw = idphoto_read($name);
    if ($raw === false) {
        http_response_code(404);
        header('Content-Type: text/plain; charset=utf-8');
        echo '照片不存在或已损坏';
        exit;
    }
    header('Content-Type: image/jpeg');
    header('Content-Disposition: inline; filename="idcard.jpg"');
    header('Cache-Control: no-store, no-cache, must-revalidate, private');
    header('Pragma: no-cache');
    echo $raw;
    exit;
}

/** 证件查看密码（存 sys_config，哈希） */
function idphoto_pwd_hash(): string
{
    try {
        return (string)(db_val("SELECT v FROM sys_config WHERE k = 'id_view_pwd_hash'") ?? '');
    } catch (Throwable $e) {
        return '';
    }
}

function idphoto_pwd_check(string $pwd): bool
{
    $hash = idphoto_pwd_hash();
    if ($hash === '' || $pwd === '') {
        return false;
    }
    return password_verify($pwd, $hash);
}
