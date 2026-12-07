import {totalsForFixture} from './totals.js';
import {alignmentBadge, isAlignedEV} from './ev-highlight.js';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pct=n=>Number.isFinite(n)?(100*n).toFixed(1)+'%':'—',signed=n=>Number.isFinite(n)?(n>=0?'+':'')+pct(n):'—';
export const totalSide={O:'大',U:'細'};
export const settlementNames={fullWin:'全贏',halfWin:'半贏',push:'走盤',halfLoss:'半輸',fullLoss:'全輸'};
export function mainTotal(item){
  const lines=(item?.model?.totals??[]).filter(l=>l.analysis&&l.available);
  return lines.find(l=>l.main)??lines[0]??null;
}
export function exportTotals(items,fetchedAt){
  const rows=[['香港日期','場次','主隊','客隊','球數','主盤','選項','盈利機率（含半贏）','全贏機率','半贏機率','走盤機率','半輸機率','全輸機率','公平賠率','馬會賠率','每元EV','賠率快照時間']];
  for(const {f,model}of items)for(const line of model?.totals??[]){if(!line.available||!line.analysis)continue;for(const s of line.analysis.selections)rows.push([f.date,f.matchCode,f.home.name_ch,f.away.name_ch,line.line,line.main,totalSide[s.side],s.winProbability,...Object.values(s.probabilities),s.fairOdds,s.odds,s.evPerDollar,fetchedAt]);}
  const csv='\uFEFF'+rows.map(r=>r.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\n'),url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='football-totals.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function mountTotals(host,fixture,model){
  const lines=totalsForFixture(fixture,model),initial=lines.findIndex(l=>l.main&&l.analysis);
  if(!lines.some(l=>l.analysis)){host.innerHTML='<section class="totals-panel"><h3>入球大細</h3><p>未有可解析嘅馬會大細盤口；不會補作賠率或 EV。</p></section>';return;}
  host.innerHTML=`<section class="totals-panel"><div class="totals-title"><h3>入球大細 <small>預期總入球 ${(model.expectedGoals.home+model.expectedGoals.away).toFixed(2)}</small></h3><label>馬會球數 <select id="totals-line" aria-label="馬會大細球數">${lines.map((l,i)=>`<option value="${i}" ${!l.analysis?'disabled':''}>[${esc(l.line)}]${l.main?' · 主盤':''}${l.available?'':' · 暫不可用'}</option>`).join('')}</select></label></div><div id="totals-analysis"></div><div class="calculator"><label>大細單注試算 HK$<input id="totals-stake" type="number" min="1" max="1000000" value="100" aria-label="大細假設單注金額"></label><span>每個選項獨立計算</span></div><p class="totals-note">盈利機率包括全贏、半贏。整數／分球盤另計退款及半注結算，EV 不等同「盈利機率 × 賠率 − 1」。僅法定時間連補時；未計派彩一毫子取整。大細機率尚未獨立校準。</p><a class="totals-source" href="https://special.hkjc.com/e-win/zh-HK/betting-info/football/hilo/" target="_blank" rel="noreferrer">馬會入球大細規則 ↗</a></section>`;
  const select=host.querySelector('#totals-line');select.value=String(initial>=0?initial:lines.findIndex(l=>l.analysis));
  function profits(){const stake=Number(host.querySelector('#totals-stake').value);host.querySelectorAll('[data-total-ev]').forEach(td=>{const value=Number(td.dataset.totalEv)*stake;td.textContent=Number.isFinite(stake)&&stake>0&&stake<=1e6?(value>=0?'+':'−')+'$'+Math.abs(value).toFixed(2):'—';});}
  function render(){const l=lines[Number(select.value)],a=l.analysis;if(!a)return;
    host.querySelector('#totals-analysis').innerHTML=`${l.available?'':`<p class="warning">${esc(l.unavailableReason)}：只展示模型機率，唔計 EV。</p>`}<p class="totals-note">模型傾向 <strong>${totalSide[a.preferredSide]} [${esc(l.line)}]</strong></p><div class="totals-prob">${a.selections.map(s=>`<div><span>${totalSide[s.side]} [${esc(l.line)}]</span><b>${pct(s.winProbability)}</b><small>盈利機率（含半贏）</small></div>`).join('')}</div><div class="totals-scroll"><table class="totals-table"><thead><tr><th>選項</th><th>公平賠率</th><th>馬會賠率</th><th>EV</th><th>期望淨收益</th></tr></thead><tbody>${a.selections.map(s=>{
      const aligned=l.available && isAlignedEV(fixture,s.side,a.preferredSide,s.evPerDollar);
      return `<tr class="${aligned?'ev-aligned-row':''}"><td>${totalSide[s.side]}${aligned?alignmentBadge():''}</td><td>${Number.isFinite(s.fairOdds)?s.fairOdds.toFixed(2):'—'}</td><td>${s.odds?.toFixed(2)??'—'}</td><td class="${s.evPerDollar>0?'positive':'negative'}">${signed(s.evPerDollar)}</td><td ${s.evPerDollar===null?'':`data-total-ev="${s.evPerDollar}"`} class="${s.evPerDollar>0?'positive':'negative'}">—</td></tr>`;
    }).join('')}</tbody></table></div><div class="settlement-grid"><span>選項</span>${Object.values(settlementNames).map(n=>`<span>${n}</span>`).join('')}${a.selections.map(s=>`<b>${totalSide[s.side]}</b>${Object.keys(settlementNames).map(k=>`<span>${pct(s.probabilities[k])}</span>`).join('')}`).join('')}</div><p class="totals-note">${a.parts.length===2?`[${esc(l.line)}]：一半本金投 [${a.parts[0]}]，另一半投 [${a.parts[1]}]。`:`球數 [${esc(l.line)}]${Number.isInteger(a.parts[0])?'，總入球相同時走盤。':'，沒有走盤。'}`}</p>`;profits();}
  select.onchange=render;host.querySelector('#totals-stake').oninput=profits;render();
}
