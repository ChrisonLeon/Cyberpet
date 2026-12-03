<?php
declare(strict_types=1);

date_default_timezone_set('Asia/Shanghai');
ini_set('display_errors', '0');
umask(0077);

const UUID_PATTERN = '/\A[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\z/';
const VERSION_PATTERN = '/\A[0-9]+\.[0-9]+\.[0-9]+(?:[-+][a-zA-Z0-9.-]+)?\z/';
const PLATFORMS = ['windows', 'macos', 'linux', 'android'];
const FIELDS = ['registered_at', 'platform', 'version', 'installation_id', 'source', 'platform_detail'];
const DOWNLOADS = ['total.txt', 'by-platform.txt', 'by-version.txt', 'recent-installs.txt', 'installs.log'];

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');

function respond(int $status, ?array $body = null): never
{
    http_response_code($status);
    if ($body !== null) {
        echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
    exit;
}

function authenticate(string $token): void
{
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
    if (strlen($token) < 24 || !hash_equals($token, $supplied)) {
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
        if ($parsed === false || $parsed->format(DATE_ATOM) !== $time || $parsed->getOffset() !== 28800
            || !in_array($platform, PLATFORMS, true) || strlen($version) > 32 || !preg_match(VERSION_PATTERN, $version)
            || !in_array($source, ['current', 'legacy-log', 'legacy-sqlite'], true)
            || !preg_match($source === 'legacy-log' ? '/\Alegacy-[0-9a-f]{64}\z/' : UUID_PATTERN, $id)
            || !preg_match('/\A[a-zA-Z0-9_-]{0,40}\z/', $detail) || isset($records[$id])) {
            throw new RuntimeException('Invalid statistics row values');
        }
        $records[$id] = array_combine(FIELDS, $fields);
    }
    return $records;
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

$localConfigPath = __DIR__ . '/cyberpet-stats-config.php';
$localConfig = is_file($localConfigPath) ? require $localConfigPath : [];
$method = $_SERVER['REQUEST_METHOD'] ?? '';
if ($method === 'GET') {
    authenticate(getenv('CYBERPET_STATS_TOKEN') ?: ($localConfig['token'] ?? ''));
    $registration = null;
} elseif ($method === 'POST') {
    $registration = readRegistration();
} else {
    header('Allow: GET, POST');
    respond(405, ['error' => 'method_not_allowed']);
}

$download = $_GET['file'] ?? null;
if ($method === 'GET' && $download !== null && !in_array($download, DOWNLOADS, true)) {
    respond(404, ['error' => 'unknown_file']);
}

try {
    $directory = statsDirectory();
    [$result, $fileText] = withLock($directory . '/.records.lock', static function () use (
        $directory, $registration, $localConfig, $method, $download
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
                writeAtomic($path, $content);
            }
        }
        $fileText = $method === 'GET' && $download !== null
            ? ($download === 'installs.log' ? formatRecords($records) : $exports[$download]) : null;
        if ($method === 'GET' && ($_GET['detail'] ?? '') === '1') {
            $page = filter_var($_GET['page'] ?? '1', FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 10000]]) ?: 1;
            $result['page'] = $page;
            $result['installations'] = array_slice($sorted, ($page - 1) * 100, 100);
        }
        return [$result, $fileText];
    });

    if ($fileText !== null) {
        header('Content-Type: text/plain; charset=utf-8');
        echo $fileText;
        exit;
    }
    respond($method === 'POST' ? 204 : 200, $method === 'POST' ? null : $result);
} catch (Throwable $error) {
    error_log('Cyberpet stats: ' . $error->getMessage());
    respond(503, ['error' => 'storage_unavailable']);
}
