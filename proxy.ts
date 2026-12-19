import { NextResponse, type NextRequest } from "next/server";
import { isPublisherAttempt, isReportPublisher } from "./lib/reportPublisher";

export function proxy(request: NextRequest) {
    const header = request.headers.get("x-ms-client-principal");
    if (isPublisherAttempt(header) && !(request.method === "POST" && request.nextUrl.pathname === "/api/control/ingest" && isReportPublisher(header))) {
        return new NextResponse(null, {status:403,headers:{"Cache-Control":"no-store"}});
    }
    return NextResponse.next();
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
