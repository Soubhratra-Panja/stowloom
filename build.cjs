// Assemble a self-contained offline edition without a build dependency.
const fs = require('node:fs');
const path = require('node:path');
const read = (name) => fs.readFileSync(path.join(__dirname, name), 'utf8');
let html = read('index.html')
  .replace('<html lang="en">', '<html lang="en" data-offline>')
  .replaceAll(
    'mark.svg',
    'data:image/svg+xml;base64,' + Buffer.from(read('mark.svg')).toString('base64'),
  )
  .replace(
    /<link rel="stylesheet" href="style\.css(?:\?v=\d+)?"\s*\/?>/,
    () => '<style>' + read('style.css') + '</style>',
  )
  .replace(
    /<script src="([a-z]+\.js)(?:\?v=\d+)?"><\/script>/g,
    (_, name) => '<script>' + read(name).replace(/<\/script/gi, '<\\/script') + '</script>',
  );
if (
  !html.includes('data-offline') ||
  !html.includes('<style>') ||
  (html.match(/<script>/g) || []).length !== 4
)
  throw Error('Unexpected entry point');
const dest = path.resolve(process.argv[2] || 'stowloom-offline.html');
fs.writeFileSync(dest, html);
console.log('Built', dest);
