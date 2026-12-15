// Luckysheet 的强制重算是同步的。预算按整个工作簿累计，包括隐藏工作表。
function prepareFormulaPreview(sheets) {
    const warning = document.getElementById('formula-warning');
    let cells = 0, formulas = 0, references = 0, missing = false;
    let timer, refreshing = false;

    function staticPreview() {
        // allowEdit=false 仍允许操作下拉框和复选框。
        for (const sheet of sheets) sheet.dataVerification = {};
        warning.textContent = '静态预览，仅显示文件保存时的结果，部分公式可能为空。请用 Excel 进行选型或计算。';
        warning.hidden = false;
        return { readOnly: true, updated() {}, ready() {} };
    }

    function column(name) {
        let n = 0;
        for (const ch of name) n = n * 26 + ch.charCodeAt(0) - 64;
        return n;
    }

    for (const sheet of sheets) {
        cells += (sheet.celldata || []).length;
        formulas += (sheet.calcChain || []).length;
        if (sheet.validationOverflow || sheet.previewTruncated || cells > 400000 || formulas > 1000) {
            return staticPreview();
        }
    }
    for (const sheet of sheets) {
        const chain = sheet.calcChain || (sheet.calcChain = []);
        const known = new Set(chain.map(item => item.r + '_' + item.c));
        for (const cell of sheet.celldata || []) {
            const value = cell && cell.v;
            if (!value || !value.f) continue;
            if (!known.has(cell.r + '_' + cell.c)) {
                if (++formulas > 1000) return staticPreview();
                chain.push({ r: cell.r, c: cell.c, index: sheet.index });
            }
            if (!value.cachedEmptyString && (value.v == null || value.v === '')) missing = true;
            // 只估算显式 A1 区域，不展开引用。外部工作簿、新版函数保留 Excel 缓存。
            if (value.f.length > 8192) return staticPreview();
            const f = value.f.replace(/"[^"]*"/g, '').replace(/\$|\s/g, '').toUpperCase();
            if (/\[[^\]]+\][^!]*!|_XLFN\.|\b[A-Z]{1,3}:[A-Z]{1,3}\b|\b\d+:\d+\b/.test(f)) return staticPreview();
            const range = /\b([A-Z]{1,3})(\d+):([A-Z]{1,3})(\d+)\b/g;
            let m;
            while ((m = range.exec(f))) {
                references += (Math.abs(column(m[1]) - column(m[3])) + 1) * (Math.abs(m[2] - m[4]) + 1);
                if (references > 400000) return staticPreview();
            }
        }
    }

    function refresh() {
        refreshing = true;
        try {
            luckysheet.refreshFormula();
            warning.hidden = true;
        } catch (error) {
            warning.hidden = false;
        } finally {
            refreshing = false;
        }
    }

    return {
        readOnly: false,
        ready() {
            if (missing) {
                missing = false;
                timer = setTimeout(refresh, 0);
            }
        },
        updated(event) {
            if (!formulas || refreshing || !event) return;
            if (event.type !== 'datachange' && event.type !== 'datachangeAll') return;
            clearTimeout(timer);
            timer = setTimeout(refresh, 150);
        }
    };
}
