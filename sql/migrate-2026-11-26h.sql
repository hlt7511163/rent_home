-- 第十一轮：身份证照片正反面（AES-256-GCM 加密文件，存 /var/lib/rental-secure）
ALTER TABLE `tenant` ADD COLUMN `id_front_enc` VARCHAR(120) NOT NULL DEFAULT '' COMMENT '身份证正面照片文件名（加密）' AFTER `id_card_enc`;
ALTER TABLE `tenant` ADD COLUMN `id_back_enc` VARCHAR(120) NOT NULL DEFAULT '' COMMENT '身份证反面照片文件名（加密）' AFTER `id_front_enc`;
-- PHP-FPM open_basedir 需追加 /var/lib/rental-secure（见部署记录第十一轮）
