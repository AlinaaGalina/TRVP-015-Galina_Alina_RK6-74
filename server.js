require('dotenv').config({quiet:true})
const express=require('express'), mysql=require('mysql2/promise')
const {randomUUID:id}=require('node:crypto')
const app=express(), M=5,N=15
app.use(express.json(),express.static(__dirname+'/public'))
let pool
function check(ok,msg){if(!ok) throw Object.assign(new Error(msg),{status:400})}
function name(s){
 check(typeof s==='string' && s.trim() && s.length<=150,'Введите от 1 до 150 символов')
 return s.trim()
}
async function start(){
 const options={host:process.env.DB_HOST||'127.0.0.1',port:Number(process.env.DB_PORT||3306),user:process.env.DB_USER||'root',password:process.env.DB_PASSWORD,dateStrings:true}
 const db=await mysql.createConnection(options)
 await db.query('create database if not exists trvp015 character set utf8mb4')
 await db.end()
 pool=mysql.createPool({...options,database:'trvp015'})
 for(const sql of [
 'create table if not exists shifts(id char(36) primary key, day date not null) engine=innodb',
 'create table if not exists procedures(id int auto_increment primary key,title varchar(150) unique not null,cost int not null check(cost between 1 and 5)) engine=innodb',
 'create table if not exists allowed(sid char(36),pid int,primary key(sid,pid),foreign key(sid) references shifts(id) on delete cascade,foreign key(pid) references procedures(id)) engine=innodb',
 'create table if not exists visits(id char(36) primary key,patient varchar(150) not null,sid char(36) not null,pid int not null,foreign key(sid,pid) references allowed(sid,pid) on delete cascade) engine=innodb',
 "insert ignore into procedures(title,cost) values ('Консультация',1),('Повторный приём',2),('ЭКГ',3),('УЗИ',4),('Комплексная диагностика',5)"
 ]) await pool.query(sql)
 app.listen(3000,'127.0.0.1',()=>console.log('http://127.0.0.1:3000'))
}
function route(method,path,fn){
 app[method]('/api/'+path,async(req,res)=>{
  const c=await pool.getConnection()
  const q=async(sql,...args)=>(await c.execute(sql,args))[0]
  try{
   await c.beginTransaction()
   const data=await fn(q,req.body||{},req.params.id)
   await c.commit()
   res.json(data||{ok:true})
  }catch(e){await c.rollback();throw e}finally{c.release()}
 })
}
route('get','schedule',async q=>({
 M,N,shifts:await q('select * from shifts order by day,id'),
 procedures:await q('select * from procedures order by id'),
 allowed:await q('select * from allowed'),visits:await q('select * from visits order by patient')
}))
route('post','procedures',async(q,b)=>{
 check(Number.isInteger(b.cost)&&b.cost>=1&&b.cost<=M,'Сложность должна быть от 1 до '+M)
 await q('insert into procedures(title,cost) values (?,?)',name(b.title),b.cost)
})
async function lock(q,sid){
 check(typeof sid==='string'&&sid.length===36&&(await q('select id from shifts where id=? for update',sid)).length,'Смена не найдена')
}
async function save(q,b,sid){
 check(/^\d{4}-\d\d-\d\d$/.test(b.day)&&Date.parse(b.day)===Date.parse(b.day)&&new Date(b.day).toISOString().startsWith(b.day)&&+b.day.slice(0,4)>=1000,'Проверьте дату')
 check(Array.isArray(b.ids)&&b.ids.length&&b.ids.every(Number.isInteger),'Выберите процедуры')
 if(sid){
  await lock(q,sid)
  const rows=await q('select pid from visits where sid=?',sid)
  check(rows.every(r=>b.ids.includes(r.pid)),'Сначала перенесите или удалите записи на исключаемые процедуры')
  await q('update shifts set day=? where id=?',b.day,sid)
  for(const r of await q('select pid from allowed where sid=?',sid))
   if(!b.ids.includes(r.pid)) await q('delete from allowed where sid=? and pid=?',sid,r.pid)
 }else{
  sid=id()
  await q('insert into shifts values (?,?)',sid,b.day)
 }
 for(const p of new Set(b.ids)) await q('insert into allowed values (?,?) on duplicate key update pid=pid',sid,p)
 return {id:sid}
}
route('post','shifts',save)
route('put','shifts/:id',save)
route('delete','shifts/:id',async(q,b,s)=>{await lock(q,s);await q('delete from shifts where id=?',s)})
async function assign(q,b,v){
 await lock(q,b.sid)
 let pid=b.pid
 if(v){
  const [old]=await q('select * from visits where id=? for update',v)
  check(old,'Запись не найдена')
  pid=old.pid
 }
 check(Number.isInteger(pid),'Выберите процедуру')
 const [p]=await q('select cost from allowed join procedures on pid=id where sid=? and pid=?',b.sid,pid)
 check(p,'В эту смену выбранная процедура недоступна')
 const [r]=await q('select sum(cost) as total from visits v join procedures p on v.pid=p.id where sid=? and v.id<>?',b.sid,v||'')
 check(Number(r.total)+p.cost<=N,'Превышена нагрузка смены. Максимум '+N+' баллов')
 if(v) await q('update visits set sid=? where id=?',b.sid,v)
 else await q('insert into visits values (?,?,?,?)',id(),name(b.patient),b.sid,pid)
}
route('post','visits',assign)
route('patch','visits/:id',assign)
route('delete','visits/:id',async(q,b,v)=>{await q('delete from visits where id=?',v)})
app.use((e,req,res,next)=>{
 if(!e.status) console.error(e.code)
 res.status(e.status||409).json({error:e.status?e.message:e.code==='ER_DUP_ENTRY'?'Такая процедура уже есть':'Ошибка базы данных. Обновите страницу и повторите попытку'})
})
start().catch(e=>{console.error(e.code,e.message);process.exit(1)})