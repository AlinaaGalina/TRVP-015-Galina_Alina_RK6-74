
let data,current
const el=id=>document.getElementById(id)
const [list,modal,form,fields,warning,submitBtn]=['list','modal','form','fields','warning','submitBtn'].map(el)
function esc(t){const a=document.createElement('span');a.textContent=t;return a.innerHTML}
const proc=id=>data.procedures.find(p=>p.id===id)
const visits=s=>data.visits.filter(v=>v.sid===s.id)
const types=s=>data.allowed.filter(a=>a.sid===s?.id).map(a=>a.pid)
const load=s=>visits(s).reduce((n,v)=>n+proc(v.pid).cost,0)
const date=s=>new Date(s.day+'T12:00').toLocaleDateString('ru-RU',{weekday:'short',day:'numeric',month:'long',year:'numeric'})
const title=p=>esc(p.title)+' ('+p.cost+'\u00A0б.)'
async function api(path,method='GET',body){
 const r=await fetch('/api/'+path,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 const result=await r.json()
 if(!r.ok)throw Error(result.error)
 return result
}
async function refresh(id){
 data=await api('schedule')
 show(data.shifts.find(s=>s.id===id)||data.shifts[0])
}
function show(s){
 current=s
 const last=el('tasklist-last')
 list.replaceChildren(last)
 data.shifts.forEach((shift,i)=>{
  const column=el('shift-template').content.firstElementChild.cloneNode(true)
  const find=selector=>column.querySelector(selector)
  column.id='shift-'+shift.id
  find('.tasklist-name').textContent=date(shift)
  find('.tasklist-name').title='ID: '+shift.id
  find('.shift-info span').textContent='Нагрузка: '+load(shift)+' / '+data.N
  find('.procedures').textContent=types(shift).map(pid=>proc(pid).title).join(', ')
  find('.edit-shift').onclick=()=>{current=shift;shiftForm(shift)}
  find('.delete-shift').onclick=()=>{current=shift;removeItem()}
  find('.add-task-btn').onclick=()=>{current=shift;visitForm()}
  const sample=find('.task')
  sample.remove()
  for(const v of visits(shift)){
   const card=sample.cloneNode(true)
   card.title='ID: '+v.id
   card.querySelector('.task-name').innerHTML=esc(v.patient)+'<br><small>'+title(proc(v.pid))+'</small>'
   card.querySelector('.move-back').onclick=()=>stepMove(v,i-1)
   card.querySelector('.move-forward').onclick=()=>stepMove(v,i+1)
   card.querySelector('.edit').onclick=()=>{current=shift;move(v)}
   card.querySelector('.delete').onclick=()=>{current=shift;removeItem(v)}
   find('.tasks-container').append(card)
  }
  list.insertBefore(column,last)
 })
 if(s)el('shift-'+s.id)?.scrollIntoView({block:'nearest'})
}
async function stepMove(v,index){
 const sid=data.shifts[index].id
 list.inert=true
 try{
  await api('visits/'+v.id,'PATCH',{sid})
  await refresh(sid)
 }catch(e){alert(e.message)}
 finally{list.inert=false}
}
function edit(html,save,caption='Сохранить'){
 fields.innerHTML=html;warning.textContent='';submitBtn.textContent=caption
 form.onsubmit=async e=>{
  e.preventDefault();submitBtn.disabled=true
  try{const id=await save(new FormData(form));modal.close();await refresh(id||current?.id)}
  catch(e){if(modal.open)warning.textContent=e.message;else alert(e.message)}
  finally{submitBtn.disabled=false}
 }
 modal.showModal()
}
function catalog(){
 edit('<h2>Процедуры</h2>'+data.procedures.map(p=>'<article>'+title(p)+'</article>').join('')+
 `<label>Новая процедура<input name="title" maxlength="150" required></label><label>Сложность от 1 до ${data.M}<input required type="number" name="cost" min="1" max="${data.M}"></label>`,
 async f=>{await api('procedures','POST',{title:f.get('title'),cost:+f.get('cost')})},'Добавить')
}
function shiftForm(s){
 edit(`<h2>${s?'Изменить смену':'Новая смена'}</h2><label>Дата<input required type="date" name="day" value="${s?.day||''}"></label>Выберите процедуры`+
 data.procedures.map(p=>`<label><input type="checkbox" name="ids" value="${p.id}" ${types(s).includes(p.id)?'checked':''}> ${title(p)}</label>`).join(''),
 async f=>(await api(s?'shifts/'+s.id:'shifts',s?'PUT':'POST',{day:f.get('day'),ids:f.getAll('ids').map(Number)})).id)
}
function visitForm(){
 edit('<h2>Новая запись</h2><label>ФИО пациента<input required maxlength="150" name="patient"></label><label>Процедура<select name="pid">'+types(current).map(i=>`<option value="${i}">${title(proc(i))}</option>`).join('')+'</select></label>',
 async f=>{await api('visits','POST',{sid:current.id,patient:f.get('patient'),pid:+f.get('pid')})})
}
function move(v){
 if(data.shifts.length<2)return alert('Сначала создайте ещё одну смену')
 edit('<h2>Перенос записи</h2>'+esc(v.patient)+'<br>'+title(proc(v.pid))+'<label>Новая смена<select name="sid">'+data.shifts.filter(s=>s!==current).map(s=>`<option value="${s.id}">${date(s)} (ID: ${s.id.slice(0,8)}) ${load(s)}/${data.N}</option>`).join('')+'</select></label>',
 async f=>{const sid=f.get('sid');await api('visits/'+v.id,'PATCH',{sid});return sid},'Перенести')
}
function removeItem(v){
 edit('<h2>Подтвердите удаление</h2><p>'+(v?'Удалить запись пациента '+esc(v.patient)+'?':'Удалить смену и все её записи?')+'</p>',
 async()=>{await api(v?'visits/'+v.id:'shifts/'+current.id,'DELETE')},'Удалить')
}
refresh().catch(e=>alert(e.message))