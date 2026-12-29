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
        assert.match(html,/signal-ui\.js\?v=5b2/);
        assert.match(html,/const closeCalibrationModal =/);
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
        assert.match(html,/meter-ui\.css\?v=5b2/);
        assert.equal(html.split('meter-mobile-nav').length,3);
        assert.equal(html.split('meter-desktop-nav').length,2);
    }
});
