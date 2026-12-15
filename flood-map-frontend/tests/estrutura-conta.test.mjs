/** Estrutura de conta: ID único, ambiente isolado, migração legado só prod. */
process.env.KV_REST_API_URL='https://kv-fake.local'; process.env.KV_REST_API_TOKEN='fake';
process.env.NACOTA_AMBIENTE='preview';
const store=new Map(); let googlePayload=null;
global.fetch=async(url,opts={})=>{const u=String(url);
 if(u.startsWith('https://oauth2.googleapis.com')) return {ok:!!googlePayload,status:200,json:async()=>googlePayload};
 const [cmd,chave,...args]=JSON.parse(opts.body); let result=null;
 if(cmd==='GET')result=store.get(chave)??null;
 else if(cmd==='SET'){if(args.includes('NX')&&store.has(chave))result=null;else{store.set(chave,args[0]);result='OK';}}
 else if(cmd==='DEL')result=store.delete(chave)?1:0;
 else if(cmd==='SADD'){if(!store.has(chave))store.set(chave,new Set());const a=store.get(chave).size;store.get(chave).add(args[0]);result=store.get(chave).size-a;}
 else if(cmd==='SREM')result=store.get(chave)?.delete(args[0])?1:0;
 else if(cmd==='SMEMBERS')result=[...(store.get(chave)||[])];
 else if(cmd==='INCR'){const v=Number(store.get(chave)||0)+1;store.set(chave,String(v));result=v;}
 else if(cmd==='EXPIRE')result=1;
 return {ok:true,status:200,json:async()=>({result})};}
const auth=(await import('../api/auth/index.js')).default;
const conta=await import('../api/_conta.js');
let passou=0,falhou=0; const ok=(n,c)=>{c?passou++:falhou++;console.log(`${c?'ok':'FALHOU'} - ${n}`);};
const res=()=>({statusCode:0,body:null,setHeader(){},status(c){this.statusCode=c;return this;},json(b){this.body=b;return this;},end(){return this;}});
const req=(action,body={},token='')=>({method:'POST',body,query:{action},url:`/api/${action}`,headers:{origin:'https://x','x-forwarded-for':'1.1.1.1',...(token?{authorization:`Token ${token}`}:{})}});
const AUD='805141222292-s107aoun4h2d5vgrl2381t1iseivj28v.apps.googleusercontent.com';
const g=(name,email='rodolfo@ex.com',sub='sub-1')=>({iss:'https://accounts.google.com',exp:Math.floor(Date.now()/1000)+3600,aud:AUD,email_verified:'true',email,name,sub});

// Legado de produção no mesmo KV: preview NÃO pode enxergar
store.set('nacota:usuario:rodolfo@ex.com',JSON.stringify({nome:'Teste',email:'rodolfo@ex.com',provedor:'google',google_sub:'sub-1'}));
googlePayload=g('Rodolfo Bosse');
let r=res(); await auth(req('google',{credential:'x'}),r);
ok('preview ignora legado e usa nome do Google',r.body.usuario.nome==='Rodolfo Bosse');
ok('ID único usr_ (não e-mail)',/^usr_[0-9a-f]{32}$/.test(r.body.usuario.id));
const idPreview=r.body.usuario.id;
ok('chaves com prefixo preview', [...store.keys()].some(k=>k.startsWith('nacota:preview:usuario:usr_')));
ok('legado intocado pelo preview', store.has('nacota:usuario:rodolfo@ex.com'));
// Google sincroniza nome, mesmo ID
googlePayload=g('Rodolfo B.'); r=res(); await auth(req('google',{credential:'x'}),r);
ok('nome sincroniza e ID estável',r.body.usuario.nome==='Rodolfo B.'&&r.body.usuario.id===idPreview);
// E-mail muda, sub manda: mesmo ID
googlePayload=g('Rodolfo B.','novo@ex.com'); r=res(); await auth(req('google',{credential:'x'}),r);
ok('troca de e-mail mantém ID pelo sub',r.body.usuario.id===idPreview&&r.body.usuario.email==='novo@ex.com');

// Produção migra legado uma vez
process.env.NACOTA_AMBIENTE='prod';
store.set('nacota:perfil:rodolfo@ex.com',JSON.stringify({residencia:{nome:'Casa'}}));
googlePayload=g('Rodolfo Bosse'); r=res(); await auth(req('google',{credential:'x'}),r);
ok('prod migra legado p/ ID e nome do Google vence Teste',/^usr_/.test(r.body.usuario.id)&&r.body.usuario.nome==='Rodolfo Bosse');
ok('perfil legado migrado',r.body.usuario.residencia?.nome==='Casa');
ok('chaves legado removidas após migração',!store.has('nacota:usuario:rodolfo@ex.com')&&!store.has('nacota:perfil:rodolfo@ex.com'));
const idProd=r.body.usuario.id;
ok('ID prod diferente do preview (ambientes isolados)',idProd!==idPreview);
// Sessão legada (valor=e-mail) continua válida em prod
const {createHash}=await import('node:crypto');
const tokenLegado='a'.repeat(64);
store.set(`nacota:sessao:${createHash('sha256').update(tokenLegado).digest('hex')}`,'rodolfo@ex.com');
r=res(); await auth({...req('me',{},tokenLegado),method:'GET'},r);
ok('sessão legada migra e /me responde ID',r.statusCode===200&&r.body.usuario.id===idProd);
// Push legado migra em prod
store.set('nacota:push:index',new Set(['h1']));
store.set('nacota:push:h1',JSON.stringify({subscription:{endpoint:'https://push.ex/1',keys:{p256dh:'k',auth:'a'}},email:'rodolfo@ex.com',locais:[],ultimoAlertaLimiar:'atencao'}));
const subs=await conta.listarAssinaturasPush(conta.configKv());
ok('push legado migrado com usuarioId e estado preservado',subs.length===1&&subs[0].usuarioId===idProd&&subs[0].ultimoAlertaLimiar==='atencao');
ok('ambienteKv mapeia Vercel',conta.ambienteKv({VERCEL_ENV:'production'})==='prod'&&conta.ambienteKv({VERCEL_ENV:'preview'})==='preview');

// Recuperação de lugares: push locais + legado mesclado sem apagar destino
store.set('nacota:push:index', new Set(['h2']));
store.set('nacota:push:h2', JSON.stringify({subscription:{endpoint:'https://push.ex/2',keys:{p256dh:'k',auth:'a'}},email:'rodolfo@ex.com',locais:[{nome:'Residência Principal',endereco:'Rua Alfonso Haas, 145',cota:61,tipo:'residencia'},{nome:'Escola',endereco:'Rua Cel. Júlio May, 340',cota:32.8,tipo:'ponto'}]}));
store.set('nacota:perfil:rodolfo@ex.com', JSON.stringify({pontosInteresse:[{nome:'Trabalho',endereco:'Rua Bento Gonçalves, 529',cota:33}]}));
r=res(); await auth({...req('me',{},tokenLegado),method:'GET'},r);
ok('recupera ponto do perfil legado mesmo com destino existente', r.body.usuario.pontosInteresse?.some(p=>p.nome==='Trabalho'));
ok('recupera ponto dos locais do push', r.body.usuario.pontosInteresse?.some(p=>p.nome==='Escola'&&p.recuperado_de==='alerta-push'));
ok('residência existente não é sobrescrita pelo push', r.body.usuario.residencia?.nome==='Casa');
const perfilSalvo=JSON.parse(store.get([...store.keys()].find(k=>k.startsWith('nacota:prod:perfil:usr_'))));
ok('recuperado persiste no perfil do ID', perfilSalvo.pontosInteresse.length>=2);
ok('legado removido após mesclar', !store.has('nacota:perfil:rodolfo@ex.com'));
console.log(`\n${passou} passaram, ${falhou} falharam`); process.exit(falhou?1:0);
