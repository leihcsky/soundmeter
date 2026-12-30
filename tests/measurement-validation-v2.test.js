const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function read(rel) {
    return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function parseCsv(text) {
    const lines = text.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    const headers = lines[0].split(',');
    return lines.slice(1).map((line) => {
        const cells = line.split(',');
        const row = {};
        headers.forEach((header, i) => {
            row[header] = cells[i];
        });
        return row;
    });
}

function tableRows(html, id) {
    const start = html.indexOf(`id="${id}"`);
    assert.ok(start >= 0, `missing table ${id}`);
    const end = html.indexOf('</table>', start);
    const table = html.slice(start, end);
    const body = table.slice(table.indexOf('<tbody>'));
    return [...body.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((match) =>
        [...match[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((cell) => cell[1].trim())
    );
}

const DATASETS = [
    ['dsp-verification.csv', 40],
    ['browser-comparison.csv', 6],
    ['continuous-measurement.csv', 6],
    ['startup-stability.csv', 5]
];

const PAGES = [
    'validation.html',
    'accuracy.html',
    'methodology.html',
    'blog/online-decibel-meter-accuracy-test.html',
    'changelog.html'
];

test('public validation CSVs are byte-for-byte copies of the supplied datasets', () => {
    for (const [name, count] of DATASETS) {
        const source = fs.readFileSync(path.join(ROOT, 'docs/measurement-validation-v2', name));
        const published = fs.readFileSync(path.join(ROOT, 'data/validation', `2026-12-${name}`));
        assert.ok(source.equals(published), `${name} differs from its source`);
        assert.equal(parseCsv(published.toString('utf8')).length, count);
    }
});

test('validation page exposes the four stable sections and public downloads', () => {
    const html = read('validation.html');
    for (const id of ['digital-signal-verification', 'cross-browser-comparison', 'continuous-measurement', 'startup-stability']) {
        assert.equal((html.match(new RegExp(`id="${id}"`, 'g')) || []).length, 1, id);
        assert.match(html, new RegExp(`href="#${id}"`));
    }
    for (const [name] of DATASETS) {
        assert.match(html, new RegExp(`href="/data/validation/2026-12-${name}"`));
    }
    assert.ok(html.indexOf('Published field comparisons') < html.indexOf('id="digital-signal-verification"'));
    assert.ok(html.indexOf('id="startup-stability"') < html.indexOf('Protocol (SOP)'));
    assert.match(html, /data\/validation\/2026-12-field-comparison\.csv/);
    assert.match(html, /That figure describes the digital calculation only/);
    assert.match(html, /Agreement between browsers does not establish absolute accuracy/);
    assert.match(html, /do not constitute a certification or an endorsement by NIOSH/);
    assert.match(html, /Firefox 146\.0/);
    assert.match(html, /162\.0, compared with 146\.0 earlier/);
    assert.match(html, /36\.011 seconds/);
    assert.match(html, /35\.200 seconds/);
});

test('validation tables match the CSV readings', () => {
    const html = read('validation.html');
    const dsp = parseCsv(read('data/validation/2026-12-dsp-verification.csv'));
    assert.equal(dsp.filter((row) => row.result === 'PASS').length, 40);
    assert.equal(dsp.filter((row) => row.browser === 'Chrome').length, 20);
    assert.equal(dsp.filter((row) => row.browser === 'Firefox').length, 20);

    const frequency = tableRows(html, 'frequency-response-table');
    const tones = [
        ['100 Hz', '100 Hz sine'],
        ['500 Hz', '500 Hz sine'],
        ['1,000 Hz', '1000 Hz sine'],
        ['4,000 Hz', '4000 Hz sine'],
        ['8,000 Hz', '8000 Hz sine']
    ];
    assert.equal(frequency.length, tones.length);
    tones.forEach(([label, signal], index) => {
        const low = dsp.find((row) => row.browser === 'Chrome' && row.signal === signal && row.rate_hz === '44100');
        const high = dsp.find((row) => row.browser === 'Chrome' && row.signal === signal && row.rate_hz === '48000');
        assert.deepEqual(frequency[index], [label, low.absolute_difference_db, high.absolute_difference_db, low.tolerance_db]);
        assert.match(html, new RegExp(`>${low.absolute_difference_db} dB<`));
        assert.match(html, new RegExp(`>${high.absolute_difference_db} dB<`));
    });

    const browser = parseCsv(read('data/validation/2026-12-browser-comparison.csv'));
    const browserRows = tableRows(html, 'cross-browser-table');
    browser.forEach((row, index) => {
        assert.equal(row.stage, 'before_warmup');
        assert.deepEqual(browserRows[index], [
            row.id,
            row.browser_reported,
            row.scene,
            row.niosh_laeq_dba,
            row.website_avg_dba,
            `+${row.difference_db}`
        ]);
        assert.match(html, new RegExp(`data-run="${row.id}"[\\s\\S]*?\\+${row.difference_db} dB`));
    });

    const continuous = parseCsv(read('data/validation/2026-12-continuous-measurement.csv'));
    const continuousRows = tableRows(html, 'continuous-measurement-table');
    const rounds = { initial: 'Initial', reset_1: 'First reset', reset_2: 'Second reset' };
    continuous.forEach((row, index) => {
        assert.deepEqual(continuousRows[index], [
            row.id,
            row.browser,
            rounds[row.stage],
            row.niosh_laeq_dba,
            row.website_avg_dba,
            row.difference_db
        ]);
        assert.match(html, new RegExp(`data-run="${row.id}"[\\s\\S]*?>${row.difference_db} dB<`));
    });
    assert.equal(continuous.find((row) => row.id === 'E3').valid_audio_s, '36.011');
    assert.equal(continuous.find((row) => row.id === 'E6').valid_audio_s, '35.200');
    for (const id of ['E1', 'E2', 'E4', 'E5']) {
        assert.equal(continuous.find((row) => row.id === id).valid_audio_s, '');
    }

    const startup = parseCsv(read('data/validation/2026-12-startup-stability.csv'));
    const startupRows = tableRows(html, 'startup-stability-table');
    startup.forEach((row, index) => {
        const shown = startupRows[index][1].replace('−', '-');
        assert.equal(Number(shown), Number(row.reported_min_db));
    });
});

test('chart bar widths follow the published differences', () => {
    const html = read('validation.html');
    const widths = [...html.matchAll(/class="mv2-fill mv2-fill-[ab]" style="width:([\d.]+)%"><\/div><\/div><span class="mv2-value">([+−-]?[\d.]+) dB/g)];
    assert.equal(widths.length, 22);
    const scales = [
        ...Array(10).fill(0.3),
        ...Array(6).fill(15),
        ...Array(6).fill(10)
    ];
    widths.forEach((match, index) => {
        const value = Number(match[2].replace('+', '').replace('−', '-'));
        const expected = (value / scales[index]) * 100;
        assert.ok(Math.abs(Number(match[1]) - expected) < 0.02, `${match[2]} width ${match[1]}`);
    });
});

test('updated pages link to the new anchors and keep internal docs private', () => {
    const validation = read('validation.html');
    const methodology = read('methodology.html');
    assert.match(methodology, /id="digital-reference-checks"/);
    assert.ok(methodology.indexOf('id="digital-reference-checks"') < methodology.indexOf('Online Hearing Test'));

    for (const page of PAGES) {
        const html = read(page);
        assert.doesNotMatch(html, /docs\/measurement-validation-v2/);
        assert.match(html, /style\.css\?v=20261222p4b4/);
        const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
        assert.equal(new Set(ids).size, ids.length, `${page} has duplicate ids`);
        for (const match of html.matchAll(/href="([^"]+)"/g)) {
            const href = match[1];
            if (/^(https?:|mailto:|tel:)/.test(href)) continue;
            const [target, anchor] = href.split('#');
            if (!anchor) continue;
            let targetFile = page;
            if (target) {
                const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(page), target.replace(/^\//, target.startsWith('/') ? '' : '')));
                const candidate = target.startsWith('/') ? target.slice(1) : resolved;
                if (candidate.endsWith('.html')) targetFile = candidate;
                else continue;
            }
            const targetHtml = targetFile === page ? html : (fs.existsSync(path.join(ROOT, targetFile)) ? read(targetFile) : null);
            if (!targetFile.endsWith('.html') || targetHtml == null) continue;
            if (!['validation.html', 'methodology.html'].includes(targetFile)) continue;
            assert.match(targetHtml, new RegExp(`id="${anchor}"`), `${page} -> ${href}`);
        }
    }

    assert.match(read('accuracy.html'), /Can different browsers give different readings\?/);
    assert.match(read('accuracy.html'), /10\.4 dB above the phone reading in Chrome and 14\.7 dB above it in Firefox/);
    assert.match(read('changelog.html'), /Microphone startup and measurement checks/);
    assert.match(read('blog/online-decibel-meter-accuracy-test.html'), /Follow-up in December 2026/);
    assert.match(validation, /id="digital-signal-verification"/);
});

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function toIsoDate(visible) {
    const match = visible.match(/^([A-Z][a-z]+) (\d{1,2}), (\d{4})$/);
    assert.ok(match, `unrecognized date ${visible}`);
    const month = MONTHS.indexOf(match[1]) + 1;
    assert.ok(month > 0, `unknown month ${match[1]}`);
    return `${match[3]}-${String(month).padStart(2, '0')}-${String(match[2]).padStart(2, '0')}`;
}

test('article keeps publication date and sitemap tracks editorial changes separately from releases', () => {
    const article = read('blog/online-decibel-meter-accuracy-test.html');
    assert.match(article, /"datePublished": "2026-12-22"/);
    assert.match(article, /Published December 22, 2026/);
    assert.match(article, /Tested December 22, 2026/);
    assert.match(article, /<strong class="text-gray-900">Published:<\/strong> December 22, 2026/);
    assert.match(article, /<strong class="text-gray-900">Tested:<\/strong> December 22, 2026/);
    assert.ok(article.indexOf('Follow-up in December 2026') < article.indexOf('Related Articles'));

    const modified = article.match(/"dateModified": "(\d{4}-\d{2}-\d{2})"/);
    assert.ok(modified, 'article dateModified is missing');
    const editorialDate = modified[1];
    assert.ok(editorialDate >= '2026-12-22', 'dateModified must not precede datePublished');

    const visible = article.match(/Published December 22, 2026 · Updated ([A-Z][a-z]+ \d{1,2}, \d{4}) · Tested December 22, 2026/);
    assert.ok(visible, 'visible Updated date is missing');
    assert.equal(toIsoDate(visible[1]), editorialDate);

    const about = article.match(/<strong class="text-gray-900">Updated:<\/strong> ([A-Z][a-z]+ \d{1,2}, \d{4})/);
    assert.ok(about, 'About This Guide Updated date is missing');
    assert.equal(toIsoDate(about[1]), editorialDate);

    const changelog = read('changelog.html');
    const latest = changelog.match(/<h2 class="text-xl font-bold text-gray-900">(\d{4}-\d{2}-\d{2})<\/h2>/);
    assert.ok(latest, 'latest changelog date is missing');
    assert.equal(latest[1], '2026-12-29');
    assert.match(changelog, /<h2 class="text-xl font-bold text-gray-900">2026-12-24<\/h2>/);
    assert.match(changelog, /<h2 class="text-xl font-bold text-gray-900">2026-12-22<\/h2>/);

    const sitemap = read('sitemap.xml');
    for (const loc of ['methodology', 'changelog', 'accuracy', 'validation', 'blog/online-decibel-meter-accuracy-test',
        'blog/', 'blog/microphone-input-volume-decibel-readings', 'blog/why-sound-meter-readings-differ']) {
        const entry = sitemap.match(new RegExp(`https://realtimesoundmeter\\.org/${loc}</loc>\\s*<lastmod>(\\d{4}-\\d{2}-\\d{2})</lastmod>`));
        assert.ok(entry, `sitemap lastmod missing for ${loc}`);
        if (loc.startsWith('blog/') && loc !== 'blog/' && loc !== 'blog/online-decibel-meter-accuracy-test') {
            const html = read(loc + '.html');
            assert.match(html, /"datePublished": "2026-12-29"/);
            assert.ok(html.includes('two identical HP OmniBook X laptops running the same operating system version'));
            assert.match(html, /7 dB .*all five/);
            assert.match(html, /Updated December 30, 2026/);
            assert.match(html, /"dateModified": "2026-12-30"/);
            assert.equal(entry[1], '2026-12-30', loc);
            continue;
        }
        assert.equal(entry[1], loc === 'methodology' ? '2026-12-24' : loc === 'changelog' ? latest[1] : editorialDate, `${loc} lastmod`);
    }
    assert.doesNotMatch(sitemap, /2026-12-dsp-verification|measurement-validation-v2/);
});

test('Cloudflare Pages blocks internal docs and tests without blocking public data', () => {
    const routes = JSON.parse(read('_routes.json'));
    assert.equal(routes.version, 1);
    for (const rule of ['/docs', '/docs/*', '/tests', '/tests/*']) {
        assert.ok(routes.include.includes(rule), rule);
    }
    assert.deepEqual(routes.exclude, []);
    assert.equal(routes.include.includes('/*'), false);

    const middleware = read('functions/_middleware.js');
    assert.match(middleware, /export async function onRequest\(context\)/);
    assert.match(middleware, /status: 404/);
    assert.match(middleware, /return context\.next\(\)/);
    assert.equal(fs.existsSync(path.join(ROOT, '404.html')), false);
});
