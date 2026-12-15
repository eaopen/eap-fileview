"""Generate local XLSX browser fixtures. Requires openpyxl."""
import re
import sys
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from openpyxl import Workbook
from openpyxl.worksheet.datavalidation import DataValidation

out = Path(sys.argv[1])
for case in ['cached', 'missing', 'empty', 'large', 'whole', 'external', 'range', 'hidden', 'plain', 'nocache', 'future', 'saved', 'wide', 'unicode', 'x14', 'huge']:
    if len(sys.argv) > 2 and case not in sys.argv[2:]:
        continue
    w = Workbook()
    s = w.active
    s.title = '选型'
    t = w.create_sheet('产品')
    if case == 'hidden':
        t.sheet_state = 'hidden'
    s['B4'], s['B5'] = 'Alpha', '左'
    for i, key in enumerate(['Alpha', 'Beta'], 4):
        t['C' + str(i)] = key + '左'
        t['D' + str(i)] = '图' + str(i)
    t['H493'] = 1
    dv = DataValidation(type='list', formula1='"Alpha,Beta"')
    s.add_data_validation(dv)
    dv.add('B4:B1048576' if case == 'whole' else 'B4')
    s['G13'] = '=INDEX(产品!$D$4:$H$493,MATCH($B$4&$B$5,产品!$C$4:$C$493,0),1)'
    s['G19'] = '=B4'
    s['G20'] = '=G19'
    if case in ('wide', 'huge'):
        for row in range(1, 4002 if case == 'huge' else 501):
            for col in range(9, 109):
                t.cell(row, col, row)
    if case == 'future':
        t['A1'] = '=_xlfn.XLOOKUP(A1,B1,C1)'
    if case == 'unicode':
        dv.formula1 = '"Alpha,Beta,测试"'
    if case == 'large':
        for i in range(1, 1101):
            t['A' + str(i)] = '=1+1'
    if case == 'range':
        t['A1'] = '=SUM(B1:B500000)'
    if case == 'external':
        t['A1'] = "='[1]Sheet1'!A1"
    if case == 'empty':
        s['G21'] = '=IF(B4="Alpha","","ok")'
    if case == 'plain':
        del s['G13'], s['G19'], s['G20']
    w.save(out / 'base.xlsx')
    with ZipFile(out / 'base.xlsx') as src, ZipFile(out / (case + '.xlsx'), 'w', ZIP_DEFLATED) as dst:
        for name in src.namelist():
            data = src.read(name)
            if name == 'xl/worksheets/sheet1.xml' and case != 'missing':
                xml = data.decode()
                if case == 'nocache':
                    xml = xml.replace('<v></v>', '')
                for addr, cache in [('G13', '旧值' if case in ('saved','empty') else '图4'), ('G19', 'Alpha'), ('G20', 'Alpha'), ('G21', '')]:
                    xml = re.sub(fr'<c r="{addr}"><f>(.*?)</f><v></v>', fr'<c r="{addr}" t="str"><f>\1</f><v>{cache}</v>', xml)
                if case == 'x14':
                    xml = re.sub(r'<dataValidations.*?</dataValidations>', '', xml)
                    xml = xml.replace('</worksheet>', """
<extLst><ext uri="{CCE6A557-97BC-4B89-ADB6-D9C93CAAB3DF}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main">
<x14:dataValidations xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main" count="1">
<x14:dataValidation type="list"><x14:formula1><xm:f>"Alpha,Beta"</xm:f></x14:formula1><xm:sqref>B4</xm:sqref></x14:dataValidation>
</x14:dataValidations></ext></extLst></worksheet>""")
                data = xml.encode()
            dst.writestr(name, data)
