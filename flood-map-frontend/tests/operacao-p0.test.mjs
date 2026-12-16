import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { montarBackup, validarBackup, planoRestauracao, executarBackup, restaurarBackup, chaveNoBackup } from '../api/_backup.js';
import { avaliarSaude } from '../api/_saude.js';
import { hashIp } from '../api/_abuso.js';
import { podeCarregarGoogle, carregarScriptsGoogle, __resetConsentimentoGoogleParaTeste } from '../src/services/consentimentoGoogle.js';
import { COOKIE_CONSENT_KEY, COOKIE_CONSENT_LEGACY_KEY, interpretarConsentimento, lerConsentimento, montarDecisaoConsentimento, salvarConsentimento } from '../src/services/consentimentoCookies.js';
let n=0; const t=(nome,fn)=>{fn();n++;console.log('ok',nome)};
const ta=async(nome,fn)=>{await fn();n++;console.log('ok',nome)};
// consentimento
t('sem escolha nao carrega google',()=>assert.equal(podeCarregarGoogle(null),false));
t('recusa nao carrega google',()=>assert.equal(podeCarregarGoogle({analytics:false}),false));
t('aceite carrega google',()=>assert.equal(podeCarregarGoogle({analytics:true}),true));
t('index sem script google no head',()=>{const h=readFileSync(new URL('../index.html',import.meta.url),'utf8');assert.ok(!h.includes('googletagmanager.com/gtag'));assert.ok(!h.includes('adsbygoogle.js'));});
t('injecao so com aceite e uma vez',()=>{__resetConsentimentoGoogleParaTeste();const inj=[];const doc={head:{appendChild:s=>inj.push(s)},createElement:()=>({}),querySelector:()=>null};assert.equal(carregarScriptsGoogle({analytics:false},doc,{}),false);assert.equal(inj.length,0);assert.equal(carregarScriptsGoogle({analytics:true},doc,{}),true);assert.equal(inj.length,2);assert.equal(carregarScriptsGoogle({analytics:true},doc,{}),false);});
t('consentimento v1 antigo nao vale para google e banner volta',()=>{const store=new Map([[COOKIE_CONSENT_LEGACY_KEY,JSON.stringify({analytics:true,version:'1.0'})]]);const storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};assert.equal(COOKIE_CONSENT_KEY,'floodway_cookie_consent_v2');assert.equal(lerConsentimento(storage),null);assert.equal(podeCarregarGoogle(lerConsentimento(storage)),false);});
t('consentimento v2 aceito e recusado sao lidos',()=>{assert.equal(interpretarConsentimento(JSON.stringify(montarDecisaoConsentimento(true))).analytics,true);assert.equal(interpretarConsentimento(JSON.stringify(montarDecisaoConsentimento(false))).analytics,false);assert.equal(interpretarConsentimento('{quebrado'),null);assert.equal(interpretarConsentimento(JSON.stringify({analytics:true,version:'1.0'})),null);});
t('salvar v2 remove decisao v1',()=>{const store=new Map([[COOKIE_CONSENT_LEGACY_KEY,'x']]);const storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};salvarConsentimento(storage,montarDecisaoConsentimento(false));assert.equal(store.has(COOKIE_CONSENT_LEGACY_KEY),false);assert.equal(lerConsentimento(storage).analytics,false);});
// backup
const P='nacota:prod:';
t('sessao e rl fora do backup',()=>{assert.equal(chaveNoBackup(P+'sessao:abc',P),false);assert.equal(chaveNoBackup(P+'usuario:usr_1',P),true);assert.equal(chaveNoBackup('nacota:preview:usuario:x',P),false);});
t('checksum valida e adulteracao falha',()=>{const b=montarBackup([{chave:P+'usuario:usr_1',tipo:'string',valor:'{}'}],{ambiente:'prod'});assert.equal(validarBackup(b,P).ok,true);b.entradas[0].valor='{"x":1}';assert.equal(validarBackup(b,P).ok,false);});
t('plano restaura string e set',()=>{const b=montarBackup([{chave:P+'a',tipo:'string',valor:'1'},{chave:P+'push:index',tipo:'set',valor:['h1']}],{ambiente:'prod'});assert.deepEqual(planoRestauracao(b),[['SET',P+'a','1'],['SADD',P+'push:index','h1']]);});
await ta('backup+restauracao dry-run e confirmada com kv falso',async()=>{
  const store=new Map([[P+'usuario:usr_1','{"id":"usr_1"}'],[P+'push:index',new Set(['h1'])],[P+'sessao:x','usr_1']]);
  const kvFn=async(cfg,c)=>{const [op,k,...r]=c;
    if(op==='SCAN')return ['0',[...store.keys()]];
    if(op==='TYPE')return store.get(k) instanceof Set?'set':'string';
    if(op==='GET')return store.get(k)??null;
    if(op==='SMEMBERS')return [...(store.get(k)||[])];
    if(op==='SET'){store.set(k,r[0]);return 'OK';}
    if(op==='SADD'){const s=store.get(k)||new Set();r.forEach(x=>s.add(x));store.set(k,s);return 1;}
    if(op==='DEL'){store.delete(k);return 1;}
    if(op==='SREM'){store.get(k)?.delete(r[0]);return 1;}
    throw new Error(op);};
  const r=await executarBackup({},kvFn,P,'prod');assert.equal(r.total_chaves,2);
  store.delete(P+'usuario:usr_1');
  const dry=await restaurarBackup({},kvFn,P,r.id);assert.equal(dry.dry_run,true);assert.equal(store.has(P+'usuario:usr_1'),false);
  const conf=await restaurarBackup({},kvFn,P,r.id,{confirmar:true});assert.equal(conf.ok,true);assert.equal(store.get(P+'usuario:usr_1'),'{"id":"usr_1"}');
});
// saude
t('saude ok leitura fresca',()=>assert.equal(avaliarSaude({kvOk:true,leitura:{nivel:15,_buscado_em:Date.now()-60000}}).ok,true));
t('saude degradada leitura velha',()=>assert.ok(avaliarSaude({kvOk:true,leitura:{nivel:15,_buscado_em:Date.now()-3*3600e3}}).problemas.includes('leitura_velha')));
t('saude degradada sem kv',()=>assert.equal(avaliarSaude({kvOk:false,leitura:null}).ok,false));
// abuso
t('hash ip nao expoe ip',()=>{assert.ok(!hashIp('1.2.3.4').includes('1.2'));assert.equal(hashIp('1.2.3.4'),hashIp('1.2.3.4'));});
// guarda de funções serverless (teto Hobby = 12; meta interna <= 11)
t('funcoes serverless no maximo 11 e backup consolidado',()=>{
  const api=new URL('../api/',import.meta.url);
  const arquivos=[];
  const varrer=(dir,rel='')=>{for(const e of readdirSync(dir,{withFileTypes:true})){const r=rel+e.name;if(e.isDirectory())varrer(new URL(r+'/',api),r+'/');else if(e.name.endsWith('.js')&&!e.name.startsWith('_'))arquivos.push(r);}};
  varrer(api);
  assert.ok(arquivos.length<=11,`funcoes=${arquivos.length}: ${arquivos.join(', ')}`);
  assert.ok(!arquivos.includes('cron/backup-kv.js'));
  assert.ok(!arquivos.some(a=>a.startsWith('analytics/')));
  const vj=JSON.parse(readFileSync(new URL('../vercel.json',import.meta.url),'utf8'));
  assert.equal(vj.schedules['backup-kv'].path,'/api/cron/aquecer-cota?tarefa=backup');
});
console.log(`operacao-p0: ${n} testes passando`);
