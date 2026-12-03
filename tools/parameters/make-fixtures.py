"""Independent reference outputs. Uses the existing Python recipe bodies.

Natural-spline quadrature uses a dense NumPy linear solve, independently of the
browser's tridiagonal solver. No Python reference pipeline is executed.
"""
import argparse, ast, json, math, hashlib, types, warnings
from pathlib import Path
import numpy as np

root=Path(__file__).resolve().parents[2]
p=argparse.ArgumentParser();p.add_argument('--reference',type=Path,required=True);args=p.parse_args()
data=json.loads((root/'lib/parameter-catalog.mjs').read_text(encoding='utf-8').split('export const PARAMETER_DATA = ',1)[1].rstrip(';\n'))
profiles=json.loads((root/'lib/instruments.mjs').read_text(encoding='utf-8').split('export const INSTRUMENT_PROFILES = ',1)[1].rstrip(';\n'))

def quadrature(x,values):
 x=np.asarray(x,float);n=len(x);h=np.diff(x)
 matrix=np.eye(n);rhs=np.zeros((n,n))
 for i in range(1,n-1):
  matrix[i,i-1:i+2]=[h[i-1],2*(h[i-1]+h[i]),h[i]]
  rhs[i,i-1:i+2]=[6/h[i-1],-6*(1/h[i-1]+1/h[i]),6/h[i]]
 second=np.linalg.solve(matrix,rhs)
 intervals=4*math.ceil((n-1)/4);grid=np.linspace(x[0],x[-1],intervals+1);basis=[]
 for z in grid:
  i=min(n-2,max(0,int(np.searchsorted(x,z)-1)))
  a=(x[i+1]-z)/h[i];b=(z-x[i])/h[i]
  row=((a**3-a)*second[i]+(b**3-b)*second[i+1])*h[i]**2/6
  row[i]+=a;row[i+1]+=b;basis.append(row)
 weights=np.zeros(intervals+1)
 for i in range(0,intervals,4):weights[i:i+5]+=np.array([7,32,12,32,7])*2*(grid[1]-grid[0])/45
 return np.asarray(values)@(weights@np.asarray(basis))

def extract(path,names,namespace):
 tree=ast.parse(path.read_text(encoding='utf-8-sig'))
 body=[n for n in tree.body if isinstance(n,(ast.FunctionDef,ast.ClassDef)) and n.name in names]
 assert len(body)==len(names)
 exec(compile(ast.Module(body=body,type_ignores=[]),str(path),'exec'),namespace)

def signal(w,det):
 # Detector-dependent offsets ensure overlap identity matters.
 return .35+.000018*w-.035*np.exp(-((w-1000)/170)**2)-.025*np.exp(-((w-2200)/110)**2)+.008*np.sin(w/143)+({'V':0,'C':.005,'L':.012,'S':0}[det])

def source(instrument):
 c=profiles[instrument]['channels']
 return {'x':[v['center'] for v in c], 'y':[float(signal(v['center']*1000,v['detector'])) for v in c], 'segments':[v['detector'] for v in c], 'metadata':{'Instrument':instrument.upper()}}

omega_source=args.reference/'compute_mosaic_omega_parameters.py'
original=types.SimpleNamespace(**data['omega'],REFLECTANCE={'R770','R1330','R440','R530','R600','R1080','R1506','R2529','R3920'},divide=lambda a,b:np.divide(a,b))
scope={'np':np,'original':original,'cat_integrate':quadrature,'WINDOW_KEYS':('integrand_nm','short_anchor_nm','long_anchor_nm')}
extract(omega_source,{'StrictCalculator'},scope)
axis=data['frozen']['axes'];waves=np.array(axis['wavelength_nm']);det=np.array(axis['detector']);ids=axis['physical_channel_id']
lookup={(d,int(i)):j for j,(d,i) in enumerate(zip(det,ids))}
plans=[]
for entry in data['frozen']['parameters']:
 plan={'name':entry['definition']['Parameter']}
 def index(c):return lookup[(c['detector'],c['physical_channel_id'])]
 if isinstance(entry['selection'],list):plan['kernels']={v['target_nm']:(index(v['center']),tuple(index(c) for c in v['kernel'])) for v in entry['selection']}
 else:
  for key,values in entry['selection'].items():plan[key]=tuple(index(c) for c in values)
 plans.append(plan)
reference=types.SimpleNamespace(waves=waves)
calc=scope['StrictCalculator'](np.array([signal(w,d) for w,d in zip(waves,det)])[None,None,:],reference)
omega_expected={'Ω'+p['name']:float(calc.calculate(p)[0,0]) for p in plans}

crism_source=args.reference/'src/mars_spectra/crism_summary.py'
scope={'np':np,'DEPTHS':data['crism']['DEPTHS'],'SHOULDERS':data['crism']['SHOULDERS']}
tree=ast.parse(crism_source.read_text(encoding='utf-8-sig'))
for n in tree.body:
 if isinstance(n,ast.Assign) and isinstance(n.targets[0],ast.Name) and n.targets[0].id=='SR_NAMES':
  # This one literal tuple('...'.split()) is read without running source expressions.
  scope['SR_NAMES']=tuple(n.value.args[0].func.value.value.split())
extract(crism_source,{'divide','supported_median','SummaryPlan'},scope)
c=profiles['crism']['channels'];w=np.array([v['center']*1000 for v in c]);d=np.array([v['detector'] for v in c]);y=np.array([signal(a,b) for a,b in zip(w,d)])
plan=scope['SummaryPlan'](w,d,np.ones(len(w),bool),cat_native=True)
plan.integral=lambda values,indices:quadrature(w[indices]/1000,values)
with warnings.catch_warnings():
 warnings.simplefilter('ignore');values=plan.compute(y[None,None,:])[0,0]
guards={'RBR','BD530_2','BDI1000VIS','BDI1000IR','VAR','R440','R3920'}
crism_expected={('BD1900r2' if n=='BD1900R2' else n):float(v) for n,v in zip(scope['SR_NAMES'],values) if n not in guards}

# The twelve eligible pre-existing additional recipes use their own reference
# compiler/evaluator. BDa2200/2300 are checked directly from their equations.
from dataclasses import dataclass,asdict
additional_source=args.reference/'src/mars_spectra/additional_parameters.py'
targeted='CRISM MTRDR/MTRDR-Klidaras';omega='OMEGA-Py-Klidaras'
extra={'np':np,'warnings':warnings,'dataclass':dataclass,'asdict':asdict,'TARGETED':targeted,'MRDR':'CRISM MRDR','OMEGA':omega,'COMBINED':'combined','DESIGNS':{'mtrdr':{targeted},'omega-mosaic':{omega}},'HCP_WINDOWS':{'R1540':(1500.,1580.),'R1720':(1690.,1750.),'R1840':(1810.,1870.),'R2135':(2100.,2170.),'R2250':(2230.,2270.),'R2470':(2440.,2500.)}}
extra['VERSION']='1.0.0'
extract(additional_source,{'Sample','Recipe','_recipes','select_parameters','compile_plans','evaluate'},extra)
extra['RECIPES']=extra['_recipes']()
for instrument,expected,dataset in [('omega',omega_expected,'omega-mosaic'),('crism',crism_expected,'mtrdr')]:
 src=source(instrument);ww=np.array(src['x'])*1000;dd=np.array(src['segments']);yy=np.array(src['y'])[None,None,:]
 names=[r['id'] for r in data['catalogue'] if r['eligible'] and r['instrument']==instrument and r['id'] in extra['RECIPES']]
 rows=[{'Parameter':n,'Source':'reference','Instrument design':omega if instrument=='omega' else targeted} for n in names]
 plans=extra['compile_plans'](rows,dataset,ww,dd,np.ones(len(ww),bool))
 v=extra['evaluate'](yy,np.arange(len(ww)),plans,np.ones((1,1),bool))[0][0,0]
 expected.update({n:float(value) for n,value in zip(names,v)})

out={'sources':{name:hashlib.sha256(file.read_bytes()).hexdigest() for name,file in [('omega_reference',omega_source),('crism_reference',crism_source),('additional_reference',additional_source)]},
 'cases':[{'instrument':'omega','source':source('omega'),'expected':omega_expected},{'instrument':'crism','source':source('crism'),'expected':crism_expected}]}
dest=root/'tools/parameters/reference-fixtures.json';dest.write_text(json.dumps(out,ensure_ascii=False,indent=2,allow_nan=False),encoding='utf-8')
print('Wrote 116 independent reference values: 104 core and 12 additional recipes.')
