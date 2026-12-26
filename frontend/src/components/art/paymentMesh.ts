export type ModelKind = 'cheque' | 'wallet';
type Point = [number,number];
type Color = [number,number,number];
const forest:Color=[.08,.22,.13], lime:Color=[.62,.91,.44], paper:Color=[.97,.94,.85], sage:Color=[.45,.62,.42];

export function paymentMesh(kind:ModelKind){
  const vertices:number[]=[];
  // Extrude a convex outline. Each side has its own directional lighting.
  function solid(outline:Point[],z:number,depth:number,color:Color){
    const center=outline.reduce<Point>((p,v)=>[p[0]+v[0]/outline.length,p[1]+v[1]/outline.length],[0,0]);
    function point(p:Point,height:number,shade:number){vertices.push(...p,height,...color.map(v=>v*shade));}
    outline.forEach((a,i)=>{
      const b=outline[(i+1)%outline.length];
      point(center,z+depth,1);point(a,z+depth,1);point(b,z+depth,1);
      point(center,z,.72);point(b,z,.72);point(a,z,.72);
      const shade=.66+.17*(a[1]-b[1]+b[0]-a[0])/Math.max(.001,Math.hypot(b[0]-a[0],b[1]-a[1]));
      point(a,z,shade);point(b,z,shade);point(b,z+depth,shade);
      point(a,z,shade);point(b,z+depth,shade);point(a,z+depth,shade);
    });
  }
  function panel(x:number,y:number,w:number,h:number,z:number,d:number,r:number,color:Color,tilt=0){
    const edge:Point[]=[];
    for(let corner=0;corner<4;corner++)for(let i=0;i<=8;i++){
      const angle=(corner+i/8)*Math.PI/2;
      const px=(corner===0||corner===3?1:-1)*(w/2-r)+r*Math.cos(angle);
      const py=(corner<2?1:-1)*(h/2-r)+r*Math.sin(angle);
      edge.push([x+px*Math.cos(tilt)-py*Math.sin(tilt),y+px*Math.sin(tilt)+py*Math.cos(tilt)]);
    }
    solid(edge,z,d,color);
  }
  function coin(x:number,y:number,r:number,z:number,color:Color){
    solid(Array.from({length:64},(_,i)=>[x+r*Math.cos(i*Math.PI/32),y+r*Math.sin(i*Math.PI/32)] as Point),z,.1,color);
  }
  if(kind==='cheque'){
    panel(-.08,-.12,3.92,1.76,-.44,.14,.12,sage,-.14);
    panel(.03,-.04,3.92,1.76,-.2,.13,.12,paper,-.055);
    panel(0,0,3.92,1.76,.02,.14,.12,forest);
    panel(1.56,0,.77,1.76,.17,.045,.09,lime);
    for(let i=0;i<7;i++)panel(1.19,-.69+i*.23,.024,.13,.223,.008,.008,forest);
    coin(-1.48,.43,.19,.17,lime);
    panel(-.53,.44,1.18,.08,.17,.018,.035,paper);
    for(let i=0;i<3;i++)panel(-.6,-.08-i*.19,1.98-i*.24,.04,.17,.018,.016,sage);
    for(let i=0;i<9;i++)panel(1.36+i*.046,-.36,.017+(i%3)*.008,.47,.22,.008,.005,forest);
  } else {
    panel(0,0,3.4,2,-.56,.25,.27,forest);
    panel(-.25,.35,2.65,1.66,-.24,.11,.13,paper,-.13);
    coin(.5,1.06,.69,-.06,lime);coin(.5,1.06,.55,.05,sage);coin(.5,1.06,.49,.16,lime);
    panel(.34,1.02,.29,.09,.27,.025,.04,forest,-.65);
    panel(.62,1.08,.48,.09,.27,.025,.04,forest,.75);
    panel(0,-.22,3.48,1.72,.28,.22,.25,forest);
    for(let i=0;i<15;i++)panel(-1.43+i*.2,-.9,.1,.027,.51,.01,.01,sage);
    panel(1.36,-.15,.89,.5,.51,.12,.17,sage);coin(1.24,-.15,.11,.64,lime);
  }
  return new Float32Array(vertices);
}
