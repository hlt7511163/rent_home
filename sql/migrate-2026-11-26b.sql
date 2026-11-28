-- 2026-11-26 (b) 房间/合同 支持图片与附件；租客注册相关无需改表
ALTER TABLE `room`
  ADD COLUMN `photos` TEXT COMMENT '房间照片 JSON' AFTER `remark`,
  ADD COLUMN `files`  TEXT COMMENT '房间附件 JSON' AFTER `photos`;

ALTER TABLE `contract`
  ADD COLUMN `photos` TEXT COMMENT '合同照片/扫描件 JSON' AFTER `file_url`,
  ADD COLUMN `files`  TEXT COMMENT '合同附件 JSON' AFTER `photos`;
