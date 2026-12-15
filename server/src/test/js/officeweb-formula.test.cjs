// node --test server/src/test/js/officeweb-formula.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const template = fs.readFileSync(path.join(__dirname, '../../main/resources/web/officeweb.ftl'), 'utf8');
const source = template.match(/function createFormulaUpdater\(sheets\) \{[\s\S]*?\n    \}/)[0];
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
    const update = vm.runInNewContext('(' + source + ')', context)(sheets);
    return { update, warning, pending, engine: context.luckysheet };
}

test('only data changes schedule a refresh, bursts coalesce and refresh cannot recurse', () => {
    assert.match(template, /updated: createFormulaUpdater\(exportJson.sheets\)/);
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
        assert.equal(warning.hidden, true);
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
