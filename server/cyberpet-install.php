<?php
declare(strict_types=1);

date_default_timezone_set('Asia/Shanghai');
ini_set('display_errors', '0');
umask(0077);

const UUID_PATTERN = '/\A[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\z/';
const VERSION_PATTERN = '/\A[0-9]+\.[0-9]+\.[0-9]+(?:[-+][a-zA-Z0-9.-]+)?\z/';
const PLATFORMS = ['windows', 'macos', 'linux', 'android'];
const FIELDS = ['registered_at', 'platform', 'version', 'installation_id', 'source', 'platform_detail'];
const STATS_REVISION = 'text-unified-1';
const DOWNLOADS = ['total.txt', 'by-platform.txt', 'by-version.txt', 'recent-installs.txt', 'installs.log'];

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');
header('X-Cyberpet-Stats-Deployment: ' . STATS_REVISION);

function respond(int $status, ?array $body = null): never
{
    http_response_code($status);
    if ($body !== null) {
        echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
    exit;
}

function validPassword(string $tokenHash, string $password): bool
{
    return $tokenHash !== '' && strlen($password) <= 1024
        && hash_equals($tokenHash, hash('sha256', $password));
}

function sessionSignature(string $tokenHash, string $expires): string
{
    return hash_hmac('sha256', 'cyberpet-stats-session:' . $expires, $tokenHash);
}

function hasSession(string $tokenHash): bool
{
    $cookie = $_COOKIE['__Host-cyberpet-stats'] ?? '';
    if ($tokenHash === '' || !is_string($cookie)
        || !preg_match('/\A([0-9]{1,10})\.([a-f0-9]{64})\z/', $cookie, $parts)) {
        return false;
    }
    return (int) $parts[1] > time() && hash_equals(sessionSignature($tokenHash, $parts[1]), $parts[2]);
}

function showLogin(int $status = 200, string $error = ''): never
{
    header('Content-Type: text/html; charset=utf-8');
    header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
    http_response_code($status);
    $message = $error === '' ? '' : '<p role="alert">' . htmlspecialchars($error, ENT_QUOTES, 'UTF-8') . '</p>';
    $returnView = ($_GET['next'] ?? '') === 'details' ? '&amp;next=details' : '';
    echo <<<HTML
<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cyberpet 安装统计</title>
<style>
  body{font:1rem system-ui,sans-serif;margin:3rem auto;padding:0 1rem;max-width:30rem}
  input,button{font:inherit;padding:.6rem;margin:.4rem 0}
  input{display:block;width:100%;box-sizing:border-box}
</style>
<h1>Cyberpet 安装统计</h1>
$message
<form action="?login=1$returnView" method="post">
  <label for="stats-key">统计密钥</label>
  <input id="stats-key" name="token" type="password" maxlength="1024" autocomplete="current-password" required autofocus>
  <button type="submit">登录</button>
</form>
</html>
HTML;
    exit;
}

function handleLogin(string $method, string $tokenHash): never
{
    if ($tokenHash === '') {
        showLogin(503, '服务器尚未配置统计密钥。请核对版本确认页和上传文件。');
    }
    if ($method === 'GET') {
        showLogin();
    }
    if ($method !== 'POST') {
        header('Allow: GET, POST');
        respond(405, ['error' => 'method_not_allowed']);
    }

    $password = $_POST['token'] ?? null;
    if ($password === null) {
        $mediaType = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '', 2)[0]));
        if ($mediaType === 'application/x-www-form-urlencoded') {
            $body = file_get_contents('php://input', false, null, 0, 4097);
            if ($body !== false && strlen($body) <= 4096) {
                parse_str($body, $fields);
                $password = $fields['token'] ?? null;
            }
        }
    }
    if (!is_string($password) || trim($password) === '') {
        showLogin(400, '服务器没有收到密钥字段，请重新提交。');
    }
    if (!validPassword($tokenHash, trim($password))) {
        showLogin(401, '密钥与当前部署不匹配。请核对私有部署文件和本地密钥。');
    }

    $expires = time() + 1800;
    setcookie('__Host-cyberpet-stats', $expires . '.' . sessionSignature($tokenHash, (string) $expires), [
        'expires' => $expires,
        'path' => '/',
        'secure' => true,
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    $view = ($_GET['next'] ?? '') === 'details' ? 'details' : 'overview';
    header('Location: ?view=' . $view, true, 303);
    exit;
}

function authenticate(string $tokenHash, string $view): void
{
    if (hasSession($tokenHash)) {
        return;
    }
    $authorization = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    $supplied = '';
    if (stripos($authorization, 'Bearer ') === 0) {
        $supplied = substr($authorization, 7);
    } elseif (($_SERVER['PHP_AUTH_USER'] ?? '') === 'cyberpet') {
        $supplied = (string) ($_SERVER['PHP_AUTH_PW'] ?? '');
    } elseif (stripos($authorization, 'Basic ') === 0) {
        $decoded = base64_decode(substr($authorization, 6), true);
        if (is_string($decoded) && str_starts_with($decoded, 'cyberpet:')) {
            $supplied = substr($decoded, 9);
        }
    }
    if (!validPassword($tokenHash, $supplied)) {
        if ($view !== '') {
            header('Location: ?login=1&next=' . $view, true, 303);
            exit;
        }
        header('WWW-Authenticate: Basic realm="Cyberpet installs", charset="UTF-8"');
        respond(401, ['error' => 'authentication_required']);
    }
}

function readRegistration(): array
{
    $mediaType = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '', 2)[0]));
    if ($mediaType !== 'application/json') {
        respond(415, ['error' => 'json_required']);
    }
    $raw = file_get_contents('php://input', false, null, 0, 1025);
    if ($raw === false || strlen($raw) > 1024) {
        respond(413, ['error' => 'payload_too_large']);
    }
    $input = json_decode($raw, true);
    $input = is_array($input) ? $input : [];
    $id = $input['installationId'] ?? null;
    $platform = $input['platform'] ?? null;
    $version = $input['version'] ?? null;
    if (!is_string($id) || !preg_match(UUID_PATTERN, $id) || !in_array($platform, PLATFORMS, true)
        || !is_string($version) || strlen($version) > 32 || !preg_match(VERSION_PATTERN, $version)) {
        respond(400, ['error' => 'invalid_installation']);
    }

    return array_combine(FIELDS, [date(DATE_ATOM), $platform, $version, $id, 'current', '']);
}

function statsDirectory(): string
{
    $configured = getenv('CYBERPET_STATS_DIR');
    if ($configured === false || $configured === '') {
        return defaultStatsDirectory();
    }
    $configured = rtrim($configured, '/');
    $parent = dirname($configured);
    $directory = @realpath($parent);
    // Check before creating anything. The journal is private even when served by a static file server.
    if ($directory === false || $parent === $configured || in_array(basename($configured), ['.', '..'], true)) {
        throw new RuntimeException('Create the private stats parent directory first');
    }
    $directory = rtrim($directory, '/') . '/' . basename($configured);
    $webRoot = rtrim((string) @realpath($_SERVER['DOCUMENT_ROOT'] ?? __DIR__), '/');
    if ($directory === $webRoot || str_starts_with($directory, $webRoot . '/') || is_link($directory)) {
        throw new RuntimeException('Stats directory must be outside the document root');
    }
    makeDirectory($directory);
    return $directory;
}

function makeDirectory(string $directory): void
{
    if (is_link($directory) || (!is_dir($directory) && !@mkdir($directory, 0700) && !is_dir($directory))) {
        throw new RuntimeException('Could not create the stats directory');
    }
}

function withLock(string $path, callable $operation)
{
    if (is_link($path) || ($lock = fopen($path, 'c')) === false) {
        throw new RuntimeException('Could not open the stats lock');
    }
    try {
        if (!flock($lock, LOCK_EX)) {
            throw new RuntimeException('Could not lock the stats store');
        }
        return $operation();
    } finally {
        fclose($lock);
    }
}

function protectDirectory(string $directory): void
{
    $guardFiles = [
        '.htaccess' => "Require all denied\n",
        'index.php' => "<?php http_response_code(404);\n",
        'web.config' => '<configuration><system.webServer><security><authorization>'
            . '<remove users="*" roles="" verbs="" /><add accessType="Deny" users="*" />'
            . '</authorization></security></system.webServer></configuration>',
    ];
    foreach ($guardFiles as $file => $contents) {
        if (!is_file($directory . '/' . $file)) {
            writeAtomic($directory . '/' . $file, $contents);
        }
    }
}

function defaultStatsDirectory(): string
{
    $root = __DIR__ . '/cyberpet-stats';
    makeDirectory($root);
    return withLock($root . '/.text-setup.lock', static function () use ($root): string {
        protectDirectory($root);
        $location = $root . '/.text-location.php';
        if (is_link($location)) {
            throw new RuntimeException('Invalid text statistics location');
        }
        if (!is_file($location)) {
            writeAtomic($location, '<?php return "' . bin2hex(random_bytes(24)) . '";');
        }
        $key = require $location;
        if (!is_string($key) || !preg_match('/\A[a-f0-9]{48}\z/', $key)) {
            throw new RuntimeException('Invalid text statistics location');
        }
        $directory = $root . '/text-' . $key;
        makeDirectory($directory);
        protectDirectory($directory);
        return $directory;
    });
}

function writeAtomic(string $path, string $contents): void
{
    $temporary = tempnam(dirname($path), '.stats-');
    if ($temporary === false) {
        throw new RuntimeException('Could not create stats file');
    }
    try {
        if (file_put_contents($temporary, $contents) !== strlen($contents) || !rename($temporary, $path)) {
            throw new RuntimeException('Could not save stats file');
        }
    } finally {
        if (is_file($temporary)) {
            unlink($temporary);
        }
    }
}

function readRecords(string $text): array
{
    $rows = preg_split('/\r?\n/', rtrim($text, "\r\n"));
    if (array_shift($rows) !== implode("\t", FIELDS)) {
        throw new RuntimeException('Invalid statistics header');
    }
    $records = [];
    foreach ($rows as $line) {
        $fields = explode("\t", $line);
        if (count($fields) !== count(FIELDS)) {
            throw new RuntimeException('Invalid statistics row');
        }
        [$time, $platform, $version, $id, $source, $detail] = $fields;
        $parsed = DateTimeImmutable::createFromFormat(DATE_ATOM, $time);
        $legacy = in_array($source, ['legacy-log', 'legacy-client'], true);
        $validPlatform = in_array($platform, PLATFORMS, true) || ($legacy && $platform === 'unknown');
        $validVersion = $legacy
            ? preg_match('/\A[0-9A-Za-z.\-]+\z/', $version)
            : strlen($version) <= 32 && preg_match(VERSION_PATTERN, $version);
        if ($parsed === false || $parsed->format(DATE_ATOM) !== $time || $parsed->getOffset() !== 28800
            || !$validPlatform || !$validVersion
            || !in_array($source, ['current', 'legacy-log', 'legacy-client', 'legacy-sqlite'], true)
            || !preg_match($legacy ? '/\Alegacy-[0-9a-f]{64}\z/' : UUID_PATTERN, $id)
            || !preg_match($legacy ? '/\A[a-zA-Z0-9_-]+\z/' : '/\A[a-zA-Z0-9_-]{0,40}\z/', $detail)
            || isset($records[$id])) {
            throw new RuntimeException('Invalid statistics row values');
        }
        $records[$id] = array_combine(FIELDS, $fields);
    }
    return $records;
}

function legacyInstallRecord(string $time, string $version, string $detail, string $id, string $source): array
{
    $platformNames = ['win32' => 'windows', 'windows' => 'windows', 'darwin' => 'macos', 'macos' => 'macos',
        'linux' => 'linux', 'android' => 'android'];
    $platform = $platformNames[strtolower(explode('-', $detail, 2)[0])] ?? 'unknown';
    $version = preg_replace('/\Av+(?=[0-9])/', '', $version);
    return array_combine(FIELDS, [$time, $platform, $version, $id, $source, $detail]);
}

function mergeLegacyLog(array &$records, string $path): void
{
    if (!is_file($path)) {
        return;
    }
    $log = @fopen($path, 'rb');
    if ($log === false) {
        error_log('Cyberpet stats: could not open legacy install log');
        return;
    }
    try {
        if (!flock($log, LOCK_SH)) {
            error_log('Cyberpet stats: could not lock legacy install log');
            return;
        }
        $occurrences = [];
        while (($raw = fgets($log)) !== false) {
            $line = rtrim($raw, "\r\n");
            $fields = explode("\t", $line);
            if (count($fields) !== 3) {
                continue;
            }
            [$stamp, $oldVersion, $detail] = $fields;
            $time = DateTimeImmutable::createFromFormat('Y-m-d H:i:s', $stamp);
            if ($time === false || $time->format('Y-m-d H:i:s') !== $stamp
                || !preg_match('/\Av[0-9A-Za-z.\-]+\z/', $oldVersion)
                || !preg_match('/\A[a-zA-Z0-9_-]+\z/', $detail)) {
                continue;
            }

            // Uses the same identifiers as scripts/import-install-stats.py, including repeated identical rows.
            $occurrences[$line] = ($occurrences[$line] ?? 0) + 1;
            $id = 'legacy-' . hash('sha256', $line . "\t" . $occurrences[$line]);
            $records[$id] ??= legacyInstallRecord($time->format(DATE_ATOM), substr($oldVersion, 1), $detail,
                $id, 'legacy-log');
        }
        if (!feof($log)) {
            error_log('Cyberpet stats: could not finish reading legacy install log');
        }
    } finally {
        fclose($log);
    }
}

function formatRecords(array $records): string
{
    $lines = [implode("\t", FIELDS)];
    foreach ($records as $record) {
        $lines[] = implode("\t", $record);
    }
    return implode("\n", $lines) . "\n";
}

function countRows(array $records, string $field): array
{
    $counts = array_count_values(array_column($records, $field));
    ksort($counts, SORT_NATURAL);
    $rows = [];
    foreach ($counts as $value => $count) {
        $rows[] = [$field => $value, 'count' => $count];
    }
    return $rows;
}

function formatCounts(array $rows, string $field): string
{
    return implode("\n", array_merge([$field . "\tcount"], array_map(
        static fn (array $row): string => implode("\t", $row), $rows
    ))) . "\n";
}

function escapeHtml(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function platformLabel(string $platform): string
{
    return ['windows' => 'Windows', 'macos' => 'macOS', 'linux' => 'Linux', 'android' => 'Android'][$platform] ?? '未知';
}

function showStatsPage(string $title, string $content): never
{
    header('Content-Type: text/html; charset=utf-8');
    header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
    $title = escapeHtml($title);
    echo <<<HTML
<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cyberpet · $title</title>
<style>
  :root{color-scheme:light dark;--line:#d7dce5;--surface:#f4f6fa;--accent:#2854a8;--muted:#555f70}
  @media(prefers-color-scheme:dark){:root{--line:#394150;--surface:#262c37;--accent:#acc7ff;--muted:#bfc6d3}}
  body{font:1rem/1.5 system-ui,sans-serif;margin:clamp(1rem,4vw,3rem) auto;padding:0 1rem;max-width:68rem}
  h1{margin:.5rem 0;font-size:clamp(1.5rem,5vw,2rem)}
  h2{font-size:1.15rem;margin:1.5rem 0 .5rem}
  p{margin:.5rem 0 1rem;color:var(--muted)}
  a{color:var(--accent);text-underline-offset:.18em}
  a:focus-visible,.table-scroll:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  nav{display:flex;gap:.75rem 1.25rem;align-items:center;flex-wrap:wrap}
  header{margin-bottom:1rem}
  .table-scroll{overflow-x:auto;border:1px solid var(--line);border-radius:.55rem}
  table{border-collapse:collapse;width:100%;text-align:left}
  th,td{padding:.55rem .8rem;border-bottom:1px solid var(--line);white-space:nowrap}
  thead th{background:var(--surface)}
  tbody tr:last-child th,tbody tr:last-child td{border-bottom:0}
  time,.number{font-variant-numeric:tabular-nums}
  nav.pagination{margin-top:1rem}
</style>
<main>
$content
</main>
</html>
HTML;
    exit;
}

function showOverview(array $result): never
{
    $total = $result['total'];
    $rows = '';
    foreach ($result['by_platform'] as $row) {
        $platform = platformLabel($row['platform']);
        $count = $row['count'];
        $rows .= "<tr><th scope=\"row\">$platform</th><td class=\"number\">$count</td></tr>";
    }
    $platforms = $rows === '' ? '<p>暂无安装记录。</p>' : <<<HTML
<h2>按系统统计</h2>
<div class="table-scroll" role="region" aria-label="按系统统计" tabindex="0">
<table><thead><tr><th scope="col">系统</th><th scope="col">记录数</th></tr></thead><tbody>$rows</tbody></table>
</div>
HTML;
    showStatsPage('安装统计', <<<HTML
<header>
  <h1>Cyberpet 安装统计</h1>
  <p>共 <strong class="number">$total</strong> 条记录</p>
  <nav aria-label="统计导航">
    <a href="?view=details">查看安装明细</a>
    <a href="?file=by-version.txt">版本汇总</a>
    <a href="?file=installs.log">完整日志</a>
  </nav>
</header>
$platforms
HTML);
}

function showDetails(array $result, string $order, int $requestedPage): never
{
    $pageSize = 50;
    $total = $result['total'];
    $pageCount = max(1, (int) ceil($total / $pageSize));
    $page = min($requestedPage, $pageCount);
    $offset = ($page - 1) * $pageSize;
    $records = $order === 'asc' ? array_reverse($result['installations']) : $result['installations'];
    $rows = '';
    $sources = ['current' => '客户端上报', 'legacy-log' => '旧版日志', 'legacy-client' => '旧版客户端', 'legacy-sqlite' => '历史数据库'];
    foreach (array_slice($records, $offset, $pageSize) as $record) {
        $timestamp = escapeHtml($record['registered_at']);
        $localTime = escapeHtml(str_replace('T', ' ', substr($record['registered_at'], 0, 19)));
        $version = escapeHtml($record['version']);
        $platform = platformLabel($record['platform']);
        $detail = $record['platform_detail'];
        $architecture = preg_match('/-(x64|arm64|x86|ia32|armv7l|riscv64)\z/', $detail, $match) ? $match[1] : '—';
        $source = $sources[$record['source']];
        $rows .= <<<HTML
<tr><td><time datetime="$timestamp">$localTime</time></td><td>$version</td>
    <td>$platform</td><td>$architecture</td><td>$source</td></tr>
HTML;
    }

    $ariaSort = $order === 'asc' ? 'ascending' : 'descending';
    $nextOrder = $order === 'asc' ? 'desc' : 'asc';
    $orderLabel = $order === 'asc' ? '切换为从新到旧' : '切换为从旧到新';
    $indicator = $order === 'asc' ? '↑' : '↓';
    if ($rows === '') {
        $rows = '<tr><td colspan="5">暂无安装记录。</td></tr>';
    }
    $pageUrl = "?view=details&amp;order=$order&amp;page=";
    $previous = $page > 1 ? '<a rel="prev" href="' . $pageUrl . ($page - 1) . '">上一页</a>' : '';
    $next = $page < $pageCount ? '<a rel="next" href="' . $pageUrl . ($page + 1) . '">下一页</a>' : '';
    showStatsPage('安装明细', <<<HTML
<header>
  <nav aria-label="统计导航"><a href="?view=overview">返回统计总览</a></nav>
  <h1>安装明细</h1>
  <p>共 <strong class="number">$total</strong> 条记录 · 北京时间（UTC+8）</p>
</header>
<div class="table-scroll" role="region" aria-label="安装明细" tabindex="0">
<table>
  <thead><tr>
    <th scope="col" aria-sort="$ariaSort"><a href="?view=details&amp;order=$nextOrder" aria-label="上报时间，$orderLabel">上报时间 <span aria-hidden="true">$indicator</span></a></th>
    <th scope="col">版本号</th><th scope="col">系统</th><th scope="col">架构</th><th scope="col">来源</th>
  </tr></thead>
  <tbody>$rows</tbody>
</table>
</div>
<nav class="pagination" aria-label="明细分页">
  $previous
  <span class="number">第 $page / $pageCount 页</span>
  $next
</nav>
HTML);
}

// The old endpoint passes a report by including this file after checking its own key.
$legacyRequest = isset($cyberpetLegacyReport);
$method = $legacyRequest ? 'POST' : ($_SERVER['REQUEST_METHOD'] ?? '');
$localConfigPath = __DIR__ . '/cyberpet-stats-config.php';
$localConfig = is_file($localConfigPath) ? require $localConfigPath : [];
$token = getenv('CYBERPET_STATS_TOKEN') ?: ($localConfig['token'] ?? '');
$tokenHash = strlen($token) >= 24 ? hash('sha256', $token) : '';
$credentialMode = $tokenHash === '' ? 'missing' : 'external';
if ($method === 'GET' && ($_GET['status'] ?? '') === '1') {
    respond(200, ['service' => 'Cyberpet installation statistics', 'revision' => STATS_REVISION,
        'credential_mode' => $credentialMode]);
}
if (!$legacyRequest && ($_GET['login'] ?? '') === '1') {
    handleLogin($method, $tokenHash);
}
$download = $_GET['file'] ?? null;
$jsonDetail = ($_GET['detail'] ?? '') === '1';
$requestedView = $_GET['view'] ?? '';
$view = '';
if ($method === 'GET' && $download === null && !$jsonDetail) {
    if (in_array($requestedView, ['details', 'overview'], true)) {
        $view = $requestedView;
    } elseif ($requestedView === '1' && str_contains($_SERVER['HTTP_ACCEPT'] ?? '', 'text/html')) {
        $view = 'overview';
    }
}
if ($method === 'GET') {
    authenticate($tokenHash, $view);
    $registration = null;
} elseif ($method === 'POST') {
    $registration = $legacyRequest ? null : readRegistration();
} else {
    header('Allow: GET, POST');
    respond(405, ['error' => 'method_not_allowed']);
}

if ($method === 'GET' && $download !== null && !in_array($download, DOWNLOADS, true)) {
    respond(404, ['error' => 'unknown_file']);
}

$requestedPage = filter_var($_GET['page'] ?? '1', FILTER_VALIDATE_INT,
    ['options' => ['min_range' => 1, 'max_range' => 10000]]) ?: 1;
try {
    if ($legacyRequest) {
        $registration = legacyInstallRecord(date(DATE_ATOM), $cyberpetLegacyReport['version'],
            $cyberpetLegacyReport['platform'], 'legacy-' . bin2hex(random_bytes(32)), 'legacy-client');
    }
    $directory = statsDirectory();
    [$result, $fileText] = withLock($directory . '/.records.lock', static function () use (
        $directory, $registration, $localConfig, $method, $download, $jsonDetail, $requestedPage, $view, $legacyRequest
    ): array {
        $journal = $directory . '/installs.log';
        $existing = is_file($journal);
        $records = $existing ? readRecords(file_get_contents($journal)) : [];
        $original = $records;
        $seedPath = getenv('CYBERPET_STATS_SEED');
        $seed = $seedPath ? file_get_contents($seedPath) : ($localConfig['seed'] ?? '');
        if ($seed !== '') {
            foreach (readRecords($seed) as $id => $record) {
                if (!isset($records[$id]) || $record['registered_at'] < $records[$id]['registered_at']) {
                    $records[$id] = $record;
                }
            }
        }
        mergeLegacyLog($records, __DIR__ . '/pet-install-log.txt');
        mergeLegacyLog($records, __DIR__ . '/pet-install/pet-install-log.txt');
        if ($registration !== null) {
            $records[$registration['installation_id']] ??= $registration;
        }
        if (!$existing || $records !== $original) {
            writeAtomic($journal, formatRecords($records));
        }

        $result = [
            'timezone' => 'Asia/Shanghai',
            'total' => count($records),
            'by_platform' => countRows($records, 'platform'),
            'by_version' => countRows($records, 'version'),
            'by_source' => countRows($records, 'source'),
        ];
        $sorted = array_values($records);
        usort($sorted, static fn (array $a, array $b): int =>
            [$b['registered_at'], $b['installation_id']] <=> [$a['registered_at'], $a['installation_id']]
        );
        $exports = [
            'total.txt' => $result['total'] . "\n",
            'by-platform.txt' => formatCounts($result['by_platform'], 'platform'),
            'by-version.txt' => formatCounts($result['by_version'], 'version'),
            'recent-installs.txt' => formatRecords(array_slice($sorted, 0, 1000)),
        ];
        foreach ($exports as $name => $content) {
            $path = $directory . '/' . $name;
            if (!is_file($path) || file_get_contents($path) !== $content) {
                try {
                    writeAtomic($path, $content);
                } catch (Throwable $error) {
                    if (!$legacyRequest) {
                        throw $error;
                    }
                    // The journal already contains this report. Confirm it so the old client does not retry.
                    error_log('Cyberpet stats: ' . $error->getMessage());
                }
            }
        }
        $fileText = $method === 'GET' && $download !== null
            ? ($download === 'installs.log' ? formatRecords($records) : $exports[$download]) : null;
        if ($view === 'details') {
            $result['installations'] = $sorted;
        } elseif ($method === 'GET' && $jsonDetail) {
            $result['page'] = $requestedPage;
            $result['installations'] = array_slice($sorted, ($requestedPage - 1) * 100, 100);
        }
        return [$result, $fileText];
    });

    if ($legacyRequest) {
        $legacyCount = 0;
        foreach ($result['by_source'] as $source) {
            if (in_array($source['source'], ['legacy-log', 'legacy-client'], true)) {
                $legacyCount += $source['count'];
            }
        }
        header('Content-Type: text/plain; charset=utf-8');
        echo 'ok ' . $legacyCount;
        exit;
    }
    if ($fileText !== null) {
        header('Content-Type: text/plain; charset=utf-8');
        echo $fileText;
        exit;
    }
    if ($view === 'overview') {
        showOverview($result);
    }
    if ($view === 'details') {
        $order = ($_GET['order'] ?? '') === 'asc' ? 'asc' : 'desc';
        showDetails($result, $order, $requestedPage);
    }
    respond($method === 'POST' ? 204 : 200, $method === 'POST' ? null : $result);
} catch (Throwable $error) {
    error_log('Cyberpet stats: ' . $error->getMessage());
    if ($legacyRequest) {
        header('Content-Type: text/plain; charset=utf-8');
        http_response_code(503);
        exit('unavailable');
    }
    respond(503, ['error' => 'storage_unavailable']);
}
