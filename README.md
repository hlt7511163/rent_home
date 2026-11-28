# 房东房屋租赁管理系统

手机 H5 + PC 后台 + PHP 接口 + MySQL，部署在 2 核 2G Linux（阿里云）即可跑。按等保 2.0 三级的技术要求做了系统侧加固。

## 功能一览

**房东 / 员工（手机端 + 后台）**

- 房源：楼栋、房间、户型面积、租金押金、水电单价、表号；房间状态（空置/已租/维修）
- 租客：档案（身份证加密存储、列表脱敏）、紧急联系人、在租状态
- 合同：签订、续租、终止、30 天内到期提醒；房间状态自动联动
- 账单：一键生成本期租金账单、分次收款、减免、撤销、收款流水、CSV 导出
- 抄表：上月读数自动带入起数，填止数即算费，可同步生成水/电账单
- 报修：创建工单、派单、状态流转、现场照片
- 公告：发布后租客端即时可见
- 报表：逐月应收/实收、收款方式、各楼栋出租率、欠费账龄与 TOP10
- 系统：账号角色、操作日志、登录日志、在线会话（可强制下线）、业务参数
- 交互：**所有下拉选择项都可输入关键词搜索**（房源/租客/合同/收款方式/状态筛选等），不用再翻长列表
- 口令：**邮箱验证码改密**（登录页找回口令、已登录改密都走验证码），邮箱绑定需二次验证

**租客（手机端）**

- 我的房屋与合同、待缴账单
- 上传缴费凭证 → 房东后台确认销账
- 在线报修（可拍照）、查看处理进度
- 查看公告

## 技术栈

| 层 | 选型 | 说明 |
|---|---|---|
| 前端 | 单文件 HTML + 原生 JS | 不依赖构建工具与外部 CDN，内网也能跑 |
| 接口 | PHP 8.4（原生，无框架） | **必须 8.4.28 及以上**：2026-10/11 两批 PHP 高危漏洞（CVE-2026-109618/109619、CVE-2026-129289 等）的受影响区间覆盖 8.2.x<8.2.35、8.3.x<8.3.36、8.4.x<8.4.27；8.1 及更早已停止维护 |
| 数据库 | MySQL 5.7/8.0 或 MariaDB 10.x | InnoDB + utf8mb4 |
| Web | Nginx + PHP-FPM | ondemand 模式，8 个子进程，适配 2G 内存 |

## 目录

```
home_h5/
├── index.html              手机端（房东/租客按角色切换）
├── admin.html              PC 后台
├── api/
│   ├── index.php           接口入口（路由 + 鉴权 + CSRF）
│   ├── upload.php          图片上传（白名单 + 真实 MIME 校验）
│   ├── install.php         建表 + 初始化（CLI）
│   ├── inc/                config / db / security / auth
│   └── modules/            业务模块
├── sql/schema.sql          表结构（17 张表）
├── deploy/bootstrap.sh     一键部署 + 加固（按数据库选对应发布包）
├── tools/db-check.php      部署后数据库自检
└── docs/                   合规说明 / 部署手册 / 接口文档
```

## 本地快速跑起来

```bash
# 1. 建库建号
mysql -e "CREATE DATABASE rental DEFAULT CHARSET utf8mb4;"
mysql -e "CREATE USER 'rental'@'localhost' IDENTIFIED BY '你的口令'; GRANT ALL ON rental.* TO 'rental'@'localhost';"

# 2. 建表 + 演示数据
cd api
DB_USER=rental DB_PASS='你的口令' php install.php

# 3. 起服务（生产用 Nginx，本地联调用内置服务器）
php -S 0.0.0.0:8080 -t ..
```

访问 `http://127.0.0.1:8080/admin.html` 或 `http://127.0.0.1:8080/index.html`。

## 默认账号（演示数据）

| 账号 | 口令 | 角色 |
|---|---|---|
| admin | Admin@2026 | 超级管理员 |
| fangdong | Fd@123456 | 房东/员工 |
| zuke01 | Zk@123456 | 租客（绑定演示租客"张伟"） |

**上线前务必删除演示数据或修改全部口令。**

## 数据库文件（含管理员账号）

`sql/rent_home.sql` 是完整建库脚本，已包含 17 张表、系统参数和管理员账号：

| 账号 | 口令 | 角色 |
|---|---|---|
| admin | Admin@2026 | 超级管理员 |

导入方式（在项目根目录执行）：

```bash
mysql -uroot -p -e "CREATE DATABASE IF NOT EXISTS rent_home DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
mysql -uroot -p rent_home < sql/rent_home.sql
```

导入后不需要再跑 `api/install.php`；直接配置 `/etc/rental.env` 的 `DB_NAME/DB_USER/DB_PASS` 即可。首次登录后请立即修改 `admin` 口令。

## 生产部署

按数据库环境选一套包，业务代码相同，只部署脚本不同：

| 包 | 适用环境 | 一键脚本 |
|---|---|---|
| `rental-mysql57-v19` | MySQL 5.7.x | `deploy/bootstrap.sh`（5.7 版：不装数据库，要求先装好 5.7） |
| `rental-mariadb-v19` | MariaDB 10.x / MySQL 8.0 | `deploy/bootstrap.sh`（会安装并启用 MariaDB） |

```bash
cd rental-mysql57-v19
sudo APP_PORT=8088 ADMIN_PASS='强口令' bash deploy/bootstrap.sh

cd rental-mariadb-v19
sudo APP_PORT=8088 ADMIN_PASS='强口令' bash deploy/bootstrap.sh
```

装完自检：`php tools/db-check.php`（会显示数据库版本、排序规则、17 张表是否齐全、`ONLY_FULL_GROUP_BY` 状态）。

MySQL 5.7 安装、从 MariaDB 迁数据、回滚步骤见 `docs/MySQL5.7部署与迁移.md`；通用部署细节见 `docs/部署手册.md`。

脚本会建独立 PHP-FPM pool（`/etc/php/8.4/fpm/pool.d/rental84.conf`，socket 独立），不改动系统默认 www pool，也不动同一台机器上的其他站点；建表时临时授予 DDL，装完立即收回，运行时账号只有 SELECT/INSERT/UPDATE/DELETE。

## 宝塔面板补充（非 Ubuntu 一键脚本）

宝塔站点通常会给单个站点设置 `open_basedir`，默认不包含 `/etc`，会导致 `config.php` 读不到 `/etc/rental.env`，接口 JSON 前面出现 `Warning`。把 `deploy/bt/user.ini.example` 复制到站点根目录并改名为 `.user.ini`，按实际路径调整后重启 PHP 8.4：

```ini
open_basedir=/www/wwwroot/rent_home/:/tmp/:/etc/
```

新版 `config.php` 已不再调用 `putenv()`，即使 PHP 禁用了 `putenv` 也能正常读取环境文件。

## 安全要点（已实现）

- 口令 bcrypt 存储；复杂度校验（8–20 位，至少三类字符）；90 天强提示更换
- 连续 5 次错误锁定 15 分钟；同 IP 失败过多直接拒绝
- 会话令牌只存哈希，30 分钟无操作失效，支持强制下线
- 全部写操作校验 CSRF；角色 + 模块级越权拦截，租客查询强制带 tenant_id
- SQL 全部预处理；上传白名单 + MIME 二次校验 + 目录禁执行
- 登录日志、操作日志全量留痕（≥6 个月），不提供删除入口
- 邮箱验证码：6 位、10 分钟有效、一次性、最多试 5 次，库里只存 HMAC 摘要；同账号 60 秒/每小时 5 次、同 IP 每小时 10 次频控；发码与重置全部写审计
- PHP 8.4.28：官方 2026-11-19 安全版；并关闭 session.upload_progress、allow_url_include，开启 zend.exception_ignore_args、session.use_strict_mode
- 身份证 AES 加密入库、接口脱敏；手机号脱敏
- Nginx 安全响应头、限速、隐藏文件与源码目录拒绝访问；PHP 禁用危险函数、open_basedir

## 邮箱验证码配置

改密/找回口令依赖外发邮件，在 `/etc/rental.env` 补 4 个变量后重启 PHP-FPM 即可，不用改代码：

```bash
SMTP_HOST=smtp.qq.com
SMTP_PORT=465
SMTP_SECURE=ssl          # 465 用 ssl；587 用 tls；25 用 none
SMTP_USER=xxx@qq.com     # 发件账号
SMTP_PASS=xxxxxx         # QQ/163 等填「授权码」，不是登录密码
SMTP_FROM=xxx@qq.com     # 发件地址，一般同上
```

```bash
systemctl restart php8.4-fpm
```

未配置时，发码接口会明确返回「未配置邮件服务器」，不会静默失败。各账号的收件邮箱在后台「系统管理 → 账号」维护，用户自己也可在「我的」里绑定/换绑（绑定也要验证码）。

## 需要你补的部分（软件之外）

1. 等保三级定级备案与测评（第三方机构），物理环境用阿里云的合规证明
2. 受信任的 HTTPS 证书（自签仅联调用）
3. 管理制度、人员安全、运维记录三类文档
4. 日志集中留存（SLS/rsyslog）与季度漏扫、恢复演练
