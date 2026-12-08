# Cyberpet 安装统计

当前客户端地址为 `https://wechat.chrison.cn/cyberpet-install.php`。静态网页可以继续部署到 Render。统计接口部署在原来的 PHP 主机，要求 PHP 8.1 或更高版本。

## 部署到原主机

1. 备份原有 PHP 和统计目录。如果备份后仍有上报，切换前可重新导出并合并最新记录。
2. 上传新版 `cyberpet-install.php` 和本地生成的私有 `cyberpet-stats-config.php`，放在原站点根目录同一位置。配置包含管理员密码和历史记录，仅上传到统计主机。若只安装空库，也可使用站点环境变量 `CYBERPET_STATS_TOKEN` 设置至少 24 字符的随机密码。
3. 确认 PHP 对统计目录具有写权限。默认在脚本旁的 `cyberpet-stats/` 下建立随机命名的独立子目录，旧数据留在原处。
4. 如主机使用 Nginx，请在站点的 `server` 区块加上以下规则，测试配置后重新加载。Apache 和 IIS 的保护文件由脚本写入。若主机允许，也可将 `CYBERPET_STATS_DIR` 设为站点根目录之外的绝对路径，父目录需存在且在 PHP 的 `open_basedir` 范围内。

   ```nginx
   location ^~ /cyberpet-stats/ { deny all; }
   location = /cyberpet-stats-config.php { deny all; }
   ```

5. 打开统计接口的 `?status=1`，确认返回版本 `text-unified-1` 和密钥模式 `external`。私有单文件部署包显示 `embedded`。然后打开 `?login=1`，输入本地生成的密钥。登录会初始化文本统计并导入历史记录。程序可继续使用用户名 `cyberpet` 的 HTTP Basic 认证，或使用 `Authorization: Bearer` 请求头。

## 查询和文件

浏览器登录后进入统计总览，点击「查看安装明细」可按北京时间浏览上报时间、版本号、系统、架构和来源。点击时间表头可切换排序，每页 50 条。原始记录未提供架构时显示「—」。

接口默认返回安装总数、平台、版本和数据来源。追加 `?detail=1&page=1` 查看每页 100 条明细，或追加 `?file=total.txt` 等以下文件名读取对应文本。所有查询均需要密码。

| 文件 | 内容 |
| --- | --- |
| `total.txt` | 总记录数 |
| `by-platform.txt` | 各平台记录数 |
| `by-version.txt` | 各版本记录数 |
| `recent-installs.txt` | 最近 1,000 条记录 |
| `installs.log` | 完整记录，以 Tab 分隔 |

所有记录时间均为北京时间，带有 `+08:00` 偏移。带安装编号的记录按编号去重。早期日志没有安装编号，迁移时逐行保留，因此合计为记录数。

## 重新合并历史备份

在源码根目录运行 `python3 scripts/import-install-stats.py --help` 查看参数。离线工具读取备份中的旧日志和 SQLite 记录，输出 TSV。运行中的统计服务只写文本与日志。服务器可以通过 `CYBERPET_STATS_SEED` 读取私有 TSV 文件，也可使用私有配置中的 `seed`。重复导入同一备份不会增加总数。

## 保留旧客户端上报

先把 `cyberpet-install.php` 上传到原站点根目录，确认 `?status=1` 返回 `text-unified-1`，再覆盖同目录的 `pet-install.php`。私有部署使用双文件包中的两个文件，以沿用已有密钥和备份数据。

旧客户端继续通过 `pet-install.php?k=…&v=…&p=…` 上报，成功仍返回 `ok 数字`。新版仍向 `cyberpet-install.php` 发送 JSON POST。两种上报都直接写入统一统计，明细里会将通过旧接口新增的记录标为「旧版客户端」。

`pet-install-log.txt`、`pet-install-count.txt` 和 `pet-install-stats.txt` 停止生成和更新。部署时保留 `cyberpet-stats/` 和原有的旧日志，服务可从站点根目录或 `pet-install/` 子目录补录历史记录。重复读取同一日志不会增加总数。旧客户端没有安装编号，每次有效请求仍按一次旧版上报计数。
