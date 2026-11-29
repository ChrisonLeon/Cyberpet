<?php
// Cyberpet 安装计数：客户端首次安装时请求一次（仅带版本号与平台，无任何个人信息）。
// 部署：放到 https://wechat.chrison.cn/ 站点目录，需 PHP 且对该目录有写权限（txt 自动生成）。
// 查看：浏览器打开 https://wechat.chrison.cn/pet-install-stats.txt
//       明细日志：pet-install-log.txt（时间/版本/平台），总次数：pet-install-count.txt
// 说明：k 参数是防爬虫/误触的共享口令（客户端内置，仅过滤噪音，不是安全机制）。

const KEY = 'cyberpet-install';

if (($_GET['k'] ?? '') !== KEY) {
  http_response_code(403);
  exit('forbidden');
}

$dir = __DIR__;
$countFile = $dir . '/pet-install-count.txt';
$logFile   = $dir . '/pet-install-log.txt';
$statsFile = $dir . '/pet-install-stats.txt';

// 只放行版本号/平台的安全字符，其余一律丢弃
$version  = preg_replace('/[^0-9A-Za-z.\-]/', '', $_GET['v'] ?? 'unknown');
$platform = preg_replace('/[^0-9A-Za-z\-_]/', '', $_GET['p'] ?? 'unknown');
if ($version === '')  $version = 'unknown';
if ($platform === '') $platform = 'unknown';
$date = date('Y-m-d H:i:s');

// 并发安全：独占锁完成读-加-写
$count = 0;
if (is_file($countFile)) {
  $count = (int) file_get_contents($countFile);
}
$count++;
file_put_contents($countFile, (string) $count, LOCK_EX);
file_put_contents($logFile, "{$date}\tv{$version}\t{$platform}\n", FILE_APPEND | LOCK_EX);

// 聚合统计写入 txt（浏览器可直接打开查看）
$lines = is_file($logFile) ? file($logFile, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) : [];
$byVersion = [];
$byPlatform = [];
foreach ($lines as $l) {
  $parts = explode("\t", $l);
  $v = $parts[1] ?? '?';
  $pl = $parts[2] ?? '?';
  $byVersion[$v] = ($byVersion[$v] ?? 0) + 1;
  $byPlatform[$pl] = ($byPlatform[$pl] ?? 0) + 1;
}
arsort($byVersion);
arsort($byPlatform);
$stats = "Cyberpet 安装计数\n总数: {$count}\n最近一次: {$date}\n\n按版本:\n";
foreach ($byVersion as $v => $n) {
  $stats .= "  v{$v}: {$n}\n";
}
$stats .= "\n按平台:\n";
foreach ($byPlatform as $pl => $n) {
  $stats .= "  {$pl}: {$n}\n";
}
file_put_contents($statsFile, $stats, LOCK_EX);

header('Content-Type: text/plain; charset=utf-8');
echo "ok {$count}";
