<?php
/**
 * 上传接口
 *   POST /api/upload.php?r=image   图片：白名单 + 二次 MIME 校验 + 统一压缩（长边 1920 / JPEG 质量 85）
 *   POST /api/upload.php?r=file    附件：pdf/doc/xls/csv/zip 等，20MB 上限，随机名，目录禁执行
 *   请求头需带 X-CSRF-Token
 */
declare(strict_types=1);

require __DIR__ . '/inc/config.php';
require __DIR__ . '/inc/security.php';
require __DIR__ . '/inc/db.php';
require __DIR__ . '/inc/pii.php';
require __DIR__ . '/inc/mail.php';
require __DIR__ . '/inc/emailcode.php';
require __DIR__ . '/inc/auth.php';
require __DIR__ . '/inc/idphoto.php';

$user = require_auth();
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    json_fail('请求方法不允许', 405);
}
require_csrf();

$mode = (string)($_GET['r'] ?? 'image');
if (!in_array($mode, ['image', 'file', 'idphoto'], true)) {
    json_fail('上传类型不正确', 400);
}
if (empty($_FILES['file'])) {
    json_fail('未接收到文件');
}
$f = $_FILES['file'];
if ($f['error'] !== UPLOAD_ERR_OK) {
    $map = [1 => '文件超过服务器限制（upload_max_filesize）', 2 => '文件超过表单限制', 3 => '文件只上传了一部分', 4 => '没有选择文件'];
    json_fail('上传失败：' . ($map[$f['error']] ?? ('错误码 ' . $f['error'])));
}

$ext = strtolower(pathinfo((string)$f['name'], PATHINFO_EXTENSION));
$sub = date('Ym');

if ($mode === 'idphoto') {
    // 身份证正反面：压缩后 AES-256-GCM 加密落盘到 web 根之外，返回的只是占位标识，不给明文 URL
    if (!in_array($user['role'], ['admin', 'landlord'], true)) {
        json_fail('无权上传证件照片', 403, 2002);
    }
    $tid = (int)($_GET['tenant_id'] ?? 0);
    $side = (string)($_GET['side'] ?? 'front');
    if ($tid <= 0 || !in_array($side, ['front', 'back'], true)) {
        json_fail('参数错误');
    }
    $t = db_one('SELECT id, id_front_enc, id_back_enc FROM tenant WHERE id = ? AND deleted_at IS NULL', [$tid]);
    if (!$t) {
        json_fail('租客不存在', 404);
    }
    if ($f['size'] <= 0 || $f['size'] > (int)cfg('app.upload_max')) {
        json_fail('图片大小需在 8MB 以内');
    }
    $info = @getimagesize($f['tmp_name']);
    $allowMime = ['image/jpeg', 'image/png', 'image/webp'];
    if (!$info || !in_array($info['mime'], $allowMime, true)) {
        json_fail('图片类型校验失败（仅 jpg/png/webp）');
    }
    $tmp = tempnam(sys_get_temp_dir(), 'idp');
    $ok = compress_image($f['tmp_name'], $tmp, 1600, 85);
    if (!$ok) {
        copy($f['tmp_name'], $tmp);
    }
    try {
        $name = idphoto_store($tmp, $tid, $side);
    } catch (Throwable $e) {
        @unlink($tmp);
        json_fail('加密保存失败：' . $e->getMessage(), 500);
    }
    @unlink($tmp);
    $col = $side === 'front' ? 'id_front_enc' : 'id_back_enc';
    $old = (string)($t[$col] ?? '');
    db_exec("UPDATE tenant SET $col = ? WHERE id = ?", [$name, $tid]);
    if ($old !== '' && $old !== $name) {
        idphoto_remove($old);
    }
    log_op('tenant', 'id_photo_upload', (string)$tid,
        ($side === 'front' ? '身份证正面' : '身份证反面') . ' 加密保存，' . round((int)@filesize(idphoto_dir() . '/' . $name) / 1024) . ' KB');
    json_ok(['tenant_id' => $tid, 'side' => $side, 'exists' => true]);
}

if ($mode === 'image') {
    if ($f['size'] <= 0 || $f['size'] > (int)cfg('app.upload_max')) {
        json_fail('图片大小需在 8MB 以内');
    }
    if (!in_array($ext, (array)cfg('app.upload_types'), true)) {
        json_fail('仅支持 jpg/jpeg/png/webp');
    }
    $info = @getimagesize($f['tmp_name']);
    $allowMime = ['image/jpeg', 'image/png', 'image/webp'];
    if (!$info || !in_array($info['mime'], $allowMime, true)) {
        json_fail('图片类型校验失败');
    }
    $dir = rtrim((string)cfg('app.upload_dir'), '/') . '/' . $sub;
    if (!is_dir($dir) && !mkdir($dir, 0750, true) && !is_dir($dir)) {
        json_fail('上传目录不可写，请联系管理员', 500);
    }
    $name = date('YmdHis') . '_' . bin2hex(random_bytes(6)) . '.jpg';
    $target = $dir . '/' . $name;
    $srcSize = (int)$f['size'];
    $ok = compress_image($f['tmp_name'], $target, (int)cfg('app.image_max_side'), (int)cfg('app.image_quality'));
    $outSize = $ok ? (int)@filesize($target) : 0;
    // 压缩反而更大（已是高压缩 jpg/webp、或截图类 PNG）时保留原图，避免白白占空间
    if ($ok && $outSize > $srcSize) {
        @unlink($target);
        $ok = false;
    }
    if (!$ok) {
        // GD 不可用或压缩不划算：退回原图（仍然随机名 + 已校验 MIME）
        $name = date('YmdHis') . '_' . bin2hex(random_bytes(6)) . '.' . $ext;
        $target = $dir . '/' . $name;
        if (!move_uploaded_file($f['tmp_name'], $target)) {
            json_fail('文件保存失败', 500);
        }
    }
    @chmod($target, 0640);
    $outSize = (int)@filesize($target);
    log_op('upload', 'image', $name, sprintf('原图 %d KB → 压缩后 %d KB（质量 %d%%）', (int)round($srcSize / 1024), (int)round($outSize / 1024), (int)cfg('app.image_quality')));
    json_ok([
        'url'    => rtrim((string)cfg('app.upload_url'), '/') . '/' . $sub . '/' . $name,
        'size'   => $outSize,
        'before' => $srcSize,
        'saved'  => $srcSize > 0 ? (int)round(100 - $outSize / $srcSize * 100) : 0,
    ]);
}

// ---------------- 附件 ----------------
if ($f['size'] <= 0 || $f['size'] > (int)cfg('app.file_max')) {
    json_fail('附件大小需在 20MB 以内');
}
if (!in_array($ext, (array)cfg('app.file_types'), true)) {
    json_fail('附件类型不允许（支持 pdf/doc/docx/xls/xlsx/csv/zip/rar/图片）');
}
// 二次校验：不允许可执行脚本
$bad = ['php', 'phtml', 'sh', 'bash', 'py', 'pl', 'jsp', 'asp', 'aspx', 'exe', 'bat', 'cmd', 'js', 'html', 'htm'];
$realExt = $ext;
$finfo = new finfo(FILEINFO_MIME_TYPE);
$mime = (string)$finfo->file($f['tmp_name']);
if (str_contains($mime, 'php') || str_contains($mime, 'x-executable') || str_contains($mime, 'x-sharedlib')) {
    json_fail('附件内容不安全，已拒绝');
}
$dir = rtrim((string)cfg('app.upload_dir'), '/') . '/files/' . $sub;
if (!is_dir($dir) && !mkdir($dir, 0750, true) && !is_dir($dir)) {
    json_fail('上传目录不可写，请联系管理员', 500);
}
$orig = mb_substr(basename((string)$f['name']), 0, 80);
$name = date('YmdHis') . '_' . bin2hex(random_bytes(6)) . '.' . $realExt;
$target = $dir . '/' . $name;
if (!move_uploaded_file($f['tmp_name'], $target)) {
    json_fail('文件保存失败', 500);
}
@chmod($target, 0640);
log_op('upload', 'file', $name, '原文件名 ' . $orig . '，大小 ' . round($f['size'] / 1024) . ' KB');
json_ok([
    'url'  => rtrim((string)cfg('app.upload_url'), '/') . '/files/' . $sub . '/' . $name,
    'name' => $orig,
    'size' => (int)$f['size'],
]);

/** 图片压缩：长边超过上限等比缩小，统一转 JPEG（质量默认 85），透明背景铺白 */
function compress_image(string $src, string $dst, int $maxSide, int $quality): bool
{
    if (!function_exists('imagecreatefromjpeg')) {
        return false;
    }
    $info = @getimagesize($src);
    if (!$info) {
        return false;
    }
    switch ($info['mime']) {
        case 'image/jpeg': $im = @imagecreatefromjpeg($src); break;
        case 'image/png':  $im = @imagecreatefrompng($src); break;
        case 'image/webp': $im = @imagecreatefromwebp($src); break;
        default: return false;
    }
    if (!$im) {
        return false;
    }
    $w = imagesx($im);
    $h = imagesy($im);
    $scale = 1.0;
    if (max($w, $h) > $maxSide) {
        $scale = $maxSide / max($w, $h);
    }
    $nw = max(1, (int)round($w * $scale));
    $nh = max(1, (int)round($h * $scale));

    $out = imagecreatetruecolor($nw, $nh);
    $white = imagecolorallocate($out, 255, 255, 255);
    imagefill($out, 0, 0, $white);          // PNG 透明区域铺白，避免转 JPEG 变黑
    imagecopyresampled($out, $im, 0, 0, 0, 0, $nw, $nh, $w, $h);
    $ok = imagejpeg($out, $dst, max(1, min(100, $quality)));
    imagedestroy($out);
    imagedestroy($im);
    return (bool)$ok;
}
