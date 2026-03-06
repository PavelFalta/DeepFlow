const puppeteer = require('puppeteer');

(async () => {
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });
  
  const page = await browser.newPage();
  
  const consoleMessages = [];
  const networkFailures = [];
  const networkRequests = [];
  
  page.on('console', msg => {
    const type = msg.type();
    const text = msg.text();
    consoleMessages.push({ type, text, timestamp: new Date().toISOString() });
    console.log(`[CONSOLE ${type.toUpperCase()}] ${text}`);
  });
  
  page.on('pageerror', error => {
    consoleMessages.push({ type: 'error', text: error.toString(), timestamp: new Date().toISOString() });
    console.log(`[PAGE ERROR] ${error.toString()}`);
  });
  
  page.on('requestfailed', request => {
    const failure = {
      url: request.url(),
      method: request.method(),
      failure: request.failure().errorText,
      timestamp: new Date().toISOString()
    };
    networkFailures.push(failure);
    console.log(`[NETWORK FAILURE] ${request.method()} ${request.url()} - ${request.failure().errorText}`);
  });
  
  page.on('response', async response => {
    const status = response.status();
    const url = response.url();
    
    if (status >= 400) {
      networkFailures.push({
        url,
        method: response.request().method(),
        status,
        statusText: response.statusText(),
        timestamp: new Date().toISOString()
      });
      console.log(`[NETWORK ERROR] ${response.request().method()} ${url} - Status: ${status} ${response.statusText()}`);
    }
    
    if (url.includes('wasm') || url.includes('worker') || url.includes('scichart')) {
      networkRequests.push({
        url,
        status,
        method: response.request().method(),
        contentType: response.headers()['content-type'],
        timestamp: new Date().toISOString()
      });
      console.log(`[SCICHART ASSET] ${response.request().method()} ${url} - Status: ${status}`);
    }
  });
  
  console.log('Navigating to http://localhost:5173...');
  await page.goto('http://localhost:5173', { waitUntil: 'networkidle2', timeout: 30000 });
  
  console.log('\nWaiting for app to load...');
  await new Promise(resolve => setTimeout(resolve, 3000));
  
  console.log('\nLooking for monitor screen navigation...');
  
  console.log('Trying to find navigation elements...');
  const buttons = await page.$$('button, a[href]');
  console.log(`Found ${buttons.length} clickable elements`);
  
  let monitorButton = null;
  for (let i = 0; i < buttons.length; i++) {
    const text = await buttons[i].evaluate(el => el.textContent || el.innerText || '');
    console.log(`  Button ${i}: "${text.trim()}"`);
    if (text.toLowerCase().includes('monitor')) {
      monitorButton = buttons[i];
      console.log(`  ^ This looks like the monitor button!`);
    }
  }
  
  if (monitorButton) {
    console.log('Clicking monitor button...');
    await monitorButton.click();
    await new Promise(resolve => setTimeout(resolve, 2000));
  }
  
  console.log('\nLooking for bed selection...');
  await new Promise(resolve => setTimeout(resolve, 2000));
  
  const bedButtons = await page.$$('button, .bed, [data-bed], [class*="bed"]');
  console.log(`Found ${bedButtons.length} potential bed elements`);
  
  if (bedButtons.length > 0) {
    console.log('Clicking first bed...');
    await bedButtons[0].click();
    await new Promise(resolve => setTimeout(resolve, 3000));
  }
  
  console.log('\nWaiting for charts to load...');
  await new Promise(resolve => setTimeout(resolve, 5000));
  
  console.log('\n=== SUMMARY ===');
  console.log(`\nTotal console messages: ${consoleMessages.length}`);
  console.log(`Total network failures: ${networkFailures.length}`);
  console.log(`Total SciChart-related requests: ${networkRequests.length}`);
  
  console.log('\n=== CONSOLE ERRORS ===');
  consoleMessages.filter(m => m.type === 'error').forEach(msg => {
    console.log(`${msg.timestamp} - ${msg.text}`);
  });
  
  console.log('\n=== NETWORK FAILURES ===');
  networkFailures.forEach(failure => {
    console.log(`${failure.timestamp} - ${failure.method} ${failure.url}`);
    console.log(`  Status: ${failure.status || 'N/A'} ${failure.statusText || ''}`);
    console.log(`  Error: ${failure.failure || 'N/A'}`);
  });
  
  console.log('\n=== SCICHART ASSETS ===');
  networkRequests.forEach(req => {
    console.log(`${req.timestamp} - ${req.method} ${req.url}`);
    console.log(`  Status: ${req.status} | Content-Type: ${req.contentType || 'N/A'}`);
  });
  
  await browser.close();
})();
