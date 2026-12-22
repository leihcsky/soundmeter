'use strict';

const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function makeEl(id) {
    const el = {
        id,
        textContent: '',
        innerHTML: '',
        disabled: false,
        className: '',
        style: {},
        children: [],
        classList: {
            _s: new Set(),
            add(...c) { c.forEach((x) => this._s.add(x)); },
            remove(...c) { c.forEach((x) => this._s.delete(x)); },
            toggle(c, force) {
                if (force === true) this._s.add(c);
                else if (force === false) this._s.delete(c);
                else if (this._s.has(c)) this._s.delete(c);
                else this._s.add(c);
            },
            contains(c) { return this._s.has(c); }
        },
        addEventListener() {},
        querySelector() {
            return { className: '', textContent: '' };
        },
        appendChild(child) { this.children.push(child); },
        setAttribute() {}
    };
    return el;
}

function createBrowserStubs() {
    const elements = new Map();
    const ids = [
        'startBtn', 'downloadBtn', 'statistics', 'pulseRing', 'statusText',
        'minValue', 'avgValue', 'maxValue', 'durationValue', 'decibelValue', 'exposureWarning',
        'exposureTime', 'statusIcon', 'levelBar', 'reportDate', 'reportTime',
        'reportAvg', 'reportMin', 'reportMax', 'reportWarning', 'reportStatus',
        'reportTemplate', 'soundmeter-diag-panel', 'soundmeter-diag-body',
        'soundmeter-diag-default', 'soundmeter-diag-raw', 'spectrumCanvas',
        'historyCanvas'
    ];
    ids.forEach((id) => elements.set(id, makeEl(id)));

    const canvas = elements.get('historyCanvas');
    canvas.parentElement = { clientWidth: 320, clientHeight: 180 };
    canvas.getContext = () => ({
        clearRect() {}, fillRect() {}, fillText() {}, beginPath() {},
        moveTo() {}, lineTo() {}, stroke() {}, fill() {}, closePath() {},
        arc() {}, setLineDash() {}, createLinearGradient() {
            return { addColorStop() {} };
        },
        roundRect() {}
    });
    const spectrum = elements.get('spectrumCanvas');
    spectrum.parentElement = { clientWidth: 320, clientHeight: 180 };
    spectrum.getContext = canvas.getContext;

    const document = {
        documentElement: { lang: 'en' },
        body: makeEl('body'),
        readyState: 'complete',
        getElementById(id) { return elements.get(id) || null; },
        createElement(tag) { return makeEl(tag); },
        addEventListener() {}
    };

    const windowObj = {
        innerWidth: 1280,
        location: { hostname: 'example.com', search: '' },
        dispatchEvent() { return true; },
        addEventListener() {},
        AudioVisualizer: null
    };

    return { document, windowObj, elements };
}

function loadSoundMeter(stubs) {
    const context = {
        console,
        Date,
        Math,
        Number,
        String,
        Object,
        Array,
        Float32Array,
        URLSearchParams,
        parseFloat,
        setInterval,
        clearInterval,
        document: stubs.document,
        window: stubs.windowObj,
        navigator: {},
        localStorage: {
            store: {},
            getItem(k) { return this.store[k] ?? null; },
            setItem(k, v) { this.store[k] = String(v); },
            removeItem(k) { delete this.store[k]; }
        },
        sessionStorage: {
            store: {},
            getItem(k) { return this.store[k] ?? null; },
            setItem(k, v) { this.store[k] = String(v); },
            removeItem(k) { delete this.store[k]; }
        },
        html2canvas: async () => ({ toDataURL: () => 'data:image/png;base64,xx' }),
        alert() {},
        CustomEvent: function CustomEvent(name, init) { this.type = name; this.detail = init && init.detail; }
    };
    context.window.document = context.document;
    context.globalThis = context;
    vm.createContext(context);
    const src = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
    vm.runInContext(src + '\nthis.SoundMeter = SoundMeter;', context);
    return context;
}

function loadVisualizer(stubs) {
    const context = {
        console,
        Math,
        Number,
        String,
        Object,
        Array,
        document: stubs.document,
        window: stubs.windowObj,
        requestAnimationFrame() { return 0; },
        SoundMeter: { isRunning: false, analyser: null }
    };
    context.window.AudioVisualizer = null;
    vm.createContext(context);
    const src = fs.readFileSync(path.join(ROOT, 'js', 'visualizer.js'), 'utf8');
    vm.runInContext(src + '\nthis.AudioVisualizer = AudioVisualizer;', context);
    context.AudioVisualizer.historyCanvas = stubs.elements.get('historyCanvas');
    context.AudioVisualizer.historyCtx = canvasStub();
    context.AudioVisualizer.historyData = new Array(300).fill(0);
    context.AudioVisualizer.historyKinds = new Array(300).fill('placeholder');
    context.AudioVisualizer.historyTimes = new Array(300).fill(0);
    context.AudioVisualizer.livePointCount = 0;
    context.AudioVisualizer.maxHistoryPoints = 300;
    return context;
}

function canvasStub() {
    return {
        clearRect() {}, fillRect() {}, fillText() {}, beginPath() {},
        moveTo() {}, lineTo() {}, stroke() {}, fill() {}, closePath() {},
        arc() {}, setLineDash() {}, createLinearGradient() {
            return { addColorStop() {} };
        }
    };
}

describe('Phase 0 baseline: remaining measurement behaviors', () => {
    let stubs;
    let ctx;

    beforeEach(() => {
        stubs = createBrowserStubs();
        ctx = loadSoundMeter(stubs);
        ctx.SoundMeter.translations = {
            startBtnStart: 'Start Measuring',
            startBtnStop: 'Stop Measuring',
            statusStopped: 'Stopped',
            statusQuiet: 'Quiet',
            statusModerate: 'Moderate',
            statusElevated: 'Elevated',
            statusLoud: 'Loud',
            statusVeryLoud: 'Very Loud',
            warningVeryQuiet: 'quiet',
            warningSafe: 'safe',
            warningExtended: 'extended',
            warning8h: '8h',
            warning4h: '4h',
            warning2h: '2h',
            warning1h: '1h',
            warning30m: '30m',
            warning15m: '15m',
            warning7m: '7m',
            warning3m: '3m',
            warning1m: '1m',
            warningLess1m: '<1m',
            warningImmediate: 'now',
            labelStatus: 'Status',
            labelCaution: 'Caution',
            labelWarning: 'Warning',
            labelDanger: 'Danger'
        };
    });

    it('Leq uses the full session energy, not a 100-point display window', () => {
        const meter = ctx.SoundMeter;
        meter.sessionCalibrationOffsetDb = 80;
        const frameFor = (db) => ({
            valid: true,
            unsmoothedWeightedPower: Math.pow(10, (db - 80) / 10),
            unweightedPower: Math.pow(10, (db - 80) / 10),
            weightedPower: Math.pow(10, (db - 80) / 10)
        });
        meter.audioContext = { sampleRate: 1 };
        meter.levelAnalyser = { fftSize: 1 };
        for (let i = 0; i < 100; i++) meter.updateStatistics(40, frameFor(40));
        for (let i = 0; i < 20; i++) meter.updateStatistics(80, frameFor(80));

        assert.equal(meter.validTimeSec, 120);
        assert.equal(typeof meter.readings, 'undefined');
        const leq = meter.getSessionLeqDb();
        assert.ok(leq > 70, 'early 40 dB energy must remain in Leq');
        assert.equal(stubs.elements.get('avgValue').textContent, leq.toFixed(1));
    });

    it('stopMeter freezes Leq and does not rewrite Current from a dropped tail', () => {
        const meter = ctx.SoundMeter;
        meter.javascriptNode = { disconnect() {}, onaudioprocess: null };
        meter.analyser = { disconnect() {} };
        meter.levelAnalyser = { disconnect() {} };
        meter.microphone = { disconnect() {} };
        meter.audioContext = { close() {}, sampleRate: 1, state: 'running' };
        meter.levelAnalyser.fftSize = 1;
        meter.sessionCalibrationOffsetDb = 80;
        meter.lastValidDb = 92;
        stubs.elements.get('decibelValue').textContent = '92.0';

        const frameFor = (db) => ({
            valid: true,
            unsmoothedWeightedPower: Math.pow(10, (db - 80) / 10),
            unweightedPower: Math.pow(10, (db - 80) / 10),
            weightedPower: Math.pow(10, (db - 80) / 10)
        });
        for (let i = 0; i < 20; i++) meter.updateStatistics(50, frameFor(50));
        meter.updateStatistics(90, frameFor(90));
        meter.updateStatistics(91, frameFor(91));
        meter.updateStatistics(92, frameFor(92));
        const leqBefore = meter.getSessionLeqDb();
        meter.stopMeter();

        assert.equal(meter.validTimeSec, 23);
        assert.equal(stubs.elements.get('avgValue').textContent, leqBefore.toFixed(1));
        assert.equal(stubs.elements.get('decibelValue').textContent, '92.0');
        assert.ok(meter.frozenSnapshot);
    });

    it('restart clears min/max/session energy but does not define a chart reset API', () => {
        const src = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
        assert.match(src, /this\.minValue = Infinity/);
        assert.match(src, /this\.maxValue = -Infinity/);
        assert.match(src, /this\.sessionSumAPowerTime = 0/);
        assert.doesNotMatch(src, /this\.readings/);
        assert.doesNotMatch(src, /AudioVisualizer\.historyData\s*=/);
        assert.doesNotMatch(src, /historyData\.length\s*=\s*0/);
    });

    it('history chart can clear previous-round points for a new measurement', () => {
        const vizCtx = loadVisualizer(stubs);
        const viz = vizCtx.AudioVisualizer;
        viz.updateHistory(72);
        viz.updateHistory(74);
        const before = viz.historyData.filter((v) => v > 0);
        assert.ok(before.includes(72) && before.includes(74));

        viz.resetHistory(false);
        viz.updateHistory(41);
        assert.equal(viz.historyData.includes(72), false);
        assert.ok(viz.historyData.includes(41));
    });

    it('missing analyser no longer returns a fake 25 dB reading', () => {
        const meter = ctx.SoundMeter;
        meter.levelAnalyser = null;
        meter.aWeightPowerWeights = null;
        assert.equal(meter.computeDbAEstimate(), null);
        assert.equal(meter.analyzeFrame().fallback, 'missing_analyser');
    });

    it('default capture now requests processing off with ideal constraints', () => {
        const meter = ctx.SoundMeter;
        meter.captureMode = 'processing_off';
        const raw = meter.getCaptureConstraints();
        assert.equal(raw.audio.echoCancellation.ideal, false);
        assert.equal(raw.audio.noiseSuppression.ideal, false);
        assert.equal(raw.audio.autoGainControl.ideal, false);
        meter.captureMode = 'browser_default';
        assert.equal(meter.getCaptureConstraints().audio, true);
    });

    it('diagnostics stay disabled off localhost even if ?diag=1', () => {
        const meter = ctx.SoundMeter;
        ctx.window.location.hostname = 'realtimesoundmeter.org';
        ctx.window.location.search = '?diag=1';
        assert.equal(meter.isDiagnosticsHost(), false);
        assert.equal(meter.isDiagnosticsRequested(), false);
    });

    it('report generation reads the frozen session snapshot, not a rewritten DOM tail', () => {
        const src = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
        assert.match(src, /frozenSnapshot/);
        assert.match(src, /reportAvg/);
        assert.doesNotMatch(src, /this\.readings\.slice\(0, this\.readings\.length - 12\)/);
    });

    it('Phase 2 session stats no longer use a 100-point Avg window or drop-last-12', () => {
        const src = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
        assert.doesNotMatch(src, /this\.readings\.length > 100/);
        assert.doesNotMatch(src, /this\.readings\.slice\(0, this\.readings\.length - 12\)/);
        assert.match(src, /sessionSumAPowerTime/);
        assert.match(src, /getUnsmoothedAWeightedPower/);
    });
});
