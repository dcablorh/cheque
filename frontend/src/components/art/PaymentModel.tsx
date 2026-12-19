'use client';

import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { FlowMark } from './FlowMark';
import { paymentMesh, type ModelKind } from './paymentMesh';

const vertex = `
attribute vec3 point, pigment;
uniform float yaw, aspect;
varying vec3 color;
void main(){
  float c=cos(yaw), s=sin(yaw);
  vec3 p=vec3(c*point.x+s*point.z,point.y,-s*point.x+c*point.z);
  p.yz=mat2(.95,-.31,.31,.95)*p.yz;
  p.xy=mat2(.99,.14,-.14,.99)*p.xy;
  float scale=1.18/(3.1-p.z*.34);
  gl_Position=vec4(p.x*scale/min(2.,max(aspect,1.)),p.y*scale*min(aspect,1.),-p.z*.15,1.);
  color=pigment;
}`;
const fragment = 'precision mediump float; varying vec3 color; void main(){gl_FragColor=vec4(color,1.);}';

export function PaymentModel({kind,className=''}:{kind:ModelKind;className?:string}){
  const [fallback,setFallback]=useState(false);
  const ref=useRef<HTMLCanvasElement>(null);
  useEffect(()=>{
    const canvas=ref.current;
    if(!canvas) return;
    const gl=canvas.getContext('webgl',{alpha:true,antialias:true});
    if(!gl){setFallback(true);return;}
    const shaders:WebGLShader[]=[];
    function compile(type:number,source:string){
      const shader=gl!.createShader(type)!;
      shaders.push(shader);
      gl!.shaderSource(shader,source);
      gl!.compileShader(shader);
      return shader;
    }
    const program=gl.createProgram()!;
    gl.attachShader(program,compile(gl.VERTEX_SHADER,vertex));
    gl.attachShader(program,compile(gl.FRAGMENT_SHADER,fragment));
    gl.linkProgram(program);
    const buffer=gl.createBuffer();
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
    const mesh=paymentMesh(kind);
    gl.bufferData(gl.ARRAY_BUFFER,mesh,gl.STATIC_DRAW);
    for(const [index,name] of ['point','pigment'].entries()){
      const slot=gl.getAttribLocation(program,name);
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot,3,gl.FLOAT,false,24,index*12);
    }
    gl.enable(gl.DEPTH_TEST);
    const yaw=gl.getUniformLocation(program,'yaw'),aspect=gl.getUniformLocation(program,'aspect');
    let visible=false;
    const pose={yaw:-.24};
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    function draw(){

      if(!canvas||!gl||!visible)return;

      gl.viewport(0,0,canvas.width,canvas.height);
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(yaw,pose.yaw);
      gl.uniform1f(aspect,canvas.width/canvas.height);
      gl.drawArrays(gl.TRIANGLES,0,mesh.length/6);

    }
    const turn=gsap.timeline({paused:true,onUpdate:draw})
      .fromTo(pose,{yaw:-.64},{yaw:-.19,duration:.72,ease:'power2.out'})
      .to(pose,{yaw:-.24,duration:.24,ease:'sine.inOut'});
    function paint(){draw();}
    function enter(){
      if(!visible) turn.pause();
      else if(reduced.matches){turn.progress(1).pause();draw();}
      else turn.restart();
    }
    const size=new ResizeObserver(()=>{
      const ratio=Math.min(devicePixelRatio,2);
      canvas.width=Math.max(1,Math.round(canvas.clientWidth*ratio));
      canvas.height=Math.max(1,Math.round(canvas.clientHeight*ratio));
      paint();
    });
    const view=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;enter();});
    size.observe(canvas);view.observe(canvas);
    reduced.addEventListener('change',enter);
    return ()=>{size.disconnect();view.disconnect();turn.kill();reduced.removeEventListener('change',enter);
      gl.deleteBuffer(buffer);gl.deleteProgram(program);shaders.forEach(shader=>gl.deleteShader(shader));};
  },[kind]);
  if(fallback)return <span className={"model-fallback "+className}><FlowMark name={kind==="cheque"?"cheques":"funding"} /></span>;
  return <canvas ref={ref} role="img" aria-label={kind==='cheque'?'Layered payroll cheques with a perforated lime stub':'A USDC coin inside an open green wallet'} className={'payment-model '+className}/>;
}
