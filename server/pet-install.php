<?php
declare(strict_types=1);

// 已发布的旧客户端继续使用同一个地址、口令和查询参数。
const KEY = 'cyberpet-install';

header('Content-Type: text/plain; charset=utf-8');
header('Cache-Control: no-store');

if (($_GET['k'] ?? '') !== KEY) {
    http_response_code(403);
    exit('forbidden');
}

function cleanParameter(string $key, string $pattern): string
{
    $value = $_GET[$key] ?? 'unknown';
    if (!is_string($value)) {
        return 'unknown';
    }
    $cleaned = preg_replace($pattern, '', $value);
    return $cleaned === null || $cleaned === '' ? 'unknown' : $cleaned;
}

$cyberpetLegacyReport = [
    'version' => cleanParameter('v', '/[^0-9A-Za-z.\-]/'),
    'platform' => cleanParameter('p', '/[^0-9A-Za-z\-_]/'),
];

require __DIR__ . '/cyberpet-install.php';
