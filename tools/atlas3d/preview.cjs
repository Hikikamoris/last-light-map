// Deliberately separate origin, no Firebase scripts/config or real reconnaissance files.
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const types = {'.png':'image/png','.webp':'image/webp','.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8',
  '.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.ico':'image/x-icon'};
function page() {
  const raw = fs.readFileSync(path.join(root,'app.html'),'utf8');
  const app = raw.includes('src="/demo-space.js"') ? raw : raw.replace('<head>', '<head><script src="/demo-space.js"></script>').replace('Карта, зоны и маршруты опубликованы для всех игроков.','Сохранено только в локальной демонстрации.')
    .replace(/<link[^>]+(?:https:|assets\/branding|favicon\.ico)[^>]*>/g,'')
    .replace(/<script src="\.\/firebase-config\.js"><\/script>/,'<script src="/demo-fixture.js"></script>')
    .replace(/<script type="module" src="\.\/firebase-auth\.js[^"]*"><\/script>/,'');
  if (app.includes('src="./firebase-') || !app.includes('/demo-fixture.js')) throw Error('Check offline entry point');
  return app;
}
function start(port = 0) {
  const server = http.createServer((req,res)=>{
    const send = (code,type,bytes) => { res.writeHead(code,{'Content-Type':type}); res.end(bytes); };
    const reject = () => send(404,'text/plain','Local preview only');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: blob:; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control','no-store');
    if (!['GET','HEAD'].includes(req.method) || req.headers.host !== '127.0.0.1:'+server.address().port) return reject();
    const name = req.url.split('?')[0].slice(1);
    if (!name || name === 'app.html') return send(200,types['.html'],page());
    if (name === 'favicon.ico') return send(204,'image/x-icon','');
    if (name === 'demo-space.js') return send(200,types['.js'],fs.readFileSync(path.join(__dirname,'space.js')));
    if (name === 'demo-fixture.js') return send(200,types['.js'],fs.readFileSync(path.join(__dirname,'fixture.js')));
    // Pure test signal, converted to a checkerboard by the isolated fixture. Never read assets/recon.
    if (/^assets\/recon\/(?:v14|atlas1)\/r-1c2(?:\.(?:small|[0-3]))?\.bin$/.test(name)) {
      return send(200,'application/octet-stream','DEI-OFFLINE-SAMPLE');
    }
    const local = /^(?!(?:firebase|recon)-)[a-z0-9-]+\.(?:js|css)$/.test(name) ||
      /^(?:assets\/(?:maps\/(?:(?:zoom|detail)\/)?|atmosphere\/)|atlas3d\/(?:blocks\/)?|vendor\/(?:three-0\.180\.0|leaflet-1\.9\.4)\/)[a-zA-Z0-9_.-]+\.(?:js|mjs|css|json|png|webp)$/.test(name);
    if (!local) return reject();
    if(name.startsWith('assets/maps/')&&name.endsWith('.webp'))res.setHeader('Cache-Control','private, max-age=3600');
    const file = path.join(root,name);
    fs.stat(file,(err,stat)=>{
      if(err || !stat.isFile()) return reject();
      res.setHeader('Content-Length',stat.size);
      res.setHeader('Content-Type',types[path.extname(name)]);
      fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res);
    });
  });
  return new Promise((resolve,reject) => {
    server.once('error',reject);
    server.listen(port,'127.0.0.1',()=>resolve(server));
  });
}
module.exports = {start,page};
if (require.main === module) start(Number(process.argv[2] || 48637)).catch(error=>{
  // A previous preview may still be open. Never redirect to that older build.
  if(error.code==='EADDRINUSE'&&process.argv.includes('--open'))return start(0);
  throw error;
}).then(server=>{
  const url = 'http://127.0.0.1:'+server.address().port+'/#map';
  console.log('DEI • Локальная 3D-демонстрация. Откройте '+url+'   Ctrl+C — остановить');
  if (process.argv.includes('--open') && process.platform === 'win32') {
    const browser=process.argv.includes('--chrome') && [process.env.PROGRAMFILES,process.env['PROGRAMFILES(X86)'],process.env.LOCALAPPDATA]
      .filter(Boolean).map(dir=>path.join(dir,'Google/Chrome/Application/chrome.exe')).find(f=>fs.existsSync(f));
    require('node:child_process').spawn(browser||'explorer.exe',browser?['--app='+url]:[url],
      {windowsHide:!browser,stdio:'ignore'}).unref();
  }
}).catch(e=>{ console.error(e.message); process.exitCode = 1; });
