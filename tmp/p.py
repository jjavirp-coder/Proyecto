import json,collections,time
from concurrent.futures import ThreadPoolExecutor
import yfinance as yf
F=json.load(open('tmp/faltan.json'))
def una(t):
    y=yf.Ticker(t);r={}
    def h(k,f):
        try:r[k]=f()
        except Exception as e:r[k]='ERR '+type(e).__name__
    def fechas():
        d=y.get_earnings_dates(limit=100)
        if d is None:return 'None'
        z=d.dropna(subset=['Reported EPS']);return [len(d),len(z),str(z.index[0].date()) if len(z) else None]
    def hist():
        d=y.earnings_history;return None if d is None or not len(d) else [[str(i)[:10],float(a['epsActual']),float(a['epsEstimate'])] for i,a in d.iterrows()]
    def eps(q):
        for k in('Diluted EPS','Basic EPS'):
            if k in q.index:
                s=q.loc[k].dropna()
                if len(s):return [k[:5]]+[[str(c.date()),float(v)] for c,v in s.items()]
        return None
    h('fechas',fechas);h('hist',hist);h('tri',lambda:eps(y.quarterly_income_stmt));h('anual',lambda:eps(y.income_stmt));time.sleep(.3);return t,r
with ThreadPoolExecutor(3) as p:S=dict(p.map(una,F))
for k in('fechas','hist','tri','anual'):
    v=[r[k] for r in S.values()];print('RES',k,'con datos',sum(isinstance(x,list) and (k!='fechas' or x[1]>0) for x in v),'errores',collections.Counter(x for x in v if isinstance(x,str)))
print('RES recientes ahora',[t for t,r in S.items() if isinstance(r['fechas'],list) and r['fechas'][2] and r['fechas'][2]>'2026-06-01'])
print('RES tri recientes',sum(isinstance(r['tri'],list) and r['tri'][1][0]>='2025-12-01' for r in S.values()))
for t in ('MC.PA','DGE.L','UL','RIO','CAP.PA','TSCO.L','ADYEN.AS','RMS.PA'):print('RES',t,json.dumps(S.get(t))[:700])
