import {readFile, mkdir, writeFile} from 'node:fs/promises';
const assets={};
for(const [route,file,mime] of [['/','index.html','text/html; charset=utf-8'],['/styles.css','styles.css','text/css; charset=utf-8'],['/app.js','app.js','text/javascript; charset=utf-8'],['/provinces.json','provinces.json','application/json; charset=utf-8'],['/districts.json','districts.json','application/json; charset=utf-8'],['/stations.json','stations.json','application/json; charset=utf-8'],['/health-2024.json','health-2024.json','application/json; charset=utf-8'],['/clinical-2024-25.json','clinical-2024-25.json','application/json; charset=utf-8'],['/health-outcomes-2024.json','health-outcomes-2024.json','application/json; charset=utf-8'],['/road-2025.json','road-2025.json','application/json; charset=utf-8'],['/transit-2025.json','transit-2025.json','application/json; charset=utf-8'],['/factories-2025.json','factories-2025.json','application/json; charset=utf-8'],['/locations-2026.json','locations-2026.json','application/json; charset=utf-8'],['/spatial-2026.json','spatial-2026.json','application/json; charset=utf-8'],['/regression-2025.json','regression-2025.json','application/json; charset=utf-8']]){
  assets[route]={body:await readFile(new URL(`./dist/${file}`,import.meta.url),'utf8'),mime};
}
const worker=`const assets=${JSON.stringify(assets)};
const officialEndpoint='https://api.odcloud.kr/api/3042013/v1/uddi:49982f17-c313-438e-bd37-b00de0e9124d';
const aliases={
 '경기도':['경기수원시'],'강원특별자치도':['강원춘천시','강원원주시'],
 '충청북도':['충북청주시'],'충청남도':['충남천안시'],
 '전북특별자치도':['전북전주시'],'전라남도':['전남여수시','전남순천시'],
 '경상북도':['경북포항시'],'경상남도':['경남창원시'],'제주특별자치도':['제주제주시']};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'public, max-age=3600'}});
async function noise(request,env){
  const region=new URL(request.url).searchParams.get('region')||'';
  if(!/^[가-힣 ]{2,20}$/.test(region))return json({error:'invalid_region'},400);
  if(!env.DATA_GO_KR_SERVICE_KEY)return json({error:'key_unavailable'},503);
  try{
    const cities=aliases[region]||[region];
    const replies=await Promise.allSettled(cities.map(async city=>{
      const url=new URL(officialEndpoint);url.searchParams.set('page','1');url.searchParams.set('perPage','500');
      url.searchParams.set('serviceKey',env.DATA_GO_KR_SERVICE_KEY);
      url.searchParams.set('cond[도시::EQ]',city);url.searchParams.set('cond[측정일::EQ]','2024-01-01');
      const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),8500);
      try{const response=await fetch(url.toString(),{signal:controller.signal});
        if(!response.ok)throw new Error('upstream_'+response.status);
        const result=await response.json();if(!Array.isArray(result.data))throw new Error('invalid_upstream');
        return result.data.filter(row=>row['도시']===city&&row['측정일']==='2024-01-01');
      }finally{clearTimeout(timeout);}
    }));
    const successes=replies.filter(r=>r.status==='fulfilled');
    if(!successes.length)return json({error:'upstream_unavailable'},502);
    const stations=successes.flatMap(r=>r.value).map((row,i)=>({
      id:String(row['번호']||i),name:String(row['측정지점']||'측정지점'),value:Number(row['소음도']),date:String(row['측정일']),kind:String(row['지역']||''),use:String(row['용도구분']||''),city:String(row['도시'])
    })).filter(row=>Number.isFinite(row.value)&&row.value>0).slice(0,300);
    return json({stations,source:'한국환경공단 소음진동측정망 운영정보',date:'2024-01-01',region,partial:successes.length<cities.length,locationAccuracy:'좌표는 별도 측정지점 목록과 지점명 대조 필요'});
  }catch{return json({error:'upstream_request_failed'},502);}
}
async function commerce(request,env){
  const u=new URL(request.url),lat=Number(u.searchParams.get('lat')),lon=Number(u.searchParams.get('lon'));
  if(!Number.isFinite(lat)||!Number.isFinite(lon)||lat<33||lat>39.5||lon<124||lon>132)return json({error:'invalid_coordinates'},400);
  if(!env.DATA_GO_KR_SERVICE_KEY)return json({error:'key_unavailable'},503);
  const upstream=new URL('https://apis.data.go.kr/B553077/api/open/sdsc2/storeListInRadius');
  for(const [key,value] of Object.entries({ServiceKey:env.DATA_GO_KR_SERVICE_KEY,type:'json',pageNo:'1',numOfRows:'1000',radius:'500',cx:String(lon),cy:String(lat)}))upstream.searchParams.set(key,value);
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000);
  try{
    const response=await fetch(upstream.toString(),{signal:controller.signal});
    if(!response.ok)return json({error:'upstream_'+response.status},502);
    const raw=await response.json(),body=raw?.body||raw?.response?.body;
    const header=raw?.header||raw?.response?.header;
    if(header?.resultCode&&String(header.resultCode)!=='00')return json({error:'api_'+header.resultCode},502);
    const count=Number(body?.totalCount);
    if(!Number.isFinite(count))return json({error:'unexpected_api_response'},502);
    const items=body?.items?.item||body?.items||[];
    const rows=Array.isArray(items)?items:(items&&typeof items==='object'?[items]:[]);
    const kinds={};for(const row of rows){const category=String(row.indsLclsNm||'기타');kinds[category]=(kinds[category]||0)+1;}
    return json({count,month:String(body?.stdrYm||rows[0]?.stdrYm||''),categories:count<=rows.length?kinds:null,partial:count>rows.length,source:'소상공인시장진흥공단 상가(상권)정보 API',radiusM:500});
  }catch{return json({error:'upstream_request_failed'},502);}finally{clearTimeout(timer);}
}
export default {async fetch(request,env){const path=new URL(request.url).pathname;if(path==='/api/noise')return noise(request,env);if(path==='/api/commerce')return commerce(request,env);const item=assets[path]|| (path==='/index.html'?assets['/']:null);if(!item)return new Response('Not found',{status:404});return new Response(item.body,{headers:{'content-type':item.mime,'cache-control':'public, max-age=180'}});}};
`;
await mkdir(new URL('./dist/server/',import.meta.url),{recursive:true});
await writeFile(new URL('./dist/server/index.js',import.meta.url),worker);
