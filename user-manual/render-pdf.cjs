const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('../frontend/node_modules/playwright');

const CHROME_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const htmlPath = path.join(__dirname, 'manual-source.html');
const pdfPath = path.join(__dirname, 'Naume-RMS-and-POS-User-Manual.pdf');

(async () => {
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });
  const page = await browser.newPage();
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' });
  await page.pdf({
    path: pdfPath,
    format: 'A4',
    printBackground: true,
    preferCSSPageSize: true,
    displayHeaderFooter: false,
  });
  await browser.close();
  console.log('PDF generated:', pdfPath);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
