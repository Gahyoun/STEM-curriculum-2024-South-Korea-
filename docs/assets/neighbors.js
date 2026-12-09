(() => {
  "use strict";
  const root=document.getElementById("neighbors");
  if(!root)return;
  const ko=document.documentElement.lang==="ko", t=(en,kr)=>ko?kr:en, base=document.body.dataset.prefix;
  const pick=root.querySelector("#neighbor-focus"), filter=root.querySelector("#neighbor-search");
  const mode=root.querySelector("#neighbor-mode"), result=root.querySelector("#neighbor-summary");
  const out={r:root.querySelector("#research-neighbors"),e:root.querySelector("#education-neighbors")};
  const languageLinks=[...document.querySelectorAll(".languages a")].map(a=>[a,a.getAttribute("href")]);
  function publishURL(id,changed){
    const url=new URL(location.href);url.searchParams.set("dept",id);
    if(changed)url.hash="neighbors";
    history.replaceState(null,"",url);
    for(const [a,href] of languageLinks){const alt=new URL(href,location.href);alt.searchParams.set("dept",id);alt.hash="neighbors";a.href=alt.href}
  }
  const get=async(path)=>{const r=await fetch(base+"data/"+path);if(!r.ok)throw Error(r.status);return r.json()};
  Promise.all([get("atlas.json"),get("neighbors.json")]).then(([atlas,d])=>{
    const n=atlas.nodes.length;
    if(d.ids.length!==n||!d.ids.every((id,i)=>id===atlas.nodes[i][3]))throw Error("Cohort mismatch");
    const name=i=>atlas.nodes[i][0]+" · "+atlas.nodes[i][1];
    const indices=Array.from({length:n},(_,i)=>i).sort((a,b)=>name(a).localeCompare(name(b),"ko")||a-b);
    const example=atlas.nodes.findIndex(x=>x[0]==="경희대학교"&&x[1]==="응용수학과");
    const requested=d.ids.indexOf(new URL(location.href).searchParams.get("dept"));
    let selected=requested>=0?requested:example>=0?example:indices[0];
    const normalize=s=>s.normalize("NFKC").toLocaleLowerCase().replace(/\s+/g,"").replace(/·/g,"");
    const matches=()=>{const q=normalize(filter.value);return indices.filter(i=>!q||normalize(name(i)).includes(q)||d.ids[i].includes(q))};
    function fill(){
      const m=matches(), shown=m.includes(selected)?m:[selected,...m];
      pick.replaceChildren(...shown.map(i=>new Option(name(i),String(i))));
      pick.value=String(selected);
      root.querySelector("#neighbor-count").textContent=filter.value?t(`${m.length} results`,`검색 결과 ${m.length}개`):t(`${n} departments`,`학과 ${n}개`);
    }
    function make(k, rows, shared){
      const nodes=rows.map(([i,score])=>{
        const li=document.createElement("li"),btn=document.createElement("button");
        btn.type="button";btn.className="neighbor-name";btn.textContent=name(i);
        btn.addEventListener("click",()=>{selected=i;filter.value="";fill();render(true);pick.focus({preventScroll:true})});
        const val=document.createElement("span");val.className="neighbor-score";val.textContent=score.toFixed(3);
        li.append(btn,val);
        if(shared.has(i)){const badge=document.createElement("span");badge.className="neighbor-badge";badge.textContent=t("Shared","공통");li.append(badge)}
        return li;
      });
      if(!nodes.length){const li=document.createElement("li");li.textContent=t("No positive neighbors under this rule.","이 규칙에서 유사도가 양수인 이웃이 없습니다.");nodes.push(li)}
      out[k].replaceChildren(...nodes);
    }
    function render(change=false){
      const lists={r:d.layers.r[mode.value][selected],e:d.layers.e[mode.value][selected]};
      const others=new Set(lists.e.map(q=>q[0])),shared=new Set(lists.r.map(q=>q[0]).filter(i=>others.has(i)));
      const r=lists.r.length,e=lists.e.length,s=shared.size,total=r+e-s, j=total?(100*s/total).toFixed(1):null;
      make("r",lists.r,shared);make("e",lists.e,shared);
      result.textContent=t(`${name(selected)}: ${s} shared · ${r-s} research-only · ${e-s} curriculum-only`+(j!==null?` · Jaccard overlap ${j}%`:""),
             `${name(selected)}: 공통 ${s}개 · 연구에만 ${r-s}개 · 교육에만 ${e-s}개`+(j!==null?` · 자카드 겹침 ${j}%`:""));
      if(change||requested>=0)publishURL(d.ids[selected],change);
    }
    fill();render();
    filter.disabled=false;pick.disabled=false;mode.disabled=false;
    filter.addEventListener("input",fill);
    filter.addEventListener("keydown",event=>{if(event.key!=="Enter"||!normalize(filter.value))return;
      const i=matches()[0];if(i!==undefined){event.preventDefault();selected=i;fill();render(true);pick.focus()}});
    pick.addEventListener("change",()=>{selected=Number(pick.value);render(true)});
    mode.addEventListener("change",()=>render(true));
  }).catch(()=>{result.textContent=t("Could not load the neighborhood data. Reload to retry.","이웃 자료를 불러오지 못했습니다. 페이지를 새로고침해 주세요.")});
})();
