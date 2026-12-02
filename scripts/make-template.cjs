/* Writes test-data/template/GameAutomation.template.xlsx: the controller workbook with every setup
 * sheet (BrowserConfig, Games, Settings, Help, dropdowns) but NO test cases (TestCases / MainSheet
 * keep only their headers). Used by MCPTestConvertor to start each converted file from a clean copy.
 * Built from the main workbook so Games / Settings / BrowserConfig match what you use today.
 * Generated - never edit the template by hand.
 *
 * Run: npm run workbook:template           (also runs inside workbook:enhance)
 *      npm run workbook:template -- path\to\Other.xlsx */
const fs = require('node:fs');
const path = require('node:path');
const ExcelJS = require('exceljs');
const { enhance } = require('./workbook-tools.cjs');

const root = path.join(__dirname, '..');
const source = path.resolve(process.argv[2] || path.join(root, 'test-data', 'GameAutomation.xlsx'));
const out = path.join(root, 'test-data', 'template', 'GameAutomation.template.xlsx');

(async () => {
  if (!fs.existsSync(source)) {
    console.error(`Not found: ${source}`);
    process.exit(1);
  }
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(source);
  for (const name of ['TestCases', 'MainSheet']) {
    const ws = wb.getWorksheet(name);
    if (!ws) throw new Error(`${source} has no ${name} sheet`);
    for (let n = ws.rowCount; n >= 2; n--) {
      const row = ws.getRow(n);
      row.eachCell({ includeEmpty: true }, (c) => (c.value = null));
      row.commit();
    }
  }
  enhance(wb); // current Help sheet, Settings keys, Maximize column and dropdowns
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await wb.xlsx.writeFile(out);
  console.log(`Template (no test cases): ${out}`);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
