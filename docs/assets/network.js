import {springLayout} from "./stemm-springs.js?v=20261209-settle";
import {enableMapFullscreen} from "./stemm-fullscreen.js";

(() => {
  "use strict";
  const get = id => document.getElementById(id);
  const scene = get("map-scene");
  if (!scene) return;
  const ko = document.documentElement.lang.startsWith("ko");
  const t = (en, kr) => ko ? kr : en;
  const fmt = new Intl.NumberFormat(ko ? "ko-KR" : "en-US");
  const controls = Object.fromEntries(["layer", "zoom-in", "zoom-out", "zoom", "fit", "full", "shake", "size", "edges", "labels", "clusters", "status", "search", "focus", "overview", "count", "education-list", "research-list", "common", "common-count", "broad", "fine", "fine-label", "clear", "filter-status", "peer-filter", "peer-status"].map(key => [key, get("map-" + key)]));
  const W = 1040, H = 520;
  const S = "http://www.w3.org/2000/svg";
  const colors = {r:["#80afd3","#679dc9","#9dc5e0","#5e8fb7","#bcdaea"],e:["#e49d9f","#d78589","#edb8b9","#be7177","#f2cccf"]};
  const prefix = document.body.dataset.prefix;
  const svg = (tag, attr = {}) => {
    const el = document.createElementNS(S, tag);
    Object.entries(attr).forEach(([k, v]) => el.setAttribute(k, v));
    return el;
  };
  async function data(name) {
    const revised = /^(atlas|network-map|research-stability)$/.test(name) ? "?v=20261209-checked2024" : "";
    const res = await fetch(prefix + "data/2024/" + name + ".json" + revised);
    if (!res.ok) throw new Error(name + ": " + res.status);
    return res.json();
  }
  let atlas, layouts, neighbors, stable, indices, selected = null, frame = [0, 0, W, H], drag = null, dragged = false;
  let edges, nodes, focusEdges, focusNodes, labels, clusterLabels, searchResults = [], visible = new Set(), searchIndex = [], filterPending = 0;
  let live = null, springs = null, geometry = null;
  let hatchDefs=null;
  const hatchIds=new Map();
  let focusView=false, radial=null;
  const school=i=>{const d=atlas.nodes[i];return ko?d[0]:(d[4]||d[0])};
  const department=i=>{const d=atlas.nodes[i];return ko?d[1]:(d[5]||d[1])};
  const present = i => school(i) + " · " + department(i);
  // Keep the branch of study visible on small glyphs; tooltips and lists use the full title.
  const shortDepartment=i=>ko?department(i):department(i).replace(/^(?:(?:Department|Faculty|School|Division|College) of |Major in )/i,"");
  const key = () => controls.layer.value === "e" ? "e" : "r";
  const loc = () => layouts.layers[key()];
  const sample = number => fmt.format(number);
  const community = i => key()==="r"?stable.memberships[stable.optimal][i]:
    atlas.layers.e.isolates[i]?-1:atlas.layers.e.memberships[1][i];
  const color = i => community(i)<0?"#838383":colors[key()][community(i)%colors[key()].length];
  const focusSet = attrs => svg("g", attrs);
  const point = i => {
    const n = live?.nodes[i];
    return n ? [n.x*live.unit, n.y*live.unit] : loc().xy[i];
  };
  const unitHex = Array.from({length:6}, (_,i) => [Math.cos(i*Math.PI/3),Math.sin(i*Math.PI/3)]);
  const hex = (x,y,r) => unitHex.map(([u,v])=>[x+r*u,y+r*v].map(a=>a.toFixed(2)).join(",")).join(" ");
  function view() {
    scene.setAttribute("viewBox", frame.join(" "));
    controls.zoom.textContent = Math.round(100 * W / frame[2]) + "%";
    placeRadial();
    controls["zoom-in"].disabled = frame[2] < W / 7.99;
    controls["zoom-out"].disabled = frame[2] > W - 0.01;
  }
  function moveFrame(w, h, x, y) {
    frame = [Math.max(-w * .35, Math.min(W - w * .65, x)), Math.max(-h * .35, Math.min(H - h * .65, y)), w, h];
    view();
  }
  function zoom(factor) {
    const w = Math.max(W / 8, Math.min(W, frame[2] * factor)), h = w * H / W;
    const [x, y] = frame;
    let ax = x + frame[2]/2, ay = y + frame[3]/2;
    if (selected !== null) {
      const [px, py] = point(selected);
      if (px > x && px < x + frame[2] && py > y && py < y + frame[3]) { ax = px; ay = py; }
    }
    if (w === W) { fit(); return; }
    moveFrame(w, h, ax - (ax - x)*w/frame[2], ay - (ay - y)*h/frame[3]);
  }
  function fit() { frame = [0, 0, W, H]; view(); }
  const normalize = value => String(value ?? "").toLocaleLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, "");
  function broadName(b) {
    return b === "sci" ? t("Natural sciences","자연과학") : b === "eng" ? t("Engineering","공학") : "";
  }
  const scienceGroups = [
    {id:"physical-math", label:t("Physics · Mathematics · Astronomy · Statistics","물리·수학·천문·통계"),
      fields:["물리학","수학","천문·대기과학","통계학"]},
    {id:"bio-chem", label:t("Biology · Chemistry","생물·화학"), fields:["생명과학","화학"]},
  ];
  function scienceGroup(i) {
    const [b,f]=layouts.search[i];
    if(b!=="sci")return "";
    // Higher-education register combines astronomy and atmospheric science.
    // Include the astronomy/space departments in that combined code, not weather-only ones.
    if(f==="천문·대기과학"&&!/천문|우주과학|우주학/u.test(atlas.nodes[i][1].normalize("NFKC")))return "";
    return scienceGroups.find(g=>g.fields.includes(f))?.id??"";
  }
  const filtered = () => Boolean(controls.search.value.trim() || controls.broad.value || controls.fine.value);
  function fillFine(preferred = controls.fine.value) {
    const group=controls.broad.value;
    controls["fine-label"].textContent=group==="sci"?t("Subject group","분야 묶음"):t("Fine field","소계열");
    const choices=group==="sci"?scienceGroups:
      [...new Set(layouts.search.filter(([b,f])=>f&&(!group||b===group)).map(x=>x[1]))]
        .sort((a,b)=>a.localeCompare(b,"ko")).map(id=>({id,label:id}));
    if(group==="sci") preferred=scienceGroups.find(g=>g.fields.includes(preferred))?.id??preferred;
    const any=document.createElement("option");any.value="";
    any.textContent=group==="sci"?t("Both subject groups","두 묶음 전체"):t("All fine fields","소계열 전체");
    const items=choices.map(({id,label})=>{const z=document.createElement("option");z.value=id;z.textContent=label;return z});
    controls.fine.replaceChildren(any,...items);
    controls.fine.value=choices.some(c=>c.id===preferred)?preferred:"";
  }
  function writeQuery(anchor=false) {
    const u=new URL(location.href);
    for(const [param,val] of [
      ["q",controls.search.value.trim()],["broad",controls.broad.value],["fine",controls.fine.value],
      ["layer",key()==="e"?"e":""],["dept",selected===null?"":atlas.nodes[selected][3]],["view",focusView?"focus":""],
      ["peers",controls["peer-filter"].checked?"":"all"]
    ]){if(val)u.searchParams.set(param,val);else u.searchParams.delete(param)}
    if(anchor)u.hash="network-map";history.replaceState(null,"",u);
    for(const a of document.querySelectorAll(".languages a")){
      const original=a.dataset.originalHref||(a.dataset.originalHref=a.getAttribute("href"));
      const next=new URL(original,location.href);next.search=u.search;next.hash=u.hash||"network-map";a.href=next.href;
    }
  }
  function showOptions() {
    const tokens=controls.search.value.trim().split(/\s+/).map(normalize).filter(Boolean);
    const broad=controls.broad.value,fine=controls.fine.value;
    const options=[];
    const placeholder=document.createElement("option");
    placeholder.value="";placeholder.textContent=t("Choose a department","학과 선택");
    options.push(placeholder);
    searchResults=[];
    atlas.nodes.forEach((_,i)=>{
      const f=layouts.search[i];
      const group=broad==="sci"?scienceGroup(i):f[1];
      if((!broad||f[0]===broad)&&(broad!=="sci"||group)&&(!fine||group===fine)&&tokens.every(s=>searchIndex[i].includes(s)))searchResults.push(i);
    });
    visible=new Set(searchResults);
    const shown=searchResults.slice();
    if(selected!==null&&!visible.has(selected))shown.unshift(selected);
    for(const i of shown){
      const option=document.createElement("option");option.value=String(i);
      option.textContent=present(i)+(visible.has(i)?"":t(" (outside filter)"," (필터 밖)"));options.push(option);
    }
    controls.focus.replaceChildren(...options);
    controls.focus.value=selected===null?"":String(selected);
    controls.focus.disabled=!shown.length;
    controls["filter-status"].textContent=filtered()
      ? t(`${sample(searchResults.length)} of ${sample(atlas.nodes.length)} departments match the filters.`,
          `전체 ${sample(atlas.nodes.length)}개 중 ${sample(searchResults.length)}개 학과가 조건에 맞습니다.`)
      : t("Showing all matched departments.","공통 표본 전체를 표시합니다.");
    return visible;
  }
  function refreshFilters(anchor=false) {
    showOptions();render();writeQuery(anchor);
  }
  function hatchFill(i,fill,scale=1) {
    const group=community(i);
    const broad=layouts.search[i][0];
    const cache=[broad,group,fill,scale].join(":");
    if(hatchIds.has(cache))return hatchIds.get(cache);
    const id="map-hatch-"+hatchIds.size;
    const angle=group<0?45:22.5*(group%8);
    const pitch=(group<0?3.3:2.35+.37*(Math.floor(group/8)%8))*scale;
    const p=svg("pattern",{id,patternUnits:"userSpaceOnUse",width:pitch,height:pitch,patternTransform:"rotate("+angle+")","data-field":broad,"data-community":group});
    p.append(svg("rect",{x:0,y:0,width:pitch+.04,height:pitch+.04,fill}));
    for(const offset of broad==="eng"?[.29,.65]:[.50]){
      p.append(svg("line",{x1:0,x2:pitch,y1:pitch*offset,y2:pitch*offset,stroke:"#fff","stroke-width":.62*scale,"stroke-opacity":.90}));
    }
    hatchDefs.append(p);
    const url="url(#"+id+")";hatchIds.set(cache,url);return url;
  }
  function departmentTip(i) {
    const [b,f]=layouts.search[i], group=community(i);
    const affiliation=group<0?(key()==="r"?t("Isolate in the source atlas","원 아틀라스에서 고립"):t("Isolate","고립 학과")):t("Community "+(group+1),"커뮤니티 "+(group+1));
    return [present(i),[broadName(b),f].filter(Boolean).join(" / "),affiliation].filter(Boolean).join(" · ");
  }
  function nodeAt(i, r, fill, css) {
    const [cx, cy] = point(i);
    const el = svg("polygon", {points:hex(cx,cy,r), fill:hatchFill(i,fill), "data-map-node": i, "data-radius":r, class: css});
    const tip = svg("title");
    tip.textContent = departmentTip(i);
    el.append(tip);
    return el;
  }
  function path(a, b) {
    const [p, q] = [point(a), point(b)];
    return `M${p[0]},${p[1]}L${q[0]},${q[1]}`;
  }
  function labelAt(index, text, bold) {
    const [x, y] = point(index);
    const anchor = x > W*.69 ? "end" : "start";
    const el = svg("text", {x: x + (anchor === "start" ? 8 : -8), y: y - 6, "text-anchor": anchor, class: bold ? "map-label-active" : "map-label", "data-map-node": index});
    el.textContent = text;
    return el;
  }
  function setVisualLayout() {
    springs?.stop();
    const seed=loc(), unit=.75;
    const visualNodes=seed.xy.map(([x,y],id)=>({id,x:x/unit,y:y/unit,community:community(id)}));
    const visualGroups=key()==="r"?[...new Set(visualNodes.map(n=>n.community).filter(g=>g>=0))].map(id=>{
      const members=visualNodes.filter(n=>n.community===id),n=members.length;
      const x=members.reduce((sum,m)=>sum+m.x,0)/n,y=members.reduce((sum,m)=>sum+m.y,0)/n;
      const counts=new Map();
      for(const m of members){const f=atlas.nodes[m.id][2];if(f)counts.set(f,(counts.get(f)||0)+1);}
      const top=[...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0],"ko"))[0]?.[0];
      return {id,x,y,radius:Math.max(9,Math.sqrt(n)*3),n,members,label:(key()==="r"?t("Research ","연구 "):"")+(id+1)+(top?" · "+top:"")};
    }):seed.clusters.map(({id,xy:[x,y],radius,label})=>{
      const members=visualNodes.filter(n=>n.community===id);
      return {id,x:x/unit,y:y/unit,radius:radius/unit,n:members.length,members,label};
    }).filter(g=>g.n);
    const byId=new Map(visualGroups.map(g=>[g.id,g]));
    const degrees=new Uint16Array(visualNodes.length);
    for(const [a,b] of seed.edges){degrees[a]++;degrees[b]++}
    live={unit,nodes:visualNodes,groups:byId,degrees};
    springs=springLayout({nodes:visualNodes,groups:visualGroups,edges:seed.edges},null,paintGeometry);
    springs.settle(key()==="e"?20251210:20251209);
  }
  function placeLabel(el, index) {
    const [x,y]=point(index),anchor=x>W*.69?"end":"start";
    el.setAttribute("x",x+(anchor==="start"?8:-8));
    el.setAttribute("y",y-6);el.setAttribute("text-anchor",anchor);
  }
  const bucket = w => w > .5 ? 2 : w > .2 ? 1 : 0;
  function paintGeometry() {
    if(!geometry)return;
    const paths=["","",""];
    for(const [a,b,w] of geometry.links)paths[bucket(w)]+=path(a,b);
    Array.from(edges.children).forEach((el,i)=>el.setAttribute("d",paths[i]));
    for(const el of [...nodes.children,...focusNodes.children]){
      const [x,y]=point(Number(el.getAttribute("data-map-node")));
      el.setAttribute("points",hex(x,y,Number(el.getAttribute("data-radius"))));
    }
    for(const el of focusEdges.children){
      el.setAttribute("d",path(Number(el.getAttribute("data-a")),Number(el.getAttribute("data-b"))));
    }
    for(const {id,caption} of geometry.captions){
      const g=live.groups.get(id);
      caption.setAttribute("x",g.x*live.unit);
      caption.setAttribute("y",(g.y-g.radius*.4)*live.unit);
    }
    for(const el of labels.children)placeLabel(el,Number(el.getAttribute("data-map-node")));
  }
  function render() {
    const data = loc();
    hatchDefs=svg("defs");hatchIds.clear();
    scene.dataset.layer = key();
    scene.classList.toggle("map-is-filtered",filtered());
    const use=visible;
    const activeGroups=new Set(searchResults.map(community).filter(g=>g>=0));
    clusterLabels=focusSet({class:"map-cluster-labels","aria-hidden":"true"});
    const captions=[];
    for(const {id,label,n:size} of live.groups.values()) {
      if(filtered()&&!activeGroups.has(id))continue;
      const g=live.groups.get(id);
      if(size>=17&&!filtered()){
        const caption=svg("text",{x:g.x*live.unit,y:(g.y-g.radius*.4)*live.unit,class:"map-cluster-caption","text-anchor":"middle"});
        caption.textContent=label;clusterLabels.append(caption);captions.push({id,caption});
      }
    }
    edges = focusSet({class: "map-edges", "aria-hidden": "true"});
    nodes = focusSet({class: "map-nodes", "aria-hidden": "true"});
    focusEdges = focusSet({class: "map-focus-edges", "aria-hidden": "true"});
    focusNodes = focusSet({class: "map-focus-nodes", "aria-hidden": "true"});
    labels = focusSet({class: "map-labels", "aria-hidden": "true"});
    const paths = ["", "", ""], degree = new Array(atlas.nodes.length).fill(0), links=[];
    let edgeCount=0;
    data.edges.forEach(([a,b,w]) => {
      if(!use.has(a)||!use.has(b))return;
      edgeCount++;
      links.push([a,b,w]);paths[bucket(w)] += path(a,b);
      degree[a]++;
      degree[b]++;
    });
    paths.forEach((d,i) => edges.append(svg("path", {d, class: "map-edge-" + i})));
    geometry={links,captions};
    const degreeSize=controls.size.value==="degree";
    nodes.append(...searchResults.map(i=>nodeAt(i,(degreeSize?1.8*Math.sqrt(1+live.degrees[i]*.5):2.7)*(filtered()?1.18:1),color(i),"map-node")));
    scene.replaceChildren(edges, nodes, focusEdges, focusNodes, labels, clusterLabels,hatchDefs);
    radial=null;
    if(!filtered()){
      const anchor=searchResults.find(i=>community(i)<0);
      if(anchor!==undefined){
        const [x,y]=point(anchor);
        const isolateLabel=svg("text",{x,y:y-9,class:"map-isolates-caption"});
        isolateLabel.textContent=key()==="r"?t("Isolates in the source atlas","원 아틀라스 고립 학과"):t("No mutual neighbors","상호 이웃 없음");
        clusterLabels.append(isolateLabel);
      }
    }
    controls.count.textContent = t(
      `2024 · γ ${key()==="r"?stable.gamma[stable.optimal].toFixed(2):"1.12"} · ${sample(searchResults.length)} departments · ${sample(activeGroups.size)} communities · ${sample(edgeCount)} visible links`,
      `2024년 · γ ${key()==="r"?stable.gamma[stable.optimal].toFixed(2):"1.12"} · 학과 ${sample(searchResults.length)}개 · 커뮤니티 ${sample(activeGroups.size)}개 · 표시 연결 ${sample(edgeCount)}개`
    );
    renderFocus();
  }
  const ranked = k => neighbors.layers[k].ranked[selected].filter(([, score]) => score > 0).slice(0, 10);
  const filterPeers = () => filtered() && controls["peer-filter"].checked;
  const peerRows = k => selected===null?[]:ranked(k).map(([i,s],j)=>[i,s,j+1]).filter(([i])=>!filterPeers()||visible.has(i));
  function renderLists() {
    const e = peerRows("e"), r = peerRows("r");
    controls["peer-status"].textContent = selected!==null&&filterPeers()
      ? t(`Matching original top-ten neighbors: curriculum ${e.length}/${ranked("e").length}, research ${r.length}/${ranked("r").length}.`,
        `기존 TOP 10 가운데 조건에 맞는 이웃: 교육 ${e.length}/${ranked("e").length} · 연구 ${r.length}/${ranked("r").length}.`)
      : t("Showing the full top-ten lists for the selected department.","선택 학과의 전체 TOP 10을 표시합니다.");
    const eSet = new Set(e.map(([i]) => i)), rSet = new Set(r.map(([i]) => i));
    const shared = [...eSet].filter(i => rSet.has(i));
    const row = (index, score, both, rank=null) => {
      const li = document.createElement("li");
      if(rank!==null)li.value=rank;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "map-neighbor";
      button.textContent = present(index);
      button.addEventListener("click", () => { select(index, true, true); controls.focus.focus({preventScroll:true}); });
      if (both) li.classList.add("map-shared");
      li.append(button);
      if (score !== null) {
        const tag = document.createElement("span");
        tag.className = "map-neighbor-score";
        tag.textContent = (both ? t("Shared · ", "공통 · ") : "") + score.toFixed(3);
        li.append(tag);
      }
      return li;
    };
    const empty=()=>{
      const li=document.createElement("li");li.className="map-list-empty";
      li.textContent=t("No top-ten neighbors match these filters.","조건에 맞는 TOP 10 이웃이 없습니다.");
      return li;
    };
    controls["education-list"].replaceChildren(...(e.length||!filterPeers()||selected===null?e.map(([i,s,j])=>row(i,s,rSet.has(i),j)):[empty()]));
    controls["research-list"].replaceChildren(...(r.length||!filterPeers()||selected===null?r.map(([i,s,j])=>row(i,s,eSet.has(i),j)):[empty()]));
    controls.common.replaceChildren(...shared.map(i => row(i, null, true)));
    controls["common-count"].textContent = selected === null
      ? t("Choose a department to compare its neighborhoods.", "학과를 선택하면 두 네트워크의 이웃 학과를 비교합니다.")
      : t(`${shared.length} shared department${shared.length === 1 ? "" : "s"} · curriculum ${e.length}, research ${r.length}`, `공통 학과 ${shared.length}개 · 교육 ${e.length}개, 연구 ${r.length}개`);
  }
  function placeRadial(){
    if(!radial)return;
    ["x","y","width","height"].forEach((name,i)=>radial.setAttribute(name,frame[i]));
  }
  function renderRadial(){
    if(radial){radial.remove();radial=null;}
    const shown=selected!==null&&focusView;
    scene.classList.toggle("map-radial-active",shown);
    controls.overview.toggleAttribute("hidden",!shown);
    if(!shown)return;
    const e=peerRows("e").map(([i])=>i), r=peerRows("r").map(([i])=>i);
    const shared=e.filter(i=>r.includes(i)), ec=e.filter(i=>!shared.includes(i)), rc=r.filter(i=>!shared.includes(i));
    const hub=[W/2,202], stem=svg("g",{class:"map-radial-stems"});
    const fills={education:"#e5a5b4",research:"#9fc1e7",shared:"#cbb2e5"};
    const glyphs=svg("g",{class:"map-radial-glyphs"});
    radial=svg("svg",{viewBox:`0 0 ${W} ${H}`,class:"map-radial", "aria-hidden":"true"});
    const title=(x,y,str,css)=>{const el=svg("text",{x,y,class:css,"text-anchor":"middle"});el.textContent=str;return el};
    const cut=(s,k)=>Array.from(s).length>k?Array.from(s).slice(0,k-1).join("")+"…":s;
    function neighbor(i,[x,y],type){
      const link=svg("line",{x1:hub[0],y1:hub[1],x2:x,y2:y,class:"map-radial-stem "+type});
      if(controls.edges.checked)stem.append(link);
      const badge=svg("g",{class:"map-radial-peer "+type,"data-map-node":i});
      const tip=svg("title");tip.textContent=departmentTip(i);
      badge.append(svg("polygon",{points:hex(x,y,13),fill:hatchFill(i,fills[type],1.65)}),tip);
      if(controls.labels.checked){
        badge.append(title(x,y+25,cut(shortDepartment(i),17),"map-radial-dept"));
        badge.append(title(x,y+38,cut(school(i),20),"map-radial-school"));
      }
      glyphs.append(badge);
    }
    const sides=(items,left,type)=>{
      for(const [k,i] of items.entries()){
        const rows=Math.min(5,items.length);
        const y=rows===1?190:78+(k%5)*222/(rows-1);
        const x=(k<5?180:327)+(k%2===0?-17:17);
        neighbor(i,[left?x:W-x,y],type);
      }
    };
    sides(ec,true,"education");sides(rc,false,"research");
    for(const [k,i] of shared.entries()){
      const row=Math.floor(k/5),size=Math.min(5,shared.length-row*5);
      const dx=size<=1?0:Math.min(124,540/(size-1));
      neighbor(i,[W/2+(k%5-(size-1)/2)*dx,412+row*58],"shared");
    }
    const sectionNames=[
      [239,37,t(`Curriculum · ${ec.length} only`,`교육 이웃 · ${ec.length}개`),"education"],
      [W-239,37,t(`Research · ${rc.length} only`,`연구 이웃 · ${rc.length}개`),"research"],
      [W/2,365,t(`Shared · ${shared.length}`,`공통 이웃 · ${shared.length}개`),"shared"]
    ];
    for(const [x,y,name,type] of sectionNames)glyphs.append(title(x,y,name,"map-radial-heading "+type));
    const hubNode=svg("g",{class:"map-radial-hub","data-map-node":selected});
    const hubHint=svg("title");
    hubHint.textContent=present(selected)+" · "+t("Click again to go back to the overview","한 번 더 클릭하면 전체 지도로 돌아갑니다");
    hubNode.append(svg("polygon",{points:hex(hub[0],hub[1],34),fill:hatchFill(selected,"#a8a8a8",2.4)}),hubHint);
    hubNode.append(title(hub[0],hub[1]+65,cut(shortDepartment(selected),27),"map-radial-dept"));
    hubNode.append(title(hub[0],hub[1]+83,cut(school(selected),32),"map-radial-school"));
    radial.append(svg("rect",{width:W,height:H,class:"map-radial-veil"}),stem,glyphs,hubNode);
    scene.append(radial);placeRadial();
  }
  function renderFocus() {
    if (!edges) return;
    clusterLabels?.toggleAttribute("hidden", !controls.labels.checked || !controls.clusters.checked);
    edges.toggleAttribute("hidden", !controls.edges.checked);
    focusEdges.toggleAttribute("hidden", !controls.edges.checked);
    labels.toggleAttribute("hidden", !controls.labels.checked);
    focusEdges.replaceChildren();
    focusNodes.replaceChildren();
    labels.replaceChildren();
    scene.classList.toggle("map-has-selection", selected !== null);
    if (selected === null || !visible.has(selected)) {
      const i = loc().edges.filter(([a,b])=>visible.has(a)&&visible.has(b)).sort((a,b)=>b[2]-a[2]).slice(0,8).map(([a])=>a);
      const names=new Set();
      const seeds=filtered()&&searchResults.length<=12?searchResults:i.length?i:searchResults.slice(0,8);
      [...new Set(seeds)].forEach(j=>{
        const text=filtered()&&searchResults.length<=6?present(j):shortDepartment(j);
        if(!names.has(text)){labels.append(labelAt(j,text,false));names.add(text);}
      });
    } else {
      const rs = new Set(ranked("r").map(([i]) => i));
      const es = new Set(ranked("e").map(([i]) => i));
      const painted=new Set();
      loc().edges.filter(([a,b]) => visible.has(a)&&visible.has(b)&&(a === selected || b === selected)).forEach(([a,b]) => {
        const peer = a === selected ? b : a;
        const both = rs.has(peer) && es.has(peer);painted.add(peer);
        focusEdges.append(svg("path", {d:path(a,b), "data-a":a, "data-b":b, class: both ? "map-edge-shared" : ""}));
        focusNodes.append(nodeAt(peer, 4, both ? "#b89dcc" : color(peer), "map-peer"));
        labels.append(labelAt(peer, shortDepartment(peer), false));
      });
      // A top-10 intersection can be visible without inventing a mutual edge.
      for(const peer of rs)if(es.has(peer)&&visible.has(peer)&&!painted.has(peer)){
        focusNodes.append(nodeAt(peer,4,"#b89dcc","map-peer"));
        labels.append(labelAt(peer,shortDepartment(peer),false));
      }
      focusNodes.append(nodeAt(selected, 6, color(selected), "map-chosen"));
      labels.append(labelAt(selected, present(selected), true));
    }
    renderLists();
    renderRadial();
    if(selected!==null){
      const suffix=!visible.has(selected)?t(" (outside the map filter)"," (지도 필터 밖)"):"";
      controls.status.textContent=t("Selected: ","선택 학과: ")+present(selected)+suffix;
    }
  }
  function select(index, broadcast, recenter) {
    if (!Number.isInteger(index) || !atlas.nodes[index]) return;
    selected = index;
    if(broadcast)focusView=true;
    showOptions();
    if (recenter) {
      const [x, y] = point(index);
      const [, , w, h] = frame;
      if (w < W) moveFrame(w, h, x-w/2, y-h/2);
    }
    renderFocus();
    if (broadcast) {
      const id=atlas.nodes[index][3];
      writeQuery(true);
      window.dispatchEvent(new CustomEvent("stem:department", {detail:{id,source:"network"}}));
    }
  }
  function exitFocus(refocus=false) {
    if(!focusView)return;
    focusView=false;fit();renderFocus();writeQuery();
    if(refocus)scene.focus({preventScroll:true});
  }
  function bind() {
    controls.layer.addEventListener("change", () => { setVisualLayout();fit();refreshFilters(); });
    controls["zoom-in"].addEventListener("click", () => zoom(.7));
    controls["zoom-out"].addEventListener("click", () => zoom(1/.7));
    controls.fit.addEventListener("click", () => {setVisualLayout();fit();render();});
    controls.shake.addEventListener("click", () => springs?.perturb());
    controls.overview.addEventListener("click",()=>exitFocus(true));
    document.addEventListener("keydown",e=>{
      if(e.defaultPrevented||e.isComposing||e.key!=="Escape"||!focusView)return;
      e.preventDefault();exitFocus(e.target===controls.overview);
    });
    controls.size.addEventListener("change", render);
    controls["peer-filter"].addEventListener("change",()=>{renderFocus();writeQuery();});
    enableMapFullscreen(get("map-board"),controls.full,t("Department network","학과 네트워크"),ko);
    controls.edges.addEventListener("change", renderFocus);
    controls.labels.addEventListener("change", renderFocus);
    controls.clusters?.addEventListener("change", renderFocus);
    controls.search.addEventListener("input",()=>{
      if(filterPending)cancelAnimationFrame(filterPending);
      filterPending=requestAnimationFrame(()=>{filterPending=0;refreshFilters()});
    });
    controls.broad.addEventListener("change",()=>{fillFine();refreshFilters()});
    controls.fine.addEventListener("change",()=>refreshFilters());
    controls.clear.addEventListener("click",()=>{
      controls.search.value="";controls.broad.value="";controls["peer-filter"].checked=true;fillFine("");fit();refreshFilters();controls.search.focus();
    });
    controls.focus.addEventListener("change", () => {
      if (controls.focus.value !== "") select(Number(controls.focus.value), true, true);
    });
    controls.search.addEventListener("keydown", e => {
      if (e.key !== "Enter") return;
      if (!controls.search.value.trim()) return;
      refreshFilters();
      if (searchResults.length) { e.preventDefault(); select(searchResults[0], true, true); }
    });
    scene.addEventListener("click", e => {
      if (dragged) { dragged = false; return; }
      const node = e.target.closest("[data-map-node]");
      if(!node)return;
      const clicked=Number(node.dataset.mapNode);
      if(focusView&&clicked===selected)exitFocus();
      else select(clicked,true,false);
    });
    scene.addEventListener("pointerdown", e => {
      dragged = false;
      if(e.target.closest(".map-radial"))return;
      if (e.button !== 0 || !e.isPrimary) return;
      const el=e.target.closest("[data-map-node]");
      const node=el?live.nodes[Number(el.dataset.mapNode)]:null;
      drag = {id:e.pointerId, x:e.clientX, y:e.clientY, frame:frame.slice(), node, home:node?[node.x,node.y]:null};
    });
    scene.addEventListener("pointermove", e => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!dragged && Math.hypot(dx, dy) < 5) return;
      if (!dragged) { scene.setPointerCapture(e.pointerId); dragged = true; }
      const rect = scene.getBoundingClientRect(), [x,y,w,h] = drag.frame;
      const scale = Math.max(w / rect.width, h / rect.height);
      if(drag.node)springs.hold(drag.node,drag.home[0]+dx*scale/live.unit,drag.home[1]+dy*scale/live.unit);
      else moveFrame(w, h, x-dx*scale, y-dy*scale);
    });
    ["pointerup", "pointercancel", "lostpointercapture", "pointerleave"].forEach(event => scene.addEventListener(event, () => {
      if (event !== "pointerleave" || !dragged){springs?.release();drag=null;}
    }));
    scene.addEventListener("wheel",e=>{
      if(!e.ctrlKey&&document.activeElement!==scene)return;
      e.preventDefault();zoom(Math.exp(Math.max(-240,Math.min(240,e.deltaY))*.0034));
    },{passive:false});
    scene.addEventListener("keydown",e=>{
      const [x,y,w,h]=frame;
      if(e.key==="+"||e.key==="=")zoom(.7);
      else if(e.key==="-")zoom(1/.7);
      else if(e.key==="Home"||e.key==="0")controls.fit.click();
      else if(e.key==="ArrowLeft")moveFrame(w,h,x-w/12,y);
      else if(e.key==="ArrowRight")moveFrame(w,h,x+w/12,y);
      else if(e.key==="ArrowUp")moveFrame(w,h,x,y-h/12);
      else if(e.key==="ArrowDown")moveFrame(w,h,x,y+h/12);
      else return;
      e.preventDefault();
    });
    window.addEventListener("stem:department", event => {
      if (event.detail && event.detail.source !== "network") {
        select(indices.get(event.detail.id), false, true);
        if(event.detail.source==="crossflow")writeQuery();
      }
    });
  }
  async function start() {
    try {
      [atlas, layouts, neighbors,stable] = await Promise.all([data("atlas"), data("network-map"), data("neighbors"),data("research-stability")]);
      if (!atlas.researchMembershipVersion||atlas.researchMembershipVersion!==stable.membershipVersion||
          atlas.researchMembershipVersion!==layouts.researchMembershipVersion||
          atlas.nodes.length !== layouts.ids.length || atlas.nodes.length !== neighbors.ids.length ||
          stable.ids.length!==atlas.nodes.length||stable.memberships[stable.optimal]?.length!==atlas.nodes.length||
          atlas.nodes.some((d,i) => layouts.ids[i] !== d[3] || neighbors.ids[i] !== d[3] || stable.ids[i]!==d[3]) ||
          ["r","e"].some(k => layouts.layers[k].xy.length !== atlas.nodes.length)) throw new Error("Network data order does not match");
      indices = new Map(atlas.nodes.map((d,i) => [d[3],i]));
      if(!layouts.search||layouts.search.length!==atlas.nodes.length)throw Error("Search index missing");
      const aliases=atlas.legacyDepartmentAliases??{};
      const earlierNames=new Map();
      for(const [oldId,[id,name]] of Object.entries(aliases)){
        if(!earlierNames.has(id))earlierNames.set(id,[]);
        earlierNames.get(id).push(name,oldId);
      }
      searchIndex=atlas.nodes.map((d,i)=>normalize([ ...d, ...layouts.search[i],...(earlierNames.get(d[3])??[]),broadName(layouts.search[i][0]),
        layouts.search[i][0]==="sci"?"natural sciences 자연과학":"engineering 공학"].join(" ")));
      const url=new URL(location.href);
      controls.search.value=(url.searchParams.get("q")||"").slice(0,100);
      controls.layer.value=url.searchParams.get("layer")==="e"?"e":"r";
      controls["peer-filter"].checked=url.searchParams.get("peers")!=="all";
      controls.broad.value=["eng","sci"].includes(url.searchParams.get("broad"))?url.searchParams.get("broad"):"";
      focusView=url.searchParams.get("view")==="focus";
      fillFine(url.searchParams.get("fine")||"");
      bind();
      setVisualLayout();
      fit();
      showOptions();
      render();
      const requestId=url.searchParams.get("dept");
      const requested=indices.get(aliases[requestId]?.[0]??requestId);
      const example=atlas.nodes.findIndex(d=>d[0]==="경희대학교"&&d[1]==="응용수학과");
      if(requested!==undefined)select(requested,false,false);
      else if(requestId){
        focusView=false;
        controls.status.textContent=t("The department in this link is not in the matched 2024 cohort. Choose another department.", "이 링크의 학과는 2024년 공통 표본에 없습니다. 다른 학과를 선택하세요.");
      }
      else if(example>=0)select(example,false,false);
      else controls.status.textContent=t("Select a node on the map or choose a department.", "지도에서 점을 누르거나 학과를 선택하세요.");
      writeQuery(false);
    } catch (error) {
      console.warn("Map could not load", error);
      controls.status.textContent = t("The network map could not load. The other results on this page are still available.", "네트워크 지도를 불러오지 못했습니다. 이 페이지의 다른 분석 결과는 볼 수 있습니다.");
    }
  }
  start();
})();
