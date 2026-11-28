-- tenant.remark 原本 TEXT NOT NULL 且无默认值，导致不写该列时插入失败；改为可空
ALTER TABLE tenant MODIFY remark TEXT NULL;