# Cyberpet 安装统计部署

1. 确认站点启用了 PHP 8 和 `pdo_sqlite`。
2. 为 PHP 设置 `CYBERPET_STATS_TOKEN`，使用至少 24 个字符的随机字符串作为查看密码。可以用 `openssl rand -hex 24` 生成。共享主机无法设置环境变量时，可在 PHP 文件顶部填入对应值。
3. 上传 `cyberpet-install.php` 到站点根目录，访问地址为 `https://wechat.chrison.cn/cyberpet-install.php`。确保 PHP 对脚本所在目录有创建文件夹的权限。
4. 先部署统计接口，再分发客户端。客户端首次启动会自动发起一次上报，失败后也不会重试。
5. 用浏览器打开接口，输入用户名 `cyberpet` 和第 2 步的查看密码。默认返回总数和各平台数量，追加 `?detail=1&page=1` 可查看每页 100 条明细。

## SQLite 与文本文件

默认建库只依赖脚本所在目录的写权限。使用 `open_basedir` 时，把脚本所在目录保留在允许路径中即可，旧库位于允许范围外时可在服务器文件管理器中备份并迁移。使用默认目录时请留空 `CYBERPET_STATS_DB`。

默认在 PHP 脚本旁自动创建 `cyberpet-stats/`，实际数据放在其中的 `data-<随机字符串>/`。数据库与文本文件可以从服务器文件管理器查看。

| 文件 | 内容 |
| --- | --- |
| `installations.sqlite3` | 统计数据库 |
| `total.txt` | 去重后的安装总数 |
| `by-platform.txt` | 各平台安装数 |
| `recent-installs.txt` | 最近 1,000 条安装记录，字段以 Tab 分隔 |

默认目录会写入 Apache 和 IIS 的访问限制。Nginx 站点请在对应的 `server` 配置中拒绝访问统计目录，例如：

```nginx
location ^~ /cyberpet-stats/ { deny all; }
```

也可设置 `CYBERPET_STATS_DB` 指向站点根目录之外的 SQLite 绝对路径。若此前已使用该变量，保留原值即可沿用数据库，文本文件会写入其所在目录下的 `cyberpet-stats/`。旧版默认写在站点根目录上一级的数据库会在新版首次运行时合并。

每条记录保存随机安装编号、平台、版本和首次上报时间。同一编号只计一次。重新安装或清空应用数据后可能生成新编号。服务器访问日志按站点自身配置管理。
