-- 第九轮：合同模板库 + 签约方式（选模板打印手写签字 / 上传制式合同）
CREATE TABLE IF NOT EXISTS `contract_tpl` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `name` VARCHAR(60) NOT NULL,
  `content` MEDIUMTEXT NOT NULL,
  `is_default` TINYINT NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME NULL,
  `deleted_at` DATETIME NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='合同模板库';
ALTER TABLE `contract` ADD COLUMN `sign_mode` VARCHAR(10) NOT NULL DEFAULT 'template' COMMENT 'template选模板打印手写签字 / upload上传制式合同' AFTER `pay_cycle`;
ALTER TABLE `contract` ADD COLUMN `tpl_id` INT NOT NULL DEFAULT 0 COMMENT '合同模板 contract_tpl.id，0=内置标准版' AFTER `sign_mode`;
