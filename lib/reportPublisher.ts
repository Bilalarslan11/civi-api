/** Easy Auth must remain enabled and require authentication on every route.
 * The publisher has no Azure RBAC grants and is limited to POST /api/control/ingest.
 */
const guid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function configuration() {
    const parts = (process.env.CONTROL_REPORT_PUBLISHER || "").toLowerCase().split("/");
    return parts.length === 3 && parts.every(p => guid.test(p)) ? {tenant:parts[0],object:parts[1],app:parts[2]} : null;
}
function claims(header: unknown) {
    if (typeof header !== "string" || header.length > 32768) return null;
    try {
        const p = JSON.parse(Buffer.from(header,"base64").toString("utf8"));
        if(p.auth_typ !== "aad" || !Array.isArray(p.claims)) return null;
        return p.claims.filter((c: unknown) => c && typeof c === "object" && typeof (c as {typ?:unknown}).typ === "string" && typeof (c as {val?:unknown}).val === "string") as {typ:string;val:string}[];
    } catch {return null;}
}
const values = (c: {typ:string;val:string}[], names:string[]) => [...new Set(c.filter(x=>names.includes(x.typ)).map(x=>x.val.toLowerCase()))];
const objectClaims=["oid","http://schemas.microsoft.com/identity/claims/objectidentifier"];
const tenantClaims=["tid","http://schemas.microsoft.com/identity/claims/tenantid"];
const appClaims=["appid","azp","http://schemas.microsoft.com/identity/claims/applicationid"];
const scopeClaims=["scp","http://schemas.microsoft.com/identity/claims/scope"];
export const publisherConfigured = () => configuration() !== null;
export function isPublisherAttempt(header:unknown):boolean {
    const cfg=configuration(), c=claims(header);
    return !!cfg && !!c && (values(c,objectClaims).includes(cfg.object)||values(c,appClaims).includes(cfg.app));
}
export function isReportPublisher(header:unknown):boolean {
    const cfg=configuration(), c=claims(header);
    if(!cfg||!c)return false;
    const exactly=(names:string[],expected:string)=>{const a=values(c,names);return a.length===1&&a[0]===expected;};
    return exactly(tenantClaims,cfg.tenant)&&exactly(objectClaims,cfg.object)&&exactly(appClaims,cfg.app)&&values(c,scopeClaims).length===0;
}
