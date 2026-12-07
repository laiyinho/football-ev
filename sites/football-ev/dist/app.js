import {fixturePrediction,ev} from './model.js';
import {setupReview} from './review-ui.js';
import {renderValidation} from './validation-ui.js';
import {totalsForFixture} from './totals.js';
import {mainTotal,mountTotals,totalSide,exportTotals} from './totals-ui.js';
import {refreshData, readRefresh, saveRefresh, newerSnapshot} from './refresh-data.js';
import {alignmentBadge, alignmentLabel, isAlignedEV} from './ev-highlight.js';
const $=s=>document.querySelector(s), esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pct=n=>Number.isFinite(n)?(n*100).toFixed(1)+'%':'—', signed=n=>Number.isFinite(n)?(n>=0?'+':'')+pct(n):'—';
const drawRiskThreshold = 0.29;
function drawRiskBadge(model) {
  const probability = model?.probabilities.D;
  if (!['H', 'A'].includes(model?.predictedOutcome) || !Number.isFinite(probability) || probability < drawRiskThreshold) return '';
  return `<span class="draw-risk-badge" title="模型和局機率達 29%">留意和局 · ${pct(probability)}</span>`;
}
const time=d=>new Date(d).toLocaleString('zh-HK',{timeZone:'Asia/Hong_Kong',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
let data,items=[],selected=null,shown=[];const names={H:'主勝',D:'和局',A:'客勝'};
let officialData;
const reviewUI=setupReview(()=>{render();detail();});
function analyze(f){
  let model=null,error='此市場未有可用賽前賠率';
  if(f.had.available || f.hilo?.some(l=>l.available)){try{
    const p=fixturePrediction(f,data.results,$('#advanced')?.checked?data.enrichment??{}:{});
    const matches=data.results.matches.filter(r=>r.league_code===f.tournament.code && r.date<f.date && r.date>=p.trainingStart);
    const selections=['H','D','A'].map(k=>({code:k,p:p.probabilities[k],odds:f.had.odds[k],ev:f.had.available?ev(p.probabilities[k],f.had.odds[k]):null}));
    model={...p,selections,best:selections.filter(s=>Number.isFinite(s.ev)).reduce((a,b)=>!a||b.ev>a.ev?b:a,null),totals:totalsForFixture(f,p),homeSamples:p.uefa?.home.europeanMatches??p.crossLeague?.home.crossMatches??matches.filter(r=>[r.home_id,r.away_id].includes(f.home.id)).length,awaySamples:p.uefa?.away.europeanMatches??p.crossLeague?.away.crossMatches??matches.filter(r=>[r.home_id,r.away_id].includes(f.away.id)).length};
  }catch(e){error=e.message.includes('Unknown')?'同聯賽球隊歷史紀錄不足':'沒有足夠歷史資料';}}
  return {f,model,error};
}
function prepare(){
  items=data.odds.fixtures.map(analyze);selected=items.some(x=>x.f.matchId===selected)?selected:items.find(x=>x.model && Date.parse(x.f.kickOffTime)>Date.now())?.f.matchId ?? items.find(x=>x.model)?.f.matchId ?? items[0]?.f.matchId;
  $('#timestamp').textContent=new Date(data.odds.fetchedAt).toLocaleString('zh-HK',{timeZone:'Asia/Hong_Kong',hour12:false});
  $('#freshness').textContent=(Date.now()-Date.parse(data.odds.fetchedAt)>15*60000?'快照已超過 15 分鐘 · ':'')+'非即時賠率，EV 按快照時間計算';
  $('#count').textContent=items.length;$('#modeled').textContent=items.filter(x=>x.model).length;
  $('#positive').textContent=items.flatMap(x=>x.model?.selections??[]).filter(x=>x.ev>0).length;
  $('#history').textContent=data.results.matches.length.toLocaleString();$('#range').textContent=`${data.results.startDate} — ${data.results.endDate}`;
  const leagues=[...new Map(items.map(x=>[x.f.tournament.code,x.f.tournament.name_ch])).entries()].sort((a,b)=>a[1].localeCompare(b[1],'zh-HK'));
  const current=$('#league').value;$('#league').innerHTML='<option value="">所有聯賽</option>'+leagues.map(([k,v])=>`<option value="${esc(k)}">${esc(v)}</option>`).join('');$('#league').value=leagues.some(x=>x[0]===current)?current:'';
  renderValidation(data.validation);reviewUI.update(data);render();detail();
}
function marketView(){return $('#market').value;}
function marketSelections(item){
  if(!item.model)return [];
  if(marketView()==='HIL'){
    const main=mainTotal(item);
    return main ? main.analysis.selections.map(s=>({
      label: totalSide[s.side]+' ['+main.line+']',
      ev: s.evPerDollar,
      aligned: isAlignedEV(item.f,s.side,main.analysis.preferredSide,s.evPerDollar),
    })) : [];
  }
  return item.model.selections.filter(s=>Number.isFinite(s.ev)).map(s=>({
    label: names[s.code],
    ev: s.ev,
    aligned: isAlignedEV(item.f,s.code,item.model.predictedOutcome,s.ev),
  }));
}
function bestMarket(item){return marketSelections(item).filter(s=>Number.isFinite(s.ev)).reduce((a,b)=>!a||b.ev>a.ev?b:a,null);}
function render(){
  const q=$('#search').value.trim().toLowerCase(),league=$('#league').value,date=$('#date-filter').value,totals=marketView()==='HIL';
  shown=items.filter(x=>(!date||x.f.date===date)&&(!league||x.f.tournament.code===league)&&(!$('#only').checked||bestMarket(x)?.ev>0)&&(!q||[x.f.home.name_ch,x.f.away.name_ch,x.f.home.name_en,x.f.away.name_en,x.f.matchCode].join(' ').toLowerCase().includes(q)));
  shown.sort($('#sort').value==='ev'?(a,b)=>(bestMarket(b)?.ev??-Infinity)-(bestMarket(a)?.ev??-Infinity):(a,b)=>Number(Date.parse(a.f.kickOffTime)<=Date.now())-Number(Date.parse(b.f.kickOffTime)<=Date.now())||Date.parse(a.f.kickOffTime)-Date.parse(b.f.kickOffTime));
  if(!shown.some(x=>x.f.matchId===selected))selected=shown[0]?.f.matchId??null;
  $('#visible').textContent=shown.length;$('#positive').textContent=items.flatMap(marketSelections).filter(x=>x.ev>0).length;
  $('#market-legend').textContent=totals?'大 ／ 走盤 ／ 細（主盤）':'主勝 ／ 和 ／ 客勝';
  $('#matches').innerHTML=shown.length?shown.map(item=>{
    const {f,model,error}=item,best=bestMarket(item),main=mainTotal(item);
    const aligned=marketSelections(item).find(s=>s.aligned);
    const button=document.createElement('button');button.className='match'+(f.matchId===selected?' active':'')+(aligned?' ev-aligned':'');button.dataset.id=f.matchId;button.setAttribute('aria-pressed',String(f.matchId===selected));
    const dateRow=document.createElement('div');dateRow.className='date-column';dateRow.textContent=f.date+' · 香港開波日期';button.append(dateRow);
    const top=document.createElement('div');top.className='match-top';top.innerHTML='<span>'+esc(f.tournament.name_ch)+' · '+esc(f.matchCode)+'</span><time>'+time(f.kickOffTime)+'</time>';button.append(top);
    const teams=document.createElement('div');teams.className='teams';teams.innerHTML='<span class="team-crest">'+esc(f.home.name_en.slice(0,2).toUpperCase())+'</span><span>'+esc(f.home.name_ch)+'</span><span class="vs">vs</span><span>'+esc(f.away.name_ch)+'</span><div class="match-ev '+(best?.ev>0?'positive':'negative')+'"><small>'+(best?esc(best.label)+' · 最高 EV':totals?'暫無可用大細盤':'暫未估算')+'</small>'+signed(best?.ev)+'</div>';button.append(teams);
    const riskBadge = totals ? '' : drawRiskBadge(model);
    if(aligned || riskBadge){
      const marker=document.createElement('div');
      marker.className='match-labels';
      marker.innerHTML=(aligned ? alignmentBadge(alignmentLabel+' · '+esc(aligned.label)+' '+signed(aligned.ev)) : '') + riskBadge;
      button.append(marker);
    }
    if(model){const line=document.createElement('div');line.className='forecast-mini';const s=model.topScores[0];line.textContent=totals?'預期總入球 '+(model.expectedGoals.home+model.expectedGoals.away).toFixed(2)+(main?' · 主盤 ['+main.line+'] 大 '+pct(main.analysis.selections[0].winProbability)+' / 細 '+pct(main.analysis.selections[1].winProbability):' · 未有馬會球數'):'賽果傾向 '+names[model.predictedOutcome]+' '+pct(model.outcomeProbability)+' · 單一比分 '+s.home+':'+s.away+' ('+pct(s.probability)+')';button.append(line);
      const bar=document.createElement('div');bar.className='bar';const values=totals?(main?[main.analysis.selections[0].winProbability,main.analysis.selections[0].probabilities.push,main.analysis.selections[1].winProbability]:[]):['H','D','A'].map(k=>model.probabilities[k]);bar.innerHTML=values.map((p,i)=>'<i class="'+['home','draw','away'][i]+'" style="width:'+p*100+'%"></i>').join('');button.append(bar);}
    const bottom=document.createElement('div');bottom.className='row-bottom';const prices=totals?(main?'['+main.line+'] 大 '+main.odds.O+' / 細 '+main.odds.U:'無可用大細賠率'):'主 '+(f.had.odds.H??'—')+' / 和 '+(f.had.odds.D??'—')+' / 客 '+(f.had.odds.A??'—');const tag=!model?error:Date.parse(f.kickOffTime)<=Date.now()?'已過開波時間 · 歷史快照':Math.min(model.homeSamples,model.awaySamples)<10?'樣本偏少':'模型估算';bottom.innerHTML='<span class="prices">'+esc(prices)+'</span><span class="tag">'+esc(tag)+'</span>';button.append(bottom);return button.outerHTML;
  }).join(''):'<div class="empty">未有符合篩選條件嘅比賽。</div>';
  $('#matches').querySelectorAll('[data-id]').forEach(b=>b.onclick=()=>{selected=b.dataset.id;render();detail();});
}
function detail(){
  const item=items.find(x=>x.f.matchId===selected);if(!item){$('#detail').innerHTML='<div class="empty">暫時沒有賽事</div>';return;}
  const {f,model,error}=item;
  const head=`<div class="detail-head"><div class="detail-kicker"><span>MATCH ANALYSIS</span><span>${esc(f.matchCode)}</span></div><h2>${esc(f.home.name_ch)}<span>vs</span>${esc(f.away.name_ch)}</h2><div class="detail-meta">${esc(f.tournament.name_ch)} · ${time(f.kickOffTime)} HKT<br>${esc(f.home.name_en)} / ${esc(f.away.name_en)}</div></div>`;
  if(!model){$('#detail').innerHTML=head+`<div class="detail-body"><div class="warning">${esc(error)}。${f.had.available?'請匯入更多同聯賽歷史賽果。':'即場、停售或不完整市場不會計算賽前 EV。'}</div></div>`;return;}
  const inv=f.had.available?model.selections.reduce((s,x)=>s+1/x.odds,0):null, recent=data.results.matches.filter(r=>r.league_code===f.tournament.code && r.date<f.date && [r.home_id,r.away_id].some(id=>[f.home.id,f.away.id].includes(id))).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,5);
  $('#detail').innerHTML=head+`<div class="detail-body">${forecastPanel(f,model)}${uefaCoverage(model)}${crossLeagueCoverage(model)}<div id="totals-host"></div><h3 class="subhead">模型賽果機率 <small>預期入球 ${model.expectedGoals.home.toFixed(2)} : ${model.expectedGoals.away.toFixed(2)}</small></h3><div class="probabilities">${model.selections.map(x=>`<div><span>${names[x.code]}</span><strong>${pct(x.p)}</strong><small>公平賠率 ${(1/x.p).toFixed(2)}</small></div>`).join('')}</div><h3 class="subhead">模型 vs 市場 <small>市場水位 ${Number.isFinite(inv)?(100*(inv-1)).toFixed(1)+'%':'未有可用主客和盤口'}</small></h3>${model.selections.map(x=>`<div class="comparison"><span>${names[x.code]}</span><div class="compare-track"><div class="compare-fill" style="width:${x.p*100}%"></div><div class="compare-market" style="width:${100/x.odds/inv}%"></div></div><span>${pct(x.p)}</span></div>`).join('')}<div class="legend"><i></i><span>模型機率</span><i></i><span>市場機率（按比例去水）</span></div><table><thead><tr><th class="first">選項</th><th>馬會賠率</th><th>EV / 每 $1</th><th>期望淨收益</th></tr></thead><tbody>${model.selections.map(x=>{
    const aligned=isAlignedEV(f,x.code,model.predictedOutcome,x.ev);
    return `<tr class="${aligned?'ev-aligned-row':''}"><td class="first">${names[x.code]}${aligned?alignmentBadge():''}</td><td>${Number.isFinite(x.odds)?x.odds.toFixed(2):'—'}</td><td class="ev-cell ${x.ev>0?'positive':'negative'}">${signed(x.ev)}</td><td class="profit ${x.ev>0?'positive':'negative'}" data-ev="${x.ev}"></td></tr>`;
  }).join('')}</tbody></table><div class="calculator"><label>假設單注金額 HK$<input id="stake" type="number" min="1" max="1000000" step="10" value="100" aria-label="假設單注金額"></label><span>每個選項獨立計算</span></div><div class="warning">${Math.min(model.homeSamples,model.awaySamples)<10?'球隊樣本偏少：':''}主隊 ${model.homeSamples} 場、客隊 ${model.awaySamples} 場；${model.uefa?'歐戰訓練':model.crossLeague?'跨聯賽訓練':'聯賽'}共 ${model.trainingMatches} 場。機率未經校準，正 EV 可能來自模型誤差。${Date.parse(f.kickOffTime)<=Date.now()?' 本場已過開波時間，此為歷史快照。':''}</div>${contextPanel(f,model)}<div class="recent"><h3 class="subhead">兩隊近期紀錄 <small>同聯賽 · 常規全場</small></h3>${recent.map(r=>`<div class="recent-row"><time>${r.date.slice(5)}</time><span>${esc(r.home)} / ${esc(r.away)}</span><b>${r.home_goals} : ${r.away_goals}</b></div>`).join('')}</div></div>`;
  const update=()=>{const v=Number($('#stake').value);$('.detail-body').querySelectorAll('.profit').forEach(td=>{const n=v*Number(td.dataset.ev);td.textContent=Number.isFinite(v)&&v>0&&v<=1000000&&Number.isFinite(n)?(n>=0?'+':'−')+'$'+Math.abs(n).toFixed(2):'—';});};$('#stake').oninput=update;update();mountTotals($('#totals-host'),f,model);
}
function forecastPanel(f,m){
  return `<section class="forecast"><div class="forecast-title"><span>賽果預測 · ${m.uefa?'歐戰 V3':m.crossLeague?'跨聯賽 V3':'V2'}</span><b>${names[m.predictedOutcome]} ${pct(m.outcomeProbability)}</b></div>${drawRiskBadge(m)}<div class="score-main"><div><small>最可能單一比分</small><strong>${m.topScores[0].home} <span>:</span> ${m.topScores[0].away}</strong></div><span class="score-chance">${pct(m.topScores[0].probability)}<small>主隊 : 客隊</small></span></div><div class="score-alternatives">${m.topScores.slice(1).map(s=>`<span><b>${s.home}:${s.away}</b> ${pct(s.probability)}</span>`).join('')}</div><p>主客和傾向為多個比分機率加總；可能與最熱門單一比分不同。</p></section>`;
}
function uefaCoverage(model) {
  if (!model.uefa) return '';
  const {season, home, away} = model.uefa;
  const team = (label, row) => `<span>${label}<b>係數 ${row.coefficient?.toFixed(3) ?? '未配對'}</b><small>本土 ${row.domesticMatches ? row.domesticMatches+' 場' : '未有覆蓋'} · 歐戰 ${row.europeanMatches} 場</small></span>`;
  return `<section class="data-coverage"><h3 class="subhead">歐戰跨聯賽模型 <small>${esc(season)} 完季係數</small></h3><div class="coverage-grid">${team('主隊',home)}${team('客隊',away)}</div><p class="coverage-note">以 UEFA 球會係數及本土入球表現作起點，再用歐聯、歐霸同歐協聯賽果估算攻守強度。</p><div class="source-links"><a href="https://www.uefa.com/nationalassociations/uefarankings/club/" target="_blank" rel="noreferrer">UEFA 官方係數 ↗</a></div></section>`;
}
function crossLeagueCoverage(model) {
  if (!model.crossLeague) return '';
  const {region, home, away} = model.crossLeague;
  const team = (label, row) => `<span>${label}<b>跨聯賽 ${row.crossMatches} 場</b><small>本土聯賽 ${row.domesticMatches ? row.domesticMatches+' 場' : '未有覆蓋'}</small></span>`;
  return `<section class="data-coverage"><h3 class="subhead">跨聯賽模型 <small>${esc(region)}</small></h3><div class="coverage-grid">${team('主隊',home)}${team('客隊',away)}</div><p class="coverage-note">用已覆蓋嘅本土聯賽入球表現做起點，再用相關球會盃賽同跨聯賽對賽修正攻守強度。</p></section>`;
}
function contextPanel(f,m){
  const c=m.contextUsed?data.enrichment?.contexts?.[f.matchId]:null;
  const lineup=(s,title)=>`<details class="team-info"><summary>${title} · ${s.lineup.status==='confirmed'?'已確認正選':'正選未公布'}</summary><div class="lineup-names"><b>${s.lineup.status==='confirmed'?'確認名單':'估計人選（非官方正選）'}</b><p>${(s.lineup.status==='confirmed'?s.lineup.players:s.estimatedXI).map(p=>esc(p.name)).join(' · ')||'資料不足'}</p><small>估計人選按球員上陣分鐘及 FPL 位置排序，並非教練陣式預測。</small></div>${s.injuries.length?s.injuries.map(p=>`<div class="injury"><b>${esc(p.name)}</b><span>${p.chance===null?'機會未提供':`FPL 上陣機會 ${pct(p.chance)}`}</span><p>${esc(p.news)}</p></div>`).join(''):'<p class="muted">此來源未列出傷停球員；不代表保證全員健康。</p>'}</details>`;
  return `<section class="data-coverage"><h3 class="subhead">模型用了甚麼資料？</h3><div class="coverage-grid"><span>對手強弱<b>已聯合擬合攻守能力</b></span><span>歷史 xG<b>${m.xgMatches?m.xgMatches+' / '+m.trainingMatches+' 場':'未取得 · 使用入球'}</b></span><span>傷停修正<b>${m.availabilityApplied?'已套用情境修正':c?'已查閱 · 無新調整':'此場未有資料覆蓋'}</b></span><span>官方正選<b>${c?.home.lineup.status==='confirmed'&&c?.away.lineup.status==='confirmed'?'已公布':'未取得／未公布'}</b></span></div><p class="coverage-note">攻擊指數（聯賽平均＝1）：主 ${m.strength.home.attack.toFixed(2)} / 客 ${m.strength.away.attack.toFixed(2)}。xG 有資料時以 50% 入球＋50% xG 擬合；缺失時回落至入球。</p>${c?`<div class="context-summary">球員資料：${time(c.observedAt)} HKT<br>球員因素對入球率修正：主 ${signed(m.availabilityFactors.home-1)} / 客 ${signed(m.availabilityFactors.away-1)}。此係未校準嘅情境假設，唔係已驗證嘅傷停效應。</div>${lineup(c.home,esc(f.home.name_ch))}${lineup(c.away,esc(f.away.name_ch))}<div class="source-links"><a href="https://fantasy.premierleague.com/" target="_blank" rel="noreferrer">Premier League FPL ↗</a> · <a href="https://www.espn.com/soccer/league/_/name/eng.1" target="_blank" rel="noreferrer">ESPN 正選 ↗</a></div>`:'<p class="coverage-note">免費球員來源目前只覆蓋已配對英超場次。未覆蓋嘅傷停／正選不會當作零影響。</p>'}</section>`;
}
['search','league','sort','only','market'].forEach(id=>$('#'+id).addEventListener(id==='search'?'input':'change',()=>{render();detail();}));
$('#advanced').onchange=prepare;
$('#export').onclick=()=>{if(marketView()==='HIL'){exportTotals(shown,data.odds.fetchedAt);return;}const rows=[['場次','主隊','客隊','選項','機率','賠率','EV','快照時間','主客和傾向','最可能單一比分','單一比分機率'],...shown.flatMap(({f,model})=>(model?.selections??[]).map(x=>[f.matchCode,f.home.name_ch,f.away.name_ch,names[x.code],x.p,x.odds,x.ev,data.odds.fetchedAt,names[model.predictedOutcome],model.topScores[0].home+":"+model.topScores[0].away,model.topScores[0].probability]))];const csv='\ufeff'+rows.map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='football-ev.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
$('#import').onclick=()=>$('#import-dialog').showModal();$('#close-dialog').onclick=()=>$('#import-dialog').close();$('#choose-files').onclick=()=>$('#files').click();
$('#files').onchange=async e=>{try{let next={...data};let count=0;for(const file of e.target.files){if(file.size>20e6)throw Error('檔案超過 20 MB');const x=JSON.parse(await file.text());if(Array.isArray(x.fixtures)&&Number.isFinite(Date.parse(x.fetchedAt))){if(x.fixtures.some(f=>!f.home?.id||!f.away?.id||!f.tournament?.code||!f.had?.odds||!Number.isFinite(Date.parse(f.kickOffTime))))throw Error('賠率資料格式不完整');next.odds=x;}else if(Array.isArray(x.matches)&&x.matches.every(r=>r.league_code&&r.home_id&&r.away_id&&Number.isInteger(r.home_goals)&&Number.isInteger(r.away_goals)&&r.home_goals>=0&&r.away_goals>=0&&/^\d{4}-\d{2}-\d{2}$/.test(r.date))){next.results=x;}else if(x.schemaVersion===1&&x.xgByMatchId&&x.contexts&&Number.isFinite(Date.parse(x.fetchedAt))){if(Object.values(x.xgByMatchId).some(r=>![r.home,r.away].every(n=>Number.isFinite(n)&&n>=0)||!Number.isFinite(Date.parse(r.observedAt))))throw Error('xG 資料無效');if(Object.values(x.contexts).some(c=>!Number.isFinite(Date.parse(c.observedAt))||!c.factors||![c.factors.home,c.factors.away].every(n=>Number.isFinite(n)&&n>=0.7&&n<=1.3)||!['home','away'].every(k=>Array.isArray(c[k]?.injuries)&&Array.isArray(c[k]?.estimatedXI)&&Array.isArray(c[k]?.lineup?.players))))throw Error('球員資料格式不完整');next.enrichment=x;}else throw Error('請選擇 hkjc-odds.json、hkjc-results.json 或 enrichment.json');count++;}data=next;prepare();$('#import-dialog').close();$('#message').hidden=false;$('#message').textContent=`已匯入 ${count} 份資料。只影響目前頁面，重新載入會回到最新儲存嘅馬會快照。`;}catch(err){$('#message').hidden=false;$('#message').textContent='匯入失敗：'+err.message;$('#import-dialog').close();}finally{e.target.value='';}};
function showMessage(message) {
  $('#message').hidden = false;
  $('#message').textContent = message;
}

const refreshButton = $('#refresh');
refreshButton.onclick = async () => {
  refreshButton.disabled = true;
  $('#import').disabled = true;
  refreshButton.textContent = '更新中…';
  showMessage('連接馬會，讀取最新資料…');
  try {
    const cached = await readRefresh().catch(() => null);
    const baseline = newerSnapshot(cached, officialData) ? {...officialData, ...cached} : officialData;
    const next = await refreshData(baseline, showMessage);
    const snapshot = {odds: next.odds, results: next.results, review: next.review};
    let saved = true;
    const latest = await saveRefresh(snapshot).catch(() => {
      saved = false;
      return snapshot;
    });
    officialData = {...officialData, ...latest};
    data = {...officialData, enrichment: data.enrichment};
    prepare();
    showMessage(`已更新馬會資料 · ${data.odds.fixtures.length} 場賽程，${data.results.matches.length.toLocaleString()} 場已確認賽果。` +
      (saved ? '' : '瀏覽器未能儲存快照，今次更新會保留到離開頁面為止。'));
  } catch (error) {
    console.error('HKJC refresh failed', error);
    showMessage('未能更新馬會資料，已保留目前快照。請稍後再試。');
  } finally {
    refreshButton.disabled = false;
    refreshButton.textContent = '更新資料 ↻';
    $('#import').disabled = false;
  }
};

try {
  const response = await fetch('./data.json');
  if (!response.ok) throw Error('資料未能載入');
  officialData = await response.json();
  const cached = await readRefresh().catch(() => null);
  if (newerSnapshot(cached, officialData)) officialData = {...officialData, ...cached};
  data = officialData;
  prepare();
  refreshButton.disabled = false;
} catch (error) {
  showMessage('載入失敗：' + error.message);
  $('#timestamp').textContent = '資料未能載入';
}
