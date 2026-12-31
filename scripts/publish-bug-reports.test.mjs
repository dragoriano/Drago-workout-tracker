import assert from 'node:assert/strict';
import test from 'node:test';
import { publishBugReports } from './publish-bug-reports.mjs';

const QUEUE_URL = 'https://lbw-motion.com/dragotracker/bug-reports.php';
const ISSUES_URL = 'https://api.github.com/repos/dragoriano/Drago-workout-tracker/issues';
const BOT = { login: 'github-actions[bot]' };
const REPORT = {
    id: '0123456789abcdef0123456789abcdef',
    title: 'Rest timer never ends',
    description: 'Add a set, then tap Start rest timer.',
    screen: 'Workout',
    version: '2.13.0',
    mode: 'pro',
    theme: 'dark',
    viewport: '390x844',
    hasScreenshot: true,
};

function publish(respond, queueKey = 'test-queue-key') {
    return publishBugReports({
        queueKey,
        githubToken: 'test-github-token',
        fetchImpl: async (url, options) => {
            const headers = new Headers(options.headers);
            assert.equal(options.redirect, 'error');
            assert.ok(options.signal instanceof AbortSignal);
            if (url === QUEUE_URL) {
                assert.equal(headers.get('X-Report-Key'), 'test-queue-key');
                assert.equal(headers.get('Authorization'), null);
                assert.equal(options.method, 'POST');
            } else {
                assert.equal(url.split('?')[0], ISSUES_URL);
                assert.equal(headers.get('X-Report-Key'), null);
                assert.equal(headers.get('Authorization'), 'Bearer test-github-token');
            }
            const body = options.body ? JSON.parse(options.body) : null;
            return respond(url, options.method ?? 'GET', body);
        },
    });
}

test('does no work for an empty or unconfigured queue', async () => {
    const empty = await publish((url, method, body) => {
        assert.equal(url, QUEUE_URL);
        assert.deepEqual(body, { action: 'next' });
        return Response.json({ report: null });
    });
    assert.deepEqual(empty, { status: 'completed', acknowledged: 0 });

    const unconfigured = await publish(() => assert.fail('Unexpected fetch'), '');
    assert.deepEqual(unconfigured, { status: 'unconfigured', acknowledged: 0 });
});

test('allows a missing endpoint before deployment', async () => {
    for (const [status, html] of [[404, false], [200, true]]) {
        const result = await publish(url => {
            assert.equal(url, QUEUE_URL);
            return new Response('Default site page', {
                status, headers: { 'Content-Type': html ? 'text/html; charset=utf-8' : 'text/plain' },
            });
        });
        assert.deepEqual(result, { status: 'unavailable', acknowledged: 0 });
    }
});

test('creates an issue with an owner-only screenshot link, then acknowledges it', async () => {
    const calls = [];
    let pending = REPORT;
    const result = await publish((url, method, body) => {
        if (url === QUEUE_URL && body.action === 'next') {
            calls.push('next');
            return Response.json({ report: pending });
        }
        if (method === 'GET') {
            calls.push('list');
            const params = new URL(url).searchParams;
            assert.equal(params.get('state'), 'all');
            assert.equal(params.get('creator'), BOT.login);
            return Response.json([]);
        }
        if (url === ISSUES_URL) {
            calls.push('create');
            assert.equal(body.title, REPORT.title);
            assert.ok(body.body.startsWith(`<!-- dragotracker-report:${REPORT.id} -->\n`));
            assert.ok(body.body.includes(REPORT.description));
            assert.ok(body.body.includes(`Viewport: ${REPORT.viewport}`));
            assert.ok(body.body.endsWith(`[View private screenshot (owner only)](https://lbw-motion.com/dragotracker/?report-image=${REPORT.id})`));
            assert.doesNotMatch(body.body, /!\[|bug-reports\.php/);
            return Response.json({ number: 42 }, { status: 201 });
        }
        calls.push('ack');
        assert.deepEqual(body, { action: 'ack', id: REPORT.id, issueNumber: 42 });
        pending = null;
        return Response.json({ ok: true });
    });
    assert.deepEqual(calls, ['next', 'list', 'create', 'ack', 'next']);
    assert.deepEqual(result, { status: 'completed', acknowledged: 1 });
});

test('reuses the bot issue after a lost acknowledgement and ignores copied markers', async () => {
    const issues = [];
    let pending = REPORT;
    let created = 0;
    let ackAttempts = 0;
    const respond = (url, method, body) => {
        if (url === QUEUE_URL && body.action === 'next') return Response.json({ report: pending });
        if (method === 'GET') return Response.json(issues);
        if (url === ISSUES_URL) {
            created += 1;
            issues.push({ user: { login: 'other-user' }, body: body.body, number: 10 });
            issues.push({ user: BOT, body: body.body, number: 11, pull_request: {} });
            issues.push({ user: BOT, body: `Different report\n${body.body}`, number: 12 });
            issues.push({ user: BOT, body: body.body, number: 42, state: 'closed' });
            return Response.json({ number: 42 }, { status: 201 });
        }
        assert.deepEqual(body, { action: 'ack', id: REPORT.id, issueNumber: 42 });
        ackAttempts += 1;
        if (ackAttempts === 1) throw new Error('Network disconnected');
        pending = null;
        return Response.json({ ok: true });
    };

    await assert.rejects(publish(respond), /Acknowledge bug report request failed/);
    assert.deepEqual(await publish(respond), { status: 'completed', acknowledged: 1 });
    assert.equal(created, 1);
    assert.equal(ackAttempts, 2);
});

test('does not acknowledge a report when GitHub rejects its creation', async () => {
    const attempted = [];
    await assert.rejects(publish((url, method, body) => {
        attempted.push(body?.action ?? method);
        if (url === QUEUE_URL) return Response.json({ report: REPORT });
        if (method === 'GET') return Response.json([]);
        return Response.json({ error: 'private upstream details' }, { status: 422 });
    }), { message: 'Create GitHub issue failed with HTTP 422.' });
    assert.deepEqual(attempted, ['next', 'GET', 'POST']);
});

test('looks for a prior issue on the next page of recent bot issues', async () => {
    const pages = [];
    let pending = REPORT;
    const result = await publish((url, method, body) => {
        if (method === 'GET') {
            const page = new URL(url).searchParams.get('page');
            pages.push(page);
            if (page === '1') return Response.json(Array.from({ length: 100 }, () => ({ user: BOT })));
            return Response.json([{
                user: BOT, number: 42, body: `<!-- dragotracker-report:${REPORT.id} -->\n\nPreviously created`,
            }]);
        }
        assert.equal(url, QUEUE_URL);
        if (body.action === 'next') return Response.json({ report: pending });
        assert.deepEqual(body, { action: 'ack', id: REPORT.id, issueNumber: 42 });
        pending = null;
        return Response.json({ ok: true });
    });
    assert.deepEqual(pages, ['1', '2']);
    assert.deepEqual(result, { status: 'completed', acknowledged: 1 });
});

test('fails safely on an unauthorized queue, malformed JSON or an invalid report id', async () => {
    await assert.rejects(publish(() => new Response('test-queue-key', { status: 403 })), {
        message: 'Read bug report queue failed with HTTP 403.',
    });
    await assert.rejects(publish(() => new Response('malformed JSON')), {
        message: 'Read bug report queue returned invalid JSON.',
    });
    await assert.rejects(publish(() => Response.json({ report: { ...REPORT, id: '../bad-id' } })), {
        message: 'Bug report queue returned an invalid report.',
    });
});

test('keeps submitted Markdown, HTML and metadata in inert text blocks', async () => {
    const untrusted = {
        ...REPORT,
        title: '@someone #123\n![click](https://example.test)',
        description: '@everyone\r\n```\r\n````\r\n<script>evil()</script>\r\n[link](https://example.test)',
        screen: 'Settings\r\n```\r\n@someone',
        hasScreenshot: false,
    };
    let pending = untrusted;
    await publish((url, method, body) => {
        if (method === 'GET') return Response.json([]);
        if (url === QUEUE_URL && body.action === 'next') return Response.json({ report: pending });
        if (url === QUEUE_URL) {
            pending = null;
            return Response.json({ ok: true });
        }
        assert.doesNotMatch(body.title, /[@#\r\n]|\[/);
        assert.doesNotMatch(body.body, /@|\r|\?report-image=|\?image=/);
        assert.match(body.body, /\n`````\n＠everyone\n```\n````\n<script>evil\(\)<\/script>\n\[link\]\(https:\/\/example\.test\)\n`````\n/);
        assert.match(body.body, /\n````\nScreen: Settings ``` ＠someone\n[\s\S]*\n````$/);
        return Response.json({ number: 42 }, { status: 201 });
    });
});

test('stops after five reports and scans recent issues once per run', async () => {
    let ackCount = 0;
    let listCount = 0;
    let nextCount = 0;
    const result = await publish((url, method, body) => {
        if (url === QUEUE_URL && body.action === 'next') {
            nextCount += 1;
            return Response.json({ report: { ...REPORT, id: String(nextCount).padStart(32, '0') } });
        }
        if (method === 'GET') {
            listCount += 1;
            return Response.json([]);
        }
        if (url === ISSUES_URL) return Response.json({ number: nextCount }, { status: 201 });
        ackCount += 1;
        assert.equal(body.issueNumber, ackCount);
        return Response.json({ ok: true });
    });
    assert.deepEqual(result, { status: 'completed', acknowledged: 5 });
    assert.equal(nextCount, 5);
    assert.equal(listCount, 1);
    assert.equal(ackCount, 5);
});
