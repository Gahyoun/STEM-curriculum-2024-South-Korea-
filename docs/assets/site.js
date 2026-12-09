"use strict";
const find = id => document.getElementById(id);
const ko = document.documentElement.lang === "ko";
const tr = (en, kr) => ko ? kr : en;
const prefix = document.body.dataset.prefix;
const load = find("load");
const status = find("status");
const explorer = find("interactive");
const canvases = {r: find("matrix-r"), e: find("matrix-e")};
const deptA = find("dept-a");
const deptB = find("dept-b");
const matrixMode = find("matrix-mode");
const matrixLegend = find("matrix-legend");
let order, data, stable, matrices, adjacency, n;
function departmentPairName(i){
  const d=data.nodes[i];
  return [ko?d[0]:(d[4]||d[0]),ko?d[1]:(d[5]||d[1])].join(" / ");
}
const palette = new Uint8ClampedArray(3*256);
for (let i=0; i<256; i++) {
  const d = Math.sqrt(i/255);
  const f = d < 0.48 ? d/0.48 : (d-0.48)/0.52;
  const colors = d < 0.48 ? [[255,255,255],[181,181,181]] : [[181,181,181],[20,20,20]];
  for(let c=0;c<3;c++) palette[i*3+c] = Math.round(colors[0][c]*(1-f)+colors[1][c]*f);
}
function reorder() {
  const key = find("order").value;
  const gamma = Number(find("resolution").value);
  order = Array.from({length:n}, (_,i)=>i);
  if (key !== "id") {
    const layer=data.layers[key];
    const groups=key==="r"?stable.memberships[gamma]:layer.memberships[gamma];
    order.sort((a,b) => Number(layer.isolates[a])-Number(layer.isolates[b]) || groups[a]-groups[b] || a-b);
  } else {
    order.sort((a,b) => data.nodes[a][3].localeCompare(data.nodes[b][3]));
  }
  draw();
}
function updateResolutionOptions() {
  const key=find("order").value, menu=find("resolution");
  const choices=key==="r"?stable.gamma:[0.56,1.12,1.77];
  menu.replaceChildren(...choices.map((g,i)=>new Option("γ "+g.toFixed(2),String(i))));
  menu.disabled=key==="id";
  menu.value=key==="r"?String(stable.optimal):"0";
  reorder();
}
function draw() {
  const selected = deptA.value && deptB.value ? [order.indexOf(Number(deptA.value)),order.indexOf(Number(deptB.value))] : null;
  const binary=matrixMode.value==="binary";
  matrixLegend.classList.toggle("legend-binary",binary);
  matrixLegend.setAttribute("aria-label",binary?t0():t1());
  for (const [key, canvas] of Object.entries(canvases)) {
    const ctx = canvas.getContext("2d");
    const image = ctx.createImageData(n,n);
    const matrix = matrices[key];
    for(let y=0; y<n; y++) {
      const source = order[y]*n;
      for(let x=0; x<n; x++) {
        const index=4*(y*n+x);
        const p=(binary?(adjacency[key][source+order[x]]?255:0):(matrix[source+order[x]]>>8))*3;
        image.data[index]=palette[p];
        image.data[index+1]=palette[p+1];
        image.data[index+2]=palette[p+2];
        image.data[index+3]=255;
      }
    }
    ctx.putImageData(image,0,0);
    if (selected) {
      const [row,col] = selected;
      ctx.fillStyle="#737373";ctx.fillRect(0,row,n,1);ctx.fillRect(col,0,1,n);
      ctx.strokeStyle="#fff";ctx.lineWidth=4;ctx.strokeRect(col-4,row-4,9,9);
      ctx.strokeStyle="#171717";ctx.lineWidth=2;ctx.strokeRect(col-4,row-4,9,9);
    }
  }
}
const t0=()=>tr("0: no mutual top-10 link; 1: link","0: 상호 10이웃 연결 없음, 1: 연결 있음");
const t1=()=>tr("Similarity from 0 (white) to 1 (black)","유사도 0(흰색)부터 1(검정)까지");
function updatePair() {
  if (!deptA.value || !deptB.value) {
    find("pair-result").textContent=tr("Choose two departments to view their similarities.","두 학과를 선택하면 두 유사도를 확인할 수 있습니다.");
  } else {
    const a=Number(deptA.value), b=Number(deptB.value);
    const r=(matrices.r[a*n+b]/65535).toFixed(3), e=(matrices.e[a*n+b]/65535).toFixed(3);
    find("pair-result").textContent=departmentPairName(a)+" ↔ "+departmentPairName(b)+" · "+tr("Research","연구망")+" "+r+" · "+tr("Curriculum","교육과정망")+" "+e;
  }
  draw();
}
async function fetchData(file) {
  const revised = /^(atlas|network-map|research-stability)\.json$/.test(file) ? "?v=20261209-checked2024" : "";
  const response = await fetch(prefix+"data/2024/"+file+revised);
  if (!response.ok) throw new Error(response.status);
  return response;
}
async function readMatrix(key) {
  const response = await fetchData(key+".bin.gz");
  const raw = await response.arrayBuffer();
  // Some hosts transparently decompress; detect gzip by its magic bytes.
  const compressed = new Uint8Array(raw,0,2);
  const bytes = compressed[0] === 0x1f && compressed[1] === 0x8b ?
    await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer() : raw;
  const view = new DataView(bytes);
  const values = new Uint16Array(view.byteLength/2);
  for(let i=0; i<values.length; i++) values[i]=view.getUint16(i*2,true);
  return values;
}
async function ready() {
  load.disabled = true;
  status.textContent = tr("Loading the matrices…","행렬을 불러오는 중…");
  try {
    const [atlas,r,e,edges,source]=await Promise.all([fetchData("atlas.json").then(r=>r.json()),readMatrix("r"),readMatrix("e"),fetchData("network-map.json").then(r=>r.json()),fetchData("research-stability.json").then(r=>r.json())]);
    data=atlas;
    stable=source;
    n=atlas.nodes.length;
    matrices={r,e};
    if (r.length !== n*n || e.length !== n*n) throw new Error("Matrix length mismatch");
    if(!atlas.researchMembershipVersion||atlas.researchMembershipVersion!==source.membershipVersion||
      atlas.researchMembershipVersion!==edges.researchMembershipVersion||edges.ids.length!==n||stable.ids.length!==n||edges.ids.some((id,i)=>id!==atlas.nodes[i][3]||stable.ids[i]!==id))throw new Error("Adjacency order mismatch");
    adjacency=Object.fromEntries(["r","e"].map(k=>{
      const a=new Uint8Array(n*n);
      for(const [i,j] of edges.layers[k].edges){a[i*n+j]=1;a[j*n+i]=1;}
      return [k,a];
    }));
    for(const canvas of Object.values(canvases)) {canvas.width=n; canvas.height=n;}
    const indices=data.nodes.map((_,i)=>i).sort((a,b) => {
      return departmentPairName(a).localeCompare(departmentPairName(b),ko?"ko":"en") || a-b;
    });
    for(const select of [deptA,deptB]) {
      const fragment=document.createDocumentFragment();
      for(const i of indices) {
        fragment.append(new Option(departmentPairName(i),String(i)));
      }
      select.append(fragment);
      select.addEventListener("change",updatePair);
    }
    find("order").addEventListener("change",updateResolutionOptions);
    matrixMode.addEventListener("change",draw);
    find("resolution").addEventListener("change",reorder);
    for(const canvas of Object.values(canvases)) canvas.addEventListener("click",evt=>{
      const rect=canvas.getBoundingClientRect();
      const x=Math.max(0,Math.min(n-1,Math.floor((evt.clientX-rect.left)*n/rect.width)));
      const y=Math.max(0,Math.min(n-1,Math.floor((evt.clientY-rect.top)*n/rect.height)));
      deptA.value=String(order[y]); deptB.value=String(order[x]); updatePair();
    });
    explorer.hidden = false;
    load.hidden = true;
    status.textContent = tr(`Both matrices show the same ${n} departments in 2024.`,`두 행렬 모두 동일한 2024년 학과 ${n}개를 표시합니다.`);
    updateResolutionOptions();
  } catch(err) {
    console.warn("Could not initialize the atlas",err);
    status.textContent=tr("The matrices could not be loaded. The tables and CSV files remain available.","행렬을 불러오지 못했습니다. 표와 CSV 자료는 계속 볼 수 있습니다.");
    load.disabled=false;
  }
}
load.hidden=false;
load.addEventListener("click",ready);
