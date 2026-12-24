'use client';
import { useRef, type ReactNode, type PointerEvent } from 'react';
export interface EventDragProps {
  children: ReactNode;
  top:number; height:number; left:number; width:number;
  onCommit:(deltaY:number)=>void;
  snapPx:number;
  enabled?:boolean;
}
/** Web pointer drag. Keep the keyboard nudge on EventBlock; commit only on pointer release. */
export function EventDrag({children,top,height,left,width,onCommit,snapPx,enabled=true}:EventDragProps) {
  const gesture=useRef<{id:number;start:number;delta:number;moved:boolean}|null>(null);
  const suppressClick=useRef(false);
  function finish(e:PointerEvent<HTMLDivElement>,commit:boolean) {
    const active=gesture.current;
    if(!active||active.id!==e.pointerId)return;
    gesture.current=null;
    e.currentTarget.style.transform='';
    e.currentTarget.style.zIndex='';
    if(e.currentTarget.hasPointerCapture(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId);
    if(commit&&active.moved){suppressClick.current=true;const delta=Math.round(active.delta/snapPx)*snapPx;if(delta)onCommit(delta);}
  }
  return <div style={{position:'absolute',top,height,left,width,cursor:enabled?'grab':undefined}}
    onPointerDown={e=>{
      suppressClick.current=false;
      if(!enabled||e.pointerType!=='mouse'||e.button!==0||snapPx<=0)return;
      gesture.current={id:e.pointerId,start:e.clientY,delta:0,moved:false};
    }}
    onPointerMove={e=>{
      const active=gesture.current;if(!active||active.id!==e.pointerId)return;
      if(!(e.buttons&1)){finish(e,false);return;}
      active.delta=e.clientY-active.start;
      if(!active.moved&&Math.abs(active.delta)<5)return;
      if(!active.moved){active.moved=true;e.currentTarget.setPointerCapture(e.pointerId);}
      e.currentTarget.style.transform='translateY('+active.delta+'px)';e.currentTarget.style.zIndex='10';
    }}
    onPointerUp={e=>finish(e,true)} onPointerCancel={e=>finish(e,false)}
    onLostPointerCapture={e=>finish(e,false)}
    onPointerLeave={e=>{if(!gesture.current?.moved)finish(e,false);}}
    onClickCapture={e=>{if(suppressClick.current&&e.detail!==0){suppressClick.current=false;e.preventDefault();e.stopPropagation();}}}>
    {children}
  </div>;
}
