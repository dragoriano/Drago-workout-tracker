<?php
declare(strict_types=1);

require __DIR__ . '/../public/bug-reports.php';

function check(bool $condition, string $message): void
{
    if (!$condition) {
        throw new RuntimeException($message);
    }
}

function rejectsReport(int $status, callable $request): void
{
    try {
        $request();
    } catch (ReportRequestException $error) {
        check($error->getCode() === $status, "Expected HTTP $status, received " . $error->getCode());
        return;
    }
    throw new RuntimeException("Expected HTTP $status.");
}

$file = tempnam(sys_get_temp_dir(), 'drago-report-test-');
check(is_string($file), 'Temporary SQLite file is required.');
try {
    $getDb = static fn(): PDO => reportOpenDb($file);
    $uid = 'd7d75b46-33f7-4ae8-8f21-b67ee6ae77ea';
    $otherUid = '97513a8f-2ead-4cf7-aeca-5a6bf33f450a';
    $ownerUid = '964d6d5d-5202-4ac0-8d18-af863799ec03';
    $ownerDigest = hash('sha256', 'owner@reports.test');
    $verifySession = static function (string $token, string $apiKey) use ($uid, $otherUid, $ownerUid): ?array {
        if ($apiKey !== 'test-public-key' || $token === 'invalid.test.signature') {
            return null;
        }
        $owner = str_starts_with($token, 'owner');
        return [
            'id' => $owner ? $ownerUid : ($token === 'other.test.signature' ? $otherUid : $uid),
            'email' => $owner ? 'Owner@reports.test' : 'unneeded@reports.test',
            'email_confirmed_at' => $token === 'owner-unverified.test.signature' ? null : '2025-01-01T00:00:00Z',
            'is_anonymous' => $token === 'anonymous.test.signature',
            'app_metadata' => ['provider' => $token === 'email.test.signature' ? 'email' : 'google'],
        ];
    };
    $workerKey = str_repeat('key-', 10);
    $workerDigest = hash('sha256', $workerKey);
    $post = static function (array|string $body, array $headers = [], ?string $imageDigest = null) use (
        $getDb,
        $verifySession,
        $workerDigest,
        $ownerDigest
    ): array|string {
        return reportHandle(
            $headers + ['REQUEST_METHOD' => 'POST', 'CONTENT_TYPE' => 'application/json; charset=utf-8'],
            is_string($body) ? $body : json_encode($body, JSON_THROW_ON_ERROR),
            $getDb,
            $verifySession,
            $workerDigest,
            $imageDigest ?? $ownerDigest
        );
    };
    $headers = [
        'HTTP_X_REPORT_SESSION' => 'signed.test.signature',
        'HTTP_X_REPORT_APIKEY' => 'test-public-key',
    ];
    $worker = ['HTTP_X_REPORT_KEY' => $workerKey];
    $ownerHeaders = array_replace($headers, ['HTTP_X_REPORT_SESSION' => 'owner.test.signature']);
    $unverifiedOwner = array_replace($headers, ['HTTP_X_REPORT_SESSION' => 'owner-unverified.test.signature']);
    $image = static fn(string $id): string => $post(['action' => 'image', 'id' => $id], $ownerHeaders);
    // A generated 2 × 3 RGB JPEG with a solid green fill.
    $fixture = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpL'
        . 'DAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIy'
        . 'MjIyMjIyMjIyMjIyMjL/wAARCAADAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAA'
        . 'AAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABv/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/ALQAgOP/2Q==';
    $jpeg = base64_decode($fixture, true);
    check(is_string($jpeg) && reportIsJpeg($jpeg), 'Test fixture must be a readable JPEG.');
    $submitted = [
        'action' => 'submit',
        'id' => str_repeat('1', 32),
        'title' => 'Workout prompt gets stuck',
        'description' => "Start a workout.\nThe screen does not update.",
        'screen' => 'Active workout',
        'version' => '1.2.3-beta.1+local',
        'mode' => 'beginner',
        'theme' => 'dark',
        'viewport' => '390x844',
        'screenshot' => 'data:image/jpeg;base64,' . $fixture,
        'consent' => true,
    ];

    rejectsReport(400, static fn() => $post('{'));
    rejectsReport(415, static fn() => $post($submitted, ['CONTENT_TYPE' => 'text/plain']));
    rejectsReport(413, static fn() => $post(str_repeat('x', REPORT_MAX_BODY_BYTES + 1)));
    rejectsReport(401, static fn() => $post($submitted));
    foreach (['invalid', 'anonymous', 'email'] as $type) {
        rejectsReport(401, static fn() => $post(
            $submitted,
            array_replace($headers, ['HTTP_X_REPORT_SESSION' => "$type.test.signature"])
        ));
    }
    rejectsReport(401, static fn() => $post(['action' => 'next'], $headers));
    rejectsReport(401, static fn() => $post(['action' => 'ack'], ['HTTP_X_REPORT_KEY' => str_repeat('x', 40)]));
    check($post(['action' => 'next'], $worker) === ['report' => null], 'A new queue should be empty.');
    foreach ([
        'id' => str_repeat('A', 32),
        'consent' => 'true',
        'title' => str_repeat('å', 101),
        'description' => 'Too short',
        'version' => '1.2.3-01',
        'screen' => 'https://reports.test',
        'mode' => 'advanced',
        'theme' => 'system',
        'viewport' => '0x844',
        'screenshot' => 'data:image/svg+xml;base64,' . base64_encode('<svg/>'),
    ] as $field => $invalid) {
        rejectsReport(422, static fn() => $post(array_replace($submitted, [$field => $invalid]), $headers));
    }
    $oversizedJpeg = str_replace("\xFF\xC0\x00\x11\x08\x00\x03", "\xFF\xC0\x00\x11\x08\x06\x41", $jpeg);
    foreach ([$jpeg . 'tail', '<svg/>', $oversizedJpeg] as $invalidScreenshot) {
        rejectsReport(422, static fn() => $post(
            array_replace($submitted, ['screenshot' => 'data:image/jpeg;base64,' . base64_encode($invalidScreenshot)]),
            $headers
        ));
    }
    rejectsReport(413, static fn() => $post(
        array_replace($submitted, ['screenshot' => 'data:image/jpeg;base64,' . str_repeat('AAAA', 349526)]),
        $headers
    ));

    $accepted = $post($submitted, $headers);
    $serverId = $accepted['id'];
    check($accepted === ['ok' => true, 'id' => $serverId, 'issueNumber' => null], 'Invalid submit response.');
    check(reportIsId($serverId) && $serverId !== $submitted['id'], 'Server must assign a distinct report ID.');
    check($post($submitted, $headers) === $accepted, 'Retry must return the same report ID.');
    $db = $getDb();
    check(
        $db->query('SELECT account_hash FROM reports')->fetchColumn() === hash('sha256', $uid),
        'Queue should store a hash of the account ID.'
    );
    $imageRequest = ['action' => 'image', 'id' => $serverId];
    rejectsReport(405, static fn() => $post(
        $imageRequest,
        $ownerHeaders + ['REQUEST_METHOD' => 'GET', 'QUERY_STRING' => "image=$serverId"]
    ));
    rejectsReport(401, static fn() => $post($imageRequest));
    rejectsReport(401, static fn() => $post($imageRequest, $worker));
    rejectsReport(401, static fn() => $post(
        $imageRequest,
        array_replace($headers, ['HTTP_X_REPORT_SESSION' => 'invalid.test.signature'])
    ));
    rejectsReport(403, static fn() => $post($imageRequest, $headers));
    rejectsReport(403, static fn() => $post($imageRequest, $unverifiedOwner));
    rejectsReport(503, static fn() => $post($imageRequest, $ownerHeaders, 'OWNER_DIGEST_PLACEHOLDER'));
    rejectsReport(422, static fn() => $image('invalid'));
    rejectsReport(404, static fn() => $image($submitted['id']));
    check($image($serverId) === $jpeg, 'The verified owner may view a screenshot before publication.');
    check(
        $post($imageRequest, $ownerHeaders, hash('sha256', $ownerUid)) === $jpeg,
        'Owner configuration may use the account ID digest.'
    );
    $expected = array_intersect_key($submitted, array_flip([
        'title', 'description', 'screen', 'version', 'mode', 'theme', 'viewport',
    ]));
    $next = $post(['action' => 'next'], $worker)['report'];
    check($next == ['id' => $serverId, 'hasScreenshot' => true] + $expected, 'Unexpected worker report fields.');
    check($post(['action' => 'next'], $worker)['report'] === $next, 'Unread acknowledgement must be retryable.');

    $ack = ['action' => 'ack', 'id' => $serverId, 'issueNumber' => 42];
    rejectsReport(422, static fn() => $post(array_replace($ack, ['issueNumber' => '42']), $worker));
    rejectsReport(404, static fn() => $post(array_replace($ack, ['id' => str_repeat('f', 32)]), $worker));
    check($post($ack, $worker) === ['ok' => true], 'Worker must be able to acknowledge a report.');
    check($post($ack, $worker) === ['ok' => true], 'Acknowledgement must be retryable.');
    rejectsReport(409, static fn() => $post(array_replace($ack, ['issueNumber' => 43]), $worker));
    check($post(['action' => 'next'], $worker) === ['report' => null], 'Acknowledged reports should leave the queue.');
    check($post($submitted, $headers)['issueNumber'] === 42, 'Submission retry should include the issue number.');
    check(
        $db->query('SELECT title, description FROM reports')->fetch() === ['title' => '', 'description' => ''],
        'Acknowledgement should clear the private text from the queue.'
    );
    check($image($serverId) === $jpeg, 'The verified owner may view a screenshot after acknowledgement.');
    rejectsReport(403, static fn() => $post($imageRequest, $headers));

    for ($attempt = 2; $attempt <= 5; $attempt++) {
        $post(array_replace($submitted, ['id' => str_repeat((string) $attempt, 32), 'screenshot' => null]), $headers);
    }
    rejectsReport(429, static fn() => $post(
        array_replace($submitted, ['id' => str_repeat('6', 32), 'screenshot' => null]),
        $headers
    ));
    check($post($submitted, $headers)['issueNumber'] === 42, 'Rate limits must permit known retries.');
    $otherHeaders = array_replace($headers, ['HTTP_X_REPORT_SESSION' => 'other.test.signature']);
    $other = $post(array_replace($submitted, ['screenshot' => null]), $otherHeaders);
    check($other['id'] !== $serverId, 'Submission IDs must be scoped to the verified account.');
    $nextWithoutScreenshot = $post(['action' => 'next'], $worker)['report'];
    check($nextWithoutScreenshot['hasScreenshot'] === false, 'Reports may omit the screenshot.');
    check($nextWithoutScreenshot['id'] !== $other['id'], 'The worker must read the oldest pending report first.');
    rejectsReport(404, static fn() => $image($nextWithoutScreenshot['id']));

    $age = $db->prepare('UPDATE reports SET received_at = ? WHERE id = ?');
    $age->execute([time() - REPORT_IMAGE_RETENTION_SECONDS, $serverId]);
    rejectsReport(404, static fn() => $image($serverId));
    check(
        (int) $db->query('SELECT COUNT(*) FROM reports WHERE screenshot IS NOT NULL')->fetchColumn() === 0,
        'Expiry should remove the image from storage.'
    );
    unset($age);

    echo "Bug report queue tests passed.\n";
} finally {
    unset($db);
    unlink($file);
}
