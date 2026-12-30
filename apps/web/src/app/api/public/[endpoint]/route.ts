import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders } from '@/lib/webApiSecurity';
import * as schoolDataHandler from '@/lib/apiHandlers/publicSchoolDataHandler';
import * as resultHandler from '@/lib/apiHandlers/publicResultHandler';
import * as admissionTrackHandler from '@/lib/apiHandlers/publicAdmissionTrackHandler';
import * as verifyHandler from '@/lib/apiHandlers/publicVerifyHandler';
import * as studentPortalHandler from '@/lib/apiHandlers/publicStudentPortalHandler';
import * as joinHandler from '@/lib/apiHandlers/publicJoinHandler';
import * as brandingHandler from '@/lib/apiHandlers/publicBrandingHandler';

type RouteContext = {
  params: Promise<{ endpoint: string }>;
};

export async function OPTIONS(req: NextRequest, context: RouteContext) {
  const { endpoint } = await context.params;
  switch (endpoint) {
    case 'school-data':
      return schoolDataHandler.OPTIONS(req);
    case 'result':
      return resultHandler.OPTIONS(req);
    case 'admission-track':
      return admissionTrackHandler.OPTIONS(req);
    case 'verify':
      return verifyHandler.OPTIONS(req);
    case 'student-portal':
      return studentPortalHandler.OPTIONS(req);
    case 'join':
      return joinHandler.OPTIONS(req);
    case 'manifest':
    case 'app-icon':
      return brandingHandler.handleOptions(req);
    default:
      return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req.headers.get('origin')) });
  }
}

export async function GET(req: NextRequest, context: RouteContext) {
  const { endpoint } = await context.params;
  const cors = buildCorsHeaders(req.headers.get('origin'));
  switch (endpoint) {
    case 'school-data':
      return schoolDataHandler.GET(req);
    case 'result':
      return resultHandler.GET(req);
    case 'verify':
      return verifyHandler.GET(req);
    case 'join':
      return joinHandler.GET(req);
    case 'manifest':
      return brandingHandler.handleGetManifest(req);
    case 'app-icon':
      return brandingHandler.handleGetAppIcon(req);
    case 'admission-track':
    case 'student-portal':
      return NextResponse.json({ success: false, error: 'Method not allowed.' }, { status: 405, headers: cors });
    default:
      return NextResponse.json({ success: false, error: 'Unknown public endpoint.' }, { status: 404, headers: cors });
  }
}

export async function POST(req: NextRequest, context: RouteContext) {
  const { endpoint } = await context.params;
  const cors = buildCorsHeaders(req.headers.get('origin'));
  switch (endpoint) {
    case 'result':
      return resultHandler.POST(req);
    case 'admission-track':
      return admissionTrackHandler.POST(req);
    case 'student-portal':
      return studentPortalHandler.POST(req);
    case 'join':
      return joinHandler.POST(req);
    case 'school-data':
    case 'verify':
      return NextResponse.json({ success: false, error: 'Method not allowed.' }, { status: 405, headers: cors });
    default:
      return NextResponse.json({ success: false, error: 'Unknown public endpoint.' }, { status: 404, headers: cors });
  }
}
