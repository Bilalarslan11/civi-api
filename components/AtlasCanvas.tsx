import { useEffect, useRef } from "react";

export const orbitNodes = [
    { id: "thoughts", x: 23, y: 25, color: "#f5a1f2" },
    { id: "goals", x: 72, y: 22, color: "#b5f878" },
    { id: "projects", x: 84, y: 58, color: "#a69aff" },
    { id: "automations", x: 55, y: 83, color: "#55e5ed" },
    { id: "decisions", x: 15, y: 64, color: "#ffb66c" },
] as const;

export default function AtlasCanvas({ selected }: { selected: string }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const chosen = useRef(selected);
    useEffect(() => { chosen.current = selected; }, [selected]);
    useEffect(() => {
        const element = canvas.current;
        if (!element) return;
        const ctx = element.getContext("2d");
        if (!ctx) return;
        let width = 0, height = 0, dpr = 1, frame = 0, last = 0;
        const media = window.matchMedia("(prefers-reduced-motion: reduce)");
        const pointer = { x: 0, y: 0 };
        const target = { x: 0, y: 0 };
        let seed = 1987;
        const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
        const stars = Array.from({ length: 164 }, () => ({ x: rand(), y: rand(), s: 0.35 + rand() * 1.15, a: 0.12 + rand() * 0.55 }));
        const points = Array.from({ length: 490 }, (_, index) => {
            const z = 1 - 2 * (index + 0.5) / 490;
            const r = Math.sqrt(1 - z * z), a = index * Math.PI * (3 - Math.sqrt(5));
            return { x: r * Math.cos(a), y: r * Math.sin(a), z, phase: rand() * Math.PI * 2 };
        });
        function resize() {
            if (!element || !ctx) return;
            const box = element.getBoundingClientRect();
            width = box.width; height = box.height; dpr = Math.min(window.devicePixelRatio || 1, 2);
            element.width = Math.max(1, Math.round(width * dpr)); element.height = Math.max(1, Math.round(height * dpr));
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            draw(performance.now());
        }
        function line(color: string, opacity: number, x: number, y: number, cx: number, cy: number) {
            if (!ctx) return;
            const grad = ctx.createLinearGradient(cx, cy, x, y);
            grad.addColorStop(0, "#cab7ff22"); grad.addColorStop(0.52, color + (opacity > .5 ? "a0" : "45")); grad.addColorStop(1, color + "ce");
            ctx.strokeStyle = grad; ctx.lineWidth = opacity > .5 ? 1.65 : 0.85;
            ctx.beginPath(); ctx.moveTo(cx, cy);
            ctx.quadraticCurveTo(cx + (x-cx)*0.45 + (cy-y)*0.12, cy + (y-cy)*0.54 + (x-cx)*0.08, x, y); ctx.stroke();
        }
        function draw(time: number) {
            if (!ctx || width <= 0 || height <= 0) return;
            const t = media.matches ? 0 : time * 0.00023;
            pointer.x += (target.x - pointer.x)*.045; pointer.y += (target.y - pointer.y)*.045;
            ctx.clearRect(0,0,width,height);
            const cx=width*.49, cy=height*.48, radius=Math.min(width,height)*.155;
            const sm = ctx.createRadialGradient(cx,cy,0,cx,cy,Math.max(width,height)*.64);
            sm.addColorStop(0,"#241c431c");sm.addColorStop(.35,"#1c1c3611");sm.addColorStop(1,"#070b1300");
            ctx.fillStyle=sm;ctx.fillRect(0,0,width,height);
            stars.forEach((star,i)=>{
                ctx.globalAlpha=star.a*(.78+.22*Math.sin(t*5+i));
                ctx.fillStyle=i%8===0?"#aaf4ff":"#c3d0ff";ctx.beginPath();
                ctx.arc(star.x*width+pointer.x*(star.s*2),star.y*height+pointer.y*(star.s*2),star.s,0,Math.PI*2);ctx.fill();
            });ctx.globalAlpha=1;
            // Tilted, nested orbital paths around the center.
            for(let i=0;i<4;i++){
                ctx.save();ctx.translate(cx,cy);ctx.rotate(-.27+i*.32);
                ctx.strokeStyle=i===0?"#8e9be12b":"#7384b41c";ctx.lineWidth=1;
                ctx.setLineDash(i===2?[2,8]:[]);ctx.beginPath();
                ctx.ellipse(0,0,Math.min(width*.39,height*.64)*(1-i*.11),Math.min(height*.32,width*.29)*(1-i*.11),0,0,Math.PI*2);ctx.stroke();ctx.restore();
            }
            orbitNodes.forEach((node,i)=>{
                const x=width*node.x/100, y=height*node.y/100, active=chosen.current===node.id;
                line(node.color,active?1:.4,x,y,cx,cy);
                const angle=(Math.atan2(y-cy,x-cx)), u=.34+(.52*((t*.9+i*.19)%1));
                const sx=cx+(x-cx)*u, sy=cy+(y-cy)*u;
                ctx.fillStyle=node.color;ctx.globalAlpha=active?.9:.5;
                ctx.beginPath();ctx.arc(sx,sy,active?2.3:1.55,0,Math.PI*2);ctx.fill();
                ctx.globalAlpha=1;
                const glow=ctx.createRadialGradient(x,y,0,x,y,43);
                glow.addColorStop(0,node.color+(active?"34":"14"));glow.addColorStop(1,node.color+"00");
                ctx.fillStyle=glow;ctx.fillRect(x-44,y-44,88,88);
                ctx.strokeStyle=node.color+(active?"64":"25");
                ctx.beginPath();ctx.arc(x,y,active?31:26,angle,angle+Math.PI*1.72);ctx.stroke();
            });
            // A volumetric, procedural sphere; no heavy WebGL or external assets.
            const halo=ctx.createRadialGradient(cx,cy,radius*.2,cx,cy,radius*2.35);
            halo.addColorStop(0,"#a1a1ff39");halo.addColorStop(.43,"#5a3eaf25");halo.addColorStop(.72,"#3730730a");halo.addColorStop(1,"#261b4b00");
            ctx.fillStyle=halo;ctx.fillRect(cx-radius*2.5,cy-radius*2.5,radius*5,radius*5);
            const sphere=ctx.createRadialGradient(cx-radius*.32,cy-radius*.37,0,cx,cy,radius*1.02);
            sphere.addColorStop(0,"#7164bc9b");sphere.addColorStop(.42,"#39316cba");sphere.addColorStop(.8,"#101a37ee");sphere.addColorStop(1,"#070c1e");
            ctx.fillStyle=sphere;ctx.beginPath();ctx.arc(cx,cy,radius,0,Math.PI*2);ctx.fill();
            ctx.strokeStyle="#b9acff67";ctx.lineWidth=1;ctx.beginPath();ctx.arc(cx,cy,radius+.8,0,Math.PI*2);ctx.stroke();
            const sin=Math.sin(t+pointer.x*.11), cos=Math.cos(t+pointer.x*.11);
            const til=.22+pointer.y*.06;
            const projected=points.map(p=>{
                const x=p.x*cos+p.z*sin, z=-p.x*sin+p.z*cos;
                const y=p.y*Math.cos(til)-z*Math.sin(til), depth=p.y*Math.sin(til)+z*Math.cos(til);
                const scale=radius*(.94+.045*Math.sin(p.phase+t*4));
                return {x:cx+x*scale,y:cy+y*scale,z:depth};
            }).sort((a,b)=>a.z-b.z);
            projected.forEach(p=>{
                if(p.z<-.28) return;
                const shade=Math.round((p.y-cy)/radius*45+185);
                ctx.fillStyle = p.x < cx ? `rgba(201, ${Math.max(100,shade)}, 255, ${.15+.66*(p.z+1)/2})` : `rgba(103, 226, 248, ${.12+.65*(p.z+1)/2})`;
                ctx.beginPath();ctx.arc(p.x,p.y,.55+Math.max(0,p.z)*1.2,0,Math.PI*2);ctx.fill();
            });
            for(let ring=0;ring<2;ring++){
                ctx.save();ctx.translate(cx,cy);ctx.rotate(-.45+ring*.8);
                ctx.strokeStyle=ring===0?"#96eaff52":"#e6abf23f";ctx.lineWidth=1.15;
                ctx.beginPath();ctx.ellipse(0,0,radius*1.38,radius*(.34+ring*.10),0,t*2+Math.PI*.2,t*2+Math.PI*1.78);ctx.stroke();ctx.restore();
            }
        }
        function tick(time: number) {
            if (!media.matches && !document.hidden && time-last>31) { draw(time); last=time; }
            frame=requestAnimationFrame(tick);
        }
        const move=(event:PointerEvent)=>{
            const box=element.getBoundingClientRect();target.x=((event.clientX-box.left)/box.width-.5)*8;target.y=((event.clientY-box.top)/box.height-.5)*8;
        };
        const leave=()=>{target.x=0;target.y=0;};
        const redraw=()=>draw(performance.now());
        const observer = new ResizeObserver(resize); observer.observe(element);
        element.parentElement?.addEventListener("pointermove",move);
        element.parentElement?.addEventListener("pointerleave",leave);
        media.addEventListener("change",redraw); resize(); frame=requestAnimationFrame(tick);
        return ()=>{cancelAnimationFrame(frame);observer.disconnect();element.parentElement?.removeEventListener("pointermove",move);element.parentElement?.removeEventListener("pointerleave",leave);media.removeEventListener("change",redraw);};
    }, []);
    return <canvas ref={canvas} aria-hidden="true" />;
}
