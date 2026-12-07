// Goal totals, normal time only. Decimal odds include returned stake.
export function parseGoalLine(value){
  if(!['number','string'].includes(typeof value))throw Error('Invalid goal line');
  const text=String(value).trim().replace(/^\[|\]$/g,'');
  if(!/^\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?$/.test(text))throw Error('Invalid goal line');
  const parts=text.split('/').map(Number);
  if(parts.some(n=>!Number.isFinite(n)||n<0||n>100))throw Error('Invalid goal line');
  if(parts.length===2){if(parts.some(n=>!Number.isInteger(n*2))||Math.abs(parts[1]-parts[0]-0.5)>1e-9)throw Error('Split line must contain adjacent half goals');return parts;}
  const n=parts[0];if(!Number.isInteger(n*4))throw Error('Goal line must use quarter increments');
  return Number.isInteger(n*2)?[n]:[Math.floor(n*2)/2,Math.ceil(n*2)/2];
}

export function settleTotal(goals,line,side,odds=2){
  if(!Number.isInteger(goals)||goals<0||!['O','U'].includes(side)||!Number.isFinite(odds)||odds<=1)throw Error('Invalid totals settlement input');
  const parts=parseGoalLine(line),legs=parts.map(n=>Math.sign(goals-n)*(side==='O'?1:-1));
  const won=legs.filter(n=>n===1).length/parts.length,lost=legs.filter(n=>n===-1).length/parts.length;
  const score=won-lost,state=score===1?'fullWin':score===0.5?'halfWin':score===0?'push':score===-0.5?'halfLoss':'fullLoss';
  return {state,winStake:won,lossStake:lost,refundStake:1-won-lost,netReturn:won*(odds-1)-lost};
}

export function totalMarket(expectedGoals,line,odds={}){
  const lambda=typeof expectedGoals==='number'?expectedGoals:expectedGoals.home+expectedGoals.away;
  if(!Number.isFinite(lambda)||lambda<0||lambda>100)throw Error('Invalid expected goal total');
  const parts=parseGoalLine(line),canonical=parts.join('/');
  const pmf=[Math.exp(-lambda)],max=Math.max(100,Math.ceil(lambda+15*Math.sqrt(lambda+1)),Math.ceil(parts.at(-1))+50);
  for(let k=1;k<=max;k++)pmf.push(pmf[k-1]*lambda/k);
  const mass=pmf.reduce((s,p)=>s+p,0);
  const selections=['O','U'].map(side=>{
    const probabilities={fullWin:0,halfWin:0,push:0,halfLoss:0,fullLoss:0};
    for(let k=0;k<pmf.length;k++)probabilities[settleTotal(k,canonical,side).state]+=pmf[k]/mass;
    const winStake=probabilities.fullWin+0.5*probabilities.halfWin,lossStake=probabilities.fullLoss+0.5*probabilities.halfLoss;
    const price=odds[side];if(price!==undefined&&price!==null&&(!Number.isFinite(price)||price<=1))throw Error('Invalid decimal totals odds');
    return {side,probabilities,winProbability:probabilities.fullWin+probabilities.halfWin,lossProbability:probabilities.fullLoss+probabilities.halfLoss,
      winStake,lossStake,fairOdds:winStake>0?1+lossStake/winStake:null,odds:price??null,evPerDollar:Number.isFinite(price)?winStake*(price-1)-lossStake:null};
  });
  const preferred=selections.reduce((a,b)=>(a.winStake-a.lossStake)>=(b.winStake-b.lossStake)?a:b);
  return {line:canonical,parts,expectedTotal:lambda,selections,preferredSide:preferred.side};
}

export function totalsForFixture(fixture,model){
  return (fixture.hilo??[]).map(line=>{try{return {...line,analysis:totalMarket(model.expectedGoals,line.line,line.available?line.odds:{})};}catch{return {...line,analysis:null,available:false,unavailableReason:'Unsupported or invalid totals line'};}});
}

export function totalReview(row,line){
  if(!row.forecast?.expectedGoals)return null;
  const analysis=totalMarket(row.forecast.expectedGoals,line),selection=analysis.selections.find(s=>s.side===analysis.preferredSide);
  const actualGoals=row.actual.home+row.actual.away;
  return {analysis,selection,actualGoals,settlement:settleTotal(actualGoals,line,selection.side)};
}
