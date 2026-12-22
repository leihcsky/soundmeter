const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');

function read(rel) {
    return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function sha256(rel) {
    return crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex');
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

test('published field CSVs match the source measurement files', () => {
    assert.equal(
        sha256('data/validation/2026-12-field-comparison.csv'),
        sha256('docs/measurement-content/measurement-results.csv')
    );
    assert.equal(
        sha256('data/validation/2026-12-device-information.csv'),
        sha256('docs/measurement-content/device-information.csv')
    );
});

test('six field rows total 300 seconds and reproduce the reported differences', () => {
    const rows = parseCsv(read('data/validation/2026-12-field-comparison.csv'));
    assert.equal(rows.length, 6);
    const seconds = rows.reduce((sum, row) => sum + Number(row.duration_s), 0);
    assert.equal(seconds, 300);

    let absSum = 0;
    let withinThree = 0;
    for (const row of rows) {
        const website = Number(row.website_avg_leq_dba);
        const niosh = Number(row.niosh_laeq_dba);
        const diff = Number(row.website_minus_niosh_db);
        assert.equal(Number((website - niosh).toFixed(1)), diff);
        absSum += Math.abs(diff);
        if (Math.abs(diff) <= 3) withinThree += 1;
        assert.equal(row.abnormal_jumps_observed, 'no');
        assert.equal(row.test_date, '2026-12-22');
    }
    assert.equal(Number(absSum.toFixed(1)), 14.6);
    assert.equal(Number((absSum / 6).toFixed(2)), 2.43);
    assert.equal(withinThree, 5);
});

test('article table and chart use the six published readings', () => {
    const html = read('blog/online-decibel-meter-accuracy-test.html');
    const rows = parseCsv(read('data/validation/2026-12-field-comparison.csv'));
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
    assert.match(html, /<title>Online Decibel Meter Accuracy Test \| 6 Real-World Comparisons<\/title>/);
    assert.match(html, /rel="canonical" href="https:\/\/realtimesoundmeter\.org\/blog\/online-decibel-meter-accuracy-test"/);
    assert.doesNotMatch(html, /<img[^>]+(?:test|setup|photo|screenshot)/i);
    assert.doesNotMatch(html, /placeholder/i);

    for (const row of rows) {
        assert.match(html, new RegExp(row.scenario.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
        assert.match(html, new RegExp(`>${row.niosh_laeq_dba}<`));
        assert.match(html, new RegExp(`>${row.website_avg_leq_dba}<`));
        const signed = Number(row.website_minus_niosh_db) > 0
            ? `\\+${row.website_minus_niosh_db}`
            : row.website_minus_niosh_db;
        assert.match(html, new RegExp(signed));
    }
    assert.match(html, /mean absolute difference was 2\.43 dB/);
    assert.match(html, /no certification or endorsement from NIOSH/);
    assert.equal((html.match(/Download the six readings/g) || []).length, 1);
    assert.match(html, /G-VBFVZM0MP6/);
    assert.match(html, /Published December 22, 2026/);
    assert.match(html, /"datePublished": "2026-12-22"/);
});

test('changelog uses the publication date and live links without draft copy', () => {
    const html = read('changelog.html');
    assert.match(html, /<h2 class="text-xl font-bold text-gray-900">2026-12-22<\/h2>/);
    assert.doesNotMatch(html, /Pending publication|Draft — publication date not set|next public release|After public release/);
    assert.match(html, /blog\/online-decibel-meter-accuracy-test\.html/);
    assert.match(html, /href="accuracy\.html"/);
    assert.match(html, /href="methodology\.html"/);
    assert.match(html, /href="validation\.html"/);
});

test('sixteen homepages add only the specified comparison link', () => {
    const pages = {
        'index.html': 'See our six sound meter comparisons',
        'cn/index.html': '查看六组分贝计实测对比（英文）',
        'ar/index.html': 'اطّلع على نتائج ست مقارنات لمقياس الصوت (بالإنجليزية)',
        'de/index.html': 'Sechs Schallpegelmessungen im Vergleich (Englisch)',
        'el/index.html': 'Δείτε έξι συγκρίσεις μετρήσεων ήχου (στα αγγλικά)',
        'es/index.html': 'Ver seis comparaciones de mediciones de sonido (en inglés)',
        'fr/index.html': 'Voir six comparaisons de niveaux sonores (en anglais)',
        'hu/index.html': 'Hat zajszintmérés összehasonlítása (angolul)',
        'id/index.html': 'Lihat enam perbandingan pengukuran suara (bahasa Inggris)',
        'it/index.html': 'Confronta sei misurazioni sonore (in inglese)',
        'ja/index.html': '6つの騒音測定結果を比較する（英語）',
        'ko/index.html': '소음 측정 결과 6건 비교 보기 (영어)',
        'pt/index.html': 'Ver seis comparações de medições de som (em inglês)',
        'ru/index.html': 'Сравнить шесть измерений уровня звука (на английском)',
        'sv/index.html': 'Se sex jämförelser av ljudnivåer (på engelska)',
        'tr/index.html': 'Altı ses ölçümü karşılaştırmasını inceleyin (İngilizce)',
    };

    for (const [file, anchor] of Object.entries(pages)) {
        const html = read(file);
        const matches = html.split(anchor).length - 1;
        assert.equal(matches, 1, `${file} should contain the comparison anchor once`);
        assert.match(html, /online-decibel-meter-accuracy-test\.html/);
    }
});

test('sitemap lists the new article once', () => {
    const xml = read('sitemap.xml');
    const matches = xml.split('https://realtimesoundmeter.org/blog/online-decibel-meter-accuracy-test').length - 1;
    assert.equal(matches, 1);
});
