-- =====================================================================
--  房东房屋租赁管理系统 · 数据库结构
--  目标环境：MySQL 5.7 / 8.0 、MariaDB 10.x，字符集 utf8mb4
--  说明：
--   1) 全部使用 InnoDB，便于事务与行锁；
--   2) 敏感字段（身份证号）加密后入库，字段扩容至 varchar(255)；
--   3) 登录日志、操作日志为等保 2.0 三级「安全审计」要求，保留 ≥ 6 个月；
--   4) 借款类金额统一 decimal(10,2)，避免浮点误差。
-- =====================================================================

SET NAMES utf8mb4;

-- ------------------------- 系统用户与权限 -------------------------
CREATE TABLE IF NOT EXISTS `sys_user` (
  `id`              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `username`        VARCHAR(32)  NOT NULL COMMENT '登录名',
  `password_hash`   VARCHAR(255) NOT NULL COMMENT 'bcrypt 哈希',
  `real_name`       VARCHAR(32)  NOT NULL DEFAULT '',
  `phone`           VARCHAR(160) NOT NULL DEFAULT '' COMMENT '手机号（AES 密文）',
  `email`           VARCHAR(255) NOT NULL DEFAULT '' COMMENT '绑定邮箱（AES 密文），用于验证码改密',
  `email_hash`      CHAR(64)     DEFAULT NULL COMMENT '邮箱 HMAC 盲索引，用于查重/精确查找（库中无明文）',
  `email_verified_at` DATETIME   DEFAULT NULL COMMENT '邮箱验证通过时间',
  `role`            ENUM('admin','landlord','tenant') NOT NULL DEFAULT 'landlord' COMMENT 'admin=超级管理员 landlord=房东 tenant=租客',
  `tenant_id`       INT UNSIGNED DEFAULT NULL COMMENT 'role=tenant 时绑定租客',
  `status`          TINYINT NOT NULL DEFAULT 1 COMMENT '1启用 0停用',
  `pwd_update_at`   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `login_fail_count` TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `lock_until`      DATETIME DEFAULT NULL COMMENT '锁定到期时间',
  `last_login_at`   DATETIME DEFAULT NULL,
  `last_login_ip`   VARCHAR(45) NOT NULL DEFAULT '',
  `deleted_at`      DATETIME DEFAULT NULL COMMENT '软删除时间（进回收站）',
  `created_at`      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_username` (`username`),
  KEY `idx_role` (`role`),
  KEY `idx_email_hash` (`email_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='系统用户（手机号/邮箱加密存储）';

CREATE TABLE IF NOT EXISTS `sys_session` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `token_hash`  CHAR(64) NOT NULL COMMENT 'SHA-256(令牌)，不存明文',
  `user_id`     INT UNSIGNED NOT NULL,
  `csrf_token`  CHAR(40) NOT NULL,
  `ip`          VARCHAR(45) NOT NULL DEFAULT '',
  `user_agent`  VARCHAR(255) NOT NULL DEFAULT '',
  `expires_at`  DATETIME NOT NULL,
  `created_at`  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `last_active` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_token` (`token_hash`),
  KEY `idx_user` (`user_id`),
  KEY `idx_expire` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='登录会话（支持强制下线/超时注销）';

CREATE TABLE IF NOT EXISTS `sys_login_log` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `username`   VARCHAR(32) NOT NULL DEFAULT '',
  `ip`         VARCHAR(45) NOT NULL DEFAULT '',
  `user_agent` VARCHAR(255) NOT NULL DEFAULT '',
  `result`     TINYINT NOT NULL DEFAULT 0 COMMENT '1成功 0失败',
  `message`    VARCHAR(200) NOT NULL DEFAULT '',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_time` (`created_at`),
  KEY `idx_user` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='登录审计日志';

CREATE TABLE IF NOT EXISTS `sys_op_log` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id`    INT UNSIGNED NOT NULL DEFAULT 0,
  `username`   VARCHAR(32) NOT NULL DEFAULT '',
  `module`     VARCHAR(32) NOT NULL DEFAULT '',
  `action`     VARCHAR(32) NOT NULL DEFAULT '',
  `target`     VARCHAR(64) NOT NULL DEFAULT '',
  `detail`     VARCHAR(500) NOT NULL DEFAULT '',
  `ip`         VARCHAR(45) NOT NULL DEFAULT '',
  `user_agent` VARCHAR(255) NOT NULL DEFAULT '',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_time` (`created_at`),
  KEY `idx_user` (`user_id`),
  KEY `idx_module` (`module`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='操作审计日志（重要操作留痕）';

CREATE TABLE IF NOT EXISTS `sys_config` (
  `k`      VARCHAR(64) NOT NULL,
  `v`      TEXT,
  `remark` VARCHAR(200) NOT NULL DEFAULT '',
  PRIMARY KEY (`k`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='系统参数';

-- ------------------------- 业务主体 -------------------------
CREATE TABLE IF NOT EXISTS `building` (
  `id`         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name`       VARCHAR(64) NOT NULL,
  `address`    VARCHAR(200) NOT NULL DEFAULT '',
  `remark`     VARCHAR(500) NOT NULL DEFAULT '',
  `status`     TINYINT NOT NULL DEFAULT 1 COMMENT '1正常 0停用',
  `deleted_at` DATETIME DEFAULT NULL COMMENT '软删除时间，非空=在回收站',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='楼栋/公寓';

CREATE TABLE IF NOT EXISTS `room` (
  `id`          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `building_id` INT UNSIGNED NOT NULL,
  `code`        VARCHAR(32) NOT NULL COMMENT '房号',
  `layout`      VARCHAR(40) NOT NULL DEFAULT '' COMMENT '户型 2室1厅',
  `area`        DECIMAL(8,2) NOT NULL DEFAULT 0 COMMENT '面积㎡',
  `rent`        DECIMAL(10,2) NOT NULL DEFAULT 0 COMMENT '月租金',
  `deposit`     DECIMAL(10,2) NOT NULL DEFAULT 0 COMMENT '押金',
  `status`      TINYINT NOT NULL DEFAULT 1 COMMENT '1空置 2已出租 3维修中',
  `water_price` DECIMAL(6,2) NOT NULL DEFAULT 4.50 COMMENT '水单价 元/吨',
  `elec_price`  DECIMAL(6,2) NOT NULL DEFAULT 1.20 COMMENT '电单价 元/度',
  `water_no`    VARCHAR(32) NOT NULL DEFAULT '' COMMENT '水表编号',
  `elec_no`     VARCHAR(32) NOT NULL DEFAULT '' COMMENT '电表编号',
  `remark`      VARCHAR(500) NOT NULL DEFAULT '',
  `photos`      TEXT COMMENT '房间照片 JSON：[{"url":"...","name":"..."}]',
  `files`       TEXT COMMENT '房间附件 JSON',
  `furniture`   TEXT NULL COMMENT '家具/设施清单 JSON：["床","空调"]',
  `deleted_at`  DATETIME DEFAULT NULL COMMENT '软删除时间',
  `created_at`  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_room` (`building_id`,`code`),
  KEY `idx_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='房间/房源';

CREATE TABLE IF NOT EXISTS `tenant` (
  `id`              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name`            VARCHAR(160) NOT NULL COMMENT '姓名（AES 密文）',
  `phone`           VARCHAR(160) NOT NULL DEFAULT '' COMMENT '手机号（AES 密文）',
  `id_card_enc`     VARCHAR(255) NOT NULL DEFAULT '' COMMENT '身份证号 AES 加密存储，仅脱敏展示',
  `id_front_enc`    VARCHAR(120) NOT NULL DEFAULT '' COMMENT '身份证正面照片文件名（AES-GCM 加密文件，存 web 根外）',
  `id_back_enc`     VARCHAR(120) NOT NULL DEFAULT '' COMMENT '身份证反面照片文件名（AES-GCM 加密文件，存 web 根外）',
  `gender`          TINYINT NOT NULL DEFAULT 0 COMMENT '0未知 1男 2女',
  `emergency_name`  VARCHAR(160) NOT NULL DEFAULT '' COMMENT '紧急联系人（AES 密文）',
  `emergency_phone` VARCHAR(160) NOT NULL DEFAULT '' COMMENT '紧急联系电话（AES 密文）',
  `remark`          TEXT NULL COMMENT '备注（AES 密文）',
  `status`          TINYINT NOT NULL DEFAULT 1 COMMENT '1在租 0退租',
  `deleted_at`      DATETIME DEFAULT NULL COMMENT '软删除时间',
  `created_at`      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='租客档案（个人信息 AES 加密存储）';

CREATE TABLE IF NOT EXISTS `contract` (
  `id`             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `contract_no`    VARCHAR(32) NOT NULL,
  `room_id`        INT UNSIGNED NOT NULL,
  `tenant_id`      INT UNSIGNED NOT NULL,
  `start_date`     DATE NOT NULL,
  `end_date`       DATE NOT NULL,
  `rent`           DECIMAL(10,2) NOT NULL DEFAULT 0,
  `deposit`        DECIMAL(10,2) NOT NULL DEFAULT 0,
  `pay_cycle`      TINYINT NOT NULL DEFAULT 1 COMMENT '1/3/6/12 个月一付',
  `sign_mode`      VARCHAR(10) NOT NULL DEFAULT 'template' COMMENT 'template选模板打印手写签字 / upload上传制式合同',
  `tpl_id`         INT NOT NULL DEFAULT 0 COMMENT '合同模板 contract_tpl.id，0=内置标准版',
  `status`         TINYINT NOT NULL DEFAULT 1 COMMENT '1生效 2已到期 3已终止 4待生效',
  `sign_date`      DATE DEFAULT NULL,
  `terminated_at`  DATE DEFAULT NULL,
  `terminate_reason` VARCHAR(200) NOT NULL DEFAULT '',
  `file_url`       VARCHAR(200) NOT NULL DEFAULT '' COMMENT '合同扫描件',
  `photos`         TEXT COMMENT '合同照片/扫描件 JSON',
  `files`          TEXT COMMENT '合同附件 JSON',
  `sign_photos`    TEXT COMMENT '签字件照片 JSON（打印签字后拍照回传）',
  `remark`         VARCHAR(500) NOT NULL DEFAULT '',
  `created_at`     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_contract_no` (`contract_no`),
  KEY `idx_room` (`room_id`),
  KEY `idx_tenant` (`tenant_id`),
  KEY `idx_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='租赁合同';

CREATE TABLE IF NOT EXISTS `contract_tpl` (
  `id`         INT NOT NULL AUTO_INCREMENT,
  `name`       VARCHAR(60) NOT NULL,
  `content`    MEDIUMTEXT NOT NULL,
  `is_default` TINYINT NOT NULL DEFAULT 0,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME DEFAULT NULL,
  `deleted_at` DATETIME DEFAULT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='合同模板库';

CREATE TABLE IF NOT EXISTS `bill` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `bill_no`     VARCHAR(40) NOT NULL,
  `contract_id` INT UNSIGNED DEFAULT NULL,
  `room_id`     INT UNSIGNED NOT NULL,
  `period`      VARCHAR(7) NOT NULL COMMENT '账期 YYYY-MM',
  `type`        TINYINT NOT NULL DEFAULT 1 COMMENT '1租金 2水费 3电费 4物业 5其他',
  `amount`      DECIMAL(10,2) NOT NULL DEFAULT 0,
  `paid_amount` DECIMAL(10,2) NOT NULL DEFAULT 0,
  `due_date`    DATE NOT NULL,
  `status`      TINYINT NOT NULL DEFAULT 0 COMMENT '0未收 1已收 2逾期 3已减免',
  `paid_at`     DATETIME DEFAULT NULL,
  `remark`      VARCHAR(500) NOT NULL DEFAULT '',
  `deleted_at`  DATETIME DEFAULT NULL COMMENT '软删除时间（进回收站）',
  `created_at`  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_bill_no` (`bill_no`),
  KEY `idx_room_period` (`room_id`,`period`),
  KEY `idx_status` (`status`),
  KEY `idx_pay` (`paid_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='账单（应收）';

CREATE TABLE IF NOT EXISTS `payment` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `bill_id`     BIGINT UNSIGNED NOT NULL,
  `amount`      DECIMAL(10,2) NOT NULL DEFAULT 0,
  `method`      TINYINT NOT NULL DEFAULT 1 COMMENT '1微信 2支付宝 3银行转账 4现金',
  `voucher`     VARCHAR(200) NOT NULL DEFAULT '' COMMENT '凭证图片',
  `operator`    VARCHAR(32) NOT NULL DEFAULT '',
  `paid_at`     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `remark`      VARCHAR(200) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  KEY `idx_bill` (`bill_id`),
  KEY `idx_time` (`paid_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='收款流水';

CREATE TABLE IF NOT EXISTS `meter` (
  `id`          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `room_id`     INT UNSIGNED NOT NULL,
  `period`      VARCHAR(7) NOT NULL,
  `water_start` DECIMAL(10,2) NOT NULL DEFAULT 0,
  `water_end`   DECIMAL(10,2) NOT NULL DEFAULT 0,
  `elec_start`  DECIMAL(10,2) NOT NULL DEFAULT 0,
  `elec_end`    DECIMAL(10,2) NOT NULL DEFAULT 0,
  `water_price` DECIMAL(6,2) NOT NULL DEFAULT 4.50,
  `elec_price`  DECIMAL(6,2) NOT NULL DEFAULT 1.20,
  `water_fee`   DECIMAL(10,2) NOT NULL DEFAULT 0,
  `elec_fee`    DECIMAL(10,2) NOT NULL DEFAULT 0,
  `read_at`     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `operator`    VARCHAR(32) NOT NULL DEFAULT '',
  `remark`      VARCHAR(200) NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_room_period` (`room_id`,`period`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='水电抄表';

CREATE TABLE IF NOT EXISTS `repair` (
  `id`          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `room_id`     INT UNSIGNED NOT NULL,
  `tenant_id`   INT UNSIGNED DEFAULT NULL,
  `type`        VARCHAR(20) NOT NULL DEFAULT '其他',
  `content`     VARCHAR(500) NOT NULL,
  `images`      VARCHAR(1000) NOT NULL DEFAULT '' COMMENT '图片 URL，JSON 数组',
  `status`      TINYINT NOT NULL DEFAULT 0 COMMENT '0待处理 1处理中 2已完成 3已关闭',
  `priority`    TINYINT NOT NULL DEFAULT 2 COMMENT '1低 2中 3高',
  `handler`     VARCHAR(32) NOT NULL DEFAULT '',
  `expect_at`   DATETIME DEFAULT NULL,
  `done_at`     DATETIME DEFAULT NULL,
  `feedback`    VARCHAR(500) NOT NULL DEFAULT '' COMMENT '处理结果/租客评价',
  `created_at`  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_room` (`room_id`),
  KEY `idx_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='报修工单';

CREATE TABLE IF NOT EXISTS `notice` (
  `id`         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `title`      VARCHAR(100) NOT NULL,
  `content`    TEXT,
  `status`     TINYINT NOT NULL DEFAULT 1 COMMENT '1已发布 0草稿',
  `publish_at` DATETIME DEFAULT NULL,
  `created_by` VARCHAR(32) NOT NULL DEFAULT '',
  `deleted_at` DATETIME DEFAULT NULL COMMENT '软删除时间（进回收站）',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='通知公告';

CREATE TABLE IF NOT EXISTS `sys_register_log` (
  `id`         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `ip`         VARCHAR(45) NOT NULL DEFAULT '',
  `phone_hash` CHAR(64) NOT NULL DEFAULT '' COMMENT '手机号 HMAC，用于溯源不存明文',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ip_time` (`ip`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='租客自助注册频控日志';

CREATE TABLE IF NOT EXISTS `sys_email_code` (
  `id`          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id`     INT UNSIGNED NOT NULL,
  `email`       VARCHAR(255) NOT NULL DEFAULT '' COMMENT '收件邮箱（AES 密文）',
  `purpose`     VARCHAR(20)  NOT NULL DEFAULT 'reset' COMMENT 'reset=改密 bind=绑定邮箱',
  `code_hash`   CHAR(64)     NOT NULL COMMENT 'HMAC-SHA256，不存明文',
  `tries`       TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `used`        TINYINT UNSIGNED NOT NULL DEFAULT 0,
  `ip`          VARCHAR(45)  NULL DEFAULT NULL,
  `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `expires_at`  DATETIME     NOT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_user_purpose` (`user_id`, `purpose`, `used`),
  KEY `idx_expire` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='邮箱验证码（等保：一次性、限次、留痕）';
-- =====================================================================
--  初始化数据：管理员账号 + 系统参数
--  管理员：admin / Admin@2026
--  说明：password_hash 为 bcrypt(cost=10)，首次登录后请立即修改口令。
-- =====================================================================
INSERT INTO `sys_user`
  (`username`, `password_hash`, `real_name`, `phone`, `email`, `role`, `status`, `pwd_update_at`)
VALUES
  ('admin', '$2y$10$c5VSFK2qzjTfYQmx4ZR6JeXFHeingsRnn9Nm3j5vz6CJSemHIa2Rq', '管理员', '', '', 'admin', 1, NOW())
ON DUPLICATE KEY UPDATE
  `password_hash` = VALUES(`password_hash`),
  `real_name`     = VALUES(`real_name`),
  `role`          = 'admin',
  `status`        = 1,
  `login_fail_count` = 0,
  `lock_until`    = NULL,
  `deleted_at`    = NULL;

INSERT INTO `sys_config` (`k`, `v`, `remark`) VALUES
  ('site_name', '房东租赁管理系统', '站点名称'),
  ('pay_tip', '支持微信、支付宝、银行转账，收款后由房东在后台确认', '租客端缴费说明'),
  ('bill_day', '5', '每月账单应收日'),
  ('repair_sla', '24', '报修响应时限（小时）')
ON DUPLICATE KEY UPDATE
  `v` = VALUES(`v`),
  `remark` = VALUES(`remark`);
