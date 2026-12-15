// node --test server/src/test/js/officeweb-formula.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const template = fs.readFileSync(path.join(__dirname, '../../main/resources/web/officeweb.ftl'), 'utf8');
const source = fs.readFileSync(path.join(__dirname, '../../main/resources/static/xlsx/formula-preview.js'), 'utf8');
const change = { type: 'datachange' };

function setup(sheets) {
    const warning = { hidden: true };
    const pending = new Set();
    const context = {
        document: { getElementById: id => id === 'formula-warning' && warning },
        luckysheet: { refreshFormula() { throw Error('unexpected refresh'); } },
        setTimeout: fn => { pending.add(fn); return fn; },
        clearTimeout: fn => pending.delete(fn)
    };
    const preview = vm.runInNewContext(source + '\nprepareFormulaPreview', context)(sheets);
    return { ...preview, update: preview.updated, warning, pending, engine: context.luckysheet };
}

test('only data changes schedule a refresh, bursts coalesce and refresh cannot recurse', () => {
    assert.match(template, /updated: preview\.updated/);
    const { update, pending, engine, warning } = setup([{}, { calcChain: [{}] }]);
    update({ type: 'resize' });
    assert.equal(pending.size, 0);
    for (let i = 0; i < 20; i++) update(change);
    assert.equal(pending.size, 1);
    let calls = 0;
    engine.refreshFormula = () => { calls++; update(change); };
    [...pending][0]();
    assert.equal(calls, 1);
    assert.equal(pending.size, 1);
    assert.equal(warning.hidden, true);
});

test('no grid scan or forced recalculation on plain or oversized workbooks', () => {
    for (const [sheets, hidden] of [
        [[{}], true],
        [[{ calcChain: Array(600) }, { calcChain: Array(401) }], false],
        [[{ calcChain: [{}], celldata: Array(400001) }], false]
    ]) {
        const { update, pending, warning } = setup(sheets);
        assert.equal(warning.hidden, hidden);
        update(change);
        assert.equal(pending.size, 0);
        assert.equal(warning.hidden, hidden);
    }
});

test('failed refresh warns and a later change can recover', () => {
    const { update, pending, engine, warning } = setup([{ calcChain: [{}] }]);
    update(change);
    [...pending][0]();
    assert.equal(warning.hidden, false);
    engine.refreshFormula = () => {};
    update(change);
    [...pending][0]();
    assert.equal(warning.hidden, true);
});

test('repair absent chain and schedule missing results only once', () => {
    const sheet = { index: '2', celldata: [{r: 2, c: 3, v: { f: '=A1' }}] };
    const { ready, pending, update } = setup([sheet]);
    assert.equal(JSON.stringify(sheet.calcChain), '[{"r":2,"c":3,"index":"2"}]');
    ready();
    ready();
    assert.equal(pending.size, 1);
    pending.clear();
    update({type: 'datachangeAll_filter'});
    assert.equal(pending.size, 0);
    update({type: 'datachangeAll'});
    assert.equal(pending.size, 1);
});

test('preserve valid false, zero, empty string and cached text', () => {
    const celldata = [false, 0, '', 'saved'].map((v, r) => ({
        r, c: 1, v: { f: '=A1', v, cachedEmptyString: v === '' }
    }));
    const { ready, pending, readOnly } = setup([{ celldata }]);
    ready();
    assert.equal(readOnly, false);
    assert.equal(pending.size, 0);
});

test('high-cost and unsupported references lock every sheet before rendering', () => {
    for (const f of ['=SUM(A1:B200001)', '=SUM(A:A)', '=SUM(1:5)', '=[1]Tab!A1', '=_xlfn.XLOOKUP(A1,B1,C1)']) {
        const input = { dataVerification: { '3_1': { type: 'dropdown' } } };
        const { readOnly, warning } = setup([input, {celldata: [{v: {f}}]}]);
        assert.equal(readOnly, true);
        assert.equal(warning.hidden, false);
        assert.equal(Object.keys(input.dataVerification).length, 0);
    }
});
