(() => {
  "use strict";
  const find = id => document.getElementById(id);
  const root = find("crossflow"), gamma = find("cross-gamma"), scene = find("cross-svg");
  const gammaE=find("cross-gamma-e");
  const status = find("cross-status"), detail = find("cross-detail");
  const popup=find("cross-members"), popupTitle=find("cross-members-title");
  const popupBody=find("cross-members-list"), popupClose=find("cross-members-close"), popupEmpty=find("cross-members-empty");
  if (!root || !gamma || !scene || !status || !detail || !popup) return;
  const ko = document.documentElement.lang.startsWith("ko");
  const t = (en,kr) => ko ? kr : en;
  const fmt = new Intl.NumberFormat(ko ? "ko-KR" : "en-US");
  const count = n => t(`${fmt.format(n)} ${n === 1 ? "department" : "departments"}`,`${fmt.format(n)}개 학과`);
  const ns = "http://www.w3.org/2000/svg";
  const dim = {w:860,h:564,top:43,usable:492,bar:15,left:125,right:720};
  const educationGamma=[0,0.56,1.12,1.77];
  const iKey = (a,b) => a + "/" + b;
  let atlas, stable, selected = null, pending = new URL(location.href).searchParams.get("dept"), index, graph, picked, pickedGroup, highlight, returnFocus;
  const svg = (tag, attrs={}, text="") => {
    const el = document.createElementNS(ns,tag);
    for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
    if (text) el.textContent = text;
    return el;
  };
  const label = (side, id) => id === -1 ? t("Isolates", "고립 학과")
    : t(`${side === "r" ? "R" : "E"}${id+1}`,`${side === "r" ? "연구" : "교육"} ${id+1}`);
  const nameParts=i=>{
    const d=atlas.nodes[i];
    return [ko?d[0]:(d[4]||d[0]),ko?d[1]:(d[5]||d[1])];
  };
  const pct = (part,total) => (100*part/total).toFixed(1) + "%";
  const explain = (edge) => {
    const {r,e,n} = edge;
    return t(`${r.label} → ${e.label}: ${count(n)} (${pct(n,r.n)} of the research group; ${pct(n,e.n)} of the curriculum group).`,
      `${r.label} → ${e.label}: ${count(n)} (연구 쪽 집단의 ${pct(n,r.n)}, 교육 쪽 집단의 ${pct(n,e.n)}).`);
  };
  function makeGraph(gR,gE) {
    const groups = {r:new Map(),e:new Map()}, edges = new Map(), member = [];
    for (let i=0; i<atlas.nodes.length; i++) {
      const r=stable.memberships[gR][i];
      const e=gE===0?-2:atlas.layers.e.isolates[i]?-1:atlas.layers.e.memberships[gE-1][i];
      const id = iKey(r,e);
      member.push(id);
      for (const [side, id] of [["r",r],["e",e]]) {
        const map = groups[side];
        if (!map.has(id)) map.set(id, {id,side,n:0,members:[],label:id===-2?t("All departments (cohort anchor)","전체 학과 (기준점)"):label(side,id)});
        map.get(id).n++;
        map.get(id).members.push(i);
      }
      if (!edges.has(id)) edges.set(id,{id,r:groups.r.get(r),e:groups.e.get(e),n:0,members:[]});
      edges.get(id).n++;
      edges.get(id).members.push(i);
    }
    const order = (a,b) => Number(a.id===-1)-Number(b.id===-1) || b.n-a.n || a.id-b.id;
    const r = [...groups.r.values()].sort(order), e = [...groups.e.values()].sort(order);
    const links = [...edges.values()];
    function barycentric(side,other) {
      const weighted = new Map(), ranks=new Map(other.map((g,i)=>[g,i]));
      const otherSide = side === "r" ? "e" : "r";
      for (const edge of links) weighted.set(edge[side], (weighted.get(edge[side])||0) + edge.n*ranks.get(edge[otherSide]));
      return (a,b) => Number(a.id===-1)-Number(b.id===-1) || weighted.get(a)/a.n-weighted.get(b)/b.n || order(a,b);
    }
    e.sort(barycentric("e",r));
    r.sort(barycentric("r",e));
    e.sort(barycentric("e",r));
    const max = Math.max(r.length,e.length);
    const gap = Math.min(4,120/Math.max(1,max-1));
    const unit = (dim.usable - gap*(max-1))/member.length;
    for(const pane of [r,e]) {
      let y = dim.top + (max - pane.length)*gap/2;
      pane.forEach((g,j) => {g.y=y; g.rank=j; g.h=g.n*unit; y+=g.h+gap;});
    }
    const pos = new Map();
    for(const [side,other,groups] of [["r","e",r],["e","r",e]]) {
      for(const group of groups) {
        let y = group.y;
        links.filter(l => l[side]===group).sort((a,b)=>a[other].rank-b[other].rank).forEach(l => {
          if (!pos.has(l.id)) pos.set(l.id,{});
          pos.get(l.id)[side]=y;
          y+=l.n*unit;
        });
      }
    }
    return {r,e,links:links.sort((a,b)=>a.r.rank-b.r.rank||a.e.rank-b.e.rank),pos,member,unit};
  }
  function path(a,b,h) {
    const x = dim.left+dim.bar, X=dim.right, m=(x+X)/2;
    return `M ${x} ${a} C ${m} ${a} ${m} ${b} ${X} ${b} L ${X} ${b+h} C ${m} ${b+h} ${m} ${a+h} ${x} ${a+h} Z`;
  }
  function closePopup(restore=false) {
    popupBody.hidden=true;popupClose.hidden=true;popupEmpty.hidden=false;
    popupTitle.textContent=t("School and department list","학교·학과 명단");
    popupBody.replaceChildren();
    if(restore)returnFocus?.focus({preventScroll:true});
    returnFocus=null;
  }
  function openPopup(item,heading,trigger) {
    returnFocus=trigger;
    popupTitle.textContent=heading+" · "+count(item.n);
    const sorted=[...item.members].sort((a,b)=>{
      const left=nameParts(a),right=nameParts(b);
      for(const k of [0,1]){
        const diff=left[k].localeCompare(right[k],ko?"ko":"en");
        if(diff)return diff;
      }
      return a-b;
    });
    popupBody.replaceChildren(...sorted.map(i=>{
      const li=document.createElement("li"), button=document.createElement("button");
      button.type="button";button.textContent=nameParts(i).join(" · ");
      button.setAttribute("aria-pressed",String(i===selected));
      button.addEventListener("click",()=>{
        window.dispatchEvent(new CustomEvent("stem:department",{detail:{id:atlas.nodes[i][3],source:"crossflow"}}));
        for(const el of popupBody.querySelectorAll("button"))el.setAttribute("aria-pressed",String(el===button));
      });
      li.append(button);return li;
    }));
    popupBody.hidden=false;popupClose.hidden=false;popupEmpty.hidden=true;
    popupBody.scrollTop=0;
    popupTitle.focus({preventScroll:window.matchMedia?.("(min-width: 861px)").matches??true});
  }
  function pickEdge(edge,node){
    pickedGroup=null;active(edge,true);openPopup(edge,edge.r.label+" → "+edge.e.label,node);
  }
  function pickGroup(group,node){
    picked=null;pickedGroup=group;active();
    openPopup(group,group.label,node);
  }
  function active(edge, announce = false) {
    const exists = edge && graph.links.includes(edge);
    if (announce) picked = exists ? edge.id : null;
    const current = picked || (!pickedGroup&&selected !== null ? graph.member[selected] : null);
    const link = graph.links.find(d => d.id===current);
    graph.links.forEach(l => {
      l.element.classList.toggle("cross-active", l === link);
      l.element.classList.toggle("cross-incident", !!pickedGroup&&l[pickedGroup.side]===pickedGroup);
      l.element.setAttribute("aria-pressed", l === link && !!picked ? "true" : "false");
      l.element.setAttribute("tabindex", l === (link || graph.links[0]) ? "0" : "-1");
    });
    highlight.setAttribute("d", link ? link.element.getAttribute("d") : "");
    for (const side of ["r","e"]) graph[side].forEach(g => {
      const highlighted=g===pickedGroup||!!link&&link[side]===g;
      g.block.classList.toggle("cross-block-active",highlighted);
      g.block.setAttribute("aria-pressed",String(g===pickedGroup));
      if (g.caption) g.caption.classList.toggle("cross-caption-active",highlighted);
    });
    if(pickedGroup)detail.textContent=pickedGroup.label+" · "+count(pickedGroup.n);
    else if (link && (picked || selected !== null)) {
      const name = selected !== null && !picked ? nameParts(selected).join(" · ") + ": " : "";
      detail.textContent = name + explain(link);
    } else {
      detail.textContent = t("Select a block or band to see its departments.", "군집 블록이나 연결 띠를 선택하면 학교와 학과 명단을 볼 수 있습니다.");
    }
  }
  function render() {
    const ix=(el,list)=>Math.max(0,Math.min(list.length-1,Number(el.value)||0));
    const gR=ix(gamma,stable.gamma),gE=ix(gammaE,educationGamma);
    graph = makeGraph(gR,gE);
    picked = null;pickedGroup=null;closePopup();
    scene.setAttribute("viewBox", `0 0 ${dim.w} ${dim.h}`);
    const title = svg("title",{},t("Research and curriculum communities on the same department sample","동일 학과 표본에서 연구 군집과 교육 군집"));
    const ribbons = svg("g",{"class":"cross-ribbons"});
    const bars = svg("g",{"class":"cross-bars"});
    highlight = svg("path",{d:"",class:"cross-highlight","aria-hidden":"true"});
    for (const l of graph.links) {
      const pos=graph.pos.get(l.id);
      const isolate = l.r.id===-1 || l.e.id===-1;
      const p = svg("path",{d:path(pos.r,pos.e,l.n*graph.unit),"class":`cross-band${isolate?" cross-isolate":""}`,role:"button","aria-label":explain(l)});
      p.append(svg("title",{},explain(l)));
      l.element = p;
      p.addEventListener("click", () => pickEdge(l,p));
      p.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); pickEdge(l,p); return; }
        const ix = graph.links.indexOf(l), total = graph.links.length;
        const next = event.key === "Home" ? 0 : event.key === "End" ? total-1
          : ["ArrowRight","ArrowDown"].includes(event.key) ? (ix+1)%total
          : ["ArrowLeft","ArrowUp"].includes(event.key) ? (ix+total-1)%total : null;
        if (next !== null) {
          event.preventDefault();
          pickedGroup=null;active(graph.links[next],true);
          graph.links[next].element.focus();
        }
      });
      ribbons.append(p);
    }
    for (const [side,x,anchor,headline] of [["r",dim.left,"end",t("Research","연구")],["e",dim.right,"start",t("Curriculum","교육")]]) {
      const tx = side==="r" ? x-10 : x+dim.bar+10;
      bars.append(svg("text",{x:tx,y:24,"text-anchor":anchor,class:"cross-heading"},headline));
      const total = graph[side].length;
      const separate = graph[side].some(g=>g.id===-1);
      const heading = svg("title",{},t(`${total-Number(separate)} communities`,`군집 ${total-Number(separate)}개`));
      bars.lastChild.append(heading);
      for (const node of graph[side]) {
        const classes = node.id<0 ? "cross-bar cross-isolate" : "cross-bar cross-"+side;
        node.block = svg("rect",{x,y:node.y,height:node.h,width:dim.bar,rx:0.8,class:classes,role:"button",tabindex:0,"aria-label":node.label+" · "+count(node.n)});
        node.block.append(svg("title",{},node.label + " · " + count(node.n)));
        node.block.addEventListener("click",()=>pickGroup(node,node.block));
        node.block.addEventListener("keydown",event=>{
          if(event.key==="Enter"||event.key===" "){event.preventDefault();pickGroup(node,node.block);}
        });
        bars.append(node.block);
        if (node.h >= 12 || node.id === -1) {
          node.caption = svg("text",{x:tx,y:node.y+node.h/2+4,"text-anchor":anchor,class:"cross-caption"},node.label+" · "+fmt.format(node.n));
          node.caption.addEventListener("click",()=>pickGroup(node,node.block));
          bars.append(node.caption);
        }
      }
    }
    scene.replaceChildren(title,ribbons,highlight,bars);
    const rs=stable.gamma[gR].toFixed(2),es=educationGamma[gE].toFixed(2);
    const desc=t(`Research γ = ${rs} · Curriculum γ = ${es}`,`연구 γ = ${rs} · 교육 γ = ${es}`);
    const groups=k=>graph[k].filter(g=>g.id!==-1).length;
    if(gE===0){
      status.textContent=desc+" · "+t(`${groups("r")} research groups · curriculum cohort anchor · ${count(atlas.nodes.length)}`,
        `연구 ${groups("r")}개 군집 · 교육 전체 표본 기준점 · ${count(atlas.nodes.length)}`);
      active();return;
    }
    status.textContent = desc+" · "+t(`${groups("r")} research / ${groups("e")} curriculum groups · ${count(atlas.nodes.length)} · ${fmt.format(graph.links.length)} nonempty overlaps`,
      `연구 ${groups("r")}개 / 교육 ${groups("e")}개 군집 · ${count(atlas.nodes.length)} · ${fmt.format(graph.links.length)}개 군집 간 연결`);
    active();
  }
  window.addEventListener("stem:department",event=>{
    if (!event.detail?.id) return;
    pending = event.detail.id;
    if (!atlas || !index.has(pending)) return;
    selected = index.get(pending);
    picked = null;pickedGroup=null;
    if(event.detail.source!=="crossflow")closePopup();
    active();
  });
  (async () => {
    try {
      const get=async name=>{const res=await fetch(document.body.dataset.prefix+"data/2024/"+name+"?v=20261209-checked2024");if(!res.ok)throw Error("HTTP "+res.status);return res.json();};
      [atlas,stable]=await Promise.all([get("atlas.json"),get("research-stability.json")]);
      const n=atlas.nodes.length;
      if(!n||!atlas.researchMembershipVersion||atlas.researchMembershipVersion!==stable.membershipVersion||stable.ids.length!==n||stable.ids.some((id,i)=>id!==atlas.nodes[i][3])||
        stable.memberships.length!==stable.gamma.length||stable.memberships.some(a=>a.length!==n)||
        atlas.layers.e.memberships.length!==educationGamma.length-1||atlas.layers.e.memberships.some(a=>a.length!==n))throw Error("Invalid cross-layer cohort");
      index = new Map(atlas.nodes.map((row,i)=>[row[3],i]));
      selected = index.get(atlas.legacyDepartmentAliases?.[pending]?.[0]??pending) ?? null;
      gamma.addEventListener("change",render);
      gammaE.addEventListener("change",render);
      popupClose.addEventListener("click",()=>closePopup(true));
      root.addEventListener("keydown",event=>{
        if(event.key==="Escape"&&!popupBody.hidden){event.preventDefault();closePopup(true);}
      });
      render();
    } catch (error) {
      console.warn("Cross-layer chart could not load",error);
      status.textContent = t("The cross-layer chart could not load. The other results on this page are still available.", "연구–교육 흐름도를 불러오지 못했습니다. 이 페이지의 다른 분석 결과는 볼 수 있습니다.");
    }
  })();
})();
