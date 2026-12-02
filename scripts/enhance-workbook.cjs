/* Upgrades an EXISTING workbook to the current layout and refreshes the Help sheet, Settings and dropdowns,
 * keeping all your rows (old ResolutionConfig sheet / ResolutionIDs column are removed).
 * A backup copy is saved to test-data/backups first.
 * Run: npm run workbook:enhance            (test-data/GameAutomation.xlsx)
 *      npm run workbook:enhance -- path\to\Other.xlsx */
const fs = require('node:fs');
const path = require('node:path');
const ExcelJS = require('exceljs');
const { enhance } = require('./workbook-tools.cjs');

const file = path.resolve(process.argv[2] || path.join(__dirname, '..', 'test-data', 'GameAutomation.xlsx'));
if (!fs.existsSync(file)) {
  console.error(`Not found: ${file}`);
  process.exit(1);
}

(async () => {
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const backupDir = path.join(path.dirname(file), 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const backup = path.join(backupDir, path.basename(file).replace(/\.xlsx$/i, `.backup-${stamp}.xlsx`));
  fs.copyFileSync(file, backup);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const changes = enhance(wb);
  try {
    await wb.xlsx.writeFile(file);
  } catch (e) {
    console.error(`Could not save ${file} - is it open in Excel? Close it and run again.\n${e.message}`);
    process.exit(1);
  }
  for (const c of changes) console.log(`- ${c}`);
  console.log(`Help sheet, Settings and dropdowns updated in ${file}\nBackup: ${backup}`);
})();
