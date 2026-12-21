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
        'minValue', 'avgValue', 'maxValue', 'decibelValue', 'exposureWarning',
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

describe('Phase 0 baseline: current sound-meter defects still present', () => {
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

    it('Avg uses only the latest 100 display readings, not the full session', () => {
        const meter = ctx.SoundMeter;
        for (let i = 0; i < 100; i++) meter.updateStatistics(40);
        for (let i = 0; i < 20; i++) meter.updateStatistics(80);

        assert.equal(meter.readings.length, 100);
        const avg = meter.readings.reduce((a, b) => a + b, 0) / meter.readings.length;
        // 80 readings of 40 plus 20 of 80 = 48; a full-session arithmetic mean would be 46.67
        assert.equal(Number(avg.toFixed(2)), 48);
        assert.equal(stubs.elements.get('avgValue').textContent, '48.0');
        assert.notEqual(Number(avg.toFixed(2)), Number(((100 * 40 + 20 * 80) / 120).toFixed(2)));
    });

    it('stopMeter drops the last 12 readings and rewrites Avg and Current', () => {
        const meter = ctx.SoundMeter;
        meter.javascriptNode = { disconnect() {}, onaudioprocess: null };
        meter.analyser = { disconnect() {} };
        meter.levelAnalyser = { disconnect() {} };
        meter.microphone = { disconnect() {} };
        meter.audioContext = { close() {}, state: 'running' };

        for (let i = 0; i < 20; i++) meter.updateStatistics(50);
        meter.updateStatistics(90);
        meter.updateStatistics(91);
        meter.updateStatistics(92);
        // 23 readings: 20x50 + 90,91,92. After dropping 12, 11 remain: all 50s.
        meter.stopMeter();

        assert.equal(meter.readings.length, 23);
        assert.equal(stubs.elements.get('avgValue').textContent, '50.0');
        assert.equal(stubs.elements.get('decibelValue').textContent, '50.0');
    });

    it('restart clears min/max/readings but does not define a chart reset API', () => {
        const src = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
        assert.match(src, /this\.minValue = Infinity/);
        assert.match(src, /this\.readings = \[\]/);
        assert.doesNotMatch(src, /AudioVisualizer\.historyData\s*=/);
        assert.doesNotMatch(src, /historyData\.length\s*=\s*0/);
    });

    it('history chart keeps previous-round points across a simulated new measurement', () => {
        const vizCtx = loadVisualizer(stubs);
        const viz = vizCtx.AudioVisualizer;
        viz.updateHistory(72);
        viz.updateHistory(74);
        const before = viz.historyData.filter((v) => v > 0);
        assert.ok(before.includes(72) && before.includes(74));

        // startMeter currently does not clear visualizer history.
        viz.updateHistory(41);
        assert.ok(viz.historyData.includes(72));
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

    it('report generation reads Min/Avg/Max from the DOM, not an independent snapshot', () => {
        const src = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
        assert.match(src, /document\.getElementById\('avgValue'\)\.textContent/);
        assert.match(src, /document\.getElementById\('minValue'\)\.textContent/);
        assert.match(src, /document\.getElementById\('maxValue'\)\.textContent/);
        assert.doesNotMatch(src, /reportSnapshot/);
    });

    it('Phase 2/3 session stats defects remain: 100-point Avg window and drop-last-12 on stop', () => {
        const src = fs.readFileSync(path.join(ROOT, 'js', 'sound-meter.js'), 'utf8');
        assert.match(src, /this\.readings\.length > 100/);
        assert.match(src, /this\.readings\.slice\(0, this\.readings\.length - 12\)/);
    });
});
