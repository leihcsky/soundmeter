// Presentation only. All signal decisions belong to MeasurementQuality.
function signalView(q, running, frozen, error) {
    if (error) return 'device';
    if (!running && !frozen) return 'idle';
    if (q.overload && q.window.clipped) return 'overload';
    if (q.state === 'short') return 'short';
    if (q.state !== 'stable') return q.state;
    if (q.reason === 'conflict') return 'conflict';
    if (q.partial || q.reason) return q.everDegraded || q.interruption ? 'recovered' : 'partial';
    return 'stable';
}

class SignalUI {
    constructor(meter) {
        this.meter = meter;
        const t = this.copy = meter.translations.signalUI;
        const note = this.note = document.getElementById('qualityNotice');
        const row = document.createElement('div');
        row.className = 'flex flex-wrap items-center gap-x-3 gap-y-1 text-sm';
        row.style.cssText = 'margin:12px 0;padding:8px 10px;border-radius:10px;background:#f1f5f9;min-height:42px';
        this.exposure = document.getElementById('exposureWarning');
        this.exposure.before(row);
        const modal = document.getElementById('calibrationModal');
        modal.addEventListener('keydown', event => {
            if (meter.dialogOpen || event.key !== 'Tab') return;
            const controls = Array.from(modal.querySelectorAll('button, input, a[href], [tabindex]'))
                .filter(el => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length);
            const first = controls[0];
            const last = controls[controls.length - 1];
            if (first && document.activeElement === (event.shiftKey ? first : last)) {
                event.preventDefault();
                (event.shiftKey ? last : first).focus();
            }
        });
        // Keep the existing alignment flow and restore focus for every close path.
        new MutationObserver(([change]) => {
            if (change.oldValue === modal.className) return;
            if (!modal.classList.contains('hidden')) {
                document.getElementById('calibrationCloseBtn').focus();
            } else if (!meter.dialogOpen) {
                (this.align.disabled || !this.align.getClientRects().length ? document.getElementById('startBtn') : this.align).focus();
            }
        }).observe(modal, {attributes:true, attributeFilter:['class'], attributeOldValue:true});
        this.align = document.getElementById('openCalibrationBtn');
        row.append(note, this.align);
        this.row = row;
        note.style.cssText = 'display:inline-flex;align-items:center;gap:5px;font-weight:600;overflow-wrap:anywhere';
        note.innerHTML = '<svg aria-hidden="true" width="16" height="16" style="flex:none" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M2 7v2m4-5v8m4-10v12m4-8v4"/></svg><span></span>';
        this.label = note.lastElementChild;
        const button = (id, text, click) => {
            const el = document.createElement('button');
            el.id = id;
            el.type = 'button';
            el.className = this.align.className;
            el.style.minHeight = '26px';
            el.textContent = text;
            el.addEventListener('click', click);
            row.insertBefore(el, this.align);
            return el;
        };
        this.help = button('signalHelp', t.help, () => this.open());
        this.help.setAttribute('aria-haspopup', 'dialog');
        this.check = button('signalCheck', t.check, () => {
            const q = meter.measurementQuality();
            this.render(q);
            meter.showToast(this.label.textContent);
        });
        this.restart = button('signalRestart', t.restart, async () => {
            const running = meter.isRunning;
            if (!await meter.requestResetMeasurement(this.restart)) return;
            if (!running && !meter.isRunning && !meter.isStarting) await meter.toggleMeter();
            document.getElementById('startBtn').focus();
        });
    }

    failure(message) {
        this.error = message;
        this.render(this.meter.measurementQuality());
    }

    updateExposure(db) {
        // A live caution describes only the current block. Stop uses the frozen
        // quality decision, never the last live warning from an incomplete run.
        const liveCaution = this.meter.isRunning && !this.error && db >= 70;
        const hidden = !this.showAssessment && !liveCaution;
        if (this.exposure.hidden !== hidden) this.exposure.hidden = hidden;
        if (liveCaution && !this.showAssessment) {
            const title = this.exposure.querySelector('strong');
            if (!title.textContent.startsWith(this.copy.current)) {
                title.textContent = this.copy.current + ' · ' + title.textContent;
            }
        }
    }

    render(q) {
        const m = this.meter;
        const snap = m.frozenSnapshot;
        const view = signalView(q, m.isRunning, snap, this.error);
        const warning = !['idle', 'collecting', 'stable'].includes(view);
        const guide = warning && view !== 'short';
        const source = snap ? snap.calibrationStatus : m.calibrationStatusLabel();
        const alignment = source === m.translations.calibrationDefault ? this.copy.estimate : source;
        const label = {
            device: this.error, overload: this.copy.gain,
            short: m.translations.qualityShort, conflict: m.translations.qualityConflict,
            partial: m.qualityMessage(q)
        }[view] || this.copy[view];
        const text = [label, warning ? null : alignment].filter(Boolean).join(' · ');
        const key = [view, text, m.isRunning, !!snap].join('|');
        this.candidate = q.filteringCandidate && view !== 'overload';
        if (key === this.key) return;
        this.key = key;
        this.showAssessment = view === 'stable' || view === 'idle';
        this.updateExposure(m.lastValidDb);
        const restartFirst = view === 'recovered' && !q.exportable;
        this.row.toggleAttribute('data-restart-first', restartFirst);
        if (restartFirst && this.row.firstElementChild.nextElementSibling !== this.restart) {
            this.row.insertBefore(this.restart, this.help);
        } else if (!restartFirst && this.restart.nextElementSibling !== this.align) {
            this.row.insertBefore(this.restart, this.align);
        }
        this.note.dataset.state = view;
        this.row.style.background = warning ? '#fffbeb' : '#f1f5f9';
        this.note.style.color = warning ? '#92400e' : '#334155';
        this.note.firstElementChild.style.color = warning ? '#b45309' : '#1d4ed8';
        if (this.label.textContent !== text) this.label.textContent = text;
        this.help.hidden = !guide;
        this.check.hidden = !guide || !m.isRunning;
        this.restart.hidden = !warning || !m.canUseCustomDialog() || !!this.error || (!snap && !m.sessionHasMeasurementData());
        this.align.hidden = warning && view !== 'partial';
    }

    open() {
        const dialog = document.createElement('dialog');
        dialog.id = 'signalGuide';
        dialog.setAttribute('aria-labelledby', 'signalGuideTitle');
        dialog.style.cssText = 'margin:auto;width:min(92vw,30rem);max-height:85dvh;overflow:auto;padding:22px;border-radius:16px;color:#334155;font-size:15px;line-height:1.5;box-shadow:0 18px 70px #0f172a40';
        const add = (tag, text, style = '') => {
            const el = document.createElement(tag);
            el.textContent = text;
            el.style.cssText = style;
            dialog.append(el);
            return el;
        };
        const t = this.copy;
        const blue = 'color:#1d4ed8;font-weight:600';
        const close = add('button', '', 'float:inline-end;padding:5px;' + blue);
        close.setAttribute('aria-label', document.getElementById('calibrationCloseBtn').getAttribute('aria-label'));
        close.innerHTML = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" stroke-width="2"><path d="M4 4l12 12M4 16L16 4"/></svg>';
        close.onclick = () => dialog.close();
        add('h2', t.help, 'font-weight:700;font-size:20px;margin-bottom:14px').id = 'signalGuideTitle';
        const paragraph = 'margin-bottom:12px';
        if (this.candidate && !this.error) add('p', t.filter, paragraph + ';color:#92400e');
        add('p', t.device, paragraph);
        add('p', t.gain, paragraph);
        if (!this.error) {
            if (!this.candidate) add('p', t.filter, paragraph);
            add('h3', 'Windows 11', 'font-weight:700;margin-bottom:6px');
            add('p', t.restore, paragraph);
            add('p', t.path, 'padding:12px;background:#eff6ff;color:#1e3a8a;border-radius:10px;margin-bottom:14px');
        }
        const link = add('a', t.mic, blue + ';text-decoration:underline');
        link.href = '/microphone-test/';
        link.target = '_blank';
        link.rel = 'noopener';
        dialog.onclose = () => {
            dialog.remove();
            (this.help.hidden ? document.getElementById('startBtn') : this.help).focus();
        };
        document.body.append(dialog);
        dialog.showModal();
    }
}
