import {totalReview} from './totals.js';
import {totalSide,settlementNames} from './totals-ui.js';
import {filterReview,summarizeReview} from './review.js';
const $=s=>document.querySelector(s),names={H:'主勝',D:'和局',A:'客勝'};
const escape=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pct=x=>Number.isFinite(x)?(100*x).toFixed(1)+'%':'—';
const totalResults={
  fullWin:{label:'命中',tone:''},halfWin:{label:'半贏',tone:''},
  push:{label:'走盤',tone:'neutral'},halfLoss:{label:'半輸',tone:'miss'},
  fullLoss:{label:'未中',tone:'miss'},
};
const types={saved:'已保存賽前預測',reconstructed:'重建回測',unavailable:'預測資料不足'};
export function setupReview(onDateChange){
  let data=null,shown=[],limit=250,mode='fixtures';
  const today=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  const yesterday=()=>new Date(Date.parse(today())-86400000).toISOString().slice(0,10);
  function switchMode(value){mode=value;$('.workspace').hidden=mode!=='fixtures';$('#review-panel').hidden=mode!=='review';$('#view-fixtures').setAttribute('aria-pressed',String(mode==='fixtures'));$('#view-review').setAttribute('aria-pressed',String(mode==='review'));render();}
  function render(){
    if(!data)return;
    shown=filterReview(data.review?.rows??[],{date:$('#date-filter').value,league:$('#review-league').value,query:$('#review-search').value,kind:$('#review-kind').value});
    const s=summarizeReview(shown);
    const referenceLine=$('#review-total-line').value;
    const counts={fullWin:0,halfWin:0,push:0,halfLoss:0,fullLoss:0};let totalAvailable=0;
    for(const row of shown){const tr=totalReview(row,referenceLine);if(tr){counts[tr.settlement.state]++;totalAvailable++;}}
    $('#review-totals-summary').textContent='參考球數 ['+referenceLine+'] · 可對照 '+totalAvailable+' 場 · '+Object.entries(counts).map(([k,n])=>settlementNames[k]+' '+n).join(' / ')+'。大細方向按模型等賠率下的期望結算判斷，沒有使用歷史賠率。';
    $('#review-count').textContent=`${s.total} 場`;
    $('#review-summary').innerHTML=`<div><span>有實際賽果</span><strong>${s.total}</strong><small>${s.skipped} 場預測資料不足</small></div><div><span>可對照預測</span><strong>${s.evaluated}</strong><small>賽前存檔 ${s.saved} / 重建 ${s.reconstructed}</small></div><div><span>主客和命中率</span><strong>${pct(s.outcomeAccuracy)}</strong><small>${s.outcomeHits} / ${s.evaluated} 場可預測比賽</small></div><div><span>單一比分命中率</span><strong>${pct(s.scoreAccuracy)}</strong><small>${s.scoreHits} / ${s.evaluated} 場可預測比賽</small></div>`;
    $('#review-body').innerHTML=shown.length?shown.slice(0,limit).map(r=>{
      const f=r.fixture,p=r.forecast,score=p?.topScores?.[0],tr=totalReview(r,referenceLine);
      const totalResult=tr ? totalResults[tr.settlement.state] : null;
      return `<tr><td>${escape(f.date)}<small>${new Date(f.kickOffTime).toLocaleTimeString('zh-HK',{timeZone:'Asia/Hong_Kong',hour:'2-digit',minute:'2-digit',hour12:false})} HKT</small></td><td>${escape(f.matchCode)}<small>${escape(f.tournament.name_ch)}</small></td><td>${escape(f.home.name_ch)}<small>vs ${escape(f.away.name_ch)}</small></td><td>${p?names[p.predictedOutcome]:'—'}<small>${p?pct(p.outcomeProbability)+" · "+names[p.predictedOutcome]+"合計":escape(r.error)}</small></td><td>${score?`<strong>${score.home}:${score.away}</strong><small>${pct(score.probability)} · 只計此比分</small>`:'—'}</td><td><strong>${r.actual.home}:${r.actual.away}</strong><small>${names[r.actual.outcome]} · 已確認全場</small></td><td>${p?`<span class="result-badge ${r.outcomeHit?'':'miss'}">主客和 ${r.outcomeHit?'命中':'未中'}</span><span class="result-badge ${r.scoreHit?'':'miss'}">比分 ${r.scoreHit?'命中':'未中'}</span>`:'不計入命中率'}</td><td><span class="review-kind">${types[r.kind]}</span><small>訓練資料日期 &lt; ${escape(r.trainingCutoff)}<br>${r.predictionAt?'存檔：'+escape(r.predictionAt):'事後重建；非賽前存檔'}<br>${p?(p.uefa?'歐戰 V3 · 歐戰 ':p.crossLeague?'跨聯賽 V3 · 跨聯賽 ':'同聯賽 ')+p.trainingMatches+' 場':''}</small></td><td>${tr?totalSide[tr.selection.side]+' ['+escape(referenceLine)+']':'—'}${totalResult?`<span class="result-badge ${totalResult.tone}">大細 ${totalResult.label}</span>`:''}<small>${tr?pct(tr.selection.winProbability)+' 盈利機率（含半贏）':''}</small></td><td>${tr?settlementNames[tr.settlement.state]:'—'}<small>總入球 ${r.actual.home+r.actual.away}</small></td></tr>`;
    }).join(''):'<tr><td colspan="10" class="empty">呢個日期／聯賽暫時未有符合條件嘅已確認賽果。</td></tr>';
    let more=$('#review-more');if(!more){more=document.createElement('button');more.id='review-more';more.className='text-button';$('#review-updated').before(more);more.onclick=()=>{limit+=250;render();};}
    more.hidden=shown.length<=limit;more.textContent=`載入更多（已顯示 ${Math.min(limit,shown.length)} / ${shown.length} 場）`;
    $('#review-updated').textContent=`賽果資料擷取：${data.review?.resultsFetchedAt??'未提供'} · 對照生成：${data.review?.generatedAt??'未提供'}。未有賽前賠率存檔嘅重建場次，不計歷史投注 EV／ROI。`;
  }
  $('#view-fixtures').onclick=()=>switchMode('fixtures');$('#view-review').onclick=()=>switchMode('review');
  $('#date-filter').onchange=()=>{limit=250;onDateChange();render();};
  $('#day-yesterday').onclick=()=>{selectDate(yesterday());switchMode('review');};
  $('#day-today').onclick=()=>{selectDate(today());switchMode('fixtures');};
  $('#day-all').onclick=()=>selectDate('');
  function selectDate(date){if(date&&!Array.from($('#date-filter').options).some(o=>o.value===date))$('#date-filter').add(new Option(date,date));$('#date-filter').value=date;limit=250;onDateChange();render();}
  ['review-search','review-league','review-kind','review-total-line'].forEach(id=>$('#'+id).addEventListener(id==='review-search'?'input':'change',()=>{limit=250;render();}));
  $('#review-export').onclick=()=>{
    const rows=[['香港日期','開波時間','場次','聯賽','主隊','客隊','主客和傾向','主客和合計機率','最可能單一比分','單一比分機率','實際比分','實際主客和','主客和命中','比分命中','紀錄類型','訓練日期上限（不含）','賽前存檔時間','對照生成時間','大細參考球數','預測大細','實際總入球','大細結算'],...shown.map(r=>[r.fixture.date,r.fixture.kickOffTime,r.fixture.matchCode,r.fixture.tournament.name_ch,r.fixture.home.name_ch,r.fixture.away.name_ch,r.forecast?names[r.forecast.predictedOutcome]:'',r.forecast?.outcomeProbability??'',r.forecast?`${r.forecast.topScores[0].home}:${r.forecast.topScores[0].away}`:'',r.forecast?.topScores[0].probability??'',`${r.actual.home}:${r.actual.away}`,names[r.actual.outcome],r.outcomeHit??'',r.scoreHit??'',types[r.kind],r.trainingCutoff,r.predictionAt??'',r.generatedAt,$('#review-total-line').value,totalSide[totalReview(r,$('#review-total-line').value)?.selection.side]??'',r.actual.home+r.actual.away,settlementNames[totalReview(r,$('#review-total-line').value)?.settlement.state]??''])];
    const text='\uFEFF'+rows.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\n');
    const url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=`prediction-results-${$('#date-filter').value||'all'}.csv`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  return {update(next){data=next;
    const dates=[...new Set([...data.odds.fixtures.map(f=>f.date),...(data.review?.rows??[]).map(r=>r.fixture.date)])].sort().reverse();
    const selected=$('#date-filter').value;$('#date-filter').innerHTML='<option value="">全部日期</option>'+dates.map(d=>`<option value="${escape(d)}">${escape(d)}</option>`).join('');if(dates.includes(selected))$('#date-filter').value=selected;
    const current=$('#review-league').value,leagues=[...new Map((data.review?.rows??[]).map(r=>[r.fixture.tournament.code,r.fixture.tournament.name_ch])).entries()].sort((a,b)=>a[1].localeCompare(b[1],'zh-HK'));
    $('#review-league').innerHTML='<option value="">所有聯賽</option>'+leagues.map(([k,v])=>`<option value="${escape(k)}">${escape(v)}</option>`).join('');if(leagues.some(([k])=>k===current))$('#review-league').value=current;
    render();}};
}
