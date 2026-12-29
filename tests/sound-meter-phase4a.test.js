'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const PAGES = [
    'index.html', 'cn/index.html', 'ja/index.html', 'ko/index.html', 'de/index.html',
    'fr/index.html', 'es/index.html', 'it/index.html', 'pt/index.html', 'ru/index.html',
    'sv/index.html', 'tr/index.html', 'id/index.html', 'hu/index.html', 'el/index.html',
    'ar/index.html'
];

function makeEl(id) {
    const classes = new Set();
    return {
        id,
        textContent: '',
        innerHTML: '',
        disabled: false,
        className: '',
        style: {},
        classList: {
            add(name) { classes.add(name); },
            remove() { Array.from(arguments).forEach((name) => classes.delete(name)); },
            toggle() {},
            contains(name) { return classes.has(name); }
        },
        addEventListener() {},
        querySelector() { return { className: '', textContent: '' }; },
        appendChild() {},
        setAttribute(name, value) { this[name] = value; }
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
        'soundmeter-diag-panel', 'soundmeter-diag-body'
    ].forEach((id) => elements.set(id, makeEl(id)));
    const backing = createStore(options.store);
    const document = {
        documentElement: { lang: 'en' },
        body: makeEl('body'),
        visibilityState: 'visible',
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

function loadMeter(env) {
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
        navigator: {},
        localStorage: env.localStorage,
        sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
        alert() {},
        confirm() { return true; },
        CustomEvent: function CustomEvent(name, init) { this.type = name; this.detail = init && init.detail; }
    };
    context.window.document = context.document;
    vm.createContext(context);
    const src = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
    vm.runInContext(src + '\nthis.SoundMeter = SoundMeter;', context);
    context.SoundMeter.translations = {
        statusReady: 'Click Start to Measure',
        statusReadyMeasure: 'Ready to measure',
        statusWaitingFirstReading: 'Waiting for a new reading…',
        statusQuiet: 'Quiet environment',
        warningVeryQuiet: 'Very quiet environment. This is a reference estimate only.',
        warningSafe: 'Estimated level is in a lower range.',
        labelStatus: 'Status:',
        statusSignalInterrupted: 'Microphone signal interrupted',
        errorNoSignal: 'No microphone signal. Check your input device.',
        errorTrackEnded: 'Microphone disconnected. Reconnect the input device and start again.',
        calibrationNeedsRealign: 'Please Align reading again.',
        calibrationDefault: 'Default'
    };
    return context;
}

function sine(freq, sampleRate, n, amp) {
    const samples = new Float32Array(n);
    for (let i = 0; i < n; i++) samples[i] = amp * Math.sin(2 * Math.PI * freq * i / sampleRate);
    return samples;
}

function spectrumDbFromSamples(samples) {
    const n = samples.length;
    const out = new Float32Array(n / 2);
    for (let k = 0; k < n / 2; k++) {
        let re = 0;
        let im = 0;
        for (let i = 0; i < n; i++) {
            const ang = -2 * Math.PI * k * i / n;
            re += samples[i] * Math.cos(ang);
            im += samples[i] * Math.sin(ang);
        }
        const mag = Math.sqrt(re * re + im * im) / n;
        out[k] = mag > 0 ? 20 * Math.log10(mag) : -240;
    }
    return out;
}

function attachAnalyser(meter, samples, sampleRate) {
    const spectrum = spectrumDbFromSamples(samples);
    meter.audioContext = { sampleRate, state: 'running' };
    meter.levelAnalyser = {
        fftSize: samples.length,
        frequencyBinCount: samples.length / 2,
        getFloatTimeDomainData(target) { target.set(samples); },
        getFloatFrequencyData(target) { target.set(spectrum); }
    };
    meter.timeDomainData = new Float32Array(samples.length);
    meter.precomputeAWeighting();
    meter.leqPower = null;
}

describe('Phase 4A default calibration, compatibility, and disconnect display', () => {
    it('uses default offset 110 when no calibration record exists', () => {
        const env = createEnv();
        const meter = loadMeter(env).SoundMeter;
        meter.calibrationOffsetDb = meter.loadCalibrationOffsetDb();
        assert.equal(meter.getDefaultCalibrationOffsetDb(), 110);
        assert.equal(meter.calibrationOffsetDb, 110);
        assert.equal(meter.calibrationNeedsRealign, false);
    });

    it('restores 110 after Reset calibration', () => {
        const env = createEnv({
            store: {
                soundmeter_calibration_offset_db: '97',
                soundmeter_calibration_version: '3'
            }
        });
        const meter = loadMeter(env).SoundMeter;
        meter.calibrationOffsetDb = meter.loadCalibrationOffsetDb();
        assert.equal(meter.calibrationOffsetDb, 97);
        assert.equal(meter.resetCalibrationOffsetDb(), true);
        assert.equal(meter.calibrationOffsetDb, 110);
        assert.equal(env.store.soundmeter_calibration_offset_db, undefined);
        assert.equal(meter.loadCalibrationOffsetDb(), 110);
    });

    it('keeps a user calibration after a normal Reset', () => {
        const env = createEnv({
            store: {
                soundmeter_calibration_offset_db: '97',
                soundmeter_calibration_version: '2'
            }
        });
        const meter = loadMeter(env).SoundMeter;
        meter.calibrationOffsetDb = meter.loadCalibrationOffsetDb();
        meter.isRunning = true;
        meter.validTimeSec = 2;
        meter.resetMeasurement();
        assert.equal(meter.calibrationOffsetDb, 97);
        assert.equal(env.store.soundmeter_calibration_offset_db, '97');
    });

    it('keeps a valid personalized calibration from the current A-weighting era', () => {
        const env = createEnv({
            store: {
                soundmeter_calibration_offset_db: '101.5',
                soundmeter_calibration_version: '2'
            }
        });
        const meter = loadMeter(env).SoundMeter;
        assert.equal(meter.loadCalibrationOffsetDb(), 101.5);
        assert.equal(meter.calibrationNeedsRealign, false);
        meter.saveCalibrationOffsetDb(99);
        assert.equal(env.store.soundmeter_calibration_version, '3');
        assert.equal(meter.loadCalibrationOffsetDb(), 99);
    });

    it('backs up unmarked legacy calibration and falls back to 110 without adding 33 dB', () => {
        const env = createEnv({
            store: { soundmeter_calibration_offset_db: '86' }
        });
        const meter = loadMeter(env).SoundMeter;
        assert.equal(meter.loadCalibrationOffsetDb(), 110);
        assert.equal(meter.calibrationNeedsRealign, true);
        assert.equal(env.store.soundmeter_calibration_offset_db, undefined);
        const backup = JSON.parse(env.store.soundmeter_calibration_legacy_backup);
        assert.equal(backup.offsetDb, 86);
        assert.notEqual(backup.offsetDb, 119);
        assert.equal(meter.loadCalibrationOffsetDb(), 110);
        assert.equal(meter.calibrationNeedsRealign, true);
    });

    it('does not persist a development offsetTest value into user calibration storage', () => {
        const env = createEnv({
            search: '?offsetTest=80',
            store: {
                soundmeter_calibration_offset_db: '97',
                soundmeter_calibration_version: '3'
            }
        });
        const meter = loadMeter(env).SoundMeter;
        assert.equal(meter.loadCalibrationOffsetDb(), 80);
        assert.equal(env.store.soundmeter_calibration_offset_db, '97');
        const remote = createEnv({
            hostname: 'realtimesoundmeter.org',
            search: '?offsetTest=80',
            store: {
                soundmeter_calibration_offset_db: '97',
                soundmeter_calibration_version: '3'
            }
        });
        const remoteMeter = loadMeter(remote).SoundMeter;
        assert.equal(remoteMeter.loadCalibrationOffsetDb(), 97);
        assert.equal(remoteMeter.applyDevelopmentTestOffsetDb(80), false);
    });

    it('keeps a 33 dB difference between offset 80 and 113 on the same digital signal', () => {
        const env = createEnv();
        const meter = loadMeter(env).SoundMeter;
        const samples = sine(1000, 48000, 2048, 0.05);
        attachAnalyser(meter, samples, 48000);
        meter.calibrationOffsetDb = 80;
        const frame80 = meter.analyzeFrame();
        meter.leqPower = null;
        meter.calibrationOffsetDb = 113;
        const frame113 = meter.analyzeFrame();
        assert.equal(frame80.valid, true);
        assert.equal(frame113.valid, true);
        assert.ok(Math.abs((frame113.displayDb - frame80.displayDb) - 33) < 1e-9);
    });

    it('applies the same offset change to Current and Leq', () => {
        const env = createEnv();
        const meter = loadMeter(env).SoundMeter;
        const samples = sine(1000, 48000, 2048, 0.05);
        attachAnalyser(meter, samples, 48000);
        meter.calibrationOffsetDb = 80;
        meter.sessionCalibrationOffsetDb = 80;
        const frame80 = meter.analyzeFrame();
        meter.accumulateValidBlock(frame80, 1);
        const leq80 = meter.getSessionLeqDb();

        meter.resetSessionMeasurement();
        meter.leqPower = null;
        meter.calibrationOffsetDb = 113;
        meter.sessionCalibrationOffsetDb = 113;
        const frame113 = meter.analyzeFrame();
        meter.accumulateValidBlock(frame113, 1);
        const leq113 = meter.getSessionLeqDb();

        assert.ok(Math.abs((frame113.displayDb - frame80.displayDb) - 33) < 1e-9);
        assert.ok(Math.abs((leq113 - leq80) - 33) < 1e-9);
        assert.ok(Math.abs((frame113.displayDb - frame80.displayDb) - (leq113 - leq80)) < 1e-9);
    });

    it('clears stale level colors and safety copy after a track disconnect', () => {
        const env = createEnv();
        const meter = loadMeter(env).SoundMeter;
        const power = Math.pow(10, (32.4 - 113) / 10);
        const frame = { valid: true, unsmoothedWeightedPower: power, weightedPower: power, unweightedPower: power };
        meter.sessionCalibrationOffsetDb = 113;
        meter.calibrationOffsetDb = 113;
        meter.audioContext = { sampleRate: 48000 };
        meter.levelAnalyser = { fftSize: 2048 };
        meter.measurementBlockLength = 2048;
        meter.isRunning = true;
        for (let i = 0; i < 94; i++) meter.updateStatistics(32.4, frame);
        meter.updateDisplay(32.4);
        assert.equal(env.elements.get('decibelValue').textContent, '32.4');
        assert.equal(env.elements.get('decibelValue').classList.contains('text-green-600'), true);
        assert.notEqual(env.elements.get('minValue').textContent, '--');
        assert.notEqual(env.elements.get('avgValue').textContent, '--');
        const minBefore = env.elements.get('minValue').textContent;
        const avgBefore = env.elements.get('avgValue').textContent;
        const maxBefore = env.elements.get('maxValue').textContent;
        const durationBefore = env.elements.get('durationValue').textContent;
        meter.showInvalidReading({ status: 'interrupted', reason: 'all_zero' });
        assert.equal(env.elements.get('decibelValue').textContent, '--');
        assert.equal(env.elements.get('decibelValue').classList.contains('text-green-600'), false);
        assert.equal(env.elements.get('statusText').textContent, 'Microphone signal interrupted');
        assert.equal(env.elements.get('exposureTime').textContent, 'Microphone signal interrupted');
        assert.doesNotMatch(env.elements.get('exposureWarning').className, /bg-green-50/);
        assert.equal(env.elements.get('minValue').textContent, minBefore);
        assert.equal(env.elements.get('avgValue').textContent, avgBefore);
        assert.equal(env.elements.get('maxValue').textContent, maxBefore);
        meter.stopMeter();
        meter.showDisconnectedDisplay('Microphone disconnected. Reconnect the input device and start again.');
        assert.equal(env.elements.get('decibelValue').textContent, '--');
        assert.equal(env.elements.get('minValue').textContent, minBefore);
        assert.equal(env.elements.get('avgValue').textContent, avgBefore);
        assert.equal(env.elements.get('maxValue').textContent, maxBefore);
        assert.equal(env.elements.get('durationValue').textContent, durationBefore);
        assert.equal(meter.hasReportableSession(), true);
        meter.updateDisplay(41.2);
        assert.equal(env.elements.get('decibelValue').textContent, '41.2');
        assert.equal(env.elements.get('decibelValue').classList.contains('text-blue-600'), true);
    });

    it('keeps the last valid number when the user stops measuring', () => {
        const env = createEnv();
        const meter = loadMeter(env).SoundMeter;
        meter.updateDisplay(41.2);
        meter.isRunning = true;
        meter.validTimeSec = 3;
        meter.lastValidDb = 41.2;
        meter.stopMeter();
        assert.equal(env.elements.get('decibelValue').textContent, '41.2');
    });

    it('keeps default calibration behavior consistent across all 16 homepages', () => {
        PAGES.forEach((rel) => {
            const html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
            assert.match(html, /calibrationNeedsRealign:/);
            assert.match(html, /reference-alignment\.js\?v=5c1/);
            const workflow = fs.readFileSync('js/reference-alignment.js','utf8');
            assert.match(workflow, /getDefaultCalibrationOffsetDb\(\)/);
            assert.doesNotMatch(html, /calibrationOffsetDb = 80/);
            assert.doesNotMatch(html, /: 80;/);
            assert.match(workflow, /defaultDb:digital \+ m.getDefaultCalibrationOffsetDb/);
            assert.doesNotMatch(html, /Safe for all exposure times|Unlimited exposure|Safe for all day exposure/);
        });
        const js = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
        assert.match(js, /defaultCalibrationOffsetDb: 110/);
        assert.doesNotMatch(js, /defaultCalibrationOffsetDb: 80/);
        assert.doesNotMatch(js, /defaultCalibrationOffsetDb: 113/);
    });
});
