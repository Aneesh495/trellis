/** Bounded exact-rank selection with a monotone/two-run fast path and comparison budget. */
export interface SelectionWork { comparisons: number; fallbackSegments: number; }

/** Select two ordered finite ranks. Inputs are finite and contain no negative zero. */
export function selectOrderPair(values: number[], lower: number, upper: number, work: SelectionWork = { comparisons: 0, fallbackSegments: 0 }): [number, number] {
  function compare(a: number,b: number) { work.comparisons++; return a < b ? -1 : a > b ? 1 : 0; }
  let firstDir=0, lastDir=0, split=0, changes=0;
  for(let i=1;i<values.length;i++){
    const direction=compare(values[i-1]!,values[i]!);
    if(direction===0)continue;
    if(firstDir===0)firstDir=direction;
    if(lastDir!==0&&direction!==lastDir){
      changes++;
      if(changes===1)split=i;
      if(changes>1)break;
    }
    lastDir=direction;
  }
  if(changes===0) return firstDir>0
    ? [values[values.length-1-lower]!,values[values.length-1-upper]!]
    : [values[lower]!,values[upper]!];
  if(changes===1){
    let a=0,b=0,lo=0,hi=0;
    const lenA=split,lenB=values.length-split;
    function readA(i: number){return values[firstDir>0?lenA-1-i:i]!;}
    function readB(i: number){return values[lastDir>0?values.length-1-i:split+i]!;}
    for(let rank=0;rank<=upper;rank++){
      let v: number;
      if(a<lenA&&(b>=lenB||compare(readA(a),readB(b))<=0))v=readA(a++);
      else v=readB(b++);
      if(rank===lower)lo=v;
      if(rank===upper)hi=v;
    }
    return [lo,hi];
  }
  const selected=new Map<number, number>();
  const stack=[{lo:0,hi:values.length-1,ranks:lower===upper?[lower]:[lower,upper]}];
  const budget=8*values.length;
  function swap(i: number,j: number){ const v=values[i]!;values[i]=values[j]!;values[j]=v; }
  while(stack.length){
    const {lo,hi,ranks}=stack.pop()!;
    if(hi-lo<32||work.comparisons>budget){
      if(hi-lo>=32)work.fallbackSegments++;
      const sorted=values.slice(lo,hi+1).sort(compare);
      for(const rank of ranks)selected.set(rank,sorted[rank-lo]!);
      continue;
    }
    let a=values[lo]!,b=values[lo+Math.floor((hi-lo)/2)]!,c=values[hi]!;
    if(compare(a,b)>0)[a,b]=[b,a];
    if(compare(b,c)>0)[b,c]=[c,b];
    if(compare(a,b)>0)[a,b]=[b,a];
    const pivot=b;
    let lt=lo,i=lo,gt=hi;
    while(i<=gt){
      const order=compare(values[i]!,pivot);
      if(order<0){swap(lt,i);lt++;i++;}
      else if(order>0){swap(i,gt);gt--;}
      else i++;
    }
    const left: number[]=[],right: number[]=[];
    for(const rank of ranks){
      if(rank<lt)left.push(rank);else if(rank>gt)right.push(rank);else selected.set(rank,pivot);
    }
    if(left.length)stack.push({lo,hi:lt-1,ranks:left});
    if(right.length)stack.push({lo:gt+1,hi,ranks:right});
  }
  return [selected.get(lower)!,selected.get(upper)!];
}
