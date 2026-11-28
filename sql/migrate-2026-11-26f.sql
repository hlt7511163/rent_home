-- 2026-11-26f：房间家具/设施、房源卡片展示
ALTER TABLE `room` ADD COLUMN `furniture` TEXT NULL COMMENT '家具/设施清单 JSON：["床","衣柜","空调"]' AFTER `files`;
