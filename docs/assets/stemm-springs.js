// Adapted from the owner's STEMM Topic Atlas:
// https://github.com/Gahyoun/korea-stemm-topic-atlas/tree/cfd22e9c4553cc873311c39b2d46f39069ed2c3a/docs/citation-waves/stemm-springs.js
// View coordinates only. The exported edges, weights and partitions stay fixed.
export const departmentKey = n => JSON.stringify([n.schoolCode,n.lineage??n.dept]);

export function springLayout(graph, previous, redraw) {
  const {nodes,edges,groups} = graph;
  const previousPositions = new Map((previous?.nodes ?? []).map(n=>[departmentKey(n),n]));
  const groupById = new Map(groups.map(g=>[g.id,g]));
  for (const g of groups) {g.anchorX=g.x;g.anchorY=g.y;g.seedRadius=g.radius;}
  for (const n of nodes) {
    n.homeX=n.x;n.homeY=n.y;n.vx=0;n.vy=0;
    const prior=previousPositions.get(departmentKey(n));
    if (prior) {n.x=prior.x;n.y=prior.y;}
  }
  // Start each year's cluster near its continuing members. A weak restoring force
  // keeps disconnected components on the canvas without inventing links.
  for (const g of groups) {
    const old=g.members.map(n=>previousPositions.get(departmentKey(n))).filter(Boolean);
    if (old.length) {
      const ox=old.reduce((v,n)=>v+n.x,0)/old.length, oy=old.reduce((v,n)=>v+n.y,0)/old.length;
      g.anchorX=.68*ox+.32*g.anchorX;g.anchorY=.68*oy+.32*g.anchorY;
      for (const n of g.members) if (!previousPositions.has(departmentKey(n))) {
        n.x+=g.anchorX-g.x;n.y+=g.anchorY-g.y;
      }
    }
  }
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
  let remaining=0, animation=0, held=null, stopped=false;
  const cellSize=24, neighbours=[[-1,-1],[-1,0],[-1,1],[0,-1],[0,0],[0,1],[1,-1],[1,0],[1,1]];
  function tick() {
    const heat=Math.min(1,remaining/38);
    for (const n of nodes) {
      const g=groupById.get(n.community);
      const restoringForce=(g ? 0.0035 : 0.015)*heat;
      n.vx+=((g?.anchorX??n.homeX)-n.x)*restoringForce;
      n.vy+=((g?.anchorY??n.homeY)-n.y)*restoringForce;
    }
    for (const [i,j,w] of edges) {
      const a=nodes[i],b=nodes[j],dx=b.x-a.x,dy=b.y-a.y,d=Math.max(.01,Math.hypot(dx,dy));
      const rest=13+20*(1-w);
      const f=Math.max(-2.6,Math.min(2.6,(d-rest)*(.012+.026*w)*heat))/d;
      a.vx+=dx*f;a.vy+=dy*f;b.vx-=dx*f;b.vy-=dy*f;
    }
    const grid=new Map();
    for (const n of nodes) {
      const x=Math.floor(n.x/cellSize),y=Math.floor(n.y/cellSize);
      for (const [ix,iy] of neighbours) {
        const bucket=grid.get((x+ix)+','+(y+iy));
        if (!bucket) continue;
        for (const o of bucket) {
          let dx=n.x-o.x,dy=n.y-o.y,d=Math.hypot(dx,dy);
          if(d>=cellSize)continue;
          if(d<.01){dx=.01*(n.id%2?1:-1);dy=.01;d=Math.hypot(dx,dy);}
          const f=(cellSize-d)*.19*heat/d;
          n.vx+=dx*f;n.vy+=dy*f;o.vx-=dx*f;o.vy-=dy*f;
        }
      }
      const key=x+','+y;
      if (!grid.has(key)) grid.set(key,[]);
      grid.get(key).push(n);
    }
    for (const n of nodes) {
      if(n===held){n.vx=n.vy=0;continue;}
      n.vx=Math.max(-10,Math.min(10,n.vx*.68));n.vy=Math.max(-10,Math.min(10,n.vy*.68));
      n.x+=n.vx;n.y+=n.vy;
    }
    remaining--;
  }
  function centers() {
    for(const g of groups){
      g.x=g.members.reduce((sum,n)=>sum+n.x,0)/g.n;
      g.y=g.members.reduce((sum,n)=>sum+n.y,0)/g.n;
      const squared=g.members.map(n=>(n.x-g.x)**2+(n.y-g.y)**2).sort((a,b)=>a-b);
      g.radius=Math.max(9,Math.sqrt(squared[Math.floor((squared.length-1)*.85)])+5);
    }
  }
  function frame() {
    animation=0;
    if(stopped)return;
    const steps=Math.min(remaining,reduced?40:2);
    for(let i=0;i<steps;i++)tick();
    centers();redraw();
    if(remaining>0)animation=requestAnimationFrame(frame);
  }
  function wake(ticks=100) {
    remaining=Math.max(remaining,ticks);
    if(!animation&&!stopped)animation=requestAnimationFrame(frame);
  }
  function release(){if(held){held=null;wake(100);}}
  function nudge(random) {
    for(const n of nodes){
      const angle=random()*Math.PI*2,impulse=6+random()*8;
      n.vx+=Math.cos(angle)*impulse;n.vy+=Math.sin(angle)*impulse;
    }
  }
  return {
    start(){wake(140);},
    // Allow the static atlas to display a reproducible relaxed pose on its first paint.
    settle(seed,ticks=140){
      let state=seed>>>0;
      const random=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296;};
      nudge(random);
      remaining=ticks;
      while(remaining>0)tick();
      centers();
    },
    hold(n,x,y){held=n;n.x=x;n.y=y;n.vx=n.vy=0;wake(48);},
    release,
    perturb(){
      nudge(Math.random);
      wake(140);
    },
    stop(){stopped=true;cancelAnimationFrame(animation);held=null;}
  };
}
