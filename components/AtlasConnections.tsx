import { useEffect, useRef } from "react";
import type { AtlasEntry, AtlasKind } from "../lib/atlas";
import type { Link } from "../lib/atlasProgress";
import styles from "../styles/control.module.css";
const lanes: {id: AtlasKind; label: string; icon: string; color: string}[] = [
    {id:"thoughts",label:"Thoughts",icon:"🧠",color:"#f5a1f2"},
    {id:"goals",label:"Goals",icon:"🎯",color:"#b5f878"},
    {id:"projects",label:"Projects",icon:"◈",color:"#a69aff"},
    {id:"decisions",label:"Decisions",icon:"⚡",color:"#ffb66c"},
];
export default function AtlasConnections({entries, links, selected, onSelect}: {
    entries: AtlasEntry[]; links: Link[]; selected: string | null; onSelect: (entry: AtlasEntry) => void;
}) {
    const grid = useRef<HTMLDivElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const refs = useRef(new Map<string, HTMLButtonElement>());
    useEffect(() => {
        const root = grid.current, picture = canvas.current;
        if (!root || !picture) return;
        const ctx = picture.getContext("2d");
        if (!ctx) return;
        const draw = () => {
            const box = root.getBoundingClientRect();
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            picture.width = Math.max(1, Math.round(box.width * dpr));
            picture.height = Math.max(1, Math.round(box.height * dpr));
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            for (const link of links) {
                const from = refs.current.get(link.from), to = refs.current.get(link.to);
                if (!from || !to) continue;
                const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
                const forward = b.left > a.left;
                const x = (forward ? a.right : a.left) - box.left;
                const y = a.top + a.height/2 - box.top;
                const ex = (forward ? b.left : b.right) - box.left;
                const ey = b.top + b.height/2 - box.top;
                const middle = (x + ex)/2;
                ctx.strokeStyle = link.suggested ? "#a3a6bc75" : "#b4f6c4a0";
                ctx.lineWidth = link.from === selected || link.to === selected ? 2.6 : 1.35;
                ctx.setLineDash(link.suggested ? [4,5] : []);
                ctx.beginPath(); ctx.moveTo(x,y); ctx.bezierCurveTo(middle,y,middle,ey,ex,ey); ctx.stroke();
            }
            ctx.setLineDash([]);
        };
        const observer = new ResizeObserver(draw); observer.observe(root);
        for (const node of refs.current.values()) observer.observe(node);
        draw();
        return () => observer.disconnect();
    }, [entries, links, selected]);
    const active = entries.filter(entry => entry.state === "active");
    return <div className={styles.connections}>
        <div className={styles.mapLegend}><span>━ Saved link</span><span>┄ Suggested link</span><span>{active.length} active entries</span></div>
        <div className={styles.graphScroll}>
            <div className={styles.graphGrid} ref={grid}>
                <canvas aria-hidden="true" ref={canvas} className={styles.linkCanvas}/>
                {lanes.map(lane => <div key={lane.id} className={styles.graphLane}>
                    <h3 style={{color:lane.color}}>{lane.icon} {lane.label}</h3>
                    {active.filter(e => e.kind === lane.id).map(entry => {
                        const link = links.find(l => l.from === entry.id);
                        const incoming = links.filter(l => l.to === entry.id).length;
                        return <button key={entry.id} ref={node => {if(node)refs.current.set(entry.id,node);else refs.current.delete(entry.id);}}
                            className={styles.graphNode} data-selected={entry.id===selected} onClick={()=>onSelect(entry)}
                            aria-label={`${lane.label}: ${entry.title}`}>
                            <strong>{entry.title}</strong>
                            <small>{link ? link.suggested ? "Suggested link" : "Saved link" : incoming ? `${incoming} relationship${incoming===1?"":"s"}` : "Unlinked"}</small>
                        </button>;
                    })}
                    {active.every(e=>e.kind!==lane.id)&&<p className={styles.graphEmpty}>None yet</p>}
                </div>)}
            </div>
        </div>
    </div>;
}
