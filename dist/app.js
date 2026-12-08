const $=id=>document.getElementById(id);
const e=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const map={x:lon=>(lon-124.3)*80,y:lat=>(39.4-lat)*100};
const state={provinces:[],districts:[],registry:[],health:null,clinical:null,healthOutcomes:null,rankMode:'national',region:null,district:'',station:null,view:'national',values:new Map(),compare:'',selectedFactor:'road',enabledFactors:new Set(['rail','air','commerce','people','factory','road']),factors:null,locations:null,spatial:null,regression:null};
const factorInfo=[
 {id:'rail',icon:'🚆',name:'철도',primary:'철도 중심선 1km 지수감쇠 근접도',support:'가장 가까운 철도 중심선까지 거리',purpose:'철도선과 측정소의 공간적 인접도를 제한적으로 반영합니다. 열차 운행횟수·차종·지하·방음 여부는 반영하지 못했습니다.',source:'2026-07 국가기본도 철도중심선 16개 지역 · 위치 대리지표'},
 {id:'air',icon:'✈',name:'항공',primary:'운항편수 × 공항거리 감쇠 대리지표',support:'최근접 공항 일평균 운항편수 · 직선거리',purpose:'공항의 실제 운항규모와 측정소까지 거리를 한 변수로 결합했습니다. 비행경로와 시간대별 운항은 반영하지 못했습니다.',source:'2025년 공항별 항공통계 · 공항 위치정보'},
 {id:'commerce',icon:'◈',name:'상권',primary:'반경 500m 야간활동 가능 업소 수',support:'전체 상가 수 · 업종분류 기반',purpose:'주점·유흥·노래방·PC방 등 야간활동 가능 업종의 공간적 밀도를 비교합니다. 실제 영업시간은 아닙니다.',source:'소상공인시장진흥공단 상가(상권)정보 2025-12-31 전국 파일'},
 {id:'people',icon:'♟',name:'대중교통',primary:'시군구 일평균 대중교통 이용인원수',support:'2025년 365일 시간대별 이용량',purpose:'지역의 사람 활동을 대중교통 이용량으로 제한적으로 대리합니다. 휴대전화 기반 실제 유동인구는 아닙니다.',source:'국토교통부 2025년 시군구별 시간대별 대중교통이용인원수'},
 {id:'factory',icon:'▦',name:'공장',primary:'시군구 등록 공장 수',support:'공장주소 행정구역 매칭',purpose:'시군구별 산업활동 배경을 반영합니다. 측정소 반경 내 공장 수나 가동시간은 아닙니다.',source:'한국산업단지공단 2025년 전국등록공장현황'},
 {id:'road',icon:'⇄',name:'도로교통',primary:'인접 대표도로 연평균 일교통량(AADT)',support:'View-T Level 5.5 도로링크 위치 매칭',purpose:'측정소와 실제 인접 도로를 대조한 뒤 대표 AADT를 반영합니다. 차량 속도·노면·방음벽은 반영하지 못했습니다.',source:'2025 View-T 도로구간별 추정교통량 · Level 5.5'}
];
const provinceName=p=>p.properties.CTP_KOR_NM.replace('강원도','강원특별자치도').replace('전라북도','전북특별자치도');
const districtName=s=>s.properties.FULL_NM.replace('강원도','강원특별자치도').replace('전라북도','전북특별자치도');
function rings(g){return g.type==='Polygon'?[g.coordinates]:g.coordinates;}
function svgPath(g){return rings(g).flatMap(poly=>poly.map(r=>r.map(([lon,lat],i)=>`${i?'L':'M'}${map.x(lon).toFixed(1)},${map.y(lat).toFixed(1)}`).join('')+'Z')).join('');}
function bounds(features){const pts=features.flatMap(f=>rings(f.geometry).flatMap(p=>p.flatMap(r=>r)));const xs=pts.map(p=>map.x(p[0])),ys=pts.map(p=>map.y(p[1]));return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];}
function regionStations(region){return state.registry.filter(s=>s.region===region);}
function stations(){return state.region?regionStations(state.region).filter(s=>!state.district||s.districtCode===state.district):[];}
function stationValue(s){return state.values.get(s.region)?.get(s.name)||null;}
const stationKey=s=>s.region+'|'+s.name;
const num=n=>Number(n).toLocaleString('ko-KR');
const regressionStation=s=>s&&state.regression?.stations?.[stationKey(s)]||null;
function kilometers(a,b){const rad=Math.PI/180,dLat=(b.lat-a.lat)*rad,dLon=(b.lon-a.lon)*rad,h=Math.sin(dLat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dLon/2)**2;return 6371*2*Math.asin(Math.sqrt(h));}
function closestPoint(s,points){let best=null,distance=Infinity;for(const p of points){const d=kilometers(s,p);if(d<distance){best=p;distance=d}}return best?{point:best,distance}:null;}
function factorValue(s,id){const v=regressionStation(s);if(!v)return null;const r=v.raw;
 if(id==='rail'&&r.railDistanceM!=null)return {value:Math.round(r.railDistanceM),unit:'m',detail:'전국 철도 중심선까지 최단 직선거리 · 운행강도 미반영'};
 if(id==='air'&&r.airportDistanceKm!=null)return {value:+r.airportDistanceKm.toFixed(1),unit:'km',detail:`최근접 ${r.airportName}공항 · 일평균 ${num(Math.round(r.airportDailyFlights))}편`};
 if(id==='road'&&r.roadAadt!=null)return {value:Math.round(r.roadAadt),unit:'대/일',detail:'View-T Level 5.5 인접 대표도로 연평균 일교통량'};
 if(id==='people'&&r.transitDailySgg!=null)return {value:Math.round(r.transitDailySgg),unit:'명/일',detail:`${s.districtFull} · 시군구 대중교통 이용량 대리지표`};
 if(id==='factory'&&r.factoryCountSgg!=null)return {value:r.factoryCountSgg,unit:'곳',detail:`${s.districtFull} · 시군구 전체 등록공장 수`};
 if(id==='commerce'&&r.nightStores500m!=null)return {value:r.nightStores500m,unit:'곳/500m',detail:`전체 상가 ${num(r.allStores500m)}곳 중 업종분류상 야간활동 가능 업소`};
 return null;}
function status(msg,type='live'){$('data-status').textContent=msg;document.querySelector('.notice').dataset.state=type;}
function makeShape(feature,cls,regionOrDistrict){const d=svgPath(feature.geometry);return `<path class="${cls}" d="${d}" fill-rule="evenodd" data-place="${e(regionOrDistrict)}" tabindex="0" role="button" aria-label="${e(regionOrDistrict)} 선택"><title>${e(regionOrDistrict)}</title></path>`;}
function renderMapLegend(){
 const box=$('map-layer-legend');if(!box)return;
 if(state.view==='national'){
  box.innerHTML='<strong class="legend-title">지도 범례</strong><div class="legend-item"><span class="legend-symbol boundary"></span><span><b>시·도 경계</b><small>지역을 눌러 상세 보기</small></span></div>';
  return;
 }
 const active=id=>state.enabledFactors.has(id),items=[
  ['station','환경소음 측정소','선택 가능한 공식 지점'],
  ...(active('road')?[['road','도로 조사점','View-T 교통량 위치']]:[]),
  ...(active('rail')?[['rail-line','철도 중심선','철도 공간자료'],['rail-station','철도역','실제 역사 위치']]:[]),
  ...(active('air')?[['air-zone','공항소음 지정구역','제공된 행정 지정 범위'],['airport','공항 위치','실제 공항 위치']]:[])
 ];
 const aggregates=[['commerce','상권'],['people','대중교통'],['factory','공장']].filter(([id])=>active(id)).map(([,name])=>name);
 box.innerHTML=`<strong class="legend-title">현재 지도 범례</strong>${items.map(([cls,name,note])=>`<div class="legend-item"><span class="legend-symbol ${cls}"></span><span><b>${name}</b><small>${note}</small></span></div>`).join('')}${aggregates.length?`<div class="legend-aggregate"><b>지도 도형 없음</b><span>${aggregates.join(' · ')}</span><small>선택 측정소·시군구의 집계값으로 상세 패널에서 확인</small></div>`:''}`;
}
function nationMap(){
 const svg=$('korea-map');svg.innerHTML=`<rect x="0" y="0" width="760" height="720" fill="#e9f3f0"/><g>${state.provinces.map(f=>makeShape(f,'province-shape'+(provinceName(f)===state.region?' selected':''),provinceName(f))).join('')}</g><g>${state.provinces.map(f=>{const b=bounds([f]);const name=provinceName(f);return `<text class="province-label" x="${((b[0]+b[2])/2).toFixed(1)}" y="${((b[1]+b[3])/2).toFixed(1)}">${e(name.replace(/특별자치|광역|특별|도|시/g,'').slice(0,3))}</text>`}).join('')}</g>`;
 svg.onclick=ev=>{const p=ev.target.closest('[data-place]');if(p)selectRegion(p.dataset.place)};
 svg.onkeydown=ev=>{if((ev.key==='Enter'||ev.key===' ')&&ev.target.dataset.place){ev.preventDefault();selectRegion(ev.target.dataset.place)}};
}
function detailMap(){
 const svg=$('detail-map');const province=state.provinces.find(p=>provinceName(p)===state.region);const ds=state.districts.filter(d=>d.properties.CTPRVN_CD===province?.properties.CTPRVN_CD);
 const b=bounds([province]);const pad=Math.max(12,(b[2]-b[0])*.08);svg.setAttribute('viewBox',`${b[0]-pad} ${b[1]-pad} ${b[2]-b[0]+2*pad} ${b[3]-b[1]+2*pad}`);
 const selected=stations();const radius=Math.max(2.5,(b[2]-b[0])/115),roadSize=radius*.86,railSize=radius*1.08,airportSize=radius*1.7;
 const active=id=>state.enabledFactors.has(id);
 const points=active('road')?(state.factors?.road.points||[]).filter(p=>p.region===state.region||p.region?.replace('강원도','강원특별자치도').replace('전라북도','전북특별자치도')===state.region):[];
 const railLines=active('rail')?(state.spatial?.railLines||[]).filter(line=>line.region===state.region):[];
 const airZones=active('air')?(state.spatial?.airportZones||[]).filter(zone=>zone.region===state.region):[];
 const railPins=active('rail')?(state.locations?.rail||[]).filter(p=>p.region===state.region):[];
 const airportPins=active('air')?(state.locations?.airports||[]).filter(p=>p.region===state.region):[];
 svg.innerHTML=`<rect x="${b[0]-pad}" y="${b[1]-pad}" width="${b[2]-b[0]+2*pad}" height="${b[3]-b[1]+2*pad}" fill="#e9f3f0"/><g>${ds.map(d=>makeShape(d,'district-shape'+(d.properties.SIG_CD===state.district?' selected':''),d.properties.SIG_CD)).join('')}</g><g>${airZones.map(z=>`<path class="air-zone" d="${svgPath(z.geometry)}" fill-rule="evenodd"><title>공항소음/소음대책지역 지정구역 · ${e(z.remark)}</title></path>`).join('')}</g><g>${railLines.map(l=>`<path class="rail-line" d="${l.coordinates.map(([lon,lat],i)=>`${i?'L':'M'}${map.x(lon).toFixed(1)},${map.y(lat).toFixed(1)}`).join('')}"><title>${e(l.type)} 중심선 · 지하·방음 여부 미확인</title></path>`).join('')}</g><g>${points.map(p=>{const x=map.x(p.lon),y=map.y(p.lat);return `<rect class="road-pin" x="${x-roadSize}" y="${y-roadSize}" width="${roadSize*2}" height="${roadSize*2}" transform="rotate(45 ${x} ${y})"><title>${e(p.type)} · ${e(p.section)} · AADT ${num(p.aadt)}대/일 · ${e(p.method)}</title></rect>`}).join('')}</g><g>${railPins.map(p=>{const x=map.x(p.lon),y=map.y(p.lat);return `<rect class="rail-pin" x="${x-railSize}" y="${y-railSize}" width="${railSize*2}" height="${railSize*2}" rx="${railSize*.22}"><title>${e(p.name)} · ${e(p.line||'')} · 실제 역사 위치, 소음 영향 아님</title></rect>`}).join('')}</g><g>${airportPins.map(p=>{const x=map.x(p.lon),y=map.y(p.lat);return `<path class="airport-pin" d="M ${x} ${y-airportSize} L ${x+airportSize*1.05} ${y+airportSize*.82} L ${x-airportSize*1.05} ${y+airportSize*.82} Z"><title>${e(p.name)} · 실제 공항 위치, 소음 영향 아님</title></path>`}).join('')}</g><g>${selected.map(s=>{const x=map.x(s.lon),y=map.y(s.lat),label=stationValue(s)?stationValue(s).value.toFixed(1)+' dB':'좌표만 확인';return `<g class="station-pin ${state.station===s?'active':''} ${stationValue(s)?'measured':'location-only'}" transform="translate(${x} ${y})" data-station="${e(s.name)}" tabindex="0" role="button" aria-label="${e(s.name)} 측정소"><circle class="station-halo" r="${radius*1.45}"></circle><circle class="station-core" r="${radius*.72}"></circle><path class="station-cross" d="M ${-radius*1.05} 0 H ${radius*1.05} M 0 ${-radius*1.05} V ${radius*1.05}"></path><title>${e(s.districtFull)} · ${e(s.name)} · ${label}</title></g>`}).join('')}</g>`;
 svg.onclick=ev=>{const p=ev.target.closest('[data-station]');if(p){state.station=selected.find(s=>s.name===p.dataset.station);render();return}const d=ev.target.closest('[data-place]');if(d){state.district=state.district===d.dataset.place?'':d.dataset.place;state.station=stations()[0]||null;render()}};
 svg.onkeydown=ev=>{if(ev.key==='Enter'||ev.key===' '){ev.preventDefault();ev.target.dispatchEvent(new MouseEvent('click',{bubbles:true}))}};
}
function render(){
 $('region-select').value=state.region||'';
 const ps=state.provinces.find(p=>provinceName(p)===state.region);
 const ds=state.districts.filter(d=>d.properties.CTPRVN_CD===ps?.properties.CTPRVN_CD);
 $('district-select').innerHTML='<option value="">전체 시·군·구</option>'+ds.map(d=>`<option value="${d.properties.SIG_CD}">${e(d.properties.SIG_KOR_NM)}</option>`).join('');$('district-select').value=state.district;
 const list=stations();$('station-count').textContent=`${list.length}곳`;
 $('station-list').innerHTML=list.length?list.map(s=>{const v=stationValue(s);return `<button type="button" class="station ${state.station===s?'active':''}" data-station="${e(s.name)}"><span><span class="station-name">${e(s.name)}</span><span class="station-info">${e(s.districtFull)} · ${v?'2024년 측정값':'좌표 확인'}</span></span><strong>${v?v.value.toFixed(1)+' <small>dB</small>':'—'}</strong></button>`}).join(''):'<p class="empty-state">선택한 구역에 확인된 일반 측정소가 없습니다.</p>';
 $('selected-place').textContent=state.station?state.station.districtFull:(state.region||'전국');$('selected-station').textContent=state.station?.name||'측정소를 선택하세요';
 const v=state.station&&stationValue(state.station);$('noise-number').textContent=v?v.value.toFixed(1):'—';
 $('metric-sub').textContent=v?`2024-01-01 확정 일평균 · ${v.city} · 지점값`:'위치는 실제 측정소 · 해당 날짜의 소음 수치 미연결';
 $('station-type').textContent=v?`환경소음 · ${v.kind} · ${v.use}`:'환경소음 자동측정소 위치';
 $('station-explain').textContent=v?'이 수치는 한 측정소의 하루 소음입니다. 시·군·구 전체의 평균이나 주민 개인의 노출량은 아닙니다.':'이 점은 공식 측정소 위치입니다. 2024-01-01 API 값과 대조되지 않아 소음도를 표시하지 않습니다.';
 $('map-heading').textContent=state.view==='national'?'대한민국 · 실제 행정경계':`${state.region} · 시·군·구 및 측정소`;
 $('map-overline').textContent=state.view==='national'?'전국 탐색':'지역 상세';
 $('map-foot-context').textContent=state.view==='national'?'시·도를 선택하세요':`${state.region} · 일반 측정소 ${regionStations(state.region).length}곳`;
 $('korea-map').toggleAttribute('hidden',state.view!=='national');$('detail-map').toggleAttribute('hidden',state.view==='national');
 if(state.view==='detail')detailMap();else nationMap();renderMapLegend();
 $('mode-pill').textContent='실제 행정경계 · 공식 측정소 좌표';$('data-mode-toggle').textContent='측정값 다시 조회';
 renderHealth();renderFactors();renderComparison();
}
async function fetchNoise(region,refresh=false){
 if(state.values.has(region)&&!refresh)return state.values.get(region);
 const res=await fetch('/api/noise?region='+encodeURIComponent(region));if(!res.ok)throw Error('noise_api_'+res.status);
 const body=await res.json();const registry=regionStations(region);const m=new Map();let unknown=0;
 for(const v of body.stations||[]){if(registry.some(s=>s.name===v.name))m.set(v.name,v);else unknown++;}
 state.values.set(region,m);
 if(state.region===region){status(`${region}의 실제 측정소 ${registry.length}곳 중 ${m.size}곳에 2024-01-01 소음값을 연결했습니다.${unknown?` 이름이 일치하지 않는 API 행 ${unknown}건은 지도에 표시하지 않았습니다.`:''}${body.partial?' 일부 도시 자료는 조회에 실패했습니다.':''}`);render();}
 return m;
}
async function selectRegion(region){state.region=region;state.rankMode='province';state.district='';state.station=regionStations(region)[0]||null;state.view='detail';render();status('2024-01-01 측정값을 공식 API에서 조회하고 있습니다. 위치는 실제 측정소 좌표입니다.','loading');try{await fetchNoise(region)}catch{status('현재 소음 API가 응답하지 않습니다. 측정소의 실제 위치와 공개 건강지표는 표시하고, 소음값은 빈칸으로 둡니다.','demo')}
 const target=state.compare;if(target&&!state.values.has(target)){try{await fetchNoise(target);if(state.region===region&&state.compare===target)renderComparison()}catch{if(state.region===region&&state.compare===target)renderComparison()}}
}
function renderHealth(){
 const c=state.clinical,h=state.health,s=state.station;
 const districtFeature=state.districts.find(d=>d.properties.SIG_CD===state.district);
 const rawDistrict=districtFeature?districtName(districtFeature):s?.districtFull;
 const district=rawDistrict?.replace('전라북도','전북특별자치도').replace('강원도','강원특별자치도');
 const hypertension=district?c.hypertension.district[district]:undefined;
 const provincialHy=state.region?c.hypertension.province[state.region]:undefined;
 const hy=hypertension||provincialHy,hyPlace=hypertension?district:state.region;
 const sleep=district?c.sleep2024[district]:undefined;
 const mood=state.region?c.mood2024[state.region]:null;
 const sggCode=state.district||s?.districtCode;
 const healthOutcome=state.healthOutcomes?.districts.find(x=>x.sig_cd===sggCode);
 const moodOutcome=healthOutcome?.depression_mood_experience;
 const phq9Outcome=healthOutcome?.depression_phq9_symptoms;
 const ischemicOutcome=healthOutcome?.ischemic_utilization;
 const ischemicRate=ischemicOutcome?.standardized_percent??ischemicOutcome?.crude_percent;
 const ischemicMethod=ischemicOutcome?.standardized_percent!=null?'표준화':'조율(부천시 통합)';
 const chsDistrict=s?.districtFull?h.district[s.districtFull]:undefined;
 const chsProvince=state.region?h.province[state.region]:undefined;
 const chs=chsDistrict??chsProvince;
 const rows=[
  ['고혈압 의료이용률',hy?hy.rate.toFixed(2)+'%':'—',hy?`2024 · ${hyPlace} · I10~I15 주상병+약제 처방 · 전체 가입자 등 분모 · 연령 미표준화`:'2024 시·군·구 수치 연결 전'],
  ['고혈압 진단 경험률 · 별도 조사',chs!=null?chs.toFixed(1)+'%':'—',chs!=null?`2024 · ${chsDistrict!=null?s.districtFull:state.region} · 30세 이상 · 연령표준화`:'지역사회건강조사 수치 연결 전'],
  ['수면장애 진료인원',sleep!=null?num(sleep)+'명':'—',sleep!=null?`2024 · ${district} 주민 · 건강보험 수면장애 관련 주상병(G47·F51 등) · 연내 중복 제외`:'시·군·구 측정 지점을 선택하면 거주지별 값을 표시'],
  ['우울에피소드 진료인원 · F32',mood?.F32!=null?num(mood.F32)+'명':'—',mood?.F32!=null?`2024 · ${state.region} 주민 · 건강보험 주상병 · 시·도 단위`:'시·도 자료 연결 전'],
  ['우울증상 유병률 · PHQ-9 ≥ 10',phq9Outcome?.standardized_percent!=null?phq9Outcome.standardized_percent.toFixed(1)+'%':'—',phq9Outcome?`2024 · ${healthOutcome.sgg_name} · PHQ-9 10점 이상 · 연령표준화`:'2024 시·군·구 자료 연결 전'],
  ['우울감 경험률',moodOutcome?.standardized_percent!=null?moodOutcome.standardized_percent.toFixed(1)+'%':'—',moodOutcome?`2024 · ${healthOutcome.sgg_name} · 2주 이상 일상 지장 우울감 · 연령표준화`:'2024 시·군·구 자료 연결 전'],
  ['허혈성 심장질환 의료이용률',ischemicRate!=null?ischemicRate.toFixed(2)+'%':'—',ischemicOutcome?`2024 · ${healthOutcome.sgg_name} · 건강보험 전체 의료이용률 · ${ischemicMethod} · 발병률/유병률 아님`:'2024 시·군·구 자료 연결 전']
 ];
 $('health-area').innerHTML=rows.map(([n,v,d])=>`<div class="health-metric"><div><strong>${e(n)}</strong><small>${e(d)}</small></div><span class="value ${v==='자료 검증 중'?'pending':''}">${e(v)}</span></div>`).join('')+`<p class="health-footnote">고혈압 두 지표는 정의와 보정이 다릅니다. 우울감 경험률과 PHQ-9 우울증상 유병률은 서로 다른 설문 지표이며 F32 의료이용인원과 합산하지 않습니다. 허혈성 심장질환 의료이용률은 발병률이나 유병률이 아닙니다.</p>`;
 renderRanking();
}
function renderRanking(){
 const c=state.clinical,regional=!!state.region&&state.rankMode==='province';
 const rows=regional?c.province2025[state.region]||[]:c.national2024;
 const caption=regional?`${state.region} 전체 · 2025년 시·도 통계`:'전국 · 2024년 통계';
 $('rank-place').textContent=caption;
 const entry=r=>`<div class="rank-entry"><b>${String(r.rank).padStart(2,'0')}</b><span><strong>${e(r.name)}</strong><small>${e(r.code)}</small></span><em>${num(r.count)}명</em></div>`;
 const source=regional?'건강보험심사평가원 3단상병별 시도별 건강보험 진료 통계 · 환자수':'국민건강보험공단 질병소분류별 다빈도 상병 급여현황 · 진료실인원';
 const note=regional?'2025년 통계의 시·도구분입니다. 시·군·구 순위가 아니며 환자 거주지 기준인지 원자료 설명에서 확인되지 않았습니다. 상병명은 2024년 공단 코드표와 대조했습니다.':'2024년 전국 진료실인원 순위로, 지역을 선택해도 전국 값은 동일합니다. 시·군·구별 질환 순위가 아닙니다.';
 $('rank-area').innerHTML=`<div class="rank-modes" role="group" aria-label="다빈도 상병 순위 범위"><button type="button" data-rank="national" aria-pressed="${!regional}" class="${!regional?'active':''}">전국 2024</button><button type="button" data-rank="province" aria-pressed="${regional}" class="${regional?'active':''}" ${state.region?'':'disabled title="시·도를 먼저 선택하세요"'}>선택 시·도 2025</button></div><p class="rank-source">${e(source)}</p><div class="rank-entries">${rows.slice(0,10).map(entry).join('')||'<p>해당 시·도 자료가 없습니다.</p>'}</div>${regional?'':`<details class="rank-more"><summary>11~500위 전체 목록 보기</summary><div class="rank-scroll">${rows.slice(10).map(entry).join('')}</div></details>`}<p class="rank-footnote">${e(note)}</p>`;
 $('rank-area').querySelectorAll('[data-rank]').forEach(btn=>btn.onclick=()=>{state.rankMode=btn.dataset.rank;renderRanking()});
}
function chooseFactor(id){state.selectedFactor=id;if(state.enabledFactors.has(id))state.enabledFactors.delete(id);else state.enabledFactors.add(id);renderFactors();if(state.view==='detail')detailMap();renderMapLegend();}
function renderFactors(){
 const selected=factorInfo.find(f=>f.id===state.selectedFactor)||factorInfo[0];
 const current=factorValue(state.station,selected.id),airStatus=state.station&&state.spatial?.airportMembership[stationKey(state.station)];
 const airLabel=airStatus?.status==='inside'?`지정구역 내부 (${airStatus.remark||'세부구분 없음'})`:airStatus?.status==='outside'?'제공된 지정구역 밖 · 소음 없음은 아님':'선택 시·도 지정구역 자료 없음';
 const currentLabel=current?`${num(current.value)} ${e(current.unit)}`:'연결값 없음';
 const reg=regressionStation(state.station),coef=state.regression?.coefficients?.[selected.id];
 const contribution=reg?.contributions?.[selected.id];
 const contributionLabel=Number.isFinite(contribution)?`${contribution>=0?'+':''}${contribution.toFixed(2)} dBA`:'—';
 const betaLabel=coef?`${coef.betaStd>=0?'+':''}${coef.betaStd.toFixed(2)} dBA · p=${coef.p<.001?'&lt;.001':coef.p.toFixed(3)}`:'—';
 $('factor-list').innerHTML=factorInfo.map(f=>`<button type="button" class="factor-option ${state.enabledFactors.has(f.id)?'active':''} ${selected.id===f.id?'focused':''}" data-factor="${f.id}" aria-pressed="${state.enabledFactors.has(f.id)}" aria-label="${f.name} ${state.enabledFactors.has(f.id)?'비교에서 빼기':'비교에 넣기'} · 지표 설명 보기"><span class="factor-option-icon" aria-hidden="true">${f.icon}</span><span>${f.name}</span><span class="factor-switch" aria-hidden="true"></span></button>`).join('');
 $('factor-list').querySelectorAll('[data-factor]').forEach(btn=>btn.onclick=()=>chooseFactor(btn.dataset.factor));
 $('factor-detail').innerHTML=`<div class="factor-detail-head"><span class="factor-detail-icon" aria-hidden="true">${selected.icon}</span><div><strong>${selected.name} 지표</strong><small>${current?'선택 측정소에 연결된 실제 자료':'자료 범위와 연결 상태'}</small></div><span class="detail-inclusion">${state.enabledFactors.has(selected.id)?'예측에 포함':'예측에서 제외'}</span></div><div class="factor-indicators"><div><span>대표지표</span><b>${e(selected.primary)}</b></div><div><span>보조지표</span><b>${e(selected.support)}</b></div>${selected.id==='air'?`<div><span>지정구역</span><b>${e(airLabel)}</b></div>`:''}<div><span>선택 지점</span><b>${currentLabel}</b></div>${current?`<div><span>연결 기준</span><b>${e(current.detail)}</b></div>`:''}<div><span>모형 성분</span><b>${contributionLabel} <small>· 표본 평균 수준 대비</small></b></div><div><span>표준화 계수</span><b>${betaLabel}</b></div><div><span>분석 목적</span><b>${e(selected.purpose)}</b></div></div><div class="factor-source-status"><span class="status-dot"></span><span>${e(selected.source)}</span></div>`;
 const chosen=factorInfo.filter(f=>state.enabledFactors.has(f.id));
 const filled=chosen.filter(f=>factorValue(state.station,f.id));
 const intercept=state.regression?.model?.intercept??0;
 const activeContribution=reg?chosen.reduce((sum,f)=>sum+(reg.contributions[f.id]||0),0):0;
 const scenarioPrediction=reg?intercept+activeContribution:null;
 const selectedNames=chosen.length?chosen.map(f=>f.icon+' '+f.name).join('　·　'):'선택한 요인 없음';
 $('factor-levels').innerHTML=reg?`<div class="scenario-summary"><div class="scenario-grid"><div><span>현재 선택 조합</span><strong>${scenarioPrediction.toFixed(1)} <small>dBA</small></strong></div><div><span>M3 6요인 전체 예측</span><strong>${reg.fullPrediction.toFixed(1)} <small>dBA</small></strong></div><div><span>2025 관측 연평균</span><strong>${reg.observedAnnual.toFixed(1)} <small>dBA</small></strong></div><div><span>M3 평균기준값</span><strong>${intercept.toFixed(1)} <small>dBA</small></strong></div></div><div class="scenario-selected"><strong>${selectedNames}</strong><span>값 연결 ${filled.length}/${chosen.length}개 · ${e(reg.status)}</span></div><p><b>M3 평균기준값</b>은 6개 표준화 요인이 모두 분석표본 평균(0)일 때의 절편입니다. 각 요인을 끄면 해당 지점의 회귀 성분을 이 평균 수준으로 되돌리며, 실제 소음원 제거·정책효과·인과효과를 뜻하지 않습니다.${reg.imputed?` 이 지점은 ${reg.imputed}개 결측 입력을 훈련 평균으로 대체했습니다.`:''}</p></div>`:`<div class="scenario-summary"><strong>${selectedNames}</strong><span>측정소를 선택하면 2025년 회귀 예측을 표시합니다.</span><p>M3 전체 6요인 모형: N=${state.regression?.model?.trainingN||70}, 수정 R²=${state.regression?.model?.adjustedR2?.toFixed(3)||'—'}, LOOCV RMSE=${state.regression?.model?.loocvRmse?.toFixed(2)||'—'} dBA</p></div>`;
 $('map-factor-controls').innerHTML=factorInfo.map(f=>`<button type="button" class="map-factor ${state.enabledFactors.has(f.id)?'active':''}" data-factor="${f.id}" aria-label="${f.name} ${state.enabledFactors.has(f.id)?'제외':'포함'}하고 지표 설명 보기" aria-pressed="${state.enabledFactors.has(f.id)}"><span aria-hidden="true">${f.icon}</span><small>${f.name}</small></button>`).join('');
 $('map-factor-controls').querySelectorAll('[data-factor]').forEach(btn=>btn.onclick=()=>{chooseFactor(btn.dataset.factor);$('analysis').scrollIntoView({behavior:'smooth',block:'start'})});
 $('factor-note').textContent=selected.id==='road'?'회귀에서는 View-T Level 5.5 인접도로 AADT를 사용했습니다. 지도 위 청록색 작은 점은 별도 도로 조사 지점 표시이므로 회귀 입력과 동일한 도형은 아닙니다.':selected.id==='factory'?'주소 기반 시군구 전체 등록공장 수입니다. 측정소 주변 공장 밀도나 가동시간은 반영하지 못했습니다.':selected.id==='people'?'보행 유동인구가 아닌 시군구 대중교통 이용량 대리지표이며 같은 시군구 측정소에는 값이 반복됩니다.':selected.id==='commerce'?'2025-12-31 전국 상가 파일에서 반경 500m 업소를 연결했습니다. 야간활동 가능 업소는 업종분류 기반이며 실제 영업시간이 아닙니다.':selected.id==='rail'?'철도 중심선 거리만 반영한 제한적 지표입니다. 열차별 운행시각표는 역 코드와 노선 매칭을 마친 뒤 보완해야 합니다.':'2025년 최근접 공항 운항편수와 거리를 결합한 대리지표입니다. 비행경로·기종·주야간 운항은 반영하지 못했습니다.';
}
function renderComparison(){const select=$('compare-select');const previous=state.compare;select.innerHTML=state.provinces.map(provinceName).filter(n=>n!==state.region).map(n=>`<option>${e(n)}</option>`).join('');state.compare=[...select.options].some(o=>o.value===previous)?previous:([...select.options].find(o=>o.value==='전라남도')?.value||select.options[0]?.value||'');select.value=state.compare;
 const here=state.station,hereV=here&&stationValue(here),target=state.compare,other=regionStations(target);const matched=other.map(s=>({s,v:stationValue(s)})).filter(x=>x.v&&hereV&&x.v.kind===hereV.kind&&x.v.use===hereV.use).sort((a,b)=>Math.abs(a.v.value-hereV.value)-Math.abs(b.v.value-hereV.value))[0];
 const hv=state.health?.province[state.region],ov=state.health?.province[target];const col=(name,st,v,h)=>`<div class="comparison-column"><strong>${e(name)}</strong><div class="sub">${st?e(st.districtFull+' · '+st.name):'동일 측정조건 지점 확인 중'}</div><div class="comparison-row"><span>2024-01-01 지점 소음</span><b>${v?v.value.toFixed(1)+' dB':'—'}</b></div><div class="comparison-row"><span>시·도 고혈압 진단 경험률</span><b>${h!=null?h.toFixed(1)+'%':'—'}</b></div></div>`;
 $('compare-body').innerHTML=col(state.region||'선택 지역',here,hereV,hv)+'<div class="versus">VS</div>'+col(target,matched?.s,matched?.v,ov);
 $('compare-caveat').textContent=matched&&hereV?`같은 지점 구분(${hereV.kind})·용도(${hereV.use})의 측정소 중 가장 가까운 소음값을 표시했습니다. 2024년 고혈압은 시·도 연령표준화율이며, 지점 소음과의 인과 효과가 아닙니다.`:'비교 지역의 같은 조건 측정값을 조회하면 실제 지점끼리 대조합니다. 시·도 고혈압률은 지점과 분석 단위가 다릅니다.';
}
async function init(){try{const [p,d,s,h,clinical,healthOutcomes,road,transit,factory,locations,spatial,regression]=await Promise.all(['provinces.json','districts.json','stations.json','health-2024.json','clinical-2024-25.json','health-outcomes-2024.json','road-2025.json','transit-2025.json','factories-2025.json','locations-2026.json','spatial-2026.json','regression-2025.json'].map(async f=>{let r=await fetch('/'+f);if(!r.ok)throw Error(f);return r.json()}));state.provinces=p.features;state.districts=d.features;state.registry=s;state.health=h;state.clinical=clinical;state.healthOutcomes=healthOutcomes;state.factors={road,transit,factory};state.locations=locations;state.spatial=spatial;state.regression=regression;$('region-select').innerHTML='<option value="">전국 선택</option>'+p.features.map(provinceName).map(n=>`<option>${e(n)}</option>`).join('');$('region-select').onchange=ev=>ev.target.value?selectRegion(ev.target.value):(state.region=null,state.rankMode='national',state.view='national',render());$('district-select').onchange=ev=>{state.district=ev.target.value;state.station=stations()[0]||null;render()};$('station-list').onclick=ev=>{const btn=ev.target.closest('[data-station]');if(btn){state.station=stations().find(s=>s.name===btn.dataset.station);render()}};$('reset-map').onclick=()=>{state.view='national';render()};$('data-mode-toggle').onclick=async()=>{if(state.region){status('측정값을 다시 조회하고 있습니다.','loading');try{await fetchNoise(state.region,true)}catch{status('소음 API 재조회에 실패했습니다.','demo')}}};$('compare-select').onchange=async ev=>{state.compare=ev.target.value;renderComparison();try{await fetchNoise(state.compare);renderComparison()}catch{renderComparison()}};$('jump-analysis').onclick=()=>$('analysis').scrollIntoView({behavior:'smooth'});state.region=null;render();status(`실제 행정경계·측정소 86곳과 2025년 6개 소음 요인을 연결했습니다. 70개 완전사례의 탐색적 회귀모형은 수정 R² ${regression.model.adjustedR2.toFixed(3)}, LOOCV RMSE ${regression.model.loocvRmse.toFixed(2)} dBA입니다.`);}catch(err){status('지도 자료를 불러오지 못했습니다. 페이지를 새로고침해 주세요.','demo');console.error(err)}}
init();
