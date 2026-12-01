<?php
declare(strict_types=1);

// Set these as PHP environment variables, or fill in the values here.
$adminToken = getenv('CYBERPET_STATS_TOKEN') ?: '';
$databasePath = getenv('CYBERPET_STATS_DB') ?: '';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

function respond(int $status, ?array $body = null): void
{
    http_response_code($status);
    if ($body !== null) {
        echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
    exit;
}

$method = $_SERVER['REQUEST_METHOD'] ?? '';
$id = $platform = $version = null;
if ($method !== 'GET' && $method !== 'POST') {
    header('Allow: GET, POST');
    respond(405, ['error' => 'method_not_allowed']);
}

if ($method === 'GET') {
    $authorization = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    $supplied = '';
    if (stripos($authorization, 'Bearer ') === 0) {
        $supplied = substr($authorization, 7);
    } elseif (($_SERVER['PHP_AUTH_USER'] ?? '') === 'cyberpet') {
        $supplied = (string) ($_SERVER['PHP_AUTH_PW'] ?? '');
    } elseif (stripos($authorization, 'Basic ') === 0) {
        $decoded = base64_decode(substr($authorization, 6), true);
        if (is_string($decoded) && strpos($decoded, 'cyberpet:') === 0) {
            $supplied = substr($decoded, 9);
        }
    }
    if (strlen($adminToken) < 24 || !hash_equals($adminToken, $supplied)) {
        header('WWW-Authenticate: Basic realm="Cyberpet installs", charset="UTF-8"');
        respond(401, ['error' => 'authentication_required']);
    }
} else {
    $mediaType = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '', 2)[0]));
    if ($mediaType !== 'application/json') {
        respond(415, ['error' => 'json_required']);
    }
    $raw = file_get_contents('php://input', false, null, 0, 1025);
    if ($raw === false || strlen($raw) > 1024) {
        respond(413, ['error' => 'payload_too_large']);
    }
    $input = json_decode($raw, true);
    $id = is_array($input) ? ($input['installationId'] ?? null) : null;
    $platform = is_array($input) ? ($input['platform'] ?? null) : null;
    $version = is_array($input) ? ($input['version'] ?? null) : null;
    if (!is_string($id) || !preg_match('/\A[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\z/', $id)
        || !in_array($platform, ['windows', 'macos', 'linux', 'android'], true)
        || !is_string($version) || strlen($version) > 32 || !preg_match('/\A[0-9]+\.[0-9]+\.[0-9]+(?:[-+][a-zA-Z0-9.-]+)?\z/', $version)) {
        respond(400, ['error' => 'invalid_installation']);
    }
}

function makeDirectory(string $path): void
{
    if (is_link($path) || (!is_dir($path) && !@mkdir($path, 0700, true) && !is_dir($path))) {
        throw new RuntimeException('Could not make stats directory');
    }
}

function writeAtomic(string $path, string $contents): void
{
    $temporary = tempnam(dirname($path), '.stats-');
    if ($temporary === false) {
        throw new RuntimeException('Could not open statistics export');
    }
    try {
        if (file_put_contents($temporary, $contents) !== strlen($contents) || !rename($temporary, $path)) {
            throw new RuntimeException('Could not save statistics export');
        }
    } finally {
        if (is_file($temporary)) {
            @unlink($temporary);
        }
    }
}

function withLock(string $path, callable $operation)
{
    if (is_link($path) || ($lock = @fopen($path, 'c')) === false) {
        throw new RuntimeException('Could not open stats lock');
    }
    try {
        if (!flock($lock, LOCK_EX)) {
            throw new RuntimeException('Could not lock stats store');
        }
        return $operation();
    } finally {
        fclose($lock);
    }
}

function protectDirectory(string $directory): void
{
    $protection = [
        '.htaccess' => "Require all denied\n",
        'index.php' => "<?php http_response_code(404);\n",
        'web.config' => '<?xml version="1.0" encoding="UTF-8"?>'
            . '<configuration><system.webServer><security><authorization>'
            . '<remove users="*" roles="" verbs="" /><add accessType="Deny" users="*" />'
            . '</authorization></security></system.webServer></configuration>'
    ];
    foreach ($protection as $name => $contents) {
        $path = $directory . '/' . $name;
        if (!is_file($path)) {
            writeAtomic($path, $contents);
        }
    }
}

function defaultDirectory(): string
{
    $root = __DIR__ . '/cyberpet-stats';
    makeDirectory($root);
    return withLock($root . '/.setup.lock', static function () use ($root): string {
        protectDirectory($root);
        $keyPath = $root . '/.location.php';
        if (is_link($keyPath)) {
            throw new RuntimeException('Invalid stats location');
        }
        if (!is_file($keyPath)) {
            writeAtomic($keyPath, '<?php /* ' . bin2hex(random_bytes(24)) . " */\n");
        }
        $keyFile = file_get_contents($keyPath);
        if ($keyFile === false || !preg_match('/\A<\?php \/\* ([a-f0-9]{48}) \*\/\n\z/', $keyFile, $key)) {
            throw new RuntimeException('Invalid stats location');
        }
        $directory = $root . '/data-' . $key[1];
        makeDirectory($directory);
        protectDirectory($directory);
        return $directory;
    });
}

function importPreviousDatabase(PDO $db, string $legacyPath): void
{
    if (!@is_file($legacyPath) || @is_link($legacyPath)) {
        return;
    }
    $db->exec('CREATE TABLE IF NOT EXISTS stats_metadata (name TEXT PRIMARY KEY)');
    if ($db->query("SELECT name FROM stats_metadata WHERE name = 'original_storage_imported'")->fetchColumn()) {
        return;
    }
    $attach = $db->prepare('ATTACH DATABASE ? AS previous');
    $attach->execute([$legacyPath]);
    try {
        $db->beginTransaction();
        $db->exec('INSERT OR IGNORE INTO main.installations
            SELECT installation_id, platform, version, registered_at FROM previous.installations');
        $db->exec("INSERT OR IGNORE INTO main.stats_metadata VALUES ('original_storage_imported')");
        $db->commit();
    } finally {
        if ($db->inTransaction()) {
            $db->rollBack();
        }
        $db->exec('DETACH DATABASE previous');
    }
}

function totals(PDO $db): array
{
    $byPlatform = $db->query('SELECT platform, COUNT(*) AS count FROM installations
        GROUP BY platform ORDER BY platform')->fetchAll(PDO::FETCH_ASSOC);
    return ['total' => array_sum(array_column($byPlatform, 'count')), 'by_platform' => $byPlatform];
}

function exportText(PDO $db, string $directory, array $counts): void
{
    $platforms = "platform\tcount\n";
    foreach ($counts['by_platform'] as $item) {
        $platforms .= $item['platform'] . "\t" . $item['count'] . "\n";
    }
    $recent = "registered_at_utc\tplatform\tversion\tinstallation_id\n";
    $query = $db->query('SELECT registered_at, platform, version, installation_id
        FROM installations ORDER BY registered_at DESC, installation_id LIMIT 1000');
    foreach ($query->fetchAll(PDO::FETCH_NUM) as $record) {
        $recent .= implode("\t", $record) . "\n";
    }
    writeAtomic($directory . '/by-platform.txt', $platforms);
    writeAtomic($directory . '/recent-installs.txt', $recent);
    writeAtomic($directory . '/total.txt', $counts['total'] . "\n");
}

try {
    umask(0077);
    $configuredRoot = rtrim((string) ($_SERVER['DOCUMENT_ROOT'] ?? ''), DIRECTORY_SEPARATOR);
    $webRoot = $configuredRoot === '' ? __DIR__ : (@realpath($configuredRoot) ?: __DIR__);
    $default = $databasePath === '';
    if ($default) {
        $directory = defaultDirectory();
        $databasePath = $directory . '/installations.sqlite3';
        $exports = $directory;
    } else {
        $directory = @realpath(dirname($databasePath));
        if ($directory === false || $directory === $webRoot || $directory === __DIR__ ||
            strpos($directory, $webRoot . DIRECTORY_SEPARATOR) === 0 ||
            strpos($directory, __DIR__ . DIRECTORY_SEPARATOR) === 0) {
            throw new RuntimeException('Custom storage must be outside website directory');
        }
        $databasePath = $directory . '/' . basename($databasePath);
        $exports = $directory . '/cyberpet-stats';
        makeDirectory($exports);
    }
    if (is_link($databasePath)) {
        throw new RuntimeException('Invalid stats database path');
    }

    $result = withLock($exports . '/.records.lock', static function () use ($databasePath, $exports, $default, $webRoot, $method, $id, $platform, $version): ?array {
        $db = new PDO('sqlite:' . $databasePath, null, null, [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
        $db->exec('PRAGMA busy_timeout = 4000');
        $db->exec('CREATE TABLE IF NOT EXISTS installations (
            installation_id TEXT PRIMARY KEY,
            platform TEXT NOT NULL,
            version TEXT NOT NULL,
            registered_at TEXT NOT NULL
        )');
        $db->exec('CREATE INDEX IF NOT EXISTS registered_installations ON installations (registered_at DESC, installation_id)');
        if ($default && $webRoot !== '/') {
            importPreviousDatabase($db, dirname($webRoot) . '/cyberpet-installations.sqlite3');
        }
        if ($method === 'POST') {
            $insert = $db->prepare('INSERT OR IGNORE INTO installations
                (installation_id, platform, version, registered_at) VALUES (?, ?, ?, ?)');
            $insert->execute([$id, $platform, $version, gmdate('Y-m-d\TH:i:s\Z')]);
        }

        $result = totals($db);
        exportText($db, $exports, $result);
        if ($method === 'POST') {
            return null;
        }
        if (($_GET['detail'] ?? '') === '1') {
            $page = filter_var($_GET['page'] ?? '1', FILTER_VALIDATE_INT, ['options' => ['min_range' => 1, 'max_range' => 10000]]) ?: 1;
            $query = $db->prepare('SELECT installation_id, platform, version, registered_at
                FROM installations ORDER BY registered_at DESC, installation_id LIMIT 100 OFFSET :offset');
            $query->bindValue(':offset', ($page - 1) * 100, PDO::PARAM_INT);
            $query->execute();
            $result['page'] = $page;
            $result['installations'] = $query->fetchAll(PDO::FETCH_ASSOC);
        }
        return $result;
    });
    respond($method === 'POST' ? 204 : 200, $result);
} catch (Throwable $error) {
    respond(503, ['error' => 'storage_unavailable']);
}
