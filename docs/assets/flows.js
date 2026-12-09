(() => {
  "use strict";
  const root=document.getElementById("flows");
  if(!root)return;
  const ko=document.documentElement.lang==="ko", tr=(en,kr)=>ko?kr:en;
  const q=id=>document.getElementById(id), prefix=document.body.dataset.prefix;
  const search=q("flow-search"), pick=q("flow-focus"), status=q("flow-status");
  const eduColumns=["0.00","0.56","1.12","1.77"];
  const X=(j,n)=>30+788*j/(n-1), W=1110, H=626, gap=2.8, bw=14, NS="http://www.w3.org/2000/svg";
  const focus={r:{ink:"#164c83",fill:"#9ec7f1",sibling:"#c7def6"},e:{ink:"#7e3240",fill:"#f1aebb",sibling:"#f7d5da"}};
  const tones={r:["#a3c5e9","#92b9e3","#a9c8ed","#b6d1ef","#9ebfe7","#c2d9f3"],
                e:["#ecc2cb","#e9aebb","#f2c5ce","#e9b1bd","#f1d0d7","#e6a6b4"]};
  const langLinks=[...document.querySelectorAll(".languages a")].map(a=>[a,a.getAttribute("href")]);
  const normalize=x=>x.normalize("NFKC").toLowerCase().replace(/[\s·]/g,"");
  const plural=n=>ko?`${n}개`:`${n} ${n===1?"department":"departments"}`;
  const pct=x=>`${(x*100).toFixed(1)}%`;
  const glyph=(type,props={},str)=>{
    const e=document.createElementNS(NS,type);
    for(const [k,v] of Object.entries(props))e.setAttribute(k,v);
    if(str!==undefined)e.textContent=str;
    return e;
  };
  const el=(tag,str,className)=>{
    const e=document.createElement(tag);
    if(str!==undefined)e.textContent=str;
    if(className)e.className=className;
    return e;
  };
  const withTitle=(x,str)=>{x.append(glyph("title",{},str));return x};
  function groups(atlas,k,stable){
    const layer=atlas.layers[k],n=atlas.nodes.length;
    const values=k==="r"?stable.memberships:[Array(n).fill(-2),...layer.memberships.map(v=>v.map((c,i)=>layer.isolates[i]?-1:c))];
    const columns=k==="r"?stable.gamma.map(x=>x.toFixed(2)):eduColumns;
    const maps=values.map(v=>{
      const m=new Map();
      v.forEach((code,i)=>{
        if(!m.has(code))m.set(code,{code,ix:[],counts:new Map(),x:0,y:0,h:0});
        const g=m.get(code);g.ix.push(i);
        const fine=atlas.nodes[i][2];
        if(fine&&!/^N\.C\.E\.?$/i.test(fine))g.counts.set(fine,(g.counts.get(fine)||0)+1);
      });
      for(const g of m.values()){
        g.n=g.ix.length;
        const modes=[...g.counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],"ko"));
        const first=modes[0];g.top=first?first[0]:"";g.topN=first?first[1]:0;
        g.label=g.code===-2?tr("All matched departments","공통 학과 전체"):g.code===-1?tr("Isolates","고립 학과"):tr(`Group ${g.code+1}`,`군집 ${g.code+1}`);
      }
      return m;
    });
    const edges=values.slice(0,-1).map((v,j)=>{
      const m=new Map();
      v.forEach((a,i)=>{
        const b=values[j+1][i],id=a+":"+b;
        if(m.has(id))m.get(id).n++;
        else m.set(id,{a,b,n:1});
      });
      return m;
    });
    const lists=maps.map(m=>[...m.values()].sort((a,b)=>(a.code===-1)-(b.code===-1)||b.n-a.n||a.code-b.code));
    // Two barycentric passes reduce crossings without changing memberships or counts.
    for(let it=0;it<2;it++){
      for(let j=1;j<lists.length;j++){
        const rank=new Map(lists[j-1].map((g,i)=>[g.code,i]));
        const average=new Map();
        for(const z of edges[j-1].values())average.set(z.b,(average.get(z.b)||0)+z.n*rank.get(z.a));
        lists[j].sort((a,b)=>(a.code===-1)-(b.code===-1)||average.get(a.code)/a.n-average.get(b.code)/b.n||a.code-b.code);
      }
      for(let j=lists.length-2;j>0;j--){
        const rank=new Map(lists[j+1].map((g,i)=>[g.code,i]));
        const average=new Map();
        for(const z of edges[j].values())average.set(z.a,(average.get(z.a)||0)+z.n*rank.get(z.b));
        lists[j].sort((a,b)=>(a.code===-1)-(b.code===-1)||average.get(a.code)/a.n-average.get(b.code)/b.n||a.code-b.code);
      }
    }
    return {values,maps,edges,lists,columns};
  }
  // The same unit width/height per department is used in both layers and at every resolution.
  function layout(flow,unit){
    for(const [j,list] of flow.lists.entries()){
      let y=43;
      for(const g of list){g.x=X(j,flow.lists.length);g.y=y;g.h=unit*g.n;y+=g.h+gap}
    }
    for(const [j,links] of flow.edges.entries()){
      const left=flow.maps[j],right=flow.maps[j+1];
      const sl=new Map(),sr=new Map();
      for(const e of links.values()){
        if(!sl.has(e.a))sl.set(e.a,[]);
        if(!sr.has(e.b))sr.set(e.b,[]);
        sl.get(e.a).push(e);sr.get(e.b).push(e);
      }
      for(const [id,ls] of sl){let y=left.get(id).y;for(const e of ls.sort((a,b)=>right.get(a.b).y-right.get(b.b).y)){e.y0=y;y+=e.n*unit}}
      for(const [id,ls] of sr){let y=right.get(id).y;for(const e of ls.sort((a,b)=>left.get(a.a).y-left.get(b.a).y)){e.y1=y;y+=e.n*unit}}
      for(const e of links.values())e.h=e.n*unit;
    }
  }
  function path(left,right,e){
    const x0=left.x+bw,x1=right.x, xa=x0+(x1-x0)*.47, xb=x1-(x1-x0)*.47, a=e.y0,b=e.y1;
    return `M ${x0} ${a} C ${xa} ${a} ${xb} ${b} ${x1} ${b} L ${x1} ${b+e.h} C ${xb} ${b+e.h} ${xa} ${a+e.h} ${x0} ${a+e.h} Z`;
  }
  function fmtGroup(g){
    if(g.top&&g.code>=0)return `${g.label} · ${g.top} (${g.topN}/${g.n})`;
    return `${g.label} · ${plural(g.n)}`;
  }
  function draw(svg,k,flow,selected,name){
    const columns=flow.columns;
    svg.replaceChildren();
    svg.setAttribute("viewBox",`0 0 ${W} ${H}`);
    const chain=flow.values.map(v=>v[selected]), links=[], chosen=[];
    const cs=(g)=>g.code<0?"#aeaeae":tones[k][g.code%tones[k].length];
    for(const [j,m] of flow.edges.entries())for(const e of m.values()){
      const a=flow.maps[j].get(e.a),b=flow.maps[j+1].get(e.b);
      const hot=e.a===chain[j]&&e.b===chain[j+1];
      const part=!hot&&j>0&&e.a===chain[j];
      const title=`${a.label} → ${b.label} · ${plural(e.n)} · ${pct(e.n/a.n)} ${tr("of source group","(출발 군집 중)")}`;
      const p=withTitle(glyph("path",{d:path(a,b,e),fill:hot?"#555":part?"#888":"#aaa",
        opacity:hot?".86":part?".48":".25",stroke:hot?"#262626":"none","stroke-width":hot?Math.max(.65,e.h<1?1.2:.65):0,
        "vector-effect":"non-scaling-stroke"}),title);
      (hot?chosen:links).push(p);
    }
    svg.append(...links,...chosen);
    for(const [j,m] of flow.maps.entries()){
      svg.append(glyph("text",{x:X(j,flow.lists.length),y:26,class:"flow-axis"},
        j===0&&k==="e"?tr("γ = 0 · cohort anchor","γ = 0 · 전체 표본"):`γ = ${columns[j]}`));
      for(const g of m.values()){
        const h=g.code===chain[j];
        const title=`${fmtGroup(g)}${h?' · '+name:""}`;
        svg.append(withTitle(glyph("rect",{x:g.x,y:g.y,height:Math.max(g.h,.6),width:bw,rx:1.4,
          fill:h?focus[k].fill:cs(g),stroke:h?"#262626":"#fff","stroke-width":h?2:.35,"vector-effect":"non-scaling-stroke"}),title));
        if(g.h>=13||h){
          const titleText=h?(g.code>=0&&g.top?`${g.label} · ${g.top}`:g.label):g.top||g.label;
          const short=titleText.length<=24?titleText:titleText.slice(0,23)+"…";
          svg.append(withTitle(glyph("text",{x:g.x+bw+6,y:g.y+Math.max(g.h/2,5),
             "dominant-baseline":"middle",class:h?"flow-node is-focus":"flow-node"},
             `${h?"● ":""}${short} · ${g.n}`),title));
        }
      }
    }
  }
  function summary(flow,i,k){
    const columns=flow.columns;
    const chain=flow.values.map(v=>v[i]);
    const stages=el("ul",undefined,"flow-stage-list");
    for(let j=1;j<chain.length;j++){
      const g=flow.maps[j].get(chain[j]), c=el("li",undefined,"flow-stage");
      c.append(el("strong",`γ = ${columns[j]} · ${g.label}`),el("span",plural(g.n)));
      if(g.top)c.append(el("small",`${tr("Leading official field","가장 많은 공시 소계열")}: ${g.top} (${g.topN}/${g.n})`));
      stages.append(c);
    }
    const trList=el("ul",undefined,"flow-step-list");
    for(let j=1;j<chain.length-1;j++){
      const a=flow.maps[j].get(chain[j]), b=flow.maps[j+1].get(chain[j+1]), seg=flow.edges[j];
      const c=seg.get(a.code+":"+b.code).n;
      const branches=[...seg.values()].filter(e=>e.a===a.code).sort((x,y)=>y.n-x.n||x.b-y.b);
      const section=el("li",undefined,"flow-step");
      section.append(el("strong",`γ ${columns[j]} → ${columns[j+1]}`),
         el("p",tr(`${a.label} → ${b.label}: ${c}/${a.n} (${pct(c/a.n)}) follow the selected path.`,
                     `${a.label} → ${b.label}: 출발 군집 ${a.n}개 중 ${c}개(${pct(c/a.n)})가 선택 학과와 같은 갈래로 갔습니다.`)));
      // The destination can also draw nodes from other source groups.
      if(c<b.n&&b.code!==-1)section.append(el("p",tr(`${b.n-c} of the ${b.n} departments in the destination arrive from other groups.`,
                                               `도착 군집 ${b.n}개 중 ${b.n-c}개는 다른 군집에서 들어왔습니다.`),"flow-note"));
      const detail=el("details"), toggle=el("summary",tr(`Show all ${branches.length} destinations`,`전체 도착 갈래 ${branches.length}개 보기`)), list=el("ul");
      for(const e of branches){
        const dest=flow.maps[j+1].get(e.b);
        list.append(el("li",`${e.b===b.code?"● ":""}${dest.label}${dest.top?" · "+dest.top:""}: ${e.n}/${a.n} (${pct(e.n/a.n)})`));
      }
      detail.append(toggle,list);section.append(detail);trList.append(section);
    }
    q("flow-details-"+k).replaceChildren(stages,trList);
  }
  const data=name=>fetch(prefix+"data/2024/"+name+"?v=20261209-checked2024").then(r=>{if(!r.ok)throw Error(r.status);return r.json();});
  Promise.all([data("atlas.json"),data("research-stability.json")]).then(([atlas,stable])=>{
    const n=atlas.nodes.length;
    if(!atlas.researchMembershipVersion||atlas.researchMembershipVersion!==stable.membershipVersion||stable.ids.length!==n||stable.ids.some((id,i)=>id!==atlas.nodes[i][3])||stable.memberships.length!==stable.gamma.length||
      stable.memberships.some(a=>a.length!==n))throw Error("Research memberships do not match");
    const flows={r:groups(atlas,"r",stable),e:groups(atlas,"e",stable)};
    const largest=Math.max(...Object.values(flows).flatMap(f=>f.lists.map(l=>l.length)));
    const unit=(H-69-gap*(largest-1))/n;
    Object.values(flows).forEach(f=>layout(f,unit));
    const label=i=>{
      const d=atlas.nodes[i];
      return [ko?d[0]:(d[4]||d[0]),ko?d[1]:(d[5]||d[1])].join(" · ");
    };
    const example=atlas.nodes.findIndex(x=>x[0]==="경희대학교"&&x[1]==="응용수학과");
    const url=new URL(location.href);
    const incoming=url.searchParams.get("dept");
    const aliases=atlas.legacyDepartmentAliases??{};
    const qsKey=aliases[incoming]?.[0]??incoming;
    const req=atlas.nodes.findIndex(x=>x[3]===qsKey);
    const earlierNames=new Map();
    for(const [oldId,[id,name]] of Object.entries(aliases)){
      if(!earlierNames.has(id))earlierNames.set(id,[]);
      earlierNames.get(id).push(name,oldId);
    }
    let selected=req>=0?req:example>=0?example:0;
    const indices=Array.from({length:n},(_,i)=>i).sort((a,b)=>label(a).localeCompare(label(b),ko?"ko":"en")||a-b);
    const matches=()=>{const s=normalize(search.value);return indices.filter(i=>{
      const id=atlas.nodes[i][3], school=atlas.nodes[i][0];
      return !s||normalize(label(i)).includes(s)||normalize(atlas.nodes[i].slice(0,2).join(" ")).includes(s)||
        normalize(atlas.nodes[i].slice(4,6).join(" ")).includes(s)||id.includes(s)||
        (earlierNames.get(id)??[]).some(name=>normalize(school+" · "+name).includes(s));
    })};
    function populate(){
      const m=matches(), options=m.includes(selected)?m:[selected,...m];
      pick.replaceChildren(...options.map(i=>new Option(label(i),String(i))));pick.value=String(selected);
      q("flow-count").textContent=search.value?tr(`${m.length} matches`,`검색 결과 ${m.length}개`):plural(n);
    }
    function reflect(update){
      const id=atlas.nodes[selected][3], u=new URL(location.href);
      if(update){u.searchParams.set("dept",id);u.hash="flows";history.replaceState(null,"",u)}
      for(const [a,href] of langLinks){const alt=new URL(href,location.href);alt.search=u.search;alt.searchParams.set("dept",id);alt.hash=u.hash||"flows";a.href=alt.href}
    }
    function paint(update=false){
      status.textContent=tr(`Following ${label(selected)} in both networks.`,`선택 학과: ${label(selected)}. 두 망에서 같은 학과를 따라갑니다.`);
      for(const k of ["r","e"]){draw(q("alluvial-"+k),k,flows[k],selected,label(selected));summary(flows[k],selected,k)}
      reflect(update);
      if(update)window.dispatchEvent(new CustomEvent("stem:department",{detail:{id:atlas.nodes[selected][3],source:"flows"}}));
    }
    populate();paint();pick.disabled=false;search.disabled=false;
    if(incoming&&req<0)status.textContent=tr("That link’s department is not in the matched 2024 cohort. Showing an example; choose another department.","링크의 학과가 2024년 공통 표본에 없어 예시를 표시합니다. 다른 학과를 선택할 수 있습니다.");
    window.addEventListener("stem:department",ev=>{
      if(ev.detail?.source==="flows")return;
      const next=atlas.nodes.findIndex(x=>x[3]===ev.detail?.id);
      if(next<0||next===selected)return;
      selected=next;search.value="";populate();paint(false);
    });
    search.addEventListener("input",populate);
    search.addEventListener("keydown",ev=>{
      if(ev.key!=="Enter"||!normalize(search.value))return;
      const first=matches()[0];if(first===undefined)return;
      ev.preventDefault();selected=first;populate();paint(true);pick.focus();
    });
    pick.addEventListener("change",()=>{selected=Number(pick.value);paint(true)});
  }).catch(()=>{status.textContent=tr("The flow data could not load. Reload to retry.","군집 흐름 자료를 불러오지 못했습니다. 페이지를 새로고침해 주세요.")});
})();
