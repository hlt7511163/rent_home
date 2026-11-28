-- 2026-11-26 迁移：个人数据落库加密（等保三级 存储保密性）
-- 执行：mysql -uroot rental < migrate-2026-11-26.sql
-- 说明：只改结构与字段宽度；把明文转成密文请执行 api/migrate-encrypt.php（CLI）

-- 1) 租客档案：加宽字段（密文比明文长）、备注改 TEXT、去掉无意义的密文索引
ALTER TABLE `tenant`
  MODIFY `name`            VARCHAR(160) NOT NULL COMMENT '姓名（AES 密文）',
  MODIFY `phone`           VARCHAR(160) NOT NULL DEFAULT '' COMMENT '手机号（AES 密文）',
  MODIFY `emergency_name`  VARCHAR(160) NOT NULL DEFAULT '' COMMENT '紧急联系人（AES 密文）',
  MODIFY `emergency_phone` VARCHAR(160) NOT NULL DEFAULT '' COMMENT '紧急联系电话（AES 密文）',
  MODIFY `remark`          TEXT NOT NULL COMMENT '备注（AES 密文）';

ALTER TABLE `tenant` DROP INDEX `idx_name`, DROP INDEX `idx_phone`;

-- 2) 系统用户：手机号加宽、邮箱加盲索引
ALTER TABLE `sys_user`
  MODIFY `phone` VARCHAR(160) NOT NULL DEFAULT '' COMMENT '手机号（AES 密文）',
  MODIFY `email` VARCHAR(255) NOT NULL DEFAULT '' COMMENT '绑定邮箱（AES 密文）',
  ADD COLUMN `email_hash` CHAR(64) DEFAULT NULL COMMENT '邮箱 HMAC 盲索引' AFTER `email`,
  ADD KEY `idx_email_hash` (`email_hash`);

-- 3) 验证码表：邮箱列改密文长度
ALTER TABLE `sys_email_code`
  MODIFY `email` VARCHAR(255) NOT NULL DEFAULT '' COMMENT '收件邮箱（AES 密文）';
