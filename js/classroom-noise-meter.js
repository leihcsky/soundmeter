/**
 * Classroom Noise Meter UI + capture.
 * Depends on window.ClassroomNoiseCore.
 */
(function () {
    'use strict';

    var Core = window.ClassroomNoiseCore;
    if (!Core) {
        console.error('ClassroomNoiseCore missing');
        return;
    }

    var STORAGE_KEY = 'classroom_noise_meter_settings_v1';
    /** Set true only when https://shycritters.com is live and copy matches. */
    var SHYCRITTERS_ENABLED = false;

    var state = {
        running: false,
        paused: false,
        demo: false,
        stream: null,
        audioContext: null,
        analyser: null,
        dataArray: null,
        raf: null,
        lastTs: 0,
        smooth: null,
        hyst: Core.createHysteresisState(),
        stats: Core.createSessionStats(),
        presetId: 'independent_work',
        comfortableMax: 40,
        tooLoudAt: 58,
        sensitivity: 1,
        soundFeedback: false,
        hystCfg: Object.assign({}, Core.DEFAULT_HYSTERESIS),
        pageVisible: true,
        immersive: false,
        nativeFs: false,
        lastTickLevel: 0,
        calibrating: null,
        calSamples: [],
        lastChimeAt: 0,
        resuming: false
    };

    var el = {};

    function $(id) {
        return document.getElementById(id);
    }

    function track(name, params) {
        if (typeof gtag !== 'function') return;
        try {
            gtag('event', name, params || {});
        } catch (_) {}
    }

    function loadSettings() {
        try {
            var raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return;
            var s = JSON.parse(raw);
            if (s.presetId && Core.PRESETS[s.presetId]) state.presetId = s.presetId;
            if (Number.isFinite(s.comfortableMax)) state.comfortableMax = s.comfortableMax;
            if (Number.isFinite(s.tooLoudAt)) state.tooLoudAt = s.tooLoudAt;
            if (Number.isFinite(s.sensitivity)) state.sensitivity = s.sensitivity;
            if (typeof s.soundFeedback === 'boolean') state.soundFeedback = s.soundFeedback;
            if (s.hyst && typeof s.hyst === 'object') {
                state.hystCfg = Object.assign({}, Core.DEFAULT_HYSTERESIS, s.hyst);
            }
            var th = Core.clampThresholds(state.comfortableMax, state.tooLoudAt);
            state.comfortableMax = th.comfortableMax;
            state.tooLoudAt = th.tooLoudAt;
        } catch (_) {}
    }

    function saveSettings() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({
                presetId: state.presetId,
                comfortableMax: state.comfortableMax,
                tooLoudAt: state.tooLoudAt,
                sensitivity: state.sensitivity,
                soundFeedback: state.soundFeedback,
                hyst: state.hystCfg
            }));
        } catch (_) {}
    }

    function setError(msg) {
        if (!el.errorBox) return;
        if (!msg) {
            el.errorBox.classList.add('hidden');
            el.errorBox.textContent = '';
            return;
        }
        el.errorBox.textContent = msg;
        el.errorBox.classList.remove('hidden');
    }

    function supportCheck() {
        if (!window.isSecureContext) {
            setError('This tool needs a secure context (HTTPS or localhost). Open the page over HTTPS and try again.');
            return false;
        }
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            setError('Your browser cannot access the microphone from a web page. Try Chrome, Edge, or Safari on a device with a mic.');
            return false;
        }
        if (!(window.AudioContext || window.webkitAudioContext)) {
            setError('Web Audio is not supported in this browser.');
            return false;
        }
        return true;
    }

    function computeRms() {
        if (!state.analyser || !state.dataArray) return 0;
        state.analyser.getFloatTimeDomainData(state.dataArray);
        var sum = 0;
        for (var i = 0; i < state.dataArray.length; i++) {
            var v = state.dataArray[i];
            sum += v * v;
        }
        return Math.sqrt(sum / state.dataArray.length);
    }

    function updateMeterVisual(level, band) {
        state.lastTickLevel = level;
        if (el.levelValue) el.levelValue.textContent = String(Math.round(level));
        if (el.levelBar) el.levelBar.style.width = level.toFixed(1) + '%';

        var label = 'Comfortable';
        var icon = 'OK';
        var tone = 'comfortable';
        if (band === Core.STATES.GETTING_LOUD) {
            label = 'Getting Loud';
            icon = '↑';
            tone = 'getting';
        } else if (band === Core.STATES.TOO_LOUD) {
            label = 'Too Loud';
            icon = '!!';
            tone = 'loud';
        }
        if (el.stateLabel) el.stateLabel.textContent = label;
        if (el.stateIcon) el.stateIcon.textContent = icon;
        if (el.meterShell) {
            el.meterShell.dataset.tone = tone;
        }
        if (el.liveRegion) {
            el.liveRegion.textContent = 'Volume ' + Math.round(level) + ' of 100. Status: ' + label + '.';
        }
    }

    function updateStatsUi() {
        var sum = Core.statsSummary(state.stats);
        if (el.statSession) el.statSession.textContent = Core.formatDuration(sum.sessionMs);
        if (el.statComfortable) el.statComfortable.textContent = Core.formatDuration(sum.comfortableMs);
        if (el.statWithin) el.statWithin.textContent = sum.withinTargetPct.toFixed(0) + '%';
        if (el.statShareComfortable) el.statShareComfortable.textContent = sum.comfortablePct.toFixed(0) + '%';
        if (el.statShareGetting) el.statShareGetting.textContent = sum.gettingLoudPct.toFixed(0) + '%';
        if (el.statShareLoud) el.statShareLoud.textContent = sum.tooLoudPct.toFixed(0) + '%';
    }

    function maybeChime(band) {
        if (!state.soundFeedback || band !== Core.STATES.TOO_LOUD) return;
        var now = Date.now();
        if (now - state.lastChimeAt < 4000) return;
        state.lastChimeAt = now;
        try {
            var ctx = state.audioContext;
            if (!ctx) return;
            var osc = ctx.createOscillator();
            var gain = ctx.createGain();
            osc.frequency.value = 880;
            gain.gain.value = 0.03;
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start();
            osc.stop(ctx.currentTime + 0.12);
        } catch (_) {}
    }

    function tick(ts) {
        state.raf = requestAnimationFrame(tick);
        if (!state.running || state.paused) {
            state.lastTs = ts;
            return;
        }
        if (!state.pageVisible) {
            state.lastTs = ts;
            return;
        }

        var dt = state.lastTs ? (ts - state.lastTs) : 16;
        state.lastTs = ts;
        if (dt > 250) dt = 250;

        var relative;
        if (state.demo) {
            relative = demoLevelAt(ts);
        } else {
            var rms = computeRms();
            relative = Core.rmsToRelative(rms, state.sensitivity);
            if (!Core.isValidSample(rms, relative)) return;
        }

        state.smooth = Core.smoothLevel(state.smooth, relative, state.demo ? 0.45 : 0.28);

        if (state.calibrating) {
            state.calSamples.push(state.smooth);
            return;
        }

        state.hyst = Core.stepHysteresis(
            state.hyst,
            state.smooth,
            state.comfortableMax,
            state.tooLoudAt,
            dt,
            state.hystCfg
        );

        state.stats = Core.accumulateStats(state.stats, state.hyst.state, dt);
        updateMeterVisual(state.smooth, state.hyst.state);
        updateStatsUi();
        maybeChime(state.hyst.state);
    }

    /** Simulated relative level for Demo mode (never uses the microphone). */
    function demoLevelAt(ts) {
        var t = (ts || 0) / 1000;
        var base = 28 + 18 * Math.sin(t * 0.55) + 10 * Math.sin(t * 1.4);
        var spike = (Math.sin(t * 0.22) > 0.88) ? 32 : 0;
        return Core.clamp(base + spike, 5, 95);
    }

    function micErrorMessage(err) {
        var name = err && err.name;
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
            return 'Microphone permission was denied. Allow the mic for this site, then press Start — or use Try Demo to preview the display (simulated, not a real mic).';
        }
        if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
            return 'No microphone was found. Plug in a mic, or use Try Demo to preview the display (simulated, not a real mic).';
        }
        if (name === 'NotReadableError') {
            return 'The microphone is busy or disconnected. Close other apps using the mic, then try again — or use Try Demo.';
        }
        return 'Could not start the microphone. Check permissions, try another browser, or use Try Demo (simulated).';
    }

    async function acquireMic() {
        var stream = await navigator.mediaDevices.getUserMedia({
            audio: {
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false
            }
        });
        var Ctx = window.AudioContext || window.webkitAudioContext;
        var audioContext = new Ctx();
        var analyser = audioContext.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0;
        var source = audioContext.createMediaStreamSource(stream);
        source.connect(analyser);

        state.stream = stream;
        state.audioContext = audioContext;
        state.analyser = analyser;
        state.dataArray = new Float32Array(analyser.fftSize);

        stream.getTracks().forEach(function (track) {
            track.addEventListener('ended', function () {
                if (!state.running || state.demo || state.paused) return;
                setError('The microphone disconnected. Mic is released. Press Resume to reconnect, or Stop.');
                pauseInternal(true);
            });
        });
    }

    async function startCapture() {
        setError('');
        if (!supportCheck()) return;
        if (state.running) return;

        try {
            await acquireMic();
        } catch (err) {
            setError(micErrorMessage(err));
            track('classroom_stop', { reason: 'permission_or_device_error' });
            return;
        }

        state.demo = false;
        state.running = true;
        state.paused = false;
        state.smooth = null;
        state.hyst = Core.createHysteresisState();
        state.lastTs = 0;
        if (!state.raf) state.raf = requestAnimationFrame(tick);
        syncControls();
        track('classroom_start', { preset: state.presetId, mode: 'live' });
    }

    function startDemo() {
        setError('');
        if (state.running) return;

        stopTracks();
        state.demo = true;
        state.running = true;
        state.paused = false;
        state.smooth = null;
        state.hyst = Core.createHysteresisState();
        state.lastTs = 0;
        if (!state.raf) state.raf = requestAnimationFrame(tick);
        syncControls();
        track('classroom_start', { preset: state.presetId, mode: 'demo' });
    }

    function stopTracks() {
        if (state.stream) {
            state.stream.getTracks().forEach(function (t) {
                try { t.stop(); } catch (_) {}
            });
            state.stream = null;
        }
        if (state.audioContext) {
            try { state.audioContext.close(); } catch (_) {}
            state.audioContext = null;
        }
        state.analyser = null;
        state.dataArray = null;
    }

    function stopAll(trackEvent) {
        state.running = false;
        state.paused = false;
        state.demo = false;
        state.calibrating = null;
        state.resuming = false;
        stopTracks();
        if (state.raf) {
            cancelAnimationFrame(state.raf);
            state.raf = null;
        }
        state.lastTs = 0;
        syncControls();
        if (trackEvent !== false) track('classroom_stop', { preset: state.presetId });
    }

    function pauseInternal(fromDevice) {
        if (!state.running || state.paused) return;
        state.paused = true;
        state.calibrating = null;
        // Release the microphone while paused (privacy + device free for other apps).
        if (!state.demo) {
            stopTracks();
        }
        syncControls();
        if (fromDevice) return;
    }

    async function resumeInternal() {
        if (!state.running || !state.paused || state.resuming) return;

        if (state.demo) {
            state.paused = false;
            state.lastTs = 0;
            syncControls();
            return;
        }

        setError('');
        if (!supportCheck()) return;

        state.resuming = true;
        syncControls();
        try {
            await acquireMic();
            state.paused = false;
            state.lastTs = 0;
        } catch (err) {
            setError(micErrorMessage(err));
        }
        state.resuming = false;
        syncControls();
    }

    function resetSession() {
        state.stats = Core.createSessionStats();
        state.hyst = Core.createHysteresisState();
        state.smooth = null;
        updateMeterVisual(0, Core.STATES.COMFORTABLE);
        updateStatsUi();
    }

    function syncControls() {
        var idle = !state.running;
        if (el.btnStart) el.btnStart.disabled = state.running || state.resuming;
        if (el.btnDemo) el.btnDemo.disabled = state.running || state.resuming;
        if (el.btnPause) {
            el.btnPause.disabled = idle || state.paused || state.resuming;
            el.btnPause.classList.toggle('hidden', state.paused && state.running);
        }
        if (el.btnResume) {
            el.btnResume.disabled = idle || !state.paused || state.resuming;
            el.btnResume.classList.toggle('hidden', !(state.running && state.paused));
            el.btnResume.textContent = state.resuming ? 'Reconnecting…' : 'Resume';
        }
        if (el.btnStop) el.btnStop.disabled = idle && !state.resuming;
        if (el.statusPill) {
            var text = 'Ready';
            if (state.resuming) text = 'Reconnecting mic';
            else if (state.running && state.paused && state.demo) text = 'Demo · Paused';
            else if (state.running && state.paused) text = 'Paused · Mic off';
            else if (state.running && state.demo) text = 'Demo · Simulated';
            else if (state.running) text = 'Listening';
            el.statusPill.textContent = text;
        }
        if (el.scaleNote) {
            el.scaleNote.textContent = state.demo
                ? 'DEMO — simulated levels · not a real microphone'
                : 'Relative scale · local mic only · Pause releases mic';
        }
    }

    function applyPreset(id, userInitiated) {
        var p = Core.PRESETS[id] || Core.PRESETS.independent_work;
        state.presetId = p.id;
        if (p.id !== 'custom') {
            state.comfortableMax = p.comfortableMax;
            state.tooLoudAt = p.tooLoudAt;
            state.sensitivity = p.sensitivity;
        }
        syncSettingsForm();
        highlightPresets();
        saveSettings();
        if (userInitiated) track('classroom_preset_change', { preset: state.presetId });
    }

    function highlightPresets() {
        document.querySelectorAll('[data-preset]').forEach(function (btn) {
            var on = btn.getAttribute('data-preset') === state.presetId;
            btn.setAttribute('aria-pressed', on ? 'true' : 'false');
            btn.classList.toggle('cnm-preset-active', on);
        });
    }

    function syncSettingsForm() {
        if (el.inputComfortable) el.inputComfortable.value = state.comfortableMax;
        if (el.inputTooLoud) el.inputTooLoud.value = state.tooLoudAt;
        if (el.inputSensitivity) el.inputSensitivity.value = state.sensitivity;
        if (el.outputSensitivity) el.outputSensitivity.textContent = Number(state.sensitivity).toFixed(2);
        if (el.inputSound) el.inputSound.checked = !!state.soundFeedback;
        if (el.inputEnterMs) el.inputEnterMs.value = state.hystCfg.enterTooLoudMs;
        if (el.inputExitMs) el.inputExitMs.value = state.hystCfg.exitMs;
    }

    function readSettingsForm() {
        var c = Number(el.inputComfortable && el.inputComfortable.value);
        var t = Number(el.inputTooLoud && el.inputTooLoud.value);
        var th = Core.clampThresholds(c, t);
        state.comfortableMax = th.comfortableMax;
        state.tooLoudAt = th.tooLoudAt;
        state.sensitivity = Core.clamp(Number(el.inputSensitivity && el.inputSensitivity.value), 0.4, 2.5);
        state.soundFeedback = !!(el.inputSound && el.inputSound.checked);
        state.hystCfg.enterTooLoudMs = Core.clamp(Number(el.inputEnterMs && el.inputEnterMs.value) || 3000, 500, 8000);
        state.hystCfg.exitMs = Core.clamp(Number(el.inputExitMs && el.inputExitMs.value) || 2000, 500, 8000);
        state.presetId = 'custom';
        highlightPresets();
        saveSettings();
        syncSettingsForm();
    }

    function openSettings(open) {
        if (!el.settingsPanel) return;
        el.settingsPanel.classList.toggle('hidden', !open);
        if (el.btnSettings) el.btnSettings.setAttribute('aria-expanded', open ? 'true' : 'false');
    }

    function setImmersive(on) {
        state.immersive = !!on;
        document.documentElement.classList.toggle('cnm-immersive', state.immersive);
        if (el.btnFullscreen) {
            el.btnFullscreen.textContent = state.immersive || state.nativeFs ? 'Exit Fullscreen' : 'Fullscreen';
        }
        if (el.shyCard) {
            el.shyCard.classList.toggle('cnm-hide-in-fs', state.immersive || state.nativeFs);
        }
    }

    async function toggleFullscreen() {
        var root = el.toolRoot || document.documentElement;
        try {
            if (!document.fullscreenElement && root.requestFullscreen) {
                await root.requestFullscreen();
                state.nativeFs = true;
                setImmersive(true);
                track('classroom_fullscreen', { mode: 'native' });
                return;
            }
            if (document.fullscreenElement && document.exitFullscreen) {
                await document.exitFullscreen();
                state.nativeFs = false;
                setImmersive(false);
                return;
            }
        } catch (_) {
            // fall through to CSS immersive
        }
        if (state.immersive) {
            setImmersive(false);
        } else {
            setImmersive(true);
            track('classroom_fullscreen', { mode: 'css' });
        }
    }

    function startCalibration(phase) {
        if (state.demo) {
            setError('Quick Calibration needs a real microphone. Press Stop, then Start with mic access.');
            return;
        }
        if (!state.running || state.paused) {
            setError('Start the meter first, then run Quick Calibration. (Pause releases the mic — Resume before calibrating.)');
            return;
        }
        state.calibrating = phase;
        state.calSamples = [];
        if (el.calStatus) {
            el.calStatus.textContent = phase === 'ambient'
                ? 'Sampling background (keep the room quiet)…'
                : 'Sampling normal talking…';
        }
        setTimeout(function () {
            finishCalibrationStep();
        }, 3200);
    }

    function finishCalibrationStep() {
        if (!state.calibrating) return;
        var samples = state.calSamples.slice();
        var avg = samples.length
            ? samples.reduce(function (a, b) { return a + b; }, 0) / samples.length
            : 0;
        if (state.calibrating === 'ambient') {
            state._calAmbient = avg;
            state.calibrating = null;
            state.calSamples = [];
            if (el.calStatus) el.calStatus.textContent = 'Background ~' + avg.toFixed(0) + '. Now press “Sample talking”.';
            return;
        }
        if (state.calibrating === 'speech') {
            var rec = Core.recommendThresholds(state._calAmbient || 15, avg);
            state.comfortableMax = rec.comfortableMax;
            state.tooLoudAt = rec.tooLoudAt;
            state.presetId = 'custom';
            state.calibrating = null;
            state.calSamples = [];
            syncSettingsForm();
            highlightPresets();
            saveSettings();
            if (el.calStatus) {
                el.calStatus.textContent = 'Recommended Comfortable ≤ ' + rec.comfortableMax +
                    ', Too Loud ≥ ' + rec.tooLoudAt + ' (saved as Custom).';
            }
        }
    }

    function bind() {
        el.toolRoot = $('cnm-tool');
        el.meterShell = $('cnm-meter-shell');
        el.levelValue = $('cnm-level');
        el.levelBar = $('cnm-level-bar');
        el.stateLabel = $('cnm-state-label');
        el.stateIcon = $('cnm-state-icon');
        el.liveRegion = $('cnm-live');
        el.errorBox = $('cnm-error');
        el.statusPill = $('cnm-status-pill');
        el.btnStart = $('cnm-start');
        el.btnDemo = $('cnm-demo');
        el.btnPause = $('cnm-pause');
        el.btnResume = $('cnm-resume');
        el.btnStop = $('cnm-stop');
        el.btnReset = $('cnm-reset');
        el.btnSettings = $('cnm-settings-toggle');
        el.btnFullscreen = $('cnm-fullscreen');
        el.settingsPanel = $('cnm-settings');
        el.scaleNote = $('cnm-scale-note');
        el.inputComfortable = $('cnm-comfortable-max');
        el.inputTooLoud = $('cnm-too-loud-at');
        el.inputSensitivity = $('cnm-sensitivity');
        el.outputSensitivity = $('cnm-sensitivity-val');
        el.inputSound = $('cnm-sound-feedback');
        el.inputEnterMs = $('cnm-enter-ms');
        el.inputExitMs = $('cnm-exit-ms');
        el.btnSaveSettings = $('cnm-save-settings');
        el.btnCalAmbient = $('cnm-cal-ambient');
        el.btnCalSpeech = $('cnm-cal-speech');
        el.calStatus = $('cnm-cal-status');
        el.statSession = $('cnm-stat-session');
        el.statComfortable = $('cnm-stat-comfortable');
        el.statWithin = $('cnm-stat-within');
        el.statShareComfortable = $('cnm-stat-share-comfortable');
        el.statShareGetting = $('cnm-stat-share-getting');
        el.statShareLoud = $('cnm-stat-share-loud');
        el.shyCard = $('cnm-shycritters');
        el.btnExitImmersive = $('cnm-exit-immersive');

        if (el.btnStart) el.btnStart.addEventListener('click', function () { startCapture(); });
        if (el.btnDemo) el.btnDemo.addEventListener('click', function () { startDemo(); });
        if (el.btnPause) el.btnPause.addEventListener('click', function () { pauseInternal(false); });
        if (el.btnResume) el.btnResume.addEventListener('click', function () { resumeInternal(); });
        if (el.btnStop) el.btnStop.addEventListener('click', function () { stopAll(true); });
        if (el.btnReset) el.btnReset.addEventListener('click', function () { resetSession(); });
        if (el.btnSettings) el.btnSettings.addEventListener('click', function () {
            var open = el.settingsPanel && el.settingsPanel.classList.contains('hidden');
            openSettings(!!open);
        });
        if (el.btnFullscreen) el.btnFullscreen.addEventListener('click', function () { toggleFullscreen(); });
        if (el.btnExitImmersive) el.btnExitImmersive.addEventListener('click', function () {
            if (document.fullscreenElement && document.exitFullscreen) {
                document.exitFullscreen().catch(function () { setImmersive(false); });
            } else {
                setImmersive(false);
            }
        });
        if (el.btnSaveSettings) el.btnSaveSettings.addEventListener('click', function () {
            readSettingsForm();
            openSettings(false);
        });
        if (el.inputSensitivity) {
            el.inputSensitivity.addEventListener('input', function () {
                if (el.outputSensitivity) el.outputSensitivity.textContent = Number(el.inputSensitivity.value).toFixed(2);
            });
        }
        if (el.btnCalAmbient) el.btnCalAmbient.addEventListener('click', function () { startCalibration('ambient'); });
        if (el.btnCalSpeech) el.btnCalSpeech.addEventListener('click', function () { startCalibration('speech'); });

        document.querySelectorAll('[data-preset]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                applyPreset(btn.getAttribute('data-preset'), true);
            });
        });

        document.addEventListener('visibilitychange', function () {
            state.pageVisible = document.visibilityState === 'visible';
        });
        window.addEventListener('pagehide', function () { stopAll(false); });
        window.addEventListener('beforeunload', function () { stopTracks(); });

        document.addEventListener('fullscreenchange', function () {
            state.nativeFs = !!document.fullscreenElement;
            if (!state.nativeFs && state.immersive) {
                // keep CSS immersive only if user chose css mode; clear when leaving native fs
                setImmersive(false);
            }
            if (el.shyCard) el.shyCard.classList.toggle('cnm-hide-in-fs', state.nativeFs || state.immersive);
        });

        if (el.shyCard) {
            if (SHYCRITTERS_ENABLED) {
                el.shyCard.classList.remove('hidden');
                var link = el.shyCard.querySelector('a[data-shy-link]');
                if (link) {
                    link.addEventListener('click', function () {
                        track('shycritters_click', { placement: 'classroom_noise_meter' });
                    });
                }
            } else {
                el.shyCard.classList.add('hidden');
            }
        }
    }

    function init() {
        bind();
        loadSettings();
        applyPreset(state.presetId, false);
        syncSettingsForm();
        updateMeterVisual(0, Core.STATES.COMFORTABLE);
        updateStatsUi();
        syncControls();
        supportCheck();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
