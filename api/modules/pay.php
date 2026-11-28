<?php
/**
 * 收款渠道：微信 / 支付宝 收款码（房东上传，租客扫码支付）
 *   pay.channels  GET  返回已配置的收款码
 * 说明：本模块提供「收款码支付」链路；如需微信/支付宝官方商户接口（Native 下单/回调），
 * 需另行配置商户号、APIv3 密钥与证书，本模块预留 pay_wx_mchid 等键位。
 */
declare(strict_types=1);

function pay_handle(string $act, array $user, string $method): void
{
    switch ($act) {
        case 'channels':
            $wx  = (string)db_val("SELECT v FROM sys_config WHERE k = 'pay_wx_qr'");
            $ali = (string)db_val("SELECT v FROM sys_config WHERE k = 'pay_ali_qr'");
            $note = (string)db_val("SELECT v FROM sys_config WHERE k = 'pay_qr_note'");
            $wxOn  = (string)db_val("SELECT v FROM sys_config WHERE k = 'pay_wx_enabled'") === '1';
            $aliOn = (string)db_val("SELECT v FROM sys_config WHERE k = 'pay_ali_enabled'") === '1';
            json_ok([
                'wx'      => ['enabled' => $wx !== '' && $wxOn, 'qr' => $wx, 'name' => '微信支付'],
                'alipay'  => ['enabled' => $ali !== '' && $aliOn, 'qr' => $ali, 'name' => '支付宝'],
                'note'    => $note !== '' ? $note : '扫码后请保留支付截图，上传凭证由房东确认到账。',
                'official'=> [
                    'wx'     => (string)db_val("SELECT v FROM sys_config WHERE k = 'pay_wx_mchid'") !== '',
                    'alipay' => (string)db_val("SELECT v FROM sys_config WHERE k = 'pay_ali_appid'") !== '',
                ],
            ]);

        default:
            json_fail('未知操作', 404);
    }
}
