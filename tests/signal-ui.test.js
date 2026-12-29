const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('js/signal-ui.js','utf8');
const { signalView, SignalUI } = vm.runInNewContext(source + '\n({signalView,SignalUI})');
const normal = { state:'stable', window:{clipped:0} };

test('quality row reflects engine states and retains frozen warnings', () => {
    assert.equal(signalView(normal,false,null),'idle');
    for (const state of ['stable','collecting','limited','unavailable','short']) {
        assert.equal(signalView({...normal,state},false,{}),state);
    }
    assert.equal(signalView({...normal,partial:true},true),'partial');
    assert.equal(signalView({...normal,partial:true,everDegraded:true},true),'recovered');
    assert.equal(signalView({...normal,reason:'conflict'},true),'conflict');
});

test('device failure wins over overload and a candidate never asserts filtering', () => {
    const q = {state:'unavailable',filteringCandidate:true,window:{clipped:2}};
    assert.equal(signalView(q,true),'unavailable');
    q.overload = true;
    assert.equal(signalView(q,true),'overload');
    assert.equal(signalView(q,false,{},'denied'),'device');
});

test('signal and alignment are independent, identical frames do not announce twice', () => {
    let changes = 0;
    const ui = Object.create(SignalUI.prototype);
    Object.assign(ui,{
        meter:{isRunning:true,translations:{calibrationDefault:'Default'},qualityMessage:()=>'',calibrationStatusLabel:()=> 'Default'},
        note:{dataset:{},style:{},firstElementChild:{style:{}}},
        row:{style:{},toggleAttribute(){},insertBefore(){}},exposure:{},label:{set textContent(value){ changes++; this.text=value; }},
        help:{},check:{},restart:{},align:{},copy:{stable:'Signal stable',estimate:'Default estimate'}
    });
    for(let i=0;i<100;i++) ui.render(normal);
    assert.equal(changes,1);
    assert.equal(ui.label.text,'Signal stable · Default estimate');
    ui.meter.calibrationStatusLabel = ()=>'Aligned';
    ui.render(normal);
    assert.equal(ui.label.text,'Signal stable · Aligned');
    assert.equal(ui.help.hidden,true);
});

test('all locales include troubleshooting, one status and the same scripts', () => {
    for (const dir of ['',...'ar cn de el es fr hu id it ja ko pt ru sv tr'.split(' ')]) {
        const html = fs.readFileSync((dir?dir+'/':'')+'index.html','utf8');
        const copy = vm.runInNewContext('('+html.match(/signalUI: (\{[^}]+\})/)[1]+')');
        assert.equal(Object.keys(copy).length,17);
        assert.ok(Object.values(copy).every(value=>value.trim()));
        assert.equal(html.split('id="qualityNotice"').length,2);
        assert.match(html,/signal-ui\.js\?v=5d1/);
        assert.match(html, /reference-alignment\.js\?v=5d1/);
        const workflow = fs.readFileSync('js/reference-alignment.js','utf8');
        assert.match(workflow,/const closeCalibrationModal =/);
    }
});

test('only live cautions override a suppressed whole-session assessment', () => {
    const label = {textContent:'Warning'};
    const ui = Object.assign(Object.create(SignalUI.prototype), {
        meter:{isRunning:true}, copy:{current:'Current reading'},
        exposure:{querySelector:()=>label}, showAssessment:false
    });
    ui.updateExposure(48);
    assert.equal(ui.exposure.hidden,true);
    ui.updateExposure(96);
    assert.equal(ui.exposure.hidden,false);
    assert.match(label.textContent,/Current reading/);
    ui.meter.isRunning=false;
    ui.updateExposure(96);
    assert.equal(ui.exposure.hidden,true);
    ui.showAssessment=true;
    ui.updateExposure(48);
    assert.equal(ui.exposure.hidden,false);
});

test('localized entry names match the note, migration notice and button', () => {
    for (const lang of ['',...'ar cn de el es fr hu id it ja ko pt ru sv tr'.split(' ')]) {
        const html = fs.readFileSync((lang?lang+'/':'')+'index.html','utf8');
        const entry = html.match(/id="openCalibrationBtn"[^>]*>([^<]+)/)[1];
        assert.ok(html.match(/calibrationNeedsRealign: .*/)[0].includes(entry),lang);
        assert.ok(html.match(/<strong>.*≈ 30.*/)[0].includes(entry),lang);
        assert.match(html,/meter-ui\.css\?v=5d1/);
        assert.equal(html.split('meter-mobile-nav').length,3);
        assert.equal(html.split('meter-desktop-nav').length,2);
    }
});

const { isMinorTimingGapOnly, offerFilterHelp } = vm.runInNewContext(source +
    '\n({isMinorTimingGapOnly, offerFilterHelp})');

// J1-like summary. Explicit negative flags model an otherwise clean session.
function timingOnly() {
    return {
        state:'stable', reason:null, partial:true, exportable:true, hideExtrema:false,
        gaps:4, gapSec:.1748, maxGap:.04393, everDegraded:false, overload:false,
        interruption:null, interruptions:{}, invalidReasons:{}, rawConflict:false,
        displayConflict:false, filteringCandidate:false, hadFilteringCandidate:false,
        total:{digitalCoverage:.9964, displayCoverage:.9964, missingSec:.2159,
            invalid:0, below:0, above:0, clipped:0, invalidSec:0, belowSec:0, aboveSec:0, clippedSec:0}
    };
}

test('J1 changes only the row, including frozen alignment and integrity', () => {
    const q = timingOnly();
    const before = structuredClone(q);
    assert.equal(signalView(q,true,null,null,false),'stable');
    assert.equal(signalView(q,false,{statsIncomplete:false}),'stable');
    assert.equal(signalView(q,false,{statsIncomplete:true}),'partial');
    assert.equal(signalView(q,true,null,null,true),'partial');
    assert.deepEqual(q,before);
});

test('minor timing policy includes exact boundaries but rejects out-of-policy inputs', () => {
    const q = timingOnly();
    Object.assign(q,{gaps:5,gapSec:.5,maxGap:.1});
    Object.assign(q.total,{digitalCoverage:.99,displayCoverage:.99,missingSec:.5});
    assert.ok(isMinorTimingGapOnly(q,false));
    for(const [field,value] of Object.entries({digitalCoverage:.98999,displayCoverage:.98999,
        missingSec:.50001,invalid:1,below:1,above:1,clipped:1,invalidSec:.04,clippedSec:.04,
        belowSec:.04,aboveSec:.04})) {
        assert.equal(isMinorTimingGapOnly({...q,total:{...q.total,[field]:value}},false),false,field);
    }
    for(const [field,value] of Object.entries({state:'limited',reason:'coverage',gaps:0,
        maxGap:.10001,gapSec:.50001,everDegraded:true,overload:true,rawConflict:true,
        displayConflict:true,filteringCandidate:true,hadFilteringCandidate:true,
        interruption:'track_muted',invalidReasons:{track_ended:{}},exportable:false,hideExtrema:true})) {
        assert.equal(isMinorTimingGapOnly({...q,[field]:value},false),false,field);
    }
    for (const reason of ['track_ended','context_suspended','background_gap','callback_timeout']) {
        assert.equal(isMinorTimingGapOnly({...q,interruptions:{[reason]:1}},false),false);
    }
    assert.equal(signalView({...q,everDegraded:true},true,null,null,false),'recovered');
});

test('timing exemption fails closed for absent fields and malformed durations', () => {
    const q = timingOnly();
    assert.equal(isMinorTimingGapOnly(q),false);
    for (const field of Object.keys(q)) {
        const copy = timingOnly();
        delete copy[field];
        assert.equal(isMinorTimingGapOnly(copy,false),false,field);
    }
    for (const field of Object.keys(q.total)) {
        const copy = timingOnly();
        delete copy.total[field];
        assert.equal(isMinorTimingGapOnly(copy,false),false,field);
    }
    for (const value of [NaN, Infinity, -1, null, '0.05']) {
        assert.equal(isMinorTimingGapOnly({...q,maxGap:value},false),false);
        assert.equal(isMinorTimingGapOnly({...q,total:{...q.total,missingSec:value}},false),false);
    }
});

test('J3 offers optional help without changing detection, J2 and quiet input do not', () => {
    const q = timingOnly();
    Object.assign(q,{state:'unavailable',reason:'coverage',exportable:false,cycles:1});
    Object.assign(q.total,{digitalCoverage:.9996,displayCoverage:.4529,display:951,belowSec:49.024});
    assert.equal(offerFilterHelp(q),true);
    assert.equal(q.filteringCandidate,false);
    assert.equal(q.hadFilteringCandidate,false);
    assert.equal(offerFilterHelp({...q,overload:true}),false);
    assert.equal(offerFilterHelp({...q,interruption:'track_muted'}),false);
    assert.equal(offerFilterHelp({...q,state:'stable'}),false);
    Object.assign(q.total,{digitalCoverage:.95,displayCoverage:.79999,belowSec:5});
    assert.equal(offerFilterHelp(q),true);
    for(const change of [{displayCoverage:0,display:0},{displayCoverage:.8},{digitalCoverage:.94999},
        {belowSec:4.999},{belowSec:null},{displayCoverage:1,belowSec:0}]) {
        assert.equal(offerFilterHelp({...q,total:{...q.total,...change}}),false);
    }
});
