import { pathToFileURL } from 'node:url';

const QUEUE_URL = 'https://lbw-motion.com/dragotracker/bug-reports.php';
const SCREENSHOT_VIEW_URL = 'https://lbw-motion.com/dragotracker/';
const ISSUES_URL = 'https://api.github.com/repos/dragoriano/Drago-workout-tracker/issues';
const BOT_LOGIN = 'github-actions[bot]';
const BATCH_SIZE = 5;
const ISSUES_PER_PAGE = 100;
const ISSUE_PAGES = 3;
const REQUEST_TIMEOUT_MS = 12_000;
const REPORT_ID = /^[0-9a-f]{32}$/;
const ISSUE_MARKER = /^<!-- dragotracker-report:([0-9a-f]{32}) -->\r?\n/;

class PublishError extends Error {}

async function requestJson(fetchImpl, url, options, operation, allowMissing = false) {
    let response;
    try {
        response = await fetchImpl(url, {
            ...options,
            redirect: 'error',
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
    } catch {
        throw new PublishError(`${operation} request failed.`);
    }

    const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
    const isHtml = contentType === 'text/html' || contentType === 'application/xhtml+xml';
    if (allowMissing && (response.status === 404 || (response.ok && isHtml))) {
        await response.body?.cancel();
        return { unavailable: true };
    }

    if (!response.ok) {
        await response.body?.cancel();
        throw new PublishError(`${operation} failed with HTTP ${response.status}.`);
    }

    try {
        return { data: await response.json() };
    } catch {
        throw new PublishError(`${operation} returned invalid JSON.`);
    }
}

function validatedReport(data) {
    if (data?.report === null) return null;

    const report = data?.report;
    if (typeof report?.id !== 'string' || !REPORT_ID.test(report.id)
        || typeof report.title !== 'string' || typeof report.description !== 'string'
        || typeof report.hasScreenshot !== 'boolean') {
        throw new PublishError('Bug report queue returned an invalid report.');
    }
    return report;
}

function cleanText(value, maxLength) {
    if (typeof value !== 'string') return '';
    return value.slice(0, maxLength)
        .replace(/\r\n?/g, '\n')
        .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '')
        .replace(/@/g, '＠')
        .replace(/#/g, '＃')
        .trim();
}

function markdownTextBlock(value) {
    // The opening fence must be longer than any run of backticks inside the report.
    const fenceLength = (value.match(/`{3,}/g) ?? []).reduce(
        (length, match) => Math.max(length, match.length + 1), 3,
    );
    const fence = '`'.repeat(fenceLength);
    return `${fence}\n${value}\n${fence}`;
}

function issueFor(report) {
    // Neutralize Markdown control characters in the plain-text issue title.
    const title = cleanText(report.title, 100).replace(/\s+/g, ' ')
        .replace(/[!()[\]*_`~\\<>&]/g, char => String.fromCharCode(char.charCodeAt(0) + 0xfee0))
        || 'App bug report';
    const environment = [
        ['Screen', report.screen, 50],
        ['App version', report.version, 50],
        ['Mode', report.mode, 25],
        ['Theme', report.theme, 25],
        ['Viewport', report.viewport, 25],
    ].map(([label, value, maxLength]) => `${label}: ${cleanText(value, maxLength).replace(/\s+/g, ' ') || 'Unknown'}`);
    const body = [
        `<!-- dragotracker-report:${report.id} -->`,
        '### Description',
        markdownTextBlock(cleanText(report.description, 3000)),
        '### App details',
        markdownTextBlock(environment.join('\n')),
    ];
    if (report.hasScreenshot) {
        body.push(`[View private screenshot (owner only)](${SCREENSHOT_VIEW_URL}?report-image=${report.id})`);
    }
    return { title, body: body.join('\n\n') };
}

function isIssueNumber(value) {
    return Number.isSafeInteger(value) && value > 0;
}

async function recentPublishedReports(fetchImpl, headers) {
    const published = new Map();
    for (let page = 1; page <= ISSUE_PAGES; page += 1) {
        const query = new URLSearchParams({
            state: 'all',
            creator: BOT_LOGIN,
            sort: 'created',
            direction: 'desc',
            per_page: String(ISSUES_PER_PAGE),
            page: String(page),
        });
        const { data: issues } = await requestJson(fetchImpl, `${ISSUES_URL}?${query}`, { headers }, 'List GitHub issues');
        if (!Array.isArray(issues)) throw new PublishError('GitHub returned an invalid issue list.');

        for (const issue of issues) {
            if (issue?.pull_request || issue?.user?.login !== BOT_LOGIN
                || !isIssueNumber(issue.number) || typeof issue.body !== 'string') continue;

            const match = issue.body.match(ISSUE_MARKER);
            if (match && !published.has(match[1])) published.set(match[1], issue.number);
        }
        if (issues.length < ISSUES_PER_PAGE) break;
    }
    return published;
}

export async function publishBugReports({ fetchImpl = fetch, queueKey, githubToken }) {
    if (!queueKey) return { status: 'unconfigured', acknowledged: 0 };
    if (!githubToken) throw new PublishError('GITHUB_TOKEN is required to publish bug reports.');

    const githubHeaders = {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${githubToken}`,
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
    };
    const queueHeaders = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Report-Key': queueKey,
    };
    let published;
    let acknowledged = 0;

    while (acknowledged < BATCH_SIZE) {
        const next = await requestJson(fetchImpl, QUEUE_URL, {
            method: 'POST', headers: queueHeaders, body: JSON.stringify({ action: 'next' }),
        }, 'Read bug report queue', acknowledged === 0);
        if (next.unavailable) return { status: 'unavailable', acknowledged };

        const report = validatedReport(next.data);
        if (report === null) break;

        published ??= await recentPublishedReports(fetchImpl, githubHeaders);
        let issueNumber = published.get(report.id);
        if (issueNumber === undefined) {
            const { data: issue } = await requestJson(fetchImpl, ISSUES_URL, {
                method: 'POST', headers: githubHeaders, body: JSON.stringify(issueFor(report)),
            }, 'Create GitHub issue');
            if (!isIssueNumber(issue?.number)) throw new PublishError('GitHub returned an invalid issue number.');
            issueNumber = issue.number;
            published.set(report.id, issueNumber);
        }

        const { data: ack } = await requestJson(fetchImpl, QUEUE_URL, {
            method: 'POST', headers: queueHeaders,
            body: JSON.stringify({ action: 'ack', id: report.id, issueNumber }),
        }, 'Acknowledge bug report');
        if (ack?.ok !== true) throw new PublishError('Bug report queue declined the acknowledgement.');
        acknowledged += 1;
    }

    return { status: 'completed', acknowledged };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        const result = await publishBugReports({
            queueKey: process.env.BUG_REPORT_QUEUE_KEY,
            githubToken: process.env.GITHUB_TOKEN,
        });
        if (result.status === 'unconfigured') console.log('Bug report queue key is not configured.');
        else if (result.status === 'unavailable') console.log('Bug report queue endpoint is unavailable.');
        else console.log(`Acknowledged ${result.acknowledged} bug report(s).`);
    } catch (error) {
        console.error(error instanceof PublishError ? error.message : 'Bug report publishing failed.');
        process.exitCode = 1;
    }
}
