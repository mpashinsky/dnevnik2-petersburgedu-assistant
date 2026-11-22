import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';

const root = new URL('../', import.meta.url);
const extension = new URL('petersburgedu-homework/', root);
const store = new URL('store/', root);
mkdirSync(new URL('screenshots/', store), {recursive:true});
const read = file => readFileSync(new URL(file, extension), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const code = manifest.content_scripts.flatMap(entry => entry.js).map(read);
const styles = manifest.content_scripts.flatMap(entry => entry.css ?? []).map(read).join('\n');
const tasks = [
  {id:'demo-math',subject:'Математика',dueDate:'2026-11-24',description:'Решить задания № 12 и 13 на странице 28.',attachments:[],done:false},
  {id:'demo-reading',subject:'Литература',dueDate:'2026-11-24',description:'Прочитать рассказ. Подготовить краткий пересказ.',attachments:[],done:false},
  {id:'demo-russian',subject:'Русский язык',dueDate:'2026-11-25',description:'Упражнение 45. Выделить орфограммы.',attachments:[{name:'Задание.pdf',url:''}],done:false},
  {id:'demo-history',subject:'История',dueDate:'2026-11-23',description:'Повторить определения.',attachments:[],done:true},
  {id:'demo-biology',subject:'Биология',dueDate:'2026-11-23',description:'Заполнить таблицу в тетради.',attachments:[],done:true}
];
const key = 'homework:' + createHash('sha256').update('learner:demo').digest('hex');
const setup = `
const saved = ${JSON.stringify({[key]:tasks})};
const listeners = new Set();
let handler;
window.chrome = {
  runtime: {id:'store-preview', onMessage:{addListener(fn){handler=fn;}},
    sendMessage(message){return new Promise(resolve=>handler(message,{id:'store-preview',tab:{id:1}},resolve));}},
  storage:{onChanged:{addListener(fn){listeners.add(fn);},removeListener(fn){listeners.delete(fn);}},
    local:{async get(keys){return Object.fromEntries((Array.isArray(keys)?keys:[keys]).map(key=>[key,saved[key]]));},
      async set(values){const changes={};for(const [key,newValue] of Object.entries(values)){changes[key]={oldValue:saved[key],newValue};saved[key]=newValue;}for(const fn of listeners)fn(changes,'local');}}}
};
` + read('background.js');
const baseCSS = `
*{box-sizing:border-box} body{margin:0;background:#f0f3f5;color:#23333c;font:15px/1.45 system-ui,sans-serif}
header{height:78px;background:#fff;display:flex;align-items:center;justify-content:space-between;padding:0 38px;border-bottom:1px solid #e0e6e9}
.brand{display:flex;align-items:center;gap:10px;font-size:21px;font-weight:700}.brand img{width:50px;height:50px}
.demo{font-size:12px;background:#edf4f1;color:#345f51;padding:7px 11px;border-radius:7px}nav{display:flex;gap:30px;color:#4e616b;font-size:15px}.active{color:#12584e;font-weight:700}
main{margin:25px 36px}.studentbar{display:flex;align-items:center;gap:65px;background:#fff;padding:16px 22px;border:1px solid #e0e6e9;border-radius:9px;margin-bottom:22px}.selector span{display:block;font-size:12px;color:#75848c;margin-bottom:2px}.selector strong{font-size:15px}
section.card{background:white;padding:23px;border:1px solid #e0e6e9;border-radius:9px}h1{margin:0 0 4px;font-size:27px;line-height:1.25}.period{display:flex;align-items:center;justify-content:space-between;margin:20px 0 23px;color:#52656f}.period strong{color:#273d46}.caption{color:#5e717b;font-size:13px;margin:16px 0}
.schedule{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:9px}.day-header{font-weight:650;text-align:center;margin:0 0 10px}.day-header small{display:block;font-weight:400;color:#75848c}.schedule-event{height:125px;background:#f5f8f8;border:1px solid #e4ebeb;border-radius:6px;padding:12px;margin-bottom:9px;overflow:hidden;font-size:13px}.schedule-event__subject{color:#4759da;font-weight:650;margin-bottom:6px}.lesson-number{float:right;color:#53676e;font-size:11px}.topic{color:#546970;margin-bottom:10px}.schedule-event__homework{font-size:11px;color:#6c7b81;display:flex;justify-content:space-between;align-items:center}.schedule-event__icon-button{border:0;color:#4759da;background:none;font-size:16px}
.date-grid{display:grid;grid-template-columns:220px minmax(0,1fr)120px;overflow:hidden;margin:0 -7px}.date-grid__container{overflow:hidden}.date-grid__table{table-layout:fixed;width:100%;border-collapse:collapse}.date-grid__table th{height:44px;color:#75848c;font-weight:400;font-size:12px;border:1px solid #edf0f3;padding:7px}.date-grid__table td{height:57px;border:1px solid #edf0f3;padding:12px;text-align:center;font-size:16px}.date-grid__container_position_left{position:relative;z-index:2;box-shadow:3px 0 7px #1a334311}.date-grid__container_position_left th{height:88px;text-align:left}.date-grid__container_position_right th{height:88px}.date-grid__cell_type_row-name{width:220px;max-width:220px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;text-align:left!important;color:#4759da;font-weight:650}.estimate-cell{display:flex;align-items:center;justify-content:center;gap:5px}.estimate_view_danger{color:#ef3541}.estimate_view_severe-warning{color:#ee7604}.estimate_view_warning{color:#e4b332}.estimate_view_success{color:#22a447}.estimate_view_default{color:#273b43}
`;
function chromeHeader(tab) {
  return `<header><div class="brand"><img src="/icon.svg" alt="">Дневник СПб</div><nav><span class="${tab==='schedule'?'active':''}">Уроки</span><span class="${tab==='estimate'?'active':''}">Отметки</span></nav><div class="demo">Демонстрационные данные</div></header><main><div class="studentbar"><div class="selector"><span>Организация</span><strong>Демонстрационная школа</strong></div><div class="selector"><span>Класс</span><strong>5 А</strong></div><div class="selector" data-learner-id="demo"><span>Обучающийся</span><strong>Ученик (демо)</strong></div></div>`;
}
function schedulePage() {
  const days = ['Понедельник','Вторник','Среда','Четверг','Пятница'];
  const subjects = [['Математика','Русский язык','История'],['Литература','Математика','Биология'],['Русский язык','География','Математика'],['История','Литература','Информатика'],['Математика','Биология','Русский язык']];
  const topics = ['Повторение изученного','Практическая работа','Работа с учебником'];
  return chromeHeader('schedule') + `<section class="card"><h1>Расписание</h1><div class="period"><strong>23.11.2026 — 29.11.2026</strong><span>Предыдущая неделя　 ·　 Текущая неделя　 ·　 Следующая неделя</span></div><list-events class="schedule">` +
    days.map((day,index)=>`<div><div class="day-header">${day}<small>${23+index}.11.26</small></div>`+subjects[index].map((subject,lesson)=>`<div class="schedule-event"><span class="lesson-number">${lesson+1} урок</span><div class="schedule-event__subject">${subject}</div><div class="topic">${topics[lesson]}</div><div class="schedule-event__homework">Домашнее задание:<button class="schedule-event__icon-button" type="button">▤</button></div></div>`).join('')+'</div>').join('') +
    `</list-events></section><p class="caption">Список и галочки сохраняются в этом браузере. Сбор заданий — только по кнопке «Обновить неделю».</p></main>`;
}
function cell(values) {
  const view = {1:'danger',2:'danger',3:'severe-warning',4:'warning',5:'success'};
  return '<td class="date-grid__cell_type_estimate"><feature-estimate-cell><div class="estimate-cell">' + values.map(value=>`<feature-estimate><div class="estimate estimate_theme_colour estimate_view_${view[value]||'default'} estimate_size_m"><span class="estimate__value">${value}</span></div></feature-estimate>`).join('')+'</div></feature-estimate-cell></td>';
}
function gradesPage() {
  const names = ['Биология','География','Иностранный язык','История','Математика','Русский язык'];
  const grades = [[[5],[],[4],[],[5],[],[4],[]],[[3],[],[2],[],[5],[],[4],[]],[[5],[5],[],[4],[],[5],[],[5]],[[3],[],[5],[],[5,4],[],[4],[]],[[5],[5,3,2],[3],[4],[2,3],[3,2],[4],['Н']],[[4],[],[5],[],[4],[],[5],[]]];
  return chromeHeader('estimate') + '<section class="card"><h1>Текущая успеваемость</h1><div class="period"><strong>Период: II четверть</strong><span>Средний балл рядом с названием предмета</span></div><div class="date-grid">'+
    '<div class="date-grid__container date-grid__container_position_left"><table class="date-grid__table"><thead><tr><th>Предметы:</th></tr></thead><tbody>'+names.map(name=>`<tr><td class="date-grid__cell_type_row-name" title="${name}">${name}</td></tr>`).join('')+'</tbody></table></div>'+
    '<div class="date-grid__container date-grid__container_position_middle"><table class="date-grid__table"><thead><tr><th colspan="8">ноябрь 2026</th></tr><tr>'+['05','06','09','10','11','12','13','16'].map(day=>`<th>${day}</th>`).join('')+'</tr></thead><tbody>'+grades.map(row=>'<tr>'+row.map(cell).join('')+'</tr>').join('')+'</tbody></table></div>'+
    '<div class="date-grid__container date-grid__container_position_right"><table class="date-grid__table"><thead><tr><th>Пропуски:</th></tr></thead><tbody>'+names.map(()=>'<tr><td style="color:#75848c;font-size:13px">0 - 8</td></tr>').join('')+'</tbody></table></div></div></section><p class="caption">Простое среднее за выбранный период. Буквы и служебные отметки пропускаются.</p></main>';
}
function promoPage() {
  return `<style>body{margin:0;width:440px;height:280px;overflow:hidden;background:radial-gradient(circle at 75% 30%,#237f6c,#0c433c);font-family:system-ui}.book{position:absolute;width:252px;height:252px;left:94px;top:14px}.mark{position:absolute;right:38px;top:55px;background:white;color:#22a447;padding:10px 16px;border-radius:13px;font-size:30px;font-weight:750;box-shadow:0 8px 24px #052b342c}.task{position:absolute;left:30px;bottom:50px;border:1px solid #8bb7a9;background:#fcfffe;border-radius:9px;padding:9px 13px;color:#12584e;box-shadow:0 8px 24px #052b342c;font-size:25px} .line{display:inline-block;width:45px;border-top:4px solid #8fb9ab;vertical-align:middle;margin-left:8px}</style><img class="book" src="/icon.svg" alt=""><div class="mark">4,67</div><div class="task">✓<span class="line"></span></div>`;
}
const server = createServer((req,res)=>{
  if(req.url==='/icon.svg'){res.setHeader('Content-Type','image/svg+xml');res.end(readFileSync(new URL('icon.svg',store)));return;}
  res.setHeader('Content-Type','text/html;charset=utf-8');
  const script = text=>'<script>'+text+'</script>';
  const promo = req.url==='/promo';
  res.end('<!doctype html><html lang="ru"><meta charset="utf-8"><head><style>'+baseCSS+'\n'+styles+'</style></head><body>' +
    (promo?promoPage():req.url==='/estimate'?gradesPage():schedulePage())+
    (promo?'':script(setup)+code.map(script).join(''))+'</body></html>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let sequence=0;
async function connect(url){const socket=new WebSocket(url);await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});return socket;}
function rpc(socket,method,params={}){return new Promise((resolve,reject)=>{const id=++sequence;const timer=setTimeout(()=>{socket.removeEventListener('message',listener);reject(new Error('CDP timeout: '+method));},15000);function listener(event){const message=JSON.parse(event.data);if(message.id!==id)return;clearTimeout(timer);socket.removeEventListener('message',listener);if(message.error)reject(new Error(JSON.stringify(message.error)));else resolve(message.result);}socket.addEventListener('message',listener);socket.send(JSON.stringify({id,method,params}));});}
const profile=mkdtempSync(join(tmpdir(),'petedu-store-'));
let browser,control;
const sockets=[];
try{
  browser=spawn(process.env.CHROME_BIN||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-timer-throttling','--disable-renderer-backgrounding','--user-data-dir='+profile,'--remote-debugging-port=0','about:blank'],{stdio:['ignore','ignore','pipe']});
  const address=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(new Error('Chrome did not start')),15000);browser.once('error',error=>{clearTimeout(timer);reject(error);});browser.stderr.on('data',chunk=>{output+=chunk;const match=output.match(/DevTools listening on (ws:\/\/[^\s]+)/);if(match){clearTimeout(timer);resolve(match[1]);}});});
  control=await connect(address);
  for(const entry of [
    {route:'/schedule',file:'screenshots/01-homework.png',width:1280,height:800},
    {route:'/estimate',file:'screenshots/02-averages.png',width:1280,height:800},
    {route:'/promo',file:'promo-440x280.png',width:440,height:280}
  ]){
    const {targetId}=await rpc(control,'Target.createTarget',{url:'about:blank'});
    const targets=await(await fetch('http://'+new URL(address).host+'/json/list')).json();
    const socket=await connect(targets.find(target=>target.id===targetId).webSocketDebuggerUrl);sockets.push(socket);
    await rpc(socket,'Emulation.setDeviceMetricsOverride',{width:entry.width,height:entry.height,deviceScaleFactor:1,mobile:false});
    await rpc(socket,'Page.navigate',{url:'http://127.0.0.1:'+server.address().port+entry.route});
    async function evaluate(expression){const result=await rpc(socket,'Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw new Error(JSON.stringify(result.exceptionDetails));return result.result.value;}
    async function until(expression){for(let attempt=0;attempt<100;attempt++){if(await evaluate(expression))return;await new Promise(resolve=>setTimeout(resolve,100));}throw new Error('Preview did not become ready: '+entry.route);}
    await until('document.readyState === "complete"');
    if(entry.route==='/schedule'){
      await until('!!document.getElementById("petersburgedu-homework-checklist")');
      await evaluate('document.getElementById("petersburgedu-homework-checklist").shadowRoot.querySelector(".launch").click()');
      await until('document.getElementById("petersburgedu-homework-checklist").shadowRoot.querySelectorAll(".task").length === 3');
    }else if(entry.route==='/estimate')await until('document.querySelectorAll("[data-petedu-average]").length === 6');
    await evaluate('document.fonts.ready.then(()=>true)');
    await new Promise(resolve=>setTimeout(resolve,250));
    const shot=await rpc(socket,'Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    writeFileSync(new URL(entry.file,store),Buffer.from(shot.data,'base64'));
    console.log('Created store/'+entry.file);
    socket.close();sockets.pop();await rpc(control,'Target.closeTarget',{targetId});
  }
}finally{
  for(const socket of sockets)socket.close();control?.close();
  if(browser&&browser.exitCode===null){const ended=new Promise(resolve=>browser.once('exit',resolve));browser.kill();await ended;}
  server.close();rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
