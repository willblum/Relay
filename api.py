import asyncio, sqlite3, json, time, uuid
import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI()
app.add_middleware(CORSMiddleware, allow_origins=['http://127.0.0.1:3000','http://localhost:3000'], allow_methods=['GET','POST'], allow_headers=['Content-Type'])
db = sqlite3.connect('workflow.db')
db.execute('create table if not exists runs(id text primary key, data text)')
active = {}
jobs = {}

def save(r):
    with db:
        db.execute('insert or replace into runs values (?,?)',(r['id'],json.dumps(r)))

def log(r,n,msg,kind='info'):
    r['events'].append(dict(at=int(time.time()*1000),name=n['data']['name'],node=n['id'],msg=msg,kind=kind))
    save(r)

@app.get('/runs')
async def history():
    rows = [json.loads(x[0]) for x in db.execute('select data from runs order by rowid desc limit 50')]
    for r in rows:
        if r['id'] not in active and r['status'] in ('Running','Paused','Approval'):
            r['status']='Interrupted'
    return rows

@app.post('/runs/{key}/{action}')
async def control(key:str,action:str):
    r=active.get(key)
    if not r: raise HTTPException(409,'Run ended')
    if action=='approve' and r['waiting']:
        r['approved'].append(r['waiting'].pop(0))
        r['status']='Approval' if r['waiting'] else 'Running'
    elif action=='pause' and r['status']=='Running': r['status']='Paused'
    elif action=='resume' and r['status']=='Paused': r['status']='Running'
    elif action=='stop':
        r['status']='Stopped'
        jobs[key].cancel()
    else: raise HTTPException(409,'State changed')
    save(r)
    return r

async def checkpoint(r):
    while r['status'] in ('Paused','Approval'): await asyncio.sleep(.15)
    if r['status']!='Running': raise asyncio.CancelledError

async def execute(r):
    w=r['workflow']
    todo={n['id']:n for n in w['nodes']}
    parents={i:[e['source'] for e in w['edges'] if e['target']==i] for i in todo}
    out=r['outputs']
    async def step(i):
        n=todo[i]
        d=n['data']
        if d.get('approval'):
            r['waiting'].append(i)
            r['status']='Approval'
            log(r,n,'Waiting for human approval')
        await checkpoint(r)
        r['working'].append(i)
        log(r,n,'Started task')
        context='\n'.join(w['nodes'][j]['data']['name']+': '+out[a] for j,node in enumerate(w['nodes']) if (a:=node['id']) in previous and (a in parents[i] or (node['data'].get('shared') and d.get('shared'))))
        prompt=w['task']+'\nUpstream messages:\n'+context[-8000:]
        if d.get('clock'): prompt+='\nLocal time: '+time.ctime()
        if d['role']=='Trigger': result=w['task']
        elif d['model']=='Simulation':
            await asyncio.sleep(1)
            result='[Simulation] '+d['instructions']+' • Received '+str(len(parents[i]))+' messages'
        else:
            async with httpx.AsyncClient(timeout=240,trust_env=False) as client:
                res=await client.post('http://127.0.0.1:11434/api/chat',json=dict(model=d['model'],stream=False,options=dict(num_predict=350),messages=[dict(role='system',content=d['instructions']+' Be concise. Use at most 120 words.'),dict(role='user',content=prompt)]))
                res.raise_for_status()
                data=res.json()
                result=data['message']['content']
                r['tokens']+=data.get('prompt_eval_count',0)+data.get('eval_count',0)
        await checkpoint(r)
        r['working'].remove(i)
        out[i]=result
        log(r,n,result,'output')
    try:
        while todo:
            ready=[i for i in todo if all(a in out for a in parents[i])]
            if not ready: raise ValueError('Cycle or missing input. Check connections.')
            previous=set(out)
            await asyncio.gather(*(step(i) for i in ready))
            for i in ready: del todo[i]
        r['status']='Completed'
    except Exception as exc:
        if r['status']!='Stopped':
            r['status']='Failed'
            log(r,w['nodes'][0],str(exc) or type(exc).__name__,'error')
    finally:
        r.update(working=[],waiting=[],end=int(time.time()*1000))
        save(r)
        active.pop(r['id'],None)
        jobs.pop(r['id'],None)

@app.post('/runs')
async def start(w:dict):
    if active: raise HTTPException(409,'Another run is active')
    if not w.get('nodes') or not w.get('task','').strip(): raise HTTPException(400,'Add a task and nodes')
    r=dict(id=uuid.uuid4().hex,start=int(time.time()*1000),workflow=w,status='Running',events=[],outputs={},working=[],waiting=[],approved=[],tokens=0)
    active[r['id']]=r
    save(r)
    jobs[r['id']]=asyncio.create_task(execute(r))
    return r

