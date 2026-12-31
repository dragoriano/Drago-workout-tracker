<?php
declare(strict_types=1);

const REPORT_SUPABASE_USER_URL = 'https://bjwwsreubqshbnccwyla.supabase.co/auth/v1/user';
const REPORT_WORKER_KEY_DIGEST = 'ce92fe98b8073061336a3d03429648e019140ad5938474cc8ecc73954ed1475f';
const REPORT_OWNER_DIGEST = '0208d337747a5b4027d01b02db020b6720a7f8402c4ea751c53289983f76c3ba';
const REPORT_MAX_BODY_BYTES = 1450000;
const REPORT_MAX_IMAGE_BYTES = 1048576;
const REPORT_MAX_IMAGE_DIMENSION = 1600;
const REPORT_MAX_DB_BYTES = 134217728;
const REPORT_IMAGE_RETENTION_SECONDS = 90 * 86400;

final class ReportRequestException extends RuntimeException
{
}

function reportFail(int $status, string $message): void
{
    throw new ReportRequestException($message, $status);
}

function reportIsId(mixed $value): bool
{
    return is_string($value) && preg_match('/\A[0-9a-f]{32}\z/', $value) === 1;
}

function reportText(array $body, string $key, int $min, int $max): string
{
    $value = $body[$key] ?? null;
    if (!is_string($value) || strlen($value) > $max * 4) {
        reportFail(422, "Invalid $key.");
    }
    $value = trim($value);
    $length = preg_match_all('/./us', $value);
    $controls = $key === 'description'
        ? '/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/'
        : '/[\x00-\x1F\x7F]/';
    if ($length === false || $length < $min || $length > $max || preg_match($controls, $value)) {
        reportFail(422, "Invalid $key.");
    }
    return $value;
}

function reportIsJpeg(string $image): bool
{
    if (!str_starts_with($image, "\xFF\xD8\xFF") || !str_ends_with($image, "\xFF\xD9")) {
        return false;
    }
    $dimensions = @getimagesizefromstring($image);
    return $dimensions !== false
        && $dimensions[2] === IMAGETYPE_JPEG
        && $dimensions[0] > 0
        && $dimensions[1] > 0
        && $dimensions[0] <= REPORT_MAX_IMAGE_DIMENSION
        && $dimensions[1] <= REPORT_MAX_IMAGE_DIMENSION
        && (new finfo(FILEINFO_MIME_TYPE))->buffer($image) === 'image/jpeg';
}

function reportScreenshot(mixed $value): ?string
{
    if ($value === null) {
        return null;
    }
    $prefix = 'data:image/jpeg;base64,';
    if (!is_string($value) || !str_starts_with($value, $prefix)) {
        reportFail(422, 'Screenshot must be a JPEG image.');
    }
    $encoded = substr($value, strlen($prefix));
    if (strlen($encoded) > 4 * (int) ceil(REPORT_MAX_IMAGE_BYTES / 3)) {
        reportFail(413, 'Screenshot is too large.');
    }
    $image = base64_decode($encoded, true);
    if ($image === false || base64_encode($image) !== $encoded) {
        reportFail(422, 'Screenshot must be a JPEG image.');
    }
    if (strlen($image) > REPORT_MAX_IMAGE_BYTES) {
        reportFail(413, 'Screenshot is too large.');
    }
    if (!reportIsJpeg($image)) {
        reportFail(422, 'Screenshot must be a JPEG image up to 1600 × 1600 pixels.');
    }
    return $image;
}

function reportValidateSubmission(array $body): array
{
    if (!reportIsId($body['id'] ?? null) || ($body['consent'] ?? null) !== true) {
        reportFail(422, 'A report ID and consent are required.');
    }
    $title = reportText($body, 'title', 3, 100);
    $description = reportText($body, 'description', 10, 3000);
    $screen = $body['screen'] ?? null;
    $screens = [
        'Home', 'Workouts', 'Exercise library', 'History', 'Stats', 'Goals', 'Settings',
        'Workout program', 'Active workout', 'Quick workout', 'Workout summary', 'App',
    ];
    $version = reportText($body, 'version', 5, 64);
    $mode = $body['mode'] ?? null;
    $theme = $body['theme'] ?? null;
    $viewport = $body['viewport'] ?? null;
    $semver = '/\A(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)'
        . '(?:-(?:(?:0|[1-9][0-9]*|[0-9]*[a-zA-Z-][0-9a-zA-Z-]*)\.)*'
        . '(?:0|[1-9][0-9]*|[0-9]*[a-zA-Z-][0-9a-zA-Z-]*))?'
        . '(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?\z/';
    if (
        !in_array($screen, $screens, true)
        || preg_match($semver, $version) !== 1
        || !in_array($mode, ['beginner', 'pro'], true)
        || !in_array($theme, ['light', 'dark'], true)
        || !is_string($viewport)
        || preg_match('/\A[1-9][0-9]{0,4}x[1-9][0-9]{0,4}\z/', $viewport) !== 1
    ) {
        reportFail(422, 'Invalid app details.');
    }
    $screenshot = reportScreenshot($body['screenshot'] ?? null);
    return compact('title', 'description', 'screen', 'version', 'mode', 'theme', 'viewport', 'screenshot');
}

function reportVerifySupabaseSession(string $token, string $apiKey): ?array
{
    $curl = curl_init(REPORT_SUPABASE_USER_URL);
    $body = '';
    curl_setopt_array($curl, [
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $token, 'apikey: ' . $apiKey, 'Accept: application/json'],
        CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_SSL_VERIFYHOST => 2,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_CONNECTTIMEOUT => 4,
        CURLOPT_TIMEOUT => 7,
        CURLOPT_WRITEFUNCTION => static function ($handle, string $chunk) use (&$body): int {
            if (strlen($body) + strlen($chunk) > 32768) {
                return 0;
            }
            $body .= $chunk;
            return strlen($chunk);
        },
    ]);
    $result = curl_exec($curl);
    $status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    if ($result === false || ($status !== 200 && $status !== 400 && $status !== 401 && $status !== 403)) {
        reportFail(503, 'Sign-in verification is temporarily unavailable.');
    }
    if ($status !== 200) {
        return null;
    }
    $user = json_decode($body, true);
    if (!is_array($user)) {
        reportFail(503, 'Sign-in verification is temporarily unavailable.');
    }
    return $user;
}

function reportVerifiedUser(array $server, callable $verifySession): array
{
    $token = $server['HTTP_X_REPORT_SESSION'] ?? '';
    $apiKey = $server['HTTP_X_REPORT_APIKEY'] ?? '';
    if (
        preg_match('/\A[A-Za-z0-9_-]{1,3000}\.[A-Za-z0-9_-]{1,6000}\.[A-Za-z0-9_-]{1,800}\z/', $token) !== 1
        || preg_match('/\A[A-Za-z0-9._-]{10,4096}\z/', $apiKey) !== 1
    ) {
        reportFail(401, 'Sign in with Google to send a report.');
    }
    $user = $verifySession($token, $apiKey);
    $id = $user['id'] ?? '';
    $provider = $user['app_metadata']['provider'] ?? null;
    $providers = $user['app_metadata']['providers'] ?? [];
    if (
        ($user['is_anonymous'] ?? true) !== false
        || ($provider !== 'google' && (!is_array($providers) || !in_array('google', $providers, true)))
        || !is_string($id)
        || preg_match('/\A[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\z/i', $id) !== 1
    ) {
        reportFail(401, 'Sign in with Google to send a report.');
    }
    return $user;
}

function reportRequireOwner(array $server, callable $verifySession, string $digest): void
{
    if (preg_match('/\A[0-9a-f]{64}\z/', $digest) !== 1) {
        reportFail(503, 'Screenshot access is unavailable.');
    }
    $user = reportVerifiedUser($server, $verifySession);
    if (hash_equals($digest, hash('sha256', strtolower($user['id'])))) {
        return;
    }
    $email = $user['email'] ?? null;
    $confirmed = $user['email_confirmed_at'] ?? null;
    if (
        is_string($email)
        && $email !== ''
        && is_string($confirmed)
        && $confirmed !== ''
        && hash_equals($digest, hash('sha256', strtolower($email)))
    ) {
        return;
    }
    reportFail(403, 'Only the app owner can view screenshots.');
}

function reportRequireWorker(array $server, string $digest): void
{
    $key = $server['HTTP_X_REPORT_KEY'] ?? '';
    if (
        strlen($key) < 32
        || strlen($key) > 128
        || !hash_equals($digest, hash('sha256', $key))
    ) {
        reportFail(401, 'Unauthorized.');
    }
}

function reportOpenDb(string $path): PDO
{
    $db = new PDO('sqlite:' . $path, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $db->exec('PRAGMA busy_timeout = 3000');
    $db->exec('PRAGMA synchronous = FULL');
    $db->exec('PRAGMA temp_store = MEMORY');
    $db->exec('PRAGMA secure_delete = ON');
    $pageSize = (int) $db->query('PRAGMA page_size')->fetchColumn();
    $pageLimit = intdiv(REPORT_MAX_DB_BYTES, $pageSize);
    $db->query("PRAGMA max_page_count = $pageLimit")->closeCursor();
    $db->exec(
        'CREATE TABLE IF NOT EXISTS reports (
            sequence INTEGER PRIMARY KEY,
            id TEXT NOT NULL UNIQUE,
            account_hash TEXT NOT NULL,
            client_id TEXT NOT NULL,
            received_at INTEGER NOT NULL,
            title TEXT NOT NULL,
            description TEXT NOT NULL,
            screen TEXT NOT NULL,
            version TEXT NOT NULL,
            mode TEXT NOT NULL,
            theme TEXT NOT NULL,
            viewport TEXT NOT NULL,
            screenshot BLOB,
            issue_number INTEGER,
            UNIQUE (account_hash, client_id)
        );
        CREATE INDEX IF NOT EXISTS reports_received ON reports (received_at);
        CREATE INDEX IF NOT EXISTS reports_account_received ON reports (account_hash, received_at);
        CREATE INDEX IF NOT EXISTS reports_image_age ON reports (received_at) WHERE screenshot IS NOT NULL;
        CREATE INDEX IF NOT EXISTS reports_pending ON reports (sequence) WHERE issue_number IS NULL;'
    );
    return $db;
}

function reportProductionDb(array $server): PDO
{
    $documentRoot = realpath($server['DOCUMENT_ROOT'] ?? '');
    if (
        $documentRoot === false
        || dirname($documentRoot) === $documentRoot
        || !str_starts_with(__DIR__ . DIRECTORY_SEPARATOR, $documentRoot . DIRECTORY_SEPARATOR)
    ) {
        throw new RuntimeException('Unexpected document root.');
    }
    $directory = dirname($documentRoot) . DIRECTORY_SEPARATOR . '.dragotracker-reports';
    $previousUmask = umask(0077);
    try {
        if ((!is_dir($directory) && !@mkdir($directory, 0700) && !is_dir($directory)) || is_link($directory)) {
            throw new RuntimeException('Report queue directory is unavailable.');
        }
        $file = $directory . DIRECTORY_SEPARATOR . 'queue.sqlite3';
        if (is_link($file) || (file_exists($file) && !is_file($file))) {
            throw new RuntimeException('Report queue file is unavailable.');
        }
        return reportOpenDb($file);
    } finally {
        umask($previousUmask);
    }
}

function reportSubmit(PDO $db, string $account, string $clientId, array $report): array
{
    $db->exec('BEGIN IMMEDIATE');
    try {
        $find = $db->prepare('SELECT id, issue_number FROM reports WHERE account_hash = ? AND client_id = ?');
        $find->execute([$account, $clientId]);
        $existing = $find->fetch();
        $find->closeCursor();
        if ($existing !== false) {
            $db->exec('COMMIT');
            return [
                'ok' => true,
                'id' => $existing['id'],
                'issueNumber' => $existing['issue_number'] === null ? null : (int) $existing['issue_number'],
            ];
        }

        $now = time();
        $accountCount = $db->prepare('SELECT COUNT(*) FROM reports WHERE account_hash = ? AND received_at > ?');
        $accountCount->execute([$account, $now - 86400]);
        $accountTotal = (int) $accountCount->fetchColumn();
        $accountCount->closeCursor();
        if ($accountTotal >= 5) {
            reportFail(429, 'You have reached the daily report limit. Try again tomorrow.');
        }
        $recentCount = $db->prepare('SELECT COUNT(*) FROM reports WHERE received_at > ?');
        $recentCount->execute([$now - 86400]);
        $recentTotal = (int) $recentCount->fetchColumn();
        $recentCount->closeCursor();
        if ($recentTotal >= 100) {
            reportFail(429, 'The daily report limit has been reached. Try again tomorrow.');
        }
        if ((int) $db->query('SELECT COUNT(*) FROM reports WHERE issue_number IS NULL')->fetchColumn() >= 100) {
            reportFail(503, 'The report queue is full. Try again later.');
        }

        reportExpireImages($db, $now);
        $id = bin2hex(random_bytes(16));
        $insert = $db->prepare(
            'INSERT INTO reports (id, account_hash, client_id, received_at, title, description, screen, version, mode,
                theme, viewport, screenshot)
            VALUES (:id, :account, :client_id, :received_at, :title, :description, :screen, :version, :mode, :theme,
                :viewport, :screenshot)'
        );
        $insert->bindValue(':id', $id);
        $insert->bindValue(':account', $account);
        $insert->bindValue(':client_id', $clientId);
        $insert->bindValue(':received_at', $now, PDO::PARAM_INT);
        $screenshot = $report['screenshot'];
        unset($report['screenshot']);
        foreach ($report as $key => $value) {
            $insert->bindValue(':' . $key, $value);
        }
        $insert->bindValue(':screenshot', $screenshot, $screenshot === null ? PDO::PARAM_NULL : PDO::PARAM_LOB);
        $insert->execute();
        $db->exec('COMMIT');
        return ['ok' => true, 'id' => $id, 'issueNumber' => null];
    } catch (Throwable $error) {
        $db->exec('ROLLBACK');
        throw $error;
    }
}

function reportExpireImages(PDO $db, int $now): void
{
    $prune = $db->prepare('UPDATE reports SET screenshot = NULL WHERE screenshot IS NOT NULL AND received_at <= ?');
    $prune->bindValue(1, $now - REPORT_IMAGE_RETENTION_SECONDS, PDO::PARAM_INT);
    $prune->execute();
}

function reportImage(PDO $db, string $id): string
{
    reportExpireImages($db, time());
    $statement = $db->prepare('SELECT screenshot FROM reports WHERE id = ?');
    $statement->execute([$id]);
    $image = $statement->fetchColumn();
    $statement->closeCursor();
    if (!is_string($image) || strlen($image) > REPORT_MAX_IMAGE_BYTES || !reportIsJpeg($image)) {
        reportFail(404, 'Screenshot was not found.');
    }
    return $image;
}

function reportNext(PDO $db): ?array
{
    reportExpireImages($db, time());
    $row = $db->query(
        'SELECT id, title, description, screen, version, mode, theme, viewport, screenshot IS NOT NULL AS hasScreenshot
        FROM reports WHERE issue_number IS NULL ORDER BY sequence LIMIT 1'
    )->fetch();
    if ($row === false) {
        return null;
    }
    $row['hasScreenshot'] = (bool) $row['hasScreenshot'];
    return $row;
}

function reportAck(PDO $db, string $id, int $issueNumber): void
{
    $update = $db->prepare(
        "UPDATE reports SET issue_number = ?, title = '', description = '', screen = '', version = '', mode = '',
            theme = '', viewport = '' WHERE id = ? AND issue_number IS NULL"
    );
    $update->execute([$issueNumber, $id]);
    if ($update->rowCount() === 1) {
        return;
    }
    $find = $db->prepare('SELECT issue_number FROM reports WHERE id = ?');
    $find->execute([$id]);
    $existing = $find->fetchColumn();
    // Release the reader before throwing. An exception trace can retain the
    // statement and block the next connection's write on some PHP versions.
    $find->closeCursor();
    if ($existing === false) {
        reportFail(404, 'Report was not found.');
    }
    if ((int) $existing !== $issueNumber) {
        reportFail(409, 'Report already belongs to a different issue.');
    }
}

function reportHandle(
    array $server,
    string $rawBody,
    callable $getDb,
    callable $verifySession,
    string $workerDigest,
    string $ownerDigest
): array|string {
    $method = $server['REQUEST_METHOD'] ?? '';
    if ($method !== 'POST') {
        reportFail(405, 'Method not allowed.');
    }
    $contentType = strtolower(trim(explode(';', $server['CONTENT_TYPE'] ?? '', 2)[0]));
    if ($contentType !== 'application/json') {
        reportFail(415, 'Send the request as application/json.');
    }
    if (strlen($rawBody) > REPORT_MAX_BODY_BYTES) {
        reportFail(413, 'Report is too large.');
    }
    $body = json_decode($rawBody, true, 16);
    if (!is_array($body) || !is_string($body['action'] ?? null)) {
        reportFail(400, 'Invalid report request.');
    }
    switch ($body['action']) {
        case 'submit':
            $report = reportValidateSubmission($body);
            $user = reportVerifiedUser($server, $verifySession);
            $account = hash('sha256', strtolower($user['id']));
            return reportSubmit($getDb(), $account, $body['id'], $report);
        case 'image':
            reportRequireOwner($server, $verifySession, $ownerDigest);
            if (!reportIsId($body['id'] ?? null)) {
                reportFail(422, 'Invalid report ID.');
            }
            return reportImage($getDb(), $body['id']);
        case 'next':
            reportRequireWorker($server, $workerDigest);
            return ['report' => reportNext($getDb())];
        case 'ack':
            reportRequireWorker($server, $workerDigest);
            if (!reportIsId($body['id'] ?? null) || !is_int($body['issueNumber'] ?? null) || $body['issueNumber'] < 1) {
                reportFail(422, 'Invalid acknowledgement.');
            }
            reportAck($getDb(), $body['id'], $body['issueNumber']);
            return ['ok' => true];
        default:
            reportFail(400, 'Invalid report action.');
    }
}

if (PHP_SAPI !== 'cli') {
    ini_set('display_errors', '0');
    header('Cache-Control: no-store, max-age=0');
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: no-referrer');
    header("Content-Security-Policy: default-src 'none'; sandbox");
    try {
        $rawBody = ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST'
            ? file_get_contents('php://input', false, null, 0, REPORT_MAX_BODY_BYTES + 1)
            : '';
        if ($rawBody === false) {
            reportFail(400, 'Could not read report request.');
        }
        $result = reportHandle(
            $_SERVER,
            $rawBody,
            static fn(): PDO => reportProductionDb($_SERVER),
            'reportVerifySupabaseSession',
            REPORT_WORKER_KEY_DIGEST,
            REPORT_OWNER_DIGEST
        );
    } catch (ReportRequestException $error) {
        http_response_code($error->getCode());
        if ($error->getCode() === 405) {
            header('Allow: POST');
        }
        $result = ['error' => $error->getMessage()];
    } catch (Throwable) {
        http_response_code(503);
        $result = ['error' => 'Bug reporting is temporarily unavailable.'];
    }
    if (is_string($result)) {
        header('Content-Type: image/jpeg');
        header('Content-Length: ' . strlen($result));
        echo $result;
    } else {
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode($result, JSON_INVALID_UTF8_SUBSTITUTE | JSON_UNESCAPED_SLASHES);
    }
}
