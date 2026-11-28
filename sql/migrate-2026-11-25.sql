-- =====================================================================
-- 增量升级脚本（2026-11-25）
--   1. sys_user 增加 email 字段（邮箱验证码改密/绑定用）
--   2. 新增 sys_email_code 表（验证码只存哈希，10 分钟有效，限次）
--   在已有库上执行： mysql rental < sql/migrate-2026-11-25.sql
-- =====================================================================
ALTER TABLE `sys_user`
    ADD COLUMN `email` VARCHAR(120) NULL DEFAULT NULL AFTER `phone`,
    ADD COLUMN `email_verified_at` DATETIME NULL DEFAULT NULL AFTER `pwd_update_at`;

CREATE TABLE IF NOT EXISTS `sys_email_code` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id`     INT UNSIGNED NOT NULL,
  `email`       VARCHAR(120) NOT NULL,
  `purpose`     VARCHAR(20)  NOT NULL DEFAULT 'reset',
  `code_hash`   CHAR(64)     NOT NULL,
  `tries`       TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `used`        TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `ip`          VARCHAR(45)  NULL DEFAULT NULL,
  `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `expires_at`  DATETIME     NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_user_purpose` (`user_id`, `purpose`, `used`),
  KEY `idx_expire` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
