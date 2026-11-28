-- 回收站：软删除标记（各表加 deleted_at，NULL=正常）
ALTER TABLE building ADD COLUMN deleted_at DATETIME NULL, ADD KEY idx_del_deleted_at (deleted_at);
ALTER TABLE room ADD COLUMN deleted_at DATETIME NULL, ADD KEY idx_del_deleted_at (deleted_at);
ALTER TABLE tenant ADD COLUMN deleted_at DATETIME NULL, ADD KEY idx_del_deleted_at (deleted_at);
ALTER TABLE bill ADD COLUMN deleted_at DATETIME NULL, ADD KEY idx_del_deleted_at (deleted_at);
ALTER TABLE notice ADD COLUMN deleted_at DATETIME NULL, ADD KEY idx_del_deleted_at (deleted_at);
ALTER TABLE sys_user ADD COLUMN deleted_at DATETIME NULL, ADD KEY idx_del_deleted_at (deleted_at);

-- 合同签字件（打印签字后拍照回传）
ALTER TABLE contract ADD COLUMN sign_photos TEXT NULL;