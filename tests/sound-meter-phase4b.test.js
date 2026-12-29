'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
// Production snapshot before this release. Pin the SHA so post-merge CI
// does not compare master against itself after origin/master moves.
const PRODUCTION_SEO_BASELINE = 'a100fc9691adae7c14bccce982ace233c1accee2';
const PAGES = [
    { lang: 'English', file: 'index.html', page: '/' },
    { lang: 'Arabic', file: 'ar/index.html', page: '/ar/' },
    { lang: 'Chinese', file: 'cn/index.html', page: '/cn/' },
    { lang: 'German', file: 'de/index.html', page: '/de/' },
    { lang: 'Greek', file: 'el/index.html', page: '/el/' },
    { lang: 'Spanish', file: 'es/index.html', page: '/es/' },
    { lang: 'French', file: 'fr/index.html', page: '/fr/' },
    { lang: 'Hungarian', file: 'hu/index.html', page: '/hu/' },
    { lang: 'Indonesian', file: 'id/index.html', page: '/id/' },
    { lang: 'Italian', file: 'it/index.html', page: '/it/' },
    { lang: 'Japanese', file: 'ja/index.html', page: '/ja/' },
    { lang: 'Korean', file: 'ko/index.html', page: '/ko/' },
    { lang: 'Portuguese', file: 'pt/index.html', page: '/pt/' },
    { lang: 'Russian', file: 'ru/index.html', page: '/ru/' },
    { lang: 'Swedish', file: 'sv/index.html', page: '/sv/' },
    { lang: 'Turkish', file: 'tr/index.html', page: '/tr/' }
];

const I18N_KEYS = [
    'dialogCancel',
    'dialogContinue',
    'dialogConfirmCalibrationTitle',
    'resetMeasurementsTitle',
    'resetMeasurementsBody',
    'resetMeasurementsConfirm',
    'resetCalibrationTitle',
    'resetCalibrationBody',
    'resetCalibrationConfirm',
    'resetCalibrationClearsStats',
    'toastMeasurementsReset',
    'toastCalibrationRestored'
];

function makeEl(id) {
    const classes = new Set();
    const listeners = {};
    return {
        id,
        textContent: '',
        innerHTML: '',
        disabled: false,
        className: '',
        style: {},
        open: false,
        classList: {
            add(name) { classes.add(name); },
            remove() { Array.from(arguments).forEach((name) => classes.delete(name)); },
            toggle() {},
            contains(name) { return classes.has(name); }
        },
        addEventListener(type, fn) {
            listeners[type] = listeners[type] || [];
            listeners[type].push(fn);
        },
        removeEventListener(type, fn) {
            listeners[type] = (listeners[type] || []).filter((item) => item !== fn);
        },
        querySelector() { return { className: '', textContent: '' }; },
        appendChild() {},
        setAttribute(name, value) { this[name] = value; },
        focus() { this.focused = true; },
        showModal() { this.open = true; },
        close() { this.open = false; }
    };
}

function createStore(initial) {
    const store = Object.assign({}, initial || {});
    return {
        store,
        localStorage: {
            getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
            setItem(k, v) { store[k] = String(v); },
            removeItem(k) { delete store[k]; }
        }
    };
}

function createEnv(options) {
    options = options || {};
    const elements = new Map();
    [
        'startBtn', 'downloadBtn', 'resetBtn', 'statistics', 'pulseRing', 'statusText',
        'minValue', 'avgValue', 'maxValue', 'durationValue', 'decibelValue',
        'exposureWarning', 'exposureTime', 'statusIcon', 'levelBar', 'meterNotice',
        'soundmeter-diag-panel', 'soundmeter-diag-body', 'calibrationResetBtn',
        'calibrationSaveBtn'
    ].forEach((id) => elements.set(id, makeEl(id)));
    const backing = createStore(options.store);
    const document = {
        documentElement: { lang: 'en' },
        body: makeEl('body'),
        head: makeEl('head'),
        visibilityState: 'visible',
        activeElement: elements.get('resetBtn'),
        getElementById(id) { return elements.get(id) || null; },
        createElement(tag) { return makeEl(tag); },
        addEventListener() {}
    };
    const windowObj = {
        innerWidth: 1280,
        location: {
            hostname: options.hostname || 'localhost',
            search: options.search || ''
        },
        dispatchEvent() { return true; },
        addEventListener() {}
    };
    return { document, windowObj, elements, localStorage: backing.localStorage, store: backing.store };
}

function loadMeter(env, extras) {
    extras = extras || {};
    const context = {
        console,
        Date,
        Math,
        Number,
        String,
        Object,
        Array,
        Float32Array,
        Float64Array,
        JSON,
        URLSearchParams,
        parseFloat,
        setInterval() { return 1; },
        clearInterval() {},
        setTimeout(fn) { fn(); return 1; },
        clearTimeout() {},
        document: env.document,
        window: env.windowObj,
        navigator: extras.navigator || {},
        localStorage: env.localStorage,
        sessionStorage: {
            data: extras.diag ? { soundmeter_diag: '1' } : {},
            getItem(k) { return this.data[k] || null; },
            setItem(k, v) { this.data[k] = String(v); },
            removeItem(k) { delete this.data[k]; }
        },
        alert() {},
        confirm: extras.confirm || function confirm() { return extras.confirmResult !== false; },
        CustomEvent: function CustomEvent(name, init) { this.type = name; this.detail = init && init.detail; },
        AudioContext: extras.AudioContext
    };
    context.window.document = context.document;
    vm.createContext(context);
    const src = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
    vm.runInContext(src + '\nthis.SoundMeter = SoundMeter;', context);
    context.SoundMeter.translations = {
        statusReady: 'Click Start to Measure',
        statusReadyMeasure: 'Ready to measure',
        statusWaitingFirstReading: 'Waiting for a new reading…',
        resetMeasurementsTitle: 'Reset measurements?',
        resetMeasurementsBody: 'This will clear your current readings, statistics, and measurement history for this session. Your calibration settings will stay unchanged.',
        resetMeasurementsConfirm: 'Reset measurements',
        resetCalibrationTitle: 'Reset calibration?',
        resetCalibrationBody: 'This will remove your custom calibration and restore the default microphone calibration.',
        resetCalibrationConfirm: 'Reset calibration',
        resetCalibrationClearsStats: 'Current measurement statistics will also be cleared so old and new calibration values are not mixed.',
        toastMeasurementsReset: 'Measurements reset.',
        toastCalibrationRestored: 'Calibration restored to default.',
        dialogCancel: 'Cancel',
        calibrationDefault: 'Default'
    };
    return context;
}

function frameFor(db, offset) {
    const power = Math.pow(10, (db - offset) / 10);
    return { valid: true, unsmoothedWeightedPower: power, weightedPower: power, unweightedPower: power };
}

function extract(html, regex) {
    const match = html.match(regex);
    return match ? match[1].trim() : '';
}

describe('Phase 4B calibration, reset UI, URL safety, and language matrix', () => {
    it('uses default offset 110 for new users and after Reset calibration', () => {
        const env = createEnv();
        const meter = loadMeter(env).SoundMeter;
        assert.equal(meter.getDefaultCalibrationOffsetDb(), 110);
        assert.equal(meter.loadCalibrationOffsetDb(), 110);
        assert.equal(meter.calibrationSource, 'default');
        meter.saveCalibrationOffsetDb(97);
        assert.equal(meter.resetCalibrationOffsetDb(), true);
        assert.equal(meter.calibrationOffsetDb, 110);
        assert.equal(env.store.soundmeter_calibration_offset_db, undefined);
        assert.equal(meter.loadCalibrationOffsetDb(), 110);
    });

    it('keeps a saved user offset of 113 and does not subtract 3', () => {
        const env = createEnv({
            store: {
                soundmeter_calibration_offset_db: '113',
                soundmeter_calibration_version: '3'
            }
        });
        const meter = loadMeter(env).SoundMeter;
        assert.equal(meter.loadCalibrationOffsetDb(), 113);
        assert.equal(meter.calibrationSource, 'user-aligned');
        assert.equal(env.store.soundmeter_calibration_offset_db, '113');
    });

    it('keeps valid version 2 calibration and ordinary Reset does not clear it', () => {
        const env = createEnv({
            store: {
                soundmeter_calibration_offset_db: '101.5',
                soundmeter_calibration_version: '2'
            }
        });
        const meter = loadMeter(env).SoundMeter;
        meter.calibrationOffsetDb = meter.loadCalibrationOffsetDb();
        meter.isRunning = true;
        meter.validTimeSec = 2;
        meter.resetMeasurement();
        assert.equal(meter.calibrationOffsetDb, 101.5);
        assert.equal(env.store.soundmeter_calibration_offset_db, '101.5');
        assert.equal(env.store.soundmeter_calibration_version, '2');
    });

    it('migrates unmarked legacy calibration to default 110 without shifting', () => {
        const env = createEnv({ store: { soundmeter_calibration_offset_db: '86' } });
        const meter = loadMeter(env).SoundMeter;
        assert.equal(meter.loadCalibrationOffsetDb(), 110);
        assert.equal(meter.calibrationNeedsRealign, true);
        const backup = JSON.parse(env.store.soundmeter_calibration_legacy_backup);
        assert.equal(backup.offsetDb, 86);
    });

    it('rejects invalid calibration values and falls back safely', () => {
        const meter = loadMeter(createEnv()).SoundMeter;
        [NaN, Infinity, -Infinity, -80, '', null, undefined, 999, '110abc', 'abc', '60.1.2'].forEach((value) => {
            assert.equal(meter.parseCalibrationOffsetDb(value), null);
        });
        assert.equal(meter.parseCalibrationOffsetDb(60), 60);
        assert.equal(meter.parseCalibrationOffsetDb('200'), 200);
        assert.equal(meter.parseCalibrationOffsetDb('110'), 110);
        assert.equal(meter.saveCalibrationOffsetDb('110abc'), false);
        assert.equal(meter.saveCalibrationOffsetDb(999), false);

        const env = createEnv({
            store: {
                soundmeter_calibration_offset_db: '110abc',
                soundmeter_calibration_version: '3'
            }
        });
        const loaded = loadMeter(env).SoundMeter;
        assert.equal(loaded.loadCalibrationOffsetDb(), 110);
        assert.equal(env.store.soundmeter_calibration_offset_db, '110abc');
    });

    it('does not persist ?cal= or production offsetTest into official storage', () => {
        const env = createEnv({
            hostname: 'realtimesoundmeter.org',
            search: '?cal=80&offsetTest=80&diag=1',
            store: {
                soundmeter_calibration_offset_db: '97',
                soundmeter_calibration_version: '3'
            }
        });
        const meter = loadMeter(env).SoundMeter;
        assert.equal(meter.loadCalibrationOffsetDb(), 97);
        assert.equal(env.store.soundmeter_calibration_offset_db, '97');
        assert.equal(meter.applyDevelopmentTestOffsetDb(80), false);
        assert.equal(meter.isDiagnosticsRequested(), false);
    });

    it('shows development URL offset as the active calibration source even when the value equals 110', () => {
        const env = createEnv({
            search: '?diag=1&offsetTest=110',
            store: {
                soundmeter_calibration_offset_db: '97',
                soundmeter_calibration_version: '3'
            }
        });
        const meter = loadMeter(env, { diag: true }).SoundMeter;
        meter.calibrationOffsetDb = meter.loadCalibrationOffsetDb();
        assert.equal(meter.calibrationOffsetDb, 110);
        assert.equal(meter.calibrationSource, 'development-url');
        assert.equal(env.store.soundmeter_calibration_offset_db, '97');
        meter.maybeInitDiagnostics();
        meter.renderDiagnostics();
        const text = env.elements.get('soundmeter-diag-body').textContent;
        assert.match(text, /calibration offset: 110/);
        assert.match(text, /default calibration offset: 110/);
        assert.match(text, /calibration source: development-url/);
        assert.match(text, /test offset active: yes/);
        assert.match(text, /test offset value: 110/);
    });

    it('restores stored calibration after development test parameters are removed', () => {
        const env = createEnv({
            search: '?offsetTest=80',
            store: {
                soundmeter_calibration_offset_db: '97',
                soundmeter_calibration_version: '3'
            }
        });
        const meter = loadMeter(env).SoundMeter;
        assert.equal(meter.loadCalibrationOffsetDb(), 80);
        env.windowObj.location.search = '';
        meter.testCalibrationOffsetDb = null;
        assert.equal(meter.loadCalibrationOffsetDb(), 97);
        assert.equal(meter.calibrationSource, 'user-aligned');
    });

    it('cancelling Reset measurement leaves session data unchanged', async () => {
        const env = createEnv();
        const meter = loadMeter(env, { confirmResult: false }).SoundMeter;
        meter.isRunning = true;
        meter.validTimeSec = 3;
        meter.sessionCalibrationOffsetDb = 110;
        meter.updateStatistics(55, frameFor(55, 110));
        const before = meter.getSessionLeqDb();
        const result = await meter.requestResetMeasurement();
        assert.equal(result, false);
        assert.equal(meter.validTimeSec, 3);
        assert.equal(meter.getSessionLeqDb(), before);
        assert.equal(meter.isRunning, true);
    });

    it('confirming Reset measurement clears stats and keeps calibration while measuring', async () => {
        const env = createEnv();
        const meter = loadMeter(env, { confirmResult: true }).SoundMeter;
        meter.calibrationOffsetDb = 97;
        meter.sessionCalibrationOffsetDb = 97;
        meter.isRunning = true;
        meter.validTimeSec = 3;
        meter.updateStatistics(61, frameFor(61, 97));
        const result = await meter.requestResetMeasurement();
        assert.equal(result, true);
        assert.equal(meter.isRunning, true);
        assert.equal(meter.validTimeSec, 0);
        assert.equal(meter.calibrationOffsetDb, 97);
        assert.equal(env.elements.get('minValue').textContent, '--');
        assert.equal(env.elements.get('avgValue').textContent, '--');
        assert.equal(env.elements.get('maxValue').textContent, '--');
        assert.notEqual(env.elements.get('decibelValue').textContent, '0.0');
        assert.notEqual(env.elements.get('decibelValue').textContent, '0');
    });

    it('disables Reset when there is no session data', () => {
        const env = createEnv();
        const meter = loadMeter(env).SoundMeter;
        meter.syncControlButtons();
        assert.equal(env.elements.get('resetBtn').disabled, true);
    });

    it('rejects out-of-range calibration and keeps the existing user offset', () => {
        const env = createEnv({
            store: {
                soundmeter_calibration_offset_db: '113',
                soundmeter_calibration_version: '3'
            }
        });
        const meter = loadMeter(env).SoundMeter;
        meter.calibrationOffsetDb = meter.loadCalibrationOffsetDb();
        meter.sessionCalibrationOffsetDb = 113;
        meter.isRunning = true;
        meter.validTimeSec = 5;
        meter.updateStatistics(62, frameFor(62, 113));
        const leqBefore = meter.getSessionLeqDb();

        assert.equal(meter.parseCalibrationOffsetDb(59.9), null);
        assert.equal(meter.parseCalibrationOffsetDb(200.1), null);
        assert.equal(meter.saveCalibrationOffsetDb(59), false);
        assert.equal(meter.saveCalibrationOffsetDb(201), false);
        assert.equal(meter.calibrationOffsetDb, 113);
        assert.equal(meter.sessionCalibrationOffsetDb, 113);
        assert.equal(env.store.soundmeter_calibration_offset_db, '113');
        assert.equal(env.store.soundmeter_calibration_version, '3');
        assert.equal(meter.isRunning, true);
        assert.equal(meter.validTimeSec, 5);
        assert.equal(meter.getSessionLeqDb(), leqBefore);
    });

    it('cancels reset when custom dialog and native confirm are both unavailable', async () => {
        const env = createEnv();
        const ctx = loadMeter(env);
        ctx.confirm = undefined;
        const meter = ctx.SoundMeter;
        meter.isRunning = true;
        meter.validTimeSec = 4;
        meter.updateStatistics(58, frameFor(58, 110));
        const leqBefore = meter.getSessionLeqDb();
        const result = await meter.requestResetMeasurement();
        assert.equal(result, false);
        assert.equal(meter.isRunning, true);
        assert.equal(meter.validTimeSec, 4);
        assert.equal(meter.getSessionLeqDb(), leqBefore);
        assert.equal(meter.dialogOpen, false);
        assert.equal(meter.askConfirm({ title: 'Reset?' }), false);
    });

    it('cleans dialog state and cancels when showModal throws', async () => {
        const env = createEnv();
        const dialog = makeEl('soundmeterConfirmDialog');
        dialog.showModal = function showModal() {
            throw new Error('showModal failed');
        };
        env.elements.set('soundmeterConfirmDialog', dialog);
        env.elements.set('soundmeterConfirmTitle', makeEl('soundmeterConfirmTitle'));
        env.elements.set('soundmeterConfirmBody', makeEl('soundmeterConfirmBody'));
        env.elements.set('soundmeterConfirmCancel', makeEl('soundmeterConfirmCancel'));
        env.elements.set('soundmeterConfirmOk', makeEl('soundmeterConfirmOk'));
        env.document.removeEventListener = function removeEventListener() {};

        const ctx = loadMeter(env);
        ctx.HTMLDialogElement = function HTMLDialogElement() {};
        ctx.confirm = undefined;
        const meter = ctx.SoundMeter;
        const trigger = env.elements.get('resetBtn');
        trigger.focused = false;
        meter.isRunning = true;
        meter.validTimeSec = 4;
        meter.updateStatistics(58, frameFor(58, 110));
        const leqBefore = meter.getSessionLeqDb();
        const confirmed = await meter.openConfirmDialog({
            title: 'Reset measurements?',
            description: 'Clear?',
            trigger: trigger
        });
        assert.equal(confirmed, false);
        assert.equal(meter.dialogOpen, false);
        assert.equal(meter.dialogReturnFocus, null);
        assert.equal(meter.isRunning, true);
        assert.equal(meter.validTimeSec, 4);
        assert.equal(meter.getSessionLeqDb(), leqBefore);
        const resetResult = await meter.requestResetMeasurement();
        assert.equal(resetResult, false);
        assert.equal(meter.validTimeSec, 4);
        assert.equal(meter.dialogOpen, false);
    });

    it('covers 16 language homepages with shared script, offset 110, dialog copy, and no native alerts', () => {
        const js = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
        assert.match(js, /defaultCalibrationOffsetDb: 110/);
        assert.match(js, /parseCalibrationOffsetDb/);
        assert.match(js, /soundmeterConfirmDialog/);
        assert.match(js, /#soundmeterConfirmDialog\{position:fixed;inset:0;margin:auto;/);
        assert.match(js, /calibration source:/);
        assert.doesNotMatch(js, /params\.get\('cal'\)/);
        PAGES.forEach((page) => {
            const html = fs.readFileSync(path.join(ROOT, page.file), 'utf8');
            assert.match(html, /sound-meter\.js\?v=5c1/);
            assert.match(html, /reference-alignment\.js\?v=5c1/);
            const workflow = fs.readFileSync('js/reference-alignment.js','utf8');
            assert.match(workflow, /defaultDb:digital \+ m.getDefaultCalibrationOffsetDb/);
            assert.doesNotMatch(html, /: 113;/);
            assert.match(html, /id="resetBtn"/);
            assert.match(html, /id="calibrationResetBtn"/);
            assert.match(html, /id="startBtn"/);
            assert.match(html, /id="avgValue"/);
            assert.match(workflow, /await applied/);
            assert.match(workflow, /parseCalibrationOffsetDb/);
            assert.doesNotMatch(html, /Math\.max\(60,\s*Math\.min\(200/);
            assert.doesNotMatch(html, /\balert\s*\(/);
            assert.doesNotMatch(html, /\bconfirm\s*\(/);
            assert.doesNotMatch(html, /\bprompt\s*\(/);
            if (page.file === 'index.html') {
                assert.match(html, /The calculated calibration is outside the supported range/);
            } else {
                assert.match(html, /msgOffsetOutOfRange/);
            }
            I18N_KEYS.forEach((key) => {
                assert.match(html, new RegExp(key + ':'));
            });
            if (page.file !== 'index.html') {
                assert.doesNotMatch(html, /resetMeasurementsTitle: 'Reset measurements\?'/);
                assert.doesNotMatch(html, /toastMeasurementsReset: 'Measurements reset\.'/);
            }
            assert.match(html, /<title>/);
            assert.match(html, /rel="canonical"/);
            assert.match(html, /hreflang=/);
        });
    });

    it('does not rewrite production SEO titles, descriptions, H1, or canonical on language homepages', () => {
        PAGES.forEach((page) => {
            const current = fs.readFileSync(path.join(ROOT, page.file), 'utf8');
            let prod;
            try {
                prod = execSync('git show ' + PRODUCTION_SEO_BASELINE + ':' + page.file.replace(/\\/g, '/'), {
                    cwd: ROOT,
                    encoding: 'utf8'
                });
            } catch (err) {
                assert.fail('Unable to read production SEO baseline ' + PRODUCTION_SEO_BASELINE + ' file ' + page.file + ': ' + err.message);
            }
            assert.equal(extract(current, /<title>([\s\S]*?)<\/title>/i), extract(prod, /<title>([\s\S]*?)<\/title>/i), page.file + ' title');
            assert.equal(
                extract(current, /<meta\s+name="description"\s+content="([^"]*)"/i),
                extract(prod, /<meta\s+name="description"\s+content="([^"]*)"/i),
                page.file + ' description'
            );
            assert.equal(extract(current, /<h1[^>]*>([\s\S]*?)<\/h1>/i), extract(prod, /<h1[^>]*>([\s\S]*?)<\/h1>/i), page.file + ' h1');
            assert.equal(
                extract(current, /<link\s+rel="canonical"\s+href="([^"]*)"/i),
                extract(prod, /<link\s+rel="canonical"\s+href="([^"]*)"/i),
                page.file + ' canonical'
            );
        });
    });
});
