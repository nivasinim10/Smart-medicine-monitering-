import React,{useEffect,useState} from 'react';import{createRoot}from'react-dom/client';import{Activity,LayoutDashboard,Users,Pill,CalendarClock,HardDrive,History,Bell,LogOut,Plus,RefreshCw,ShieldCheck,HeartPulse,CheckCircle2,Clock,AlertCircle,Trash2,Menu,X,UserRound,Sun,Moon,FileText}from'lucide-react';import './style.css';
const API=import.meta.env.VITE_API_URL||'http://localhost:3000/api/v1';
const labels={dashboard:'Overview',patients:'Patients',medications:'Medications',prescriptions:'Prescriptions',schedules:'Schedules',devices:'Devices',history:'Dose History',notifications:'Notifications',profile:'My Profile',sounds:'Reminder Sound'};
const icons={dashboard:LayoutDashboard,patients:Users,medications:Pill,prescriptions:FileText,schedules:CalendarClock,devices:HardDrive,history:History,notifications:Bell,profile:UserRound,sounds:Bell};
function App(){const [token,setToken]=useState(sessionStorage.getItem('sm_token')||'');const [user,setUser]=useState(JSON.parse(sessionStorage.getItem('sm_user')||'null'));const [tab,setTab]=useState('dashboard');const [patients,setPatients]=useState([]);const [patientId,setPatientId]=useState('');const [data,setData]=useState({});const [loading,setLoading]=useState(false);const [error,setError]=useState('');const [success,setSuccess]=useState('');const [modal,setModal]=useState('');const [form,setForm]=useState({});const [mobile,setMobile]=useState(false);const [prescriptions,setPrescriptions]=useState([]);const caregiver=user?.role==='CAREGIVER';const [theme,setTheme]=useState(()=>localStorage.getItem('smartmed_theme')||'light');useEffect(()=>{document.documentElement.dataset.theme=theme;localStorage.setItem('smartmed_theme',theme)},[theme]);
async function request(path,options={}){const isForm=options.body instanceof FormData;const res=await fetch(API+path,{...options,headers:{...(!isForm?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{}),...options.headers}});let out;try{out=await res.json()}catch{throw Error('Server returned an invalid response')}if(!res.ok||out.success===false)throw Error(out.message||out.error||`Request failed (${res.status})`);return out}
function toast(message,isError=false){if(isError){setError(message);setSuccess('')}else{setSuccess(message);setError('')}setTimeout(()=>{setError('');setSuccess('')},5500)}
async function authenticate(mode,values){try{setLoading(true);const out=await request('/auth/'+mode,{method:'POST',body:JSON.stringify(values)});if(mode==='login'&&values.expectedRole&&out.user.role!==values.expectedRole)throw Error('This account belongs to the '+out.user.role.toLowerCase()+' portal. Select the correct sign-in.');sessionStorage.setItem('sm_token',out.token);sessionStorage.setItem('sm_user',JSON.stringify(out.user));setToken(out.token);setUser(out.user);setTab('dashboard')}catch(e){toast(e.message,true)}finally{setLoading(false)}}
async function refresh(){if(!token)return;setLoading(true);try{let ps=patients;if(caregiver){const r=await request('/patients');ps=r.patients||[];setPatients(ps)}const id=caregiver?(ps.some(p=>p._id===patientId)?patientId:ps[0]?._id):undefined;if(caregiver&&id!==patientId)setPatientId(id||'');const suffix=id?'?patientId='+encodeURIComponent(id):'';if(caregiver&&!id){setData({});return}const [dash,meds,sch,dev,hist,notif,docs]=await Promise.allSettled([request('/dashboard/today'+suffix),request('/medications'+suffix),request('/schedules'+suffix),request('/devices'+suffix),request('/dose-events/history'+suffix),request('/notifications'),request('/prescriptions'+suffix)]);const vals=[dash,meds,sch,dev,hist,notif];const keys=['dashboard','medications','schedules','devices','events','notifications'];setPrescriptions(docs.status==='fulfilled'?(docs.value.prescriptions||[]):[]);const result={};vals.forEach((r,i)=>{if(r.status==='fulfilled')result[keys[i]]=r.value[keys[i]]||[];else result[keys[i]]=[]});setData(result);const failed=vals.find(x=>x.status==='rejected');if(failed)toast(failed.reason.message,true)}catch(e){toast(e.message,true)}finally{setLoading(false)}}
useEffect(()=>{refresh()},[token,patientId]);async function logout() {
  try {
    await cancelMedicineNotifications();
  } catch (error) {
    toast('Unable to cancel phone reminders. Please try again.', true);
    return;
  }

  sessionStorage.removeItem('sm_token');
  sessionStorage.removeItem('sm_user');

  setToken('');
  setUser(null);
  setData({});
  setPatients([]);
}
async function submit(e){e.preventDefault();try{setLoading(true);const cfg={patient:{path:'/patients',body:form},medication:{path:'/medications',body:{...form,patientId}},schedule:{path:'/schedules',body:{...form,patientId,missedAfterMinutes:Number(form.missedAfterMinutes||10)}},device:{path:'/devices',body:{...form,patientId}}}[modal];if(!cfg)return;const out=await request(cfg.path,{method:'POST',body:JSON.stringify(cfg.body)});if(modal==='device'&&out.deviceKey){window.prompt('IMPORTANT: Copy and securely store this device key now. It will not be shown again:',out.deviceKey)}setModal('');setForm({});toast('Saved successfully');await refresh()}catch(e){toast(e.message,true)}finally{setLoading(false)}}
async function undoDose(id){if(!window.confirm('Undo Taken for this dose?'))return;try{await request('/dose-events/'+id+'/undo',{method:'POST'});toast('Taken status undone');await refresh()}catch(e){toast(e.message,true)}}
async function acknowledgeDose(id){try{await request('/dose-events/'+id+'/acknowledge',{method:'POST',body:JSON.stringify({})});toast('Dose acknowledgement recorded');await refresh()}catch(e){toast(e.message,true)}}async function updateStock(m){const q=window.prompt('Enter the current number of tablets for '+m.name, String(m.stockQuantity??0));if(q===null)return;const t=window.prompt('Refill alert threshold (tablets)',String(m.refillThreshold??3));if(t===null)return;try{await request('/medications/'+m._id+'/stock',{method:'PATCH',body:JSON.stringify({quantity:Number(q),refillThreshold:Number(t),unitsPerDose:Number(m.unitsPerDose||1)})});toast('Medicine stock updated');await refresh()}catch(e){toast(e.message,true)}}async function downloadPrescription(doc){try{const res=await fetch(API+'/prescriptions/'+doc._id+'/file',{headers:{Authorization:'Bearer '+token}});if(!res.ok)throw Error('Unable to download prescription');const blob=await res.blob(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=doc.originalName||'prescription';a.click();URL.revokeObjectURL(url)}catch(e){toast(e.message,true)}}async function uploadPrescription(file){if(!file)return;if(file.size>8*1024*1024){toast('Prescription must be smaller than 8 MB',true);return}const fileBase64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(file)});try{await request('/prescriptions',{method:'POST',body:JSON.stringify({fileBase64,mimeType:file.type,originalName:file.name,...(caregiver?{patientId}:{})})});toast('Prescription uploaded');await refresh()}catch(e){toast(e.message,true)}}async function removeMedicine(id){if(!window.confirm('Deactivate this medication?'))return;try{await request('/medications/'+id,{method:'DELETE'});toast('Medication deactivated');refresh()}catch(e){toast(e.message,true)}}
async function removeDevice(deviceId){
  if(!window.confirm(
    'Are you sure you want to delete this device? ' +
    'It will need to be registered again to reconnect.'
  )) return;

  try{
    setLoading(true);

    await request(
      '/devices/'+encodeURIComponent(deviceId),
      {method:'DELETE'}
    );

    toast('Device deleted successfully');
    await refresh();

  }catch(e){
    toast(e.message,true);
  }finally{
    setLoading(false);
  }
}
async function readNotification(id){try{await request('/notifications/'+id+'/read',{method:'PATCH'});refresh()}catch(e){toast(e.message,true)}}
const meds=data.medications||[],schedules=(data.schedules||[]).filter(s=>s.enabled&&meds.some(m=>m._id===s.medicationId)),devices=data.devices||[],events=(data.events||[]).filter(e=>e.status!=='CANCELLED'),notifications=data.notifications||[],slots=data.dashboard?.slots||{};const patientName=caregiver?patients.find(p=>p._id===patientId)?.name:user?.name;
if(!token)return <Auth onSubmit={authenticate} loading={loading} error={error}/>;if(user?.mustChangePassword)return <PasswordChange token={token} onDone={u=>{setUser(u);sessionStorage.setItem('sm_user',JSON.stringify(u));}} onLogout={logout}/>;
const menu=Object.keys(labels).filter(k=>caregiver||['dashboard','medications','schedules','history','notifications','prescriptions','profile','sounds'].includes(k));return <div className="shell"><aside className={'sidebar '+(mobile?'open':'')}><div className="brand"><span className="brand-icon"><HeartPulse size={25}/></span><span>smart<span className="accent">med</span><small>MEDICINE COMPANION</small></span><button className="mobile-close" onClick={()=>setMobile(false)}><X/></button></div><div className="nav-title">WORKSPACE</div><nav>{menu.map(k=>{const I=icons[k];return <button key={k} className={'nav-item '+(tab===k?'active':'')} onClick={()=>{setTab(k);setMobile(false)}}><I size={19}/>{labels[k]}{k==='notifications'&&notifications.filter(n=>!n.read).length>0&&<span className="dot"/>}</button>})}</nav><div className="sidebar-bottom"><div className="security"><ShieldCheck size={18}/> Secure care workspace</div><button className="nav-item" onClick={logout}><LogOut size={18}/> Sign out</button></div></aside><main className="main"><header className="topbar"><button className="hamburger" onClick={()=>setMobile(true)}><Menu/></button><span className="breadcrumb">Workspace <span>/</span> <b>{labels[tab]}</b></span><div className="top-actions"><button className="icon-button theme-toggle" type="button" title={theme==='dark'?'Light mode':'Dark mode'} aria-label="Toggle dark mode" onClick={()=>setTheme(t=>t==='dark'?'light':'dark')}>{theme==='dark'?<Sun size={19}/>:<Moon size={19}/>}</button><button className="icon-button" title="Refresh" onClick={refresh}><RefreshCw size={19}/></button><div className="avatar">{user?.name?.slice(0,1).toUpperCase()}</div><span className="user-label"><b>{user?.name}</b><small>{caregiver?'Caregiver':'Patient'}</small></span></div></header><div className="content">{error&&<div className="notice error">{error}</div>}{success&&<div className="notice good">{success}</div>}<div className="page-head"><div><div className="eyebrow">{caregiver?'CAREGIVER WORKSPACE':'MY MEDICINE COMPANION'}</div><h1>{tab==='dashboard'?`Good ${new Date().getHours()<12?'morning':new Date().getHours()<17?'afternoon':'evening'}, ${user?.name?.split(' ')[0]}`:labels[tab]} <span className="wave">{tab==='dashboard'?'✳':''}</span></h1><p>{tab==='dashboard'?caregiver?'A clear view of medications, schedules, and daily care.':'Your medicines, reminders and dose history — all in one place.':'Manage and review '+labels[tab].toLowerCase()+' in one place.'}</p></div>{caregiver&&patients.length>0&&tab!=='patients'&&<select className="patient-select" value={patientId} onChange={e=>setPatientId(e.target.value)}>{patients.map(p=><option key={p._id} value={p._id}>{p.name}</option>)}</select>}</div>
{loading&&<div className="loading">Syncing with backend…</div>}
{tab==='dashboard'&&<><NativeNotificationPanel
  schedules={schedules}
  medications={meds}
  patientName={patientName}
  loading={loading}
/><BrowserReminder key={token+':'+(caregiver?patientId:user?._id)} request={request} patientId={caregiver?patientId:undefined} disabled={caregiver&&!patientId}/><div className="stats"><Stat icon={Pill} label="Active medicines" value={meds.length} tone="purple"/><Stat icon={CalendarClock} label="Daily schedules" value={schedules.filter(s=>s.enabled).length} tone="blue"/><Stat icon={CheckCircle2} label="Taken today" value={Object.values(slots).filter(s=>s.status==='TAKEN').length} tone="green"/>{caregiver?<Stat icon={HardDrive} label="Registered devices" value={devices.length} tone="orange"/>:<Stat icon={Clock} label="Upcoming doses" value={schedules.filter(s=>s.enabled).length} tone="orange"/>}</div><div className="section-grid"><section className="panel"><div className="panel-head"><div><h2>Today's medicine plan</h2><p>{patientName||'Your patient'} · {data.dashboard?.date||new Date().toLocaleDateString()}</p></div><span className="tag">DAILY VIEW</span></div><div className="slot-grid">{['morning','afternoon','night'].filter(slot=>schedules.some(s=>s.slot===slot&&meds.some(m=>m._id===s.medicationId))).map(slot=>{const s=slots[slot]||{status:'NONE'};const med=meds.find(m=>m.slot===slot);return <div className="slot" key={slot}><div className="slot-top"><span className="slot-emoji">{{morning:'☀️',afternoon:'🌤️',night:'🌙'}[slot]}</span><Status status={s.status}/></div><h3>{slot[0].toUpperCase()+slot.slice(1)}</h3><strong>{med?.name||'No medicine assigned'}</strong><div className="slot-dose-details">{med?.dosage&&<span className="slot-dosage">{med.dosage}</span>}{schedules.find(x=>x.slot===slot)?.time&&<span className="slot-time"><Clock size={13}/>{schedules.find(x=>x.slot===slot).time}</span>}</div>{caregiver&&s._id&&s.status==='TAKEN'&&s.source==='APP_CAREGIVER'&&<button className="undo-action" onClick={()=>undoDose(s._id)}>Undo Taken</button>}{caregiver&&s._id&&s.status!=='TAKEN'&&<button className="taken-action" onClick={()=>acknowledgeDose(s._id)}><CheckCircle2 size={17}/> Mark as Taken</button>}</div>})}</div><p className="hint">Dose status is updated by the connected smart medicine device.</p></section><section className="panel"><div className="panel-head"><div><h2>Recent activity</h2><p>Latest medication events</p></div></div>{events.length?events.slice(0,5).map((e,i)=><div className="activity" key={e._id||i}><span className="activity-icon"><Activity size={18}/></span><div><b>{e.slot||'Dose'} · {e.status||'Event'}</b><small>{formatDate(e.scheduledTime||e.createdAt)}</small></div><Status status={e.status}/></div>):<Empty text="No dose activity recorded yet."/>}</section></div></>}
{tab==='patients'&&<section className="panel"><div className="panel-head"><div><h2>People in your care</h2><p>Create patient accounts with their own email and temporary password. Patients must change it at first sign-in.</p></div><button className="primary" onClick={()=>{setForm({});setModal('patient')}}><Plus size={17}/> Add patient</button></div><div className="cards">{patients.map(p=><div className="person-card" key={p._id}><div className="person-icon">{p.name?.[0]}</div><div><h3>{p.name}</h3><p>{p.email}</p><span className="tag">PATIENT</span></div><button className="outline" onClick={()=>{setPatientId(p._id);setTab('dashboard')}}>View dashboard</button></div>)}</div>{!patients.length&&<Empty text="Add your first patient to start managing medicines."/>}</section>}
{tab==='medications'&&<section className="panel"><div className="panel-head"><div><h2>Medication inventory</h2><p>Medicines assigned to {patientName||'this patient'}.</p></div>{caregiver&&patientId&&<button className="primary" onClick={()=>{setForm({slot:'morning'});setModal('medication')}}><Plus size={17}/> Add medication</button>}</div><div className="table-wrap"><table><thead><tr><th>MEDICATION</th><th>DOSAGE</th><th>TIME SLOT</th><th>INSTRUCTIONS</th><th>STOCK</th><th>REFILL AT</th><th>ACTION</th></tr></thead><tbody>{meds.map(m=><tr key={m._id}><td><b>{m.name}</b></td><td>{m.dosage||'—'}</td><td><span className="chip">{m.slot}</span></td><td>{m.instructions||'—'}</td><td><b>{m.stockQuantity??0}</b> tablets {(Number(m.stockQuantity??0)<=Number(m.refillThreshold??3))&&<span className="tag">REFILL</span>}</td><td>{m.refillThreshold??3}</td><td><button className="outline" onClick={()=>updateStock(m)}>Update stock</button>{caregiver&&<button className="danger-icon" title="Deactivate" onClick={()=>removeMedicine(m._id)}><Trash2 size={17}/></button>}</td></tr>)}</tbody></table>{!meds.length&&<Empty text="No active medications found."/>}</div></section>}
{tab==='schedules'&&<section className="panel"><div className="panel-head"><div><h2>Medication schedules</h2><p>Daily reminders and missed-dose thresholds.</p></div>{caregiver&&patientId&&<button className="primary" onClick={()=>{setForm({slot:'morning',missedAfterMinutes:10});setModal('schedule')}}><Plus size={17}/> Add schedule</button>}</div><div className="table-wrap"><table><thead><tr><th>SLOT</th><th>MEDICATION</th><th>TIME</th><th>MISSED AFTER</th><th>STATUS</th></tr></thead><tbody>{schedules.map(s=><tr key={s._id}><td className="capitalize"><b>{s.slot}</b></td><td>{meds.find(m=>m._id===s.medicationId)?.name||'—'}</td><td>{s.time}</td><td>{s.missedAfterMinutes} min</td><td><span className="chip">{s.enabled?'Enabled':'Disabled'}</span></td></tr>)}</tbody></table>{!schedules.length&&<Empty text="No schedules configured."/>}</div></section>}
{tab==='devices'&&<section className="panel"><div className="panel-head"><div><h2>Connected medicine boxes</h2><p>Device registration and latest reported telemetry.</p></div>{caregiver&&patientId&&<button className="primary" onClick={()=>{setForm({});setModal('device')}}><Plus size={17}/> Register device</button>}</div><div className="cards">{devices.map(d=><div className="device-card" key={d._id||d.deviceId}><div className="device-icon"><HardDrive/></div><h3>{d.name||'Smart Medicine Box'}</h3><p>Device ID: {d.deviceId}</p><div className="device-metrics"><span>Battery: <b>{d.batteryLevel??'—'}{d.batteryLevel!=null?'%':''}</b></span><span>Wi-Fi: <b>{d.wifiSignal??'—'}</b></span></div><small>
  Last seen: {formatDate(d.lastSeenAt||d.lastHeartbeatAt)}
</small>

{caregiver&&(
  <div className="device-actions">
    <button
      type="button"
      className="delete-device-btn"
      disabled={loading}
      onClick={()=>removeDevice(d.deviceId)}
    >
      <Trash2 size={16}/>
      Delete Device
    </button>
  </div>
)}</div>)}</div>{!devices.length&&<Empty text="No smart medicine devices registered."/>}</section>}
{tab==='history'&&<section className="panel"><div className="panel-head"><div><h2>Dose event history</h2><p>Recorded dose events, most recent first.</p></div><span className="tag">{events.length} RECORDS</span></div><div className="table-wrap"><table><thead><tr><th>DATE & TIME</th><th>SLOT</th><th>STATUS</th><th>RECORDED AT</th><th>ACTION</th></tr></thead><tbody>{events.map((e,i)=><tr key={e._id||i}><td>{formatDate(e.scheduledTime)}</td><td className="capitalize">{e.slot}</td><td><Status status={e.status}/></td><td>{formatDate(e.acknowledgedTime||e.updatedAt||e.createdAt)}</td><td>{caregiver&&e.status!=='TAKEN'&&<button className="outline" onClick={()=>acknowledgeDose(e._id)}>Mark as Taken</button>}{caregiver&&e.status==='TAKEN'&&e.source==='APP_CAREGIVER'&&<button className="outline undo-action" onClick={()=>undoDose(e._id)}>Undo Taken</button>}{e.status==='TAKEN'&&<small>{e.source||'Acknowledged'}{e.wasMissed?' · late acknowledgement':''}</small>}</td></tr>)}</tbody></table>{!events.length&&<Empty text="No dose events have been recorded."/>}</div></section>}
{tab==='prescriptions'&&<section className="panel"><div className="panel-head"><div><h2>Patient prescriptions</h2><p>Upload and securely access prescription PDFs or images.</p></div><label className="primary" style={{cursor:'pointer'}}>Upload prescription<input type="file" accept="application/pdf,image/png,image/jpeg" style={{display:'none'}} onChange={e=>uploadPrescription(e.target.files?.[0])}/></label></div><div className="cards">{prescriptions.map(doc=><div className="person-card" key={doc._id}><div className="person-icon"><Pill/></div><div><h3>{doc.originalName||'Prescription'}</h3><p>Uploaded {formatDate(doc.createdAt)}</p><span className="tag">{doc.mimeType||'DOCUMENT'}</span></div><button className="outline" onClick={()=>downloadPrescription(doc)}>View / download</button></div>)}</div>{!prescriptions.length&&<Empty text="No prescriptions uploaded yet."/>}</section>}{tab==='profile'&&<section className="panel"><div className="panel-head"><div><h2>My Profile</h2><p>Manage your account and update your password securely.</p></div></div><div className="profile-details"><p><b>Name:</b> {user?.name}</p><p><b>Email:</b> {user?.email}</p><p><b>Account:</b> {caregiver?'Caregiver':'Patient'}</p></div><ProfilePasswordForm token={token}/></section>}
{tab==='sounds'&&<ReminderSound key={token+':'+(caregiver?patientId:user?._id)} request={request} patientId={caregiver?patientId:undefined} disabled={caregiver&&!patientId}/>}
{tab==='notifications'&&<section className="panel"><div className="panel-head"><div><h2>Notifications</h2><p>Updates and reminders from your care system.</p></div></div>{notifications.length?notifications.map((n,i)=><div className="notification" key={n._id||i}><div className="activity-icon"><Bell size={19}/></div><div className="notification-body"><h3>{n.title||n.type||'Notification'}</h3><p>{n.body||n.message||'You have a new notification.'}</p><small>{formatDate(n.createdAt)}</small></div>{!n.read&&<button className="outline" onClick={()=>readNotification(n._id)}>Mark read</button>}</div>):<Empty text="You're all caught up. No notifications yet."/>}</section>}
<footer>SmartMed · Connected care, made simpler. <span>For tracking support only; not a substitute for medical advice.</span></footer></div></main>{modal&&<div className="overlay" onClick={()=>setModal('')}><div className="modal" onClick={e=>e.stopPropagation()}><div className="modal-head"><div><div className="eyebrow">SMARTMED</div><h2>Add {modal}</h2></div><button className="icon-button" onClick={()=>setModal('')}><X/></button></div><form onSubmit={submit} className="form">{modal==='patient'&&<><Field label="Patient name" name="name" form={form} setForm={setForm} required/><Field label="Email address" name="email" type="email" form={form} setForm={setForm} required/><Field label="Temporary password (min. 10 characters)" name="password" type="password" form={form} setForm={setForm} required minLength={10}/></>}{modal==='medication'&&<><Field label="Medicine name" name="name" form={form} setForm={setForm} required/><Field label="Dosage" name="dosage" form={form} setForm={setForm}/><Field label="Instructions" name="instructions" form={form} setForm={setForm}/><Field label="Initial tablet quantity" name="stockQuantity" type="number" min="0" form={form} setForm={setForm} required/><Field label="Tablets per dose" name="unitsPerDose" type="number" min="1" form={form} setForm={setForm}/><Field label="Low-stock alert threshold" name="refillThreshold" type="number" min="0" form={form} setForm={setForm}/><SelectField label="Time slot" name="slot" values={['morning','afternoon','night']} form={form} setForm={setForm}/></>}{modal==='schedule'&&<><SelectField label="Time slot" name="slot" values={['morning','afternoon','night']} form={form} setForm={setForm}/><label>Medication<select required value={form.medicationId||''} onChange={e=>setForm({...form,medicationId:e.target.value})}><option value="">Select medicine</option>{meds.filter(m=>m.slot===(form.slot||'morning')).map(m=><option key={m._id} value={m._id}>{m.name}</option>)}</select></label><Field label="Daily time" name="time" type="time" form={form} setForm={setForm} required/><Field label="Mark missed after (minutes)" name="missedAfterMinutes" type="number" min="10" form={form} setForm={setForm} required/></>}{modal==='device'&&<><Field label="Device ID" name="deviceId" form={form} setForm={setForm} required/><Field label="Device name" name="name" form={form} setForm={setForm}/></>}<div className="modal-actions"><button type="button" className="outline" onClick={()=>setModal('')}>Cancel</button><button className="primary" disabled={loading}>{loading?'Saving…':'Save '+modal}</button></div></form></div></div>}</div>}
function ThemeControl(){const [theme,setTheme]=useState(()=>localStorage.getItem('smartmed_theme')||'light');useEffect(()=>{document.documentElement.dataset.theme=theme},[theme]);return <button type="button" className="icon-button theme-toggle auth-theme-toggle" aria-label="Toggle dark mode" title={theme==='dark'?'Light mode':'Dark mode'} onClick={()=>{const next=theme==='dark'?'light':'dark';setTheme(next);localStorage.setItem('smartmed_theme',next);document.documentElement.dataset.theme=next}}>{theme==='dark'?<Sun size={20}/>:<Moon size={20}/>}</button>}
function Field({label,name,form,setForm,type='text',...rest}){return <label>{label}<input type={type} value={form[name]??''} onChange={e=>setForm({...form,[name]:e.target.value})} {...rest}/></label>};function SelectField({label,name,values,form,setForm}){return <label>{label}<select value={form[name]||values[0]} onChange={e=>setForm({...form,[name]:e.target.value})}>{values.map(v=><option key={v} value={v}>{v}</option>)}</select></label>};function Status({status}){const s=(status||'NONE').toUpperCase();return <span className={'status '+(s==='TAKEN'?'taken':s==='MISSED'?'missed':'pending')}>{s==='TAKEN'?<CheckCircle2 size={13}/>:s==='MISSED'?<AlertCircle size={13}/>:<Clock size={13}/>} {s.replace('_',' ')}</span>};function Stat({icon:Icon,label,value,tone}){return <div className="stat"><div className={'stat-icon '+tone}><Icon size={22}/></div><p>{label}</p><h2>{value}</h2></div>};function Empty({text}){return <div className="empty"><Activity size={26}/><p>{text}</p></div>};function formatDate(x){if(!x)return '—';const d=new Date(x);return Number.isNaN(d.getTime())?'—':d.toLocaleString()};function Auth({onSubmit,loading,error}){const[mode,setMode]=useState('login'),[portal,setPortal]=useState('CAREGIVER'),[form,setForm]=useState({name:'',email:'',password:''});return <div className="auth-page"><ThemeControl/><div className="auth-left"><div className="auth-brand"><HeartPulse/> smartmed</div><div className="auth-hero"><span className="auth-pill">CONNECTED HEALTHCARE</span><h1>Better care.<br/>One dose<br/><em>at a time.</em></h1><p>Separate, secure workspaces for caregivers and patients.</p><div className="auth-feature"><ShieldCheck/> Private, role-based accounts</div><div className="auth-feature"><Activity/> Medication and dose tracking</div></div><div className="auth-copyright">© 2026 SmartMed · Medicine Companion</div></div><div className="auth-right"><div className="auth-card"><div className="auth-mini"><span className="brand-icon"><HeartPulse/></span></div><h2>{mode==='login'?'Welcome back':'Create caregiver account'}</h2><p>{mode==='login'?'Choose your portal and sign in with your own account.':'Caregivers create patient accounts after signing in.'}</p><div className="portal-switch"><button type="button" className={portal==='CAREGIVER'?'selected':''} onClick={()=>{setPortal('CAREGIVER');setMode('login')}}><Users size={17}/> Caregiver</button><button type="button" className={portal==='PATIENT'?'selected':''} onClick={()=>{setPortal('PATIENT');setMode('login')}}><HeartPulse size={17}/> Patient</button></div>{error&&<div className="notice error">{error}</div>}<form className="form" onSubmit={e=>{e.preventDefault();onSubmit(mode,mode==='login'?{email:form.email,password:form.password,expectedRole:portal}:{...form})}}>{mode==='register'&&<Field label="Full name" name="name" form={form} setForm={setForm} required/>}<Field label="Email address" name="email" type="email" form={form} setForm={setForm} required/><Field label="Password" name="password" type="password" form={form} setForm={setForm} minLength={6} required/><button className="primary auth-submit" disabled={loading}>{loading?'Please wait…':mode==='login'?`Sign in as ${portal.toLowerCase()} →`:'Create caregiver account →'}</button></form>{portal==='CAREGIVER'?<p className="auth-switch">{mode==='login'?"Don't have an account? ":'Already registered? '}<button onClick={()=>setMode(mode==='login'?'register':'login')}>{mode==='login'?'Register as caregiver':'Sign in'}</button></p>:<p className="auth-switch">Your caregiver creates your patient account and temporary password.</p>}<div className="auth-note"><ShieldCheck size={15}/> Your account determines what you can access.</div></div></div></div>}
function PasswordChange({token,onDone,onLogout}){const [currentPassword,setCurrent]=useState(''),[newPassword,setNew]=useState(''),[confirm,setConfirm]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);async function save(e){e.preventDefault();if(newPassword!==confirm)return setError('New passwords do not match');setBusy(true);setError('');try{const res=await fetch(API+'/auth/change-password',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({currentPassword,newPassword})});const data=await res.json();if(!res.ok)throw Error(data.message||'Password update failed');const me=await fetch(API+'/auth/me',{headers:{Authorization:'Bearer '+token}});const result=await me.json();if(!me.ok)throw Error(result.message||'Unable to reload account');onDone(result.user)}catch(e){setError(e.message)}finally{setBusy(false)}}return <div className="password-page"><ThemeControl/><div className="password-card"><HeartPulse size={36}/><h1>Secure your patient account</h1><p>Your caregiver provided a temporary password. Set your own password before viewing your medicines.</p>{error&&<div className="notice error">{error}</div>}<form className="form" onSubmit={save}><label>Temporary password<input type="password" autoComplete="current-password" required value={currentPassword} onChange={e=>setCurrent(e.target.value)}/></label><label>New password (10+ characters)<input type="password" autoComplete="new-password" required minLength={10} value={newPassword} onChange={e=>setNew(e.target.value)}/></label><label>Confirm new password<input type="password" autoComplete="new-password" required value={confirm} onChange={e=>setConfirm(e.target.value)}/></label><button className="primary" disabled={busy}>{busy?'Updating…':'Change password and continue'}</button></form><button className="text-button" onClick={onLogout}>Sign out</button></div></div>}

function ProfilePasswordForm({token}){
  const [currentPassword,setCurrentPassword]=useState('');
  const [newPassword,setNewPassword]=useState('');
  const [confirmPassword,setConfirmPassword]=useState('');
  const [error,setError]=useState('');
  const [success,setSuccess]=useState('');
  const [busy,setBusy]=useState(false);
  async function save(e){
    e.preventDefault();setError('');setSuccess('');
    if(newPassword!==confirmPassword){setError('New passwords do not match.');return;}
    if(newPassword.length<10||newPassword.length>128){setError('New password must contain 10 to 128 characters.');return;}
    if(newPassword===currentPassword){setError('Choose a different password.');return;}
    setBusy(true);
    try{
      const res=await fetch(API+'/auth/change-password',{
        method:'POST',
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({currentPassword,newPassword})
      });
      const result=await res.json();
      if(!res.ok||result.success===false)throw Error(result.message||result.error||'Unable to change password.');
      setCurrentPassword('');setNewPassword('');setConfirmPassword('');
      setSuccess('Password changed successfully. Use your new password next time you sign in.');
    }catch(e){setError(e.message||'Unable to change password.');}
    finally{setBusy(false);}
  }
  return <div className="profile-password"><h3>Change Password</h3><p>Enter your current password to choose a new one.</p>
    {error&&<div className="notice error" role="alert">{error}</div>}
    {success&&<div className="notice good" role="status">{success}</div>}
    <form className="form" onSubmit={save}>
      <label>Current password<input type="password" autoComplete="current-password" required value={currentPassword} onChange={e=>setCurrentPassword(e.target.value)}/></label>
      <label>New password (10–128 characters)<input type="password" autoComplete="new-password" minLength={10} maxLength={128} required value={newPassword} onChange={e=>setNewPassword(e.target.value)}/></label>
      <label>Confirm new password<input type="password" autoComplete="new-password" minLength={10} maxLength={128} required value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)}/></label>
      <button type="submit" className="primary" disabled={busy}>{busy?'Updating…':'Change Password'}</button>
    </form>
  </div>;
}

createRoot(document.getElementById('root')).render(<App/>);

const soundUrl=n=>import.meta.env.BASE_URL+'sounds/'+String(n).padStart(4,'0')+'.mp3';
function ReminderSound({request,patientId,disabled}){
 const [track,setTrack]=useState(1),[saved,setSaved]=useState(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const audio=React.useRef(null);const suffix=patientId?'?patientId='+encodeURIComponent(patientId):'';
 useEffect(()=>{let live=true;if(!disabled)request('/reminder-sound'+suffix).then(r=>{if(live){setTrack(r.track);setSaved(r.track)}}).catch(e=>{if(live)setMessage(e.message)});return()=>{live=false;audio.current?.pause()}},[patientId,disabled]);
 async function save(){setBusy(true);setMessage('');try{const r=await request('/reminder-sound',{method:'PUT',body:JSON.stringify({patientId,track})});setSaved(r.track);setMessage('Saved. The medicine box can retrieve this selection on its next sync.')}catch(e){setMessage(e.message)}finally{setBusy(false)}}
 return <section className="panel"><div className="panel-head"><div><h2>Reminder Sound</h2><p>Choose the shared reminder sound for this patient.</p></div></div>{disabled?<p>Select a patient first.</p>:<><div className="sound-options">{[1,2,3,4,5].map(n=><label className="sound-option" key={n}><input type="radio" name="reminderSound" checked={track===n} disabled={busy||saved===null} onChange={()=>{audio.current?.pause();setTrack(n)}}/> Reminder Sound {n}{saved===n?' (saved)':''}</label>)}</div><audio key={track} ref={audio} controls preload="none" src={soundUrl(track)}/><div><button className="primary" disabled={busy||saved===null} onClick={save}>Save reminder sound</button></div><p role="status">{message}</p></>}</section>
}
function BrowserReminder({request,patientId,disabled}){
 const [enabled,setEnabled]=useState(false),[message,setMessage]=useState('');const audio=React.useRef(null),seen=React.useRef(new Set());
 const suffix=patientId?'?patientId='+encodeURIComponent(patientId):'';
 useEffect(()=>{if(!enabled||disabled)return;let live=true,busy=false;let timer;async function poll(){if(busy)return;busy=true;try{const [r,s]=await Promise.all([request('/dashboard/today'+suffix),request('/reminder-sound'+suffix)]);if(!live)return;const now=Date.now();for(const e of Object.values(r.dashboard?.slots||{})){const due=Date.parse(e.scheduledTime);if(!e._id||!['UPCOMING','DELAYED'].includes(e.status)||!Number.isFinite(due))continue;const round=now>=due+300000?2:1;const start=due+(round-1)*300000;const key=e._id+':'+round;if(now>=start&&now<start+30000&&!seen.current.has(key)){seen.current.add(key);audio.current.src=soundUrl(s.track);await audio.current.play();clearTimeout(timer);timer=setTimeout(()=>audio.current?.pause(),30000);break;}}}catch(e){if(live)setMessage('Reminder check: '+e.message)}finally{busy=false}}poll();const interval=setInterval(poll,5000);return()=>{live=false;clearInterval(interval);clearTimeout(timer);audio.current?.pause()}},[enabled,patientId,disabled]);
 if(disabled)return null;return <section className="panel"><h2>Website reminders</h2><p>Keep this Overview open for optional browser alarms. The medicine box remains the primary reminder.</p><audio ref={audio} preload="none"/><button className="outline" onClick={async()=>{if(enabled){setEnabled(false);return}try{audio.current.src=soundUrl(1);await audio.current.play();audio.current.pause();setEnabled(true);setMessage('Browser reminders enabled.')}catch(e){setMessage('Audio permission failed: '+e.message)}}}>{enabled?'Disable browser reminders':'Enable browser reminders'}</button><p role="status">{message}</p></section>
}
import {
  isNativeApp,
  sendTestNotification,
  syncMedicineNotifications,
  cancelMedicineNotifications
} from './nativeNotifications';
function NativeNotificationPanel({
  schedules,
  medications,
  patientName,
  loading
}) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  if (!isNativeApp()) return null;

  async function testNotification() {
    try {
      await sendTestNotification();
      setMessage(
        'Test notification scheduled. Lock your phone and wait 15 seconds.'
      );
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function enableReminders() {
    setBusy(true);

    try {
      const count = await syncMedicineNotifications(
        schedules,
        medications
      );

      setMessage(
        count > 0
          ? `${count} daily phone reminders scheduled successfully.`
          : 'No active medicine schedules found.'
      );
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function disableReminders() {
    setBusy(true);

    try {
      await cancelMedicineNotifications();
      setMessage('Daily phone reminders disabled.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Phone Notifications</h2>
          <p>
            Schedule native phone reminders for{' '}
            {patientName || 'your account'}.
          </p>
        </div>
        <Bell size={22}/>
      </div>

      <p>
        {schedules.length} active medicine schedules available.
      </p>

      <div style={{
        display: 'flex',
        gap: '10px',
        flexWrap: 'wrap'
      }}>
        <button
          type="button"
          className="primary"
          disabled={busy || loading}
          onClick={enableReminders}
        >
          Enable / Sync Daily Reminders
        </button>

        <button
          type="button"
          className="outline"
          disabled={busy}
          onClick={testNotification}
        >
          Test Phone Notification
        </button>

        <button
          type="button"
          className="outline"
          disabled={busy}
          onClick={disableReminders}
        >
          Disable Reminders
        </button>
      </div>

      <p role="status">{message}</p>
    </section>
  );
}
