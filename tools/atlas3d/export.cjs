// Export the local demo only. A nonempty output directory is never overwritten.
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {page}=require('./preview.cjs');
const project=path.resolve(__dirname,'../..');
if(!process.argv[2])throw Error('Provide an empty destination directory');
const out=path.resolve(process.argv[2]);
fs.mkdirSync(out,{recursive:true});
if(fs.readdirSync(out).length)throw Error('The output directory must be empty');
let total=0;
function copy(relative) {
  const dst=path.join(out,relative);
  fs.mkdirSync(path.dirname(dst),{recursive:true});
  fs.copyFileSync(path.join(project,relative),dst,fs.constants.COPYFILE_EXCL);
  total++;
}
function from(sub,pattern) {
  for(const name of fs.readdirSync(path.join(project,sub)))if(pattern.test(name))copy(path.join(sub,name));
}
const app=page();
if(/firebase-(config|auth)\.js|<script[^>]+https?:/i.test(app))throw Error('Expected only local scripts');
fs.writeFileSync(path.join(out,'app.html'),app);
for(const [,file] of app.matchAll(/(?:href|src)="\.\/([a-z0-9-]+\.(?:js|css))\b/g)) {
  if(/^(?:recon|firebase)-/.test(file))throw Error('Private module');
  if(!fs.existsSync(path.join(out,file)))copy(file);
}
copy('atlas3d/cover.png');
copy('atlas3d/overview.png');
from('atlas3d',/^[\w-]+\.(?:mjs|js|css)$/);
from('atlas3d/blocks',/^(index|\d+-\d+)\.json$/);
from('assets/maps',/^active-(mobile|overview-1920|restored)\.webp$/);
from('assets/maps/detail',/^r[0-4]c[0-7]\.webp$/);
from('assets/maps/zoom',/^r[0-4]c[0-7]\.[0-3]\.webp$/);
from('assets/atmosphere',/^(cloud-wisp|shoreline|wind-ripples|scene-0[1-6](-hd)?)\.(png|webp)$/);
from('vendor/leaflet-1.9.4',/^(leaflet\.js|LICENSE)$/);
from('vendor/three-0.180.0',/^(three\.(module|core)\.min\.js|LICENSE)$/);
from('tools/atlas3d',/^(preview\.cjs|space\.js|fixture\.js|DEI-3D\.cmd)$/);
fs.writeFileSync(path.join(out,'DEI-3D.cmd'),'@echo off\r\nsetlocal\r\ncd /d "%~dp0tools\\atlas3d"\r\ncall DEI-3D.cmd\r\n');
fs.writeFileSync(path.join(out,'DEI-3D-Chrome.cmd'),'@echo off\r\nsetlocal\r\ncd /d "%~dp0tools\\atlas3d"\r\ncall DEI-3D.cmd --chrome\r\n');
fs.writeFileSync(path.join(out,'START.txt'),'\ufeff'+[
  'Divide et Impera · Последний рассвет', '',
  'Распакуйте архив целиком. В Windows запустите DEI-3D.cmd. Нужны Node.js и браузер с WebGL 2.',
  'Для Google Chrome используйте DEI-3D-Chrome.cmd вместо обычного запуска. Если Chrome не найден, откроется основной браузер.',
  'Сервер работает только на этом компьютере. Если порт 48637 занят, новый адрес появится в окне запуска.',
  'Чтобы завершить демонстрацию, закройте окно запуска. Открывать app.html как файл не нужно.', '',
  'Зажмите колёсико и ведите мышь в стороны для поворота или нажимайте Q и E. Прокрутка меняет масштаб. Двумя пальцами можно одновременно поворачивать и приближать карту. Клик по земле задаёт центр.',
  'Кнопка «i» открывает ракурсы и наклон. В редакторе перемещайте центр правой кнопкой мыши.',
  'Кнопка «2D» возвращает исходную карту. В редакторе отдельно включите «3D».', '',
  'Это локальная демонстрация карты. Высота, этажность, фасады и мелкие детали условны.',
  'Личные данные и закрытые территории отсутствуют. Учебный сектор в северном ряду отмечен штриховкой.',
  'Карта сохраняется только в браузере этой демонстрации. Права и метки учебного сектора сбрасываются при перезагрузке.'
].join('\r\n'));
console.log('DEI local sample',total,'files plus offline page, shortcut and instructions');
