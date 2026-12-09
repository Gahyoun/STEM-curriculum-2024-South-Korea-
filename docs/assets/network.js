(() => {
  "use strict";
  const get = id => document.getElementById(id);
  const scene = get("map-scene");
  if (!scene) return;
  const ko = document.documentElement.lang.startsWith("ko");
  const t = (en, kr) => ko ? kr : en;
  const fmt = new Intl.NumberFormat(ko ? "ko-KR" : "en-US");
  const controls = Object.fromEntries(["layer", "zoom-in", "zoom-out", "fit", "edges", "labels", "clusters", "status", "search", "focus", "count", "education-list", "research-list", "common", "common-count", "broad", "fine", "clear", "filter-status"].map(key => [key, get("map-" + key)]));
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
    const res = await fetch(prefix + "data/" + name + ".json");
    if (!res.ok) throw new Error(name + ": " + res.status);
    return res.json();
  }
  let atlas, layouts, neighbors, indices, selected = null, frame = [0, 0, W, H], drag = null, dragged = false;
  let edges, nodes, focusEdges, focusNodes, labels, clusterLayer, searchResults = [], visible = new Set(), searchIndex = [], filterPending = 0;
  const present = index => atlas.nodes[index][0] + " · " + atlas.nodes[index][1];
  const key = () => controls.layer.value === "e" ? "e" : "r";
  const loc = () => layouts.layers[key()];
  const sample = number => fmt.format(number);
  const color = i => atlas.layers[key()].isolates[i] ? "#788390" : colors[key()][atlas.layers[key()].memberships[1][i] % colors[key()].length];
  const focusSet = attrs => svg("g", attrs);
  function view() {
    scene.setAttribute("viewBox", frame.join(" "));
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
      const [px, py] = loc().xy[selected];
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
  const filtered = () => Boolean(controls.search.value.trim() || controls.broad.value || controls.fine.value);
  function fillFine(preferred = controls.fine.value) {
    const group=controls.broad.value;
    const choices=[...new Set(layouts.search.filter(([b,f])=>f&&(!group||b===group)).map(x=>x[1]))].sort((a,b)=>a.localeCompare(b,"ko"));
    const any=document.createElement("option");any.value="";any.textContent=t("All fine fields","소계열 전체");
    const items=choices.map(c=>{const z=document.createElement("option");z.value=c;z.textContent=c;return z});
    controls.fine.replaceChildren(any,...items);
    controls.fine.value=choices.includes(preferred)?preferred:"";
  }
  function writeQuery(anchor=false) {
    const u=new URL(location.href);
    for(const [param,val] of [
      ["q",controls.search.value.trim()],["broad",controls.broad.value],["fine",controls.fine.value],
      ["layer",key()==="e"?"e":""],["dept",selected===null?"":atlas.nodes[selected][3]]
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
      if((!broad||f[0]===broad)&&(!fine||f[1]===fine)&&tokens.every(s=>searchIndex[i].includes(s)))searchResults.push(i);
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
  function nodeAt(i, r, fill, css) {
    const [cx, cy] = loc().xy[i];
    const el = svg("circle", {cx, cy, r, fill, "data-map-node": i, class: css});
    const tip = svg("title");
    tip.textContent = present(i);
    el.append(tip);
    return el;
  }
  function path(a, b) {
    const [p, q] = [loc().xy[a], loc().xy[b]];
    return `M${p[0]},${p[1]}L${q[0]},${q[1]}`;
  }
  function labelAt(index, text, bold) {
    const [x, y] = loc().xy[index];
    const anchor = x > W*.69 ? "end" : "start";
    const el = svg("text", {x: x + (anchor === "start" ? 8 : -8), y: y - 6, "text-anchor": anchor, class: bold ? "map-label-active" : "map-label", "data-map-node": index});
    el.textContent = text;
    return el;
  }
  function render() {
    const data = loc();
    scene.dataset.layer = key();
    const use=visible;
    const activeGroups=new Set(searchResults.filter(i=>!atlas.layers[key()].isolates[i]).map(i=>atlas.layers[key()].memberships[1][i]));
    clusterLayer = focusSet({class:"map-clusters", "aria-hidden":"true"});
    (data.clusters || []).forEach(({id,label, xy:[cx,cy], radius, size}) => {
      if(filtered()&&!activeGroups.has(id))return;
      const halo = svg("circle", {cx, cy, r: radius, class:"map-cluster"});
      const caption = svg("title");
      caption.textContent = label + " · " + sample(size);
      halo.append(caption);
      clusterLayer.append(halo);
    });
    edges = focusSet({class: "map-edges", "aria-hidden": "true"});
    nodes = focusSet({class: "map-nodes", "aria-hidden": "true"});
    focusEdges = focusSet({class: "map-focus-edges", "aria-hidden": "true"});
    focusNodes = focusSet({class: "map-focus-nodes", "aria-hidden": "true"});
    labels = focusSet({class: "map-labels", "aria-hidden": "true"});
    const paths = ["", "", ""], degree = new Array(atlas.nodes.length).fill(0);
    let edgeCount=0;
    data.edges.forEach(([a,b,w]) => {
      if(!use.has(a)||!use.has(b))return;
      edgeCount++;
      paths[w > .5 ? 2 : w > .2 ? 1 : 0] += path(a,b);
      degree[a]++;
      degree[b]++;
    });
    paths.forEach((d,i) => edges.append(svg("path", {d, class: "map-edge-" + i})));
    const circles = searchResults.map(i => nodeAt(i, degree[i] ? 2.1 + Math.min(degree[i], 10) * .21 : 1.65, color(i), "map-node"));
    nodes.append(...circles);
    scene.replaceChildren(clusterLayer, edges, nodes, focusEdges, focusNodes, labels);
    controls.count.textContent = t(
      `${sample(searchResults.length)} departments · ${sample(edgeCount)} visible mutual top-10 links · ${sample(searchResults.filter(i=>!degree[i]).length)} with no visible link`,
      `${sample(searchResults.length)}개 학과 · 표시된 상호 10이웃 연결 ${sample(edgeCount)}개 · 표시 연결 없음 ${sample(searchResults.filter(i=>!degree[i]).length)}개`
    );
    renderFocus();
  }
  const ranked = k => neighbors.layers[k].ranked[selected].filter(([, score]) => score > 0).slice(0, 10);
  function renderLists() {
    const e = selected === null ? [] : ranked("e"), r = selected === null ? [] : ranked("r");
    const eSet = new Set(e.map(([i]) => i)), rSet = new Set(r.map(([i]) => i));
    const shared = [...eSet].filter(i => rSet.has(i));
    const row = (index, score, both) => {
      const li = document.createElement("li");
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
    controls["education-list"].replaceChildren(...e.map(([i,s]) => row(i, s, rSet.has(i))));
    controls["research-list"].replaceChildren(...r.map(([i,s]) => row(i, s, eSet.has(i))));
    controls.common.replaceChildren(...shared.map(i => row(i, null, true)));
    controls["common-count"].textContent = selected === null
      ? t("Choose a department to compare its neighborhoods.", "학과를 선택하면 두 네트워크의 이웃 학과를 비교합니다.")
      : t(`${shared.length} shared department${shared.length === 1 ? "" : "s"} · curriculum ${e.length}, research ${r.length}`, `공통 학과 ${shared.length}개 · 교육 ${e.length}개, 연구 ${r.length}개`);
  }
  function renderFocus() {
    if (!edges) return;
    clusterLayer.toggleAttribute("hidden", !controls.clusters?.checked);
    edges.toggleAttribute("hidden", !controls.edges.checked);
    focusEdges.toggleAttribute("hidden", !controls.edges.checked);
    labels.toggleAttribute("hidden", !controls.labels.checked);
    focusEdges.replaceChildren();
    focusNodes.replaceChildren();
    labels.replaceChildren();
    scene.classList.toggle("map-has-selection", selected !== null);
    if (selected === null || !visible.has(selected)) {
      const i = loc().edges.filter(([a,b])=>visible.has(a)&&visible.has(b)).sort((a,b)=>b[2]-a[2]).slice(0,8).map(([a])=>a);
      [...new Set(i)].forEach(j => labels.append(labelAt(j, atlas.nodes[j][1], false)));
    } else {
      const rs = new Set(ranked("r").map(([i]) => i));
      const es = new Set(ranked("e").map(([i]) => i));
      const painted=new Set();
      loc().edges.filter(([a,b]) => visible.has(a)&&visible.has(b)&&(a === selected || b === selected)).forEach(([a,b]) => {
        const peer = a === selected ? b : a;
        const both = rs.has(peer) && es.has(peer);painted.add(peer);
        focusEdges.append(svg("path", {d:path(a,b), class: both ? "map-edge-shared" : ""}));
        focusNodes.append(nodeAt(peer, 4, both ? "#b89dcc" : color(peer), "map-peer"));
        labels.append(labelAt(peer, atlas.nodes[peer][1], false));
      });
      // A top-10 intersection can be visible without inventing a mutual edge.
      for(const peer of rs)if(es.has(peer)&&visible.has(peer)&&!painted.has(peer)){
        focusNodes.append(nodeAt(peer,4,"#b89dcc","map-peer"));
        labels.append(labelAt(peer,atlas.nodes[peer][1],false));
      }
      focusNodes.append(nodeAt(selected, 6, color(selected), "map-chosen"));
      labels.append(labelAt(selected, present(selected), true));
    }
    renderLists();
    if(selected!==null){
      const suffix=!visible.has(selected)?t(" (outside the map filter; lists use full data)"," (지도 필터 밖 · 이웃 목록은 전체 자료 기준)"):"";
      controls.status.textContent=t("Selected: ","선택 학과: ")+present(selected)+suffix;
    }
  }
  function select(index, broadcast, recenter) {
    if (!Number.isInteger(index) || !atlas.nodes[index]) return;
    selected = index;
    showOptions();
    if (recenter) {
      const [x, y] = loc().xy[index];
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
  function bind() {
    controls.layer.addEventListener("change", () => { fit(); refreshFilters(); });
    controls["zoom-in"].addEventListener("click", () => zoom(.7));
    controls["zoom-out"].addEventListener("click", () => zoom(1/.7));
    controls.fit.addEventListener("click", fit);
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
      controls.search.value="";controls.broad.value="";fillFine("");fit();refreshFilters();controls.search.focus();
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
      if (node) select(Number(node.dataset.mapNode), true, false);
    });
    scene.addEventListener("pointerdown", e => {
      dragged = false;
      if (e.button !== 0 || frame[2] === W) return;
      drag = {id:e.pointerId, x:e.clientX, y:e.clientY, frame:frame.slice()};
    });
    scene.addEventListener("pointermove", e => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!dragged && Math.hypot(dx, dy) < 5) return;
      if (!dragged) { scene.setPointerCapture(e.pointerId); dragged = true; }
      const rect = scene.getBoundingClientRect(), [x,y,w,h] = drag.frame;
      const scale = Math.max(w / rect.width, h / rect.height);
      moveFrame(w, h, x-dx*scale, y-dy*scale);
    });
    ["pointerup", "pointercancel", "lostpointercapture", "pointerleave"].forEach(event => scene.addEventListener(event, () => { if (event !== "pointerleave" || !dragged) drag = null; }));
    window.addEventListener("stem:department", event => {
      if (event.detail && event.detail.source !== "network") select(indices.get(event.detail.id), false, true);
    });
  }
  async function start() {
    try {
      [atlas, layouts, neighbors] = await Promise.all([data("atlas"), data("network-map"), data("neighbors")]);
      if (atlas.nodes.length !== layouts.ids.length || atlas.nodes.length !== neighbors.ids.length ||
          atlas.nodes.some((d,i) => layouts.ids[i] !== d[3] || neighbors.ids[i] !== d[3]) ||
          ["r","e"].some(k => layouts.layers[k].xy.length !== atlas.nodes.length)) throw new Error("Network data order does not match");
      indices = new Map(atlas.nodes.map((d,i) => [d[3],i]));
      if(!layouts.search||layouts.search.length!==atlas.nodes.length)throw Error("Search index missing");
      searchIndex=atlas.nodes.map((d,i)=>normalize([ ...d, ...layouts.search[i],broadName(layouts.search[i][0]),
        layouts.search[i][0]==="sci"?"natural sciences 자연과학":"engineering 공학"].join(" ")));
      const url=new URL(location.href);
      controls.search.value=(url.searchParams.get("q")||"").slice(0,100);
      controls.layer.value=url.searchParams.get("layer")==="e"?"e":"r";
      controls.broad.value=["eng","sci"].includes(url.searchParams.get("broad"))?url.searchParams.get("broad"):"";
      fillFine(url.searchParams.get("fine")||"");
      bind();
      fit();
      showOptions();
      render();
      const requested=indices.get(url.searchParams.get("dept"));
      const example=atlas.nodes.findIndex(d=>d[0]==="경희대학교"&&d[1]==="응용수학과");
      if(requested!==undefined)select(requested,false,false);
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
