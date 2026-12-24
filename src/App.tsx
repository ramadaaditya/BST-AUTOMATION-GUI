import { useEffect, useMemo, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { ask, open } from '@tauri-apps/plugin-dialog'
import {
  Activity, AppWindow, Archive, ArrowUpRight, Check, ChevronDown,
  CircleHelp, Clock3, Code2, Cpu, FileCheck2, FileText, Folder, FolderOpen, HardDrive,
  LayoutDashboard, ListChecks, Menu, Monitor, MoreHorizontal, Package, Play, Plus,
  Radio, RefreshCw, Search, Settings, Shield, ShieldAlert, ShieldCheck, Smartphone,
  SlidersHorizontal, Terminal, UploadCloud, Usb, Video, X, Zap
} from 'lucide-react'

type Device = { serial: string; state: string; model: string; android: string; mt: boolean; managers: { package: string; name: string }[] }
type Status = { adb: boolean; env: boolean; devices: Device[] }
type Apk = { path: string; package: string; versionName: string; installed: string | null }
type Session = { dir: string; report: string | null; pkg: string; case: number; time: string; device: string; manager: string; manual: boolean; status: string; verdict: string; note: string }

const verdicts = ['Terdeteksi','Tidak terdeteksi','False positive','Perlu diulang']
const caseOf: Record<string,number|undefined> = {debug:5,'cert-tamper':7}
const rootCases = [[1,'Tanpa modul'],[2,'Zygisk + LSPosed'],[3,'LSPosed + HMA']] as const
const stamp = () => { const d=new Date(),p=(n:number)=>String(n).padStart(2,'0'); return `${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}` }
const bridge = <T,>(...args:string[]) => invoke<T>('bridge',{args})
type Page = 'Dashboard' | 'Projects' | 'Devices' | 'Scenarios' | 'Execution' | 'History' | 'Settings'
const nav: {name: Page; icon: typeof LayoutDashboard}[] = [
  {name:'Dashboard',icon:LayoutDashboard},{name:'Projects',icon:Folder},
  {name:'Devices',icon:Smartphone},{name:'Scenarios',icon:ListChecks},
  {name:'Execution',icon:Activity},{name:'History',icon:Clock3},{name:'Settings',icon:Settings}
]
const scenarios = [
  {id:'root',name:'Root Testing',desc:'Validate root and manager detection',icon:Shield,tag:'Case 1 · 2 · 3'},
  {id:'debug',name:'Debug',desc:'Check debuggable and instrumentation state',icon:Code2,tag:'Case 5'},
  {id:'app-tamper',name:'Application Tamper',desc:'Validate repackaging and app integrity',icon:AppWindow,tag:'Coming soon'},
  {id:'cert-tamper',name:'Certificate Tamper',desc:'Validate signing certificate checks',icon:FileCheck2,tag:'Case 7'},
  {id:'hooking',name:'Hooking',desc:'Inspect runtime instrumentation detection',icon:Zap,tag:'Coming soon'}
]
const initialLogs = [['--:--:--','INFO','Ready. Connect a device to begin.']]
function App(){
  const [page,setPage]=useState<Page>('Dashboard')
  const [scenario,setScenario]=useState('root')
  const [apk,setApk]=useState<Apk|null>(null)
  const [status,setStatus]=useState<Status>()
  const [serial,setSerial]=useState('')
  const [packages,setPackages]=useState<string[]>([])
  const [pkg,setPkg]=useState('')
  const [rootCase,setRootCase]=useState(1)
  const [managerPkg,setManagerPkg]=useState('')
  const [history,setHistory]=useState<Session[]>([])
  const [busy,setBusy]=useState('')
  const [drag,setDrag]=useState(false)
  const [modules,setModules]=useState(['App Info Collector','Screenshot Capture','Logcat Monitor'])
  const [record,setRecord]=useState({screenshots:true,video:true,logs:true,report:true,hash:true})
  const [running,setRunning]=useState(false)
  const [logs,setLogs]=useState(initialLogs)
  const [mobileNav,setMobileNav]=useState(false)
  const selected=useMemo(()=>scenarios.find(s=>s.id===scenario)!,[scenario])
  const addLog=(message:string,level='INFO')=>setLogs(v=>[...v.slice(-800),[new Date().toLocaleTimeString('en-GB'),level,message]])
  const toggleModule=(m:string)=>setModules(v=>v.includes(m)?v.filter(x=>x!==m):[...v,m])
  const device=status?.devices.find(d=>d.serial===serial)
  const manager=device?.managers.find(m=>m.package===managerPkg)??device?.managers[0]
  const caseId=scenario==='root'?rootCase:caseOf[scenario]
  const guard=async(label:string,fn:()=>Promise<unknown>)=>{setBusy(label);addLog(label);try{await fn()}catch(e){addLog(String(e),'WARN')}setBusy('')}
  const refresh=(want=serial)=>guard('Checking devices…',async()=>{
    const st=await bridge<Status>('status');setStatus(st)
    const ready=st.devices.filter(d=>d.state==='device')
    const next=(ready.find(d=>d.serial===want)??ready[0])?.serial??''
    setSerial(next);setPackages(next?await bridge<string[]>('packages',next):[])
  })
  const loadHistory=()=>invoke<Session[]>('sessions').then(setHistory).catch(e=>addLog(String(e),'WARN'))
  const readApk=(path:string)=>guard('Reading APK…',async()=>{
    if(!/\.apks?$/i.test(path))throw 'File must be .apk or .apks'
    const dev=(await bridge<Status>('status')).devices.find(d=>d.state==='device')
    const target=serial||dev?.serial
    if(!target)throw 'Connect a device first'
    const info=await bridge<Omit<Apk,'path'>>('apk',target,path)
    setApk({...info,path});setPkg(info.package)
  })
  const browse=async()=>{const p=await open({filters:[{name:'Android package',extensions:['apk','apks']}]});if(typeof p==='string')readApk(p)}
  const install=async(reinstall:boolean)=>{
    if(!apk)return
    if(reinstall&&!await ask(`Uninstall ${apk.package} then install again? App data on the device will be lost.`,{kind:'warning'}))return
    guard('Installing…',async()=>{await bridge('install',serial,apk.path,reinstall?'1':'0');setApk({...apk,installed:apk.versionName});setPackages(await bridge<string[]>('packages',serial))})
  }
  const setup=()=>{setPage('Execution');guard('Setting up environment…',async()=>{
    const code=await invoke<number>('setup');if(code!==0)throw `Setup failed (exit ${code})`
    setStatus(await bridge<Status>('status'))})}
  const localApk=caseId===5&&apk&&apk.package===pkg?apk:null
  const localApkOk=!!localApk&&/\.apk$/i.test(localApk.path)
  const missing=!status?.env?'Set up environment first':!device?'Connect a device':!caseId?'Scenario coming soon'
    :!pkg?'Select target app':localApk&&!localApkOk?'Case 5 lokal hanya mendukung .apk'
    :!localApkOk&&!packages.includes(pkg)?'Target is not installed':((caseId===5&&!localApkOk)||caseId===7)&&!device.mt?'MT Manager required'
    :scenario==='root'&&!manager?'No root manager detected':''
  const start=()=>{setPage('Execution');guard('Running case…',async()=>{
    const code=await invoke<number>('run_case',{case:caseId,pkg,serial,manager:manager?.name??'',managerPkg:manager?.package??'',stamp:stamp(),apk:localApkOk?localApk!.path:null})
    await loadHistory();if(code!==0)throw `Run did not complete (exit ${code})`
    setPage('History')})}
  const stop=()=>invoke('stop')
  const judge=(x:Session,patch:Partial<Session>)=>{const n={...x,...patch};setHistory(h=>h.map(i=>i.dir===x.dir?n:i));invoke('save_verdict',{dir:x.dir,verdict:n.verdict,note:n.note}).catch(e=>addLog(String(e),'WARN'))}
  useEffect(()=>{
    refresh();loadHistory()
    const off=listen<string>('log',e=>addLog(e.payload.replace(/\x1b\[[0-9;]*m/g,'')))
    return ()=>{off.then(f=>f())}
  },[])
  useEffect(()=>{
    const off=getCurrentWebview().onDragDropEvent(e=>{
      const t=e.payload.type;setDrag(t==='enter'||t==='over')
      if(e.payload.type==='drop'&&e.payload.paths[0]){setPage('Dashboard');readApk(e.payload.paths[0])}
    })
    return ()=>{off.then(f=>f())}
  },[serial])
  const title = page==='Dashboard'?'Welcome to BST Automation':page
  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav?'show':''}`}>
      <div className="brand"><div className="brand-mark"><Shield size={25}/><Zap size={12} className="brand-zap"/></div><div><b>BST Automation</b><small>Android Security Workbench</small></div></div>
      <div className="nav-label">WORKSPACE</div>
      <nav>{nav.map(n=><button key={n.name} className={`nav-item ${page===n.name?'active':''}`} onClick={()=>{setPage(n.name);setMobileNav(false)}}><n.icon size={17}/><span>{n.name}</span>{n.name==='Execution'&&running&&<i className="live-dot"/>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="system-card"><div className="status-line"><span className="dot green"/>{status?.env?'Environment ready':'Setup required'}</div><small>Local execution · Android</small><div className="system-meta"><span><Cpu size={13}/> Engine</span><b>{busy?'Busy':status?.env?'Ready':'Not set up'}</b></div></div><div className="version">BST Automation <span>v0.3.0</span></div></div>
    </aside>
    <main className="main">
      <header className="topbar"><button className="icon-btn mobile-menu" onClick={()=>setMobileNav(!mobileNav)}><Menu size={18}/></button><div className="breadcrumbs">BST Automation <span>/</span> <b>{page}</b></div><div className="top-actions"><span className="mode-pill"><span className="dot amber"/> MVP</span><button className="icon-btn" title="Help"><CircleHelp size={17}/></button><div className="avatar">BST</div></div></header>
      <div className="content">
        <div className="page-heading"><div><div className="eyebrow">SECURITY TEST AUTOMATION</div><h1>{title}<span className="wave"> ✦</span></h1><p>{page==='Dashboard'?'Import an Android package, configure a test scenario, and prepare your evidence collection.':`Manage your ${page.toLowerCase()} workspace and test configuration.`}</p></div><button className="secondary-btn" onClick={()=>{setApk(null);setPkg('');setLogs(initialLogs);refresh()}}><RefreshCw size={15}/> Reset workspace</button></div>
        {page==='Dashboard'&&<div className="dashboard-grid">
          <section className="primary-column">
            <div className={`dropzone ${drag?'dragging':''}`} onClick={()=>!busy&&browse()}>
              <div className="upload-icon"><Package size={27}/></div><div className="drop-copy"><b>{apk?apk.package:'Drag & drop APK here'}</b><span>{apk?`File ${apk.versionName} · Installed: ${apk.installed??'none'}`:'or click to browse files · APK / APKS'}</span></div>{apk&&<button className="remove-file" onClick={e=>{e.stopPropagation();setApk(null)}}><X size={16}/></button>}
              <div className="drop-badge"><UploadCloud size={15}/> IMPORT TARGET</div>
            </div>
            {apk&&<div className="filter-row"><button className="secondary-btn" disabled={!!busy} onClick={()=>install(false)}>Install</button><button className="secondary-btn" disabled={!!busy||!apk.installed} onClick={()=>install(true)}>Uninstall &amp; reinstall</button></div>}
            <input className="field" list="pkgs" value={pkg} placeholder="Target package installed on device" onChange={e=>{setPkg(e.target.value);setApk(null)}}/><datalist id="pkgs">{packages.map(p=><option key={p} value={p}/>)}</datalist>
            <div className="section-head"><div className="step">01</div><div><h2>Select scenario</h2><p>Choose the security condition you want to validate.</p></div><button className="text-btn" onClick={()=>setPage('Scenarios')}>Manage scenarios <ArrowUpRight size={14}/></button></div>
            <div className="scenario-grid">{scenarios.map(s=><button key={s.id} onClick={()=>setScenario(s.id)} className={`scenario-card ${scenario===s.id?'selected':''}`}><div className="scenario-top"><s.icon size={21}/>{scenario===s.id?<span className="selected-check"><Check size={12}/></span>:<MoreHorizontal size={16}/>}</div><b>{s.name}</b><p>{s.desc}</p><small>{s.tag}</small></button>)}</div>
            {scenario==='root'&&<div className="subsection"><div className="section-head compact"><div className="step">02</div><div><h2>Root implementation</h2><p>Select the root environment prepared on your device.</p></div></div><div className="choice-row">{['Magisk','KernelSU','KernelSU Next','Kitsune Mask','APatch'].map(x=>{const found=device?.managers.find(m=>m.name===x||(x==='Magisk'&&m.name==='Magisk Alpha'));return <button key={x} disabled={!found} onClick={()=>setManagerPkg(found!.package)} className={`choice ${found&&found===manager?'chosen':''}`}>{x}{found&&found===manager&&<Check size={13}/>}</button>})}</div>
              <div className="choice-row">{rootCases.map(([id,name])=><button key={id} onClick={()=>setRootCase(id)} className={`choice ${rootCase===id?'chosen':''}`}>Case {id} · {name}</button>)}</div>
              {/KernelSU|APatch/.test(manager?.name??'')&&<div className="info-banner">Set the root state manually on the device. The app only opens the target and records evidence.</div>}</div>}
            <div className="section-head compact modules-heading"><div className="step">{scenario==='root'?'03':'02'}</div><div><h2>Automation modules</h2><p>Preview only, not applied to runs yet.</p></div><button className="secondary-btn small"><SlidersHorizontal size={14}/> Advanced</button></div>
            <div className="module-grid">{[['Frida runtime','Hooking and runtime inspection',Zap],['App info collector','Package and signing metadata',Package],['Screenshot capture','Capture visual checkpoints',Monitor],['Logcat monitor','Collect device system logs',Terminal],['RASP observation','Record app launch behaviour',ShieldCheck],['Evidence manifest','Generate file checksums',FileCheck2]].map(([name,desc,Icon])=><button key={name as string} className={`module-row ${modules.includes(name as string)?'enabled':''}`} onClick={()=>toggleModule(name as string)}><span className="module-icon"><Icon size={17}/></span><span className="module-copy"><b>{name as string}</b><small>{desc as string}</small></span><span className={`toggle ${modules.includes(name as string)?'on':''}`}><i/></span></button>)}</div>
          </section>
          <aside className="right-column">
            <div className="panel device-panel"><div className="panel-heading"><div><Smartphone size={17}/><b>Device selection</b></div><button className="icon-btn" disabled={!!busy} onClick={()=>refresh()}><RefreshCw size={15}/></button></div><div className="device-select"><div className="phone-art"><div className="phone-screen"><div className="screen-orb"/></div></div><div className="device-info"><b>{device?.model??'No device'}</b><span className={device?'connected':'muted-label'}><i/> {device?'Connected':'Offline'}</span><small>{device?`Android ${device.android}`:'Enable USB debugging'}</small><small>{manager?.name??'Root manager not detected'}</small></div></div><select value={serial} disabled={!!busy} onChange={e=>{setPkg('');setApk(null);refresh(e.target.value)}}>{!serial&&<option value="">No device</option>}{status?.devices.map(d=><option key={d.serial} value={d.serial} disabled={d.state!=='device'}>{d.model} · {d.state}</option>)}</select><div className="device-foot"><span><Usb size={13}/> {device?.serial??'ADB'}</span><span>{status?.devices.length??0} detected</span></div></div>
            <div className="panel settings-panel"><div className="panel-heading"><div><FolderOpen size={17}/><b>Session & evidence</b></div><button className="icon-btn"><MoreHorizontal size={17}/></button></div><label>Project name</label><input className="field" defaultValue="BST-Testing-001"/><label>Evidence output directory</label><div className="path-field"><span>~/BST-Automation/results</span><Folder size={15}/></div><small className="muted-label">Evidence options below are preview only</small><div className="check-list">{Object.entries({screenshots:'Screenshots',video:'Screen recording',logs:'Logcat & automation logs',report:'HTML report',hash:'SHA256 manifest'}).map(([k,v])=><label key={k} className="check-row"><input type="checkbox" checked={record[k as keyof typeof record]} onChange={e=>setRecord(r=>({...r,[k]:e.target.checked}))}/><span>{v}</span></label>)}</div></div>
            <button className="start-btn" onClick={start} disabled={!!busy||!!missing}><Play size={16} fill="currentColor"/>{busy||missing||`Run case ${caseId}`}<ArrowUpRight size={16}/></button>
            {!status?.env&&<button className="secondary-btn" disabled={!!busy} onClick={setup}>Set up environment</button>}
            <div className="safety-note"><ShieldCheck size={15}/><span>Only run tests on applications and devices you are authorized to assess.</span></div>
          </aside>
          <section className="bottom-panel panel"><div className="bottom-head"><div className="tabs"><button className="tab active"><Terminal size={14}/> Activity log</button><button className="tab" onClick={()=>setPage('Execution')}><Radio size={14}/> Execution</button><button className="tab" onClick={()=>setPage('History')}><Archive size={14}/> Evidence</button></div><span className="log-state"><i/> Live log</span></div><div className="log-list">{logs.slice(-5).map((l,i)=><div className="log-line" key={i}><time>{l[0]}</time><b className={l[1].toLowerCase()}>{l[1]}</b><span>{l[2]}</span></div>)}</div></section>
          <section className="preview-panel panel"><div className="panel-heading"><div><Monitor size={16}/><b>Device preview</b></div><span className="muted-label">PLACEHOLDER</span></div><div className="preview-empty"><Smartphone size={25}/><b>Device stream unavailable</b><small>Connect the device bridge in a future integration phase.</small></div></section>
        </div>}
        {page!=='Dashboard'&&<PageView page={page} onNavigate={setPage} onLog={addLog} live={{status,history,logs,busy,refresh:()=>refresh(),stop,judge,setup}}/>}
      </div>
      <footer className="footer"><span>BST AUTOMATION <i>•</i> DESKTOP MVP</span><span>Android engine <span className="dot amber"/></span></footer>
    </main>
  </div>
}
type Live={status?:Status,history:Session[],logs:string[][],busy:string,refresh:()=>void,stop:()=>void,judge:(x:Session,p:Partial<Session>)=>void,setup:()=>void}
function PageView({page,onNavigate,onLog,live}:{page:Page,onNavigate:(p:Page)=>void,onLog:(s:string)=>void,live:Live}){
  const [preset,setPreset]=useState('root-basic')
  const [scenarioFilter,setScenarioFilter]=useState('All')
  const [search,setSearch]=useState('')
  const [evidenceTab,setEvidenceTab]=useState('Overview')
  const [settings,setSettings]=useState({autoDetect:true,confirmBeforeRun:true,saveLogs:true,includeDeviceInfo:true})
  const presets=[
    {id:'root-basic',name:'Root environment baseline',scenario:'Root Testing',detail:'Collect root state and environment indicators',level:'Basic',modules:'Root state · App info · Screenshots'},
    {id:'root-manager',name:'Manager visibility check',scenario:'Root Testing',detail:'Record manager app presence and launch behaviour',level:'Intermediate',modules:'Manager detection · App launch · Logcat'},
    {id:'debug-basic',name:'Debug capability baseline',scenario:'Debug',detail:'Inspect app debug state and runtime behaviour',level:'Basic',modules:'App metadata · Debug checks · Logs'},
    {id:'tamper-sign',name:'Signing integrity review',scenario:'Certificate Tamper',detail:'Capture package signing metadata for comparison',level:'Intermediate',modules:'APK metadata · Certificate info · SHA-256'},
    {id:'hook-runtime',name:'Runtime instrumentation observation',scenario:'Hooking',detail:'Prepare runtime observation and evidence capture',level:'Advanced',modules:'Frida helper · Logcat · Screen recording'}
  ]
  if(page==='Devices')return <div className="page-stack">
    <div className="stats-grid"><Stat label="Devices detected" value={String(live.status?.devices.length??0)} hint="USB / ADB"/><Stat label="Ready" value={String(live.status?.devices.filter(d=>d.state==='device').length??0)} hint="Authorized"/><Stat label="Busy" value={live.busy?'1':'0'} hint={live.busy||'Idle'}/></div>
    <div className="panel page-panel"><div className="panel-heading"><div><Smartphone size={18}/><b>Device inventory</b></div><button className="secondary-btn" onClick={live.refresh}><RefreshCw size={14}/> Refresh devices</button></div><div className="device-table"><div className="table-head"><span>DEVICE</span><span>PLATFORM</span><span>ROOT MANAGER</span><span>STATUS</span></div>{live.status?.devices.map(d=><div className="table-row" key={d.serial}><b><Smartphone size={16}/>{d.model}</b><span>Android {d.android}</span><span>{d.managers.map(m=>m.name).join(', ')||'—'}</span><span className={d.state==='device'?'connected':'muted-label'}><i/> {d.state}</span></div>)}</div></div>
  </div>
  if(page==='Scenarios')return <div className="page-stack"><div className="page-intro"><div><h2>Scenario library</h2><p>Choose a testing workflow, then select a preset as a starting configuration.</p></div><span className="mode-pill"><span className="dot green"/> Preset-ready design</span></div><div className="filter-row">{['All','Android','In development'].map(x=><button className={`filter-chip ${scenarioFilter===x?'active':''}`} onClick={()=>setScenarioFilter(x)} key={x}>{x}</button>)}</div><div className="scenario-library">{scenarios.filter(s=>scenarioFilter==='All'||scenarioFilter==='Android'||(scenarioFilter==='In development'&&['debug','app-tamper','hooking'].includes(s.id))).map(s=><div className="panel library-card" key={s.id}><div className="library-top"><div className="library-icon"><s.icon size={22}/></div><span className="muted-label">ANDROID</span></div><h3>{s.name}</h3><p>{s.desc}</p><div className="library-meta">{s.tag}</div><button className="secondary-btn" onClick={()=>{onNavigate('Dashboard');onLog(`${s.name} selected from scenario library`)}}>Configure workflow <ArrowUpRight size={14}/></button></div>)}</div><div className="panel preset-panel"><div className="panel-heading"><div><ListChecks size={17}/><b>Preset templates</b></div><span className="muted-label">ILLUSTRATIVE CONFIGURATIONS</span></div><div className="preset-list">{presets.map(p=><button key={p.id} className={`preset-row ${preset===p.id?'picked':''}`} onClick={()=>setPreset(p.id)}><span className="radio-dot"/><span className="preset-main"><b>{p.name}</b><small>{p.scenario} · {p.detail}</small><em>{p.modules}</em></span><span className="level-tag">{p.level}</span></button>)}</div><div className="preset-footer"><span>Selected: <b>{presets.find(p=>p.id===preset)?.name}</b></span><button className="primary-btn" onClick={()=>{onNavigate('Dashboard');onLog(`Preset selected: ${preset}`)}}>Use preset <ArrowUpRight size={14}/></button></div></div></div>
  if(page==='Execution')return <div className="page-stack"><div className="execution-banner"><div className="execution-symbol"><Activity size={22}/></div><div><b>Session monitor</b><p>{live.busy||'No session is running.'}</p></div><span className="mode-pill"><span className="dot amber"/> {live.busy?'Running':'Idle'}</span></div><div className="execution-grid"><div className="panel page-panel"><div className="panel-heading"><div><ListChecks size={17}/><b>Execution steps</b></div><span className="muted-label">OVERVIEW</span></div>{[['01','Preflight checks','Pending'],['02','Device readiness','Pending'],['03','Prepare target application','Pending'],['04','Run selected scenario','Pending'],['05','Collect evidence','Pending'],['06','Generate report','Pending']].map(x=><div className="timeline-row" key={x[0]}><span className="timeline-number">{x[0]}</span><span>{x[1]}</span><small>{x[2]}</small></div>)}</div><div className="panel page-panel"><div className="panel-heading"><div><Terminal size={17}/><b>Live output</b></div><span className="muted-label">STREAM PREVIEW</span></div><div className="terminal-preview log">{live.logs.map((l,i)=><p key={i}><i>{l[0]}</i> {l[2]}</p>)}</div>{live.busy==='Running case…'&&<button className="secondary-btn" onClick={live.stop}>Stop</button>}</div></div><button className="primary-btn" onClick={()=>onNavigate('Dashboard')}>Back to workspace <ArrowUpRight size={14}/></button></div>
  if(page==='History'){const rows=live.history.filter(x=>`${x.pkg} case ${x.case} ${x.verdict}`.toLowerCase().includes(search.toLowerCase()));return <div className="page-stack"><div className="stats-grid"><Stat label="Sessions" value={String(live.history.length)} hint="Stored locally"/><Stat label="Unreviewed" value={String(live.history.filter(x=>!x.verdict).length)} hint="Awaiting tester"/><Stat label="Last session" value={live.history[0]?.time.slice(0,8)??'—'} hint={live.history[0]?.pkg??'No run yet'}/></div><div className="panel page-panel"><div className="panel-heading"><div><Archive size={18}/><b>Session history</b></div><div className="search-field"><Search size={14}/><input placeholder="Search sessions" value={search} onChange={e=>setSearch(e.target.value)}/></div><button className="secondary-btn" disabled title="Coming soon">Export index</button></div>{rows.length===0&&<p className="helper-text">No sessions yet.</p>}{rows.map(x=><div className="form session" key={x.dir}><b>{x.pkg}</b><span>Case {x.case} · {x.time} · {x.device} · Execution: {x.status}{x.manual?' · manual state':''}</span><label>Tester verdict<select value={x.verdict} onChange={e=>live.judge(x,{verdict:e.target.value})}><option value="">Not reviewed</option>{verdicts.map(v=><option key={v}>{v}</option>)}</select></label><label>Note<input className="field" defaultValue={x.note} onBlur={e=>live.judge(x,{note:e.target.value})}/></label><div className="filter-row"><button className="secondary-btn" onClick={()=>invoke('open_path',{path:x.dir})}><FolderOpen size={14}/> Open folder</button>{x.report&&<button className="secondary-btn" onClick={()=>invoke('open_path',{path:x.report})}><FileText size={14}/> Open report</button>}</div></div>)}</div><div className="panel page-panel evidence-detail"><div className="panel-heading"><div><FolderOpen size={17}/><b>Evidence bundle preview</b></div><span className="muted-label">PREVIEW ONLY</span></div><div className="evidence-tabs">{['Overview','Screenshots','Video','Logs','Metadata','Report'].map(t=><button className={evidenceTab===t?'active':''} onClick={()=>setEvidenceTab(t)} key={t}>{t}</button>)}</div><div className="artifact-grid">{[['Screenshots','6 files',Monitor],['Screen recording','1 MP4',Video],['Logs','3 files',FileText],['Metadata','meta.json',Package],['Integrity','SHA256SUMS.txt',ShieldCheck],['HTML report','report.html',FileCheck2]].map(([name,desc,Icon])=><div className="artifact-card" key={name as string}><Icon size={18}/><b>{name as string}</b><small>{desc as string}</small></div>)}</div></div></div>}
  if(page==='Projects')return <div className="page-stack"><div className="panel page-panel"><div className="panel-heading"><div><Folder size={18}/><b>Projects</b></div><button className="primary-btn" onClick={()=>onLog('New project dialog requested (prototype)')}><Plus size={15}/> New project</button></div><div className="project-list"><div className="project-card"><div className="project-icon"><Folder size={20}/></div><div><b>BST-Testing-001</b><p>Android application assessment · Local workspace</p><small>Last modified: Dec 24, 2026 · 0 real sessions</small></div><span className="level-tag">ACTIVE</span><button className="icon-btn" onClick={()=>onLog('Project menu opened')}><MoreHorizontal size={17}/></button></div><div className="project-card"><div className="project-icon"><Folder size={20}/></div><div><b>Sample Android Review</b><p>Example project used to preview the project list</p><small>Sample data · No APK attached</small></div><span className="level-tag">DEMO</span><button className="icon-btn"><MoreHorizontal size={17}/></button></div></div></div><div className="info-banner"><FileText size={16}/><span>Projects will eventually group target APK metadata, selected device profiles, preset configurations, execution history, and evidence bundles.</span></div></div>
  return <div className="page-stack"><div className="panel page-panel"><div className="panel-heading"><div><Settings size={18}/><b>Application preferences</b></div><span className="muted-label">LOCAL UI PROTOTYPE</span></div><div className="settings-options">{[['autoDetect','Discover ADB devices automatically','Refresh the device list when the workspace opens.'],['confirmBeforeRun','Confirm before starting a test','Show a final review of target, device, scenario, and preset.'],['saveLogs','Keep application logs','Store desktop and automation logs with each session.'],['includeDeviceInfo','Include device metadata in evidence','Record model, Android version, API level, and ADB serial.']].map(([key,title,desc])=><label className="preference-row" key={key}><span><b>{title}</b><small>{desc}</small></span><input type="checkbox" checked={settings[key as keyof typeof settings]} onChange={e=>setSettings(v=>({...v,[key]:e.target.checked}))}/></label>)}</div></div><div className="panel page-panel"><div className="panel-heading"><div><HardDrive size={17}/><b>Storage & environment</b></div></div><div className="settings-list"><div><b>Default evidence directory</b><p>~/BST-Automation/results</p></div><div><b>Automation runtime</b><p>Bash engine · {live.status?.env?'Ready':'Not set up'}</p><button className="secondary-btn" disabled={!!live.busy} onClick={live.setup}>Set up environment</button></div><div><b>Desktop framework</b><p>Tauri 2 target · React + TypeScript frontend</p></div><div><b>Distribution</b><p>macOS .app / .dmg · Signing and notarization planned</p></div></div></div></div>
}
function Stat({label,value,hint}:{label:string,value:string,hint:string}){return <div className="panel stat-card"><small>{label}</small><b>{value}</b><span>{hint}</span></div>}

export default App
