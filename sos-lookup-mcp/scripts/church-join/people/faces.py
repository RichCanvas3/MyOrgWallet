# Counts the faces in each portrait, so that group and family pictures are not used. Nobody is recognized, and no picture is kept.
import cv2,numpy as np,json,os,urllib.request,concurrent.futures as cf,threading,collections
D=os.environ['CHURCH_DATA'].rstrip('/')+'/ppl/'; P=json.load(open(D+'photos.json')); F=json.load(open(D+'faces.json')) if os.path.exists(D+'faces.json') else {}; T=threading.local()
def one(u):
    try:
        b=urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':'org-directory/1','Accept':'image/webp,image/png,image/jpeg,*/*'}),timeout=25).read(20_000_000); m=cv2.imdecode(np.frombuffer(b,np.uint8),cv2.IMREAD_COLOR)
        if m is None: return u,-1
        h,w=m.shape[:2]; s=min(1,900/max(h,w)); m=cv2.resize(m,(max(1,int(w*s)),max(1,int(h*s)))) if s<1 else m; h,w=m.shape[:2]
        if min(h,w)<50: return u,-2
        if not hasattr(T,'d'): T.d=cv2.FaceDetectorYN.create(D+'yunet.onnx','',(320,320),0.75,0.3,50)
        T.d.setInputSize((w,h)); _,f=T.d.detect(m); return u,0 if f is None else len(f)
    except Exception as e: return u,-3
todo=[u for u in P if u not in F or F[u]==-3]
with cf.ThreadPoolExecutor(16) as X:
    for i,(u,k) in enumerate(X.map(one,todo)):
        F[u]=k
        if i%500==0: json.dump(F,open(D+'faces.json','w')); print(i,flush=True)
json.dump(F,open(D+'faces.json','w')); print(collections.Counter(F.values()).most_common(12))
